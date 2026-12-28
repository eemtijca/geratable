#!/bin/sh
# Valida estrutura, governança, segurança de infraestrutura e nomenclatura do repositório.
set -eu

erro=0

falhar() {
  printf 'ERRO: %s\n' "$*" >&2
  erro=1
}

raiz=$(git rev-parse --show-toplevel)
cd "$raiz"

verificar_arquivo() {
  if [ ! -s "$1" ]; then
    falhar "Arquivo obrigatório ausente ou vazio: $1"
  fi
}

verificar_diretorio_versionado() {
  if [ -z "$(git ls-files -- "$1" | head -n 1)" ]; then
    falhar "Diretório obrigatório ausente ou sem arquivo versionado: $1"
  fi
}

# Arquivos obrigatórios de governança, documentação e automação.
for arquivo in \
  .gitignore \
  .editorconfig \
  .gitattributes \
  README.md \
  CONTRIBUTING.md \
  AGENTS.md \
  LICENSE \
  CODE_OF_CONDUCT.md \
  SECURITY.md \
  CHANGELOG.md \
  docs/README.md \
  docs/arquitetura.md \
  docs/contrato-grade-json.md \
  docs/implantacao.md \
  docs/contrato-api-sse-redis.md \
  docs/identidade-visual-e-ux.md \
  .env.example \
  .dockerignore \
  docker-compose.yml \
  docker-compose.caddy.yml \
  docker-compose.proxy-host.yml \
  infra/docker/Dockerfile.api \
  infra/docker/Dockerfile.trabalhador \
  infra/docker/Dockerfile.web \
  infra/proxy/site.caddy \
  infra/proxy/Caddyfile \
  infra/proxy/Caddyfile.interno \
  infra/proxy/Caddyfile.host \
  infra/proxy/log-zero-pii.caddy \
  infra/scripts/comum.sh \
  infra/scripts/preparar-web.sh \
  infra/scripts/validar-configuracao.sh \
  infra/scripts/auditar-endurecimento.sh \
  infra/scripts/smoke-producao.sh \
  infra/scripts/ensaiar-producao.sh \
  infra/scripts/validar-caddy-host.sh \
  infra/scripts/executar-e2e-producao.sh \
  infra/scripts/e2e-producao.cjs \
  infra/scripts/ensaiar-abuso.cjs \
  infra/scripts/otimizar-via-proxy.cjs \
  infra/scripts/projetar-requisicao.cjs \
  web/scripts/gerar-csp.mjs \
  web/src/contratos/zod.ts \
  web/src/testes/auxiliaresGrade.ts \
  web/src/testes/gradeDominio.test.ts \
  .github/CODEOWNERS \
  .github/dependabot.yml \
  .github/labeler.yml \
  .github/labels.json \
  .github/pull_request_template.md \
  .github/ISSUE_TEMPLATE/config.yml \
  .github/ISSUE_TEMPLATE/bug_report.yml \
  .github/ISSUE_TEMPLATE/feature_request.yml \
  .github/ISSUE_TEMPLATE/tarefa.yml \
  .github/scripts/verificar-estrutura.sh \
  .github/workflows/higiene.yml \
  .github/workflows/validar.yml \
  .github/workflows/etiquetas.yml \
  .github/workflows/contratos.yml \
  .github/workflows/laboratorio-python.yml \
  .github/workflows/motor-dotnet.yml \
  .github/workflows/api-dotnet.yml \
  .github/workflows/web.yml \
  .github/workflows/infra.yml \
  web/next.config.ts \
  web/postcss.config.mjs \
  web/eslint.config.mjs \
  web/src/app/globals.css \
  web/src/app/layout.tsx \
  web/src/app/page.tsx \
  web/src/fontes/public-sans-latin-wght-normal.woff2 \
  web/src/fontes/licenca-ofl-public-sans.txt \
  web/public/escola-exemplo.grade.json \
  web/public/manifest.webmanifest \
  web/public/fontes/public-sans-regular.ttf \
  web/public/fontes/public-sans-bold.ttf \
  web/public/fontes/licenca-ofl-public-sans.txt \
  web/public/icones/icon-192.png \
  web/public/icones/icon-512.png \
  web/public/icones/icon-maskable-512.png \
  web/public/icones/apple-touch-icon.png \
  web/public/icones/icone.svg \
  web/scripts/gerar-sw.mjs \
  web/scripts/gerar-icones.mjs \
  web/src/app/projeto/exportar/page.tsx \
  web/src/componentes/exportacao/central-exportacao.tsx \
  web/src/componentes/exportacao/previa-exportacao.tsx \
  web/src/servicos/exportacao/pdf.ts \
  web/src/servicos/exportacao/planilha.ts \
  web/src/servicos/pwa.ts \
  web/src/servicos/compartilhamento.ts \
  web/src/servicos/brasao-local.ts \
  web/e2e/fixtures/brasao-teste.png \
  laboratorio-python/pyproject.toml \
  laboratorio-python/requirements.txt \
  laboratorio-python/requirements.lock \
  laboratorio-python/README.md
