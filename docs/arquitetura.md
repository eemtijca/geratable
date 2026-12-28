# Arquitetura do GeraTable

## Propósito

O GeraTable é uma aplicação web de código aberto para geração, auditoria e edição de horários de escolas de Ensino Fundamental e Médio, incluindo ensino regular, multiturno, EJA e Tempo Integral ou Profissionalizante. O projeto prioriza privacidade, portabilidade dos dados, qualidade matemática das soluções e convivência segura com outros sistemas em uma VPS escolar compartilhada.

Este documento consolida as decisões arquiteturais da Fase 0. Ele descreve a arquitetura-alvo; os componentes executáveis serão implementados nas fases indicadas em [AGENTS.md](../AGENTS.md#roteiro-sequencial-das-fases-0-a-8).

## Decisões arquiteturais

| Código | Decisão | Consequência |
| :--- | :--- | :--- |
| **DA-01** | **Local-First** | Cadastros, grades e arquivos vivem no dispositivo do usuário, em IndexedDB e no arquivo portátil `.grade.json`. Não há contas nem banco de dados persistente no servidor. |
| **DA-02** | **Motor stateless e fila volátil** | A API não persiste projetos. O Redis guarda apenas fila, progresso, cancelamento e cache temporário, exclusivamente em memória, com TTL máximo de 15 minutos. |
| **DA-03** | **Subprocesso descartável por otimização** | O trabalhador processa um job por vez, com 4 threads, lançando o `MotorCli` como processo filho. Ao encerrar, 100% da memória C++ é devolvida ao Linux. |
| **DA-04** | **Oráculo Python e port C# verificado** | A modelagem SOTA é prototipada em Python com OR-Tools CP-SAT, congelada em benchmarks e portada para C# com paridade estrutural, de qualidade e de IIS comprovada automaticamente. |
| **DA-05** | **Domínio TypeScript puro** | `web/src/dominio/` não importa React, DOM ou APIs de navegador. O mesmo domínio pode ser testado em Vitest e reutilizado em diferentes interfaces. |
| **DA-06** | **Web estática e API mínima** | O frontend Next.js é exportado estaticamente e servido pelo proxy. A API é uma Minimal API ASP.NET Core no .NET 10 com SSE nativo. |
| **DA-07** | **Isolamento e orçamento rígidos na VPS** | Nenhum serviço pode comprometer os demais sistemas da escola. Limites de CPU, RAM, fila, tempo e payload são invariantes de arquitetura. |
| **DA-08** | **Observabilidade Zero-PII** | Logs, métricas e rastreamento de abuso não podem identificar pessoas, turmas ou escolas. |

## Visão de contexto

```mermaid
flowchart TB
  subgraph Dispositivo["Dispositivo do usuário"]
    Web["web/ — Next.js estático + PWA"]
    Local[("IndexedDB + arquivo .grade.json")]
    Dominio["web/src/dominio/ — TypeScript puro"]
    Web --> Local
    Web --> Dominio
  end

  subgraph VPS["VPS compartilhada — 8 vCPUs / 16 GB"]
    Proxy["Proxy reverso — HTTPS, HSTS, SSE sem buffering"]
    Api["ApiWeb — Minimal API .NET 10"]
    Redis[("Redis 7 — somente memória, TTL 15 min")]
    Worker["TrabalhadorOtimizacao — 1 job por vez"]
    Cli["MotorCli descartável — 4 threads, 4 vCPUs, 4 GB"]
    Proxy --> Web
    Proxy --> Api
    Api -->|fila, progresso, cancelamento| Redis
    Redis --> Worker
    Worker --> Cli
    Api -->|SSE| Proxy
  end

  Web -->|RequisicaoOtimizacao| Proxy
  Cli -->|resultado| Api
```

O dispositivo é a única fonte de verdade dos dados escolares. A VPS atua como serviço de cálculo e transporte temporário: recebe o recorte do cenário ativo, processa a otimização e devolve o bloco de resultado. Se a infraestrutura for descontinuada, os projetos continuam abertos e editáveis localmente.

## Os quatro pilares funcionais

### 1. Modelagem de dados escolares

- Turnos independentes com tempos de durações variadas, intervalos e almoço explícitos.
- Turmas regulares, turmas divididas em subgrupos com hierarquia pai/filho e aulas conjuntas para eletivas e itinerários.
- Docentes com matriz de disponibilidade esparsa, limites contratuais, carga cognitiva e deslocamento entre unidades.
- Disciplinas com carga cognitiva e regras de geminação.
- Salas individuais e grupos de recursos intercambiáveis (*pools* de laboratórios).
- Matriz curricular com eventos que relacionam disciplinas, turmas, professores, carga semanal, padrão de blocos, geminação e requisito de sala.

### 2. Motor de restrições e otimização SOTA

- Separação entre restrições obrigatórias (*Hard*) e preferenciais (*Soft*) com pesos ajustáveis.
- Construtor visual de regras por frases estruturadas em escopo, condição, parâmetros e natureza/prioridade.
- Execução assíncrona com telemetria em tempo real via SSE, progresso, convergência e parada graciosa.
- Diagnóstico de inviabilidade por núcleo mínimo inconsistente (IIS/MUS) apresentado em linguagem humana.
- Comparação de cenários A/B e reotimização parcial.

### 3. Edição interativa Human-in-the-Loop

- Grade interativa com validação local instantânea em menos de 10 ms.
- Trava individual ou em lote de células (*pinning*).
- Reotimização parcial e modo de perturbação mínima para ajustes no meio do semestre, com *diff* visual.
- Área temporária para aulas não alocadas (*Unplaced Dock*).
- Quatro visões sincronizadas: Turma, Professor, Sala e Visão Geral virtualizada.
- Desktop com arrastar e soltar e mapa de viabilidade; smartphone com Agenda do Dia, *Pick & Place* e reconexão SSE ao retornar à aba.

### 4. Ecossistema, entrada e saída

- Modelos prontos para redes públicas, incluindo BNCC Fundamental/Médio e Tempo Integral.
- Importação assistida por CSV e Excel em quatro etapas, 100% no cliente, com detecção de separador, acentuação, mapeamento de sinônimos, pré-validação e mesclagem reversível.
- Exportação local em PDF vetorial (colorido pastel ou econômico P&B), Excel formatado com fórmulas nativas e backup `.grade.json`.
- PWA instalável, compartilhamento por Web Share API e funcionamento offline para consulta e edição manual.

## Fluxo Local-First com SSE

```mermaid
sequenceDiagram
  participant U as Usuário
  participant W as Web estática
  participant A as ApiWeb
  participant R as Redis em memória
  participant T as TrabalhadorOtimizacao
  participant M as MotorCli + CP-SAT
  U->>W: Edita cadastros e grade no dispositivo
  W->>W: Valida domínio em TypeScript puro (< 10 ms)
  W->>A: POST RequisicaoOtimizacao (recorte do cenário ativo)
  A->>A: Valida tamanho, profundidade, schema e tetos semânticos
  A->>R: Enfileira job, progresso e token efêmero de 128 bits
  A-->>W: Stream SSE com posição, progresso e convergência
  R->>T: Entrega 1 job por vez
  T->>M: Inicia subprocesso descartável com 4 threads e teto de tempo
  M->>R: Publica progresso, métricas e evento de parada
  M-->>T: Devolve somente o bloco resultado
  T->>R: Conclui job e libera o próximo
  A-->>W: Evento final SSE com resultado
  W->>W: Aplica resultado localmente, atualiza IndexedDB e permite editar
  W->>U: Exporta PDF, Excel ou .grade.json localmente
```

1. O navegador valida e serializa apenas o cenário ativo, com 80 a 250 KB típicos e limite rígido de 2 MB.
2. A API valida o payload, aplica rate limit e regras de fila, sobrescreve tempo máximo para 180 s e threads para 4, e enfileira o job no Redis.
3. O cliente acompanha o progresso por SSE usando um token efêmero de 128 bits. A reconexão é suportada; ao voltar para a aba, o cliente retoma o stream quando necessário.
4. O trabalhador retira um job por vez. O `MotorCli` executa em subprocesso descartável com 4 threads e devolve o resultado ao trabalhador.
5. A API publica o evento final no SSE. O navegador incorpora o bloco `resultado` ao cenário local e atualiza a interface.
6. A parada graciosa solicita o encerramento do solver e permite que o usuário use a melhor grade encontrada até o momento.
7. O Redis não grava em disco e todas as chaves expiram em no máximo 15 minutos. A API não mantém cadastros nem arquivos.

## Stack tecnológica

| Camada | Tecnologias definidas | Papel |
| :--- | :--- | :--- |
| **Web** | Next.js com exportação estática, TypeScript, Tailwind CSS, Base UI (`@base-ui/react`) estilizado com `shadcn/ui`, Lucide React, PWA | Interface, edição local, validação pura, persistência local e exportações no navegador. |
| **UI e dados** | `@dnd-kit/core`, TanStack Virtual, TanStack Table, SVG próprio para convergência, Zustand, Immer, Zundo, Dexie.js, Zod, React Hook Form, PapaParse, ExcelJS e `pdf-lib` + `@pdf-lib/fontkit` | Grade, cadastros, undo/redo, IndexedDB, validação, importação e exportação local. |
| **API** | ASP.NET Core Minimal API no .NET 10, `System.Text.Json`, SSE nativo | Validação, rate limit, fila e stream de progresso. |
| **Fila** | Redis 7 sem persistência em disco | Fila de jobs, Pub/Sub, parada graciosa e cache temporário com TTL máximo de 15 minutos. |
| **Motor** | .NET 10 Worker Service, CLI descartável, `Google.OrTools` CP-SAT | Otimização com 1 job por vez, 4 threads e subprocesso isolado. |
| **Laboratório** | Python puro com OR-Tools CP-SAT | Prototipação, auditor independente, benchmarks e gabaritos congelados. |
| **Testes** | Vitest no domínio/web, testes .NET nos projetos de `api/tests/`, paridade Python/C# | Validação funcional, contratual e matemática. |

## Modelagem matemática e motor CP-SAT

O contrato Python fica em `laboratorio-python/contrato/` e opera sem OR-Tools, espelhando a validação estrita de C# e Zod e servindo tanto ao motor quanto ao auditor independente em `laboratorio-python/validador/`. O laboratório Python executa benchmarks sob 4 vCPUs e 4 GB de RAM (swap desativado) e congela os gabaritos em `benchmarks/gabaritos/`.

O motor é dividido em 9 módulos equivalentes entre Python e C#:

1. `PreProcessador`
2. `ConstrutorModelo`
3. `RestricoesGeminadas`
4. `AutomatoJanelas`
5. `CompiladorRegras`
6. `QuebraSimetria`
7. `OtimizadorPerturbacao`
8. `DiagnosticoIis`
9. `PosProcessador`

Sete técnicas centrais sustentam o modelo:

- **Variáveis esparsas e canalização:** variáveis booleanas apenas em slots válidos após poda estática por turno, disponibilidade e recurso; ocupações de turma e professor são expressões lineares canalizadas e reaproveitadas entre regras; sobreposição em minutos absolutos e capacidade de salas/grupos usam desigualdades lineares por segmento atômico de tempo (sem intervalos opcionais inflados no caminho normal). Turmas com carga igual à capacidade têm todos os slots fixados em ocupação 1; complementariedade total entre turma pai e subgrupo fixa a soma das ocupações em 1; cotas efetivas por turno/dia e por dia limitam ativações e dias ativos dos professores.
- **Aulas geminadas:** decomposição em subeventos de bloco fixo de 2 ou 3 tempos, proibidos de cruzar intervalos e almoço quando rígidas; linearização de pares adjacentes quando preferenciais, com cotas inferiores de excesso diário derivadas de blocos rígidos que excedem `maximoAulasPorDia`.
- **Janelas via formulação linear exata:** cada tempo vago entre a primeira e a última aula conta uma janela, sem janela fictícia entre turnos. Para ocupações `o_i`, prefixos `S_i = OR_{j<=i} o_j`, sufixos `E_i = OR_{j>=i} o_j` e ativação `A = S_{n-1} = E_0`, o total é `W = soma_i (S_i + E_i - A) - soma_i o_i`, com bordas iguais à variável de turno ativo, limite `A <= soma_i o_i`, cortes de não negatividade por posição `S_i + E_i >= A + o_i` e corte de envelope `W + soma_i o_i <= n`. A variável `W` fica em domínio não negativo e alimenta objetivo e teto rígido `limiteJanelasPorDia`, inclusive no rigor preferencial. A formulação linear substituiu o autômato finito (`AddAutomaton`) e foi validada empiricamente nos Cenários 03 e 08; o módulo `AutomatoJanelas` foi mantido para preservar o mapeamento 1-para-1 dos nove módulos para o port C#. Intervalos com duração maior que zero quebram segmentos e reiniciam a contagem de aulas consecutivas.
- **Regras preferenciais e excessos lineares:** regras de excesso usam folgas lineares diretas (`ex >= expressao - limite`) em vez de reificações `AddMaxEquality`/`OnlyEnforceIf`; indicadores binários usam apenas o lado ativo necessário na minimização/maximização, e avaliadores exatos reconstroem a violação em soluções parciais (`StopSearch`). Presenças diárias e ativações são compartilhadas entre todas as diretrizes e regras personalizadas.
- **Quebra de simetria:** agrupamento de aulas idênticas, ordenação temporal estrita entre blocos geminados equivalentes e modelagem agregada por capacidade nos grupos de recursos, com atribuição de sala concreta no pós-processamento determinístico.
- **Diagnóstico de inviabilidade (IIS):** o modelo principal roda sem variáveis de suposição para preservar o presolve. Em caso de inviabilidade, reconstrói as regras rígidas com uma variável de suposição por regra semântica e executa minimização (*shrink*/MUS), com recorte em 2 níveis em escolas grandes, devolvendo o núcleo mínimo em linguagem humana.
- **Perturbação mínima:** injeta a grade vigente como dica inicial (*warm start*) e minimiza distância de Hamming em camadas hierárquicas: trava rígida acima de novo dia docente, acima de mudança de dia da turma e acima de troca de horário no mesmo dia. Executa reparo mínimo e depois polimento das preferências com folga controlada (padrão `0`, configurável por CLI/ambiente). O intervalo mínimo de dias corresponde à diferença mínima `|d2 - d1|` entre dias de aulas da disciplina; o descanso interjornada vale apenas entre dias de calendário consecutivos (`d` e `d+1`) ambos letivos.

Parâmetros de produção: exatamente 4 threads, teto de tempo entre 120 e 180 segundos, parada automática com 1% de folga relativa de otimalidade, presolve ativo e linearização nível 2.

### Port C# verificado, auditor independente e `MotorCli` (Fase 3)

O port C# implementa os mesmos nove módulos em `api/src/MotorOtimizacao/`: `PreProcessador`, `ConstrutorModelo`, `RestricoesGeminadas`, `AutomatoJanelas` (nome histórico preservado para a formulação linear exata de janelas), `CompiladorRegras`, `QuebraSimetria`, `OtimizadorPerturbacao`, `DiagnosticoIis` e `PosProcessador`. O pacote NuGet `Google.OrTools` está fixado em **9.15.6755**, a mesma versão do lockfile Python (`ortools==9.15.6755`), com binários nativos Linux/glibc; por isso todo build, teste e benchmark oficial roda em imagem Debian/glibc `mcr.microsoft.com/dotnet/sdk:10.0`, nunca Alpine/musl.

Cuidados específicos do wrapper SWIG C# adotados no port:

- literais negados (`Not()`) e listas de literais são tratados como `ILiteral`, sem casts inseguros para `BoolVar`; expressões lineares usam `LinearExpr` e `LinearExpr.NewBuilder()` nos somatórios de laços;
- a formulação de janelas, excessos, regras personalizadas e segmentos atômicos reproduz as mesmas restrições e cortes do Python;
- o IIS constrói um mapa explícito de `Index` da `BoolVar` de suposição para o grupo semântico e metadados da regra;
- o callback de progresso é mantido vivo durante a busca nativa, e a liberação dos recursos C++ é feita com `Dispose()` após desativar o acesso concorrente;
- os parâmetros do solver são explícitos: `num_search_workers` (4 por padrão; 1 nos testes determinísticos), `max_time_in_seconds`, `relative_gap_limit`, `cp_model_presolve=true`, `linearization_level=2` e semente fixa opcional.

O auditor independente fica em `api/tests/MotorOtimizacao.Testes/Auditoria/`, usa apenas `ContratosCompartilhados` e a biblioteca padrão do .NET e é verificado estaticamente para não referenciar `Google.OrTools` nem o namespace do motor. Ele recalcula todas as restrições, contagens e penalidades com diferença zero em relação ao resultado do motor.

#### Contrato do `MotorCli`

O `MotorCli` é um executável descartável por tarefa, sem lógica matemática própria. Ele aceita:

- `--entrada <arquivo>` ou `stdin` contendo `RequisicaoOtimizacao`; alternativamente `--projeto-grade --cenario <id>` lê um `ProjetoGrade` e projeta o cenário ativo (usado nos benchmarks);
- `--saida <arquivo>` para gravar o `ResultadoOtimizacao` completo com `ContratoJson` (e `--saida-projeto <arquivo>` opcional para o projeto com o resultado do cenário);
- sobrescritas operacionais `--limite <s>`, `--threads <n>`, `--folga-relativa <x>`, `--semente <n>`, `--folga-perturbacao <n>`, `--deterministico`, `--parar-na-primeira`, `--parar-apos <s>`, `--arquivo-parada <caminho>`, `--resultado-no-evento` e `--oraculo-deterministico`.

A telemetria em `stdout` é NDJSON com eventos `iniciado`, `progresso` (tempo decorrido, número da solução, objetivo, melhor limite, folga, janelas essenciais e estágio de perturbação), `concluido` e `erro`. Nenhum evento ou linha de `stderr` contém nomes de escola, docentes, turmas, disciplinas ou rótulos livres do JSON; `stderr` recebe apenas o código técnico do erro. O resultado completo é gravado no arquivo dedicado (ou incluído no evento final somente com `--resultado-no-evento`).

A parada graciosa tem contrato explícito para a Fase 4:

- sinais `SIGTERM` e `SIGINT` capturados por `PosixSignalRegistration`; alternativamente, a criação do arquivo indicado em `--arquivo-parada` (observado a cada 25 ms) solicita a parada;
- a solicitação aciona `CpSolver.StopSearch()` imediatamente em thread separada do callback, mesmo quando o solver passa segundos sem encontrar nova solução;
- um bloqueio sincroniza a chamada de `StopSearch()` com a desativação e o `Dispose()` do solver, impedindo corrida com a liberação dos recursos nativos;
- o resultado é gravado com `status = "cancelado"` e a melhor solução válida encontrada; na perturbação em duas etapas, parada na Etapa 2 sem solução nova devolve com segurança a melhor solução da Etapa 1;
- códigos de saída: `0` para resultado válido (incluindo `viavel`, `otimo`, `inviavel`, `cancelado` e `tempo_esgotado_sem_solucao`), `2` para erro de entrada/contrato/pré-processamento e `3` para erro interno de execução.

Resultados oficiais da Fase 3 sob 4 vCPUs / 4 GB / sem swap: os Cenários 01, 03, 04, 05, 06 e 08 têm contagens de variáveis e restrições idênticas às do Python; 02 e 07 diferem apenas pela `BoolVar` fixa sem nome criada pelo `model.Add(True)` do wrapper Python, mantendo as mesmas restrições (`23.146` e `28.550`). No Cenário 05, a montagem C# foi de **298 ms** (Python 426 ms), o pico foi de **609,61 MB** e o custo ficou em 19.976 (+1,52% frente ao Python). No Cenário 06 o núcleo IIS é exatamente o mesmo (`iis_restricao_lab_1`, `iis_restricao_lab_2`, `iis_restricao_lab_3` + `capacidade_sala_lab_unico`, IIS em 6.087 ms); no Cenário 07 foram preservados 568/580 (97,93%) com custo 28.563, embora a prova de otimalidade em 45 s não tenha sido concluída. No Cenário 08 o custo em 10 s foi 4.992 e no oráculo determinístico 4.515 com limite 2.508, ambos iguais ou melhores que o Python (4.574 / 2.403). A tabela completa está em [benchmarks/README.md](../benchmarks/README.md).

### Camada de serviço stateless, Redis volátil e SSE (Fase 4)

A Fase 4 adiciona `api/src/ApiWeb/` (Minimal API ASP.NET Core .NET 10 com Workstation GC explícito), `api/src/TrabalhadorOtimizacao/` (Worker Service serial) e `api/tests/ApiWeb.Testes/`. O pacote `StackExchange.Redis` está fixado em **3.6.0**, compatível com `net10.0`. A camada de coordenação Redis fica em `api/src/ApiWeb/Infraestrutura/Redis/Compartilhado/` e é compilada no worker por `Compile Include` linkado, sem ASP.NET, sem OR-Tools e sem novo projeto; `ApiWeb` e `TrabalhadorOtimizacao` nunca referenciam `MotorOtimizacao` nem `Google.OrTools`.

Rotas implementadas em `ApiWeb`:

- `POST /api/otimizacoes` — lê o corpo com teto de 2 MB, aplica `ContratoJson` estrito (profundidade 16, sem campos desconhecidos ou `null`), normaliza `limiteTempoSegundos` ausente/acima do teto para o máximo do servidor (padrão 180 s; valores `<= 0`, não inteiros ou de tipo inválido retornam `400`), valida tetos semânticos e `ValidadorContrato`, enfileira no Redis e retorna `202` com `idOtimizacao`, `tokenAcesso` efêmero de 128 bits (entregue somente nessa resposta), situação, posição, estimativa de espera e URLs relativas;
- `GET /api/otimizacoes/{id}/eventos` — SSE nativo com `text/event-stream`, `Cache-Control: no-cache, no-store, no-transform`, `X-Accel-Buffering: no`, token por cabeçalho dedicado (`X-Token-Otimizacao` ou `Authorization: Bearer`), rejeição de token em query string, `Last-Event-ID` com replay do Stream Redis, heartbeats e encerramento no evento terminal;
- `GET /api/otimizacoes/{id}` — snapshot para retomada mobile dentro do TTL, com último progresso e `ResultadoOtimizacao` quando disponível;
- `POST /api/otimizacoes/{id}/parar` — cancelamento imediato na fila ou sinalização de parada graciosa para job em execução, idempotente em estado terminal;
- `GET /saude` — conectividade Redis sem detalhes internos;
- `GET /metricas` — agregados técnicos sem PII, restritos por configuração à rede local/interna.

O Redis é 100% volátil: nenhuma chave ultrapassa 900 s (configurável para menos em testes, nunca acima); todas as chaves, inclusive travas, Stream de eventos e contadores agregados, recebem TTL. A `RequisicaoOtimizacao` (`gt:job:{id}:requisicao`) é apagada atomicamente assim que o job atinge estado terminal, restando somente o estado enxuto, o histórico ordenado limitado por job (`{sequencia}-0`) para reconexão SSE e o resultado final. O enfileiramento, a retirada FIFO, o reposicionamento da fila, o cancelamento e a finalização usam scripts Lua atômicos. As travas `gt:ip:{ipHash}:ativo` e `gt:job:ativo` têm TTL defensivo limitado ao teto do solver acrescido da margem do watchdog (máximo 15 min), além de serem removidas atomicamente no encerramento.

O `TrabalhadorOtimizacao` consome um job por vez, atualiza a posição dos demais jobs publicando no Pub/Sub e verifica cancelamento/expiração antes de lançar o `MotorCli`. O transporte é estritamente `stdin`/`stdout` sem disco: a requisição é escrita em `stdin` com fechamento explícito, `stdout` é lido em NDJSON linha a linha e `stderr` é drenado em tarefa concorrente para evitar deadlock nos buffers de pipe do Linux; o resultado completo chega no evento `concluido` pelo campo `resultadoNoEvento` da opção existente `--resultado-no-evento`, sem `--saida`. O pico de RAM do log técnico vem de `resultado.metricas.picoMemoriaMb`/evento `concluido` capturado antes do encerramento (ou leitura de `/proc/<pid>/status` antes do watchdog). O cancelamento envia `SIGTERM` ao PID filho acionando o `StopSearch()`; o watchdog encerra a árvore com `Kill(entireProcessTree: true)` após `limite + WatchdogGraciosidadeSegundos` (padrão 15 s) ou após a janela curta de graça pós-`SIGTERM`, recolhe o processo e libera a fila.

Controles de segurança implementados: limite de 2 MB antes da desserialização, profundidade 16, tetos semânticos configuráveis, rate limit nativo por IP na criação (3/10 min), 3 conexões SSE simultâneas por IP com teto global, 1 job ativo/na fila por IP, teto global de 10 jobs pendentes, `ForwardedHeaders` restrito a proxies/redes configurados, CORS apenas por origens explícitas e tratamento global de exceções sem detalhes internos. A observabilidade usa um registrador técnico próprio com lista fechada de campos e `ipHash` SHA-256 com sal aleatório diário apenas em memória; não registra nomes, rótulos, payloads, tokens nem IP em texto claro. O contrato completo de rotas, eventos SSE, chaves Redis, TTLs e configuração está em [contrato-api-sse-redis.md](contrato-api-sse-redis.md).

Resultados locais da Fase 4 em contêiner Docker com Redis 7 efêmero (`--save "" --appendonly no --requirepass ...`): 23 testes em `ApiWeb.Testes` aprovados, incluindo fluxo E2E dos Cenários 01 e 06, Cenário 05 com requisição e evento terminal acima de 64 KB comprovando ausência de deadlock nos pipes, concorrência de 3 jobs com posições SSE, reconexão `Last-Event-ID`, parada graciosa pela API em **107 ms**, watchdog e fila seguinte, bateria anti-abuso e Zero-PII. A `ApiWeb` em processo separado mediu **80,59 MB** de RSS em repouso e **97,92 MB** com 3 streams SSE simultâneos (limite 150 MB), com Workstation GC (`System.GC.Server=false`), sem arquivos temporários e com Redis sem persistência.

### Comparativo empírico da evolução da modelagem

Medições em contêiner Docker descartável com `--cpus=4 --memory=4g --memory-swap=4g`, 4 workers, seed 1, `relative_gap_limit=0.01`, presolve e linearização nível 2:

| Abordagem no Cenário 08 | Variáveis | Restrições | Custo em 10 s | Folga | Determinístico (1 thread, semente 42) |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `AddAutomaton` + reificações + intervalos opcionais | 6.707 | 14.198 | 5.510 | 65,8% | 5.507; limite 1.334 |
| Formulação linear exata com cortes válidos, folgas lineares e segmentos atômicos | 3.064 | 6.919 | 5.080 | 52,7% | 4.574; limite 2.403 |

A formulação linear com cortes `S_i + E_i >= A + o_i` e `W + soma o_i <= n` eliminou `550` variáveis `rotulo` e o `AddAutomaton`, cortou contagens de aproximadamente `6.700/14.200` para `3.064/6.919`, reduziu o custo de `5.510` para `5.080` e a folga de `65,8%` para `52,7%`; no determinístico o custo caiu de `5.507` para `4.574` e o limite subiu de `1.334` para `2.403`. No Cenário 03, a mesma revisão reduziu o modelo de `26.382/45.249` para `13.596/22.075` variáveis/restrições, o custo de `20.950` para `18.940`, as janelas de `30` para `24` e a memória de `754 MB` para `451 MB`; a rodada somente-janelas provou ótimo de `8` janelas em `26,18 s` (e inviabilidade de teto `5`). A prova de otimalidade do Cenário 08 em 10 s permanece pendente (solução viável com auditoria zerada), registrada em [benchmarks/README.md](../benchmarks/README.md).

## Estratégia de prototipação Python e port verificado para C#

```mermaid
flowchart LR
  P[Fase 2 — laboratório Python CP-SAT] --> B[8 cenários sintéticos + auditor independente]
  B --> G[Gabaritos congelados em benchmarks/gabaritos]
  G --> C[Fase 3 — port C# com 9 módulos]
  C --> H[Comparador de paridade]
  H -->|estrutura, qualidade e IIS equivalentes| A[Fase 4 — API, fila e worker]
```

- **Python primeiro:** a modelagem SOTA é prototipada e auditada em `laboratorio-python/`, sem framework web, fila ou Redis.
- **Gabaritos congelados:** os 8 cenários sintéticos são avaliados sob o orçamento real de 4 vCPUs e 4 GB de RAM, cobrindo escola pequena, média multiturno, tempo integral/técnico, turnos assíncronos, grande estresse, inviável IIS, perturbação mínima e catálogo completo de regras.
- **Port verificado:** o motor C# replica os 9 módulos e só é aceito com paridade estrutural, determinística e de qualidade/IIS contra Python.
- **Portões de aprovação:** auditor independente zerado em violações obrigatórias, igualdade exata de penalidades, consistência com o validador TypeScript no Vitest e limpeza integral da RAM após encerrar o `MotorCli`.
- **Benchmarks como contrato executável:** cenários e gabaritos são consumidos por Python, C# e TypeScript e precisam permanecer sincronizados com o contrato `.grade.json`.

## Fronteiras entre camadas

- `laboratorio-python/` é pesquisa operacional pura: proibido conter API web, fila ou Redis.
- `api/src/ContratosCompartilhados/` contém os contratos C# e validação de schema, sem dependência de ASP.NET ou Redis.
- `api/src/MotorOtimizacao/` é o motor C# puro, sem rede ou Redis.
- `api/src/MotorCli/` é apenas o executável descartável de uma tarefa, chamado pelo trabalhador.
- `api/src/TrabalhadorOtimizacao/` é o único serviço que consome a fila e orquestra o subprocesso, sempre com 1 job por vez.
- `api/src/ApiWeb/` é a borda HTTP stateless, com SSE, validação, rate limit e fila.
- `web/src/dominio/` é TypeScript puro, sem React ou DOM.
- `web/src/contratos/` contém os schemas Zod do contrato portátil.
- `web/src/componentes/` concentra UI, sem persistência de servidor.

## Orçamento de recursos na VPS compartilhada

| Serviço | vCPU | RAM | Regra operacional |
| :--- | ---: | ---: | :--- |
| `web/` estático servido pelo proxy | ~0 | ~20 MB | Arquivos estáticos e cache do proxy. |
| `ApiWeb` | 0,5 | 256 MB | Workstation GC; API abaixo de 150 MB em operação normal. |
| Redis 7 | 0,25 | 256 MB | Sem AOF/RDB/volume; teto de 200 MB com LRU; TTL máximo de 15 min. |
| `TrabalhadorOtimizacao` + `MotorCli` | 4,0 | 4 GB | 1 otimização por vez, 4 threads, prioridade baixa de CPU, swap desativado, watchdog de 15 s após o limite interno. |
| **Total previsto** | **4,75** | **~4,5 GB em pico** | Preserva pelo menos 3,25 vCPUs e 11,4 GB para os demais serviços da escola e o SO. |

## Segurança, isolamento e privacidade

- O proxy aplica HTTPS com HSTS, CORS restrito, limite de corpo de 2 MB e desativa buffering somente na rota SSE.
- A API impõe limite de profundidade JSON, tamanhos de texto, tetos semânticos, rate limit por IP, um job ativo/enfileirado por IP e teto global de 10 jobs pendentes.
- Redis e trabalhador ficam em rede Docker privada, sem portas públicas; o Redis exige senha e não persiste em disco.
- O trabalhador roda em contêiner sem swap, com prioridade baixa, usuário não root, sistema de arquivos somente leitura e capacidades removidas.
- Logs usam apenas métricas técnicas permitidas; nenhum nome de escola, docente, turma, estudante ou rótulo livre é registrado.
- O hash de IP usa sal rotacionado diariamente em memória; métricas ficam restritas à rede local e os logs do Docker têm rotação rígida.

Os detalhes operacionais e o checklist completo estão em [implantacao-vps.md](implantacao-vps.md).

### Fundação Local-First, domínio puro e cadastros (Fase 5)

A Fase 5 entrega a fundação da interface em `web/`: Next.js 16 com exportação estática (`output: "export"`, `trailingSlash: true`, imagens não otimizadas), React 19, Base UI 1.10, Tailwind CSS v4 CSS-first, Lucide, TanStack Table, React Hook Form + Zod, Zustand + Immer + Zundo, Dexie.js, PapaParse e ExcelJS. As versões estão travadas no `web/pnpm-lock.yaml`. A identidade visual, a pesquisa de UX e as regras anti-*AI slop* estão em [identidade-visual-e-ux.md](identidade-visual-e-ux.md).

O módulo `web/src/dominio/` é TypeScript puro, sem React, DOM, Zustand ou Dexie, e verificado por teste estático de fronteira. Ele contém o porte fiel do auditor independente C# (validado contra as oito saídas reais do `MotorCli` sem diferença), o avaliador rápido de viabilidade por slot (média abaixo de 10 ms no Cenário 05), o diff de perturbação, a prontidão das seis etapas com saldo docente e preenchimento das turmas, o motor de importação CSV/Excel, os modelos prontos (Fundamental, Médio Regular e Tempo Integral/EEEP) e a escola de exemplo em `web/public/`.

A importação decodifica UTF-8 com fallback para Windows-1252/ISO-8859-1, detecta `,`/`;`, mapeia sinônimos escolares, gera o modelo `.xlsx` multi-aba e faz dry-run com Prontas/Ajustes/Erros, edição inline e mesclagem `adicionar`/`atualizar`/`substituir`. O módulo `web/src/dominio/importacao/planilha.ts` é o único que importa ExcelJS e é carregado exclusivamente por `import()` dinâmico dentro de `/importar`; um teste estático garante que home e cadastros não o importam.

O estado em `web/src/estado/` usa Zustand + Immer + Zundo (operações em lote e importação inteira são uma única ação desfazível) e Dexie/IndexedDB (`web/src/servicos/`) para múltiplos projetos locais, auto-save com indicador, restauração do projeto ativo e abertura/exportação `.grade.json` com mensagens estruturadas. As rotas são estáticas fixas (`/`, `/importar`, `/projeto/cadastros/...`, `/projeto/regras`, `/projeto/grade`, `/projeto/cenarios`), sem segmentos dinâmicos, compatíveis com F5 no proxy estático. O outro contêiner estático é verificado no build (`web/out/`) sem chamadas a Google Fonts ou CDNs e com Public Sans WOFF2 + licença OFL versionadas localmente.

### Grade interativa, Rule Builder, SSE e cenários (Fase 6)

A Fase 6 entrega o workspace da grade (`/projeto/grade`), o construtor de regras (`/projeto/regras`), a gestão e comparação de cenários A/B (`/projeto/cenarios`), o cliente HTTP/SSE, o *Conflict Debugger* e o diff visual de perturbação, sem alterar `api/`, `laboratorio-python/`, `benchmarks/cenarios/` nem o contrato v1. As dependências novas são `@dnd-kit/core@6.3.1` para arrastar-e-soltar com `PointerSensor` e `@tanstack/react-virtual@3.15.4` para a Visão Geral virtualizada; o gráfico de convergência é um SVG vetorial puro carregado sob demanda no painel do otimizador (sem Recharts, com tabela alternativa acessível).

O domínio puro em `web/src/dominio/` foi ampliado com:

- `gradeBlocos.ts`: reconstrução determinística de blocos geminados a partir de `padraoBlocos` e derivação de blocos não alocados a partir de `aulasSemanais` (bancada sem campo extra no contrato);
- `grade.ts`: mover bloco, troca atômica, alocação forçada com deslocamento de conflitantes, retirada/recolocação da bancada, travas individuais e em lote, mapa de viabilidade de bloco/sala e ressincronização de `auditoria`, `metricas` e `diferencaPerturbacao` após cada mutação, mantendo o projeto válido pelo schema v1 e desfazível em um único passo pelo Zundo;
- `regras.ts`: prévias em português natural dos oito templates, degraus de prioridade (25/100/500/2000) com peso exato, modelos padrão, atualização de diretrizes globais e validação estrita;
- `iis.ts`: derivação das ações de um clique a partir da estrutura real de `diagnosticoInviabilidade` (`regrasConflitantes`, `acoesSugeridas`, `idsRegras`, `entidades` e `travas`) e aplicação de relaxar, desativar, destravar ou navegar à disponibilidade docente;
- `cenarios.ts`: criação/duplicação/exclusão de cenários, validação de opções e perturbação, comparação A/B com métricas auditadas e diff enriquecido com nomes, disciplinas e ids para salto;
- `gradeAnalise.ts` e `gradeAuditoria.ts`: consultas de detalhe de alocação, inspeção de conflitos locais, resumo docente, visões e auditoria segura.

O avaliador de viabilidade agora aceita sobreposição de sala e avalia blocos completos (`avaliarMapaViabilidadeBloco`), mantendo a meta de mapa abaixo de 10 ms no Cenário 05. O estado de interface não histórico fica em `web/src/estado/interface-grade.ts` e o cenário ativo por projeto é persistido em metadados do IndexedDB. A grade oferece quatro visões sincronizadas, Peek & Jump, travas em lote, bancada recolhível, drag-and-drop com mapa calculado uma única vez no início do arraste e Pick & Place por clique/teclado (WCAG 2.5.7) com gaveta inferior no mobile, Agenda do Dia com deslize e Semana Panorâmica.

A integração com a `ApiWeb` fica em `web/src/servicos/cliente-otimizacao.ts` e em `web/src/estado/otimizacao.ts`:

- o stream SSE é lido com `fetch()` + `ReadableStream` + `TextDecoder`, enviando o token exclusivamente em `X-Token-Otimizacao` e nunca em query string, com `Last-Event-ID` nas reconexões e `AbortController` para limpeza;
- `POST /api/otimizacoes` usa `projetarRequisicaoOtimizacao` com teto local de 2 MB e trata `400`, `401`/`404`, `413`, `429` (com contagem regressiva de `Retry-After`) e falhas de rede;
- o snapshot `GET /api/otimizacoes/{id}` e a parada graciosa `POST .../parar` usam o mesmo cabeçalho; a referência efêmera (`idOtimizacao`, token, último evento, projeto, cenário e expiração de 15 min) fica somente em `sessionStorage` e é removida ao concluir, cancelar ou expirar;
- ao retornar a aba (`visibilitychange`) ou a rede (`online`), o snapshot é consultado: se o job terminou, o `ResultadoOtimizacao` é aplicado ao cenário; se ainda está ativo, o stream é reaberto com `Last-Event-ID`;
- o coordenador global fica montado no shell do projeto e o resultado é incorporado ao cenário ativo como um passo desfazível.

A validação E2E real fica isolada em `web/e2e/` e não entra no `package.json`, no lockfile nem no job `Web`: `executar-e2e.sh` sobe, em contêineres descartáveis, Redis 7 em RAM, `ApiWeb`, `TrabalhadorOtimizacao`, `MotorCli`, build estático servido por um proxy same-origin `/api/` e Playwright na imagem oficial, com `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` no momento do uso do módulo. A bateria cobre Desktop 1280×800 e Mobile 360×800 nos fluxos de edição/travas/regras, arrastar-e-soltar, SSE com parada graciosa, IIS real com correção de um clique e nova otimização, perturbação mínima com diff, Visão Geral virtualizada do Cenário 05 sem overflow e retomada mobile por `visibilitychange`. O build final usa `NEXT_PUBLIC_API_URL` vazio (mesma origem) e a saída `web/out/` é verificada para não conter URLs de localhost, internas ou externas.

### Central de Exportação 100% local, File System Access e PWA offline (Fase 7)

A Fase 7 entrega a Central de Exportação (`/projeto/exportar`), os cinco layouts PDF vetoriais, a pasta de trabalho Excel com fórmulas nativas, o salvamento local via File System Access API, o compartilhamento mobile e o PWA offline. Ela não altera `api/`, `laboratorio-python/`, `benchmarks/cenarios/` nem o contrato `.grade.json` v1. As dependências novas de produção são `pdf-lib@1.17.1` e `@pdf-lib/fontkit@1.1.1`; `fflate@0.8.4` é usada apenas em testes para inspecionar o OOXML gerado.

**Domínio puro e modelos compartilhados.** `web/src/dominio/exportacao/` contém tipos, configuração e preparação pura (`preparacao.ts`): filtros combinados, blocos geminados mesclados apenas quando consecutivos e sem cruzar intervalo/almoço, páginas dos cinco layouts, resumos docentes (carga prevista mínima/máxima, alocada, dias e janelas), ocupação/lotação de espaços, violações da auditoria e `Base Plana (Dados)` com exatamente as colunas `Dia`, `Turno`, `Tempo`, `Inicio`, `Fim`, `Turma`, `Disciplina`, `Professor`, `Sala` e `Travada`. A mesma preparação alimenta a pré-visualização HTML, os geradores de arquivo e os testes; a interface não recalcula regras de negócio.

**PDF vetorial.** `web/src/servicos/exportacao/pdf.ts` usa `pdf-lib` + fontkit e é carregado exclusivamente por `import()` dinâmico. As fontes `public-sans-regular.ttf` e `public-sans-bold.ttf` ficam versionadas em `web/public/fontes/` com licença OFL e são embutidas por subsetting, sem fontes padrão WinAnsi e sem CDN. O gerador recebe os bytes das fontes e o PNG do brasão, o que permite testes reais em Node e uso offline no navegador. Os layouts são Mural de Turmas (A4 paisagem, uma turma por página), Horários de Professores (A4 retrato, um ou até dois docentes por página sem dividir bloco), Ocupação de Salas e Laboratórios (A4 paisagem, um espaço por página, com continuação identificada quando há muitos turnos), Quadro Mestre (A3 paisagem com uma página por turno; A4 paisagem com continuação por turno quando necessário para preservar legibilidade) e Relatório de Auditoria e Lotação (A4 retrato, tabela contínua com cabeçalho repetido). Os dois estilos — Colorido Pastel e Econômico P&B — usam a mesma geometria, com hachuras vetoriais em intervalos/almoço.

**Pasta de trabalho Excel.** `web/src/servicos/exportacao/planilha.ts` é o único módulo de exportação que importa `exceljs`, carregado sob demanda. Gera `Resumo e Lotação` (fórmulas nativas em inglês canônico, como `COUNTIF('Base Plana (Dados)'!$H$2:$H$N,$A2)`, `MAX` e `SUM`, com `fullCalcOnLoad` e resultados armazenados coerentes), `Quadro Geral - [Turno]` (painéis congelados e ajuste de impressão para uma página de largura), `Turmas` e `Professores` (grades mescladas para geminadas, quebras de página explícitas e opção de uma aba por entidade), `Salas e Recursos` e `Base Plana (Dados)` sem nenhuma célula mesclada, com filtro automático. `ocultarProfessores` vale para a pré-visualização e os PDFs; as abas técnicas do Excel mantêm os docentes completos para não quebrar fórmulas e auditoria.

**Persistência local e privacidade.** O banco Dexie evolui para a versão 2 de forma aditiva com as tabelas `preferenciasExportacao`, `brasoes` e `backupLocal`, sem alterar as tabelas existentes nem o schema do projeto. O brasão aceita PNG/JPEG/WebP até 2 MB, tem assinatura de arquivo validada, é normalizado no navegador para PNG de até 512 px e fica apenas no IndexedDB; ao excluir o projeto, preferências, brasão e estado de backup são removidos em cascata. O brasão e as preferências nunca entram em `ProjetoGrade` nem em `RequisicaoOtimizacao`; os testes comparam a projeção da requisição para garantir ausência do conteúdo local.

**Arquivo, atalho e compartilhamento.** `web/src/servicos/arquivo-grade.ts` suporta `showOpenFilePicker`/`showSaveFilePicker`, guarda o handle autorizado somente em memória durante a sessão por projeto e reutiliza-o em `Ctrl+S`/`Cmd+S` para gravar o `.grade.json` diretamente. O atalho é interceptado no shell com `preventDefault()` antes da verificação de campos editáveis, sem substituir `Ctrl+Z`/`Ctrl+Y`; cancelamentos (`AbortError`) são silenciosos. Sem File System Access API, o salvamento faz fallback para download Blob. O store rastreia edições desde o último backup, persiste o contador no IndexedDB e exibe um lembrete discreto após cinco edições. `web/src/servicos/compartilhamento.ts` usa `navigator.share` + `navigator.canShare({ files })`; cancelamento do menu nativo (`AbortError`) encerra sem download nem erro, e somente ausência de suporte ou falha real recorre ao download local.

**PWA e Service Worker.** `web/public/manifest.webmanifest` e os ícones PNG/SVG do monograma em `web/public/icones/` são versionados. `web/scripts/gerar-sw.mjs` roda após `next build` (script `pnpm build`), percorre `web/out/`, mapeia `index.html` para rotas estáticas, inclui HTMLs, payloads `.txt` do App Router, chunks assíncronos, fontes TTF/WOFF2, ícones, manifesto e exemplo, calcula versão SHA-256 determinística e grava `web/out/sw.js`. O Service Worker faz `cache.addAll` no install, limpa caches antigos no activate, usa cache-first apenas para URLs da lista de precache e deixa **sem qualquer cache** `/api`, `/api/*`, `/saude`, `/metricas`, SSE, requisições não-GET, cross-origin e `/sw.js`. A atualização não usa `skipWaiting` automático: o cliente mostra “Nova versão disponível” e só envia `ATIVAR_ATUALIZACAO` após ação do usuário. O registro em `web/src/servicos/pwa.ts` ocorre apenas em produção, com `updateViaCache: "none"`. `web/src/estado/otimizacao.ts` verifica `navigator.onLine === false` antes de qualquer chamada e explica que a otimização automática exige conexão, mantendo edição e exportação locais. O código do Service Worker e da Central não usa `eval`, `new Function` nem scripts inline, permanecendo compatível com a CSP estrita da Fase 8.

**Validação.** `web/e2e/executar-e2e.sh` executa também os fluxos 7 e 8 em Desktop e Mobile: exportação local do Cenário 05 com validação dos PDFs e do `.xlsx` baixados por `pdf-lib`/`exceljs`, zero chamadas `/api`, upload/persistência de brasão, `Ctrl+S` com handle simulado, Web Share e cancelamento, e o fluxo offline com Service Worker ativo, F5 offline, precache completo (incluindo chunks dinâmicos e fontes TTF), edição manual com `Ctrl+Z`, primeira geração de PDF/Excel sem rede, backup local e mensagem clara ao tentar otimizar. A validação de build em `web.yml` confirma `manifest.webmanifest`, `sw.js`, ícones, fontes TTF, ausência de URLs externas/localhost e que os chunks de PDF e Excel não aparecem em nenhum HTML inicial. O build também é validado com `--network none`.

## Evolução prevista

- **MVP:** cadastros, importação, restrições rígidas e globais principais, solver assíncrono via SSE, diagnóstico IIS, edição com trava e exportação PDF/Excel.
- **V2:** Rule Builder completo com os 8 templates, perturbação mínima com diff visual, cenários A/B, PWA offline e experiência mobile Pick & Place.
- **V3:** deslocamento entre campi com turnos assíncronos, agrupamentos complexos de itinerários, substituições diárias e integrações externas opcionais.
