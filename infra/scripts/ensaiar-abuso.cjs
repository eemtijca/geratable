// Bateria de abuso contra o proxy Caddy + ApiWeb. Cada bloco roda em um contêiner
// cliente efêmero (IP distinto) na rede de borda; o bloco "limite" exercita o
// rate limit de 3 criações/10 min e o bloqueio de 1 job por IP.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { projetarRequisicao, carregarProjeto } = require("./projetar-requisicao.cjs");

const BASE = (process.env.BASE_URL || "https://caddy").replace(/\/+$/, "");
const REPO = process.env.E2E_REPO || "/repo";
const ORIGEM_INVALIDA = process.env.ORIGEM_INVALIDA || "https://invasor.example";
const ORIGEM_PERMITIDA = process.env.ORIGEM_PERMITIDA || "";
const BLOCO = process.argv[2] || "validacoes";

function semStackTrace(texto) {
  assert.equal(/Traceback|StackTrace|Exception|\n\s+at\s+/i.test(texto), false, `Resposta vazou stack trace: ${texto.slice(0, 300)}`);
}

async function req(caminho, opcoes = {}) {
  const resposta = await fetch(`${BASE}${caminho}`, opcoes);
  const texto = await resposta.text();
  let json = null;
  try {
    json = JSON.parse(texto);
  } catch {
    json = null;
  }
  return { status: resposta.status, headers: resposta.headers, texto, json };
}

function cenario(numeroPrefixo, limite) {
  const nome = fs.readdirSync(`${REPO}/benchmarks/cenarios`).find((item) => item.startsWith(numeroPrefixo));
  assert.ok(nome, `Cenário ${numeroPrefixo} ausente`);
  const projeto = carregarProjeto(`${REPO}/benchmarks/cenarios/${nome}`);
  const idCenario = projeto.cenarios[0].id;
  const requisicao = projetarRequisicao(projeto, idCenario, { limite });
  return { projeto, idCenario, requisicao };
}

async function validarProtecoes() {
  const { requisicao } = cenario("01_", 20);

  // Payload > 2 MB: barrado no proxy com 413, sem stack trace.
  const grande = "a".repeat(2300 * 1024);
  const r413 = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: grande,
  });
  assert.equal(r413.status, 413, `Payload > 2 MB deveria retornar 413: ${r413.status}`);
  semStackTrace(r413.texto);
  console.log("OK 413 payload > 2 MB");

  // Profundidade JSON > 16.
  const profundo = `${'{"a":'.repeat(18)}1${"}".repeat(18)}`;
  const rProfundo = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: profundo,
  });
  assert.equal(rProfundo.status, 400, `Profundidade > 16 deveria retornar 400: ${rProfundo.status} ${rProfundo.texto}`);
  semStackTrace(rProfundo.texto);
  assert.equal(rProfundo.json?.codigo, "json_invalido");
  console.log("OK 400 profundidade JSON > 16");

  // Campo desconhecido.
  const comDesconhecido = structuredClone(requisicao);
  comDesconhecido.campoDesconhecido = true;
  const rDesconhecido = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(comDesconhecido),
  });
  assert.equal(rDesconhecido.status, 400, `Campo desconhecido deveria retornar 400: ${rDesconhecido.status}`);
  semStackTrace(rDesconhecido.texto);
  console.log("OK 400 campo desconhecido");

  // Teto semântico de 61 turmas.
  const com61 = structuredClone(requisicao);
  const baseTurma = com61.entidades.turmas[0];
  while (com61.entidades.turmas.length < 61) {
    const indice = com61.entidades.turmas.length + 1;
    com61.entidades.turmas.push({
      ...structuredClone(baseTurma),
      id: `turma_excedente_${indice}`,
      nome: `Turma Excedente ${indice}`,
    });
  }
  const r61 = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(com61),
  });
  assert.equal(r61.status, 400, `61 turmas deveria retornar 400: ${r61.status} ${r61.texto}`);
  semStackTrace(r61.texto);
  assert.equal(r61.json?.codigo, "limite_semantico_excedido");
  console.log("OK 400 teto semântico de 61 turmas");

  // CORS: origem externa não pode ser refletida.
  const preflight = await req("/api/otimizacoes", {
    method: "OPTIONS",
    headers: {
      Origin: ORIGEM_INVALIDA,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-token-otimizacao",
    },
  });
  assert.equal(preflight.headers.get("access-control-allow-origin"), null, "CORS refletiu origem invasora");
  const getInvasor = await req("/saude", { headers: { Origin: ORIGEM_INVALIDA } });
  assert.equal(getInvasor.headers.get("access-control-allow-origin"), null, "CORS refletiu origem invasora em GET");
  if (ORIGEM_PERMITIDA) {
    const getPermitido = await req("/saude", { headers: { Origin: ORIGEM_PERMITIDA } });
    assert.equal(getPermitido.headers.get("access-control-allow-origin"), ORIGEM_PERMITIDA, "CORS não liberou origem oficial");
  }
  console.log("OK CORS restrito à origem oficial");

  // Bloqueio externo de métricas.
  const metricas = await req("/metricas");
  assert.ok([403, 404].includes(metricas.status), `/metricas externo deveria ser 403/404: ${metricas.status}`);
  console.log(`OK /metricas bloqueado externamente (${metricas.status})`);
}

