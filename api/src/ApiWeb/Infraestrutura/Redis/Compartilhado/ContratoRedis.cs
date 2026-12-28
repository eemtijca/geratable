// Constantes, DTOs e utilitários criptográficos do protocolo Redis/SSE.
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using ContratosCompartilhados;

namespace ApiWeb.Infraestrutura.Redis.Compartilhado;

public static class SituacoesJob
{
    public const string NaFila = "na_fila";
    public const string Executando = "executando";
    public const string Concluido = "concluido";
    public const string Cancelado = "cancelado";
    public const string Erro = "erro";
    public const string TempoEsgotado = "tempo_esgotado";
    public const string Indefinida = "indefinida";

    public static bool EhTerminal(string situacao) =>
        situacao is Concluido or Cancelado or Erro or TempoEsgotado;
}

public static class NomesEventos
{
    public const string NaFila = "na_fila";
    public const string PosicaoFila = "posicao_fila";
    public const string Executando = "executando";
    public const string Progresso = "progresso";
    public const string Concluido = "concluido";
    public const string Cancelado = "cancelado";
    public const string Erro = "erro";
    public const string TempoEsgotado = "tempo_esgotado";
}

public static class CodigosErroRedis
{
    public const string LimitadoPorIp = "job_ativo_ou_na_fila";
    public const string FilaCheia = "fila_cheia";
    public const string Watchdog = "watchdog";
    public const string CancelamentoForcado = "cancelamento_forcado";
    public const string MotorSemResultado = "motor_sem_resultado";
    public const string MotorNaoEncontrado = "motor_nao_encontrado";
    public const string RequisicaoAusente = "requisicao_ausente";
    public const string CanceladoNaFila = "cancelado_na_fila";
}

public sealed record EventoOtimizacao
{
    public required string Evento { get; init; }
    public required string IdOtimizacao { get; init; }
    public required string Situacao { get; init; }
    public int? PosicaoFila { get; init; }
    public int? TempoEstimadoEsperaSegundos { get; init; }
    public double? TempoMs { get; init; }
    public int? NumeroSolucao { get; init; }
    public double? Objetivo { get; init; }
    public double? MelhorLimite { get; init; }
    public double? FolgaRelativa { get; init; }
    public int? JanelasTotais { get; init; }
    public int? EstagioPerturbacao { get; init; }
    public string? CodigoErro { get; init; }
    public int? TempoFilaMs { get; init; }
    public int? TempoMontagemMs { get; init; }
    public int? TempoBuscaMs { get; init; }
    public int? TempoTotalMs { get; init; }
    public double? PicoMemoriaMb { get; init; }
    public ResultadoOtimizacao? Resultado { get; init; }
}

public sealed record ProgressoJob
{
    public double TempoMs { get; init; }
    public int NumeroSolucao { get; init; }
    public double? Objetivo { get; init; }
    public double? MelhorLimite { get; init; }
    public double? FolgaRelativa { get; init; }
    public int? JanelasTotais { get; init; }
    public int? EstagioPerturbacao { get; init; }
}

public sealed record EventoArmazenado(string Id, long Sequencia, string Json);

public sealed record EstadoJobRedis
{
    public required string Id { get; init; }
    public required string Situacao { get; init; }
    public string? IpHash { get; init; }
    public string? TokenHash { get; init; }
    public int? PosicaoFila { get; init; }
    public int? TempoEstimadoEsperaSegundos { get; init; }
    public DateTimeOffset? CriadoEm { get; init; }
    public DateTimeOffset? IniciadoEm { get; init; }
    public DateTimeOffset? ConcluidoEm { get; init; }
    public string? UltimoProgressoJson { get; init; }
    public string? CodigoErro { get; init; }
    public bool ParadaSolicitada { get; init; }
    public string? UltimoEventoId { get; init; }
    public int QtdTurmas { get; init; }
    public int QtdProfessores { get; init; }
    public int QtdEventos { get; init; }
    public int QtdRegras { get; init; }
    public int LimiteTempoSegundos { get; init; }
}

public enum ResultadoEnfileiramento
{
    Enfileirado,
    LimitadoPorIp,
    FilaCheia,
}

