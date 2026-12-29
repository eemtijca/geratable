// E2E real sob o proxy Caddy de produção, com CSP estrita e captura de violações.
// Cobre home, cadastros, grade (edição/trava), SSE real do Cenário 01, parada
// graciosa do Cenário 02, exportação PDF com brasão + Excel e PWA offline (F5).
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { PDFDocument } = require("pdf-lib");
const ExcelJS = require("exceljs");

const BASE = (process.env.E2E_BASE_URL ?? "https://localhost:18443").replace(/\/+$/, "");
const REPO = process.env.E2E_REPO ?? "/repo";
const ARTEFATOS = process.env.ARTEFATOS_E2E ?? "/tmp/geratable-e2e-producao";
const DIR_CENARIOS = path.join(REPO, "benchmarks", "cenarios");

fs.mkdirSync(ARTEFATOS, { recursive: true });

function lerCenario(prefixo) {
  const nome = fs.readdirSync(DIR_CENARIOS).find((item) => item.startsWith(prefixo));
  assert.ok(nome, `Cenário ${prefixo} não encontrado`);
  return JSON.parse(fs.readFileSync(path.join(DIR_CENARIOS, nome), "utf8"));
}

async function esperarDownload(page, acao, timeout = 90000) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout }), acao()]);
  const caminho = await download.path();
  assert.ok(caminho, "Download sem arquivo local");
  return { nome: download.suggestedFilename(), buffer: fs.readFileSync(caminho), caminho };
}

