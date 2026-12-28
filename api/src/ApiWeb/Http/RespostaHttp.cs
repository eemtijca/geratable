// Envelopes HTTP e serialização estrita das respostas da ApiWeb.
using System.Text;
using System.Text.Json;
using ContratosCompartilhados;

namespace ApiWeb.Http;

public sealed record RespostaErro(string Codigo, string Mensagem, IReadOnlyList<string>? Problemas = null);
public sealed record UrlsOtimizacao(string Eventos, string Consulta, string Parada);
public sealed record RespostaCriacao(
    string IdOtimizacao,
    string TokenAcesso,
    string Situacao,
    int PosicaoFila,
    int TempoEstimadoEsperaSegundos,
    UrlsOtimizacao Urls);
public sealed record RespostaSnapshot(
    string IdOtimizacao,
    string Situacao,
    int? PosicaoFila,
    int? TempoEstimadoEsperaSegundos,
    DateTimeOffset? CriadoEm,
    DateTimeOffset? IniciadoEm,
    DateTimeOffset? ConcluidoEm,
    bool ParadaSolicitada,
    JsonElement? UltimoProgresso,
    ResultadoOtimizacao? Resultado,
    string? CodigoErro);
public sealed record RespostaParada(string IdOtimizacao, string Situacao, bool ParadaSolicitada);
public sealed record RespostaSaude(string Estado);
public sealed record RespostaMetricas(
    int TamanhoFila,
    bool JobAtivo,
    long ConexoesSseAtivas,
    long Http400,
    long Http413,
    long Http429,
    long ExecucoesConcluidas,
    long ExecucoesCanceladas,
    long ExecucoesTempoEsgotado,
    long ExecucoesErro,
    double TempoMedioBuscaMs,
    double RamApiWebMb);

public static class RespostaHttp
{
    public static IResult Json(HttpContext contexto, int status, object corpo)
    {
        contexto.Response.Headers.CacheControl = "no-store";
        var json = JsonSerializer.Serialize(corpo, ContratoJson.Opcoes);
        return Results.Text(json, "application/json; charset=utf-8", Encoding.UTF8, status);
    }

    public static IResult Erro(HttpContext contexto, int status, string codigo, string mensagem, IReadOnlyList<string>? problemas = null) =>
        Json(contexto, status, new RespostaErro(codigo, mensagem, problemas));

    public static string SerializarErro(string codigo, string mensagem) =>
        JsonSerializer.Serialize(new RespostaErro(codigo, mensagem), ContratoJson.Opcoes);
}
