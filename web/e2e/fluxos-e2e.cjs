// Bateria E2E real da grade, regras, SSE, exportação e PWA em Desktop (1280×800) e Mobile (360×800),
// mais layout e gestos em aparelhos de toque emulados (320, 390, 768 e 844 px de largura).
// Executa contra ApiWeb + TrabalhadorOtimizacao + MotorCli + Redis 7 e build estático com proxy same-origin.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { PDFDocument } = require("pdf-lib");
const ExcelJS = require("exceljs");
const { fluxosGuiados } = require("./guiado.cjs");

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
  await page.waitForURL(/\/projeto\/?$/, { timeout: 20000 });
  await page.getByRole("heading", { level: 1, name: projeto.projeto.nomeEscola }).waitFor({ timeout: 15000 });
}

/** No computador as áreas ficam na barra lateral; nas telas menores, na gaveta. */
async function irPeloMenu(page, area) {
  const abrir = page.getByRole("button", { name: "Abrir menu", exact: true });
  if (await abrir.isVisible()) await abrir.click();
  await page.getByRole("navigation", { name: "Áreas do projeto" }).getByRole("link", { name: area, exact: true }).click();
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
    const card = cards.nth(i);
    const chaveOrigem = await card.evaluate(
      (el) => el.closest("[data-slot-chave]")?.getAttribute("data-slot-chave") ?? null,
    );
    await card.click();
    const botaoMover = page.getByRole("button", { name: "Mover ou trocar de horário", exact: true });
    await botaoMover.waitFor({ state: "visible", timeout: 10000 });
    await botaoMover.click();
    const destinos = page.locator(
      '[data-destino-estado="livre"] button:not([disabled]), [data-destino-estado="aviso"] button:not([disabled]), [data-destino-estado="troca"] button:not([disabled])',
    );
    await page.locator("[data-destino-estado]").first().waitFor({ state: "visible", timeout: 10000 });
    const totalDestinos = await destinos.count();
    let destinoAlternativo = null;
    let destinoEscolhido = null;
    const diaOrigem = chaveOrigem?.split("|")[0] ?? null;
    for (let j = 0; j < totalDestinos; j++) {
      const candidato = destinos.nth(j);
      const chave = await candidato
        .locator("xpath=ancestor::li[1]")
        .getAttribute("data-destino-chave");
      if (chaveOrigem !== null && chave === chaveOrigem) continue;
      if (!destinoAlternativo) destinoAlternativo = candidato;
      const diaDestino = chave?.split("|")[0] ?? null;
      if (diaOrigem !== null && diaDestino !== null && diaDestino !== diaOrigem) {
        destinoEscolhido = candidato;
        break;
      }
    }
    if (!destinoEscolhido) destinoEscolhido = destinoAlternativo;
    if (destinoEscolhido) {
      await destinoEscolhido.click();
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

async function iniciarOtimizacao(page) {
  await page.getByRole("button", { name: /^Gerar (horários|outra versão)$/ }).click();
  await page.locator("[data-estado-otimizacao]").first().waitFor({ state: "visible", timeout: 15000 });
}

/** No fim, o aviso diz como a otimização terminou e o painel sai da frente da grade. */
async function esperarGradeOtimizada(page, timeout) {
  await page.getByText(/Seus horários estão prontos|Você pediu para parar/).first().waitFor({ timeout });
  await page.locator("[data-estado-otimizacao]").waitFor({ state: "hidden", timeout: 5000 });
  await esperarCardsDaGrade(page, 30000);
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
  const { toque = false, ...dimensoes } = viewport;
  const contexto = await browser.newContext({
    viewport: dimensoes,
    locale: "pt-BR",
    colorScheme: "light",
    // Janela estreita não basta: sem toque e escala móvel, o documento largo demais passa despercebido.
    ...(toque ? { hasTouch: true, isMobile: true } : {}),
  });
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
  const trava = page.getByRole("switch", { name: "Travar neste horário" });
  await trava.click();
  await page.getByRole("switch", { name: "Travar neste horário", checked: true }).waitFor({ timeout: 10000 });
  await trava.click();
  await page.getByRole("switch", { name: "Travar neste horário", checked: false }).waitFor({ timeout: 10000 });

  // Fecha o painel para navegar até regras.
  await page.getByRole("button", { name: "Fechar painel" }).first().click();
  await irPeloMenu(page, "Regras");
  await page.getByRole("heading", { name: "Regras e diretrizes" }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Nova regra", exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Modelo da regra").selectOption("evitar_apos_disciplina");
  await editor.getByText("Proibir … logo após … na turma …").waitFor({ timeout: 10000 });
  await editor.getByRole("checkbox").first().check();
  await editor.getByLabel("Evitar", { exact: true }).selectOption({ index: 1 });
  await editor.getByLabel("Logo após", { exact: true }).selectOption({ index: 2 });
  await editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await editor.waitFor({ state: "detached", timeout: 10000 });
  await page.getByText("Regra criada.").first().waitFor({ timeout: 10000 });
  await page.locator("li").filter({ hasText: /Proibir .+ logo após / }).first().waitFor({ timeout: 10000 });
  await irPeloMenu(page, "Grade");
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
  // Sem resultado, o workspace mostra o estado vazio com botão Gerar horários.
  await page.getByRole("button", { name: "Gerar horários", exact: true }).waitFor({ timeout: 15000 });
  await iniciarOtimizacao(page);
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
  const botaoParar = page.getByRole("button", { name: "Parar e usar o melhor resultado até aqui", exact: true });
  await botaoParar.click();
  await parada;
  await esperarGradeOtimizada(page, 60000);
}

async function fluxo03IisCorrecao(page, _contexto, _monitor) {
  const projeto = ajustarLimite(lerCenario("06_"), 20);
  await importarProjeto(page, projeto, "escola-inviavel-iis.grade.json");
  await abrirGrade(page);
  await page.getByRole("button", { name: "Gerar horários", exact: true }).waitFor({ timeout: 15000 });
  await iniciarOtimizacao(page);
  const titulo = "Estas condições não podem ser atendidas juntas.";
  const conflito = page.getByRole("heading", { name: titulo });
  await conflito.waitFor({ timeout: 90000 });
  assert.equal(await page.getByRole("heading", { name: titulo, includeHidden: true }).count(), 1);
  assert.ok(await page.getByRole("main").getByRole("heading", { name: titulo }).isVisible());
  // A regra aparece com a frase da tela de Regras, e nunca com o identificador.
  await page.locator("li").filter({ hasText: /Ciências/ }).first().waitFor({ timeout: 10000 });
  assert.equal(await page.getByText(/iis_restricao|capacidade_sala/).count(), 0, "Identificador interno na tela");
  const relaxar = page.getByRole("button", { name: "Passar para prioridade média", exact: true });
  assert.ok((await relaxar.count()) >= 3);
  await relaxar.first().click();
  await iniciarOtimizacao(page);
  await esperarGradeOtimizada(page, 90000);
  assert.equal(await conflito.count(), 0);
}

async function fluxo04Perturbacao(page, _contexto, _monitor) {
  const projeto = lerResultado(7, 1);
  await importarProjeto(page, projeto, "escola-perturbacao.grade.json");
  await page.goto(`${BASE}/projeto/cenarios`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { level: 1, name: "Cenários", exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("link", { name: "Abrir na grade: Perturbação mínima — abril", exact: true }).click();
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
  const turno = projeto.calendario.turnos.find(({ id }) => projeto.entidades.turmas.some((t) => t.idTurno === id));
  const ultimaTurma = projeto.entidades.turmas.filter((t) => t.idTurno === turno.id).at(-1);
  const regiao = page.getByRole("region", { name: `Visão geral do turno ${turno.nome}`, exact: true });
  await regiao.getByRole("cell").first().waitFor({ timeout: 20000 });
  const metricas = await regiao.evaluate((el) => {
    const celulas = el.querySelectorAll("tbody td").length;
    el.scrollTop = el.scrollHeight;
    el.scrollLeft = el.scrollWidth;
    return {
      celulas,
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
  await regiao.getByRole("rowheader", { name: ultimaTurma.nome, exact: true }).waitFor({ timeout: 5000 });
  const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(estouro <= 2, "Rolagem não pode causar overflow horizontal da página");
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
  await page.getByRole("button", { name: "Gerar horários", exact: true }).waitFor({ timeout: 15000 });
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
  await esperarGradeOtimizada(page, 30000);
  const referencia = await page.evaluate(() => window.sessionStorage.getItem("geratable:otimizacao-ativa"));
  assert.equal(referencia, null, "Referência efêmera deve ser removida após aplicar resultado");
  const tentativasSse = await page.evaluate(() => window.__tentativasSse ?? 0);
  assert.ok(tentativasSse >= 1, "O fluxo deve ter iniciado a tentativa de stream SSE antes da retomada");
}

async function configurarFileSystemAccessDesktop(page) {
  await page.addInitScript(() => {
    window.__arquivosSalvos = [];
    const handle = {
      name: "backup-e2e.grade.json",
      async queryPermission() {
        return "granted";
      },
      async requestPermission() {
        return "granted";
      },
      async createWritable() {
        let conteudo = "";
        return {
          async write(dados) {
            if (typeof dados === "string") conteudo += dados;
            else if (dados instanceof Blob) conteudo += await dados.text();
            else if (dados instanceof Uint8Array) conteudo += new TextDecoder().decode(dados);
          },
          async close() {
            window.__arquivosSalvos.push({ nome: handle.name, conteudo });
          },
        };
      },
    };
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: async () => handle,
    });
    Object.defineProperty(window, "showOpenFilePicker", {
      configurable: true,
      value: async () => {
        const erro = new Error("Cancelado");
        erro.name = "AbortError";
        throw erro;
      },
    });
  });
}

async function configurarAmbienteMobile(page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: undefined });
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
    window.__compartilhado = [];
    window.__tentativasCompartilhamento = 0;
    window.__modoCompartilhamento = "ok";
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: (dados) => Boolean(dados && Array.isArray(dados.files) && dados.files.length > 0),
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (dados) => {
        window.__tentativasCompartilhamento += 1;
        if (window.__modoCompartilhamento === "cancelar") {
          throw new DOMException("Cancelado pelo usuário", "AbortError");
        }
        const arquivos = [];
        for (const arquivo of dados.files ?? []) {
          const bytes = new Uint8Array(await arquivo.arrayBuffer());
          let assinatura = "";
          for (let i = 0; i < Math.min(5, bytes.length); i++) assinatura += String.fromCharCode(bytes[i]);
          arquivos.push({ nome: arquivo.name, tipo: arquivo.type, tamanho: arquivo.size, assinatura });
        }
        window.__compartilhado.push({
          titulo: dados.title ?? null,
          texto: dados.texto ?? null,
          arquivos,
        });
      },
    });
  });
}

