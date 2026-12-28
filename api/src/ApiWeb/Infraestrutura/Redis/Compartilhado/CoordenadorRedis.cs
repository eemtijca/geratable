// Coordenação atômica da fila, estado, eventos e Pub/Sub no Redis efêmero.
using System.Globalization;
using StackExchange.Redis;
using ContratosCompartilhados;

namespace ApiWeb.Infraestrutura.Redis.Compartilhado;

public sealed class CoordenadorRedis
{
    private readonly IConnectionMultiplexer _conexao;
    private readonly IDatabase _db;
    private readonly ISubscriber _assinante;
    private readonly ChavesRedis _chaves;
    private readonly OpcoesRedis _opcoes;

    public CoordenadorRedis(IConnectionMultiplexer conexao, ChavesRedis chaves, OpcoesRedis opcoes)
    {
        _conexao = conexao;
        _db = conexao.GetDatabase();
        _assinante = conexao.GetSubscriber();
        _chaves = chaves;
        _opcoes = opcoes;
    }

    public ChavesRedis Chaves => _chaves;
    public OpcoesRedis Opcoes => _opcoes;

    private const string LuaBase = """
        local prefixo = ARGV[1]
        local function kjob(id) return prefixo .. ':job:' .. id end
        local function kreq(id) return prefixo .. ':job:' .. id .. ':requisicao' end
        local function kev(id) return prefixo .. ':job:' .. id .. ':eventos' end
        local function kseq(id) return prefixo .. ':job:' .. id .. ':seq' end
        local function kres(id) return prefixo .. ':job:' .. id .. ':resultado' end
        local function kparar(id) return prefixo .. ':job:' .. id .. ':parar' end
        local function kcancelar(id) return prefixo .. ':job:' .. id .. ':cancelar' end
        local function kcanal(id) return prefixo .. ':job:' .. id .. ':canal' end
        local function kip(iphash) return prefixo .. ':ip:' .. iphash .. ':ativo' end
        local function adicionarEvento(id, eventoJson, ttlMs, streamMax)
          local seqKey = kseq(id)
          local evKey = kev(id)
          local jobKey = kjob(id)
          local seq = redis.call('INCR', seqKey)
          local idEv = tostring(seq) .. '-0'
          redis.call('XADD', evKey, 'MAXLEN', tonumber(streamMax), idEv, 'json', eventoJson)
          redis.call('PEXPIRE', evKey, ttlMs)
          redis.call('PEXPIRE', seqKey, ttlMs)
          redis.call('HSET', jobKey, 'ultimoEventoId', idEv)
          redis.call('PEXPIRE', jobKey, ttlMs)
          redis.call('PUBLISH', kcanal(id), idEv .. '\n' .. eventoJson)
          return idEv
        end
        local function limparFila(fila)
          local ids = redis.call('LRANGE', fila, 0, -1)
          for _, id in ipairs(ids) do
            local jobKey = kjob(id)
            if redis.call('EXISTS', jobKey) == 0 or redis.call('HGET', jobKey, 'situacao') ~= 'na_fila' then
              redis.call('LREM', fila, 1, id)
            end
          end
        end
        local function reposicionarFila(fila, ttlMs, streamMax, tempoMedio)
          local ids = redis.call('LRANGE', fila, 0, -1)
          local pos = 0
          for _, id in ipairs(ids) do
            local jobKey = kjob(id)
            if redis.call('EXISTS', jobKey) == 1 and redis.call('HGET', jobKey, 'situacao') == 'na_fila' then
              pos = pos + 1
              local est = pos * tonumber(tempoMedio)
              redis.call('HSET', jobKey, 'posicaoFila', tostring(pos), 'tempoEstimadoEsperaSegundos', tostring(est))
              redis.call('PEXPIRE', jobKey, ttlMs)
              adicionarEvento(id, cjson.encode({evento='posicao_fila', idOtimizacao=id, situacao='na_fila', posicaoFila=pos, tempoEstimadoEsperaSegundos=est}), ttlMs, streamMax)
            else
              redis.call('LREM', fila, 1, id)
            end
          end
          redis.call('PEXPIRE', fila, ttlMs)
          return pos
        end
        """ + "\n";

