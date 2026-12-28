// Opções configuráveis da ApiWeb, com validação de invariantes operacionais.
using ApiWeb.Infraestrutura.Redis.Compartilhado;

namespace ApiWeb.Configuracao;

public sealed class OpcoesApiWeb
{
    public OpcoesRedis Redis { get; set; } = new();
    public OpcoesFila Fila { get; set; } = new();
    public OpcoesLimites Limites { get; set; } = new();
    public OpcoesTempo Tempo { get; set; } = new();
    public OpcoesRateLimit RateLimit { get; set; } = new();
    public OpcoesSse Sse { get; set; } = new();
    public OpcoesProxy Proxy { get; set; } = new();
    public OpcoesCors Cors { get; set; } = new();
    public OpcoesMetricas Metricas { get; set; } = new();

    public void Validar()
    {
        Redis.Validar();
        Fila.Validar();
        Limites.Validar();
        Tempo.Validar();
        RateLimit.Validar();
        Sse.Validar();
        Proxy.Validar();
        Cors.Validar();
    }
}

public sealed class OpcoesLimites
{
    public int MaxTurmas { get; set; } = 60;
    public int MaxProfessores { get; set; } = 150;
    public int MaxTurnos { get; set; } = 6;
    public int MaxTemposPorTurno { get; set; } = 15;
    public int MaxEventos { get; set; } = 1500;
    public int MaxRegras { get; set; } = 100;
    public int MaxCorpoBytes { get; set; } = 2 * 1024 * 1024;

    public void Validar()
    {
        if (MaxTurmas is < 1 or > 60)
            throw new InvalidOperationException("Limites:MaxTurmas deve estar entre 1 e 60.");
        if (MaxProfessores is < 0 or > 150)
            throw new InvalidOperationException("Limites:MaxProfessores deve estar entre 0 e 150.");
        if (MaxTurnos is < 1 or > 6)
            throw new InvalidOperationException("Limites:MaxTurnos deve estar entre 1 e 6.");
        if (MaxTemposPorTurno is < 1 or > 15)
            throw new InvalidOperationException("Limites:MaxTemposPorTurno deve estar entre 1 e 15.");
        if (MaxEventos is < 1 or > 1500)
            throw new InvalidOperationException("Limites:MaxEventos deve estar entre 1 e 1500.");
        if (MaxRegras is < 0 or > 100)
            throw new InvalidOperationException("Limites:MaxRegras deve estar entre 0 e 100.");
        if (MaxCorpoBytes is < 1 or > 2 * 1024 * 1024)
            throw new InvalidOperationException("Limites:MaxCorpoBytes não pode exceder 2 MB.");
    }
}

public sealed class OpcoesTempo
{
    public int LimiteTempoMaximoSegundos { get; set; } = 180;
    public int? TtlTravaIpSegundos { get; set; }

    public void Validar()
    {
        if (LimiteTempoMaximoSegundos is < 1 or > 180)
            throw new InvalidOperationException("Tempo:LimiteTempoMaximoSegundos deve estar entre 1 e 180.");
        if (TtlTravaIpSegundos is not null &&
            (TtlTravaIpSegundos < LimiteTempoMaximoSegundos || TtlTravaIpSegundos > OpcoesRedis.TtlMaximoSegundos))
            throw new InvalidOperationException("Tempo:TtlTravaIpSegundos deve cobrir o limite máximo e não exceder 900.");
    }

    public int CalcularTtlTravaIpMs(OpcoesRedis redis)
    {
        var segundos = TtlTravaIpSegundos ?? Math.Min(redis.TtlSegundos, LimiteTempoMaximoSegundos + 30);
        segundos = Math.Clamp(segundos, 1, Math.Min(redis.TtlSegundos, OpcoesRedis.TtlMaximoSegundos));
        return segundos * 1000;
    }
}

public sealed class OpcoesRateLimit
{
    public int CriacaoPermitLimit { get; set; } = 3;
    public int CriacaoJanelaSegundos { get; set; } = 600;
    public int CriacaoRetryAfterSegundos { get; set; } = 600;
    public int SsePorIp { get; set; } = 3;
    public int SseGlobais { get; set; } = 30;
    public int SseRetryAfterSegundos { get; set; } = 5;

    public void Validar()
    {
        if (CriacaoPermitLimit is < 1 or > 1000)
            throw new InvalidOperationException("RateLimit:CriacaoPermitLimit deve estar entre 1 e 1000.");
        if (CriacaoJanelaSegundos is < 1 or > 3600)
            throw new InvalidOperationException("RateLimit:CriacaoJanelaSegundos deve estar entre 1 e 3600.");
        if (CriacaoRetryAfterSegundos is < 1 or > 3600)
            throw new InvalidOperationException("RateLimit:CriacaoRetryAfterSegundos deve estar entre 1 e 3600.");
        if (SsePorIp is < 1 or > 100)
            throw new InvalidOperationException("RateLimit:SsePorIp deve estar entre 1 e 100.");
        if (SseGlobais is < 1 or > 1000)
            throw new InvalidOperationException("RateLimit:SseGlobais deve estar entre 1 e 1000.");
        if (SseRetryAfterSegundos is < 1 or > 3600)
            throw new InvalidOperationException("RateLimit:SseRetryAfterSegundos deve estar entre 1 e 3600.");
    }
}

public sealed class OpcoesSse
{
    public int HeartbeatSegundos { get; set; } = 15;
    public int RetryMs { get; set; } = 3000;

    public void Validar()
    {
        if (HeartbeatSegundos is < 1 or > 120)
            throw new InvalidOperationException("Sse:HeartbeatSegundos deve estar entre 1 e 120.");
        if (RetryMs is < 100 or > 60000)
            throw new InvalidOperationException("Sse:RetryMs deve estar entre 100 e 60000.");
    }
}

public sealed class OpcoesProxy
{
    public List<string> ProxiesConfiaveis { get; set; } = ["127.0.0.1", "::1"];
    public List<string> RedesConfiaveis { get; set; } = [];
    public int LimiteEncaminhamentos { get; set; } = 1;

    public void Validar()
    {
        if (LimiteEncaminhamentos is < 1 or > 10)
            throw new InvalidOperationException("Proxy:LimiteEncaminhamentos deve estar entre 1 e 10.");
    }
}

public sealed class OpcoesCors
{
    public List<string> OrigensPermitidas { get; set; } = [];

    public void Validar()
    {
        foreach (var origem in OrigensPermitidas)
        {
            if (string.IsNullOrWhiteSpace(origem) || origem.Contains('*'))
                throw new InvalidOperationException("Cors:OrigensPermitidas não admite curinga ou origem vazia.");
            if (!Uri.TryCreate(origem, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
                throw new InvalidOperationException("Cors:OrigensPermitidas contém origem inválida.");
        }
    }
}

public sealed class OpcoesMetricas
{
    public List<string> RedesPermitidas { get; set; } =
    [
        "127.0.0.1/32",
        "::1/128",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
    ];
}
