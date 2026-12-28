using System.Diagnostics;
using System.Globalization;
using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao;

public sealed class OpcoesExecucao
{
    public bool Deterministico { get; init; }
    public int? NumWorkers { get; init; }
    public int? Semente { get; init; }
    public double? LimiteTempoOverride { get; init; }
    public double? FolgaRelativaOverride { get; init; }
    public int FolgaPerturbacao { get; init; }
    public bool Silencioso { get; init; } = true;
    public bool PararNaPrimeira { get; init; }
    public double? PararAposSegundos { get; init; }
    public CancellationToken Cancelamento { get; init; }
    public Action<EventoProgresso>? AoProgresso { get; init; }
    public Action<int>? AoIniciarEtapa { get; init; }
    public double? DicaParalelaSegundos { get; init; }
}

public sealed class EventoProgresso
{
    public required int TempoMs { get; init; }
    public required int NumeroSolucao { get; init; }
    public required double Objetivo { get; init; }
    public double? MelhorLimite { get; init; }
    public double? FolgaRelativa { get; init; }
    public int? JanelasTotais { get; init; }
    public int EstagioPerturbacao { get; init; }
}

public sealed class EventoHistorico
{
    public required double TempoMs { get; init; }
    public required double Objetivo { get; init; }
    public int? JanelasTotais { get; init; }
}

public sealed class ResultadoExecucao
{
    public required ResultadoOtimizacao Resultado { get; init; }
    public required ProblemaPreprocessado Problema { get; init; }
    public ModeloConstruido? Mc { get; init; }
    public required string StatusSolver { get; init; }
    public required int TempoMontagemMs { get; init; }
    public required int TempoBuscaMs { get; init; }
    public double? PrimeiraSolucaoMs { get; init; }
    public required double PicoMemoriaMb { get; init; }
    public required int NumVariaveis { get; init; }
    public required int NumRestricoes { get; init; }
    public List<EventoHistorico> Historico { get; init; } = [];
    public double? TempoParadaMs { get; init; }
    public bool ParadaSolicitada { get; init; }
    public List<string> DiagnosticoCore { get; init; } = [];
    public double? FolgaRelativa { get; init; }
    public Dictionary<string, object?> Detalhes { get; init; } = new();
    public double? Objetivo { get; init; }
    public double? LimiteObjetivo { get; init; }
}

public sealed class ControladorParada : IDisposable
{
    private readonly object _trava = new();
    private readonly Stopwatch _cronometro = Stopwatch.StartNew();
    private readonly CancellationTokenRegistration _registro;
    private CpSolver? _solver;
    private bool _descartado;
    private bool _registroDescartado;

    public ControladorParada(CancellationToken cancelamento)
    {
        _registro = cancelamento.CanBeCanceled
            ? cancelamento.Register(static estado => ((ControladorParada)estado!).SolicitarParada(), this)
            : default;
    }

    public bool ParadaSolicitada { get; private set; }
    public double? TempoSolicitacaoMs { get; private set; }
    public double? TempoRetornoMs { get; private set; }

    public void Registrar(CpSolver solver)
    {
        lock (_trava)
        {
            if (_descartado || ParadaSolicitada) return;
            _solver = solver;
        }
    }

    public void SolicitarParada()
    {
        lock (_trava)
        {
            if (ParadaSolicitada) return;
            ParadaSolicitada = true;
            TempoSolicitacaoMs = _cronometro.Elapsed.TotalMilliseconds;
            if (_descartado || _solver is null) return;
            try
            {
                _solver.StopSearch();
            }
            catch (ObjectDisposedException)
            {
                // A busca já foi encerrada de forma segura.
            }
        }
    }

    public void DesativarSolver(CpSolver solver)
    {
        lock (_trava)
        {
            if (ReferenceEquals(_solver, solver))
            {
                _solver = null;
                if (ParadaSolicitada) TempoRetornoMs = _cronometro.Elapsed.TotalMilliseconds;
            }
        }
    }

    public void DescartarSolver(CpSolver solver)
    {
        lock (_trava)
        {
            _descartado = true;
            if (ReferenceEquals(_solver, solver)) _solver = null;
            solver.Dispose();
        }
    }

    public void Dispose()
    {
        lock (_trava)
        {
            _descartado = true;
            _solver = null;
        }
        if (!_registroDescartado)
        {
            _registroDescartado = true;
            _registro.Dispose();
        }
    }
}

public sealed class LimiteBusca
{
    public double? Valor { get; private set; }

    public void Atualizar(double limite)
    {
        if (!double.IsNaN(limite) && !double.IsInfinity(limite)) Valor = limite;
    }
}

