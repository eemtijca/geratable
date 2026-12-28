// Testes negativos de esquema, enumeração, obrigatoriedade, versão e JSON malformado.
using System.Text.Json;
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace Contratos.Testes;

public sealed class ContratoInvalidoTestes
{
    private static string JsonCenario01 => AuxiliaresTestes.LerTexto(AuxiliaresTestes.ArquivosCenarios[0]);

    [Fact]
    public void RejeitaEnumInvalido()
    {
        var raiz = JsonNode.Parse(JsonCenario01)!.AsObject();
        raiz["entidades"]!["disciplinas"]![0]!["cargaCognitiva"] = "altissima";
        Assert.Throws<JsonException>(() => ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString()));
    }

    [Fact]
    public void RejeitaCampoObrigatorioAusente()
    {
        var raiz = JsonNode.Parse(JsonCenario01)!.AsObject();
        raiz.Remove("projeto");
        Assert.Throws<JsonException>(() => ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString()));
    }

    [Fact]
    public void RejeitaVersaoDeEsquemaInvalida()
    {
        var raiz = JsonNode.Parse(JsonCenario01)!.AsObject();
        raiz["versaoEsquema"] = 2;
        var projeto = ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString());
        var erros = ValidadorContrato.Validar(projeto);
        Assert.Contains(erros, e => e.Contains("versaoEsquema", StringComparison.Ordinal));
    }

    [Fact]
    public void RejeitaJsonMalformado()
    {
        Assert.ThrowsAny<JsonException>(() => ContratoJson.Ler<ProjetoGrade>("{\"versaoEsquema\":1,"));
    }

    [Fact]
    public void RejeitaProfundidadeAcimaDoLimite()
    {
        var profundo = new string('[', ContratoJson.ProfundidadeMaxima + 3)
            + "0"
            + new string(']', ContratoJson.ProfundidadeMaxima + 3);
        Assert.ThrowsAny<JsonException>(() => ContratoJson.Ler<JsonElement>(profundo));
        Assert.Equal(16, ContratoJson.ProfundidadeMaxima);
    }

    [Fact]
    public void RejeitaNullExplicitoEmCampoOpcional()
    {
        var raiz = JsonNode.Parse(JsonCenario01)!.AsObject();
        raiz["entidades"]!["turmas"]![0]!["idTurmaPai"] = null;
        Assert.Throws<JsonException>(() => ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString()));
    }

    [Fact]
    public void RejeitaFaixaNumericaInvalidaNaValidacao()
    {
        var raiz = JsonNode.Parse(JsonCenario01)!.AsObject();
        raiz["entidades"]!["disciplinas"]![0]!["cargaCognitiva"] = "alta";
        raiz["projeto"]!["anoLetivo"] = 1999;
        var projeto = ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString());
        var erros = ValidadorContrato.Validar(projeto);
        Assert.Contains(erros, e => e.Contains("anoLetivo", StringComparison.Ordinal));
    }
}
