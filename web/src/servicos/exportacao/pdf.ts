// Gerador vetorial de PDF 100% local com pdf-lib, fontes Public Sans embutidas e layouts escolares.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { ROTULOS_TIPO_SALA } from "../../dominio/cadastros";
import {
  ROTULOS_LAYOUT,
  SEM_PAGINAS,
  destacarSituacaoCarga,
  type CelulaBloco,
  type ExportacaoPreparada,
  type GradeTurnoExportacao,
  type LinhaGrade,
  type PaginaMural,
  type PaginaProfessores,
  type PaginaQuadroMestre,
  type ResumoOcupacaoSala,
  type ResumoProfessorExportacao,
} from "../../dominio/exportacao/tipos";
import { contar, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";

export interface FontesPdf {
  regular: Uint8Array;
  bold: Uint8Array;
}

interface OpcoesPdf {
  brasaoPng?: Uint8Array | null;
  geradoEm?: Date;
}

const A4_RETRATO = { largura: 595.28, altura: 841.89 };
const A4_PAISAGEM = { largura: 841.89, altura: 595.28 };
const A3_PAISAGEM = { largura: 1190.55, altura: 841.89 };
const MARGEM = 28;

function cor(hex: string): RGB {
  const valor = Number.parseInt(hex.slice(1), 16);
  return rgb(((valor >> 16) & 255) / 255, ((valor >> 8) & 255) / 255, (valor & 255) / 255);
}

const PAPEL = cor("#FFFFFF");
const TINTA = cor("#18201B");
const TINTA_SECUNDARIA = cor("#4A544D");
const BORDA_SUAVE = cor("#6F7A71");
const FUNDO_CABECALHO = cor("#EEF0ED");
const FUNDO_INTERVALO = cor("#E5E7E4");
const TRACO_INTERVALO = cor("#9AA39C");

/** Medidas a partir do canto superior esquerdo; o PDF conta a altura de baixo para cima. */
interface Caixa {
  x: number;
  topo: number;
  largura: number;
  altura: number;
}

/** O documento em construção, com o que toda folha usa. */
interface Documento {
  doc: PDFDocument;
  dados: ExportacaoPreparada;
  fontes: { regular: PDFFont; bold: PDFFont };
  brasao: PDFImage | null;
  folhas: Folha[];
}

interface Folha extends Pick<Documento, "dados" | "fontes"> {
  page: PDFPage;
  largura: number;
  altura: number;
  /** Onde o conteúdo começa, abaixo do cabeçalho, e onde termina, acima do rodapé. */
  topo: number;
  base: number;
  larguraUtil: number;
}

interface OpcoesTexto {
  tamanho: number;
  negrito?: boolean;
  cor?: RGB;
  alinhamento?: "esquerda" | "centro" | "direita";
  margem?: number;
  maxLinhas?: number;
  entrelinha?: number;
}

function limitar(valor: number, minimo: number, maximo: number): number {
  return Math.max(minimo, Math.min(maximo, valor));
}

function truncar(fonte: PDFFont, texto: string, tamanho: number, larguraMaxima: number): string {
  if (fonte.widthOfTextAtSize(texto, tamanho) <= larguraMaxima) return texto;
  let corte = texto.length;
  while (corte > 1 && fonte.widthOfTextAtSize(`${texto.slice(0, corte)}…`, tamanho) > larguraMaxima) corte -= 1;
  return `${texto.slice(0, corte)}…`;
}

/** Divide o texto nas linhas que cabem na largura; a palavra larga demais sozinha é cortada. */
function quebrar(fonte: PDFFont, texto: string, tamanho: number, larguraMaxima: number): string[] {
  const cabe = (trecho: string) => fonte.widthOfTextAtSize(trecho, tamanho) <= larguraMaxima;
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of texto.split(/\s+/)) {
    const candidata = atual ? `${atual} ${palavra}` : palavra;
    if (cabe(candidata)) {
      atual = candidata;
      continue;
    }
    if (atual) linhas.push(atual);
    atual = cabe(palavra) ? palavra : "";
    if (!atual) linhas.push(truncar(fonte, palavra, tamanho, larguraMaxima));
  }
  if (atual || linhas.length === 0) linhas.push(atual);
  return linhas;
}

