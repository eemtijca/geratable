// Verificações estáticas das fronteiras de dependência da API, do trabalhador e do Redis.
namespace ApiWeb.Testes;

public sealed class ArquiteturaTestes
{
    [Fact]
    public void ApiWebETrabalhadorRespeitamFronteirasDeDependencia()
    {
        var raiz = AmbienteTeste.RaizRepositorio();
        var csprojApi = File.ReadAllText(Path.Combine(raiz, "api", "src", "ApiWeb", "ApiWeb.csproj"));
        Assert.DoesNotContain("Google.OrTools", csprojApi, StringComparison.Ordinal);
        Assert.DoesNotContain("MotorOtimizacao", csprojApi, StringComparison.Ordinal);
        Assert.Contains("StackExchange.Redis", csprojApi, StringComparison.Ordinal);
        Assert.Contains("<ServerGarbageCollection>false</ServerGarbageCollection>", csprojApi, StringComparison.Ordinal);

        var csprojTrabalhador = File.ReadAllText(
            Path.Combine(raiz, "api", "src", "TrabalhadorOtimizacao", "TrabalhadorOtimizacao.csproj"));
        Assert.DoesNotContain("Google.OrTools", csprojTrabalhador, StringComparison.Ordinal);
        Assert.DoesNotContain("MotorOtimizacao", csprojTrabalhador, StringComparison.Ordinal);
        Assert.DoesNotContain("Microsoft.NET.Sdk.Web", csprojTrabalhador, StringComparison.Ordinal);
        Assert.Contains("Microsoft.NET.Sdk.Worker", csprojTrabalhador, StringComparison.Ordinal);
        Assert.Contains("StackExchange.Redis", csprojTrabalhador, StringComparison.Ordinal);

        var pastaCompartilhada = Path.Combine(raiz, "api", "src", "ApiWeb", "Infraestrutura", "Redis", "Compartilhado");
        foreach (var arquivo in Directory.GetFiles(pastaCompartilhada, "*.cs"))
        {
            var conteudo = File.ReadAllText(arquivo);
            Assert.DoesNotContain("Google.OrTools", conteudo, StringComparison.Ordinal);
            Assert.DoesNotContain("MotorOtimizacao", conteudo, StringComparison.Ordinal);
            Assert.DoesNotContain("Microsoft.AspNetCore", conteudo, StringComparison.Ordinal);
        }
    }
}
