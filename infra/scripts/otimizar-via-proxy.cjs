// Executa uma otimização real através do proxy Caddy, consumindo SSE em tempo real.
// Uso: node otimizar-via-proxy.cjs --arquivo <grade.json> --cenario <id> [opções]
const fs = require("node:fs");
const { projetarRequisicao, carregarProjeto } = require("./projetar-requisicao.cjs");

function argumento(nome, padrao) {
  const indice = process.argv.indexOf(nome);
  return indice >= 0 && process.argv[indice + 1] !== undefined ? process.argv[indice + 1] : padrao;
}

const BASE = (argumento("--base", process.env.BASE_URL || "https://localhost:18443")).replace(/\/+$/, "");
const arquivo = argumento("--arquivo");
const idCenario = argumento("--cenario");
const limite = argumento("--limite", "");
const prefixoSentinela = argumento("--sentinela", "");
const pararAposMs = Number(argumento("--parar-apos-ms", "0"));
const saidaToken = argumento("--arquivo-token", "");
const timeoutSseMs = Number(argumento("--timeout-ms", "240000"));
const exigirConcluido = process.argv.includes("--exigir-concluido");

if (!arquivo || !idCenario) {
  console.error("Uso: otimizar-via-proxy.cjs --arquivo <grade.json> --cenario <id> [--limite N] [--sentinela P] [--parar-apos-ms N] [--arquivo-token caminho]");
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function principal() {
  const projeto = carregarProjeto(arquivo);
  const requisicao = projetarRequisicao(projeto, idCenario, { limite, prefixo: prefixoSentinela });
  const corpo = JSON.stringify(requisicao);
  const inicio = Date.now();
  const criacaoResp = await fetch(`${BASE}/api/otimizacoes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: corpo,
  });
  const criacaoTexto = await criacaoResp.text();
  if (criacaoResp.status !== 202) {
    throw new Error(`POST /api/otimizacoes retornou ${criacaoResp.status}: ${criacaoTexto.slice(0, 300)}`);
  }
  const criacao = JSON.parse(criacaoTexto);
  if (saidaToken) fs.writeFileSync(saidaToken, criacao.tokenAcesso, { mode: 0o600 });
  const urlEventos = `${BASE}${criacao.urls.eventos}`;
  const cabecalhos = {
    Accept: "text/event-stream",
    "X-Token-Otimizacao": criacao.tokenAcesso,
  };

  let paradaEnviada = false;
  const enviarParada = async () => {
    if (paradaEnviada) return;
    paradaEnviada = true;
    const resp = await fetch(`${BASE}${criacao.urls.parada}`, {
      method: "POST",
      headers: { "X-Token-Otimizacao": criacao.tokenAcesso },
    });
    if (![200, 202].includes(resp.status)) {
      throw new Error(`POST parar retornou ${resp.status}`);
    }
  };

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(new Error("timeout SSE")), timeoutSseMs);
  let timerParada = null;
  if (pararAposMs > 0) {
    timerParada = setTimeout(() => {
      enviarParada().catch((erro) => console.error(`Falha ao pedir parada: ${erro.message}`));
    }, pararAposMs);
  }
  try {
    const resposta = await fetch(urlEventos, { headers: cabecalhos, signal: controle.signal });
    if (resposta.status !== 200) {
      const texto = await resposta.text();
      throw new Error(`GET eventos retornou ${resposta.status}: ${texto.slice(0, 300)}`);
    }
    const contentType = resposta.headers.get("content-type") || "";
    const xAccel = resposta.headers.get("x-accel-buffering") || "";
    const cacheControl = resposta.headers.get("cache-control") || "";
    if (!contentType.includes("text/event-stream")) {
      throw new Error(`Content-Type SSE inesperado: ${contentType}`);
    }
    const leitor = resposta.body.getReader();
    const decodificador = new TextDecoder();
    let buffer = "";
    let primeiroEventoMs = null;
    let ultimoEventoMs = null;
    let totalEventos = 0;
    const eventos = [];
    let terminal = null;
    let ultimoDados = null;
    let encerrado = false;
    while (!encerrado) {
      const { value, done } = await leitor.read();
      if (done) break;
      buffer += decodificador.decode(value, { stream: true });
      let indice;
      while ((indice = buffer.indexOf("\n\n")) >= 0) {
        const bloco = buffer.slice(0, indice);
        buffer = buffer.slice(indice + 2);
        const linhas = bloco.split("\n");
        let nomeEvento = "message";
        const dados = [];
        for (const linha of linhas) {
          if (linha.startsWith("event:")) nomeEvento = linha.slice(6).trim();
          else if (linha.startsWith("data:")) dados.push(linha.slice(5).trimStart());
        }
        if (dados.length === 0) continue;
        const agora = Date.now() - inicio;
        if (primeiroEventoMs === null) primeiroEventoMs = agora;
        ultimoEventoMs = agora;
        totalEventos += 1;
        eventos.push({ nome: nomeEvento, ms: agora });
        try {
          ultimoDados = JSON.parse(dados.join("\n"));
        } catch {
          ultimoDados = null;
        }
        if (["concluido", "cancelado", "erro", "tempo_esgotado"].includes(nomeEvento)) {
          terminal = nomeEvento;
          encerrado = true;
          break;
        }
      }
    }
    if (!encerrado) {
      // O servidor pode fechar a resposta imediatamente após o evento terminal.
      terminal = terminal || null;
    }
    if (!terminal) throw new Error("Stream SSE encerrou sem evento terminal");
    if (exigirConcluido && terminal !== "concluido") {
      throw new Error(`Evento terminal inesperado: ${terminal}`);
    }
    const resultado = {
      base: BASE,
      idOtimizacao: criacao.idOtimizacao,
      terminal,
      primeiroEventoMs,
      ultimoEventoMs,
      totalMs: Date.now() - inicio,
      totalEventos,
      eventos: eventos.slice(0, 8),
      statusFinal: ultimoDados?.status ?? ultimoDados?.resultado?.status ?? null,
      tempoBuscaMs: ultimoDados?.tempoBuscaMs ?? ultimoDados?.resultado?.metricas?.tempoBuscaMs ?? null,
      picoMemoriaMb: ultimoDados?.picoMemoriaMb ?? ultimoDados?.resultado?.metricas?.picoMemoriaMb ?? null,
      cabecalhos: { contentType, xAccelBuffering: xAccel, cacheControl },
      sentinela: Boolean(prefixoSentinela),
    };
    console.log(JSON.stringify(resultado));
  } finally {
    clearTimeout(timer);
    if (timerParada) clearTimeout(timerParada);
    if (pararAposMs > 0) await sleep(50);
  }
}

principal().catch((erro) => {
  console.error(erro.stack || erro.message);
  process.exit(1);
});
