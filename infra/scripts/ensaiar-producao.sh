#!/bin/sh
# Bateria completa local contra a stack de produção (Caddy em contêiner):
# endurecimento, 5x Cenário 05 com RAM antes/pico/depois, fila concorrente de 3
# jobs, abuso (413/400/401/429/CORS/XFF/metricas) e Zero-PII/Zero-Disco.
# Requer stack recém-subida e rede de borda com IPs estáticos livres (.101+).
set -eu
SCRIPT_DIR=$(cd -- "$(dirname "$0")" && pwd)
# shellcheck source=comum.sh
. "$SCRIPT_DIR/comum.sh"

carregar_ambiente
MODO_PROXY=${MODO_PROXY:-caddy}
[ "$MODO_PROXY" = "caddy" ] || falhar "Esta bateria completa roda no modo caddy em contêiner."
IMAGEM_NODE=${IMAGEM_NODE:-node:24-bookworm-slim}
TMP=$(mktemp -d "${TMPDIR:-/tmp}/geratable-ensaio-XXXXXX")
REDE_BORDA_SUBREDE=${REDE_BORDA_SUBREDE:-172.29.0.0/24}
case "$REDE_BORDA_SUBREDE" in
  *.*.*.0/24) BASE_IP=${REDE_BORDA_SUBREDE%.0/24} ;;
  *) falhar "REDE_BORDA_SUBREDE deve ser uma sub-rede /24 para o ensaio (recebido: $REDE_BORDA_SUBREDE)." ;;
esac

limpar() {
  rm -rf "$TMP"
}
trap limpar EXIT INT TERM

docker_args_cliente() {
  printf '%s\n' \
    --rm --user "$(id -u):$(id -g)" \
    -v "$REPO:/repo:ro" -v "$TMP:/saida" -w /repo \
    -e HOME=/tmp -e NODE_NO_WARNINGS=1 -e NODE_TLS_REJECT_UNAUTHORIZED=0 \
    -e BASE_URL=https://caddy -e E2E_REPO=/repo
}

cliente_borda() {
  ip=$1
  shift
  # shellcheck disable=SC2046
  docker run --network "$REDE_BORDA" --ip "$ip" $(docker_args_cliente) "$IMAGEM_NODE" "$@"
}

parse_mb() {
  printf '%s' "$1" | awk '{
    v = $1; unidade = v;
    gsub(/[0-9.]/, "", unidade);
    gsub(/[A-Za-z]/, "", v);
    if (v == "") v = 0;
    if (unidade == "GiB") v = v * 1024;
    else if (unidade == "KiB") v = v / 1024;
    else if (unidade == "B") v = v / 1024 / 1024;
    printf "%.1f", v;
  }'
}

amostrar_ram() {
  destino=$1
  docker stats --no-stream --no-trunc --format '{{.Name}}|{{.MemUsage}}' 2>/dev/null | while IFS='|' read -r nome uso; do
    servico=$(grep -F "$nome|" "$TMP/mapa_nomes" 2>/dev/null | head -n 1 | cut -d'|' -f 2 || true)
    [ -n "$servico" ] || continue
    mb=$(parse_mb "$uso")
    printf '%s %s\n' "$servico" "$mb" >> "$destino"
  done
}

medir_ram_rotulo() {
  rotulo=$1
  amostrar_ram "$TMP/ram_${rotulo}.tsv"
  : > "$TMP/ram_${rotulo}.ordenado"
  for servico in $SERVICOS; do
    valor=$(awk -v s="$servico" '$1==s {v=$2} END {printf "%.1f", v+0}' "$TMP/ram_${rotulo}.tsv")
    printf 'RAM_%s %s %s MB\n' "$rotulo" "$servico" "$valor"
    printf '%s %s\n' "$servico" "$valor" >> "$TMP/ram_${rotulo}.ordenado"
  done
}

ram_do_rotulo() {
  valor=$(awk -v s="$2" '$1==s {v=$2} END {printf "%.1f", v+0}' "$TMP/ram_$1.ordenado")
  printf '%s' "$valor"
}

pico_amostras() {
  arquivo=$1
  servico=$2
  awk -v s="$servico" '$1==s && $2+0 > m {m=$2+0} END {printf "%.1f", m}' "$arquivo"
}

contar_motorcli() {
  docker top "$TRABALHADOR_ID" 2>/dev/null | grep -c 'MotorCli.dll' || true
}

echo "=== Etapa 1: auditoria de endurecimento ==="
sh "$SCRIPT_DIR/auditar-endurecimento.sh"