public sealed class CallbackProgresso : CpSolverSolutionCallback
{
    private readonly Stopwatch _cronometro;
    private readonly ControladorParada _controle;
    private readonly ModeloConstruido _mc;
    private readonly OpcoesExecucao _opcoes;
    private readonly bool _pararNaPrimeira;
    private readonly double? _pararAposSegundos;
    private readonly List<IntVar> _janelas;
    private readonly LimiteBusca _limiteBusca;
    public DoubleToVoidDelegate? RetencaoDelegateLimite { get; set; }
    private int _numeroSolucao;
    private bool _primeira;
    private bool _parou;

    public CallbackProgresso(
        Stopwatch cronometro,
        ControladorParada controle,
        ModeloConstruido mc,
        OpcoesExecucao opcoes,
        bool pararNaPrimeira,
        double? pararAposSegundos,
        LimiteBusca limiteBusca)
    {
        _cronometro = cronometro;
        _controle = controle;
        _mc = mc;
        _opcoes = opcoes;
        _pararNaPrimeira = pararNaPrimeira;
        _pararAposSegundos = pararAposSegundos;
        _limiteBusca = limiteBusca;
        _janelas = mc.Janelas.Values.ToList();
    }

    public double? PrimeiraSolucaoMs { get; private set; }
    public List<EventoHistorico> Historico { get; } = [];
    public bool ParadaSolicitada => _controle.ParadaSolicitada;
    public int NumeroSolucoes => _numeroSolucao;

    public override void OnSolutionCallback()
    {
        var decorridoMs = _cronometro.Elapsed.TotalMilliseconds;
        double objetivo;
        try
        {
            objetivo = ObjectiveValue();
        }
        catch (Exception)
        {
            objetivo = 0.0;
        }
        int? janelas = null;
        if (_janelas.Count > 0)
        {
            try
            {
                long total = 0;
                foreach (var var in _janelas) total += Value(var);
                janelas = (int)total;
            }
            catch (Exception)
            {
                janelas = null;
            }
        }
        _numeroSolucao++;
        if (PrimeiraSolucaoMs is null) PrimeiraSolucaoMs = decorridoMs;
        if (Historico.Count < 1000)
        {
            Historico.Add(new EventoHistorico
            {
                TempoMs = Math.Round(decorridoMs, 2),
                Objetivo = objetivo,
                JanelasTotais = janelas,
            });
        }
        var limite = _limiteBusca.Valor;
        double? folga = null;
        if (limite is not null)
        {
            if (objetivo <= 0)
            {
                folga = limite >= 0 ? 0.0 : null;
            }
            else
            {
                var g = Math.Abs(objetivo - limite.Value) / Math.Max(1.0, Math.Abs(objetivo));
                if (g is >= 0.0 and <= 1.0) folga = g;
            }
        }
        _opcoes.AoProgresso?.Invoke(new EventoProgresso
        {
            TempoMs = (int)Math.Round(decorridoMs),
            NumeroSolucao = _numeroSolucao,
            Objetivo = objetivo,
            MelhorLimite = limite,
            FolgaRelativa = folga,
            JanelasTotais = janelas,
            EstagioPerturbacao = _mc.EstagioPerturbacao,
        });
        if (!_primeira)
        {
            _primeira = true;
            if (_pararNaPrimeira && !_controle.ParadaSolicitada)
            {
                _parou = true;
                _controle.SolicitarParada();
                return;
            }
        }
        if (_pararAposSegundos is not null && !_parou && !_controle.ParadaSolicitada)
        {
            if (decorridoMs >= _pararAposSegundos.Value * 1000.0)
            {
                _parou = true;
                _controle.SolicitarParada();
            }
        }
    }

    public void Finalizar()
    {
        // O tempo de retorno é registrado pelo controlador ao desativar o solver.
    }
}

public sealed class ExecucaoMotor
{
    private readonly OpcoesExecucao _opcoes;
    private double _folgaRelativaAtual;

    public ExecucaoMotor(OpcoesExecucao? opcoes = null)
    {
        _opcoes = opcoes ?? new OpcoesExecucao();
    }

    public ResultadoExecucao ExecutarProjeto(
        ProjetoGrade projeto,
        string idCenario,
        OpcoesExecucao? opcoes = null)
    {
        var motor = opcoes is null ? this : new ExecucaoMotor(opcoes);
        var pp = new PreProcessador();
        var problema = pp.PrepararProjeto(projeto, idCenario);
        return motor.ExecutarProblema(problema);
    }

    public ResultadoExecucao ExecutarRequisicao(
        RequisicaoOtimizacao requisicao,
        OpcoesExecucao? opcoes = null)
    {
        var motor = opcoes is null ? this : new ExecucaoMotor(opcoes);
        var pp = new PreProcessador();
        var problema = pp.Preparar(requisicao, validar: true);
        return motor.ExecutarProblema(problema);
    }

