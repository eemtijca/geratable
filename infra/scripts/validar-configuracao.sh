#!/bin/sh
# Valida docker-compose (modos Caddy e host) e os Caddyfiles com o Caddy oficial.
# Requer build/caddy/seguranca.caddy (gerado por infra/scripts/preparar-web.sh).
set -eu
SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
REPO=$(cd -- "$SCRIPT_DIR/../.." && pwd)
IMAGEM_CADDY="caddy:2.11-alpine@sha256:78bd35025c7ba85961dd149ae670315129954e77abe2383ac47c89106b35ade9"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/geratable-config-XXXXXX")
CONTEINER_CADDY_LOG="geratable-caddy-log-$$"
trap 'docker rm -f "$CONTEINER_CADDY_LOG" >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT INT TERM

[ -s "$REPO/build/caddy/seguranca.caddy" ] || {
  echo "ERRO: build/caddy/seguranca.caddy ausente; execute infra/scripts/preparar-web.sh." >&2
  exit 1
}

cp "$REPO/.env.example" "$TMP/env"
sed -i \
  -e 's#^DOMINIO=.*#DOMINIO=localhost#' \
  -e 's#^ORIGENS_CORS_PERMITIDAS=.*#ORIGENS_CORS_PERMITIDAS=https://localhost:18443#' \
  -e 's#^REDIS_SENHA=.*#REDIS_SENHA=senha_sintetica_validacao_configuracao_0000#' \
  -e "s#^CADDY_UID=.*#CADDY_UID=$(id -u)#" \
  -e "s#^CADDY_GID=.*#CADDY_GID=$(id -g)#" \
  -e "s#^DADOS_CADDY_DIR=.*#DADOS_CADDY_DIR=$TMP/caddy#" \
  -e 's#^CADDYFILE=.*#CADDYFILE=infra/proxy/Caddyfile.interno#' \
  "$TMP/env"

for arquivo in docker-compose.caddy.yml docker-compose.proxy-host.yml; do
  docker compose --env-file "$TMP/env" -f "$REPO/docker-compose.yml" -f "$REPO/$arquivo" config --quiet
  echo "OK docker compose -f $arquivo config"
done

testar_caddy() {
  nome=$1
  config=$2
  shift 2
  if ! docker run --rm \
    -v "$REPO/infra/proxy:/etc/caddy/geratable:ro" \
    -v "$REPO/build/caddy/seguranca.caddy:/etc/caddy/seguranca.caddy:ro" \
    "$@" \
    "$IMAGEM_CADDY" caddy adapt --config "$config" --adapter caddyfile >"$TMP/adaptado-$nome.json" 2>"$TMP/erro-$nome"; then
    cat "$TMP/erro-$nome" >&2
    echo "ERRO: Caddyfile inválido: $nome" >&2
    exit 1
  fi
  echo "OK Caddyfile $nome"
}

testar_caddy caddy-acme /etc/caddy/geratable/Caddyfile \
  -e DOMINIO=geratable.exemplo.invalid -e ACME_EMAIL=admin@exemplo.invalid \
  -e ACME_CA=https://acme-v02.api.letsencrypt.org/directory \
  -e GERATABLE_WEB_DIR=/srv/web -e GERATABLE_API_UPSTREAM=api:8080 \
  -e GERATABLE_SEGURANCA_CADDY=/etc/caddy/seguranca.caddy
testar_caddy caddy-interno /etc/caddy/geratable/Caddyfile.interno \
  -e DOMINIO=localhost \
  -e GERATABLE_WEB_DIR=/srv/web -e GERATABLE_API_UPSTREAM=api:8080 \
  -e GERATABLE_SEGURANCA_CADDY=/etc/caddy/seguranca.caddy

cat > "$TMP/Caddyfile.host" <<'EOF'
{
	admin off
	persist_config off
	http_port 18080
	https_port 18443
	import /etc/caddy/geratable/log-zero-pii.caddy
}
import /etc/caddy/geratable/Caddyfile.host
EOF
if ! docker run --rm \
  -v "$REPO/infra/proxy:/etc/caddy/geratable:ro" \
  -v "$REPO/build/caddy/seguranca.caddy:/etc/caddy/seguranca.caddy:ro" \
  -v "$TMP/Caddyfile.host:/etc/caddy/Caddyfile:ro" \
  -e GERATABLE_DOMINIO=localhost \
  -e GERATABLE_SITE_CADDY=/etc/caddy/geratable/site.caddy \
  -e GERATABLE_WEB_DIR=/repo/web/out \
  -e GERATABLE_API_UPSTREAM=127.0.0.1:18081 \
  -e GERATABLE_SEGURANCA_CADDY=/etc/caddy/seguranca.caddy \
  "$IMAGEM_CADDY" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >"$TMP/adaptado-host.json" 2>"$TMP/erro-host"; then
  cat "$TMP/erro-host" >&2
  echo "ERRO: Caddyfile.host inválido" >&2
  exit 1
fi
grep -Fq '"localhost"' "$TMP/adaptado-host.json" || {
  echo "ERRO: Caddyfile.host não configurou GERATABLE_DOMINIO" >&2
  exit 1
}
echo "OK Caddyfile host (Caddy externo/systemd)"

