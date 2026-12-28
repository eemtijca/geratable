// Infraestrutura de integração real: Redis 7 efêmero, ApiWeb em Kestrel e Worker com MotorCli.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using ApiWeb.Configuracao;
using ApiWeb.Infraestrutura.Redis.Compartilhado;
using ApiWeb.Servicos;
using ContratosCompartilhados;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using StackExchange.Redis;

namespace ApiWeb.Testes;

internal sealed class ColetorLogs : ISaidaLogTecnico
{
    private readonly ConcurrentQueue<string> _linhas = new();

    public void Escrever(string linhaJson) => _linhas.Enqueue(linhaJson);

    public IReadOnlyList<string> Linhas => _linhas.ToArray();

    public void Limpar()
    {
        while (_linhas.TryDequeue(out _)) { }
    }
}

internal sealed class EventoSse
{
    public string? Id { get; init; }
    public string? Evento { get; init; }
    public string Dados { get; init; } = string.Empty;
    public JsonElement Json { get; init; }
}

internal sealed class LeitorSse : IAsyncDisposable
{
    private readonly HttpResponseMessage _resposta;
    private readonly StreamReader _leitor;
    private readonly HttpClient _cliente;

    private LeitorSse(HttpClient cliente, HttpResponseMessage resposta, StreamReader leitor)
    {
        _cliente = cliente;
        _resposta = resposta;
        _leitor = leitor;
    }

    public static async Task<LeitorSse> AbrirAsync(
        HttpClient cliente,
        string url,
        string token,
        string? lastEventId = null,
        CancellationToken cancellationToken = default)
    {
        var requisicao = new HttpRequestMessage(HttpMethod.Get, url);
        requisicao.Headers.Add("X-Token-Otimizacao", token);
        if (lastEventId is not null) requisicao.Headers.Add("Last-Event-ID", lastEventId);
        var resposta = await cliente.SendAsync(requisicao, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        if (!resposta.IsSuccessStatusCode)
        {
            var corpo = await resposta.Content.ReadAsStringAsync(cancellationToken);
            resposta.Dispose();
            throw new HttpRequestException($"SSE recusado com {(int)resposta.StatusCode}: {corpo}");
        }
        var stream = await resposta.Content.ReadAsStreamAsync(cancellationToken);
        return new LeitorSse(cliente, resposta, new StreamReader(stream, Encoding.UTF8));
    }

    public async Task<EventoSse?> ProximoAsync(TimeSpan timeout, CancellationToken cancellationToken = default)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        cts.CancelAfter(timeout);
        string? id = null;
        string? evento = null;
        var dados = new StringBuilder();
        try
        {
            while (true)
            {
                var linha = await _leitor.ReadLineAsync(cts.Token);
                if (linha is null) return null;
                if (linha.Length == 0)
                {
                    if (id is null && evento is null && dados.Length == 0) continue;
                    var texto = dados.ToString();
                    using var doc = JsonDocument.Parse(texto);
                    return new EventoSse
                    {
                        Id = id,
                        Evento = evento,
                        Dados = texto,
                        Json = doc.RootElement.Clone(),
                    };
                }
                if (linha.StartsWith(':')) continue;
                if (linha.StartsWith("id:", StringComparison.Ordinal)) id = linha[3..].Trim();
                else if (linha.StartsWith("event:", StringComparison.Ordinal)) evento = linha[6..].Trim();
                else if (linha.StartsWith("data:", StringComparison.Ordinal)) dados.Append(linha[5..].Trim());
            }
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return null;
        }
    }

    public ValueTask DisposeAsync()
    {
        try { _leitor.Dispose(); } catch (Exception) { }
        try { _resposta.Dispose(); } catch (Exception) { }
        try { _cliente.Dispose(); } catch (Exception) { }
        return ValueTask.CompletedTask;
    }
}

internal sealed class AmbienteTeste : IAsyncDisposable
{
    public required string Prefixo { get; init; }
    public required string UrlBase { get; init; }
    public required WebApplication Api { get; init; }
    public required ColetorLogs Logs { get; init; }
    public required ConcurrentQueue<string> LogsErroWorker { get; init; }
    public required OpcoesRedis RedisOpcoes { get; init; }
    public required ChavesRedis Chaves { get; init; }
    public required IConnectionMultiplexer ConexaoTeste { get; init; }
    public required IDatabase Db { get; init; }
    public required HttpClient ClienteBase { get; init; }
    private Process? _workerProcesso;
    private readonly Dictionary<string, string> _workerEnv = new();
    private readonly List<HttpClient> _clientes = [];

