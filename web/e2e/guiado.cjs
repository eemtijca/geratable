// Mesmo navegador, contrato, serviço de geração e monitor de rede dos demais fluxos.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { PDFDocument } = require("pdf-lib");
const ExcelJS = require("exceljs");

const botao = (page, name) => page.getByRole("button", { name, exact: true });
const marcar = (page, name) => page.getByRole("checkbox", { name, exact: true }).check();
const abrir = (page, texto) => page.locator("summary").filter({ hasText: texto }).click();

async function tela(page, nome, fase) {
  const titulo = page.getByRole("heading", { level: 1, name: nome, exact: true });
  await titulo.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches("h1"));
  await page.waitForFunction(() => document.title.endsWith(" — GeraTable"));
  const principal = page.getByRole("main");
  const fases = principal.getByRole("list", { name: "Fases da preparação" });
  if (fase) {
    assert.equal(await fases.getByRole("listitem").count(), 6);
    assert.equal(await fases.locator('[aria-current="step"]').count(), 1);
    assert.match(await fases.locator('[aria-current="step"]').innerText(), new RegExp(`^${fase}`));
  }
  const largura = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(largura <= 1, `Há ${largura} px de rolagem lateral em ${nome}`);
  assert.doesNotMatch(
    await principal.innerText(),
    /\b(?:IIS|SSE|JSON Schema|custo|limite inferior|folga relativa|perturbação|convergência|penalidade|solver|otimizador|milissegundos|CP-SAT|Redis)\b|\d+\s?ms\b|iis_restricao|capacidade_sala/i,
  );
}

async function entrarNoGuia(page) {
  if (await botao(page, "Abrir menu").isVisible()) await botao(page, "Abrir menu").click();
  await botao(page, "Modo guiado").click();
}

async function baixar(page, nome) {
  const esperando = page.waitForEvent("download", { timeout: 30000 });
  await botao(page, nome).click();
  const download = await esperando;
  assert.equal(await download.failure(), null);
  return fs.readFile(await download.path());
}

