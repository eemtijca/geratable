// Validacao cruzada dos resultados emitidos pelo laboratorio Python contra o contrato C#.
using System.Text.Json.Nodes;
using ContratosCompartilhados;

namespace Contratos.Testes;

public sealed class SaidasPythonTestes
{
    [Fact]
    public void ProjetosComResultadoDoPythonRespeitamContratoEEIntegridade()
    {
        var diretorio = Environment.GetEnvironmentVariable("GERATABLE_SAIDA_PYTHON");
        if (string.IsNullOrWhiteSpace(diretorio))
        {
            return;
        }

        Assert.True(Directory.Exists(diretorio), $"Diretorio inexistente: {diretorio}");
        var arquivos = Directory.GetFiles(diretorio, "projeto_com_resultado_*.grade.json")
            .OrderBy(caminho => caminho, StringComparer.Ordinal)
            .ToArray();
        Assert.NotEmpty(arquivos);
        foreach (var arquivo in arquivos)
        {
            var texto = File.ReadAllText(arquivo);
            Assert.DoesNotContain(":null", texto, StringComparison.Ordinal);
            var projeto = ContratoJson.Ler<ProjetoGrade>(texto);
            var erros = ValidadorContrato.Validar(projeto);
            Assert.True(erros.Count == 0, $"{Path.GetFileName(arquivo)}: {string.Join("; ", erros)}");
            Assert.Contains(projeto.Cenarios, c => c.Resultado is not null);
            var reemitido = ContratoJson.Serializar(projeto);
            Assert.True(
                JsonNode.DeepEquals(JsonNode.Parse(texto), JsonNode.Parse(reemitido)),
                $"Round-trip divergente em {Path.GetFileName(arquivo)}");
        }
    }
}