/** Escreve centrado na altura da caixa. O que não cabe termina em reticências. */
function escrever(folha: Folha, texto: string, caixa: Caixa, opcoes: OpcoesTexto): void {
  const { tamanho, negrito, cor: color = TINTA, alinhamento = "esquerda", margem = 1 } = opcoes;
  const fonte = negrito ? folha.fontes.bold : folha.fontes.regular;
  const larguraInterna = Math.max(1, caixa.largura - margem * 2);
  const entrelinha = opcoes.entrelinha ?? tamanho * 1.16;
  const linhas = quebrar(fonte, texto, tamanho, larguraInterna);
  const cabem = Math.floor((caixa.altura - margem * 2 + (entrelinha - tamanho)) / entrelinha);
  const visiveis = linhas.slice(0, Math.max(1, Math.min(opcoes.maxLinhas ?? 1, cabem)));
  if (linhas.length > visiveis.length) visiveis.push(truncar(fonte, `${visiveis.pop()!} …`, tamanho, larguraInterna));
  const topoTexto = caixa.topo + Math.max(margem, (caixa.altura - visiveis.length * entrelinha) / 2);
  visiveis.forEach((linhaTexto, indice) => {
    const sobra = caixa.largura - fonte.widthOfTextAtSize(linhaTexto, tamanho);
    const recuo = { esquerda: margem, centro: sobra / 2, direita: sobra - margem }[alinhamento];
    folha.page.drawText(linhaTexto, {
      x: caixa.x + recuo,
      y: folha.altura - topoTexto - indice * entrelinha - tamanho - (entrelinha - tamanho) / 2,
      size: tamanho,
      font: fonte,
      color,
    });
  });
}

function retangulo(
  folha: Folha,
  { x, topo, largura, altura }: Caixa,
  { fundo, borda, espessura = 0.4 }: { fundo?: RGB; borda?: RGB; espessura?: number },
): void {
  const medidas = { x, y: folha.altura - topo - altura, width: largura, height: altura };
  if (fundo) folha.page.drawRectangle({ ...medidas, color: fundo });
  if (borda) folha.page.drawRectangle({ ...medidas, borderColor: borda, borderWidth: espessura });
}

function linhaHorizontal(folha: Folha, x: number, ate: number, topo: number, color: RGB, thickness: number): void {
  const y = folha.altura - topo;
  folha.page.drawLine({ start: { x, y }, end: { x: ate, y }, thickness, color });
}

/** Rótulo sobre o fundo dos cabeçalhos, centrado. */
function celulaDeCabecalho(
  folha: Folha,
  caixa: Caixa,
  texto: string,
  opcoes: { tamanho: number; maxLinhas?: number; borda?: RGB; espessura?: number },
): void {
  const { borda = TINTA, espessura = 0.5, ...estilo } = opcoes;
  retangulo(folha, caixa, { fundo: FUNDO_CABECALHO, borda, espessura });
  escrever(folha, texto, caixa, { negrito: true, alinhamento: "centro", ...estilo });
}

/** Faixa de uma linha com um resumo ou um aviso. */
function faixa(folha: Folha, caixa: Caixa, texto: string, { vazia = false } = {}): void {
  retangulo(folha, caixa, { fundo: vazia ? PAPEL : FUNDO_CABECALHO, borda: BORDA_SUAVE });
  escrever(folha, texto, { ...caixa, x: caixa.x + 4, largura: caixa.largura - 8 }, {
    tamanho: 8,
    margem: 0,
    cor: vazia ? TINTA_SECUNDARIA : TINTA,
  });
}

function desenharIntervalo(folha: Folha, caixa: Caixa, rotulo: string, tamanho: number): void {
  const { x, topo, largura, altura } = caixa;
  retangulo(folha, caixa, { fundo: FUNDO_INTERVALO });
  const yBase = folha.altura - topo - altura;
  for (let deslocamento = -altura; deslocamento < largura; deslocamento += 6) {
    const inicioX = Math.max(0, deslocamento);
    const fimX = Math.min(largura, deslocamento + altura);
    if (fimX <= inicioX) continue;
    folha.page.drawLine({
      start: { x: x + inicioX, y: yBase + (inicioX - deslocamento) },
      end: { x: x + fimX, y: yBase + (fimX - deslocamento) },
      thickness: 0.35,
      color: TRACO_INTERVALO,
    });
  }
  retangulo(folha, caixa, { borda: BORDA_SUAVE });
  escrever(folha, rotulo, caixa, { negrito: true, alinhamento: "centro", tamanho });
}

function abrirFolha(
  { doc, dados, fontes, brasao, folhas }: Documento,
  tamanho: { largura: number; altura: number },
  titulo: string,
  subtitulo?: string,
): Folha {
  const { largura, altura } = tamanho;
  const complemento = [subtitulo, !dados.temGrade && "Cenário ainda sem grade"].filter(Boolean).join(" · ");
  const page = doc.addPage([largura, altura]);
  const folha: Folha = {
    page,
    dados,
    fontes,
    largura,
    altura,
    topo: complemento ? 84 : 80,
    base: altura - (dados.config.detalhes.incluirRodape ? 30 : 18),
    larguraUtil: largura - MARGEM * 2,
  };
  if (brasao) {
    const { width, height } = brasao.scaleToFit(44, 38);
    page.drawImage(brasao, { x: MARGEM, y: altura - 22 - height, width, height });
  }
  const x = MARGEM + (brasao ? 54 : 0);
  const institucional = [
    `Ano letivo ${dados.anoLetivo}`,
    dados.config.cabecalho.subtituloVigencia,
    `Cenário: ${dados.cenarioNome}`,
  ];
  const linhas = [
    { texto: dados.nomeEscola, recuo: 31, size: 12, font: fontes.bold, color: TINTA },
    { texto: institucional.filter(Boolean).join(" · "), recuo: 43, size: 8, font: fontes.regular, color: TINTA_SECUNDARIA },
    { texto: titulo, recuo: 57, size: 10.5, font: fontes.bold, color: TINTA },
    { texto: complemento, recuo: 68, size: 8, font: fontes.regular, color: TINTA_SECUNDARIA },
  ];
  for (const { texto, recuo, ...estilo } of linhas) {
    if (!texto) continue;
    page.drawText(truncar(estilo.font, texto, estilo.size, largura - x - MARGEM), { x, y: altura - recuo, ...estilo });
  }
  linhaHorizontal(folha, MARGEM, largura - MARGEM, 74, BORDA_SUAVE, 0.5);
  folhas.push(folha);
  return folha;
}

