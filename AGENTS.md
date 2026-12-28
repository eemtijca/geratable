# AGENTS.md

Guia técnico obrigatório para qualquer agente de IA ou pessoa que trabalhe no repositório **GeraTable**, da organização `eemtijca`. Leia integralmente este arquivo, o [CONTRIBUTING.md](CONTRIBUTING.md), a [arquitetura](docs/arquitetura.md) e os demais documentos de `docs/` antes de alterar qualquer arquivo.

## Regra de ouro e escopo

- O repositório está em desenvolvimento sequencial por fases. **Não avance de fase sem cumprir todos os critérios objetivos de pronto da fase atual.**
- A especificação executiva local `especificacao-geratable.md` existe apenas na máquina de referência, é ignorada pelo `.gitignore` e **jamais** pode ser adicionada ao índice do Git, commitada, copiada para `docs/` ou enviada ao remoto.
- A Fase 0 entregou governança, estrutura de diretórios, documentação inicial e CI base. A Fase 1 adicionou o contrato `.grade.json` v1 em C# e Zod, testes de contrato e os oito cenários sintéticos. A Fase 2 adicionou o laboratório de pesquisa operacional em `laboratorio-python/` (incluindo `contrato/` sem OR-Tools), o auditor independente, os nove módulos do motor CP-SAT, os gabaritos em `benchmarks/gabaritos/` e o check `Laboratorio Python`. A Fase 3 adicionou o port verificado em C# (`MotorOtimizacao`, `MotorCli`, auditor independente e suíte `MotorOtimizacao.Testes`) e o check `Motor .NET`. A Fase 4 adicionou a `ApiWeb` stateless, o `TrabalhadorOtimizacao` com subprocesso descartável via `stdin`/`stdout` sem disco e watchdog, a camada Redis volátil com TTL máximo de 15 min, a suíte `ApiWeb.Testes` e o check `Api .NET`, com contrato HTTP/SSE/Redis documentado em `docs/contrato-api-sse-redis.md`. A Fase 5 adicionou a fundação web estática Next.js + Base UI + Tailwind v4, identidade visual em `#008241` documentada em `docs/identidade-visual-e-ux.md`, domínio puro em `web/src/dominio/` com paridade de auditoria/viabilidade/importação, estado Local-First com Zustand/Immer/Zundo/Dexie, seis telas de cadastro, importação CSV/Excel em 4 etapas e o check `Web`. A Fase 6 adicionou a grade interativa desktop/mobile (`/projeto/grade`) com quatro visões, arrastar-e-soltar e Pick & Place, o Rule Builder (`/projeto/regras`), os cenários A/B com perturbação mínima (`/projeto/cenarios`), o cliente HTTP/SSE seguro com recuperação mobile, o Conflict Debugger (IIS) e o diff visual, além dos scripts E2E isolados em `web/e2e/`. A Fase 7 adiciona a Central de Exportação local (`/projeto/exportar`), cinco layouts PDF vetoriais (`pdf-lib` + fontkit e Public Sans TTF local), a planilha Excel com fórmulas nativas, o armazenamento local de brasão/preferências no Dexie v2, File System Access com `Ctrl+S`, Web Share API com cancelamento silencioso e PWA offline com Service Worker determinístico (`web/scripts/gerar-sw.mjs`), mantendo intactos o contrato `.grade.json` v1, `api/`, `laboratorio-python/` e `benchmarks/cenarios/`. Não implemente Dockerfiles de produção, proxy reverso ou `docker-compose.yml` final antes da Fase 8.
- Em caso de conflito entre hábitos locais e este guia, prevalecem os invariantes operacionais e os critérios de fase aqui registrados.

## Padrões herdados da `eemtijca`

### Commits

