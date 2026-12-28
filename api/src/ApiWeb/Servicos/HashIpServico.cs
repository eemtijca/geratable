// Correlação de abuso por hash SHA-256 com sal aleatório diário apenas em memória.
using System.Net;
using System.Security.Cryptography;
using System.Text;

namespace ApiWeb.Servicos;

public sealed class HashIpServico
{
    private readonly TimeProvider _relogio;
    private readonly object _trava = new();
    private DateOnly _diaAtual;
    private byte[]? _sal;

    public HashIpServico(TimeProvider relogio)
    {
        _relogio = relogio;
    }

    public string ObterHash(IPAddress? ip)
    {
        var endereco = RedeIp.Normalizar(ip)?.ToString() ?? "desconhecido";
        var sal = ObterSal();
        var bytesIp = Encoding.UTF8.GetBytes(endereco);
        var entrada = new byte[sal.Length + bytesIp.Length];
        sal.CopyTo(entrada, 0);
        bytesIp.CopyTo(entrada, sal.Length);
        var hash = SHA256.HashData(entrada);
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public string ObterHash(HttpContext contexto) =>
        ObterHash(contexto.Connection.RemoteIpAddress);

    private byte[] ObterSal()
    {
        var hoje = DateOnly.FromDateTime(_relogio.GetUtcNow().UtcDateTime);
        lock (_trava)
        {
            if (_sal is null || _diaAtual != hoje)
            {
                _sal = RandomNumberGenerator.GetBytes(32);
                _diaAtual = hoje;
            }
            return _sal;
        }
    }
}
