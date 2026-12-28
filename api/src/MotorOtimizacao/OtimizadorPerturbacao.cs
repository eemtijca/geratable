using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class OtimizadorPerturbacao
{
    private readonly ConstrutorModelo _c;
    private readonly ModeloConstruido _mc;
    private readonly ProblemaPreprocessado _p;

    public OtimizadorPerturbacao(ConstrutorModelo construtor)
    {
        _c = construtor;
        _mc = construtor.Mc;
        _p = construtor.Problema;
    }

    public void Aplicar(int estagio, int? teto = null)
    {
        if (!_p.Requisicao.Perturbacao.Ativa) return;
        var pesos = _p.Requisicao.Perturbacao.Pesos;
        var wNovo = pesos.NovoDiaProfessor;
        var wDia = pesos.MudancaDiaTurma;
        var wTroca = pesos.TrocaHorarioMesmoDia;

        var matchingVars = new List<CorrespondenciaPerturbacao>();
        var custoTermos = new List<LinearExpr>();
        var alterTermos = new List<LinearExpr>();
        var maxCustoTotal = 0;
        var maxAlterTotal = 0;

        foreach (var evento in _p.Eventos)
        {
            var eid = evento.Id;
            var basePos = _p.PosicoesBase.GetValueOrDefault(eid, []).ToList();
            if (basePos.Count == 0) continue;
            var slotsEvento = new HashSet<Slot>();
            foreach (var ((eidCob, slot), _) in _mc.Cobertura)
            {
                if (eidCob == eid) slotsEvento.Add(slot);
            }
            var slotsOrdenados = slotsEvento.OrderBy(s => s).ToList();
            if (slotsOrdenados.Count == 0) continue;
            var professores = evento.IdProfessores;
            var varsPorBaseSlot = new Dictionary<(int Bi, Slot Slot), BoolVar>();
            for (var bi = 0; bi < basePos.Count; bi++)
            {
                var origem = basePos[bi];
                var varsBi = new List<BoolVar>();
                foreach (var slot in slotsOrdenados)
                {
                    var var = _c.NovaBooleana(
                        $"match_{eid}_{bi}_{slot.Dia}_{slot.IdTurno}_{slot.IndiceTempo}");
                    varsBi.Add(var);
                    matchingVars.Add(new CorrespondenciaPerturbacao(eid, bi, origem, slot, var));
                    varsPorBaseSlot[(bi, slot)] = var;
                    var preservado = slot == origem;
                    int pesoMov;
                    if (preservado)
                    {
                        pesoMov = 0;
                    }
                    else if (slot.Dia == origem.Dia)
                    {
                        pesoMov = wTroca;
                    }
                    else
                    {
                        var novoDia = professores.Any(pid =>
                            !_p.DiasBaseProfessor.TryGetValue(pid, out var dias) || !dias.Contains(slot.Dia));
                        pesoMov = novoDia ? wNovo : wDia;
                    }
                    if (pesoMov > 0)
                    {
                        custoTermos.Add(AlgebraLinear.Multiplicar(var, pesoMov));
                        maxCustoTotal += pesoMov;
                    }
                    if (!preservado)
                    {
                        alterTermos.Add(var);
                        maxAlterTotal++;
                    }
                }
                _c.Igualdade(AlgebraLinear.Somar(varsBi.Select(v => (LinearExpr)v)), LinearExpr.Constant(1));
            }
            foreach (var slot in slotsOrdenados)
            {
                var varsSlot = new List<LinearExpr>();
                for (var bi = 0; bi < basePos.Count; bi++)
                {
                    if (varsPorBaseSlot.TryGetValue((bi, slot), out var v)) varsSlot.Add(v);
                }
                var cob = _mc.Cobertura[(eid, slot)];
                _c.Igualdade(AlgebraLinear.Somar(varsSlot), cob);
            }
        }

        var custoVar = _c.NovaInteira("custo_perturbacao", 0, Math.Max(1, maxCustoTotal + 1));
        _c.Igualdade(custoVar, AlgebraLinear.Somar(custoTermos));
        var alterVar = _c.NovaInteira("alteracoes_perturbacao", 0, Math.Max(1, maxAlterTotal + 1));
        _c.Igualdade(alterVar, AlgebraLinear.Somar(alterTermos));
        _mc.CustoPerturbacaoVar = custoVar;
        _mc.AlteracoesPerturbacaoVar = alterVar;
        _mc.Perturbacao = new DadosPerturbacao
        {
            Correspondencias = matchingVars,
            Pesos = pesos,
        };
        var termo = new TermoRegra
        {
            IdRegra = "perturbacao_minima",
            Origem = OrigemRegra.Estrutural,
            Rigor = Rigor.Preferencial,
            Peso = 1,
            Descricao = "Distância ponderada hierárquica em relação à grade base publicada.",
            Tipo = "perturbacao",
            ViolacoesVar = alterVar,
            PenalidadeVar = custoVar,
            EntraObjetivo = false,
            IdItem = "aud_estrutural_perturbacao",
        };
        _mc.TermosRegras.Add(termo);

        if (estagio == 1)
        {
            foreach (var corr in matchingVars)
            {
                _c.DefinirHint(corr.Variavel, corr.Destino == corr.Origem ? 1 : 0);
            }
            foreach (var evento in _p.Eventos)
            {
                var eid = evento.Id;
                var baseSet = _p.PosicoesBase.GetValueOrDefault(eid, []).ToHashSet();
                foreach (var ((eidCob, slot), cob) in _mc.Cobertura)
                {
                    if (eidCob == eid)
                    {
                        _c.DefinirHint(cob, baseSet.Contains(slot) ? 1 : 0);
                    }
                }
            }
        }
        else if (estagio == 2)
        {
            var limite = teto ?? 0;
            _c.Inequacao(custoVar <= limite);
        }
    }
}
