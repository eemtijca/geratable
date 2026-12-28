#!/bin/sh
# Executa o E2E de produção (CSP estrita + PWA offline) em contêiner Playwright descartável.
# Uso: E2E_BASE_URL=https://caddy:18443 [CURL_TLS=-k] infra/scripts/executar-e2e-producao.sh
set -eu
SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
REPO=$(cd -- "$SCRIPT_DIR/../.." && pwd)
BASE=${E2E_BASE_URL:-${BASE_URL:-https://localhost:18443}}
ARTEFATOS=$(mktemp -d "${TMPDIR:-/tmp}/geratable-e2e-producao-XXXXXX")
IMAGEM=${E2E_IMAGEM_PLAYWRIGHT:-mcr.microsoft.com/playwright:v1.66.1-noble}
VERSAO=${E2E_VERSAO_PLAYWRIGHT:-1.66.1}

limpar() {
  rm -rf "$ARTEFATOS"
}
trap limpar EXIT INT TERM

mkdir -p "$ARTEFATOS"
echo "E2E de produção em $BASE..."
docker run --rm --network host \
  -v "$REPO:/repo:ro" -v "$ARTEFATOS:/artefatos" \
  -e E2E_BASE_URL="$BASE" \
  -e E2E_REPO=/repo \
  -e ARTEFATOS_E2E=/artefatos \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  "$IMAGEM" sh -c "
    set -eu
    mkdir -p /tmp/pw && cd /tmp/pw
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --no-save --no-audit --no-fund \
      @playwright/test@$VERSAO playwright@$VERSAO pdf-lib@1.17.1 exceljs@4.4.0 >/dev/null 2>&1
    NODE_PATH=/tmp/pw/node_modules node /repo/infra/scripts/e2e-producao.cjs
  "
echo "E2E de produção concluído."