function desenharRodapes({ folhas, dados }: Documento, geradoEm: Date): void {
  const data = geradoEm.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(",", "");
  folhas.forEach((folha, indice) => {
    const linha = { x: MARGEM, topo: folha.altura - 21, largura: folha.larguraUtil, altura: 14 };
    linhaHorizontal(folha, MARGEM, folha.largura - MARGEM, folha.altura - 23, BORDA_SUAVE, 0.4);
    const estilo = { tamanho: 7, margem: 0, cor: TINTA_SECUNDARIA };
    escrever(folha, `Gerado em ${data} · ${dados.cenarioSituacao}`, { ...linha, largura: linha.largura - 96 }, estilo);
    escrever(folha, `Página ${indice + 1} de ${folhas.length}`, linha, { ...estilo, alinhamento: "direita" });
  });
}

function somarPesos(linhas: readonly LinhaGrade[], pesoIntervalo: number): number {
  return linhas.reduce((soma, { tipo }) => soma + (tipo === "intervalo" ? pesoIntervalo : 1), 0);
}

/** Topo e altura de cada linha; o intervalo é mais baixo que um tempo de aula. */
function empilhar(linhas: readonly LinhaGrade[], topo: number, alturaDoTempo: number, pesoIntervalo: number) {
  let cursor = topo;
  return linhas.map(({ tipo }) => {
    const altura = alturaDoTempo * (tipo === "intervalo" ? pesoIntervalo : 1);
    cursor += altura;
    return { topo: cursor - altura, altura };
  });
}

interface Cores {
  fundo: RGB;
  texto: RGB;
}

function coresDaAula({ dados }: Folha, bloco: CelulaBloco): Cores {
  return dados.config.estilo === "monocromatico"
    ? { fundo: PAPEL, texto: TINTA }
    : { fundo: cor(bloco.corFundo), texto: cor(bloco.corTexto) };
}

function coresDeAtencao({ config }: ExportacaoPreparada): Cores {
  return config.estilo === "monocromatico"
    ? { fundo: FUNDO_INTERVALO, texto: TINTA }
    : { fundo: cor("#FBF1DD"), texto: cor("#8A5A00") };
}

/** A disciplina no maior corpo que a célula permite e, no espaço que sobra, quem dá a aula e onde. */
function desenharAula(folha: Folha, bloco: CelulaBloco, caixa: Caixa, compacto: boolean): void {
  const { x, topo, largura, altura } = caixa;
  const { regular, bold } = folha.fontes;
  const { fundo, texto } = coresDaAula(folha, bloco);
  retangulo(
    folha,
    { x: x + 1, topo: topo + 1, largura: Math.max(1, largura - 2), altura: Math.max(1, altura - 2) },
    { fundo, borda: TINTA, espessura: 0.55 },
  );
  const larguraInterna = Math.max(2, largura - 8);
  const alturaInterna = Math.max(2, altura - 8);
  const tamanhoDisciplina = compacto
    ? limitar(Math.min(larguraInterna / 5.2, alturaInterna * 0.36), 5, 10)
    : limitar(Math.min(largura / 5.5, altura * 0.3), 5, 17);
  const tamanhoDetalhe = limitar(compacto ? tamanhoDisciplina * 0.64 : Math.min(tamanhoDisciplina * 0.56, 8), 4.4, 8.2);
  let cursor = topo + 4;
  const escreverLinhas = (linhas: string[], cabem: number, font: PDFFont, size: number, entrelinha: number) => {
    linhas.slice(0, cabem).forEach((linhaTexto, indice) => {
      const cortada = indice === cabem - 1 && linhas.length > cabem;
      folha.page.drawText(cortada ? truncar(font, `${linhaTexto} …`, size, larguraInterna) : linhaTexto, {
        x: x + 4,
        y: folha.altura - cursor - size,
        size,
        font,
        color: texto,
      });
      cursor += size * entrelinha;
    });
  };
  const cabemNomes = Math.max(1, Math.floor((alturaInterna * 0.58) / (tamanhoDisciplina * 1.04)));
  const nome = quebrar(bold, bloco.disciplina, tamanhoDisciplina, larguraInterna);
  escreverLinhas(nome, compacto ? Math.min(2, cabemNomes) : cabemNomes, bold, tamanhoDisciplina, 1.04);
  const detalhes = bloco.detalhes.flatMap((detalhe) => quebrar(regular, detalhe, tamanhoDetalhe, larguraInterna));
  const cabemDetalhes = Math.max(0, Math.floor((topo + altura - 4 - cursor) / (tamanhoDetalhe * 1.08)));
  escreverLinhas(detalhes, cabemDetalhes, regular, tamanhoDetalhe, 1.08);
}

