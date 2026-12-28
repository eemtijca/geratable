// Medição real de RSS da ApiWeb, Workstation GC, ausência de arquivos e Redis sem persistência.
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using ContratosCompartilhados;
using StackExchange.Redis;
using Xunit.Abstractions;

namespace ApiWeb.Testes;

public sealed class MemoriaDiscoTestes
{
    private readonly ITestOutputHelper _saida;

    public MemoriaDiscoTestes(ITestOutputHelper saida)
    {
        _saida = saida;
    }

    private static double LerRssMb(int pid)
    {
        try
        {
            foreach (var linha in File.ReadLines($"/proc/{pid}/status"))
            {
                if (!linha.StartsWith("VmRSS:", StringComparison.Ordinal)) continue;
                var partes = linha.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (partes.Length >= 2 && double.TryParse(partes[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var kb))
                    return kb / 1024.0;
            }
        }
        catch (Exception)
        {
        }
        return 0;
    }

    private static int PortaLivre()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var porta = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return porta;
    }

    [Fact]
    public async Task ApiWebProcessoSeparadoFicaAbaixoDe150MbEmRepousoESobSseSemGravarArquivos()
    {
        var host = Environment.GetEnvironmentVariable("GERATABLE_TESTE_REDIS_HOST")
            ?? throw new InvalidOperationException("GERATABLE_TESTE_REDIS_HOST não definido.");
        var portaRedis = int.Parse(Environment.GetEnvironmentVariable("GERATABLE_TESTE_REDIS_PORT") ?? "6379", CultureInfo.InvariantCulture);
        var senhaRedis = Environment.GetEnvironmentVariable("GERATABLE_TESTE_REDIS_SENHA") ?? string.Empty;
        var prefixo = "teste-mem-" + Guid.NewGuid().ToString("N");
        var porta = PortaLivre();
        var dir = Path.Combine(Path.GetTempPath(), "geratable-mem-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        var runtimeConfig = Path.Combine(Path.GetDirectoryName(AmbienteTeste.CaminhoApiWebDll())!, "ApiWeb.runtimeconfig.json");
        using (var doc = JsonDocument.Parse(File.ReadAllText(runtimeConfig)))
        {
            var configProperties = doc.RootElement.GetProperty("runtimeOptions").GetProperty("configProperties");
            Assert.False(configProperties.GetProperty("System.GC.Server").GetBoolean());
        }

        var info = new ProcessStartInfo
        {
            FileName = "dotnet",
            WorkingDirectory = dir,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        info.ArgumentList.Add(AmbienteTeste.CaminhoApiWebDll());
        info.Environment["ASPNETCORE_URLS"] = $"http://127.0.0.1:{porta.ToString(CultureInfo.InvariantCulture)}";
        info.Environment["DOTNET_EnableDiagnostics"] = "0";
        info.Environment["TMPDIR"] = dir;
        info.Environment["GERATABLE_Redis__Host"] = host;
        info.Environment["GERATABLE_Redis__Porta"] = portaRedis.ToString(CultureInfo.InvariantCulture);
        info.Environment["GERATABLE_Redis__Senha"] = senhaRedis;
        info.Environment["GERATABLE_Redis__PrefixoChaves"] = prefixo;
        info.Environment["GERATABLE_Redis__TtlSegundos"] = "120";
        info.Environment["GERATABLE_RateLimit__CriacaoPermitLimit"] = "100";
        info.Environment["GERATABLE_Proxy__ProxiesConfiaveis__0"] = "127.0.0.1";
        info.Environment["GERATABLE_Cors__OrigensPermitidas__0"] = "https://app.exemplo.test";

        var processo = Process.Start(info) ?? throw new InvalidOperationException("Falha ao iniciar ApiWeb.");
        var saidaProcesso = new List<string>();
        var erroProcesso = new List<string>();
        _ = Task.Run(async () =>
        {
            try
            {
                while (await processo.StandardOutput.ReadLineAsync() is { } linha)
                {
                    lock (saidaProcesso) saidaProcesso.Add(linha);
                }
            }
            catch (Exception) { }
        });
        _ = Task.Run(async () =>
        {
            try
            {
                while (await processo.StandardError.ReadLineAsync() is { } linha)
                {
                    lock (erroProcesso) erroProcesso.Add(linha);
                }
            }
            catch (Exception) { }
        });

        try
        {
            using var cliente = new HttpClient
            {
                BaseAddress = new Uri($"http://127.0.0.1:{porta}"),
                Timeout = TimeSpan.FromSeconds(30),
            };
            var limite = DateTimeOffset.UtcNow.AddSeconds(20);
            var pronto = false;
            while (DateTimeOffset.UtcNow < limite)
            {
                try
                {
                    var resposta = await cliente.GetAsync("/saude");
                    if (resposta.IsSuccessStatusCode)
                    {
                        pronto = true;
                        break;
                    }
                }
                catch (HttpRequestException)
                {
                }
                await Task.Delay(100);
            }
            Assert.True(pronto, "ApiWeb não respondeu /saude dentro do prazo.");

            await Task.Delay(800);
            var rssRepouso = LerRssMb(processo.Id);
            _saida.WriteLine($"RSS_APIWEB_REPOUSO_MB={rssRepouso:0.00}");
            Assert.True(rssRepouso > 0);
            Assert.True(rssRepouso < 150, $"ApiWeb em repouso consumiu {rssRepouso:0.00} MB (limite 150 MB).");

            var leitores = new List<LeitorSse>();
            var ids = new List<(string Id, string Token)>();
            try
            {
                for (var i = 0; i < 3; i++)
                {
                    var requisicao = new HttpRequestMessage(HttpMethod.Post, "/api/otimizacoes")
                    {
                        Content = AmbienteTeste.JsonContent(AmbienteTeste.Requisicao01(limiteSegundos: 5)),
                    };
                    requisicao.Headers.Add("X-Forwarded-For", $"203.0.113.{20 + i}");
                    var resposta = await cliente.SendAsync(requisicao);
                    Assert.Equal(HttpStatusCode.Accepted, resposta.StatusCode);
                    var corpo = await AmbienteTeste.LerJsonAsync(resposta);
                    var id = corpo.GetProperty("idOtimizacao").GetString()!;
                    var token = corpo.GetProperty("tokenAcesso").GetString()!;
                    ids.Add((id, token));
                    var clienteSse = new HttpClient { BaseAddress = cliente.BaseAddress, Timeout = TimeSpan.FromSeconds(30) };
                    var leitor = await LeitorSse.AbrirAsync(clienteSse, $"/api/otimizacoes/{id}/eventos", token);
                    _ = await leitor.ProximoAsync(TimeSpan.FromSeconds(5));
                    leitores.Add(leitor);
                }
                await Task.Delay(300);
                var rssSse = LerRssMb(processo.Id);
                _saida.WriteLine($"RSS_APIWEB_SSE_MB={rssSse:0.00}");
                Assert.True(rssSse > 0);
                Assert.True(rssSse < 150, $"ApiWeb com streams SSE consumiu {rssSse:0.00} MB (limite 150 MB).");
                var rMetricas = await cliente.GetAsync("/metricas");
                Assert.Equal(HttpStatusCode.OK, rMetricas.StatusCode);
                var metricas = await AmbienteTeste.LerJsonAsync(rMetricas);
                Assert.True(metricas.GetProperty("conexoesSseAtivas").GetInt64() >= 3);
            }
            finally
            {
                foreach (var leitor in leitores) await leitor.DisposeAsync();
            }

            await Task.Delay(300);
            Assert.Empty(Directory.GetFileSystemEntries(dir));
            Assert.DoesNotContain(saidaProcesso, l => l.Contains("NomeEscola", StringComparison.OrdinalIgnoreCase));
            Assert.Empty(erroProcesso);
        }
        finally
        {
            try
            {
                if (!processo.HasExited)
                {
                    processo.Kill(entireProcessTree: true);
                    await processo.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5));
                }
            }
            catch (Exception) { }
            processo.Dispose();
            try { Directory.Delete(dir, recursive: true); } catch (Exception) { }
        }
    }

    [Fact]
    public async Task RedisDeTesteEstaSemPersistenciaConfigurada()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 60);
        var servidor = ambiente.ConexaoTeste.GetServer(ambiente.RedisOpcoes.Host, ambiente.RedisOpcoes.Porta);
        var save = await servidor.ConfigGetAsync("save");
        Assert.Contains(save, par => par.Key == "save" && par.Value == string.Empty);
        var appendonly = await servidor.ConfigGetAsync("appendonly");
        Assert.Contains(appendonly, par => par.Key == "appendonly" && par.Value == "no");
        var info = await ambiente.Db.ExecuteAsync("INFO", "persistence");
        var textoInfo = info.ToString();
        Assert.Contains("aof_enabled:0", textoInfo);
        Assert.Contains("rdb_bgsave_in_progress:0", textoInfo);
    }
}