async function desabilitarFileSystemAccess(page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { configurable: true, value: undefined });
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
  });
}

async function abrirExportacaoPelaGrade(page) {
  const link = page.locator('a[href^="/projeto/exportar"]:visible').first();
  await link.waitFor({ state: "visible", timeout: 15000 });
  await link.click();
  await page.getByRole("heading", { name: "Central de Exportação" }).waitFor({ timeout: 15000 });
}

async function aguardarPreviaLayout(page, layout) {
  await page.waitForFunction(
    (esperado) => {
      const el = document.querySelector('[aria-label="Pré-visualização da exportação"]');
      return el && el.getAttribute("data-layout") === esperado;
    },
    layout,
    { timeout: 30000 },
  );
}

async function selecionarLayoutPdf(page, rotulo, layout) {
  await page.locator("#exportacao-layout-pdf").selectOption({ label: rotulo });
  await aguardarPreviaLayout(page, layout);
}

async function esperarDownload(page, acao, timeout = 90000) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout }),
    acao(),
  ]);
  const caminho = await download.path();
  assert.ok(caminho, `Download sem arquivo local: ${download.suggestedFilename()}`);
  return {
    nome: download.suggestedFilename(),
    caminho,
    buffer: fs.readFileSync(caminho),
  };
}

async function baixarEValidarPdf(page, opcoes = {}) {
  const { nome, caminho, buffer } = await esperarDownload(page, () =>
    page.getByRole("button", { name: "Baixar PDF", exact: true }).click(),
  );
  assert.equal(nome.endsWith(".pdf"), true, `Nome de PDF inesperado: ${nome}`);
  assert.equal(buffer.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.ok(buffer.byteLength > 2000, "PDF gerado é pequeno demais");
  const documento = await PDFDocument.load(buffer);
  const paginas = documento.getPageCount();
  assert.ok(paginas > 0, "PDF deve ter ao menos uma página");
  if (opcoes.paginasExatas !== undefined) {
    assert.equal(paginas, opcoes.paginasExatas, `Páginas de ${nome}`);
  }
  if (opcoes.larguraPrimeira !== undefined) {
    assert.ok(
      Math.abs(documento.getPage(0).getWidth() - opcoes.larguraPrimeira) <= 2,
      `Largura da primeira página inesperada em ${nome}`,
    );
  }
  fs.copyFileSync(caminho, path.join(ARTEFATOS, nome));
  return { nome, paginas, documento, buffer };
}

async function baixarEValidarExcel(page) {
  const { nome, caminho, buffer } = await esperarDownload(page, () =>
    page.getByRole("button", { name: "Baixar Excel (.xlsx)", exact: true }).click(),
  );
  assert.equal(nome.endsWith(".xlsx"), true, `Nome de planilha inesperado: ${nome}`);
  assert.equal(buffer.subarray(0, 2).toString("latin1"), "PK");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const nomes = workbook.worksheets.map((sheet) => sheet.name);
  assert.ok(nomes.includes("Resumo e Lotação"), `Abas: ${nomes.join(", ")}`);
  assert.ok(nomes.includes("Base Plana (Dados)"), `Abas: ${nomes.join(", ")}`);
  assert.ok(nomes.includes("Turmas"));
  assert.ok(nomes.includes("Professores"));
  assert.ok(nomes.some((aba) => aba.startsWith("Quadro Geral - ")));
  const base = workbook.getWorksheet("Base Plana (Dados)");
  assert.deepEqual(base.model.merges ?? [], [], "Base Plana não pode ter células mescladas");
  assert.ok(base.rowCount > 2, "Base Plana deve conter linhas de aulas");
  const resumo = workbook.getWorksheet("Resumo e Lotação");
  let formulas = 0;
  resumo.eachRow((row) => {
    row.eachCell((cell) => {
      const valor = cell.value;
      if (valor && typeof valor === "object" && "formula" in valor) {
        formulas += 1;
        assert.equal(String(valor.formula).includes("CONT.SE"), false);
        assert.equal(String(valor.formula).includes("SOMA("), false);
      }
    });
  });
  assert.ok(formulas >= 2, "Resumo deve conter fórmulas nativas em inglês");
  fs.copyFileSync(caminho, path.join(ARTEFATOS, nome));
  return { nome, workbook, nomes, linhasBase: base.rowCount - 1, formulas };
}

async function baixarBackupGrade(page, rotuloBotao = "Salvar Backup (.grade.json)") {
  const { nome, caminho, buffer } = await esperarDownload(page, () =>
    page.getByRole("button", { name: rotuloBotao, exact: true }).click(),
  );
  assert.equal(nome.endsWith(".grade.json"), true, `Nome de backup inesperado: ${nome}`);
  const projeto = JSON.parse(buffer.toString("utf8"));
  assert.equal(projeto.versaoEsquema, 1);
  assert.ok(Array.isArray(projeto.cenarios) && projeto.cenarios.length >= 1);
  fs.copyFileSync(caminho, path.join(ARTEFATOS, nome));
  return { nome, projeto };
}

async function fluxo07ExportacaoLocal(page, _contexto, monitor) {
  const viewport = page.viewportSize();
  const desktop = (viewport?.width ?? 1280) >= 768;
  if (desktop) await configurarFileSystemAccessDesktop(page);
  else await configurarAmbienteMobile(page);
  const projeto = lerResultado(5, 0);
  const requisicoesAntes = monitor.requisicoes.length;
  await importarProjeto(page, projeto, "escola-grande-exportacao.grade.json");
  await abrirGrade(page);
  await esperarCardsDaGrade(page, 30000);
  await abrirExportacaoPelaGrade(page);

  if (desktop) {
    // 36 páginas no Mural (Cenário 05, 36 turmas / 900 aulas), em Colorido Pastel.
    await aguardarPreviaLayout(page, "mural_turmas");
    const inputBrasao = page.locator('input[type="file"][accept*="image/png"]');
    await inputBrasao.setInputFiles(path.join(REPO, "web", "e2e", "fixtures", "brasao-teste.png"));
    await page.getByText(/Brasão .* salvo somente neste dispositivo/).waitFor({ timeout: 15000 });
    await page.locator('img[alt="Brasão da escola"]').first().waitFor({ state: "visible", timeout: 15000 });
    const muralColorido = await baixarEValidarPdf(page, { paginasExatas: 36 });
    assert.equal(muralColorido.paginas, 36);
  } else {
    await aguardarPreviaLayout(page, "mural_turmas");
    const inputBrasao = page.locator('input[type="file"][accept*="image/png"]');
    await inputBrasao.setInputFiles(path.join(REPO, "web", "e2e", "fixtures", "brasao-teste.png"));
    await page.getByText(/Brasão .* salvo somente neste dispositivo/).waitFor({ timeout: 15000 });
    const muralColorido = await baixarEValidarPdf(page);
    assert.ok(muralColorido.paginas >= 8);
  }

  const botaoPb = page.getByRole("button", { name: /Econômico P&B/ });
  await botaoPb.click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Pré-visualização da exportação"]')
        ?.getAttribute("data-estilo") === "monocromatico",
    null,
    { timeout: 20000 },
  );
  assert.equal(await botaoPb.getAttribute("aria-pressed"), "true");
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Central de Exportação" }).waitFor({ timeout: 20000 });
  await page.waitForFunction(
    () =>
      document
        .querySelector('[aria-label="Pré-visualização da exportação"]')
        ?.getAttribute("data-estilo") === "monocromatico",
    null,
    { timeout: 20000 },
  );
  await page.locator('img[alt="Brasão da escola"]').first().waitFor({ state: "visible", timeout: 15000 });
  assert.equal(
    await page.getByRole("button", { name: /Econômico P&B/ }).getAttribute("aria-pressed"),
    "true",
    "Preferência de estilo deve persistir no IndexedDB após recarregar",
  );

  const layouts = [
    { rotulo: "Horários de Professores", layout: "professores" },
    { rotulo: "Ocupação de Salas e Laboratórios", layout: "salas" },
    { rotulo: "Quadro Mestre da Coordenação", layout: "quadro_mestre" },
    { rotulo: "Relatório de Auditoria e Lotação", layout: "auditoria" },
  ];
  for (const item of layouts) {
    await selecionarLayoutPdf(page, item.rotulo, item.layout);
    const pdf = await baixarEValidarPdf(
      page,
      item.layout === "quadro_mestre" ? { larguraPrimeira: 1190.55 } : {},
    );
    assert.ok(pdf.paginas >= 1);
  }

  await page.getByRole("tab", { name: "Excel", exact: true }).click();
  const excel = await baixarEValidarExcel(page);
  assert.ok(excel.linhasBase >= 900);

  if (!desktop) {
    await page.getByRole("tab", { name: "PDF", exact: true }).click();
    await selecionarLayoutPdf(page, "Relatório de Auditoria e Lotação", "auditoria");
    const compartilhar = page.getByRole("button", { name: "Compartilhar", exact: true });
    await compartilhar.waitFor({ state: "visible", timeout: 15000 });
    await compartilhar.click();
    await page.waitForFunction(() => (window.__compartilhado?.length ?? 0) >= 1, null, { timeout: 30000 });
    const compartilhado = await page.evaluate(() => window.__compartilhado[0]);
    assert.equal(compartilhado.arquivos[0].tipo, "application/pdf");
    assert.equal(compartilhado.arquivos[0].assinatura, "%PDF-");
    assert.ok(compartilhado.arquivos[0].tamanho > 2000);
    await page.getByText(/Arquivo enviado ao menu de compartilhamento/).waitFor({ timeout: 10000 });
    // Cancelamento (AbortError) permanece silencioso e não dispara download.
    await page.evaluate(() => {
      window.__modoCompartilhamento = "cancelar";
    });
    const downloadIndesejado = page
      .waitForEvent("download", { timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    await compartilhar.click();
    await page.waitForFunction(() => (window.__tentativasCompartilhamento ?? 0) >= 2, null, {
      timeout: 30000,
    });
    assert.equal(await downloadIndesejado, false, "Cancelar Web Share não pode disparar download");
    await page.getByRole("tab", { name: "Backup .grade.json", exact: true }).click();
    const backup = await baixarBackupGrade(page);
    assert.equal(backup.projeto.versaoEsquema, 1);
  } else {
    await page.getByRole("tab", { name: "PDF", exact: true }).click();
    await page.getByText("Cabeçalho, brasão e rodapé", { exact: true }).click();
    await page.locator("#exportacao-vigencia").waitFor({ state: "visible" });
    // Ctrl+S deve salvar no handle via File System Access e impedir o salvamento nativo da página.
    await page.locator("#exportacao-vigencia").focus();
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => (window.__arquivosSalvos?.length ?? 0) >= 1, null, {
      timeout: 15000,
    });
    const salvo = await page.evaluate(() => window.__arquivosSalvos[0]);
    assert.equal(salvo.nome, "backup-e2e.grade.json");
    const projetoSalvo = JSON.parse(salvo.conteudo);
    assert.equal(projetoSalvo.versaoEsquema, 1);
    assert.equal(projetoSalvo.entidades.turmas.length, 36);
    await page.getByText(/Salvo em backup-e2e\.grade\.json/).waitFor({ state: "attached", timeout: 10000 });
    // Onde o navegador grava direto no arquivo, a cópia avulsa continua a um toque.
    await page.getByRole("tab", { name: "Backup .grade.json", exact: true }).click();
    const copia = await baixarBackupGrade(page, "Baixar cópia (.grade.json)");
    assert.equal(copia.projeto.entidades.turmas.length, 36);
  }

  const requisicoesExportacao = monitor.requisicoes.slice(requisicoesAntes);
  assert.equal(
    requisicoesExportacao.some((req) => new URL(req.url).pathname.startsWith("/api")),
    false,
    "Exportação local não pode chamar a API/VPS",
  );
}

/** Projeto ativo como está gravado no navegador, e não como a tela o mostra. */
async function lerProjetoSalvo(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const requisicao = indexedDB.open("geratable-local");
        requisicao.onerror = () => reject(requisicao.error);
        requisicao.onsuccess = () => {
          const db = requisicao.result;
          const txMeta = db.transaction("metadados", "readonly");
          const pedidoMeta = txMeta.objectStore("metadados").get("projetoAtivoId");
          pedidoMeta.onerror = () => reject(pedidoMeta.error);
          pedidoMeta.onsuccess = () => {
            const id = pedidoMeta.result?.valor;
            if (!id) {
              reject(new Error("Projeto ativo ausente no IndexedDB"));
              return;
            }
            const txProj = db.transaction("projetos", "readonly");
            const pedidoProj = txProj.objectStore("projetos").get(id);
            pedidoProj.onerror = () => reject(pedidoProj.error);
            pedidoProj.onsuccess = () => {
              db.close();
              resolve(pedidoProj.result?.projeto ?? null);
            };
          };
        };
      }),
  );
}

