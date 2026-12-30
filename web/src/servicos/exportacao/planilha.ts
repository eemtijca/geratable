// Módulo isolado de ExcelJS para a planilha administrativa (.xlsx). Importar apenas dinamicamente.
import ExcelJS from "exceljs";
import { ROTULOS_TIPO_SALA } from "../../dominio/cadastros";
import {
  ROTULOS_SITUACAO_CARGA,
  nomearDisciplina,
  type ExportacaoPreparada,
  type GradeTurnoExportacao,
  type LinhaBasePlana,
  type LinhaGrade,
  type QuadroTurno,
} from "../../dominio/exportacao/tipos";
import { nomeDiaSemana } from "../../dominio/utilidades";

const ABA_BASE = "Base Plana (Dados)";

type Valor = string | number | ExcelJS.CellFormulaValue;

interface Estilo {
  fundo: string;
  texto: string;
  borda: string;
  tamanho: number;
  negrito?: boolean;
  centro?: boolean;
}

type Tema = ReturnType<typeof criarTema>;

/** As aparências da planilha. No econômico, o verde da marca vira cinza e as aulas saem em preto no branco. */
function criarTema(economico: boolean) {
  const borda = economico ? "#1F1F1F" : "#6F7A71";
  const bordaSuave = economico ? "#7F7F7F" : "#B7C0B8";
  const marca = economico ? "#3F3F3F" : "#008241";
  const colunas: Estilo = { fundo: marca, texto: "#FFFFFF", borda, tamanho: 9, negrito: true, centro: true };
  const cabecalho: Estilo = {
    ...colunas,
    fundo: economico ? "#E6E6E6" : "#EEF0ED",
    texto: "#18201B",
    tamanho: 8,
  };
  const linha: Estilo = { fundo: "#FFFFFF", texto: "#18201B", borda: bordaSuave, tamanho: 9 };
  return {
    marca,
    titulo: { ...colunas, tamanho: 12, centro: false },
    colunas,
    cabecalho,
    linha,
    intervalo: { ...cabecalho, fundo: "#E6E6E6" },
    vaga: { ...linha, tamanho: 8 },
    aviso: { ...linha, fundo: "#FBF1DD", texto: "#8A5A00" },
    aula: ({ corFundo, corTexto }: { corFundo: string; corTexto: string }): Estilo => ({
      ...cabecalho,
      fundo: economico ? "#FFFFFF" : corFundo,
      texto: economico ? "#000000" : corTexto,
    }),
  };
}

function argb(hex: string): { argb: string } {
  return { argb: `FF${hex.slice(1).toUpperCase()}` };
}

function escrever(aba: ExcelJS.Worksheet, linha: number, coluna: number, valor: Valor | null, estilo: Estilo): void {
  const celula = aba.getCell(linha, coluna);
  const borda = { style: "thin" as const, color: argb(estilo.borda) };
  celula.value = valor;
  celula.fill = { type: "pattern", pattern: "solid", fgColor: argb(estilo.fundo) };
  celula.font = { name: "Public Sans", size: estilo.tamanho, bold: estilo.negrito ?? false, color: argb(estilo.texto) };
  celula.alignment = { horizontal: estilo.centro ? "center" : "left", vertical: "middle", wrapText: true };
  celula.border = { top: borda, left: borda, bottom: borda, right: borda };
}

/** Texto numa linha inteira, como um título ou um aviso. */
function escreverFaixa(aba: ExcelJS.Worksheet, linha: number, colunas: number, texto: string, estilo: Estilo): void {
  aba.mergeCells(linha, 1, linha, colunas);
  escrever(aba, linha, 1, texto, estilo);
  aba.getRow(linha).height = 24;
}

/** O Excel aceita até 31 caracteres no nome da aba, sem pontuação de fórmula nem repetição. */
function criarAba(livro: ExcelJS.Workbook, desejado: string, tema: Tema): ExcelJS.Worksheet {
  const base = desejado.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Planilha";
  const existe = (nome: string) => livro.worksheets.some(({ name }) => name.toLowerCase() === nome.toLowerCase());
  let nome = base;
  for (let copia = 2; existe(nome); copia += 1) {
    const sufixo = ` (${copia})`;
    nome = base.slice(0, 31 - sufixo.length) + sufixo;
  }
  return livro.addWorksheet(nome, { properties: { tabColor: argb(tema.marca) } });
}