public sealed record RespostaEnfileiramento(
    ResultadoEnfileiramento Resultado,
    int PosicaoFila,
    int TempoEstimadoEsperaSegundos);

public enum ResultadoCancelamento
{
    NaoEncontrado,
    CanceladoNaFila,
    ParadaSolicitada,
    JaFinalizado,
}

public sealed record RespostaCancelamento(ResultadoCancelamento Resultado, string Situacao, int? PosicaoFila);

public sealed record MetricasRedis(
    int TamanhoFila,
    bool JobAtivo,
    long ExecucoesConcluidas,
    long ExecucoesCanceladas,
    long ExecucoesTempoEsgotado,
    long ExecucoesErro,
    double TempoMedioBuscaMs);

public static class CriptografiaToken
{
    public static string GerarId()
    {
        Span<byte> bytes = stackalloc byte[16];
        RandomNumberGenerator.Fill(bytes);
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    public static string GerarToken()
    {
        Span<byte> bytes = stackalloc byte[16];
        RandomNumberGenerator.Fill(bytes);
        return Base64Url(bytes);
    }

    public static string Base64Url(ReadOnlySpan<byte> bytes)
    {
        var texto = Convert.ToBase64String(bytes);
        return texto.TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    public static string HashTokenHex(string token)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public static bool CompararToken(string? token, string? hashHex)
    {
        if (string.IsNullOrEmpty(token) || string.IsNullOrEmpty(hashHex)) return false;
        byte[] hashEsperado;
        try
        {
            hashEsperado = Convert.FromHexString(hashHex);
        }
        catch (FormatException)
        {
            return false;
        }
        var hashRecebido = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return hashRecebido.Length == hashEsperado.Length &&
               CryptographicOperations.FixedTimeEquals(hashRecebido, hashEsperado);
    }

    public static bool IdValido(string? id)
    {
        if (string.IsNullOrEmpty(id) || id.Length != 32) return false;
        foreach (var c in id)
        {
            if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
        }
        return true;
    }
}

public static class SerializacaoRedis
{
    public static readonly JsonSerializerOptions Opcoes = ContratoJson.Opcoes;

    public static string Serializar<T>(T valor) => JsonSerializer.Serialize(valor, Opcoes);

    public static EventoOtimizacao EventoSimples(
        string nome,
        string id,
        string situacao,
        int? posicao = null,
        int? estimativa = null,
        string? codigoErro = null) => new()
    {
        Evento = nome,
        IdOtimizacao = id,
        Situacao = situacao,
        PosicaoFila = posicao,
        TempoEstimadoEsperaSegundos = estimativa,
        CodigoErro = codigoErro,
    };

    public static string EnriquecerEventoComResultado(string eventoJson, string resultadoJson)
    {
        using var docEvento = JsonDocument.Parse(eventoJson);
        using var docResultado = JsonDocument.Parse(resultadoJson);
        using var ms = new MemoryStream();
        using (var writer = new Utf8JsonWriter(ms))
        {
            writer.WriteStartObject();
            foreach (var prop in docEvento.RootElement.EnumerateObject())
            {
                if (prop.NameEquals("resultado"))
                {
                    writer.WritePropertyName("resultado");
                    docResultado.RootElement.WriteTo(writer);
                    continue;
                }
                prop.WriteTo(writer);
            }
            if (!docEvento.RootElement.TryGetProperty("resultado", out _))
            {
                writer.WritePropertyName("resultado");
                docResultado.RootElement.WriteTo(writer);
            }
            writer.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }
}

public static class FormatacaoRedis
{
    public static string Inteiro(int valor) => valor.ToString(CultureInfo.InvariantCulture);
    public static int LerInteiro(string? valor, int padrao = 0) =>
        int.TryParse(valor, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : padrao;
    public static int? LerInteiroOpcional(string? valor) =>
        int.TryParse(valor, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : null;
    public static long LerLongo(string? valor, long padrao = 0) =>
        long.TryParse(valor, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : padrao;
    public static bool LerBooleano(string? valor) => valor is "1" or "true" or "True";
    public static DateTimeOffset? LerData(string? valor) =>
        DateTimeOffset.TryParse(valor, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var d) ? d : null;
    public static string Data(DateTimeOffset valor) =>
        valor.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);
}
