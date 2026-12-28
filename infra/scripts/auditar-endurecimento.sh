#!/bin/sh
# shellcheck disable=SC2016
# Audita o endurecimento dos contêineres em execução via docker inspect e redis-cli.
# Uso: MODO_PROXY=caddy|host [GERATABLE_ENV_FILE=.env] infra/scripts/auditar-endurecimento.sh
set -eu
SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
# shellcheck source=comum.sh
. "$SCRIPT_DIR/comum.sh"

carregar_ambiente
LOG_MAX_SIZE=${LOG_MAX_SIZE:-10m}
LOG_MAX_FILE=${LOG_MAX_FILE:-3}
TRABALHADOR_CPU_SHARES=${TRABALHADOR_CPU_SHARES:-256}

servicos="redis api trabalhador"
if [ "$MODO_PROXY" != "host" ]; then
  servicos="$servicos caddy"
fi

printf 'Auditando endurecimento (modo %s)...\n' "$MODO_PROXY"

for servico in $servicos; do
  ID=$(container_do_servico "$servico")

  usuario=$(campo_inspect '{{.Config.User}}' "$ID")
  case "$usuario" in
    ""|0|0:*|root|root:*) falhar "$servico executa como root ou sem usuário explícito: '$usuario'" ;;
  esac
  printf 'OK %-12s usuário não root: %s\n' "$servico" "$usuario"

  exigir_igual "$servico ReadonlyRootfs" "$(campo_inspect '{{.HostConfig.ReadonlyRootfs}}' "$ID")" "true"
  printf 'OK %-12s sistema de arquivos somente leitura\n' "$servico"

  cap_drop=$(campo_inspect '{{range .HostConfig.CapDrop}}{{println .}}{{end}}' "$ID" | grep -cx 'ALL' || true)
  exigir_igual "$servico CapDrop ALL" "$cap_drop" "1"
  printf 'OK %-12s cap_drop: ALL\n' "$servico"

  seguranca=$(campo_inspect '{{range .HostConfig.SecurityOpt}}{{println .}}{{end}}' "$ID" | grep -Fx 'no-new-privileges:true' || true)
  exigir_igual "$servico no-new-privileges" "$seguranca" "no-new-privileges:true"
  printf 'OK %-12s no-new-privileges:true\n' "$servico"

  exigir_igual "$servico Privileged" "$(campo_inspect '{{.HostConfig.Privileged}}' "$ID")" "false"

  memoria=$(campo_inspect '{{.HostConfig.Memory}}' "$ID")
  memoria_swap=$(campo_inspect '{{.HostConfig.MemorySwap}}' "$ID")
  exigir_nao_vazio "$memoria" "$servico sem mem_limit"
  if [ "$memoria" = "0" ] || [ "$memoria_swap" != "$memoria" ]; then
    falhar "$servico com swap habilitado ou limite de memória inválido: Memory=$memoria MemorySwap=$memoria_swap"
  fi
  nano_cpus=$(campo_inspect '{{.HostConfig.NanoCpus}}' "$ID")
  if [ "$nano_cpus" = "0" ] || [ -z "$nano_cpus" ]; then
    falhar "$servico sem limite explícito de CPU (NanoCpus=$nano_cpus)"
  fi
  printf 'OK %-12s memória=%s bytes, swap=%s bytes (zero swap), NanoCpus=%s\n' \
    "$servico" "$memoria" "$memoria_swap" "$nano_cpus"

  pids=$(campo_inspect '{{.HostConfig.PidsLimit}}' "$ID")
  if [ -z "$pids" ] || [ "$pids" = "0" ] || [ "$pids" = "<no value>" ]; then
    falhar "$servico sem pids_limit"
  fi
  printf 'OK %-12s pids_limit=%s\n' "$servico" "$pids"

  log_tipo=$(campo_inspect '{{.HostConfig.LogConfig.Type}}' "$ID")
  log_tamanho=$(campo_inspect '{{index .HostConfig.LogConfig.Config "max-size"}}' "$ID" 2>/dev/null || true)
  log_arquivos=$(campo_inspect '{{index .HostConfig.LogConfig.Config "max-file"}}' "$ID" 2>/dev/null || true)
  exigir_igual "$servico driver de log" "$log_tipo" "json-file"
  exigir_igual "$servico rotação max-size" "$log_tamanho" "$LOG_MAX_SIZE"
  exigir_igual "$servico rotação max-file" "$log_arquivos" "$LOG_MAX_FILE"
  printf 'OK %-12s rotação de logs json-file %s x %s\n' "$servico" "$LOG_MAX_SIZE" "$LOG_MAX_FILE"

  network_mode=$(campo_inspect '{{.HostConfig.NetworkMode}}' "$ID")
  if [ "$network_mode" = "host" ]; then
    falhar "$servico não pode usar a rede do host"
  fi

  if [ "$servico" = "redis" ] || [ "$servico" = "trabalhador" ]; then
    portas=$(campo_inspect '{{len .HostConfig.PortBindings}}' "$ID")
    exigir_igual "$servico portas publicadas" "$portas" "0"
    montagens=$(campo_inspect '{{len .Mounts}}' "$ID")
    exigir_igual "$servico volumes/montagens" "$montagens" "0"
    redes=$(campo_inspect '{{range $nome, $_ := .NetworkSettings.Networks}}{{println $nome}}{{end}}' "$ID" | sort | tr '\n' ',')
    case "$redes" in
      *interna*) ;;
      *) falhar "$servico fora da rede interna: $redes" ;;
    esac
    case "$redes" in
      *borda*) falhar "$servico não pode estar na rede de borda: $redes" ;;
    esac
  fi

  if [ "$servico" = "trabalhador" ]; then
    cpu_shares=$(campo_inspect '{{.HostConfig.CpuShares}}' "$ID")
    exigir_igual "trabalhador cpu_shares" "$cpu_shares" "$TRABALHADOR_CPU_SHARES"
    printf 'OK trabalhador cpu_shares=%s\n' "$cpu_shares"
    core=$(campo_inspect '{{range .HostConfig.Ulimits}}{{if eq .Name "core"}}{{.Soft}}/{{.Hard}}{{end}}{{end}}' "$ID")
    exigir_igual "trabalhador ulimit core" "$core" "0/0"
    printf 'OK trabalhador ulimit core=%s (zero core dump)\n' "$core"
  fi

  if [ "$servico" = "api" ]; then
    portas=$(campo_inspect '{{len .HostConfig.PortBindings}}' "$ID")
    if [ "$MODO_PROXY" = "host" ]; then
      binding=$(campo_inspect '{{range $p, $b := .HostConfig.PortBindings}}{{range $b}}{{.HostIp}}:{{.HostPort}}->{{$p}}{{end}}{{end}}' "$ID")
      exigir_nao_vazio "$binding" "API sem publicação loopback no modo host"
      case "$binding" in
        127.0.0.1:*"->8080/tcp") ;;
        *) falhar "API publicada fora de 127.0.0.1 no modo host: $binding" ;;
      esac
      printf 'OK api          publicação restrita: %s\n' "$binding"
    else
      exigir_igual "api portas publicadas" "$portas" "0"
      printf 'OK api          sem portas publicadas no host\n'
    fi
  fi

  if [ "$servico" = "caddy" ]; then
    portas=$(campo_inspect '{{range $p, $b := .HostConfig.PortBindings}}{{println $p}}{{end}}' "$ID" | sort | tr '\n' ' ')
    case "$portas" in
      *"443/tcp"*"443/udp"*"80/tcp"*|*"80/tcp"*"443/tcp"*"443/udp"*) ;;
      *) falhar "Caddy com portas inesperadas: $portas" ;;
    esac
    printf 'OK caddy        portas públicas restritas ao proxy: %s\n' "$portas"
  fi
