using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;
using ContratosCompartilhados;
using MotorOtimizacao;

namespace MotorCli;

internal sealed class ErroCli : Exception
{
    public ErroCli(string codigo, int? problemas = null)
        : base(codigo)
    {
        Codigo = codigo;
        Problemas = problemas;
    }

    public string Codigo { get; }
    public int? Problemas { get; }
}

internal static class Program
{
    private static readonly object TravaSaida = new();
    private static readonly JsonSerializerOptions OpcoesEventos = ContratoJson.Opcoes;

    private sealed class OpcoesCli
    {
        public string? Entrada { get; set; }
        public bool ProjetoGrade { get; set; }
        public string? Cenario { get; set; }
        public string? Saida { get; set; }
        public string? SaidaProjeto { get; set; }
        public double? Limite { get; set; }
        public int? Threads { get; set; }
        public double? FolgaRelativa { get; set; }
        public int? Semente { get; set; }
        public int FolgaPerturbacao { get; set; }
        public bool Deterministico { get; set; }
        public bool PararNaPrimeira { get; set; }
        public double? PararApos { get; set; }
        public string? ArquivoParada { get; set; }
        public bool ResultadoNoEvento { get; set; }
        public bool OraculoDeterministico { get; set; }
    }

    private static int _codigoSaida = 0;

    private static int Main(string[] args)
    {
        try
        {
            var opcoes = InterpretarArgumentos(args);
            Executar(opcoes);
            return _codigoSaida;
        }
        catch (ErroCli ex)
        {
            EmitirErro(ex.Codigo, ex.Problemas);
            return 2;
        }
        catch (ErroContrato ex)
        {
            EmitirErro("erro_contrato_" + ex.Codigo, ex.Problemas.Count);
            return 2;
        }
        catch (ErroPreProcessamento ex)
        {
            EmitirErro("erro_preprocessamento", ex.Erros.Count);
            return 2;
        }
        catch (JsonException)
        {
            EmitirErro("json_invalido", null);
            return 2;
        }
        catch (Exception ex)
        {
            EmitirErro("erro_execucao_" + ex.GetType().Name, null);
            return 3;
        }
    }

    private static OpcoesCli InterpretarArgumentos(string[] args)
    {
        var opcoes = new OpcoesCli();
        for (var i = 0; i < args.Length; i++)
        {
            var arg = args[i];
            string Proximo()
            {
                if (i + 1 >= args.Length) throw new ErroCli("argumento_incompleto");
                return args[++i];
            }
            switch (arg)
            {
                case "--entrada":
                    opcoes.Entrada = Proximo();
                    break;
                case "--projeto-grade":
                    opcoes.ProjetoGrade = true;
                    break;
                case "--cenario":
                    opcoes.Cenario = Proximo();
                    break;
                case "--saida":
                    opcoes.Saida = Proximo();
                    break;
                case "--saida-projeto":
                    opcoes.SaidaProjeto = Proximo();
                    break;
                case "--limite":
                    opcoes.Limite = ParseDouble(Proximo(), "--limite");
                    break;
                case "--threads":
                    opcoes.Threads = ParseInt(Proximo(), "--threads");
                    break;
                case "--folga-relativa":
                    opcoes.FolgaRelativa = ParseDouble(Proximo(), "--folga-relativa");
                    break;
                case "--semente":
                    opcoes.Semente = ParseInt(Proximo(), "--semente");
                    break;
                case "--folga-perturbacao":
                    opcoes.FolgaPerturbacao = ParseInt(Proximo(), "--folga-perturbacao");
                    break;
                case "--deterministico":
                    opcoes.Deterministico = true;
                    break;
                case "--parar-na-primeira":
                    opcoes.PararNaPrimeira = true;
                    break;
                case "--parar-apos":
                    opcoes.PararApos = ParseDouble(Proximo(), "--parar-apos");
                    break;
                case "--arquivo-parada":
                    opcoes.ArquivoParada = Proximo();
                    break;
                case "--resultado-no-evento":
                    opcoes.ResultadoNoEvento = true;
                    break;
                case "--oraculo-deterministico":
                    opcoes.OraculoDeterministico = true;
                    break;
                default:
                    throw new ErroCli("argumento_desconhecido");
            }
        }
        if (opcoes.ProjetoGrade && string.IsNullOrEmpty(opcoes.Cenario))
        {
            throw new ErroCli("cenario_obrigatorio");
        }
        if (!string.IsNullOrEmpty(opcoes.SaidaProjeto) && !opcoes.ProjetoGrade)
        {
            throw new ErroCli("saida_projeto_exige_projeto_grade");
        }
        if (string.IsNullOrEmpty(opcoes.Saida) && !opcoes.ResultadoNoEvento)
        {
            throw new ErroCli("saida_obrigatoria");
        }
        return opcoes;
    }

