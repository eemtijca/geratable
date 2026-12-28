// Testes positivos e negativos do polimorfismo das regras personalizadas.
using System.Text.Json;
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace Contratos.Testes;

public sealed class PolimorfismoTestes
{
    [Fact]
    public void Cenario08ExercitaOsOitoTemplatesNosDoisRigores()
    {
        var projeto = AuxiliaresTestes.LerProjeto(AuxiliaresTestes.ArquivosCenarios[7]);
        var regras = projeto.Restricoes.RegrasPersonalizadas;
        var tipos = regras.Select(r => ContratoJson.Serializar(r))
            .Select(json => JsonNode.Parse(json)!.AsObject()["tipo"]!.GetValue<string>())
            .ToHashSet(StringComparer.Ordinal);

        string[] esperados =
        [
            "maximo_consecutivas",
            "maximo_dias_trabalho",
            "evitar_apos_disciplina",
            "descanso_interjornada",
            "eventos_sincronizados",
            "preferencia_faixa_horaria",
            "intervalo_minimo_dias",
            "maximo_aulas_dia_disciplina",
        ];
        Assert.Equal(esperados.OrderBy(x => x), tipos.OrderBy(x => x));
        foreach (var tipo in esperados)
        {
            Assert.Contains(regras, r => JsonNode.Parse(ContratoJson.Serializar(r))!.AsObject()["tipo"]!.GetValue<string>() == tipo && r.Rigor == Rigor.Obrigatoria);
            Assert.Contains(regras, r => JsonNode.Parse(ContratoJson.Serializar(r))!.AsObject()["tipo"]!.GetValue<string>() == tipo && r.Rigor == Rigor.Preferencial);
        }

        foreach (var regra in regras)
        {
            var json = ContratoJson.Serializar(regra);
            var volta = ContratoJson.Ler<RegraPersonalizadaBase>(json);
            Assert.Equal(regra.GetType(), volta.GetType());
            var no = JsonNode.Parse(json)!;
            Assert.True(no.AsObject().ContainsKey("tipo"));
        }
    }

    [Fact]
    public void TipoForaDaPrimeiraPosicaoAceitoComMetadadosForaDeOrdem()
    {
        var jsonOriginal = AuxiliaresTestes.LerTexto(AuxiliaresTestes.ArquivosCenarios[7]);
        var raiz = AuxiliaresTestes.ReordenarTipoParaOFinal(jsonOriginal);
        var regraNode = AuxiliaresTestes.ObterNo(raiz, "restricoes", "regrasPersonalizadas", "0")!;
        var textoRegra = regraNode.ToJsonString();
        Assert.StartsWith("{", textoRegra);
        Assert.EndsWith("}", textoRegra);
        Assert.Contains("\"tipo\":", textoRegra, StringComparison.Ordinal);

        var regra = ContratoJson.Ler<RegraPersonalizadaBase>(textoRegra);
        Assert.IsType<RegraMaximoConsecutivas>(regra);

        var projeto = ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString());
        Assert.Empty(ValidadorContrato.Validar(projeto));
    }

    [Fact]
    public void RejeitaDiscriminadorDesconhecido()
    {
        var json = AuxiliaresTestes.LerTexto(AuxiliaresTestes.ArquivosCenarios[7]);
        var raiz = JsonNode.Parse(json)!.AsObject();
        var primeira = raiz["restricoes"]!["regrasPersonalizadas"]![0]!.AsObject();
        primeira["tipo"] = "regra_inexistente";
        Assert.Throws<JsonException>(() => ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString()));
    }

    [Fact]
    public void RejeitaCampoDesconhecidoNoTemplate()
    {
        var json = AuxiliaresTestes.LerTexto(AuxiliaresTestes.ArquivosCenarios[7]);
        var raiz = JsonNode.Parse(json)!.AsObject();
        var primeira = raiz["restricoes"]!["regrasPersonalizadas"]![0]!.AsObject();
        primeira["campoInventado"] = true;
        Assert.Throws<JsonException>(() => ContratoJson.Ler<ProjetoGrade>(raiz.ToJsonString()));
    }
}
