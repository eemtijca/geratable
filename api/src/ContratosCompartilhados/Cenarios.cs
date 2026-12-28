// Cenários, travas e configuração de perturbação mínima.
namespace ContratosCompartilhados;

public sealed record Cenario
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required SituacaoCenario Situacao { get; init; }
    public required DateTimeOffset CriadoEm { get; init; }
    public required OpcoesOtimizador OpcoesOtimizador { get; init; }
    public required IReadOnlyList<Trava> Travas { get; init; }
    public required ConfiguracaoPerturbacao Perturbacao { get; init; }
    public ResultadoOtimizacao? Resultado { get; init; }
}

public sealed record OpcoesOtimizador
{
    public required int LimiteTempoSegundos { get; init; }
    public required double LimiteFolgaRelativa { get; init; }
    public required ModoOtimizador Modo { get; init; }
}

public sealed record Trava
{
    public required string Id { get; init; }
    public required string IdEvento { get; init; }
    public required int Dia { get; init; }
    public required string IdTurno { get; init; }
    public required int IndiceTempo { get; init; }
    public string? IdSala { get; init; }
}

public sealed record ConfiguracaoPerturbacao
{
    public required bool Ativa { get; init; }
    public string? IdCenarioBase { get; init; }
    public required PesosPerturbacao Pesos { get; init; }
}

public sealed record PesosPerturbacao
{
    public required int NovoDiaProfessor { get; init; }
    public required int MudancaDiaTurma { get; init; }
    public required int TrocaHorarioMesmoDia { get; init; }
}