function desenharGrade(
  folha: Folha,
  { x, topo, largura, altura }: Caixa,
  { idTurno, linhas, blocos }: GradeTurnoExportacao,
  opcoes: { larguraTempo?: number; compacto?: boolean; chavesJanela?: string[] } = {},
): void {
  const { larguraTempo = limitar(largura * 0.105, 30, 54), compacto = false, chavesJanela = [] } = opcoes;
  const { dias } = folha.dados;
  const larguraDia = (largura - larguraTempo) / dias.length;
  const alturaCabecalho = compacto ? 15 : 20;
  const xDaColuna = (indice: number) => x + larguraTempo + indice * larguraDia;

  celulaDeCabecalho(folha, { x, topo, largura: larguraTempo, altura: alturaCabecalho }, "Horário", {
    tamanho: limitar(larguraTempo / 6.5, 5.6, 7.5),
  });
  dias.forEach((dia, indice) => {
    const rotulo = compacto || larguraDia < 58 ? nomeDiaSemana(dia) : nomeDiaSemanaCompleto(dia);
    celulaDeCabecalho(folha, { x: xDaColuna(indice), topo, largura: larguraDia, altura: alturaCabecalho }, rotulo, {
      tamanho: limitar(larguraDia / 10, 5.2, 8),
    });
  });

  const alturaDoTempo = Math.max(1, altura - alturaCabecalho) / somarPesos(linhas, 0.6);
  const faixas = empilhar(linhas, topo + alturaCabecalho, alturaDoTempo, 0.6);
  const fim = faixas.at(-1)!.topo + faixas.at(-1)!.altura;
  retangulo(folha, { x, topo: faixas[0]!.topo, largura, altura: fim - faixas[0]!.topo }, { fundo: PAPEL });

  linhas.forEach((linha, indice) => {
    const daLinha = faixas[indice]!;
    if (linha.tipo === "intervalo") {
      desenharIntervalo(folha, { x, largura, ...daLinha }, linha.rotulo, limitar(daLinha.altura * 0.42, 5.2, 8));
      return;
    }
    const rotulo = compacto ? `${linha.indiceTempo + 1}º` : linha.rotulo;
    const tamanho = limitar(larguraTempo / 6, 5, 7.2);
    const caixa = { x, largura: larguraTempo, ...daLinha };
    retangulo(folha, caixa, { fundo: FUNDO_CABECALHO, borda: BORDA_SUAVE });
    if (daLinha.altura >= 19) {
      const alturaHorario = Math.min(10, daLinha.altura * 0.42);
      const centrado = { alinhamento: "centro" as const };
      escrever(folha, rotulo, { ...caixa, topo: caixa.topo + 1, altura: Math.min(11, daLinha.altura * 0.48) }, {
        ...centrado,
        negrito: true,
        tamanho,
      });
      escrever(folha, linha.horario, { ...caixa, topo: caixa.topo + caixa.altura - alturaHorario - 1, altura: alturaHorario }, {
        ...centrado,
        tamanho: limitar(tamanho - 1.2, 4.4, 6),
        cor: TINTA_SECUNDARIA,
      });
    } else {
      escrever(folha, rotulo, caixa, { negrito: true, alinhamento: "centro", tamanho });
    }
    dias.forEach((dia, coluna) => {
      const vaga = { x: xDaColuna(coluna), largura: larguraDia, ...daLinha };
      if (chavesJanela.includes(`${dia}|${idTurno}|${linha.indiceTempo}`)) desenharJanela(folha, vaga);
      retangulo(folha, vaga, { borda: BORDA_SUAVE, espessura: 0.35 });
    });
  });

  for (const bloco of blocos) {
    const inicio = faixas[bloco.linhaInicio]!;
    const ultima = faixas[bloco.linhaFim]!;
    const altura = ultima.topo + ultima.altura - inicio.topo;
    const x = xDaColuna(dias.findIndex((dia) => dia === bloco.coluna));
    desenharAula(folha, bloco, { x, topo: inicio.topo, largura: larguraDia, altura }, compacto);
  }
  retangulo(folha, { x, topo, largura, altura: fim - topo }, { borda: TINTA, espessura: 0.7 });
}

function desenharJanela(folha: Folha, { x, topo, largura, altura }: Caixa): void {
  const { fundo, texto } = coresDeAtencao(folha.dados);
  retangulo(folha, { x: x + 1, topo: topo + 1, largura: largura - 2, altura: altura - 2 }, {
    fundo,
    borda: BORDA_SUAVE,
    espessura: 0.35,
  });
  const tamanho = limitar(Math.min(largura / 7, altura * 0.48), 4.6, 6.6);
  if (folha.fontes.bold.widthOfTextAtSize("Janela", tamanho) > largura - 4) return;
  escrever(folha, "Janela", { x, topo, largura, altura }, {
    negrito: true,
    alinhamento: "centro",
    tamanho,
    cor: texto,
  });
}

