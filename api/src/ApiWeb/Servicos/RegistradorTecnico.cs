// Logs estruturados Zero-PII com lista fechada de campos técnicos.
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ApiWeb.Servicos;

public sealed record RegistroTecnico
{
    public DateTimeOffset Timestamp { get; init; } = DateTimeOffset.UtcNow;
    public required string Evento { get; init; }
    public string? Nivel { get; init; }
    public string? IdOtimizacao { get; init; }
    public string? Situacao { get; init; }
    public long? TempoFilaMs { get; init; }
    public int? TempoMontagemMs { get; init; }
    public int? TempoBuscaMs { get; init; }
    public int? TempoTotalMs { get; init; }
    public double? PicoMemoriaMb { get; init; }
    public int? QtdTurmas { get; init; }
    public int? QtdProfessores { get; init; }
    public int? QtdEventos { get; init; }
    public int? QtdRegras { get; init; }
    public string? CodigoErro { get; init; }
    public string? IpHash { get; init; }
    public int? StatusHttp { get; init; }
}

public interface ISaidaLogTecnico
{
    void Escrever(string linhaJson);
}

public sealed class SaidaConsoleLogTecnico : ISaidaLogTecnico
{
    private readonly object _trava = new();

    public void Escrever(string linhaJson)
    {
        lock (_trava)
        {
            try
            {
                Console.Out.WriteLine(linhaJson);
                Console.Out.Flush();
            }
            catch (IOException)
            {
            }
        }
    }
}

public sealed class RegistradorTecnico
{
    public static readonly IReadOnlySet<string> CamposPermitidos = new HashSet<string>(StringComparer.Ordinal)
    {
        "timestamp", "evento", "nivel", "idOtimizacao", "situacao", "tempoFilaMs",
        "tempoMontagemMs", "tempoBuscaMs", "tempoTotalMs", "picoMemoriaMb", "qtdTurmas",
        "qtdProfessores", "qtdEventos", "qtdRegras", "codigoErro", "ipHash", "statusHttp",
    };

    private static readonly JsonSerializerOptions OpcoesJson = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
    };

    private readonly ISaidaLogTecnico _saida;

    public RegistradorTecnico(ISaidaLogTecnico saida)
    {
        _saida = saida;
    }

    public void Registrar(RegistroTecnico registro)
    {
        var linha = JsonSerializer.Serialize(registro, OpcoesJson);
        _saida.Escrever(linha);
    }
}
