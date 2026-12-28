// Contadores agregados sem PII da ApiWeb.
namespace ApiWeb.Servicos;

public sealed class MetricasServico
{
    private long _http400;
    private long _http413;
    private long _http429;
    private long _conexoesSseAtivas;

    public long Http400 => Interlocked.Read(ref _http400);
    public long Http413 => Interlocked.Read(ref _http413);
    public long Http429 => Interlocked.Read(ref _http429);
    public long ConexoesSseAtivas => Interlocked.Read(ref _conexoesSseAtivas);

    public void IncrementarHttp(int status)
    {
        if (status == 400) Interlocked.Increment(ref _http400);
        else if (status == 413) Interlocked.Increment(ref _http413);
        else if (status == 429) Interlocked.Increment(ref _http429);
    }

    public void IncrementarConexoesSse() => Interlocked.Increment(ref _conexoesSseAtivas);
    public void DecrementarConexoesSse() => Interlocked.Decrement(ref _conexoesSseAtivas);
}
