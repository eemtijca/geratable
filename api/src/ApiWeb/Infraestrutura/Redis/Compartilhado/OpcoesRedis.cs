// Configuração compartilhada de conexão e expiração no Redis volátil.
namespace ApiWeb.Infraestrutura.Redis.Compartilhado;

public sealed class OpcoesRedis
{
    public const int TtlMaximoSegundos = 900;

    public string Host { get; set; } = "localhost";
    public int Porta { get; set; } = 6379;
    public string Senha { get; set; } = string.Empty;
    public bool UsarSsl { get; set; }
    public int TtlSegundos { get; set; } = TtlMaximoSegundos;
    public string PrefixoChaves { get; set; } = "geratable";
    public int TimeoutMs { get; set; } = 3000;
    public int BufferEventos { get; set; } = 200;

    public void Validar()
    {
        if (string.IsNullOrWhiteSpace(Host))
            throw new InvalidOperationException("Redis:Host é obrigatório.");
        if (Porta is < 1 or > 65535)
            throw new InvalidOperationException("Redis:Porta deve estar entre 1 e 65535.");
        if (TtlSegundos is < 1 or > TtlMaximoSegundos)
            throw new InvalidOperationException("Redis:TtlSegundos deve estar entre 1 e 900.");
        if (BufferEventos is < 10 or > 5000)
            throw new InvalidOperationException("Redis:BufferEventos deve estar entre 10 e 5000.");
        if (string.IsNullOrWhiteSpace(PrefixoChaves) || PrefixoChaves.Any(char.IsWhiteSpace))
            throw new InvalidOperationException("Redis:PrefixoChaves não pode conter espaços.");
        if (TimeoutMs is < 100 or > 60000)
            throw new InvalidOperationException("Redis:TimeoutMs deve estar entre 100 e 60000.");
    }

    public int TtlMilissegundos => TtlSegundos * 1000;
}

public sealed class OpcoesFila
{
    public int MaximaPendentes { get; set; } = 10;
    public int TempoMedioJobSegundos { get; set; } = 120;
    public int RetryAfterPadraoSegundos { get; set; } = 60;

    public void Validar()
    {
        if (MaximaPendentes is < 1 or > 100)
            throw new InvalidOperationException("Fila:MaximaPendentes deve estar entre 1 e 100.");
        if (TempoMedioJobSegundos is < 1 or > 900)
            throw new InvalidOperationException("Fila:TempoMedioJobSegundos deve estar entre 1 e 900.");
        if (RetryAfterPadraoSegundos is < 1 or > 900)
            throw new InvalidOperationException("Fila:RetryAfterPadraoSegundos deve estar entre 1 e 900.");
    }
}