async function principal() {
  const violacoesCsp = [];
  const errosConsole = [];
  const errosPagina = [];
  const requisicoes = [];
  const headersSse = [];

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--ignore-certificate-errors",
      "--host-resolver-rules=MAP caddy 127.0.0.1, MAP localhost 127.0.0.1",
    ],
  });
  const contexto = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "pt-BR",
    colorScheme: "light",
    ignoreHTTPSErrors: true,
    acceptDownloads: true,
  });
  const page = await contexto.newPage();
  page.setDefaultTimeout(60000);
  await page.exposeFunction("__reportarViolacaoCsp", (dados) => {
    violacoesCsp.push(dados);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (evento) => {
      const dados = {
        directive: evento.effectiveDirective,
        blockedURI: evento.blockedURI,
        sample: evento.sample,
        documento: location.href,
      };
      window.__reportarViolacaoCsp?.(dados);
    });
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") errosConsole.push(msg.text());
  });
  page.on("pageerror", (erro) => errosPagina.push(String(erro)));
  page.on("request", (req) => {
    const url = req.url();
    if (!/^https?:/i.test(url)) return;
    requisicoes.push({ url, metodo: req.method() });
    if (req.method() === "GET" && /\/api\/otimizacoes\/[^/]+\/eventos/.test(url)) {
      headersSse.push(req.headers());
    }
  });

  async function importar(projeto, nome) {
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    const input = page.locator('input[type="file"][aria-label="Selecionar arquivo .grade.json"]');
    await input.waitFor({ state: "attached", timeout: 20000 });
    await input.setInputFiles({
      name: nome,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(projeto), "utf8"),
    });
    await page.waitForURL(/\/projeto\/cadastros/, { timeout: 30000 });
  }

  async function abrirGrade() {
    await page.goto(`${BASE}/projeto/grade/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1", { state: "attached", timeout: 20000 });
  }

  async function esperarCards(timeout = 30000) {
    await page.locator('button[aria-label*="ações da aula"]:visible').first().waitFor({ state: "visible", timeout });
  }

  async function fecharPainelSeAberto() {
    const botao = page.getByRole("button", { name: "Fechar painel" }).first();
    for (let i = 0; i < 3; i += 1) {
      if (!(await botao.isVisible().catch(() => false))) return;
      await botao.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
  }

  async function estadoOtimizacao() {
    return page.locator("[data-estado-otimizacao]").first().getAttribute("data-estado-otimizacao");
  }

  async function esperarEstado(estados, timeout = 90000) {
    const lista = Array.isArray(estados) ? estados : [estados];
    await page.waitForFunction(
      (aceitos) => {
        const el = document.querySelector("[data-estado-otimizacao]");
        return el && aceitos.includes(el.getAttribute("data-estado-otimizacao"));
      },
      lista,
      { timeout },
    );
  }

  try {
    // 1. Home, CSP e cadastros.
    const respostaHome = await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    assert.equal(respostaHome.status(), 200);
    const csp = respostaHome.headers()["content-security-policy"] ?? "";
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'/);
    await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 15000 });

    // 2. Cenário 01 sem resultado: otimização SSE real e edição da grade.
    await importar(lerCenario("01_"), "escola-pequena-producao.grade.json");
    const respCadastros = await page.goto(`${BASE}/projeto/cadastros/`, { waitUntil: "domcontentloaded" });
    assert.equal(respCadastros.status(), 200);
    const respTurmas = await page.goto(`${BASE}/projeto/cadastros/turmas/`, { waitUntil: "domcontentloaded" });
    assert.equal(respTurmas.status(), 200);
    await page.waitForTimeout(400);
    // Lista suspensa aberta: a biblioteca de componentes não pode injetar <style> inline, que a CSP bloqueia.
    await page.getByRole("button", { name: "Criar turmas em lote", exact: true }).click();
    await page.getByRole("dialog").getByRole("combobox").first().click();
    await page.getByRole("listbox").waitFor({ timeout: 10000 });
    await page.keyboard.press("Escape");
    await page.getByRole("listbox").waitFor({ state: "hidden", timeout: 10000 });
    await abrirGrade();
    await page.getByRole("button", { name: "Otimizar agora", exact: true }).waitFor({ timeout: 20000 });
    const criacao01 = page.waitForResponse(
      (resp) =>
        new URL(resp.url()).pathname === "/api/otimizacoes" && resp.request().method() === "POST",
      { timeout: 20000 },
    );
    await page.getByRole("button", { name: "Otimizar agora", exact: true }).click();
    assert.equal((await criacao01).status(), 202);
    await esperarEstado(["concluida"], 90000);
    await esperarCards(30000);
    await fecharPainelSeAberto();
    assert.ok(headersSse.length >= 1, "SSE real deveria ter sido aberto");
    assert.ok(
      headersSse.some((h) => (h["x-token-otimizacao"] ?? "").length > 10),
      "Token SSE deve ir no cabeçalho",
    );

    // Edição manual: travar e destravar a primeira aula pelo painel.
    await page.locator('button[aria-label*="ações da aula"]:visible').first().click();
    await page.getByRole("button", { name: "Travar aula", exact: true }).click();
    await page.getByRole("button", { name: "Destravar aula", exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Destravar aula", exact: true }).click();
    await page.getByRole("button", { name: "Travar aula", exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Fechar painel" }).first().click();

    // 3. Cenário 02 com SSE real e parada graciosa.
    const cenario02 = lerCenario("02_");
    cenario02.cenarios[0].opcoesOtimizador.limiteTempoSegundos = 60;
    await importar(cenario02, "escola-media-parada.grade.json");
    await abrirGrade();
    await page.getByRole("button", { name: "Otimizar agora", exact: true }).waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Otimizar agora", exact: true }).click();
    await page.locator("[data-estado-otimizacao]").first().waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(
      () => Number(document.querySelector("[data-estado-otimizacao]")?.getAttribute("data-pontos") ?? "0") > 0,
      null,
      { timeout: 90000 },
    );
    const parada = page.waitForResponse(
      (resp) =>
        /\/api\/otimizacoes\/[^/]+\/parar$/.test(new URL(resp.url()).pathname) &&
        resp.request().method() === "POST",
      { timeout: 20000 },
    );
    await page.getByRole("button", { name: "Parar e Usar Melhor Grade", exact: true }).click();
    await parada;
    await esperarEstado(["cancelada", "concluida", "erro"], 90000);
    const estadoFinal = await estadoOtimizacao();
    assert.ok(["cancelada", "concluida"].includes(estadoFinal), `Estado final: ${estadoFinal}`);
    await fecharPainelSeAberto();
    await esperarCards(30000);

    // 4. Exportação local: PDF com brasão local e Excel.
    const linkExportar = page.locator('a[href^="/projeto/exportar"]:visible').first();
    await linkExportar.click();
    await page.getByRole("heading", { name: "Central de Exportação" }).waitFor({ timeout: 20000 });
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Pré-visualização da exportação"]')?.getAttribute("data-layout") === "mural_turmas",
      null,
      { timeout: 30000 },
    );
    const inputBrasao = page.locator('input[type="file"][accept*="image/png"]');
    await inputBrasao.setInputFiles(path.join(REPO, "web", "e2e", "fixtures", "brasao-teste.png"));
    await page.getByText(/Brasão .* salvo somente neste dispositivo/).waitFor({ timeout: 20000 });
    await page.locator('img[alt="Brasão da escola"]').first().waitFor({ state: "visible", timeout: 15000 });

    const pdf = await esperarDownload(page, () =>
      page.getByRole("button", { name: "Baixar PDF", exact: true }).click(),
    );
    assert.ok(pdf.nome.endsWith(".pdf"));
    assert.equal(pdf.buffer.subarray(0, 5).toString("latin1"), "%PDF-");
    const documento = await PDFDocument.load(pdf.buffer);
    assert.ok(documento.getPageCount() > 0, "PDF deve ter páginas");
    fs.writeFileSync(path.join(ARTEFATOS, pdf.nome), pdf.buffer);

    await page.getByRole("tab", { name: "Excel", exact: true }).click();
    const xlsx = await esperarDownload(page, () =>
      page.getByRole("button", { name: "Baixar Excel (.xlsx)", exact: true }).click(),
    );
    assert.ok(xlsx.nome.endsWith(".xlsx"));
    assert.equal(xlsx.buffer.subarray(0, 2).toString("latin1"), "PK");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx.buffer);
    const abas = workbook.worksheets.map((sheet) => sheet.name);
    assert.ok(abas.includes("Resumo e Lotação"));
    assert.ok(abas.includes("Base Plana (Dados)"));
    const base = workbook.getWorksheet("Base Plana (Dados)");
    assert.ok(base.rowCount > 2);
    assert.deepEqual(base.model.merges ?? [], []);
    fs.writeFileSync(path.join(ARTEFATOS, xlsx.nome), xlsx.buffer);

    // 5. Service Worker e F5 offline.
    await page.goto(`${BASE}/projeto/grade/`, { waitUntil: "domcontentloaded" });
    await esperarCards(30000);
    const sw = await page.evaluate(async () => {
      const registro = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
          setTimeout(resolve, 10000);
        });
      }
      const nomes = await caches.keys();
      const urls = [];
      for (const nome of nomes) {
        const cache = await caches.open(nome);
        for (const req of await cache.keys()) urls.push(new URL(req.url).pathname);
      }
      return { ativo: Boolean(registro.active), controlador: Boolean(navigator.serviceWorker.controller), nomes, urls };
    });
    assert.equal(sw.ativo, true, "Service Worker precisa estar ativo");
    assert.equal(sw.controlador, true, "Página precisa estar controlada pelo Service Worker");
    assert.ok(sw.urls.includes("/fontes/public-sans-regular.ttf"), "Fonte TTF deve estar no precache");
    assert.ok(sw.urls.some((url) => url.startsWith("/_next/static/chunks/")), "Chunks devem estar no precache");
    assert.equal(
      sw.urls.some((url) => url === "/api" || url.startsWith("/api/") || url === "/saude" || url === "/metricas"),
      false,
      "Service Worker não pode cachear API, saúde ou métricas",
    );
    await contexto.setOffline(true);
    await page.waitForFunction(() => navigator.onLine === false, null, { timeout: 10000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await esperarCards(30000);
    await page
      .locator('[role="status"]')
      .filter({ hasText: /Offline/ })
      .first()
      .waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(500);
  } finally {
    await browser.close();
  }

  assert.deepEqual(violacoesCsp, [], `Violações de CSP: ${JSON.stringify(violacoesCsp)}`);
  assert.deepEqual(errosPagina, [], `Erros de página: ${errosPagina.join("; ")}`);
  assert.deepEqual(errosConsole, [], `Erros de console: ${errosConsole.join("; ")}`);
  const origem = new URL(BASE).origin;
  for (const req of requisicoes) {
    const url = new URL(req.url);
    assert.equal(url.origin, origem, `Requisição externa inesperada: ${req.url}`);
    if (url.pathname.startsWith("/api/otimizacoes/")) {
      assert.equal(url.search, "", `Token/query inesperada na URL: ${req.url}`);
    }
  }
  console.log(
    JSON.stringify({
      ok: true,
      base: BASE,
      violacoesCsp: 0,
      errosConsole: 0,
      requisicoes: requisicoes.length,
      sse: headersSse.length,
    }),
  );
}

principal().catch((erro) => {
  console.error(erro.stack || erro.message);
  process.exit(1);
});
