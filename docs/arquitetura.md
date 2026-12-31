# Arquitetura do GeraTable

## Visão geral

O GeraTable é uma aplicação web de código aberto para montagem, auditoria e edição de horários escolares. A arquitetura é **Local-First e stateless no servidor**: cadastros, projetos, grades, preferências e exportações vivem no dispositivo do usuário (IndexedDB e arquivos `.grade.json`); o servidor recebe apenas o recorte temporário necessário para uma otimização e devolve o resultado por SSE.

```mermaid
flowchart LR
  U[Usuário / PWA] -->|HTTPS| C[Caddy<br/>TLS, HSTS, CSP, 2 MB, SSE]
  C -->|web/out| W[Web estática]
  C -->|/api, /saude| A[ApiWeb stateless]
  A -->|fila e eventos| R[(Redis em memória)]
  A -->|SSE| U
  R --> T[TrabalhadorOtimizacao]
  T -->|stdin/stdout| M[MotorCli descartável]
  M -->|OR-Tools CP-SAT| T
  W -->|IndexedDB e .grade.json| L[(Dispositivo local)]
```

Princípios estruturais:

- **Zero persistência escolar no servidor:** não há contas, login, banco de dados nem volume de dados escolares. O `.grade.json` é o arquivo portátil de verdade e pode ser aberto, editado e exportado localmente.
- **Servidor mínimo:** `ApiWeb` valida o contrato e os limites de abuso, enfileira no Redis volátil e transmite SSE; `TrabalhadorOtimizacao` executa um job por vez em um subprocesso `MotorCli` descartável.
- **Portabilidade de infraestrutura:** o mesmo Compose roda em servidor escolar, VPS compartilhada ou dedicada, máquina virtual de nuvem e atrás de Caddy do systemd; os limites de CPU, memória, swap e PIDs são parametrizados no `.env`.
- **Segurança por padrão:** HTTPS, HSTS, CSP estrita com hashes gerados no build, CORS explícito, limite de 2 MB em duas camadas, rate limit, tokens efêmeros, contêineres não root/read-only, Redis sem disco e observabilidade Zero-PII.

## Fronteiras entre camadas

| Caminho | Responsabilidade permitida | Proibições |
| :--- | :--- | :--- |
| `laboratorio-python/` | Pesquisa operacional pura com OR-Tools CP-SAT, auditor independente, scripts de benchmark e validação de gabaritos. `contrato/` lê, escreve e valida o `.grade.json` v1 em Python puro. | Proibido conter framework web, API, fila, Redis, worker, autenticação ou dependência de produção. Proibido importar OR-Tools em `contrato/` ou `validador/`. |
| `api/src/ContratosCompartilhados/` | Contratos C# com `System.Text.Json`, validação e modelos do `.grade.json` e de `RequisicaoOtimizacao`. | Não depende de ASP.NET, Redis, rede ou banco. |
| `api/src/MotorOtimizacao/` | Motor C# puro com CP-SAT: pré-processamento, modelo, restrições, autômato, regras, quebra de simetria, perturbação, IIS e pós-processamento. | Sem rede, Redis, HTTP, disco de persistência ou infraestrutura de fila. |
| `api/src/MotorCli/` | Executável descartável por tarefa, executado pelo trabalhador via `stdin`/`stdout`. | Não é serviço residente, não mantém estado entre jobs e não acessa Redis. |
| `api/src/TrabalhadorOtimizacao/` | Worker Service que consome um job por vez e lança o `MotorCli` em subprocesso isolado com watchdog. | Não executa o solver no próprio processo, não processa jobs em paralelo e não persiste dados. |
| `api/src/ApiWeb/` | Minimal API stateless: validação, limite de payload, rate limit, fila efêmera, SSE, parada graciosa e reconexão. | Não persiste cadastros, horários ou arquivos; não acessa banco de dados. |
| `web/src/dominio/` | TypeScript puro: regras, validação local, cálculos de grade, auditoria, viabilidade e exportação. | Proibido importar React, componentes, DOM, APIs de navegador ou bibliotecas de UI. |
| `web/src/contratos/` | Esquemas Zod e tipos derivados do `.grade.json` e de `RequisicaoOtimizacao`, com Zod em modo `jitless`. | Não depende de React, estado global ou DOM. |
| `web/` | Interface Local-First, IndexedDB, importação/exportação locais, SSE e PWA offline. | Sem persistência remota ou contas. ExcelJS, `pdf-lib`/fontkit ficam isolados e são carregados apenas por `import()` dinâmico. Rotas estáticas fixas sem `[id]`; Playwright isolado em `web/e2e/`, fora das dependências de produção. |
| `infra/` | Dockerfiles endurecidos, Caddyfiles, scripts de validação/estresse/abuso e operação. | Não expõe Redis ou trabalhador; não persiste Redis em disco; não grava dados escolares. |
| `benchmarks/` | Oito cenários sintéticos e gabaritos congelados consumidos por Python, C#, TypeScript e testes de produção. | Proibido conter dados reais. |

