// Eventos da matriz curricular e requisito de sala.
namespace ContratosCompartilhados;

public sealed record EventoMatriz
{
    public required string Id { get; init; }
    public required string IdDisciplina { get; init; }
    public required IReadOnlyList<string> IdTurmas { get; init; }
    public required IReadOnlyList<string> IdProfessores { get; init; }
    public required int AulasSemanais { get; init; }
    public required IReadOnlyList<int> PadraoBlocos { get; init; }
    public required ModoGeminacao ModoGeminacao { get; init; }
    public required bool PermiteDividirNoIntervalo { get; init; }
    public required int MaximoAulasPorDia { get; init; }
    public required RequisitoSala RequisitoSala { get; init; }
}

public sealed record RequisitoSala
{
    public required ModoRequisitoSala Modo { get; init; }
    public string? IdSala { get; init; }
    public string? IdGrupoRecursos { get; init; }
}
