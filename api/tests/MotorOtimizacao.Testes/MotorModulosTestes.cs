using System.Text.Json;
using ContratosCompartilhados;
using Google.OrTools.Sat;

namespace MotorOtimizacao.Testes;

public sealed class MotorModulosTestes
{
    [Fact]
    public void PreProcessadorProjetaCenarioEConstroiModeloEstrutural()
    {
        var projeto = AuxiliaresTestes.LerProjeto("01_escola_pequena_referencia.grade.json");
        var problema = new PreProcessador().PrepararProjeto(projeto, "cenario_01_referencia");
        var mc = new ConstrutorModelo(problema).Construir();
        Assert.Equal(2_526, mc.ModeloCp.Model.Variables.Count);
        Assert.Equal(4_390, mc.ModeloCp.Model.Constraints.Count);
        Assert.NotEmpty(mc.Cobertura);
        Assert.NotEmpty(mc.ProfOcc);
        Assert.NotEmpty(mc.Janelas);
    }

    [Theory]
    [InlineData("01_escola_pequena_referencia.grade.json", "gabarito_01.json")]
    [InlineData("06_inviavel_iis_combinatorio.grade.json", "gabarito_06.json")]
    [InlineData("08_catalogo_completo_regras.grade.json", "gabarito_08.json")]
    public void ParidadeEstruturalExataContraGabaritosPython(string arquivoCenario, string arquivoGabarito)
    {
        var projeto = AuxiliaresTestes.LerProjeto(arquivoCenario);
        var cenarioId = AuxiliaresTestes.CenarioId(arquivoCenario);
        var problema = new PreProcessador().PrepararProjeto(projeto, cenarioId);
        var mc = new ConstrutorModelo(problema).Construir();
        var caminhoGabarito = Path.Combine(
            AuxiliaresTestes.RaizRepositorio(), "benchmarks", "gabaritos", arquivoGabarito);
        using var doc = JsonDocument.Parse(File.ReadAllText(caminhoGabarito));
        var modelo = doc.RootElement.GetProperty("modelo");
        var varsPython = modelo.GetProperty("variaveisAntesPresolve").GetInt32();
        var restricoesPython = modelo.GetProperty("restricoesAntesPresolve").GetInt32();
        Assert.Equal(varsPython, mc.ModeloCp.Model.Variables.Count);
        Assert.Equal(restricoesPython, mc.ModeloCp.Model.Constraints.Count);
    }

    [Fact]
    public void FormulacaoDeJanelasUsaBordasVinculadasAtivacaoECortes()
    {
        var projeto = AuxiliaresTestes.LerProjeto("01_escola_pequena_referencia.grade.json");
        var problema = new PreProcessador().PrepararProjeto(projeto, "cenario_01_referencia");
        var construtor = new ConstrutorModelo(problema);
        var mc = construtor.Construir();
        var chave = mc.Janelas.Keys.First(k => k.Item1 == "prof_portugues_1");
        var n = problema.Tempos[chave.Item3].Count;
        Assert.Equal(n, mc.JanelasPrefixo[chave].Count);
        Assert.Equal(n, mc.JanelasSufixo[chave].Count);
        Assert.Same(mc.JanelasAtivo[chave], mc.JanelasPrefixo[chave][^1]);
        Assert.Same(mc.JanelasAtivo[chave], mc.JanelasSufixo[chave][0]);
    }

    [Fact]
    public void MaximoAulasConsecutivasContinuaExatoSemAutomato()
    {
        var baseReq = AuxiliaresTestes.CriarRequisicaoMinima(tresTempos: true);
        var professores = baseReq.Entidades.Professores
            .Select(p => p.Id == "prof_1" ? p with { MaximoAulasConsecutivas = 1 } : p)
            .ToList();
        var req = baseReq with
        {
            Entidades = baseReq.Entidades with { Professores = professores },
            Travas =
            [
                new Trava { Id = "t1", IdEvento = "ev_a", Dia = 1, IdTurno = "manha", IndiceTempo = 0 },
                new Trava { Id = "t2", IdEvento = "ev_b", Dia = 1, IdTurno = "manha", IndiceTempo = 1 },
            ],
        };
        var prob = new PreProcessador().Preparar(req);
        var mc = new ConstrutorModelo(prob).Construir();
        using var solver = new CpSolver();
        solver.StringParameters = "num_search_workers:1 max_time_in_seconds:2.0 log_search_progress:false";
        Assert.Equal(CpSolverStatus.Infeasible, solver.Solve(mc.ModeloCp));
    }

    [Fact]
    public void TetoDiarioObrigatorioDeJanelasContinuaExatoSemAutomato()
    {
        var baseReq = AuxiliaresTestes.CriarRequisicaoMinima(tresTempos: true);
        var req = baseReq with
        {
            Restricoes = baseReq.Restricoes with
            {
                Globais = baseReq.Restricoes.Globais with
                {
                    JanelasProfessores = new DiretrizJanelasProfessores
                    {
                        Ativa = true,
                        Rigor = Rigor.Preferencial,
                        Peso = 1,
                        LimiteJanelasPorDia = 0,
                    },
                },
            },
            Travas =
            [
                new Trava { Id = "t1", IdEvento = "ev_a", Dia = 1, IdTurno = "manha", IndiceTempo = 0 },
                new Trava { Id = "t2", IdEvento = "ev_b", Dia = 1, IdTurno = "manha", IndiceTempo = 2 },
            ],
        };
        var prob = new PreProcessador().Preparar(req);
        var mc = new ConstrutorModelo(prob).Construir();
        using var solver = new CpSolver();
        solver.StringParameters = "num_search_workers:1 max_time_in_seconds:2.0 log_search_progress:false";
        Assert.Equal(CpSolverStatus.Infeasible, solver.Solve(mc.ModeloCp));
    }

    [Fact]
    public void RestricoesGeminadasEModoPreferencialGeramTermoEstrutural()
    {
        var projeto = AuxiliaresTestes.LerProjeto("08_catalogo_completo_regras.grade.json");
        var prob = new PreProcessador().PrepararProjeto(projeto, "cenario_08_catalogo");
        var mc = new ConstrutorModelo(prob).Construir();
        Assert.NotEmpty(mc.Blocos);
        Assert.NotEmpty(mc.VarsAula);
        Assert.Contains(mc.TodosOsTermos(), t => t.IdRegra == "geminacao_preferencial");
        Assert.NotEmpty(mc.TermosRegras);
    }
}
