using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class CompiladorRegras
{
    private sealed record DadosContagemDiaRegistro(LinearExpr CountExpr, int MaxN, List<LinearExpr> Occs);

    private readonly ConstrutorModelo _c;
    private readonly ModeloConstruido _mc;
    private readonly ProblemaPreprocessado _p;
    private readonly Dictionary<(string, string, Slot), LinearExpr?> _cacheTurmaDisc = new();
    private readonly Dictionary<(string, string, int), LinearExpr> _cacheTurmaDiscDia = new();
    private readonly Dictionary<(string, string, int), DadosContagemDiaRegistro?> _cacheContagemDia = new();
    private readonly Dictionary<(string, string, int), List<LinearExpr>> _cacheLimiaresDia = new();

    public CompiladorRegras(ConstrutorModelo construtor)
    {
        _c = construtor;
        _mc = construtor.Mc;
        _p = construtor.Problema;
    }

    public void Compilar()
    {
        CompilarGlobais();
        CompilarPersonalizadas();
    }

    private static LinearExpr Somar(IEnumerable<LinearExpr?> itens) => AlgebraLinear.Somar(itens);

    private bool Minimizada(Rigor rigor, int peso) =>
        rigor == Rigor.Preferencial
        && peso > 0
        && _mc.EstagioPerturbacao != 1
        && !_mc.ModoDiagnostico;

    private void AplicarObrigatoriaExpr(string grupo, MetaGrupo meta, LinearExpr expr)
    {
        if (AlgebraLinear.EhZero(expr)) return;
        _c.Rigida(grupo, meta, () => _c.Modelo.Add(expr <= 0));
    }

    private TermoRegra Termo(
        string idRegra,
        OrigemRegra origem,
        Rigor rigor,
        int peso,
        string descricao,
        string tipo,
        LinearExpr violVar,
        bool entraObjetivo,
        string idItem = "",
        Func<LeitorValor, int>? avaliador = null)
    {
        var termo = new TermoRegra
        {
            IdRegra = idRegra,
            Origem = origem,
            Rigor = rigor,
            Peso = peso,
            Descricao = descricao.Length > 500 ? descricao[..500] : descricao,
            Tipo = tipo,
            ViolacoesVar = violVar,
            EntraObjetivo = entraObjetivo && peso > 0,
            IdItem = idItem,
            Avaliador = avaliador,
        };
        _mc.TermosRegras.Add(termo);
        return termo;
    }

    private static MetaGrupo MetaGlobal(string chave, string descricao) => new()
    {
        Origem = OrigemRegra.Global,
        IdRegra = chave,
        Descricao = descricao,
    };

    private static MetaGrupo MetaRegra(RegraPersonalizadaBase regra) => new()
    {
        Origem = OrigemRegra.Personalizada,
        IdRegra = regra.Id,
        Regra = regra,
        Descricao = $"Regra personalizada {regra.Rotulo}.",
    };

    private void AplicarObrigatoriaGlobal(string chave, MetaGrupo meta, LinearExpr expr) =>
        AplicarObrigatoriaExpr($"global:{chave}", meta, expr);

    private LinearExpr Ou(IEnumerable<LinearExpr?> itens, string nome)
    {
        var filtrados = itens.Where(x => !AlgebraLinear.EhZero(x)).Select(x => x!).ToList();
        if (filtrados.Count == 0) return AlgebraLinear.Zero;
        if (filtrados.Count == 1) return filtrados[0];
        var unicos = new List<LinearExpr>();
        var vistos = new HashSet<object>(ReferenceEqualityComparer.Instance);
        foreach (var item in filtrados)
        {
            if (vistos.Add(item)) unicos.Add(item);
        }
        if (unicos.Count == 1) return unicos[0];
        var v = _c.NovaBooleana(nome);
        var soma = Somar(unicos);
        _c.Inequacao(v <= soma);
        _c.Inequacao(soma <= AlgebraLinear.Multiplicar(v, unicos.Count));
        return v;
    }

    private LinearExpr IndicadorE(LinearExpr? a, LinearExpr? b, string nome)
    {
        if (AlgebraLinear.EhZero(a) || AlgebraLinear.EhZero(b)) return AlgebraLinear.Zero;
        if (ReferenceEquals(a, b)) return a!;
        var z = _c.NovaBooleana(nome);
        _c.Inequacao(z >= a! + b! - 1);
        return z;
    }

    private static Func<LeitorValor, int> AvaliadorParesAnd(List<(LinearExpr A, LinearExpr B)> pares)
    {
        return leitor =>
        {
            var total = 0;
            foreach (var (a, b) in pares)
            {
                if (AlgebraLinear.ValorInteiro(leitor, a) == 1
                    && AlgebraLinear.ValorInteiro(leitor, b) == 1)
                {
                    total++;
                }
            }
            return total;
        };
    }

    private LinearExpr ExcessoMinimizado(LinearExpr expr, int limite, int maxN, string nome) =>
        ExcessoExato(expr, limite, maxN, nome);

    private LinearExpr ExcessoExato(LinearExpr expr, int limite, int maxN, string nome)
    {
        if (maxN <= limite) return AlgebraLinear.Zero;
        if (AlgebraLinear.EhZero(expr)) return AlgebraLinear.Zero;
        var ex = _c.NovaInteira(nome, 0, maxN - limite);
        _c.Inequacao(ex >= expr - limite);
        return ex;
    }

    private static Func<LeitorValor, int> AvaliadorExcessos(List<(LinearExpr Expr, int Limite)> pares)
    {
        return leitor =>
        {
            var total = 0;
            foreach (var (expr, limite) in pares)
            {
                var valor = AlgebraLinear.ValorInteiro(leitor, expr);
                total += (int)Math.Max(0, valor - limite);
            }
            return total;
        };
    }

    private LinearExpr? OccTurmaDiscSlot(string turma, string disciplina, Slot slot)
    {
        var chave = (turma, disciplina, slot);
        if (_cacheTurmaDisc.TryGetValue(chave, out var existente)) return existente;
        var eventos = _p.EventosPorTurma.GetValueOrDefault(turma, [])
            .Where(eid => _p.EventosPorId[eid].IdDisciplina == disciplina)
            .ToList();
        var varsHere = new List<LinearExpr>();
        foreach (var eid in eventos)
        {
            if (_mc.Cobertura.TryGetValue((eid, slot), out var cob)) varsHere.Add(cob);
        }
        LinearExpr? res;
        if (varsHere.Count == 0)
        {
            res = null;
        }
        else if (varsHere.Count == 1)
        {
            res = varsHere[0];
        }
        else
        {
            var v = _c.NovaBooleana(
                $"tdisc_{turma}_{disciplina}_{slot.Dia}_{slot.IdTurno}_{slot.IndiceTempo}");
            _c.Igualdade(v, Somar(varsHere));
            res = v;
        }
        _cacheTurmaDisc[chave] = res;
        return res;
    }

    private DadosContagemDiaRegistro? DadosContagemDia(string turma, string disciplina, int dia)
    {
        var chave = (turma, disciplina, dia);
        if (_cacheContagemDia.TryGetValue(chave, out var existente)) return existente;
        var turmaObj = _p.Turmas[turma];
        var tid = turmaObj.IdTurno;
        var occs = new List<LinearExpr>();
        foreach (var tt in _p.Tempos[tid])
        {
            var occ = OccTurmaDiscSlot(turma, disciplina, new Slot(dia, tid, tt.Indice));
            if (occ is not null) occs.Add(occ);
        }
        if (occs.Count == 0)
        {
            _cacheContagemDia[chave] = null;
            return null;
        }
        var eventos = _p.EventosPorTurma.GetValueOrDefault(turma, [])
            .Where(eid => _p.EventosPorId[eid].IdDisciplina == disciplina)
            .ToList();
        var maxPorEventos = eventos.Sum(eid => _p.EventosPorId[eid].MaximoAulasPorDia);
        var totalSemanal = eventos.Sum(eid => _p.EventosPorId[eid].AulasSemanais);
        var maxN = Math.Max(
            1,
            Math.Min(
                occs.Count,
                Math.Min(
                    maxPorEventos > 0 ? maxPorEventos : occs.Count,
                    totalSemanal > 0 ? totalSemanal : occs.Count)));
        var resultado = new DadosContagemDiaRegistro(Somar(occs), maxN, occs);
        _cacheContagemDia[chave] = resultado;
        return resultado;
    }

    private LinearExpr PresencaDia(string turma, string disciplina, int dia)
    {
        var chave = (turma, disciplina, dia);
        if (_cacheTurmaDiscDia.TryGetValue(chave, out var existente)) return existente;
        var dados = DadosContagemDia(turma, disciplina, dia);
        if (dados is null)
        {
            _cacheTurmaDiscDia[chave] = AlgebraLinear.Zero;
            return AlgebraLinear.Zero;
        }
        LinearExpr res;
        if (dados.Occs.Count == 1)
        {
            res = dados.Occs[0];
        }
        else
        {
            var v = _c.NovaBooleana($"tdisc_dia_{turma}_{disciplina}_{dia}");
            _c.Inequacao(v <= dados.CountExpr);
            _c.Inequacao(dados.CountExpr <= AlgebraLinear.Multiplicar(v, dados.MaxN));
            res = v;
        }
        _cacheTurmaDiscDia[chave] = res;
        return res;
    }

    private List<LinearExpr> LimiaresDia(string turma, string disciplina, int dia)
    {
        var chave = (turma, disciplina, dia);
        if (_cacheLimiaresDia.TryGetValue(chave, out var existente)) return existente;
        var dados = DadosContagemDia(turma, disciplina, dia);
        if (dados is null)
        {
            _cacheLimiaresDia[chave] = [];
            return [];
        }
        var presenca = PresencaDia(turma, disciplina, dia);
        var limiares = new List<LinearExpr> { presenca };
        if (dados.MaxN > 1)
        {
            for (var nivel = 2; nivel <= dados.MaxN; nivel++)
            {
                limiares.Add(_c.NovaBooleana($"tdisc_limiar_{turma}_{disciplina}_{dia}_{nivel}"));
            }
            for (var i = 1; i < limiares.Count; i++)
            {
                _c.Inequacao(limiares[i - 1] >= limiares[i]);
            }
            _c.Igualdade(dados.CountExpr, Somar(limiares));
        }
        _cacheLimiaresDia[chave] = limiares;
        return limiares;
    }

    private void CompilarGlobais()
    {
        var globais = _p.Restricoes.Globais;
        GlobalJanelas(globais.JanelasProfessores);
        foreach (var (chave, funcao) in new (string, Action)[]
        {
            ("compactacaoDiasProfessores", () => GlobalCompactacao(globais.CompactacaoDiasProfessores)),
            ("evitarMesmaDisciplinaDiasConsecutivos", () => GlobalEvitarConsecutivas(globais.EvitarMesmaDisciplinaDiasConsecutivos)),
            ("priorizarCargaCognitivaAltaInicio", () => GlobalCognitiva(globais.PriorizarCargaCognitivaAltaInicio)),
            ("proibirAulaIsoladaProfessor", () => GlobalIsolada(globais.ProibirAulaIsoladaProfessor)),
            ("respeitarPreferenciasProfessores", () => GlobalPreferencias(globais.RespeitarPreferenciasProfessores)),
        })
        {
            var d = chave switch
            {
                "compactacaoDiasProfessores" => (at: globais.CompactacaoDiasProfessores.Ativa, rigor: globais.CompactacaoDiasProfessores.Rigor),
                "evitarMesmaDisciplinaDiasConsecutivos" => (at: globais.EvitarMesmaDisciplinaDiasConsecutivos.Ativa, rigor: globais.EvitarMesmaDisciplinaDiasConsecutivos.Rigor),
                "priorizarCargaCognitivaAltaInicio" => (at: globais.PriorizarCargaCognitivaAltaInicio.Ativa, rigor: globais.PriorizarCargaCognitivaAltaInicio.Rigor),
                "proibirAulaIsoladaProfessor" => (at: globais.ProibirAulaIsoladaProfessor.Ativa, rigor: globais.ProibirAulaIsoladaProfessor.Rigor),
                _ => (at: globais.RespeitarPreferenciasProfessores.Ativa, rigor: globais.RespeitarPreferenciasProfessores.Rigor),
            };
            if (_mc.ModoDiagnostico && d.rigor != Rigor.Obrigatoria) continue;
            funcao();
        }
    }

    private void GlobalJanelas(DiretrizJanelasProfessores d)
    {
        const string chave = "janelasProfessores";
        if (!d.Ativa) return;
        var rigor = d.Rigor;
        var peso = d.Peso;
        var limite = d.LimiteJanelasPorDia;
        var meta = MetaGlobal(chave, "Diretriz global de janelas de professores.");
        var totalJanelas = Somar(_mc.Janelas.Values.Select(j => (LinearExpr)j));
        if (limite is not null)
        {
            var ordenadas = _mc.Janelas
                .OrderBy(kv => kv.Key.Item1, StringComparer.Ordinal)
                .ThenBy(kv => kv.Key.Item2)
                .ThenBy(kv => kv.Key.Item3, StringComparer.Ordinal);
            foreach (var (_, janelas) in ordenadas)
            {
                var limiteLocal = limite.Value;
                _c.Rigida($"global:{chave}", meta, () => _c.Modelo.Add(janelas <= limiteLocal));
            }
        }
        else if (rigor == Rigor.Obrigatoria)
        {
            AplicarObrigatoriaGlobal(chave, meta, totalJanelas);
        }
        if (_mc.ModoDiagnostico) return;
        var entra = !(rigor == Rigor.Obrigatoria && limite is null);
        Termo(
            chave,
            OrigemRegra.Global,
            rigor,
            peso,
            "Janelas reais de professores por turno/dia.",
            "global",
            totalJanelas,
            entra);
    }

    private void GlobalCompactacao(DiretrizCompactacaoDias d)
    {
        const string chave = "compactacaoDiasProfessores";
        if (!d.Ativa) return;
        var rigor = d.Rigor;
        var peso = d.Peso;
        var meta = MetaGlobal(chave, "Diretriz global de compactação de dias.");
        var excessos = new List<LinearExpr>();
        var paresExcesso = new List<(LinearExpr Expr, int Limite)>();
        foreach (var pid in _p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            var prof = _p.Professores[pid];
            var maxDiaria = prof.MaximoAulasDiarias;
            var cargaEstatica = _p.EventosPorProfessor.GetValueOrDefault(pid, [])
                .Sum(eid => _p.EventosPorId[eid].AulasSemanais);
            var minimoDias = maxDiaria > 0 && cargaEstatica > 0
                ? (int)Math.Ceiling(cargaEstatica / (double)maxDiaria)
                : 0;
            var ativos = _p.Dias
                .Select(dia => _mc.ProfDiaAtivo.TryGetValue((pid, dia), out var a) ? a : AlgebraLinear.Zero)
                .ToList();
            var somaAtivos = Somar(ativos);
            if (rigor == Rigor.Obrigatoria)
            {
                if (AlgebraLinear.EhZero(somaAtivos))
                {
                    if (0 > minimoDias) _c.FalsoCondicionado($"global:{chave}", meta);
                }
                else
                {
                    _c.Rigida(
                        $"global:{chave}",
                        meta,
                        () => _c.Modelo.Add(somaAtivos <= minimoDias));
                }
                continue;
            }
            if (minimoDias <= 0 && AlgebraLinear.EhZero(somaAtivos)) continue;
            var maxExcesso = Math.Max(0, _p.Dias.Count - minimoDias);
            if (maxExcesso == 0) continue;
            var ex = _c.NovaInteira($"excompact_{pid}", 0, maxExcesso);
            _c.Inequacao(ex >= somaAtivos - minimoDias);
            var minimoEfetivo = _mc.ProfMinDiasEfetivo.GetValueOrDefault(pid, 0);
            if (minimoEfetivo > minimoDias)
            {
                _c.Inequacao(ex >= minimoEfetivo - minimoDias);
            }
            excessos.Add(ex);
            paresExcesso.Add((somaAtivos, minimoDias));
        }
        if (_mc.ModoDiagnostico) return;
        var viol = rigor == Rigor.Obrigatoria ? AlgebraLinear.Zero : Somar(excessos);
        Termo(
            chave,
            OrigemRegra.Global,
            rigor,
            peso,
            "Dias ativos de professores além do mínimo teórico de compactação.",
            "global",
            viol,
            rigor == Rigor.Preferencial,
            avaliador: rigor == Rigor.Preferencial ? AvaliadorExcessos(paresExcesso) : null);
    }

    private void GlobalEvitarConsecutivas(DiretrizEvitarDisciplinaConsecutiva d)
    {
        const string chave = "evitarMesmaDisciplinaDiasConsecutivos";
        if (!d.Ativa) return;
        var rigor = d.Rigor;
        var peso = d.Peso;
        var meta = MetaGlobal(chave, "Diretriz global de evitar mesma disciplina em dias consecutivos.");
        _ = Minimizada(rigor, peso);
        var zs = new List<LinearExpr>();
        var paresZ = new List<(LinearExpr A, LinearExpr B)>();
        foreach (var tid in _p.Turmas.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            var disciplinas = _p.EventosPorTurma.GetValueOrDefault(tid, [])
                .Select(eid => _p.EventosPorId[eid].IdDisciplina)
                .Distinct(StringComparer.Ordinal)
                .OrderBy(x => x, StringComparer.Ordinal)
                .ToList();
            foreach (var disc in disciplinas)
            {
                var totalAulas = _p.EventosPorTurma.GetValueOrDefault(tid, [])
                    .Where(eid => _p.EventosPorId[eid].IdDisciplina == disc)
                    .Sum(eid => _p.EventosPorId[eid].AulasSemanais);
                if (totalAulas < 2) continue;
                foreach (var dia in _p.Dias.OrderBy(x => x))
                {
                    if (!_p.DiasSet.Contains(dia + 1)) continue;
                    var p1 = PresencaDia(tid, disc, dia);
                    var p2 = PresencaDia(tid, disc, dia + 1);
                    if (AlgebraLinear.EhZero(p1) || AlgebraLinear.EhZero(p2)) continue;
                    if (rigor == Rigor.Obrigatoria)
                    {
                        _c.Rigida(
                            $"global:{chave}",
                            meta,
                            () => _c.Modelo.Add(p1 + p2 <= 1));
                    }
                    else
                    {
                        var z = IndicadorE(p1, p2, $"evconsec_{tid}_{disc}_{dia}");
                        if (!AlgebraLinear.EhZero(z))
                        {
                            zs.Add(z);
                            paresZ.Add((p1, p2));
                        }
                    }
                }
            }
        }
        if (_mc.ModoDiagnostico) return;
        var viol = rigor == Rigor.Obrigatoria ? AlgebraLinear.Zero : Somar(zs);
        Termo(
            chave,
            OrigemRegra.Global,
            rigor,
            peso,
            "Ocorrências de mesma disciplina em dias consecutivos para a mesma turma.",
            "global",
            viol,
            rigor == Rigor.Preferencial,
            avaliador: rigor == Rigor.Preferencial ? AvaliadorParesAnd(paresZ) : null);
    }

    private void GlobalCognitiva(DiretrizCargaCognitiva d)
    {
        const string chave = "priorizarCargaCognitivaAltaInicio";
        if (!d.Ativa) return;
        var rigor = d.Rigor;
        var peso = d.Peso;
        var limiteIndice = d.IndiceMaximoTempo;
        var itens = new List<LinearExpr>();
        foreach (var evento in _p.Eventos)
        {
            var disc = _p.Disciplinas[evento.IdDisciplina];
            if (disc.CargaCognitiva != CargaCognitiva.Alta) continue;
            var eid = evento.Id;
            foreach (var ((eidCob, slot), cob) in _mc.Cobertura)
            {
                if (eidCob == eid && slot.IndiceTempo > limiteIndice) itens.Add(cob);
            }
        }
        var viol = Somar(itens);
        var meta = MetaGlobal(chave, "Diretriz global de carga cognitiva alta no início.");
        LinearExpr violTermo;
        if (rigor == Rigor.Obrigatoria)
        {
            AplicarObrigatoriaGlobal(chave, meta, viol);
            violTermo = AlgebraLinear.Zero;
        }
        else
        {
            violTermo = viol;
        }
        if (_mc.ModoDiagnostico) return;
        Termo(
            chave,
            OrigemRegra.Global,
            rigor,
            peso,
            "Aulas de disciplina de carga cognitiva alta após o índice máximo.",
            "global",
            violTermo,
            rigor == Rigor.Preferencial);
    }

    private void GlobalIsolada(DiretrizProibirAulaIsolada d)
    {
        const string chave = "proibirAulaIsoladaProfessor";
        if (!d.Ativa) return;
        var rigor = d.Rigor;
        var peso = d.Peso;
        var meta = MetaGlobal(chave, "Diretriz global de proibir aula isolada de professor.");
        var itens = new List<LinearExpr>();
        foreach (var pid in _p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            foreach (var dia in _p.Dias)
            {
                foreach (var tid in _p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    var occs = new List<LinearExpr>();
                    foreach (var tt in _p.Tempos[tid])
                    {
                        if (_mc.ProfOcc.TryGetValue((pid, dia, tid, tt.Indice), out var occ)) occs.Add(occ);
                    }
                    if (occs.Count == 0) continue;
                    if (!_mc.ProfTurnoAtivo.TryGetValue((pid, dia, tid), out var ativo)) continue;
                    if (AlgebraLinear.EhZero(ativo)) continue;
                    if (rigor == Rigor.Obrigatoria)
                    {
                        if (occs.Count == 1)
                        {
                            _c.Rigida(
                                $"global:{chave}",
                                meta,
                                () => _c.Modelo.Add(ativo <= 0));
                        }
                        else
                        {
                            _c.Rigida(
                                $"global:{chave}",
                                meta,
                                () => _c.Modelo.Add(Somar(occs) >= AlgebraLinear.Multiplicar(ativo, 2)));
                        }
                        continue;
                    }
                    if (occs.Count == 1)
                    {
                        itens.Add(ativo);
                        continue;
                    }
                    var maxN = occs.Count;
                    var somaOcc = Somar(occs);
                    var m = _c.NovaBooleana($"multiplas_{pid}_{dia}_{tid}");
                    _c.Inequacao(somaOcc >= AlgebraLinear.Multiplicar(m, 2));
                    _c.Inequacao(
                        somaOcc <= LinearExpr.Constant(1)
                            + AlgebraLinear.Multiplicar(m, maxN - 1));
                    _c.Inequacao(m <= ativo);
                    itens.Add(AlgebraLinear.Subtrair(ativo, m));
                }
            }
        }
        if (_mc.ModoDiagnostico) return;
        LinearExpr viol;
        if (rigor == Rigor.Obrigatoria)
        {
            viol = AlgebraLinear.Zero;
        }
        else
        {
            var v = _c.NovaInteira("viol_proibir_aula_isolada", 0, Math.Max(1, itens.Count));
            _c.Igualdade(v, Somar(itens));
            viol = v;
        }
        Termo(
            chave,
            OrigemRegra.Global,
            rigor,
            peso,
            "Ocorrências de professor em turno/dia com exatamente uma aula.",
            "global",
            viol,
            rigor == Rigor.Preferencial);
    }

    private void GlobalPreferencias(DiretrizPreferenciasProfessores d)
    {
        const string chave = "respeitarPreferenciasProfessores";
        if (!d.Ativa) return;
        var rigor = d.Rigor;
        var peso = d.Peso;
        var itens = new List<LinearExpr>();
        foreach (var pid in _p.ProfessoresComPreferencia.OrderBy(x => x, StringComparer.Ordinal))
        {
            foreach (var dia in _p.Dias)
            {
                foreach (var tid in _p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    foreach (var tt in _p.Tempos[tid])
                    {
                        var chaveSlot = (pid, dia, tid, tt.Indice);
                        if (!_p.Preferencias.Contains(chaveSlot))
                        {
                            itens.Add(_mc.ProfOcc.GetValueOrDefault(chaveSlot, AlgebraLinear.Zero));
                        }
                    }
                }
            }
        }
        var viol = Somar(itens);
        var meta = MetaGlobal(chave, "Diretriz global de respeitar preferências de professores.");
        LinearExpr violTermo;
        if (rigor == Rigor.Obrigatoria)
        {
            AplicarObrigatoriaGlobal(chave, meta, viol);
            violTermo = AlgebraLinear.Zero;
        }
        else
        {
            violTermo = viol;
        }
        if (_mc.ModoDiagnostico) return;
        Termo(
            chave,
            OrigemRegra.Global,
            rigor,
            peso,
            "Aulas alocadas fora dos horários preferenciais explícitos dos professores.",
            "global",
            violTermo,
            rigor == Rigor.Preferencial);
    }

    private void CompilarPersonalizadas()
    {
        foreach (var regra in _p.Restricoes.RegrasPersonalizadas)
        {
            if (!regra.Ativa) continue;
            if (_mc.ModoDiagnostico && regra.Rigor != Rigor.Obrigatoria) continue;
            switch (regra)
            {
                case RegraMaximoConsecutivas r:
                    RegraMaximoConsecutivas(r);
                    break;
                case RegraMaximoDiasTrabalho r:
                    RegraMaximoDias(r);
                    break;
                case RegraEvitarAposDisciplina r:
                    RegraEvitarApos(r);
                    break;
                case RegraDescansoInterjornada r:
                    RegraDescanso(r);
                    break;
                case RegraEventosSincronizados r:
                    RegraSincronizacao(r);
                    break;
                case RegraPreferenciaFaixaHoraria r:
                    RegraPreferenciaFaixa(r);
                    break;
                case RegraIntervaloMinimoDias r:
                    RegraIntervaloDias(r);
                    break;
                case RegraMaximoAulasDiaDisciplina r:
                    RegraMaximoAulasDiaDisciplina(r);
                    break;
            }
        }
    }

    private void FinalizarPersonalizada(
        RegraPersonalizadaBase regra,
        string tipo,
        LinearExpr viol,
        string descricao,
        bool obrigatoriaAplicada = false,
        Func<LeitorValor, int>? avaliador = null)
    {
        var grupo = $"regra:{regra.Id}";
        var meta = MetaRegra(regra);
        if (regra.Rigor == Rigor.Obrigatoria && !obrigatoriaAplicada)
        {
            AplicarObrigatoriaExpr(grupo, meta, viol);
        }
        if (_mc.ModoDiagnostico) return;
        Termo(
            regra.Id,
            OrigemRegra.Personalizada,
            regra.Rigor,
            regra.Peso,
            descricao,
            tipo,
            viol,
            regra.Rigor == Rigor.Preferencial,
            avaliador: avaliador);
    }

    private List<List<int>> SegmentosTurno(string tid)
    {
        var segmentos = new List<List<int>>();
        var atual = new List<int>();
        var tempos = _p.Tempos[tid];
        for (var i = 0; i < tempos.Count; i++)
        {
            var tt = tempos[i];
            atual.Add(tt.Indice);
            if (tt.IntervaloAposMinutos > 0 || i == tempos.Count - 1)
            {
                segmentos.Add(atual);
                atual = [];
            }
        }
        return segmentos;
    }

    private List<List<LinearExpr>> SequenciasAlvo(TipoAlvoMaximoConsecutivas tipoAlvo, string alvo)
    {
        var seqs = new List<List<LinearExpr>>();
        if (tipoAlvo == TipoAlvoMaximoConsecutivas.Professor)
        {
            foreach (var dia in _p.Dias)
            {
                foreach (var tid in _p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    foreach (var segmento in SegmentosTurno(tid))
                    {
                        var seq = segmento
                            .Select(idx => _mc.ProfOcc.GetValueOrDefault((alvo, dia, tid, idx), AlgebraLinear.Zero))
                            .ToList();
                        seqs.Add(seq);
                    }
                }
            }
        }
        else
        {
            var turma = _p.Turmas[alvo];
            var tid = turma.IdTurno;
            foreach (var dia in _p.Dias)
            {
                foreach (var segmento in SegmentosTurno(tid))
                {
                    var seq = segmento
                        .Select(idx => _mc.TurmaOcc.GetValueOrDefault((alvo, dia, tid, idx), AlgebraLinear.Zero))
                        .ToList();
                    seqs.Add(seq);
                }
            }
        }
        return seqs;
    }

    private void RegraMaximoConsecutivas(RegraMaximoConsecutivas regra)
    {
        var maximo = regra.MaximoTempos;
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        _ = Minimizada(rigor, peso);
        var zs = new List<LinearExpr>();
        var somasJanela = new List<(LinearExpr Soma, int Limite)>();
        foreach (var alvo in regra.IdsAlvos)
        {
            foreach (var seq in SequenciasAlvo(regra.TipoAlvo, alvo))
            {
                var n = seq.Count;
                if (maximo >= n) continue;
                for (var inicio = 0; inicio < n - maximo; inicio++)
                {
                    var janela = seq.GetRange(inicio, maximo + 1);
                    if (janela.All(AlgebraLinear.EhZero)) continue;
                    var soma = Somar(janela);
                    if (rigor == Rigor.Obrigatoria)
                    {
                        _c.Rigida(grupo, meta, () => _c.Modelo.Add(soma <= maximo));
                        continue;
                    }
                    var z = _c.NovaBooleana($"maxcons_{regra.Id}_{alvo}_{inicio}");
                    _c.Inequacao(z >= soma - maximo);
                    zs.Add(z);
                    somasJanela.Add((soma, maximo));
                }
            }
        }
        int AvaliarJanelas(LeitorValor leitor) =>
            somasJanela.Count(item =>
                AlgebraLinear.ValorInteiro(leitor, item.Soma) > item.Limite);
        if (_mc.ModoDiagnostico) return;
        var viol = rigor == Rigor.Obrigatoria ? AlgebraLinear.Zero : Somar(zs);
        FinalizarPersonalizada(
            regra,
            "maximo_consecutivas",
            viol,
            $"Máximo de {maximo} tempos consecutivos excedido nos alvos da regra {regra.Rotulo}.",
            obrigatoriaAplicada: true,
            avaliador: rigor == Rigor.Preferencial ? AvaliarJanelas : null);
    }

    private void RegraMaximoDias(RegraMaximoDiasTrabalho regra)
    {
        var maximo = regra.MaximoDias;
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        _ = Minimizada(rigor, peso);
        if (rigor == Rigor.Obrigatoria)
        {
            var constraints = new List<(LinearExpr Soma, int Limite)>();
            foreach (var pid in regra.IdsProfessores)
            {
                var ativos = _p.Dias
                    .Select(dia => _mc.ProfDiaAtivo.TryGetValue((pid, dia), out var a) ? a : AlgebraLinear.Zero)
                    .ToList();
                var soma = Somar(ativos);
                if (AlgebraLinear.EhZero(soma))
                {
                    if (0 > maximo) _c.FalsoCondicionado(grupo, meta);
                    continue;
                }
                constraints.Add((soma, maximo));
            }
            if (constraints.Count > 0)
            {
                _c.Rigida(
                    grupo,
                    meta,
                    () => constraints.Select(c => _c.Modelo.Add(c.Soma <= c.Limite)).ToArray());
            }
            if (_mc.ModoDiagnostico) return;
            FinalizarPersonalizada(
                regra,
                "maximo_dias_trabalho",
                AlgebraLinear.Zero,
                $"Professor(es) acima de {maximo} dias de trabalho na regra {regra.Rotulo}.",
                obrigatoriaAplicada: true);
            return;
        }
        var excessos = new List<LinearExpr>();
        var paresExcesso = new List<(LinearExpr Expr, int Limite)>();
        foreach (var pid in regra.IdsProfessores)
        {
            var ativos = _p.Dias
                .Select(dia => _mc.ProfDiaAtivo.TryGetValue((pid, dia), out var a) ? a : AlgebraLinear.Zero)
                .ToList();
            var soma = Somar(ativos);
            var ex = ExcessoExato(soma, maximo, _p.Dias.Count, $"exdias_{regra.Id}_{pid}");
            if (!AlgebraLinear.EhZero(ex))
            {
                excessos.Add(ex);
                paresExcesso.Add((soma, maximo));
            }
        }
        var viol = Somar(excessos);
        FinalizarPersonalizada(
            regra,
            "maximo_dias_trabalho",
            viol,
            $"Professor(es) acima de {maximo} dias de trabalho na regra {regra.Rotulo}.",
            avaliador: rigor == Rigor.Preferencial ? AvaliadorExcessos(paresExcesso) : null);
    }

    private void RegraEvitarApos(RegraEvitarAposDisciplina regra)
    {
        var ignorar = regra.IgnorarSeSeparadasPorIntervalo;
        var discA = regra.IdDisciplinaPrimeira;
        var discB = regra.IdDisciplinaSegunda;
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        _ = Minimizada(rigor, peso);
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        var zs = new List<LinearExpr>();
        var pares = new List<(LinearExpr A, LinearExpr B)>();
        foreach (var tid in regra.IdsTurmas)
        {
            var turno = _p.Turmas[tid].IdTurno;
            var tempos = _p.Tempos[turno];
            foreach (var dia in _p.Dias)
            {
                for (var i = 0; i < tempos.Count - 1; i++)
                {
                    if (ignorar && _p.IntervaloApos.GetValueOrDefault((turno, i), 0) > 0) continue;
                    var s1 = new Slot(dia, turno, i);
                    var s2 = new Slot(dia, turno, i + 1);
                    var a = OccTurmaDiscSlot(tid, discA, s1);
                    var b = OccTurmaDiscSlot(tid, discB, s2);
                    if (a is null || b is null) continue;
                    if (rigor == Rigor.Obrigatoria)
                    {
                        _c.Rigida(grupo, meta, () => _c.Modelo.Add(a + b <= 1));
                    }
                    else
                    {
                        var z = IndicadorE(a, b, $"evapos_{regra.Id}_{tid}_{dia}_{i}");
                        if (!AlgebraLinear.EhZero(z))
                        {
                            zs.Add(z);
                            pares.Add((a, b));
                        }
                    }
                }
            }
        }
        if (_mc.ModoDiagnostico) return;
        var viol = rigor == Rigor.Obrigatoria ? AlgebraLinear.Zero : Somar(zs);
        FinalizarPersonalizada(
            regra,
            "evitar_apos_disciplina",
            viol,
            $"Disciplina {discB} logo após {discA} nas turmas da regra {regra.Rotulo}.",
            obrigatoriaAplicada: rigor == Rigor.Obrigatoria,
            avaliador: rigor == Rigor.Preferencial ? AvaliadorParesAnd(pares) : null);
    }

    private void RegraDescanso(RegraDescansoInterjornada regra)
    {
        var turnoFinal = regra.IdTurnoFinal;
        var turnoInicial = regra.IdTurnoInicial;
        var indicesFinais = regra.IndicesTemposFinais;
        var indicesIniciais = regra.IndicesTemposIniciais;
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        _ = Minimizada(rigor, peso);
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        var zs = new List<LinearExpr>();
        var pares = new List<(LinearExpr A, LinearExpr B)>();
        foreach (var pid in regra.IdsProfessores)
        {
            foreach (var dia in _p.Dias.OrderBy(x => x))
            {
                if (!_p.DiasSet.Contains(dia + 1)) continue;
                var finais = new List<LinearExpr?>();
                foreach (var idx in indicesFinais)
                {
                    if (_mc.ProfOcc.TryGetValue((pid, dia, turnoFinal, idx), out var occ)) finais.Add(occ);
                }
                var iniciais = new List<LinearExpr?>();
                foreach (var idx in indicesIniciais)
                {
                    if (_mc.ProfOcc.TryGetValue((pid, dia + 1, turnoInicial, idx), out var occ))
                        iniciais.Add(occ);
                }
                var a = Ou(finais, $"desc_fim_{regra.Id}_{pid}_{dia}");
                var b = Ou(iniciais, $"desc_ini_{regra.Id}_{pid}_{dia}");
                if (AlgebraLinear.EhZero(a) || AlgebraLinear.EhZero(b)) continue;
                if (rigor == Rigor.Obrigatoria)
                {
                    _c.Rigida(grupo, meta, () => _c.Modelo.Add(a + b <= 1));
                }
                else
                {
                    var z = IndicadorE(a, b, $"descanso_{regra.Id}_{pid}_{dia}");
                    if (!AlgebraLinear.EhZero(z))
                    {
                        zs.Add(z);
                        pares.Add((a, b));
                    }
                }
            }
        }
        if (_mc.ModoDiagnostico) return;
        var viol = rigor == Rigor.Obrigatoria ? AlgebraLinear.Zero : Somar(zs);
        FinalizarPersonalizada(
            regra,
            "descanso_interjornada",
            viol,
            $"Descanso interjornada violado entre dias de calendário consecutivos na regra {regra.Rotulo}.",
            obrigatoriaAplicada: rigor == Rigor.Obrigatoria,
            avaliador: rigor == Rigor.Preferencial ? AvaliadorParesAnd(pares) : null);
    }

    private LinearExpr CoberturaSlotOuZero(string eid, Slot slot) =>
        _mc.Cobertura.TryGetValue((eid, slot), out var cob) ? cob : AlgebraLinear.Zero;

    private void RegraSincronizacao(RegraEventosSincronizados regra)
    {
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        _ = Minimizada(rigor, peso);
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        var idsEventos = regra.IdsEventos.ToList();
        var primeiro = idsEventos[0];
        var turnosUnion = idsEventos
            .Select(eid => _p.Dominios[eid].Turno)
            .Where(t => !string.IsNullOrEmpty(t))
            .Distinct(StringComparer.Ordinal)
            .OrderBy(t => t, StringComparer.Ordinal)
            .ToList();
        var difs = new List<LinearExpr>();
        var paresSync = new List<(LinearExpr A, LinearExpr B)>();
        foreach (var outro in idsEventos.Skip(1))
        {
            foreach (var dia in _p.Dias)
            {
                foreach (var tid in turnosUnion)
                {
                    foreach (var tt in _p.Tempos[tid])
                    {
                        var slot = new Slot(dia, tid, tt.Indice);
                        var a = CoberturaSlotOuZero(primeiro, slot);
                        var b = CoberturaSlotOuZero(outro, slot);
                        var aZero = AlgebraLinear.EhZero(a);
                        var bZero = AlgebraLinear.EhZero(b);
                        if (aZero && bZero) continue;
                        if (rigor == Rigor.Obrigatoria)
                        {
                            if (aZero)
                            {
                                _c.Rigida(grupo, meta, () => _c.Modelo.Add(b <= 0));
                            }
                            else if (bZero)
                            {
                                _c.Rigida(grupo, meta, () => _c.Modelo.Add(a <= 0));
                            }
                            else if (!ReferenceEquals(a, b))
                            {
                                _c.Rigida(grupo, meta, () => _c.Modelo.Add(a == b));
                            }
                            continue;
                        }
                        if (ReferenceEquals(a, b)) continue;
                        paresSync.Add((a, b));
                        if (aZero)
                        {
                            difs.Add(b);
                            continue;
                        }
                        if (bZero)
                        {
                            difs.Add(a);
                            continue;
                        }
                        var dif = _c.NovaBooleana($"sync_{regra.Id}_{outro}_{dia}_{tid}_{tt.Indice}");
                        _c.Inequacao(dif >= a - b);
                        _c.Inequacao(dif >= b - a);
                        difs.Add(dif);
                    }
                }
            }
        }
        int AvaliarSync(LeitorValor leitor)
        {
            var total = 0;
            foreach (var (a, b) in paresSync)
            {
                if (AlgebraLinear.ValorInteiro(leitor, a) != AlgebraLinear.ValorInteiro(leitor, b))
                    total++;
            }
            return total;
        }
        if (_mc.ModoDiagnostico) return;
        var viol = rigor == Rigor.Obrigatoria ? AlgebraLinear.Zero : Somar(difs);
        FinalizarPersonalizada(
            regra,
            "eventos_sincronizados",
            viol,
            $"Eventos não sincronizados no mesmo horário na regra {regra.Rotulo}.",
            obrigatoriaAplicada: rigor == Rigor.Obrigatoria,
            avaliador: rigor == Rigor.Preferencial ? AvaliarSync : null);
    }

    private HashSet<string> EventosAlvoPreferencia(RegraPreferenciaFaixaHoraria regra)
    {
        var ids = regra.IdsAlvos.ToHashSet(StringComparer.Ordinal);
        var resultado = new HashSet<string>(StringComparer.Ordinal);
        switch (regra.TipoAlvo)
        {
            case TipoAlvoPreferencia.Evento:
                foreach (var eid in ids)
                {
                    if (_p.EventosPorId.ContainsKey(eid)) resultado.Add(eid);
                }
                break;
            case TipoAlvoPreferencia.Professor:
                foreach (var e in _p.Eventos)
                {
                    if (e.IdProfessores.Any(pid => ids.Contains(pid))) resultado.Add(e.Id);
                }
                break;
            case TipoAlvoPreferencia.Turma:
                foreach (var e in _p.Eventos)
                {
                    if (e.IdTurmas.Any(tid => ids.Contains(tid))) resultado.Add(e.Id);
                }
                break;
            case TipoAlvoPreferencia.Disciplina:
                foreach (var e in _p.Eventos)
                {
                    if (ids.Contains(e.IdDisciplina)) resultado.Add(e.Id);
                }
                break;
        }
        return resultado;
    }

    private void RegraPreferenciaFaixa(RegraPreferenciaFaixaHoraria regra)
    {
        var acao = regra.Acao;
        var horarios = regra.Horarios
            .Select(h => (h.Dia, h.IdTurno, h.IndiceTempo))
            .ToHashSet();
        var eventos = EventosAlvoPreferencia(regra);
        var itens = new List<LinearExpr>();
        foreach (var eid in eventos.OrderBy(x => x, StringComparer.Ordinal))
        {
            foreach (var ((eidCob, slot), cob) in _mc.Cobertura)
            {
                if (eidCob != eid) continue;
                var naFaixa = horarios.Contains((slot.Dia, slot.IdTurno, slot.IndiceTempo));
                if (acao is AcaoPreferencia.Proibir or AcaoPreferencia.Evitar)
                {
                    if (naFaixa) itens.Add(cob);
                }
                else if (!naFaixa)
                {
                    itens.Add(cob);
                }
            }
        }
        var viol = Somar(itens);
        FinalizarPersonalizada(
            regra,
            "preferencia_faixa_horaria",
            viol,
            $"Faixa horária {AcaoTexto(acao)} descumprida na regra {regra.Rotulo}.");
    }

    private static string AcaoTexto(AcaoPreferencia acao) => acao switch
    {
        AcaoPreferencia.Proibir => "proibir",
        AcaoPreferencia.Priorizar => "priorizar",
        AcaoPreferencia.Evitar => "evitar",
        _ => "priorizar",
    };

    private void RegraIntervaloDias(RegraIntervaloMinimoDias regra)
    {
        var minimo = regra.MinimoDias;
        var disc = regra.IdDisciplina;
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        _ = Minimizada(rigor, peso);
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        var violPartes = new List<LinearExpr>();
        var zs = new List<LinearExpr>();
        var paresIntdias = new List<(LinearExpr A, LinearExpr B)>();
        foreach (var tid in regra.IdsTurmas)
        {
            var diasCom = new List<(int Dia, DadosContagemDiaRegistro Dados)>();
            foreach (var dia in _p.Dias.OrderBy(x => x))
            {
                var dados = DadosContagemDia(tid, disc, dia);
                if (dados is not null) diasCom.Add((dia, dados));
            }
            if (diasCom.Count == 0) continue;
            if (minimo > 0)
            {
                foreach (var (dia, dados) in diasCom)
                {
                    if (rigor == Rigor.Obrigatoria)
                    {
                        _c.Rigida(grupo, meta, () => _c.Modelo.Add(dados.CountExpr <= 1));
                    }
                    else
                    {
                        var limiares = LimiaresDia(tid, disc, dia);
                        for (var idx = 1; idx < limiares.Count; idx++)
                        {
                            violPartes.Add(AlgebraLinear.Multiplicar(limiares[idx], idx));
                        }
                    }
                }
            }
            for (var i = 0; i < diasCom.Count; i++)
            {
                var d1 = diasCom[i].Dia;
                for (var j = i + 1; j < diasCom.Count; j++)
                {
                    var d2 = diasCom[j].Dia;
                    if (Math.Abs(d1 - d2) >= minimo) continue;
                    if (rigor == Rigor.Obrigatoria)
                    {
                        var p1 = PresencaDia(tid, disc, d1);
                        var p2 = PresencaDia(tid, disc, d2);
                        if (AlgebraLinear.EhZero(p1) || AlgebraLinear.EhZero(p2)) continue;
                        _c.Rigida(grupo, meta, () => _c.Modelo.Add(p1 + p2 <= 1));
                    }
                    else
                    {
                        var l1 = LimiaresDia(tid, disc, d1);
                        var l2 = LimiaresDia(tid, disc, d2);
                        foreach (var a in l1)
                        {
                            foreach (var b in l2)
                            {
                                var z = IndicadorE(a, b, $"intdias_{regra.Id}_{tid}_{d1}_{d2}");
                                if (!AlgebraLinear.EhZero(z))
                                {
                                    zs.Add(z);
                                    paresIntdias.Add((a, b));
                                }
                            }
                        }
                    }
                }
            }
        }
        int AvaliarIntdias(LeitorValor leitor)
        {
            var total = violPartes.Sum(parte => (int)AlgebraLinear.ValorInteiro(leitor, parte));
            total += paresIntdias.Count(par =>
                AlgebraLinear.ValorInteiro(leitor, par.A) == 1
                && AlgebraLinear.ValorInteiro(leitor, par.B) == 1);
            return total;
        }
        if (_mc.ModoDiagnostico) return;
        LinearExpr viol;
        if (rigor == Rigor.Obrigatoria)
        {
            viol = AlgebraLinear.Zero;
        }
        else
        {
            viol = Somar(violPartes.Concat(zs));
        }
        FinalizarPersonalizada(
            regra,
            "intervalo_minimo_dias",
            viol,
            $"Pares de aulas de {disc} com diferença de dias menor que {minimo} na regra {regra.Rotulo}.",
            obrigatoriaAplicada: rigor == Rigor.Obrigatoria,
            avaliador: rigor == Rigor.Preferencial ? AvaliarIntdias : null);
    }

    private void RegraMaximoAulasDiaDisciplina(RegraMaximoAulasDiaDisciplina regra)
    {
        var disc = regra.IdDisciplina;
        var maximo = regra.MaximoAulasPorDia;
        var rigor = regra.Rigor;
        var peso = regra.Peso;
        _ = Minimizada(rigor, peso);
        var meta = MetaRegra(regra);
        var grupo = $"regra:{regra.Id}";
        var excessos = new List<LinearExpr>();
        var paresExcesso = new List<(LinearExpr Expr, int Limite)>();
        var limiteInferior = 0;
        foreach (var tid in regra.IdsTurmas)
        {
            var turma = _p.Turmas[tid];
            var turno = turma.IdTurno;
            foreach (var eid in _p.EventosPorTurma.GetValueOrDefault(tid, []))
            {
                var evento = _p.EventosPorId[eid];
                if (evento.IdDisciplina != disc) continue;
                if (evento.ModoGeminacao != ModoGeminacao.Rigido) continue;
                foreach (var tamanho in evento.PadraoBlocos)
                {
                    if (tamanho > maximo) limiteInferior += tamanho - maximo;
                }
            }
            foreach (var dia in _p.Dias)
            {
                var occs = new List<LinearExpr>();
                foreach (var tt in _p.Tempos[turno])
                {
                    var occ = OccTurmaDiscSlot(tid, disc, new Slot(dia, turno, tt.Indice));
                    if (occ is not null) occs.Add(occ);
                }
                if (occs.Count == 0) continue;
                if (rigor == Rigor.Obrigatoria)
                {
                    var soma = Somar(occs);
                    _c.Rigida(grupo, meta, () => _c.Modelo.Add(soma <= maximo));
                }
                else
                {
                    var soma = Somar(occs);
                    var ex = ExcessoExato(soma, maximo, occs.Count, $"exmaxdisc_{regra.Id}_{tid}_{dia}");
                    if (!AlgebraLinear.EhZero(ex))
                    {
                        excessos.Add(ex);
                        paresExcesso.Add((soma, maximo));
                    }
                }
            }
        }
        if (_mc.ModoDiagnostico) return;
        LinearExpr viol;
        if (rigor == Rigor.Obrigatoria)
        {
            if (limiteInferior > 0) _c.FalsoCondicionado(grupo, meta);
            viol = AlgebraLinear.Zero;
        }
        else
        {
            viol = Somar(excessos);
            if (limiteInferior > 0)
            {
                if (AlgebraLinear.EhZero(viol))
                {
                    _c.FalsoCondicionado(grupo, meta);
                }
                else
                {
                    _c.Inequacao(viol >= limiteInferior);
                }
            }
        }
        FinalizarPersonalizada(
            regra,
            "maximo_aulas_dia_disciplina",
            viol,
            $"Mais de {maximo} aulas de {disc} no mesmo dia na regra {regra.Rotulo}.",
            obrigatoriaAplicada: rigor == Rigor.Obrigatoria,
            avaliador: rigor == Rigor.Preferencial ? AvaliadorExcessos(paresExcesso) : null);
    }
}