- Conventional Commits em português, no imperativo, com escopo opcional: `tipo(escopo): descrição`.
- Tipos: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`, `build`, `revert` e `deps`.
- Commits atômicos: uma mudança lógica completa por commit, sem trabalho em andamento nem correção de revisão no histórico publicado.
- Antes de publicar, limpe a branch com `git rebase -i --autosquash` quando tiver usado `--fixup`.
- Mudança incompatível usa `!` ou rodapé `BREAKING CHANGE:`.
- Geração relevante por IA leva o rodapé `Assisted-by: ferramenta:modelo`. A responsabilidade pela mudança é de quem a envia.

### Branches

- Parta da `main` atualizada e use `tipo/descricao-curta`, em minúsculas, com hífens, sem acento e sem cedilha.
- Tipos: `feat/`, `fix/`, `hotfix/`, `docs/`, `test/`, `refactor/`, `perf/`, `chore/`, `ci/` e `release/`.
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
- Todo build, lint, teste, formatação, validação de schema, verificação de Markdown, shell ou workflow deve rodar em contêiner Docker descartável.
- Use imagens oficiais ou confiáveis e, quando possível, fixe versões ou digests. Monte o repositório como volume e remova o contêiner com `--rm`.
- Exemplo de validação estrutural da Fase 0:

```bash
docker run --rm -v "$PWD:/repo" -w /repo alpine/git sh .github/scripts/verificar-estrutura.sh
```

### GitHub exclusivamente via CLI

- Opere issues, pull requests, workflows, releases, etiquetas, configurações e rulesets com `gh`.
- Confirme a sessão com `gh auth status`.
- Use `gh run list`, `gh run watch` e `gh run view --log-failed` para verificar o CI.
- Não improvise alternativas inseguras quando o token não tiver determinado escopo. Registre o erro exato e informe a limitação.
- Nunca registre tokens, segredos ou dados pessoais em comandos, logs ou arquivos.

## Idioma e nomenclatura

- Todo o repositório é escrito em português.
- Pastas, arquivos, identificadores técnicos, chaves JSON, enums e nomes de branch usam português sem acentos e sem cedilha, em `camelCase` ou `snake_case`, sem espaços.
- Textos de interface, documentação, relatórios, issues, pull requests e mensagens ao usuário usam português corretamente acentuado.
- São exceções deliberadas de capitalização:
  - arquivos de governança `README.md` (em qualquer diretório), `CONTRIBUTING.md`, `AGENTS.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, `LICENSE` e `CODEOWNERS`;
  - solução, projetos, diretórios e arquivos C# idiomáticos em PascalCase dentro de `api/`, incluindo `GeradorHorarios.slnx` e os projetos em `api/src/` e `api/tests/`;
  - arquivos TypeScript em camelCase ou PascalCase dentro de `web/src/`, mantendo diretórios em minúsculas;
  - diretórios e nomes exigidos pelo próprio GitHub, como `.github/ISSUE_TEMPLATE`.
- O script de higiene rejeita acentos, cedilha, caracteres não ASCII e espaços em qualquer caminho versionado, aceitando explicitamente as exceções acima.
- Não use caracteres tipográficos especiais em identificadores ou caminhos.

## Fronteiras estritas entre camadas

| Caminho | Responsabilidade permitida | Proibições |
| :--- | :--- | :--- |
| `laboratorio-python/` | Pesquisa operacional pura com OR-Tools CP-SAT, auditor independente, scripts de benchmark e validação de gabaritos. A subpasta `laboratorio-python/contrato/` implementa leitura, escrita e validação estrita do `.grade.json` v1 em Python puro, sem OR-Tools. | Proibido conter framework web, API, fila, Redis, worker, autenticação ou qualquer dependência de infraestrutura de produção. Proibido importar OR-Tools em `contrato/` ou `validador/`. |
| `api/src/ContratosCompartilhados/` | Contratos C# com `System.Text.Json`, validação e modelos do `.grade.json` e de `RequisicaoOtimizacao`. | Não pode depender de ASP.NET, Redis, rede ou banco. |
| `api/src/MotorOtimizacao/` | Motor C# puro com CP-SAT: pré-processamento, construção do modelo, restrições, autômato, regras, quebra de simetria, perturbação, IIS e pós-processamento. | Proibido acesso a rede, Redis, HTTP, disco de persistência ou infraestrutura de fila. |
| `api/src/MotorCli/` | Executável descartável por tarefa, chamado pelo trabalhador para executar uma otimização e encerrar. | Não é serviço residente, não mantém estado entre jobs e não acessa Redis diretamente. |
| `api/src/TrabalhadorOtimizacao/` | Worker Service que consome um job por vez, lança o `MotorCli` em subprocesso isolado e devolve a RAM ao Linux. | Não executa o solver no próprio processo, não processa jobs em paralelo e não persiste dados. |
| `api/src/ApiWeb/` | Minimal API stateless: validação, limite de payload, rate limit, fila efêmera, SSE, parada graciosa e reconexão. | Não persiste cadastros, horários ou arquivos; não acessa banco de dados. |
| `web/src/dominio/` | TypeScript puro: regras, validação local, cálculos de grade, auditoria e transformação do `.grade.json`. | Proibido importar React, componentes, DOM, APIs de navegador ou bibliotecas de UI. |
| `web/src/contratos/` | Esquemas Zod e tipos derivados do `.grade.json` e de `RequisicaoOtimizacao`. | Não pode depender de React, estado global ou DOM. |
| `web/` | Interface Local-First, persistência IndexedDB, importação e exportação locais, SSE e PWA offline. | Não pode depender de persistência no servidor nem de contas de usuário. O ExcelJS fica isolado apenas em `web/src/dominio/importacao/planilha.ts` e `web/src/servicos/exportacao/planilha.ts`; `pdf-lib`/fontkit ficam isolados em `web/src/servicos/exportacao/pdf.ts`; todos são carregados somente por `import()` dinâmico. Rotas do App Router são estáticas fixas, sem `[id]`; o Playwright fica isolado em `web/e2e/`, fora das dependências do build web; o token SSE nunca pode ir em query string. O Service Worker gerado em `web/out/sw.js` deve manter `/api`, `/saude`, `/metricas` e SSE estritamente fora do cache, e o brasão/preferências locais nunca entram em `ProjetoGrade` ou `RequisicaoOtimizacao`. |
| `benchmarks/` | Cenários sintéticos `.grade.json` e gabaritos congelados, consumidos por Python, C# e TypeScript. | Proibido conter qualquer dado real; cenários e gabaritos são versionados a partir da Fase 1/2. |
| `infra/` | Dockerfiles, configuração de proxy, scripts de estresse e operação. | Não pode expor Redis ou trabalhador; não pode persistir Redis em disco. |

