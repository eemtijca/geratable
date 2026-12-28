// Reconexão SSE com Last-Event-ID, snapshot mobile e expiração total no Redis.
using System.Globalization;
using System.Net;
using System.Text.Json;
using ContratosCompartilhados;

namespace ApiWeb.Testes;

public sealed class ReconexaoTtlTestes
{
    [Fact]
    public async Task ReconexaoComLastEventIdRecuperaEventosPerdidosESnapshotMobile()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 30,
            ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 4);
        var (id, token, _) = await OperacoesTeste.SubmeterComSucessoAsync(
            ambiente.CriarCliente(), requisicao, "203.0.113.51");

        var leitor = await LeitorSse.AbrirAsync(
            ambiente.CriarCliente(), $"/api/otimizacoes/{id}/eventos", token);
        var iniciais = new List<EventoSse>();
        while (true)
        {
            var ev = await leitor.ProximoAsync(TimeSpan.FromSeconds(20));
            Assert.NotNull(ev);
            iniciais.Add(ev!);
            if (ev!.Evento == "progresso") break;
        }
        var ultimoIdInicial = iniciais[^1].Id!;
        var ultimaSequenciaInicial = long.Parse(ultimoIdInicial.Split('-')[0], CultureInfo.InvariantCulture);
        await leitor.DisposeAsync();

        string? situacaoFinal = null;
        JsonElement? snapshotFinal = null;
        var limite = DateTimeOffset.UtcNow.AddSeconds(30);
        while (DateTimeOffset.UtcNow < limite)
        {
            var (status, corpo) = await OperacoesTeste.ObterSnapshotAsync(ambiente.CriarCliente(), id, token);
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.NotNull(corpo);
            snapshotFinal = corpo;
            situacaoFinal = corpo!.Value.GetProperty("situacao").GetString();
            if (situacaoFinal is "concluido" or "cancelado" or "erro" or "tempo_esgotado") break;
            await Task.Delay(100);
        }
        Assert.Equal("concluido", situacaoFinal);
        Assert.True(snapshotFinal!.Value.TryGetProperty("resultado", out var resultadoSnapshot));
        var resultado1 = ContratoJson.Ler<ResultadoOtimizacao>(resultadoSnapshot.GetRawText());
        Assert.True(resultado1.Status is StatusResultado.Viavel or StatusResultado.Otimo);

        var reconectados = await OperacoesTeste.ColetarEventosAteTerminalAsync(
            ambiente.CriarCliente(), id, token, TimeSpan.FromSeconds(15), ultimoIdInicial);
        Assert.NotEmpty(reconectados);
        Assert.All(reconectados, e =>
        {
            var seq = long.Parse(e.Id!.Split('-')[0], CultureInfo.InvariantCulture);
            Assert.True(seq > ultimaSequenciaInicial);
        });
        var todasSequencias = iniciais.Select(e => long.Parse(e.Id!.Split('-')[0], CultureInfo.InvariantCulture))
            .Concat(reconectados.Select(e => long.Parse(e.Id!.Split('-')[0], CultureInfo.InvariantCulture)))
            .ToList();
        Assert.Equal(todasSequencias.OrderBy(s => s).Distinct(), todasSequencias);
        Assert.Equal("concluido", reconectados[^1].Evento);
        Assert.True(reconectados[^1].Json.TryGetProperty("resultado", out var resultadoReconectado));
        var resultado2 = ContratoJson.Ler<ResultadoOtimizacao>(resultadoReconectado.GetRawText());
        Assert.Equal(resultado1.Metricas.CustoTotal, resultado2.Metricas.CustoTotal);
        Assert.Equal(resultado1.Alocacoes.Count, resultado2.Alocacoes.Count);
    }

    [Fact]
    public async Task PayloadEDemaisChavesExpiramPorTtlETodasPossuemExpiracao()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(
            ajustarApi: opcoes => opcoes.Tempo.LimiteTempoMaximoSegundos = 30,
            ttlSegundos: 4);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 4);
        var (id, token, _) = await OperacoesTeste.SubmeterComSucessoAsync(
            ambiente.CriarCliente(), requisicao, "203.0.113.52");

        var eventos = await OperacoesTeste.ColetarEventosAteTerminalAsync(
            ambiente.CriarCliente(), id, token, TimeSpan.FromSeconds(20));
        Assert.Equal("concluido", eventos[^1].Evento);
        Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Requisicao(id)));
        Assert.True(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Job(id)));
        Assert.True(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Eventos(id)));
        Assert.True(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Resultado(id)));

        var servidor = ambiente.ConexaoTeste.GetServer(ambiente.RedisOpcoes.Host, ambiente.RedisOpcoes.Porta);
        var chaves = servidor.Keys(database: 0, pattern: $"{ambiente.Prefixo}:*", pageSize: 100).ToArray();
        Assert.NotEmpty(chaves);
        foreach (var chave in chaves)
        {
            var pttl = await ambiente.Db.KeyTimeToLiveAsync(chave);
            Assert.True(pttl.HasValue, $"Chave sem TTL: {chave}");
            Assert.InRange(pttl!.Value.TotalMilliseconds, 1, ambiente.RedisOpcoes.TtlSegundos * 1000.0);
        }

        var limite = DateTimeOffset.UtcNow.AddSeconds(ambiente.RedisOpcoes.TtlSegundos + 4);
        while (DateTimeOffset.UtcNow < limite)
        {
            if (!servidor.Keys(database: 0, pattern: $"{ambiente.Prefixo}:*", pageSize: 100).Any()) break;
            await Task.Delay(200);
        }
        Assert.Empty(servidor.Keys(database: 0, pattern: $"{ambiente.Prefixo}:*", pageSize: 100));
        var (status, _) = await OperacoesTeste.ObterSnapshotAsync(ambiente.CriarCliente(), id, token);
        Assert.Equal(HttpStatusCode.NotFound, status);
    }
}
