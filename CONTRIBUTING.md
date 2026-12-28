# Contribuindo

Guia de contribuição do GeraTable: como preparar o ambiente, abrir issues, propor mudanças, escrever commits, testar e documentar. Dúvidas e propostas podem ser abertas como issue; para vulnerabilidades, siga [SECURITY.md](SECURITY.md), e para a convivência, o [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Antes de começar

- Leia [AGENTS.md](AGENTS.md), a [arquitetura](docs/arquitetura.md) e o [roteiro de fases](AGENTS.md#roteiro-sequencial-das-fases-0-a-8).
- Abra uma issue antes de trabalhar em funcionalidades, mudanças estruturais e correções grandes. Ajustes pequenos e evidentes podem seguir direto para um pull request.
- Procure issues abertas e fechadas antes de criar uma nova. Havendo uma equivalente, comente para assumir a tarefa e evitar trabalho duplicado.
- Não avance de fase nem antecipe entregas de uma fase futura sem cumprir os critérios objetivos da fase atual.
- Nunca inclua segredos, credenciais ou dados reais de escolas, turmas, professores ou estudantes em issues, comandos, commits, capturas, logs ou testes.
- Mantenha a conversa pública nas issues e nos pull requests. Canais privados ficam reservados para vulnerabilidades e assuntos de conduta.

## Ambiente de desenvolvimento

O ambiente é exclusivamente baseado em **Docker**. Não instale SDKs, runtimes, gerenciadores de pacotes ou ferramentas globais na máquina host e não dependa de Node, Python, .NET ou OR-Tools instalados localmente. O host fornece apenas Git, Docker e GitHub CLI (`gh`).

Verificação estrutural disponível em todas as fases:

```bash
docker run --rm -v "$PWD:/repo" -w /repo alpine/git sh .github/scripts/verificar-estrutura.sh
```

Na Fase 1, as suítes de contrato rodam em contêineres .NET 10 e Node 24, com a verificação cruzada C# → Zod descrita em [benchmarks/README.md](benchmarks/README.md#verificação-local):

```bash
docker run --rm -v "$PWD:/repo" -w /repo \
  -e GERATABLE_SAIDA_ROUNDTRIP=/repo/artifacts/roundtrip-csharp \
  mcr.microsoft.com/dotnet/sdk:10.0 \
  dotnet test api/tests/Contratos.Testes/Contratos.Testes.csproj --configuration Release

docker run --rm -v "$PWD:/repo" -w /repo/web \
  -e GERATABLE_ROUNDTRIP_CSHARP=/repo/artifacts/roundtrip-csharp \
  node:24-bookworm-slim sh -c 'npx --yes pnpm@12.11.2 exec tsc --noEmit && npx --yes pnpm@12.11.2 test'
```

Os comandos de formatação, lint, build e teste das demais camadas serão adicionados aos respectivos contêineres e documentados conforme as fases forem implementadas. Enquanto uma camada não existir, não crie manifestos, esquemas ou código antecipado apenas para satisfazer um comando futuro.

Na Fase 2, o laboratório Python roda com dependências fixadas e hashes em `laboratorio-python/requirements.lock`:

```bash
docker run --rm -v "$PWD:/repo" -w /repo/laboratorio-python \
  python:3.12-slim sh -c '
    pip install --quiet --no-cache-dir --require-hashes -r requirements.lock
    PYTHONPATH=/repo/laboratorio-python pytest -q
  '
```

Os benchmarks completos devem rodar com `--cpus=4 --memory=4g --memory-swap=4g`; os detalhes de semântica, auditoria, gabaritos e validação cruzada estão em [laboratorio-python/README.md](laboratorio-python/README.md) e [benchmarks/README.md](benchmarks/README.md).

Na Fase 3, o motor C# e o `MotorCli` rodam em contêiner Debian/glibc com SDK .NET 10, usando o pacote NuGet `Google.OrTools` fixado em `9.15.6755`:

```bash
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD:/repo" -w /repo \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget \
  mcr.microsoft.com/dotnet/sdk:10.0 sh -c '
    set -eu
    dotnet test api/tests/Contratos.Testes/Contratos.Testes.csproj --configuration Release
    dotnet test api/tests/MotorOtimizacao.Testes/MotorOtimizacao.Testes.csproj --configuration Release
  '
```

A bateria completa em C# usa `GERATABLE_BATERIA_COMPLETA=1` e `--cpus=4 --memory=4g --memory-swap=4g`; o protocolo NDJSON, a parada graciosa e os códigos de saída do `MotorCli` estão em [docs/arquitetura.md](docs/arquitetura.md#port-c-verificado-auditor-independente-e-motorcli-fase-3).

Na Fase 4, a suíte `ApiWeb.Testes` roda contra um Redis 7 efêmero em RAM com senha e contra o `MotorCli` real em contêiner Debian/glibc:

```bash
docker network create geratable-api-dev
docker run -d --name geratable-redis-dev --network geratable-api-dev --network-alias redis \
  redis:7.4-bookworm redis-server --save "" --appendonly no \
  --requirepass senha_teste --maxmemory 200mb --maxmemory-policy allkeys-lru
docker run --rm --user "$(id -u):$(id -g)" --network geratable-api-dev \
  -v "$PWD:/repo" -w /repo \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget \
  -e GERATABLE_TESTE_REDIS_HOST=redis -e GERATABLE_TESTE_REDIS_PORT=6379 \
  -e GERATABLE_TESTE_REDIS_SENHA=senha_teste \
  mcr.microsoft.com/dotnet/sdk:10.0 sh -c '
    set -eu
    dotnet build api/GeradorHorarios.slnx --configuration Release
    dotnet test api/tests/ApiWeb.Testes/ApiWeb.Testes.csproj --configuration Release --no-build
  '
docker rm -f geratable-redis-dev
docker network rm geratable-api-dev
```

O contrato de rotas, SSE, chaves Redis, TTLs e configuração está em [docs/contrato-api-sse-redis.md](docs/contrato-api-sse-redis.md).

## GitHub CLI

Opere issues, pull requests, execuções de workflow e releases pelo GitHub CLI (`gh`), não pela interface web. Antes de operar, confirme a sessão com `gh auth status`.

Comandos do dia a dia:

- `gh issue create`, `gh issue list` e `gh issue view` para issues;
- `gh pr create`, `gh pr view` e `gh pr checks --watch` para pull requests;
- `gh pr edit <número> --add-label <etiqueta>` para aplicar ou corrigir etiquetas;
- `gh run list`, `gh run watch` e `gh run view --log-failed` para workflows;
- `gh api` para consultas e operações administrativas permitidas.

Nunca inclua segredos, credenciais ou dados de escolas e pessoas reais em comandos, títulos, corpos ou comentários.

## Issues

Abra uma issue quando:

- encontrar um comportamento incorreto que não consegue corrigir;
- propor uma funcionalidade ou melhoria de escopo;
- discutir uma decisão estrutural ou de arquitetura;
- apontar falha ou lacuna de documentação.

Os modelos disponíveis são Bug, Melhoria e Tarefa, além dos contatos para segurança, documentação e contribuição. Preencha os campos obrigatórios, confirme a busca por issues equivalentes e marque a declaração de privacidade.

Uma boa issue contém:

- o problema e o resultado esperado;
- passos de reprodução numerados, com o menor exemplo possível;
- ambiente envolvido, sem dados sensíveis;
- critérios de aceite verificáveis.

A triagem acontece em até 7 dias. Uma issue pode ser fechada sem correção quando estiver fora do escopo, duplicada ou sem informação; nesse caso o motivo é explicado. Relacione a issue ao pull request com `Closes #123` quando a mudança encerrar o assunto, ou `Refs #123` quando apenas caminhar na direção dele.

## Etiquetas

Toda issue e todo pull request recebe ao menos uma etiqueta de tipo e uma de área. A prioridade é definida na triagem, e a etiqueta `triagem` sai quando tipo, área e prioridade estiverem confirmados. Pull requests do Dependabot recebem `dependencies` e dispensam as demais.

| Grupo | Etiquetas |
| :--- | :--- |
| Tipo | `bug`, `enhancement`, `documentation`, `dependencies`, `refactor`, `testes`, `ci`, `desempenho`, `manutencao` |
| Área | `area: api`, `area: web`, `area: laboratorio-python`, `area: benchmarks`, `area: infra`, `area: docs`, `area: governanca` |
| Prioridade | `prioridade: alta`, `prioridade: media`, `prioridade: baixa` |
| Triagem | `triagem` |
| Impacto de versão | `versao: maior`, `versao: menor`, `versao: correcao` |

O catálogo completo fica em [.github/labels.json](.github/labels.json), e o mapeamento de caminhos para áreas fica em [.github/labeler.yml](.github/labeler.yml).

### Relação entre etiquetas e validação

O workflow `etiquetas.yml` roda em `pull_request_target` e apenas aplica etiquetas de área e de tipo. O check obrigatório `validar` é produzido pelo workflow `validar.yml`, em `pull_request`, com permissões de leitura.

Como alterações feitas com o `GITHUB_TOKEN` não disparam novos eventos `pull_request`, as etiquetas aplicadas automaticamente pelo classificador não redisparam sozinhas o workflow de validação. Por isso, aplique desde a abertura as etiquetas obrigatórias com ação humana via `gh`:

```bash
gh pr create --label "ci" --label "area: governanca" --label "versao: correcao"
```

Se faltar alguma etiqueta obrigatória, aplique-a com `gh pr edit <número> --add-label <etiqueta>`; essa ação humana gera o evento necessário para o `validar` ser executado novamente. Não dependa apenas do classificador automático para destravar o check obrigatório.

## Branches

Parta da `main` atualizada e use `tipo/descricao-curta`, em minúsculas, com hífens, sem acento e sem cedilha, com o tipo alinhado ao commit principal:

- `feat/` para funcionalidades novas;
- `fix/` para correções;
- `hotfix/` para correções urgentes;
- `docs/`, `test/`, `refactor/`, `perf/`, `chore/` e `ci/` para os demais casos;
- `release/` para linhas de manutenção, somente quando houver uma linha antiga a suportar.

Branches criadas por agentes de IA seguem a mesma convenção.

Na Fase 5, o frontend é validado em contêiner Node 24 com pnpm, sem dependências instaladas no host:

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
    test -f out/index.html
  '
```

O arquivo `web/src/fontes/licenca-ofl-public-sans.txt` acompanha a fonte variável local, e `web/src/dominio/importacao/planilha.ts` é o único módulo que importa ExcelJS (sempre por `import()` dinâmico no assistente de importação).

## Commits

Siga [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/), em português, no imperativo e descrevendo o efeito da mudança, com escopo entre parênteses quando ajudar a localizar a área.

```text
<tipo>(<escopo opcional>): <descrição>

[corpo opcional]

[rodapé opcional]
```

Tipos usados: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`, `build`, `revert` e `deps`.

Escopos comuns: `contrato`, `benchmarks`, `laboratorio`, `motor`, `api`, `web`, `infra`, `docs`, `ci` e `governanca`.

Regras:

- Cada commit é atômico, contém uma única mudança lógica completa e deixa as verificações aplicáveis passando.
- Não misture formatação, refatoração e mudança de comportamento no mesmo commit.
- O histórico exposto não contém trabalho em andamento nem correção de revisão; use `git commit --fixup` durante o desenvolvimento e `git rebase -i --autosquash` antes de publicar.
- Todos os commits do mesmo assunto ficam em uma única branch e um único pull request.
- Mudança incompatível usa `!` depois do tipo ou escopo, ou o rodapé `BREAKING CHANGE:`.
- Commits com geração relevante por ferramenta de IA levam o rodapé `Assisted-by: ferramenta:modelo`. A responsabilidade pela mudança é de quem envia.
- O histórico da `main` vem de pull requests com squash.

Exemplos:

```text
feat(contrato): adiciona validação do cenário ativo
fix(motor): corrige contagem de janelas no autômato
docs(arquitetura): detalha orçamento da VPS compartilhada
test(web): cobre validação local da grade
```

## Pull requests

Um pull request resolve um assunto e reúne todos os commits dele. Abra somente quando o trabalho estiver finalizado: verificações locais em contêineres passando, título em Conventional Commits, documentação e changelog atualizados, etiquetas definidas e diff revisado.

Não use `gh pr create --fill`, porque o corpo deve vir do template. Se o CI falhar ou surgir algo novo depois da abertura, converta o pull request para rascunho com `gh pr ready --undo`, faça os ajustes e marque como pronto com `gh pr ready` somente com tudo verde. Enquanto estiver em rascunho, não peça revisão.

A descrição deve conter:

- problema e resultado esperado;
- o que mudou e por quê;
- etiquetas aplicadas;
- como validar, com comandos executados em contêineres e, quando aplicável, passos de interface;
- riscos, migrações ou variáveis de ambiente novas;
- issue relacionada, com `Closes #123` quando aplicável;
- uso de IA e como o resultado foi revisado.

Mudanças que afetam o contrato `.grade.json` devem atualizar simultaneamente todos os pontos listados em [AGENTS.md](AGENTS.md#contrato-gradejson-e-sincronia-obrigatória) e ser validadas contra `benchmarks/`. Mudanças de comportamento atualizam a documentação correspondente e os testes da camada.

### Revisão e integração contínua

Todo pull request passa por revisão de um mantenedor do [.github/CODEOWNERS](.github/CODEOWNERS) e pelos checks obrigatórios configurados no ruleset `Qualidade`. O merge é exclusivamente por squash, com branches excluídas automaticamente.

| Workflow | Gatilho | Check | Estado |
| :--- | :--- | :--- | :--- |
| `higiene.yml` | `push`, `pull_request`, manual | `Higiene e estrutura` | Ativo na Fase 0 |
| `validar.yml` | `pull_request` | `validar` | Ativo na Fase 0 |
| `etiquetas.yml` | `pull_request_target` | `classificar` | Apenas classificação |
| `contratos.yml` | `push`, `pull_request`, manual | `Contratos .NET` e `Contratos Web` | Ativos na Fase 1 |
| `web.yml` | `push` na `main`, `pull_request`, manual | `Web` | Adicionar ao ruleset após o merge da Fase 5 |

Os pipelines de laboratório Python e das demais camadas serão adicionados nas fases correspondentes. Cada novo check só será incluído no ruleset `Qualidade` depois de existir, rodar em todos os pull requests da fase e comprovar execução verde.

## Documentação e código

- Todo o repositório é escrito em português.
- Pastas, arquivos, identificadores, chaves JSON e enums usam português sem acentos e sem cedilha, sem espaços, em `camelCase` ou `snake_case`.
- Textos de interface, relatórios, documentação e mensagens usam português acentuado corretamente.
- Arquivos de governança em maiúsculas (`README.md` em qualquer diretório, `CONTRIBUTING.md`, `AGENTS.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, `LICENSE`, `CODEOWNERS`), nomes idiomáticos .NET em PascalCase dentro de `api/` e arquivos TypeScript em camelCase/PascalCase dentro de `web/src/` são exceções deliberadas; diretórios de `web/src/` permanecem em minúsculas.
- Cada arquivo próprio começa com um cabeçalho curto, de uma a duas linhas, descrevendo seu papel quando a linguagem permitir comentário.
- Respeite as fronteiras de camadas descritas em [AGENTS.md](AGENTS.md#fronteiras-estritas-entre-camadas).

## Segurança e privacidade

- Nunca versione a especificação local `especificacao-geratable.md`; ela é ignorada pelo Git e existe apenas como referência local.
- Não use dados reais de pessoas ou escolas em nenhum artefato.
- Não relaxe limites de memória, CPU, fila, tamanho de payload, tempo ou threads sem revisão explícita dos invariantes da VPS.
- Não registre PII em logs, mensagens de erro ou telemetria.
- Vulnerabilidades seguem [SECURITY.md](SECURITY.md), nunca uma issue pública.

## Uso de IA

O GeraTable é desenvolvido com apoio de agentes de IA. Quem envia a mudança mantém a responsabilidade por ela, deve revisar o diff, executar as validações aplicáveis e registrar o apoio no corpo do pull request e no rodapé `Assisted-by` dos commits correspondentes.
