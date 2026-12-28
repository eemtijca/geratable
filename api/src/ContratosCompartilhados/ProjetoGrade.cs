// Raiz do arquivo portátil .grade.json v1.
namespace ContratosCompartilhados;

public sealed record ProjetoGrade
{
    public required int VersaoEsquema { get; init; }
    public required Projeto Projeto { get; init; }
    public required Calendario Calendario { get; init; }
    public required Entidades Entidades { get; init; }
    public required IReadOnlyList<EventoMatriz> MatrizCurricular { get; init; }
    public required Restricoes Restricoes { get; init; }
    public required IReadOnlyList<Cenario> Cenarios { get; init; }
}

public sealed record Projeto
{
    public required string Id { get; init; }
    public required string NomeEscola { get; init; }
    public required int AnoLetivo { get; init; }
    public required DateTimeOffset CriadoEm { get; init; }
    public required DateTimeOffset AtualizadoEm { get; init; }
}
