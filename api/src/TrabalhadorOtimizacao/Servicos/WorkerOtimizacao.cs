// Execução serial de um job por vez com MotorCli via stdin/stdout, cancelamento e watchdog.
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;
using ApiWeb.Infraestrutura.Redis.Compartilhado;
using ApiWeb.Servicos;
using ContratosCompartilhados;
using TrabalhadorOtimizacao.Configuracao;

namespace TrabalhadorOtimizacao.Servicos;

public sealed class WorkerOtimizacao : BackgroundService
{
    private const int Sigterm = 15;

    [DllImport("libc", SetLastError = true)]
    private static extern int kill(int pid, int sig);

    private readonly CoordenadorRedis _coordenador;
    private readonly OpcoesTrabalhador _opcoes;
    private readonly RegistradorTecnico _registrador;

    private sealed class CapturaSaida
    {
        public ResultadoOtimizacao? Resultado;
        public string? StatusTexto;
        public int? TempoMontagemMs;
        public int? TempoBuscaMs;
        public int? TempoTotalMs;
        public double? PicoMemoriaMb;
        public string? CodigoErroMotor;
    }

    public WorkerOtimizacao(CoordenadorRedis coordenador, OpcoesTrabalhador opcoes, RegistradorTecnico registrador)
    {
        _coordenador = coordenador;
        _opcoes = opcoes;
        _registrador = registrador;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            string? id = null;
            try
            {
                var iniciadoEm = DateTimeOffset.UtcNow;
                var ttlJobAtivoMs = CalcularTtlJobAtivoMs(_opcoes.Motor.LimiteTempoMaximoSegundos);
                id = await _coordenador.RetirarProximoAsync(
                    ttlJobAtivoMs,
                    _opcoes.Fila.TempoMedioJobSegundos,
                    iniciadoEm,
                    _opcoes.Motor.WatchdogGraciosidadeSegundos);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception)
            {
                await Task.Delay(_opcoes.Motor.IntervaloPollingMs, stoppingToken);
                continue;
            }

            if (string.IsNullOrEmpty(id))
            {
                try
                {
                    await Task.Delay(_opcoes.Motor.IntervaloPollingMs, stoppingToken);
                }
                catch (OperationCanceledException)
                {
                    break;
                }
                continue;
            }

            try
            {
                await ProcessarJobAsync(id, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                await FinalizarCancelamentoDeEmergenciaAsync(id);
            }
            catch (Exception)
            {
                await FinalizarErroAsync(id, "erro_worker");
            }
        }
    }

    private int CalcularTtlJobAtivoMs(int limiteSegundos)
    {
        var segundos = Math.Min(
            _opcoes.Redis.TtlSegundos,
            limiteSegundos + _opcoes.Motor.WatchdogGraciosidadeSegundos + 5);
        return Math.Max(1, segundos) * 1000;
    }