async function emBranco(page, contexto, monitor, base) {
  await page.goto(base);
  await page.getByRole("button", { name: "Começar em branco", disabled: false }).press("Enter");
  await tela(page, "Qual é a escola?", 1);
  assert.equal(await page.locator("#escola").inputValue(), "");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "escola");
  await page.locator("#escola").fill("Escola de teste");
  await page.locator("#ano").fill("2027");
  await botao(page, "Modo avançado").click();
  await tela(page, "O que falta para abrir no Modo avançado?");
  assert.equal(await botao(page, "Salvar backup").count(), 0);
  await botao(page, "Ver preparação").click();
  await tela(page, "Preparação");
  assert.equal(await page.getByRole("list", { name: "Fases da preparação" }).getByRole("listitem").count(), 6);
  await botao(page, "Projetos").click();
  await page.getByRole("heading", { name: "Em preparação" }).waitFor();
  await botao(page, "Continuar preparação").click();
  await page.getByRole("button", { name: /1 Escola e horários/ }).click();
  await page.getByRole("heading", { name: /Qual é a escola|Em quais dias/ }).waitFor();
  if (await page.locator("#escola").isVisible()) {
    assert.equal(await page.locator("#escola").inputValue(), "Escola de teste");
    await botao(page, "Continuar para dias e horários").click();
  }
  await tela(page, "Em quais dias e horários a escola funciona?", 1);
  assert.equal(await botao(page, "Continuar para turmas").isDisabled(), true);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await contexto.setOffline(true);
  await botao(page, "Marcar de segunda a sexta").click();
  await botao(page, "Manhã").click();
  await botao(page, "Adicionar turno").click();
  await botao(page, "Continuar para turmas").click();
  await tela(page, "Quais turmas a escola tem?", 2);
  await page.reload({ waitUntil: "domcontentloaded" });
  await tela(page, "Quais turmas a escola tem?", 2);
  await marcar(page, "Adicionar várias turmas da mesma série");
  await page.locator("#turma").fill("6º ano");
  await page.locator("#letras").fill("A, B");
  await page.locator("#alunos").fill("20");
  await marcar(page, "Criar uma sala própria para cada turma");
  await botao(page, "Adicionar turmas").click();
  await botao(page, "Continuar para disciplinas").click();
  await tela(page, "Quais disciplinas a escola oferece?", 3);
  assert.equal(await page.locator("#cor").getAttribute("type"), "color");
  assert.doesNotMatch(await page.getByRole("main").innerText(), /#[0-9a-f]{6}\b/i);
  await abrir(page, "Escolher no catálogo de disciplinas");
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 0);
  await marcar(page, /^Matemática /);
  await marcar(page, /^Arte /);
  await botao(page, "Adicionar disciplinas selecionadas").click();
  await page
    .getByRole("list", { name: "Disciplinas cadastradas" })
    .getByText(/Concentração/)
    .first()
    .waitFor();
  assert.doesNotMatch(await page.getByRole("main").innerText(), /#[0-9a-f]{6}\b/i);
  await botao(page, "Continuar para professores").click();
  await tela(page, "Quem ensina e quais disciplinas assume?", 3);
  await page.locator("#professor").fill("Docente de teste");
  await marcar(page, "Matemática");
  await marcar(page, "Arte");
  await botao(page, "Adicionar professor").click();
  await botao(page, "Continuar para as aulas de cada turma").click();
  await tela(page, /O que a turma 6º ano A tem na semana/, 4);
  const aulas = page.locator('input[id^="aulas-"]');
  assert.equal(await aulas.count(), 2);
  await aulas.first().fill("2");
  await aulas.last().fill("2");
  await botao(page, "Salvar e ir para a próxima turma").click();
  await tela(page, /O que a turma 6º ano B tem na semana/, 4);
  await abrir(page, "Copiar de outra turma");
  await page.locator("#copiar").selectOption({ label: "6º ano A" });
  assert.equal(await aulas.first().inputValue(), "");
  await botao(page, "Aplicar cópia para revisão").click();
  assert.equal(await aulas.first().inputValue(), "2");
  await botao(page, "Revisar preferências").click();
  await tela(page, "O que a escola prefere?", 5);
  const primeira = page.getByRole("checkbox").first();
  assert.equal(await primeira.isChecked(), true);
  await primeira.uncheck();
  await botao(page, "Modo avançado").click();
  await page.waitForURL(/\/projeto\/regras\/?$/);
  await entrarNoGuia(page);
  await tela(page, "O que a escola prefere?", 5);
  assert.equal(await primeira.isChecked(), false);
  await botao(page.getByRole("banner"), "Desfazer").click();
  assert.equal(await primeira.isChecked(), true);
  await botao(page, "Revisar preparação").click();
  await tela(page, "Revisar preparação", 6);
  assert.equal(await botao(page, "Gerar horários").isDisabled(), true);
  await page.getByText(/Gerar horários precisa de conexão/).waitFor();
  assert.ok(!monitor.requisicoes.some((r) => r.url.includes("/api/otimizacoes")));
  await contexto.setOffline(false);
  await botao(page, "Gerar horários").click();
  await page.getByRole("heading", { name: "Seus horários estão prontos." }).waitFor({ timeout: 90000 });
  await tela(page, "Resultado da geração");
  assert.ok(monitor.headersSse.length > 0);
}

