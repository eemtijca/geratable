#!/bin/sh
# Executa a bateria E2E real em contêineres descartáveis: Redis 7 em RAM, ApiWeb,
# TrabalhadorOtimizacao, MotorCli, build estático com proxy same-origin e Playwright.
set -eu

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$SCRIPT_DIR/../.." && pwd)
SUFIXO="$$-$(date +%s)"
REDE="geratable-e2e-rede-$SUFIXO"
REDIS="geratable-e2e-redis-$SUFIXO"
API="geratable-e2e-api-$SUFIXO"
WORKER="geratable-e2e-worker-$SUFIXO"
NAVEGADOR="geratable-e2e-navegador-$SUFIXO"
WEB="geratable-e2e-web-$SUFIXO"
SENHA="senha_e2e_geratable_nao_real"
PORTA_WEB=${E2E_PORTA_WEB:-$((20000 + ($$ % 20000)))}
PUB=$(mktemp -d "${TMPDIR:-/tmp}/geratable-e2e-pub-XXXXXX")
ARTEFATOS=$(mktemp -d "${TMPDIR:-/tmp}/geratable-e2e-artefatos-XXXXXX")
IMAGEM_PLAYWRIGHT=${E2E_IMAGEM_PLAYWRIGHT:-mcr.microsoft.com/playwright:v1.66.1-noble}
VERSAO_PLAYWRIGHT=${E2E_VERSAO_PLAYWRIGHT:-1.66.1}

if [ ! -f "$REPO/web/out/index.html" ]; then
  printf 'ERRO: web/out/index.html ausente. Gere o build estático antes do E2E.\n' >&2
  exit 1
fi

if grep -RIlE 'https?://(localhost|127\.0\.0\.1|api:|web:)|fonts\.googleapis|fonts\.gstatic' "$REPO/web/out" >/dev/null 2>&1; then
  printf 'ERRO: build estático contém URL de teste ou externa embutida.\n' >&2
  exit 1
fi

limpar() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "--- logs da API ---" >&2
    docker logs "$API" 2>&1 | tail -n 60 >&2 || true
    echo "--- logs do worker ---" >&2
    docker logs "$WORKER" 2>&1 | tail -n 60 >&2 || true
    echo "--- logs do servidor web ---" >&2
    docker logs "$WEB" 2>&1 | tail -n 40 >&2 || true
    echo "Artefatos E2E preservados em: $ARTEFATOS" >&2
  else
    rm -rf "$ARTEFATOS"
  fi
  docker rm -f "$NAVEGADOR" "$WEB" "$API" "$WORKER" "$REDIS" >/dev/null 2>&1 || true
  docker network rm "$REDE" >/dev/null 2>&1 || true
  rm -rf "$PUB"
  exit "$status"
}
trap limpar EXIT INT TERM

docker network create "$REDE" >/dev/null

echo "Publicando ApiWeb, TrabalhadorOtimizacao e MotorCli em contêiner .NET 10..."
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$REPO/api:/src" -v "$PUB:/pub" \
  -e HOME=/tmp -e DOTNET_CLI_HOME=/tmp -e NUGET_PACKAGES=/tmp/nuget -e DOTNET_NOLOGO=1 \
  mcr.microsoft.com/dotnet/sdk:10.0 sh -c '
    set -eu
    dotnet publish /src/src/ApiWeb/ApiWeb.csproj -c Release -o /pub/api --nologo -v quiet
    dotnet publish /src/src/TrabalhadorOtimizacao/TrabalhadorOtimizacao.csproj -c Release -o /pub/worker --nologo -v quiet
    dotnet publish /src/src/MotorCli/MotorCli.csproj -c Release -o /pub/motor --nologo -v quiet
  '

echo "Iniciando Redis 7 em memória, API, worker e servidor estático com proxy..."
docker run -d --name "$REDIS" --network "$REDE" --network-alias redis \
  redis:7.4-bookworm redis-server --save "" --appendonly no \
  --requirepass "$SENHA" --maxmemory 200mb --maxmemory-policy allkeys-lru >/dev/null
for _ in $(seq 1 30); do
  if docker exec "$REDIS" redis-cli -a "$SENHA" --no-auth-warning ping 2>/dev/null | grep -q PONG; then
    break
  fi
  sleep 0.5
done

