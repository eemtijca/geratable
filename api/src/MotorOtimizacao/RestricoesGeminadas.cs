using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class RestricoesGeminadas
{
    private readonly ConstrutorModelo _c;

    public RestricoesGeminadas(ConstrutorModelo construtor)
    {
        _c = construtor;
    }

    public void Construir()
    {
        var mc = _c.Mc;
        var p = mc.Problema;
        foreach (var evento in p.Eventos)
        {
            var eid = evento.Id;
            var dom = p.Dominios[eid];
            if (dom.ModoGeminacao == ModoGeminacao.Rigido)
            {
                var contagem = new SortedDictionary<int, int>();
                foreach (var bloco in evento.PadraoBlocos)
                {
                    contagem[bloco] = contagem.GetValueOrDefault(bloco) + 1;
                }
                foreach (var (tamanho, _) in contagem)
                {
                    var inicioVars = new List<(Slot Inicio, BoolVar Var)>();
                    foreach (var inicio in dom.CandidatosBloco.GetValueOrDefault(tamanho, []))
                    {
                        var var = _c.NovaBooleana(
                            $"bloco_{eid}_{tamanho}_{inicio.Dia}_{inicio.IdTurno}_{inicio.IndiceTempo}");
                        inicioVars.Add((inicio, var));
                        mc.VariaveisColocacao.Add(var);
                    }
                    mc.Blocos[(eid, tamanho)] = inicioVars;
                    _c.Igualdade(
                        AlgebraLinear.Somar(inicioVars.Select(x => (LinearExpr)x.Var)),
                        LinearExpr.Constant(contagem[tamanho]));
                }
                var slotsCandidatos = new HashSet<Slot>();
                foreach (var tamanho in contagem.Keys)
                {
                    foreach (var inicio in dom.CandidatosBloco.GetValueOrDefault(tamanho, []))
                    {
                        foreach (var s in dom.CoberturaBloco[tamanho][inicio]) slotsCandidatos.Add(s);
                    }
                }
                foreach (var slot in slotsCandidatos.OrderBy(s => s))
                {
                    var cobrindo = new List<BoolVar>();
                    foreach (var tamanho in contagem.Keys)
                    {
                        foreach (var (inicio, var) in mc.Blocos[(eid, tamanho)])
                        {
                            if (dom.CoberturaBloco[tamanho][inicio].Contains(slot))
                            {
                                cobrindo.Add(var);
                            }
                        }
                    }
                    if (cobrindo.Count == 0) continue;
                    BoolVar cob;
                    if (cobrindo.Count == 1)
                    {
                        cob = cobrindo[0];
                    }
                    else
                    {
                        cob = _c.NovaBooleana($"cob_{eid}_{slot.Dia}_{slot.IdTurno}_{slot.IndiceTempo}");
                        _c.Igualdade(cob, AlgebraLinear.Somar(cobrindo));
                    }
                    mc.Cobertura[(eid, slot)] = cob;
                }
                if (dom.CandidatosBloco.Count == 0)
                {
                    _c.Impossivel($"sem_candidatos_{eid}");
                }
            }
            else
            {
                var varsAula = new Dictionary<Slot, BoolVar>();
                foreach (var slot in dom.CandidatosAula)
                {
                    var var = _c.NovaBooleana($"aula_{eid}_{slot.Dia}_{slot.IdTurno}_{slot.IndiceTempo}");
                    varsAula[slot] = var;
                    mc.Cobertura[(eid, slot)] = var;
                    mc.VariaveisColocacao.Add(var);
                }
                mc.VarsAula[eid] = varsAula;
                _c.Igualdade(
                    AlgebraLinear.Somar(varsAula.Values.Select(v => (LinearExpr)v)),
                    LinearExpr.Constant(evento.AulasSemanais));
            }
            LimitePorDia(eid, evento);
            if (dom.ModoGeminacao == ModoGeminacao.Preferencial)
            {
                if (!mc.ModoDiagnostico) Preferencial(eid, evento);
            }
            else if (dom.ModoGeminacao == ModoGeminacao.Proibido)
            {
                Proibido(eid, evento);
            }
        }
    }

    private List<(BoolVar A, BoolVar B)> ParesAdjacentes(string eid, EventoMatriz evento)
    {
        var p = _c.Mc.Problema;
        var dom = p.Dominios[eid];
        var pares = new List<(BoolVar, BoolVar)>();
        if (string.IsNullOrEmpty(dom.Turno)) return pares;
        var tempos = p.Tempos[dom.Turno];
        foreach (var dia in p.Dias)
        {
            for (var i = 0; i < tempos.Count - 1; i++)
            {
                if (p.IntervaloApos.GetValueOrDefault((dom.Turno, i), 0) > 0 && !dom.PermiteDividir)
                {
                    continue;
                }
                if (_c.Mc.Cobertura.TryGetValue((eid, new Slot(dia, dom.Turno, i)), out var a)
                    && _c.Mc.Cobertura.TryGetValue((eid, new Slot(dia, dom.Turno, i + 1)), out var b))
                {
                    pares.Add((a, b));
                }
            }
        }
        return pares;
    }

    private void Preferencial(string eid, EventoMatriz evento)
    {
        var mc = _c.Mc;
        var desejados = evento.PadraoBlocos.Sum(b => Math.Max(0, b - 1));
        if (desejados <= 0) return;
        var pares = ParesAdjacentes(eid, evento);
        var bonds = new List<BoolVar>();
        for (var indice = 0; indice < pares.Count; indice++)
        {
            var (a, b) = pares[indice];
            var z = _c.NovaBooleana($"bonus_gem_{eid}_{indice}");
            _c.Inequacao(z <= a);
            _c.Inequacao(z <= b);
            bonds.Add(z);
        }
        var faltantes = _c.NovaInteira($"falta_gem_{eid}", 0, desejados);
        var bondsExpr = AlgebraLinear.Somar(bonds.Select(x => (LinearExpr)x));
        _c.Inequacao(faltantes >= LinearExpr.Constant(desejados) - bondsExpr);
        mc.FaltantesGem.Add(new FaltanteGeminacao(faltantes, pares, desejados));
    }

    private void Proibido(string eid, EventoMatriz evento)
    {
        var meta = new MetaGrupo
        {
            Origem = OrigemRegra.Estrutural,
            IdRegra = $"geminacao_proibida_{eid}"[..Math.Min(100, $"geminacao_proibida_{eid}".Length)],
            Descricao = $"Modo de geminação proibido para o evento {eid}.",
        };
        foreach (var (a, b) in ParesAdjacentes(eid, evento))
        {
            _c.Rigida($"geminacao_proibida:{eid}", meta, () => _c.Modelo.Add(a + b <= 1));
        }
    }

    private void LimitePorDia(string eid, EventoMatriz evento)
    {
        var mc = _c.Mc;
        var p = mc.Problema;
        var dom = p.Dominios[eid];
        if (string.IsNullOrEmpty(dom.Turno)) return;
        var maxDia = evento.MaximoAulasPorDia;
        foreach (var dia in p.Dias)
        {
            var termos = new List<LinearExpr>();
            foreach (var tt in p.Tempos[dom.Turno])
            {
                if (mc.Cobertura.TryGetValue((eid, new Slot(dia, dom.Turno, tt.Indice)), out var cob))
                {
                    termos.Add(cob);
                }
            }
            if (termos.Count == 0) continue;
            var meta = new MetaGrupo
            {
                Origem = OrigemRegra.Estrutural,
                IdRegra = $"maximo_aulas_dia_evento_{eid}"[..Math.Min(100, $"maximo_aulas_dia_evento_{eid}".Length)],
                Descricao = $"Limite diário do evento {eid}.",
            };
            _c.Rigida(
                $"limite_diario_evento:{eid}",
                meta,
                () => _c.Modelo.Add(AlgebraLinear.Somar(termos) <= maxDia));
        }
    }

    public void FinalizarTermos()
    {
        var mc = _c.Mc;
        if (mc.ModoDiagnostico || mc.FaltantesGem.Count == 0) return;
        var totalExpr = AlgebraLinear.Somar(mc.FaltantesGem.Select(f => (LinearExpr)f.Falta));
        int AvaliarGeminacao(LeitorValor leitor)
        {
            var total = 0;
            foreach (var item in mc.FaltantesGem)
            {
                var bonds = item.Pares.Count(par =>
                    AlgebraLinear.ValorInteiro(leitor, par.A) == 1
                    && AlgebraLinear.ValorInteiro(leitor, par.B) == 1);
                total += Math.Max(0, item.Desejados - bonds);
            }
            return total;
        }
        var termo = new TermoRegra
        {
            IdRegra = "geminacao_preferencial",
            Origem = OrigemRegra.Estrutural,
            Rigor = Rigor.Preferencial,
            Peso = 1,
            Descricao = "Preferência estrutural de geminação: pares consecutivos desejados não formados.",
            Tipo = "estrutural_geminacao",
            ViolacoesVar = totalExpr,
            EntraObjetivo = true,
            IdItem = "aud_estrutural_geminacao",
            Avaliador = AvaliarGeminacao,
        };
        mc.TermosGeminacao.Add(termo);
    }
}
