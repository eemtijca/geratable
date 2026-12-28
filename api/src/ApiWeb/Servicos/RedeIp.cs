// Comparação de endereços IP e redes CIDR sem registrar IP em texto claro.
using System.Net;
using System.Net.Sockets;

namespace ApiWeb.Servicos;

public static class RedeIp
{
    public static IPAddress? Normalizar(IPAddress? ip)
    {
        if (ip is null) return null;
        return ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip;
    }

    public static bool Pertence(IPAddress? ip, IEnumerable<string> redes)
    {
        var endereco = Normalizar(ip);
        if (endereco is null) return false;
        foreach (var rede in redes)
        {
            if (string.IsNullOrWhiteSpace(rede)) continue;
            var partes = rede.Trim().Split('/', 2);
            if (!IPAddress.TryParse(partes[0], out var baseRede)) continue;
            baseRede = Normalizar(baseRede)!;
            var prefixo = baseRede.GetAddressBytes().Length * 8;
            if (partes.Length == 2 &&
                (!int.TryParse(partes[1], out prefixo) || prefixo < 0 || prefixo > baseRede.GetAddressBytes().Length * 8))
            {
                continue;
            }
            if (endereco.AddressFamily != baseRede.AddressFamily) continue;
            if (Contem(baseRede, endereco, prefixo)) return true;
        }
        return false;
    }

    private static bool Contem(IPAddress rede, IPAddress endereco, int prefixo)
    {
        var bytesRede = rede.GetAddressBytes();
        var bytesEndereco = endereco.GetAddressBytes();
        var bytesCompletos = prefixo / 8;
        var bitsRestantes = prefixo % 8;
        for (var i = 0; i < bytesCompletos; i++)
        {
            if (bytesRede[i] != bytesEndereco[i]) return false;
        }
        if (bitsRestantes == 0) return true;
        var mascara = (byte)(0xFF << (8 - bitsRestantes));
        return (bytesRede[bytesCompletos] & mascara) == (bytesEndereco[bytesCompletos] & mascara);
    }
}
