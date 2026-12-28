#!/bin/sh
# Funções compartilhadas pelos scripts de operação e ensaio da infraestrutura.

REPO=$(cd -- "$(dirname "$0")/../.." && pwd)
MODO_PROXY=${MODO_PROXY:-caddy}
ARQUIVO_ENV=${GERATABLE_ENV_FILE:-$REPO/.env}

carregar_ambiente() {
  if [ -f "$ARQUIVO_ENV" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$ARQUIVO_ENV"
    set +a
  fi
}

compose() {
  if [ "$MODO_PROXY" = "host" ]; then
    docker compose --env-file "$ARQUIVO_ENV" \
      -f "$REPO/docker-compose.yml" \
      -f "$REPO/docker-compose.proxy-host.yml" \
      "$@"
  else
    docker compose --env-file "$ARQUIVO_ENV" \
      -f "$REPO/docker-compose.yml" \
      -f "$REPO/docker-compose.caddy.yml" \
      "$@"
  fi
}

falhar() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}

exigir_igual() {
  descricao=$1
  valor=$2
  esperado=$3
  if [ "$valor" != "$esperado" ]; then
    falhar "$descricao: obtido '$valor', esperado '$esperado'"
  fi
}

exigir_nao_vazio() {
  valor=$1
  descricao=$2
  if [ -z "$valor" ]; then
    falhar "$descricao"
  fi
}

container_do_servico() {
  ID=$(compose ps -q "$1" 2>/dev/null | head -n 1)
  exigir_nao_vazio "$ID" "Contêiner do serviço '$1' não está em execução."
  printf '%s\n' "$ID"
}

campo_inspect() {
  formato=$1
  id=$2
  docker inspect --format "$formato" "$id"
}

base_url() {
  if [ -n "${BASE_URL:-}" ]; then
    printf '%s\n' "$BASE_URL"
    return
  fi
  if [ "$MODO_PROXY" = "host" ]; then
    printf 'https://localhost:%s\n' "${PROXY_HTTPS_PORTA:-443}"
  else
    printf 'https://localhost:%s\n' "${PROXY_HTTPS_PORTA:-443}"
  fi
}

curl_plataforma() {
  # Em ensaios locais com CA interna, CURL_TLS=-k. Em produção use vazio ou --cacert.
  if [ -n "${CURL_TLS:-}" ]; then
    # shellcheck disable=SC2086
    curl $CURL_TLS "$@"
  else
    curl "$@"
  fi
}
