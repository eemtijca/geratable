// Operações HTTP/SSE reutilizadas pelos testes de integração.
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using ContratosCompartilhados;

namespace ApiWeb.Testes;

internal sealed record ResultadoCriacao(
    HttpStatusCode Status,
    string CorpoTexto,
    JsonElement? Corpo,
    string? Id,
    string? Token,
    string? RetryAfter);

internal static class OperacoesTeste
{
    public static async Task<ResultadoCriacao> CriarOtimizacaoAsync(
        HttpClient cliente,
        RequisicaoOtimizacao requisicao,
        string? ip = null)
    {
        using var http = new HttpRequestMessage(HttpMethod.Post, "/api/otimizacoes")
        {
            Content = AmbienteTeste.JsonContent(requisicao),
        };
        if (!string.IsNullOrEmpty(ip)) http.Headers.Add("X-Forwarded-For", ip);
        var resposta = await cliente.SendAsync(http);
        var texto = await resposta.Content.ReadAsStringAsync();
        JsonElement? corpo = null;
        try
        {
            using var doc = JsonDocument.Parse(texto);
            corpo = doc.RootElement.Clone();
        }
        catch (JsonException)
        {
        }
        string? id = null;
        string? token = null;
        if (corpo is { } c && c.ValueKind == JsonValueKind.Object)
        {
            if (c.TryGetProperty("idOtimizacao", out var idEl)) id = idEl.GetString();
            if (c.TryGetProperty("tokenAcesso", out var tokenEl)) token = tokenEl.GetString();
        }
        var retryAfter = resposta.Headers.TryGetValues("Retry-After", out var valores)
            ? valores.FirstOrDefault()
            : null;
        return new ResultadoCriacao(resposta.StatusCode, texto, corpo, id, token, retryAfter);
    }

    public static async Task<(string Id, string Token, JsonElement Corpo)> SubmeterComSucessoAsync(
        HttpClient cliente,
        RequisicaoOtimizacao requisicao,
        string? ip = null)
    {
        var r = await CriarOtimizacaoAsync(cliente, requisicao, ip);
        Assert.Equal(HttpStatusCode.Accepted, r.Status);
        Assert.NotNull(r.Id);
        Assert.NotNull(r.Token);
        Assert.NotNull(r.Corpo);
        return (r.Id!, r.Token!, r.Corpo!.Value);
    }

    public static async Task<EventoSse> AguardarEventoAsync(
        LeitorSse leitor,
        Func<EventoSse, bool> predicado,
        TimeSpan timeout)
    {
        var limite = DateTimeOffset.UtcNow + timeout;
        while (DateTimeOffset.UtcNow < limite)
        {
            var evento = await leitor.ProximoAsync(limite - DateTimeOffset.UtcNow);
            if (evento is null) break;
            if (predicado(evento)) return evento;
        }
        throw new TimeoutException("Evento SSE esperado não recebido dentro do prazo.");
    }

    public static async Task<List<EventoSse>> ColetarAteTerminalAsync(
        LeitorSse leitor,
        TimeSpan timeout)
    {
        var eventos = new List<EventoSse>();
        var limite = DateTimeOffset.UtcNow + timeout;
        while (DateTimeOffset.UtcNow < limite)
        {
            var evento = await leitor.ProximoAsync(limite - DateTimeOffset.UtcNow);
            if (evento is null) break;
            eventos.Add(evento);
            if (evento.Evento is "concluido" or "cancelado" or "erro" or "tempo_esgotado")
            {
                return eventos;
            }
        }
        throw new TimeoutException($"Stream SSE não terminou dentro do prazo. Recebidos: {eventos.Count} eventos.");
    }

    public static async Task<(HttpStatusCode Status, JsonElement? Corpo)> ObterSnapshotAsync(
        HttpClient cliente,
        string id,
        string? token)
    {
        using var http = new HttpRequestMessage(HttpMethod.Get, $"/api/otimizacoes/{id}");
        if (token is not null) http.Headers.Add("X-Token-Otimizacao", token);
        var resposta = await cliente.SendAsync(http);
        var texto = await resposta.Content.ReadAsStringAsync();
        JsonElement? corpo = null;
        try
        {
            using var doc = JsonDocument.Parse(texto);
            corpo = doc.RootElement.Clone();
        }
        catch (JsonException)
        {
        }
        return (resposta.StatusCode, corpo);
    }

    public static async Task<(HttpStatusCode Status, JsonElement? Corpo)> PararAsync(
        HttpClient cliente,
        string id,
        string? token)
    {
        using var http = new HttpRequestMessage(HttpMethod.Post, $"/api/otimizacoes/{id}/parar");
        if (token is not null) http.Headers.Add("X-Token-Otimizacao", token);
        var resposta = await cliente.SendAsync(http);
        var texto = await resposta.Content.ReadAsStringAsync();
        JsonElement? corpo = null;
        try
        {
            using var doc = JsonDocument.Parse(texto);
            corpo = doc.RootElement.Clone();
        }
        catch (JsonException)
        {
        }
        return (resposta.StatusCode, corpo);
    }

    public static async Task<List<EventoSse>> ColetarEventosAteTerminalAsync(
        HttpClient cliente,
        string id,
        string token,
        TimeSpan? timeout = null,
        string? lastEventId = null)
    {
        await using var leitor = await LeitorSse.AbrirAsync(cliente, $"/api/otimizacoes/{id}/eventos", token, lastEventId);
        return await ColetarAteTerminalAsync(leitor, timeout ?? TimeSpan.FromSeconds(30));
    }
}
