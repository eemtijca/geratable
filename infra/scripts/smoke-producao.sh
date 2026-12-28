#!/bin/sh
# Smoke de produção contra o proxy Caddy real: saúde, cabeçalhos, CSP, cache,
# bloqueio de /metricas, 413 > 2 MB, otimização SSE do Cenário 01 e Zero-PII nos logs.
set -eu
SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
# shellcheck source=comum.sh
. "$SCRIPT_DIR/comum.sh"

carregar_ambiente
BASE=$(base_url)
TMP=$(mktemp -d "${TMPDIR:-/tmp}/geratable-smoke-XXXXXX")
TOKEN_FILE="$TMP/token"
SENTINELA="SENTINELA_SMOKE_$(date +%s)_$$"

limpar() {
  rm -rf "$TMP"
}
trap limpar EXIT INT TERM

http_codigo() {
  curl_plataforma -sS -o "$TMP/corpo" -D "$TMP/cabecalhos" -w '%{http_code}' "$@"
}

echo "Smoke de produção em $BASE (modo $MODO_PROXY)..."

codigo=$(http_codigo "$BASE/saude")
exigir_igual "GET /saude" "$codigo" "200"
grep -q '"estado":"saudavel"' "$TMP/corpo" || falhar "Resposta inesperada em /saude: $(cat "$TMP/corpo")"
echo "OK /saude responde 200 saudável"

codigo=$(http_codigo "$BASE/")
exigir_igual "GET /" "$codigo" "200"
grep -qi '^content-security-policy:' "$TMP/cabecalhos" || falhar "CSP ausente em /"
if grep -qiE "^content-security-policy:.*('unsafe-inline'|'unsafe-eval')" "$TMP/cabecalhos"; then
  falhar "CSP contém unsafe-inline ou unsafe-eval"
fi
grep -qi "script-src 'self'" "$TMP/cabecalhos" || falhar "CSP sem script-src 'self'"
grep -qi '^x-content-type-options: nosniff' "$TMP/cabecalhos" || falhar "X-Content-Type-Options ausente"
grep -qi '^referrer-policy: no-referrer' "$TMP/cabecalhos" || falhar "Referrer-Policy ausente"
grep -qi '^x-frame-options: DENY' "$TMP/cabecalhos" || falhar "X-Frame-Options ausente"
grep -qi '^permissions-policy: ' "$TMP/cabecalhos" || falhar "Permissions-Policy ausente"
grep -qi '^strict-transport-security: max-age=31536000' "$TMP/cabecalhos" || falhar "HSTS ausente"
echo "OK / com CSP estrita e cabeçalhos de segurança"

codigo=$(http_codigo "$BASE/manifest.webmanifest")
exigir_igual "GET /manifest.webmanifest" "$codigo" "200"
grep -qi '^content-type: application/manifest+json' "$TMP/cabecalhos" || falhar "MIME de manifesto incorreto"
grep -qi '^cache-control: no-store' "$TMP/cabecalhos" || falhar "manifest.webmanifest sem no-store"

codigo=$(http_codigo "$BASE/sw.js")
exigir_igual "GET /sw.js" "$codigo" "200"
grep -qi '^cache-control: no-store' "$TMP/cabecalhos" || falhar "sw.js sem no-store"
echo "OK manifesto e Service Worker sem cache"

CHUNK=$(find "$REPO/web/out/_next/static" -type f -name '*.js' | head -n 1 | sed "s#^$REPO/web/out##")
exigir_nao_vazio "$CHUNK" "Nenhum chunk estático encontrado em web/out"
codigo=$(http_codigo "$BASE$CHUNK")
exigir_igual "GET $CHUNK" "$codigo" "200"
grep -qi '^cache-control: public, max-age=31536000, immutable' "$TMP/cabecalhos" || falhar "Chunk estático sem cache imutável"

codigo=$(http_codigo "$BASE/metricas")
[ "$codigo" = "404" ] || [ "$codigo" = "403" ] || falhar "GET /metricas externo deveria ser 403/404, recebeu $codigo"
echo "OK /metricas bloqueado externamente ($codigo)"

# Corpo acima de 2 MB deve ser barrado no proxy com 413.
dd if=/dev/zero bs=1024 count=2300 2>/dev/null | tr '\0' 'a' > "$TMP/grande.json"
codigo=$(http_codigo -H 'Content-Type: application/json' --data-binary "@$TMP/grande.json" "$BASE/api/otimizacoes")
exigir_igual "POST > 2 MB" "$codigo" "413"
echo "OK payload > 2 MB rejeitado com 413 no proxy"

# Otimização real do Cenário 01 via proxy com SSE e sentinela Zero-PII.
if [ -n "${CURL_TLS:-}" ]; then
  NODE_TLS=0
else
  NODE_TLS=""
fi
docker run --rm --network host --user "$(id -u):$(id -g)" \
  -v "$REPO:/repo:ro" -v "$TMP:/saida" -w /repo \
  -e HOME=/tmp -e NODE_NO_WARNINGS=1 \
  -e NODE_TLS_REJECT_UNAUTHORIZED="$NODE_TLS" \
  -e BASE_URL="$BASE" \
  node:24-bookworm-slim \
  node /repo/infra/scripts/otimizar-via-proxy.cjs \
    --arquivo /repo/benchmarks/cenarios/01_escola_pequena_referencia.grade.json \
    --cenario cenario_01_referencia --limite 20 \
    --sentinela "$SENTINELA" --arquivo-token /saida/token --exigir-concluido \
    > "$TMP/otimizacao.json"
grep -q '"terminal":"concluido"' "$TMP/otimizacao.json" || falhar "Otimização do Cenário 01 não concluiu: $(cat "$TMP/otimizacao.json")"
grep -q '"xAccelBuffering":"no"' "$TMP/otimizacao.json" || falhar "Cabeçalho X-Accel-Buffering: no ausente no SSE"
echo "OK otimização real do Cenário 01 via proxy: $(cat "$TMP/otimizacao.json")"

# Auditoria Zero-PII nos logs de todos os contêineres da stack.
compose logs --no-color > "$TMP/logs.txt" 2>&1 || true
if grep -Fq "$SENTINELA" "$TMP/logs.txt"; then
  falhar "Nome sentinela encontrado nos logs!"
fi
if [ -s "$TOKEN_FILE" ] && grep -Fq "$(cat "$TOKEN_FILE")" "$TMP/logs.txt"; then
  falhar "Token efêmero encontrado nos logs!"
fi
echo "OK logs sem nomes sentinela e sem token efêmero"

echo "Smoke de produção concluído com sucesso."