const A3 = 8;
const A4 = 9;

function configurarPagina(aba: ExcelJS.Worksheet, linhasTitulo?: string, papel = A4): void {
  aba.pageSetup = {
    orientation: "landscape",
    paperSize: papel,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.35, right: 0.35, top: 0.55, bottom: 0.55, header: 0.2, footer: 0.2 },
    ...(linhasTitulo ? { printTitlesRow: linhasTitulo } : {}),
  };
  aba.headerFooter.oddFooter = "&LGerado pelo GeraTable&CPágina &P de &N&R&D";
}

interface Coluna<T> {
  rotulo: string;
  largura: number;
  /** Texto à esquerda; número, a coluna comum, no centro. */
  texto?: boolean;
  /** Recebe também o número da linha, para as fórmulas. */
  valor: (item: T, linha: number) => Valor;
}

/** Tabela com título, cabeçalho e uma linha por item. Devolve a primeira linha livre depois dela. */
function escreverTabela<T>(
  aba: ExcelJS.Worksheet,
  inicio: number,
  titulo: string,
  colunas: Coluna<T>[],
  itens: readonly T[],
  vazio: string,
  tema: Tema,
): number {
  escreverFaixa(aba, inicio, colunas.length, titulo, tema.titulo);
  colunas.forEach(({ rotulo, largura }, indice) => {
    escrever(aba, inicio + 1, indice + 1, rotulo, tema.colunas);
    const coluna = aba.getColumn(indice + 1);
    coluna.width = Math.max(coluna.width ?? 0, largura);
  });
  aba.getRow(inicio + 1).height = 28;
  const primeira = inicio + 2;
  if (itens.length === 0) {
    escreverFaixa(aba, primeira, colunas.length, vazio, tema.aviso);
    return primeira + 1;
  }
  itens.forEach((item, posicao) => {
    colunas.forEach(({ texto, valor }, indice) => {
      const estilo = { ...tema.linha, negrito: indice === 0, centro: !texto };
      escrever(aba, primeira + posicao, indice + 1, valor(item, primeira + posicao), estilo);
    });
    aba.getRow(primeira + posicao).height = 19;
  });
  return primeira + itens.length;
}

function contarNaBase(coluna: "H" | "I", { basePlana }: ExportacaoPreparada, linha: number, result: number): Valor {
  const ultima = Math.max(2, basePlana.length + 1);
  return { formula: `COUNTIF('${ABA_BASE}'!$${coluna}$2:$${coluna}$${ultima},$A${linha})`, result };
}

function colunasDeSalas(dados: ExportacaoPreparada): Coluna<ExportacaoPreparada["salas"][number]>[] {
  return [
    { rotulo: "Espaço", largura: 32, texto: true, valor: ({ nomeSala }) => nomeSala },
    { rotulo: "Tipo", largura: 20, texto: true, valor: ({ tipo }) => ROTULOS_TIPO_SALA[tipo] },
    { rotulo: "Capacidade", largura: 12, valor: ({ capacidade }) => capacidade },
    {
      rotulo: "Aulas alocadas",
      largura: 15,
      valor: ({ totalAlocacoes }, linha) => contarNaBase("I", dados, linha, totalAlocacoes),
    },
    { rotulo: "Ocupação", largura: 15, valor: ({ taxaOcupacao }) => `${Math.round(taxaOcupacao * 100)}%` },
    { rotulo: "Alunos atendidos", largura: 15, valor: ({ totalAlunosAtendidos }) => totalAlunosAtendidos },
    { rotulo: "Excessos de lotação", largura: 19, valor: ({ excessosLotacao }) => excessosLotacao },
  ];
}

