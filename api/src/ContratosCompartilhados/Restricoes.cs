// Diretrizes globais e regras personalizadas polimórficas do contrato v1.
using System.Text.Json.Serialization;

namespace ContratosCompartilhados;

public sealed record Restricoes
{
    public required RestricoesGlobais Globais { get; init; }
    public required IReadOnlyList<RegraPersonalizadaBase> RegrasPersonalizadas { get; init; }
}

public sealed record RestricoesGlobais
{
    public required DiretrizJanelasProfessores JanelasProfessores { get; init; }
    public required DiretrizCompactacaoDias CompactacaoDiasProfessores { get; init; }
    public required DiretrizEvitarDisciplinaConsecutiva EvitarMesmaDisciplinaDiasConsecutivos { get; init; }
    public required DiretrizCargaCognitiva PriorizarCargaCognitivaAltaInicio { get; init; }
    public required DiretrizProibirAulaIsolada ProibirAulaIsoladaProfessor { get; init; }
    public required DiretrizPreferenciasProfessores RespeitarPreferenciasProfessores { get; init; }
}

public abstract record DiretrizGlobalBase
{
    public required bool Ativa { get; init; }
    public required Rigor Rigor { get; init; }
    public required int Peso { get; init; }
}

public sealed record DiretrizJanelasProfessores : DiretrizGlobalBase
{
    public int? LimiteJanelasPorDia { get; init; }
}

public sealed record DiretrizCompactacaoDias : DiretrizGlobalBase;

public sealed record DiretrizEvitarDisciplinaConsecutiva : DiretrizGlobalBase;

public sealed record DiretrizCargaCognitiva : DiretrizGlobalBase
{
    public required int IndiceMaximoTempo { get; init; }
}

public sealed record DiretrizProibirAulaIsolada : DiretrizGlobalBase;

public sealed record DiretrizPreferenciasProfessores : DiretrizGlobalBase;

[JsonPolymorphic(
    TypeDiscriminatorPropertyName = "tipo",
    UnknownDerivedTypeHandling = JsonUnknownDerivedTypeHandling.FailSerialization)]
[JsonDerivedType(typeof(RegraMaximoConsecutivas), "maximo_consecutivas")]
[JsonDerivedType(typeof(RegraMaximoDiasTrabalho), "maximo_dias_trabalho")]
[JsonDerivedType(typeof(RegraEvitarAposDisciplina), "evitar_apos_disciplina")]
[JsonDerivedType(typeof(RegraDescansoInterjornada), "descanso_interjornada")]
[JsonDerivedType(typeof(RegraEventosSincronizados), "eventos_sincronizados")]
[JsonDerivedType(typeof(RegraPreferenciaFaixaHoraria), "preferencia_faixa_horaria")]
[JsonDerivedType(typeof(RegraIntervaloMinimoDias), "intervalo_minimo_dias")]
[JsonDerivedType(typeof(RegraMaximoAulasDiaDisciplina), "maximo_aulas_dia_disciplina")]
public abstract record RegraPersonalizadaBase
{
    public required string Id { get; init; }
    public required bool Ativa { get; init; }
    public required Rigor Rigor { get; init; }
    public required int Peso { get; init; }
    public required string Rotulo { get; init; }
}

public sealed record RegraMaximoConsecutivas : RegraPersonalizadaBase
{
    public required TipoAlvoMaximoConsecutivas TipoAlvo { get; init; }
    public required IReadOnlyList<string> IdsAlvos { get; init; }
    public required int MaximoTempos { get; init; }
}

public sealed record RegraMaximoDiasTrabalho : RegraPersonalizadaBase
{
    public required IReadOnlyList<string> IdsProfessores { get; init; }
    public required int MaximoDias { get; init; }
}

public sealed record RegraEvitarAposDisciplina : RegraPersonalizadaBase
{
    public required IReadOnlyList<string> IdsTurmas { get; init; }
    public required string IdDisciplinaPrimeira { get; init; }
    public required string IdDisciplinaSegunda { get; init; }
    public required bool IgnorarSeSeparadasPorIntervalo { get; init; }
}

public sealed record RegraDescansoInterjornada : RegraPersonalizadaBase
{
    public required IReadOnlyList<string> IdsProfessores { get; init; }
    public required string IdTurnoFinal { get; init; }
    public required IReadOnlyList<int> IndicesTemposFinais { get; init; }
    public required string IdTurnoInicial { get; init; }
    public required IReadOnlyList<int> IndicesTemposIniciais { get; init; }
}

public sealed record RegraEventosSincronizados : RegraPersonalizadaBase
{
    public required IReadOnlyList<string> IdsEventos { get; init; }
}

public sealed record RegraPreferenciaFaixaHoraria : RegraPersonalizadaBase
{
    public required TipoAlvoPreferencia TipoAlvo { get; init; }
    public required IReadOnlyList<string> IdsAlvos { get; init; }
    public required AcaoPreferencia Acao { get; init; }
    public required IReadOnlyList<ReferenciaHorario> Horarios { get; init; }
}

public sealed record ReferenciaHorario
{
    public required int Dia { get; init; }
    public required string IdTurno { get; init; }
    public required int IndiceTempo { get; init; }
}

public sealed record RegraIntervaloMinimoDias : RegraPersonalizadaBase
{
    public required IReadOnlyList<string> IdsTurmas { get; init; }
    public required string IdDisciplina { get; init; }
    public required int MinimoDias { get; init; }
}

public sealed record RegraMaximoAulasDiaDisciplina : RegraPersonalizadaBase
{
    public required IReadOnlyList<string> IdsTurmas { get; init; }
    public required string IdDisciplina { get; init; }
    public required int MaximoAulasPorDia { get; init; }
}