    private static int ParseInt(string valor, string opcao)
    {
        if (!int.TryParse(valor, NumberStyles.Integer, CultureInfo.InvariantCulture, out var numero))
            throw new ErroCli("valor_invalido_" + opcao.TrimStart('-'));
        return numero;
    }

    private static double ParseDouble(string valor, string opcao)
    {
        if (!double.TryParse(valor, NumberStyles.Float, CultureInfo.InvariantCulture, out var numero)
            || double.IsNaN(numero) || double.IsInfinity(numero))
            throw new ErroCli("valor_invalido_" + opcao.TrimStart('-'));
        return numero;
    }

    private static void Executar(OpcoesCli opcoes)
    {
        using var cts = new CancellationTokenSource();
        using var registroTerm = PosixSignalRegistration.Create(PosixSignal.SIGTERM, ctx =>
        {
            ctx.Cancel = true;
            cts.Cancel();
        });
        using var registroInt = PosixSignalRegistration.Create(PosixSignal.SIGINT, ctx =>
        {
            ctx.Cancel = true;
            cts.Cancel();
        });
        Timer? temporizador = null;
        if (!string.IsNullOrEmpty(opcoes.ArquivoParada))
        {
            var caminho = opcoes.ArquivoParada;
            void VerificarParada(object? _)
            {
                try
                {
                    if (File.Exists(caminho))
                    {
                        cts.Cancel();
                        temporizador?.Dispose();
                    }
                }
                catch (ObjectDisposedException)
                {
                }
                catch (IOException)
                {
                }
            }
            if (File.Exists(caminho))
            {
                cts.Cancel();
            }
            else
            {
                temporizador = new Timer(VerificarParada, null, 25, 25);
            }
        }

        try
        {
            var json = string.IsNullOrEmpty(opcoes.Entrada)
                ? Console.In.ReadToEnd()
                : File.ReadAllText(opcoes.Entrada);
            var opcoesExecucao = new OpcoesExecucao
            {
                Deterministico = opcoes.Deterministico,
                NumWorkers = opcoes.Threads,
                Semente = opcoes.Semente,
                LimiteTempoOverride = opcoes.Limite,
                FolgaRelativaOverride = opcoes.FolgaRelativa,
                FolgaPerturbacao = opcoes.FolgaPerturbacao,
                Silencioso = true,
                PararNaPrimeira = opcoes.PararNaPrimeira,
                PararAposSegundos = opcoes.PararApos,
                Cancelamento = cts.Token,
                AoProgresso = EmitirProgresso,
            };
            EmitirIniciado(opcoesExecucao);

            ResultadoExecucao execucao;
            ProjetoGrade? projeto = null;
            if (opcoes.ProjetoGrade)
            {
                projeto = ContratoJson.Ler<ProjetoGrade>(json);
                var errosProjeto = ValidadorContrato.Validar(projeto);
                if (errosProjeto.Count > 0)
                {
                    throw new ErroContrato("validacao", "ProjetoGrade inválido.", errosProjeto);
                }
                var problema = new PreProcessador().PrepararProjeto(projeto, opcoes.Cenario!);
                if (opcoes.OraculoDeterministico)
                {
                    var motorOraculo = new ExecucaoMotor(opcoesExecucao);
                    execucao = motorOraculo.ExecutarOraculoDeterministico(
                        problema,
                        limite: opcoes.Limite ?? Math.Max(1.0, Math.Min(180.0, problema.Requisicao.OpcoesOtimizador.LimiteTempoSegundos)),
                        trabalhadoresDica: opcoes.Threads ?? 4,
                        folgaDica: opcoes.FolgaRelativa ?? 0.01,
                        sementeDeterministica: opcoes.Semente ?? 42);
                }
                else
                {
                    execucao = new ExecucaoMotor(opcoesExecucao).ExecutarProjeto(projeto, opcoes.Cenario!);
                }
            }
            else
            {
                var requisicao = ContratoJson.Ler<RequisicaoOtimizacao>(json);
                var problema = new PreProcessador().Preparar(requisicao, validar: true);
                if (opcoes.OraculoDeterministico)
                {
                    var motorOraculo = new ExecucaoMotor(opcoesExecucao);
                    execucao = motorOraculo.ExecutarOraculoDeterministico(
                        problema,
                        limite: opcoes.Limite ?? Math.Max(1.0, Math.Min(180.0, requisicao.OpcoesOtimizador.LimiteTempoSegundos)),
                        trabalhadoresDica: opcoes.Threads ?? 4,
                        folgaDica: opcoes.FolgaRelativa ?? 0.01,
                        sementeDeterministica: opcoes.Semente ?? 42);
                }
                else
                {
                    execucao = new ExecucaoMotor(opcoesExecucao).ExecutarRequisicao(requisicao);
                }
            }

            if (!string.IsNullOrEmpty(opcoes.Saida))
            {
                var diretorio = Path.GetDirectoryName(Path.GetFullPath(opcoes.Saida));
                if (!string.IsNullOrEmpty(diretorio)) Directory.CreateDirectory(diretorio);
                File.WriteAllText(opcoes.Saida, ContratoJson.Serializar(execucao.Resultado) + "\n");
            }
            if (!string.IsNullOrEmpty(opcoes.SaidaProjeto) && projeto is not null)
            {
                var cenarioId = opcoes.Cenario!;
                var cenariosAtualizados = projeto.Cenarios
                    .Select(c => c.Id == cenarioId ? c with { Resultado = execucao.Resultado } : c)
                    .ToList();
                var projetoAtualizado = projeto with { Cenarios = cenariosAtualizados };
                var errosSaida = ValidadorContrato.Validar(projetoAtualizado);
                if (errosSaida.Count > 0)
                {
                    throw new ErroCli("saida_projeto_invalida", errosSaida.Count);
                }
                var diretorio = Path.GetDirectoryName(Path.GetFullPath(opcoes.SaidaProjeto));
                if (!string.IsNullOrEmpty(diretorio)) Directory.CreateDirectory(diretorio);
                File.WriteAllText(opcoes.SaidaProjeto, ContratoJson.Serializar(projetoAtualizado) + "\n");
            }
            EmitirConcluido(execucao, opcoes);
        }
        finally
        {
            temporizador?.Dispose();
        }
    }