    public static async Task<AmbienteTeste> CriarAsync(
        Action<OpcoesApiWeb>? ajustarApi = null,
        Action<Dictionary<string, string>>? ajustarWorkerEnv = null,
        bool iniciarWorker = true,
        int ttlSegundos = 60)
    {
        var host = Environment.GetEnvironmentVariable("GERATABLE_TESTE_REDIS_HOST")
            ?? throw new InvalidOperationException("GERATABLE_TESTE_REDIS_HOST não definido.");
        var porta = int.Parse(Environment.GetEnvironmentVariable("GERATABLE_TESTE_REDIS_PORT") ?? "6379", CultureInfo.InvariantCulture);
        var senha = Environment.GetEnvironmentVariable("GERATABLE_TESTE_REDIS_SENHA") ?? string.Empty;
        var prefixo = "teste-" + Guid.NewGuid().ToString("N");
        var logs = new ColetorLogs();

        var redisOpcoes = new OpcoesRedis
        {
            Host = host,
            Porta = porta,
            Senha = senha,
            PrefixoChaves = prefixo,
            TtlSegundos = ttlSegundos,
        };

        var app = ApiWeb.Program.CriarAplicacao(
            args: null,
            configurar: construtor =>
            {
                construtor.WebHost.UseUrls("http://127.0.0.1:0");
                construtor.Services.AddSingleton<ISaidaLogTecnico>(logs);
            },
            ajustarOpcoes: opcoes =>
            {
                opcoes.Redis.Host = host;
                opcoes.Redis.Porta = porta;
                opcoes.Redis.Senha = senha;
                opcoes.Redis.PrefixoChaves = prefixo;
                opcoes.Redis.TtlSegundos = ttlSegundos;
                opcoes.Proxy.ProxiesConfiaveis = ["127.0.0.1", "::1"];
                opcoes.Cors.OrigensPermitidas = ["https://app.exemplo.test"];
                opcoes.RateLimit.CriacaoPermitLimit = 1000;
                opcoes.RateLimit.CriacaoRetryAfterSegundos = 60;
                opcoes.Fila.TempoMedioJobSegundos = 1;
                opcoes.Fila.RetryAfterPadraoSegundos = 1;
                ajustarApi?.Invoke(opcoes);
            });
        await app.StartAsync();
        var servidor = app.Services.GetRequiredService<Microsoft.AspNetCore.Hosting.Server.IServer>();
        var enderecos = servidor.Features.Get<IServerAddressesFeature>()!.Addresses;
        var urlBase = enderecos.First();

        var configTeste = ConexaoRedis.CriarConfiguracao(redisOpcoes, "ApiWebTestes");
        configTeste.AllowAdmin = true;
        var conexaoTeste = ConnectionMultiplexer.Connect(configTeste);
        var clienteBase = new HttpClient { BaseAddress = new Uri(urlBase), Timeout = TimeSpan.FromSeconds(60) };
        var ambiente = new AmbienteTeste
        {
            Prefixo = prefixo,
            UrlBase = urlBase,
            Api = app,
            Logs = logs,
            LogsErroWorker = new ConcurrentQueue<string>(),
            RedisOpcoes = redisOpcoes,
            Chaves = new ChavesRedis(prefixo),
            ConexaoTeste = conexaoTeste,
            Db = conexaoTeste.GetDatabase(),
            ClienteBase = clienteBase,
        };
        ambiente._clientes.Add(clienteBase);
        ambiente._workerEnv["GERATABLE_Redis__Host"] = host;
        ambiente._workerEnv["GERATABLE_Redis__Porta"] = porta.ToString(CultureInfo.InvariantCulture);
        ambiente._workerEnv["GERATABLE_Redis__Senha"] = senha;
        ambiente._workerEnv["GERATABLE_Redis__PrefixoChaves"] = prefixo;
        ambiente._workerEnv["GERATABLE_Redis__TtlSegundos"] = ttlSegundos.ToString(CultureInfo.InvariantCulture);
        ambiente._workerEnv["GERATABLE_Fila__TempoMedioJobSegundos"] = "1";
        ambiente._workerEnv["GERATABLE_Motor__Executavel"] = "dotnet";
        ambiente._workerEnv["GERATABLE_Motor__CaminhoDll"] = CaminhoMotorCli();
        ambiente._workerEnv["GERATABLE_Motor__Threads"] = "4";
        ambiente._workerEnv["GERATABLE_Motor__IntervaloPollingMs"] = "25";
        ajustarWorkerEnv?.Invoke(ambiente._workerEnv);
        if (iniciarWorker)
        {
            await ambiente.IniciarWorkerAsync();
        }
        return ambiente;
    }

