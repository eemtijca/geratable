// Bateria E2E real da Fase 6 em Desktop (1280×800) e Mobile (360×800).
// Executa contra ApiWeb + TrabalhadorOtimizacao + MotorCli + Redis 7 e build estático com proxy same-origin.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const BASE = (process.env.E2E_BASE_URL ?? "http://web:4173").replace(/\/+$/, "");
const REPO = process.env.E2E_REPO ?? "/repo";
const ARTEFATOS = process.env.ARTEFATOS_E2E ?? "/tmp/geratable-e2e-artefatos";
const DIR_CENARIOS = path.join(REPO, "benchmarks", "cenarios");
const DIR_SAIDAS = path.join(REPO, "web", "src", "testes", "fixtures", "saidas-motor");

function lerCenario(prefixo) {
  const arquivo = fs.readdirSync(DIR_CENARIOS).find((nome) => nome.startsWith(prefixo));
  if (!arquivo) throw new Error(`Cenário ${prefixo} não encontrado`);
  return JSON.parse(fs.readFileSync(path.join(DIR_CENARIOS, arquivo), "utf8"));
}

function lerResultado(numero, cenarioIndice = 0, semValidar = false) {
  const nome = `resultado_${String(numero).padStart(2, "0")}.json`;
  const resultado = JSON.parse(fs.readFileSync(path.join(DIR_SAIDAS, nome), "utf8"));
  const nomeCenario = fs.readdirSync(DIR_CENARIOS).find((n) => n.startsWith(String(numero).padStart(2, "0")));
  const projeto = JSON.parse(fs.readFileSync(path.join(DIR_CENARIOS, nomeCenario), "utf8"));
  if (cenarioIndice >= projeto.cenarios.length) {
    projeto.cenarios.push({
      id: `cenario_${numero}_extra`,
      nome: "Cenário de teste",
      situacao: "rascunho",
      criadoEm: projeto.projeto.criadoEm,
      opcoesOtimizador: { limiteTempoSegundos: 30, limiteFolgaRelativa: 0.01, modo: "do_zero" },
      travas: [],
      perturbacao: { ativa: false, pesos: { novoDiaProfessor: 1000, mudancaDiaTurma: 100, trocaHorarioMesmoDia: 10 } },
    });
  }
  projeto.cenarios[cenarioIndice].resultado = resultado;
  if (semValidar) return projeto;
  // Confia no contrato v1 já validado nos testes unitários; aqui só prepara o arquivo de importação.
  return projeto;
}

function relaxarGlobais(projeto) {
  for (const valor of Object.values(projeto.restricoes.globais)) valor.ativa = false;
  return projeto;
}

function ajustarLimite(projeto, segundos, cenarioIndice = 0) {
  projeto.cenarios[cenarioIndice].opcoesOtimizador.limiteTempoSegundos = segundos;
  return projeto;
}

async function importarProjeto(page, projeto, nomeArquivo) {
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  const input = page.locator('input[type="file"][aria-label="Selecionar arquivo .grade.json"]');
  await input.waitFor({ state: "attached", timeout: 15000 });
  await input.setInputFiles({
    name: nomeArquivo,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(projeto), "utf8"),
  });
  await page.waitForURL(/\/projeto\/cadastros/, { timeout: 20000 });
}

async function abrirGrade(page) {
  await page.goto(`${BASE}/projeto/grade`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { state: "attached", timeout: 15000 });
}

async function esperarCardsDaGrade(page, timeout = 30000) {
  await page.locator('button[aria-label*="ações da aula"]:visible').first().waitFor({ state: "visible", timeout });
}