## Contrato `.grade.json` e sincronia obrigatória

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

## Invariantes operacionais da VPS compartilhada

A VPS de produção tem **8 vCPUs e 16 GB de RAM** e é compartilhada com outros sistemas da escola. O GeraTable reserva no máximo **4,75 vCPUs e aproximadamente 4,5 GB de RAM em pico**, preservando pelo menos **3,25 vCPUs e 11,4 GB** para os demais serviços.

| Serviço | Stack | Limite obrigatório |
| :--- | :--- | :--- |
| Web (`web/`) | Next.js estático servido pelo proxy | ~0 vCPU e ~20 MB |
| API (`ApiWeb`) | ASP.NET Core Minimal API .NET 10 | 0,5 vCPU e 256 MB, Workstation GC |
| Redis | Redis 7 sem persistência em disco | 0,25 vCPU, 256 MB, teto de 200 MB com LRU |
| Trabalhador e motor | Worker .NET 10 + `MotorCli` + OR-Tools CP-SAT | 4 vCPUs, 4 GB de RAM, prioridade baixa, swap desativado |
| Margem preservada | Demais serviços e SO | Pelo menos 3,25 vCPUs e 11,4 GB livres |

Invariantes não negociáveis:

- **Sem contas e sem banco de dados persistente:** cadastros, grades e arquivos vivem no dispositivo do usuário (IndexedDB e `.grade.json`). O servidor nunca grava dados escolares em disco.
- **Redis volátil:** exclusivamente em memória, sem AOF, sem RDB, sem volume de dados, com TTL máximo de 15 minutos para qualquer chave.
- **Uma otimização por vez:** o trabalhador processa um único job, com exatamente 4 threads, em subprocesso descartável `MotorCli`; ao encerrar, 100% da RAM C++ deve ser devolvida ao Linux.
- **Teto rígido do trabalhador:** 4 vCPUs, 4 GB de RAM, prioridade relativa baixa de CPU e swap desativado.
- **Parâmetros de produção:** teto de tempo entre 120 e 180 segundos, parada automática com 1% de folga relativa de otimalidade, presolve ativo e linearização nível 2. O servidor sobrescreve tempo máximo para 180 s e threads para 4.
- **Observabilidade Zero-PII:** logs estruturados restritos a uma lista fechada de dados técnicos (ID do job, status, tempos de fila/montagem/busca, pico de RAM e contagens agregadas). É proibido registrar nome de escola, docente, turma, estudante, disciplina ou qualquer rótulo livre.
- **Correlação de abuso:** somente hash de IP com sal rotacionado diariamente em memória; métricas restritas à rede local e rotação rígida de logs do Docker.
- **Erros e núcleos:** páginas detalhadas de erro e core dumps C++ desabilitados em produção.

## Lista de verificação de segurança e privacidade

