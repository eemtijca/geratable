# Contrato HTTP, SSE e Redis da Fase 4

Este documento registra o contrato operacional implementado na Fase 4 entre `ApiWeb`, `TrabalhadorOtimizacao`, `MotorCli`, Redis 7 volátil e os clientes HTTP/SSE. O contrato `.grade.json` v1 (`RequisicaoOtimizacao` e `ResultadoOtimizacao`) permanece congelado e inalterado; os DTOs deste documento são envelopes de transporte internos da API.

## Rotas HTTP

Todas as respostas de erro usam `Content-Type: application/json; charset=utf-8`, sem stack trace, sem eco do corpo e com `Cache-Control: no-store`.

### `POST /api/otimizacoes`

Recebe `RequisicaoOtimizacao` estrito (`ContratoJson.Ler<RequisicaoOtimizacao>`) após leitura limitada a **2 MB** (`Limites:MaxCorpoBytes`, máximo fixo de 2.097.152 bytes).

Barreiras aplicadas antes do enfileiramento:

1. limite de corpo antes da desserialização (`413 payload_muito_grande`);
2. JSON válido, profundidade máxima 16, sem campos desconhecidos, sem `null` e com `versaoEsquema == 1` (`400`);
3. rejeição de token em query string;
4. normalização operacional de `opcoesOtimizador.limiteTempoSegundos`:
   - campo ausente ou valor maior que `Tempo:LimiteTempoMaximoSegundos` (padrão 180) é ajustado para o teto do servidor;
   - valor `<= 0`, decimal, texto ou outro tipo inválido é rejeitado com `400 limite_tempo_invalido`;
5. tetos semânticos configuráveis (`Limites`) antes da validação referencial: `60` turmas, `150` professores, `6` turnos, `15` tempos por turno, `1.500` eventos e `100` regras personalizadas (`400 limite_semantico_excedido`);
6. `ValidadorContrato.Validar` completo (`400 validacao`);
7. `POST` é sujeito ao rate limit de criação por IP (padrão: 3 requisições a cada 10 minutos, configurável), ao ponto de extensão `IBarreiraAntiBot` (implementação padrão desabilitada nesta fase, sem provedor externo) e aos limites atômicos no Redis: 1 job ativo/na fila por IP e 10 jobs pendentes na fila global.

Resposta `202 Accepted`:

```json
{
  "idOtimizacao": "32 caracteres hexadecimais aleatórios de 128 bits",
  "tokenAcesso": "token efêmero de 128 bits em base64url, entregue somente nesta resposta",
  "situacao": "na_fila",
  "posicaoFila": 1,
  "tempoEstimadoEsperaSegundos": 120,
  "urls": {
    "eventos": "/api/otimizacoes/{id}/eventos",
    "consulta": "/api/otimizacoes/{id}",
    "parada": "/api/otimizacoes/{id}/parar"
  }
}
```

O token efêmero nunca é armazenado em texto claro: o Redis recebe somente seu SHA-256 hexadecimal. O servidor nunca aceita `threads` do cliente; o trabalhador sempre executa o `MotorCli` com `--threads 4` (configurável apenas em testes) e com o limite de tempo já saneado.

### `GET /api/otimizacoes/{id}/eventos`

Stream SSE nativo (`text/event-stream; charset=utf-8`) com `Cache-Control: no-cache, no-store, no-transform`, `X-Accel-Buffering: no` e buffering desativado na resposta.

- Autenticação: cabeçalho `X-Token-Otimizacao: <token>` ou `Authorization: Bearer <token>`. Token em query string (`token`, `tokenAcesso`, `access_token`) é rejeitado com `400 token_em_query_proibido`.
- Token ausente ou inválido: `401`; ID inexistente ou expirado: `404`.
- Reconexão: o cliente envia `Last-Event-ID` com o ID SSE recebido (`<sequencia>-0`); o servidor reenvia os eventos do Stream Redis posteriores ao ID e continua no Pub/Sub. Um `Last-Event-ID` inválido retorna `400 last_event_id_invalido`.
- Heartbeats: comentários SSE `: heartbeat` a cada `Sse:HeartbeatSegundos` (padrão 15 s). O servidor envia `retry: <Sse:RetryMs>` no início.
- Conexões simultâneas: padrão de 3 conexões por IP e teto global configurável (`RateLimit:SsePorIp`, `RateLimit:SseGlobais`); excedente retorna `429 limite_sse_excedido` com `Retry-After`.
- Encerramento: o stream termina e fecha a resposta assim que o evento terminal (`concluido`, `cancelado`, `erro` ou `tempo_esgotado`) é entregue. O resultado é anexado ao evento terminal quando existir.