function escreverResumo(aba: ExcelJS.Worksheet, dados: ExportacaoPreparada, tema: Tema): void {
  type Docente = ExportacaoPreparada["professores"][number];
  const { professores } = dados;
  const acima = ({ aulasAlocadas, cargaMaxima }: Docente) => Math.max(0, aulasAlocadas - cargaMaxima);
  const colunas: Coluna<Docente>[] = [
    { rotulo: "Docente", largura: 32, texto: true, valor: ({ nome }) => nome },
    { rotulo: "Carga mínima", largura: 13, valor: ({ cargaMinima }) => cargaMinima },
    { rotulo: "Carga máxima", largura: 13, valor: ({ cargaMaxima }) => cargaMaxima },
    {
      rotulo: "Aulas alocadas",
      largura: 15,
      valor: ({ aulasAlocadas }, linha) => contarNaBase("H", dados, linha, aulasAlocadas),
    },
    {
      rotulo: "Aulas acima do máximo",
      largura: 20,
      valor: (docente, linha) => ({ formula: `MAX(0,D${linha}-C${linha})`, result: acima(docente) }),
    },
    { rotulo: "Dias trabalhados", largura: 15, valor: ({ diasTrabalhados }) => diasTrabalhados },
    { rotulo: "Janelas", largura: 11, valor: ({ totalJanelas }) => totalJanelas },
    { rotulo: "Situação", largura: 18, valor: ({ situacaoCarga }) => ROTULOS_SITUACAO_CARGA[situacaoCarga] },
  ];
  const titulo = "Resumo e Lotação — quadro administrativo";
  let linha = escreverTabela(aba, 1, titulo, colunas, professores, "Nenhum docente no filtro atual.", tema);
  if (professores.length > 0) {
    const total = (coluna: string, valor: (docente: Docente) => number): Valor => ({
      formula: `SUM(${coluna}3:${coluna}${linha - 1})`,
      result: professores.reduce((soma, docente) => soma + valor(docente), 0),
    });
    const totais = [
      "TOTAIS",
      null,
      null,
      total("D", ({ aulasAlocadas }) => aulasAlocadas),
      total("E", acima),
      total("F", ({ diasTrabalhados }) => diasTrabalhados),
      total("G", ({ totalJanelas }) => totalJanelas),
      null,
    ];
    totais.forEach((valor, indice) => {
      escrever(aba, linha, indice + 1, valor, { ...tema.cabecalho, tamanho: 9, centro: indice > 0 });
    });
    aba.getRow(linha).height = 20;
    linha += 1;
  }
  const tituloSalas = "Ocupação consolidada de salas e laboratórios";
  escreverTabela(aba, linha + 1, tituloSalas, colunasDeSalas(dados), dados.salas, "Nenhum espaço no filtro atual.", tema);
  aba.views = [{ state: "frozen", ySplit: 2, activeCell: "A3" }];
  configurarPagina(aba, "1:2");
}

/** Os tempos de um turno, com o intervalo de fora a fora e as células das aulas ainda vazias. */
function escreverTempos(
  aba: ExcelJS.Worksheet,
  primeira: number,
  linhas: readonly LinhaGrade[],
  { inicio, fim }: { inicio: number; fim: number },
  rotular: (linha: Extract<LinhaGrade, { tipo: "tempo" }>) => string,
  tema: Tema,
): void {
  linhas.forEach((linha, indice) => {
    const numero = primeira + indice;
    aba.getRow(numero).height = linha.tipo === "tempo" ? 25 : 14;
    if (linha.tipo === "intervalo") {
      aba.mergeCells(numero, inicio, numero, fim);
      escrever(aba, numero, inicio, linha.rotulo, tema.intervalo);
      return;
    }
    escrever(aba, numero, inicio, rotular(linha), tema.cabecalho);
    for (let coluna = inicio + 1; coluna <= fim; coluna += 1) escrever(aba, numero, coluna, null, tema.vaga);
  });
}

