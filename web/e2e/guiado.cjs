// Mesmo navegador, contrato, serviço de geração e monitor de rede dos demais fluxos.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

const botao = (page, name) => page.getByRole("button", { name, exact: true });
const marcar = (page, name) => page.getByRole("checkbox", { name, exact: true }).check();
const abrir = (page, texto) => page.locator("summary").filter({ hasText: texto }).click();

async function tela(page, nome, fase) {
  const titulo = page.getByRole("heading", { level: 1, name: nome, exact: true });
  await titulo.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches("h1"));
  const principal = page.getByRole("main");
  const fases = principal.getByRole("list", { name: "Fases da preparação" });
  if (fase) {
    assert.equal(await fases.getByRole("listitem").count(), 6);
    assert.equal(await fases.locator('[aria-current="step"]').count(), 1);
    assert.match(await fases.locator('[aria-current="step"]').innerText(), new RegExp(`^${fase}`));
  }
  const largura = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(largura <= 1, `Há ${largura} px de rolagem lateral em ${nome}`);
  assert.doesNotMatch(await principal.innerText(), /\b(?:IIS|SSE|JSON Schema|custo|limite inferior|folga relativa|perturbação|convergência|penalidade|solver|otimizador|milissegundos|CP-SAT|Redis)\b|\d+\s?ms\b|iis_restricao|capacidade_sala/i);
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
  await abrir(page, "Escolher no catálogo de disciplinas");
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 0);
  await marcar(page, /^Matemática /);
  await marcar(page, /^Arte /);
  await botao(page, "Adicionar disciplinas selecionadas").click();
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

async function uso(page) {
  await botao(page, "Ver horários").click();
  await tela(page, "Horários por turma");
  await abrir(page, "Trocar duas aulas");
  const opcoes = page.locator("#primeira option");
  const antes = await opcoes.allTextContents();
  await page.locator("#primeira").selectOption({ index: 1 });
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
  await page.getByRole("button", { name: /^Abrir\b/ }).first().click();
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
  await botao(page, "Comparar versões").click();
  await botao(page, adotar).click();
  const dialogo = page.getByRole("dialog", { name: "Substituir os horários em uso?" });
  await dialogo.getByRole("button", { name: adotar }).click();
  await tela(page, "Horários da escola");
  await page.getByText(/Última geração desta versão · Versão 2/).waitFor();
}

function fluxosGuiados({ BASE, desktop, celularPequeno, importarProjeto, lerCenario, ajustarLimite, desabilitarFileSystemAccess }) {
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
  return [
    ["fluxo17-guiado", desktop, caminho],
    ["fluxo17-guiado", celularPequeno, caminho],
    ["fluxo18-conflito-guiado", celularPequeno, conflito],
  ];
}

module.exports = { fluxosGuiados };