async function conferirNoAvancado(page, [emUso, proposta]) {
  const ir = async (rota) => page.goto(new URL(`/projeto/${rota}/`, page.url()).href);
  const linha = (cenario) =>
    page
      .getByRole("list", { name: "Cenários do projeto" })
      .getByRole("listitem")
      .filter({ hasText: cenario.nome });
  const etiqueta = (cenario, texto) => linha(cenario).getByText(texto, { exact: true });
  await botao(page, "Modo avançado").click();
  await page.waitForURL(/\/projeto\/grade\/?$/);
  await ir("cenarios");
  await linha(proposta)
    .getByRole("link", { name: /Abrir na grade/ })
    .click();
  await page.waitForURL(/\/projeto\/grade\/?$/);
  await ir("cenarios");
  await etiqueta(proposta, "Em consulta").waitFor();
  await etiqueta(emUso, "Em uso").waitFor();
  assert.equal(await etiqueta(proposta, "Em uso").count(), 0);
  await botao(page, "Novo cenário").click();
  await page.locator("#cenario-copia").waitFor();
  assert.equal(await page.locator("#cenario-copia").inputValue(), emUso.id);
  await botao(page.getByRole("dialog"), "Cancelar").click();
  await ir("exportar");
  const versao = page.getByRole("combobox", { name: "Versão para exportar" });
  await versao.waitFor();
  assert.equal(await versao.inputValue(), emUso.id);
  const pdf = await PDFDocument.load(await baixar(page, "Baixar PDF"));
  assert.equal(pdf.getSubject(), `GeraTable · ${emUso.nome}`);
  await page.getByRole("tab", { name: "Excel" }).click();
  const planilha = new ExcelJS.Workbook();
  await planilha.xlsx.load(await baixar(page, "Baixar Excel (.xlsx)"));
  assert.equal(planilha.subject, `Cenário: ${emUso.nome}`);
  await versao.selectOption(proposta.id);
  await page.getByText(/versão que a escola não adotou/).waitFor();
  await planilha.xlsx.load(await baixar(page, "Baixar Excel (.xlsx)"));
  assert.equal(planilha.subject, `Cenário: ${proposta.nome}`);
  await ir("cenarios");
  await etiqueta(emUso, "Em uso").waitFor();
  const adotar = "Adotar esta versão";
  const dialogo = page.getByRole("dialog", { name: "Substituir os horários em uso?" });
  await botao(page, adotar).click();
  await botao(dialogo, "Cancelar").click();
  await etiqueta(emUso, "Em uso").waitFor();
  await botao(page, adotar).click();
  await botao(dialogo, adotar).click();
  await etiqueta(proposta, "Em uso").waitFor();
  await page.reload();
  await etiqueta(proposta, "Em uso").waitFor();
  assert.equal(await etiqueta(emUso, "Em uso").count(), 0);
  await ir("exportar");
  await versao.waitFor();
  assert.equal(await versao.inputValue(), proposta.id);
  await entrarNoGuia(page);
}