    public async Task IniciarWorkerAsync()
    {
        if (_workerProcesso is not null && !_workerProcesso.HasExited) return;
        var info = new ProcessStartInfo
        {
            FileName = "dotnet",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            WorkingDirectory = RaizRepositorio(),
        };
        info.ArgumentList.Add(CaminhoTrabalhadorDll());
        foreach (var par in _workerEnv) info.Environment[par.Key] = par.Value;
        var processo = Process.Start(info) ?? throw new InvalidOperationException("Falha ao iniciar o trabalhador.");
        _workerProcesso = processo;
        _ = Task.Run(async () =>
        {
            try
            {
                while (await processo.StandardOutput.ReadLineAsync() is { } linha)
                    Logs.Escrever(linha);
            }
            catch (Exception)
            {
            }
        });
        _ = Task.Run(async () =>
        {
            try
            {
                while (await processo.StandardError.ReadLineAsync() is { } linha)
                    LogsErroWorker.Enqueue(linha);
            }
            catch (Exception)
            {
            }
        });
        await Task.Delay(150);
    }

    public HttpClient CriarCliente(string? ipEncaminhado = null)
    {
        var cliente = new HttpClient
        {
            BaseAddress = new Uri(UrlBase),
            Timeout = TimeSpan.FromSeconds(60),
        };
        if (!string.IsNullOrEmpty(ipEncaminhado))
            cliente.DefaultRequestHeaders.Add("X-Forwarded-For", ipEncaminhado);
        _clientes.Add(cliente);
        return cliente;
    }

    public static string RaizRepositorio()
    {
        var diretorio = new DirectoryInfo(AppContext.BaseDirectory);
        while (diretorio is not null)
        {
            if (File.Exists(Path.Combine(diretorio.FullName, "benchmarks", "cenarios", "01_escola_pequena_referencia.grade.json")))
                return diretorio.FullName;
            diretorio = diretorio.Parent;
        }
        throw new InvalidOperationException("Raiz do repositório não encontrada.");
    }

    public static string CaminhoCenario(string arquivo) =>
        Path.Combine(RaizRepositorio(), "benchmarks", "cenarios", arquivo);

    public static string CaminhoMotorCli()
    {
        var configuracao = "Release";
        var diretorio = new DirectoryInfo(AppContext.BaseDirectory);
        while (diretorio is not null)
        {
            if (diretorio.Name is "Release" or "Debug")
            {
                configuracao = diretorio.Name;
                break;
            }
            diretorio = diretorio.Parent;
        }
        var raiz = RaizRepositorio();
        var release = Path.Combine(raiz, "api", "src", "MotorCli", "bin", "Release", "net10.0", "MotorCli.dll");
        if (File.Exists(release)) return release;
        var debug = Path.Combine(raiz, "api", "src", "MotorCli", "bin", "Debug", "net10.0", "MotorCli.dll");
        if (File.Exists(debug)) return debug;
        throw new FileNotFoundException("MotorCli.dll não encontrado.", release);
    }

    public static string CaminhoApiWebDll()
    {
        var raiz = RaizRepositorio();
        var release = Path.Combine(raiz, "api", "src", "ApiWeb", "bin", "Release", "net10.0", "ApiWeb.dll");
        if (File.Exists(release)) return release;
        var debug = Path.Combine(raiz, "api", "src", "ApiWeb", "bin", "Debug", "net10.0", "ApiWeb.dll");
        if (File.Exists(debug)) return debug;
        throw new FileNotFoundException("ApiWeb.dll não encontrado.", release);
    }