- [ ] HTTPS obrigatório com HSTS e redirecionamento de HTTP.
- [ ] CORS restrito ao domínio oficial.
- [ ] CSP enxuta nos arquivos estáticos.
- [ ] Proxy e API limitam o corpo da requisição a 2 MB.
- [ ] Profundidade JSON e tamanho de textos limitados na API.
- [ ] Tetos semânticos antes da fila: até 60 turmas, 150 professores, 6 turnos, 15 tempos por turno, 1.500 eventos e 100 regras.
- [ ] Tempo máximo (180 s) e threads (4) sobrescritos no servidor, ignorando valores maiores do cliente.
- [ ] IP confiável lido somente do proxy local.
- [ ] Rate limit por IP na criação de jobs (3 a cada 10 minutos).
- [ ] No máximo 1 job ativo ou enfileirado por IP.
- [ ] Teto global de 10 jobs pendentes, com HTTP 429 ao exceder.
- [ ] Token efêmero de 128 bits para leitura do stream SSE e cancelamento de cada job.
- [ ] Barreira anti-bot sem login disponível se houver abuso automatizado.
- [ ] Redis com senha, em rede Docker privada, sem porta publicada e sem escrita em disco.
- [ ] Trabalhador em rede Docker privada, sem porta publicada.
- [ ] Proxy com buffering desativado apenas na rota SSE.
- [ ] Swap desativado nos contêineres; prioridade baixa de CPU no trabalhador.
- [ ] `watchdog` encerra à força o `MotorCli` 15 segundos após o limite interno.
- [ ] Contêineres executam como usuário não root, com sistema de arquivos somente leitura quando possível e capacidades Linux removidas.
- [ ] TTL de 15 minutos no Redis e ausência de volumes persistindo a fila.
- [ ] Logs apenas com métricas técnicas permitidas; nenhuma PII ou rótulo livre.
- [ ] Hash de IP com sal diário em memória; métricas acessíveis somente na rede local.
- [ ] Rotação rígida de logs do Docker configurada.
- [ ] Páginas detalhadas de erro e core dumps C++ desligados.
- [ ] Testes de abuso e estresse comprovando tetos de 4 vCPUs, 4 GB, devolução de RAM e HTTP 429.

## Roteiro sequencial das Fases 0 a 8

