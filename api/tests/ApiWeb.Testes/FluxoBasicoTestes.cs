// Testes ponta a ponta do fluxo de otimização, SSE, snapshot e validação contratual.
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using AuditoriaIndependente;
using ContratosCompartilhados;

namespace ApiWeb.Testes;

public sealed class FluxoBasicoTestes
{
    private static async Task<(string Id, string Token, JsonElement Resposta)> SubmeterAsync(
        HttpClient cliente,
        RequisicaoOtimizacao requisicao,
        string ip = "203.0.113.10")
    {
        using var requisicaoHttp = new HttpRequestMessage(HttpMethod.Post, "/api/otimizacoes")
        {
            Content = AmbienteTeste.JsonContent(requisicao),
        };
        requisicaoHttp.Headers.Add("X-Forwarded-For", ip);
        var resposta = await cliente.SendAsync(requisicaoHttp);
        var corpo = await AmbienteTeste.LerJsonAsync(resposta);
        Assert.Equal(HttpStatusCode.Accepted, resposta.StatusCode);
        return (corpo.GetProperty("idOtimizacao").GetString()!, corpo.GetProperty("tokenAcesso").GetString()!, corpo);
    }

    [Fact]
    public async Task FluxoCompletoSseSnapshotEAuditoriaCenario01()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 30);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 5);
        var (id, token, respostaCriacao) = await SubmeterAsync(cliente, requisicao);

        Assert.Equal("na_fila", respostaCriacao.GetProperty("situacao").GetString());
        Assert.True(respostaCriacao.GetProperty("posicaoFila").GetInt32() >= 1);
        Assert.True(respostaCriacao.GetProperty("tempoEstimadoEsperaSegundos").GetInt32() >= 1);
        Assert.Equal($"/api/otimizacoes/{id}/eventos", respostaCriacao.GetProperty("urls").GetProperty("eventos").GetString());

        var eventos = new List<EventoSse>();
        await using (var sse = await LeitorSse.AbrirAsync(ambiente.CriarCliente(), $"/api/otimizacoes/{id}/eventos", token))
        {
            while (true)
            {
                var evento = await sse.ProximoAsync(TimeSpan.FromSeconds(30));
                Assert.NotNull(evento);
                eventos.Add(evento!);
                if (evento!.Evento is "concluido" or "cancelado" or "erro" or "tempo_esgotado") break;
            }
        }

        Assert.Contains(eventos, e => e.Evento == "na_fila");
        Assert.Contains(eventos, e => e.Evento == "executando");
        Assert.Contains(eventos, e => e.Evento == "progresso");
        Assert.Equal("concluido", eventos[^1].Evento);
        Assert.True(eventos[^1].Json.TryGetProperty("resultado", out var resultadoEl));
        var resultado = ContratoJson.Ler<ResultadoOtimizacao>(resultadoEl.GetRawText());
        Assert.Equal(StatusResultado.Otimo, resultado.Status);
        Assert.Equal(0, resultado.Metricas.CustoTotal);
        Assert.NotEmpty(resultado.Alocacoes);

        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
        Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
        Assert.Equal(resultado.Metricas.CustoTotal, relatorio.CustoTotal);

        var limiteLog = DateTimeOffset.UtcNow.AddSeconds(5);
        JsonElement? registroFinalizacao = null;
        while (DateTimeOffset.UtcNow < limiteLog && registroFinalizacao is null)
        {
            foreach (var linha in ambiente.Logs.Linhas)
            {
                using var doc = JsonDocument.Parse(linha);
                if (doc.RootElement.TryGetProperty("evento", out var ev) && ev.GetString() == "job_finalizado" &&
                    doc.RootElement.TryGetProperty("idOtimizacao", out var idEl) && idEl.GetString() == id)
                {
                    registroFinalizacao = doc.RootElement.Clone();
                    break;
                }
            }
            if (registroFinalizacao is null) await Task.Delay(25);
        }
        Assert.NotNull(registroFinalizacao);
        Assert.Equal(
            resultado.Metricas.PicoMemoriaMb,
            registroFinalizacao!.Value.GetProperty("picoMemoriaMb").GetDouble(),
            3);

        var rMetricas = await cliente.GetAsync("/metricas");
        Assert.Equal(HttpStatusCode.OK, rMetricas.StatusCode);
        var metricas = await AmbienteTeste.LerJsonAsync(rMetricas);
        Assert.True(metricas.GetProperty("execucoesConcluidas").GetInt64() >= 1);
        Assert.True(metricas.GetProperty("tempoMedioBuscaMs").GetDouble() > 0);

        var inputKey = ambiente.Chaves.Requisicao(id);
        Assert.False(await ambiente.Db.KeyExistsAsync(inputKey));
        Assert.True(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Resultado(id)));
        var pttl = await ambiente.Db.KeyTimeToLiveAsync(ambiente.Chaves.Resultado(id));
        Assert.NotNull(pttl);
        Assert.InRange(pttl!.Value.TotalSeconds, 1, ambiente.RedisOpcoes.TtlSegundos);

        using var clienteConsulta = ambiente.CriarCliente();
        using (var requisicaoConsulta = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{id}"))
        {
            requisicaoConsulta.Headers.Add("X-Token-Otimizacao", token);
            var respostaConsulta = await clienteConsulta.SendAsync(requisicaoConsulta);
            Assert.Equal(HttpStatusCode.OK, respostaConsulta.StatusCode);
            var snapshot = await AmbienteTeste.LerJsonAsync(respostaConsulta);
            Assert.Equal("concluido", snapshot.GetProperty("situacao").GetString());
            Assert.True(snapshot.TryGetProperty("resultado", out var resultadoSnapshot));
            var resultado2 = ContratoJson.Ler<ResultadoOtimizacao>(resultadoSnapshot.GetRawText());
            Assert.Equal(StatusResultado.Otimo, resultado2.Status);
        }

        using (var semToken = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{id}"))
        {
            var r = await clienteConsulta.SendAsync(semToken);
            Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode);
        }
        using (var tokenQuery = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{id}?token={token}"))
        {
            tokenQuery.Headers.Add("X-Token-Otimizacao", token);
            var r = await clienteConsulta.SendAsync(tokenQuery);
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        }
        using (var inexistente = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{new string('a', 32)}"))
        {
            inexistente.Headers.Add("X-Token-Otimizacao", token);
            var r = await clienteConsulta.SendAsync(inexistente);
            Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
        }
    }

    [Fact]
    public async Task RequisicaoEResultadoGrandesCenario05NaoTravamPipesDoMotorCli()
    {
        // Com 4 CPUs livres, a primeira grade do Cenário 05 sai em 3 a 4 s de busca. O limite precisa de folga
        // para o runner do CI, que divide a CPU com a API, o Redis e os demais testes.
        const int limiteSegundos = 15;
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = limiteSegundos,
            ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.ProjetarRequisicao("05_escola_grande_estresse_vps.grade.json") with
        {
            OpcoesOtimizador = AmbienteTeste.ProjetarRequisicao("05_escola_grande_estresse_vps.grade.json").OpcoesOtimizador with
            {
                LimiteTempoSegundos = limiteSegundos,
            },
        };
        var jsonRequisicao = ContratoJson.Serializar(requisicao);
        Assert.True(jsonRequisicao.Length > 64 * 1024, $"Payload do Cenário 05 deveria exceder 64 KB: {jsonRequisicao.Length} bytes.");
        var (id, token, _) = await SubmeterAsync(cliente, requisicao, "203.0.113.19");
        var eventos = await OperacoesTeste.ColetarEventosAteTerminalAsync(
            ambiente.CriarCliente(), id, token, TimeSpan.FromSeconds(60));
        Assert.Equal("concluido", eventos[^1].Evento);
        Assert.True(eventos[^1].Dados.Length > 64 * 1024,
            $"Evento terminal deveria exceder 64 KB: {eventos[^1].Dados.Length} bytes.");
        var resultado = ContratoJson.Ler<ResultadoOtimizacao>(
            eventos[^1].Json.GetProperty("resultado").GetRawText());
        Assert.True(resultado.Status is StatusResultado.Otimo or StatusResultado.Viavel);
        Assert.NotEmpty(resultado.Alocacoes);
        Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Requisicao(id)));
    }

    [Fact]
    public async Task FluxoCompletoCenario06InviavelComIis()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 20,
            ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.ProjetarRequisicao("06_inviavel_iis_combinatorio.grade.json") with
        {
            OpcoesOtimizador = AmbienteTeste.ProjetarRequisicao("06_inviavel_iis_combinatorio.grade.json").OpcoesOtimizador with
            {
                LimiteTempoSegundos = 15,
            },
        };
        var (id, token, _) = await SubmeterAsync(cliente, requisicao, "203.0.113.11");
        var eventos = await OperacoesTeste.ColetarEventosAteTerminalAsync(
            ambiente.CriarCliente(), id, token, TimeSpan.FromSeconds(40));
        Assert.Equal("concluido", eventos[^1].Evento);
        var resultado = ContratoJson.Ler<ResultadoOtimizacao>(
            eventos[^1].Json.GetProperty("resultado").GetRawText());
        Assert.Equal(StatusResultado.Inviavel, resultado.Status);
        Assert.Empty(resultado.Alocacoes);
        Assert.NotNull(resultado.DiagnosticoInviabilidade);
        Assert.True(resultado.DiagnosticoInviabilidade!.MinimalidadeVerificada);
        Assert.Equal(
            ["iis_restricao_lab_1", "iis_restricao_lab_2", "iis_restricao_lab_3"],
            resultado.DiagnosticoInviabilidade.RegrasConflitantes.Select(r => r.IdRegra).ToArray());
        var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
        Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
        Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Requisicao(id)));

        var (status, snapshot) = await OperacoesTeste.ObterSnapshotAsync(ambiente.CriarCliente(), id, token);
        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("concluido", snapshot!.Value.GetProperty("situacao").GetString());
        Assert.True(snapshot.Value.TryGetProperty("resultado", out var resultadoSnapshot));
        Assert.Equal(StatusResultado.Inviavel,
            ContratoJson.Ler<ResultadoOtimizacao>(resultadoSnapshot.GetRawText()).Status);
    }
}
