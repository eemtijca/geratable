// Leitura limitada do corpo HTTP antes de qualquer desserialização JSON.
using System.Buffers;
using System.Text;
using ApiWeb.Configuracao;

namespace ApiWeb.Http;

public sealed record ResultadoCorpo(string? Json, int StatusErro, string? CodigoErro, string? Mensagem);

public static class CorpoRequisicao
{
    public static async Task<ResultadoCorpo> LerJsonAsync(HttpContext contexto, OpcoesLimites limites)
    {
        var limite = limites.MaxCorpoBytes;
        if (contexto.Request.ContentLength is long tamanho && tamanho > limite)
        {
            return new ResultadoCorpo(null, StatusCodes.Status413PayloadTooLarge, "payload_muito_grande",
                "O corpo da requisição excede o limite de 2 MB.");
        }
        var buffer = ArrayPool<byte>.Shared.Rent(16 * 1024);
        using var memoria = new MemoryStream();
        try
        {
            while (true)
            {
                var lidos = await contexto.Request.Body.ReadAsync(buffer.AsMemory(0, buffer.Length), contexto.RequestAborted);
                if (lidos == 0) break;
                if (memoria.Length + lidos > limite)
                {
                    return new ResultadoCorpo(null, StatusCodes.Status413PayloadTooLarge, "payload_muito_grande",
                        "O corpo da requisição excede o limite de 2 MB.");
                }
                memoria.Write(buffer, 0, lidos);
            }
            if (memoria.Length == 0)
            {
                return new ResultadoCorpo(null, StatusCodes.Status400BadRequest, "json_invalido",
                    "O corpo da requisição deve conter um JSON válido.");
            }
            try
            {
                var json = new UTF8Encoding(false, true).GetString(memoria.GetBuffer(), 0, (int)memoria.Length);
                return new ResultadoCorpo(json, 0, null, null);
            }
            catch (DecoderFallbackException)
            {
                return new ResultadoCorpo(null, StatusCodes.Status400BadRequest, "json_invalido",
                    "O corpo da requisição deve usar UTF-8 válido.");
            }
        }
        catch (BadHttpRequestException ex) when (ex.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            return new ResultadoCorpo(null, StatusCodes.Status413PayloadTooLarge, "payload_muito_grande",
                "O corpo da requisição excede o limite de 2 MB.");
        }
        catch (BadHttpRequestException)
        {
            return new ResultadoCorpo(null, StatusCodes.Status400BadRequest, "requisicao_invalida",
                "Não foi possível ler o corpo da requisição.");
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }
    }
}
