#!/bin/sh
# Valida o modo sem Caddy em contêiner: stack com compose.proxy-host e um Caddy
# externo (simulando o systemd do host) apontando para 127.0.0.1:PORTA_API_HOST.
# Uso: MODO_PROXY=host GERATABLE_ENV_FILE=.env infra/scripts/validar-caddy-host.sh
set -eu
SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
# shellcheck source=comum.sh
. "$SCRIPT_DIR/comum.sh"

MODO_PROXY=host
export MODO_PROXY
carregar_ambiente
PORTA_API=${PORTA_API_HOST:-18081}
PORTA_HTTP_TESTE=${PORTA_HTTP_HOST_TESTE:-18080}
PORTA_HTTPS_TESTE=${PORTA_HTTPS_HOST_TESTE:-${PROXY_HTTPS_PORTA:-18443}}
IMAGEM_CADDY="caddy:2.11-alpine@sha256:78bd35025c7ba85961dd149ae670315129954e77abe2383ac47c89106b35ade9"
CONTEINER_CADDY="geratable-caddy-host-$$"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/geratable-caddy-host-XXXXXX")

limpar() {
  docker rm -f "$CONTEINER_CADDY" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap limpar EXIT INT TERM

servicos=$(compose ps --services | sort | tr '\n' ' ')
case " $servicos " in
  *" caddy "*) falhar "Modo host não pode subir serviço caddy: $servicos" ;;
esac
for obrigatorio in api redis trabalhador; do
  case " $servicos " in
    *" $obrigatorio "*) ;;
    *) falhar "Serviço obrigatório ausente no modo host: $obrigatorio (serviços: $servicos)" ;;
  esac
done
echo "OK stack host sem contêiner Caddy: $servicos"

echo "=== auditoria de endurecimento (modo host) ==="
sh "$SCRIPT_DIR/auditar-endurecimento.sh"

cat > "$TMP/Caddyfile" <<EOF
{
	admin off
	persist_config off
	http_port $PORTA_HTTP_TESTE
	https_port $PORTA_HTTPS_TESTE
	import /repo/infra/proxy/log-zero-pii.caddy
}
import /repo/infra/proxy/Caddyfile.host
EOF

docker run -d --name "$CONTEINER_CADDY" --network host \
  --user "$(id -u):$(id -g)" --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
  --tmpfs /data:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
  --tmpfs /config:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  -v "$REPO:/repo:ro" -v "$TMP/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -e GERATABLE_DOMINIO=localhost \
  -e GERATABLE_SITE_CADDY=/repo/infra/proxy/site.caddy \
  -e GERATABLE_WEB_DIR=/repo/web/out \
  -e GERATABLE_API_UPSTREAM="127.0.0.1:$PORTA_API" \
  -e GERATABLE_SEGURANCA_CADDY=/repo/build/caddy/seguranca.caddy \
  "$IMAGEM_CADDY" >/dev/null

pronto=0
for _ in $(seq 1 40); do
  if curl -ksS --resolve "localhost:$PORTA_HTTPS_TESTE:127.0.0.1" \
    "https://localhost:$PORTA_HTTPS_TESTE/healthz" 2>/dev/null | grep -q ok; then
    pronto=1
    break
  fi
  sleep 0.5
done
if [ "$pronto" -ne 1 ]; then
  docker logs "$CONTEINER_CADDY" >&2 || true
  falhar "Caddy externo não ficou pronto."
fi
echo "OK Caddy externo apontando para 127.0.0.1:$PORTA_API"

BASE="https://localhost:$PORTA_HTTPS_TESTE"
redirect=$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "http://localhost:$PORTA_HTTP_TESTE/")
case "$redirect" in
  308\ https://*|301\ https://*|307\ https://*|302\ https://*) ;;
  *) falhar "HTTP não redirecionou para HTTPS: $redirect" ;;
esac
echo "OK redirecionamento HTTP->HTTPS ($redirect)"

cabecalhos="$TMP/cabecalhos.txt"
curl -ksS -D "$cabecalhos" -o /dev/null "$BASE/"
grep -qi '^strict-transport-security: max-age=31536000' "$cabecalhos" || falhar "HSTS ausente no modo host"
grep -qi '^content-security-policy:.*script-src .self.' "$cabecalhos" || falhar "CSP ausente no modo host"
if grep -qiE "^content-security-policy:.*('unsafe-inline'|'unsafe-eval')" "$cabecalhos"; then
  falhar "CSP do modo host contém unsafe-inline/unsafe-eval"
fi
grep -qi '^x-content-type-options: nosniff' "$cabecalhos" || falhar "X-Content-Type-Options ausente"
grep -qi '^referrer-policy: no-referrer' "$cabecalhos" || falhar "Referrer-Policy ausente"
grep -qi '^x-frame-options: DENY' "$cabecalhos" || falhar "X-Frame-Options ausente"
codigo=$(curl -ksS -o /dev/null -w '%{http_code}' "$BASE/metricas")
[ "$codigo" = "404" ] || [ "$codigo" = "403" ] || falhar "/metricas externo no modo host deveria ser 403/404: $codigo"
echo "OK TLS/HSTS, CSP, cabeçalhos e bloqueio externo de /metricas via Caddy externo"

echo "=== smoke de produção no modo host ==="
MODO_PROXY=host GERATABLE_ENV_FILE="$ARQUIVO_ENV" BASE_URL="$BASE" CURL_TLS=-k \
  sh "$SCRIPT_DIR/smoke-producao.sh"

echo "=== E2E Playwright/CSP no modo host ==="
E2E_BASE_URL="$BASE" sh "$SCRIPT_DIR/executar-e2e-producao.sh"

echo "Validação do modo Caddy externo/systemd concluída com sucesso."
