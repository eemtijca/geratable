// Servidor estático do build web com proxy reverso /api/ para a ApiWeb na mesma origem.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const porta = Number(process.env.PORTA_E2E ?? process.env.PORT ?? 4173);
const diretorioEstatico = path.resolve(
  process.env.WEB_OUT ?? path.join(__dirname, "..", "out"),
);
const apiUpstream = new URL(process.env.API_UPSTREAM ?? "http://api:8080");

const MIMES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json; charset=utf-8",
};

function responderJson(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(texto),
    "Cache-Control": "no-store",
  });
  res.end(texto);
}

function encaminharApi(req, res) {
  const caminho = req.url ?? "/";
  const destino = new URL(caminho, apiUpstream);
  const cabecalhos = { ...req.headers, host: apiUpstream.host };
  const requisicao = http.request(
    {
      protocol: apiUpstream.protocol,
      hostname: apiUpstream.hostname,
      port: apiUpstream.port || 80,
      method: req.method,
      path: `${destino.pathname}${destino.search}`,
      headers: cabecalhos,
    },
    (resposta) => {
      const cabecalhosResposta = { ...resposta.headers };
      delete cabecalhosResposta.connection;
      delete cabecalhosResposta["keep-alive"];
      res.writeHead(resposta.statusCode ?? 502, cabecalhosResposta);
      res.flushHeaders?.();
      resposta.pipe(res);
    },
  );
  requisicao.on("error", (erro) => {
    if (!res.headersSent) {
      responderJson(res, 502, {
        codigo: "proxy_indisponivel",
        mensagem: `Falha ao encaminhar para a API: ${erro.message}`,
      });
    } else {
      res.destroy(erro);
    }
  });
  req.on("aborted", () => requisicao.destroy());
  res.on("close", () => {
    if (!res.writableEnded) requisicao.destroy();
  });
  req.pipe(requisicao);
}

function servirEstatico(req, res) {
  let caminhoUrl;
  try {
    caminhoUrl = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  } catch {
    responderJson(res, 400, { erro: "caminho_invalido" });
    return;
  }
  if (caminhoUrl.includes("\0")) {
    responderJson(res, 400, { erro: "caminho_invalido" });
    return;
  }
  let relativo = caminhoUrl.replace(/^\/+/, "");
  if (relativo === "" || relativo.endsWith("/")) {
    relativo = path.join(relativo, "index.html");
  }
  const absoluto = path.resolve(diretorioEstatico, relativo);
  const prefixo = path.resolve(diretorioEstatico) + path.sep;
  if (absoluto !== path.resolve(diretorioEstatico) && !absoluto.startsWith(prefixo)) {
    responderJson(res, 403, { erro: "acesso_negado" });
    return;
  }
  let arquivo = absoluto;
  if (!fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
    const alternativa = path.join(absoluto, "index.html");
    if (fs.existsSync(alternativa)) arquivo = alternativa;
  }
  if (!fs.existsSync(arquivo) || !fs.statSync(arquivo).isFile()) {
    responderJson(res, 404, { erro: "nao_encontrado", caminho: caminhoUrl });
    return;
  }
  const ext = path.extname(arquivo).toLowerCase();
  const nomeArquivo = path.basename(arquivo);
  const semCache =
    ext === ".html" ||
    nomeArquivo === "sw.js" ||
    nomeArquivo === "manifest.webmanifest";
  const cabecalhos = {
    "Content-Type": MIMES[ext] ?? "application/octet-stream",
    "Content-Length": fs.statSync(arquivo).size,
    "Cache-Control": semCache ? "no-store" : "public, max-age=0, must-revalidate",
    "X-Content-Type-Options": "nosniff",
  };
  res.writeHead(200, cabecalhos);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(arquivo).pipe(res);
}

const servidor = http.createServer((req, res) => {
  if ((req.url ?? "").startsWith("/api/")) {
    encaminharApi(req, res);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    responderJson(res, 405, { erro: "metodo_nao_permitido" });
    return;
  }
  servirEstatico(req, res);
});

servidor.listen(porta, "0.0.0.0", () => {
  console.log(
    `Servidor E2E em http://0.0.0.0:${porta} servindo ${diretorioEstatico} e /api/ -> ${apiUpstream.origin}`,
  );
});
