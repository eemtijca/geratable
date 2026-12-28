// Middlewares globais de exceção, métricas HTTP e Zero-PII.
using System.Text;
using System.Text.Json;
using ApiWeb.Servicos;

namespace ApiWeb.Http;

public sealed class MiddlewareExcecoes
{
    private readonly RequestDelegate _proximo;

    public MiddlewareExcecoes(RequestDelegate proximo)
    {
        _proximo = proximo;
    }

    public async Task InvokeAsync(HttpContext contexto, RegistradorTecnico registrador)
    {
        try
        {
            await _proximo(contexto);
        }
        catch (OperationCanceledException) when (contexto.RequestAborted.IsCancellationRequested)
        {
        }
        catch (Exception)
        {
            registrador.Registrar(new RegistroTecnico
            {
                Evento = "erro_interno",
                Nivel = "error",
                CodigoErro = "erro_interno",
            });
            if (!contexto.Response.HasStarted)
            {
                contexto.Response.Clear();
                contexto.Response.StatusCode = StatusCodes.Status500InternalServerError;
                contexto.Response.ContentType = "application/json; charset=utf-8";
                contexto.Response.Headers.CacheControl = "no-store";
                var json = Estaticos.JsonErro("erro_interno", "Não foi possível concluir a solicitação.");
                await contexto.Response.WriteAsync(json, Encoding.UTF8);
            }
        }
    }
}

public sealed class MiddlewareMetricasHttp
{
    private readonly RequestDelegate _proximo;

    public MiddlewareMetricasHttp(RequestDelegate proximo)
    {
        _proximo = proximo;
    }

    public async Task InvokeAsync(HttpContext contexto, MetricasServico metricas, RegistradorTecnico registrador, HashIpServico hashIp)
    {
        try
        {
            await _proximo(contexto);
        }
        finally
        {
            var status = contexto.Response.StatusCode;
            if (status is 400 or 413 or 429)
            {
                metricas.IncrementarHttp(status);
                object? codigo;
                var codigoErro = status switch
                {
                    413 => "payload_muito_grande",
                    429 => "limite_abuso",
                    _ => "requisicao_invalida",
                };
                if (contexto.Items.TryGetValue("codigoErroTecnico", out codigo) && codigo is string texto && texto.Length > 0)
                    codigoErro = texto;
                registrador.Registrar(new RegistroTecnico
                {
                    Evento = "requisicao_rejeitada",
                    Nivel = "warning",
                    StatusHttp = status,
                    CodigoErro = codigoErro,
                    IpHash = hashIp.ObterHash(contexto),
                });
            }
        }
    }
}

internal static class Estaticos
{
    public static string JsonErro(string codigo, string mensagem)
    {
        return JsonSerializer.Serialize(new RespostaErro(codigo, mensagem), ContratosCompartilhados.ContratoJson.Opcoes);
    }
}
