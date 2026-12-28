// Worker Service serial que orquestra o MotorCli como subprocesso descartável.
using ApiWeb.Infraestrutura.Redis.Compartilhado;
using ApiWeb.Servicos;
using Microsoft.Extensions.DependencyInjection.Extensions;
using StackExchange.Redis;
using TrabalhadorOtimizacao.Configuracao;
using TrabalhadorOtimizacao.Servicos;

namespace TrabalhadorOtimizacao;

public static class Program
{
    public static Task Main(string[] args) => CriarHost(args).RunAsync();

    public static IHost CriarHost(
        string[]? args = null,
        Action<HostApplicationBuilder>? configurar = null,
        Action<OpcoesTrabalhador>? ajustarOpcoes = null)
    {
        var builder = Host.CreateApplicationBuilder(args ?? []);
        builder.Configuration.AddEnvironmentVariables(prefix: "GERATABLE_");
        configurar?.Invoke(builder);
        builder.Logging.ClearProviders();
        builder.Logging.SetMinimumLevel(LogLevel.None);

        var opcoes = new OpcoesTrabalhador();
        builder.Configuration.Bind(opcoes);
        ajustarOpcoes?.Invoke(opcoes);
        opcoes.Validar();

        builder.Services.AddSingleton(opcoes);
        builder.Services.AddSingleton(opcoes.Redis);
        builder.Services.AddSingleton(opcoes.Fila);
        builder.Services.AddSingleton(opcoes.Motor);
        builder.Services.AddSingleton(new ChavesRedis(opcoes.Redis.PrefixoChaves));
        builder.Services.TryAddSingleton(TimeProvider.System);
        builder.Services.TryAddSingleton<ISaidaLogTecnico, SaidaConsoleLogTecnico>();
        builder.Services.AddSingleton<RegistradorTecnico>();
        builder.Services.AddSingleton<IConnectionMultiplexer>(_ => ConexaoRedis.Conectar(opcoes.Redis, "TrabalhadorOtimizacao"));
        builder.Services.AddSingleton<CoordenadorRedis>();
        builder.Services.AddHostedService<WorkerOtimizacao>();
        return builder.Build();
    }
}