async function uso(page) {
  await botao(page, "Ver horários").click();
  await tela(page, "Horários por turma");
  await abrir(page, "Trocar duas aulas");
  const opcoes = page.locator("#primeira option");
  const antes = await opcoes.allTextContents();
  await page.locator("#primeira").selectOption({ index: 1 });
  const repetida = (await page.locator("#segunda option").allTextContents()).findIndex(
    (opcao, i) => i > 0 && opcao.startsWith(antes[1].split(" · ")[0]),
  );
  await page.locator("#segunda").selectOption({ index: repetida });
  await page.getByText(/Escolha outra combinação/).waitFor();
  assert.equal(await botao(page, "Confirmar troca").count(), 0);
  assert.deepEqual(await opcoes.allTextContents(), antes);
  const outra = (await page.locator("#segunda option").allTextContents()).findIndex(
    (opcao, i) => i > 0 && !opcao.startsWith(antes[1].split(" · ")[0]),
  );
  assert.ok(outra > 0);
  await page.locator("#segunda").selectOption({ index: outra });
  await botao(page, "Confirmar troca").click();
  assert.notDeepEqual(await opcoes.allTextContents(), antes);
  await botao(page.getByRole("banner"), "Desfazer").click();
  assert.deepEqual(await opcoes.allTextContents(), antes);
  await botao(page, "Exportar horários").click();
  await tela(page, "Exportar horários");
  assert.equal((await baixar(page, "Baixar PDF")).toString("ascii", 0, 4), "%PDF");
  await page.locator("#formato").selectOption("excel");
  assert.equal((await baixar(page, "Baixar Excel")).toString("ascii", 0, 2), "PK");
  await botao(page, "Projetos").click();
  await page
    .getByRole("button", { name: /^Abrir\b/ })
    .first()
    .click();
  await tela(page, "Horários da escola");
  assert.equal(await page.getByRole("list", { name: "Fases da preparação" }).count(), 0);
  assert.equal(await botao(page, "Abrir horários").count(), 1);
  const backup = async () => JSON.parse(await baixar(page, "Salvar backup"));
  const original = await backup();
  assert.equal(original.cenarios.length, 1);
  assert.equal(original.navegacao, undefined);
  assert.equal(original.entidades.salas.length, 2);
  await botao(page, "Preparar outra versão").click();
  await botao(page, "Gerar outra versão").click();
  const adotar = "Adotar esta versão";
  await botao(page, adotar).waitFor({ timeout: 90000 });
  await tela(page, "Resultado da geração");
  await botao(page, "Manter a versão atual").click();
  const segunda = await backup();
  assert.equal(segunda.cenarios.length, 2);
  assert.deepEqual(segunda.cenarios[0].resultado, original.cenarios[0].resultado);
  if (page.viewportSize().width >= 768) {
    await conferirNoAvancado(page, segunda.cenarios);
  } else {
    await botao(page, "Comparar versões").click();
    await botao(page, adotar).click();
    const dialogo = page.getByRole("dialog", { name: "Substituir os horários em uso?" });
    await dialogo.getByRole("button", { name: adotar }).click();
  }
  await tela(page, "Horários da escola");
  await page.getByText(/Última geração desta versão · Versão 2/).waitFor();
  await botao(page, "Ajustar").click();
  await abrir(page, "Corrigir nomes da escola ou dos professores");
  await page.locator("#escola").fill("Escola de teste revisada");
  await botao(page, "Salvar nomes").click();
  await tela(page, "Horários da escola");
  const renomeado = await backup();
  assert.equal(renomeado.projeto.nomeEscola, "Escola de teste revisada");
  assert.deepEqual(renomeado.cenarios, segunda.cenarios);

  // Mudar um dia com aulas não pode apagar a grade em uso, mesmo depois de reabrir o projeto.
  const dia = segunda.cenarios[1].resultado.alocacoes[0].dia;
  await botao(page, "Ajustar").click();
  await botao(page, "Dias e turnos").click();
  const retirado = page
    .getByRole("group", { name: "Dias letivos" })
    .getByRole("checkbox")
    .nth(dia - 1);
  const nomeDia = await retirado.evaluate((campo) => campo.labels[0].innerText.trim());
  await retirado.click();
  await page.getByRole("dialog").getByRole("button", { name: "Retirar dia" }).click();
  await botao(page, "Projetos").click();
  await page
    .getByRole("button", { name: /^Abrir\b/ })
    .first()
    .click();
  await tela(page, "Horários da escola");
  const salvo = JSON.parse(await baixar(page, "Salvar backup sem histórico"));
  assert.equal(salvo.historico, undefined);
  assert.ok(!salvo.calendario.diasLetivos.includes(dia));
  await page
    .locator("[data-aviso]")
    .getByText(/horários anteriores aos ajustes ficam só neste navegador/)
    .waitFor();
  await botao(page, "Fechar aviso").click();
  await botao(page, "Ajustar").click();
  await page.getByText(/gere e adote uma nova versão/).waitFor();
  assert.equal(await botao(page, "Trocar duas aulas nos horários").count(), 0);
  await botao(page, "Voltar").click();
  await botao(page, "Abrir horários").click();
  await tela(page, "Horários por turma");
  await page.getByText(/Consulta dos horários anteriores/).waitFor();
  assert.equal(
    (await page.getByRole("columnheader").count()) === 6 ||
      (await page.getByRole("heading", { level: 2, name: /Manhã/ }).count()) === 5,
    true,
  );

  // A planilha reproduz a versão preservada. O backup deve continuar com o calendário ajustado.
  await botao(page, "Modo avançado").click();
  await page.waitForURL(/\/projeto\/grade\/?$/);
  await page.goto(new URL("/projeto/cenarios/", page.url()).href);
  await page.getByText(/A grade e a comparação usam os cadastros atuais/).waitFor();
  await page.getByRole("link", { name: "Central de Exportação" }).click();
  await page.getByText(/Estes horários usam os cadastros anteriores/).waitFor();
  await page.getByRole("tab", { name: "Excel" }).click();
  const livro = new ExcelJS.Workbook();
  await livro.xlsx.load(await baixar(page, "Baixar Excel (.xlsx)"));
  const aulas = livro.getWorksheet("Base Plana (Dados)");
  assert.equal(aulas.rowCount - 1, segunda.cenarios[1].resultado.alocacoes.length);
  assert.ok(aulas.getColumn(1).values.includes(nomeDia));
  await page.getByRole("tab", { name: "Backup .grade.json" }).click();
  await page.getByText(/horários anteriores aos ajustes ficam só neste navegador/).waitFor();
  const portatil = JSON.parse(await baixar(page, "Salvar Backup (.grade.json)"));
  assert.deepEqual(portatil, salvo);
  await page.goto(new URL("/projeto/", page.url()).href);
  const resumo = page.getByRole("region", { name: "Situação da grade" });
  await resumo.getByText("Completa", { exact: true }).waitFor();
  await resumo.getByRole("link", { name: /Consultar horários anteriores aos ajustes/ }).click();
  await page.getByText(/Consulta dos horários anteriores/).waitFor();
}