async function moverPrimeiroCardDisponivel(page) {
  const cards = page.locator('button[aria-label*="ações da aula"]:visible');
  const total = Math.min(await cards.count(), 10);
  for (let i = 0; i < total; i++) {
    await cards.nth(i).click();
    const botaoMover = page.getByRole("button", { name: "Mover ou trocar de horário", exact: true });
    await botaoMover.waitFor({ state: "visible", timeout: 10000 });
    await botaoMover.click();
    const destinos = page.locator(
      '[data-destino-estado="livre"] button:not([disabled]), [data-destino-estado="aviso"] button:not([disabled]), [data-destino-estado="troca"] button:not([disabled])',
    );
    await page.locator("[data-destino-estado]").first().waitFor({ state: "visible", timeout: 10000 });
    if ((await destinos.count()) > 0) {
      await destinos.first().click();
      await page.getByText(/Aula movida|Aulas trocadas/).first().waitFor({ timeout: 15000 });
      await esperarCardsDaGrade(page);
      return;
    }
    await page.getByRole("button", { name: "Voltar aos detalhes", exact: true }).click();
    await page.getByRole("button", { name: "Fechar painel" }).first().click();
  }
  throw new Error("Nenhum card ofereceu destino livre, aviso ou troca para edição manual");
}

async function fecharPainelSeAberto(page) {
  const fechar = page.getByRole("button", { name: "Fechar painel" }).first();
  if (await fechar.isVisible().catch(() => false)) {
    await fechar.click({ timeout: 5000 }).catch(() => {});
  }
}

async function estadoOtimizacao(page) {
  return page.locator("[data-estado-otimizacao]").first().getAttribute("data-estado-otimizacao");
}

async function esperarEstadoOtimizacao(page, estados, timeout = 60000) {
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

async function iniciarOtimizacao(page) {
  await page.getByRole("button", { name: "Otimizar", exact: true }).click();
  await page.locator("[data-estado-otimizacao]").first().waitFor({ state: "visible", timeout: 15000 });
}

function prepararMonitoramento(contexto, page, nomeFluxo) {
  const errosConsole = [];
  const errosPagina = [];
  const requisicoes = [];
  const headersSse = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errosConsole.push(msg.text());
  });
  page.on("pageerror", (erro) => errosPagina.push(String(erro)));
  page.on("request", (req) => {
    const url = req.url();
    requisicoes.push({ url, metodo: req.method(), headers: req.headers() });
    if (req.method() === "GET" && /\/api\/otimizacoes\/[^/]+\/eventos/.test(url)) {
      headersSse.push(req.headers());
    }
  });
  return {
    validar() {
      assert.deepEqual(errosPagina, [], `${nomeFluxo}: erros de página ${errosPagina.join("; ")}`);
      assert.deepEqual(errosConsole, [], `${nomeFluxo}: erros de console ${errosConsole.join("; ")}`);
      for (const req of requisicoes) {
        const url = new URL(req.url);
        assert.equal(
          url.origin,
          new URL(BASE).origin,
          `${nomeFluxo}: requisição externa inesperada ${req.url}`,
        );
        if (url.pathname.startsWith("/api/otimizacoes/")) {
          assert.equal(url.search, "", `${nomeFluxo}: token ou query inesperada na URL ${req.url}`);
          assert.ok(
            !/token|access_token/i.test(url.search),
            `${nomeFluxo}: token encontrado em query ${req.url}`,
          );
        }
      }
    },
    headersSse,
    requisicoes,
  };
}

async function executarFluxo(browser, nome, viewport, funcao) {
  const contexto = await browser.newContext({ viewport, locale: "pt-BR", colorScheme: "light" });
  const page = await contexto.newPage();
  page.setDefaultTimeout(45000);
  const monitor = prepararMonitoramento(contexto, page, nome);
  const inicio = Date.now();
  try {
    await funcao(page, contexto, monitor);
    monitor.validar();
    console.log(`E2E OK [${nome}] (${viewport.width}x${viewport.height}) em ${Date.now() - inicio} ms`);
    return { nome, viewport: `${viewport.width}x${viewport.height}`, ok: true, ms: Date.now() - inicio };
  } catch (erro) {
    const arquivo = path.join(ARTEFATOS, `${nome}-${viewport.width}x${viewport.height}.png`);
    await page.screenshot({ path: arquivo, fullPage: false }).catch(() => {});
    console.error(`E2E FALHOU [${nome}] (${viewport.width}x${viewport.height}): ${erro?.stack ?? erro}`);
    return {
      nome,
      viewport: `${viewport.width}x${viewport.height}`,
      ok: false,
      ms: Date.now() - inicio,
      erro: String(erro?.message ?? erro),
      screenshot: arquivo,
    };
  } finally {
    await contexto.close();
  }
}