function escreverAula(
  aba: ExcelJS.Worksheet,
  primeira: number,
  coluna: number,
  bloco: { linhaInicio: number; linhaFim: number; corFundo: string; corTexto: string },
  textos: string[],
  tema: Tema,
): void {
  const linha = aba.getRow(primeira + bloco.linhaInicio);
  if (bloco.linhaFim > bloco.linhaInicio) aba.mergeCells(linha.number, coluna, primeira + bloco.linhaFim, coluna);
  // Com altura fixa, a planilha corta o texto que passa dela: a aula de um tempo só pode ter três linhas ou mais.
  else linha.height = Math.max(linha.height, 3 + 11 * textos.length);
  escrever(aba, linha.number, coluna, textos.join("\n"), tema.aula(bloco));
}

/** Uma linha de cabeçalho com as colunas da grade, todas da mesma largura depois da primeira. */
function escreverColunas(aba: ExcelJS.Worksheet, linha: number, rotulos: string[], larguras: number[], tema: Tema): void {
  rotulos.forEach((rotulo, indice) => {
    escrever(aba, linha, indice + 1, rotulo, tema.cabecalho);
    aba.getColumn(indice + 1).width = larguras[indice] ?? larguras.at(-1)!;
  });
  aba.getRow(linha).height = 28;
}

/** Semana de uma turma ou de um professor em um turno. Devolve a primeira linha livre depois dela. */
function escreverGrade(
  aba: ExcelJS.Worksheet,
  inicio: number,
  titulo: string,
  { linhas, blocos }: Pick<GradeTurnoExportacao, "linhas" | "blocos">,
  { config, dias }: ExportacaoPreparada,
  tema: Tema,
): number {
  const fim = 1 + dias.length;
  const primeira = inicio + 2;
  escreverFaixa(aba, inicio, fim, titulo, { ...tema.cabecalho, tamanho: 11, centro: false });
  escreverColunas(aba, inicio + 1, ["Horário", ...dias.map(nomeDiaSemana)], [22], tema);
  escreverTempos(aba, primeira, linhas, { inicio: 1, fim }, (t) => `${t.indiceTempo + 1}º · ${t.horario}`, tema);
  for (const bloco of blocos) {
    const coluna = 2 + dias.indexOf(bloco.dia);
    escreverAula(aba, primeira, coluna, bloco, [nomearDisciplina(config, bloco), ...bloco.detalhes], tema);
  }
  return primeira + linhas.length;
}

interface DonoDeGrades {
  nome: string;
  grades: (Pick<GradeTurnoExportacao, "linhas" | "blocos"> & { complemento: string })[];
}

/** Turmas ou professores, cada um na sua folha impressa: todos em uma aba ou uma aba para cada. */
function escreverGrades(
  livro: ExcelJS.Workbook,
  nomeDaAba: string,
  donos: DonoDeGrades[],
  vazio: string,
  dados: ExportacaoPreparada,
  tema: Tema,
): void {
  const abas = dados.config.excel.abasIndividuais
    ? donos.map((dono) => ({ nome: dono.nome, donos: [dono] }))
    : [{ nome: nomeDaAba, donos }];
  for (const { nome, donos: daAba } of abas) {
    const aba = criarAba(livro, nome, tema);
    const colunas = 1 + dados.dias.length;
    let linha = 1;
    for (const dono of daAba) {
      if (dono.grades.length === 0) {
        escreverFaixa(aba, linha, colunas, `${dono.nome} — sem aulas alocadas no filtro atual.`, tema.aviso);
        linha += 2;
        continue;
      }
      for (const { complemento, ...grade } of dono.grades) {
        linha = escreverGrade(aba, linha, `${dono.nome} — ${complemento}`, grade, dados, tema) + 1;
      }
      aba.getRow(linha - 2).addPageBreak(1, colunas);
    }
    if (daAba.length === 0) escreverFaixa(aba, 1, colunas, vazio, tema.aviso);
    configurarPagina(aba);
  }
}

