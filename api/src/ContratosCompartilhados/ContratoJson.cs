// Opções estritas de serialização e leitura do contrato .grade.json v1.
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ContratosCompartilhados;

public static class ContratoJson
{
    public const int VersaoEsquema = 1;
    public const int ProfundidadeMaxima = 16;

    public static readonly JsonSerializerOptions Opcoes = CriarOpcoes();

    private static JsonSerializerOptions CriarOpcoes()
    {
        var opcoes = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            PropertyNameCaseInsensitive = false,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
            AllowOutOfOrderMetadataProperties = true,
            MaxDepth = ProfundidadeMaxima,
            NumberHandling = JsonNumberHandling.Strict,
            ReadCommentHandling = JsonCommentHandling.Disallow,
            AllowTrailingCommas = false,
            WriteIndented = false,
        };
        opcoes.Converters.Add(new JsonStringEnumConverter(namingPolicy: null, allowIntegerValues: false));
        return opcoes;
    }

    public static T Ler<T>(string json)
    {
        using var documento = JsonDocument.Parse(json, new JsonDocumentOptions
        {
            MaxDepth = ProfundidadeMaxima,
            CommentHandling = JsonCommentHandling.Disallow,
            AllowTrailingCommas = false,
        });
        VerificarSemNulos(documento.RootElement);
        var valor = JsonSerializer.Deserialize<T>(json, Opcoes);
        return valor ?? throw new JsonException("O JSON não pode ser nulo.");
    }

    private static void VerificarSemNulos(JsonElement elemento)
    {
        switch (elemento.ValueKind)
        {
            case JsonValueKind.Null:
                throw new JsonException("O contrato não admite campos nulos; omita propriedades opcionais.");
            case JsonValueKind.Object:
                foreach (var propriedade in elemento.EnumerateObject())
                {
                    VerificarSemNulos(propriedade.Value);
                }
                break;
            case JsonValueKind.Array:
                foreach (var item in elemento.EnumerateArray())
                {
                    VerificarSemNulos(item);
                }
                break;
        }
    }

    public static string Serializar<T>(T valor) => JsonSerializer.Serialize(valor, Opcoes);
}