done

# Rede interna precisa ser isolada (internal: true).
REDE_INTERNA_ID=$(compose ps -q redis | head -n 1)
REDE_INTERNA_NOME=$(campo_inspect '{{range $nome, $_ := .NetworkSettings.Networks}}{{println $nome}}{{end}}' "$REDE_INTERNA_ID" | grep 'interna$' | head -n 1)
exigir_nao_vazio "$REDE_INTERNA_NOME" "Rede interna não encontrada"
internal=$(docker network inspect --format '{{.Internal}}' "$REDE_INTERNA_NOME")
exigir_igual "rede $REDE_INTERNA_NOME internal" "$internal" "true"
printf 'OK rede interna isolada: %s\n' "$REDE_INTERNA_NOME"

# Redis 100% em memória, com senha e sem arquivos de persistência.
REDIS_ID=$(container_do_servico redis)
sem_auth=$(docker exec "$REDIS_ID" sh -c 'redis-cli ping 2>&1 || true')
case "$sem_auth" in
  *NOAUTH*) printf 'OK redis        senha obrigatória (sem auth retorna NOAUTH)\n' ;;
  *) falhar "Redis aceitou comando sem autenticação: $sem_auth" ;;
esac
save=$(docker exec "$REDIS_ID" sh -c 'REDISCLI_AUTH="$REDIS_SENHA" redis-cli --raw CONFIG GET save | tail -n 1')
exigir_igual "redis save" "$save" ""
appendonly=$(docker exec "$REDIS_ID" sh -c 'REDISCLI_AUTH="$REDIS_SENHA" redis-cli --raw CONFIG GET appendonly | tail -n 1')
exigir_igual "redis appendonly" "$appendonly" "no"
politica=$(docker exec "$REDIS_ID" sh -c 'REDISCLI_AUTH="$REDIS_SENHA" redis-cli --raw CONFIG GET maxmemory-policy | tail -n 1')
exigir_igual "redis maxmemory-policy" "$politica" "allkeys-lru"
maxmemory=$(docker exec "$REDIS_ID" sh -c 'REDISCLI_AUTH="$REDIS_SENHA" redis-cli --raw CONFIG GET maxmemory | tail -n 1')
exigir_igual "redis maxmemory" "$maxmemory" "209715200"
arquivos=$(docker exec "$REDIS_ID" sh -c 'for d in /data /tmp /var/lib/redis; do if [ -d "$d" ]; then find "$d" -type f \( -name "*.rdb" -o -name "*.aof" \) 2>/dev/null; fi; done')
exigir_igual "redis arquivos de persistência" "$arquivos" ""
printf 'OK redis        save="", appendonly=no, maxmemory=200mb, allkeys-lru, sem RDB/AOF\n'

printf 'Auditoria de endurecimento concluída com sucesso.\n'