async function fluxo01EdicaoRegras(page, _contexto, monitor) {
  const projeto = relaxarGlobais(lerResultado(1, 0));
  await importarProjeto(page, projeto, "escola-pequena-editavel.grade.json");
  await abrirGrade(page);
  await esperarCardsDaGrade(page);

  // Trava individual e destrava pelo Peek.
  await page.locator('button[aria-label*="ações da aula"]:visible').first().click();
  await page.getByRole("button", { name: "Travar aula", exact: true }).click();
  await page.getByRole("button", { name: "Destravar aula", exact: true }).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Destravar aula", exact: true }).click();
  await page.getByRole("button", { name: "Travar aula", exact: true }).waitFor({ timeout: 10000 });

  // Fecha o painel para navegar até regras.
  await page.getByRole("button", { name: "Fechar painel" }).first().click();
  await page.getByRole("link", { name: "Regras", exact: true }).click();
  await page.getByRole("heading", { name: "Regras e diretrizes" }).waitFor({ timeout: 15000 });
  const seletorTipo = page.getByLabel("Modelo da regra");
  await seletorTipo.selectOption("evitar_apos_disciplina");
  await page.getByText(/Proibir .+ logo após /).first().waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Salvar regra", exact: true }).click();
  await page.getByText(/Regra “.+ criada/).first().waitFor({ timeout: 10000 });
  assert.ok((await page.getByText(/Proibir .+ logo após /).count()) >= 1, "Preview natural deve permanecer visível");
  await page.getByRole("link", { name: "Grade", exact: true }).click();
  await esperarCardsDaGrade(page);

  // Pick & Place por clique (também atende teclado e WCAG 2.5.7) — escolhe destino livre/aviso/troca.
  await moverPrimeiroCardDisponivel(page);
  assert.ok(monitor.requisicoes.length >= 1, "Fluxo deve ter navegado e requisitado a aplicação");
}