function desenharMural(documento: Documento, pagina: PaginaMural): void {
  const folha = abrirFolha(documento, A4_PAISAGEM, `Mural de Turmas — ${pagina.nomeTurma}`, pagina.complemento);
  const caixa = { x: MARGEM, topo: folha.topo, largura: folha.larguraUtil, altura: folha.base - folha.topo };
  desenharGrade(folha, caixa, pagina, { larguraTempo: 58 });
}

function desenharFicha(folha: Folha, professor: ResumoProfessorExportacao, topo: number, altura: number, comNome: boolean): void {
  const linha = { x: MARGEM, largura: folha.larguraUtil };
  let cursor = topo;
  if (comNome) {
    const caixa = { ...linha, topo: cursor, altura: 22 };
    retangulo(folha, caixa, { fundo: FUNDO_CABECALHO, borda: BORDA_SUAVE });
    escrever(folha, professor.nome, { ...caixa, x: caixa.x + 5, largura: caixa.largura - 10 }, { negrito: true, tamanho: 11 });
    cursor += 26;
  }
  escrever(
    folha,
    `Aulas alocadas: ${professor.aulasAlocadas} · Carga prevista: ${professor.cargaMinima}–${professor.cargaMaxima} aulas · Dias na escola: ${professor.diasTrabalhados} · Janelas: ${professor.totalJanelas}`,
    { ...linha, topo: cursor, altura: 12 },
    { tamanho: 7.2, margem: 0, cor: TINTA_SECUNDARIA },
  );
  cursor += 15;
  const { incluirLinhaAssinatura } = folha.dados.config.pdf;
  if (professor.turnos.length === 0) {
    faixa(folha, { ...linha, topo: cursor, altura: 24 }, "Sem aulas alocadas neste filtro.", { vazia: true });
  }
  const alturaDoTurno =
    Math.max(24, topo + altura - cursor - (incluirLinhaAssinatura ? 30 : 4)) / professor.turnos.length;
  professor.turnos.forEach((turno, indice) => {
    const topoTurno = cursor + indice * alturaDoTurno;
    escrever(folha, turno.nomeTurno, { ...linha, topo: topoTurno, altura: 11 }, { negrito: true, tamanho: 8.2, margem: 0 });
    desenharGrade(folha, { ...linha, topo: topoTurno + 12, altura: Math.max(18, alturaDoTurno - 15) }, turno, {
      larguraTempo: limitar(linha.largura * 0.09, 26, 38),
      compacto: true,
      chavesJanela: professor.chavesJanela,
    });
  });
  if (incluirLinhaAssinatura) {
    const topoLinha = topo + altura - 15;
    const x = linha.x + linha.largura * 0.48;
    linhaHorizontal(folha, x, linha.x + linha.largura, topoLinha, TINTA, 0.6);
    escrever(
      folha,
      "Ciência / Assinatura do Docente",
      { x, topo: topoLinha + 2, largura: linha.largura * 0.52, altura: 10 },
      { tamanho: 6.6, margem: 0, cor: TINTA_SECUNDARIA },
    );
  }
}

function desenharProfessores(documento: Documento, { professores }: PaginaProfessores): void {
  const sozinho = professores.length === 1;
  const titulo = sozinho
    ? `Horário Individual — ${professores[0]!.nome}`
    : `Horários Individuais (${professores.length} docentes)`;
  const folha = abrirFolha(documento, A4_RETRATO, titulo);
  const espaco = 14;
  const altura = (folha.base - folha.topo - espaco * (professores.length - 1)) / professores.length;
  professores.forEach((professor, indice) => {
    const topo = folha.topo + indice * (altura + espaco);
    desenharFicha(folha, professor, topo, altura, !sozinho);
    if (indice < professores.length - 1) {
      linhaHorizontal(folha, MARGEM, folha.largura - MARGEM, topo + altura + espaco / 2, BORDA_SUAVE, 0.4);
    }
  });
}