/** Grava por fora da interface, como faria uma versão anterior do aplicativo. */
async function gravarProjetoSalvo(page, projeto) {
  await page.evaluate(
    (novo) =>
      new Promise((resolve, reject) => {
        const requisicao = indexedDB.open("geratable-local");
        requisicao.onerror = () => reject(requisicao.error);
        requisicao.onsuccess = () => {
          const db = requisicao.result;
          const tx = db.transaction("projetos", "readwrite");
          tx.objectStore("projetos").put({ id: novo.projeto.id, projeto: novo, atualizadoEm: novo.projeto.atualizadoEm });
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    projeto,
  );
}

async function lerTravasSalvasNoIndexedDb(page) {
  const projeto = await lerProjetoSalvo(page);
  const cenarioAtivo =
    projeto?.cenarios?.find((c) => c.id === "cenario_01_referencia") ?? projeto?.cenarios?.[0];
  return JSON.stringify(cenarioAtivo?.travas ?? []);
}

async function aguardarTravasSalvas(page, referencia, deveSerIgual, timeout = 6000) {
  const inicio = Date.now();
  let ultima = "";
  while (Date.now() - inicio < timeout) {
    ultima = await lerTravasSalvasNoIndexedDb(page);
    if (deveSerIgual ? ultima === referencia : ultima !== referencia) return ultima;
    await page.waitForTimeout(80);
  }
  return ultima;
}

async function fluxo08ModoAviaoOffline(page, contexto, monitor) {
  await desabilitarFileSystemAccess(page);
  const projeto = lerResultado(1, 0);
  await importarProjeto(page, projeto, "escola-pequena-offline.grade.json");
  await abrirGrade(page);
  await esperarCardsDaGrade(page, 30000);

  const estadoSw = await page.evaluate(async () => {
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
      for (const requisicao of await cache.keys()) urls.push(new URL(requisicao.url).pathname);
    }
    return {
      ativo: Boolean(registro.active),
      controlador: Boolean(navigator.serviceWorker.controller),
      caches: nomes,
      urls,
    };
  });
  assert.equal(estadoSw.ativo, true, "Service Worker precisa estar ativo");
  assert.equal(estadoSw.controlador, true, "Página precisa estar controlada pelo Service Worker");
  assert.ok(estadoSw.caches.some((nome) => nome.startsWith("geratable-")));

  const fonteSw = fs.readFileSync(path.join(REPO, "web", "out", "sw.js"), "utf8");
  const encontroPrecache = fonteSw.match(/const PRECACHE = (\[[\s\S]*?\]);/);
  assert.ok(encontroPrecache, "PRECACHE ausente em out/sw.js");
  const precache = JSON.parse(encontroPrecache[1]);
  assert.ok(precache.includes("/fontes/public-sans-regular.ttf"));
  assert.ok(precache.includes("/fontes/public-sans-bold.ttf"));
  assert.ok(precache.some((url) => url.startsWith("/_next/static/chunks/") && url.endsWith(".js")));
  assert.equal(precache.some((url) => url === "/api" || url.startsWith("/api/")), false);
  assert.equal(precache.includes("/saude"), false);
  assert.equal(precache.includes("/metricas"), false);
  for (const url of precache) {
    assert.ok(estadoSw.urls.includes(url), `URL do precache ausente no Cache Storage: ${url}`);
  }
  assert.equal(
    estadoSw.urls.some(
      (url) => url === "/api" || url.startsWith("/api/") || url === "/saude" || url === "/metricas",
    ),
    false,
    "Cache do Service Worker não pode conter API, saúde ou métricas",
  );

  await contexto.setOffline(true);
  await page.waitForFunction(() => navigator.onLine === false, null, { timeout: 10000 });
  await page
    .locator('[role="status"]')
    .filter({ hasText: /Offline/ })
    .first()
    .waitFor({ state: "visible", timeout: 10000 });

  // F5 offline: HTML, chunks e dados do IndexedDB precisam funcionar sem rede.
  await page.reload({ waitUntil: "domcontentloaded" });
  await esperarCardsDaGrade(page, 30000);
  await page
    .locator('[role="status"]')
    .filter({ hasText: /Offline/ })
    .first()
    .waitFor({ state: "visible", timeout: 10000 });

  // Edição manual offline (trava de aula pelo Peek) + Ctrl+Z.
  await page.waitForTimeout(400);
  const travasAntes = await lerTravasSalvasNoIndexedDb(page);
  const cards = page.locator('button[aria-label*="ações da aula"]:visible');
  await cards.first().click();
  await page.getByRole("switch", { name: "Travar neste horário" }).click();
  await page.getByRole("switch", { name: "Travar neste horário", checked: true }).waitFor({ timeout: 10000 });
  const travasDepois = await aguardarTravasSalvas(page, travasAntes, false);
  assert.notEqual(travasDepois, travasAntes, "Trava manual offline deve alterar e autosalvar a grade");
  await fecharPainelSeAberto(page);
  await page.keyboard.press("Control+z");
  const travasDesfeitas = await aguardarTravasSalvas(page, travasAntes, true);
  assert.equal(travasDesfeitas, travasAntes, "Ctrl+Z offline deve restaurar a grade salva");

  // Navegação offline para a Central de Exportação e primeira geração a frio de PDF e Excel.
  await abrirExportacaoPelaGrade(page);
  await aguardarPreviaLayout(page, "mural_turmas");
  const pdfOffline = await baixarEValidarPdf(page);
  assert.ok(pdfOffline.paginas >= 8, "Mural offline do Cenário 01 deve renderizar as turmas");
  await page.getByRole("tab", { name: "Excel", exact: true }).click();
  const excelOffline = await baixarEValidarExcel(page);
  assert.ok(excelOffline.linhasBase > 0);
  await page.getByRole("tab", { name: "Backup .grade.json", exact: true }).click();
  const backupOffline = await baixarBackupGrade(page);
  assert.equal(backupOffline.projeto.versaoEsquema, 1);

  // Volta offline para a grade e tenta otimizar: mensagem clara, sem crash nem chamada à API.
  await irPeloMenu(page, "Grade");
  await esperarCardsDaGrade(page, 30000);
  await page.getByRole("button", { name: "Gerar outra versão", exact: true }).click();
  await page
    .getByText(/A geração precisa de conexão com o servidor\./)
    .first()
    .waitFor({ state: "visible", timeout: 15000 });
  assert.equal(
    monitor.requisicoes.some((req) => new URL(req.url).pathname.startsWith("/api")),
    false,
    "Fluxo offline não pode chamar a API",
  );
}

const ROTAS_DA_INTERFACE = [
  "/",
  "/importar/",
  "/projeto/",
  "/projeto/cadastros/",
  "/projeto/cadastros/espacos/",
  "/projeto/cadastros/disciplinas/",
  "/projeto/cadastros/turmas/",
  "/projeto/cadastros/professores/",
  "/projeto/cadastros/matriz/",
  "/projeto/regras/",
  "/projeto/grade/",
  "/projeto/cenarios/",
  "/projeto/exportar/",
];

async function abrirRota(page, rota) {
  await page.goto(`${BASE}${rota}`, { waitUntil: "load" });
  await page.waitForSelector("h1", { state: "attached", timeout: 15000 });
  await page.waitForTimeout(400);
}

/** Largura excedente, campos que disparam zoom, alvos pequenos e elementos fixos fora da tela. */
async function medirLayoutDeToque(page) {
  return page.evaluate(() => {
    const largura = document.documentElement.clientWidth;
    const visivel = (el) => {
      const r = el.getBoundingClientRect();
      const estilo = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && estilo.visibility !== "hidden" && !el.closest(".sr-only");
    };
    const nome = (el) =>
      (el.getAttribute("aria-label") || el.innerText || el.id || el.tagName).trim().slice(0, 50);
    // A área de toque pode ser ampliada pelo rótulo ou por um pseudo-elemento.
    const area = (el) => {
      const rotulo = el.closest("label")?.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      let w = Math.max(r.width, rotulo?.width ?? 0);
      let h = Math.max(r.height, rotulo?.height ?? 0);
      for (const pseudo of ["::before", "::after"]) {
        const estilo = getComputedStyle(el, pseudo);
        if (estilo.content === "none" || estilo.position !== "absolute") continue;
        w = Math.max(w, parseFloat(estilo.width) || 0);
        h = Math.max(h, parseFloat(estilo.height) || 0);
      }
      return { w, h };
    };
    const campos =
      'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="color"]), textarea, select';
    const alvos = 'button, select, nav a, [role="tab"], [role="switch"], [role="combobox"]';
    return {
      excesso: document.documentElement.scrollWidth - largura,
      camposComZoom: [...document.querySelectorAll(campos)]
        .filter((el) => visivel(el) && parseFloat(getComputedStyle(el).fontSize) < 16)
        .map(nome),
      alvosPequenos: [...document.querySelectorAll(alvos)]
        .filter((el) => visivel(el) && !el.disabled && (area(el).w < 39.5 || area(el).h < 39.5))
        .map(nome),
      fixosForaDaTela: [...document.querySelectorAll("nav, [role=dialog]")]
        .filter((el) => getComputedStyle(el).position === "fixed" && visivel(el))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1;
        })
        .map(nome),
    };
  });
}

