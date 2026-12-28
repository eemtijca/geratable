// Recorte de rede enviado à API para executar uma otimização.
namespace ContratosCompartilhados;

public sealed record RequisicaoOtimizacao
{
    public required int VersaoEsquema { get; init; }
    public required Calendario Calendario { get; init; }
    public required Entidades Entidades { get; init; }
    public required IReadOnlyList<EventoMatriz> MatrizCurricular { get; init; }
    public required Restricoes Restricoes { get; init; }
    public required OpcoesOtimizador OpcoesOtimizador { get; init; }
    public required IReadOnlyList<Trava> Travas { get; init; }
    public required ConfiguracaoPerturbacao Perturbacao { get; init; }
    public IReadOnlyList<Alocacao>? AlocacoesBase { get; init; }
}