function projetoDragSintetico() {
  const agora = "2026-12-28T12:00:00-03:00";
  let cursor = 420;
  const tempos = Array.from({ length: 5 }, (_, i) => {
    const intervaloAposMinutos = i === 1 ? 15 : 0;
    const tempo = {
      indice: i,
      rotulo: `${i + 1}º tempo`,
      inicioMinutos: cursor,
      fimMinutos: cursor + 50,
      intervaloAposMinutos,
    };
    cursor += 50 + intervaloAposMinutos;
    return tempo;
  });
  return {
    versaoEsquema: 1,
    projeto: {
      id: "projeto_drag",
      nomeEscola: "Escola Arrastar",
      anoLetivo: 2026,
      criadoEm: agora,
      atualizadoEm: agora,
    },
    calendario: { diasLetivos: [1, 2, 3, 4, 5], turnos: [{ id: "manha", nome: "Manhã", tempos }] },
    entidades: {
      unidades: [{ id: "u1", nome: "Unidade", deslocamentosMinutos: {} }],
      disciplinas: [
        { id: "d1", sigla: "MAT", nome: "Matemática", corHex: "#E6EEFB", cargaCognitiva: "alta" },
        { id: "d2", sigla: "POR", nome: "Português", corHex: "#FDE8E4", cargaCognitiva: "alta" },
      ],
      gruposRecursos: [],
      salas: [
        { id: "s1", nome: "Sala 1", idUnidade: "u1", capacidade: 30, tipo: "regular", disciplinasExclusivas: [] },
      ],
      turmas: [
        {
          id: "t1",
          nome: "1ª Série A",
          serie: "1ª Série",
          segmento: "medio",
          idTurno: "manha",
          idUnidade: "u1",
          quantidadeAlunos: 25,
          idSalaBase: "s1",
        },
      ],
      professores: [
        {
          id: "p1",
          nome: "Professora Ana",
          disciplinasHabilitadas: ["d1", "d2"],
          cargaSemanalMinima: 0,
          cargaSemanalMaxima: 20,
          maximoAulasDiarias: 5,
          maximoAulasConsecutivas: 5,
          maximoDiasTrabalho: 5,
          disponibilidade: [],
        },
      ],
    },
    matrizCurricular: [
      {
        id: "e1",
        idDisciplina: "d1",
        idTurmas: ["t1"],
        idProfessores: ["p1"],
        aulasSemanais: 2,
        padraoBlocos: [1, 1],
        modoGeminacao: "livre",
        permiteDividirNoIntervalo: false,
        maximoAulasPorDia: 2,
        requisitoSala: { modo: "sala_base" },
      },
    ],
    restricoes: {
      globais: {
        janelasProfessores: { ativa: false, rigor: "preferencial", peso: 100, limiteJanelasPorDia: 0 },
        compactacaoDiasProfessores: { ativa: false, rigor: "preferencial", peso: 50 },
        evitarMesmaDisciplinaDiasConsecutivos: { ativa: false, rigor: "preferencial", peso: 30 },
        priorizarCargaCognitivaAltaInicio: { ativa: false, rigor: "preferencial", peso: 40, indiceMaximoTempo: 3 },
        proibirAulaIsoladaProfessor: { ativa: false, rigor: "preferencial", peso: 20 },
        respeitarPreferenciasProfessores: { ativa: false, rigor: "preferencial", peso: 20 },
      },
      regrasPersonalizadas: [],
    },
    cenarios: [
      {
        id: "c1",
        nome: "Cenário base",
        situacao: "rascunho",
        criadoEm: agora,
        opcoesOtimizador: { limiteTempoSegundos: 30, limiteFolgaRelativa: 0.01, modo: "do_zero" },
        travas: [],
        perturbacao: { ativa: false, pesos: { novoDiaProfessor: 1000, mudancaDiaTurma: 100, trocaHorarioMesmoDia: 10 } },
        resultado: {
          status: "viavel",
          versaoMotor: "teste-e2e",
          resolvidoEm: agora,
          metricas: {
            tempoMontagemMs: 0,
            tempoBuscaMs: 0,
            picoMemoriaMb: 0,
            custoTotal: 0,
            penalidadeObrigatoria: 0,
            penalidadePreferencial: 0,
            otimoComprovado: false,
          },
          alocacoes: [
            { id: "aloc_1", idEvento: "e1", dia: 1, idTurno: "manha", indiceTempo: 0, idSala: "s1" },
            { id: "aloc_2", idEvento: "e1", dia: 1, idTurno: "manha", indiceTempo: 1, idSala: "s1" },
          ],
          auditoria: [],
        },
      },
    ],
  };
}

async function fluxo01bArrastarSoltar(page) {
  const projeto = projetoDragSintetico();
  await importarProjeto(page, projeto, "escola-pequena-arrastar.grade.json");
  await abrirGrade(page);
  await esperarCardsDaGrade(page);
  const card = page.locator('button[aria-label*="ações da aula"]:visible').first();
  const caixaCard = await card.boundingBox();
  assert.ok(caixaCard, "Card deve ter caixa visível");
  const chaveOrigem = await card.evaluate((el) => el.closest("[data-slot-chave]")?.getAttribute("data-slot-chave"));
  const x0 = caixaCard.x + caixaCard.width / 2;
  const y0 = caixaCard.y + caixaCard.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 12, y0 + 8, { steps: 5 });
  await page.locator("[data-viabilidade-estado]").first().waitFor({ state: "visible", timeout: 10000 });
  const destino = await page.evaluate((origem) => {
    const celulas = [...document.querySelectorAll("[data-viabilidade-estado]")];
    const alvo = celulas.find((c) => {
      const estado = c.getAttribute("data-viabilidade-estado");
      return c.getAttribute("data-slot-chave") !== origem && (estado === "livre" || estado === "aviso");
    });
    if (!alvo) return null;
    const r = alvo.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, estado: alvo.getAttribute("data-viabilidade-estado") };
  }, chaveOrigem);
  assert.ok(destino, "Deve existir célula de destino livre ou aviso durante o arraste");
  await page.mouse.move(destino.x, destino.y, { steps: 8 });
  await page.mouse.up();
  await page.getByText(/Aula movida|Aulas trocadas/).first().waitFor({ timeout: 15000 });
  await esperarCardsDaGrade(page);
}

