// Testes reais da pasta de trabalho Excel (.xlsx) com fórmulas OOXML, abas e mesclagens.
import ExcelJS from "exceljs";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import { CONFIGURACAO_PADRAO } from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import { gerarPlanilhaExportacao } from "../servicos/exportacao/planilha";

async function abrir(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  return workbook;
}

function formulasDaAba(sheet: ExcelJS.Worksheet): string[] {
  const formulas: string[] = [];
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      const valor = cell.value;
      if (valor && typeof valor === "object" && "formula" in valor) {
        formulas.push(String(valor.formula));
      }
    });
  });
  return formulas;
}

function textosDaAba(sheet: ExcelJS.Worksheet): string[] {
  const textos: string[] = [];
  sheet.eachRow((row) => row.eachCell((cell) => textos.push(cell.text)));
  return textos;
}

describe("geração da pasta de trabalho Excel", () => {
  it("gera o Cenário 05 com todas as abas, fórmulas nativas, painéis congelados e Base Plana sem mesclagens", async () => {
    const { projeto } = projetoComResultado(5, 0);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    const inicio = performance.now();
    const bytes = await gerarPlanilhaExportacao(preparada);
    const duracao = performance.now() - inicio;
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 2))).toBe("PK");
    const workbook = await abrir(bytes);
    const nomes = workbook.worksheets.map((s) => s.name);
    expect(nomes).toEqual([
      "Resumo e Lotação",
      ...projeto.calendario.turnos.map(({ nome }) => `Quadro Geral - ${nome}`),
      "Turmas",
      "Professores",
      "Base Plana (Dados)",
    ]);

    const arquivosZip = unzipSync(bytes);
    const workbookXml = strFromU8(arquivosZip["xl/workbook.xml"]!);
    expect(workbookXml).toContain('fullCalcOnLoad="1"');
    const xmlPlanilhas = Object.entries(arquivosZip)
      .filter(([nome]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(nome))
      .map(([, conteudo]) => strFromU8(conteudo))
      .join("\n");
    expect(xmlPlanilhas).toMatch(/<f>SUM\(D3:D\d+\)/);
    expect(xmlPlanilhas).not.toMatch(/<f>[^<]*(MÁXIMO|SOMA\()/);
    const quebrasPagina = [...xmlPlanilhas.matchAll(/<rowBreaks\b[^>]*count="(\d+)"/g)].reduce(
      (soma, encontro) => soma + Number(encontro[1] ?? 0),
      0,
    );
    expect(quebrasPagina).toBeGreaterThanOrEqual(2);

    const base = workbook.getWorksheet("Base Plana (Dados)")!;
    const cabecalho = (base.getRow(1).values as unknown[]).slice(1);
    expect(cabecalho).toEqual([
      "Dia",
      "Turno",
      "Tempo",
      "Inicio",
      "Fim",
      "Turma",
      "Disciplina",
      "Professor",
      "Sala",
      "Travada",
    ]);
    expect(base.rowCount).toBe(1 + preparada.basePlana.length);
    expect(base.model.merges ?? []).toEqual([]);
    expect(base.autoFilter).toBeTruthy();
    expect(base.views?.[0]).toMatchObject({ state: "frozen", ySplit: 1 });

    const resumo = workbook.getWorksheet("Resumo e Lotação")!;
    const formulas = formulasDaAba(resumo);
    expect(formulas.some((f) => f.startsWith("SUM("))).toBe(true);
    expect(formulas.some((f) => f.startsWith("MAX("))).toBe(true);
    // O total gravado é o que a fórmula dá: quem abre sem recalcular lê o mesmo número.
    const linhaDosTotais = preparada.professores.length + 3;
    expect(resumo.getCell(`A${linhaDosTotais}`).text).toBe("TOTAIS");
    expect((resumo.getCell(`D${linhaDosTotais}`).value as ExcelJS.CellFormulaValue).result).toBe(
      preparada.professores.reduce((soma, { aulasAlocadas }) => soma + aulasAlocadas, 0),
    );

    const turmas = workbook.getWorksheet("Turmas")!;
    expect((turmas.model.merges ?? []).length).toBeGreaterThan(0);
    // Uma aula de um tempo com professor e sala cabe inteira na linha dela.
    let comTresLinhas = 0;
    turmas.eachRow((linha) =>
      linha.eachCell((celula) => {
        const textos = celula.text.split("\n").length;
        if (celula.isMerged || textos < 3) return;
        comTresLinhas += 1;
        expect(linha.height).toBeGreaterThanOrEqual(textos * 11);
      }),
    );
    expect(comTresLinhas).toBeGreaterThan(0);
    // No rodapé, "&P" é o número da página: a palavra "Página" não pode vir colada em "&".
    for (const aba of workbook.worksheets) expect(aba.headerFooter.oddFooter).toContain("&CPágina &P de &N");

    const quadro = workbook.worksheets.find((s) => s.name.startsWith("Quadro Geral - "))!;
    expect(quadro.pageSetup.orientation).toBe("landscape");
    expect(quadro.pageSetup.fitToPage).toBe(true);
    expect(quadro.pageSetup.fitToWidth).toBe(1);
    expect(quadro.views?.[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 2 });
    expect((quadro.model.merges ?? []).length).toBeGreaterThan(0);

    console.log(
      `EXPORTACAO_XLSX_MS=${duracao.toFixed(1)} BYTES=${bytes.byteLength} ABAS=${nomes.length} LINHAS_BASE=${preparada.basePlana.length}`,
    );
  }, 60_000);

  it("a grade do professor diz a turma sem repetir o nome dele, e ocultar os professores vale na aba Turmas", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const gerar = async (ocultarProfessores: boolean) => {
      const detalhes = { ...CONFIGURACAO_PADRAO.detalhes, ocultarProfessores };
      const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, { ...CONFIGURACAO_PADRAO, detalhes });
      return abrir(await gerarPlanilhaExportacao(preparada));
    };
    const professores = projeto.entidades.professores.map(({ nome }) => nome);
    const turmas = projeto.entidades.turmas.map(({ nome }) => nome);
    const cita = (textos: string[], nomes: string[]) => textos.some((texto) => nomes.some((nome) => texto.includes(nome)));

    const comNomes = await gerar(false);
    const doProfessor = textosDaAba(comNomes.getWorksheet("Professores")!);
    expect(cita(doProfessor, turmas)).toBe(true);
    // O nome só aparece no título da grade; dentro das aulas, com quebra de linha, ele seria repetição.
    const aulas = doProfessor.filter((texto) => texto.includes("\n"));
    expect(aulas.length).toBeGreaterThan(0);
    expect(cita(aulas, professores)).toBe(false);
    expect(cita(textosDaAba(comNomes.getWorksheet("Turmas")!), professores)).toBe(true);

    const semNomes = await gerar(true);
    expect(cita(textosDaAba(semNomes.getWorksheet("Turmas")!), professores)).toBe(false);
    for (const aba of ["Resumo e Lotação", "Professores", "Base Plana (Dados)"]) {
      expect(cita(textosDaAba(semNomes.getWorksheet(aba)!), professores), aba).toBe(true);
    }
  }, 60_000);

  it("conta as aulas de cada pessoa mesmo com nomes iguais, e nenhuma some quando há choque", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const { professores, turmas } = projeto.entidades;
    for (const professor of professores.slice(0, 3)) professor.nome = "Docente a definir";
    const [quem] = professores;
    projeto.matrizCurricular[0]!.idProfessores.push(professores[4]!.id);
    for (const evento of projeto.matrizCurricular.slice(1, 8)) evento.idProfessores = [quem!.id];
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    const livro = await abrir(await gerarPlanilhaExportacao(preparada));
    const resumo = livro.getWorksheet("Resumo e Lotação")!;
    const { alocacoes } = projeto.cenarios[0]!.resultado!;
    professores.forEach(({ id, nome }, indice) => {
      const eventos = projeto.matrizCurricular.filter(({ idProfessores }) => idProfessores.includes(id)).map((e) => e.id);
      expect(resumo.getCell(`A${indice + 3}`).text).toBe(nome);
      expect(resumo.getCell(`D${indice + 3}`).value).toBe(alocacoes.filter((aula) => eventos.includes(aula.idEvento)).length);
    });
    const emChoque = textosDaAba(livro.getWorksheet("Professores")!).filter((texto) => texto.includes("\n+ "));
    expect(emChoque.length).toBeGreaterThan(0);
    for (const texto of emChoque) expect(turmas.filter(({ nome }) => texto.includes(nome)).length).toBeGreaterThan(1);
  }, 60_000);

  it("dá uma aba a cada nome, mesmo aos que o Excel recusa", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const [primeiro, segundo] = projeto.entidades.professores;
    primeiro!.nome = "João Aparecido dos Santos Sant'Ana";
    segundo!.nome = "'d'Ávila'";
    projeto.entidades.turmas[0]!.nome = "History";
    projeto.calendario.turnos[0]!.nome = "Manhã d'Oeste";
    const config = { ...CONFIGURACAO_PADRAO, excel: { abasIndividuais: true } };
    const bytes = await gerarPlanilhaExportacao(prepararExportacao(projeto, projeto.cenarios[0]!.id, config));
    const nomes = (await abrir(bytes)).worksheets.map(({ name }) => name);
    expect(nomes).toContain("João Aparecido dos Santos Sant’");
    expect(nomes).toContain("’d’Ávila’");
    expect(nomes).toContain("History (2)");
    expect(nomes).toContain("Quadro Geral - Manhã d’Oeste");
    // Nas referências do livro, o apóstrofo reto só aparece em volta do nome da aba.
    const referencias = strFromU8(unzipSync(bytes)["xl/workbook.xml"]!).match(/<definedName [^>]*>[^<]*/g)!;
    for (const referencia of referencias) expect(referencia.match(/&apos;|'/g)).toHaveLength(2);
  }, 60_000);

  it("a linha cresce com o texto que quebra dentro da célula", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const nome = "Língua Portuguesa, Produção Textual e Literatura Brasileira Contemporânea";
    for (const disciplina of projeto.entidades.disciplinas) disciplina.nome = nome;
    const config = {
      ...CONFIGURACAO_PADRAO,
      detalhes: { ...CONFIGURACAO_PADRAO.detalhes, disciplina: "nome" as const },
    };
    const livro = await abrir(await gerarPlanilhaExportacao(prepararExportacao(projeto, projeto.cenarios[0]!.id, config)));
    let conferidas = 0;
    livro.getWorksheet("Turmas")!.eachRow((linha) =>
      linha.eachCell((celula) => {
        if (celula.isMerged || !celula.text.startsWith(nome)) return;
        conferidas += 1;
        expect(linha.height).toBeGreaterThanOrEqual(4 * 11);
      }),
    );
    expect(conferidas).toBeGreaterThan(0);
  }, 60_000);

  it.each([
    ["uma aba só", false],
    ["uma aba para cada", true],
  ])("sem turma nem professor no filtro, a aba deles diz isso: %s", async (_, abasIndividuais) => {
    const { projeto } = projetoComResultado(1, 0);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, {
      ...CONFIGURACAO_PADRAO,
      excel: { abasIndividuais },
      filtros: { ...CONFIGURACAO_PADRAO.filtros, turmas: [], professores: [] },
    });
    const { worksheets } = await abrir(await gerarPlanilhaExportacao(preparada));
    expect(worksheets.map(({ name }) => name)).toEqual([
      "Resumo e Lotação",
      "Turmas",
      "Professores",
      "Base Plana (Dados)",
    ]);
    expect(worksheets.slice(1, 3).map((aba) => [...new Set(textosDaAba(aba))])).toEqual([
      ["Nenhuma turma no filtro atual."],
      ["Nenhum docente no filtro atual."],
    ]);
  });

  it("aceita modo econômico P&B e abas individuais por turma/professor em escola menor", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, {
      ...CONFIGURACAO_PADRAO,
      estilo: "monocromatico",
      excel: { abasIndividuais: true },
    });
    const bytes = await gerarPlanilhaExportacao(preparada);
    const workbook = await abrir(bytes);
    const nomes = workbook.worksheets.map((s) => s.name);
    expect(nomes.length).toBeGreaterThan(6);
    for (const nome of nomes) expect(nome.length).toBeLessThanOrEqual(31);
    expect(new Set(nomes.map((n) => n.toLowerCase())).size).toBe(nomes.length);
    const base = workbook.getWorksheet("Base Plana (Dados)")!;
    expect(base.model.merges ?? []).toEqual([]);
    const resumo = workbook.getWorksheet("Resumo e Lotação")!;
    const cabecalho = resumo.getRow(2).getCell(1);
    expect(cabecalho.fill).toMatchObject({ fgColor: { argb: "FF3F3F3F" } });
  }, 60_000);
});