    public ResultadoExecucao ExecutarProblema(ProblemaPreprocessado problema)
    {
        var modo = problema.Requisicao.OpcoesOtimizador.Modo;
        if (modo == ModoOtimizador.PerturbacaoMinima && problema.Requisicao.Perturbacao.Ativa)
        {
            return ExecutarPerturbacao(problema);
        }
        return ExecutarSimples(
            problema,
            _opcoes.PararNaPrimeira,
            _opcoes.PararAposSegundos,
            solucaoHint: null);
    }

    private int NumWorkers => _opcoes.NumWorkers ?? (_opcoes.Deterministico ? 1 : 4);

    private double LimiteTotal(ProblemaPreprocessado problema)
    {
        var baseLimite = (double)problema.Requisicao.OpcoesOtimizador.LimiteTempoSegundos;
        if (_opcoes.LimiteTempoOverride is not null) baseLimite = _opcoes.LimiteTempoOverride.Value;
        return Math.Max(1.0, Math.Min(180.0, baseLimite));
    }

    private double FolgaRelativa(ProblemaPreprocessado problema)
    {
        if (_opcoes.FolgaRelativaOverride is not null) return _opcoes.FolgaRelativaOverride.Value;
        if (_opcoes.Deterministico) return 0.0;
        return problema.Requisicao.OpcoesOtimizador.LimiteFolgaRelativa;
    }

    private void ConfigurarSolver(CpSolver solver, double limite, double folga)
    {
        var semente = _opcoes.Semente ?? (_opcoes.Deterministico ? 42 : 1);
        var parametros = string.Create(
            CultureInfo.InvariantCulture,
            $"num_search_workers:{NumWorkers} max_time_in_seconds:{limite:0.###} relative_gap_limit:{folga:0.######} cp_model_presolve:true linearization_level:2 random_seed:{semente} log_search_progress:{(_opcoes.Silencioso ? "false" : "true")}");
        solver.StringParameters = parametros;
    }

    private sealed class CorridaSolver : IDisposable
    {
        public required CpSolver Solver { get; init; }
        public required CpSolverStatus Status { get; init; }
        public required CallbackProgresso Callback { get; init; }
        public required ControladorParada Controle { get; init; }
        public required int TempoBuscaMs { get; init; }

        public bool ParadaSolicitada => Controle.ParadaSolicitada;
        public double? TempoParadaMs =>
            Controle.TempoSolicitacaoMs is not null && Controle.TempoRetornoMs is not null
                ? Math.Round(Controle.TempoRetornoMs.Value - Controle.TempoSolicitacaoMs.Value, 3)
                : null;

        public void Dispose()
        {
            Controle.DescartarSolver(Solver);
            Controle.Dispose();
        }
    }

    private CorridaSolver ResolverModelo(
        ModeloConstruido mc,
        double limite,
        bool pararNaPrimeira = false,
        double? pararAposSegundos = null)
    {
        var solver = new CpSolver();
        ConfigurarSolver(solver, limite, _folgaRelativaAtual);
        var controle = new ControladorParada(_opcoes.Cancelamento);
        var cronometro = Stopwatch.StartNew();
        var limiteBusca = new LimiteBusca();
        DoubleToVoidDelegate delegadoLimite = limiteBusca.Atualizar;
        solver.SetBestBoundCallback(delegadoLimite);
        var callback = new CallbackProgresso(
            cronometro,
            controle,
            mc,
            _opcoes,
            pararNaPrimeira,
            pararAposSegundos,
            limiteBusca)
        {
            RetencaoDelegateLimite = delegadoLimite,
        };
        controle.Registrar(solver);
        CpSolverStatus status;
        try
        {
            if (controle.ParadaSolicitada)
            {
                status = CpSolverStatus.Unknown;
            }
            else
            {
                status = solver.Solve(mc.ModeloCp, callback);
            }
        }
        finally
        {
            callback.Finalizar();
            controle.DesativarSolver(solver);
        }
        var tempoBuscaMs = (int)cronometro.Elapsed.TotalMilliseconds;
        return new CorridaSolver
        {
            Solver = solver,
            Status = status,
            Callback = callback,
            Controle = controle,
            TempoBuscaMs = tempoBuscaMs,
        };
    }

    private static string StatusTexto(CpSolverStatus status) => status switch
    {
        CpSolverStatus.Optimal => "optimal",
        CpSolverStatus.Feasible => "feasible",
        CpSolverStatus.Infeasible => "infeasible",
        CpSolverStatus.ModelInvalid => "model_invalid",
        CpSolverStatus.Unknown => "unknown",
        _ => $"status_{(int)status}",
    };

