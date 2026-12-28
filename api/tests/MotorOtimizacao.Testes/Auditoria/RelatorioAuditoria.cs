using ContratosCompartilhados;

namespace AuditoriaIndependente;

public sealed record RelatorioAuditoria(
    bool Valido,
    IReadOnlyList<string> Erros,
    IReadOnlyList<ItemAuditoria> ItensAuditoria,
    double PenalidadeObrigatoria,
    double PenalidadePreferencial,
    double CustoTotal,
    IReadOnlyDictionary<string, object?> Contagens);
