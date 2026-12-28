// Auxiliares de leitura dos cenários e construção de exemplos de saída.
using System.Text.Json;
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace Contratos.Testes;

internal static class AuxiliaresTestes
{
    public static readonly string[] ArquivosCenarios =
    [
        "01_escola_pequena_referencia.grade.json",
        "02_escola_media_multiturno.grade.json",
        "03_tempo_integral_tecnico.grade.json",
        "04_turnos_duracoes_diferentes.grade.json",
        "05_escola_grande_estresse_vps.grade.json",
        "06_inviavel_iis_combinatorio.grade.json",
        "07_perturbacao_minima_meio_semestre.grade.json",
        "08_catalogo_completo_regras.grade.json",
    ];

    public static string RaizRepositorio()
    {
        var diretorio = new DirectoryInfo(AppContext.BaseDirectory);
        while (diretorio is not null)
        {
            if (File.Exists(Path.Combine(diretorio.FullName, "benchmarks", "cenarios", ArquivosCenarios[0])))
            {
                return diretorio.FullName;
            }
            diretorio = diretorio.Parent;
        }
        throw new InvalidOperationException("Raiz do repositório não encontrada.");
    }

    public static string CaminhoCenario(string arquivo) =>
        Path.Combine(RaizRepositorio(), "benchmarks", "cenarios", arquivo);

    public static string LerTexto(string arquivo) => File.ReadAllText(CaminhoCenario(arquivo));

    public static ProjetoGrade LerProjeto(string arquivo) => ContratoJson.Ler<ProjetoGrade>(LerTexto(arquivo));

    public static async Task<string> GravarSeSolicitadoAsync(string nome, string conteudo)
    {
        var saida = Environment.GetEnvironmentVariable("GERATABLE_SAIDA_ROUNDTRIP");
        if (string.IsNullOrWhiteSpace(saida))
        {
            return string.Empty;
        }
        Directory.CreateDirectory(saida);
        var destino = Path.Combine(saida, nome);
        await File.WriteAllTextAsync(destino, conteudo);
        return destino;
    }

    public static ResultadoOtimizacao CriarResultadoIis(ProjetoGrade projeto06)
    {
        var cenario = projeto06.Cenarios[0];
        var regras = projeto06.Restricoes.RegrasPersonalizadas;
        var eventoLab = projeto06.MatrizCurricular.First(e =>
            e.RequisitoSala.Modo == ModoRequisitoSala.SalaEspecifica && e.RequisitoSala.IdSala == "lab_unico");
        return new ResultadoOtimizacao
        {
            Status = StatusResultado.Inviavel,
            VersaoMotor = "1.0.0-fase-1",
            ResolvidoEm = DateTimeOffset.Parse("2026-03-01T10:00:00-03:00"),
            Metricas = new MetricasResultado
            {
                TempoMontagemMs = 320,
                TempoBuscaMs = 1850,
                PicoMemoriaMb = 148.5,
                CustoTotal = 0,
                PenalidadeObrigatoria = 0,
                PenalidadePreferencial = 0,
                OtimoComprovado = false,
            },
            Alocacoes = [],
            Auditoria =
            [
                new ItemAuditoria
                {
                    Id = "aud_iis_01",
                    IdRegra = regras[0].Id,
                    Origem = OrigemRegra.Personalizada,
                    Rigor = Rigor.Obrigatoria,
                    Satisfeita = false,
                    Violacoes = 1,
                    Penalidade = 1,
                    Descricao = "A restrição de faixa horária do laboratório integra o núcleo mínimo.",
                },
                new ItemAuditoria
                {
                    Id = "aud_iis_02",
                    IdRegra = "janelasProfessores",
                    Origem = OrigemRegra.Global,
                    Rigor = Rigor.Preferencial,
                    Satisfeita = true,
                    Violacoes = 0,
                    Penalidade = 0,
                    Descricao = "A diretriz global foi verificada fora do núcleo.",
                },
            ],
            DiagnosticoInviabilidade = new DiagnosticoInviabilidade
            {
                TempoCalculoMs = 610,
                MinimalidadeVerificada = true,
                Resumo = "O laboratório único não comporta os dez blocos rígidos com três eventos restritos aos mesmos dois blocos.",
                RegrasConflitantes =
                [
                    new RegraConflitante
                    {
                        Origem = OrigemRegra.Personalizada,
                        IdRegra = regras[0].Id,
                        Entidades = [eventoLab.Id],
                        Descricao = "Evento restrito a dois blocos de laboratório.",
                    },
                    new RegraConflitante
                    {
                        Origem = OrigemRegra.Personalizada,
                        IdRegra = regras[1].Id,
                        Entidades = [eventoLab.Id],
                        Descricao = "Segundo evento restrito aos mesmos blocos.",
                    },
                ],
                AcoesSugeridas =
                [
                    new AcaoSugerida
                    {
                        Id = "acao_iis_01",
                        Descricao = "Remover a restrição de faixa horária de um dos eventos.",
                        IdsRegras = [regras[0].Id],
                    },
                ],
            },
        };
    }

