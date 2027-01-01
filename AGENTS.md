# AGENTS.md

Guia técnico obrigatório para qualquer agente de IA ou pessoa que trabalhe no repositório **GeraTable**, da organização `eemtijca`. Leia integralmente este arquivo, o [CONTRIBUTING.md](CONTRIBUTING.md), a [arquitetura](docs/arquitetura.md), o guia de [implantação](docs/implantacao.md) e os demais documentos de `docs/` antes de alterar qualquer arquivo.

## Escopo e princípios

- O GeraTable é um produto Local-First: cadastros, projetos, grades, preferências e exportações vivem no dispositivo do usuário (IndexedDB e `.grade.json`); o servidor é stateless e nunca persiste dados escolares.
- Não há contas, login, banco de dados ou volume de dados escolares no servidor. Redis é 100% volátil, sem RDB/AOF/volume e com TTL máximo de 15 minutos.
- O contrato `.grade.json` v1 é a fonte única de verdade compartilhada entre Zod, C# e Python. Qualquer mudança de campo, tipo, enum, regra ou semântica deve ser refletida simultaneamente nos cinco pontos de sincronia e validada contra `benchmarks/`.
- Arquivos locais de ambiente (`.env`), certificados, segredos, artefatos de build (`web/out`, `build/`, `infra/dados/`) e arquivos locais não versionados jamais podem entrar no índice, em commits, em issues ou no remoto.
- Em caso de conflito entre hábitos locais e este guia, prevalecem os invariantes operacionais e de segurança aqui registrados.

## Padrões herdados da `eemtijca`

### Commits

