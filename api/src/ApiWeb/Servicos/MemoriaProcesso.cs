// Leitura de RSS no Linux sem depender de diagnósticos detalhados.
using System.Diagnostics;
using System.Globalization;

namespace ApiWeb.Servicos;

public static class MemoriaProcesso
{
    public static double ObterRssMbAtual()
    {
        var pid = Environment.ProcessId;
        var rss = LerRssMb(pid);
        if (rss > 0) return rss;
        try
        {
            using var processo = Process.GetCurrentProcess();
            return processo.WorkingSet64 / (1024.0 * 1024.0);
        }
        catch (Exception)
        {
            return 0;
        }
    }

    public static double LerRssMb(int pid)
    {
        try
        {
            var linhas = File.ReadLines($"/proc/{pid}/status");
            foreach (var linha in linhas)
            {
                if (!linha.StartsWith("VmRSS:", StringComparison.Ordinal)) continue;
                var partes = linha.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (partes.Length >= 2 && double.TryParse(partes[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var kb))
                    return kb / 1024.0;
            }
        }
        catch (Exception)
        {
        }
        return 0;
    }
}