    private static void Emitir(object evento)
    {
        lock (TravaSaida)
        {
            try
            {
                Console.Out.WriteLine(JsonSerializer.Serialize(evento, OpcoesEventos));
                Console.Out.Flush();
            }
            catch (IOException)
            {
            }
        }
    }

    private static void EmitirErro(string codigo, int? problemas)
    {
        Emitir(new { evento = "erro", codigo, problemas });
        try
        {
            Console.Error.WriteLine("MotorCli: " + codigo);
            Console.Error.Flush();
        }
        catch (IOException)
        {
        }
    }

    private static void EmitirIniciado(OpcoesExecucao opcoes)
    {
        Emitir(new
        {
            evento = "iniciado",
            versaoMotor = UtilitariosMotor.VersaoMotor,
            deterministico = opcoes.Deterministico,
            threads = opcoes.NumWorkers ?? (opcoes.Deterministico ? 1 : 4),
            limiteTempoSegundos = opcoes.LimiteTempoOverride,
            folgaRelativa = opcoes.FolgaRelativaOverride,
            folgaPerturbacao = opcoes.FolgaPerturbacao,
            semente = opcoes.Semente,
        });
    }

    private static void EmitirProgresso(EventoProgresso progresso)
    {
        Emitir(new
        {
            evento = "progresso",
            tempoMs = progresso.TempoMs,
            numeroSolucao = progresso.NumeroSolucao,
            objetivo = progresso.Objetivo,
            melhorLimite = progresso.MelhorLimite,
            folgaRelativa = progresso.FolgaRelativa,
            janelasTotais = progresso.JanelasTotais,
            estagioPerturbacao = progresso.EstagioPerturbacao,
        });
    }