    private const string ScriptEnfileirar = LuaBase + """
        local id = ARGV[2]
        local iphash = ARGV[3]
        local payload = ARGV[4]
        local tokenhash = ARGV[5]
        local ttlMs = ARGV[6]
        local ttlTravaIp = ARGV[7]
        local maximaPendentes = tonumber(ARGV[8])
        local streamMax = ARGV[9]
        local tempoMedio = ARGV[15]
        local fila = prefixo .. ':fila'
        local jobKey = kjob(id)
        local ipKey = kip(iphash)
        local existente = redis.call('GET', ipKey)
        if existente then
          local jobExistente = kjob(existente)
          local sitExistente = redis.call('EXISTS', jobExistente) == 1 and redis.call('HGET', jobExistente, 'situacao') or false
          if sitExistente and sitExistente ~= 'concluido' and sitExistente ~= 'cancelado' and sitExistente ~= 'erro' and sitExistente ~= 'tempo_esgotado' then
            return {0, 'limitado_por_ip', 0, 0}
          end
          redis.call('DEL', ipKey)
        end
        limparFila(fila)
        local tamanho = redis.call('LLEN', fila)
        if tamanho >= maximaPendentes then
          return {0, 'fila_cheia', tamanho, tonumber(tempoMedio)}
        end
        local pos = tamanho + 1
        local est = pos * tonumber(tempoMedio)
        redis.call('HSET', jobKey,
          'id', id,
          'situacao', 'na_fila',
          'ipHash', iphash,
          'tokenHash', tokenhash,
          'posicaoFila', tostring(pos),
          'tempoEstimadoEsperaSegundos', tostring(est),
          'criadoEm', ARGV[16],
          'paradaSolicitada', '0',
          'qtdTurmas', ARGV[10],
          'qtdProfessores', ARGV[11],
          'qtdEventos', ARGV[12],
          'qtdRegras', ARGV[13],
          'limiteTempoSegundos', ARGV[14])
        redis.call('PEXPIRE', jobKey, ttlMs)
        redis.call('SET', kreq(id), payload, 'PX', ttlMs)
        redis.call('SET', ipKey, id, 'PX', ttlTravaIp)
        redis.call('RPUSH', fila, id)
        redis.call('PEXPIRE', fila, ttlMs)
        adicionarEvento(id, cjson.encode({evento='na_fila', idOtimizacao=id, situacao='na_fila', posicaoFila=pos, tempoEstimadoEsperaSegundos=est}), ttlMs, streamMax)
        return {1, 'ok', pos, est}
        """;

    private const string ScriptRetirarProximo = LuaBase + """
        local ttlMs = ARGV[2]
        local streamMax = ARGV[3]
        local ttlJobAtivoMax = tonumber(ARGV[4])
        local tempoMedio = ARGV[5]
        local iniciadoEm = ARGV[6]
        local graciosidadeWatchdog = tonumber(ARGV[7])
        local fila = prefixo .. ':fila'
        while true do
          local id = redis.call('LPOP', fila)
          if not id then
            return ''
          end
          local jobKey = kjob(id)
          if redis.call('EXISTS', jobKey) == 1 and redis.call('HGET', jobKey, 'situacao') == 'na_fila' then
            if redis.call('EXISTS', kreq(id)) == 1 then
              redis.call('HSET', jobKey, 'situacao', 'executando', 'iniciadoEm', iniciadoEm)
              redis.call('HDEL', jobKey, 'posicaoFila')
              redis.call('PEXPIRE', jobKey, ttlMs)
              local limiteJob = tonumber(redis.call('HGET', jobKey, 'limiteTempoSegundos') or '180')
              local ttlAtivoJob = math.min(ttlJobAtivoMax, (limiteJob + graciosidadeWatchdog + 5) * 1000)
              redis.call('SET', prefixo .. ':job:ativo', id, 'PX', ttlAtivoJob)
              adicionarEvento(id, cjson.encode({evento='executando', idOtimizacao=id, situacao='executando'}), ttlMs, streamMax)
              reposicionarFila(fila, ttlMs, streamMax, tempoMedio)
              return id
            end
          end
        end
        """;

