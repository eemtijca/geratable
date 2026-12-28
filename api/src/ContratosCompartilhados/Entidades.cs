// Entidades escolares do contrato .grade.json v1.
namespace ContratosCompartilhados;

public sealed record Entidades
{
    public required IReadOnlyList<Unidade> Unidades { get; init; }
    public required IReadOnlyList<Disciplina> Disciplinas { get; init; }
    public required IReadOnlyList<GrupoRecursos> GruposRecursos { get; init; }
    public required IReadOnlyList<Sala> Salas { get; init; }
    public required IReadOnlyList<Turma> Turmas { get; init; }
    public required IReadOnlyList<Professor> Professores { get; init; }
}

public sealed record Unidade
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required IReadOnlyDictionary<string, int> DeslocamentosMinutos { get; init; }
}

public sealed record Disciplina
{
    public required string Id { get; init; }
    public required string Sigla { get; init; }
    public required string Nome { get; init; }
    public required string CorHex { get; init; }
    public required CargaCognitiva CargaCognitiva { get; init; }
}

public sealed record GrupoRecursos
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required IReadOnlyList<string> IdsSalas { get; init; }
}

public sealed record Sala
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required string IdUnidade { get; init; }
    public required int Capacidade { get; init; }
    public required TipoSala Tipo { get; init; }
    public required IReadOnlyList<string> DisciplinasExclusivas { get; init; }
}

public sealed record Turma
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required string Serie { get; init; }
    public required SegmentoEnsino Segmento { get; init; }
    public required string IdTurno { get; init; }
    public required string IdUnidade { get; init; }
    public required int QuantidadeAlunos { get; init; }
    public string? IdSalaBase { get; init; }
    public string? IdTurmaPai { get; init; }
}

public sealed record Professor
{
    public required string Id { get; init; }
    public required string Nome { get; init; }
    public required IReadOnlyList<string> DisciplinasHabilitadas { get; init; }
    public required int CargaSemanalMinima { get; init; }
    public required int CargaSemanalMaxima { get; init; }
    public required int MaximoAulasDiarias { get; init; }
    public required int MaximoAulasConsecutivas { get; init; }
    public required int MaximoDiasTrabalho { get; init; }
    public required IReadOnlyList<DisponibilidadeProfessor> Disponibilidade { get; init; }
}

public sealed record DisponibilidadeProfessor
{
    public required int Dia { get; init; }
    public required string IdTurno { get; init; }
    public required int IndiceTempo { get; init; }
    public required StatusDisponibilidade Status { get; init; }
}