const LAYOUT_ESPERADO = { excesso: 0, camposComZoom: [], alvosPequenos: [], fixosForaDaTela: [] };

/** Todos os nomes no tamanho máximo do contrato, com uma palavra longa: o texto é que cede, não a página. */
function alongarNomes(projeto) {
  const longo = (maximo, indice) =>
    `Interdisciplinaridade ${"e aprofundamento da rede municipal ".repeat(6)}`.slice(0, maximo - 4).trimEnd() + ` ${indice}`;
  const { salas, gruposRecursos, disciplinas, turmas, professores } = projeto.entidades;
  projeto.projeto.nomeEscola = longo(160, 1);
  for (const [indice, turno] of projeto.calendario.turnos.entries()) {
    turno.nome = longo(80, indice);
    for (const tempo of turno.tempos) tempo.rotulo = longo(40, tempo.indice);
  }
  for (const lista of [salas, gruposRecursos, disciplinas, turmas, professores]) {
    for (const [indice, item] of lista.entries()) item.nome = longo(120, indice);
  }
  for (const [indice, disciplina] of disciplinas.entries()) disciplina.sigla = `MATEMATICA${indice}`.slice(0, 12);
  for (const [indice, turma] of turmas.entries()) turma.serie = longo(80, indice);
  for (const [indice, regra] of projeto.restricoes.regrasPersonalizadas.entries()) regra.rotulo = longo(160, indice);
  for (const [indice, cenario] of projeto.cenarios.entries()) cenario.nome = longo(160, indice);
  return projeto;
}

