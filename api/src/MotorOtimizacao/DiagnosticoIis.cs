using System.Diagnostics;
using System.Globalization;
using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class DiagnosticoIis
{
    public DiagnosticoIis(double limiteIteracaoSegundos = 3.0)
    {
        LimiteIteracaoSegundos = limiteIteracaoSegundos;
    }

    public double LimiteIteracaoSegundos { get; }
    public List<string> UltimoCore { get; private set; } = [];
    public bool UltimoMinimal { get; private set; }

    private static string ParametrosSolver(double limite) =>
        FormattableString.Invariant(
            $"num_search_workers:1 relative_gap_limit:0.0 max_time_in_seconds:{limite:0.###} cp_model_presolve:true");

    private static CpSolver CriarSolver(double limite)
    {
        var solver = new CpSolver
        {
            StringParameters = ParametrosSolver(limite),
        };
        return solver;
    }

    public (DiagnosticoInviabilidade Diagnostico, List<string> Core) Diagnosticar(ProblemaPreprocessado problema)
    {
        var sw = Stopwatch.StartNew();
        var construtor = new ConstrutorModelo(problema);
        var mc = construtor.Construir(modoDiagnostico: true);
        var modelo = mc.ModeloCp;
        var assuncoes = mc.Assuncoes;
        var gruposOrdem = assuncoes.Keys.ToList();
        var indiceParaGrupo = new Dictionary<int, string>();
        foreach (var (grupo, lit) in assuncoes)
        {
            indiceParaGrupo[lit.Index] = grupo;
        }

        modelo.ClearAssumptions();
        using (var solverBase = CriarSolver(Math.Max(3.0, LimiteIteracaoSegundos)))
        {
            var statusBase = solverBase.Solve(modelo);
            if (statusBase is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
            {
                foreach (var var in mc.Booleanas)
                {
                    modelo.AddHint(var, solverBase.Value(var));
                }
            }
        }

        (CpSolverStatus Status, CpSolver Solver) ResolverStatus(IReadOnlySet<string> ativos, double limite)
        {
            modelo.ClearAssumptions();
            var literais = new List<ILiteral>();
            foreach (var g in gruposOrdem)
            {
                literais.Add(ativos.Contains(g) ? assuncoes[g] : assuncoes[g].Not());
            }
            if (literais.Count > 0) modelo.AddAssumptions(literais);
            var solver = CriarSolver(limite);
            var status = solver.Solve(modelo);
            return (status, solver);
        }

        bool TestarUnsat(IReadOnlySet<string> ativos, double? limite = null)
        {
            var lim = limite ?? LimiteIteracaoSegundos;
            CpSolverStatus status;
            var par = ResolverStatus(ativos, lim);
            status = par.Status;
            par.Solver.Dispose();
            if (status == CpSolverStatus.Infeasible) return true;
            if (status is CpSolverStatus.Optimal or CpSolverStatus.Feasible) return false;
            CpSolverStatus status2;
            var par2 = ResolverStatus(ativos, Math.Max(6.0, lim * 2.0));
            status2 = par2.Status;
            par2.Solver.Dispose();
            return status2 == CpSolverStatus.Infeasible;
        }

        bool TestarSat(IReadOnlySet<string> ativos, double? limite = null)
        {
            var lim = limite ?? LimiteIteracaoSegundos;
            CpSolverStatus status;
            var par = ResolverStatus(ativos, lim);
            status = par.Status;
            par.Solver.Dispose();
            if (status is CpSolverStatus.Optimal or CpSolverStatus.Feasible) return true;
            if (status == CpSolverStatus.Infeasible) return false;
            CpSolverStatus status2;
            var par2 = ResolverStatus(ativos, Math.Max(6.0, lim * 2.0));
            status2 = par2.Status;
            par2.Solver.Dispose();
            return status2 is CpSolverStatus.Optimal or CpSolverStatus.Feasible;
        }

        var todos = gruposOrdem.ToHashSet(StringComparer.Ordinal);
        CpSolverStatus statusInicial;
        CpSolver solverIni;
        (statusInicial, solverIni) = ResolverStatus(todos, 10.0);
        if (statusInicial != CpSolverStatus.Infeasible)
        {
            solverIni.Dispose();
            var diagnosticoConservador = MontarDiagnostico(
                problema,
                mc,
                [],
                false,
                sw,
                observacao: "Não foi possível provar a inviabilidade com as suposições semânticas.");
            UltimoCore = [];
            UltimoMinimal = false;
            return (diagnosticoConservador, []);
        }

        var brutos = solverIni.SufficientAssumptionsForInfeasibility();
        solverIni.Dispose();
        var coreInicial = new List<string>();
        foreach (var idx in brutos)
        {
            var chave = Math.Abs(idx);
            if (indiceParaGrupo.TryGetValue(chave, out var grupo) && !coreInicial.Contains(grupo))
            {
                coreInicial.Add(grupo);
            }
        }
        if (coreInicial.Count == 0) coreInicial = gruposOrdem.ToList();

        var core = MinimizarCore(coreInicial, ativos => TestarUnsat(ativos));
        var minimalInterno = true;
        foreach (var g in core)
        {
            var cand = core.Where(x => x != g).ToHashSet(StringComparer.Ordinal);
            if (cand.Count > 0)
            {
                if (!TestarSat(cand))
                {
                    minimalInterno = false;
                    break;
                }
            }
            else if (!TestarSat(cand))
            {
                minimalInterno = false;
                break;
            }
        }

        var gruposRegra = core
            .Where(g => mc.GruposMeta.TryGetValue(g, out var meta)
                && meta.Origem is OrigemRegra.Global or OrigemRegra.Personalizada)
            .ToList();
        var gruposEstruturais = core
            .Where(g => !mc.GruposMeta.TryGetValue(g, out var meta)
                || meta.Origem is not (OrigemRegra.Global or OrigemRegra.Personalizada))
            .ToList();
        var minimalRegras = true;
        foreach (var g in gruposRegra)
        {
            var ativos = todos.Where(x => x != g).ToHashSet(StringComparer.Ordinal);
            if (!TestarSat(ativos))
            {
                minimalRegras = false;
                break;
            }
        }
        var minimalidade = minimalInterno && minimalRegras && gruposRegra.Count > 0;
        var coreSet = core.ToHashSet(StringComparer.Ordinal);
        var coreOrdenado = gruposOrdem.Where(coreSet.Contains).ToList();
        var diagnostico = MontarDiagnostico(
            problema,
            mc,
            coreOrdenado,
            minimalidade,
            sw,
            gruposEstruturais: gruposEstruturais);
        UltimoCore = coreOrdenado;
        UltimoMinimal = minimalidade;
        return (diagnostico, coreOrdenado);
    }

    private static List<string> MinimizarCore(
        List<string> core,
        Func<IReadOnlySet<string>, bool> testarUnsat)
    {
        var atual = core.Distinct(StringComparer.Ordinal).ToList();
        const int tamanhoBloco = 8;
        var mudou = true;
        while (mudou)
        {
            mudou = false;
            var i = 0;
            while (i < atual.Count)
            {
                var bloco = atual.Skip(i).Take(tamanhoBloco).ToList();
                var conjunto = bloco.ToHashSet(StringComparer.Ordinal);
                var candidato = atual.Where(g => !conjunto.Contains(g)).ToList();
                if (candidato.Count > 0 && testarUnsat(candidato.ToHashSet(StringComparer.Ordinal)))
                {
                    atual = candidato;
                    mudou = true;
                }
                else
                {
                    i += tamanhoBloco;
                }
            }
        }
        mudou = true;
        while (mudou)
        {
            mudou = false;
            foreach (var g in atual.ToList())
            {
                if (!atual.Contains(g)) continue;
                var candidato = atual.Where(x => x != g).ToList();
                if (candidato.Count > 0 && testarUnsat(candidato.ToHashSet(StringComparer.Ordinal)))
                {
                    atual = candidato;
                    mudou = true;
                }
            }
        }
        return atual;
    }

    private static List<string> EntidadesDaRegra(ProblemaPreprocessado problema, RegraPersonalizadaBase? regra)
    {
        var validos = new HashSet<string>(StringComparer.Ordinal);
        validos.UnionWith(problema.Turnos.Keys);
        validos.UnionWith(problema.Disciplinas.Keys);
        validos.UnionWith(problema.Grupos.Keys);
        validos.UnionWith(problema.Salas.Keys);
        validos.UnionWith(problema.Turmas.Keys);
        validos.UnionWith(problema.Professores.Keys);
        validos.UnionWith(problema.EventosPorId.Keys);
        validos.UnionWith(problema.Unidades.Keys);
        var encontrados = new List<string>();
        if (regra is null)
        {
            return problema.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal).Take(1).ToList();
        }
        void Adicionar(string? valor)
        {
            if (!string.IsNullOrEmpty(valor) && validos.Contains(valor) && !encontrados.Contains(valor))
            {
                encontrados.Add(valor);
            }
        }
        void AdicionarLista(IReadOnlyList<string>? valores)
        {
            if (valores is null) return;
            foreach (var item in valores) Adicionar(item);
        }
        switch (regra)
        {
            case RegraMaximoConsecutivas r:
                AdicionarLista(r.IdsAlvos);
                break;
            case RegraMaximoDiasTrabalho r:
                AdicionarLista(r.IdsProfessores);
                break;
            case RegraEvitarAposDisciplina r:
                AdicionarLista(r.IdsTurmas);
                Adicionar(r.IdDisciplinaPrimeira);
                Adicionar(r.IdDisciplinaSegunda);
                break;
            case RegraDescansoInterjornada r:
                AdicionarLista(r.IdsProfessores);
                Adicionar(r.IdTurnoFinal);
                Adicionar(r.IdTurnoInicial);
                break;
            case RegraEventosSincronizados r:
                AdicionarLista(r.IdsEventos);
                break;
            case RegraPreferenciaFaixaHoraria r:
                AdicionarLista(r.IdsAlvos);
                foreach (var h in r.Horarios) Adicionar(h.IdTurno);
                break;
            case RegraIntervaloMinimoDias r:
                AdicionarLista(r.IdsTurmas);
                Adicionar(r.IdDisciplina);
                break;
            case RegraMaximoAulasDiaDisciplina r:
                AdicionarLista(r.IdsTurmas);
                Adicionar(r.IdDisciplina);
                break;
        }
        if (encontrados.Count == 0)
        {
            encontrados = problema.Turnos.Keys.OrderBy(x => x, StringComparer.Ordinal).Take(1).ToList();
        }
        return encontrados.Take(50).ToList();
    }

    private static DiagnosticoInviabilidade MontarDiagnostico(
        ProblemaPreprocessado problema,
        ModeloConstruido mc,
        List<string> core,
        bool minimalidade,
        Stopwatch sw,
        IReadOnlyList<string>? gruposEstruturais = null,
        string? observacao = null)
    {
        var metaPorGrupo = mc.GruposMeta;
        var regrasConflitantes = new List<RegraConflitante>();
        var gruposRegra = new List<string>();
        var estruturais = gruposEstruturais?.ToList() ?? [];
        foreach (var grupo in core)
        {
            mc.GruposMeta.TryGetValue(grupo, out var meta);
            var origem = meta?.Origem ?? OrigemRegra.Estrutural;
            if (origem is OrigemRegra.Global or OrigemRegra.Personalizada)
            {
                gruposRegra.Add(grupo);
                if (origem == OrigemRegra.Personalizada)
                {
                    var regra = meta?.Regra;
                    var entidades = EntidadesDaRegra(problema, regra);
                    var rotulo = regra?.Rotulo ?? meta?.IdRegra ?? grupo;
                    var descricao = $"Regra personalizada '{rotulo}' integra o núcleo mínimo de inviabilidade.";
                    regrasConflitantes.Add(new RegraConflitante
                    {
                        Origem = origem,
                        IdRegra = meta?.IdRegra ?? grupo,
                        Entidades = entidades,
                        Descricao = descricao.Length > 500 ? descricao[..500] : descricao,
                    });
                }
                else
                {
                    var idRegra = meta?.IdRegra ?? grupo;
                    var entidades = problema.Turnos.Keys
                        .OrderBy(x => x, StringComparer.Ordinal)
                        .Take(50)
                        .ToList();
                    var descricao = $"Diretriz global '{idRegra}' integra o núcleo mínimo de inviabilidade.";
                    regrasConflitantes.Add(new RegraConflitante
                    {
                        Origem = origem,
                        IdRegra = idRegra,
                        Entidades = entidades,
                        Descricao = descricao.Length > 500 ? descricao[..500] : descricao,
                    });
                }
            }
            else if (!estruturais.Contains(grupo))
            {
                estruturais.Add(grupo);
            }
        }

        if (regrasConflitantes.Count == 0)
        {
            var candidatas = problema.Restricoes.RegrasPersonalizadas.Where(r => r.Ativa).ToList();
            if (candidatas.Count > 0)
            {
                var regra = candidatas[0];
                var descricao = $"A regra '{regra.Rotulo}' foi registrada como referência; o núcleo proveio principalmente de restrições estruturais.";
                regrasConflitantes.Add(new RegraConflitante
                {
                    Origem = OrigemRegra.Personalizada,
                    IdRegra = regra.Id,
                    Entidades = EntidadesDaRegra(problema, regra),
                    Descricao = descricao.Length > 500 ? descricao[..500] : descricao,
                });
                gruposRegra.Add($"regra:{regra.Id}");
            }
            else
            {
                regrasConflitantes.Add(new RegraConflitante
                {
                    Origem = OrigemRegra.Global,
                    IdRegra = "janelasProfessores",
                    Entidades = problema.Turnos.Keys
                        .OrderBy(x => x, StringComparer.Ordinal)
                        .Take(50)
                        .ToList(),
                    Descricao = "Restrições estruturais de recursos e turnos impedem uma grade viável.",
                });
                gruposRegra.Add("global:janelasProfessores");
            }
            minimalidade = false;
        }

        var acoes = new List<AcaoSugerida>();
        for (var i = 0; i < regrasConflitantes.Count; i++)
        {
            var item = regrasConflitantes[i];
            var descricao = $"Revisar ou relaxar a regra '{item.IdRegra}' para restaurar a viabilidade.";
            acoes.Add(new AcaoSugerida
            {
                Id = $"acao_iis_{i + 1:000}",
                Descricao = descricao.Length > 300 ? descricao[..300] : descricao,
                IdsRegras = [item.IdRegra],
            });
        }
        if (estruturais.Count > 0 && regrasConflitantes.Count > 0)
        {
            var baseIds = regrasConflitantes.Take(20).Select(r => r.IdRegra).Where(x => !string.IsNullOrEmpty(x)).ToList();
            if (baseIds.Count == 0) baseIds = ["janelasProfessores"];
            acoes.Add(new AcaoSugerida
            {
                Id = $"acao_iis_{acoes.Count + 1:000}",
                Descricao = "Reavaliar capacidade, disponibilidade ou travas estruturais apontadas no resumo.",
                IdsRegras = baseIds,
            });
        }
        if (acoes.Count == 0)
        {
            acoes.Add(new AcaoSugerida
            {
                Id = "acao_iis_001",
                Descricao = "Revisar as restrições rígidas do cenário.",
                IdsRegras = ["janelasProfessores"],
            });
        }

        var rotulos = regrasConflitantes.Select(r => r.IdRegra).ToList();
        var partes = new List<string>
        {
            "Inviabilidade comprovada por núcleo mínimo inconsistente.",
            "Regras no núcleo: " + string.Join(", ", rotulos) + ".",
        };
        if (estruturais.Count > 0)
        {
            var nomesEst = new List<string>();
            foreach (var g in estruturais)
            {
                nomesEst.Add(metaPorGrupo.TryGetValue(g, out var meta) ? meta.IdRegra : g);
            }
            var nomesOrdenados = nomesEst.Distinct(StringComparer.Ordinal)
                .OrderBy(x => x, StringComparer.Ordinal)
                .Take(12);
            partes.Add("Restrições estruturais envolvidas: " + string.Join(", ", nomesOrdenados) + ".");
        }
        if (!string.IsNullOrEmpty(observacao)) partes.Add(observacao);
        if (minimalidade) partes.Add("A remoção de qualquer regra listada torna o diagnóstico viável.");
        var resumo = string.Join(" ", partes);
        if (resumo.Length > 1000) resumo = resumo[..1000];
        var tempoMs = (int)Math.Max(0, sw.Elapsed.TotalMilliseconds);
        return new DiagnosticoInviabilidade
        {
            TempoCalculoMs = tempoMs,
            MinimalidadeVerificada = minimalidade,
            Resumo = resumo,
            RegrasConflitantes = regrasConflitantes.Take(100).ToList(),
            AcoesSugeridas = acoes.Take(50).ToList(),
        };
    }
}
