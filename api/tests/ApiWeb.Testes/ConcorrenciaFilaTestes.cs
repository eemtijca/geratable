// Testes de concorrência, FIFO, atualização de posição, limites e cancelamento na fila.
using System.Net;
using System.Text.Json;
using ApiWeb.Infraestrutura.Redis.Compartilhado;
using ContratosCompartilhados;

namespace ApiWeb.Testes;

public sealed class ConcorrenciaFilaTestes
{
    private static async Task AguardarAsync(Func<bool> condicao, TimeSpan? timeout = null)
    {
        var limite = DateTimeOffset.UtcNow + (timeout ?? TimeSpan.FromSeconds(10));
        while (DateTimeOffset.UtcNow < limite)
        {
            if (condicao()) return;
            await Task.Delay(25);
        }
        Assert.True(condicao(), "Condição não atendida dentro do prazo.");
    }

    [Fact]
    public async Task TresJobsSimultaneosExecutamEmFilaComPosicoesAtualizadasPorSse()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 5);
        var ips = new[] { "203.0.113.21", "203.0.113.22", "203.0.113.23" };
        var criacoes = await Task.WhenAll(ips.Select(ip =>
            OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), requisicao, ip)));
        Assert.All(criacoes, c => Assert.Equal(HttpStatusCode.Accepted, c.Status));
        var ordenadas = criacoes.OrderBy(c => c.Corpo!.Value.GetProperty("posicaoFila").GetInt32()).ToList();
        Assert.Equal([1, 2, 3], ordenadas.Select(c => c.Corpo!.Value.GetProperty("posicaoFila").GetInt32()).ToArray());

        var leitores = new List<(string Id, int PosicaoInicial, LeitorSse Leitor)>();
        foreach (var criacao in criacoes)
        {
            var leitor = await LeitorSse.AbrirAsync(ambiente.CriarCliente(), $"/api/otimizacoes/{criacao.Id}/eventos", criacao.Token!);
            leitores.Add((criacao.Id!, criacao.Corpo!.Value.GetProperty("posicaoFila").GetInt32(), leitor));
        }

        await ambiente.IniciarWorkerAsync();
        var tarefas = leitores.Select(l => OperacoesTeste.ColetarAteTerminalAsync(l.Leitor, TimeSpan.FromSeconds(60))).ToArray();
        var resultados = await Task.WhenAll(tarefas);
        foreach (var leitor in leitores) await leitor.Leitor.DisposeAsync();

        for (var i = 0; i < leitores.Count; i++)
        {
            var eventos = resultados[i];
            Assert.Equal("concluido", eventos[^1].Evento);
            Assert.True(eventos[^1].Json.TryGetProperty("resultado", out var resultadoEl));
            var resultado = ContratoJson.Ler<ResultadoOtimizacao>(resultadoEl.GetRawText());
            Assert.Equal(StatusResultado.Otimo, resultado.Status);
            var posicaoInicial = leitores[i].PosicaoInicial;
            var atualizacoes = eventos.Where(e => e.Evento == "posicao_fila")
                .Select(e => e.Json.GetProperty("posicaoFila").GetInt32()).ToList();
            if (posicaoInicial == 2) Assert.Contains(1, atualizacoes);
            if (posicaoInicial == 3) Assert.Contains(1, atualizacoes);
        }

        await AguardarAsync(() =>
        {
            var eventos = ambiente.Logs.Linhas.Select(l => JsonDocument.Parse(l).RootElement)
                .Where(e => e.TryGetProperty("evento", out var ev) && ev.GetString() is "job_iniciado" or "job_finalizado")
                .Select(e => e.GetProperty("evento").GetString()).ToList();
            return eventos.Count(e => e == "job_iniciado") == 3 && eventos.Count(e => e == "job_finalizado") == 3;
        });

        var sequencia = ambiente.Logs.Linhas
            .Select(l => JsonDocument.Parse(l).RootElement)
            .Where(e => e.TryGetProperty("evento", out var ev) && ev.GetString() is "job_iniciado" or "job_finalizado")
            .Select(e => e.GetProperty("evento").GetString()!)
            .ToList();
        Assert.Equal(["job_iniciado", "job_finalizado", "job_iniciado", "job_finalizado", "job_iniciado", "job_finalizado"], sequencia);
    }

    [Fact]
    public async Task CancelarJobNaFilaRemoveSemDispararMotorCliELiberaIp()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 5);
        var jobA = await OperacoesTeste.SubmeterComSucessoAsync(ambiente.CriarCliente(), requisicao, "203.0.113.31");
        var jobB = await OperacoesTeste.SubmeterComSucessoAsync(ambiente.CriarCliente(), requisicao, "203.0.113.32");
        Assert.Equal(2, jobB.Corpo.GetProperty("posicaoFila").GetInt32());

        var (statusParada, corpoParada) = await OperacoesTeste.PararAsync(cliente, jobB.Id, jobB.Token);
        Assert.Equal(HttpStatusCode.Accepted, statusParada);
        Assert.Equal("cancelado", corpoParada!.Value.GetProperty("situacao").GetString());
        Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.Requisicao(jobB.Id)));
        var hashB = await ambiente.Db.HashGetAllAsync(ambiente.Chaves.Job(jobB.Id));
        var estadoB = hashB.ToDictionary(e => e.Name.ToString(), e => e.Value.ToString());
        Assert.Equal("cancelado", estadoB["situacao"]);
        Assert.DoesNotContain("posicaoFila", estadoB.Keys);
        Assert.False(await ambiente.Db.KeyExistsAsync(ambiente.Chaves.IpAtivo(estadoB["ipHash"])));
        var fila = await ambiente.Db.ListRangeAsync(ambiente.Chaves.Fila);
        Assert.Equal([jobA.Id], fila.Select(v => v.ToString()).ToArray());

        var novoJobMesmoIp = await OperacoesTeste.CriarOtimizacaoAsync(
            ambiente.CriarCliente(), requisicao, "203.0.113.32");
        Assert.Equal(HttpStatusCode.Accepted, novoJobMesmoIp.Status);
        var (statusCancelarNovo, _) = await OperacoesTeste.PararAsync(cliente, novoJobMesmoIp.Id!, novoJobMesmoIp.Token);
        Assert.Equal(HttpStatusCode.Accepted, statusCancelarNovo);

        await ambiente.IniciarWorkerAsync();
        var eventosB = await OperacoesTeste.ColetarEventosAteTerminalAsync(ambiente.CriarCliente(), jobB.Id, jobB.Token, TimeSpan.FromSeconds(10));
        Assert.Equal("cancelado", eventosB[^1].Evento);
        Assert.DoesNotContain(eventosB, e => e.Evento == "executando");

        await AguardarAsync(() => ambiente.Logs.Linhas.Any(l =>
        {
            using var doc = JsonDocument.Parse(l);
            return doc.RootElement.TryGetProperty("idOtimizacao", out var id) && id.GetString() == jobA.Id &&
                   doc.RootElement.TryGetProperty("evento", out var ev) && ev.GetString() == "job_finalizado";
        }), TimeSpan.FromSeconds(30));

        var iniciados = ambiente.Logs.Linhas.Select(l => JsonDocument.Parse(l).RootElement)
            .Where(e => e.TryGetProperty("evento", out var ev) && ev.GetString() == "job_iniciado")
            .Select(e => e.GetProperty("idOtimizacao").GetString())
            .ToList();
        Assert.DoesNotContain(jobB.Id, iniciados);
        Assert.Contains(jobA.Id, iniciados);
    }

    [Fact]
    public async Task SegundoJobMesmoIpRecebe429EReleaseAposCancelamento()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 5);
        var primeiro = await OperacoesTeste.SubmeterComSucessoAsync(ambiente.CriarCliente(), requisicao, "203.0.113.41");
        var segundo = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), requisicao, "203.0.113.41");
        Assert.Equal(HttpStatusCode.TooManyRequests, segundo.Status);
        Assert.Equal("job_ativo_ou_na_fila", segundo.Corpo!.Value.GetProperty("codigo").GetString());
        Assert.NotNull(segundo.RetryAfter);

        var (status, _) = await OperacoesTeste.PararAsync(cliente, primeiro.Id, primeiro.Token);
        Assert.Equal(HttpStatusCode.Accepted, status);
        var novamente = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), requisicao, "203.0.113.41");
        Assert.Equal(HttpStatusCode.Accepted, novamente.Status);
        Assert.Equal(1, novamente.Corpo!.Value.GetProperty("posicaoFila").GetInt32());

        var outroIp = await OperacoesTeste.CriarOtimizacaoAsync(ambiente.CriarCliente(), requisicao, "203.0.113.42");
        Assert.Equal(HttpStatusCode.Accepted, outroIp.Status);
        Assert.Equal(2, outroIp.Corpo!.Value.GetProperty("posicaoFila").GetInt32());
    }

    [Fact]
    public async Task DecimoPrimeiroJobPendenteRecebe429ComEstimativaERetryAfter()
    {
        await using var ambiente = await AmbienteTeste.CriarAsync(iniciarWorker: false, ttlSegundos: 120);
        using var cliente = ambiente.CriarCliente();
        var requisicao = AmbienteTeste.Requisicao01(limiteSegundos: 5);
        var criados = new List<(string Id, string Token)>();
        for (var i = 0; i < 10; i++)
        {
            var r = await OperacoesTeste.SubmeterComSucessoAsync(
                ambiente.CriarCliente(), requisicao, $"203.0.113.{100 + i}");
            criados.Add((r.Id, r.Token));
        }
        var excedente = await OperacoesTeste.CriarOtimizacaoAsync(
            ambiente.CriarCliente(), requisicao, "203.0.113.200");
        Assert.Equal(HttpStatusCode.TooManyRequests, excedente.Status);
        Assert.Equal("fila_cheia", excedente.Corpo!.Value.GetProperty("codigo").GetString());
        Assert.True(int.Parse(excedente.RetryAfter ?? "0", System.Globalization.CultureInfo.InvariantCulture) >= 1);
        Assert.Equal(10, await ambiente.Db.ListLengthAsync(ambiente.Chaves.Fila));

        var (statusCancel, _) = await OperacoesTeste.PararAsync(cliente, criados[3].Id, criados[3].Token);
        Assert.Equal(HttpStatusCode.Accepted, statusCancel);
        var novo = await OperacoesTeste.CriarOtimizacaoAsync(
            ambiente.CriarCliente(), requisicao, "203.0.113.201");
        Assert.Equal(HttpStatusCode.Accepted, novo.Status);
        Assert.Equal(10, novo.Corpo!.Value.GetProperty("posicaoFila").GetInt32());
        Assert.Equal(10, await ambiente.Db.ListLengthAsync(ambiente.Chaves.Fila));
    }
}