    private static double? FolgaCalculada(CpSolver solver, CpSolverStatus status)
    {
        if (status == CpSolverStatus.Optimal) return 0.0;
        if (status != CpSolverStatus.Feasible) return null;
        try
        {
            var obj = solver.ObjectiveValue;
            var limite = solver.BestObjectiveBound;
            if (double.IsInfinity(limite) || double.IsNaN(limite)) return null;
            if (obj <= 0) return limite >= 0 ? 0.0 : null;
            var folga = Math.Abs(obj - limite) / Math.Max(1.0, Math.Abs(obj));
            if (folga is >= 0.0 and <= 1.0) return Math.Round(folga, 6, MidpointRounding.ToEven);
            return null;
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static (int Variaveis, int Restricoes) Contagens(ModeloConstruido? mc)
    {
        if (mc is null) return (0, 0);
        var proto = mc.ModeloCp.Model;
        return (proto.Variables.Count, proto.Constraints.Count);
    }

    private ResultadoExecucao ResultadoVazio(
        ProblemaPreprocessado problema,
        ModeloConstruido? mc,
        string statusSolver,
        int tempoMontagemMs,
        int tempoBuscaMs,
        double? primeiraSolucaoMs,
        string statusResultado,
        DiagnosticoInviabilidade? diagnostico = null,
        List<EventoHistorico>? historico = null,
        double? tempoParadaMs = null,
        bool paradaSolicitada = false,
        List<string>? core = null,
        double? objetivo = null,
        double? limiteObjetivo = null)
    {
        var pico = UtilitariosMotor.LerPicoMemoriaMb();
        var info = new InfoExecucao
        {
            Status = statusResultado,
            TempoMontagemMs = tempoMontagemMs,
            TempoBuscaMs = tempoBuscaMs,
            PicoMemoriaMb = pico,
            OtimoComprovado = false,
            VersaoMotor = UtilitariosMotor.VersaoMotor,
            ResolvidoEm = UtilitariosMotor.AgoraUtcSegundos(),
            Diagnostico = diagnostico,
        };
        ResultadoOtimizacao resultado;
        if (mc is not null && statusResultado == "inviavel")
        {
            resultado = new PosProcessador(problema, mc).Processar(null, info);
        }
        else
        {
            resultado = new ResultadoOtimizacao
            {
                Status = UtilitariosMotor.ParseStatus(statusResultado),
                VersaoMotor = UtilitariosMotor.VersaoMotor,
                ResolvidoEm = info.ResolvidoEm!.Value,
                Metricas = new MetricasResultado
                {
                    TempoMontagemMs = tempoMontagemMs,
                    TempoBuscaMs = tempoBuscaMs,
                    PicoMemoriaMb = pico,
                    CustoTotal = 0,
                    PenalidadeObrigatoria = 0,
                    PenalidadePreferencial = 0,
                    OtimoComprovado = false,
                },
                Alocacoes = [],
                Auditoria = [],
                DiagnosticoInviabilidade = diagnostico,
            };
        }
        var (nvar, nres) = Contagens(mc);
        return new ResultadoExecucao
        {
            Resultado = resultado,
            Problema = problema,
            Mc = mc,
            StatusSolver = statusSolver,
            TempoMontagemMs = tempoMontagemMs,
            TempoBuscaMs = tempoBuscaMs,
            PrimeiraSolucaoMs = primeiraSolucaoMs,
            PicoMemoriaMb = pico,
            NumVariaveis = nvar,
            NumRestricoes = nres,
            Historico = historico ?? [],
            TempoParadaMs = tempoParadaMs,
            ParadaSolicitada = paradaSolicitada,
            DiagnosticoCore = core ?? [],
            Objetivo = objetivo,
            LimiteObjetivo = limiteObjetivo,
        };
    }

    private ResultadoExecucao ExecutarSimples(
        ProblemaPreprocessado problema,
        bool pararNaPrimeira,
        double? pararAposSegundos,
        IReadOnlyDictionary<string, int>? solucaoHint)
    {
        var limiteTotal = LimiteTotal(problema);
        _folgaRelativaAtual = FolgaRelativa(problema);
        var swMontagem = Stopwatch.StartNew();
        var construtor = new ConstrutorModelo(problema);
        var mc = construtor.Construir(solucaoHint: solucaoHint);
        var tempoMontagemMs = (int)swMontagem.Elapsed.TotalMilliseconds;
        var swBusca = Stopwatch.StartNew();
        _opcoes.AoIniciarEtapa?.Invoke(0);
        using var corrida = ResolverModelo(mc, limiteTotal, pararNaPrimeira, pararAposSegundos);
        var tempoBuscaMs = (int)swBusca.Elapsed.TotalMilliseconds;
        var status = corrida.Status;
        var statusNome = StatusTexto(status);
        if (status == CpSolverStatus.ModelInvalid)
        {
            throw new InvalidOperationException("Modelo CP-SAT inválido.");
        }
        var parada = corrida.ParadaSolicitada;
        var tempoParada = corrida.TempoParadaMs;
        if (status == CpSolverStatus.Infeasible)
        {
            var diag = new DiagnosticoIis();
            var (diagnostico, core) = diag.Diagnosticar(problema);
            return ResultadoVazio(
                problema,
                mc,
                statusNome,
                tempoMontagemMs,
                tempoBuscaMs,
                null,
                "inviavel",
                diagnostico: diagnostico,
                historico: corrida.Callback.Historico,
                tempoParadaMs: tempoParada,
                paradaSolicitada: parada,
                core: core);
        }
        var temSolucao = status is CpSolverStatus.Optimal or CpSolverStatus.Feasible;
        if (!temSolucao)
        {
            return ResultadoVazio(
                problema,
                mc,
                statusNome,
                tempoMontagemMs,
                tempoBuscaMs,
                corrida.Callback.PrimeiraSolucaoMs,
                parada ? "cancelado" : "tempo_esgotado_sem_solucao",
                historico: corrida.Callback.Historico,
                tempoParadaMs: tempoParada,
                paradaSolicitada: parada);
        }
        var otimo = status == CpSolverStatus.Optimal;
        string statusResultado;
        if (parada)
        {
            statusResultado = "cancelado";
            otimo = false;
        }
        else
        {
            statusResultado = otimo ? "otimo" : "viavel";
        }
        var folga = FolgaCalculada(corrida.Solver, status);
        var pico = UtilitariosMotor.LerPicoMemoriaMb();
        var info = new InfoExecucao
        {
            Status = statusResultado,
            TempoMontagemMs = tempoMontagemMs,
            TempoBuscaMs = tempoBuscaMs,
            PicoMemoriaMb = pico,
            FolgaRelativa = folga,
            OtimoComprovado = otimo,
            VersaoMotor = UtilitariosMotor.VersaoMotor,
            ResolvidoEm = UtilitariosMotor.AgoraUtcSegundos(),
        };
        var resultado = new PosProcessador(problema, mc).Processar(corrida.Solver, info);
        var (nvar, nres) = Contagens(mc);
        var objetivo = corrida.Solver.ObjectiveValue;
        var limiteObjetivo = corrida.Solver.BestObjectiveBound;
        return new ResultadoExecucao
        {
            Resultado = resultado,
            Problema = problema,
            Mc = mc,
            StatusSolver = statusNome,
            TempoMontagemMs = tempoMontagemMs,
            TempoBuscaMs = tempoBuscaMs,
            PrimeiraSolucaoMs = corrida.Callback.PrimeiraSolucaoMs,
            PicoMemoriaMb = pico,
            NumVariaveis = nvar,
            NumRestricoes = nres,
            Historico = corrida.Callback.Historico,
            TempoParadaMs = tempoParada,
            ParadaSolicitada = parada,
            FolgaRelativa = folga,
            Objetivo = objetivo,
            LimiteObjetivo = limiteObjetivo,
        };
    }

    private ResultadoExecucao ExecutarPerturbacao(ProblemaPreprocessado problema)
    {
        var limiteTotal = LimiteTotal(problema);
        _folgaRelativaAtual = FolgaRelativa(problema);
        var swGeral = Stopwatch.StartNew();
        var limiteEtapa1 = Math.Max(1.0, Math.Min(15.0, limiteTotal * 0.5));
        var swMontagem1 = Stopwatch.StartNew();
        var mc1 = new ConstrutorModelo(problema).Construir(estagioPerturbacao: 1);
        var montagem1 = (int)swMontagem1.Elapsed.TotalMilliseconds;
        var swBusca1 = Stopwatch.StartNew();
        _opcoes.AoIniciarEtapa?.Invoke(1);
        var corrida1 = ResolverModelo(mc1, limiteEtapa1);
        var busca1 = (int)swBusca1.Elapsed.TotalMilliseconds;
        var status1 = corrida1.Status;
        var primeiraTotal = corrida1.Callback.PrimeiraSolucaoMs is not null
            ? montagem1 + corrida1.Callback.PrimeiraSolucaoMs.Value
            : (double?)null;
        if (corrida1.ParadaSolicitada || _opcoes.Cancelamento.IsCancellationRequested)
        {
            if (status1 is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
            {
                return FinalizarPerturbacaoCorridaUnica(
                    problema,
                    mc1,
                    corrida1,
                    montagem1,
                    busca1,
                    primeiraTotal,
                    status1,
                    cancelado: true);
            }
            var resultadoCancelado = ResultadoVazio(
                problema,
                mc1,
                StatusTexto(status1),
                montagem1,
                busca1,
                primeiraTotal,
                "cancelado",
                historico: corrida1.Callback.Historico,
                tempoParadaMs: corrida1.TempoParadaMs,
                paradaSolicitada: true);
            corrida1.Dispose();
            return resultadoCancelado;
        }
        if (status1 == CpSolverStatus.Infeasible)
        {
            var diag = new DiagnosticoIis();
            var (diagnostico, core) = diag.Diagnosticar(problema);
            var resultadoInviavel = ResultadoVazio(
                problema,
                mc1,
                StatusTexto(status1),
                montagem1,
                busca1,
                corrida1.Callback.PrimeiraSolucaoMs,
                "inviavel",
                diagnostico: diagnostico,
                historico: corrida1.Callback.Historico,
                core: core);
            corrida1.Dispose();
            return resultadoInviavel;
        }
        if (status1 is not (CpSolverStatus.Optimal or CpSolverStatus.Feasible))
        {
            var resultadoSemSolucao = ResultadoVazio(
                problema,
                mc1,
                StatusTexto(status1),
                montagem1,
                busca1,
                corrida1.Callback.PrimeiraSolucaoMs,
                "tempo_esgotado_sem_solucao",
                historico: corrida1.Callback.Historico);
            corrida1.Dispose();
            return resultadoSemSolucao;
        }

        var custo1 = (int)Math.Round((double)corrida1.Solver.Value(mc1.CustoPerturbacaoVar!));
        var teto = custo1 + _opcoes.FolgaPerturbacao;
        var hint = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var var in mc1.Booleanas)
        {
            hint[var.Name()] = (int)corrida1.Solver.Value(var);
        }
        var restante = Math.Max(1.0, limiteTotal - swGeral.Elapsed.TotalSeconds);
        _opcoes.AoIniciarEtapa?.Invoke(2);
        var swMontagem2 = Stopwatch.StartNew();
        var mc2 = new ConstrutorModelo(problema).Construir(
            estagioPerturbacao: 2,
            tetoPerturbacao: teto,
            solucaoHint: hint);
        var montagem2 = (int)swMontagem2.Elapsed.TotalMilliseconds;
        var swBusca2 = Stopwatch.StartNew();
        var corrida2 = ResolverModelo(mc2, restante);
        var busca2 = (int)swBusca2.Elapsed.TotalMilliseconds;
        var status2 = corrida2.Status;
        var montagemTotal = montagem1 + montagem2;
        var buscaTotal = busca1 + busca2;
        var cancelado = corrida2.ParadaSolicitada || _opcoes.Cancelamento.IsCancellationRequested;

        if (status2 is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
        {
            corrida1.Dispose();
            try
            {
                return FinalizarPerturbacao(
                    problema,
                    mc2,
                    corrida2,
                    montagemTotal,
                    buscaTotal,
                    primeiraTotal,
                    status2,
                    cancelado,
                    custo1,
                    teto,
                    status1,
                    status2);
            }
            finally
            {
                corrida2.Dispose();
            }
        }

        if (cancelado && status1 is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
        {
            corrida2.Dispose();
            try
            {
                return FinalizarPerturbacao(
                    problema,
                    mc1,
                    corrida1,
                    montagemTotal,
                    buscaTotal,
                    primeiraTotal,
                    status1,
                    cancelado: true,
                    custo1,
                    teto,
                    status1,
                    status2,
                    tempoParadaMs: corrida2.TempoParadaMs ?? corrida1.TempoParadaMs);
            }
            finally
            {
                corrida1.Dispose();
            }
        }

        if (status1 is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
        {
            corrida2.Dispose();
            try
            {
                return FinalizarPerturbacao(
                    problema,
                    mc1,
                    corrida1,
                    montagemTotal,
                    buscaTotal,
                    primeiraTotal,
                    status1,
                    cancelado: false,
                    custo1,
                    teto,
                    status1,
                    status2);
            }
            finally
            {
                corrida1.Dispose();
            }
        }

        var resultadoVazio = ResultadoVazio(
            problema,
            mc2,
            StatusTexto(status2),
            montagemTotal,
            buscaTotal,
            primeiraTotal,
            cancelado ? "cancelado" : "tempo_esgotado_sem_solucao",
            historico: corrida2.Callback.Historico,
            tempoParadaMs: corrida2.TempoParadaMs,
            paradaSolicitada: cancelado);
        corrida2.Dispose();
        corrida1.Dispose();
        return resultadoVazio;
    }

    private ResultadoExecucao FinalizarPerturbacaoCorridaUnica(
        ProblemaPreprocessado problema,
        ModeloConstruido mc,
        CorridaSolver corrida,
        int montagem,
        int busca,
        double? primeira,
        CpSolverStatus status,
        bool cancelado)
    {
        try
        {
            return FinalizarPerturbacao(
                problema,
                mc,
                corrida,
                montagem,
                busca,
                primeira,
                status,
                cancelado,
                0,
                0,
                status,
                status);
        }
        finally
        {
            corrida.Dispose();
        }
    }

    private ResultadoExecucao FinalizarPerturbacao(
        ProblemaPreprocessado problema,
        ModeloConstruido mcFinal,
        CorridaSolver corridaFinal,
        int tempoMontagemTotal,
        int tempoBuscaTotal,
        double? primeiraTotal,
        CpSolverStatus statusFinal,
        bool cancelado,
        int custo1,
        int teto,
        CpSolverStatus status1,
        CpSolverStatus status2,
        double? tempoParadaMs = null)
    {
        var otimo = !cancelado && statusFinal == CpSolverStatus.Optimal;
        var statusResultado = cancelado ? "cancelado" : (otimo ? "otimo" : "viavel");
        var folga = FolgaCalculada(corridaFinal.Solver, statusFinal);
        var pico = UtilitariosMotor.LerPicoMemoriaMb();
        var info = new InfoExecucao
        {
            Status = statusResultado,
            TempoMontagemMs = tempoMontagemTotal,
            TempoBuscaMs = tempoBuscaTotal,
            PicoMemoriaMb = pico,
            FolgaRelativa = folga,
            OtimoComprovado = otimo,
            VersaoMotor = UtilitariosMotor.VersaoMotor,
            ResolvidoEm = UtilitariosMotor.AgoraUtcSegundos(),
        };
        var resultado = new PosProcessador(problema, mcFinal).Processar(corridaFinal.Solver, info);
        var (nvar, nres) = Contagens(mcFinal);
        var objetivo = corridaFinal.Solver.ObjectiveValue;
        var limiteObjetivo = corridaFinal.Solver.BestObjectiveBound;
        return new ResultadoExecucao
        {
            Resultado = resultado,
            Problema = problema,
            Mc = mcFinal,
            StatusSolver = StatusTexto(statusFinal),
            TempoMontagemMs = tempoMontagemTotal,
            TempoBuscaMs = tempoBuscaTotal,
            PrimeiraSolucaoMs = primeiraTotal,
            PicoMemoriaMb = pico,
            NumVariaveis = nvar,
            NumRestricoes = nres,
            Historico = corridaFinal.Callback.Historico,
            TempoParadaMs = tempoParadaMs ?? corridaFinal.TempoParadaMs,
            ParadaSolicitada = cancelado,
            FolgaRelativa = folga,
            Detalhes = new Dictionary<string, object?>
            {
                ["custo_perturbacao_etapa1"] = custo1,
                ["teto_perturbacao"] = teto,
                ["folga_perturbacao"] = _opcoes.FolgaPerturbacao,
                ["status_etapa1"] = StatusTexto(status1),
                ["status_etapa2"] = StatusTexto(status2),
            },
            Objetivo = objetivo,
            LimiteObjetivo = limiteObjetivo,
        };
    }

    public ResultadoExecucao ExecutarOraculoDeterministico(
        ProblemaPreprocessado problema,
        double limite = 10.0,
        int trabalhadoresDica = 1,
        double folgaDica = 0.01,
        int sementeDeterministica = 42)
    {
        // O oraculo deterministico usa orcamento de trabalho do CP-SAT
        // (max_deterministic_time), imune a variacao de velocidade da CPU.
        // O limite de parede fica apenas como salvaguarda contra travamento.
        _ = trabalhadoresDica;
        var limiteDeterministico = Math.Clamp(limite, 0.1, 180.0);
        var limiteDica = Math.Min(limiteDeterministico, 5.0);
        var limiteParede = Math.Max(180.0, limiteDeterministico * 18.0);
        var swMontagem = Stopwatch.StartNew();
        var mcDica = new ConstrutorModelo(problema).Construir();
        var palpite = new Dictionary<string, int>(StringComparer.Ordinal);
        double? melhorObjetivoDica = null;
        // Portfolio deterministico sequencial: substitui a busca paralela por
        // sementes fixas com orcamento de trabalho fixo, mantendo o resultado
        // independente da velocidade da CPU.
        foreach (var sementeDica in new[] { 1, 2, 3, 5, 42 })
        {
            using var solverDica = new CpSolver();
            solverDica.StringParameters = string.Create(
                CultureInfo.InvariantCulture,
                $"num_search_workers:1 max_deterministic_time:{limiteDica:0.###} max_time_in_seconds:{limiteParede:0.###} relative_gap_limit:{folgaDica:0.######} cp_model_presolve:true linearization_level:2 random_seed:{sementeDica} log_search_progress:false");
            var statusDica = solverDica.Solve(mcDica.ModeloCp);
            if (statusDica is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
            {
                var objetivoDica = solverDica.ObjectiveValue;
                if (melhorObjetivoDica is null || objetivoDica < melhorObjetivoDica)
                {
                    melhorObjetivoDica = objetivoDica;
                    palpite.Clear();
                    foreach (var var in mcDica.Booleanas)
                    {
                        palpite[var.Name()] = (int)solverDica.Value(var);
                    }
                }
            }
            if (statusDica == CpSolverStatus.Optimal) break;
        }
        if (melhorObjetivoDica is null)
        {
            // Modelos em que o orcamento curto nao encontra solucao recebem uma
            // segunda chance deterministica com semente fixa e mais trabalho.
            using var solverDicaLonga = new CpSolver();
            solverDicaLonga.StringParameters = string.Create(
                CultureInfo.InvariantCulture,
                $"num_search_workers:1 max_deterministic_time:{limiteDeterministico:0.###} max_time_in_seconds:{limiteParede:0.###} relative_gap_limit:{folgaDica:0.######} cp_model_presolve:true linearization_level:2 random_seed:5 log_search_progress:false");
            var statusDicaLonga = solverDicaLonga.Solve(mcDica.ModeloCp);
            if (statusDicaLonga is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
            {
                melhorObjetivoDica = solverDicaLonga.ObjectiveValue;
                foreach (var var in mcDica.Booleanas)
                {
                    palpite[var.Name()] = (int)solverDicaLonga.Value(var);
                }
            }
        }
        {
            var mc = new ConstrutorModelo(problema).Construir(solucaoHint: palpite);
            var (nvar, nres) = Contagens(mc);
            var solver = new CpSolver();
            solver.StringParameters = string.Create(
                CultureInfo.InvariantCulture,
                $"num_search_workers:1 max_deterministic_time:{limiteDeterministico:0.###} max_time_in_seconds:{limiteParede:0.###} relative_gap_limit:0.0 cp_model_presolve:true linearization_level:2 random_seed:{sementeDeterministica} log_search_progress:false");
            var swBusca = Stopwatch.StartNew();
            var status = solver.Solve(mc.ModeloCp);
            var tempoBuscaMs = (int)swBusca.Elapsed.TotalMilliseconds;
            var tempoMontagemMs = Math.Max(0, (int)swMontagem.Elapsed.TotalMilliseconds - tempoBuscaMs);
            var otimo = status == CpSolverStatus.Optimal;
            var statusResultado = status switch
            {
                CpSolverStatus.Optimal => "otimo",
                CpSolverStatus.Feasible => "viavel",
                CpSolverStatus.Infeasible => "inviavel",
                _ => "tempo_esgotado_sem_solucao",
            };
            try
            {
                if (status is CpSolverStatus.Optimal or CpSolverStatus.Feasible)
                {
                    var folga = status == CpSolverStatus.Optimal ? 0.0 : FolgaCalculada(solver, status);
                    var info = new InfoExecucao
                    {
                        Status = statusResultado,
                        TempoMontagemMs = tempoMontagemMs,
                        TempoBuscaMs = tempoBuscaMs,
                        PicoMemoriaMb = UtilitariosMotor.LerPicoMemoriaMb(),
                        FolgaRelativa = folga,
                        OtimoComprovado = otimo,
                        VersaoMotor = UtilitariosMotor.VersaoMotor,
                        ResolvidoEm = UtilitariosMotor.AgoraUtcSegundos(),
                    };
                    var resultado = new PosProcessador(problema, mc).Processar(solver, info);
                    var objetivo = solver.ObjectiveValue;
                    var limiteObjetivo = solver.BestObjectiveBound;
                    return new ResultadoExecucao
                    {
                        Resultado = resultado,
                        Problema = problema,
                        Mc = mc,
                        StatusSolver = StatusTexto(status),
                        TempoMontagemMs = tempoMontagemMs,
                        TempoBuscaMs = tempoBuscaMs,
                        PrimeiraSolucaoMs = null,
                        PicoMemoriaMb = info.PicoMemoriaMb!.Value,
                        NumVariaveis = nvar,
                        NumRestricoes = nres,
                        FolgaRelativa = folga,
                        Objetivo = objetivo,
                        LimiteObjetivo = limiteObjetivo,
                    };
                }
                return ResultadoVazio(
                    problema,
                    mc,
                    StatusTexto(status),
                    tempoMontagemMs,
                    tempoBuscaMs,
                    null,
                    statusResultado);
            }
            finally
            {
                solver.Dispose();
            }
        }
    }
}