function escreverQuadroGeral(aba: ExcelJS.Worksheet, quadro: QuadroTurno, dados: ExportacaoPreparada, tema: Tema): void {
  const fim = 2 + quadro.colunas.length;
  escreverFaixa(aba, 1, fim, `Quadro Geral — ${quadro.nomeTurno}`, tema.titulo);
  escreverColunas(aba, 2, ["Dia", "Tempo", ...quadro.colunas.map(({ nomeCurto }) => nomeCurto)], [16, 11, 17], tema);
  let primeira = 3;
  for (const { dia, linhas, blocos } of quadro.dias) {
    escreverTempos(aba, primeira, linhas, { inicio: 2, fim }, ({ indiceTempo }) => `${indiceTempo + 1}º`, tema);
    if (linhas.length > 1) aba.mergeCells(primeira, 1, primeira + linhas.length - 1, 1);
    escrever(aba, primeira, 1, nomeDiaSemana(dia), tema.cabecalho);
    for (const bloco of blocos) {
      const coluna = 3 + quadro.colunas.findIndex(({ idTurma }) => idTurma === bloco.idTurma);
      const textos = [nomearDisciplina(dados.config, bloco), bloco.textoProfessor].filter(Boolean);
      escreverAula(aba, primeira, coluna, bloco, textos, tema);
    }
    primeira += linhas.length;
  }
  aba.views = [{ state: "frozen", xSplit: 2, ySplit: 2, activeCell: "C3" }];
  configurarPagina(aba, "1:2", quadro.colunas.length > 10 ? A3 : A4);
}

const LARGURAS_BASE: Record<keyof LinhaBasePlana, number> = {
  Dia: 18,
  Turno: 12,
  Tempo: 14,
  Inicio: 9,
  Fim: 9,
  Turma: 22,
  Disciplina: 30,
  Professor: 32,
  Sala: 24,
  Travada: 10,
};

/** Uma linha por aula, sem célula mesclada, para filtro, tabela dinâmica e as fórmulas do resumo. */
function escreverBasePlana(aba: ExcelJS.Worksheet, { basePlana }: ExportacaoPreparada, tema: Tema): void {
  const colunas = Object.keys(LARGURAS_BASE) as (keyof LinhaBasePlana)[];
  colunas.forEach((coluna, indice) => {
    aba.getColumn(indice + 1).width = LARGURAS_BASE[coluna];
    escrever(aba, 1, indice + 1, coluna, tema.colunas);
    basePlana.forEach((aula, posicao) => escrever(aba, posicao + 2, indice + 1, aula[coluna], tema.linha));
  });
  aba.views = [{ state: "frozen", ySplit: 1, activeCell: "A2" }];
  aba.autoFilter = { from: { row: 1, column: 1 }, to: { row: basePlana.length + 1, column: colunas.length } };
  configurarPagina(aba, "1:1");
}

/** Gera a pasta de trabalho administrativa pronta para Excel/LibreOffice. */
export async function gerarPlanilhaExportacao(dados: ExportacaoPreparada): Promise<Uint8Array> {
  const tema = criarTema(dados.config.estilo === "monocromatico");
  const livro = new ExcelJS.Workbook();
  livro.creator = dados.nomeEscola;
  livro.lastModifiedBy = "GeraTable";
  livro.title = `GeraTable — ${dados.nomeEscola}`;
  livro.subject = `Cenário: ${dados.cenarioNome}`;
  livro.description = "Planilha administrativa gerada pelo GeraTable.";
  livro.created = new Date(dados.geradoEm);
  livro.modified = livro.created;
  livro.calcProperties.fullCalcOnLoad = true;

  escreverResumo(criarAba(livro, "Resumo e Lotação", tema), dados, tema);
  for (const quadro of dados.quadros) {
    escreverQuadroGeral(criarAba(livro, `Quadro Geral - ${quadro.nomeTurno}`, tema), quadro, dados, tema);
  }
  const turmas = dados.mural.map(({ nomeTurma: nome, ...grade }) => ({ nome, grades: [grade] }));
  escreverGrades(livro, "Turmas", turmas, "Nenhuma turma no filtro atual.", dados, tema);
  const professores = dados.professores.map(({ nome, turnos }) => ({
    nome,
    grades: turnos.map(({ nomeTurno, ...grade }) => ({ complemento: nomeTurno, ...grade })),
  }));
  escreverGrades(livro, "Professores", professores, "Nenhum docente no filtro atual.", dados, tema);
  escreverBasePlana(criarAba(livro, ABA_BASE, tema), dados, tema);
  return new Uint8Array(await livro.xlsx.writeBuffer());
}