SERVICOS="redis api trabalhador caddy"
: > "$TMP/mapa_nomes"
for servico in $SERVICOS; do
  id=$(container_do_servico "$servico")
  nome=$(docker inspect --format '{{.Name}}' "$id" | sed 's#^/##')
  printf '%s|%s\n' "$nome" "$servico" >> "$TMP/mapa_nomes"
  case "$servico" in
    redis) REDIS_ID=$id ;;
    api) API_ID=$id ;;
    trabalhador) TRABALHADOR_ID=$id ;;
    caddy) CADDY_ID=$id ;;
  esac
done
[ -n "$API_ID" ] || falhar "Contêiner da API não localizado."
REDE_BORDA=$(docker inspect --format '{{range $nome, $_ := .NetworkSettings.Networks}}{{println $nome}}{{end}}' "$CADDY_ID" | grep '_borda$' | head -n 1)
exigir_nao_vazio "$REDE_BORDA" "Rede de borda não encontrada."

echo "=== Etapa 2: RAM em repouso ==="
medir_ram_rotulo base

echo "=== Etapa 3: 5 execuções do Cenário 05 via proxy ==="
indice=1
while [ "$indice" -le 5 ]; do
  ip="${BASE_IP}.$((100 + indice))"
  amostras="$TMP/amostras_stress_${indice}.tsv"
  : > "$amostras"
  cliente_borda "$ip" node /repo/infra/scripts/otimizar-via-proxy.cjs \
    --arquivo /repo/benchmarks/cenarios/05_escola_grande_estresse_vps.grade.json \
    --cenario cenario_05_estresse --exigir-concluido \
    > "$TMP/stress_${indice}.json" 2> "$TMP/stress_${indice}.err" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    amostrar_ram "$amostras"
    sleep 2
  done
  wait "$pid"
  grep -q '"terminal":"concluido"' "$TMP/stress_${indice}.json" || falhar "Cenário 05 execução ${indice} não concluiu: $(cat "$TMP/stress_${indice}.err")"
  sleep 3
  amostrar_ram "$amostras"
  pico_trabalhador=$(pico_amostras "$amostras" trabalhador)
  pico_api=$(pico_amostras "$amostras" api)
  pico_redis=$(pico_amostras "$amostras" redis)
  pico_caddy=$(pico_amostras "$amostras" caddy)
  printf 'RAM_PICO stress_%s trabalhador %s MB api %s MB redis %s MB caddy %s MB\n' \
    "$indice" "$pico_trabalhador" "$pico_api" "$pico_redis" "$pico_caddy"
  printf 'STRESS_%s %s\n' "$indice" "$(cat "$TMP/stress_${indice}.json")"
  awk -v pico="$pico_trabalhador" 'BEGIN { exit !(pico > 0 && pico < 3072) }' || falhar "Pico do trabalhador fora da meta (<3072 MB): $pico_trabalhador"
  awk -v pico="$pico_api" 'BEGIN { exit !(pico > 0 && pico < 150) }' || falhar "Pico da API acima de 150 MB: $pico_api"
  medir_ram_rotulo "depois_${indice}"
  for servico in $SERVICOS; do
    antes=$(ram_do_rotulo base "$servico")
    depois=$(ram_do_rotulo "depois_${indice}" "$servico")
    if [ "$servico" = "trabalhador" ]; then
      awk -v a="$antes" -v d="$depois" 'BEGIN { exit !(d <= a + 48) }' || falhar "RAM do trabalhador não retornou após execução ${indice}: base=$antes depois=$depois"
    fi
  done
  processos=$(contar_motorcli)
  exigir_igual "MotorCli residual após execução ${indice}" "$processos" "0"
  printf 'OK execução %s concluída e sem MotorCli residual\n' "$indice"
  indice=$((indice + 1))
done

echo "=== Etapa 4: fila concorrente de 3 jobs ==="
amostras_fila="$TMP/amostras_fila.tsv"
: > "$amostras_fila"
indice_fila=1
while [ "$indice_fila" -le 3 ]; do
  ip="${BASE_IP}.$((110 + indice_fila))"
  cliente_borda "$ip" node /repo/infra/scripts/otimizar-via-proxy.cjs \
    --arquivo /repo/benchmarks/cenarios/02_escola_media_multiturno.grade.json \
    --cenario cenario_02_multiturno --limite 8 --exigir-concluido \
    > "$TMP/fila_${indice_fila}.json" 2> "$TMP/fila_${indice_fila}.err" &
  printf '%s %s\n' "$indice_fila" "$!" >> "$TMP/pids_fila"
  indice_fila=$((indice_fila + 1))