- Conventional Commits em português, no presente do indicativo, com escopo opcional: `tipo(escopo): descrição`. Use a terceira pessoa — “adiciona”, “corrige”, “implementa” —, não o imperativo com “você” — “adicione”, “corrija”, “implemente”.
- Tipos: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`, `build`, `revert` e `deps`.
- Commits atômicos: uma mudança lógica completa por commit, sem trabalho em andamento nem correção de revisão no histórico publicado.
- Antes de publicar, limpe a branch com `git rebase -i --autosquash` quando tiver usado `--fixup`.
- Mudança incompatível usa `!` ou rodapé `BREAKING CHANGE:`.
- Geração relevante por IA leva o rodapé `Assisted-by: ferramenta:modelo`. A responsabilidade pela mudança é de quem a envia.

### Branches

- Parta da `main` atualizada e use `tipo/descricao-curta`, em minúsculas, com hífens, sem acento e sem cedilha.
- Tipos: `feat/`, `fix/`, `hotfix/`, `docs/`, `test/`, `refactor/`, `perf/`, `chore/`, `ci/` e `release/`.
- Agentes não enviam commits nem abrem pull request a partir de nomes gerados pela ferramenta, como `claude/...`. Crie a branch no padrão antes do primeiro envio; se o ambiente restringir o envio a outro nome, peça autorização a quem conduz a sessão.
- Todos os commits do assunto ficam em uma única branch e um único pull request.

### Pull requests, etiquetas e revisão

- Abra o pull request somente finalizado, com verificações aplicáveis em contêineres passando, documentação e `CHANGELOG.md` atualizados e diff revisado.
- Aplique uma etiqueta de tipo e uma de área; fora do tipo `docs`, a área é obrigatória. Aplique também a etiqueta de impacto de versão quando o título indicar impacto.
- Aplique as etiquetas obrigatórias por ação humana com `gh pr create --label ...` ou `gh pr edit <número> --add-label ...`. O classificador em `pull_request_target` não redispara o check `validar`, porque alterações feitas com `GITHUB_TOKEN` não geram novos eventos `pull_request`.
- O título do pull request segue Conventional Commits. O corpo usa o template `.github/pull_request_template.md`; não use `gh pr create --fill`.
- Todo pull request exige aprovação de mantenedor do `.github/CODEOWNERS`. Agentes não mesclam pull requests sem essa aprovação.
- Se o CI falhar depois da abertura, converta para rascunho com `gh pr ready --undo`; marque como pronto com `gh pr ready` somente quando tudo estiver verde.
- O merge na `main` é exclusivamente por squash. Não faça push direto na `main` com rulesets ativos.
- Issues e pull requests não podem conter segredos nem dados reais de escolas, turmas, professores ou estudantes.
- Não crie tags de release nem altere rulesets sem solicitação explícita e revisão humana.

### Etiquetas adaptadas ao GeraTable

- Tipo: `bug`, `enhancement`, `documentation`, `dependencies`, `refactor`, `testes`, `ci`, `desempenho`, `manutencao`.
- Área: `area: api`, `area: web`, `area: laboratorio-python`, `area: benchmarks`, `area: infra`, `area: docs`, `area: governanca`.
- Prioridade e triagem: `prioridade: alta`, `prioridade: media`, `prioridade: baixa`, `triagem`.
- Impacto: `versao: maior`, `versao: menor`, `versao: correcao`.
- O catálogo canônico é `.github/labels.json` e o mapeamento por caminhos é `.github/labeler.yml`.

## Docker e GitHub CLI

### Desenvolvimento exclusivamente em contêineres

- **Proibido** instalar pacotes, SDKs, runtimes ou ferramentas globais na máquina host.
- **Proibido** depender de Node, npm, pnpm, Python, .NET, OR-Tools, linters ou formatadores instalados no host.
- Todo build, lint, teste, formatação, validação de schema, verificação de Markdown, shell ou workflow deve rodar em contêiner Docker descartável, exceto os comandos de orquestração que já usam Docker (`docker compose`, scripts em `infra/scripts/`) e Git/`gh` no host.
- Use imagens oficiais ou confiáveis e, quando possível, fixe versões ou digests. Monte o repositório como volume e remova o contêiner com `--rm`.
- Exemplo de validação estrutural:

```bash
docker run --rm --user "$(id -u):$(id -g)" --entrypoint sh -v "$PWD:/repo" -w /repo alpine/git .github/scripts/verificar-estrutura.sh
```

### GitHub exclusivamente via CLI

- Opere issues, pull requests, workflows, releases, etiquetas, configurações e rulesets com `gh`.
- Confirme a sessão com `gh auth status`.
- Use `gh run list`, `gh run watch` e `gh run view --log-failed` para verificar o CI.
- Não improvise alternativas inseguras quando o token não tiver determinado escopo. Registre o erro exato e informe a limitação.
- Nunca registre tokens, segredos ou dados pessoais em comandos, logs ou arquivos.

## Idioma e nomenclatura

- Todo o repositório é escrito em português.
- Pastas, arquivos, identificadores técnicos, chaves JSON, enums e nomes de branch usam português sem acentos e sem cedilha, em `camelCase` ou `snake_case`, sem espaços. Exceções: `Dockerfile.*`, `docker-compose*.yml`, `.env.example`, arquivos de governança em maiúsculas (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, etc.), projetos/arquivos C# em PascalCase em `api/`, arquivos TypeScript em camelCase/PascalCase em `web/src/` e nomes exigidos pelo GitHub.
- Textos de interface, documentação, relatórios, issues, pull requests e mensagens ao usuário usam português corretamente acentuado.
- Variáveis de ambiente e serviços Compose documentados usam maiúsculas sem acento/cedilha (ex.: `REDIS_SENHA`, `TRABALHADOR_CPUS`, `CADDYFILE`).
- O script de higiene rejeita acentos, cedilha, caracteres não ASCII e espaços em qualquer caminho versionado, aceitando explicitamente as exceções acima.
- Documentação e comentários descrevem o produto no tempo presente, sem linguagem de processo interno nem arquivos locais de planejamento.

## Fronteiras estritas entre camadas

| Caminho | Responsabilidade permitida | Proibições |
| :--- | :--- | :--- |
| `laboratorio-python/` | Pesquisa operacional pura com OR-Tools CP-SAT, auditor independente, scripts de benchmark e validação de gabaritos. `laboratorio-python/contrato/` implementa leitura, escrita e validação estrita do `.grade.json` v1 em Python puro, sem OR-Tools. | Proibido conter framework web, API, fila, Redis, worker, autenticação ou qualquer dependência de infraestrutura de produção. Proibido importar OR-Tools em `contrato/` ou `validador/`. |
| `api/src/ContratosCompartilhados/` | Contratos C# com `System.Text.Json`, validação e modelos do `.grade.json` e de `RequisicaoOtimizacao`. | Não pode depender de ASP.NET, Redis, rede ou banco. |
| `api/src/MotorOtimizacao/` | Motor C# puro com CP-SAT: pré-processamento, construção do modelo, restrições, autômato, regras, quebra de simetria, perturbação, IIS e pós-processamento. | Proibido acesso a rede, Redis, HTTP, disco de persistência ou infraestrutura de fila. |
| `api/src/MotorCli/` | Executável descartável por tarefa, chamado pelo trabalhador para executar uma otimização e encerrar. | Não é serviço residente, não mantém estado entre jobs e não acessa Redis diretamente. |
| `api/src/TrabalhadorOtimizacao/` | Worker Service que consome um job por vez, lança o `MotorCli` em subprocesso isolado e devolve a RAM ao Linux. | Não executa o solver no próprio processo, não processa jobs em paralelo e não persiste dados. |
| `api/src/ApiWeb/` | Minimal API stateless: validação, limite de payload, rate limit, fila efêmera, SSE, parada graciosa e reconexão. | Não persiste cadastros, horários ou arquivos; não acessa banco de dados. |
| `web/src/dominio/` | TypeScript puro: regras, validação local, cálculos de grade, auditoria, viabilidade e exportação. | Proibido importar React, componentes, DOM, APIs de navegador ou bibliotecas de UI. |
| `web/src/contratos/` | Esquemas Zod e tipos derivados do `.grade.json` e de `RequisicaoOtimizacao`, com `z.config({ jitless: true })`. | Não pode depender de React, estado global ou DOM. |
| `web/` | Interface Local-First, IndexedDB, importação/exportação locais, SSE e PWA offline. | Sem persistência no servidor ou contas. ExcelJS fica isolado em `web/src/dominio/importacao/planilha.ts` e `web/src/servicos/exportacao/planilha.ts`; `pdf-lib`/fontkit em `web/src/servicos/exportacao/pdf.ts`; carregados somente por `import()` dinâmico. Rotas do App Router são estáticas fixas, sem `[id]`; Playwright fica isolado em `web/e2e/`; o token SSE nunca vai em query string; o Service Worker mantém `/api`, `/saude`, `/metricas` e SSE fora do cache; brasão/preferências locais nunca entram em `ProjetoGrade` ou `RequisicaoOtimizacao`. |
| `infra/` | Dockerfiles, Caddyfiles, `docker-compose*.yml`, scripts de validação/estresse/abuso e operação. | Não pode expor Redis ou trabalhador; não pode persistir Redis em disco; não pode gravar dados escolares; não pode usar `unsafe-inline`/`unsafe-eval` na CSP. |
| `benchmarks/` | Cenários sintéticos `.grade.json` e gabaritos congelados, consumidos por Python, C#, Zod e ensaios de produção. | Proibido conter qualquer dado real. |

## Contrato `.grade.json` e sincronia obrigatória

O rascunho versionado em `web/src/dominio/rascunho.ts` é local e admite preenchimento incompleto. A conversão usa `validarConversao` e uma transação no IndexedDB. Preserve o isolamento entre rascunho, projeto e metadados locais. Só o projeto validado pode alimentar a geração e o backup. Os modos compartilham as operações de edição, o histórico e o acompanhamento da geração. Centralize a linguagem escolar em `dominio/apresentacaoOtimizacao.ts` e confira os fluxos em `web/e2e/guiado.cjs` ao alterar esse caminho.

O contrato portátil `.grade.json` v1 é a fonte única de verdade compartilhada entre Zod, Python e `System.Text.Json`. Qualquer alteração de campo, tipo, enum, regra, validação ou semântica deve ser refletida **simultaneamente** em:

1. `web/src/contratos/` (Zod e tipos TypeScript);
2. `api/src/ContratosCompartilhados/` (contratos e validação C#);
3. `laboratorio-python/` (leitura, escrita e validação Python);
4. `docs/contrato-grade-json.md` (documentação humana);
5. `benchmarks/` (validação contra todos os cenários e gabaritos aplicáveis).

Regras do contrato:

- Suporta versionamento por `versaoEsquema` e tempo híbrido com índice discreto do tempo e minutos absolutos de início/fim.
- Seções da raiz: `projeto`, `calendario`, `entidades`, `matrizCurricular`, `restricoes` e `cenarios`.
- O contêiner de regras contém 6 diretrizes globais e 8 templates polimórficos em `regrasPersonalizadas`, discriminados por `tipo`.
- A `RequisicaoOtimizacao` enviada à API contém apenas o recorte do cenário ativo, respeita o limite de 2 MB e devolve somente o bloco `resultado`.
- Alteração de contrato sem atualização dos cinco pontos, sem validação em Zod e C# e sem rodada de paridade contra `benchmarks/` não está concluída.

## Invariantes operacionais e de segurança

| Serviço | Stack | Limite padrão parametrizável |
| :--- | :--- | :--- |
| Web estática + Caddy | Arquivos `web/out/` servidos pelo Caddy 2 | 0,25 vCPU / 128 MB (proxy em contêiner) |
| `ApiWeb` | ASP.NET Core Minimal API .NET 10, Workstation GC | 0,5 vCPU / 256 MB |
| Redis | Redis 7 sem persistência em disco | 0,25 vCPU / 256 MB, teto de 200 MB com LRU |
| `TrabalhadorOtimizacao` + `MotorCli` | Worker .NET 10 + OR-Tools CP-SAT | 4 vCPUs / 4 GB de RAM, prioridade baixa (`cpu_shares: 256`), swap desativado |

Invariantes não negociáveis:

- **Sem contas e sem banco persistente:** cadastros, grades e arquivos vivem no dispositivo do usuário (IndexedDB e `.grade.json`). O servidor nunca grava dados escolares em disco.
- **Redis volátil:** exclusivamente em memória, sem AOF/RDB/volume, TTL máximo de 15 minutos, senha obrigatória, rede interna sem porta publicada.
- **Uma otimização por vez:** o trabalhador processa um único job, com exatamente 4 threads, em subprocesso descartável `MotorCli`; ao encerrar, a memória nativa C++ é devolvida ao Linux.
- **Limites rígidos e portáteis:** recursos parametrizados no `.env`, `memswap_limit` igual a `mem_limit` (zero swap), `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `ulimits.core: 0`, `DOTNET_EnableDiagnostics=0`, usuários não root e `pids_limit` explícito.
- **Parâmetros de produção:** teto de tempo entre 120 e 180 segundos, parada automática com 1% de folga relativa, presolve ativo e linearização nível 2. O servidor sobrescreve tempo máximo para 180 s e threads para 4.
- **Observabilidade Zero-PII:** logs restritos a campos técnicos fechados (ID do job, status, tempos, pico de RAM, contagens agregadas, código de erro, `ipHash`, status HTTP). Proibido registrar nome de escola, docente, turma, estudante, disciplina, rótulo livre, payload, token ou IP em texto claro, inclusive nos logs do proxy. O proxy não registra query string, cabeçalhos, IP remoto nem cabeçalhos de resposta.
- **Correlação de abuso:** somente hash de IP com sal rotacionado diariamente em memória; métricas acessíveis apenas da rede interna/loopback e bloqueadas na borda pública (`/metricas` → 404).
- **Erros e núcleos:** páginas detalhadas de erro e core dumps desligados em produção; erros da API retornam JSON genérico sem stack trace.
- **CSP e proxy:** CSP estrita gerada no build (`web/scripts/gerar-csp.mjs`), sem `unsafe-inline`/`unsafe-eval`, sincronizada entre Caddy em contêiner e Caddy do systemd; Caddy sobrescreve `X-Forwarded-For` com `{remote_host}`; corpo máximo 2 MB no proxy e na API; buffering desativado somente na rota SSE (`flush_interval -1` e `X-Accel-Buffering: no`).

