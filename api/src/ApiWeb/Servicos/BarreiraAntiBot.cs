// Ponto de extensão para barreira anti-bot sem login; provedor concreto fica fora desta fase.
namespace ApiWeb.Servicos;

public sealed record ResultadoBarreiraAntiBot(bool Permitido, string? CodigoErro = null);

public interface IBarreiraAntiBot
{
    Task<ResultadoBarreiraAntiBot> ValidarAsync(HttpContext contexto, CancellationToken cancellationToken);
}

public sealed class BarreiraAntiBotDesabilitada : IBarreiraAntiBot
{
    public Task<ResultadoBarreiraAntiBot> ValidarAsync(HttpContext contexto, CancellationToken cancellationToken) =>
        Task.FromResult(new ResultadoBarreiraAntiBot(true));
}
