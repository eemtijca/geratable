# Contribuindo com o GeraTable

Obrigado pelo interesse em contribuir. O GeraTable é um projeto de código aberto da organização `eemtijca` para geração, auditoria e edição de horários escolares, com arquitetura Local-First e servidor stateless.

Antes de abrir uma issue ou pull request, leia [AGENTS.md](AGENTS.md), a [arquitetura](docs/arquitetura.md), o guia de [implantação](docs/implantacao.md), a [identidade visual](docs/identidade-visual-e-ux.md) e o [código de conduta](CODE_OF_CONDUCT.md).

## Regras de ouro

- Nunca inclua segredos, credenciais, tokens, dados pessoais ou dados reais de escolas, turmas, professores ou estudantes em issues, pull requests, commits, testes, exemplos ou capturas. Use somente dados sintéticos.
- Todo build, lint, teste, validação de schema, formatação e verificação de workflow deve rodar em **contêineres Docker descartáveis**. Não instale SDKs, runtimes ou ferramentas globais no host.
- Operações no GitHub (issues, pull requests, workflows, releases, etiquetas e rulesets) são feitas exclusivamente com o GitHub CLI (`gh`). Confirme a sessão com `gh auth status`.
- O contrato `.grade.json` v1 é compartilhado entre `web/src/contratos/` (Zod), `api/src/ContratosCompartilhados/` (C#), `laboratorio-python/contrato/` (Python puro), `docs/contrato-grade-json.md` e `benchmarks/`. Alterações de contrato exigem atualização e validação nos cinco pontos.
- Não versione `.env`, certificados, `web/out`, `build/`, `infra/dados/` nem arquivos locais ignorados pelo Git.
- Todo texto de interface, documentação e comentários é escrito em português; identificadores, caminhos e variáveis seguem português sem acentos e sem cedilha.

## Ambiente e comandos

Os comandos abaixo usam somente Docker e Git/`gh` no host. Substitua `$PWD` pelo caminho do repositório.

### Validação estrutural e governança

```bash
docker run --rm --user "$(id -u):$(id -g)" --entrypoint sh -v "$PWD:/repo" -w /repo alpine/git .github/scripts/verificar-estrutura.sh
docker run --rm -v "$PWD:/repo" -w /repo koalaman/shellcheck:stable \
  .github/scripts/verificar-estrutura.sh infra/scripts/*.sh web/e2e/executar-e2e.sh
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest -color
```

### Contratos C# e Zod

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget -e DOTNET_NOLOGO=1 \
  mcr.microsoft.com/dotnet/sdk:10.0 sh -c '
    set -eu
    dotnet restore api/GeradorHorarios.slnx --nologo
    dotnet build api/GeradorHorarios.slnx --configuration Release --no-restore --nologo
    dotnet test api/tests/Contratos.Testes/Contratos.Testes.csproj --configuration Release --no-build
  '
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo/web \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm -e NEXT_TELEMETRY_DISABLED=1 \
  node:24-bookworm-slim sh -c '
    set -eu
    npx --yes pnpm@12.11.2 install --frozen-lockfile
    npx --yes pnpm@12.11.2 lint
    npx --yes pnpm@12.11.2 exec tsc --noEmit
    npx --yes pnpm@12.11.2 test
  '
```

### Laboratório Python

As dependências fixadas e com hashes estão em `laboratorio-python/requirements.txt` e `laboratorio-python/requirements.lock`. Use a imagem Python 3.12 e execute `pytest` e os scripts de benchmark conforme [laboratorio-python/README.md](laboratorio-python/README.md); o fluxo completo está em `.github/workflows/laboratorio-python.yml`.

### Motor C#, CLI e auditor

O motor C# usa OR-Tools `9.15.6755` em contêiner Debian/glibc. O workflow `.github/workflows/motor-dotnet.yml` compila em Release, executa `MotorOtimizacao.Testes`, gera saídas reais do `MotorCli` (Cenários 01, 06, 07 e 08) e valida contra o Zod. A bateria completa dos oito cenários é acionada por `workflow_dispatch`.

### API, trabalhador e Redis

O workflow `.github/workflows/api-dotnet.yml` sobe Redis 7 efêmero sem persistência, compila a solução em Release e executa `Contratos.Testes` e `ApiWeb.Testes` contra o Redis real e o subprocesso real do `MotorCli`. A suíte `MotorOtimizacao.Testes` é executada no check `Motor .NET`.

### Web, PWA e E2E

O build web roda em `node:24-bookworm-slim` com `pnpm@12.11.2`:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo/web \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm -e NEXT_TELEMETRY_DISABLED=1 \
  node:24-bookworm-slim sh -c '
    set -eu
    npx --yes pnpm@12.11.2 install --frozen-lockfile
    npx --yes pnpm@12.11.2 build
  '
```

A bateria E2E completa da grade, regras, SSE, exportação, PWA offline e telas de toque (celular e tablet emulados, nas duas orientações) fica em `web/e2e/executar-e2e.sh` e roda Playwright em contêiner descartável. O Playwright não faz parte de `web/package.json` nem do lockfile de produção; os validadores `pdf-lib`/`exceljs` são instalados apenas no contêiner E2E.

### Infraestrutura e produção

```bash
sh infra/scripts/preparar-web.sh
sh infra/scripts/validar-configuracao.sh
docker run --rm -v "$PWD:/repo" -w /repo hadolint/hadolint:latest \
  hadolint infra/docker/Dockerfile.api infra/docker/Dockerfile.trabalhador infra/docker/Dockerfile.web
```

Para ensaiar a stack de produção localmente, crie um `.env` a partir de `.env.example` (nunca o versione), suba com `docker-compose.yml` + `docker-compose.caddy.yml` e execute `infra/scripts/auditar-endurecimento.sh`, `infra/scripts/smoke-producao.sh`, `infra/scripts/ensaiar-producao.sh` e `infra/scripts/executar-e2e-producao.sh`. O modo com Caddy do systemd é validado por `infra/scripts/validar-caddy-host.sh`. Consulte [docs/implantacao.md](docs/implantacao.md).

## Fluxo de branches e commits

1. Atualize a `main` e crie uma branch `tipo/descricao-curta` (minúsculas, hífens, sem acento): `feat/`, `fix/`, `hotfix/`, `docs/`, `test/`, `refactor/`, `perf/`, `chore/`, `ci/` ou `release/`. O check `validar` recusa nomes fora do padrão, inclusive os gerados por ferramentas de IA.
2. Faça commits atômicos em Conventional Commits em português, no presente do indicativo: `tipo(escopo): descrição`. Use “adiciona”, “corrige”, “implementa”, não “adicione”, “corrija”, “implemente”.
3. Use `Assisted-by: ferramenta:modelo` quando houver geração relevante por IA.
4. Antes de publicar, limpe o histórico com `git rebase -i --autosquash` se necessário e revise o diff (`git diff --check`).
5. Abra um único pull request por assunto com `gh pr create`, corpo baseado em `.github/pull_request_template.md` (não use `--fill`) e etiquetas obrigatórias.

## Pull requests, etiquetas e revisão

- Título em Conventional Commits, no presente do indicativo; corpo com descrição, validações executadas em contêineres, riscos/migrações e checklist preenchido.
- Aplique por ação humana com `gh pr create --label` ou `gh pr edit --add-label`:
  - tipo: `bug`, `enhancement`, `documentation`, `dependencies`, `refactor`, `testes`, `ci`, `desempenho` ou `manutencao`;
  - área: `area: api`, `area: web`, `area: laboratorio-python`, `area: benchmarks`, `area: infra`, `area: docs` ou `area: governanca`;
  - impacto quando aplicável: `versao: maior`, `versao: menor` ou `versao: correcao`.
- O classificador automático em `pull_request_target` (`etiquetas.yml`) não substitui as etiquetas obrigatórias: alterações feitas com `GITHUB_TOKEN` não redisparam o check `validar`.
- Se o CI falhar depois da abertura, converta para rascunho (`gh pr ready --undo`) e marque como pronto (`gh pr ready`) apenas com tudo verde.
- Todo pull request exige aprovação de mantenedor do `.github/CODEOWNERS`. O merge é exclusivamente por squash e não deve ser feito por agentes sem aprovação humana.

## Workflows e checks

| Workflow | Gatilhos | Checks | Observação |
| :--- | :--- | :--- | :--- |
| `higiene.yml` | `push` na `main`, `pull_request`, manual | `Higiene e estrutura` | Estrutura, nomenclatura, governança, isolamento de módulos e catálogo de etiquetas. |
| `contratos.yml` | `push` na `main`, `pull_request`, manual | `Contratos .NET`, `Contratos Web` | Round-trip C# → Zod e oito cenários sintéticos. |
| `laboratorio-python.yml` | `push` na `main`, `pull_request`, manual | `Laboratorio Python` | `pytest`, cenários rápidos e validação cruzada; bateria completa opcional. |
| `motor-dotnet.yml` | `push` na `main`, `pull_request`, manual | `Motor .NET` | Motor C#, auditor, CLI, parada graciosa e validação contra o Zod; bateria completa opcional. |
| `api-dotnet.yml` | `push` na `main`, `pull_request`, manual | `Api .NET` | `Contratos.Testes` e `ApiWeb.Testes` com Redis 7 em RAM e `MotorCli` real. |
| `web.yml` | `push` na `main`, `pull_request`, manual | `Web` | ESLint, TypeScript, Vitest, build estático, PWA, fontes e isolamento de bundles. |
| `infra.yml` | `push` na `main`, `pull_request`, manual | `Infra Docker` | Hadolint, Compose/Caddy, build das imagens, endurecimento e smoke de produção. |
| `validar.yml` | `pull_request` | `validar` | Título e etiquetas obrigatórias do pull request. |
| `etiquetas.yml` | `pull_request_target` | `classificar` | Aplica etiquetas por caminhos e título, sem checkout do código do PR. |

O ruleset `Qualidade` exige na `main` os checks `Higiene e estrutura`, `validar`, `Contratos .NET`, `Contratos Web`, `Laboratorio Python`, `Motor .NET`, `Api .NET` e `Web`. O check `Infra Docker` é produzido pelo workflow e pode ser incorporado ao ruleset após revisão e merge. O ruleset `Revisão` exige pull request, squash, aprovação de CODEOWNERS e resolução de conversas; o ruleset `Tags de release` protege `refs/tags/v*`.

## Dependabot

O Dependabot atualiza semanalmente `github-actions`, NuGet em `/api`, npm/pnpm em `/web`, pip em `/laboratorio-python` e Docker em `/infra/docker`, agrupando versões minor/patch com prefixo `deps` e etiqueta `dependencies`. Não aceite atualizações major automaticamente sem revisão.

## Boas práticas de código

- Respeite as fronteiras de camadas e os invariantes de segurança de [AGENTS.md](AGENTS.md).
- Mantenha a identidade visual `#008241`, papel mineral `#F7F8F6`, painéis planos, bordas de 1px, a escala de raios e a linguagem de componentes do item 4 do guia de identidade, Public Sans local, foco visível e `prefers-reduced-motion`; evite gradientes decorativos, glassmorphism, emojis, paleta roxa/índigo e sombras difusas.
- Toda nova regra de negócio deve ter testes puros em `web/src/dominio/` ou na camada correspondente e, quando aplicável, paridade entre Python, C# e Zod.
- Mudanças em `web/` devem preservar o carregamento sob demanda de ExcelJS/`pdf-lib` e a ausência de URLs externas no build.
- Mudanças em `infra/` devem rodar `preparar-web.sh`, `validar-configuracao.sh`, Hadolint, auditoria de endurecimento, smoke e, quando afetarem o proxy ou a segurança, o ensaio completo e o E2E de produção.
- Atualize `README.md`, `docs/`, `AGENTS.md` e `CHANGELOG.md` (seção `[Não lançado]`) na mesma mudança quando o comportamento, a operação ou a segurança mudarem.