do
  verificar_arquivo "$arquivo"
done

# Estrutura completa do monorepo, preservada mesmo em diretórios vazios.
for diretorio in \
  benchmarks/cenarios \
  benchmarks/gabaritos \
  laboratorio-python/contrato \
  laboratorio-python/motor \
  laboratorio-python/validador \
  laboratorio-python/scripts \
  laboratorio-python/testes \
  api/src/ContratosCompartilhados \
  api/src/MotorOtimizacao \
  api/src/MotorCli \
  api/src/TrabalhadorOtimizacao \
  api/src/ApiWeb \
  api/tests/Contratos.Testes \
  api/tests/MotorOtimizacao.Testes \
  api/tests/ApiWeb.Testes \
  web/public \
  web/public/fontes \
  web/public/icones \
  web/scripts \
  web/src/app \
  web/src/contratos \
  web/src/dominio \
  web/src/dominio/exportacao \
  web/src/estado \
  web/src/servicos \
  web/src/servicos/exportacao \
  web/src/testes \
  web/src/testes/fixtures \
  web/src/componentes/ui \
  web/src/componentes/cadastros \
  web/src/componentes/importacao \
  web/src/componentes/grade \
  web/src/componentes/regras \
  web/src/componentes/otimizador \
  web/src/componentes/cenarios \
  web/src/componentes/exportacao \
  web/e2e \
  infra/docker \
  infra/proxy \
  infra/scripts
do
  verificar_diretorio_versionado "$diretorio"
done

# Conformidade mínima de governança.
for documento in \
  README.md \
  CONTRIBUTING.md \
  AGENTS.md \
  CODE_OF_CONDUCT.md \
  SECURITY.md \
  docs/arquitetura.md \
  docs/contrato-grade-json.md \
  docs/implantacao.md \
  docs/identidade-visual-e-ux.md
do
  if ! grep -q '^# ' "$documento"; then
    falhar "Documento sem título de nível 1: $documento"
  fi
done

if ! grep -q 'Apache License' LICENSE || ! grep -q 'Version 2.0' LICENSE; then
  falhar "LICENSE deve preservar o texto da Apache License 2.0"
fi

for etiqueta in \
  "area: api" \
  "area: web" \
  "area: laboratorio-python" \
  "area: benchmarks" \
  "area: infra" \
  "area: docs" \
  "area: governanca"
do
  if ! grep -Fq "\"nome\": \"$etiqueta\"" .github/labels.json; then
    falhar "Etiqueta de área ausente em .github/labels.json: $etiqueta"
  fi
done

if ! grep -Eq '^    name: Higiene e estrutura$' .github/workflows/higiene.yml; then
  falhar "higiene.yml deve declarar o job com nome 'Higiene e estrutura'"
fi

if ! grep -Eq '^    name: validar$' .github/workflows/validar.yml; then
  falhar "validar.yml deve declarar o job com nome 'validar'"
fi

if ! grep -Eq '^    name: Laboratorio Python$' .github/workflows/laboratorio-python.yml; then
  falhar "laboratorio-python.yml deve declarar o job com nome 'Laboratorio Python'"
fi

if ! grep -Eq '^    name: Motor \.NET$' .github/workflows/motor-dotnet.yml; then
  falhar "motor-dotnet.yml deve declarar o job com nome 'Motor .NET'"
fi

if ! grep -Eq '^    name: Api \.NET$' .github/workflows/api-dotnet.yml; then
  falhar "api-dotnet.yml deve declarar o job com nome 'Api .NET'"
fi