function desenharSala(documento: Documento, sala: ResumoOcupacaoSala): void {
  let cursor = 0;
  const abrir = (continuacao = "") => {
    const folha = abrirFolha(
      documento,
      A4_PAISAGEM,
      `Ocupação de Salas e Laboratórios — ${sala.nomeSala}${continuacao}`,
      `${ROTULOS_TIPO_SALA[sala.tipo]} · Capacidade ${sala.capacidade} alunos`,
    );
    const excessos = sala.excessosLotacao > 0 ? ` · Acima da capacidade: ${contar(sala.excessosLotacao, "aula", "aulas")}` : "";
    faixa(
      folha,
      { x: MARGEM, topo: folha.topo, largura: folha.larguraUtil, altura: 22 },
      `Aulas alocadas: ${sala.totalAlocacoes} · Taxa de ocupação: ${Math.round(sala.taxaOcupacao * 100)}% · Alunos atendidos: ${sala.totalAlunosAtendidos}${excessos}`,
    );
    cursor = folha.topo + 30;
    return folha;
  };

  let folha = abrir();
  const linha = { x: MARGEM, largura: folha.larguraUtil };
  if (sala.turnos.length === 0) {
    faixa(folha, { ...linha, topo: cursor, altura: 26 }, "Sem alocações para este espaço no filtro atual.", { vazia: true });
  }
  sala.turnos.forEach((turno, indice) => {
    const alturaMinima = 16 + turno.linhas.length * 7;
    if (indice > 0 && folha.base - cursor < alturaMinima + 13) folha = abrir(" (continuação)");
    escrever(folha, turno.nomeTurno, { ...linha, topo: cursor, altura: 12 }, { negrito: true, tamanho: 8.5, margem: 0 });
    cursor += 13;
    // Os turnos que faltam dividem o espaço da folha, até três nela.
    const disponivel = folha.base - cursor;
    const altura = Math.min(disponivel, Math.max(alturaMinima, disponivel / Math.min(sala.turnos.length - indice, 3)));
    desenharGrade(folha, { ...linha, topo: cursor, altura }, turno, { compacto: turno.linhas.length > 8 });
    cursor += altura + 8;
  });
}

function desenharQuadroMestre(documento: Documento, quadro: PaginaQuadroMestre): void {
  const a3 = quadro.formato === "a3";
  const parte = quadro.totalPartes > 1 ? ` · Parte ${quadro.parte} de ${quadro.totalPartes}` : "";
  const folha = abrirFolha(documento, a3 ? A3_PAISAGEM : A4_PAISAGEM, `Quadro Mestre — ${quadro.nomeTurno}${parte}`);
  const larguraTempo = a3 ? 48 : 34;
  const larguraTurma = (folha.larguraUtil - larguraTempo) / quadro.colunas.length;
  const alturaCabecalho = a3 ? 26 : 22;
  const alturaDia = a3 ? 14 : 11;
  const linhaInteira = { x: MARGEM, largura: folha.larguraUtil };
  const xDaColuna = (indice: number) => MARGEM + larguraTempo + indice * larguraTurma;

  celulaDeCabecalho(
    folha,
    { x: MARGEM, topo: folha.topo, largura: larguraTempo, altura: alturaCabecalho },
    "Dia / Tempo",
    { tamanho: a3 ? 7 : 5.6, maxLinhas: 2 },
  );
  quadro.colunas.forEach(({ nome }, indice) => {
    const caixa = { x: xDaColuna(indice), topo: folha.topo, largura: larguraTurma, altura: alturaCabecalho };
    celulaDeCabecalho(folha, caixa, nome, { tamanho: a3 ? 7.6 : 6.2, maxLinhas: 2 });
  });

  const { linhas, dias } = quadro;
  const alturaDoTempo =
    (folha.base - folha.topo - alturaCabecalho - dias.length * alturaDia - 2) / (dias.length * somarPesos(linhas, 0.55));
  let cursor = folha.topo + alturaCabecalho;
  for (const { dia, blocos } of dias) {
    const caixaDia = { ...linhaInteira, topo: cursor, altura: alturaDia };
    retangulo(folha, caixaDia, { fundo: FUNDO_CABECALHO, borda: BORDA_SUAVE });
    escrever(folha, nomeDiaSemanaCompleto(dia), { ...caixaDia, x: caixaDia.x + 3, largura: caixaDia.largura - 6 }, {
      negrito: true,
      tamanho: a3 ? 7.2 : 5.8,
      margem: 0,
    });
    const faixas = empilhar(linhas, cursor + alturaDia, alturaDoTempo, 0.55);
    linhas.forEach((linha, indice) => {
      const daLinha = faixas[indice]!;
      if (linha.tipo === "intervalo") {
        desenharIntervalo(folha, { ...linhaInteira, ...daLinha }, linha.rotulo, limitar(daLinha.altura * 0.46, 4.4, 7));
        return;
      }
      celulaDeCabecalho(folha, { x: MARGEM, largura: larguraTempo, ...daLinha }, `${linha.indiceTempo + 1}º`, {
        tamanho: limitar(larguraTempo / 6, 4.4, 6.2),
        borda: BORDA_SUAVE,
        espessura: 0.35,
      });
      quadro.colunas.forEach((_, coluna) => {
        retangulo(folha, { x: xDaColuna(coluna), largura: larguraTurma, ...daLinha }, { borda: BORDA_SUAVE, espessura: 0.3 });
      });
    });
    for (const bloco of blocos) {
      const x = xDaColuna(quadro.colunas.findIndex(({ idTurma }) => idTurma === bloco.coluna));
      const inicio = faixas[bloco.linhaInicio]!;
      const ultima = faixas[bloco.linhaFim]!;
      const altura = ultima.topo + ultima.altura - inicio.topo;
      const { fundo, texto } = coresDaAula(folha, bloco);
      retangulo(folha, { x: x + 0.7, topo: inicio.topo + 0.7, largura: larguraTurma - 1.4, altura: altura - 1.4 }, {
        fundo,
        borda: TINTA,
        espessura: 0.45,
      });
      const tamanho = limitar((larguraTurma - 3) / 3.4, 4.1, a3 ? 7.6 : 5.6);
      escrever(
        folha,
        [bloco.disciplina, ...bloco.detalhes].join(" "),
        { x: x + 1.2, topo: inicio.topo + 1, largura: larguraTurma - 2.4, altura: altura - 2 },
        {
          negrito: true,
          alinhamento: "centro",
          tamanho,
          cor: texto,
          margem: 0.5,
          maxLinhas: Math.floor((altura - 2) / (tamanho * 1.05)),
          entrelinha: tamanho * 1.05,
        },
      );
    }
    cursor = faixas.at(-1)!.topo + faixas.at(-1)!.altura;
  }
  retangulo(folha, { ...linhaInteira, topo: folha.topo, altura: cursor - folha.topo }, { borda: TINTA, espessura: 0.7 });
}