done
max_motorcli=0
while :; do
  ativos=0
  while read -r _ pid; do
    if kill -0 "$pid" 2>/dev/null; then ativos=$((ativos + 1)); fi
  done < "$TMP/pids_fila"
  [ "$ativos" -gt 0 ] || break
  atual=$(contar_motorcli)
  if [ "$atual" -gt "$max_motorcli" ]; then max_motorcli=$atual; fi
  amostrar_ram "$amostras_fila"
  sleep 0.4
done
while read -r numero pid; do
  if ! wait "$pid"; then
    falhar "Job concorrente ${numero} falhou: $(cat "$TMP/fila_${numero}.err")"
  fi
  grep -q '"terminal":"concluido"' "$TMP/fila_${numero}.json" || falhar "Job concorrente ${numero} não concluiu."
  printf 'FILA_%s %s\n' "$numero" "$(cat "$TMP/fila_${numero}.json")"
done < "$TMP/pids_fila"
exigir_igual "Máximo de MotorCli simultâneos na fila" "$max_motorcli" "1"
pico_fila=$(pico_amostras "$amostras_fila" trabalhador)
printf 'FILA_MAX_MOTORCLI=%s FILA_PICO_TRABALHADOR=%s MB\n' "$max_motorcli" "$pico_fila"
sleep 2
processos=$(contar_motorcli)
exigir_igual "MotorCli residual após fila" "$processos" "0"

echo "=== Etapa 5: bateria de abuso pelo proxy ==="
cliente_borda "${BASE_IP}.121" node /repo/infra/scripts/ensaiar-abuso.cjs validacoes
cliente_borda "${BASE_IP}.122" node /repo/infra/scripts/ensaiar-abuso.cjs limite

echo "=== Etapa 6: auditoria Zero-PII e Zero-Disco ==="
SENTINELA="SENTINELA_ENSAIO_$(date +%s)_$$"
cliente_borda "${BASE_IP}.131" node /repo/infra/scripts/otimizar-via-proxy.cjs \
  --arquivo /repo/benchmarks/cenarios/08_catalogo_completo_regras.grade.json \
  --cenario cenario_08_catalogo --limite 6 \
  --sentinela "$SENTINELA" --arquivo-token /saida/token_sentinela --exigir-concluido \
  > "$TMP/sentinela.json" 2> "$TMP/sentinela.err"
grep -q '"terminal":"concluido"' "$TMP/sentinela.json" || falhar "Otimização com sentinela não concluiu: $(cat "$TMP/sentinela.err")"
printf 'SENTINELA_RESULTADO %s\n' "$(cat "$TMP/sentinela.json")"
compose logs --no-color > "$TMP/logs.txt" 2>&1 || true
if grep -Fq "$SENTINELA" "$TMP/logs.txt"; then
  falhar "Nome sentinela apareceu nos logs!"
fi
TOKEN_SENTINELA=$(cat "$TMP/token_sentinela")
if grep -Fq "$TOKEN_SENTINELA" "$TMP/logs.txt"; then
  falhar "Token efêmero apareceu nos logs!"
fi
if grep -Eq '([0-9]{1,3}\.){3}[0-9]{1,3}' "$TMP/logs.txt"; then
  grep -En '([0-9]{1,3}\.){3}[0-9]{1,3}' "$TMP/logs.txt" | head -n 5 >&2 || true
  falhar "Endereço IP em texto claro encontrado nos logs!"
fi
echo "OK logs sem sentinelas, sem token efêmero e sem IP em texto claro"

arquivos_redis=$(docker exec "$REDIS_ID" sh -c 'for d in /data /tmp /var/lib/redis; do if [ -d "$d" ]; then find "$d" -type f \( -name "*.rdb" -o -name "*.aof" \); fi; done')
exigir_igual "Redis arquivos .rdb/.aof" "$arquivos_redis" ""
dados_redis=$(docker exec "$REDIS_ID" sh -c 'find /data -mindepth 1 2>/dev/null | wc -l' | tr -d ' ')
exigir_igual "Redis arquivos em /data" "$dados_redis" "0"
for servico in api trabalhador redis; do
  id=$(container_do_servico "$servico")
  montagens=$(campo_inspect '{{len .Mounts}}' "$id")
  exigir_igual "$servico volumes/montagens" "$montagens" "0"
done
echo "OK Zero-Disco: sem RDB/AOF, /data vazio e sem volumes em api/trabalhador/redis"

echo "=== Bateria completa concluída com sucesso ==="