if ! grep -Eq '^    name: Web$' .github/workflows/web.yml; then
  falhar "web.yml deve declarar o job com nome 'Web'"
fi

if ! grep -Eq '^    name: Infra Docker$' .github/workflows/infra.yml; then
  falhar "infra.yml deve declarar o job com nome 'Infra Docker'"
fi

if grep -Fq 'MotorOtimizacao.Testes' .github/workflows/api-dotnet.yml; then
  falhar "api-dotnet.yml não deve duplicar a suíte MotorOtimizacao.Testes (check Motor .NET)"
fi

if ! grep -Fq 'output: "export"' web/next.config.ts; then
  falhar "next.config.ts deve usar output: \"export\""
fi

if ! grep -Eq '^out/$' .gitignore || ! grep -Eq '^\.next/$' .gitignore; then
  falhar ".gitignore deve manter .next/ e out/ ignorados"
fi

if ! grep -Fq 'web/e2e/artefatos/' .gitignore || ! grep -Fq 'playwright-report/' .gitignore || ! grep -Fq 'test-results/' .gitignore; then
  falhar ".gitignore deve cobrir artefatos temporários do E2E (relatórios, screenshots, traces)"
fi

if ! grep -Eq '^\.env$' .gitignore || ! grep -Eq '^\.env\.\*$' .gitignore; then
  falhar ".gitignore deve ignorar .env e .env.*"
fi

if ! git check-ignore --no-index -q .env; then
  falhar ".env deve permanecer ignorado pelo Git"
fi

if [ -e .env ] && git ls-files --error-unmatch .env >/dev/null 2>&1; then
  falhar ".env não pode estar rastreado pelo Git"
fi

if ! grep -Eq '^build/$' .gitignore || ! grep -Fq 'infra/dados/' .gitignore; then
  falhar ".gitignore deve ignorar build/ e infra/dados/"
fi

if ! grep -Fq 'jitless: true' web/src/contratos/zod.ts; then
  falhar "Zod deve operar em modo jitless para a CSP estrita"
fi

for trecho in 'read_only: true' 'cap_drop:' 'no-new-privileges:true' 'memswap_limit:' 'internal: true' 'allkeys-lru' '--appendonly' '--requirepass' 'max-size:'; do
  if ! grep -Fq -- "$trecho" docker-compose.yml; then
    falhar "docker-compose.yml deve conter o controle de segurança: $trecho"
  fi
done

if grep -Eq '^FROM .*alpine' infra/docker/Dockerfile.trabalhador || grep -Eq '^FROM .*alpine' infra/docker/Dockerfile.api; then
  falhar "Dockerfiles de API e trabalhador devem usar base Debian/glibc, não Alpine/musl"
fi

if ! grep -Fq 'max-age=31536000' web/scripts/gerar-csp.mjs; then
  falhar "CSP gerada deve incluir HSTS de longa duração"
fi

if grep -Eq '"(@playwright/test|playwright|playwright-core)"[[:space:]]*:' web/package.json; then
  falhar "Playwright deve ficar isolado em web/e2e/ e fora das dependências do build web"
fi

for arquivo_e2e in \
  web/e2e/fluxos-e2e.cjs \
  web/e2e/servidor-proxy.mjs \
  web/e2e/executar-e2e.sh
do
  verificar_arquivo "$arquivo_e2e"
done

if [ -z "$(git ls-files -- 'web/src/dominio/importacao/planilha.ts' | head -n 1)" ]; then
  falhar "Módulo isolado de ExcelJS ausente em web/src/dominio/importacao/planilha.ts"
fi

if find web/src -type f \( -name '*.ts' -o -name '*.tsx' \) ! -path '*/testes/*' ! -path '*/node_modules/*' -exec grep -El 'from "exceljs"|require\("exceljs"\)' {} + | grep -Fv -e 'web/src/dominio/importacao/planilha.ts' -e 'web/src/servicos/exportacao/planilha.ts' | grep -q .; then
  falhar "ExcelJS deve ser importado somente nos módulos isolados de importação e exportação de planilha"
fi

if grep -REq '^import [^;]*from .*importacao/planilha' web/src/componentes web/src/app; then
  falhar "planilha.ts de importação só pode ser carregado por import() dinâmico na UI"
fi