## Contrato `.grade.json` v1

O contrato é a fonte única de verdade compartilhada entre Zod (`web/src/contratos/`), `System.Text.Json` (`api/src/ContratosCompartilhados/`), Python puro (`laboratorio-python/contrato/`) e a documentação [contrato-grade-json.md](contrato-grade-json.md). Qualquer alteração de campo, tipo, enum, regra ou semântica é refletida simultaneamente nesses pontos e validada contra todos os cenários e gabaritos.

A raiz contém `projeto`, `calendario`, `entidades`, `matrizCurricular`, `restricoes` e `cenarios`. As restrições reúnem seis diretrizes globais e oito templates polimórficos em `regrasPersonalizadas`, discriminados por `tipo`. O tempo é híbrido (índice discreto do turno + minutos absolutos de início/fim). A `RequisicaoOtimizacao` enviada à API é apenas o recorte do cenário ativo, respeita o limite de 2 MB e devolve somente o bloco `resultado`.

## Motor CP-SAT e paridade

O motor existe em duas implementações com os mesmos nove módulos: `laboratorio-python/motor/` e `api/src/MotorOtimizacao/` (`PreProcessador`, `ConstrutorModelo`, `RestricoesGeminadas`, `AutomatoJanelas`, `CompiladorRegras`, `QuebraSimetria`, `OtimizadorPerturbacao`, `DiagnosticoIis` e `PosProcessador`). As duas usam a mesma versão do OR-Tools (`9.15.6755`) e passam pelo auditor independente em Python e C#, sem importar OR-Tools nos auditores. O auditor em TypeScript (`web/src/dominio/auditor.ts`) aplica as mesmas verificações à grade aberta na interface; uma verificação nova entra nos três, com a mesma mensagem.

Técnicas aplicadas:

- variáveis booleanas esparsas apenas em slots válidos após poda estática;
- ocupação docente por slot, intervalos por minutos absolutos e não-choque;
- autômato determinístico de quatro estados para janelas;
- aulas geminadas em sub-eventos de bloco fixo, proibidos de cruzar intervalos/almoço quando rígidos;
- quebra de simetria de aulas idênticas, blocos geminados e grupos de recursos;
- IIS por suposições e minimização (MUS) apenas quando o modelo é inviável;
- perturbação mínima com *warm start*, distância de Hamming hierárquica e duas etapas;
- pós-processamento determinístico de salas e recursos intercambiáveis.

Parâmetros de produção: exatamente 4 threads, teto de tempo de 120 a 180 s (o servidor sobrescreve para no máximo 180 s), parada automática com 1% de folga relativa, presolve ativo e linearização nível 2. O oráculo determinístico usado na paridade dos Cenários 01 e 08 usa 1 thread, semente fixa e orçamento `max_deterministic_time` do CP-SAT, com portfólio determinístico de sementes para a dica inicial; o resultado não depende da velocidade da CPU.

