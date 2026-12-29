// Testes reais da pasta de trabalho Excel (.xlsx) com fórmulas OOXML, abas e mesclagens.
import ExcelJS from "exceljs";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import { criarConfiguracaoPadrao } from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import type { ConfiguracaoExportacao } from "../dominio/exportacao/tipos";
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
    const config = criarConfiguracaoPadrao(projeto);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
    const inicio = performance.now();
    const bytes = await gerarPlanilhaExportacao(preparada);
    const duracao = performance.now() - inicio;
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 2))).toBe("PK");
    const workbook = await abrir(bytes);
    const nomes = workbook.worksheets.map((s) => s.name);
    expect(nomes).toContain("Resumo e Lotação");
    expect(nomes).toContain("Turmas");
    expect(nomes).toContain("Professores");
    expect(nomes).toContain("Salas e Recursos");
    expect(nomes).toContain("Base Plana (Dados)");
    expect(nomes.some((nome) => nome.startsWith("Quadro Geral - "))).toBe(true);

    const arquivosZip = unzipSync(bytes);
    const workbookXml = strFromU8(arquivosZip["xl/workbook.xml"]!);
    expect(workbookXml).toContain('fullCalcOnLoad="1"');
    const xmlPlanilhas = Object.entries(arquivosZip)
      .filter(([nome]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(nome))
      .map(([, conteudo]) => strFromU8(conteudo))
      .join("\n");
    expect(xmlPlanilhas).toMatch(
      /<f>COUNTIF\(&apos;Base Plana \(Dados\)&apos;!\$H\$2:\$H\$\d+,/,
    );
    expect(xmlPlanilhas).not.toMatch(/<f>[^<]*(CONT\.SE|SOMA\()/);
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
    expect(base.rowCount).toBe(1 + preparada.planilha.basePlana.length);
    expect(base.model.merges ?? []).toEqual([]);
    expect(base.autoFilter).toBeTruthy();
    expect(base.views?.[0]).toMatchObject({ state: "frozen", ySplit: 1 });

    const resumo = workbook.getWorksheet("Resumo e Lotação")!;
    const formulas = formulasDaAba(resumo);
    expect(formulas.some((f) => f.startsWith("COUNTIF('Base Plana (Dados)'!$H$2:$H$"))).toBe(true);
    expect(formulas.some((f) => f.startsWith("SUM("))).toBe(true);
    expect(formulas.some((f) => f.includes("CONT.SE") || f.includes("SOMA("))).toBe(false);
    expect(formulas.some((f) => f.includes("'Base Plana (Dados)'!"))).toBe(true);
    const celulaFormula = resumo
      .getRow(3)
      .getCell(4).value as ExcelJS.CellFormulaValue;
    expect(celulaFormula.formula).toContain("COUNTIF");
    expect(typeof celulaFormula.result).toBe("number");

    const turmas = workbook.getWorksheet("Turmas")!;
    expect((turmas.model.merges ?? []).length).toBeGreaterThan(0);

    const quadro = workbook.worksheets.find((s) => s.name.startsWith("Quadro Geral - "))!;
    expect(quadro.pageSetup.orientation).toBe("landscape");
    expect(quadro.pageSetup.fitToPage).toBe(true);
    expect(quadro.pageSetup.fitToWidth).toBe(1);
    expect(quadro.views?.[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 2 });
    expect((quadro.model.merges ?? []).length).toBeGreaterThan(0);

    console.log(
      `EXPORTACAO_XLSX_MS=${duracao.toFixed(1)} BYTES=${bytes.byteLength} ABAS=${nomes.length} LINHAS_BASE=${preparada.planilha.basePlana.length}`,
    );
  }, 60_000);

  it("a grade do professor diz a turma sem repetir o nome dele, e ocultar os professores vale na aba Turmas", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const config = criarConfiguracaoPadrao(projeto);
    const gerar = async (ocultarProfessores: boolean) => {
      const detalhes = { ...config.detalhes, ocultarProfessores };
      const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, { ...config, detalhes });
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

  it("aceita modo econômico P&B e abas individuais por turma/professor em escola menor", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const config: ConfiguracaoExportacao = {
      ...criarConfiguracaoPadrao(projeto),
      estilo: "monocromatico",
      excel: { abasIndividuais: true },
    };
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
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
