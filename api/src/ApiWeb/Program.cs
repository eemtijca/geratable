// Bootstrap da Minimal API stateless com Workstation GC, Redis volátil e SSE nativo.
using System.Net;
using System.Text;
using System.Threading.RateLimiting;
using ApiWeb.Configuracao;
using ApiWeb.Http;
using ApiWeb.Infraestrutura.Redis.Compartilhado;
using ApiWeb.Servicos;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.DependencyInjection.Extensions;
using StackExchange.Redis;

namespace ApiWeb;

public static class Program
{
    public static Task Main(string[] args) => CriarAplicacao(args).RunAsync();

    public static WebApplication CriarAplicacao(
        string[]? args = null,
        Action<WebApplicationBuilder>? configurar = null,
        Action<OpcoesApiWeb>? ajustarOpcoes = null)
    {
        var builder = WebApplication.CreateBuilder(args ?? []);
        builder.Configuration.AddEnvironmentVariables(prefix: "GERATABLE_");
        configurar?.Invoke(builder);
        builder.Logging.ClearProviders();
        builder.Logging.SetMinimumLevel(LogLevel.None);

        var opcoes = new OpcoesApiWeb();
        builder.Configuration.Bind(opcoes);
        ajustarOpcoes?.Invoke(opcoes);
        opcoes.Validar();

        ConfigurarServicos(builder.Services, opcoes);
        ConfigurarForwardedHeaders(builder.Services, opcoes.Proxy);
        ConfigurarCors(builder.Services, opcoes.Cors);
        ConfigurarRateLimiter(builder.Services, opcoes);

        builder.WebHost.ConfigureKestrel(kestrel =>
        {
            kestrel.AddServerHeader = false;
            kestrel.Limits.MaxRequestBodySize = opcoes.Limites.MaxCorpoBytes;
        });

        var app = builder.Build();
        app.UseMiddleware<MiddlewareMetricasHttp>();
        if (opcoes.Proxy.ProxiesConfiaveis.Count > 0 || opcoes.Proxy.RedesConfiaveis.Count > 0)
            app.UseForwardedHeaders();
        app.UseMiddleware<MiddlewareExcecoes>();
        app.UseCors("Padrao");
        app.UseRateLimiter();
        Endpoints.Mapear(app);
        return app;
    }

    private static void ConfigurarServicos(IServiceCollection servicos, OpcoesApiWeb opcoes)
    {
        servicos.AddSingleton(opcoes);
        servicos.AddSingleton(opcoes.Redis);
        servicos.AddSingleton(opcoes.Fila);
        servicos.AddSingleton(opcoes.Limites);
        servicos.AddSingleton(opcoes.Tempo);
        servicos.AddSingleton(opcoes.RateLimit);
        servicos.AddSingleton(opcoes.Sse);
        servicos.AddSingleton(opcoes.Proxy);
        servicos.AddSingleton(opcoes.Metricas);
        servicos.AddSingleton(new ChavesRedis(opcoes.Redis.PrefixoChaves));
        servicos.TryAddSingleton(TimeProvider.System);
        servicos.AddSingleton<HashIpServico>();
        servicos.AddSingleton<MetricasServico>();
        servicos.AddSingleton<ControleSseServico>();
        servicos.TryAddSingleton<IBarreiraAntiBot, BarreiraAntiBotDesabilitada>();
        servicos.TryAddSingleton<ISaidaLogTecnico, SaidaConsoleLogTecnico>();
        servicos.AddSingleton<RegistradorTecnico>();
        servicos.AddSingleton<IConnectionMultiplexer>(_ => ConexaoRedis.Conectar(opcoes.Redis, "ApiWeb"));
        servicos.AddSingleton<CoordenadorRedis>();
    }

    private static void ConfigurarForwardedHeaders(IServiceCollection servicos, OpcoesProxy opcoes)
    {
        servicos.Configure<ForwardedHeadersOptions>(fh =>
        {
            fh.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
            fh.ForwardLimit = opcoes.LimiteEncaminhamentos;
            fh.KnownProxies.Clear();
            fh.KnownIPNetworks.Clear();
            foreach (var proxy in opcoes.ProxiesConfiaveis)
            {
                if (IPAddress.TryParse(proxy, out var endereco))
                    fh.KnownProxies.Add(endereco);
            }
            foreach (var rede in opcoes.RedesConfiaveis)
            {
                var partes = rede.Split('/', 2);
                if (partes.Length == 2 &&
                    IPAddress.TryParse(partes[0], out var endereco) &&
                    int.TryParse(partes[1], out var prefixo))
                {
                    fh.KnownIPNetworks.Add(new System.Net.IPNetwork(endereco, prefixo));
                }
            }
        });
    }

    private static void ConfigurarCors(IServiceCollection servicos, OpcoesCors opcoes)
    {
        servicos.AddCors(cors =>
        {
            cors.AddPolicy("Padrao", politica =>
            {
                var origens = opcoes.OrigensPermitidas.Count > 0
                    ? opcoes.OrigensPermitidas.ToArray()
                    : ["https://origem-nao-configurada.invalid"];
                politica.WithOrigins(origens)
                    .WithMethods("GET", "POST", "OPTIONS")
                    .WithHeaders("Content-Type", "X-Token-Otimizacao", "Authorization", "Last-Event-ID")
                    .WithExposedHeaders("Retry-After")
                    .SetPreflightMaxAge(TimeSpan.FromMinutes(10));
            });
        });
    }

    private static void ConfigurarRateLimiter(IServiceCollection servicos, OpcoesApiWeb opcoes)
    {
        servicos.AddRateLimiter(opcoesRate =>
        {
            opcoesRate.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            opcoesRate.OnRejected = async (contexto, token) =>
            {
                var http = contexto.HttpContext;
                var config = http.RequestServices.GetRequiredService<OpcoesApiWeb>();
                var ehSse = http.Request.Path.Value?.EndsWith("/eventos", StringComparison.OrdinalIgnoreCase) == true;
                var retry = ehSse ? config.RateLimit.SseRetryAfterSegundos : config.RateLimit.CriacaoRetryAfterSegundos;
                http.Response.Headers.RetryAfter = retry.ToString(System.Globalization.CultureInfo.InvariantCulture);
                http.Response.Headers.CacheControl = "no-store";
                http.Response.ContentType = "application/json; charset=utf-8";
                var json = Estaticos.JsonErro("limite_taxa_excedido", "Limite de requisições excedido para este endereço.");
                await http.Response.WriteAsync(json, Encoding.UTF8, token);
            };
            opcoesRate.AddPolicy("criacao-jobs", contexto =>
            {
                var hash = contexto.RequestServices.GetRequiredService<HashIpServico>().ObterHash(contexto);
                var config = contexto.RequestServices.GetRequiredService<OpcoesApiWeb>().RateLimit;
                return RateLimitPartition.GetFixedWindowLimiter(hash, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = config.CriacaoPermitLimit,
                    Window = TimeSpan.FromSeconds(config.CriacaoJanelaSegundos),
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });
        });
    }
}