    private const string ScriptCancelar = LuaBase + """
        local id = ARGV[2]
        local ttlMs = ARGV[3]
        local streamMax = ARGV[4]
        local agora = ARGV[5]
        local tempoMedio = ARGV[6]
        local jobKey = kjob(id)
        if redis.call('EXISTS', jobKey) == 0 then
          return {'nao_encontrado', '', ''}
        end
        local sit = redis.call('HGET', jobKey, 'situacao')
        if sit == 'na_fila' then
          local fila = prefixo .. ':fila'
          redis.call('LREM', fila, 0, id)
          redis.call('HSET', jobKey, 'situacao', 'cancelado', 'concluidoEm', agora)
          redis.call('HDEL', jobKey, 'posicaoFila')
          redis.call('DEL', kreq(id))
          redis.call('DEL', kparar(id))
          local iphash = redis.call('HGET', jobKey, 'ipHash')
          if iphash then
            local ipKey = kip(iphash)
            if redis.call('GET', ipKey) == id then redis.call('DEL', ipKey) end
          end
          if redis.call('GET', prefixo .. ':job:ativo') == id then redis.call('DEL', prefixo .. ':job:ativo') end
          adicionarEvento(id, cjson.encode({evento='cancelado', idOtimizacao=id, situacao='cancelado', codigoErro='cancelado_na_fila'}), ttlMs, streamMax)
          redis.call('DEL', kseq(id))
          redis.call('PEXPIRE', jobKey, ttlMs)
          local metricas = prefixo .. ':metricas:execucao'
          redis.call('HINCRBY', metricas, 'execucoesCanceladas', 1)
          redis.call('PEXPIRE', metricas, ttlMs)
          reposicionarFila(fila, ttlMs, streamMax, tempoMedio)
          return {'cancelado_na_fila', 'cancelado', ''}
        elseif sit == 'executando' then
          redis.call('HSET', jobKey, 'paradaSolicitada', '1')
          redis.call('PEXPIRE', jobKey, ttlMs)
          redis.call('SET', kparar(id), '1', 'PX', ttlMs)
          redis.call('PUBLISH', kcancelar(id), id)
          return {'parada_solicitada', 'executando', ''}
        else
          return {'ja_finalizado', sit, ''}
        end
        """;

    private const string ScriptFinalizar = LuaBase + """
        local id = ARGV[2]
        local situacao = ARGV[3]
        local resultadoJson = ARGV[4]
        local codigoErro = ARGV[5]
        local eventoJson = ARGV[6]
        local ttlMs = ARGV[7]
        local streamMax = ARGV[8]
        local agora = ARGV[9]
        local tempoBusca = ARGV[10]
        local jobKey = kjob(id)
        if redis.call('EXISTS', jobKey) == 0 then
          return 0
        end
        local sitAtual = redis.call('HGET', jobKey, 'situacao')
        if sitAtual ~= 'executando' and sitAtual ~= 'na_fila' then
          return 0
        end
        if resultadoJson ~= '' then
          redis.call('SET', kres(id), resultadoJson, 'PX', ttlMs)
        else
          redis.call('DEL', kres(id))
        end
        redis.call('HSET', jobKey, 'situacao', situacao, 'concluidoEm', agora)
        redis.call('HDEL', jobKey, 'posicaoFila')
        if codigoErro ~= '' then
          redis.call('HSET', jobKey, 'codigoErro', codigoErro)
        end
        redis.call('DEL', kreq(id))
        redis.call('DEL', kparar(id))
        local iphash = redis.call('HGET', jobKey, 'ipHash')
        if iphash then
          local ipKey = kip(iphash)
          if redis.call('GET', ipKey) == id then redis.call('DEL', ipKey) end
        end
        if redis.call('GET', prefixo .. ':job:ativo') == id then
          redis.call('DEL', prefixo .. ':job:ativo')
        end
        local metricas = prefixo .. ':metricas:execucao'
        if situacao == 'concluido' then
          redis.call('HINCRBY', metricas, 'execucoesConcluidas', 1)
        elseif situacao == 'cancelado' then
          redis.call('HINCRBY', metricas, 'execucoesCanceladas', 1)
        elseif situacao == 'tempo_esgotado' then
          redis.call('HINCRBY', metricas, 'execucoesTempoEsgotado', 1)
        else
          redis.call('HINCRBY', metricas, 'execucoesErro', 1)
        end
        if tempoBusca ~= '' then
          redis.call('HINCRBY', metricas, 'qtdBuscas', 1)
          redis.call('HINCRBY', metricas, 'somaBuscaMs', tempoBusca)
        end
        redis.call('PEXPIRE', metricas, ttlMs)
        adicionarEvento(id, eventoJson, ttlMs, streamMax)
        redis.call('DEL', kseq(id))
        redis.call('PEXPIRE', jobKey, ttlMs)
        redis.call('PEXPIRE', kev(id), ttlMs)
        if resultadoJson ~= '' then redis.call('PEXPIRE', kres(id), ttlMs) end
        return 1
        """;

