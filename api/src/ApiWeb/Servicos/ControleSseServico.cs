// Limites nativos de conexões SSE simultâneas por IP e globais.
using System.Threading.RateLimiting;
using ApiWeb.Configuracao;

namespace ApiWeb.Servicos;

public sealed class ControleSseServico : IDisposable
{
    private sealed class EntradaIp
    {
        public required ConcurrencyLimiter Limitador { get; init; }
        public int Usos { get; set; }
    }

    private readonly ConcurrencyLimiter _global;
    private readonly int _porIp;
    private readonly object _trava = new();
    private readonly Dictionary<string, EntradaIp> _ips = new(StringComparer.Ordinal);
    private readonly MetricasServico _metricas;

    public ControleSseServico(OpcoesApiWeb opcoes, MetricasServico metricas)
    {
        _porIp = opcoes.RateLimit.SsePorIp;
        _metricas = metricas;
        _global = new ConcurrencyLimiter(new ConcurrencyLimiterOptions
        {
            PermitLimit = opcoes.RateLimit.SseGlobais,
            QueueLimit = 0,
        });
    }

    public RateLimitLease TentarAdquirir(string ipHash)
    {
        var leaseGlobal = _global.AttemptAcquire(1);
        if (!leaseGlobal.IsAcquired)
        {
            leaseGlobal.Dispose();
            return new LeaseNegado();
        }
        EntradaIp entrada;
        lock (_trava)
        {
            if (!_ips.TryGetValue(ipHash, out entrada!))
            {
                entrada = new EntradaIp
                {
                    Limitador = new ConcurrencyLimiter(new ConcurrencyLimiterOptions
                    {
                        PermitLimit = _porIp,
                        QueueLimit = 0,
                    }),
                };
                _ips[ipHash] = entrada;
            }
            entrada.Usos++;
        }
        var leaseIp = entrada.Limitador.AttemptAcquire(1);
        if (!leaseIp.IsAcquired)
        {
            leaseIp.Dispose();
            DevolverEntrada(ipHash, entrada);
            leaseGlobal.Dispose();
            return new LeaseNegado();
        }
        _metricas.IncrementarConexoesSse();
        return new LeaseSse(leaseGlobal, leaseIp, () =>
        {
            _metricas.DecrementarConexoesSse();
            DevolverEntrada(ipHash, entrada);
        });
    }

    private void DevolverEntrada(string ipHash, EntradaIp entrada)
    {
        lock (_trava)
        {
            entrada.Usos--;
            if (entrada.Usos <= 0 && _ips.TryGetValue(ipHash, out var atual) && ReferenceEquals(atual, entrada))
            {
                _ips.Remove(ipHash);
                entrada.Limitador.Dispose();
            }
        }
    }

    public void Dispose()
    {
        lock (_trava)
        {
            foreach (var entrada in _ips.Values) entrada.Limitador.Dispose();
            _ips.Clear();
        }
        _global.Dispose();
    }

    private sealed class LeaseNegado : RateLimitLease
    {
        public override bool IsAcquired => false;
        public override IEnumerable<string> MetadataNames => Array.Empty<string>();
        public override bool TryGetMetadata(string metadataName, out object? metadata)
        {
            metadata = null;
            return false;
        }
        protected override void Dispose(bool disposing)
        {
        }
    }

    private sealed class LeaseSse : RateLimitLease
    {
        private readonly RateLimitLease _global;
        private readonly RateLimitLease _ip;
        private Action? _aoLiberar;
        private int _liberado;

        public LeaseSse(RateLimitLease global, RateLimitLease ip, Action aoLiberar)
        {
            _global = global;
            _ip = ip;
            _aoLiberar = aoLiberar;
        }

        public override bool IsAcquired => true;
        public override IEnumerable<string> MetadataNames => Array.Empty<string>();
        public override bool TryGetMetadata(string metadataName, out object? metadata)
        {
            metadata = null;
            return false;
        }

        protected override void Dispose(bool disposing)
        {
            if (Interlocked.Exchange(ref _liberado, 1) == 1) return;
            _ip.Dispose();
            _aoLiberar?.Invoke();
            _aoLiberar = null;
            _global.Dispose();
        }
    }
}
