// Parada graciosa pela API, watchdog, cancelamento forçado e fila após falha.
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Text.Json;
using AuditoriaIndependente;
using ContratosCompartilhados;
using Xunit.Abstractions;

namespace ApiWeb.Testes;

public sealed class ParadaWatchdogTestes
{
    private readonly ITestOutputHelper _saida;

    public ParadaWatchdogTestes(ITestOutputHelper saida)
    {
        _saida = saida;
    }

    [Fact]
    public async Task ParadaGraciosaPelaApiNoCenario02EncerraEmMenosDeUmSegundo()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 45,
            ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.ProjetarRequisicao("02_escola_media_multiturno.grade.json") with
        {
            OpcoesOtimizador = AmbienteTeste.ProjetarRequisicao("02_escola_media_multiturno.grade.json").OpcoesOtimizador with
            {
                LimiteTempoSegundos = 45,
            },
        };
        var (id, token, _) = await OperacoesTeste.SubmeterComSucessoAsync(
            ambiente.CriarCliente(), requisicao, "203.0.113.61");

        await using var sse = await LeitorSse.AbrirAsync(
            ambiente.CriarCliente(), $"/api/otimizacoes/{id}/eventos", token);
        await OperacoesTeste.AguardarEventoAsync(sse, e => e.Evento == "progresso", TimeSpan.FromSeconds(30));
        await Task.Delay(100);
        var cronometro = Stopwatch.StartNew();
        var (statusParada, corpoParada) = await OperacoesTeste.PararAsync(cliente, id, token);
        Assert.Equal(HttpStatusCode.Accepted, statusParada);
        Assert.True(corpoParada!.Value.GetProperty("paradaSolicitada").GetBoolean());