async function medirTodasAsTelas(page) {
  const medidas = {};
  for (const rota of ROTAS_DA_INTERFACE) {
    await abrirRota(page, rota);
    medidas[rota] = await medirLayoutDeToque(page);
  }
  assert.deepEqual(
    medidas,
    Object.fromEntries(ROTAS_DA_INTERFACE.map((rota) => [rota, LAYOUT_ESPERADO])),
    "Nenhuma tela pode vazar na horizontal, ampliar ao focar um campo ou ter alvo pequeno demais",
  );
}

async function fluxo09LayoutNoToque(page) {
  await importarProjeto(page, alongarNomes(lerResultado(8, 0)), "escola-nomes-longos.grade.json");
  await medirTodasAsTelas(page);
  await importarProjeto(page, lerResultado(1, 0), "escola-pequena-toque.grade.json");
  await medirTodasAsTelas(page);

  // O botão que importa aparece junto do que a planilha traz, sem rolar a lista de linhas.
  await abrirRota(page, "/importar/");
  const linhas = Array.from({ length: 30 }, (_, i) => `${6 + (i % 4)}º Ano A;Matemática;Docente ${i + 1};4`);
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "matriz-toque.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(["Turma;Disciplina;Professor;Aulas", ...linhas].join("\r\n"), "utf8"),
  });
  await esperarDentroDaTela(page, page.getByRole("button", { name: "Importar", exact: true }), "Botão de importar");
  assert.deepEqual(await medirLayoutDeToque(page), LAYOUT_ESPERADO, "Layout de toque da importação");
  await page.getByRole("button", { name: "Conferir as colunas da aba matriz-toque" }).tap();
  await esperarDentroDaTela(page, page.getByRole("dialog"), "Colunas da aba");
  assert.deepEqual(await medirLayoutDeToque(page), LAYOUT_ESPERADO, "Layout de toque das colunas da aba");
  await page.getByRole("button", { name: "Cancelar", exact: true }).tap();
  await page.getByRole("button", { name: "Importar", exact: true }).tap();
  await page.getByText("4 turmas e 30 professores").waitFor({ state: "visible", timeout: 10000 });

  await abrirRota(page, "/projeto/cadastros/professores/");
  await page.getByRole("button", { name: "Novo professor", exact: true }).tap();
  await esperarDentroDaTela(page, page.getByRole("dialog"), "Diálogo de novo professor");

  // O retorno da ação aparece onde a pessoa está, não no topo da página.
  await abrirRota(page, "/projeto/regras/");
  await page.getByRole("button", { name: "Nova regra", exact: true }).tap();
  await esperarDentroDaTela(page, page.getByRole("dialog"), "Diálogo de nova regra");
  assert.deepEqual(await medirLayoutDeToque(page), LAYOUT_ESPERADO, "Layout de toque do editor de regra");
  const salvar = page.getByRole("button", { name: "Salvar", exact: true });
  await salvar.scrollIntoViewIfNeeded();
  await salvar.tap();
  // Ninguém vem escolhido: a regra só vale para quem a pessoa marcar.
  await esperarDentroDaTela(page, page.getByText("Escolha a quem a regra se aplica."), "Aviso do que falta na regra");
  await page.getByRole("dialog").getByRole("checkbox").first().tap();
  await salvar.tap();
  const aviso = page.locator('[role="status"]').filter({ hasText: "Regra criada." }).first();
  await esperarDentroDaTela(page, aviso, "Aviso de regra criada");
}

async function esperarDentroDaTela(page, elemento, descricao) {
  await elemento.waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(300);
  const caixa = await elemento.boundingBox();
  const tela = page.viewportSize();
  assert.ok(caixa && tela, `${descricao} precisa estar visível`);
  assert.ok(
    caixa.x >= -1 && caixa.y >= -1 && caixa.x + caixa.width <= tela.width + 1 && caixa.y + caixa.height <= tela.height + 1,
    `${descricao} fora da tela: ${JSON.stringify(caixa)} em ${tela.width}×${tela.height}`,
  );
}

/** Dedo real pelo protocolo do navegador: passa por rolagem, cancelamento de ponteiro e toque longo. */
async function criarDedo(contexto, page) {
  const cdp = await contexto.newCDPSession(page);
  const enviar = (type, ponto) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: ponto ? [{ x: ponto.x, y: ponto.y, id: 1 }] : [] });
  let atual = null;
  const dedo = {
    async encostar(ponto, segurarMs = 0) {
      atual = ponto;
      await enviar("touchStart", ponto);
      if (segurarMs) await page.waitForTimeout(segurarMs);
    },
    async mover(ponto, passos = 10) {
      const origem = atual;
      for (let i = 1; i <= passos; i++) {
        atual = {
          x: origem.x + ((ponto.x - origem.x) * i) / passos,
          y: origem.y + ((ponto.y - origem.y) * i) / passos,
        };
        await enviar("touchMove", atual);
        await page.waitForTimeout(16);
      }
    },
    async soltar() {
      await enviar("touchEnd", null);
      await page.waitForTimeout(400);
    },
    async arrastar(origem, destino, segurarMs = 0) {
      await dedo.encostar(origem, segurarMs);
      await dedo.mover(destino);
      await dedo.soltar();
    },
  };
  return dedo;
}