async function salasERascunho(page, base) {
  page.setDefaultTimeout(10000);
  await page.goto(base);
  await botao(page, "Começar em branco").tap();
  await botao(page, "Continuar para dias e horários").tap();
  await page.getByText("Confira estes campos").waitFor();
  await page.waitForFunction(() => document.activeElement?.id === "escola");
  await botao(page, "Informar depois").tap();
  await marcar(page, "Segunda-feira");
  await botao(page, "Tarde").tap();
  await botao(page, "Adicionar turno").tap();
  await botao(page, "Continuar para turmas").tap();
  await page.locator("#turma").fill("Turma de teste");
  await botao(page, "Voltar").tap();
  await botao(page.getByRole("dialog"), "Cancelar").tap();
  assert.equal(await page.locator("#turma").inputValue(), "Turma de teste");
  await page.locator("#alunos").fill("20");
  await botao(page, "Adicionar turma").tap();
  await botao(page, "Continuar para salas").tap();
  await tela(page, "Salas e outros espaços", 2);
  await page.locator("#sala").fill("Sala de teste");
  await page.locator("#capacidade").fill("25");
  await botao(page, "Adicionar espaço").tap();
  await page.locator('select[id^="sala-"]').selectOption({ index: 1 });
  await botao(page, "Voltar à preparação").tap();
  await tela(page, "Preparação");
  await botao(page, "Projetos").tap();
  await botao(page, "Excluir").tap();
  const janela = page.getByRole("dialog");
  assert.match(await janela.innerText(), /ainda não tem backup portátil/);
  await botao(janela, "Excluir rascunho").tap();
  await janela.waitFor({ state: "hidden" });
  await page.reload();
  await page.getByRole("button", { name: "Começar em branco", disabled: false }).waitFor();
  assert.equal(await botao(page, "Continuar preparação").count(), 0);
}

