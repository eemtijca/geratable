using System.Text.Json;
using System.Text.Json.Serialization;
using AuditoriaIndependente;
using ContratosCompartilhados;
using MotorOtimizacao;

namespace MotorOtimizacao.Testes;

public sealed class BateriaBenchmarksTestes
{
    private static readonly JsonSerializerOptions OpcoesResumo = new(ContratoJson.Opcoes)
    {
        WriteIndented = true,
    };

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
    [Trait("Categoria", "BateriaCompleta")]
    public async Task BateriaCompletaDosOitoCenariosEmCSharp()
    {
        if (Environment.GetEnvironmentVariable("GERATABLE_BATERIA_COMPLETA") != "1")
        {
            return;
        }
        var raiz = AuxiliaresTestes.RaizRepositorio();
        var saidaDir = Environment.GetEnvironmentVariable("GERATABLE_SAIDA_BENCHMARKS_CSHARP");
        if (string.IsNullOrWhiteSpace(saidaDir))
        {
            saidaDir = Path.Combine(raiz, "artifacts", "benchmarks-csharp");
        }
        Directory.CreateDirectory(saidaDir);
        var projetosDir = Path.Combine(saidaDir, "projetos");
        Directory.CreateDirectory(projetosDir);

        var arquivos = new[]
        {
            "01_escola_pequena_referencia.grade.json",
            "02_escola_media_multiturno.grade.json",
            "03_tempo_integral_tecnico.grade.json",
            "04_turnos_duracoes_diferentes.grade.json",
            "05_escola_grande_estresse_vps.grade.json",
            "06_inviavel_iis_combinatorio.grade.json",
            "07_perturbacao_minima_meio_semestre.grade.json",
            "08_catalogo_completo_regras.grade.json",
        };
        var resumos = new List<Dictionary<string, object?>>();
        var falhas = new List<string>();
        foreach (var arquivo in arquivos)
        {
            var prefixo = arquivo[..2];
            var cenarioId = AuxiliaresTestes.CenarioId(arquivo);
            var resultadoPath = Path.Combine(saidaDir, $"resultado_{prefixo}.json");
            var projetoPath = Path.Combine(projetosDir, $"projeto_com_resultado_{prefixo}.grade.json");
            var saida = await AuxiliaresTestes.ExecutarCliAsync(
            [
                "--entrada", AuxiliaresTestes.CaminhoCenario(arquivo),
                "--projeto-grade",
                "--cenario", cenarioId,
                "--saida", resultadoPath,
                "--saida-projeto", projetoPath,
            ], timeoutSegundos: 240);
            if (saida.CodigoSaida != 0)
            {
                falhas.Add($"{arquivo}: código de saída {saida.CodigoSaida}; stderr={saida.Stderr}");
                continue;
            }
            var ultimo = saida.Eventos[^1];
            if (ultimo.GetProperty("evento").GetString() != "concluido")
            {
                falhas.Add($"{arquivo}: evento final inesperado");
                continue;
            }
            var resultado = AuxiliaresTestes.LerResultado(resultadoPath);
            var projeto = AuxiliaresTestes.LerProjeto(arquivo);
            var requisicao = PreProcessador.ProjetarRequisicao(projeto, cenarioId);
            var relatorio = AuditorIndependente.Auditar(requisicao, resultado);
            if (!relatorio.Valido)
            {
                falhas.Add($"{arquivo}: auditoria independente inválida: {string.Join("; ", relatorio.Erros)}");
            }
            if (resultado.Status != StatusResultado.Inviavel
                && Math.Abs(relatorio.CustoTotal - resultado.Metricas.CustoTotal) > 1e-6)
            {
                falhas.Add($"{arquivo}: custo do auditor {relatorio.CustoTotal} difere de {resultado.Metricas.CustoTotal}");
            }
            if (resultado.Status != StatusResultado.Inviavel
                && resultado.Auditoria.Count != relatorio.ItensAuditoria.Count)
            {
                falhas.Add($"{arquivo}: quantidade de itens de auditoria diverge");
            }

            var resumo = new Dictionary<string, object?>
            {
                ["arquivo"] = arquivo,
                ["cenarioId"] = cenarioId,
                ["status"] = StatusTexto(resultado.Status),
                ["statusSolver"] = ultimo.GetProperty("statusSolver").GetString(),
                ["tempoMontagemMs"] = ultimo.GetProperty("tempoMontagemMs").GetInt32(),
                ["tempoBuscaMs"] = ultimo.GetProperty("tempoBuscaMs").GetInt32(),
                ["tempoTotalMs"] = ultimo.GetProperty("tempoTotalMs").GetInt32(),
                ["primeiraSolucaoMs"] = ultimo.TryGetProperty("primeiraSolucaoMs", out var primeira) && primeira.ValueKind == JsonValueKind.Number
                    ? primeira.GetDouble()
                    : null,
                ["picoMemoriaMb"] = ultimo.GetProperty("picoMemoriaMb").GetDouble(),
                ["variaveis"] = ultimo.GetProperty("variaveis").GetInt32(),
                ["restricoes"] = ultimo.GetProperty("restricoes").GetInt32(),
                ["metricas"] = resultado.Metricas,
                ["auditoriaIndependente"] = new
                {
                    valido = relatorio.Valido,
                    erros = relatorio.Erros,
                    custoTotal = relatorio.CustoTotal,
                    itens = relatorio.ItensAuditoria.Count,
                    contagens = relatorio.Contagens,
                },
                ["diagnosticoInviabilidade"] = resultado.DiagnosticoInviabilidade,
                ["diferencaPerturbacao"] = resultado.DiferencaPerturbacao,
                ["tempoParadaMs"] = ultimo.TryGetProperty("tempoParadaMs", out var tempoParada) && tempoParada.ValueKind == JsonValueKind.Number
                    ? tempoParada.GetDouble()
                    : null,
                ["paradaSolicitada"] = ultimo.TryGetProperty("paradaSolicitada", out var parada) && parada.GetBoolean(),
                ["resultadoJson"] = $"resultado_{prefixo}.json",
                ["projetoComResultado"] = $"projetos/projeto_com_resultado_{prefixo}.grade.json",
            };

            if (prefixo == "06")
            {
                if (resultado.DiagnosticoInviabilidade is null
                    || !resultado.DiagnosticoInviabilidade.MinimalidadeVerificada
                    || !resultado.DiagnosticoInviabilidade.RegrasConflitantes
                        .Select(r => r.IdRegra)
                        .SequenceEqual(["iis_restricao_lab_1", "iis_restricao_lab_2", "iis_restricao_lab_3"])
                    || resultado.DiagnosticoInviabilidade.TempoCalculoMs > 15_000)
                {
                    falhas.Add($"{arquivo}: IIS divergente do gabarito: {resultado.DiagnosticoInviabilidade?.Resumo}");
                }
            }
            if (prefixo == "07")
            {
                if (resultado.DiferencaPerturbacao is null
                    || resultado.DiferencaPerturbacao.PercentualPreservado < 90.0)
                {
                    falhas.Add($"{arquivo}: perturbação preservou menos de 90%");
                }
            }
            if (prefixo == "05")
            {
                var montagem = ultimo.GetProperty("tempoMontagemMs").GetInt32();
                var pico = ultimo.GetProperty("picoMemoriaMb").GetDouble();
                if (montagem >= 2000) falhas.Add($"{arquivo}: montagem {montagem} ms >= 2000 ms");
                if (pico >= 3200) falhas.Add($"{arquivo}: pico {pico} MB >= 3200 MB");
            }
            if (prefixo == "08" && relatorio.CustoTotal != resultado.Metricas.CustoTotal)
            {
                falhas.Add($"{arquivo}: diferença de custo entre motor e auditor");
            }
            resumos.Add(resumo);
            Console.WriteLine(
                $"[BATERIA C#] {prefixo} {resumo["status"]} vars={resumo["variaveis"]} cons={resumo["restricoes"]} " +
                $"montagem={resumo["tempoMontagemMs"]} busca={resumo["tempoBuscaMs"]} custo={resultado.Metricas.CustoTotal} " +
                $"aud={relatorio.Valido}");
        }
        var destinoResumo = Path.Combine(saidaDir, "resumo_benchmarks.json");
        await File.WriteAllTextAsync(destinoResumo, JsonSerializer.Serialize(resumos, OpcoesResumo) + "\n");
        Assert.True(falhas.Count == 0, string.Join("\n", falhas));
    }
}
