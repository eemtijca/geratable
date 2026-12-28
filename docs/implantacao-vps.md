# Implantação na VPS compartilhada

## Status e escopo

Guia estrutural de implantação do GeraTable em uma VPS escolar compartilhada. A infraestrutura executável, os Dockerfiles endurecidos, o proxy reverso e o `docker-compose.yml` serão construídos e validados na Fase 8. Este documento fixa as premissas e o checklist obrigatório que qualquer implementação futura deve cumprir.

A VPS hospeda outros sistemas da escola. O GeraTable não pode consumir recursos de forma que provoque *OOM Killer*, *CPU throttling* ou degradação de I/O para os demais serviços.

## Premissas da VPS

| Recurso | Total da VPS | Reserva máxima do GeraTable | Margem preservada |
| :--- | ---: | ---: | ---: |
| vCPUs | 8 | 4,75 | pelo menos 3,25 |
| RAM | 16 GB | ~4,5 GB em pico | pelo menos 11,4 GB |

Orçamento por serviço:

| Serviço | vCPU | RAM | Observações |
| :--- | ---: | ---: | :--- |
| Web estática servida pelo proxy | ~0 | ~20 MB | Sem processo Node em produção. |
| `ApiWeb` | 0,5 | 256 MB | Workstation GC; alvo operacional abaixo de 150 MB. |
| Redis 7 | 0,25 | 256 MB | Teto de 200 MB com LRU; somente memória. |
| `TrabalhadorOtimizacao` + `MotorCli` | 4,0 | 4 GB | 1 job por vez, 4 threads, prioridade baixa, sem swap. |

O limite de 4 vCPUs e 4 GB do trabalhador é um teto rígido, não uma meta média. O `MotorCli` deve ser encerrado ao final de cada tarefa para que 100% da memória C++ seja devolvida ao Linux.

## Topologia de contêineres e redes

```mermaid
flowchart LR
  Internet -->|HTTPS 443| Proxy
  Proxy -->|estático| Web[web estático]
  Proxy -->|HTTP interno| Api[ApiWeb]
  Api -->|rede privada| Redis[(Redis sem disco)]
  Redis -->|rede privada| Worker[TrabalhadorOtimizacao]
  Worker -->|subprocesso| Motor[MotorCli]
  Proxy -.->|SSE sem buffering| Api
```

Redes e exposição:

- Apenas o proxy publica portas para a rede externa, idealmente 80 e 443.
- `ApiWeb` não precisa de porta pública; pode ficar em rede interna acessível apenas pelo proxy.
- Redis e `TrabalhadorOtimizacao` ficam em rede Docker privada, sem portas publicadas.
- O Redis exige senha, mesmo em rede privada.
- O `MotorCli` é um subprocesso descartável do trabalhador, não um contêiner ou serviço residente com porta.
- Não há banco de dados persistente, volume de projetos escolares ou volume de fila.
- Arquivos estáticos da web são gerados no build e servidos pelo proxy.

## Proxy reverso e SSE

Requisitos obrigatórios do proxy:

- HTTPS obrigatório, com HSTS e redirecionamento de HTTP para HTTPS.
- CORS restrito ao domínio oficial da aplicação.
- Cabeçalhos de segurança e CSP enxuta para os arquivos estáticos.
- Limite rígido de corpo de requisição de **2 MB**, tanto no proxy quanto na API.
- Buffering desativado **somente** na rota SSE. As demais rotas mantêm buffering normal.
- Timeouts compatíveis com o teto de otimização de 180 segundos e com a reconexão do stream, sem manter conexão indefinidamente após o término do job.
- Cabeçalhos SSE adequados, como `Content-Type: text/event-stream`, `Cache-Control: no-cache` e `X-Accel-Buffering: no` quando suportado pelo proxy.
- Repasse confiável do IP do cliente somente a partir do proxy local; a API não aceita cabeçalhos de encaminhamento de fontes arbitrárias.
- Compressão desativada para SSE, se puder introduzir buffering.

## API stateless e fila efêmera

A `ApiWeb` deve:

- validar esquema, profundidade JSON máxima de 16 níveis, tamanhos de texto e tetos semânticos antes de enfileirar;
- impor os tetos de domínio: até 60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras;
- sobrescrever tempo máximo para 180 s e threads para 4, ignorando valores maiores enviados pelo cliente;
- aplicar rate limit por IP na criação de jobs: 3 jobs a cada 10 minutos;
- permitir no máximo 1 job ativo ou enfileirado por IP;
- impor teto global de 10 jobs pendentes, devolvendo HTTP 429 quando excedido;
- gerar token efêmero de 128 bits por job para leitura do stream SSE e cancelamento;
- publicar progresso e resultado apenas em memória, sem gravar payload ou resultado em disco;
- aceitar parada graciosa e cancelar o job sem persistir dados;
- apagar todas as chaves relacionadas ao job após conclusão ou expiração.