Formato de cada evento:

```text
id: 7-0
event: progresso
data: {"evento":"progresso","idOtimizacao":"...","situacao":"executando","tempoMs":932.2,"numeroSolucao":3,"objetivo":32882,"melhorLimite":1280,"folgaRelativa":0.96,"janelasTotais":161,"estagioPerturbacao":2}
```

Eventos possíveis:

| Evento | Quando ocorre | Campos principais |
| :--- | :--- | :--- |
| `na_fila` | Job enfileirado | `posicaoFila`, `tempoEstimadoEsperaSegundos` |
| `posicao_fila` | Fila andou (dequeue ou cancelamento) | nova `posicaoFila`, nova estimativa |
| `executando` | Trabalhador retirou o job | `situacao: "executando"` |
| `progresso` | Callback NDJSON do `MotorCli` | `tempoMs`, `numeroSolucao`, `objetivo`, `melhorLimite`, `folgaRelativa`, `janelasTotais`, `estagioPerturbacao` |
| `concluido` | `MotorCli` terminou com solução viável/ótima ou inviável | `resultado`, tempos e pico de RAM |
| `cancelado` | Parada graciosa, cancelamento na fila ou encerramento forçado | `resultado` quando houver; `codigoErro` |
| `tempo_esgotado` | `tempo_esgotado_sem_solucao` ou watchdog | `resultado` quando houver; `codigoErro` (`watchdog` quando forçado) |
| `erro` | Falha técnica, motor ausente ou expiração do stream | `codigoErro` técnico fechado |

### `GET /api/otimizacoes/{id}`

Snapshot instantâneo para retomada (especialmente mobile após segundo plano), autenticado pelo mesmo token por cabeçalho. Retorna `idOtimizacao`, `situacao`, `posicaoFila` (quando pendente), `tempoEstimadoEsperaSegundos`, carimbos `criadoEm`/`iniciadoEm`/`concluidoEm`, `paradaSolicitada`, `ultimoProgresso`, `resultado` (quando disponível) e `codigoErro`. Campos ausentes são omitidos; nunca há `null`.

### `POST /api/otimizacoes/{id}/parar`

Autenticado pelo mesmo token por cabeçalho e idempotente:

- job `na_fila`: removido imediatamente da fila, marcado `cancelado`, payload apagado, trava de IP liberada e evento terminal `cancelado` publicado (`codigoErro = cancelado_na_fila`);
- job `executando`: grava flag de parada e publica no canal de cancelamento do job; o trabalhador envia `SIGTERM` ao `MotorCli` e aguarda o resultado cancelado;
- job já terminal: retorna `202` com a situação atual sem duplicar evento.

Resposta `202 Accepted` com `idOtimizacao`, `situacao` e `paradaSolicitada`.

### `GET /saude`

Verifica conectividade com o Redis (com tempo limite curto) e retorna `200 {"estado":"saudavel"}` ou `503 {"estado":"indisponivel"}`, sem versões de infraestrutura nem detalhes de exceção.

### `GET /metricas`

Restrito às redes/IPs configurados em `Metricas:RedesPermitidas` (padrão: loopback e redes privadas RFC 1918); fora delas retorna `403 acesso_restrito`. Expõe apenas agregados técnicos:

`tamanhoFila`, `jobAtivo`, `conexoesSseAtivas`, `http400`, `http413`, `http429`, `execucoesConcluidas`, `execucoesCanceladas`, `execucoesTempoEsgotado`, `execucoesErro`, `tempoMedioBuscaMs` e `ramApiWebMb`.

## Topologia de chaves e TTL do Redis

O prefixo padrão é `geratable` (`Redis:PrefixoChaves`). Todas as chaves criadas por qualquer script recebem `PEXPIRE`/`SET PX` com TTL máximo de **900 segundos** (`Redis:TtlSegundos`), inclusive chaves de trava, histórico, resultado e contadores agregados de métricas. `Redis:TtlSegundos` aceita valores menores em testes e rejeita valores acima de 900.