docker run -d --name "$API" --network "$REDE" --network-alias api \
  -v "$PUB:/pub:ro" \
  -e ASPNETCORE_URLS=http://+:8080 \
  -e GERATABLE_Redis__Host=redis \
  -e GERATABLE_Redis__Porta=6379 \
  -e GERATABLE_Redis__Senha="$SENHA" \
  -e GERATABLE_Redis__PrefixoChaves=e2e \
  -e GERATABLE_RateLimit__CriacaoPermitLimit=100 \
  -e GERATABLE_RateLimit__CriacaoJanelaSegundos=600 \
  -e GERATABLE_RateLimit__CriacaoRetryAfterSegundos=5 \
  -e GERATABLE_RateLimit__SsePorIp=30 \
  -e GERATABLE_RateLimit__SseGlobais=100 \
  -e GERATABLE_RateLimit__SseRetryAfterSegundos=1 \
  -e GERATABLE_Sse__HeartbeatSegundos=5 \
  -e GERATABLE_Sse__RetryMs=500 \
  mcr.microsoft.com/dotnet/aspnet:10.0 dotnet /pub/api/ApiWeb.dll >/dev/null

docker create --name "$WORKER" --network "$REDE" --network-alias worker \
  -v "$PUB:/pub:ro" \
  -e GERATABLE_Redis__Host=redis \
  -e GERATABLE_Redis__Porta=6379 \
  -e GERATABLE_Redis__Senha="$SENHA" \
  -e GERATABLE_Redis__PrefixoChaves=e2e \
  -e GERATABLE_Motor__Executavel=dotnet \
  -e GERATABLE_Motor__CaminhoDll=/pub/motor/MotorCli.dll \
  -e GERATABLE_Motor__Threads=4 \
  -e GERATABLE_Motor__IntervaloPollingMs=50 \
  mcr.microsoft.com/dotnet/aspnet:10.0 dotnet /pub/worker/TrabalhadorOtimizacao.dll >/dev/null

docker run -d --name "$WEB" --network "$REDE" --network-alias web \
  -p "127.0.0.1:$PORTA_WEB:4173" \
  -v "$REPO:/repo:ro" -w /repo \
  -e WEB_OUT=/repo/web/out \
  -e API_UPSTREAM=http://api:8080 \
  -e PORTA_E2E=4173 \
  node:24-bookworm-slim node /repo/web/e2e/servidor-proxy.mjs >/dev/null

echo "Aguardando API e servidor web ficarem saudáveis..."
docker run --rm --network "$REDE" node:24-bookworm-slim node -e '
  (async () => {
    for (let i = 0; i < 90; i++) {
      try {
        const a = await fetch("http://api:8080/saude");
        if (a.ok) process.exit(0);
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    console.error("API não ficou pronta a tempo");
    process.exit(1);
  })();
'
docker run --rm --network host -e PORTA_WEB="$PORTA_WEB" node:24-bookworm-slim node -e '
  (async () => {
    for (let i = 0; i < 90; i++) {
      try {
        const w = await fetch(`http://localhost:${process.env.PORTA_WEB}/`);
        if (w.ok) process.exit(0);
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    console.error("Servidor web não ficou pronto a tempo");
    process.exit(1);
  })();
'

echo "Executando Playwright em 1280×800, 360×800 e aparelhos de toque emulados..."
docker run -d --init --name "$NAVEGADOR" --network host \
  -v "$REPO:/repo:ro" -v "$ARTEFATOS:/artefatos" \
  -e E2E_BASE_URL="http://localhost:$PORTA_WEB" \
  -e E2E_REPO=/repo \
  -e ARTEFATOS_E2E=/artefatos \
  -e E2E_FILTRO="${E2E_FILTRO:-}" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -e NODE_PATH=/tmp/pw/node_modules \
  "$IMAGEM_PLAYWRIGHT" tail -f /dev/null >/dev/null
docker exec "$NAVEGADOR" sh -c "
    set -eu
    mkdir -p /tmp/pw
    cd /tmp/pw
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install --no-save --no-audit --no-fund @playwright/test@$VERSAO_PLAYWRIGHT pdf-lib@1.17.1 exceljs@4.4.0 >/dev/null
  "

# Com a API e o Redis reais, mantenha o pedido na fila até o navegador cancelá-lo.
case fluxo22-fila-guiado in
  *"${E2E_FILTRO:-}"*)
    docker exec -e E2E_SEM_TRABALHADOR=1 -e E2E_FILTRO=fluxo22-fila-guiado \
      -e ARTEFATOS_E2E=/artefatos/fila "$NAVEGADOR" node /repo/web/e2e/fluxos-e2e.cjs
    ;;
esac
docker start "$WORKER" >/dev/null
docker exec "$NAVEGADOR" node /repo/web/e2e/fluxos-e2e.cjs
