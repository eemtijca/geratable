// Testes de round-trip, validação e paridade dos cenários sintéticos.
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace Contratos.Testes;

public sealed class ContratoTestes
{
    public static TheoryData<string> Cenarios => new(AuxiliaresTestes.ArquivosCenarios);

    [Theory]
    [MemberData(nameof(Cenarios))]
    public void CenarioFazRoundTripSemPerdaEValidaIntegridade(string arquivo)
    {
        var textoOriginal = AuxiliaresTestes.LerTexto(arquivo);
        var projeto = ContratoJson.Ler<ProjetoGrade>(textoOriginal);
        var erros = ValidadorContrato.Validar(projeto);
        Assert.Empty(erros);

        var serializado = ContratoJson.Serializar(projeto);
        var noOriginal = JsonNode.Parse(textoOriginal);
        var noSerializado = JsonNode.Parse(serializado);
        Assert.True(JsonNode.DeepEquals(noOriginal, noSerializado), $"Round-trip divergente em {arquivo}");

        var projetoReler = ContratoJson.Ler<ProjetoGrade>(serializado);
        Assert.Equal(ContratoJson.Serializar(projeto), ContratoJson.Serializar(projetoReler));
    }

    [Fact]
    public void SerializacaoOmitiOpcionaisENuncaEmiteNull()
    {
        foreach (var arquivo in AuxiliaresTestes.ArquivosCenarios)
        {
            var projeto = AuxiliaresTestes.LerProjeto(arquivo);
            var texto = ContratoJson.Serializar(projeto);
            Assert.DoesNotContain(":null", texto, StringComparison.Ordinal);
            var raiz = JsonNode.Parse(texto);
            AuxiliaresTestes.PercorrerJson(raiz, no =>
            {
                Assert.NotEqual(JsonValueKind.Null, no.GetValueKind());
            });
        }
    }

    [Fact]
    public async Task ExportaJsonReemitidoParaVerificacaoCruzada()
    {
        foreach (var arquivo in AuxiliaresTestes.ArquivosCenarios)
        {
            var projeto = AuxiliaresTestes.LerProjeto(arquivo);
            var texto = ContratoJson.Serializar(projeto);
            await AuxiliaresTestes.GravarSeSolicitadoAsync($"roundtrip_{arquivo}", texto);
        }

        var projeto05 = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[4]);
        var requisicao = AuxiliaresTestes.CriarRequisicaoDoCenario05(projeto05);
        await AuxiliaresTestes.GravarSeSolicitadoAsync(
            "requisicao_05.json",
            ContratoJson.Serializar(requisicao));

        var projeto06 = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[5]);
        await AuxiliaresTestes.GravarSeSolicitadoAsync(
            "resultado_iis.json",
            ContratoJson.Serializar(AuxiliaresTestes.CriarResultadoIis(projeto06)));

        var projeto07 = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[6]);
        await AuxiliaresTestes.GravarSeSolicitadoAsync(
            "resultado_perturbacao.json",
            ContratoJson.Serializar(AuxiliaresTestes.CriarResultadoPerturbacao(projeto07)));
    }
}