| Chave | Conteúdo | Expiração |
| :--- | :--- | :--- |
| `gt:fila` | Lista FIFO de IDs pendentes | `TtlSegundos` renovado em cada operação de fila |
| `gt:job:{id}` | Hash enxuto: situação, `ipHash`, `tokenHash`, posição, timestamps, último progresso, contagens agregadas, limite saneado e código de erro | `TtlSegundos` |
| `gt:job:{id}:requisicao` | `RequisicaoOtimizacao` JSON | **Apagada atomicamente no término** (concluído, cancelado, erro ou tempo esgotado) |
| `gt:job:{id}:eventos` | Redis Stream limitado por `Redis:BufferEventos` com campo `json` e ID `{sequencia}-0` | `TtlSegundos` |
| `gt:job:{id}:seq` | Contador sequencial crescente por job | `TtlSegundos`; removido no evento terminal |
| `gt:job:{id}:resultado` | `ResultadoOtimizacao` JSON | `TtlSegundos` a partir do término |
| `gt:job:{id}:parar` | Flag persistente de parada para evitar corrida | `TtlSegundos`; removida no término |
| `gt:job:{id}:cancelar` | Canal Pub/Sub de cancelamento | Sem armazenamento (Pub/Sub) |
| `gt:job:{id}:canal` | Canal Pub/Sub de eventos SSE | Sem armazenamento (Pub/Sub) |
| `gt:ip:{ipHash}:ativo` | ID do job ativo/na fila do IP | TTL defensivo de no máximo 15 min; padrão `min(TTL, LimiteTempoMaximo + 30 s)` |
| `gt:job:ativo` | ID do job em execução | TTL defensivo `min(TTL, limiteDoJob + WatchdogGraciosidade + 5 s)` |
| `gt:metricas:execucao` | Contadores agregados de execução e soma de buscas | `TtlSegundos` renovado a cada término |

Operações críticas são atômicas em Lua: enfileirar (limpa entradas expiradas, valida trava de IP e teto global, grava payload/estado, posição e TTL), retirar próximo (marca `executando`, atualiza `gt:job:ativo`, reposiciona a fila e publica `posicao_fila`), cancelar, registrar progresso e finalizar (grava resultado, apaga payload e flag, libera IP, atualiza métricas, grava evento terminal no Stream e publica no Pub/Sub, remove `seq`).

### Encerramento e watchdog

| Origem | Situação final | Evento | Código técnico |
| :--- | :--- | :--- | :--- |
| `MotorCli` com `otimo`, `viavel` ou `inviavel` | `concluido` | `concluido` | — |
| `MotorCli` com `cancelado` após `SIGTERM` | `cancelado` | `cancelado` | — |
| `MotorCli` com `tempo_esgotado_sem_solucao` | `tempo_esgotado` | `tempo_esgotado` | — |
| Watchdog de execução excedido | `tempo_esgotado` | `tempo_esgotado` | `watchdog` |
| Janela de graça pós-`SIGTERM` de cancelamento excedida | `cancelado` | `cancelado` | `cancelamento_forcado` |
| Cancelamento de job ainda na fila | `cancelado` | `cancelado` | `cancelado_na_fila` |
| Erro de contrato, motor ausente, `MotorCli` sem resultado | `erro` | `erro` | código técnico fechado |

## Trabalhador e `MotorCli` sem disco

O `TrabalhadorOtimizacao` consome **um job por vez** e lança o `MotorCli` com `Process` (`UseShellExecute=false`), passando a `RequisicaoOtimizacao` exclusivamente por `stdin` e encerrando explicitamente o `StandardInput` ao final da escrita. As leituras de `stdout` (NDJSON) e `stderr` ocorrem em tarefas assíncronas concorrentes com a escrita, evitando deadlock nos buffers de 64 KB do Linux mesmo nos maiores payloads/resultados. O `stderr` é apenas drenado, sem logar conteúdo livre.

O resultado completo chega no evento NDJSON `concluido` pelo campo `resultadoNoEvento` (flag existente `--resultado-no-evento`), sem `--saida`, sem `--arquivo-parada` e sem arquivos temporários. O pico de memória registrado no log técnico vem de `resultado.metricas.picoMemoriaMb` ou do campo `picoMemoriaMb` do evento `concluido` capturado antes do encerramento do processo; no watchdog sem resultado, lê-se o RSS de `/proc/<pid>/status` antes do `Kill(entireProcessTree: true)`.