interface ColunaRelatorio {
  rotulo: string;
  largura: number;
  alinhamento?: OpcoesTexto["alinhamento"];
}

const CENTRO = { alinhamento: "centro" } as const;
const DIREITA = { alinhamento: "direita" } as const;

const COLUNAS_DOCENTES: ColunaRelatorio[] = [
  { rotulo: "Docente", largura: 190 },
  { rotulo: "Carga prevista", largura: 80, ...CENTRO },
  { rotulo: "Alocadas", largura: 55, ...CENTRO },
  { rotulo: "Dias", largura: 40, ...CENTRO },
  { rotulo: "Janelas", largura: 48, ...CENTRO },
  { rotulo: "Situação", largura: 87, ...CENTRO },
];

const COLUNAS_SALAS: ColunaRelatorio[] = [
  { rotulo: "Espaço", largura: 170 },
  { rotulo: "Tipo", largura: 76 },
  { rotulo: "Capac.", largura: 38, ...CENTRO },
  { rotulo: "Aulas", largura: 38, ...CENTRO },
  { rotulo: "Ocupação", largura: 55, ...CENTRO },
  { rotulo: "Alunos", largura: 45, ...CENTRO },
  { rotulo: "Excessos", largura: 45, ...CENTRO },
];

const COLUNAS_VIOLACOES: ColunaRelatorio[] = [
  { rotulo: "Regra", largura: 400 },
  { rotulo: "Violações", largura: 60, ...DIREITA },
  { rotulo: "Custo", largura: 60, ...DIREITA },
];