async function validarLimites() {
  const { requisicao } = cenario("02_", 20);
  const corpo = JSON.stringify(requisicao);
  const xff = (indice) => `203.0.113.${100 + indice}`;

  // 1ª criação: aceita.
  const primeira = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": xff(1) },
    body: corpo,
  });
  assert.equal(primeira.status, 202, `1ª criação deveria ser 202: ${primeira.status} ${primeira.texto}`);
  semStackTrace(primeira.texto);
  const { idOtimizacao, tokenAcesso } = primeira.json;
  assert.ok(idOtimizacao && tokenAcesso);
  console.log("OK 1ª criação aceita (202)");

  // 2º job do mesmo IP (mesmo com XFF forjado diferente): 429 com Retry-After.
  const segundo = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": xff(2) },
    body: corpo,
  });
  assert.equal(segundo.status, 429, `2º job do mesmo IP deveria ser 429: ${segundo.status} ${segundo.texto}`);
  assert.ok(segundo.headers.get("retry-after"), "429 sem Retry-After no bloqueio por IP");
  semStackTrace(segundo.texto);
  assert.equal(segundo.json?.codigo, "job_ativo_ou_na_fila");
  console.log("OK 429 1 job ativo por IP mesmo com X-Forwarded-For forjado");

  // Token ausente/inválido e token em query string.
  const eventosUrl = `/api/otimizacoes/${idOtimizacao}/eventos`;
  const snapshotUrl = `/api/otimizacoes/${idOtimizacao}`;
  const semToken = await req(snapshotUrl);
  assert.equal(semToken.status, 401);
  const tokenInvalido = await req(snapshotUrl, { headers: { "X-Token-Otimizacao": "token-invalido" } });
  assert.equal(tokenInvalido.status, 401);
  const tokenQuery = await req(`${snapshotUrl}?token=${encodeURIComponent(tokenAcesso)}`);
  assert.equal(tokenQuery.status, 400);
  assert.equal(tokenQuery.json?.codigo, "token_em_query_proibido");
  const eventosSemToken = await req(eventosUrl);
  assert.equal(eventosSemToken.status, 401);
  const eventosQuery = await req(`${eventosUrl}?token=${encodeURIComponent(tokenAcesso)}`);
  assert.equal(eventosQuery.status, 400);
  const snapshotValido = await req(snapshotUrl, { headers: { "X-Token-Otimizacao": tokenAcesso } });
  assert.equal(snapshotValido.status, 200);
  console.log("OK 401/400 token ausente, inválido e em query; snapshot válido 200");

  // SSE válido com token em cabeçalho.
  const controle = new AbortController();
  const respostaSse = await fetch(`${BASE}${eventosUrl}`, {
    headers: { Accept: "text/event-stream", "X-Token-Otimizacao": tokenAcesso },
    signal: controle.signal,
  });
  assert.equal(respostaSse.status, 200);
  assert.match(respostaSse.headers.get("content-type") || "", /text\/event-stream/);
  assert.equal(respostaSse.headers.get("x-accel-buffering"), "no");
  const leitor = respostaSse.body.getReader();
  const pedaco = await Promise.race([
    leitor.read(),
    new Promise((_, reject) => setTimeout(() => reject(new Error("SSE sem primeiro chunk")), 15000)),
  ]);
  assert.ok(pedaco.value && pedaco.value.byteLength > 0);
  controle.abort();
  try {
    await leitor.cancel();
  } catch {}
  console.log("OK SSE autenticado por cabeçalho com X-Accel-Buffering: no");

  // Parada graciosa: token ausente 401, válido 202.
  const pararUrl = `/api/otimizacoes/${idOtimizacao}/parar`;
  const pararSemToken = await req(pararUrl, { method: "POST" });
  assert.equal(pararSemToken.status, 401);
  const parar = await req(pararUrl, { method: "POST", headers: { "X-Token-Otimizacao": tokenAcesso } });
  assert.ok([200, 202].includes(parar.status), `Parada deveria retornar 202: ${parar.status}`);
  console.log("OK parada autenticada (202) e sem token rejeitada (401)");

  // 3ª criação permitida (inválida, 400) e 4ª já bloqueada pelo rate limit do IP,
  // apesar de novo X-Forwarded-For forjado.
  const terceira = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": xff(3) },
    body: "{}",
  });
  assert.equal(terceira.status, 400, `3ª criação deveria ser 400: ${terceira.status}`);
  const quarta = await req("/api/otimizacoes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": xff(4) },
    body: "{}",
  });
  assert.equal(quarta.status, 429, `4ª criação deveria ser 429: ${quarta.status} ${quarta.texto}`);
  assert.ok(quarta.headers.get("retry-after"), "429 de rate limit sem Retry-After");
  semStackTrace(quarta.texto);
  assert.equal(quarta.json?.codigo, "limite_taxa_excedido");
  console.log("OK rate limit 3/10min por IP com Retry-After e X-Forwarded-For forjado ignorado");

  // Aguarda a parada liberar o worker para não deixar job ativo.
  for (let i = 0; i < 60; i += 1) {
    const snap = await req(snapshotUrl, { headers: { "X-Token-Otimizacao": tokenAcesso } });
    if (snap.status !== 200) break;
    if (["cancelada", "concluida", "erro", "tempo_esgotado"].includes(snap.json?.situacao)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function principal() {
  if (BLOCO === "validacoes") await validarProtecoes();
  else if (BLOCO === "limite") await validarLimites();
  else throw new Error(`Bloco desconhecido: ${BLOCO}`);
  console.log(`Bloco de abuso "${BLOCO}" concluído.`);
}

principal().catch((erro) => {
  console.error(erro.stack || erro.message);
  process.exit(1);
});
