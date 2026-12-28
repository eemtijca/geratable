// Construção segura da conexão StackExchange.Redis sem logar credenciais.
using StackExchange.Redis;

namespace ApiWeb.Infraestrutura.Redis.Compartilhado;

public static class ConexaoRedis
{
    public static ConfigurationOptions CriarConfiguracao(OpcoesRedis opcoes, string cliente)
    {
        opcoes.Validar();
        var config = new ConfigurationOptions
        {
            AbortOnConnectFail = false,
            ConnectTimeout = opcoes.TimeoutMs,
            SyncTimeout = opcoes.TimeoutMs,
            AsyncTimeout = opcoes.TimeoutMs,
            ConnectRetry = 2,
            KeepAlive = 30,
            ClientName = cliente,
            DefaultDatabase = 0,
        };
        config.EndPoints.Add(opcoes.Host, opcoes.Porta);
        if (!string.IsNullOrEmpty(opcoes.Senha))
            config.Password = opcoes.Senha;
        if (opcoes.UsarSsl)
            config.Ssl = true;
        return config;
    }

    public static IConnectionMultiplexer Conectar(OpcoesRedis opcoes, string cliente)
    {
        return ConnectionMultiplexer.Connect(CriarConfiguracao(opcoes, cliente));
    }

    public static async Task<IConnectionMultiplexer> ConectarAsync(OpcoesRedis opcoes, string cliente)
    {
        return await ConnectionMultiplexer.ConnectAsync(CriarConfiguracao(opcoes, cliente));
    }
}
