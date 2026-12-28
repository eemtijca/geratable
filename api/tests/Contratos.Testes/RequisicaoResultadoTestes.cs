// Testes de RequisicaoOtimizacao, resultado, IIS, perturbação e tamanho de payload.
using System.Text;
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace Contratos.Testes;

public sealed class RequisicaoResultadoTestes
{
    [Fact]
    public void RequisicaoDoCenario05FicaAbaixoDe2MbETemRoundTrip()
    {
        var projeto = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[4]);
        var requisicao = AuxiliaresTestes.CriarRequisicaoDoCenario05(projeto);
        Assert.Empty(ValidadorContrato.Validar(requisicao));
        var json = ContratoJson.Serializar(requisicao);
        var bytes = Encoding.UTF8.GetByteCount(json);
        Assert.True(bytes < 2 * 1024 * 1024, $"Payload de {bytes} bytes excedeu 2 MB.");
        Assert.True(bytes < 400 * 1024, $"Payload de {bytes} bytes deveria ficar confortavelmente abaixo de 2 MB.");

        var volta = ContratoJson.Ler<RequisicaoOtimizacao>(json);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(json), JsonNode.Parse(ContratoJson.Serializar(volta))));
        Assert.Null(volta.AlocacoesBase);
        Assert.DoesNotContain("alocacoesBase", json, StringComparison.Ordinal);
    }

    [Fact]
    public void SerializaEReleResultadoComIisSemPerda()
    {
        var projeto = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[5]);
        var resultado = AuxiliaresTestes.CriarResultadoIis(projeto);
        var json = ContratoJson.Serializar(resultado);
        Assert.DoesNotContain(":null", json, StringComparison.Ordinal);
        Assert.Contains("diagnosticoInviabilidade", json, StringComparison.Ordinal);
        Assert.DoesNotContain("diferencaPerturbacao", json, StringComparison.Ordinal);
        var volta = ContratoJson.Ler<ResultadoOtimizacao>(json);
        Assert.NotNull(volta.DiagnosticoInviabilidade);
        Assert.True(volta.DiagnosticoInviabilidade!.MinimalidadeVerificada);
        Assert.Equal(2, volta.DiagnosticoInviabilidade.RegrasConflitantes.Count);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(json), JsonNode.Parse(ContratoJson.Serializar(volta))));
    }

    [Fact]
    public void SerializaEReleResultadoComDiferencaDePerturbacaoSemPerda()
    {
        var projeto = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[6]);
        var resultado = AuxiliaresTestes.CriarResultadoPerturbacao(projeto);
        var json = ContratoJson.Serializar(resultado);
        Assert.DoesNotContain(":null", json, StringComparison.Ordinal);
        Assert.Contains("diferencaPerturbacao", json, StringComparison.Ordinal);
        Assert.DoesNotContain("diagnosticoInviabilidade", json, StringComparison.Ordinal);
        var volta = ContratoJson.Ler<ResultadoOtimizacao>(json);
        Assert.NotNull(volta.DiferencaPerturbacao);
        Assert.Equal(1, volta.DiferencaPerturbacao!.TotaisAlterados);
        Assert.Single(volta.DiferencaPerturbacao.Alteracoes);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(json), JsonNode.Parse(ContratoJson.Serializar(volta))));
    }

    [Fact]
    public void TodosOsCenariosTemIntegridadeReferencialIntegra()
    {
        foreach (var arquivo in AuxiliaresTestes.ArquivosCenarios)
        {
            var projeto = AuxiliaresTestes.LerProjeto(arquivo);
            Assert.Empty(ValidadorContrato.Validar(projeto));
        }
    }
}
