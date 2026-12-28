#!/bin/sh
# Gera web/out e build/caddy/seguranca.caddy em contêiner Docker descartável.
# Uso: infra/scripts/preparar-web.sh
set -eu

SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
REPO=$(cd -- "$SCRIPT_DIR/../.." && pwd)
IMAGEM=${GERATABLE_WEB_IMAGEM:-geratable-web-artefatos:local}
CONTEINER="geratable-web-build-$$"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/geratable-web-build-XXXXXX")

limpar() {
  docker rm -f "$CONTEINER" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap limpar EXIT INT TERM

echo "Construindo artefatos do frontend em contêiner Docker..."
docker build --target artefatos -f "$REPO/infra/docker/Dockerfile.web" -t "$IMAGEM" "$REPO"
docker create --name "$CONTEINER" "$IMAGEM" >/dev/null
docker cp "$CONTEINER:/exportacao/out" "$TMP/out"
docker cp "$CONTEINER:/exportacao/caddy" "$TMP/caddy"

test -s "$TMP/out/index.html"
test -s "$TMP/out/sw.js"
test -s "$TMP/caddy/seguranca.caddy"
test -s "$TMP/caddy/seguranca.json"

rm -rf "$REPO/web/out" "$REPO/build/caddy"
mkdir -p "$REPO/web" "$REPO/build"
mv "$TMP/out" "$REPO/web/out"
mv "$TMP/caddy" "$REPO/build/caddy"
chmod -R a+rX "$REPO/web/out" "$REPO/build/caddy"

DADOS=${DADOS_CADDY_DIR:-$REPO/infra/dados/caddy}
mkdir -p "$DADOS/data" "$DADOS/config"
chmod 700 "$DADOS/data" "$DADOS/config"

echo "web/out pronto: $(find "$REPO/web/out" -type f | wc -l) arquivos."
echo "CSP pronta em build/caddy/seguranca.caddy ($(wc -c < "$REPO/build/caddy/seguranca.caddy") bytes; resumo em build/caddy/seguranca.json)."
echo "Diretórios do Caddy em $DADOS (ajuste CADDY_UID/CADDY_GID no .env se o UID/GID do host não for 1000)."
