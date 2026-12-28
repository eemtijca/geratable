using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public delegate long LeitorValor(LinearExpr expr);

public static class AlgebraLinear
{
    public static readonly LinearExpr Zero = LinearExpr.Constant(0);

    public static bool EhZero(LinearExpr? expr) => expr is null || ReferenceEquals(expr, Zero);

    public static LinearExpr Somar(IEnumerable<LinearExpr?> itens)
    {
        var construtor = LinearExpr.NewBuilder();
        var temTermo = false;
        foreach (var item in itens)
        {
            if (EhZero(item)) continue;
            construtor.Add(item!);
            temTermo = true;
        }
        return temTermo ? construtor : Zero;
    }

    public static LinearExpr Somar(params LinearExpr?[] itens) => Somar((IEnumerable<LinearExpr?>)itens);

    public static LinearExpr Ponderado(IEnumerable<(LinearExpr? Expr, long Peso)> itens)
    {
        var construtor = LinearExpr.NewBuilder();
        var temTermo = false;
        foreach (var (expr, peso) in itens)
        {
            if (EhZero(expr) || peso == 0) continue;
            if (peso == 1)
            {
                construtor.Add(expr!);
            }
            else
            {
                construtor.AddTerm(expr!, peso);
            }
            temTermo = true;
        }
        return temTermo ? construtor : Zero;
    }

    public static LinearExpr Multiplicar(LinearExpr expr, long peso)
    {
        if (EhZero(expr) || peso == 0) return Zero;
        if (peso == 1) return expr;
        return LinearExpr.Term(expr, peso);
    }

    public static LinearExpr Subtrair(LinearExpr a, LinearExpr b)
    {
        var construtor = LinearExpr.NewBuilder();
        var temTermo = false;
        if (!EhZero(a))
        {
            construtor.Add(a);
            temTermo = true;
        }
        if (!EhZero(b))
        {
            construtor.AddTerm(b, -1);
            temTermo = true;
        }
        return temTermo ? construtor : Zero;
    }

    public static long ValorInteiro(LeitorValor leitor, LinearExpr? expr) =>
        EhZero(expr) ? 0 : leitor(expr!);
}

public sealed class TermoRegra
{
    public required string IdRegra { get; init; }
    public required OrigemRegra Origem { get; init; }
    public required Rigor Rigor { get; init; }
    public required int Peso { get; init; }
    public required string Descricao { get; init; }
    public required string Tipo { get; init; }
    public required LinearExpr ViolacoesVar { get; init; }
    public LinearExpr? PenalidadeVar { get; init; }
    public bool EntraObjetivo { get; init; }
    public string IdItem { get; init; } = "";
    public Func<LeitorValor, int>? Avaliador { get; init; }
}

public sealed class MetaGrupo
{
    public required OrigemRegra Origem { get; init; }
    public required string IdRegra { get; init; }
    public required string Descricao { get; init; }
    public RegraPersonalizadaBase? Regra { get; init; }
}

public sealed record FaltanteGeminacao(IntVar Falta, List<(BoolVar A, BoolVar B)> Pares, int Desejados);

public sealed record CorrespondenciaPerturbacao(string IdEvento, int IndiceBase, Slot Origem, Slot Destino, BoolVar Variavel);

public sealed class DadosPerturbacao
{
    public required List<CorrespondenciaPerturbacao> Correspondencias { get; init; }
    public required PesosPerturbacao Pesos { get; init; }
}

public sealed class ModeloConstruido
{
    public ModeloConstruido(ProblemaPreprocessado problema, CpModel modeloCp, bool modoDiagnostico = false)
    {
        Problema = problema;
        ModeloCp = modeloCp;
        ModoDiagnostico = modoDiagnostico;
    }

    public ProblemaPreprocessado Problema { get; }
    public CpModel ModeloCp { get; }
    public bool ModoDiagnostico { get; }
    public Dictionary<(string, Slot), BoolVar> Cobertura { get; } = new();
    public List<BoolVar> VariaveisColocacao { get; } = [];
    public List<BoolVar> Booleanas { get; } = [];
    public Dictionary<(string, int), List<(Slot Inicio, BoolVar Var)>> Blocos { get; } = new();
    public Dictionary<string, Dictionary<Slot, BoolVar>> VarsAula { get; } = new(StringComparer.Ordinal);
    public Dictionary<(string, int, string, int), LinearExpr> ProfOcc { get; } = new();
    public Dictionary<(string, int, string), LinearExpr> ProfTurnoAtivo { get; } = new();
    public Dictionary<(string, int), LinearExpr> ProfDiaAtivo { get; } = new();
    public Dictionary<string, int> ProfMinDiasEfetivo { get; } = new(StringComparer.Ordinal);
    public Dictionary<(string, string, int, string, int), LinearExpr> ProfUnidadeOcc { get; } = new();
    public Dictionary<(string, int, string, int), LinearExpr> TurmaOcc { get; } = new();
    public Dictionary<(string, string, int, string, int), LinearExpr> TurmaDiscOcc { get; } = new();
    public Dictionary<(string, int, string), IntVar> Janelas { get; } = new();
    public Dictionary<(string, int, string), List<LinearExpr>> JanelasPrefixo { get; } = new();
    public Dictionary<(string, int, string), List<LinearExpr>> JanelasSufixo { get; } = new();
    public Dictionary<(string, int, string), LinearExpr> JanelasAtivo { get; } = new();
    public List<TermoRegra> TermosRegras { get; } = [];
    public List<TermoRegra> TermosGeminacao { get; } = [];
    public Dictionary<string, BoolVar> Assuncoes { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, MetaGrupo> GruposMeta { get; } = new(StringComparer.Ordinal);
    public DadosPerturbacao? Perturbacao { get; set; }
    public Dictionary<(string, Slot), string> TravasSala { get; } = new();
    public IntVar? CustoPerturbacaoVar { get; set; }
    public IntVar? AlteracoesPerturbacaoVar { get; set; }
    public int EstagioPerturbacao { get; set; }
    public int? TetoPerturbacao { get; set; }
    public List<IntervalVar> IntervalosGrupo { get; } = [];
    public List<FaltanteGeminacao> FaltantesGem { get; } = [];

    public BoolVar RegistrarBooleana(BoolVar var)
    {
        Booleanas.Add(var);
        return var;
    }

    public List<TermoRegra> TodosOsTermos()
    {
        var lista = new List<TermoRegra>(TermosGeminacao.Count + TermosRegras.Count);
        lista.AddRange(TermosGeminacao);
        lista.AddRange(TermosRegras);
        return lista;
    }
}