    public static string CaminhoTrabalhadorDll()
    {
        var raiz = RaizRepositorio();
        var release = Path.Combine(raiz, "api", "src", "TrabalhadorOtimizacao", "bin", "Release", "net10.0", "TrabalhadorOtimizacao.dll");
        if (File.Exists(release)) return release;
        var debug = Path.Combine(raiz, "api", "src", "TrabalhadorOtimizacao", "bin", "Debug", "net10.0", "TrabalhadorOtimizacao.dll");
        if (File.Exists(debug)) return debug;
        throw new FileNotFoundException("TrabalhadorOtimizacao.dll não encontrado.", release);
    }

    public static ProjetoGrade LerProjeto(string arquivo) =>
        ContratoJson.Ler<ProjetoGrade>(File.ReadAllText(CaminhoCenario(arquivo)));

    public static string CenarioId(string arquivo) => arquivo switch
    {
        "01_escola_pequena_referencia.grade.json" => "cenario_01_referencia",
        "02_escola_media_multiturno.grade.json" => "cenario_02_multiturno",
        "03_tempo_integral_tecnico.grade.json" => "cenario_03_integral",
        "04_turnos_duracoes_diferentes.grade.json" => "cenario_04_turnos",
        "05_escola_grande_estresse_vps.grade.json" => "cenario_05_estresse",
        "06_inviavel_iis_combinatorio.grade.json" => "cenario_06_iis",
        "07_perturbacao_minima_meio_semestre.grade.json" => "cenario_07_perturbacao_abril",
        "08_catalogo_completo_regras.grade.json" => "cenario_08_catalogo",
        _ => throw new KeyNotFoundException(arquivo),
    };

    public static RequisicaoOtimizacao ProjetarRequisicao(string arquivoCenario)
    {
        var projeto = LerProjeto(arquivoCenario);
        var cenarioId = CenarioId(arquivoCenario);
        var cenario = projeto.Cenarios.Single(c => c.Id == cenarioId);
        IReadOnlyList<Alocacao>? alocacoesBase = null;
        if (cenario.Perturbacao.Ativa && cenario.Perturbacao.IdCenarioBase is not null)
        {
            alocacoesBase = projeto.Cenarios.Single(c => c.Id == cenario.Perturbacao.IdCenarioBase).Resultado?.Alocacoes;
        }
        return new RequisicaoOtimizacao
        {
            VersaoEsquema = projeto.VersaoEsquema,
            Calendario = projeto.Calendario,
            Entidades = projeto.Entidades,
            MatrizCurricular = projeto.MatrizCurricular,
            Restricoes = projeto.Restricoes,
            OpcoesOtimizador = cenario.OpcoesOtimizador,
            Travas = cenario.Travas,
            Perturbacao = cenario.Perturbacao,
            AlocacoesBase = alocacoesBase,
        };
    }

    public static RequisicaoOtimizacao Requisicao01(int limiteSegundos = 5) =>
        ProjetarRequisicao("01_escola_pequena_referencia.grade.json") with
        {
            OpcoesOtimizador = ProjetarRequisicao("01_escola_pequena_referencia.grade.json").OpcoesOtimizador with
            {
                LimiteTempoSegundos = limiteSegundos,
            },
        };

    public static StringContent JsonContent(object corpo) =>
        new(JsonSerializer.Serialize(corpo, ContratoJson.Opcoes), Encoding.UTF8, "application/json");

    public static async Task<JsonElement> LerJsonAsync(HttpResponseMessage resposta)
    {
        var texto = await resposta.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(texto);
        return doc.RootElement.Clone();
    }

    public async Task CancelarTodasAsChavesAsync()
    {
        var servidor = ConexaoTeste.GetServer(RedisOpcoes.Host, RedisOpcoes.Porta);
        var chaves = servidor.Keys(database: 0, pattern: $"{Prefixo}:*", pageSize: 100).ToArray();
        if (chaves.Length > 0) await Db.KeyDeleteAsync(chaves);
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var cliente in _clientes) cliente.Dispose();
        try
        {
            if (_workerProcesso is not null)
            {
                if (!_workerProcesso.HasExited)
                {
                    _workerProcesso.Kill(entireProcessTree: true);
                    await _workerProcesso.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5));
                }
                _workerProcesso.Dispose();
            }
        }
        catch (Exception)
        {
        }
        try
        {
            await Api.StopAsync(TimeSpan.FromSeconds(5));
        }
        catch (Exception)
        {
        }
        await Api.DisposeAsync();
        ConexaoTeste.Dispose();
    }
}