if grep -REq '^import [^;]*from .*servicos/exportacao/(planilha|pdf)' web/src/componentes web/src/app; then
  falhar "Geradores de PDF e Excel só podem ser carregados por import() dinâmico na UI"
fi

if find web/src -type f \( -name '*.ts' -o -name '*.tsx' \) ! -path '*/testes/*' ! -path '*/node_modules/*' -exec grep -El 'from "pdf-lib"|from "@pdf-lib/fontkit"' {} + | grep -Fv 'web/src/servicos/exportacao/pdf.ts' | grep -q .; then
  falhar "pdf-lib e fontkit devem ficar isolados em web/src/servicos/exportacao/pdf.ts"
fi

if grep -Eq 'manifest\.webmanifest|theme_color.*#008241|background_color.*#F7F8F6' web/public/manifest.webmanifest; then
  :
else
  falhar "manifest.webmanifest deve declarar identidade institucional, cores e ícones"
fi

if [ ! -s web/public/icones/icon-192.png ] || [ ! -s web/public/icones/icon-512.png ] || [ ! -s web/public/icones/icon-maskable-512.png ]; then
  falhar "Ícones PNG do PWA ausentes em web/public/icones"
fi

if ! grep -Fq 'node scripts/gerar-sw.mjs' web/package.json; then
  falhar "O build web deve gerar o Service Worker determinístico"
fi

if [ -e web/public/sw.js ]; then
  falhar "sw.js deve ser gerado no build em web/out/, não versionado em web/public"
fi

if grep -REq 'eval\(|new Function\(' web/public web/src/componentes/exportacao web/src/servicos/exportacao web/scripts/gerar-sw.mjs; then
  falhar "Central de Exportação e Service Worker não podem usar eval nem new Function (CSP estrita)"
fi

if find web/src/app -type d \( -name '\[*' -o -name '(*' \) | grep -q .; then
  falhar "Rotas do App Router devem ser estáticas, sem segmentos dinâmicos ou grupos"
fi

if ! grep -Fq -- '--save ""' .github/workflows/api-dotnet.yml || \
   ! grep -Fq -- '--appendonly no' .github/workflows/api-dotnet.yml || \
   ! grep -Fq -- '--requirepass' .github/workflows/api-dotnet.yml; then
  falhar "api-dotnet.yml deve configurar Redis 7 sem persistência e com senha"
fi

if [ -z "$(git ls-files -- 'api/src/ApiWeb/*.cs' | head -n 1)" ] ||
   [ -z "$(git ls-files -- 'api/src/TrabalhadorOtimizacao/*.cs' | head -n 1)" ] ||
   [ -z "$(git ls-files -- 'api/tests/ApiWeb.Testes/*.cs' | head -n 1)" ]; then
  falhar "Projetos da API devem conter arquivos versionados"
fi

if grep -Eq 'Google\.OrTools|MotorOtimizacao' api/src/ApiWeb/ApiWeb.csproj; then
  falhar "ApiWeb não pode referenciar Google.OrTools nem MotorOtimizacao"
fi

if grep -Eq 'Google\.OrTools|MotorOtimizacao|Microsoft\.NET\.Sdk\.Web' api/src/TrabalhadorOtimizacao/TrabalhadorOtimizacao.csproj; then
  falhar "TrabalhadorOtimizacao não pode referenciar Google.OrTools, MotorOtimizacao nem SDK Web"
fi

if grep -REq 'Google\.OrTools|MotorOtimizacao|Microsoft\.AspNetCore' api/src/ApiWeb/Infraestrutura/Redis/Compartilhado; then
  falhar "Camada compartilhada Redis não pode depender de OR-Tools, motor ou ASP.NET"
fi

if [ -z "$(git ls-files -- 'api/tests/MotorOtimizacao.Testes/Auditoria/*.cs' | head -n 1)" ]; then
  falhar "Auditoria independente C# ausente em api/tests/MotorOtimizacao.Testes/Auditoria"
fi

if grep -REq 'Google\.OrTools|MotorOtimizacao' api/tests/MotorOtimizacao.Testes/Auditoria; then
  falhar "Auditor independente C# não pode referenciar Google.OrTools nem MotorOtimizacao"
fi

if [ -z "$(git ls-files -- 'benchmarks/gabaritos/*.json' | head -n 1)" ]; then
  falhar "benchmarks/gabaritos deve conter ao menos um gabarito JSON versionado"
