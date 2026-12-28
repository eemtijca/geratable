// Gera o Service Worker determinístico do build estático (precache versionado por hash).
// Uso: node scripts/gerar-sw.mjs [diretório-out] (padrão: out)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const PREFIXO_CACHE = "geratable-";

/** Converte o caminho de um arquivo estático em URL pública, mapeando index.html para a rota. */
export function arquivoParaUrl(relativo) {
  const normalizado = relativo.split(path.sep).join("/");
  if (normalizado === "index.html") return "/";
  if (normalizado.endsWith("/index.html")) return `/${normalizado.slice(0, -"index.html".length)}`;
  return `/${normalizado}`;
}

function listarArquivos(diretorio, prefixo = "") {
  const saida = [];
  for (const entrada of fs.readdirSync(diretorio, { withFileTypes: true })) {
    const relativo = prefixo ? `${prefixo}/${entrada.name}` : entrada.name;
    const completo = path.join(diretorio, entrada.name);
    if (entrada.isDirectory()) saida.push(...listarArquivos(completo, relativo));
    else if (entrada.isFile()) saida.push(relativo);
  }
  return saida.sort((a, b) => a.localeCompare(b, "en"));
}

export function coletarPrecache(diretorioOut) {
  const arquivos = listarArquivos(diretorioOut).filter(
    (relativo) => relativo !== "sw.js" && !relativo.endsWith(".map") && !relativo.startsWith("."),
  );
  const entradas = [];
  for (const relativo of arquivos) {
    const url = arquivoParaUrl(relativo);
    if (url === "/sw.js" || url === "/api" || url.startsWith("/api/")) continue;
    if (url === "/saude" || url.startsWith("/saude/") || url === "/metricas" || url.startsWith("/metricas/")) {
      continue;
    }
    entradas.push({ relativo, url, arquivo: path.join(diretorioOut, relativo) });
  }
  const vistos = new Set();
  return entradas.filter((entrada) => {
    if (vistos.has(entrada.url)) return false;
    vistos.add(entrada.url);
    return true;
  });
}

export function calcularHashBuild(entradas) {
  const hash = crypto.createHash("sha256");
  for (const entrada of [...entradas].sort((a, b) => a.url.localeCompare(b.url, "en"))) {
    hash.update(entrada.relativo, "utf8");
    hash.update("\0");
    hash.update(fs.readFileSync(entrada.arquivo));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

export function gerarConteudoServiceWorker({ versao, precache }) {
  const nomeCache = `${PREFIXO_CACHE}${versao}`;
  const lista = JSON.stringify(precache, null, 2);
  return `// Service Worker do GeraTable — gerado no build. Não armazena rotas de API.
const PREFIXO_CACHE = ${JSON.stringify(PREFIXO_CACHE)};
const NOME_CACHE = ${JSON.stringify(nomeCache)};
const PRECACHE = ${lista};
const CONJUNTO_PRECACHE = new Set(PRECACHE);
const ORIGEM = self.location.origin;

function ehRedeSomente(requisicao, url) {
  if (requisicao.method !== "GET") return true;
  if (url.origin !== ORIGEM) return true;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return true;
  if (url.pathname === "/saude" || url.pathname.startsWith("/saude/")) return true;
  if (url.pathname === "/metricas" || url.pathname.startsWith("/metricas/")) return true;
  if (url.pathname === "/sw.js") return true;
  if (url.pathname.endsWith("/eventos")) return true;
  const aceita = requisicao.headers.get("accept") || "";
  if (aceita.includes("text/event-stream")) return true;
  return false;
}

function caminhoPrecache(url) {
  if (CONJUNTO_PRECACHE.has(url.pathname)) return url.pathname;
  if (!url.pathname.endsWith("/") && CONJUNTO_PRECACHE.has(url.pathname + "/")) {
    return url.pathname + "/";
  }
  return null;
}

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches.open(NOME_CACHE).then((cache) => cache.addAll(PRECACHE)),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      const chaves = await caches.keys();
      await Promise.all(
        chaves
          .filter((chave) => chave.startsWith(PREFIXO_CACHE) && chave !== NOME_CACHE)
          .map((chave) => caches.delete(chave)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (evento) => {
  const dados = evento.data;
  if (dados && dados.tipo === "ATIVAR_ATUALIZACAO") {
    evento.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("fetch", (evento) => {
  const url = new URL(evento.request.url);
  // API, saúde, métricas, SSE e Requisições não-GET nunca passam pelo Cache Storage.
  if (ehRedeSomente(evento.request, url)) return;
  const caminho = caminhoPrecache(url);
  if (!caminho) return;
  evento.respondWith(
    (async () => {
      const cache = await caches.open(NOME_CACHE);
      const resposta = await cache.match(caminho);
      if (resposta) return resposta;
      return fetch(evento.request);
    })(),
  );
});
`;
}

export function gerarServiceWorkerEm(diretorioOut) {
  const entradas = coletarPrecache(diretorioOut);
  const versao = calcularHashBuild(entradas);
  const precache = entradas.map((entrada) => entrada.url);
  const conteudo = gerarConteudoServiceWorker({ versao, precache });
  const destino = path.join(diretorioOut, "sw.js");
  fs.writeFileSync(destino, conteudo, "utf8");
  return { versao, precache, destino, nomeCache: `${PREFIXO_CACHE}${versao}` };
}

const executadoDiretamente =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (executadoDiretamente) {
  const raizScript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const diretorioOut = path.resolve(process.cwd(), process.argv[2] ?? path.join(raizScript, "out"));
  if (!fs.existsSync(diretorioOut)) {
    console.error(`Diretório de build ausente: ${diretorioOut}`);
    process.exit(1);
  }
  const resultado = gerarServiceWorkerEm(diretorioOut);
  console.log(
    `Service Worker gerado: ${resultado.destino} · cache ${resultado.nomeCache} · ${resultado.precache.length} arquivos`,
  );
}