async function fluxo10GestosNoCelular(page, contexto) {
  const dedo = await criarDedo(contexto, page);
  await importarProjeto(page, lerResultado(2, 0), "escola-media-gestos.grade.json");

  // Disponibilidade: toque pinta uma célula, segurar e arrastar pinta várias, arrastar só rola.
  await abrirRota(page, "/projeto/cadastros/professores/");
  await page.locator("ul li button").first().tap();
  await page.getByRole("button", { name: "Fechar painel" }).waitFor({ state: "visible", timeout: 10000 });
  await page.getByRole("button", { name: /^Preferencial/ }).first().tap();
  const celulas = page.locator("[data-celula-disponibilidade]");
  await celulas.first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(400);
  const centro = async (indice) => {
    const caixa = await celulas.nth(indice).boundingBox();
    return { x: caixa.x + caixa.width / 2, y: caixa.y + caixa.height / 2 };
  };
  // O rótulo também cita o pincel atual; "Pincel" no seletor garante que se conta o estado da célula.
  const preferenciais = () =>
    page.locator('[data-celula-disponibilidade][aria-label*=": Preferencial. Pincel"]').count();
  const rolagem = () =>
    page.locator('table[aria-label^="Disponibilidade"]').evaluate((el) => el.parentElement.scrollLeft);
  const antes = await preferenciais();
  await celulas.nth(0).tap();
  assert.equal(await preferenciais(), antes + 1, "Um toque simples deve pintar só a célula tocada");
  await dedo.arrastar(await centro(1), await centro(4), 350);
  assert.equal(await preferenciais(), antes + 5, "Segurar e arrastar deve pintar as quatro células do traço");
  await dedo.arrastar(await centro(5), await centro(1));
  assert.equal(await preferenciais(), antes + 5, "Arrastar sem segurar não pode pintar");
  assert.ok((await rolagem()) > 0, "Arrastar sem segurar deve rolar a grade de disponibilidade");

  // O dia em linha do tempo: deslizar troca de dia em qualquer ponto, inclusive no topo do cartão.
  await abrirRota(page, "/projeto/grade/");
  await esperarCardsDaGrade(page);
  const dia = (nome) => page.getByRole("heading", { name: nome, exact: true });
  const topo = await dia("Segunda-feira").boundingBox();
  const y = topo.y + topo.height / 2;
  await dedo.arrastar({ x: 320, y }, { x: 80, y });
  await dia("Terça-feira").waitFor({ state: "visible", timeout: 5000 });
  await dedo.arrastar({ x: 80, y }, { x: 320, y });
  await dia("Segunda-feira").waitFor({ state: "visible", timeout: 5000 });

  // A semana cabe inteira na largura, e o nome do dia leva de volta a ele.
  await page.getByRole("button", { name: "Semana", exact: true }).tap();
  const tabela = page.getByRole("region", { name: /^Grade da turma/ });
  assert.equal(await tabela.evaluate((el) => el.scrollWidth - el.clientWidth), 0, "A semana não pode rolar de lado");
  await page.getByRole("button", { name: /^Quarta-feira, .+ Abrir o dia\.$/ }).tap();
  await dia("Quarta-feira").waitFor({ state: "visible", timeout: 5000 });
}

async function fluxo11ArrastarAulaNoToque(page, contexto) {
  const dedo = await criarDedo(contexto, page);
  await importarProjeto(page, projetoDragSintetico(), "escola-pequena-arrastar-toque.grade.json");
  await abrirRota(page, "/projeto/grade/");
  await esperarCardsDaGrade(page);
  const semana = page.getByRole("button", { name: "Semana", exact: true });
  if (await semana.isVisible()) await semana.tap();
  const card = page.locator('button[aria-label*="ações da aula"]:visible').first();
  await card.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  const caixa = await card.boundingBox();
  const origem = { x: caixa.x + caixa.width / 2, y: caixa.y + caixa.height / 2 };
  await dedo.encostar(origem, 350);
  await dedo.mover({ x: origem.x + 14, y: origem.y + 8 }, 4);
  await page.locator("[data-viabilidade-estado]").first().waitFor({ state: "visible", timeout: 5000 });
  const destino = await page.locator('[data-viabilidade-estado="livre"]').evaluateAll((celulas) => {
    const visiveis = celulas
      .filter((celula) => !celula.querySelector("button"))
      .map((celula) => celula.getBoundingClientRect())
      .filter((r) => r.left > 100 && r.right < innerWidth && r.top > 60 && r.bottom < innerHeight);
    const r = visiveis[0];
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  });
  assert.ok(destino, "Deve existir um horário livre visível durante o arraste por toque");
  await dedo.mover(destino);
  await dedo.soltar();
  await page.getByText(/Aula movida: .+-feira, \dº tempo\./).first().waitFor({ timeout: 10000 });
}

function formatarHora(minutos) {
  return [Math.floor(minutos / 60), minutos % 60].map((parte) => String(parte).padStart(2, "0")).join(":");
}

async function esperarAviso(page, texto) {
  const aviso = page.locator('[role="status"], [role="alert"]').filter({ hasText: texto }).first();
  await esperarDentroDaTela(page, aviso, `Aviso ${texto}`);
}

/** Espera a gravação automática e recarrega, como o celular faz ao descartar uma aba em segundo plano. */
async function recarregarComProjeto(page) {
  await page.waitForTimeout(700);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("h1", { state: "attached", timeout: 15000 });
  await page.waitForTimeout(400);
  assert.equal(await page.getByText("Nenhum projeto ativo").count(), 0, "O projeto precisa reabrir depois da recarga");
}

async function fluxo12EdicaoERecarga(page) {
  const projeto = lerResultado(8, 0);
  await importarProjeto(page, projeto, "escola-integral-recarga.grade.json");

  // Edições que mexem no que a grade usa: o que perde o lugar volta para a bancada, e o projeto reabre.
  await abrirRota(page, "/projeto/cadastros/");
  const [primeiro, segundo] = projeto.calendario.turnos[0].tempos;
  const inicioDoSegundo = page.getByLabel(`Início do ${segundo.rotulo}`, { exact: true }).first();
  await page.getByLabel(`Fim do ${primeiro.rotulo}`, { exact: true }).first().fill(formatarHora(primeiro.fimMinutos + 10));
  await inicioDoSegundo.focus();
  assert.equal(await inicioDoSegundo.inputValue(), formatarHora(segundo.inicioMinutos + 10), "O tempo seguinte acompanha");
  await recarregarComProjeto(page);
  assert.equal(await inicioDoSegundo.inputValue(), formatarHora(segundo.inicioMinutos + 10));
  await page.getByRole("checkbox", { name: "Qua" }).tap();
  await esperarAviso(page, /\d+ aulas voltaram para a bancada\./);
  await recarregarComProjeto(page);
  const naQuarta = (salvo) => salvo.cenarios[0].resultado.alocacoes.filter((aula) => aula.dia === 3).length;
  assert.ok(naQuarta(projeto) > 0, "O cenário do teste precisa ter aulas na quarta-feira");
  assert.equal(naQuarta(await lerProjetoSalvo(page)), 0);

  // Edição que não tem como valer: o diálogo continua aberto e diz o motivo com os nomes da escola.
  const turma = projeto.entidades.turmas.find((item) => item.idSalaBase);
  const sala = projeto.entidades.salas.find((item) => item.id === turma.idSalaBase);
  await abrirRota(page, "/projeto/cadastros/espacos/");
  await page.getByRole("button", { name: `Editar sala ${sala.nome}` }).first().tap();
  const dialogo = page.getByRole("dialog");
  await dialogo.locator("#sala-capacidade").fill("5");
  await dialogo.getByRole("button", { name: /^Salvar/ }).tap();
  await dialogo.getByText(`${sala.nome} é a sala base de`).first().waitFor({ state: "visible", timeout: 5000 });
  assert.equal(await dialogo.locator("#sala-capacidade").inputValue(), "5", "O que foi digitado não pode se perder");
  await dialogo.getByRole("button", { name: "Cancelar" }).tap();

  // Aula com dois professores: acrescentar um guarda os dois, e tirar um deixa o outro.
  await abrirRota(page, "/projeto/cadastros/matriz/");
  const comDois = async () => {
    await page.waitForTimeout(700);
    return (await lerProjetoSalvo(page)).matrizCurricular.filter((evento) => evento.idProfessores.length === 2).length;
  };
  const antes = await comDois();
  await page.locator("main summary").first().tap();
  const aula = page.getByRole("button", { name: /^Editar/ }).first();
  await aula.tap();
  await dialogo.getByLabel("Acrescentar professor").selectOption({ index: 1 });
  await dialogo.getByRole("button", { name: "Salvar", exact: true }).tap();
  await dialogo.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await comDois(), antes + 1, "Os dois professores precisam ficar gravados");
  await aula.tap();
  await dialogo.getByRole("button", { name: /^Tirar/ }).first().tap();
  await dialogo.getByRole("button", { name: "Salvar", exact: true }).tap();
  await dialogo.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await comDois(), antes, "Tirar um professor precisa deixar o outro");

  // Campo numérico: apagar antes de digitar funciona, e o valor fora da faixa vira o limite.
  await abrirRota(page, "/projeto/cenarios/");
  const limite = page.locator("#cenario-limite-tempo");
  const abrirLimites = async () => {
    await page.getByRole("button", { name: /^Editar cenário/ }).first().tap();
    await page.getByText(/^Tempo e precisão/).tap();
    await limite.waitFor({ state: "visible", timeout: 5000 });
  };
  await abrirLimites();
  await limite.tap();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  assert.equal(await limite.inputValue(), "", "O campo precisa aceitar ficar vazio durante a digitação");
  await page.keyboard.type("5");
  assert.equal(await limite.inputValue(), "5");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("300");
  await limite.blur();
  assert.equal(await limite.inputValue(), "180", "Fora da faixa vale o limite mais próximo");
  await dialogo.getByRole("button", { name: "Salvar", exact: true }).tap();
  await dialogo.waitFor({ state: "detached", timeout: 5000 });
  await recarregarComProjeto(page);
  await abrirLimites();
  assert.equal(await limite.inputValue(), "180");

  // Projeto que já estava gravado com inconsistência: abre ajustado, conta o que mudou e só então regrava.
  const quebrado = await lerProjetoSalvo(page);
  quebrado.calendario.turnos[0].tempos[1].intervaloAposMinutos = 90;
  await gravarProjetoSalvo(page, quebrado);
  await abrirRota(page, "/projeto/grade/");
  const ajustes = page.getByRole("region", { name: /tinha dados inconsistentes/ });
  await ajustes.getByText(/se sobrepunham e foram adiados/).waitFor({ state: "visible", timeout: 10000 });
  await ajustes.getByRole("button", { name: "Entendi" }).tap();
  await recarregarComProjeto(page);
  assert.equal(await ajustes.count(), 0, "O aviso de ajuste aparece uma vez só");
  await esperarCardsDaGrade(page);
}