fi

if grep -Eq '^[[:space:]]*(from|import)[[:space:]]+ortools' laboratorio-python/validador/*.py; then
  falhar "laboratorio-python/validador não pode importar OR-Tools"
fi

ignorados_rastreados=$(git -c core.quotePath=false ls-files -ci --exclude-standard)
if [ -n "$ignorados_rastreados" ]; then
  falhar "Há arquivos rastreados que casam com o .gitignore: $ignorados_rastreados"
fi

# Nomenclatura: sem espaços, sem caracteres não ASCII e sem maiúsculas fora das exceções.
verificar_nome() {
  caminho=$1

  case "$caminho" in
    *[[:space:]]*)
      falhar "Espaço em branco não permitido no caminho: $caminho"
      return
      ;;
  esac

  if printf '%s\n' "$caminho" | LC_ALL=C grep -q '[^ -~]'; then
    falhar "Acento, cedilha ou caractere não ASCII não permitido no caminho: $caminho"
    return
  fi

  # Fonte local, licença OFL e fixtures de paridade têm caminhos minúsculos em ASCII.
  case "$caminho" in
    web/src/fontes/*.woff2|web/src/fontes/licenca-ofl-public-sans.txt|web/src/testes/fixtures/*)
      if printf '%s\n' "$caminho" | LC_ALL=C grep -q '[A-Z]'; then
        falhar "Maiúscula não permitida em fonte, licença ou fixture: $caminho"
      fi
      return
      ;;
  esac

  # Arquivos de governança, índice, Dockerfile e Caddyfile permitidos explicitamente.
  case "$caminho" in
    README.md|*/README.md|CONTRIBUTING.md|AGENTS.md|CODE_OF_CONDUCT.md|SECURITY.md|CHANGELOG.md|LICENSE|.github/CODEOWNERS|Dockerfile|*/Dockerfile|*/Dockerfile.*|Caddyfile|*/Caddyfile|*/Caddyfile.*)
      return
      ;;
  esac

  caminho_base=$caminho

  # Nomes idiomáticos .NET em PascalCase são permitidos em toda a árvore api/,
  # mantendo a exigência de PascalCase nos diretórios de projeto de src e tests.
  case "$caminho" in
    api/src/*/*)
      resto=${caminho#api/src/}
      projeto=${resto%%/*}
      if ! printf '%s\n' "$projeto" | LC_ALL=C grep -Eq '^[A-Z][A-Za-z0-9]*(\.[A-Z][A-Za-z0-9]*)*$'; then
        falhar "Diretório de projeto .NET fora do padrão PascalCase em api/src: $caminho"
      fi
      return
      ;;
    api/tests/*/*)
      resto=${caminho#api/tests/}
      projeto=${resto%%/*}
      if ! printf '%s\n' "$projeto" | LC_ALL=C grep -Eq '^[A-Z][A-Za-z0-9]*(\.[A-Z][A-Za-z0-9]*)*$'; then
        falhar "Diretório de projeto .NET fora do padrão PascalCase em api/tests: $caminho"
      fi
      return
      ;;
    api/*)
      return
      ;;
  esac

  # Arquivos TypeScript em camelCase ou PascalCase dentro de web/src/:
  # apenas o nome do arquivo pode conter maiúsculas; diretórios seguem minúsculos.
  case "$caminho" in
    web/src/*.ts|web/src/*.tsx)
      caminho_base=${caminho%/*}
      ;;
  esac

  # Diretório padronizado pelo GitHub para modelos de issue.
  case "$caminho_base" in
    .github/ISSUE_TEMPLATE/*)
      caminho_base=${caminho_base#.github/ISSUE_TEMPLATE/}
      ;;
  esac

  if printf '%s\n' "$caminho_base" | LC_ALL=C grep -q '[A-Z]'; then
    falhar "Maiúscula não permitida no caminho: $caminho"
  fi
}

while IFS= read -r caminho; do
  verificar_nome "$caminho"
done <<EOF
$(git -c core.quotePath=false ls-files)
EOF

if [ "$erro" -ne 0 ]; then
  printf 'Validação estrutural concluída com erros.\n' >&2
  exit 1
fi

printf 'Estrutura, governança e nomenclatura em conformidade.\n'