function fluxosGuiados({
  BASE,
  desktop,
  celularPequeno,
  importarProjeto,
  lerCenario,
  lerResultado,
  ajustarLimite,
  desabilitarFileSystemAccess,
}) {
  const caminho = async (page, contexto, monitor) => {
    page.setDefaultTimeout(10000);
    await desabilitarFileSystemAccess(page);
    await emBranco(page, contexto, monitor, BASE);
    await uso(page);
  };
  const conflito = async (page, _contexto, monitor) => {
    page.setDefaultTimeout(10000);
    await importarProjeto(page, ajustarLimite(lerCenario("06_"), 20), "conflito-teste.grade.json");
    await entrarNoGuia(page);
    await tela(page, "Preparação");
    await botao(page, "Próximo passo · Revisão").click();
    await botao(page, "Gerar horários").click();
    const erro = page.getByRole("heading", { name: "Estas condições não podem ser atendidas juntas." });
    await erro.waitFor({ timeout: 90000 });
    await tela(page, "Resultado da geração");
    assert.equal(await botao(page, "Ver horários").count(), 0);
    await botao(page, "Passar para prioridade média").first().click();
    await tela(page, "Revisar preparação", 6);
    await botao(page, "Gerar horários").click();
    await botao(page, "Ver horários").waitFor({ timeout: 90000 });
    assert.equal(await erro.count(), 0);
    assert.ok(monitor.headersSse.length >= 2);
  };
  const parcial = async (page, _contexto, monitor) => {
    page.setDefaultTimeout(10000);
    const projeto = lerResultado(1);
    // Deixe uma aula sem horário, sem criar conflito de carga mínima ou quebrar uma aula dupla.
    for (const p of projeto.entidades.professores) p.cargaSemanalMinima = 0;
    const cenario = projeto.cenarios[0];
    const alternativa = { ...structuredClone(cenario), id: "alternativa", nome: "Proposta completa" };
    const evento = projeto.matrizCurricular.find((a) => a.modoGeminacao === "livre");
    const i = cenario.resultado.alocacoes.findIndex((a) => a.idEvento === evento.id);
    assert.ok(i >= 0);
    cenario.resultado.alocacoes.splice(i, 1);
    await importarProjeto(page, projeto, "parcial-de-teste.grade.json");
    await entrarNoGuia(page);
    await tela(page, "Resultado da geração");
    await page.getByText(/Ficou 1 aula sem horário/).waitFor();
    assert.equal(await botao(page, "Abrir horários").count(), 0);
    const aceitar = "Usar horários incompletos";
    // A retirada abriu um intervalo que excede o máximo da escola. Uma confirmação não pode liberá-lo.
    await page.getByText("Há condições obrigatórias a rever.").waitFor();
    assert.equal(await botao(page, aceitar).count(), 0);
    projeto.restricoes.globais.janelasProfessores.rigor = "preferencial";
    delete projeto.restricoes.globais.janelasProfessores.limiteJanelasPorDia;
    projeto.cenarios.push(alternativa);
    await importarProjeto(page, projeto, "parcial-sem-conflito.grade.json");
    await entrarNoGuia(page);
    await tela(page, "Resultado da geração");
    await botao(page, aceitar).click();
    await botao(page.getByRole("dialog"), aceitar).click();
    await tela(page, "Horários da escola");
    await page.getByRole("heading", { name: "Horários incompletos" }).waitFor();
    await botao(page, "Abrir horários").click();
    await tela(page, "Horários por turma");
    await page.getByText(/Horários incompletos ·/).waitFor();
    await botao(page, "Modo avançado").click();
    await page.waitForURL(/\/projeto\/grade\/?$/);
    if (await botao(page, "Fechar menu").isVisible()) await botao(page, "Fechar menu").click();
    const seletor = page.getByRole("combobox", { name: "Cenário ativo" });
    await seletor.selectOption(alternativa.id);
    await page.reload();
    await seletor.waitFor();
    assert.equal(await seletor.inputValue(), alternativa.id);
    await page.goto(BASE + "/projeto/exportar/");
    const versao = page.getByRole("combobox", { name: "Versão para exportar" });
    await versao.waitFor();
    assert.equal(await versao.inputValue(), cenario.id);
    await page.goto(BASE + "/projeto/");
    const resumo = page.getByRole("region", { name: "Situação da grade" });
    await resumo.getByText("Em montagem", { exact: true }).waitFor();
    await resumo.getByText(`Em uso · ${cenario.nome}`, { exact: true }).waitFor();
    assert.equal(await resumo.getByText("Exportar os horários").count(), 0);
    await resumo.getByRole("link", { name: /Encaixar 1 aula/ }).click();
    await seletor.waitFor();
    assert.equal(await seletor.inputValue(), cenario.id);
    await page.getByRole("region", { name: "Bancada de não alocadas" }).waitFor();
    assert.ok(!monitor.requisicoes.some((r) => r.url.includes("/api/otimizacoes")));
  };
  const retomar = async (page, _contexto, monitor) => {
    page.setDefaultTimeout(15000);
    await importarProjeto(page, ajustarLimite(lerCenario("02_"), 90), "retomada-guiada.grade.json");
    await botao(page, "Revisar no Modo guiado").click();
    await botao(page, "Próximo passo · Revisão").click();
    await botao(page, "Gerar horários").click();
    await tela(page, "Gerando horários", 6);
    const painel = page.locator("[data-estado-otimizacao]");
    const desabilitado = botao(page, "Parar a geração");
    await desabilitado.waitFor();
    assert.equal(await desabilitado.isDisabled(), true);
    const proposta = painel.getByText("Já temos horários possíveis.", { exact: true });
    await proposta.waitFor({ timeout: 60000 });
    assert.match(await painel.innerText(), /1 minuto e 30 segundos/);
    assert.doesNotMatch(await painel.innerText(), /%|custo|folga|perturbação|milissegundos|\d+\s?ms\b/i);
    assert.equal(await painel.locator("svg[role=img]").count(), 0);
    await page.reload({ waitUntil: "domcontentloaded" });
    await tela(page, "Gerando horários", 6);
    await proposta.waitFor();
    const parada = page.waitForResponse(
      (resp) =>
        /\/api\/otimizacoes\/[^/]+\/parar$/.test(new URL(resp.url()).pathname) &&
        resp.request().method() === "POST",
    );
    await botao(page, "Parar e usar o melhor resultado até aqui").click();
    assert.ok((await parada).ok());
    await botao(page, "Ver horários").waitFor({ timeout: 60000 });
    await page
      .getByText(/Você pediu para parar/)
      .first()
      .waitFor();
    assert.equal(
      monitor.requisicoes.filter((r) => r.metodo === "POST" && r.url.endsWith("/api/otimizacoes")).length,
      1,
    );
    assert.ok(monitor.headersSse.every((h) => h["x-token-otimizacao"]));
  };
  // O executor só inicia o trabalhador depois deste teste. Assim não disputamos a fila com o motor.
  if (process.env.E2E_SEM_TRABALHADOR === "1") {
    const cancelarNaFila = async (page) => {
      page.setDefaultTimeout(15000);
      await importarProjeto(page, lerCenario("01_"), "fila-de-teste.grade.json");
      await botao(page, "Revisar no Modo guiado").click();
      await botao(page, "Próximo passo · Revisão").click();
      for (const acao of ["Gerar horários", "Tentar de novo"]) {
        // Aceitar o segundo pedido da mesma origem comprova a liberação da trava do primeiro.
        const pedido = page.waitForResponse(
          (r) => r.url().endsWith("/api/otimizacoes") && r.request().method() === "POST",
        );
        await botao(page, acao).click();
        assert.equal((await pedido).status(), 202);
        const fila = page.locator('[data-estado-otimizacao="enfileirada"]');
        await botao(fila, "Cancelar pedido").waitFor();
        assert.doesNotMatch(await fila.innerText(), /melhor resultado|guardar a proposta/i);
        const parada = page.waitForResponse((r) => r.url().endsWith("/parar") && r.request().method() === "POST");
        await botao(fila, "Cancelar pedido").click();
        assert.equal((await parada).status(), 202);
        await page.getByText("Pedido cancelado na fila.", { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => sessionStorage.getItem("geratable:otimizacao-ativa")), null);
      }
    };
    return [["fluxo22-fila-guiado", celularPequeno, cancelarNaFila]];
  }
  return [
    ["fluxo17-guiado", desktop, caminho],
    ["fluxo17-guiado", celularPequeno, caminho],
    ["fluxo18-conflito-guiado", celularPequeno, conflito],
    ["fluxo19-salas-guiado", celularPequeno, (page) => salasERascunho(page, BASE)],
    ["fluxo20-parcial-guiado", celularPequeno, parcial],
    ["fluxo20-parcial-guiado", desktop, parcial],
    ["fluxo21-retomada-guiado", celularPequeno, retomar],
  ];
}

module.exports = { fluxosGuiados };
