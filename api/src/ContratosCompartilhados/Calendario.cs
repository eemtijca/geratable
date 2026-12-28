// Estruturas de calendário letivo e turnos com tempo híbrido.
namespace ContratosCompartilhados;

public sealed record Calendario
{
    public required IReadOnlyList<int> DiasLetivos { get; init; }
    public required IReadOnlyList<Turno> Turnos { get; init; }
}

public sealed record Turno
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required IReadOnlyList<TempoTurno> Tempos { get; init; }
}

public sealed record TempoTurno
{
    public required int Indice { get; init; }
    public required string Rotulo { get; init; }
    public required int InicioMinutos { get; init; }
    public required int FimMinutos { get; init; }
    public required int IntervaloAposMinutos { get; init; }
}