async function fluxo02SseParada(page, _contexto, monitor) {
  const projeto = ajustarLimite(lerCenario("02_"), 90);
  await importarProjeto(page, projeto, "escola-media-sse.grade.json");
  await abrirGrade(page);
  // Sem resultado, o workspace mostra o estado vazio com botão Otimizar.
  await page.getByRole("button", { name: "Otimizar agora", exact: true }).waitFor({ timeout: 15000 });
  await iniciarOtimizacao(page);
  await esperarEstadoOtimizacao(page, ["enfileirada", "executando", "concluida"], 30000);
  await page.waitForFunction(
    () => Number(document.querySelector("[data-estado-otimizacao]")?.getAttribute("data-pontos") ?? "0") > 0,
    null,
    { timeout: 60000 },
  );
  assert.ok(monitor.headersSse.length >= 1, "SSE deve ter sido aberto via fetch");
  assert.ok(
    monitor.headersSse.some((h) => h["x-token-otimizacao"] && h["x-token-otimizacao"].length > 10),
    "SSE deve enviar X-Token-Otimizacao no cabeçalho",
  );
  const parada = page.waitForResponse(
    (resp) => /\/api\/otimizacoes\/[^/]+\/parar$/.test(new URL(resp.url()).pathname) && resp.request().method() === "POST",
    { timeout: 15000 },
  );
  const botaoParar = page.getByRole("button", { name: "Parar e Usar Melhor Grade", exact: true });
  await botaoParar.click();
  await parada;
  await esperarEstadoOtimizacao(page, ["cancelada", "concluida", "erro"], 60000);
  const estadoFinal = await estadoOtimizacao(page);
  assert.ok(["cancelada", "concluida"].includes(estadoFinal), `Estado final inesperado: ${estadoFinal}`);
  await fecharPainelSeAberto(page);
  await esperarCardsDaGrade(page, 30000);
}

async function fluxo03IisCorrecao(page, _contexto, _monitor) {
  const projeto = ajustarLimite(lerCenario("06_"), 20);
  await importarProjeto(page, projeto, "escola-inviavel-iis.grade.json");
  await abrirGrade(page);
  await page.getByRole("button", { name: "Otimizar agora", exact: true }).waitFor({ timeout: 15000 });
  await iniciarOtimizacao(page);
  await page.getByRole("heading", { name: "Conflict Debugger (IIS)" }).waitFor({ timeout: 90000 });
  await page.getByText("iis_restricao_lab_1").first().waitFor({ timeout: 10000 });
  assert.ok((await page.getByRole("button", { name: "Relaxar para preferencial", exact: true }).count()) >= 3);
  await page.getByRole("button", { name: "Relaxar para preferencial", exact: true }).first().click();
  await page.getByRole("button", { name: "Otimizar novamente", exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Otimizar novamente", exact: true }).click();
  await page.locator("[data-estado-otimizacao]").first().waitFor({ state: "visible", timeout: 15000 });
  await esperarEstadoOtimizacao(page, ["concluida", "cancelada", "erro"], 90000);
  await fecharPainelSeAberto(page);
  await esperarCardsDaGrade(page, 30000);
  assert.equal(await page.getByRole("heading", { name: "Conflict Debugger (IIS)" }).count(), 0);
}

async function fluxo04Perturbacao(page, _contexto, _monitor) {
  const projeto = lerResultado(7, 1);
  await importarProjeto(page, projeto, "escola-perturbacao.grade.json");
  await page.goto(`${BASE}/projeto/cenarios`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Cenários A/B e perturbação mínima" }).waitFor({ timeout: 15000 });
  const cartaoPerturbacao = page.locator("li").filter({ hasText: "Perturbação mínima — abril" }).first();
  await cartaoPerturbacao.getByRole("button", { name: "Usar cenário", exact: true }).click();
  await page.getByText(/agora está ativo/).first().waitFor({ timeout: 10000 });
  await page.getByRole("link", { name: "Abrir na grade", exact: true }).click();
  await esperarCardsDaGrade(page);
  if (await page.getByRole("button", { name: "Alterações", exact: true }).isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "Alterações", exact: true }).click();
  }
  const textoPercentual = page.locator("span:visible", { hasText: /97,93% preservado/ }).first();
  await textoPercentual.waitFor({ state: "visible", timeout: 15000 });
  const interruptor = page.locator('[role="switch"][aria-label^="Destacar alterações"]:visible').first();
  await interruptor.waitFor({ state: "visible", timeout: 15000 });
  if ((await interruptor.getAttribute("aria-checked")) !== "true") await interruptor.click();
  await page.getByRole("button", { name: /Ir para alteração de/ }).first().click();
  if (await page.getByRole("button", { name: "Fechar painel" }).first().isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "Fechar painel" }).first().click();
  }
  await page.locator("span:visible", { hasText: /^De: / }).first().waitFor({ state: "visible", timeout: 15000 });
}