    private async Task ProcessarJobAsync(string id, CancellationToken stoppingToken)
    {
        var estado = await _coordenador.ObterEstadoAsync(id);
        if (estado is null) return;
        if (estado.Situacao == SituacoesJob.Cancelado)
            return;
        if (estado.Situacao != SituacoesJob.Executando)
        {
            await FinalizarErroAsync(id, "estado_invalido");
            return;
        }

        var requisicaoJson = await _coordenador.ObterRequisicaoAsync(id);
        if (string.IsNullOrEmpty(requisicaoJson))
        {
            await FinalizarErroAsync(id, CodigosErroRedis.RequisicaoAusente);
            return;
        }

        var cancelado = 0;
        using var ctsLocal = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        AssinaturaRedis? assinaturaCancelamento = null;
        try
        {
            assinaturaCancelamento = await _coordenador.AssinarAsync(
                _coordenador.CanalCancelamento(id),
                _ =>
                {
                    Interlocked.Exchange(ref cancelado, 1);
                    try { ctsLocal.Cancel(); } catch (ObjectDisposedException) { }
                });

            if (Volatile.Read(ref cancelado) == 1 || await _coordenador.ParadaSolicitadaAsync(id))
            {
                await FinalizarCanceladoSemProcessoAsync(id, estado);
                return;
            }

            var limiteSegundos = Math.Clamp(
                estado.LimiteTempoSegundos,
                1,
                Math.Min(180, _opcoes.Motor.LimiteTempoMaximoSegundos));

            var psi = new ProcessStartInfo
            {
                FileName = _opcoes.Motor.Executavel,
                UseShellExecute = false,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
            };
            psi.ArgumentList.Add(_opcoes.Motor.CaminhoDll);
            psi.ArgumentList.Add("--threads");
            psi.ArgumentList.Add(_opcoes.Motor.Threads.ToString(CultureInfo.InvariantCulture));
            psi.ArgumentList.Add("--limite");
            psi.ArgumentList.Add(limiteSegundos.ToString(CultureInfo.InvariantCulture));
            psi.ArgumentList.Add("--resultado-no-evento");

            using var processo = new Process { StartInfo = psi };
            var captura = new CapturaSaida();
            DateTimeOffset inicioProcesso;
            try
            {
                if (!processo.Start())
                {
                    await FinalizarErroAsync(id, CodigosErroRedis.MotorNaoEncontrado);
                    return;
                }
                inicioProcesso = DateTimeOffset.UtcNow;
            }
            catch (Exception)
            {
                await FinalizarErroAsync(id, CodigosErroRedis.MotorNaoEncontrado);
                return;
            }

            _registrador.Registrar(new RegistroTecnico
            {
                Evento = "job_iniciado",
                IdOtimizacao = id,
                Situacao = SituacoesJob.Executando,
                TempoFilaMs = CalcularTempoFilaMs(estado),
                QtdTurmas = estado.QtdTurmas,
                QtdProfessores = estado.QtdProfessores,
                QtdEventos = estado.QtdEventos,
                QtdRegras = estado.QtdRegras,
                IpHash = estado.IpHash,
            });

            var tarefaStderr = DrenarStderrAsync(processo);
            var tarefaStdout = LerStdoutAsync(processo, id, captura);
            var tarefaStdin = EscreverStdinAsync(processo, requisicaoJson);

            var prazoLimite = inicioProcesso + TimeSpan.FromSeconds(limiteSegundos + _opcoes.Motor.WatchdogGraciosidadeSegundos);
            DateTimeOffset? prazoCancelamento = null;
            var sigtermEnviado = false;
            var motivoKill = string.Empty;
            double? picoAntesKill = null;

            var tarefaSaida = processo.WaitForExitAsync();
            while (!tarefaSaida.IsCompleted)
            {
                if (!sigtermEnviado && (Volatile.Read(ref cancelado) == 1 || stoppingToken.IsCancellationRequested))
                {
                    EnviarSigterm(processo.Id);
                    sigtermEnviado = true;
                    prazoCancelamento = DateTimeOffset.UtcNow + TimeSpan.FromSeconds(_opcoes.Motor.CancelamentoGraciosidadeSegundos);
                }

                var agora = DateTimeOffset.UtcNow;
                if (agora >= prazoLimite || (prazoCancelamento.HasValue && agora >= prazoCancelamento.Value))
                {
                    motivoKill = sigtermEnviado ? CodigosErroRedis.CancelamentoForcado : CodigosErroRedis.Watchdog;
                    picoAntesKill = MemoriaProcesso.LerRssMb(processo.Id);
                    MatarArvore(processo);
                    break;
                }
                await Task.WhenAny(tarefaSaida, Task.Delay(25));
            }

            if (!processo.HasExited)
            {
                motivoKill = string.IsNullOrEmpty(motivoKill)
                    ? (sigtermEnviado ? CodigosErroRedis.CancelamentoForcado : CodigosErroRedis.Watchdog)
                    : motivoKill;
                picoAntesKill ??= MemoriaProcesso.LerRssMb(processo.Id);
                MatarArvore(processo);
            }
            try
            {
                await processo.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5));
            }
            catch (Exception)
            {
            }
            try
            {
                await Task.WhenAll(tarefaStdin, tarefaStdout, tarefaStderr).WaitAsync(TimeSpan.FromSeconds(5));
            }
            catch (Exception)
            {
            }

            var (situacao, codigoErro, resultado) = DeterminarDesfecho(
                captura,
                motivoKill,
                sigtermEnviado || Volatile.Read(ref cancelado) == 1 || stoppingToken.IsCancellationRequested,
                processo.ExitCode);

            var evento = MontarEventoTerminal(id, situacao, codigoErro, resultado, captura, estado, picoAntesKill);
            var eventoJson = SerializacaoRedis.Serializar(evento);
            var resultadoJson = resultado is null ? null : ContratoJson.Serializar(resultado);
            int? tempoBusca = resultado?.Metricas.TempoBuscaMs ?? captura.TempoBuscaMs;
            var finalizado = await _coordenador.FinalizarAsync(
                id,
                situacao,
                resultadoJson,
                codigoErro,
                eventoJson,
                tempoBusca,
                DateTimeOffset.UtcNow);

