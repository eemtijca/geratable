// Rotas HTTP, SSE, snapshot, parada, saúde e métricas da ApiWeb.
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using ApiWeb.Configuracao;
using ApiWeb.Infraestrutura.Redis.Compartilhado;
using ApiWeb.Servicos;
using ContratosCompartilhados;
using Microsoft.AspNetCore.Http.Features;

namespace ApiWeb.Http;

public static class Endpoints
{
    private static void DefinirCodigoTecnico(HttpContext contexto, string codigo) =>
        contexto.Items["codigoErroTecnico"] = codigo;

    private static string? ObterToken(HttpRequest requisicao)
    {
        var token = requisicao.Headers["X-Token-Otimizacao"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(token))
        {
            var autorizacao = requisicao.Headers.Authorization.FirstOrDefault();
            if (autorizacao is not null && autorizacao.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                token = autorizacao["Bearer ".Length..].Trim();
        }
        return string.IsNullOrWhiteSpace(token) ? null : token;
    }

    private static bool TokenEmQuery(HttpRequest requisicao) =>
        requisicao.Query.ContainsKey("token") ||
        requisicao.Query.ContainsKey("tokenAcesso") ||
        requisicao.Query.ContainsKey("access_token");

    private static string? ExtrairTokenQuery(HttpContext contexto) => ObterToken(contexto.Request);

    private static IResult Erro(HttpContext contexto, int status, string codigo, string mensagem, IReadOnlyList<string>? problemas = null)
    {
        DefinirCodigoTecnico(contexto, codigo);
        return RespostaHttp.Erro(contexto, status, codigo, mensagem, problemas);
    }

    private sealed record Acesso(
        EstadoJobRedis? Estado,
        IResult? Erro);

    private static async Task<Acesso> ValidarAcessoAsync(
        HttpContext contexto,
        string id,
        CoordenadorRedis coordenador)
    {
        if (TokenEmQuery(contexto.Request))
        {
            return new Acesso(null, Erro(contexto, StatusCodes.Status400BadRequest, "token_em_query_proibido",
                "O token efêmero deve ser enviado somente por cabeçalho HTTP."));
        }
        var token = ExtrairTokenQuery(contexto);
        if (string.IsNullOrEmpty(token))
        {
            return new Acesso(null, Erro(contexto, StatusCodes.Status401Unauthorized, "token_ausente",
                "Token efêmero ausente no cabeçalho X-Token-Otimizacao."));
        }
        if (!CriptografiaToken.IdValido(id))
        {
            return new Acesso(null, Erro(contexto, StatusCodes.Status404NotFound, "otimizacao_nao_encontrada",
                "Otimização não encontrada ou expirada."));
        }
        var estado = await coordenador.ObterEstadoAsync(id);
        if (estado is null)
        {
            return new Acesso(null, Erro(contexto, StatusCodes.Status404NotFound, "otimizacao_nao_encontrada",
                "Otimização não encontrada ou expirada."));
        }
        if (!CriptografiaToken.CompararToken(token, estado.TokenHash))
        {
            return new Acesso(null, Erro(contexto, StatusCodes.Status401Unauthorized, "token_invalido",
                "Token efêmero inválido para esta otimização."));
        }
        return new Acesso(estado, null);
    }

    private static async Task<IResult> Criar(
        HttpContext contexto,
        CoordenadorRedis coordenador,
        OpcoesApiWeb opcoes,
        HashIpServico hashIp,
        IBarreiraAntiBot barreiraAntiBot,
        RegistradorTecnico registrador)
    {
        var corpo = await CorpoRequisicao.LerJsonAsync(contexto, opcoes.Limites);
        if (corpo.Json is null)
        {
            return Erro(contexto, corpo.StatusErro, corpo.CodigoErro!, corpo.Mensagem!);
        }
        string jsonNormalizado;
        try
        {
            jsonNormalizado = NormalizadorLimiteTempo.Normalizar(corpo.Json, opcoes.Tempo.LimiteTempoMaximoSegundos);
        }
        catch (ErroRequisicaoHttp ex)
        {
            return Erro(contexto, StatusCodes.Status400BadRequest, ex.Codigo, ex.Message);
        }

        RequisicaoOtimizacao requisicao;
        try
        {
            requisicao = ContratoJson.Ler<RequisicaoOtimizacao>(jsonNormalizado);
        }
        catch (JsonException)
        {
            return Erro(contexto, StatusCodes.Status400BadRequest, "json_invalido",
                "O JSON não segue estritamente o contrato RequisicaoOtimizacao versão 1.");
        }

        var errosSemanticos = ValidadorLimitesSemanticos.Validar(requisicao, opcoes.Limites);
        if (errosSemanticos.Count > 0)
        {
            return Erro(contexto, StatusCodes.Status400BadRequest, "limite_semantico_excedido",
                "A requisição excede os tetos semânticos permitidos.", errosSemanticos.Take(50).ToList());
        }

        var errosContrato = ValidadorContrato.Validar(requisicao);
        if (errosContrato.Count > 0)
        {
            return Erro(contexto, StatusCodes.Status400BadRequest, "validacao",
                "A requisição não passou na validação estrutural e referencial.", errosContrato.Take(50).ToList());
        }

        var limite = Math.Min(requisicao.OpcoesOtimizador.LimiteTempoSegundos, opcoes.Tempo.LimiteTempoMaximoSegundos);
        if (limite != requisicao.OpcoesOtimizador.LimiteTempoSegundos)
        {
            requisicao = requisicao with
            {
                OpcoesOtimizador = requisicao.OpcoesOtimizador with { LimiteTempoSegundos = limite },
            };
        }

        var verificacaoAntiBot = await barreiraAntiBot.ValidarAsync(contexto, contexto.RequestAborted);
        if (!verificacaoAntiBot.Permitido)
        {
            contexto.Response.Headers.RetryAfter = opcoes.Fila.RetryAfterPadraoSegundos.ToString(CultureInfo.InvariantCulture);
            return Erro(contexto, StatusCodes.Status429TooManyRequests,
                verificacaoAntiBot.CodigoErro ?? "desafio_anti_bot",
                "Verificação anti-abuso necessária para criar novas otimizações.");
        }

        var id = CriptografiaToken.GerarId();
        var token = CriptografiaToken.GerarToken();
        var tokenHash = CriptografiaToken.HashTokenHex(token);
        var ipHash = hashIp.ObterHash(contexto);
        var qtdTurmas = requisicao.Entidades.Turmas.Count;
        var qtdProfessores = requisicao.Entidades.Professores.Count;
        var qtdEventos = requisicao.MatrizCurricular.Count;
        var qtdRegras = requisicao.Restricoes.RegrasPersonalizadas.Count;
        var jsonRequisicao = ContratoJson.Serializar(requisicao);
        var ttlTravaIpMs = opcoes.Tempo.CalcularTtlTravaIpMs(opcoes.Redis);

        var enfileiramento = await coordenador.EnfileirarAsync(
            id,
            ipHash,
            tokenHash,
            jsonRequisicao,
            qtdTurmas,
            qtdProfessores,
            qtdEventos,
            qtdRegras,
            limite,
            opcoes.Fila.MaximaPendentes,
            ttlTravaIpMs,
            opcoes.Fila.TempoMedioJobSegundos,
            DateTimeOffset.UtcNow);

        if (enfileiramento.Resultado == ResultadoEnfileiramento.LimitadoPorIp)
        {
            contexto.Response.Headers.RetryAfter = opcoes.Fila.RetryAfterPadraoSegundos.ToString(CultureInfo.InvariantCulture);
            return Erro(contexto, StatusCodes.Status429TooManyRequests, CodigosErroRedis.LimitadoPorIp,
                "Este IP já possui uma otimização ativa ou aguardando na fila.");
        }
        if (enfileiramento.Resultado == ResultadoEnfileiramento.FilaCheia)
        {
            var espera = Math.Max(1, enfileiramento.TempoEstimadoEsperaSegundos);
            contexto.Response.Headers.RetryAfter = espera.ToString(CultureInfo.InvariantCulture);
            return Erro(contexto, StatusCodes.Status429TooManyRequests, CodigosErroRedis.FilaCheia,
                "A fila global de otimizações está cheia; tente novamente em instantes.");
        }

        registrador.Registrar(new RegistroTecnico
        {
            Evento = "job_enfileirado",
            IdOtimizacao = id,
            Situacao = SituacoesJob.NaFila,
            QtdTurmas = qtdTurmas,
            QtdProfessores = qtdProfessores,
            QtdEventos = qtdEventos,
            QtdRegras = qtdRegras,
            IpHash = ipHash,
        });

        var resposta = new RespostaCriacao(
            id,
            token,
            SituacoesJob.NaFila,
            enfileiramento.PosicaoFila,
            enfileiramento.TempoEstimadoEsperaSegundos,
            new UrlsOtimizacao(
                $"/api/otimizacoes/{id}/eventos",
                $"/api/otimizacoes/{id}",
                $"/api/otimizacoes/{id}/parar"));
        return RespostaHttp.Json(contexto, StatusCodes.Status202Accepted, resposta);
    }

    private static long? LerLastEventId(HttpRequest requisicao)
    {
        var valor = requisicao.Headers["Last-Event-ID"].FirstOrDefault();
        if (string.IsNullOrWhiteSpace(valor)) return null;
        var parte = valor.Split('-', 2)[0];
        return long.TryParse(parte, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seq) && seq >= 0 ? seq : -1;
    }

    private static async Task<JsonDocument?> ObterProgressoAsync(EstadoJobRedis estado)
    {
        if (string.IsNullOrWhiteSpace(estado.UltimoProgressoJson)) return null;
        try
        {
            return JsonDocument.Parse(estado.UltimoProgressoJson);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static async Task<IResult> Eventos(
        HttpContext contexto,
        string id,
        CoordenadorRedis coordenador,
        OpcoesApiWeb opcoes,
        ControleSseServico controleSse,
        HashIpServico hashIp,
        CancellationToken cancellationToken)
    {
        var acesso = await ValidarAcessoAsync(contexto, id, coordenador);
        if (acesso.Erro is not null) return acesso.Erro;
        var estadoAtual = acesso.Estado!;

        var leaseSse = controleSse.TentarAdquirir(hashIp.ObterHash(contexto));
        if (!leaseSse.IsAcquired)
        {
            contexto.Response.Headers.RetryAfter = opcoes.RateLimit.SseRetryAfterSegundos.ToString(CultureInfo.InvariantCulture);
            return Erro(contexto, StatusCodes.Status429TooManyRequests, "limite_sse_excedido",
                "Limite de conexões SSE simultâneas excedido para este endereço.");
        }
        using var _ = leaseSse;

        var lastEventId = LerLastEventId(contexto.Request);
        if (lastEventId == -1)
        {
            return Erro(contexto, StatusCodes.Status400BadRequest, "last_event_id_invalido",
                "O cabeçalho Last-Event-ID deve conter um identificador sequencial válido.");
        }
        var ultimaSequencia = lastEventId ?? 0;

        contexto.Response.StatusCode = StatusCodes.Status200OK;
        contexto.Response.ContentType = "text/event-stream; charset=utf-8";
        contexto.Response.Headers.CacheControl = "no-cache, no-store, no-transform";
        contexto.Response.Headers["X-Accel-Buffering"] = "no";
        var feature = contexto.Features.Get<IHttpResponseBodyFeature>();
        feature?.DisableBuffering();

        var canal = Channel.CreateUnbounded<string>(new UnboundedChannelOptions
        {
            SingleReader = true,
            SingleWriter = false,
        });
        await using var assinatura = await coordenador.AssinarAsync(
            coordenador.CanalEventos(id),
            mensagem => canal.Writer.TryWrite(mensagem));

        using var ctsBase = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, contexto.RequestAborted);
        var ct = ctsBase.Token;
        using var duracaoMaxima = CancellationTokenSource.CreateLinkedTokenSource(ct);
        duracaoMaxima.CancelAfter(TimeSpan.FromSeconds(opcoes.Redis.TtlSegundos));
        var ctStream = duracaoMaxima.Token;

        try
        {
            await contexto.Response.WriteAsync($"retry: {opcoes.Sse.RetryMs.ToString(CultureInfo.InvariantCulture)}\n\n", ctStream);
            await contexto.Response.Body.FlushAsync(ctStream);

            async Task<bool> EnviarEventoAsync(string idEvento, string jsonEvento, long sequencia)
            {
                if (sequencia <= ultimaSequencia) return false;
                using var doc = JsonDocument.Parse(jsonEvento);
                var nomeEvento = doc.RootElement.TryGetProperty("evento", out var ev) ? ev.GetString() ?? "message" : "message";
                var terminal = nomeEvento is NomesEventos.Concluido or NomesEventos.Cancelado or NomesEventos.Erro or NomesEventos.TempoEsgotado;
                if (terminal)
                {
                    var resultado = await coordenador.ObterResultadoAsync(id);
                    if (!string.IsNullOrEmpty(resultado))
                    {
                        jsonEvento = SerializacaoRedis.EnriquecerEventoComResultado(jsonEvento, resultado);
                    }
                }
                var bloco = $"id: {idEvento}\nevent: {nomeEvento}\ndata: {jsonEvento}\n\n";
                await contexto.Response.WriteAsync(bloco, ctStream);
                await contexto.Response.Body.FlushAsync(ctStream);
                ultimaSequencia = sequencia;
                return terminal;
            }

            var historico = await coordenador.ObterEventosAsync(id);
            var terminou = false;
            foreach (var evento in historico)
            {
                if (evento.Sequencia <= ultimaSequencia) continue;
                if (await EnviarEventoAsync(evento.Id, evento.Json, evento.Sequencia))
                {
                    terminou = true;
                    break;
                }
            }
            if (terminou)
            {
                return Results.Empty;
            }

            if (estadoAtual.Situacao != SituacoesJob.NaFila && estadoAtual.Situacao != SituacoesJob.Executando &&
                !terminou && historico.Count == 0)
            {
                // Estado terminal sem histórico disponível: encerra com evento sintético e resultado.
                var evento = SerializacaoRedis.EventoSimples(
                    estadoAtual.Situacao switch
                    {
                        SituacoesJob.Cancelado => NomesEventos.Cancelado,
                        SituacoesJob.Erro => NomesEventos.Erro,
                        SituacoesJob.TempoEsgotado => NomesEventos.TempoEsgotado,
                        _ => NomesEventos.Concluido,
                    },
                    id,
                    estadoAtual.Situacao,
                    codigoErro: estadoAtual.CodigoErro);
                var json = SerializacaoRedis.Serializar(evento);
                var resultado = await coordenador.ObterResultadoAsync(id);
                if (!string.IsNullOrEmpty(resultado))
                    json = SerializacaoRedis.EnriquecerEventoComResultado(json, resultado);
                await contexto.Response.WriteAsync($"id: 0-0\nevent: {evento.Evento}\ndata: {json}\n\n", ctStream);
                await contexto.Response.Body.FlushAsync(ctStream);
                return Results.Empty;
            }

            Task<bool>? esperaLeitura = null;
            while (!ctStream.IsCancellationRequested)
            {
                esperaLeitura ??= canal.Reader.WaitToReadAsync(ctStream).AsTask();
                using var ctsAtraso = CancellationTokenSource.CreateLinkedTokenSource(ctStream);
                var tarefaAtraso = Task.Delay(TimeSpan.FromSeconds(opcoes.Sse.HeartbeatSegundos), ctsAtraso.Token);
                var vencedor = await Task.WhenAny(esperaLeitura, tarefaAtraso);
                if (vencedor == tarefaAtraso)
                {
                    if (ctStream.IsCancellationRequested) break;
                    var estadoAtualizado = await coordenador.ObterEstadoAsync(id);
                    if (estadoAtualizado is null)
                    {
                        var erro = SerializacaoRedis.EventoSimples(NomesEventos.Erro, id, SituacoesJob.Erro,
                            codigoErro: "otimizacao_expirada");
                        var jsonErro = SerializacaoRedis.Serializar(erro);
                        await contexto.Response.WriteAsync($"id: {ultimaSequencia + 1}-0\nevent: erro\ndata: {jsonErro}\n\n", ctStream);
                        await contexto.Response.Body.FlushAsync(ctStream);
                        break;
                    }
                    if (SituacoesJob.EhTerminal(estadoAtualizado.Situacao))
                    {
                        var pendentes = await coordenador.ObterEventosAsync(id);
                        foreach (var item in pendentes.Where(e => e.Sequencia > ultimaSequencia).OrderBy(e => e.Sequencia))
                        {
                            if (await EnviarEventoAsync(item.Id, item.Json, item.Sequencia))
                            {
                                terminou = true;
                                break;
                            }
                        }
                        if (terminou) break;
                    }
                    await contexto.Response.WriteAsync(": heartbeat\n\n", ctStream);
                    await contexto.Response.Body.FlushAsync(ctStream);
                    ctsAtraso.Cancel();
                    continue;
                }
                ctsAtraso.Cancel();
                bool temDados;
                try
                {
                    temDados = await esperaLeitura;
                }
                catch (OperationCanceledException)
                {
                    break;
                }
                esperaLeitura = null;
                if (!temDados) break;
                while (canal.Reader.TryRead(out var mensagem))
                {
                    var partes = mensagem.Split('\n', 2);
                    if (partes.Length != 2) continue;
                    var idEvento = partes[0];
                    var seqTexto = idEvento.Split('-', 2)[0];
                    if (!long.TryParse(seqTexto, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seq)) continue;
                    if (seq > ultimaSequencia + 1)
                    {
                        var lacunas = await coordenador.ObterEventosAsync(id);
                        foreach (var item in lacunas
                                     .Where(e => e.Sequencia > ultimaSequencia && e.Sequencia < seq)
                                     .OrderBy(e => e.Sequencia))
                        {
                            if (await EnviarEventoAsync(item.Id, item.Json, item.Sequencia))
                            {
                                terminou = true;
                                break;
                            }
                        }
                        if (terminou) break;
                    }
                    if (seq <= ultimaSequencia) continue;
                    if (await EnviarEventoAsync(idEvento, partes[1], seq))
                    {
                        terminou = true;
                        break;
                    }
                }
                if (terminou) break;
            }
        }
        catch (OperationCanceledException)
        {
        }
        catch (IOException)
        {
        }
        finally
        {
            canal.Writer.TryComplete();
        }
        return Results.Empty;
    }

    private static async Task<IResult> Consultar(
        HttpContext contexto,
        string id,
        CoordenadorRedis coordenador)
    {
        var acesso = await ValidarAcessoAsync(contexto, id, coordenador);
        if (acesso.Erro is not null) return acesso.Erro;
        var estado = acesso.Estado!;
        ResultadoOtimizacao? resultado = null;
        var jsonResultado = await coordenador.ObterResultadoAsync(id);
        if (!string.IsNullOrWhiteSpace(jsonResultado))
        {
            try
            {
                resultado = ContratoJson.Ler<ResultadoOtimizacao>(jsonResultado);
            }
            catch (JsonException)
            {
                return Erro(contexto, StatusCodes.Status500InternalServerError, "erro_interno",
                    "Não foi possível recuperar o resultado da otimização.");
            }
        }
        JsonElement? progresso = null;
        using var docProgresso = await ObterProgressoAsync(estado);
        if (docProgresso is not null) progresso = docProgresso.RootElement.Clone();
        var resposta = new RespostaSnapshot(
            id,
            estado.Situacao,
            estado.PosicaoFila,
            estado.TempoEstimadoEsperaSegundos,
            estado.CriadoEm,
            estado.IniciadoEm,
            estado.ConcluidoEm,
            estado.ParadaSolicitada,
            progresso,
            resultado,
            estado.CodigoErro);
        return RespostaHttp.Json(contexto, StatusCodes.Status200OK, resposta);
    }

    private static async Task<IResult> Parar(
        HttpContext contexto,
        string id,
        CoordenadorRedis coordenador,
        OpcoesApiWeb opcoes)
    {
        var acesso = await ValidarAcessoAsync(contexto, id, coordenador);
        if (acesso.Erro is not null) return acesso.Erro;
        var resultado = await coordenador.CancelarAsync(id, opcoes.Fila.TempoMedioJobSegundos, DateTimeOffset.UtcNow);
        if (resultado.Resultado == ResultadoCancelamento.NaoEncontrado)
        {
            return Erro(contexto, StatusCodes.Status404NotFound, "otimizacao_nao_encontrada",
                "Otimização não encontrada ou expirada.");
        }
        var situacao = resultado.Resultado switch
        {
            ResultadoCancelamento.CanceladoNaFila => SituacoesJob.Cancelado,
            ResultadoCancelamento.ParadaSolicitada => SituacoesJob.Executando,
            ResultadoCancelamento.JaFinalizado => resultado.Situacao,
            _ => SituacoesJob.Indefinida,
        };
        var paradaSolicitada = resultado.Resultado == ResultadoCancelamento.ParadaSolicitada;
        return RespostaHttp.Json(contexto, StatusCodes.Status202Accepted,
            new RespostaParada(id, situacao, paradaSolicitada));
    }

    private static async Task<IResult> Saude(HttpContext contexto, CoordenadorRedis coordenador)
    {
        try
        {
            var saudavel = await coordenador.PingAsync().WaitAsync(TimeSpan.FromSeconds(2));
            if (!saudavel)
                return RespostaHttp.Json(contexto, StatusCodes.Status503ServiceUnavailable, new RespostaSaude("indisponivel"));
            return RespostaHttp.Json(contexto, StatusCodes.Status200OK, new RespostaSaude("saudavel"));
        }
        catch (Exception)
        {
            return RespostaHttp.Json(contexto, StatusCodes.Status503ServiceUnavailable, new RespostaSaude("indisponivel"));
        }
    }

    private static async Task<IResult> Metricas(
        HttpContext contexto,
        CoordenadorRedis coordenador,
        OpcoesApiWeb opcoes,
        MetricasServico metricas)
    {
        if (!RedeIp.Pertence(contexto.Connection.RemoteIpAddress, opcoes.Metricas.RedesPermitidas))
        {
            return Erro(contexto, StatusCodes.Status403Forbidden, "acesso_restrito",
                "Métricas disponíveis somente na rede local.");
        }
        var agregadas = await coordenador.ObterMetricasAsync();
        var resposta = new RespostaMetricas(
            agregadas.TamanhoFila,
            agregadas.JobAtivo,
            metricas.ConexoesSseAtivas,
            metricas.Http400,
            metricas.Http413,
            metricas.Http429,
            agregadas.ExecucoesConcluidas,
            agregadas.ExecucoesCanceladas,
            agregadas.ExecucoesTempoEsgotado,
            agregadas.ExecucoesErro,
            Math.Round(agregadas.TempoMedioBuscaMs, 2),
            Math.Round(MemoriaProcesso.ObterRssMbAtual(), 2));
        return RespostaHttp.Json(contexto, StatusCodes.Status200OK, resposta);
    }

    public static void Mapear(IEndpointRouteBuilder rotas)
    {
        rotas.MapPost("/api/otimizacoes", Criar).RequireRateLimiting("criacao-jobs");
        rotas.MapGet("/api/otimizacoes/{id}/eventos", Eventos);
        rotas.MapGet("/api/otimizacoes/{id}", Consultar);
        rotas.MapPost("/api/otimizacoes/{id}/parar", Parar);
        rotas.MapGet("/saude", Saude);
        rotas.MapGet("/metricas", Metricas);
    }
}
