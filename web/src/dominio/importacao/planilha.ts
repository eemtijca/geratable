// Módulo isolado de ExcelJS: leitura e geração de .xlsx. Importar apenas dinamicamente na UI.
import ExcelJS from "exceljs";
import type { AbaPlanilha, ArquivoImportacao } from "./tipos";

const ABAS_MODELO: { nome: string; cabecalhos: string[]; linhas: string[][]; larguras: number[] }[] = [
  {
    nome: "Disciplinas",
    cabecalhos: ["Nome", "Sigla", "Carga cognitiva", "Cor"],
    linhas: [
      ["Língua Portuguesa", "LP", "alta", "#FDE8E4"],
      ["Matemática", "MAT", "alta", "#E6EEFB"],
    ],
    larguras: [32, 12, 18, 14],
  },
  {
    nome: "Salas",
    cabecalhos: ["Nome", "Tipo", "Capacidade", "Unidade", "Disciplinas exclusivas"],
    linhas: [
      ["Sala 101", "regular", "30", "Unidade Principal", ""],
      ["Laboratório de Ciências", "laboratorio", "32", "Unidade Principal", "Ciências"],
    ],
    larguras: [30, 16, 14, 24, 34],
  },
  {
    nome: "Turmas",
    cabecalhos: ["Nome", "Série", "Segmento", "Turno", "Unidade", "Quantidade de alunos", "Sala base", "Turma pai"],
    linhas: [
      ["6º Ano A", "6º ano", "fundamental_2", "Manhã", "Unidade Principal", "30", "Sala 101", ""],
    ],
    larguras: [20, 14, 18, 14, 24, 20, 18, 18],
  },
  {
    nome: "Professores",
    cabecalhos: [
      "Nome",
      "Disciplinas habilitadas",
      "Carga semanal mínima",
      "Carga semanal máxima",
      "Máximo de aulas diárias",
      "Máximo de aulas consecutivas",
      "Máximo dias de trabalho",
    ],
    linhas: [
      ["Ana Souza", "Língua Portuguesa; Matemática", "0", "30", "5", "5", "5"],
      ["Bruno Lima", "Matemática; Ciências", "0", "24", "5", "3", "5"],
    ],
    larguras: [26, 36, 20, 20, 22, 26, 22],
  },
  {
    nome: "Matriz",
    cabecalhos: [
      "Disciplina",
      "Turmas",
      "Professores",
      "Aulas semanais",
      "Padrão de blocos",
      "Modo de geminação",
      "Permite dividir no intervalo",
      "Máximo de aulas por dia",
      "Requisito de sala",
      "Sala",
      "Grupo de recursos",
    ],
    linhas: [
      ["Língua Portuguesa", "6º Ano A", "Ana Souza", "3", "1;1;1", "livre", "nao", "2", "sala_base", "Sala 101", ""],
      ["Matemática", "6º Ano A", "Ana Souza", "3", "1;1;1", "livre", "nao", "2", "sala_base", "Sala 101", ""],
    ],
    larguras: [28, 20, 24, 16, 18, 20, 26, 22, 20, 18, 24],
  },
  {
    nome: "Exemplos",
    cabecalhos: ["Aba", "Campo", "Exemplo", "Observação"],
    linhas: [
      ["Disciplinas", "Cor", "#E6EEFB", "Use cores pastel claras; a paleta do GeraTable sugere automaticamente."],
      ["Turmas", "Segmento", "fundamental_2", "Valores: fundamental_1, fundamental_2, medio, medio_integral, eja."],
      ["Turmas", "Turno", "Manhã", "O nome ou identificador deve existir no calendário do projeto."],
      ["Professores", "Disciplinas habilitadas", "Língua Portuguesa; Matemática", "Separe múltiplos valores por ponto e vírgula."],
      ["Matriz", "Padrão de blocos", "2;2;1", "A soma dos blocos deve ser igual a aulas semanais."],
      ["Matriz", "Requisito de sala", "sala_base", "Valores: sala_base, sala_especifica, grupo_recursos, qualquer."],
    ],
    larguras: [18, 28, 36, 70],
  },
];

export async function gerarPlanilhaModeloXlsx(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "GeraTable";
  workbook.title = "Planilha modelo de importação";
  workbook.created = new Date();
  workbook.modified = new Date();
  for (const definicao of ABAS_MODELO) {
    const sheet = workbook.addWorksheet(definicao.nome, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    sheet.columns = definicao.cabecalhos.map((cabecalho, i) => ({
      header: cabecalho,
      key: `c${i}`,
      width: definicao.larguras[i] ?? 20,
    }));
    for (const linha of definicao.linhas) {
      sheet.addRow(Object.fromEntries(linha.map((valor, i) => [`c${i}`, valor])));
    }
    const cabecalho = sheet.getRow(1);
    cabecalho.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cabecalho.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF008241" },
    };
    cabecalho.alignment = { vertical: "middle", horizontal: "left" };
    cabecalho.height = 24;
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: definicao.cabecalhos.length },
    };
    for (let rowIndex = 2; rowIndex <= sheet.rowCount; rowIndex++) {
      sheet.getRow(rowIndex).alignment = { vertical: "top", wrapText: true };
    }
  }
  const buffer = (await workbook.xlsx.writeBuffer()) as unknown;
  if (buffer instanceof Uint8Array) {
    const copia = new Uint8Array(buffer.byteLength);
    copia.set(buffer);
    return copia;
  }
  return new Uint8Array(buffer as ArrayBuffer);
}

export async function lerXlsx(bytes: Uint8Array, nomeArquivo: string): Promise<ArquivoImportacao> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  const abas: AbaPlanilha[] = [];
  for (const sheet of workbook.worksheets) {
    const linhaCabecalho = sheet.getRow(1);
    let maxColunas = Math.max(sheet.columnCount, linhaCabecalho.cellCount);
    if (maxColunas === 0) maxColunas = 1;
    const cabecalhos: string[] = [];
    for (let c = 1; c <= maxColunas; c++) {
      cabecalhos.push(linhaCabecalho.getCell(c).text.trim());
    }
    while (cabecalhos.length > 0 && cabecalhos[cabecalhos.length - 1] === "") cabecalhos.pop();
    if (cabecalhos.length === 0) continue;
    const linhas: string[][] = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const valores: string[] = [];
      let temConteudo = false;
      for (let c = 1; c <= cabecalhos.length; c++) {
        const valor = row.getCell(c).text.trim();
        if (valor) temConteudo = true;
        valores.push(valor);
      }
      if (temConteudo) linhas.push(valores);
    }
    abas.push({ nome: sheet.name, cabecalhos, linhas });
  }
  return { nome: nomeArquivo, tipo: "xlsx", abas };
}
