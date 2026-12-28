// Convenção única de chaves do Redis efêmero do GeraTable.
namespace ApiWeb.Infraestrutura.Redis.Compartilhado;

public sealed class ChavesRedis
{
    public ChavesRedis(string prefixo)
    {
        if (string.IsNullOrWhiteSpace(prefixo))
            throw new ArgumentException("Prefixo de chaves obrigatório.", nameof(prefixo));
        Prefixo = prefixo;
    }

    public string Prefixo { get; }

    public string Fila => $"{Prefixo}:fila";
    public string Job(string id) => $"{Prefixo}:job:{id}";
    public string Requisicao(string id) => $"{Prefixo}:job:{id}:requisicao";
    public string Eventos(string id) => $"{Prefixo}:job:{id}:eventos";
    public string Sequencia(string id) => $"{Prefixo}:job:{id}:seq";
    public string Resultado(string id) => $"{Prefixo}:job:{id}:resultado";
    public string Parar(string id) => $"{Prefixo}:job:{id}:parar";
    public string Cancelar(string id) => $"{Prefixo}:job:{id}:cancelar";
    public string Canal(string id) => $"{Prefixo}:job:{id}:canal";
    public string IpAtivo(string ipHash) => $"{Prefixo}:ip:{ipHash}:ativo";
    public string JobAtivo => $"{Prefixo}:job:ativo";
    public string Metricas => $"{Prefixo}:metricas:execucao";
    public string PadraoTodasAsChaves => $"{Prefixo}:*";
}
