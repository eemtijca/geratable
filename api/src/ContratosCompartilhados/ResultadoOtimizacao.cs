// Resultado da otimização, auditoria, diagnóstico IIS e diferença de perturbação.
namespace ContratosCompartilhados;

public sealed record ResultadoOtimizacao
{
    public required StatusResultado Status { get; init; }
    public required string VersaoMotor { get; init; }
    public required DateTimeOffset ResolvidoEm { get; init; }
    public required MetricasResultado Metricas { get; init; }
    public required IReadOnlyList<Alocacao> Alocacoes { get; init; }
    public required IReadOnlyList<ItemAuditoria> Auditoria { get; init; }
    public DiagnosticoInviabilidade? DiagnosticoInviabilidade { get; init; }
    public DiferencaPerturbacao? DiferencaPerturbacao { get; init; }
}

public sealed record MetricasResultado
{
    public required int TempoMontagemMs { get; init; }
    public required int TempoBuscaMs { get; init; }
    public required double PicoMemoriaMb { get; init; }
    public required double CustoTotal { get; init; }
    public required double PenalidadeObrigatoria { get; init; }
    public required double PenalidadePreferencial { get; init; }
    public double? FolgaRelativa { get; init; }
    public required bool OtimoComprovado { get; init; }
}

public sealed record Alocacao
{
    public required string Id { get; init; }
    public required string IdEvento { get; init; }
    public required int Dia { get; init; }
    public required string IdTurno { get; init; }
    public required int IndiceTempo { get; init; }
    public string? IdSala { get; init; }
}

public sealed record ItemAuditoria
{
    public required string Id { get; init; }
    public required string IdRegra { get; init; }
    public required OrigemRegra Origem { get; init; }
    public required Rigor Rigor { get; init; }
    public required bool Satisfeita { get; init; }
    public required int Violacoes { get; init; }
    public required double Penalidade { get; init; }
    public required string Descricao { get; init; }
}

public sealed record DiagnosticoInviabilidade
{
    public required int TempoCalculoMs { get; init; }
    public required bool MinimalidadeVerificada { get; init; }
    public required string Resumo { get; init; }
    public required IReadOnlyList<RegraConflitante> RegrasConflitantes { get; init; }
    public required IReadOnlyList<AcaoSugerida> AcoesSugeridas { get; init; }
}

public sealed record RegraConflitante
{
    public required OrigemRegra Origem { get; init; }
    public required string IdRegra { get; init; }
    public required IReadOnlyList<string> Entidades { get; init; }
    public required string Descricao { get; init; }
}

public sealed record AcaoSugerida
{
    public required string Id { get; init; }
    public required string Descricao { get; init; }
    public required IReadOnlyList<string> IdsRegras { get; init; }
}

public sealed record DiferencaPerturbacao
{
    public required string IdCenarioBase { get; init; }
    public required int TotaisPreservados { get; init; }
    public required int TotaisAlterados { get; init; }
    public required double PercentualPreservado { get; init; }
    public required ContagemSeveridade ContagemPorSeveridade { get; init; }
    public required IReadOnlyList<AlteracaoPerturbacao> Alteracoes { get; init; }
}

public sealed record ContagemSeveridade
{
    public required int NovoDiaProfessor { get; init; }
    public required int MudancaDiaTurma { get; init; }
    public required int TrocaHorarioMesmoDia { get; init; }
}

public sealed record AlteracaoPerturbacao
{
    public required string Id { get; init; }
    public required string IdEvento { get; init; }
    public required SeveridadePerturbacao Severidade { get; init; }
    public required PosicaoAlocacao Origem { get; init; }
    public required PosicaoAlocacao Destino { get; init; }
}

public sealed record PosicaoAlocacao
{
    public required int Dia { get; init; }
    public required string IdTurno { get; init; }
    public required int IndiceTempo { get; init; }
    public string? IdSala { get; init; }
}