    private const string ScriptRegistrarProgresso = LuaBase + """
        local id = ARGV[2]
        local progressoJson = ARGV[3]
        local eventoJson = ARGV[4]
        local ttlMs = ARGV[5]
        local streamMax = ARGV[6]
        local jobKey = kjob(id)
        if redis.call('EXISTS', jobKey) == 0 then
          return ''
        end
        if redis.call('HGET', jobKey, 'situacao') ~= 'executando' then
          return ''
        end
        redis.call('HSET', jobKey, 'ultimoProgressoJson', progressoJson)
        redis.call('PEXPIRE', jobKey, ttlMs)
        return adicionarEvento(id, eventoJson, ttlMs, streamMax)
        """;

    private async Task<RedisResult> ExecutarScriptAsync(string script, params RedisValue[] argumentos)
    {
        return await _db.ScriptEvaluateAsync(script, Array.Empty<RedisKey>(), argumentos);
    }

    public async Task<RespostaEnfileiramento> EnfileirarAsync(
        string id,
        string ipHash,
        string tokenHashHex,
        string requisicaoJson,
        int qtdTurmas,
        int qtdProfessores,
        int qtdEventos,
        int qtdRegras,
        int limiteTempoSegundos,
        int maximaPendentes,
        int ttlTravaIpMs,
        int tempoMedioJobSegundos,
        DateTimeOffset criadoEm)
    {
        var resultado = await ExecutarScriptAsync(
            ScriptEnfileirar,
            _chaves.Prefixo,
            id,
            ipHash,
            requisicaoJson,
            tokenHashHex,
            FormatacaoRedis.Inteiro(_opcoes.TtlMilissegundos),
            FormatacaoRedis.Inteiro(ttlTravaIpMs),
            FormatacaoRedis.Inteiro(maximaPendentes),
            FormatacaoRedis.Inteiro(_opcoes.BufferEventos),
            FormatacaoRedis.Inteiro(qtdTurmas),
            FormatacaoRedis.Inteiro(qtdProfessores),
            FormatacaoRedis.Inteiro(qtdEventos),
            FormatacaoRedis.Inteiro(qtdRegras),
            FormatacaoRedis.Inteiro(limiteTempoSegundos),
            FormatacaoRedis.Inteiro(tempoMedioJobSegundos),
            FormatacaoRedis.Data(criadoEm));

        var itens = (RedisResult[]?)resultado ?? [];
        if (itens.Length < 4) throw new InvalidOperationException("Resposta inesperada do script de enfileiramento.");
        var codigo = (long)itens[0];
        var motivo = (string?)itens[1] ?? string.Empty;
        var posicao = (int)(long)itens[2];
        var estimativa = (int)(long)itens[3];
        if (codigo == 1)
            return new RespostaEnfileiramento(ResultadoEnfileiramento.Enfileirado, posicao, estimativa);
        if (motivo == "limitado_por_ip")
            return new RespostaEnfileiramento(ResultadoEnfileiramento.LimitadoPorIp, 0, estimativa);
        return new RespostaEnfileiramento(ResultadoEnfileiramento.FilaCheia, posicao, estimativa);
    }

    public async Task<string?> RetirarProximoAsync(
        int ttlJobAtivoMs,
        int tempoMedioJobSegundos,
        DateTimeOffset iniciadoEm,
        int graciosidadeWatchdogSegundos)
    {
        var resultado = await ExecutarScriptAsync(
            ScriptRetirarProximo,
            _chaves.Prefixo,
            FormatacaoRedis.Inteiro(_opcoes.TtlMilissegundos),
            FormatacaoRedis.Inteiro(_opcoes.BufferEventos),
            FormatacaoRedis.Inteiro(ttlJobAtivoMs),
            FormatacaoRedis.Inteiro(tempoMedioJobSegundos),
            FormatacaoRedis.Data(iniciadoEm),
            FormatacaoRedis.Inteiro(graciosidadeWatchdogSegundos));
        var texto = resultado.IsNull ? null : resultado.ToString();
        return string.IsNullOrEmpty(texto) ? null : texto;
    }

