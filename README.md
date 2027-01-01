# GeraTable

[![Higiene](https://github.com/eemtijca/geratable/actions/workflows/higiene.yml/badge.svg)](https://github.com/eemtijca/geratable/actions/workflows/higiene.yml)
[![Licença](https://img.shields.io/github/license/eemtijca/geratable)](LICENSE)

GeraTable é um gerador de horários escolares de código aberto para escolas públicas de Ensino Fundamental e Médio, incluindo oferta regular, multiturno, EJA e Tempo Integral ou Profissionalizante. O projeto combina um motor de otimização com Google OR-Tools CP-SAT, interface web Local-First com PWA offline e uma arquitetura **stateless** em que os dados escolares nunca são persistidos no servidor.

<details>
<summary>Sumário</summary>

- [Visão geral](#visão-geral)
- [Arquitetura Local-First](#arquitetura-local-first)
- [Funcionalidades](#funcionalidades)
- [Monorepo](#monorepo)
- [Stack tecnológica](#stack-tecnológica)
- [Implantação portátil](#implantação-portátil)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Desenvolvimento com Docker](#desenvolvimento-com-docker)
- [Validação e testes](#validação-e-testes)
- [Documentação](#documentação)
- [Contribuição](#contribuição)
- [Licença](#licença)

</details>

## Visão geral

O GeraTable resolve a montagem e a revisão de horários escolares sem transformar dados escolares em produto. Todo projeto fica no dispositivo de quem o utiliza, com salvamento automático no navegador e backup portátil em arquivo `.grade.json`. O servidor stateless recebe apenas o recorte do cenário ativo, processa uma otimização por vez e devolve o resultado por SSE em memória volátil.

## Como montar os horários

Escolha **Começar em branco** para entrar no **Modo guiado**. A preparação reúne escola e horários, turmas e salas, disciplinas e professores, aulas de cada turma, preferências e revisão. O próximo passo acompanha os dados que faltam. É possível começar pelos cadastros já disponíveis e voltar mais tarde.

O rascunho fica em **Em preparação** neste navegador. Escolha **Continuar preparação** para retomá-lo. Quando os dados mínimos passam pela validação, o projeto entra na lista de projetos salvos e pode ter um backup `.grade.json`. Até lá, limpar os dados do navegador ou excluir o rascunho apaga o preenchimento.

Quem usa um modelo pronto, importa dados ou abre um projeto existente começa no **Modo avançado**, com a grade interativa e todos os cadastros. Os dois modos editam o mesmo projeto e compartilham Desfazer e Refazer. A escolha do modo fica no navegador.

**Gerar horários** precisa de internet. O acompanhamento explica a espera, o tempo de busca e quando há uma proposta disponível. A conferência mostra quantas aulas receberam horário, quais condições foram cumpridas e quais preferências ficaram pendentes. Uma proposta incompleta exige confirmação. Se houver condições incompatíveis, a tela indica onde corrigi-las.

Ao reabrir um projeto guiado com horários prontos, use **Abrir horários** para consultar por turma, trocar duas aulas ou exportar PDF e Excel. **Preparar outra versão** mantém os horários em uso até a confirmação da substituição. Se os cadastros tiverem mudado, a consulta dos horários anteriores depende do histórico deste navegador. Exporte-os para levar uma cópia legível a outro aparelho.

## Arquitetura Local-First

```mermaid
flowchart LR
  U[Usuário / PWA] -->|HTTPS| C[Caddy<br/>TLS, HSTS, CSP, 2 MB, SSE]
  C -->|web/out| W[Web estática Next.js]
  C -->|/api e /saude| A[ApiWeb stateless]
  W -->|IndexedDB e .grade.json| L[(Dispositivo local)]
  A -->|fila e progresso| R[(Redis em memória)]
  A -->|SSE| U
  R --> T[TrabalhadorOtimizacao]
  T -->|subprocesso descartável| M[MotorCli CP-SAT]
```

- O **armazenamento local** permite salvar os cadastros e cenários validados em um backup `.grade.json`. Rascunhos, histórico de consulta, navegação, brasão e preferências de exportação ficam no aparelho.
- **Exportação 100% local:** cinco layouts PDF vetoriais (Colorido Pastel ou Econômico P&B), planilha Excel `.xlsx` com fórmulas nativas, brasão local, File System Access (`Ctrl+S`) e Web Share API.
- **PWA offline:** rotas, fontes, chunks dinâmicos e exportações funcionam sem rede; `/api`, `/saude`, `/metricas` e SSE nunca entram no cache.
- **Motor verificável:** a modelagem CP-SAT é prototipada em Python, congelada em oito cenários sintéticos e portada para C# com paridade estrutural, de auditoria e de IIS.

## Funcionalidades

| Pilar | Escopo |
| :--- | :--- |
| **Cadastros e importação** | Calendário e turnos, espaços, disciplinas, turmas e subgrupos, professores com disponibilidade, matriz curricular, modelos prontos e importação CSV/Excel em uma página, com conferência e desfazer. |
| **Grade interativa** | Quatro visões sincronizadas (Turma, Professor, Sala e Visão geral virtualizada), travas individuais e em lote, arrastar-e-soltar com viabilidade, lista de destinos por clique, toque ou teclado e, no celular, o dia em linha do tempo e a semana inteira na largura da tela. |
| **Regras e cenários** | Seis diretrizes globais e oito modelos de regra com prévia em português; cenários com perturbação mínima, alterações destacadas na grade e comparação. |
| **Otimização** | CP-SAT com 4 threads, parada graciosa, watchdog, regras em conflito (IIS) com a saída de cada uma ao lado, SSE com reconexão e snapshot mobile. |
| **Exportação e PWA** | Cinco PDFs vetoriais, Excel com fórmulas `SUM`/`MAX`, backup `.grade.json`, compartilhamento mobile, modo offline e atualização controlada. |

## Monorepo

| Caminho | Responsabilidade |
| :--- | :--- |
| `.github/` | Governança, templates, etiquetas, workflows de CI e validação estrutural. |
| `docs/` | Arquitetura, contratos, identidade visual, implantação e segurança. |
| `benchmarks/` | Oito cenários sintéticos e gabaritos congelados. |
| `laboratorio-python/` | Pesquisa operacional pura com CP-SAT, auditor independente, scripts de benchmark e testes `pytest`. |
| `api/` | Solução .NET 10: contratos compartilhados, motor CP-SAT, `MotorCli`, trabalhador e `ApiWeb` stateless. |
| `web/` | Aplicação Next.js estática, domínio TypeScript puro, PWA, testes Vitest e scripts E2E isolados. |
| `infra/` | Dockerfiles endurecidos, Caddyfiles, scripts de validação, estresse e abuso. |
| `docker-compose.yml`, `.env.example` | Orquestração parametrizada e exemplo de configuração de produção. |

## Stack tecnológica

- **Web:** Next.js 16 (exportação estática), React 19, TypeScript, Base UI, Tailwind CSS v4, Zustand/Immer/Zundo, Dexie/IndexedDB, Zod (`jitless` na CSP), TanStack Virtual, `@dnd-kit/core`, PapaParse, ExcelJS isolado, `pdf-lib` + `@pdf-lib/fontkit` com Public Sans local e Service Worker determinístico próprio.
- **API:** ASP.NET Core Minimal API .NET 10, `System.Text.Json` estrito, SSE nativo, rate limit, CORS e logs técnicos Zero-PII; `StackExchange.Redis` fixado.
- **Fila e motor:** Redis 7 exclusivamente em memória (TTL máximo de 15 minutos), Worker Service .NET 10 e `MotorCli` descartável com OR-Tools CP-SAT (`9.15.6755`), 4 threads e watchdog.
- **Infraestrutura:** Docker multi-stage com imagens base fixadas, Caddy 2 (oficial, sem plugins obrigatórios), Compose com limites parametrizáveis, `read_only`, `cap_drop: [ALL]`, `no-new-privileges` e zero swap.

## Implantação portátil

O GeraTable roda em servidor escolar local, VPS compartilhada ou dedicada, máquina virtual em nuvem ou atrás do Caddy já gerenciado pelo systemd. Os limites de CPU, memória e PIDs são variáveis do `.env`; o padrão equilibrado do `.env.example` usa trabalhador `4.0` vCPU / `4g` sem swap, API `0.5` vCPU / `256m`, Redis `0.25` vCPU / `256m` e Caddy `0.25` vCPU / `128m`.

Dois modos de proxy são suportados com os mesmos estáticos e a mesma CSP gerada no build:

1. **Caddy em contêiner** (`docker-compose.caddy.yml`): stack com `caddy`, `api`, `trabalhador` e `redis`, TLS automático via ACME ou CA interna; apenas o `caddy` publica portas.
2. **Caddy do systemd** (`docker-compose.proxy-host.yml` + `infra/proxy/Caddyfile.host`): sem contêiner de Caddy; a stack sobe apenas `api`, `trabalhador` e `redis`, publicando a API somente em `127.0.0.1`; o Caddy do host serve `web/out` e importa o snippet CSP.

Passo inicial resumido:

```bash
cp .env.example .env
chmod 600 .env
# preencha REDIS_SENHA (openssl rand -hex 32), DOMINIO, ORIGENS_CORS_PERMITIDAS e recursos
infra/scripts/preparar-web.sh
infra/scripts/validar-configuracao.sh
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d --build --wait
```

O guia completo de pré-requisitos, operação, atualização, rollback, certificados, presets e o checklist dos 25 controles de segurança está em [docs/implantacao.md](docs/implantacao.md).

## Privacidade e segurança

- **Zero-PII:** logs apenas com campos técnicos fechados; sem nomes de escola, turmas, docentes, disciplinas, rótulos, payloads, tokens ou IP em texto claro; hash de IP com sal diário em memória; métricas restritas à rede interna.
- **Zero-Disco no servidor:** sem banco, sem volume de dados escolares e Redis com `/data` em tmpfs, sem RDB/AOF.
- **Antiabuso:** 2 MB no proxy e na API, profundidade JSON 16, tetos semânticos (60 turmas, 150 professores, 6 turnos, 15 tempos, 1.500 eventos, 100 regras), 3 criações/10 min por IP, 1 job por IP, 10 pendentes globais, token efêmero de 128 bits e CORS explícito.
- **CSP estrita e TLS:** hashes SHA-256 gerados no build, sem `unsafe-inline`/`unsafe-eval`, HSTS, cabeçalhos de segurança, Caddy sem plugins e teste Playwright comprovando zero violações.
- **Isolamento:** contêineres não root, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `ulimits.core: 0`, zero swap, `cpu_shares` baixo no trabalhador e rotação de logs `10m` × `3`.

## Desenvolvimento com Docker

Todo build, lint, teste, formatação e validação local ocorre em contêineres Docker descartáveis; não é necessário instalar SDKs, Node, Python ou .NET no host. Git e GitHub CLI (`gh`) são as únicas ferramentas de host do fluxo.

Validação estrutural:

```bash
docker run --rm --user "$(id -u):$(id -g)" --entrypoint sh -v "$PWD:/repo" -w /repo alpine/git .github/scripts/verificar-estrutura.sh
```

Web (Node 24 + pnpm):

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo/web \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm -e NEXT_TELEMETRY_DISABLED=1 \
  node:24-bookworm-slim sh -c '
    set -eu
    npx --yes pnpm@12.11.2 install --frozen-lockfile
    npx --yes pnpm@12.11.2 lint
    npx --yes pnpm@12.11.2 exec tsc --noEmit
    npx --yes pnpm@12.11.2 test
    npx --yes pnpm@12.11.2 build
  '
```

.NET (SDK 10, com Redis 7 em RAM para `ApiWeb.Testes`; o comando completo está em `.github/workflows/api-dotnet.yml`):

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget -e DOTNET_NOLOGO=1 \
  mcr.microsoft.com/dotnet/sdk:10.0 sh -c '
    set -eu
    dotnet restore api/GeradorHorarios.slnx --nologo
    dotnet build api/GeradorHorarios.slnx --configuration Release --no-restore --nologo
    dotnet test api/tests/Contratos.Testes/Contratos.Testes.csproj --configuration Release --no-build
    dotnet test api/tests/MotorOtimizacao.Testes/MotorOtimizacao.Testes.csproj --configuration Release --no-build
  '
```

Python (imagem do laboratório conforme `laboratorio-python/README.md`) e infraestrutura:

```bash
docker run --rm -v "$PWD:/repo" -w /repo koalaman/shellcheck:stable \
  .github/scripts/verificar-estrutura.sh infra/scripts/*.sh
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest -color
docker run --rm -v "$PWD:/repo" -w /repo hadolint/hadolint:latest \
  hadolint infra/docker/Dockerfile.api infra/docker/Dockerfile.trabalhador infra/docker/Dockerfile.web
```

## Validação e testes

Os pipelines em `.github/workflows/` cobrem:

| Check | Conteúdo |
| :--- | :--- |
| `Higiene e estrutura` | Estrutura, governança, nomenclatura, isolamento de módulos e ausência de segredos/arquivos indevidos. |
| `validar` | Título Conventional Commits e etiquetas obrigatórias do pull request. |
| `Contratos .NET` / `Contratos Web` | Contrato `.grade.json` v1, round-trip C# → Zod, testes negativos e oito cenários sintéticos. |
| `Laboratorio Python` | `pytest`, auditoria independente, gabaritos e paridade Python × C# × Zod. |
| `Motor .NET` | Motor C#, auditor, `MotorCli`, NDJSON, parada graciosa, oráculo determinístico e saídas reais contra o Zod. |
| `Api .NET` | `Contratos.Testes` e `ApiWeb.Testes` com Redis 7 efêmero em RAM, subprocesso real e Zero-PII. |
| `Web` | ESLint, TypeScript, Vitest (paridade, viabilidade < 10 ms, exportação, PWA, identidade visual) e build estático com auditoria de bundle/offline. |
| `Infra Docker` | Hadolint, Compose/Caddy, build real das imagens, endurecimento via `docker inspect`, smoke de produção com SSE real e Zero-PII. |

Localmente, `infra/scripts/ensaiar-producao.sh` executa a bateria completa (5× Cenário 05 com RAM antes/pico/depois, fila concorrente, abuso 413/400/401/429, CORS, XFF forjado, `/metricas`, Zero-PII e Zero-Disco) e `infra/scripts/executar-e2e-producao.sh` valida Playwright sob CSP estrita nos dois modos de Caddy.

Para verificar o caminho guiado, rode `E2E_FILTRO=guiado bash web/e2e/executar-e2e.sh`. A bateria em Docker usa dados sintéticos, geração real e telas de 1280 e 320 px. Inclui preparação offline, troca de modo, conflito, resultado parcial, comparação e exportação.

## Documentação

- [Implantação e operação](docs/implantacao.md)
- [Arquitetura](docs/arquitetura.md)
- [Contrato `.grade.json`](docs/contrato-grade-json.md)
- [Contrato HTTP, SSE e Redis](docs/contrato-api-sse-redis.md)
- [Identidade visual e UX](docs/identidade-visual-e-ux.md)
- [Benchmarks sintéticos](benchmarks/README.md)
- [Laboratório Python](laboratorio-python/README.md)
- [Segurança](SECURITY.md)
- [Contribuição](CONTRIBUTING.md) e [governança para agentes](AGENTS.md)

## Contribuição

Leia [CONTRIBUTING.md](CONTRIBUTING.md) e [AGENTS.md](AGENTS.md). Pull requests exigem título Conventional Commits, etiquetas de tipo/área/impacto, validações em contêineres Docker, documentação e `CHANGELOG.md` atualizados, e aprovação de mantenedor do `.github/CODEOWNERS`. O merge na `main` é por squash.

## Licença

Apache License 2.0. Consulte [LICENSE](LICENSE).