### Checklist de segurança e privacidade

- [ ] HTTPS obrigatório com HSTS e redirecionamento HTTP → HTTPS.
- [ ] CORS restrito ao domínio oficial.
- [ ] CSP enxuta nos arquivos estáticos, sem `unsafe-inline`/`unsafe-eval`, com hashes gerados no build.
- [ ] Proxy e API limitam o corpo da requisição a 2 MB.
- [ ] Profundidade JSON (16) e tamanho de textos/coleções limitados na API.
- [ ] Tetos semânticos antes da fila: até 60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras.
- [ ] Tempo máximo (180 s) e threads (4) sobrescritos no servidor, ignorando valores maiores do cliente.
- [ ] IP confiável lido somente do proxy local (Caddy sobrescreve `X-Forwarded-For`; `ForwardedHeaders` restrito).
- [ ] Rate limit por IP na criação de jobs (3 a cada 10 minutos).
- [ ] No máximo 1 job ativo ou enfileirado por IP.
- [ ] Teto global de 10 jobs pendentes, com HTTP 429.
- [ ] Token efêmero de 128 bits para leitura do stream SSE e cancelamento de cada job, nunca em query string.
- [ ] Barreira anti-bot sem login disponível se houver abuso automatizado.
- [ ] Redis com senha, em rede Docker privada, sem porta publicada, sem RDB/AOF/volume, `maxmemory 200mb` e `allkeys-lru`.
- [ ] Trabalhador em rede Docker privada, sem porta publicada.
- [ ] Proxy com buffering desativado apenas na rota SSE (`flush_interval -1`, `X-Accel-Buffering: no`).
- [ ] Swap desativado em todos os contêineres e prioridade baixa de CPU no trabalhador.
- [ ] `watchdog` encerra à força o `MotorCli` 15 segundos após o limite interno.
- [ ] Contêineres executam como usuário não root, com sistema de arquivos somente leitura, capacidades removidas e `no-new-privileges`.
- [ ] TTL de 15 minutos no Redis e ausência de volumes persistindo fila ou dados escolares.
- [ ] Logs apenas com métricas técnicas permitidas; nenhuma PII, payload, token ou IP em texto claro.
- [ ] Hash de IP com sal diário em memória; métricas acessíveis somente pela rede local e bloqueadas externamente.
- [ ] Rotação rígida de logs do Docker configurada (`json-file`, `10m` × `3`) e retenção curta documentada no host.
- [ ] Páginas detalhadas de erro e core dumps C++ desligados.
- [ ] Testes de abuso e estresse comprovando tetos de recursos, devolução de RAM, 413/400/401/429 e Zero-PII.

