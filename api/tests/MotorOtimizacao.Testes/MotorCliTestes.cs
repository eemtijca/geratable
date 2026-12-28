using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using AuditoriaIndependente;
using ContratosCompartilhados;
using MotorOtimizacao;

namespace MotorOtimizacao.Testes;

public sealed class MotorCliTestes
{
    private static string CriarDiretorioTemporario()
    {
        var dir = Path.Combine(Path.GetTempPath(), "geratable-motor-cli-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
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

    [Fact]
    public async Task CliEmiteNdjsonZeroPiiGravaResultadoEProjetoAuditavel()
    {
        var dir = CriarDiretorioTemporario();
        try
        {
            var arquivoCenario = "01_escola_pequena_referencia.grade.json";
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var saidaResultado = Path.Combine(dir, "resultado.json");
            var saidaProjeto = Path.Combine(dir, "projeto.grade.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivoCenario),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--limite", "20",
                "--saida", saidaResultado,
                "--saida-projeto", saidaProjeto,
            ], timeoutSegundos: 60);
            Assert.Equal(0, saida.CodigoSaida);
            Assert.Equal(string.Empty, saida.Stderr);
            Assert.NotEmpty(saida.Eventos);
            Assert.Equal("iniciado", saida.Eventos[0].GetProperty("evento").GetString());
            var ultimo = saida.Eventos[^1];
            Assert.Equal("concluido", ultimo.GetProperty("evento").GetString());
            Assert.Contains(saida.Eventos, e => e.GetProperty("evento").GetString() == "progresso");
            Assert.Equal("otimo", ultimo.GetProperty("status").GetString());
            Assert.True(File.Exists(saidaResultado));
            Assert.True(File.Exists(saidaProjeto));

            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.Equal(StatusResultado.Otimo, resultado.Status);
            Assert.Equal(0, resultado.Metricas.CustoTotal);
            Assert.Equal(2_526, ultimo.GetProperty("variaveis").GetInt32());
            Assert.Equal(4_390, ultimo.GetProperty("restricoes").GetInt32());
            Assert.False(string.IsNullOrWhiteSpace(resultado.VersaoMotor));
            Assert.Equal(200, resultado.Alocacoes.Count);

            var requisicao = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
            Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
            Assert.Equal(resultado.Metricas.CustoTotal, relatorio.CustoTotal);
            Assert.Equal(resultado.Auditoria.Count, relatorio.ItensAuditoria.Count);

            var projetoGravado = ContratoJson.Ler<ProjetoGrade>(File.ReadAllText(saidaProjeto));
            Assert.Empty(ValidadorContrato.Validar(projetoGravado));

            var textoTelemetria = saida.Stdout + "\n" + saida.Stderr;
            Assert.DoesNotContain(projeto.Projeto.NomeEscola, textoTelemetria, StringComparison.Ordinal);
            foreach (var professor in projeto.Entidades.Professores)
            {
                Assert.DoesNotContain(professor.Nome, textoTelemetria, StringComparison.Ordinal);
            }
            foreach (var turma in projeto.Entidades.Turmas)
            {
                Assert.DoesNotContain(turma.Nome, textoTelemetria, StringComparison.Ordinal);
            }
            foreach (var disciplina in projeto.Entidades.Disciplinas)
            {
                Assert.DoesNotContain(disciplina.Nome, textoTelemetria, StringComparison.Ordinal);
            }
            Assert.DoesNotContain("nomeEscola", textoTelemetria, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public async Task CliAceitaRequisicaoOtimizacaoViaStdin()
    {
        var dir = CriarDiretorioTemporario();
        try
        {
            var arquivoCenario = "01_escola_pequena_referencia.grade.json";
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var requisicao = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var json = ContratoJson.Serializar(requisicao);
            var saidaResultado = Path.Combine(dir, "resultado_stdin.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--limite", "20",
                "--saida", saidaResultado,
            ], entradaStdin: json, timeoutSegundos: 60);
            Assert.Equal(0, saida.CodigoSaida);
            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.Equal(StatusResultado.Otimo, resultado.Status);
            var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
            Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public async Task CliRegressaoInviabilidadeIisCenario06()
    {
        var dir = CriarDiretorioTemporario();
        try
        {
            var arquivoCenario = "06_inviavel_iis_combinatorio.grade.json";
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var saidaResultado = Path.Combine(dir, "resultado_06.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivoCenario),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--limite", "15",
                "--saida", saidaResultado,
            ], timeoutSegundos: 60);
            Assert.Equal(0, saida.CodigoSaida);
            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.Equal(StatusResultado.Inviavel, resultado.Status);
            Assert.Empty(resultado.Alocacoes);
            Assert.Empty(resultado.Auditoria);
            Assert.NotNull(resultado.DiagnosticoInviabilidade);
            var diag = resultado.DiagnosticoInviabilidade!;
            Assert.True(diag.MinimalidadeVerificada);
            Assert.Equal(
                ["iis_restricao_lab_1", "iis_restricao_lab_2", "iis_restricao_lab_3"],
                diag.RegrasConflitantes.Select(r => r.IdRegra).ToArray());
            Assert.Contains("capacidade_sala_lab_unico", diag.Resumo, StringComparison.Ordinal);
            Assert.True(diag.TempoCalculoMs <= 15_000);
            var ultimo = saida.Eventos[^1];
            Assert.Equal("inviavel", ultimo.GetProperty("status").GetString());
            Assert.Equal(3_130, ultimo.GetProperty("variaveis").GetInt32());
            Assert.Equal(2_511, ultimo.GetProperty("restricoes").GetInt32());
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var req = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var rel = AuditorIndependente.Auditar(req, resultado);
            Assert.True(rel.Valido, string.Join("; ", rel.Erros));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public async Task CliRegressaoCatalogoCompletoCenario08ComAuditoriaZerada()
    {
        var dir = CriarDiretorioTemporario();
        try
        {
            var arquivoCenario = "08_catalogo_completo_regras.grade.json";
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var saidaResultado = Path.Combine(dir, "resultado_08.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivoCenario),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--limite", "10",
                "--saida", saidaResultado,
            ], timeoutSegundos: 60);
            Assert.Equal(0, saida.CodigoSaida);
            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.True(resultado.Status is StatusResultado.Otimo or StatusResultado.Viavel);
            Assert.True(resultado.Metricas.CustoTotal >= 0);
            var ultimo = saida.Eventos[^1];
            Assert.Equal(3_064, ultimo.GetProperty("variaveis").GetInt32());
            Assert.Equal(6_919, ultimo.GetProperty("restricoes").GetInt32());
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var req = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var rel = AuditorIndependente.Auditar(req, resultado);
            Assert.True(rel.Valido, string.Join("; ", rel.Erros));
            Assert.Equal(resultado.Metricas.CustoTotal, rel.CustoTotal);
            Assert.Equal(resultado.Metricas.PenalidadeObrigatoria, rel.PenalidadeObrigatoria);
            Assert.Equal(resultado.Metricas.PenalidadePreferencial, rel.PenalidadePreferencial);
            Assert.Equal(resultado.Auditoria.Count, rel.ItensAuditoria.Count);
            Assert.Contains(rel.Contagens.Keys, k => k.StartsWith("regra:regra_08_", StringComparison.Ordinal));
            Assert.Equal(16, rel.Contagens.Keys.Count(k => k.StartsWith("regra:regra_08_", StringComparison.Ordinal)));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public async Task ParidadeDeterministicaCenario01()
    {
        var dir = CriarDiretorioTemporario();
        try
        {
            var arquivoCenario = "01_escola_pequena_referencia.grade.json";
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var saidaResultado = Path.Combine(dir, "resultado_01_det.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivoCenario),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--oraculo-deterministico",
                "--limite", "20",
                "--saida", saidaResultado,
            ], timeoutSegundos: 240);
            Assert.Equal(0, saida.CodigoSaida);
            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.Equal(StatusResultado.Otimo, resultado.Status);
            Assert.Equal(0, resultado.Metricas.CustoTotal);
            var ultimo = saida.Eventos[^1];
            Assert.Equal(2_526, ultimo.GetProperty("variaveis").GetInt32());
            Assert.Equal(4_390, ultimo.GetProperty("restricoes").GetInt32());
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var req = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var rel = AuditorIndependente.Auditar(req, resultado);
            Assert.True(rel.Valido, string.Join("; ", rel.Erros));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public async Task ParidadeDeterministicaCenario08CompativelComGabaritoPython()
    {
        var dir = CriarDiretorioTemporario();
        try
        {
            var arquivoCenario = "08_catalogo_completo_regras.grade.json";
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var saidaResultado = Path.Combine(dir, "resultado_08_det.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivoCenario),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--oraculo-deterministico",
                "--limite", "10",
                "--saida", saidaResultado,
            ], timeoutSegundos: 240);
            Assert.Equal(0, saida.CodigoSaida);
            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.True(resultado.Status is StatusResultado.Otimo or StatusResultado.Viavel);
            var ultimo = saida.Eventos[^1];
            var objetivo = ultimo.GetProperty("objetivo").GetDouble();
            var limite = ultimo.GetProperty("limiteObjetivo").GetDouble();
            Assert.True(objetivo <= 5_500, $"Objetivo determinístico {objetivo} acima do limite de compatibilidade.");
            Assert.True(limite >= 2_000, $"Limite inferior determinístico {limite} abaixo do limite de compatibilidade.");
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var req = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var rel = AuditorIndependente.Auditar(req, resultado);
            Assert.True(rel.Valido, string.Join("; ", rel.Erros));
            Assert.Equal(resultado.Metricas.CustoTotal, rel.CustoTotal);
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    private static Process IniciarCliStream(IEnumerable<string> argumentos)
    {
        var info = new ProcessStartInfo
        {
            FileName = "dotnet",
            WorkingDirectory = AuxiliaresTestes.RaizRepositorio(),
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        info.ArgumentList.Add(AuxiliaresTestes.CaminhoMotorCliDll());
        foreach (var arg in argumentos) info.ArgumentList.Add(arg);
        var processo = Process.Start(info) ?? throw new InvalidOperationException("Falha ao iniciar MotorCli.");
        processo.StandardInput.Close();
        return processo;
    }

    private static async Task<JsonElement> AguardarEventoProgressoAsync(
        Process processo,
        CancellationToken token)
    {
        while (true)
        {
            var linha = await processo.StandardOutput.ReadLineAsync(token);
            if (linha is null) throw new InvalidOperationException("MotorCli encerrou antes do progresso.");
            if (string.IsNullOrWhiteSpace(linha)) continue;
            using var doc = JsonDocument.Parse(linha);
            var raiz = doc.RootElement;
            if (raiz.TryGetProperty("evento", out var evento) && evento.GetString() == "progresso")
            {
                return raiz.Clone();
            }
        }
    }

    private static async Task<IReadOnlyList<JsonElement>> LerRestanteAsync(
        Process processo,
        TextWriter? acumulador,
        CancellationToken token)
    {
        var eventos = new List<JsonElement>();
        while (true)
        {
            var linha = await processo.StandardOutput.ReadLineAsync(token);
            if (linha is null) break;
            acumulador?.WriteLine(linha);
            if (string.IsNullOrWhiteSpace(linha)) continue;
            using var doc = JsonDocument.Parse(linha);
            eventos.Add(doc.RootElement.Clone());
        }
        await processo.WaitForExitAsync(token);
        return eventos;
    }

    private static async Task ExecutarTesteParadaAsync(bool usarSigterm)
    {
        var dir = CriarDiretorioTemporario();
        Process? processo = null;
        try
        {
            var arquivoCenario = "02_escola_media_multiturno.grade.json";
            var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
            var saidaResultado = Path.Combine(dir, "resultado_parada.json");
            var arquivoParada = Path.Combine(dir, "parar.flag");
            var args = new List<string>
            {
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivoCenario),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--limite", "45",
                "--saida", saidaResultado,
            };
            if (!usarSigterm)
            {
                args.Add("--arquivo-parada");
                args.Add(arquivoParada);
            }
            processo = IniciarCliStream(args);
            var stderrTask = processo.StandardError.ReadToEndAsync();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
            var progresso = await AguardarEventoProgressoAsync(processo, timeout.Token);
            Assert.True(progresso.GetProperty("numeroSolucao").GetInt32() >= 1);
            await Task.Delay(120, timeout.Token);
            var cronometro = Stopwatch.StartNew();
            if (usarSigterm)
            {
                Assert.Equal(0, EnviarSigterm(processo.Id));
            }
            else
            {
                await File.WriteAllTextAsync(arquivoParada, "parar\n", timeout.Token);
            }
            var restantes = await LerRestanteAsync(processo, null, timeout.Token);
            cronometro.Stop();
            var stderr = await stderrTask;
            Assert.Equal(0, processo.ExitCode);
            Assert.True(cronometro.ElapsedMilliseconds < 1_000,
                $"Encerramento gracioso levou {cronometro.ElapsedMilliseconds} ms.");
            Assert.Equal(string.Empty, stderr);
            Assert.Contains(restantes, e => e.GetProperty("evento").GetString() == "concluido");
            var ultimo = restantes[^1];
            Assert.Equal("cancelado", ultimo.GetProperty("status").GetString());
            Assert.True(ultimo.GetProperty("paradaSolicitada").GetBoolean());
            var tempoParadaMs = ultimo.GetProperty("tempoParadaMs").GetDouble();
            Assert.True(tempoParadaMs < 1_000, $"tempoParadaMs={tempoParadaMs}");
            Assert.True(File.Exists(saidaResultado));

            var resultado = AuxiliaresTestes.LerResultado(saidaResultado);
            Assert.Equal(StatusResultado.Cancelado, resultado.Status);
            Assert.NotEmpty(resultado.Alocacoes);
            var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
            var requisicao = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
            Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
            Assert.Equal(resultado.Metricas.CustoTotal, relatorio.CustoTotal);
        }
        finally
        {
            if (processo is not null && !processo.HasExited)
            {
                try
                {
                    processo.Kill(entireProcessTree: true);
                }
                catch (InvalidOperationException)
                {
                }
            }
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public async Task ParadaGraciosaSubprocessoPorArquivoSentinelaEmMenosDeUmSegundo()
    {
        await ExecutarTesteParadaAsync(usarSigterm: false);
    }

    [Fact]
    public async Task ParadaGraciosaSubprocessoPorSigtermEmMenosDeUmSegundo()
    {
        await ExecutarTesteParadaAsync(usarSigterm: true);
    }

    [Fact]
    public async Task ParadaNoInicioDaEtapa2DaPerturbacaoPreservaMelhorSolverDaEtapa1()
    {
        var arquivoCenario = "07_perturbacao_minima_meio_semestre.grade.json";
        var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
        var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
        var requisicao = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
        var problema = new PreProcessador().Preparar(requisicao);
        using var cts = new CancellationTokenSource();
        var opcoes = new OpcoesExecucao
        {
            LimiteTempoOverride = 8.0,
            Cancelamento = cts.Token,
            AoIniciarEtapa = etapa =>
            {
                if (etapa == 2) cts.Cancel();
            },
        };
        var execucao = new ExecucaoMotor(opcoes).ExecutarProblema(problema);
        Assert.True(execucao.ParadaSolicitada);
        Assert.Equal(StatusResultado.Cancelado, execucao.Resultado.Status);
        Assert.NotEmpty(execucao.Resultado.Alocacoes);
        Assert.True(execucao.Detalhes.ContainsKey("status_etapa2"));
        var relatorio = AuditorIndependente.Auditar(requisicao, execucao.Resultado);
        Assert.True(relatorio.Valido, string.Join("; ", relatorio.Erros));
        Assert.NotNull(execucao.Resultado.DiferencaPerturbacao);
        Assert.True(execucao.Resultado.DiferencaPerturbacao!.PercentualPreservado >= 90.0);
    }

    [DllImport("libc", SetLastError = true)]
    private static extern int kill(int pid, int sig);

    private static int EnviarSigterm(int pid) => kill(pid, 15);
}