    public static ResultadoOtimizacao CriarResultadoPerturbacao(ProjetoGrade projeto07)
    {
        var baseCenario = projeto07.Cenarios[0];
        var perturbacao = projeto07.Cenarios[1];
        var alocacao = baseCenario.Resultado!.Alocacoes[0];
        var turno = projeto07.Calendario.Turnos.First(t => t.Id == alocacao.IdTurno);
        var outroIndice = alocacao.IndiceTempo == 0 ? 1 : 0;
        if (outroIndice >= turno.Tempos.Count)
        {
            outroIndice = 0;
        }
        return new ResultadoOtimizacao
        {
            Status = StatusResultado.Viavel,
            VersaoMotor = "1.0.0-fase-1",
            ResolvidoEm = DateTimeOffset.Parse("2026-04-10T12:00:00-03:00"),
            Metricas = new MetricasResultado
            {
                TempoMontagemMs = 700,
                TempoBuscaMs = 12000,
                PicoMemoriaMb = 500.25,
                CustoTotal = 100,
                PenalidadeObrigatoria = 0,
                PenalidadePreferencial = 100,
                FolgaRelativa = 0.01,
                OtimoComprovado = false,
            },
            Alocacoes = [alocacao with { Id = "aloc_pert_01", IndiceTempo = outroIndice }],
            Auditoria =
            [
                new ItemAuditoria
                {
                    Id = "aud_pert_01",
                    IdRegra = "choques_estruturais",
                    Origem = OrigemRegra.Estrutural,
                    Rigor = Rigor.Obrigatoria,
                    Satisfeita = true,
                    Violacoes = 0,
                    Penalidade = 0,
                    Descricao = "Verificação estrutural de choques concluída.",
                },
            ],
            DiferencaPerturbacao = new DiferencaPerturbacao
            {
                IdCenarioBase = perturbacao.Perturbacao.IdCenarioBase!,
                TotaisPreservados = 579,
                TotaisAlterados = 1,
                PercentualPreservado = 99.83,
                ContagemPorSeveridade = new ContagemSeveridade
                {
                    NovoDiaProfessor = 0,
                    MudancaDiaTurma = 0,
                    TrocaHorarioMesmoDia = 1,
                },
                Alteracoes =
                [
                    new AlteracaoPerturbacao
                    {
                        Id = "alt_01",
                        IdEvento = alocacao.IdEvento,
                        Severidade = SeveridadePerturbacao.TrocaHorarioMesmoDia,
                        Origem = new PosicaoAlocacao
                        {
                            Dia = alocacao.Dia,
                            IdTurno = alocacao.IdTurno,
                            IndiceTempo = alocacao.IndiceTempo,
                            IdSala = alocacao.IdSala,
                        },
                        Destino = new PosicaoAlocacao
                        {
                            Dia = alocacao.Dia,
                            IdTurno = alocacao.IdTurno,
                            IndiceTempo = outroIndice,
                            IdSala = alocacao.IdSala,
                        },
                    },
                ],
            },
        };
    }

    public static RequisicaoOtimizacao CriarRequisicaoDoCenario05(ProjetoGrade projeto05)
    {
        var cenario = projeto05.Cenarios[0];
        return new RequisicaoOtimizacao
        {
            VersaoEsquema = projeto05.VersaoEsquema,
            Calendario = projeto05.Calendario,
            Entidades = projeto05.Entidades,
            MatrizCurricular = projeto05.MatrizCurricular,
            Restricoes = projeto05.Restricoes,
            OpcoesOtimizador = cenario.OpcoesOtimizador,
            Travas = cenario.Travas,
            Perturbacao = cenario.Perturbacao,
        };
    }

    public static JsonNode ReordenarTipoParaOFinal(string jsonCenario, int indiceRegra = 0)
    {
        var raiz = JsonNode.Parse(jsonCenario)!.AsObject();
        var regras = raiz["restricoes"]!["regrasPersonalizadas"]!.AsArray();
        var regra = regras[indiceRegra]!.AsObject();
        var tipo = regra["tipo"]!.GetValue<string>();
        regra.Remove("tipo");
        regra["tipo"] = tipo;
        return raiz;
    }

    public static void PercorrerJson(JsonNode? no, Action<JsonNode> visitar)
    {
        if (no is null) return;
        visitar(no);
        if (no is JsonObject obj)
        {
            foreach (var (_, valor) in obj) PercorrerJson(valor, visitar);
        }
        else if (no is JsonArray arr)
        {
            foreach (var item in arr) PercorrerJson(item, visitar);
        }
    }

    public static JsonNode? ObterNo(JsonNode raiz, params string[] caminho)
    {
        JsonNode? atual = raiz;
        foreach (var parte in caminho)
        {
            if (atual is null) return null;
            if (int.TryParse(parte, out var indice))
            {
                atual = atual.AsArray()[indice];
            }
            else
            {
                atual = atual.AsObject()[parte];
            }
        }
        return atual;
    }
}