function desenharAuditoria(documento: Documento): void {
  const { dados, fontes } = documento;
  const { professores, salas, problemas, violados } = dados;
  const { fundo: atencao } = coresDeAtencao(dados);
  let folha!: Folha;
  let cursor = 0;

  const abrir = (secao?: string) => {
    folha = abrirFolha(documento, A4_RETRATO, ROTULOS_LAYOUT.auditoria, secao && `${secao} (continuação)`);
    cursor = folha.topo;
  };
  const caixa = (altura: number) => ({ x: MARGEM, topo: cursor, largura: folha.larguraUtil, altura });

  const secao = (titulo: string) => {
    if (cursor + 24 > folha.base) abrir();
    escrever(folha, titulo, caixa(16), { negrito: true, tamanho: 10, margem: 0 });
    cursor += 18;
  };

  const cabecalho = (colunas: ColunaRelatorio[]) => {
    if (cursor + 19 > folha.base) abrir();
    retangulo(folha, caixa(18), { fundo: FUNDO_CABECALHO, borda: TINTA });
    escreverCelulas(colunas, colunas.map(({ rotulo }) => rotulo), 18, true);
  };

  const escreverCelulas = (colunas: ColunaRelatorio[], celulas: string[], altura: number, negrito = false) => {
    let x = MARGEM;
    colunas.forEach(({ largura, alinhamento = "esquerda" }, indice) => {
      escrever(folha, celulas[indice]!, { x, topo: cursor, largura, altura }, {
        negrito,
        alinhamento,
        tamanho: 7.2,
        margem: 3,
        maxLinhas: Math.floor((altura - 2) / 9),
      });
      x += largura;
    });
    cursor += altura;
  };

  /** A altura acompanha a primeira coluna, a única que quebra em mais de uma linha. */
  const linha = (titulo: string, colunas: ColunaRelatorio[], celulas: string[], fundo?: RGB) => {
    const linhas = quebrar(fontes.regular, celulas[0]!, 7.2, colunas[0]!.largura - 6);
    const altura = 10 + linhas.length * 9;
    if (cursor + altura > folha.base) {
      abrir(titulo);
      if (colunas.length > 1) cabecalho(colunas);
    }
    retangulo(folha, caixa(altura), { ...(fundo ? { fundo } : {}), borda: BORDA_SUAVE, espessura: 0.3 });
    escreverCelulas(colunas, celulas, altura);
  };
  const recado = (titulo: string, texto: string, fundo?: RGB) =>
    linha(titulo, [{ rotulo: "", largura: folha.larguraUtil }], [texto], fundo);

  abrir();
  faixa(
    folha,
    caixa(20),
    `Turmas: ${dados.totalTurmas} · Docentes: ${professores.length} · Salas: ${salas.length} · Aulas alocadas: ${dados.basePlana.length} · Regras violadas: ${violados.length}`,
  );
  cursor += 28;

  secao("1. Resumo de docentes");
  cabecalho(COLUNAS_DOCENTES);
  if (professores.length === 0) recado("Resumo de docentes", "Nenhum docente no filtro atual.");
  for (const docente of professores) {
    linha("Resumo de docentes", COLUNAS_DOCENTES, [
      docente.nome,
      `${docente.cargaMinima}–${docente.cargaMaxima}`,
      String(docente.aulasAlocadas),
      String(docente.diasTrabalhados),
      String(docente.totalJanelas),
      destacarSituacaoCarga(docente.situacaoCarga),
    ]);
  }
  cursor += 10;

  secao("2. Ocupação de salas e laboratórios");
  cabecalho(COLUNAS_SALAS);
  if (salas.length === 0) recado("Ocupação de salas", "Nenhum espaço no filtro atual.");
  for (const sala of salas) {
    linha("Ocupação de salas", COLUNAS_SALAS, [
      sala.nomeSala,
      ROTULOS_TIPO_SALA[sala.tipo],
      String(sala.capacidade),
      String(sala.totalAlocacoes),
      `${Math.round(sala.taxaOcupacao * 100)}%`,
      String(sala.totalAlunosAtendidos),
      String(sala.excessosLotacao),
    ]);
  }
  cursor += 10;

  secao("3. Violações da auditoria");
  if (!dados.temGrade) {
    recado("Violações da auditoria", "Este cenário ainda não tem grade para auditar.", atencao);
    return;
  }
  for (const problema of problemas) recado("Violações da auditoria", problema, atencao);
  if (problemas.length + violados.length === 0) recado("Violações da auditoria", "Nenhuma violação.");
  if (violados.length === 0) return;
  cabecalho(COLUNAS_VIOLACOES);
  for (const { titulo, violacoes, penalidade } of violados) {
    linha("Violações da auditoria", COLUNAS_VIOLACOES, [titulo, String(violacoes), penalidade.toLocaleString("pt-BR")]);
  }
}

/** Carrega as fontes locais versionadas do próprio build (sem CDN). */
export async function carregarFontesPdfLocais(): Promise<FontesPdf> {
  const carregar = async (arquivo: string) => {
    const resposta = await fetch(`/fontes/${arquivo}`);
    if (!resposta.ok) throw new Error("Não foi possível carregar as fontes do PDF.");
    return new Uint8Array(await resposta.arrayBuffer());
  };
  const [regular, bold] = await Promise.all([carregar("public-sans-regular.ttf"), carregar("public-sans-bold.ttf")]);
  return { regular, bold };
}

/** Gera o PDF vetorial do layout escolhido. Recebe as fontes já carregadas para permitir uso 100% offline. */
export async function gerarPdfExportacao(
  dados: ExportacaoPreparada,
  bytesDasFontes: FontesPdf,
  { brasaoPng, geradoEm = new Date(dados.geradoEm) }: OpcoesPdf = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const documento: Documento = {
    doc,
    dados,
    fontes: {
      regular: await doc.embedFont(bytesDasFontes.regular, { subset: true }),
      bold: await doc.embedFont(bytesDasFontes.bold, { subset: true }),
    },
    brasao: brasaoPng ? await doc.embedPng(brasaoPng) : null,
    folhas: [],
  };
  const { layout } = dados.config.pdf;
  doc.setTitle(`${ROTULOS_LAYOUT[layout]} — ${dados.nomeEscola}`);
  doc.setAuthor(dados.nomeEscola);
  doc.setSubject(`GeraTable · ${dados.cenarioNome}`);
  doc.setCreator("GeraTable");
  doc.setProducer("GeraTable (pdf-lib)");
  doc.setCreationDate(geradoEm);
  doc.setModificationDate(geradoEm);

  const desenhar = {
    mural_turmas: () => dados.mural.forEach((pagina) => desenharMural(documento, pagina)),
    professores: () => dados.fichas.forEach((pagina) => desenharProfessores(documento, pagina)),
    salas: () => dados.salas.forEach((sala) => desenharSala(documento, sala)),
    quadro_mestre: () => dados.quadroMestre.forEach((quadro) => desenharQuadroMestre(documento, quadro)),
    auditoria: () => desenharAuditoria(documento),
  };
  desenhar[layout]();
  if (documento.folhas.length === 0) throw new Error(SEM_PAGINAS);
  if (dados.config.detalhes.incluirRodape) desenharRodapes(documento, geradoEm);
  return doc.save();
}