## CI, workflows e rulesets

- `higiene.yml` produz o check `Higiene e estrutura` em `push` na `main`, `pull_request` e execução manual.
- `contratos.yml` produz os checks `Contratos .NET` e `Contratos Web`; o job web depende do artefato de round-trip emitido pelo job .NET.
- `laboratorio-python.yml` produz o check `Laboratorio Python` com `pytest`, cenários rápidos e validação cruzada contra C# e Zod; bateria completa opcional por `workflow_dispatch`.
- `motor-dotnet.yml` produz o check `Motor .NET` com build Release, testes do motor/auditor/CLI, NDJSON, parada graciosa e validação cruzada contra o Zod; bateria completa opcional por `workflow_dispatch`.
- `api-dotnet.yml` produz o check `Api .NET` compilando a solução Release e executando `Contratos.Testes` e `ApiWeb.Testes` contra Redis 7 efêmero em RAM e subprocesso real do `MotorCli`; a suíte do motor é executada no check próprio `Motor .NET`.
- `web.yml` produz o check `Web` com `pnpm install --frozen-lockfile`, ESLint, `tsc --noEmit`, Vitest e `pnpm build` (que gera `out/sw.js`), validando a saída estática sem URLs externas, com manifesto, ícones, fontes TTF e ExcelJS/`pdf-lib` fora dos HTMLs iniciais.
- `infra.yml` produz o check `Infra Docker` com Hadolint, `docker compose config`, validação de Caddyfiles, build das imagens, subida da stack, auditoria de endurecimento via `docker inspect` e smoke de produção (CSP/cabeçalhos, 413, `/metricas`, otimização SSE real do Cenário 01 e Zero-PII).
- `validar.yml` produz o check obrigatório `validar` em `pull_request`, fora de rascunho, com permissões de leitura. Confere o nome da branch, o título e as etiquetas; pull requests do Dependabot e do release-please são isentos do nome da branch e das etiquetas.
- `etiquetas.yml` roda em `pull_request_target` apenas para classificar etiquetas, sem checkout de código do pull request.
- O ruleset `Qualidade` exige na `main` os contextos `Higiene e estrutura`, `validar`, `Contratos .NET`, `Contratos Web`, `Laboratorio Python`, `Motor .NET`, `Api .NET` e `Web`, com status checks estritos, bloqueio de force-push e bloqueio de exclusão, sem bypass. O check `Infra Docker` é produzido pelo workflow e pode ser promovido a contexto obrigatório após revisão e merge.
- O ruleset `Revisão` exige pull request, squash, uma aprovação, revisão de CODEOWNERS, resolução de conversas e bypass de `OrganizationAdmin` somente via pull request.
- O ruleset `Tags de release` protege `refs/tags/v*`.
- Qualquer novo check obrigatório deve corresponder exatamente ao nome do job no workflow e ser adicionado ao ruleset somente depois de comprovadamente verde.

## Dependabot

- `.github/dependabot.yml` monitora `github-actions`, `nuget` em `/api` (incluindo `Google.OrTools` em `MotorOtimizacao`), `npm` em `/web` (pnpm), `pip` em `/laboratorio-python` (com `requirements.txt` e lockfile com hashes) e `docker` em `/infra/docker`.
- Mantenha o padrão da organização: atualização semanal, agrupamento por ecossistema, apenas minor e patch, prefixo de commit `deps` e etiqueta `dependencies`.

## Lista de verificação para agentes

Antes de encerrar uma tarefa:

1. Confirme que a mudança pertence à camada correta e respeita as fronteiras e invariantes deste guia.
2. Execute as validações aplicáveis exclusivamente em contêineres Docker.
3. Verifique que `.env`, certificados, `web/out`, `build/` e `infra/dados/` permanecem fora do índice e do remoto.
4. Verifique que não houve inclusão de segredos, PII ou dados reais.
5. Atualize documentação, contrato, benchmarks e `CHANGELOG.md` quando aplicável.
6. Registre comandos executados, resultados reais e limitações encontradas.