cat > "$TMP/Caddyfile.host-compartilhado" <<'EOF'
{
	admin off
	persist_config off
	http_port 18080
	https_port 18443
	import /etc/caddy/geratable/log-zero-pii.caddy
}
{$DOMINIO} {
	respond "site existente" 200
}
import /etc/caddy/geratable/Caddyfile.host
EOF
if ! docker run --rm \
  -v "$REPO/infra/proxy:/etc/caddy/geratable:ro" \
  -v "$REPO/build/caddy/seguranca.caddy:/etc/caddy/seguranca.caddy:ro" \
  -v "$TMP/Caddyfile.host-compartilhado:/etc/caddy/Caddyfile:ro" \
  -e DOMINIO=portal.exemplo.invalid \
  -e GERATABLE_DOMINIO=geratable.exemplo.invalid \
  -e GERATABLE_SITE_CADDY=/etc/caddy/geratable/site.caddy \
  -e GERATABLE_WEB_DIR=/repo/web/out \
  -e GERATABLE_API_UPSTREAM=127.0.0.1:18081 \
  -e GERATABLE_SEGURANCA_CADDY=/etc/caddy/seguranca.caddy \
  "$IMAGEM_CADDY" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >"$TMP/adaptado-host-compartilhado.json" 2>"$TMP/erro-host-compartilhado"; then
  cat "$TMP/erro-host-compartilhado" >&2
  echo "ERRO: Caddyfile.host com site pré-existente em DOMINIO é inválido" >&2
  exit 1
fi
grep -Fq '"portal.exemplo.invalid"' "$TMP/adaptado-host-compartilhado.json" || {
  echo "ERRO: site pré-existente em DOMINIO não foi preservado" >&2
  exit 1
}
grep -Fq '"geratable.exemplo.invalid"' "$TMP/adaptado-host-compartilhado.json" || {
  echo "ERRO: site do GeraTable não foi configurado junto ao site pré-existente" >&2
  exit 1
}
echo "OK Caddyfile host com site pré-existente em DOMINIO"

cat > "$TMP/Caddyfile.host-log-existente" <<'EOF'
{
	admin off
	persist_config off
	http_port 18080
	https_port 18443
	log default {
		output stderr
		level INFO
		format filter {
			wrap json
			fields {
				request>headers>X-Marcador-Host delete
				request delete
				resp_headers delete
			}
		}
	}
}
import /etc/caddy/geratable/Caddyfile.host
EOF
if ! docker run --rm \
  -v "$REPO/infra/proxy:/etc/caddy/geratable:ro" \
  -v "$REPO/build/caddy/seguranca.caddy:/etc/caddy/seguranca.caddy:ro" \
  -v "$TMP/Caddyfile.host-log-existente:/etc/caddy/Caddyfile:ro" \
  -e GERATABLE_DOMINIO=localhost \
  -e GERATABLE_SITE_CADDY=/etc/caddy/geratable/site.caddy \
  -e GERATABLE_WEB_DIR=/repo/web/out \
  -e GERATABLE_API_UPSTREAM=127.0.0.1:18081 \
  -e GERATABLE_SEGURANCA_CADDY=/etc/caddy/seguranca.caddy \
  "$IMAGEM_CADDY" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile >"$TMP/adaptado-host-log.json" 2>"$TMP/erro-host-log"; then
  cat "$TMP/erro-host-log" >&2
  echo "ERRO: Caddyfile.host com log default existente é inválido" >&2
  exit 1
fi
for trecho in '"level":"INFO"' 'X-Marcador-Host' '"request":{"filter":"delete"}' '"resp_headers":{"filter":"delete"}'; do
  if ! grep -Fq "$trecho" "$TMP/adaptado-host-log.json"; then
    echo "ERRO: filtro Zero-PII ou opção do host ausente no log default: $trecho" >&2
    exit 1
  fi
done
echo "OK Caddyfile host com log default existente e filtro Zero-PII incorporado"

cat > "$TMP/Caddyfile.log-runtime" <<'EOF'
{
	admin off
	persist_config off
	auto_https off
	http_port 18091
	log default {
		output stderr
		format filter {
			wrap json
			fields {
				request delete
				resp_headers delete
			}
		}
	}
}
http://127.0.0.1:18091 {
	reverse_proxy 127.0.0.1:1
}
EOF
docker run -d --name "$CONTEINER_CADDY_LOG" --network host \
  --user "$(id -u):$(id -g)" --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
  --tmpfs /data:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
  --tmpfs /config:rw,noexec,nosuid,nodev,size=32m,mode=1777 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  -v "$TMP/Caddyfile.log-runtime:/etc/caddy/Caddyfile:ro" \
  "$IMAGEM_CADDY" >/dev/null
pronto=0
for _ in $(seq 1 40); do
  if curl -sS -o /dev/null http://127.0.0.1:18091/ 2>/dev/null; then
    pronto=1
    break
  fi
  sleep 0.25
done
if [ "$pronto" -ne 1 ]; then
  docker logs "$CONTEINER_CADDY_LOG" >&2 || true
  echo "ERRO: Caddy de validação do filtro não iniciou" >&2
  exit 1
fi
MARCADOR_QUERY="SENTINELA_QUERY_$$"
MARCADOR_CABECALHO="SENTINELA_CABECALHO_$$"
curl -sS -o /dev/null -H "X-Sentinela: $MARCADOR_CABECALHO" \
  "http://127.0.0.1:18091/erro?token=$MARCADOR_QUERY" || true
sleep 0.5
docker logs "$CONTEINER_CADDY_LOG" >"$TMP/logs-caddy.txt" 2>&1 || true
if grep -Fq "SENTINELA_" "$TMP/logs-caddy.txt"; then
  echo "ERRO: filtro Zero-PII deixou sentinela nos logs do Caddy" >&2
  exit 1
fi
if ! grep -Fq 'dial tcp' "$TMP/logs-caddy.txt"; then
  docker logs "$CONTEINER_CADDY_LOG" >&2 || true
  echo "ERRO: log de erro esperado não foi emitido pelo Caddy" >&2
  exit 1
fi
docker rm -f "$CONTEINER_CADDY_LOG" >/dev/null 2>&1 || true
echo "OK filtro Zero-PII ativo em tempo de execução no logger padrão"

echo "Validação de configuração concluída."