async function fluxo05VisaoGeralVirtualizada(page) {
  const projeto = lerResultado(5, 0);
  await importarProjeto(page, projeto, "escola-grande-virtualizada.grade.json");
  await abrirGrade(page);
  await esperarCardsDaGrade(page);
  await page.getByRole("button", { name: "Visão geral", exact: true }).click();
  await page.getByRole("region", { name: /Visão geral virtualizada/ }).waitFor({ timeout: 20000 });
  await page.locator("span:visible", { hasText: /Visão Geral —/ }).first().waitFor({ timeout: 10000 });
  const regiao = page.getByRole("region", { name: /Visão geral virtualizada/ });
  const metricas = await regiao.evaluate((el) => {
    const celulas = el.querySelectorAll('[role="gridcell"]').length;
    const linhas = el.querySelectorAll('[role="row"]').length;
    el.scrollTop = el.scrollHeight;
    el.scrollLeft = el.scrollWidth;
    return {
      celulas,
      linhas,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  assert.ok(metricas.scrollHeight > metricas.clientHeight, "Visão geral deve ter rolagem vertical");
  assert.ok(metricas.scrollWidth > metricas.clientWidth, "Visão geral deve ter rolagem horizontal interna");
  assert.ok(metricas.celulas < 36 * 45, `Virtualização deve limitar células renderizadas (recebido ${metricas.celulas})`);
  assert.ok(metricas.bodyOverflow <= 2, `Página não deve estourar horizontalmente (overflow ${metricas.bodyOverflow})`);
  await page.waitForTimeout(300);
  const depois = await regiao.evaluate((el) => ({
    scrollTop: el.scrollTop,
    bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  assert.ok(depois.scrollTop > 0, "Rolagem virtualizada deve avançar");
  assert.ok(depois.bodyOverflow <= 2, "Rolagem não pode causar overflow horizontal da página");
}

async function fluxo06RetomadaMobile(page, _contexto, _monitor) {
  const projeto = ajustarLimite(lerCenario("01_"), 15);
  await importarProjeto(page, projeto, "escola-pequena-retomada.gradle.json");
  await abrirGrade(page);
  await page.evaluate(() => {
    window.__tentativasSse = 0;
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = (entrada, init) => {
      const url = typeof entrada === "string" ? entrada : entrada instanceof Request ? entrada.url : String(entrada);
      if (url.includes("/eventos")) {
        window.__tentativasSse += 1;
        return new Promise((_resolve, reject) => {
          const sinal = init?.signal;
          if (sinal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
          }
          sinal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        });
      }
      return fetchOriginal(entrada, init);
    };
  });
  await page.getByRole("button", { name: "Otimizar agora", exact: true }).waitFor({ timeout: 15000 });
  const criacao = page.waitForResponse(
    (resp) =>
      new URL(resp.url()).pathname === "/api/otimizacoes" && resp.request().method() === "POST",
    { timeout: 15000 },
  );
  await iniciarOtimizacao(page);
  const respostaCriacao = await criacao;
  assert.equal(respostaCriacao.status(), 202);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(6500);
  const snapshot = page.waitForResponse(
    (resp) => {
      const url = new URL(resp.url());
      return (
        resp.request().method() === "GET" &&
        /^\/api\/otimizacoes\/[^/]+$/.test(url.pathname)
      );
    },
    { timeout: 20000 },
  );
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const respostaSnapshot = await snapshot;
  assert.equal(respostaSnapshot.status(), 200);
  await esperarCardsDaGrade(page, 30000);
  await page.getByText(/Otimização concluída e aplicada|Parada graciosa concluída/).first().waitFor({ timeout: 15000 });
  const referencia = await page.evaluate(() => window.sessionStorage.getItem("geratable:otimizacao-ativa"));
  assert.equal(referencia, null, "Referência efêmera deve ser removida após aplicar resultado");
  const tentativasSse = await page.evaluate(() => window.__tentativasSse ?? 0);
  assert.ok(tentativasSse >= 1, "O fluxo deve ter iniciado a tentativa de stream SSE antes da retomada");
}

async function main() {
  fs.mkdirSync(ARTEFATOS, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-features=HttpsUpgrades,HttpsFirstMode,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2",
    ],
  });
  const desktop = { width: 1280, height: 800 };
  const mobile = { width: 360, height: 800 };
  const resultados = [];
  try {
    resultados.push(await executarFluxo(browser, "fluxo01-edicao-regras", desktop, fluxo01EdicaoRegras));
    resultados.push(await executarFluxo(browser, "fluxo01-edicao-regras", mobile, fluxo01EdicaoRegras));
    resultados.push(await executarFluxo(browser, "fluxo01b-arrastar-soltar", desktop, fluxo01bArrastarSoltar));
    resultados.push(await executarFluxo(browser, "fluxo02-sse-parada", desktop, fluxo02SseParada));
    resultados.push(await executarFluxo(browser, "fluxo02-sse-parada", mobile, fluxo02SseParada));
    resultados.push(await executarFluxo(browser, "fluxo03-iis-correcao", desktop, fluxo03IisCorrecao));
    resultados.push(await executarFluxo(browser, "fluxo03-iis-correcao", mobile, fluxo03IisCorrecao));
    resultados.push(await executarFluxo(browser, "fluxo04-perturbacao", desktop, fluxo04Perturbacao));
    resultados.push(await executarFluxo(browser, "fluxo04-perturbacao", mobile, fluxo04Perturbacao));
    resultados.push(await executarFluxo(browser, "fluxo05-visao-geral", desktop, fluxo05VisaoGeralVirtualizada));
    resultados.push(await executarFluxo(browser, "fluxo05-visao-geral", mobile, fluxo05VisaoGeralVirtualizada));
    resultados.push(await executarFluxo(browser, "fluxo06-retomada", desktop, fluxo06RetomadaMobile));
    resultados.push(await executarFluxo(browser, "fluxo06-retomada", mobile, fluxo06RetomadaMobile));
  } finally {
    await browser.close();
  }
  const resumo = {
    base: BASE,
    executadoEm: new Date().toISOString(),
    total: resultados.length,
    aprovados: resultados.filter((r) => r.ok).length,
    resultados,
  };
  fs.writeFileSync(path.join(ARTEFATOS, "resultado-e2e.json"), JSON.stringify(resumo, null, 2));
  console.log(JSON.stringify(resumo, null, 2));
  if (resumo.aprovados !== resumo.total) process.exit(1);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
