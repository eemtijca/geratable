using ContratosCompartilhados;

namespace MotorOtimizacao;

public readonly record struct Slot(int Dia, string IdTurno, int IndiceTempo) : IComparable<Slot>
{
    public int CompareTo(Slot other)
    {
        var cmp = Dia.CompareTo(other.Dia);
        if (cmp != 0) return cmp;
        cmp = string.CompareOrdinal(IdTurno, other.IdTurno);
        if (cmp != 0) return cmp;
        return IndiceTempo.CompareTo(other.IndiceTempo);
    }

    public override string ToString() => $"({Dia},{IdTurno},{IndiceTempo})";
}

public sealed class DominioEvento
{
    public required string Id { get; init; }
    public required EventoMatriz Evento { get; init; }
    public required string Turno { get; init; }
    public required string Unidade { get; init; }
    public required IReadOnlyList<string> SalasFixas { get; init; }
    public required string? Grupo { get; init; }
    public required IReadOnlyList<string> SalasGrupo { get; init; }
    public required int Alunos { get; init; }
    public required ModoGeminacao ModoGeminacao { get; init; }
    public required bool PermiteDividir { get; init; }
    public SortedDictionary<int, int> TamanhosBlocos { get; } = new();
    public List<Slot> CandidatosAula { get; } = new();
    public SortedDictionary<int, List<Slot>> CandidatosBloco { get; } = new();
    public SortedDictionary<int, Dictionary<Slot, List<Slot>>> CoberturaBloco { get; } = new();
}

public sealed class ProblemaPreprocessado
{
    public RequisicaoOtimizacao Requisicao { get; set; } = null!;
    public ProjetoGrade? Projeto { get; set; }
    public List<int> Dias { get; set; } = [];
    public HashSet<int> DiasSet { get; set; } = [];
    public Dictionary<string, Turno> Turnos { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, List<TempoTurno>> Tempos { get; } = new(StringComparer.Ordinal);
    public Dictionary<(string, int), TempoTurno> TempoPorChave { get; } = new();
    public Dictionary<(string, int), int> IntervaloApos { get; } = new();
    public Dictionary<string, Unidade> Unidades { get; } = new(StringComparer.Ordinal);
    public Dictionary<(string, string), int> Deslocamentos { get; } = new();
    public Dictionary<string, Disciplina> Disciplinas { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, GrupoRecursos> Grupos { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, Sala> Salas { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, Turma> Turmas { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, Professor> Professores { get; } = new(StringComparer.Ordinal);
    public List<EventoMatriz> Eventos { get; set; } = [];
    public Dictionary<string, EventoMatriz> EventosPorId { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, DominioEvento> Dominios { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, List<string>> EventosPorTurma { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, List<string>> EventosPorProfessor { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, List<string>> EventosPorDisciplina { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, HashSet<string>> Ancestrais { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, HashSet<string>> Descendentes { get; } = new(StringComparer.Ordinal);
    public Dictionary<(string, int, string, int), StatusDisponibilidade> Disponibilidade { get; } = new();
    public HashSet<(string, int, string, int)> Preferencias { get; } = [];
    public HashSet<string> ProfessoresComPreferencia { get; } = new(StringComparer.Ordinal);
    public List<Trava> Travas { get; set; } = [];
    public Dictionary<string, List<Trava>> TravasPorEvento { get; } = new(StringComparer.Ordinal);
    public List<Alocacao> AlocacoesBase { get; set; } = [];
    public Dictionary<string, List<Slot>> PosicoesBase { get; } = new(StringComparer.Ordinal);
    public Dictionary<(string, Slot), string> SalaBasePorChave { get; } = new();
    public Dictionary<string, HashSet<int>> DiasBaseProfessor { get; } = new(StringComparer.Ordinal);
    public Restricoes Restricoes { get; set; } = null!;
    public List<string> ErrosPrecheck { get; set; } = [];

    public TempoTurno TempoDoSlot(Slot slot) => TempoPorChave[(slot.IdTurno, slot.IndiceTempo)];

    public int InicioAbsoluto(Slot slot) => (slot.Dia - 1) * 2000 + TempoDoSlot(slot).InicioMinutos;

    public int FimAbsoluto(Slot slot) => (slot.Dia - 1) * 2000 + TempoDoSlot(slot).FimMinutos;

    public int IntervaloEntre(Slot a, Slot b) =>
        (b.Dia - a.Dia) * 2000 + TempoDoSlot(b).InicioMinutos - TempoDoSlot(a).FimMinutos;

    public int Deslocamento(string unidadeA, string unidadeB)
    {
        if (unidadeA == unidadeB) return 0;
        return Deslocamentos.GetValueOrDefault((unidadeA, unidadeB), 0);
    }

    public bool TurmasEmConflito(string turmaA, string turmaB) =>
        turmaA == turmaB
        || (Ancestrais.TryGetValue(turmaB, out var ancB) && ancB.Contains(turmaA))
        || (Ancestrais.TryGetValue(turmaA, out var ancA) && ancA.Contains(turmaB));

    public IReadOnlyList<string> ProfessoresDoEvento(EventoMatriz evento) => evento.IdProfessores;

    public IReadOnlyList<string> TurmasDoEvento(EventoMatriz evento) => evento.IdTurmas;

    public List<string> EventosDoTurno(string turno) =>
        Eventos
            .Where(e => e.IdTurmas.Any(tid => Turmas[tid].IdTurno == turno))
            .Select(e => e.Id)
            .ToList();

    public List<string> ListaEventosPorTurma(string turma) =>
        EventosPorTurma.TryGetValue(turma, out var lista) ? lista : [];

    public List<string> ListaEventosPorProfessor(string professor) =>
        EventosPorProfessor.TryGetValue(professor, out var lista) ? lista : [];
}