async function fluxo13GirarTablet(page, contexto) {
  const dedo = await criarDedo(contexto, page);
  const emPe = page.viewportSize();
  const deitado = { width: emPe.height, height: emPe.width };
  await importarProjeto(page, lerResultado(1, 0), "escola-pequena-girar.grade.json");

  // Em pé o professor abre em gaveta; deitado, ao lado da lista. O que foi digitado atravessa a troca.
  await abrirRota(page, "/projeto/cadastros/professores/");
  await page.locator("ul li button").first().tap();
  await page.getByRole("button", { name: "Fechar painel" }).waitFor({ state: "visible", timeout: 10000 });
  await page.getByRole("button", { name: /^Editar professor/ }).tap();
  const nome = page.locator("#professor-nome");
  await nome.fill("Docente em edição");
  await page.setViewportSize(deitado);
  await page.getByRole("button", { name: "Fechar painel" }).waitFor({ state: "detached", timeout: 10000 });
  assert.equal(await nome.inputValue(), "Docente em edição", "Girar o tablet não pode descartar o que foi digitado");
  await page.getByRole("dialog").getByRole("button", { name: "Salvar", exact: true }).tap();
  await page.getByRole("button", { name: "Editar professor Docente em edição" }).waitFor({ timeout: 10000 });
  const preferenciais = () =>
    page.locator('[data-celula-disponibilidade][aria-label*=": Preferencial. Pincel"]').count();
  await page.getByRole("button", { name: /^Preferencial/ }).first().tap();
  const celulas = page.locator("[data-celula-disponibilidade]");
  await celulas.nth(7).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  const [de, ate] = [await celulas.nth(7).boundingBox(), await celulas.nth(9).boundingBox()];
  const antes = await preferenciais();
  await dedo.arrastar({ x: de.x + 20, y: de.y + 20 }, { x: ate.x + 20, y: ate.y + 20 }, 350);
  assert.equal(await preferenciais(), antes + 3, "A grade de disponibilidade continua pintável depois do giro");

  await page.setViewportSize(emPe);
  await abrirRota(page, "/projeto/cadastros/matriz/");
  assert.deepEqual(await medirLayoutDeToque(page), LAYOUT_ESPERADO);
}

