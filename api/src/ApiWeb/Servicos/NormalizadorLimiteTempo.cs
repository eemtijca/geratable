// Normaliza somente o limite operacional de tempo antes da validação contratual estrita.
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace ApiWeb.Servicos;

public sealed class ErroRequisicaoHttp : Exception
{
    public ErroRequisicaoHttp(string codigo, string mensagem) : base(mensagem)
    {
        Codigo = codigo;
    }

    public string Codigo { get; }
}

public static class NormalizadorLimiteTempo
{
    public static string Normalizar(string json, int tetoServidor)
    {
        JsonNode? raiz;
        try
        {
            raiz = JsonNode.Parse(json, nodeOptions: null, documentOptions: new JsonDocumentOptions
            {
                MaxDepth = ContratoJson.ProfundidadeMaxima,
                CommentHandling = JsonCommentHandling.Disallow,
                AllowTrailingCommas = false,
            });
        }
        catch (JsonException)
        {
            throw new ErroRequisicaoHttp("json_invalido", "O corpo da requisição não é um JSON válido dentro dos limites permitidos.");
        }
        if (raiz is not JsonObject objeto) return raiz?.ToJsonString() ?? "null";
        if (!objeto.TryGetPropertyValue("opcoesOtimizador", out var noOpcoes)) return objeto.ToJsonString();
        if (noOpcoes is not JsonObject opcoes)
        {
            throw new ErroRequisicaoHttp("validacao", "opcoesOtimizador deve ser um objeto.");
        }
        if (!opcoes.TryGetPropertyValue("limiteTempoSegundos", out var noLimite))
        {
            opcoes["limiteTempoSegundos"] = JsonValue.Create(tetoServidor);
            return objeto.ToJsonString();
        }
        if (noLimite is null)
        {
            throw new ErroRequisicaoHttp("limite_tempo_invalido", "limiteTempoSegundos deve ser um inteiro positivo.");
        }
        var texto = noLimite.ToJsonString();
        if (!long.TryParse(texto, NumberStyles.Integer, CultureInfo.InvariantCulture, out var valor))
        {
            throw new ErroRequisicaoHttp("limite_tempo_invalido", "limiteTempoSegundos deve ser um inteiro positivo.");
        }
        if (valor <= 0)
        {
            throw new ErroRequisicaoHttp("limite_tempo_invalido", "limiteTempoSegundos deve ser maior que zero.");
        }
        if (valor > tetoServidor)
        {
            opcoes["limiteTempoSegundos"] = JsonValue.Create(tetoServidor);
        }
        return objeto.ToJsonString();
    }
}