| Fase | Entregáveis principais | Critério objetivo de pronto |
| :--- | :--- | :--- |
| **0. Governança e CI** | Análise da `eemtijca`; `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, `LICENSE`, `docs/`, estrutura de pastas e CI base. | Padrão da organização respeitado; invariantes registrados; CI verde na branch principal; rulesets aplicados. |
| **1. Contrato e Benchmarks** | Esquemas v1 em Zod e C# (`ContratosCompartilhados`) e 8 cenários sintéticos em `benchmarks/cenarios/`. | 100% dos 8 cenários validam em Zod e passam em round-trip no .NET, incluindo testes negativos de polimorfismo. |
| **2. Laboratório Python** | Auditor independente, 9 módulos do motor CP-SAT e gabaritos congelados em `benchmarks/gabaritos/`. | Todos os 8 cenários cumprem metas de tempo, memória, IIS mínimo e perturbação mínima com auditoria zerada. |
| **3. Port Verificado C#** | `MotorOtimizacao`, `MotorCli` descartável, auditor em C# e comparador de paridade. | Paridade estrutural e determinística com Python; montagem mais rápida no cenário 05; parada graciosa em menos de 1 s. |
| **4. API Stateless e Fila** | `ApiWeb` (SSE, rate limit, validação), `TrabalhadorOtimizacao` (1 job por vez via subprocesso) e Redis 100% em RAM. | Zero gravação em disco; enfileiramento concorrente sem disputa de CPU; reconexão SSE funcional; API abaixo de 150 MB. |
| **5. Base Local-First e Cadastros** | Next.js estático, Base UI, `web/src/dominio/`, Zustand/Zundo/Dexie, 6 telas de cadastro e importador CSV/Excel. | Validador TS bate 100% com o auditor do backend em menos de 10 ms; auto-save no IndexedDB e undo/redo estáveis. |
| **6. Grade, Regras, SSE e Mobile** | Grade desktop (4 visões, drag-and-drop, pinning), mobile (Pick & Place, agenda, reconexão SSE), Rule Builder, IIS e diff. | Fluxo ponta a ponta validado em desktop e smartphone 360×800, incluindo parada graciosa, IIS e perturbação mínima. |
| **7. Exportação e PWA** | 5 layouts PDF (colorido e P&B), Excel com fórmulas, File System Access, Web Share e PWA offline. | Exportação de 36 turmas 100% no cliente sem chamar a VPS; consulta e edição manual funcionam em modo avião. |
| **8. Empacotamento e VPS** | Dockerfiles endurecidos, `docker-compose.yml` com limites, proxy reverso, testes de estresse e guia de implantação consolidado. | 5 execuções seguidas do cenário 05 respeitam 4 vCPUs/4 GB, devolvem 100% da RAM e passam no ensaio de abuso. |

Regras de avanço:

- Não implemente artefatos da fase seguinte enquanto houver critério objetivo pendente na fase atual.
- Uma fase só termina com evidência reproduzível: comandos em contêineres, resultados de CI, auditoria e documentação atualizada.
- Os pipelines de contrato, laboratório Python, .NET e web entram nas fases correspondentes. O check só é adicionado ao ruleset `Qualidade` depois de executar em todos os pull requests e passar verde.

## CI, workflows e rulesets

- `higiene.yml` produz o check `Higiene e estrutura` em `push` na `main`, `pull_request` e execução manual.
- `contratos.yml` produz os checks `Contratos .NET` e `Contratos Web` em `push` na `main`, `pull_request` e execução manual; o job web depende do artefato de round-trip emitido pelo job .NET.
- `laboratorio-python.yml` produz o check `Laboratorio Python` em `push` na `main`, `pull_request` e execução manual, executando `pytest`, cenários rápidos e validação cruzada dos resultados Python contra C# e Zod; a bateria completa dos oito cenários é um job opcional por `workflow_dispatch`.
- `motor-dotnet.yml` produz o check `Motor .NET` em `push` na `main`, `pull_request` e execução manual, executando build Release, testes do motor/auditor/CLI, protocolo NDJSON, parada graciosa e validação cruzada das saídas reais do `MotorCli` contra o Zod; a bateria completa dos oito cenários em C# é um job opcional por `workflow_dispatch`.
- `api-dotnet.yml` produz o check `Api .NET` em `push` na `main`, `pull_request` e execução manual, com Redis 7 efêmero em RAM (`--save "" --appendonly no --requirepass ...`), compilando a solução Release e executando `Contratos.Testes`, `MotorOtimizacao.Testes` e `ApiWeb.Testes` contra o Redis real e subprocesso real do `MotorCli`.
- `web.yml` produz o check `Web` em `push` na `main`, `pull_request` e execução manual, executando em contêiner `node:24-bookworm-slim` o `pnpm install --frozen-lockfile`, ESLint, `tsc --noEmit`, Vitest (incluindo paridade, fronteira, identidade visual, exportação, PWA e viabilidade abaixo de 10 ms) e `pnpm build` (que gera `out/sw.js`) com validação da saída estática `web/out/` sem chamadas externas, com `manifest.webmanifest`, ícones, fontes TTF e com ExcelJS/pdf-lib fora de todos os HTMLs iniciais.
- `validar.yml` produz o check obrigatório `validar` em `pull_request`, fora de rascunho, com permissões de leitura.
- `etiquetas.yml` roda em `pull_request_target` apenas para classificar etiquetas, sem checkout de código do pull request.
- O ruleset `Qualidade` exige na `main` os contextos `Higiene e estrutura`, `validar`, `Contratos .NET`, `Contratos Web`, `Laboratorio Python`, `Motor .NET`, `Api .NET` e `Web` (adicionado após o merge da Fase 5), mantendo status checks estritos, bloqueio de force-push e bloqueio de exclusão, sem bypass.
- O ruleset `Revisão` exige pull request, squash, uma aprovação, revisão de CODEOWNERS, resolução de conversas e bypass de `OrganizationAdmin` somente via pull request.
- O ruleset `Tags de release` protege `refs/tags/v*` contra criação, alteração, exclusão e force-push, com bypass apenas de `OrganizationAdmin`.
- Qualquer novo check obrigatório deve corresponder exatamente ao nome do job no workflow e ser adicionado ao ruleset somente depois de comprovadamente verde.

## Dependabot

- Na Fase 3, `.github/dependabot.yml` monitora `github-actions`, `nuget` em `/api` (incluindo `Google.OrTools` em `MotorOtimizacao`), `npm` em `/web` (pnpm) e `pip` em `/laboratorio-python` (com `requirements.txt` e lockfile com hashes).
- Quando `infra/` criar Dockerfiles, adicione o ecossistema `docker` no mesmo pull request que introduzir o manifesto.
- Mantenha o padrão da organização: atualização semanal, agrupamento por ecossistema, apenas minor e patch, prefixo de commit `deps` e etiqueta `dependencies`.

## Critério de conclusão para agentes

Antes de encerrar uma tarefa:

1. Confirme que a mudança pertence à fase atual e respeita as fronteiras de camadas.
2. Execute as validações aplicáveis exclusivamente em contêineres Docker.
3. Verifique que `especificacao-geratable.md` continua ignorado e ausente do remoto.
4. Verifique que não houve inclusão de segredos, PII ou dados reais.
5. Atualize documentação, contrato, benchmarks e `CHANGELOG.md` quando aplicável.
6. Registre comandos executados, resultados reais e limitações encontradas.