Os oito cenários sintéticos e os gabaritos estão em [benchmarks/README.md](../benchmarks/README.md). O Cenário 05 (36 turmas, 900 aulas) tem montagem C# abaixo de 2 s, pico de memória muito abaixo de 3,2 GB e custo compatível com o laboratório Python. O Cenário 08 tem variáveis e restrições idênticas às do Python (`3.064` e `6.919`).

## API stateless, fila efêmera e SSE

`api/src/ApiWeb/` é uma Minimal API ASP.NET Core .NET 10 com Workstation GC (`ServerGarbageCollection=false`), `System.Text.Json` estrito, Kestrel sem cabeçalho `Server` e limite de corpo de 2 MB. O contrato completo de rotas, eventos, chaves Redis e TTLs está em [contrato-api-sse-redis.md](contrato-api-sse-redis.md).

Fluxo de uma otimização:

1. `POST /api/otimizacoes` recebe `RequisicaoOtimizacao`, verifica corpo/profundidade 16/contrato/tetos semânticos antes de qualquer enfileiramento, normaliza o limite de tempo e aplica rate limit por IP (padrão 3 criações/10 min), trava de 1 job ativo por IP e teto global de 10 pendentes.
2. A API gera ID e token efêmero de 128 bits, guarda apenas o SHA-256 do token no Redis e enfileira o payload com TTL máximo de 900 s.
3. `TrabalhadorOtimizacao` retira um job por vez, marca `executando`, executa `MotorCli` em subprocesso isolado via `stdin`/`stdout` (`--resultado-no-evento`, sem arquivos temporários), faz leitura concorrente de `stdout`/`stderr`, aplica watchdog de 15 s após o limite interno e `SIGTERM`/kill da árvore na parada.
4. Eventos `na_fila`, `posicao_fila`, `executando`, `progresso` e terminais (`concluido`, `cancelado`, `erro`, `tempo_esgotado`) são gravados em Stream + Pub/Sub e entregues via `GET /api/otimizacoes/{id}/eventos`, autenticado por cabeçalho `X-Token-Otimizacao` (token em query é rejeitado), com `Last-Event-ID` para reconexão, heartbeats e `X-Accel-Buffering: no`.
5. `GET /api/otimizacoes/{id}` fornece snapshot para retomada mobile; `POST /api/otimizacoes/{id}/parar` é idempotente e devolve a melhor solução válida disponível.

A camada Redis fica em `api/src/ApiWeb/Infraestrutura/Redis/Compartilhado/`, é compilada também no trabalhador por link de arquivos e não referencia ASP.NET, OR-Tools nem `MotorOtimizacao`. Todas as chaves recebem TTL; operações de fila/trava/finalização são atômicas em Lua. O payload de entrada é apagado no término; resultados e eventos expiram em até 15 minutos. O Redis roda sem RDB/AOF/volume, com senha, `maxmemory 200mb` e `allkeys-lru`.

### Segurança e observabilidade da API

- Limite de corpo de 2 MB no proxy (Caddy) e na API; profundidade máxima 16; tetos semânticos de 60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras.
- CORS restrito às origens explícitas configuradas (`GERATABLE_Cors__OrigensPermitidas__*`; `*` é rejeitado na inicialização).
- `ForwardedHeaders` restrito a proxies/redes confiáveis (`X-Forwarded-For` sobrescrito pelo Caddy; limite de encaminhamentos 1).
- Token efêmero apenas em cabeçalho; respostas de erro sem stack trace e com `Cache-Control: no-store`.
- Logs estruturados com lista fechada de campos (`timestamp`, `evento`, `nivel`, `idOtimizacao`, `situacao`, tempos, `picoMemoriaMb`, contagens, `codigoErro`, `ipHash`, `statusHttp`); hash de IP com sal aleatório diário em memória; métricas restritas à rede interna e `/metricas` bloqueado na borda pública.
- Interface `IBarreiraAntiBot` disponível para desafio sem login se houver abuso automatizado.

## Frontend Local-First, grade, exportação e PWA

