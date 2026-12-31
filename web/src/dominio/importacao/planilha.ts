// Módulo isolado de ExcelJS: leitura e geração de .xlsx. Importar apenas dinamicamente na UI.
import ExcelJS from "exceljs";
import { montarAba, type AbaPlanilha, type LinhaPlanilha } from "./codificacao";
import { CAMPOS_POR_CATEGORIA, CATEGORIAS, type CategoriaImportacao } from "./sinonimos";

/** Uma escola pequena, com os campos na ordem em que o cadastro os apresenta. */
const LINHAS_DO_MODELO: Record<CategoriaImportacao, string[][]> = {
  Disciplinas: [
    ["Língua Portuguesa", "LP", "Alta", "#FDE8E4"],
    ["Matemática", "MAT", "Alta", "#E6EEFB"],
    ["Ciências", "CIE", "Média", "#E3F3E8"],
  ],
  Salas: [
    ["Sala 101", "Sala regular", "30", "Unidade Principal"],
    ["Laboratório de Ciências", "Laboratório", "32", "Unidade Principal"],
  ],
  Turmas: [["6º Ano A", "6º ano", "Fundamental II", "Manhã", "Unidade Principal", "30", "Sala 101", ""]],
  Professores: [
    ["Ana Souza", "Língua Portuguesa; Matemática", "0", "30", "5", "5", "5"],
    ["Bruno Lima", "Matemática; Ciências", "0", "24", "5", "3", "5"],
  ],
  Matriz: [
    ["Língua Portuguesa", "6º Ano A", "Ana Souza", "5", "Sala base", "Se possível", "2;2;1", "Não", "2"],
    ["Matemática", "6º Ano A", "Ana Souza", "5", "Sala base", "Se possível", "2;2;1", "Não", "2"],
    ["Ciências", "6º Ano A", "Bruno Lima", "3", "Laboratório de Ciências", "Tanto faz", "", "", "1"],
  ],
};

const INSTRUCOES = [
  ["Aba", "Campo", "Exemplo", "Observação"],
  ["Matriz", "", "", "Em um projeto novo, basta ela: as abas que faltarem são preenchidas com o que ela cita."],
  ["Disciplinas", "Cor", "#E6EEFB", "Em branco, a próxima cor da paleta."],
  ["Turmas", "Segmento", "Fundamental II", "Fundamental I, Fundamental II, Ensino Médio, Médio Integral ou EJA."],
  ["Turmas", "Turno", "Manhã", "Em um projeto que já existe, precisa estar no calendário."],
  ["Professores", "Disciplinas", "Língua Portuguesa; Matemática", "Separe os itens de uma lista por ponto e vírgula."],
  ["Matriz", "Turmas", "6º Ano A; 6º Ano B", "Turmas na mesma linha têm a aula juntas."],
  ["Matriz", "Sala", "Laboratório de Ciências", "Sala base, Qualquer sala, o nome de uma sala ou o de um grupo já cadastrado."],
  ["Matriz", "Aulas geminadas", "Se possível", "Tanto faz, Se possível, Sempre ou Nunca."],
  ["Matriz", "Blocos", "2;2;1", "A soma precisa dar as aulas por semana."],
];

export async function gerarPlanilhaModeloXlsx(): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "GeraTable";
  workbook.title = "Planilha modelo de importação";
  const abas = CATEGORIAS.map((categoria): [nome: string, linhas: string[][]] => {
    const linhas = LINHAS_DO_MODELO[categoria];
    const campos = CAMPOS_POR_CATEGORIA[categoria].slice(0, linhas[0]!.length);
    return [categoria, [campos.map(({ rotulo }) => rotulo), ...linhas]];
  });
  for (const [nome, linhas] of [...abas, ["Exemplos", INSTRUCOES] as const]) {
    const sheet = workbook.addWorksheet(nome, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.addRows(linhas);
    sheet.columns.forEach((coluna, i) => {
      coluna.width = Math.min(70, Math.max(...linhas.map((linha) => linha[i]!.length)) + 4);
      coluna.alignment = { vertical: "top", wrapText: true };
    });
    const cabecalho = sheet.getRow(1);
    cabecalho.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cabecalho.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF008241" } };
    cabecalho.alignment = { vertical: "middle", horizontal: "left" };
    cabecalho.height = 24;
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: linhas[0]!.length } };
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

/** O texto do que a célula guarda. De uma fórmula, o resultado; de um erro como “#REF!”, nada. */
function escrever(valor: ExcelJS.CellValue): string {
  if (valor === null || valor === undefined) return "";
  if (typeof valor !== "object" || valor instanceof Date) return String(valor);
  if ("richText" in valor) return valor.richText.map(({ text }) => text).join("");
  if ("result" in valor) return escrever(valor.result);
  return "text" in valor ? escrever(valor.text) : "";
}

export async function lerXlsx(bytes: Uint8Array): Promise<AbaPlanilha[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  return workbook.worksheets.map((sheet) => {
    const linhas: LinhaPlanilha[] = [];
    sheet.eachRow((linha, numero) => {
      const celulas: string[] = [];
      linha.eachCell((celula, coluna) => {
        // O `value` de uma fórmula esquece o resultado quando ele é zero.
        celulas[coluna - 1] = escrever(celula.result ?? celula.value);
      });
      linhas.push({ numero, celulas: Array.from(celulas, (texto) => texto ?? "") });
    });
    return montarAba(sheet.name, linhas);
  });
}