O trabalhador assina o canal `gt:job:{id}:cancelar` antes de verificar a flag persistente de parada e iniciar o processo. Ao receber cancelamento, envia `SIGTERM` ao PID filho (P/Invoke `kill` no Linux), acionando o `StopSearch()` do `MotorCli`; se a janela de graça expirar, encerra a árvore à força. O watchdog de execução usa `limiteTempoSegundos + Motor:WatchdogGraciosidadeSegundos` (padrão 15 s) e, ao encerrar, aguarda `WaitForExitAsync`, drena as tarefas de pipe e descarta o `Process` para não deixar zumbis.

## Observabilidade Zero-PII

`ApiWeb` e `TrabalhadorOtimizacao` emitem linhas JSON por um registrador técnico com uma lista fechada de campos:

`timestamp`, `evento`, `nivel`, `idOtimizacao`, `situacao`, `tempoFilaMs`, `tempoMontagemMs`, `tempoBuscaMs`, `tempoTotalMs`, `picoMemoriaMb`, `qtdTurmas`, `qtdProfessores`, `qtdEventos`, `qtdRegras`, `codigoErro`, `ipHash`, `statusHttp`.

Os provedores de log padrão do ASP.NET/Worker são desligados; exceções nunca são registradas com mensagem ou stack trace. `ipHash` é SHA-256 de `sal aleatório de 32 bytes mantido somente em memória + IP`, com rotação diária UTC; o IP em texto claro nunca é registrado. Tokens efêmeros, payloads JSON, nomes de escola, turmas, professores, disciplinas e rótulos de regras nunca são registrados.

## Configuração e ambiente

A configuração é ligada com `GERATABLE_` como prefixo de variáveis de ambiente, usando `__` para separar seções (`GERATABLE_Redis__Host`, `GERATABLE_Redis__Senha`, etc.). Senhas e tokens não são registrados.

### `ApiWeb`

| Seção | Chaves e padrões |
| :--- | :--- |
| `Redis` | `Host=localhost`, `Porta=6379`, `Senha=`, `UsarSsl=false`, `TtlSegundos=900` (1..900), `PrefixoChaves=geratable`, `TimeoutMs=3000`, `BufferEventos=200` |
| `Fila` | `MaximaPendentes=10`, `TempoMedioJobSegundos=120`, `RetryAfterPadraoSegundos=60` |
| `Limites` | `MaxTurmas=60`, `MaxProfessores=150`, `MaxTurnos=6`, `MaxTemposPorTurno=15`, `MaxEventos=1500`, `MaxRegras=100`, `MaxCorpoBytes=2097152` |
| `Tempo` | `LimiteTempoMaximoSegundos=180` (1..180), `TtlTravaIpSegundos` opcional |
| `RateLimit` | `CriacaoPermitLimit=3`, `CriacaoJanelaSegundos=600`, `CriacaoRetryAfterSegundos=600`, `SsePorIp=3`, `SseGlobais=30`, `SseRetryAfterSegundos=5` |
| `Sse` | `HeartbeatSegundos=15`, `RetryMs=3000` |
| `Proxy` | `ProxiesConfiaveis` (padrão `127.0.0.1`, `::1`), `RedesConfiaveis`, `LimiteEncaminhamentos=1` |
| `Cors` | `OrigensPermitidas` (lista explícita; `*` é rejeitado na inicialização) |
| `Metricas` | `RedesPermitidas` (padrão loopback + RFC 1918) |

### `TrabalhadorOtimizacao`

Além de `Redis` e `Fila`, configura `Motor`: `Executavel=dotnet`, `CaminhoDll=MotorCli.dll`, `Threads=4` (1..4; produção usa 4), `WatchdogGraciosidadeSegundos=15`, `CancelamentoGraciosidadeSegundos=5`, `IntervaloPollingMs=100`, `LimiteTempoMaximoSegundos=180`.

O pacote NuGet `StackExchange.Redis` está fixado em **3.6.0** (compatível com `net10.0`), com dependências transitivas fixadas pelo restore; `ApiWeb` e `TrabalhadorOtimizacao` não referenciam `MotorOtimizacao` nem `Google.OrTools`. O projeto `ApiWeb` configura explicitamente Workstation GC (`ServerGarbageCollection=false`).