`web/` é uma aplicação Next.js 16 com exportação estática (`output: "export"`, `trailingSlash: true`), React 19, Base UI, Tailwind CSS v4, Zustand + Immer + Zundo, Dexie/IndexedDB, Zod, TanStack Virtual, `@dnd-kit/core`, PapaParse, ExcelJS (`web/src/dominio/importacao/planilha.ts` e `web/src/servicos/exportacao/planilha.ts`), `pdf-lib` + `@pdf-lib/fontkit` (`web/src/servicos/exportacao/pdf.ts`) e Public Sans local (WOFF2 no app, TTF nos PDFs, licença OFL).

- **Cadastros e importação:** seis telas de cadastro (Calendário e Turnos, Espaços, Disciplinas, Turmas e Subgrupos, Professores com grade de disponibilidade, Matriz Curricular), modelos prontos e importação CSV/Excel em uma página, com conferência antes de gravar e desfazer atômico. Cada cadastro é uma lista com um editor por item; as contas que os editores propõem ficam em `web/src/dominio/{calendario,cadastros,matriz}.ts`.
- **Coerência do projeto:** toda tela grava por `web/src/componentes/edicao.ts`, que mostra o aviso com Desfazer ou o motivo da recusa. Toda edição passa por `conferirProjeto` (`web/src/dominio/coerencia.ts`) antes de ser gravada, porque o que é gravado precisa poder ser lido de volta. Aula cujo dia, tempo ou evento deixou de existir volta para a bancada ou sai da grade, a sala excluída é solta, as regras perdem as citações sem alvo e o cenário que mudaria o mínimo em relação a uma grade que não existe mais passa a gerar do zero; a interface diz o que mudou e Desfazer restaura tudo. Quando a edição tiraria o sentido de uma regra ou contraria o contrato, ela é recusada com o motivo e nada é alterado. Na abertura, `recuperarProjeto` aplica a mesma conferência a um registro local inconsistente e lista os ajustes feitos. A importação de `.grade.json` continua estrita.
- **Salvamento local:** cada edição é gravada no IndexedDB logo depois de feita, e antes de a página ir para segundo plano. As operações do banco passam por uma fila em `web/src/estado/armazenamento.ts`, para que a troca de projeto espere a gravação em curso. Se o navegador recusa a gravação, a edição seguinte tenta de novo, e a troca de projeto só é aceita depois do backup.
- O **Início do avançado** em `/projeto` apresenta a situação da grade, o próximo passo e as pendências calculadas por `web/src/dominio/situacao.ts` e `prontidao.ts`. O guiado usa `/projeto/preparacao` tanto para a preparação quanto para a consulta dos horários.
- **Grade interativa (`/projeto/grade`):** quatro visões (Turma, Professor, Sala e Visão geral virtualizada), travas individuais e em lote, arrastar-e-soltar e alternativas por clique, toque e teclado; no celular, o dia em linha do tempo e a semana inteira na largura da tela. Um mapa só (`web/src/dominio/viabilidade.ts`) diz para onde cada bloco pode ir, simulando a grade como ela ficaria: a mudança é recusada quando cria um problema num lugar que não o tinha, mesmo que resolva outro. Ele serve ao arraste, à lista de destinos e ao encaixe das aulas da bancada.
- **Regras (`/projeto/regras`):** seis diretrizes globais e oito templates polimórficos com prévia viva em português.
- **Textos da interface:** cada informação aparece uma vez por tela, segundo as regras de [identidade-visual-e-ux.md](identidade-visual-e-ux.md#42-texto-da-interface). As mensagens do auditor e do contrato, compartilhadas com Python e C#, viram frases com nomes e horários da escola em `web/src/dominio/auditoriaLegivel.ts`, usadas pelo painel de Auditoria, pela pré-visualização e pelo PDF.
- **Cenários (`/projeto/cenarios`):** um editor para criar, copiar e mudar cada cenário, inclusive a grade que serve de referência à perturbação mínima, e a comparação entre eles, refeita sempre que uma das grades muda.
- O **cliente de geração** usa `fetch` e `ReadableStream` com token apenas em cabeçalho. O laço compartilhado em `web/src/estado/otimizacao.ts` consulta o snapshot, recupera o progresso e a indicação de parada e segue os eventos com `Last-Event-ID` na reconexão. Ao voltar à aba ou recarregar, a referência em `sessionStorage` permite consultar o estado se o servidor ainda o mantiver. O cliente limita falhas consecutivas e a retenção no servidor é de até 15 minutos. O resultado vai para o projeto que o pediu, mesmo com outro aberto.
- **Central de Exportação (`/projeto/exportar`):** 100% no cliente, com pré-visualização paginada, cinco layouts PDF vetoriais (Mural de Turmas, Horários de Professores, Ocupação de Salas e Laboratórios, Quadro Mestre, Relatório de Auditoria e Lotação) nos estilos Colorido Pastel e Econômico P&B, planilha `.xlsx` com fórmulas nativas em inglês canônico e `fullCalcOnLoad`, brasão local normalizado para PNG até 512 px no Dexie v2, File System Access com `Ctrl+S` e fallback Blob, e Web Share API com `AbortError` silencioso.
- **PWA offline:** `web/public/manifest.webmanifest`, ícones 192/512/maskable/apple-touch, Service Worker determinístico gerado no build (`web/scripts/gerar-sw.mjs`) com versão por hash de conteúdo, precache de rotas, payloads `.txt`, chunks dinâmicos, fontes e ícones; `/api`, `/saude`, `/metricas` e SSE nunca entram no cache; atualização só após ação do usuário; `Link` internos usam `prefetch={false}` para funcionar em modo avião.
- **CSP estrita:** `web/scripts/gerar-csp.mjs` gera `build/caddy/seguranca.caddy` com hashes SHA-256 dos scripts inline do Next.js e dos estilos inline das páginas 404; Zod roda em `z.config({ jitless: true })`; `script-src 'self'` sem `'unsafe-inline'`/`'unsafe-eval'`; nenhum componente da Base UI em uso injeta `<style>` (`Select` e `ScrollArea` injetam, e exigiriam o `CSPProvider` com `disableStyleElements`). O E2E de produção comprova zero violações em home, cadastros, grade, SSE, exportação e offline.

### Preparação, conversão e mudança de modo

`componentes/guiado/` apresenta páginas completas na rota estática de preparação. O fragmento da URL identifica a tela sem trazer nomes, IDs ou credenciais. O armazenamento em `estado/armazenamento.ts` restaura o último projeto ou rascunho e a posição local. `dominio/preparacao.ts` combina a prontidão dos cadastros, os requisitos mínimos e a situação de cada turma para recalcular fases, impedimentos, avisos e próximo passo a cada edição.

O banco Dexie na versão 3 acrescenta as tabelas `rascunhos` e `navegacao`. O rascunho tem versão própria, revisão para detectar gravações concorrentes e um ID reservado. `dominio/rascunho.ts` reaproveita os esquemas dos campos e permite listas incompletas. O rascunho aceita a identificação em branco e dispensa entidades provisórias. Somente o projeto real ocupa `projetoAtivo`, usado pelo backup e pelo cliente HTTP.

Na passagem para a revisão das preferências, para a revisão final ou para o avançado, o armazenamento termina as gravações pendentes. Uma transação relê a revisão do rascunho, valida contrato v1, integridade e coerência, insere o projeto e remove o rascunho. Uma segunda conversão encontra o projeto pelo mesmo ID. Uma gravação atrasada não recria o rascunho. Em caso de falha a preparação é mantida. A edição do projeto válido passa por `componentes/edicao.ts` e `conferirProjeto` nos dois modos. Zundo acompanha as edições, enquanto trocar de modo altera somente os metadados locais.

### Geração e versões em uso

`dominio/apresentacaoOtimizacao.ts` projeta estados reais e falhas em orientação para a escola. O resultado usa `resumirSituacaoGrade`, `lerAuditoria` e `listarJanelas`. A tela de conflito oferece as correções do painel comum. O avançado carrega o gráfico sob demanda em “Detalhes do cálculo”. A consulta por turma reaproveita a leitura da grade. A troca simples consulta `listarDestinos`, simula `moverBloco` e confere as consequências antes de gravar uma única edição.

Uma nova geração preserva o cenário com horários e guarda a proposta em outro cenário. O cenário selecionado na grade avançada pode diferir da versão em uso. A adoção e o reconhecimento de uma versão parcial ficam em `navegacao`. `dominio/versoes.ts` compara aulas por evento, dia, turno e tempo. A comparação independe dos IDs de alocação emitidos a cada busca.

Como o contrato usa um cadastro comum a todos os cenários, uma alteração estrutural pode invalidar a leitura dos horários anteriores. Nesse caso, o registro local do projeto guarda o contexto anterior da versão em uso para consulta e exportação em PDF ou Excel. Essa referência é somente para leitura e acompanha o cenário ao desfazer ou excluir. O backup guarda o projeto v1 com os cadastros atuais. Histórico de consulta, modo, rascunhos e opções de navegação ficam fora do backup e da requisição de geração.

## Infraestrutura de produção

A topologia, os presets portáteis de recursos, os dois modos de Caddy, a operação, a atualização/rollback e a tabela dos 25 controles de segurança estão em [implantacao.md](implantacao.md).

- **Imagens:** `infra/docker/Dockerfile.api` (multi-stage SDK→aspnet .NET 10 Debian/glibc, sem OR-Tools, não root), `Dockerfile.trabalhador` (SDK→runtime .NET 10 Debian/glibc com `TrabalhadorOtimizacao` e `MotorCli`), `Dockerfile.web` (Node 24 + pnpm → artefato `web/out` + CSP).
- **Caddy:** `infra/proxy/site.caddy` compartilhado; `Caddyfile` (ACME), `Caddyfile.interno` (CA interna), `Caddyfile.host` (systemd do host); TLS automático, HSTS, CSP/headers, 2 MB, bloqueio de `/metricas`, SSE com `flush_interval -1`, logs filtrados sem IP/query/cabeçalhos e `X-Forwarded-For` confiável.
- **Compose:** `docker-compose.yml` (redis, api, trabalhador), `docker-compose.caddy.yml` (Caddy em contêiner na rede de borda), `docker-compose.proxy-host.yml` (API publicada apenas em `127.0.0.1`). Recursos parametrizados no `.env`, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, zero swap, `ulimits.core: 0` no trabalhador, rotação `10m` × `3`.
- **Scripts:** `preparar-web.sh`, `validar-configuracao.sh`, `auditar-endurecimento.sh`, `smoke-producao.sh`, `ensaiar-producao.sh` (5× Cenário 05, fila de 3 jobs, RAM, abuso, Zero-PII/Zero-Disco), `executar-e2e-producao.sh`/`e2e-producao.cjs` (Playwright/CSP/offline) e `validar-caddy-host.sh`.

## CI e governança

Os workflows em `.github/workflows/` produzem os checks `Higiene e estrutura`, `validar`, `Contratos .NET`, `Contratos Web`, `Laboratorio Python`, `Motor .NET`, `Api .NET`, `Web` e `Infra Docker`. O job `Infra Docker` valida Dockerfiles com Hadolint, Compose/Caddyfiles, constrói as imagens, sobe a stack e executa auditoria de endurecimento + smoke de produção com otimização real e Zero-PII. O Dependabot cobre `github-actions`, NuGet, npm/pnpm, pip e Docker em `/infra/docker`.

O ruleset `Qualidade` protege a `main` com os oito contextos históricos e exige que qualquer novo check seja incorporado somente após comprovação verde; o check `Infra Docker` é produzido pelo workflow `infra.yml` e pode ser promovido a obrigatório após revisão e merge. Issues e pull requests não podem conter segredos nem dados reais de escolas, turmas, professores ou estudantes.