    public async Task<RespostaCancelamento> CancelarAsync(string id, int tempoMedioJobSegundos, DateTimeOffset agora)
    {
        var resultado = await ExecutarScriptAsync(
            ScriptCancelar,
            _chaves.Prefixo,
            id,
            FormatacaoRedis.Inteiro(_opcoes.TtlMilissegundos),
            FormatacaoRedis.Inteiro(_opcoes.BufferEventos),
            FormatacaoRedis.Data(agora),
            FormatacaoRedis.Inteiro(tempoMedioJobSegundos));
        var itens = (RedisResult[]?)resultado ?? [];
        var tipo = (string?)itens.ElementAtOrDefault(0) ?? "nao_encontrado";
        var situacao = (string?)itens.ElementAtOrDefault(1) ?? string.Empty;
        var resultadoFinal = tipo switch
        {
            "cancelado_na_fila" => ResultadoCancelamento.CanceladoNaFila,
            "parada_solicitada" => ResultadoCancelamento.ParadaSolicitada,
            "ja_finalizado" => ResultadoCancelamento.JaFinalizado,
            _ => ResultadoCancelamento.NaoEncontrado,
        };
        return new RespostaCancelamento(resultadoFinal, situacao, null);
    }

    public async Task<bool> FinalizarAsync(
        string id,
        string situacao,
        string? resultadoJson,
        string? codigoErro,
        string eventoJson,
        int? tempoBuscaMs,
        DateTimeOffset agora)
    {
        var resultado = await ExecutarScriptAsync(
            ScriptFinalizar,
            _chaves.Prefixo,
            id,
            situacao,
            resultadoJson ?? string.Empty,
            codigoErro ?? string.Empty,
            eventoJson,
            FormatacaoRedis.Inteiro(_opcoes.TtlMilissegundos),
            FormatacaoRedis.Inteiro(_opcoes.BufferEventos),
            FormatacaoRedis.Data(agora),
            tempoBuscaMs is null ? string.Empty : FormatacaoRedis.Inteiro(tempoBuscaMs.Value));
        return (long)resultado == 1;
    }

    public async Task<string?> RegistrarProgressoAsync(
        string id,
        ProgressoJob progresso,
        EventoOtimizacao evento)
    {
        var resultado = await ExecutarScriptAsync(
            ScriptRegistrarProgresso,
            _chaves.Prefixo,
            id,
            SerializacaoRedis.Serializar(progresso),
            SerializacaoRedis.Serializar(evento),
            FormatacaoRedis.Inteiro(_opcoes.TtlMilissegundos),
            FormatacaoRedis.Inteiro(_opcoes.BufferEventos));
        var texto = resultado.IsNull ? null : resultado.ToString();
        return string.IsNullOrEmpty(texto) ? null : texto;
    }