### Redis estritamente volátil

Configuração e operação obrigatórias:

- Redis 7 com persistência desativada: sem AOF, sem RDB, sem `save` e sem volume de dados;
- `appendonly no`;
- `maxmemory` de 200 MB com política LRU;
- senha obrigatória;
- TTL máximo de 15 minutos para qualquer chave de fila, progresso, cache, parada ou resultado temporário;
- nenhum dado escolar em chaves de longa duração;
- nenhuma porta publicada no host;
- monitoramento de memória e alerta antes de atingir o limite do contêiner.

Se o Redis reiniciar, jobs em andamento podem ser perdidos. Isso é aceitável porque o projeto continua no dispositivo do usuário e a operação pode ser reexecutada localmente.

### Configuração implementada na Fase 4

A `ApiWeb` e o `TrabalhadorOtimizacao` leem configuração por ambiente com prefixo `GERATABLE_` e separador `__`. As chaves principais são:

- `GERATABLE_Redis__Host`, `GERATABLE_Redis__Porta`, `GERATABLE_Redis__Senha`, `GERATABLE_Redis__UsarSsl`, `GERATABLE_Redis__TtlSegundos` (padrão 900, máximo 900), `GERATABLE_Redis__PrefixoChaves` e `GERATABLE_Redis__BufferEventos`;
- `GERATABLE_Fila__MaximaPendentes` (10), `GERATABLE_Fila__TempoMedioJobSegundos` (120) e `GERATABLE_Fila__RetryAfterPadraoSegundos` (60);
- `GERATABLE_Limites__MaxTurmas` (60), `MaxProfessores` (150), `MaxTurnos` (6), `MaxTemposPorTurno` (15), `MaxEventos` (1500), `MaxRegras` (100) e `MaxCorpoBytes` (máximo 2 MB);
- `GERATABLE_Tempo__LimiteTempoMaximoSegundos` (padrão 180, 1 a 180) e `GERATABLE_Tempo__TtlTravaIpSegundos` opcional;
- `GERATABLE_RateLimit__CriacaoPermitLimit` (3), `CriacaoJanelaSegundos` (600), `CriacaoRetryAfterSegundos`, `SsePorIp` (3), `SseGlobais` (30) e `SseRetryAfterSegundos`;
- `GERATABLE_Sse__HeartbeatSegundos` (15) e `GERATABLE_Sse__RetryMs` (3000);
- `GERATABLE_Proxy__ProxiesConfiaveis` (padrão loopback `127.0.0.1` e `::1`), `GERATABLE_Proxy__RedesConfiaveis`, `GERATABLE_Proxy__LimiteEncaminhamentos` (1);
- `GERATABLE_Cors__OrigensPermitidas` (lista explícita; `*` é rejeitado) e `GERATABLE_Metricas__RedesPermitidas` (padrão loopback e redes privadas);
- `GERATABLE_Motor__Executavel` (`dotnet`), `GERATABLE_Motor__CaminhoDll` (caminho do `MotorCli.dll`), `GERATABLE_Motor__Threads` (4 em produção; 1 a 4 apenas para testes), `WatchdogGraciosidadeSegundos` (15), `CancelamentoGraciosidadeSegundos` (5), `IntervaloPollingMs` (100) e `LimiteTempoMaximoSegundos` (180).

O pacote `StackExchange.Redis` está fixado em **3.6.0**. O detalhamento de rotas, SSE, topologia de chaves, TTLs e resposta de parada está em [contrato-api-sse-redis.md](contrato-api-sse-redis.md). A `ApiWeb` deve operar com `ServerGarbageCollection=false` (Workstation GC); a medição local da Fase 4 ficou em 80,59 MB em repouso e 97,92 MB com 3 streams SSE.

## Trabalhador e `MotorCli`

O `TrabalhadorOtimizacao` consome um job por vez e lança o `MotorCli` como subprocesso isolado. Requisitos:

- exatamente 4 threads de busca e teto de tempo entre 120 e 180 segundos, com parada automática ao atingir 1% de folga relativa de otimalidade;
- `MotorCli` descartável por tarefa, sem estado entre execuções e sem acesso direto ao Redis;
- limite rígido de 4 vCPUs e 4 GB de RAM no contêiner do trabalhador;
- prioridade relativa de CPU reduzida (`cpu_shares` baixo) para não competir com os demais serviços da escola;
- swap desativado no contêiner;
- `watchdog` que encerra à força o `MotorCli` 15 segundos após o limite interno (além de uma janela curta configurável de graça após `SIGTERM` de cancelamento);
- processo executado como usuário não root, com sistema de arquivos somente leitura quando possível, diretórios temporários explícitos e capacidades Linux removidas;
- sem portas publicadas;
- nenhuma gravação persistente de payload, grade ou log com dados escolares: a Fase 4 usa exclusivamente `stdin`/`stdout` entre trabalhador e `MotorCli`, com `--resultado-no-evento` e sem `--saida` ou arquivo temporário;
- após o encerramento, confirmar que a memória do processo foi integralmente devolvida ao sistema.