            if (finalizado)
            {
                _registrador.Registrar(new RegistroTecnico
                {
                    Evento = "job_finalizado",
                    IdOtimizacao = id,
                    Situacao = situacao,
                    TempoFilaMs = CalcularTempoFilaMs(estado),
                    TempoMontagemMs = resultado?.Metricas.TempoMontagemMs ?? captura.TempoMontagemMs,
                    TempoBuscaMs = resultado?.Metricas.TempoBuscaMs ?? captura.TempoBuscaMs,
                    TempoTotalMs = resultado is null
                        ? captura.TempoTotalMs
                        : resultado.Metricas.TempoMontagemMs + resultado.Metricas.TempoBuscaMs,
                    PicoMemoriaMb = resultado?.Metricas.PicoMemoriaMb ?? captura.PicoMemoriaMb ?? picoAntesKill,
                    QtdTurmas = estado.QtdTurmas,
                    QtdProfessores = estado.QtdProfessores,
                    QtdEventos = estado.QtdEventos,
                    QtdRegras = estado.QtdRegras,
                    CodigoErro = codigoErro,
                    IpHash = estado.IpHash,
                });
            }
        }
        finally
        {
            if (assinaturaCancelamento is not null)
                await assinaturaCancelamento.DisposeAsync();
        }
    }

    private (string Situacao, string? CodigoErro, ResultadoOtimizacao? Resultado) DeterminarDesfecho(
        CapturaSaida captura,
        string motivoKill,
        bool cancelamentoSolicitado,
        int exitCode)
    {
        if (captura.Resultado is not null)
        {
            var status = captura.Resultado.Status;
            return status switch
            {
                StatusResultado.Cancelado => (SituacoesJob.Cancelado, null, captura.Resultado),
                StatusResultado.TempoEsgotadoSemSolucao => (SituacoesJob.TempoEsgotado, null, captura.Resultado),
                _ => (SituacoesJob.Concluido, null, captura.Resultado),
            };
        }
        if (!string.IsNullOrEmpty(captura.CodigoErroMotor))
            return (SituacoesJob.Erro, captura.CodigoErroMotor, null);
        if (motivoKill == CodigosErroRedis.CancelamentoForcado || cancelamentoSolicitado)
            return (SituacoesJob.Cancelado, CodigosErroRedis.CancelamentoForcado, null);
        if (motivoKill == CodigosErroRedis.Watchdog)
            return (SituacoesJob.TempoEsgotado, CodigosErroRedis.Watchdog, null);
        if (exitCode != 0)
            return (SituacoesJob.Erro, $"motor_codigo_{exitCode}", null);
        return (SituacoesJob.Erro, CodigosErroRedis.MotorSemResultado, null);
    }

    private static EventoOtimizacao MontarEventoTerminal(
        string id,
        string situacao,
        string? codigoErro,
        ResultadoOtimizacao? resultado,
        CapturaSaida captura,
        EstadoJobRedis estado,
        double? picoAntesKill)
    {
        var nomeEvento = situacao switch
        {
            SituacoesJob.Cancelado => NomesEventos.Cancelado,
            SituacoesJob.TempoEsgotado => NomesEventos.TempoEsgotado,
            SituacoesJob.Erro => NomesEventos.Erro,
            _ => NomesEventos.Concluido,
        };
        return new EventoOtimizacao
        {
            Evento = nomeEvento,
            IdOtimizacao = id,
            Situacao = situacao,
            CodigoErro = codigoErro,
            TempoFilaMs = CalcularTempoFilaMs(estado),
            TempoMontagemMs = resultado?.Metricas.TempoMontagemMs ?? captura.TempoMontagemMs,
            TempoBuscaMs = resultado?.Metricas.TempoBuscaMs ?? captura.TempoBuscaMs,
            TempoTotalMs = resultado is null
                ? captura.TempoTotalMs
                : resultado.Metricas.TempoMontagemMs + resultado.Metricas.TempoBuscaMs,
            PicoMemoriaMb = resultado?.Metricas.PicoMemoriaMb ?? captura.PicoMemoriaMb ?? picoAntesKill,
        };
    }

    private static int CalcularTempoFilaMs(EstadoJobRedis estado)
    {
        if (estado.CriadoEm is null || estado.IniciadoEm is null) return 0;
        return (int)Math.Max(0, (estado.IniciadoEm.Value - estado.CriadoEm.Value).TotalMilliseconds);
    }

    private async Task EscreverStdinAsync(Process processo, string requisicaoJson)
    {
        try
        {
            await processo.StandardInput.WriteAsync(requisicaoJson);
            await processo.StandardInput.FlushAsync();
        }
        catch (Exception)
        {
        }
        finally
        {
            try { processo.StandardInput.Close(); } catch (Exception) { }
        }
    }

    private static async Task DrenarStderrAsync(Process processo)
    {
        try
        {
            var buffer = new char[4096];
            while (await processo.StandardError.ReadAsync(buffer.AsMemory(0, buffer.Length)) > 0)
            {
            }
        }
        catch (Exception)
        {
        }
    }

    private async Task LerStdoutAsync(Process processo, string id, CapturaSaida captura)
    {
        try
        {
            while (true)
            {
                var linha = await processo.StandardOutput.ReadLineAsync();
                if (linha is null) break;
                if (string.IsNullOrWhiteSpace(linha)) continue;
                try
                {
                    using var doc = JsonDocument.Parse(linha);
                    var raiz = doc.RootElement;
                    if (!raiz.TryGetProperty("evento", out var eventoEl)) continue;
                    var nome = eventoEl.GetString();
                    switch (nome)
                    {
                        case "progresso":
                            await TratarProgressoAsync(id, raiz);
                            break;
                        case "concluido":
                            TratarConcluido(raiz, captura);
                            break;
                        case "erro":
                            captura.CodigoErroMotor = SanitizarCodigo(
                                raiz.TryGetProperty("codigo", out var codigoEl) ? codigoEl.GetString() : null);
                            break;
                    }
                }
                catch (JsonException)
                {
                    if (captura.CodigoErroMotor is null)
                        captura.CodigoErroMotor = "motor_ndjson_invalido";
                }
            }
        }
        catch (Exception)
        {
        }
    }

    private async Task TratarProgressoAsync(string id, JsonElement raiz)
    {
        double? ObterDouble(string nome) =>
            raiz.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? d : null;
        int? ObterInt(string nome) =>
            raiz.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : null;

        var progresso = new ProgressoJob
        {
            TempoMs = ObterDouble("tempoMs") ?? 0,
            NumeroSolucao = ObterInt("numeroSolucao") ?? 0,
            Objetivo = ObterDouble("objetivo"),
            MelhorLimite = ObterDouble("melhorLimite"),
            FolgaRelativa = ObterDouble("folgaRelativa"),
            JanelasTotais = ObterInt("janelasTotais"),
            EstagioPerturbacao = ObterInt("estagioPerturbacao"),
        };
        var evento = new EventoOtimizacao
        {
            Evento = NomesEventos.Progresso,
            IdOtimizacao = id,
            Situacao = SituacoesJob.Executando,
            TempoMs = progresso.TempoMs,
            NumeroSolucao = progresso.NumeroSolucao,
            Objetivo = progresso.Objetivo,
            MelhorLimite = progresso.MelhorLimite,
            FolgaRelativa = progresso.FolgaRelativa,
            JanelasTotais = progresso.JanelasTotais,
            EstagioPerturbacao = progresso.EstagioPerturbacao,
        };
        await _coordenador.RegistrarProgressoAsync(id, progresso, evento);
    }

    private static void TratarConcluido(JsonElement raiz, CapturaSaida captura)
    {
        double? ObterDouble(string nome) =>
            raiz.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? d : null;
        int? ObterInt(string nome) =>
            raiz.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : null;

        captura.StatusTexto = raiz.TryGetProperty("status", out var statusEl) ? statusEl.GetString() : null;
        captura.TempoMontagemMs = ObterInt("tempoMontagemMs");
        captura.TempoBuscaMs = ObterInt("tempoBuscaMs");
        captura.TempoTotalMs = ObterInt("tempoTotalMs");
        captura.PicoMemoriaMb = ObterDouble("picoMemoriaMb");
        JsonElement resultadoEl = default;
        var temResultado = false;
        if (raiz.TryGetProperty("resultadoNoEvento", out var resultadoNoEvento) &&
            resultadoNoEvento.ValueKind == JsonValueKind.Object)
        {
            resultadoEl = resultadoNoEvento;
            temResultado = true;
        }
        else if (raiz.TryGetProperty("resultado", out var resultadoDireto) &&
                 resultadoDireto.ValueKind == JsonValueKind.Object)
        {
            resultadoEl = resultadoDireto;
            temResultado = true;
        }
        if (temResultado)
        {
            try
            {
                captura.Resultado = ContratoJson.Ler<ResultadoOtimizacao>(resultadoEl.GetRawText());
            }
            catch (JsonException)
            {
                if (captura.CodigoErroMotor is null)
                    captura.CodigoErroMotor = CodigosErroRedis.MotorSemResultado;
            }
        }
    }

    private static string SanitizarCodigo(string? codigo)
    {
        if (string.IsNullOrWhiteSpace(codigo)) return "motor_erro";
        var permitido = new string(codigo.Where(c => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_').ToArray());
        if (permitido.Length == 0) return "motor_erro";
        return permitido.Length > 80 ? permitido[..80] : permitido;
    }

    private void EnviarSigterm(int pid)
    {
        try
        {
            if (OperatingSystem.IsLinux())
            {
                kill(pid, Sigterm);
            }
        }
        catch (Exception)
        {
        }
    }

    private static void MatarArvore(Process processo)
    {
        try
        {
            if (!processo.HasExited)
                processo.Kill(entireProcessTree: true);
        }
        catch (Exception)
        {
        }
    }

    private async Task FinalizarErroAsync(string id, string codigoErro)
    {
        try
        {
            var estado = await _coordenador.ObterEstadoAsync(id);
            if (estado is null) return;
            var evento = new EventoOtimizacao
            {
                Evento = NomesEventos.Erro,
                IdOtimizacao = id,
                Situacao = SituacoesJob.Erro,
                CodigoErro = codigoErro,
                TempoFilaMs = CalcularTempoFilaMs(estado),
            };
            var finalizado = await _coordenador.FinalizarAsync(
                id,
                SituacoesJob.Erro,
                null,
                codigoErro,
                SerializacaoRedis.Serializar(evento),
                null,
                DateTimeOffset.UtcNow);
            if (finalizado)
            {
                _registrador.Registrar(new RegistroTecnico
                {
                    Evento = "job_finalizado",
                    IdOtimizacao = id,
                    Situacao = SituacoesJob.Erro,
                    TempoFilaMs = CalcularTempoFilaMs(estado),
                    QtdTurmas = estado.QtdTurmas,
                    QtdProfessores = estado.QtdProfessores,
                    QtdEventos = estado.QtdEventos,
                    QtdRegras = estado.QtdRegras,
                    CodigoErro = codigoErro,
                    IpHash = estado.IpHash,
                });
            }
        }
        catch (Exception)
        {
        }
    }

    private async Task FinalizarCanceladoSemProcessoAsync(string id, EstadoJobRedis estado)
    {
        var evento = new EventoOtimizacao
        {
            Evento = NomesEventos.Cancelado,
            IdOtimizacao = id,
            Situacao = SituacoesJob.Cancelado,
            CodigoErro = "cancelado_antes_inicio",
            TempoFilaMs = CalcularTempoFilaMs(estado),
        };
        var finalizado = await _coordenador.FinalizarAsync(
            id,
            SituacoesJob.Cancelado,
            null,
            "cancelado_antes_inicio",
            SerializacaoRedis.Serializar(evento),
            null,
            DateTimeOffset.UtcNow);
        if (finalizado)
        {
            _registrador.Registrar(new RegistroTecnico
            {
                Evento = "job_finalizado",
                IdOtimizacao = id,
                Situacao = SituacoesJob.Cancelado,
                TempoFilaMs = CalcularTempoFilaMs(estado),
                QtdTurmas = estado.QtdTurmas,
                QtdProfessores = estado.QtdProfessores,
                QtdEventos = estado.QtdEventos,
                QtdRegras = estado.QtdRegras,
                CodigoErro = "cancelado_antes_inicio",
                IpHash = estado.IpHash,
            });
        }
    }

    private async Task FinalizarCancelamentoDeEmergenciaAsync(string id)
    {
        try
        {
            var estado = await _coordenador.ObterEstadoAsync(id);
            if (estado is null || SituacoesJob.EhTerminal(estado.Situacao)) return;
            var evento = new EventoOtimizacao
            {
                Evento = NomesEventos.Cancelado,
                IdOtimizacao = id,
                Situacao = SituacoesJob.Cancelado,
                CodigoErro = CodigosErroRedis.CancelamentoForcado,
            };
            await _coordenador.FinalizarAsync(
                id,
                SituacoesJob.Cancelado,
                null,
                CodigosErroRedis.CancelamentoForcado,
                SerializacaoRedis.Serializar(evento),
                null,
                DateTimeOffset.UtcNow);
        }
        catch (Exception)
        {
        }
    }
}