    public async Task<EstadoJobRedis?> ObterEstadoAsync(string id)
    {
        var entradas = await _db.HashGetAllAsync(_chaves.Job(id));
        if (entradas.Length == 0) return null;
        var mapa = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entrada in entradas)
        {
            if (entrada.Value.HasValue) mapa[entrada.Name.ToString()] = entrada.Value.ToString();
        }
        string? Obter(string nome) => mapa.TryGetValue(nome, out var v) && v.Length > 0 ? v : null;
        return new EstadoJobRedis
        {
            Id = Obter("id") ?? id,
            Situacao = Obter("situacao") ?? SituacoesJob.Indefinida,
            IpHash = Obter("ipHash"),
            TokenHash = Obter("tokenHash"),
            PosicaoFila = FormatacaoRedis.LerInteiroOpcional(Obter("posicaoFila")),
            TempoEstimadoEsperaSegundos = FormatacaoRedis.LerInteiroOpcional(Obter("tempoEstimadoEsperaSegundos")),
            CriadoEm = FormatacaoRedis.LerData(Obter("criadoEm")),
            IniciadoEm = FormatacaoRedis.LerData(Obter("iniciadoEm")),
            ConcluidoEm = FormatacaoRedis.LerData(Obter("concluidoEm")),
            UltimoProgressoJson = Obter("ultimoProgressoJson"),
            CodigoErro = Obter("codigoErro"),
            ParadaSolicitada = FormatacaoRedis.LerBooleano(Obter("paradaSolicitada")),
            UltimoEventoId = Obter("ultimoEventoId"),
            QtdTurmas = FormatacaoRedis.LerInteiro(Obter("qtdTurmas")),
            QtdProfessores = FormatacaoRedis.LerInteiro(Obter("qtdProfessores")),
            QtdEventos = FormatacaoRedis.LerInteiro(Obter("qtdEventos")),
            QtdRegras = FormatacaoRedis.LerInteiro(Obter("qtdRegras")),
            LimiteTempoSegundos = FormatacaoRedis.LerInteiro(Obter("limiteTempoSegundos"), 180),
        };
    }

    public async Task<bool> ParadaSolicitadaAsync(string id)
    {
        var valor = await _db.StringGetAsync(_chaves.Parar(id));
        if (valor.HasValue && valor.ToString() == "1") return true;
        var estado = await ObterEstadoAsync(id);
        return estado?.ParadaSolicitada == true;
    }

    public async Task<string?> ObterRequisicaoAsync(string id)
    {
        var valor = await _db.StringGetAsync(_chaves.Requisicao(id));
        return valor.HasValue ? valor.ToString() : null;
    }

    public async Task<string?> ObterResultadoAsync(string id)
    {
        var valor = await _db.StringGetAsync(_chaves.Resultado(id));
        return valor.HasValue ? valor.ToString() : null;
    }

    public async Task<IReadOnlyList<EventoArmazenado>> ObterEventosAsync(string id)
    {
        var entradas = await _db.StreamRangeAsync(_chaves.Eventos(id), "-", "+");
        var lista = new List<EventoArmazenado>(entradas.Length);
        foreach (var entrada in entradas)
        {
            var idEvento = entrada.Id.ToString();
            var campoJson = entrada.Values.FirstOrDefault(v => v.Name == "json").Value;
            if (!campoJson.HasValue) continue;
            var seqTexto = idEvento.Split('-', 2)[0];
            if (!long.TryParse(seqTexto, NumberStyles.Integer, CultureInfo.InvariantCulture, out var seq)) continue;
            lista.Add(new EventoArmazenado(idEvento, seq, campoJson.ToString()));
        }
        return lista;
    }

    public async Task<MetricasRedis> ObterMetricasAsync()
    {
        var tarefaFila = _db.ListLengthAsync(_chaves.Fila);
        var tarefaAtivo = _db.KeyExistsAsync(_chaves.JobAtivo);
        var tarefaMetricas = _db.HashGetAllAsync(_chaves.Metricas);
        await Task.WhenAll(tarefaFila, tarefaAtivo, tarefaMetricas);
        var valores = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entrada in await tarefaMetricas)
        {
            if (entrada.Value.HasValue) valores[entrada.Name.ToString()] = entrada.Value.ToString();
        }
        long Ler(string nome) => valores.TryGetValue(nome, out var v) ? FormatacaoRedis.LerLongo(v) : 0;
        var qtdBuscas = Ler("qtdBuscas");
        var soma = Ler("somaBuscaMs");
        var media = qtdBuscas > 0 ? (double)soma / qtdBuscas : 0;
        return new MetricasRedis(
            (int)await tarefaFila,
            await tarefaAtivo,
            Ler("execucoesConcluidas"),
            Ler("execucoesCanceladas"),
            Ler("execucoesTempoEsgotado"),
            Ler("execucoesErro"),
            media);
    }

    public async Task<bool> PingAsync()
    {
        await _db.PingAsync();
        return true;
    }

    public async Task<AssinaturaRedis> AssinarAsync(string canal, Action<string> aoReceber)
    {
        var canalRedis = RedisChannel.Literal(canal);
        Action<RedisChannel, RedisValue> manipulador = (_, valor) =>
        {
            if (valor.HasValue) aoReceber(valor.ToString());
        };
        await _assinante.SubscribeAsync(canalRedis, manipulador);
        return new AssinaturaRedis(_assinante, canalRedis, manipulador);
    }

    public string CanalEventos(string id) => _chaves.Canal(id);
    public string CanalCancelamento(string id) => _chaves.Cancelar(id);
}

public sealed class AssinaturaRedis : IAsyncDisposable
{
    private readonly ISubscriber _assinante;
    private readonly RedisChannel _canal;
    private readonly Action<RedisChannel, RedisValue> _manipulador;
    private int _desinscrito;

    internal AssinaturaRedis(ISubscriber assinante, RedisChannel canal, Action<RedisChannel, RedisValue> manipulador)
    {
        _assinante = assinante;
        _canal = canal;
        _manipulador = manipulador;
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _desinscrito, 1) == 1) return;
        try
        {
            await _assinante.UnsubscribeAsync(_canal, _manipulador);
        }
        catch (Exception)
        {
            // A conexão pode já estar encerrada durante o desligamento.
        }
    }
}
