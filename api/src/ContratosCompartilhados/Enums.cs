// Enumerações do contrato .grade.json v1.
using System.Text.Json.Serialization;

namespace ContratosCompartilhados;

public enum CargaCognitiva
{
    [JsonStringEnumMemberName("alta")] Alta,
    [JsonStringEnumMemberName("media")] Media,
    [JsonStringEnumMemberName("baixa")] Baixa,
}

public enum TipoSala
{
    [JsonStringEnumMemberName("regular")] Regular,
    [JsonStringEnumMemberName("laboratorio")] Laboratorio,
    [JsonStringEnumMemberName("quadra")] Quadra,
    [JsonStringEnumMemberName("auditorio")] Auditorio,
    [JsonStringEnumMemberName("outro")] Outro,
}

public enum SegmentoEnsino
{
    [JsonStringEnumMemberName("fundamental_1")] Fundamental1,
    [JsonStringEnumMemberName("fundamental_2")] Fundamental2,
    [JsonStringEnumMemberName("medio")] Medio,
    [JsonStringEnumMemberName("medio_integral")] MedioIntegral,
    [JsonStringEnumMemberName("eja")] Eja,
}

public enum StatusDisponibilidade
{
    [JsonStringEnumMemberName("disponivel")] Disponivel,
    [JsonStringEnumMemberName("indisponivel")] Indisponivel,
    [JsonStringEnumMemberName("preferencial")] Preferencial,
}

public enum ModoGeminacao
{
    [JsonStringEnumMemberName("rigido")] Rigido,
    [JsonStringEnumMemberName("preferencial")] Preferencial,
    [JsonStringEnumMemberName("proibido")] Proibido,
    [JsonStringEnumMemberName("livre")] Livre,
}

public enum ModoRequisitoSala
{
    [JsonStringEnumMemberName("sala_base")] SalaBase,
    [JsonStringEnumMemberName("sala_especifica")] SalaEspecifica,
    [JsonStringEnumMemberName("grupo_recursos")] GrupoRecursos,
    [JsonStringEnumMemberName("qualquer")] Qualquer,
}

public enum Rigor
{
    [JsonStringEnumMemberName("obrigatoria")] Obrigatoria,
    [JsonStringEnumMemberName("preferencial")] Preferencial,
}

public enum TipoAlvoMaximoConsecutivas
{
    [JsonStringEnumMemberName("professor")] Professor,
    [JsonStringEnumMemberName("turma")] Turma,
}

public enum TipoAlvoPreferencia
{
    [JsonStringEnumMemberName("professor")] Professor,
    [JsonStringEnumMemberName("turma")] Turma,
    [JsonStringEnumMemberName("disciplina")] Disciplina,
    [JsonStringEnumMemberName("evento")] Evento,
}

public enum AcaoPreferencia
{
    [JsonStringEnumMemberName("proibir")] Proibir,
    [JsonStringEnumMemberName("priorizar")] Priorizar,
    [JsonStringEnumMemberName("evitar")] Evitar,
}

public enum SituacaoCenario
{
    [JsonStringEnumMemberName("rascunho")] Rascunho,
    [JsonStringEnumMemberName("em_revisao")] EmRevisao,
    [JsonStringEnumMemberName("publicado")] Publicado,
    [JsonStringEnumMemberName("arquivado")] Arquivado,
}

public enum ModoOtimizador
{
    [JsonStringEnumMemberName("do_zero")] DoZero,
    [JsonStringEnumMemberName("completar_destravadas")] CompletarDestravadas,
    [JsonStringEnumMemberName("perturbacao_minima")] PerturbacaoMinima,
}

public enum StatusResultado
{
    [JsonStringEnumMemberName("otimo")] Otimo,
    [JsonStringEnumMemberName("viavel")] Viavel,
    [JsonStringEnumMemberName("inviavel")] Inviavel,
    [JsonStringEnumMemberName("tempo_esgotado_sem_solucao")] TempoEsgotadoSemSolucao,
    [JsonStringEnumMemberName("cancelado")] Cancelado,
}

public enum OrigemRegra
{
    [JsonStringEnumMemberName("global")] Global,
    [JsonStringEnumMemberName("personalizada")] Personalizada,
    [JsonStringEnumMemberName("estrutural")] Estrutural,
}

public enum SeveridadePerturbacao
{
    [JsonStringEnumMemberName("novo_dia_professor")] NovoDiaProfessor,
    [JsonStringEnumMemberName("mudanca_dia_turma")] MudancaDiaTurma,
    [JsonStringEnumMemberName("troca_horario_mesmo_dia")] TrocaHorarioMesmoDia,
}
