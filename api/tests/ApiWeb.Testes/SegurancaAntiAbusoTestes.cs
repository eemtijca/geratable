// Segurança, limites de payload, rate limit, proxy confiável, CORS, métricas e Zero-PII.
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ApiWeb.Servicos;
using ContratosCompartilhados;

namespace ApiWeb.Testes;

public sealed class SegurancaAntiAbusoTestes
{
    private static async Task<HttpResponseMessage> PostRawAsync(
        HttpClient cliente,
        string json,
        string? ip = null,
        string contentType = "application/json")
    {
        using var http = new HttpRequestMessage(HttpMethod.Post, "/api/otimizacoes")
        {
            Content = new StringContent(json, Encoding.UTF8, contentType),
        };
        if (ip is not null) http.Headers.Add("X-Forwarded-For", ip);
        return await cliente.SendAsync(http);
    }

    private static async Task<JsonElement> LerJsonAsync(HttpResponseMessage resposta)
    {
        var texto = await resposta.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(texto);
        return doc.RootElement.Clone();
    }

    [Fact]
    public async Task CorpoAcimaDe2MbRetorna413SemEnfileirar()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 60);
        using var cliente = ambiente.CriarCliente();
        var grande = new string(' ', 2 * 1024 * 1024 + 100);
        var resposta = await PostRawAsync(cliente, grande, "203.0.113.70");
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, resposta.StatusCode);
        var corpo = await LerJsonAsync(resposta);
        Assert.Equal("payload_muito_grande", corpo.GetProperty("codigo").GetString());
        Assert.Equal(0, await ambiente.Db.ListLengthAsync(ambiente.Chaves.Fila));

        using var chunked = new HttpRequestMessage(HttpMethod.Post, "/api/otimizacoes")
        {
            Content = new StreamContent(new MemoryStream(Encoding.UTF8.GetBytes(grande))),
        };
        chunked.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        chunked.Content.Headers.ContentLength = null;
        chunked.Headers.Add("X-Forwarded-For", "203.0.113.71");
        var respostaChunked = await cliente.SendAsync(chunked);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, respostaChunked.StatusCode);
        Assert.Equal(0, await ambiente.Db.ListLengthAsync(ambiente.Chaves.Fila));
    }

    [Fact]
    public async Task PayloadsMaliciososRetornam400EstruturadoSemStack()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 60);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 5);

        var profundidade = string.Concat(Enumerable.Repeat("{\"a\":", 17)) + "{}" + new string('}', 17);
        var rProfundidade = await PostRawAsync(cliente, profundidade, "203.0.113.72");
        Assert.Equal(HttpStatusCode.BadRequest, rProfundidade.StatusCode);
        var corpoProfundidade = await LerJsonAsync(rProfundidade);
        Assert.Equal("json_invalido", corpoProfundidade.GetProperty("codigo").GetString());
        Assert.DoesNotContain("Exception", await rProfundidade.Content.ReadAsStringAsync());
        Assert.DoesNotContain(" at ", await rProfundidade.Content.ReadAsStringAsync());

        var desconhecido = JsonNode.Parse(ContratoJson.Serializar(requisicao))!.AsObject();
        desconhecido["campoDesconhecido"] = true;
        var rDesconhecido = await PostRawAsync(cliente, desconhecido.ToJsonString(), "203.0.113.73");
        Assert.Equal(HttpStatusCode.BadRequest, rDesconhecido.StatusCode);
        Assert.Equal("json_invalido", (await LerJsonAsync(rDesconhecido)).GetProperty("codigo").GetString());

        var turmaBase = requisicao.Entidades.Turmas[0];
        var turmas61 = Enumerable.Range(0, 61)
            .Select(i => turmaBase with { Id = $"turma_extra_{i}" })
            .ToList();
        var com61 = requisicao with
        {
            Entidades = requisicao.Entidades with { Turmas = turmas61 },
        };
        var r61 = await PostRawAsync(cliente, ContratoJson.Serializar(com61), "203.0.113.74");
        Assert.Equal(HttpStatusCode.BadRequest, r61.StatusCode);
        Assert.Equal("limite_semantico_excedido", (await LerJsonAsync(r61)).GetProperty("codigo").GetString());

        var turmasOrfas = requisicao.Entidades.Turmas
            .Select((t, i) => i == 0 ? t with { IdTurno = "turno_inexistente" } : t)
            .ToList();
        var comOrfa = requisicao with
        {
            Entidades = requisicao.Entidades with { Turmas = turmasOrfas },
        };
        var rOrfa = await PostRawAsync(cliente, ContratoJson.Serializar(comOrfa), "203.0.113.75");
        Assert.Equal(HttpStatusCode.BadRequest, rOrfa.StatusCode);
        var corpoOrfa = await LerJsonAsync(rOrfa);
        Assert.Equal("validacao", corpoOrfa.GetProperty("codigo").GetString());
        Assert.True(corpoOrfa.GetProperty("problemas").GetArrayLength() > 0);
        Assert.DoesNotContain("Exception", corpoOrfa.GetRawText());
        Assert.Equal(0, await ambiente.Db.ListLengthAsync(ambiente.Chaves.Fila));
    }

    [Fact]
    public async Task LimiteTempoAjustaAusenteEAcimaDoTetoERejeitaInvalidos()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes =>
            {
                opcoes.Tempo.LimiteTempoMaximoSegundos = 5;
                opcoes.RateLimit.CriacaoPermitLimit = 1000;
            },
            iniciarWorker: false,
            ttlSegundos: 60);
        using var cliente = ambiente.CriarCliente();
        var baseReq = AmbienteTeste.Requisicao01();

        var acima = baseReq with
        {
            OpcoesOtimizador = baseReq.OpcoesOtimizador with { LimiteTempoSegundos = 999 },
        };
        var rAcima = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), acima, "203.0.113.76");
        Assert.Equal(HttpStatusCode.Accepted, rAcima.Status);
        var payloadAcima = await ambiente.Db.StringGetAsync(ambiente.Chaves.Requisicao(rAcima.Id!));
        var salvaAcima = ContratoJson.Ler<RequisicaoOtimizacao>(payloadAcima.ToString());
        Assert.Equal(5, salvaAcima.OpcoesOtimizador.LimiteTempoSegundos);
        var estadoAcima = (await ambiente.Db.HashGetAllAsync(ambiente.Chaves.Job(rAcima.Id!)))
            .ToDictionary(e => e.Name.ToString(), e => e.Value.ToString());
        Assert.Equal("5", estadoAcima["limiteTempoSegundos"]);
        await OperacoesTeste.PararAsync(cliente, rAcima.Id!, rAcima.Token);

        var semLimiteNode = JsonNode.Parse(ContratoJson.Serializar(baseReq))!.AsObject();
        semLimiteNode["opcoesOtimizador"]!.AsObject().Remove("limiteTempoSegundos");
        var rAusente = await PostRawAsync(cliente, semLimiteNode.ToJsonString(), "203.0.113.77");
        Assert.Equal(HttpStatusCode.Accepted, rAusente.StatusCode);
        var corpoAusente = await LerJsonAsync(rAusente);
        var payloadAusente = await ambiente.Db.StringGetAsync(ambiente.Chaves.Requisicao(corpoAusente.GetProperty("idOtimizacao").GetString()!));
        var salvaAusente = ContratoJson.Ler<RequisicaoOtimizacao>(payloadAusente.ToString());
        Assert.Equal(5, salvaAusente.OpcoesOtimizador.LimiteTempoSegundos);
        await OperacoesTeste.PararAsync(cliente,
            corpoAusente.GetProperty("idOtimizacao").GetString()!,
            corpoAusente.GetProperty("tokenAcesso").GetString());

        foreach (var valorInvalido in new JsonNode[] { JsonValue.Create(0)!, JsonValue.Create(-1)!, JsonValue.Create(10.5)!, JsonValue.Create("10")! })
        {
            var node = JsonNode.Parse(ContratoJson.Serializar(baseReq))!.AsObject();
            node["opcoesOtimizador"]!["limiteTempoSegundos"] = valorInvalido;
            var resposta = await PostRawAsync(cliente, node.ToJsonString(), "203.0.113.78");
            Assert.Equal(HttpStatusCode.BadRequest, resposta.StatusCode);
            Assert.Equal("limite_tempo_invalido", (await LerJsonAsync(resposta)).GetProperty("codigo").GetString());
        }
        Assert.Equal(0, await ambiente.Db.ListLengthAsync(ambiente.Chaves.Fila));
    }

    [Fact]
    public async Task TokenAusenteInvalidoOuEmQueryERejeitado()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 60);
        using var cliente = ambiente.CriarCliente();
        var job = await OperacoesTeste.SubmeterComSucessoAsync(
            ambiente.CriarCliente(), AmbienteTeste.Requisicao01(), "203.0.113.79");

        var (statusSemToken, _) = await OperacoesTeste.ObterSnapshotAsync(cliente, job.Id, null);
        Assert.Equal(HttpStatusCode.Unauthorized, statusSemToken);
        var (statusTokenErrado, _) = await OperacoesTeste.ObterSnapshotAsync(cliente, job.Id, "token-invalido-123");
        Assert.Equal(HttpStatusCode.Unauthorized, statusTokenErrado);
        var (statusNaoExiste, _) = await OperacoesTeste.ObterSnapshotAsync(
            cliente, new string('f', 32), job.Token);
        Assert.Equal(HttpStatusCode.NotFound, statusNaoExiste);

        var (statusParadaSemToken, _) = await OperacoesTeste.PararAsync(cliente, job.Id, null);
        Assert.Equal(HttpStatusCode.Unauthorized, statusParadaSemToken);
        var (statusParadaTokenErrado, _) = await OperacoesTeste.PararAsync(cliente, job.Id, "errado");
        Assert.Equal(HttpStatusCode.Unauthorized, statusParadaTokenErrado);

        using var query = new HttpRequestMessage(HttpMethod.Get,
            $"/api/otimizacoes/{job.Id}?token={job.Token}");
        var rQuery = await cliente.SendAsync(query);
        Assert.Equal(HttpStatusCode.BadRequest, rQuery.StatusCode);

        var urlSse = $"/api/otimizacoes/{job.Id}/eventos?token={job.Token}";
        var rSseQuery = await cliente.GetAsync(urlSse);
        Assert.Equal(HttpStatusCode.BadRequest, rSseQuery.StatusCode);

        using var semTokenSse = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{job.Id}/eventos");
        var rSemTokenSse = await cliente.SendAsync(semTokenSse);
        Assert.Equal(HttpStatusCode.Unauthorized, rSemTokenSse.StatusCode);
    }

    [Fact]
    public async Task RateLimitCriacaoPorIpEForwardedHeadersNaoConfiavelIgnorado()
    {
        await using (var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes =>
            {
                opcoes.RateLimit.CriacaoPermitLimit = 2;
                opcoes.RateLimit.CriacaoJanelaSegundos = 60;
            },
            iniciarWorker: false,
            ttlSegundos: 60))
        {
            using var cliente = ambiente.CriarCliente();
            var r1 = await PostRawAsync(cliente, "{invalido", "203.0.113.81");
            var r2 = await PostRawAsync(cliente, "{invalido", "203.0.113.81");
            Assert.Equal(HttpStatusCode.BadRequest, r1.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, r2.StatusCode);
            var r3 = await PostRawAsync(cliente, "{invalido", "203.0.113.81");
            Assert.Equal(HttpStatusCode.TooManyRequests, r3.StatusCode);
            var corpo3 = await LerJsonAsync(r3);
            Assert.Equal("limite_taxa_excedido", corpo3.GetProperty("codigo").GetString());
            Assert.NotNull(r3.Headers.RetryAfter);
            var outroIp = await PostRawAsync(cliente, "{invalido", "203.0.113.82");
            Assert.Equal(HttpStatusCode.BadRequest, outroIp.StatusCode);
        }

        await using (var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes =>
            {
                opcoes.Proxy.ProxiesConfiaveis = [];
                opcoes.RateLimit.CriacaoPermitLimit = 2;
                opcoes.RateLimit.CriacaoJanelaSegundos = 60;
            },
            iniciarWorker: false,
            ttlSegundos: 60))
        {
            using var cliente = ambiente.CriarCliente();
            var r1 = await PostRawAsync(cliente, "{invalido", "198.51.100.1");
            var r2 = await PostRawAsync(cliente, "{invalido", "198.51.100.2");
            Assert.Equal(HttpStatusCode.BadRequest, r1.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, r2.StatusCode);
            var r3 = await PostRawAsync(cliente, "{invalido", "198.51.100.3");
            Assert.Equal(HttpStatusCode.TooManyRequests, r3.StatusCode);
        }
    }

    [Fact]
    public async Task LimiteSsePorIpEGlobalRetornam429ELiberamAposDesconexao()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes =>
            {
                opcoes.RateLimit.CriacaoPermitLimit = 1000;
                opcoes.RateLimit.SsePorIp = 2;
                opcoes.RateLimit.SseGlobais = 3;
            },
            iniciarWorker: false,
            ttlSegundos: 60);
        var jobs = new List<(string Id, string Token)>();
        for (var i = 0; i < 4; i++)
        {
            var r = await OperacoesTeste.SubmeterComSucessoAsync(
                ambiente.CriarCliente(), AmbienteTeste.Requisicao01(), $"203.0.113.{110 + i}");
            jobs.Add((r.Id, r.Token));
        }

        var leitores = new List<LeitorSse>();
        try
        {
            for (var i = 0; i < 2; i++)
            {
                leitores.Add(await LeitorSse.AbrirAsync(
                    ambiente.CriarCliente("198.51.100.10"),
                    $"/api/otimizacoes/{jobs[i].Id}/eventos",
                    jobs[i].Token));
            }
            using (var clienteIp = ambiente.CriarCliente("198.51.100.10"))
            using (var http = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{jobs[2].Id}/eventos"))
            {
                http.Headers.Add("X-Token-Otimizacao", jobs[2].Token);
                var r = await clienteIp.SendAsync(http);
                Assert.Equal(HttpStatusCode.TooManyRequests, r.StatusCode);
                var corpo = await LerJsonAsync(r);
                Assert.Equal("limite_sse_excedido", corpo.GetProperty("codigo").GetString());
                Assert.NotNull(r.Headers.RetryAfter);
            }
            leitores.Add(await LeitorSse.AbrirAsync(
                ambiente.CriarCliente("198.51.100.11"),
                $"/api/otimizacoes/{jobs[2].Id}/eventos",
                jobs[2].Token));
            using (var clienteGlobal = ambiente.CriarCliente("198.51.100.12"))
            using (var http = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{jobs[3].Id}/eventos"))
            {
                http.Headers.Add("X-Token-Otimizacao", jobs[3].Token);
                var r = await clienteGlobal.SendAsync(http);
                Assert.Equal(HttpStatusCode.TooManyRequests, r.StatusCode);
            }
        }
        finally
        {
            foreach (var leitor in leitores) await leitor.DisposeAsync();
        }
        LeitorSse? liberado = null;
        var limiteLiberacao = DateTimeOffset.UtcNow.AddSeconds(5);
        Exception? ultimoErro = null;
        while (DateTimeOffset.UtcNow < limiteLiberacao)
        {
            try
            {
                liberado = await LeitorSse.AbrirAsync(
                    ambiente.CriarCliente("198.51.100.12"),
                    $"/api/otimizacoes/{jobs[3].Id}/eventos",
                    jobs[3].Token);
                break;
            }
            catch (HttpRequestException ex)
            {
                ultimoErro = ex;
                await Task.Delay(100);
            }
        }
        Assert.True(liberado is not null, ultimoErro?.Message);
        await using (liberado!)
        {
            Assert.NotNull(await liberado!.ProximoAsync(TimeSpan.FromSeconds(5)));
        }
    }

    [Fact]
    public async Task CorsRestritoEMetricasComContadoresERestricaoDeRede()
    {
        await using (var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 60))
        {
            using var cliente = ambiente.CriarCliente();
            using (var req = new HttpRequestMessage(HttpMethod.Get, "/saude"))
            {
                req.Headers.Add("Origin", "https://app.exemplo.test");
                var r = await cliente.SendAsync(req);
                Assert.Equal(HttpStatusCode.OK, r.StatusCode);
                Assert.True(r.Headers.TryGetValues("Access-Control-Allow-Origin", out var origens));
                Assert.Equal("https://app.exemplo.test", origens!.Single());
            }
            using (var req = new HttpRequestMessage(HttpMethod.Get, "/saude"))
            {
                req.Headers.Add("Origin", "https://malicioso.example");
                var r = await cliente.SendAsync(req);
                Assert.False(r.Headers.Contains("Access-Control-Allow-Origin"));
            }

            var invalido = await PostRawAsync(cliente, "{invalido", "203.0.113.83");
            Assert.Equal(HttpStatusCode.BadRequest, invalido.StatusCode);
            var rMetricas = await cliente.GetAsync("/metricas");
            Assert.Equal(HttpStatusCode.OK, rMetricas.StatusCode);
            var metricas = await LerJsonAsync(rMetricas);
            Assert.True(metricas.GetProperty("http400").GetInt64() >= 1);
            Assert.True(metricas.GetProperty("ramApiWebMb").GetDouble() > 0);
            foreach (var campo in new[]
                     {
                         "tamanhoFila", "jobAtivo", "conexoesSseAtivas", "http400", "http413", "http429",
                         "execucoesConcluidas", "execucoesCanceladas", "execucoesTempoEsgotado", "execucoesErro",
                         "tempoMedioBuscaMs", "ramApiWebMb",
                     })
            {
                Assert.True(metricas.TryGetProperty(campo, out _), $"Campo ausente em /metricas: {campo}");
            }
            var rSaude = await cliente.GetAsync("/saude");
            Assert.Equal(HttpStatusCode.OK, rSaude.StatusCode);
            Assert.Equal("saudavel", (await LerJsonAsync(rSaude)).GetProperty("estado").GetString());
        }

        await using (var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Metricas.RedesPermitidas = ["198.51.100.0/24"],
            iniciarWorker: false,
            ttlSegundos: 60))
        {
            var negado = await ambiente.CriarCliente("203.0.113.90").GetAsync("/metricas");
            Assert.Equal(HttpStatusCode.Forbidden, negado.StatusCode);
            var permitido = await ambiente.CriarCliente("198.51.100.7").GetAsync("/metricas");
            Assert.Equal(HttpStatusCode.OK, permitido.StatusCode);
        }

        var excecao = Assert.Throws<InvalidOperationException>(() =>
            ApiWeb.Program.CriarAplicacao(ajustarOpcoes: opcoes => opcoes.Cors.OrigensPermitidas = ["*"]));
        Assert.Contains("Cors", excecao.Message);
    }

    [Fact]
    public async Task LogsZeradosDePiiEmFluxoValido400E429()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes =>
            {
                opcoes.Tempo.LimiteTempoMaximoSegundos = 10;
                opcoes.RateLimit.CriacaoPermitLimit = 2;
                opcoes.RateLimit.CriacaoJanelaSegundos = 60;
            },
            ttlSegundos: 60);
        var original = AmbienteTeste.Requisicao01(limiteSegundos: 2);
        const string sentinelaEscola = "SENTINELA_ESCOLA_A1B2C3";
        const string sentinelaProfessor = "SENTINELA_PROFESSOR_D4E5F6";
        const string sentinelaTurma = "SENTINELA_TURMA_G7H8I9";
        const string sentinelaDisciplina = "SENTINELA_DISCIPLINA_J1K2L3";
        const string sentinelaRegra = "SENTINELA_REGRA_M4N5O6";
        var entidades = original.Entidades with
        {
            Unidades = original.Entidades.Unidades.Select(u => u with { Nome = sentinelaEscola }).ToList(),
            Disciplinas = original.Entidades.Disciplinas.Select(d => d with { Nome = sentinelaDisciplina }).ToList(),
            Turmas = original.Entidades.Turmas.Select(t => t with { Nome = sentinelaTurma }).ToList(),
            Professores = original.Entidades.Professores.Select(p => p with { Nome = sentinelaProfessor }).ToList(),
        };
        var regra = new RegraMaximoConsecutivas
        {
            Id = "regra_sentinela",
            Ativa = false,
            Rigor = Rigor.Preferencial,
            Peso = 10,
            Rotulo = sentinelaRegra,
            TipoAlvo = TipoAlvoMaximoConsecutivas.Professor,
            IdsAlvos = [original.Entidades.Professores[0].Id],
            MaximoTempos = 2,
        };
        var requisicao = original with
        {
            Entidades = entidades,
            Restricoes = original.Restricoes with { RegrasPersonalizadas = [regra] },
        };
        var ipReal = "203.0.113.80";
        var criado = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), requisicao, ipReal);
        Assert.Equal(HttpStatusCode.Accepted, criado.Status);
        var eventos = await OperacoesTeste.ColetarEventosAteTerminalAsync(
            ambiente.CriarCliente(), criado.Id!, criado.Token!, TimeSpan.FromSeconds(20));
        Assert.Equal("concluido", eventos[^1].Evento);

        var orfa = requisicao with
        {
            Entidades = entidades with
            {
                Turmas = entidades.Turmas.Select((t, i) => i == 0 ? t with { IdTurno = "turno_inexistente" } : t).ToList(),
            },
        };
        var r400 = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), orfa, ipReal);
        Assert.Equal(HttpStatusCode.BadRequest, r400.Status);
        var r429 = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), orfa, ipReal);
        Assert.Equal(HttpStatusCode.TooManyRequests, r429.Status);

        var limite = DateTimeOffset.UtcNow.AddSeconds(5);
        while (DateTimeOffset.UtcNow < limite &&
               !ambiente.Logs.Linhas.Any(l => l.Contains("job_finalizado", StringComparison.Ordinal) &&
                                              l.Contains(criado.Id!, StringComparison.Ordinal)))
        {
            await Task.Delay(25);
        }
        var linhas = ambiente.Logs.Linhas.ToList();
        Assert.NotEmpty(linhas);
        var textoCompleto = string.Join("\n", linhas.Concat(ambiente.LogsErroWorker)) + "\n" + r400.CorpoTexto + "\n" + r429.CorpoTexto;
        foreach (var sentinela in new[]
                 {
                     sentinelaEscola, sentinelaProfessor, sentinelaTurma, sentinelaDisciplina, sentinelaRegra,
                     criado.Token!, ipReal, "203.0.113.80",
                 })
        {
            Assert.DoesNotContain(sentinela, textoCompleto, StringComparison.Ordinal);
            Assert.DoesNotContain(sentinela, string.Join("\n", linhas), StringComparison.Ordinal);
        }
        Assert.DoesNotContain("nomeEscola", textoCompleto, StringComparison.OrdinalIgnoreCase);
        foreach (var linha in linhas)
        {
            using var doc = JsonDocument.Parse(linha);
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                Assert.Contains(prop.Name, RegistradorTecnico.CamposPermitidos);
            }
        }
        Assert.Contains(linhas, l =>
        {
            using var doc = JsonDocument.Parse(l);
            return doc.RootElement.TryGetProperty("evento", out var ev) && ev.GetString() == "job_enfileirado";
        });
        Assert.Contains(linhas, l =>
        {
            using var doc = JsonDocument.Parse(l);
            return doc.RootElement.TryGetProperty("evento", out var ev) && ev.GetString() == "job_finalizado";
        });
    }
}
