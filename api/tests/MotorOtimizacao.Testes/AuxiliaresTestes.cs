using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using ContratosCompartilhados;
using MotorOtimizacao;

namespace MotorOtimizacao.Testes;

internal static class AuxiliaresTestes
{
    public static readonly IReadOnlyDictionary<string, string> CenarioPorArquivo =
        new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["01_escola_pequena_referencia.grade.json"] = "cenario_01_referencia",
            ["02_escola_media_multiturno.grade.json"] = "cenario_02_multiturno",
            ["03_tempo_integral_tecnico.grade.json"] = "cenario_03_integral",
            ["04_turnos_duracoes_diferentes.grade.json"] = "cenario_04_turnos",
            ["05_escola_grande_estresse_vps.grade.json"] = "cenario_05_estresse",
            ["06_inviavel_iis_combinatorio.grade.json"] = "cenario_06_iis",
            ["07_perturbacao_minima_meio_semestre.grade.json"] = "cenario_07_perturbacao_abril",
            ["08_catalogo_completo_regras.grade.json"] = "cenario_08_catalogo",
        };

    public static string RaizRepositorio()
    {
        var diretorio = new DirectoryInfo(AppContext.BaseDirectory);
        while (diretorio is not null)
        {
            if (File.Exists(Path.Combine(diretorio.FullName, "benchmarks", "cenarios",
                    "01_escola_pequena_referencia.grade.json")))
            {
                return diretorio.FullName;
            }
            diretorio = diretorio.Parent;
        }
        throw new InvalidOperationException("Raiz do repositório não encontrada.");
    }

    public static string CaminhoCenario(string arquivo) =>
        Path.Combine(RaizRepositorio(), "benchmarks", "cenarios", arquivo);

    public static ProjetoGrade LerProjeto(string arquivo) =>
        ContratoJson.Ler<ProjetoGrade>(File.ReadAllText(CaminhoCenario(arquivo)));

    public static ResultadoOtimizacao LerResultado(string caminho) =>
        ContratoJson.Ler<ResultadoOtimizacao>(File.ReadAllText(caminho));

    public static string CenarioId(string arquivo) =>
        CenarioPorArquivo.TryGetValue(arquivo, out var id)
            ? id
            : throw new KeyNotFoundException(arquivo);

    public static string CaminhoMotorCliDll()
    {
        var raiz = RaizRepositorio();
        var diretorioBin = new DirectoryInfo(AppContext.BaseDirectory);
        var configuracao = "Release";
        while (diretorioBin is not null)
        {
            if (diretorioBin.Name is "Release" or "Debug")
            {
                configuracao = diretorioBin.Name;
                break;
            }
            diretorioBin = diretorioBin.Parent;
        }
        var release = Path.Combine(raiz, "api", "src", "MotorCli", "bin", configuracao, "net10.0", "MotorCli.dll");
        if (File.Exists(release)) return release;
        var debug = Path.Combine(raiz, "api", "src", "MotorCli", "bin", "Debug", "net10.0", "MotorCli.dll");
        if (File.Exists(debug)) return debug;
        throw new FileNotFoundException("MotorCli.dll não encontrado.", release);
    }

    public sealed record SaidaCli(
        int CodigoSaida,
        string Stdout,
        string Stderr,
        IReadOnlyList<JsonElement> Eventos);

    public static async Task<SaidaCli> ExecutarCliAsync(
        IEnumerable<string> argumentos,
        string? entradaStdin = null,
        int timeoutSegundos = 180,
        CancellationToken tokenExterno = default)
    {
        var info = new ProcessStartInfo
        {
            FileName = "dotnet",
            WorkingDirectory = RaizRepositorio(),
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        info.ArgumentList.Add(CaminhoMotorCliDll());
        foreach (var arg in argumentos) info.ArgumentList.Add(arg);
        using var processo = Process.Start(info) ?? throw new InvalidOperationException("Falha ao iniciar MotorCli.");
        try
        {
            if (entradaStdin is not null)
            {
                await processo.StandardInput.WriteAsync(entradaStdin);
            }
            processo.StandardInput.Close();
            var stdoutTask = processo.StandardOutput.ReadToEndAsync(tokenExterno);
            var stderrTask = processo.StandardError.ReadToEndAsync(tokenExterno);
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(tokenExterno);
            cts.CancelAfter(TimeSpan.FromSeconds(timeoutSegundos));
            await processo.WaitForExitAsync(cts.Token);
            var stdout = await stdoutTask;
            var stderr = await stderrTask;
            var eventos = new List<JsonElement>();
            foreach (var linha in stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                using var doc = JsonDocument.Parse(linha);
                eventos.Add(doc.RootElement.Clone());
            }
            return new SaidaCli(processo.ExitCode, stdout, stderr, eventos);
        }
        finally
        {
            if (!processo.HasExited)
            {
                try
                {
                    processo.Kill(entireProcessTree: true);
                }
                catch (InvalidOperationException)
                {
                }
            }
        }
    }

    public static string FormatarDecimal(double valor) =>
        valor.ToString("0.######", CultureInfo.InvariantCulture);

    public static RequisicaoOtimizacao CriarRequisicaoMinima(bool tresTempos = false)
    {
        var horarios = tresTempos ? new[] { 420, 470, 520 } : new[] { 420, 470 };
        var temposManha = horarios
            .Select((inicio, indice) => new TempoTurno
            {
                Indice = indice,
                Rotulo = $"{indice + 1}º tempo",
                InicioMinutos = inicio,
                FimMinutos = inicio + 50,
                IntervaloAposMinutos = 0,
            })
            .ToList();
        var temposNoite = Enumerable.Range(0, 2)
            .Select(indice => new TempoTurno
            {
                Indice = indice,
                Rotulo = $"{indice + 1}º tempo",
                InicioMinutos = 1140 + indice * 45,
                FimMinutos = 1185 + indice * 45,
                IntervaloAposMinutos = 0,
            })
            .ToList();
        EventoMatriz Evento(string id, string disciplina, string turma, string professor) => new()
        {
            Id = id,
            IdDisciplina = disciplina,
            IdTurmas = [turma],
            IdProfessores = [professor],
            AulasSemanais = 1,
            PadraoBlocos = [1],
            ModoGeminacao = ModoGeminacao.Livre,
            PermiteDividirNoIntervalo = true,
            MaximoAulasPorDia = 1,
            RequisitoSala = new RequisitoSala { Modo = ModoRequisitoSala.Qualquer },
        };
        var eventos = new List<EventoMatriz>
        {
            Evento("ev_a", "disc_a", "turma_manha", "prof_1"),
        };
        if (tresTempos)
        {
            eventos.Add(Evento("ev_b", "disc_b", "turma_manha", "prof_1"));
        }
        eventos.Add(Evento("ev_c", "disc_c", "turma_noite", "prof_1"));
        var globais = new RestricoesGlobais
        {
            JanelasProfessores = new DiretrizJanelasProfessores
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            CompactacaoDiasProfessores = new DiretrizCompactacaoDias
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            EvitarMesmaDisciplinaDiasConsecutivos = new DiretrizEvitarDisciplinaConsecutiva
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            PriorizarCargaCognitivaAltaInicio = new DiretrizCargaCognitiva
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
                IndiceMaximoTempo = 1,
            },
            ProibirAulaIsoladaProfessor = new DiretrizProibirAulaIsolada
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
            RespeitarPreferenciasProfessores = new DiretrizPreferenciasProfessores
            {
                Ativa = false,
                Rigor = Rigor.Preferencial,
                Peso = 0,
            },
        };
        return new RequisicaoOtimizacao
        {
            VersaoEsquema = 1,
            Calendario = new Calendario
            {
                DiasLetivos = [1],
                Turnos =
                [
                    new Turno { Id = "manha", Nome = "Manhã", Tempos = temposManha },
                    new Turno { Id = "noite", Nome = "Noite", Tempos = temposNoite },
                ],
            },
            Entidades = new Entidades
            {
                Unidades =
                [
                    new Unidade
                    {
                        Id = "unidade_a",
                        Nome = "Unidade A",
                        DeslocamentosMinutos = new Dictionary<string, int>(),
                    },
                ],
                Disciplinas =
                [
                    new Disciplina
                    {
                        Id = "disc_a",
                        Sigla = "A",
                        Nome = "Disciplina A",
                        CorHex = "#112233",
                        CargaCognitiva = CargaCognitiva.Baixa,
                    },
                    new Disciplina
                    {
                        Id = "disc_b",
                        Sigla = "B",
                        Nome = "Disciplina B",
                        CorHex = "#223344",
                        CargaCognitiva = CargaCognitiva.Media,
                    },
                    new Disciplina
                    {
                        Id = "disc_c",
                        Sigla = "C",
                        Nome = "Disciplina C",
                        CorHex = "#334455",
                        CargaCognitiva = CargaCognitiva.Baixa,
                    },
                ],
                GruposRecursos = [],
                Salas =
                [
                    new Sala
                    {
                        Id = "sala_1",
                        Nome = "Sala 1",
                        IdUnidade = "unidade_a",
                        Capacidade = 30,
                        Tipo = TipoSala.Regular,
                        DisciplinasExclusivas = [],
                    },
                ],
                Turmas =
                [
                    new Turma
                    {
                        Id = "turma_manha",
                        Nome = "Turma Manhã",
                        Serie = "6º ano",
                        Segmento = SegmentoEnsino.Fundamental2,
                        IdTurno = "manha",
                        IdUnidade = "unidade_a",
                        QuantidadeAlunos = 20,
                    },
                    new Turma
                    {
                        Id = "turma_noite",
                        Nome = "Turma Noite",
                        Serie = "1ª série",
                        Segmento = SegmentoEnsino.Medio,
                        IdTurno = "noite",
                        IdUnidade = "unidade_a",
                        QuantidadeAlunos = 20,
                    },
                ],
                Professores =
                [
                    new Professor
                    {
                        Id = "prof_1",
                        Nome = "Professor 1",
                        DisciplinasHabilitadas = ["disc_a", "disc_b", "disc_c"],
                        CargaSemanalMinima = 0,
                        CargaSemanalMaxima = 30,
                        MaximoAulasDiarias = 8,
                        MaximoAulasConsecutivas = 8,
                        MaximoDiasTrabalho = 7,
                        Disponibilidade = [],
                    },
                ],
            },
            MatrizCurricular = eventos,
            Restricoes = new Restricoes
            {
                Globais = globais,
                RegrasPersonalizadas = [],
            },
            OpcoesOtimizador = new OpcoesOtimizador
            {
                LimiteTempoSegundos = 10,
                LimiteFolgaRelativa = 0.01,
                Modo = ModoOtimizador.DoZero,
            },
            Travas = [],
            Perturbacao = new ConfiguracaoPerturbacao
            {
                Ativa = false,
                Pesos = new PesosPerturbacao
                {
                    NovoDiaProfessor = 1000,
                    MudancaDiaTurma = 100,
                    TrocaHorarioMesmoDia = 10,
                },
            },
        };
    }
}
