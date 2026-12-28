# GeraTable

[![Higiene](https://github.com/eemtijca/geratable/actions/workflows/higiene.yml/badge.svg)](https://github.com/eemtijca/geratable/actions/workflows/higiene.yml)
[![Licença](https://img.shields.io/github/license/eemtijca/geratable)](LICENSE)

GeraTable é um gerador de horários escolares de código aberto para escolas públicas de Ensino Fundamental e Médio, incluindo oferta regular, multiturno, EJA e Tempo Integral ou Profissionalizante. O projeto combina um motor de otimização com Google OR-Tools CP-SAT e uma arquitetura **Local-First**, sem contas de usuário e sem banco de dados persistente no servidor.

<details>
<summary>Sumário</summary>

- [Visão geral](#visão-geral)
- [Arquitetura Local-First](#arquitetura-local-first)
- [Pilares funcionais](#pilares-funcionais)
- [Monorepo](#monorepo)
- [Stack tecnológica](#stack-tecnológica)
- [Convivência na VPS compartilhada](#convivência-na-vps-compartilhada)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Desenvolvimento com Docker](#desenvolvimento-com-docker)
- [Documentação](#documentação)
- [Status do projeto](#status-do-projeto)
- [Contribuição](#contribuição)
- [Licença](#licença)

</details>

## Visão geral

O GeraTable nasce para resolver a montagem e a revisão de horários em escolas reais, sem transformar dados escolares em produto. Todo projeto escolar fica no dispositivo de quem o utiliza, com salvamento automático no navegador e backup portátil em arquivo `.grade.json`. O servidor é stateless: recebe apenas o recorte necessário para uma otimização, devolve o resultado por SSE e não grava cadastros, horários ou arquivos em disco.

O desenvolvimento é guiado por agentes de IA com validação matemática: a modelagem SOTA é prototipada em Python com CP-SAT, congelada contra benchmarks sintéticos e então portada para C# com paridade verificada automaticamente.

## Arquitetura Local-First

```mermaid
flowchart LR
  U[Usuário] --> W[Web estática Next.js]
  W -->|IndexedDB e .grade.json| L[(Dispositivo local)]
  W -->|RequisicaoOtimizacao| A[ApiWeb stateless]
  A -->|fila e progresso| R[(Redis em memória)]
  A -->|SSE| W
  R --> T[TrabalhadorOtimizacao]
  T -->|subprocesso descartável| C[MotorCli CP-SAT]
  C -->|resultado| A
```

- **Sem contas:** não há cadastro, login ou perfis no servidor.
- **Sem banco persistente:** o servidor não mantém cadastros escolares, grades ou arquivos.
- **Portabilidade:** o arquivo `.grade.json` é a fonte portátil do projeto e pode ser aberto, editado e exportado localmente; o `Ctrl+S` regrava o arquivo autorizado via File System Access API quando disponível.
- **Exportação 100% local:** cinco layouts PDF vetoriais (Colorido Pastel ou Econômico P&B) e planilha `.xlsx` com fórmulas nativas são gerados no próprio navegador, sem chamar a VPS; preferências, brasão e controle de backup ficam no IndexedDB do dispositivo.
- **PWA offline:** o build gera manifesto, ícones institucionais e um Service Worker determinístico que mantém rotas, fontes, chunks dinâmicos e exportações disponíveis em modo avião, sem cachear `/api`, `/saude` ou `/metricas`.
- **Continuidade:** a descontinuidade da infraestrutura não apaga dados escolares, pois eles não dependem do servidor.

## Pilares funcionais

| Pilar | Escopo |
| :--- | :--- |
| **Modelagem de dados escolares** | Turnos com tempos de durações variadas, intervalos explícitos, turmas e subgrupos, aulas conjuntas, disponibilidade docente, disciplinas, salas e grupos de recursos. |
| **Motor de restrições e otimização** | Restrições obrigatórias e preferenciais, construtor visual de regras, execução assíncrona com SSE, parada graciosa, diagnóstico de inviabilidade por IIS e comparação de cenários A/B. |
| **Edição interativa** | Grade com validação local, trava de células, reotimização parcial, perturbação mínima no meio do semestre e área temporária para aulas não alocadas. |
| **Entrada, saída e ecossistema** | Importação assistida de CSV e Excel, modelos da rede pública, exportação local em PDF e Excel, backup `.grade.json`, PWA e compartilhamento local. |

As entregas são organizadas em MVP, V2 e V3 e executadas por fases sequenciais, da Fase 0 à Fase 8, conforme o roteiro em [AGENTS.md](AGENTS.md).

## Monorepo

| Caminho | Responsabilidade |
| :--- | :--- |
| `.github/` | Governança, templates, catálogo de etiquetas, workflows e scripts de CI. |
| `docs/` | Documentação humana: arquitetura, contrato `.grade.json` e implantação na VPS. |
| `benchmarks/` | Cenários sintéticos em `cenarios/` e gabaritos de referência em `gabaritos/`. |
| `laboratorio-python/` | Pesquisa operacional pura com CP-SAT: `contrato/` (Python puro sem OR-Tools), `motor/`, `validador/` independente, `scripts/` e `testes/`. |
| `api/` | Solução .NET 10 com projetos em `src/` (`ContratosCompartilhados`, `MotorOtimizacao`, `MotorCli`, `TrabalhadorOtimizacao`, `ApiWeb`) e testes em `tests/`. |
| `web/` | Aplicação Next.js com exportação estática, domínio TypeScript puro, componentes Base UI, testes Vitest e scripts E2E isolados em `web/e2e/`. |
| `infra/` | Dockerfiles, proxy reverso, scripts de estresse e operação. |

## Stack tecnológica

- **Web:** Next.js com exportação estática, TypeScript, Tailwind CSS, Base UI (`shadcn/ui`), PWA offline com Service Worker próprio, Zustand, Immer, Zundo, Dexie.js, Zod, React Hook Form, TanStack Table/Virtual, `@dnd-kit/core`, gráfico de convergência SVG vetorial puro, PapaParse, ExcelJS (isolado em importação e exportação), `pdf-lib` + `@pdf-lib/fontkit` com Public Sans TTF local e APIs de File System Access e Web Share.
- **API:** ASP.NET Core Minimal API no .NET 10, `System.Text.Json`, SSE nativo, rate limit e validação semântica.
- **Fila e progresso:** Redis 7 exclusivamente em memória, sem persistência em disco, com TTL máximo de 15 minutos.
- **Motor:** .NET 10 Worker Service, CLI descartável e `Google.OrTools` com CP-SAT, 4 threads, teto de 120 a 180 segundos e parada graciosa.
- **Laboratório:** Python puro com OR-Tools CP-SAT para prototipação, auditoria independente e congelamento de gabaritos.

## Convivência na VPS compartilhada

A produção divide uma VPS de **8 vCPUs e 16 GB de RAM** com outros sistemas da escola. O orçamento máximo previsto para o GeraTable é de **4,75 vCPUs e aproximadamente 4,5 GB de RAM em pico**, preservando pelo menos **3,25 vCPUs e 11,4 GB** para os demais serviços.

- O trabalhador processa **uma otimização por vez**, com exatamente 4 threads em subprocesso descartável que devolve 100% da RAM C++ ao Linux.
- O contêiner do trabalhador tem teto de **4 vCPUs e 4 GB de RAM**, prioridade baixa de CPU e swap desativado.
- A `ApiWeb` opera com 0,5 vCPU e 256 MB; o Redis com 0,25 vCPU e 256 MB, teto de 200 MB com política LRU.
- A aplicação web é estática, servida pelo proxy sem consumo relevante de CPU.

## Privacidade e segurança

- **Zero-PII na observabilidade:** logs admitem apenas identificadores de job, status, tempos, pico de memória e contagens agregadas, nunca nomes de escola, turmas, docentes ou rótulos livres.
- **Defesa contra abuso algorítmico:** limite de 2 MB no proxy e na API, profundidade JSON limitada, tetos semânticos antes da fila, rate limit por IP, limite de um job ativo por IP e teto global de jobs pendentes.
- **Isolamento:** Redis e trabalhador em rede Docker privada, sem portas expostas; HTTPS com HSTS; CORS restrito; proxy com buffering desativado somente na rota SSE.
- **Arquivos locais:** o repositório não versiona a especificação executiva local nem aceita dados reais de escolas, turmas, professores ou estudantes em issues, commits, testes ou capturas.

Detalhes completos em [docs/implantacao-vps.md](docs/implantacao-vps.md) e [SECURITY.md](SECURITY.md).

## Desenvolvimento com Docker

Todo build, lint, teste, formatação e validação local deve ocorrer dentro de contêineres Docker descartáveis. Não instale SDKs, runtimes ou ferramentas globais na máquina host. As únicas ferramentas de host usadas no fluxo são Git e GitHub CLI (`gh`), esta última obrigatória para operações no GitHub.

Validação estrutural disponível em todas as fases:

```bash
docker run --rm -v "$PWD:/repo" -w /repo alpine/git sh .github/scripts/verificar-estrutura.sh
```

O frontend é validado exclusivamente em contêiner Node 24 com pnpm:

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

A bateria E2E real (Redis 7 em RAM, `ApiWeb`, `TrabalhadorOtimizacao`, `MotorCli`, build estático com proxy same-origin e Playwright em 1280×800 e 360×800) roda em contêineres descartáveis, depois do build:

```bash
web/e2e/executar-e2e.sh
```

O Playwright permanece fora de `web/package.json` e do lockfile: o módulo é usado apenas dentro da imagem oficial descartável, com `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`; relatórios, screenshots, arquivos de validação e traces são ignorados pelo Git. A bateria cobre as Fases 6 e 7, incluindo exportação local do Cenário 05 (36 turmas), validação real dos PDFs/Excel baixados, Web Share e o fluxo de modo avião com Service Worker e geração a frio offline. O job `Web` do CI continua rápido e determinístico (lint, TypeScript, Vitest, build estático com `sw.js` e auditoria de chunks/URLs).

Os comandos de contrato C#/Zod estão em [CONTRIBUTING.md](CONTRIBUTING.md) e os comandos do laboratório Python e dos benchmarks em [laboratorio-python/README.md](laboratorio-python/README.md) e [benchmarks/README.md](benchmarks/README.md).

## Documentação

- [Arquitetura](docs/arquitetura.md)
- [Contrato `.grade.json` v1](docs/contrato-grade-json.md)
- [Contrato HTTP, SSE e Redis](docs/contrato-api-sse-redis.md)
- [Identidade visual e UX](docs/identidade-visual-e-ux.md)
- [Arquitetura — Central de Exportação, File System Access e PWA offline](docs/arquitetura.md#central-de-exportação-100-local-file-system-access-e-pwa-offline-fase-7)
- [Implantação na VPS](docs/implantacao-vps.md)
- [Benchmarks e gabaritos](benchmarks/README.md)
- [Laboratório Python](laboratorio-python/README.md)
- [Guia para agentes de IA](AGENTS.md)
- [Como contribuir](CONTRIBUTING.md)
- [Segurança](SECURITY.md)
- [Código de Conduta](CODE_OF_CONDUCT.md)
- [Changelog](CHANGELOG.md)

## Status do projeto

O repositório está na **Fase 6 — Grade Interativa, Rule Builder, Cenários A/B, SSE e Conflict Debugger**. Já existem os contratos compartilhados em C# e Zod, oito cenários sintéticos, o laboratório `laboratorio-python/`, o port C# com `MotorCli`, a `ApiWeb` stateless com SSE/Redis volátil e o trabalhador; no frontend estão a fundação Local-First com cadastros e importação, o workspace da grade com quatro visões virtualizadas, arrastar-e-soltar e Pick & Place mobile, o construtor visual das seis diretrizes e oito templates com prévia em português, os cenários A/B com perturbação mínima, o cliente SSE seguro com recuperação mobile, o Conflict Debugger (IIS) com ações de um clique e o diff visual. A exportação PDF/Excel, File System Access, Web Share, PWA offline e a infraestrutura de produção pertencem às Fases 7 e 8. Cada fase seguinte só começa após o cumprimento dos critérios objetivos da fase anterior.

## Contribuição

Leia [CONTRIBUTING.md](CONTRIBUTING.md) e [AGENTS.md](AGENTS.md) antes de abrir issues ou pull requests. Toda mudança entra por pull request com etiquetas de tipo, área e impacto de versão, revisão de CODEOWNERS e checks obrigatórios verdes.

## Licença

Distribuído sob a licença [Apache License 2.0](LICENSE).