    private static string StatusTexto(StatusResultado status) => status switch
    {
        StatusResultado.Otimo => "otimo",
        StatusResultado.Viavel => "viavel",
        StatusResultado.Inviavel => "inviavel",
        StatusResultado.TempoEsgotadoSemSolucao => "tempo_esgotado_sem_solucao",
        StatusResultado.Cancelado => "cancelado",
        _ => "desconhecido",
    };

    private static void EmitirConcluido(ResultadoExecucao execucao, OpcoesCli opcoes)
    {
        var resultado = execucao.Resultado;
        var itemJanelas = resultado.Auditoria.FirstOrDefault(i => i.IdRegra == "janelasProfessores");
        int? janelas = itemJanelas?.Violacoes;
        var iis = resultado.DiagnosticoInviabilidade;
        var diferenca = resultado.DiferencaPerturbacao;
        Emitir(new
        {
            evento = "concluido",
            status = StatusTexto(resultado.Status),
            statusSolver = execucao.StatusSolver,
            tempoMontagemMs = execucao.TempoMontagemMs,
            tempoBuscaMs = execucao.TempoBuscaMs,
            tempoTotalMs = execucao.TempoMontagemMs + execucao.TempoBuscaMs,
            primeiraSolucaoMs = execucao.PrimeiraSolucaoMs,
            picoMemoriaMb = execucao.PicoMemoriaMb,
            variaveis = execucao.NumVariaveis,
            restricoes = execucao.NumRestricoes,
            numeroSolucoes = execucao.Historico.Count,
            objetivo = execucao.Objetivo ?? resultado.Metricas.CustoTotal,
            limiteObjetivo = execucao.LimiteObjetivo,
            custoTotal = resultado.Metricas.CustoTotal,
            penalidadeObrigatoria = resultado.Metricas.PenalidadeObrigatoria,
            penalidadePreferencial = resultado.Metricas.PenalidadePreferencial,
            folgaRelativa = resultado.Metricas.FolgaRelativa,
            otimoComprovado = resultado.Metricas.OtimoComprovado,
            auditoriaItens = resultado.Auditoria.Count,
            janelasTotais = janelas,
            tempoParadaMs = execucao.TempoParadaMs,
            paradaSolicitada = execucao.ParadaSolicitada,
            iisTempoMs = iis?.TempoCalculoMs,
            iisMinimalidadeVerificada = iis?.MinimalidadeVerificada,
            iisRegras = iis?.RegrasConflitantes.Select(r => r.IdRegra).ToList(),
            percentualPreservado = diferenca?.PercentualPreservado,
            totaisPreservados = diferenca?.TotaisPreservados,
            totaisAlterados = diferenca?.TotaisAlterados,
            resultadoNoEvento = opcoes.ResultadoNoEvento ? resultado : null,
            resultadoEmArquivo = !string.IsNullOrEmpty(opcoes.Saida),
            projetoEmArquivo = !string.IsNullOrEmpty(opcoes.SaidaProjeto),
        });
    }
}
