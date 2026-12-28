using System.Text.RegularExpressions;
using AuditoriaIndependente;

namespace MotorOtimizacao.Testes;

public sealed class AuditoriaIndependenciaTestes
{
    [Fact]
    public void AuditorNaoReferenciaOrToolsNemMotorEDependeApenasDeContratos()
    {
        var pastaAuditoria = Path.Combine(
            AuxiliaresTestes.RaizRepositorio(),
            "api",
            "tests",
            "MotorOtimizacao.Testes",
            "Auditoria");
        Assert.True(Directory.Exists(pastaAuditoria));
        var arquivos = Directory.GetFiles(pastaAuditoria, "*.cs", SearchOption.AllDirectories)
            .OrderBy(x => x, StringComparer.Ordinal)
            .ToList();
        Assert.NotEmpty(arquivos);
        foreach (var arquivo in arquivos)
        {
            var texto = File.ReadAllText(arquivo);
            Assert.DoesNotContain("Google.OrTools", texto, StringComparison.Ordinal);
            Assert.DoesNotContain("MotorOtimizacao", texto, StringComparison.Ordinal);
            foreach (Match match in Regex.Matches(texto, @"^\s*using\s+([^;]+);", RegexOptions.Multiline))
            {
                var ns = match.Groups[1].Value.Trim();
                var permitido = ns.StartsWith("System", StringComparison.Ordinal)
                    || ns == "ContratosCompartilhados"
                    || ns == "Xunit";
                Assert.True(permitido, $"Importação não permitida no auditor ({Path.GetFileName(arquivo)}): {ns}");
            }
        }
        var tipoAuditor = typeof(AuditorIndependente);
        Assert.Equal("AuditoriaIndependente", tipoAuditor.Namespace);
        foreach (var metodo in tipoAuditor.GetMethods())
        {
            foreach (var parametro in metodo.GetParameters())
            {
                var ns = parametro.ParameterType.Namespace ?? "";
                Assert.False(ns.StartsWith("MotorOtimizacao", StringComparison.Ordinal));
                Assert.False(ns.StartsWith("Google.OrTools", StringComparison.Ordinal));
            }
        }
    }
}