        var eventos = new List<EventoSse>();
        while (true)
        {
            var evento = await sse.ProximoAsync(TimeSpan.FromSeconds(5));
            Assert.NotNull(evento);
            eventos.Add(evento!);
            if (evento!.Evento is "concluido" or "cancelado" or "erro" or "tempo_esgotado") break;
        }
        cronometro.Stop();
        _saida.WriteLine($"PARADA_GRACIOSA_API_MS={cronometro.ElapsedMilliseconds}");
        Assert.True(cronometro.ElapsedMilliseconds < 1_000,
            $"Parada graciosa pela API levou {cronometro.ElapsedMilliseconds} ms.");
        Assert.Equal("cancelado", eventos[^1].Evento);
        Assert.True(eventos[^1].Json.TryGetProperty("resultado", out var resultadoEl));
        var resultado = ContratoJson.Ler<ResultadoOtimizacao>(resultadoEl.GetRawText());
        Assert.Equal(StatusResultado.Cancelado, resultado.Status);
        Assert.NotEmpty(resultado.Alocacoes);
        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
        Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
        Assert.Equal(resultado.Metricas.CustoTotal, relatorio.CustoTotal);
        Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Requisicao(id)));
    }

    private static (string Diretorio, string Script, string Marca, string Pid) CriarScriptAtraso(bool ignorarSigterm)
    {
        var dir = Path.Combine(Path.GetTempPath(), "geratable-worker-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        var script = Path.Combine(dir, "stub.sh");
        var marca = Path.Combine(dir, "executado");
        var pid = Path.Combine(dir, "pid");
        var real = AmbienteTeste.CaminhoMotorCli();
        var trap = ignorarSigterm ? "trap '' TERM INT\n" : "trap '' TERM\n";
        var conteudo = $"""
            #!/bin/sh
            if [ ! -f "{marca}" ]; then
              touch "{marca}"
              echo $$ > "{pid}"
              {trap}sleep 30
              exit 0
            fi
            exec dotnet "{real}" "$@"
            """;
        File.WriteAllText(script, conteudo);
        return (dir, script, marca, pid);
    }

    [Fact]
    public async Task WatchdogMataProcessoTravaDevolveFilaEProximoJobConclui()
    {
        const int limiteJobWatchdog = 1;
        const int limiteJobSeguinte = 5;
        const int graciosidadeWatchdog = 5;
        var scriptInfo = CriarScriptAtraso(ignorarSigterm: false);
        try
        {
            await using var ambiente = await AmbienteTeste.CriarAsync(
                ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 5,
                ajustarWorkerEnv: env =>
                {
                    env["GERATABLE_Motor__Executavel"] = "/bin/sh";
                    env["GERATABLE_Motor__CaminhoDll"] = scriptInfo.Script;
                    env["GERATABLE_Motor__WatchdogGraciosidadeSegundos"] = graciosidadeWatchdog.ToString(CultureInfo.InvariantCulture);
                    env["GERATABLE_Motor__CancelamentoGraciosidadeSegundos"] = "1";
                },
                iniciarWorker: false,
                ttlSegundos: 60);
            var requisicaoWatchdog = AmbienteTeste.Requisicao01(limiteSegundos: limiteJobWatchdog);
            var requisicaoJobSeguinte = AmbienteTeste.Requisicao01(limiteSegundos: limiteJobSeguinte);
            var job1 = await OperacoesTeste.SubmeterComSucessoAsync(
                ambiente.CriarCliente(), requisicaoWatchdog, "203.0.113.62");
            var job2 = await OperacoesTeste.SubmeterComSucessoAsync(
                ambiente.CriarCliente(), requisicaoJobSeguinte, "203.0.113.63");
            var estadoInicial1 = (await ambiente.Db.HashGetAllAsync(ambiente.Chaves.Job(job1.Id)))
                .ToDictionary(e => e.Name.ToString(), e => e.Value.ToString());
            var pttlTravaIp = await ambiente.Db.KeyTimeToLiveAsync(ambiente.Chaves.IpAtivo(estadoInicial1["ipHash"]));
            Assert.NotNull(pttlTravaIp);
            Assert.InRange(pttlTravaIp!.Value.TotalSeconds, 1, 900);
            var cronometroJob1 = Stopwatch.StartNew();
            await ambiente.IniciarWorkerAsync();
            var limiteAtivo = DateTimeOffset.UtcNow.AddSeconds(5);
            while (DateTimeOffset.UtcNow < limiteAtivo)
            {
                var valorAtivo = await ambiente.Db.StringGetAsync(ambiente.Chaves.JobAtivo);
                if (valorAtivo.HasValue && valorAtivo.ToString() == job1.Id) break;
                await Task.Delay(20);
            }
            Assert.Equal(job1.Id, (await ambiente.Db.StringGetAsync(ambiente.Chaves.JobAtivo)).ToString());
            var pttlAtivo = await ambiente.Db.KeyTimeToLiveAsync(ambiente.Chaves.JobAtivo);
            Assert.NotNull(pttlAtivo);
            var ttlAtivoEsperadoMaximo = limiteJobWatchdog + graciosidadeWatchdog + 5;
            Assert.InRange(pttlAtivo!.Value.TotalSeconds, 1, ttlAtivoEsperadoMaximo + 1);

            var eventos1 = await OperacoesTeste.ColetarEventosAteTerminalAsync(
                ambiente.CriarCliente(), job1.Id, job1.Token, TimeSpan.FromSeconds(20));
            cronometroJob1.Stop();
            _saida.WriteLine($"WATCHDOG_JOB1_MS={cronometroJob1.ElapsedMilliseconds}");
            Assert.Equal("tempo_esgotado", eventos1[^1].Evento);
            Assert.Equal("watchdog", eventos1[^1].Json.GetProperty("codigoErro").GetString());
            Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Requisicao(job1.Id)));
            var estado1 = (await ambiente.Db.HashGetAllAsync(ambiente.Chaves.Job(job1.Id)))
                .ToDictionary(e => e.Name.ToString(), e => e.Value.ToString());
            Assert.Equal("tempo_esgotado", estado1["situacao"]);
            Assert.Equal("watchdog", estado1["codigoErro"]);
            Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.IpAtivo(estado1["ipHash"])));

            var pid = int.Parse(File.ReadAllText(scriptInfo.Pid).Trim(), CultureInfo.InvariantCulture);
            var limite = DateTimeOffset.UtcNow.AddSeconds(3);
            while (DateTimeOffset.UtcNow < limite && Directory.Exists($"/proc/{pid}"))
                await Task.Delay(50);
            Assert.False(Directory.Exists($"/proc/{pid}"), "Processo travado deveria ter sido encerrado pelo watchdog.");

            var cronometroJob2 = Stopwatch.StartNew();
            var eventos2 = await OperacoesTeste.ColetarEventosAteTerminalAsync(
                ambiente.CriarCliente(), job2.Id, job2.Token, TimeSpan.FromSeconds(30));
            cronometroJob2.Stop();
            _saida.WriteLine($"WATCHDOG_JOB2_MS={cronometroJob2.ElapsedMilliseconds}");
            Assert.Equal("concluido", eventos2[^1].Evento);
            var resultado2 = ContratoJson.Ler<ResultadoOtimizacao>(
                eventos2[^1].Json.GetProperty("resultado").GetRawText());
            Assert.True(resultado2.Status is StatusResultado.Otimo or StatusResultado.Viavel);

            var limiteLog = DateTimeOffset.UtcNow.AddSeconds(3);
            JsonElement? registroWatchdog = null;
            while (DateTimeOffset.UtcNow < limiteLog && registroWatchdog is null)
            {
                foreach (var linha in ambiente.Logs.Linhas)
                {
                    using var doc = JsonDocument.Parse(linha);
                    if (doc.RootElement.TryGetProperty("evento", out var ev) && ev.GetString() == "job_finalizado" &&
                        doc.RootElement.TryGetProperty("idOtimizacao", out var idEl) && idEl.GetString() == job1.Id)
                    {
                        registroWatchdog = doc.RootElement.Clone();
                        break;
                    }
                }
                if (registroWatchdog is null) await Task.Delay(25);
            }
            Assert.NotNull(registroWatchdog);
            Assert.Equal("watchdog", registroWatchdog!.Value.GetProperty("codigoErro").GetString());
            Assert.True(registroWatchdog.Value.TryGetProperty("picoMemoriaMb", out var pico));
            Assert.True(pico.GetDouble() > 0);
        }
        finally
        {
            try { Directory.Delete(scriptInfo.Diretorio, recursive: true); } catch (Exception) { }
        }
    }

    [Fact]
    public async Task CancelamentoComSigtermIgnoradoMantemCanceladoComCodigoTecnico()
    {
        var scriptInfo = CriarScriptAtraso(ignorarSigterm: true);
        try
        {
            await using var ambiente = await AmbienteTeste.CriarAsync(
                ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 15,
                ajustarWorkerEnv: env =>
                {
                    env["GERATABLE_Motor__Executavel"] = "/bin/sh";
                    env["GERATABLE_Motor__CaminhoDll"] = scriptInfo.Script;
                    env["GERATABLE_Motor__WatchdogGraciosidadeSegundos"] = "15";
                    env["GERATABLE_Motor__CancelamentoGraciosidadeSegundos"] = "1";
                },
                iniciarWorker: false,
                ttlSegundos: 60);
            var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 10);
            var job = await OperacoesTeste.SubmeterComSucessoAsync(
                ambiente.CriarCliente(), requisicao, "203.0.113.64");
            await ambiente.IniciarWorkerAsync();
            await using var sse = await LeitorSse.AbrirAsync(
                ambiente.CriarCliente(), $"/api/otimizacoes/{job.Id}/eventos", job.Token);
            await OperacoesTeste.AguardarEventoAsync(sse, e => e.Evento == "executando", TimeSpan.FromSeconds(15));
            await Task.Delay(200);
            var (status, _) = await OperacoesTeste.PararAsync(ambiente.CriarCliente(), job.Id, job.Token);
            Assert.Equal(HttpStatusCode.Accepted, status);
            var terminal = await OperacoesTeste.AguardarEventoAsync(
                sse,
                e => e.Evento is "cancelado" or "erro" or "tempo_esgotado" or "concluido",
                TimeSpan.FromSeconds(10));
            Assert.Equal("cancelado", terminal.Evento);
            Assert.Equal("cancelamento_forcado", terminal.Json.GetProperty("codigoErro").GetString());
        }
        finally
        {
            try { Directory.Delete(scriptInfo.Diretorio, recursive: true); } catch (Exception) { }
        }
    }
}
