using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class ConstrutorModelo
{
    public ConstrutorModelo(ProblemaPreprocessado problema)
    {
        Problema = problema;
        Modelo = new CpModel();
        Mc = new ModeloConstruido(problema, Modelo);
    }

    public ProblemaPreprocessado Problema { get; }
    public CpModel Modelo { get; private set; }
    public ModeloConstruido Mc { get; private set; }
    public bool ModoDiagnostico { get; private set; }
    private int _contadorNome;
    private readonly HashSet<string> _nomes = new(StringComparer.Ordinal);
    private readonly Dictionary<IntVar, int> _hints = new();

    public string Nome(string baseNome)
    {
        _contadorNome++;
        var nome = $"{baseNome}__{_contadorNome}";
        _nomes.Add(nome);
        return nome;
    }

    public BoolVar NovaBooleana(string nome)
    {
        var v = Modelo.NewBoolVar(Nome(nome));
        Mc.RegistrarBooleana(v);
        return v;
    }

    public IntVar NovaInteira(string nome, long minimo, long maximo) =>
        Modelo.NewIntVar(minimo, maximo, Nome(nome));

    public BoolVar? Assuncao(string grupo, MetaGrupo? meta = null)
    {
        if (!ModoDiagnostico) return null;
        if (Mc.Assuncoes.TryGetValue(grupo, out var existente)) return existente;
        var lit = Modelo.NewBoolVar(Nome($"ass_{Mc.Assuncoes.Count}"));
        Mc.Assuncoes[grupo] = lit;
        Mc.GruposMeta[grupo] = meta ?? new MetaGrupo
        {
            Origem = OrigemRegra.Estrutural,
            IdRegra = grupo,
            Descricao = grupo,
        };
        return lit;
    }

    private static void AplicarCondicional(object? resultado, BoolVar lit)
    {
        switch (resultado)
        {
            case Constraint c:
                c.OnlyEnforceIf(lit);
                break;
            case IEnumerable<Constraint> lista:
                foreach (var item in lista) item.OnlyEnforceIf(lit);
                break;
        }
    }

    public T? Rigida<T>(string grupo, MetaGrupo? meta, Func<T> criar)
    {
        var lit = Assuncao(grupo, meta);
        var resultado = criar();
        if (lit is not null && resultado is not null)
        {
            AplicarCondicional(resultado, lit);
        }
        return resultado;
    }

    public Constraint? Igualdade(LinearExpr lhs, LinearExpr rhs, string? nome = null)
    {
        if (AlgebraLinear.EhZero(lhs) && AlgebraLinear.EhZero(rhs)) return null;
        return Modelo.Add(lhs == rhs);
    }

    public Constraint Inequacao(BoundedLinearExpression expr) => Modelo.Add(expr);

    public Constraint Condicional(BoundedLinearExpression expr, IEnumerable<ILiteral>? literais = null)
    {
        var c = Modelo.Add(expr);
        if (literais is not null)
        {
            var lista = literais.ToArray();
            if (lista.Length > 0) c.OnlyEnforceIf(lista);
        }
        return c;
    }

    public Constraint? Maximo(LinearExpr alvo, List<LinearExpr> literais)
    {
        if (literais.Count == 0) return Igualdade(alvo, AlgebraLinear.Zero);
        return Modelo.AddMaxEquality(alvo, literais);
    }

    public Constraint Impossivel(string nome)
    {
        var d = NovaBooleana($"falso_{nome}");
        Modelo.Add(d == 0);
        return Modelo.Add(d == 1);
    }

    public void FalsoCondicionado(string grupo, MetaGrupo? meta)
    {
        var lit = Assuncao(grupo, meta);
        var d = NovaBooleana($"falso_cond_{Mc.Assuncoes.Count}");
        Modelo.Add(d == 0);
        var c = Modelo.Add(d == 1);
        if (lit is not null) c.OnlyEnforceIf(lit);
    }

    public void DefinirHint(IntVar var, int valor)
    {
        _hints[var] = valor;
    }

    public ModeloConstruido Construir(
        bool modoDiagnostico = false,
        int estagioPerturbacao = 0,
        int? tetoPerturbacao = null,
        IReadOnlyDictionary<string, int>? solucaoHint = null)
    {
        Modelo = new CpModel();
        Mc = new ModeloConstruido(Problema, Modelo, modoDiagnostico);
        ModoDiagnostico = modoDiagnostico;
        Mc.EstagioPerturbacao = estagioPerturbacao;
        Mc.TetoPerturbacao = tetoPerturbacao;
        _hints.Clear();
        _contadorNome = 0;
        _nomes.Clear();

        new RestricoesGeminadas(this).Construir();
        ConstruirOcupacaoTurmas();
        ConstruirOcupacaoProfessores();
        ConstruirSobreposicaoAbsolutaProfessores();
        ConstruirLimitesProfessores();
        ConstruirSalasFixas();
        new QuebraSimetria(this).Aplicar();
        ConstruirTravas();
        ConstruirDeslocamentos();
        var globJanelas = Problema.Restricoes.Globais.JanelasProfessores;
        var precisaJanelas = globJanelas.Ativa
            && (globJanelas.LimiteJanelasPorDia is not null || globJanelas.Rigor == Rigor.Obrigatoria);
        var modelarJanelas = globJanelas.Ativa && (!modoDiagnostico || precisaJanelas);
        if (modelarJanelas)
        {
            new AutomatoJanelas(this).Construir();
        }
        new CompiladorRegras(this).Compilar();
        new RestricoesGeminadas(this).FinalizarTermos();
        if (estagioPerturbacao is 1 or 2)
        {
            new OtimizadorPerturbacao(this).Aplicar(estagioPerturbacao, tetoPerturbacao);
        }
        DefinirObjetivo(estagioPerturbacao);
        AplicarHints(solucaoHint);
        return Mc;
    }

    private LinearExpr OuExato(IEnumerable<LinearExpr?> itens, string nome)
    {
        var filtrados = itens
            .Where(x => !AlgebraLinear.EhZero(x))
            .Select(x => x!)
            .ToList();
        if (filtrados.Count == 0) return AlgebraLinear.Zero;
        if (filtrados.Count == 1) return filtrados[0];
        var v = NovaBooleana(nome);
        var soma = AlgebraLinear.Somar(filtrados);
        Inequacao(v <= soma);
        Inequacao(soma <= AlgebraLinear.Multiplicar(v, filtrados.Count));
        return v;
    }

    private void ConstruirOcupacaoTurmas()
    {
        var mc = Mc;
        var p = Problema;
        foreach (var (tid, turma) in p.Turmas)
        {
            var turnoId = turma.IdTurno;
            foreach (var dia in p.Dias)
            {
                foreach (var tt in p.Tempos[turnoId])
                {
                    var slot = new Slot(dia, turnoId, tt.Indice);
                    var varsHere = new List<BoolVar>();
                    if (p.EventosPorTurma.TryGetValue(tid, out var eventosTurma))
                    {
                        foreach (var eid in eventosTurma)
                        {
                            if (mc.Cobertura.TryGetValue((eid, slot), out var cob))
                            {
                                varsHere.Add(cob);
                            }
                        }
                    }
                    if (varsHere.Count == 0) continue;
                    LinearExpr occ;
                    if (varsHere.Count == 1)
                    {
                        occ = varsHere[0];
                    }
                    else
                    {
                        Inequacao(AlgebraLinear.Somar(varsHere) <= 1);
                        occ = AlgebraLinear.Somar(varsHere);
                    }
                    mc.TurmaOcc[(tid, dia, turnoId, tt.Indice)] = occ;
                }
            }
            var demanda = 0;
            if (p.EventosPorTurma.TryGetValue(tid, out var eventos))
            {
                foreach (var eid in eventos) demanda += p.EventosPorId[eid].AulasSemanais;
            }
            var capacidade = p.Dias.Count * p.Tempos[turnoId].Count;
            if (demanda == capacidade && capacidade > 0)
            {
                foreach (var dia in p.Dias)
                {
                    foreach (var tt in p.Tempos[turnoId])
                    {
                        var chave = (tid, dia, turnoId, tt.Indice);
                        if (mc.TurmaOcc.TryGetValue(chave, out var occ))
                        {
                            Igualdade(occ, LinearExpr.Constant(1));
                        }
                        else
                        {
                            Impossivel($"turma_slot_obrigatorio_{tid}_{dia}_{tt.Indice}");
                        }
                    }
                }
            }
        }

        foreach (var (pai, filhos) in p.Descendentes)
        {
            var turmaPai = p.Turmas[pai];
            var turnoPai = turmaPai.IdTurno;
            var demandaPai = p.EventosPorTurma.GetValueOrDefault(pai, []).Sum(eid => p.EventosPorId[eid].AulasSemanais);
            var capacidadePai = p.Dias.Count * p.Tempos[turnoPai].Count;
            foreach (var filho in filhos.OrderBy(f => f, StringComparer.Ordinal))
            {
                var turmaFilho = p.Turmas[filho];
                var turnoFilho = turmaFilho.IdTurno;
                var demandaFilho = p.EventosPorTurma.GetValueOrDefault(filho, []).Sum(eid => p.EventosPorId[eid].AulasSemanais);
                var complementa = turnoPai == turnoFilho
                    && demandaFilho == capacidadePai - demandaPai
                    && demandaFilho > 0;
                foreach (var dia in p.Dias)
                {
                    if (turnoPai == turnoFilho)
                    {
                        foreach (var tt in p.Tempos[turnoPai])
                        {
                            var temP = mc.TurmaOcc.TryGetValue((pai, dia, turnoPai, tt.Indice), out var occP);
                            var temF = mc.TurmaOcc.TryGetValue((filho, dia, turnoFilho, tt.Indice), out var occF);
                            if (temP && temF)
                            {
                                Inequacao(occP + occF <= 1);
                                if (complementa)
                                {
                                    Igualdade(occP + occF, LinearExpr.Constant(1));
                                }
                            }
                            else if (complementa)
                            {
                                if (!temP && !temF)
                                {
                                    Impossivel($"complemento_sem_candidato_{pai}_{filho}_{dia}_{tt.Indice}");
                                }
                                else if (!temP)
                                {
                                    Igualdade(occF!, LinearExpr.Constant(1));
                                }
                                else
                                {
                                    Igualdade(occP!, LinearExpr.Constant(1));
                                }
                            }
                        }
                    }
                    else
                    {
                        foreach (var tp in p.Tempos[turnoPai])
                        {
                            foreach (var tf in p.Tempos[turnoFilho])
                            {
                                if (tp.InicioMinutos < tf.FimMinutos && tf.InicioMinutos < tp.FimMinutos)
                                {
                                    var temP = mc.TurmaOcc.TryGetValue((pai, dia, turnoPai, tp.Indice), out var occP);
                                    var temF = mc.TurmaOcc.TryGetValue((filho, dia, turnoFilho, tf.Indice), out var occF);
                                    if (temP && temF)
                                    {
                                        Inequacao(occP + occF <= 1);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private void ConstruirOcupacaoProfessores()
    {
        var mc = Mc;
        var p = Problema;
        foreach (var pid in p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            var eventos = p.EventosPorProfessor.GetValueOrDefault(pid, []);
            foreach (var dia in p.Dias)
            {
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    var occTurno = new List<LinearExpr>();
                    foreach (var tt in p.Tempos[tid])
                    {
                        var slot = new Slot(dia, tid, tt.Indice);
                        var varsHere = new List<BoolVar>();
                        foreach (var eid in eventos)
                        {
                            if (mc.Cobertura.TryGetValue((eid, slot), out var cob))
                            {
                                varsHere.Add(cob);
                            }
                        }
                        if (varsHere.Count == 0) continue;
                        LinearExpr occ;
                        if (varsHere.Count == 1)
                        {
                            occ = varsHere[0];
                        }
                        else
                        {
                            Inequacao(AlgebraLinear.Somar(varsHere) <= 1);
                            occ = AlgebraLinear.Somar(varsHere);
                        }
                        mc.ProfOcc[(pid, dia, tid, tt.Indice)] = occ;
                        occTurno.Add(occ);
                    }
                    if (occTurno.Count > 0)
                    {
                        var ativoTurno = OuExato(occTurno, $"prof_turno_{pid}_{dia}_{tid}");
                        mc.ProfTurnoAtivo[(pid, dia, tid)] = ativoTurno;
                        var somaOcc = AlgebraLinear.Somar(occTurno);
                        Inequacao(ativoTurno <= somaOcc);
                    }
                }
            }
            foreach (var dia in p.Dias)
            {
                var ativosTurno = new List<LinearExpr>();
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    if (mc.ProfTurnoAtivo.TryGetValue((pid, dia, tid), out var ativo))
                    {
                        ativosTurno.Add(ativo);
                    }
                }
                if (ativosTurno.Count == 0) continue;
                var ativoDia = OuExato(ativosTurno, $"prof_dia_{pid}_{dia}");
                mc.ProfDiaAtivo[(pid, dia)] = ativoDia;
            }
        }
    }

    public (List<(int Inicio, int Fim)> Segmentos, Dictionary<(string, int), List<int>> Mapa) SegmentosTempo()
    {
        var p = Problema;
        var pontos = new SortedSet<int>();
        var tempos = new List<(string Tid, TempoTurno Tt)>();
        foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            foreach (var tt in p.Tempos[tid])
            {
                tempos.Add((tid, tt));
                pontos.Add(tt.InicioMinutos);
                pontos.Add(tt.FimMinutos);
            }
        }
        var ordenados = pontos.ToList();
        var segmentos = new List<(int Inicio, int Fim)>();
        for (var i = 0; i < ordenados.Count - 1; i++)
        {
            if (ordenados[i] < ordenados[i + 1])
            {
                segmentos.Add((ordenados[i], ordenados[i + 1]));
            }
        }
        var mapa = new Dictionary<(string, int), List<int>>();
        foreach (var (tid, tt) in tempos)
        {
            var indices = new List<int>();
            for (var i = 0; i < segmentos.Count; i++)
            {
                if (tt.InicioMinutos <= segmentos[i].Inicio && segmentos[i].Fim <= tt.FimMinutos)
                {
                    indices.Add(i);
                }
            }
            mapa[(tid, tt.Indice)] = indices;
        }
        return (segmentos, mapa);
    }

    public List<T> VariaveisUnicas<T>(IEnumerable<T> itens) where T : class
    {
        var unicos = new List<T>();
        var vistos = new HashSet<object>(ReferenceEqualityComparer.Instance);
        foreach (var item in itens)
        {
            if (vistos.Add(item)) unicos.Add(item);
        }
        return unicos;
    }

    private void ConstruirSobreposicaoAbsolutaProfessores()
    {
        var mc = Mc;
        var p = Problema;
        var (segmentos, mapaSegmentos) = SegmentosTempo();
        if (segmentos.Count == 0) return;
        foreach (var pid in p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            foreach (var dia in p.Dias)
            {
                var porSegmento = new List<List<LinearExpr>>();
                for (var i = 0; i < segmentos.Count; i++) porSegmento.Add([]);
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    foreach (var tt in p.Tempos[tid])
                    {
                        if (!mc.ProfOcc.TryGetValue((pid, dia, tid, tt.Indice), out var occ)) continue;
                        foreach (var seg in mapaSegmentos[(tid, tt.Indice)])
                        {
                            porSegmento[seg].Add(occ);
                        }
                    }
                }
                foreach (var varsSeg in porSegmento)
                {
                    var unicas = VariaveisUnicas(varsSeg);
                    if (unicas.Count > 1)
                    {
                        Inequacao(AlgebraLinear.Somar(unicas) <= 1);
                    }
                }
            }
        }
    }

    private void ConstruirLimitesProfessores()
    {
        var mc = Mc;
        var p = Problema;
        foreach (var pid in p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            var prof = p.Professores[pid];
            var eventosPid = p.EventosPorProfessor.GetValueOrDefault(pid, []).ToList();
            var eventosPorTurno = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            foreach (var eid in eventosPid)
            {
                var turnoEvento = p.Dominios[eid].Turno;
                if (!string.IsNullOrEmpty(turnoEvento))
                {
                    if (!eventosPorTurno.TryGetValue(turnoEvento, out var lista))
                    {
                        lista = [];
                        eventosPorTurno[turnoEvento] = lista;
                    }
                    lista.Add(eid);
                }
            }
            var capShift = new Dictionary<(int, string), int>();
            var capDia = new Dictionary<int, int>();
            foreach (var dia in p.Dias)
            {
                var totalPossiveisDia = 0;
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    var possiveis = p.Tempos[tid]
                        .Where(tt => mc.ProfOcc.ContainsKey((pid, dia, tid, tt.Indice)))
                        .Select(tt => tt.Indice)
                        .ToList();
                    if (possiveis.Count == 0) continue;
                    totalPossiveisDia += possiveis.Count;
                    var somaMaxEventos = eventosPorTurno.GetValueOrDefault(tid, [])
                        .Sum(eid => p.EventosPorId[eid].MaximoAulasPorDia);
                    var cap = Math.Min(possiveis.Count, somaMaxEventos);
                    capShift[(dia, tid)] = cap;
                    if (cap > 0 && mc.ProfTurnoAtivo.TryGetValue((pid, dia, tid), out var ativoTurno))
                    {
                        var somaTurno = AlgebraLinear.Somar(possiveis.Select(idx => mc.ProfOcc[(pid, dia, tid, idx)]));
                        Inequacao(somaTurno <= AlgebraLinear.Multiplicar(ativoTurno, cap));
                    }
                }
                if (totalPossiveisDia > 0)
                {
                    var somaMaxTodos = eventosPid.Sum(eid => p.EventosPorId[eid].MaximoAulasPorDia);
                    var cap = Math.Min(prof.MaximoAulasDiarias, Math.Min(totalPossiveisDia, somaMaxTodos));
                    capDia[dia] = cap;
                    if (cap > 0 && mc.ProfDiaAtivo.TryGetValue((pid, dia), out var ativoDia))
                    {
                        var occsDia = new List<LinearExpr>();
                        foreach (var dia2 in new[] { dia })
                        {
                            foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                            {
                                foreach (var tt in p.Tempos[tid])
                                {
                                    if (mc.ProfOcc.TryGetValue((pid, dia2, tid, tt.Indice), out var occ))
                                        occsDia.Add(occ);
                                }
                            }
                        }
                        Inequacao(AlgebraLinear.Somar(occsDia) <= AlgebraLinear.Multiplicar(ativoDia, cap));
                    }
                }
            }
            var cargaEstatica = eventosPid.Sum(eid => p.EventosPorId[eid].AulasSemanais);
            var minDiasEfetivo = 0;
            if (cargaEstatica > 0 && capDia.Count > 0)
            {
                var maxCapDia = capDia.Values.Max();
                if (maxCapDia > 0)
                {
                    minDiasEfetivo = Math.Max(minDiasEfetivo, (cargaEstatica + maxCapDia - 1) / maxCapDia);
                }
            }
            foreach (var (tid, eidsTurno) in eventosPorTurno)
            {
                var cargaTurno = eidsTurno.Sum(eid => p.EventosPorId[eid].AulasSemanais);
                var capsTurno = p.Dias
                    .Where(dia => capShift.ContainsKey((dia, tid)))
                    .Select(dia => capShift[(dia, tid)])
                    .ToList();
                if (cargaTurno > 0 && capsTurno.Count > 0)
                {
                    var maxCapTurno = capsTurno.Max();
                    if (maxCapTurno > 0)
                    {
                        minDiasEfetivo = Math.Max(minDiasEfetivo, (cargaTurno + maxCapTurno - 1) / maxCapTurno);
                    }
                }
            }
            minDiasEfetivo = Math.Min(minDiasEfetivo, p.Dias.Count);
            mc.ProfMinDiasEfetivo[pid] = minDiasEfetivo;
            var ativosDiasPid = p.Dias
                .Select(dia => mc.ProfDiaAtivo.TryGetValue((pid, dia), out var a) ? (LinearExpr)a : AlgebraLinear.Zero)
                .ToList();
            if (minDiasEfetivo > 0)
            {
                Inequacao(AlgebraLinear.Somar(ativosDiasPid) >= minDiasEfetivo);
            }
            var todos = new List<LinearExpr>();
            foreach (var dia in p.Dias)
            {
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    foreach (var tt in p.Tempos[tid])
                    {
                        if (mc.ProfOcc.TryGetValue((pid, dia, tid, tt.Indice), out var occ)) todos.Add(occ);
                    }
                }
            }
            var total = AlgebraLinear.Somar(todos);
            var maximoCarga = prof.CargaSemanalMaxima;
            var minimoCarga = prof.CargaSemanalMinima;
            var metaCarga = new MetaGrupo
            {
                Origem = OrigemRegra.Estrutural,
                IdRegra = $"carga_semanal_{pid}"[..Math.Min(100, $"carga_semanal_{pid}".Length)],
                Descricao = $"Carga semanal contratual do professor {pid}.",
            };
            Rigida($"carga_semanal:{pid}", metaCarga, () => new[]
            {
                Modelo.Add(total <= maximoCarga),
                Modelo.Add(total >= minimoCarga),
            });
            foreach (var dia in p.Dias)
            {
                var diarios = new List<LinearExpr>();
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    foreach (var tt in p.Tempos[tid])
                    {
                        if (mc.ProfOcc.TryGetValue((pid, dia, tid, tt.Indice), out var occ)) diarios.Add(occ);
                    }
                }
                var somaDia = AlgebraLinear.Somar(diarios);
                var maxDia = prof.MaximoAulasDiarias;
                var metaDia = new MetaGrupo
                {
                    Origem = OrigemRegra.Estrutural,
                    IdRegra = $"limite_diario_{pid}"[..Math.Min(100, $"limite_diario_{pid}".Length)],
                    Descricao = $"Limite diário de aulas do professor {pid}.",
                };
                if (!mc.ProfDiaAtivo.TryGetValue((pid, dia), out var ativoDia))
                {
                    Rigida($"limite_diario:{pid}", metaDia, () => Modelo.Add(somaDia <= maxDia));
                }
                else
                {
                    Rigida($"limite_diario:{pid}", metaDia, () => new[]
                    {
                        Modelo.Add(somaDia <= maxDia),
                        Modelo.Add(somaDia <= AlgebraLinear.Multiplicar(ativoDia, maxDia)),
                    });
                }
            }
            var ativos = p.Dias
                .Select(dia => mc.ProfDiaAtivo.TryGetValue((pid, dia), out var a) ? (LinearExpr)a : AlgebraLinear.Zero)
                .ToList();
            var maxDias = prof.MaximoDiasTrabalho;
            var metaDias = new MetaGrupo
            {
                Origem = OrigemRegra.Estrutural,
                IdRegra = $"limite_dias_{pid}"[..Math.Min(100, $"limite_dias_{pid}".Length)],
                Descricao = $"Limite de dias de trabalho do professor {pid}.",
            };
            Rigida($"limite_dias:{pid}", metaDias, () => Modelo.Add(AlgebraLinear.Somar(ativos) <= maxDias));
            var maxConsec = prof.MaximoAulasConsecutivas;
            foreach (var dia in p.Dias)
            {
                foreach (var tid in p.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal))
                {
                    foreach (var segmento in SegmentosDoTurno(tid))
                    {
                        var n = segmento.Count;
                        if (maxConsec >= n) continue;
                        for (var pos = 0; pos < n - maxConsec; pos++)
                        {
                            var janela = new List<LinearExpr>();
                            for (var k = 0; k < maxConsec + 1; k++)
                            {
                                var idx = segmento[pos + k];
                                janela.Add(mc.ProfOcc.TryGetValue((pid, dia, tid, idx), out var occ)
                                    ? occ
                                    : AlgebraLinear.Zero);
                            }
                            if (janela.All(AlgebraLinear.EhZero)) continue;
                            var metaCons = new MetaGrupo
                            {
                                Origem = OrigemRegra.Estrutural,
                                IdRegra = $"limite_consecutivas_{pid}"[..Math.Min(100, $"limite_consecutivas_{pid}".Length)],
                                Descricao = $"Limite de aulas consecutivas do professor {pid}.",
                            };
                            Rigida($"limite_consecutivas:{pid}", metaCons,
                                () => Modelo.Add(AlgebraLinear.Somar(janela) <= maxConsec));
                        }
                    }
                }
            }
        }
    }

    public List<List<int>> SegmentosDoTurno(string turnoId)
    {
        var p = Problema;
        var segmentos = new List<List<int>>();
        var atual = new List<int>();
        var tempos = p.Tempos[turnoId];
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

    private sealed record RegistroSala(int Inicio, int Fim, BoolVar Cob, string Eid, Slot Slot);

    private void ConstruirSalasFixas()
    {
        var mc = Mc;
        var p = Problema;
        var registros = new Dictionary<(string, int), List<RegistroSala>>();
        var turmasPorSala = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        foreach (var evento in p.Eventos)
        {
            var eid = evento.Id;
            var dom = p.Dominios[eid];
            if (dom.SalasFixas.Count == 0) continue;
            foreach (var sala in dom.SalasFixas)
            {
                if (!turmasPorSala.TryGetValue(sala, out var set))
                {
                    set = new HashSet<string>(StringComparer.Ordinal);
                    turmasPorSala[sala] = set;
                }
                foreach (var tidEvento in evento.IdTurmas)
                {
                    if (p.Turmas.ContainsKey(tidEvento)) set.Add(tidEvento);
                }
            }
            foreach (var ((eidCob, slot), cob) in mc.Cobertura)
            {
                if (eidCob != eid) continue;
                var tt = p.TempoDoSlot(slot);
                foreach (var sala in dom.SalasFixas)
                {
                    var chave = (sala, slot.Dia);
                    if (!registros.TryGetValue(chave, out var lista))
                    {
                        lista = [];
                        registros[chave] = lista;
                    }
                    lista.Add(new RegistroSala(tt.InicioMinutos, tt.FimMinutos, cob, eid, slot));
                }
            }
        }
        if (!mc.ModoDiagnostico)
        {
            var (segmentos, _) = SegmentosTempo();
            if (segmentos.Count == 0) return;
            foreach (var sala in p.Salas.Keys.OrderBy(x => x, StringComparer.Ordinal))
            {
                if (turmasPorSala.GetValueOrDefault(sala) is null || turmasPorSala[sala].Count <= 1) continue;
                foreach (var dia in p.Dias)
                {
                    var porSegmento = new List<List<BoolVar>>();
                    for (var i = 0; i < segmentos.Count; i++) porSegmento.Add([]);
                    foreach (var reg in registros.GetValueOrDefault((sala, dia), []))
                    {
                        for (var seg = 0; seg < segmentos.Count; seg++)
                        {
                            if (reg.Inicio <= segmentos[seg].Inicio && segmentos[seg].Fim <= reg.Fim)
                            {
                                porSegmento[seg].Add(reg.Cob);
                            }
                        }
                    }
                    foreach (var varsSeg in porSegmento)
                    {
                        var unicas = VariaveisUnicas(varsSeg);
                        if (unicas.Count > 1)
                        {
                            Inequacao(AlgebraLinear.Somar(unicas) <= 1);
                        }
                    }
                }
            }
        }
        else
        {
            foreach (var sala in p.Salas.Keys.OrderBy(x => x, StringComparer.Ordinal))
            {
                var meta = new MetaGrupo
                {
                    Origem = OrigemRegra.Estrutural,
                    IdRegra = $"capacidade_sala_{sala}"[..Math.Min(100, $"capacidade_sala_{sala}".Length)],
                    Descricao = $"Exclusividade e capacidade da sala {sala}.",
                };
                var lit = Assuncao($"capacidade_sala:{sala}", meta);
                foreach (var dia in p.Dias)
                {
                    var itens = registros.GetValueOrDefault((sala, dia), []);
                    for (var i = 0; i < itens.Count; i++)
                    {
                        var a = itens[i];
                        for (var j = i + 1; j < itens.Count; j++)
                        {
                            var b = itens[j];
                            if (ReferenceEquals(a.Cob, b.Cob)) continue;
                            if (a.Inicio < b.Fim && b.Inicio < a.Fim)
                            {
                                var c = Modelo.Add(a.Cob + b.Cob <= 1);
                                if (lit is not null) c.OnlyEnforceIf(lit);
                            }
                        }
                    }
                }
            }
        }
    }

    private void ConstruirTravas()
    {
        var mc = Mc;
        var p = Problema;
        foreach (var trava in p.Travas)
        {
            var tid = trava.Id;
            var eid = trava.IdEvento;
            var slot = new Slot(trava.Dia, trava.IdTurno, trava.IndiceTempo);
            var meta = new MetaGrupo
            {
                Origem = OrigemRegra.Estrutural,
                IdRegra = $"trava_{tid}"[..Math.Min(100, $"trava_{tid}".Length)],
                Descricao = $"Trava rígida {tid} do evento {eid}.",
            };
            var grupo = $"trava:{tid}";
            if (!mc.Cobertura.TryGetValue((eid, slot), out var cob))
            {
                FalsoCondicionado(grupo, meta);
            }
            else
            {
                Rigida(grupo, meta, () => Modelo.Add(cob == 1));
            }
            var sala = trava.IdSala;
            if (sala is not null)
            {
                var dom = p.Dominios[eid];
                if (dom.SalasFixas.Count > 0 && !dom.SalasFixas.Contains(sala))
                {
                    FalsoCondicionado($"trava_sala:{tid}", meta);
                }
                else if (dom.Grupo is not null && !dom.SalasGrupo.Contains(sala))
                {
                    FalsoCondicionado($"trava_sala:{tid}", meta);
                }
                else
                {
                    mc.TravasSala[(eid, slot)] = sala;
                }
            }
        }
    }

    private void ConstruirDeslocamentos()
    {
        var mc = Mc;
        var p = Problema;
        foreach (var pid in p.Professores.Keys.OrderBy(x => x, StringComparer.Ordinal))
        {
            var eventos = p.EventosPorProfessor.GetValueOrDefault(pid, []);
            if (eventos.Count == 0) continue;
            var unidadesPorEvento = new Dictionary<string, string>(StringComparer.Ordinal);
            var unidades = new HashSet<string>(StringComparer.Ordinal);
            foreach (var eid in eventos)
            {
                var u = p.Dominios[eid].Unidade;
                unidadesPorEvento[eid] = u;
                unidades.Add(u);
            }
            if (unidades.Count < 2) continue;
            var occUnidade = new Dictionary<(string Unidade, Slot Slot), LinearExpr>();
            foreach (var unidade in unidades.OrderBy(x => x, StringComparer.Ordinal))
            {
                var mapa = new Dictionary<Slot, List<BoolVar>>();
                foreach (var eid in eventos)
                {
                    if (unidadesPorEvento[eid] != unidade) continue;
                    foreach (var ((eidCob, slot), cob) in mc.Cobertura)
                    {
                        if (eidCob != eid) continue;
                        if (!mapa.TryGetValue(slot, out var lista))
                        {
                            lista = [];
                            mapa[slot] = lista;
                        }
                        lista.Add(cob);
                    }
                }
                foreach (var (slot, varList) in mapa)
                {
                    if (varList.Count == 1)
                    {
                        occUnidade[(unidade, slot)] = varList[0];
                    }
                    else
                    {
                        var occ = NovaBooleana($"prof_unidade_{pid}_{unidade}_{slot.Dia}_{slot.IdTurno}_{slot.IndiceTempo}");
                        Igualdade(occ, AlgebraLinear.Somar(varList));
                        occUnidade[(unidade, slot)] = occ;
                    }
                }
            }
            var meta = new MetaGrupo
            {
                Origem = OrigemRegra.Estrutural,
                IdRegra = $"deslocamento_{pid}"[..Math.Min(100, $"deslocamento_{pid}".Length)],
                Descricao = $"Deslocamento entre unidades do professor {pid}.",
            };
            var grupo = $"deslocamento:{pid}";
            var lit = Assuncao(grupo, meta);
            var listaUnidades = unidades.OrderBy(u => u, StringComparer.Ordinal).ToList();
            for (var i = 0; i < listaUnidades.Count; i++)
            {
                var u1 = listaUnidades[i];
                for (var j = i + 1; j < listaUnidades.Count; j++)
                {
                    var u2 = listaUnidades[j];
                    var d12 = p.Deslocamento(u1, u2);
                    var d21 = p.Deslocamento(u2, u1);
                    var slots1 = occUnidade.Where(kv => kv.Key.Unidade == u1).ToList();
                    var slots2 = occUnidade.Where(kv => kv.Key.Unidade == u2).ToList();
                    foreach (var (k1, v1) in slots1)
                    {
                        var s1 = k1.Slot;
                        var t1 = p.TempoDoSlot(s1);
                        foreach (var (k2, v2) in slots2)
                        {
                            var s2 = k2.Slot;
                            if (s1.Dia != s2.Dia) continue;
                            var t2 = p.TempoDoSlot(s2);
                            var ok = t1.FimMinutos + d12 <= t2.InicioMinutos
                                || t2.FimMinutos + d21 <= t1.InicioMinutos;
                            if (!ok)
                            {
                                var c = Modelo.Add(v1 + v2 <= 1);
                                if (lit is not null) c.OnlyEnforceIf(lit);
                            }
                        }
                    }
                }
            }
        }
    }

    private LinearExpr ExprPenalidade(TermoRegra termo)
    {
        if (termo.PenalidadeVar is not null) return termo.PenalidadeVar;
        if (termo.Peso == 0) return AlgebraLinear.Zero;
        return AlgebraLinear.Multiplicar(termo.ViolacoesVar, termo.Peso);
    }

    private void DefinirObjetivo(int estagioPerturbacao)
    {
        var mc = Mc;
        if (ModoDiagnostico) return;
        if (estagioPerturbacao == 1 && mc.CustoPerturbacaoVar is not null)
        {
            Modelo.Minimize(mc.CustoPerturbacaoVar);
            return;
        }
        var termos = mc.TodosOsTermos()
            .Where(t => t.EntraObjetivo && t.Tipo != "perturbacao")
            .ToList();
        var expressoes = new List<LinearExpr?>();
        foreach (var t in termos)
        {
            if (t.PenalidadeVar is not null || t.Peso > 0)
            {
                expressoes.Add(ExprPenalidade(t));
            }
        }
        var uteis = expressoes.Where(e => !AlgebraLinear.EhZero(e)).ToList();
        if (uteis.Count > 0)
        {
            Modelo.Minimize(AlgebraLinear.Somar(uteis));
        }
    }

    private void AplicarHints(IReadOnlyDictionary<string, int>? solucaoHint)
    {
        var mc = Mc;
        if (solucaoHint is not null && solucaoHint.Count > 0)
        {
            foreach (var var in mc.Booleanas)
            {
                if (solucaoHint.TryGetValue(var.Name(), out var valor))
                {
                    Modelo.AddHint(var, valor);
                }
            }
        }
        foreach (var (var, valor) in _hints)
        {
            Modelo.AddHint(var, valor);
        }
    }
}