## Checklist de segurança e proteção antiabuso

### Perímetro e transporte

- [ ] HTTPS obrigatório com HSTS.
- [ ] Redirecionamento de HTTP para HTTPS.
- [ ] CORS restrito ao domínio oficial.
- [ ] CSP enxuta nos arquivos estáticos.
- [ ] Cabeçalhos de segurança revisados no proxy.
- [ ] Nenhuma porta de Redis, trabalhador ou API exposta publicamente além do necessário.
- [ ] Buffering desativado somente na rota SSE.
- [ ] Limite de 2 MB no proxy e na API.

### Defesa contra DoS algorítmico

- [ ] Limite de profundidade JSON de 16 níveis, alinhado a `ContratoJson.ProfundidadeMaxima`.
- [ ] Limite de tamanho de textos e coleções.
- [ ] Tetos semânticos de domínio antes da fila: 60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras.
- [ ] Sobrescrita no servidor do limite de tempo, máximo 180 s.
- [ ] Sobrescrita no servidor do número de threads, sempre 4.
- [ ] Rejeição antecipada de payloads acima de 2 MB com resposta adequada e sem enfileiramento.

### Rate limit e proteção da fila

- [ ] IP confiável lido apenas do proxy local.
- [ ] Limite de 3 criações de job a cada 10 minutos por IP.
- [ ] Teto de 1 job ativo ou enfileirado por IP.
- [ ] Teto global de 10 jobs pendentes, com HTTP 429.
- [ ] Token efêmero de 128 bits por job para SSE e cancelamento.
- [ ] Validação do token em toda leitura de stream e em toda solicitação de parada.
- [ ] Barreira anti-bot sem login disponível se houver abuso automatizado.
- [ ] Expiração automática de jobs órfãos e chaves com TTL de no máximo 15 minutos.

### Isolamento de execução

- [ ] Swap desativado nos contêineres.
- [ ] Prioridade relativa de CPU reduzida no trabalhador.
- [ ] `watchdog` encerrando à força o `MotorCli` 15 s após o limite interno.
- [ ] Usuário não root nos contêineres.
- [ ] Sistema de arquivos somente leitura quando possível.
- [ ] Remoção de capacidades Linux desnecessárias e `no-new-privileges`.
- [ ] Redis sem persistência em disco, sem volume e com senha.
- [ ] Rede Docker privada para Redis e trabalhador.
- [ ] Limites de CPU, memória e PIDs documentados no Compose da Fase 8.

### Observabilidade Zero-PII e LGPD

- [ ] Logs estruturados restritos a uma lista fechada de campos técnicos: ID do job, status, tempos de fila/montagem/busca, pico de RAM e contagens agregadas.
- [ ] Proibido registrar nome de escola, docente, turma, estudante, disciplina ou qualquer rótulo livre.
- [ ] Páginas detalhadas de erro desabilitadas em produção.
- [ ] Core dumps C++ desabilitados.
- [ ] Correlação de abuso apenas por hash de IP com sal rotacionado diariamente em memória.
- [ ] Métricas acessíveis somente pela rede local.
- [ ] Rotação rígida de logs do Docker configurada.
- [ ] Retenção mínima de logs e revisão periódica contra vazamento de PII.
- [ ] Nenhum backup de servidor contém dados escolares, pois o servidor não os persiste.

## Implantação e operação na Fase 8

A Fase 8 só pode ser considerada pronta quando:

1. os Dockerfiles forem enxutos, executarem como não root e tiverem limites explícitos;
2. o `docker-compose.yml` definir redes privadas, limites de CPU/RAM, PIDs, swap desativado, prioridade baixa do trabalhador, `read_only` quando possível, `cap_drop` e `no-new-privileges`;
3. o proxy estiver configurado com HTTPS, HSTS, limite de 2 MB e SSE sem buffering somente na rota própria;
4. o Redis estiver comprovadamente sem arquivos de persistência e sem volume;
5. cinco execuções seguidas do cenário 05 respeitarem o teto de 4 vCPUs e 4 GB, devolverem 100% da RAM e passarem no ensaio de abuso;
6. os limites de fila, rate limit, tokens, watchdog e cancelamento forem testados de ponta a ponta;
7. a observabilidade for revisada contra a lista fechada de campos Zero-PII;
8. o runbook de operação, atualização, rollback e resposta a incidentes for documentado.

Uma falha em qualquer item impede a promoção para produção. A operação local no navegador continua disponível mesmo com a VPS indisponível.