async function fluxo14EncaixarNoCelular(page) {
  // Uma turma com aulas de dois eventos fora da grade: o Início aponta, a grade encaixa e o aviso desfaz.
  const projeto = lerResultado(1, 0);
  const [turma] = projeto.entidades.turmas;
  const { resultado } = projeto.cenarios[0];
  const daTurma = projeto.matrizCurricular.filter((evento) => evento.idTurmas.includes(turma.id)).slice(0, 2);
  const total = resultado.alocacoes.length;
  const tempos = projeto.calendario.turnos.find((turno) => turno.id === turma.idTurno).tempos;
  const [origem] = resultado.alocacoes
    .filter((aula) => aula.idEvento === daTurma[0].id)
    .sort((a, b) => a.dia - b.dia || a.indiceTempo - b.indiceTempo);
  const minutos = tempos[origem.indiceTempo].inicioMinutos;
  const hora = formatarHora(minutos);
  resultado.alocacoes = resultado.alocacoes.filter((aula) => !daTurma.some((evento) => evento.id === aula.idEvento));
  const faltam = total - resultado.alocacoes.length;
  await importarProjeto(page, projeto, "escola-pequena-bancada.grade.json");

  await page.getByRole("link", { name: new RegExp(`Encaixar ${faltam} aulas`) }).tap();
  const bancada = page.getByRole("region", { name: "Bancada de não alocadas" });
  await esperarDentroDaTela(page, bancada.getByText(`${faltam} aulas para encaixar`), "Bancada pedida no Início");
  assert.equal(await page.getByRole("dialog").count(), 0, "A bancada da página não abre outra por cima");

  const dias = page.getByRole("group", { name: "Dia exibido" }).getByRole("button");
  await dias.nth(projeto.calendario.diasLetivos.indexOf(origem.dia)).tap();
  await page.getByRole("button", { name: /Livre\s*Ver o que cabe$/ }).filter({ hasText: hora }).tap();
  const folha = page.getByRole("dialog");
  await folha.getByRole("button", { name: /Cabe/ }).first().tap();
  await folha.waitFor({ state: "detached", timeout: 10000 });
  assert.equal(await bancada.getByText(`${faltam} aulas para encaixar`).count(), 0, "A aula encaixada sai da bancada");
  await page.getByRole("status").getByRole("button", { name: "Desfazer", exact: true }).tap();
  await bancada.getByText(`${faltam} aulas para encaixar`).waitFor({ timeout: 10000 });

  await irPeloMenu(page, "Cenários");
  await page.getByRole("heading", { level: 1, name: "Cenários", exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("navigation", { name: "Áreas do projeto" }).waitFor({ state: "detached", timeout: 5000 });
}

/** O termo e o filtro só valem enquanto há na tela um controle para desfazê-los. */
async function fluxo15FiltrosSemControle(page) {
  const projeto = lerResultado(8, 0);
  const [modelo] = projeto.entidades.salas;
  while (projeto.entidades.salas.length < 9) {
    const numero = projeto.entidades.salas.length + 1;
    projeto.entidades.salas.push({ ...modelo, id: `sala_reserva_${numero}`, nome: `Reserva ${numero}`, tipo: "outro" });
  }
  await importarProjeto(page, projeto, "filtros-sem-controle.grade.json");

  // Excluir a nona sala tira o campo de busca, e a lista volta inteira.
  await abrirRota(page, "/projeto/cadastros/espacos/");
  const buscaSala = page.getByRole("searchbox", { name: "Buscar sala" });
  await buscaSala.fill("Reserva 9");
  await page.getByRole("button", { name: "Editar sala Reserva 9" }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Excluir", exact: true }).tap();
  await buscaSala.waitFor({ state: "detached", timeout: 10000 });
  await page.getByRole("button", { name: `Editar sala ${modelo.nome}` }).first().waitFor({ timeout: 10000 });
  assert.equal(await page.getByText("Nenhuma sala encontrada").count(), 0);

  // Trocar o alvo da regra por uma lista curta não herda o termo digitado na lista longa.
  await abrirRota(page, "/projeto/regras/");
  await page.getByRole("button", { name: "Nova regra", exact: true }).tap();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Modelo da regra").selectOption("maximo_consecutivas");
  await editor.getByRole("searchbox").fill("ninguém com este nome");
  await editor.getByText("Nenhuma opção encontrada.").waitFor({ timeout: 10000 });
  await editor.getByLabel("Aplicar a").selectOption({ label: "Turmas" });
  await editor.getByRole("checkbox", { name: projeto.entidades.turmas[0].nome }).first().waitFor({ timeout: 10000 });
  assert.equal(await editor.getByRole("searchbox").count(), 0);
  await page.keyboard.press("Escape");

  // O filtro de exportação continua à vista com uma opção só, e dá para desfazê-lo.
  await abrirRota(page, "/projeto/exportar/");
  await page.getByText("Filtros", { exact: true }).tap();
  const tipos = page.getByRole("group", { name: "Tipos de espaço" });
  await tipos.getByRole("button", { name: "Desmarcar tudo" }).tap();
  await tipos.getByRole("checkbox").first().tap();
  await page.getByText("Filtros (1)", { exact: true }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  const salvo = await lerProjetoSalvo(page);
  for (const sala of salvo.entidades.salas) sala.tipo = "regular";
  await gravarProjetoSalvo(page, salvo);
  await abrirRota(page, "/projeto/exportar/");
  await page.getByText("Filtros (1)", { exact: true }).tap();
  await tipos.getByRole("button", { name: "Marcar tudo" }).tap();
  await page.getByText("Filtros", { exact: true }).waitFor({ timeout: 10000 });
  await tipos.waitFor({ state: "detached", timeout: 10000 });
}

/** A conferência vale para o projeto escolhido e como ele está na hora de importar. */
async function fluxo16ImportarNoProjetoQueMudou(page, contexto) {
  const [integral, pequena] = [lerResultado(8, 0), lerResultado(1, 0)];
  await importarProjeto(page, integral, "escola-integral-destino.grade.json");
  await importarProjeto(page, pequena, "escola-pequena-destino.grade.json");
  const linhas = ["Professor;Disciplina", `Pessoa Nova;${integral.entidades.disciplinas[0].nome}`];
  const conferir = async (aba) => {
    await abrirRota(aba, "/importar/");
    await aba.locator('input[type="file"]').first().setInputFiles({
      name: "professores.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(linhas.join("\r\n"), "utf8"),
    });
    await escolherDestino(aba, integral);
  };
  const escolherDestino = async (aba, { projeto }) => {
    await aba.getByLabel("Projeto de destino").selectOption({ label: projeto.nomeEscola });
    await retirar(aba, false).waitFor({ timeout: 10000 });
  };
  const retirar = (aba, checked) =>
    aba.getByRole("switch", { name: "Retirar do projeto o que não está na planilha", checked });

  // O que se tira de um projeto não vale para o outro.
  await conferir(page);
  await retirar(page, false).tap();
  await retirar(page, true).waitFor({ timeout: 10000 });
  await escolherDestino(page, pequena);
  await escolherDestino(page, integral);

  // Outra aba importou a mesma planilha durante a conferência desta: não resta o que gravar.
  const outra = await contexto.newPage();
  await conferir(outra);
  await outra.getByRole("button", { name: "Importar", exact: true }).tap();
  await esperarAviso(outra, "Planilha importada.");
  await page.waitForTimeout(700);
  const importar = page.getByRole("button", { name: "Importar", exact: true });
  await importar.tap();
  await esperarAviso(page, "O projeto já tem tudo o que a planilha traz.");
  assert.equal(await importar.isDisabled(), true);
  assert.equal(await page.getByText("Planilha importada.").count(), 0);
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
  const celularPequeno = { width: 320, height: 568, toque: true };
  const celular = { width: 390, height: 844, toque: true };
  const celularDeitado = { width: 844, height: 390, toque: true };
  const tablet = { width: 768, height: 1024, toque: true };
  const fluxos = [
    ["fluxo01-edicao-regras", desktop, fluxo01EdicaoRegras],
    ["fluxo01-edicao-regras", mobile, fluxo01EdicaoRegras],
    ["fluxo01b-arrastar-soltar", desktop, fluxo01bArrastarSoltar],
    ["fluxo02-sse-parada", desktop, fluxo02SseParada],
    ["fluxo02-sse-parada", mobile, fluxo02SseParada],
    ["fluxo03-iis-correcao", desktop, fluxo03IisCorrecao],
    ["fluxo03-iis-correcao", mobile, fluxo03IisCorrecao],
    ["fluxo04-perturbacao", desktop, fluxo04Perturbacao],
    ["fluxo04-perturbacao", mobile, fluxo04Perturbacao],
    ["fluxo05-visao-geral", desktop, fluxo05VisaoGeralVirtualizada],
    ["fluxo05-visao-geral", mobile, fluxo05VisaoGeralVirtualizada],
    ["fluxo06-retomada", desktop, fluxo06RetomadaMobile],
    ["fluxo06-retomada", mobile, fluxo06RetomadaMobile],
    ["fluxo07-exportacao-local", desktop, fluxo07ExportacaoLocal],
    ["fluxo07-exportacao-local", mobile, fluxo07ExportacaoLocal],
    ["fluxo08-modo-aviao-offline", desktop, fluxo08ModoAviaoOffline],
    ["fluxo08-modo-aviao-offline", mobile, fluxo08ModoAviaoOffline],
    ["fluxo09-layout-toque", celularPequeno, fluxo09LayoutNoToque],
    ["fluxo09-layout-toque", celular, fluxo09LayoutNoToque],
    ["fluxo09-layout-toque", celularDeitado, fluxo09LayoutNoToque],
    ["fluxo09-layout-toque", tablet, fluxo09LayoutNoToque],
    ["fluxo10-gestos-toque", celular, fluxo10GestosNoCelular],
    ["fluxo11-arraste-toque", celularDeitado, fluxo11ArrastarAulaNoToque],
    ["fluxo11-arraste-toque", tablet, fluxo11ArrastarAulaNoToque],
    ["fluxo12-edicao-recarga", celular, fluxo12EdicaoERecarga],
    ["fluxo13-girar-tablet", tablet, fluxo13GirarTablet],
    ["fluxo14-encaixar-toque", celular, fluxo14EncaixarNoCelular],
    ["fluxo14-encaixar-toque", celularPequeno, fluxo14EncaixarNoCelular],
    ["fluxo15-filtros", celular, fluxo15FiltrosSemControle],
    ["fluxo16-importar-duas-abas", celular, fluxo16ImportarNoProjetoQueMudou],
    ...fluxosGuiados({ BASE, desktop, celularPequeno, importarProjeto, lerCenario, lerResultado, ajustarLimite, desabilitarFileSystemAccess }),
  ];
  const filtro = process.env.E2E_FILTRO ?? "";
  const resultados = [];
  try {
    for (const [nome, viewport, fluxo] of fluxos) {
      if (filtro && !nome.includes(filtro)) continue;
      resultados.push(await executarFluxo(browser, nome, viewport, fluxo));
    }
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
