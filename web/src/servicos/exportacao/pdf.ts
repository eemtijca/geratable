// Gerador vetorial de PDF 100% local com pdf-lib, fontes Public Sans embutidas e layouts escolares.
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import {
  DIAS_SEMANA_COMPLETOS,
  DIAS_SEMANA_CURTOS,
  ROTULOS_LAYOUT,
  ROTULOS_TIPO_SALA,
  type CelulaBloco,
  type ExportacaoPreparada,
  type LinhaGrade,
  type PaginaMural,
  type PaginaProfessores,
  type PaginaQuadroMestre,
  type ResumoProfessorExportacao,
  type ResumoOcupacaoSala,
} from "../../dominio/exportacao/tipos";

export interface FontesPdf {
  regular: Uint8Array;
  bold: Uint8Array;
}

export interface OpcoesPdf {
  brasaoPng?: Uint8Array | null;
  geradoEm?: Date;
}

interface Dimensoes {
  largura: number;
  altura: number;
}

const A4_RETRATO: Dimensoes = { largura: 595.28, altura: 841.89 };
const A4_PAISAGEM: Dimensoes = { largura: 841.89, altura: 595.28 };
const A3_PAISAGEM: Dimensoes = { largura: 1190.55, altura: 841.89 };
const MARGEM = 28;

interface CoresLayout {
  texto: RGB;
  textoSecundario: RGB;
  borda: RGB;
  bordaSuave: RGB;
  cabecalhoFundo: RGB;
  intervaloFundo: RGB;
  intervaloTraco: RGB;
  papel: RGB;
  atencaoFundo: RGB;
  atencaoTexto: RGB;
  cellFill: (bloco: Pick<CelulaBloco, "corFundo" | "corTexto">) => { fundo: RGB; texto: RGB };
}

const COR_BRANCO = rgb(1, 1, 1);
const COR_TEXTO = rgb(24 / 255, 32 / 255, 27 / 255);
const COR_SECUNDARIO = rgb(74 / 255, 84 / 255, 77 / 255);
const COR_BORDA = COR_TEXTO;
const COR_BORDA_SUAVE = rgb(111 / 255, 122 / 255, 113 / 255);
const COR_CABECALHO = rgb(238 / 255, 240 / 255, 237 / 255);
const COR_INTERVALO = rgb(229 / 255, 231 / 255, 228 / 255);
const COR_INTERVALO_TRACO = rgb(154 / 255, 163 / 255, 156 / 255);
const COR_ATENCAO_FUNDO = rgb(251 / 255, 241 / 255, 221 / 255);
const COR_ATENCAO_TEXTO = rgb(138 / 255, 90 / 255, 0 / 255);

function cor(hex: string): RGB {
  const valor = Number.parseInt(hex.replace("#", ""), 16);
  return rgb(((valor >> 16) & 255) / 255, ((valor >> 8) & 255) / 255, (valor & 255) / 255);
}

function criarCores(monocromatico: boolean): CoresLayout {
  return {
    texto: COR_TEXTO,
    textoSecundario: COR_SECUNDARIO,
    borda: COR_BORDA,
    bordaSuave: COR_BORDA_SUAVE,
    cabecalhoFundo: COR_CABECALHO,
    intervaloFundo: COR_INTERVALO,
    intervaloTraco: COR_INTERVALO_TRACO,
    papel: COR_BRANCO,
    atencaoFundo: COR_ATENCAO_FUNDO,
    atencaoTexto: COR_ATENCAO_TEXTO,
    cellFill: (bloco) =>
      monocromatico
        ? { fundo: COR_BRANCO, texto: COR_TEXTO }
        : { fundo: cor(bloco.corFundo), texto: cor(bloco.corTexto) },
  };
}

interface PaginaDesenho {
  page: PDFPage;
  largura: number;
  altura: number;
  topo: number;
  base: number;
  larguraUtil: number;
  cores: CoresLayout;
}

interface OpcoesCaixaTexto {
  x: number;
  topo: number;
  largura: number;
  altura: number;
  fonte: PDFFont;
  tamanho: number;
  cor: RGB;
  alinhamento?: "esquerda" | "centro" | "direita";
  padding?: number;
  maxLinhas?: number;
  lineHeight?: number;
}

function limitar(valor: number, minimo: number, maximo: number): number {
  return Math.max(minimo, Math.min(maximo, valor));
}

function medir(fonte: PDFFont, texto: string, tamanho: number): number {
  return fonte.widthOfTextAtSize(texto, tamanho);
}

function truncar(fonte: PDFFont, texto: string, tamanho: number, larguraMaxima: number): string {
  if (medir(fonte, texto, tamanho) <= larguraMaxima) return texto;
  let corte = texto.length;
  while (corte > 1 && medir(fonte, `${texto.slice(0, corte)}…`, tamanho) > larguraMaxima) {
    corte -= 1;
  }
  return `${texto.slice(0, Math.max(1, corte))}…`;
}

function quebrar(fonte: PDFFont, texto: string, tamanho: number, larguraMaxima: number): string[] {
  if (!texto) return [""];
  const palavras = texto.split(/\s+/);
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of palavras) {
    const candidata = atual ? `${atual} ${palavra}` : palavra;
    if (medir(fonte, candidata, tamanho) <= larguraMaxima) {
      atual = candidata;
      continue;
    }
    if (atual) linhas.push(atual);
    if (medir(fonte, palavra, tamanho) <= larguraMaxima) {
      atual = palavra;
    } else {
      let resto = palavra;
      while (resto.length > 0) {
        let corte = resto.length;
        while (corte > 1 && medir(fonte, `${resto.slice(0, corte)}…`, tamanho) > larguraMaxima) {
          corte -= 1;
        }
        if (corte < resto.length) {
          linhas.push(`${resto.slice(0, Math.max(1, corte - 1))}…`);
          resto = "";
        } else {
          linhas.push(resto);
          resto = "";
        }
      }
      atual = "";
    }
  }
  if (atual) linhas.push(atual);
  return linhas.length > 0 ? linhas : [""];
}

function caixaTexto(pagina: PaginaDesenho, texto: string, opcoes: OpcoesCaixaTexto): void {
  const padding = opcoes.padding ?? 2;
  const larguraInterna = Math.max(1, opcoes.largura - padding * 2);
  const lineHeight = opcoes.lineHeight ?? opcoes.tamanho * 1.16;
  const linhas = quebrar(opcoes.fonte, texto, opcoes.tamanho, larguraInterna);
  const maxLinhasPorAltura = Math.max(
    1,
    Math.floor((opcoes.altura - padding * 2 + (lineHeight - opcoes.tamanho)) / lineHeight),
  );
  const maxLinhas = Math.min(opcoes.maxLinhas ?? maxLinhasPorAltura, maxLinhasPorAltura);
  const visiveis = linhas.slice(0, Math.max(1, maxLinhas));
  if (linhas.length > visiveis.length) {
    visiveis[visiveis.length - 1] = truncar(
      opcoes.fonte,
      visiveis[visiveis.length - 1]!,
      opcoes.tamanho,
      larguraInterna,
    );
  }
  const totalAltura = visiveis.length * lineHeight;
  const topoTexto = opcoes.topo + Math.max(padding, (opcoes.altura - totalAltura) / 2);
  visiveis.forEach((linha, indice) => {
    const xBase = opcoes.x + padding;
    const larguraLinha = medir(opcoes.fonte, linha, opcoes.tamanho);
    let xLinha = xBase;
    if (opcoes.alinhamento === "centro") {
      xLinha = opcoes.x + (opcoes.largura - larguraLinha) / 2;
    } else if (opcoes.alinhamento === "direita") {
      xLinha = opcoes.x + opcoes.largura - padding - larguraLinha;
    }
    pagina.page.drawText(linha, {
      x: xLinha,
      y:
        pagina.altura -
        topoTexto -
        indice * lineHeight -
        opcoes.tamanho -
        (lineHeight - opcoes.tamanho) / 2,
      size: opcoes.tamanho,
      font: opcoes.fonte,
      color: opcoes.cor,
    });
  });
}

function retangulo(
  pagina: PaginaDesenho,
  x: number,
  topo: number,
  largura: number,
  altura: number,
  opcoes: { fundo?: RGB; borda?: RGB; espessura?: number } = {},
): void {
  const y = pagina.altura - topo - altura;
  if (opcoes.fundo) {
    pagina.page.drawRectangle({ x, y, width: largura, height: altura, color: opcoes.fundo });
  }
  if (opcoes.borda) {
    pagina.page.drawRectangle({
      x,
      y,
      width: largura,
      height: altura,
      borderColor: opcoes.borda,
      borderWidth: opcoes.espessura ?? 0.6,
    });
  }
}

function linha(
  pagina: PaginaDesenho,
  x1: number,
  topo1: number,
  x2: number,
  topo2: number,
  corLinha: RGB,
  espessura = 0.5,
): void {
  pagina.page.drawLine({
    start: { x: x1, y: pagina.altura - topo1 },
    end: { x: x2, y: pagina.altura - topo2 },
    thickness: espessura,
    color: corLinha,
  });
}

function hachurar(
  pagina: PaginaDesenho,
  x: number,
  topo: number,
  largura: number,
  altura: number,
  cores: CoresLayout,
): void {
  retangulo(pagina, x, topo, largura, altura, { fundo: cores.intervaloFundo });
  const yBase = pagina.altura - topo - altura;
  for (let deslocamento = -altura; deslocamento < largura; deslocamento += 6) {
    const inicioX = Math.max(0, deslocamento);
    const fimX = Math.min(largura, deslocamento + altura);
    if (fimX <= inicioX) continue;
    pagina.page.drawLine({
      start: { x: x + inicioX, y: yBase + (inicioX - deslocamento) },
      end: { x: x + fimX, y: yBase + (fimX - deslocamento) },
      thickness: 0.35,
      color: cores.intervaloTraco,
    });
  }
  retangulo(pagina, x, topo, largura, altura, { borda: cores.bordaSuave, espessura: 0.4 });
}

function criarPagina(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  titulo: string,
  subtitulo: string | undefined,
  tamanho: Dimensoes,
  cores: CoresLayout,
): PaginaDesenho {
  const page = doc.addPage([tamanho.largura, tamanho.altura]);
  const pagina: PaginaDesenho = {
    page,
    largura: tamanho.largura,
    altura: tamanho.altura,
    topo: subtitulo ? 84 : 80,
    base: tamanho.altura - (dados.config.detalhes.incluirRodape ? 30 : 18),
    larguraUtil: tamanho.largura - MARGEM * 2,
    cores,
  };
  let textoX = MARGEM;
  if (brasao) {
    const dimensoes = brasao.scaleToFit(44, 38);
    page.drawImage(brasao, {
      x: MARGEM,
      y: tamanho.altura - 22 - dimensoes.height,
      width: dimensoes.width,
      height: dimensoes.height,
    });
    textoX = MARGEM + 54;
  }
  const larguraCabecalho = tamanho.largura - textoX - MARGEM;
  page.drawText(truncar(fontes.bold, dados.config.cabecalho.nomeEscola, 12, larguraCabecalho), {
    x: textoX,
    y: tamanho.altura - 31,
    size: 12,
    font: fontes.bold,
    color: cores.texto,
  });
  const institucional = [
    `Ano letivo ${dados.config.cabecalho.anoLetivo}`,
    dados.config.cabecalho.subtituloVigencia,
    `Cenário: ${dados.cenarioNome}`,
  ]
    .filter(Boolean)
    .join(" · ");
  page.drawText(truncar(fontes.regular, institucional, 8, larguraCabecalho), {
    x: textoX,
    y: tamanho.altura - 43,
    size: 8,
    font: fontes.regular,
    color: cores.textoSecundario,
  });
  page.drawText(truncar(fontes.bold, titulo, 10.5, larguraCabecalho), {
    x: textoX,
    y: tamanho.altura - 57,
    size: 10.5,
    font: fontes.bold,
    color: cores.texto,
  });
  if (subtitulo) {
    page.drawText(truncar(fontes.regular, subtitulo, 8, larguraCabecalho), {
      x: textoX,
      y: tamanho.altura - 68,
      size: 8,
      font: fontes.regular,
      color: cores.textoSecundario,
    });
  }
  linha(pagina, MARGEM, 74, tamanho.largura - MARGEM, 74, cores.bordaSuave, 0.5);
  return pagina;
}

function desenharRodapes(
  paginas: PaginaDesenho[],
  dados: ExportacaoPreparada,
  fontes: { regular: PDFFont; bold: PDFFont },
  geradoEm: Date,
): void {
  if (!dados.config.detalhes.incluirRodape) return;
  const data = `${String(geradoEm.getDate()).padStart(2, "0")}/${String(
    geradoEm.getMonth() + 1,
  ).padStart(2, "0")}/${geradoEm.getFullYear()} ${String(geradoEm.getHours()).padStart(2, "0")}:${String(
    geradoEm.getMinutes(),
  ).padStart(2, "0")}`;
  paginas.forEach((pagina, indice) => {
    linha(
      pagina,
      MARGEM,
      pagina.altura - 23,
      pagina.largura - MARGEM,
      pagina.altura - 23,
      pagina.cores.bordaSuave,
      0.4,
    );
    const textoEsquerda = truncar(
      fontes.regular,
      `Gerado em ${data} · ${dados.config.cabecalho.nomeEscola} · Cenário: ${dados.cenarioNome} (${dados.cenarioSituacao})`,
      7,
      pagina.largura - MARGEM * 2 - 96,
    );
    pagina.page.drawText(textoEsquerda, {
      x: MARGEM,
      y: 12,
      size: 7,
      font: fontes.regular,
      color: pagina.cores.textoSecundario,
    });
    const paginacao = `Página ${indice + 1} de ${paginas.length}`;
    pagina.page.drawText(paginacao, {
      x: pagina.largura - MARGEM - medir(fontes.regular, paginacao, 7),
      y: 12,
      size: 7,
      font: fontes.regular,
      color: pagina.cores.textoSecundario,
    });
  });
}

function alturasLinhas(linhas: LinhaGrade[], alturaDisponivel: number): number[] {
  const pesoTotal = linhas.reduce((soma, item) => soma + (item.tipo === "intervalo" ? 0.6 : 1), 0);
  const unidade = alturaDisponivel / Math.max(0.001, pesoTotal);
  return linhas.map((item) => unidade * (item.tipo === "intervalo" ? 0.6 : 1));
}

function disciplinaExibida(
  dados: ExportacaoPreparada,
  bloco: { siglaDisciplina: string; nomeDisciplina: string },
): string {
  return dados.config.detalhes.disciplina === "nome"
    ? bloco.nomeDisciplina
    : bloco.siglaDisciplina;
}

function detalhesBloco(
  dados: ExportacaoPreparada,
  bloco: Pick<CelulaBloco, "nomesProfessores" | "nomeSala">,
  incluirSalaPadrao = true,
): string[] {
  const linhas: string[] = [];
  if (!dados.config.detalhes.ocultarProfessores && bloco.nomesProfessores.length > 0) {
    linhas.push(bloco.nomesProfessores.join(" / "));
  }
  if (incluirSalaPadrao && dados.config.detalhes.incluirSala && bloco.nomeSala) {
    linhas.push(bloco.nomeSala);
  }
  return linhas;
}

function desenharCabecalhoDias(
  pagina: PaginaDesenho,
  x: number,
  topo: number,
  larguraTempo: number,
  larguraDia: number,
  dias: number[],
  fontes: { regular: PDFFont; bold: PDFFont },
  altura: number,
  rotulosCurtos: boolean,
): number {
  const { cores } = pagina;
  retangulo(pagina, x, topo, larguraTempo, altura, {
    fundo: cores.cabecalhoFundo,
    borda: cores.borda,
    espessura: 0.5,
  });
  caixaTexto(pagina, "Horário", {
    x,
    topo,
    largura: larguraTempo,
    altura,
    fonte: fontes.bold,
    tamanho: limitar(larguraTempo / 6.5, 5.6, 7.5),
    cor: cores.texto,
    alinhamento: "centro",
    padding: 1,
    maxLinhas: 1,
  });
  dias.forEach((dia, indice) => {
    const xDia = x + larguraTempo + indice * larguraDia;
    retangulo(pagina, xDia, topo, larguraDia, altura, {
      fundo: cores.cabecalhoFundo,
      borda: cores.borda,
      espessura: 0.5,
    });
    const rotulo = rotulosCurtos
      ? (DIAS_SEMANA_CURTOS[dia] ?? `D${dia}`)
      : (DIAS_SEMANA_COMPLETOS[dia] ?? `Dia ${dia}`);
    caixaTexto(pagina, rotulo, {
      x: xDia,
      topo,
      largura: larguraDia,
      altura,
      fonte: fontes.bold,
      tamanho: limitar(larguraDia / 10, 5.2, 8),
      cor: cores.texto,
      alinhamento: "centro",
      padding: 1,
      maxLinhas: 1,
    });
  });
  return topo + altura;
}

function desenharBloco(
  pagina: PaginaDesenho,
  dados: ExportacaoPreparada,
  bloco: CelulaBloco,
  x: number,
  topo: number,
  largura: number,
  altura: number,
  fontes: { regular: PDFFont; bold: PDFFont },
  opcoes: { compacto: boolean; mostrarLotacao: boolean },
): void {
  const fill = pagina.cores.cellFill(bloco);
  retangulo(pagina, x + 1, topo + 1, Math.max(1, largura - 2), Math.max(1, altura - 2), {
    fundo: fill.fundo,
    borda: pagina.cores.borda,
    espessura: 0.55,
  });
  const disciplina = disciplinaExibida(dados, bloco);
  const detalhes = detalhesBloco(dados, bloco, !opcoes.mostrarLotacao);
  if (opcoes.mostrarLotacao) {
    const lotacao = `${bloco.quantidadeAlunos}/${bloco.capacidadeSala ?? "—"}${
      bloco.excessoLotacao ? " (excesso)" : ""
    }`;
    detalhes.push(lotacao);
  }
  const padding = 3;
  const larguraInterna = Math.max(2, largura - padding * 2 - 2);
  const alturaInterna = Math.max(2, altura - padding * 2 - 2);
  const compacto = opcoes.compacto;
  const tamanhoDisciplina = limitar(
    compacto
      ? Math.min(larguraInterna / 5.2, alturaInterna * 0.36)
      : Math.min(largura / 5.5, altura * 0.3),
    5,
    compacto ? 10 : 17,
  );
  const linhasDisciplina = quebrar(fontes.bold, disciplina, tamanhoDisciplina, larguraInterna);
  const maxDisciplina = Math.max(
    1,
    Math.floor((alturaInterna * 0.58) / (tamanhoDisciplina * 1.04)),
  );
  const visiveisDisciplina = linhasDisciplina.slice(0, compacto ? Math.min(2, maxDisciplina) : maxDisciplina);
  if (linhasDisciplina.length > visiveisDisciplina.length) {
    visiveisDisciplina[visiveisDisciplina.length - 1] = truncar(
      fontes.bold,
      visiveisDisciplina[visiveisDisciplina.length - 1]!,
      tamanhoDisciplina,
      larguraInterna,
    );
  }
  let cursor = topo + padding + 1;
  visiveisDisciplina.forEach((linhaTexto) => {
    pagina.page.drawText(linhaTexto, {
      x: x + padding + 1,
      y: pagina.altura - cursor - tamanhoDisciplina,
      size: tamanhoDisciplina,
      font: fontes.bold,
      color: fill.texto,
    });
    cursor += tamanhoDisciplina * 1.04;
  });
  const tamanhoDetalhe = limitar(
    compacto ? tamanhoDisciplina * 0.64 : Math.min(tamanhoDisciplina * 0.56, 8),
    4.4,
    8.2,
  );
  const linhasDetalhe: string[] = [];
  for (const detalhe of detalhes) {
    linhasDetalhe.push(...quebrar(fontes.regular, detalhe, tamanhoDetalhe, larguraInterna));
  }
  const restante = topo + altura - padding - cursor - 1;
  const maxDetalhe = Math.max(0, Math.floor(restante / (tamanhoDetalhe * 1.08)));
  linhasDetalhe.slice(0, maxDetalhe).forEach((linhaTexto, indice) => {
    const valor =
      indice === maxDetalhe - 1 && linhasDetalhe.length > maxDetalhe
        ? truncar(fontes.regular, `${linhaTexto} …`, tamanhoDetalhe, larguraInterna)
        : linhaTexto;
    pagina.page.drawText(valor, {
      x: x + padding + 1,
      y: pagina.altura - cursor - indice * tamanhoDetalhe * 1.08 - tamanhoDetalhe,
      size: tamanhoDetalhe,
      font: fontes.regular,
      color: fill.texto,
    });
  });
}

interface OpcoesGrade {
  x: number;
  topo: number;
  largura: number;
  altura: number;
  dias: number[];
  linhas: LinhaGrade[];
  blocos: CelulaBloco[];
  fontes: { regular: PDFFont; bold: PDFFont };
  larguraTempo?: number;
  compacto?: boolean;
  mostrarLotacao?: boolean;
  chavesJanela?: string[];
  idTurno?: string;
}

function desenharGrade(pagina: PaginaDesenho, dados: ExportacaoPreparada, opcoes: OpcoesGrade): void {
  const {
    x,
    topo,
    largura,
    altura,
    dias,
    linhas,
    blocos,
    fontes,
    compacto = false,
    mostrarLotacao = false,
    chavesJanela = [],
    idTurno,
  } = opcoes;
  const { cores } = pagina;
  const larguraTempo = opcoes.larguraTempo ?? limitar(largura * 0.105, 30, 54);
  const larguraDia = (largura - larguraTempo) / Math.max(1, dias.length);
  const alturaCabecalho = compacto ? 15 : 20;
  const topoLinhas = desenharCabecalhoDias(
    pagina,
    x,
    topo,
    larguraTempo,
    larguraDia,
    dias,
    fontes,
    alturaCabecalho,
    compacto || larguraDia < 58,
  );
  const alturas = alturasLinhas(linhas, Math.max(1, altura - alturaCabecalho));
  const tops: number[] = [];
  const alts: number[] = [];
  let cursor = topoLinhas;
  linhas.forEach((_, indice) => {
    tops.push(cursor);
    alts.push(alturas[indice]!);
    cursor += alturas[indice]!;
  });

  retangulo(pagina, x, topoLinhas, largura, cursor - topoLinhas, { fundo: cores.papel });

  linhas.forEach((linhaAtual, indiceLinha) => {
    const topoLinha = tops[indiceLinha]!;
    const alturaLinha = alts[indiceLinha]!;
    if (linhaAtual.tipo === "intervalo") {
      hachurar(pagina, x, topoLinha, largura, alturaLinha, cores);
      const rotulo = `${linhaAtual.rotulo} · ${linhaAtual.intervaloMinutos ?? 0} min`;
      const tamanho = limitar(alturaLinha * 0.42, 5.2, 8);
      caixaTexto(pagina, rotulo, {
        x,
        topo: topoLinha,
        largura,
        altura: alturaLinha,
        fonte: fontes.bold,
        tamanho,
        cor: cores.texto,
        alinhamento: "centro",
        padding: 1,
        maxLinhas: 1,
      });
      return;
    }
    retangulo(pagina, x, topoLinha, larguraTempo, alturaLinha, {
      fundo: cores.cabecalhoFundo,
      borda: cores.bordaSuave,
      espessura: 0.4,
    });
    const rotuloTempo = compacto ? `${linhaAtual.indiceTempo + 1}º` : linhaAtual.rotulo;
    const tamanhoRotulo = limitar(Math.min(7.2, larguraTempo / 6), 5, 7.2);
    if (alturaLinha >= 19) {
      caixaTexto(pagina, rotuloTempo, {
        x,
        topo: topoLinha + 1,
        largura: larguraTempo,
        altura: Math.min(11, alturaLinha * 0.48),
        fonte: fontes.bold,
        tamanho: tamanhoRotulo,
        cor: cores.texto,
        alinhamento: "centro",
        padding: 1,
        maxLinhas: 1,
      });
      caixaTexto(pagina, linhaAtual.horario, {
        x,
        topo: topoLinha + alturaLinha - Math.min(10, alturaLinha * 0.42) - 1,
        largura: larguraTempo,
        altura: Math.min(10, alturaLinha * 0.42),
        fonte: fontes.regular,
        tamanho: limitar(tamanhoRotulo - 1.2, 4.4, 6),
        cor: cores.textoSecundario,
        alinhamento: "centro",
        padding: 1,
        maxLinhas: 1,
      });
    } else {
      caixaTexto(pagina, rotuloTempo, {
        x,
        topo: topoLinha,
        largura: larguraTempo,
        altura: alturaLinha,
        fonte: fontes.bold,
        tamanho: tamanhoRotulo,
        cor: cores.texto,
        alinhamento: "centro",
        padding: 1,
        maxLinhas: 1,
      });
    }
    dias.forEach((dia, indiceDia) => {
      const xDia = x + larguraTempo + indiceDia * larguraDia;
      const chave = `${dia}|${idTurno ?? ""}|${linhaAtual.indiceTempo}`;
      if (chavesJanela.includes(chave)) {
        retangulo(pagina, xDia + 1, topoLinha + 1, larguraDia - 2, alturaLinha - 2, {
          fundo: cores.atencaoFundo,
          borda: cores.bordaSuave,
          espessura: 0.35,
        });
        const tamanhoJanela = limitar(Math.min(larguraDia / 7, alturaLinha * 0.48), 4.6, 6.6);
        if (medir(fontes.bold, "Janela", tamanhoJanela) <= larguraDia - 4) {
          caixaTexto(pagina, "Janela", {
            x: xDia,
            topo: topoLinha,
            largura: larguraDia,
            altura: alturaLinha,
            fonte: fontes.bold,
            tamanho: tamanhoJanela,
            cor: cores.atencaoTexto,
            alinhamento: "centro",
            padding: 1,
            maxLinhas: 1,
          });
        }
      }
      retangulo(pagina, xDia, topoLinha, larguraDia, alturaLinha, {
        borda: cores.bordaSuave,
        espessura: 0.35,
      });
    });
  });

  for (const bloco of blocos) {
    const indiceDia = dias.indexOf(bloco.dia);
    if (indiceDia < 0) continue;
    if (
      bloco.linhaInicio < 0 ||
      bloco.linhaFim >= linhas.length ||
      bloco.linhaInicio > bloco.linhaFim ||
      linhas[bloco.linhaInicio]?.tipo !== "tempo"
    ) {
      continue;
    }
    const xDia = x + larguraTempo + indiceDia * larguraDia;
    const topoBloco = tops[bloco.linhaInicio]!;
    const fimBloco = tops[bloco.linhaFim]! + alts[bloco.linhaFim]!;
    desenharBloco(
      pagina,
      dados,
      bloco,
      xDia,
      topoBloco,
      larguraDia,
      fimBloco - topoBloco,
      fontes,
      { compacto, mostrarLotacao },
    );
  }
  retangulo(pagina, x, topo, largura, cursor - topo, { borda: cores.borda, espessura: 0.7 });
}

function desenharMural(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  paginaDados: PaginaMural,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  cores: CoresLayout,
): PaginaDesenho {
  const pagina = criarPagina(
    doc,
    dados,
    fontes,
    brasao,
    `Mural de Turmas — ${paginaDados.nomeTurma}`,
    `Turno: ${paginaDados.nomeTurno} · ${dados.temResultado ? "Grade publicada" : "Sem resultado de otimização"}`,
    A4_PAISAGEM,
    cores,
  );
  desenharGrade(pagina, dados, {
    x: MARGEM,
    topo: pagina.topo,
    largura: pagina.larguraUtil,
    altura: pagina.base - pagina.topo,
    dias: paginaDados.dias,
    linhas: paginaDados.linhas,
    blocos: paginaDados.blocos,
    fontes,
    larguraTempo: 58,
    compacto: false,
    mostrarLotacao: false,
  });
  return pagina;
}

function desenharFichaProfessor(
  pagina: PaginaDesenho,
  dados: ExportacaoPreparada,
  professor: ResumoProfessorExportacao,
  x: number,
  topo: number,
  largura: number,
  altura: number,
  fontes: { regular: PDFFont; bold: PDFFont },
): void {
  const { cores } = pagina;
  let cursor = topo;
  retangulo(pagina, x, cursor, largura, 22, {
    fundo: cores.cabecalhoFundo,
    borda: cores.bordaSuave,
    espessura: 0.4,
  });
  caixaTexto(pagina, professor.nome, {
    x: x + 5,
    topo: cursor,
    largura: largura - 10,
    altura: 22,
    fonte: fontes.bold,
    tamanho: 11,
    cor: cores.texto,
    padding: 1,
    maxLinhas: 1,
  });
  cursor += 26;
  caixaTexto(
    pagina,
    `Aulas alocadas: ${professor.aulasAlocadas} · Carga prevista: ${professor.cargaMinima}–${professor.cargaMaxima} aulas · Dias na escola: ${professor.diasTrabalhados} · Janelas: ${professor.totalJanelas}`,
    {
      x,
      topo: cursor,
      largura,
      altura: 12,
      fonte: fontes.regular,
      tamanho: 7.2,
      cor: cores.textoSecundario,
      padding: 0,
      maxLinhas: 1,
    },
  );
  cursor += 15;
  const assinatura = dados.config.pdf.incluirLinhaAssinatura;
  const rodapeAltura = assinatura ? 30 : 4;
  const disponivelTurnos = Math.max(24, topo + altura - cursor - rodapeAltura);
  const turnos = professor.turnos;
  if (turnos.length === 0) {
    retangulo(pagina, x, cursor, largura, 24, {
      fundo: cores.papel,
      borda: cores.bordaSuave,
      espessura: 0.4,
    });
    caixaTexto(pagina, "Sem aulas alocadas neste filtro.", {
      x: x + 4,
      topo: cursor,
      largura: largura - 8,
      altura: 24,
      fonte: fontes.regular,
      tamanho: 8,
      cor: cores.textoSecundario,
      padding: 0,
      maxLinhas: 1,
    });
  } else {
    const unidade = disponivelTurnos / turnos.length;
    turnos.forEach((turno, indiceTurno) => {
      const topoTurno = cursor + indiceTurno * unidade;
      caixaTexto(pagina, turno.nomeTurno, {
        x,
        topo: topoTurno,
        largura,
        altura: 11,
        fonte: fontes.bold,
        tamanho: 8.2,
        cor: cores.texto,
        padding: 0,
        maxLinhas: 1,
      });
      desenharGrade(pagina, dados, {
        x,
        topo: topoTurno + 12,
        largura,
        altura: Math.max(18, unidade - 15),
        dias: dados.dias,
        linhas: turno.linhas,
        blocos: turno.blocos,
        fontes,
        larguraTempo: limitar(largura * 0.09, 26, 38),
        compacto: true,
        chavesJanela: turno.chavesJanela,
        idTurno: turno.idTurno,
      });
    });
  }
  if (assinatura) {
    const topoLinha = topo + altura - 15;
    const xLinha = x + largura * 0.48;
    linha(pagina, xLinha, topoLinha, x + largura, topoLinha, cores.borda, 0.6);
    caixaTexto(pagina, "Ciência / Assinatura do Docente", {
      x: xLinha,
      topo: topoLinha + 2,
      largura: largura * 0.52,
      altura: 10,
      fonte: fontes.regular,
      tamanho: 6.6,
      cor: cores.textoSecundario,
      padding: 0,
      maxLinhas: 1,
    });
  }
}

function desenharPaginaProfessores(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  paginaDados: PaginaProfessores,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  cores: CoresLayout,
): PaginaDesenho {
  const quantidade = paginaDados.professores.length;
  const titulo =
    quantidade === 1
      ? `Horário Individual — ${paginaDados.professores[0]!.nome}`
      : `Horários Individuais (${quantidade} docentes)`;
  const pagina = criarPagina(
    doc,
    dados,
    fontes,
    brasao,
    titulo,
    `${dados.temResultado ? "Grade publicada" : "Sem resultado de otimização"} · Janelas marcadas em células vazias entre aulas`,
    A4_RETRATO,
    cores,
  );
  const alturaTotal = pagina.base - pagina.topo;
  const gap = 14;
  const alturaBloco = (alturaTotal - gap * (quantidade - 1)) / quantidade;
  paginaDados.professores.forEach((professor, indice) => {
    const topoBloco = pagina.topo + indice * (alturaBloco + gap);
    desenharFichaProfessor(
      pagina,
      dados,
      professor,
      MARGEM,
      topoBloco,
      pagina.larguraUtil,
      alturaBloco,
      fontes,
    );
    if (indice < quantidade - 1) {
      const ySeparador = topoBloco + alturaBloco + gap / 2;
      linha(pagina, MARGEM, ySeparador, pagina.largura - MARGEM, ySeparador, cores.bordaSuave, 0.4);
    }
  });
  return pagina;
}

function criarPaginaSala(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  sala: ResumoOcupacaoSala,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  cores: CoresLayout,
  continuacao: boolean,
): { pagina: PaginaDesenho; cursor: number } {
  const pagina = criarPagina(
    doc,
    dados,
    fontes,
    brasao,
    `Ocupação de Salas e Laboratórios — ${sala.nomeSala}${continuacao ? " (continuação)" : ""}`,
    `${ROTULOS_TIPO_SALA[sala.tipo]} · Capacidade ${sala.capacidade} alunos · ${dados.temResultado ? "Grade publicada" : "Sem resultado de otimização"}`,
    A4_PAISAGEM,
    cores,
  );
  let cursor = pagina.topo;
  retangulo(pagina, MARGEM, cursor, pagina.larguraUtil, 22, {
    fundo: cores.cabecalhoFundo,
    borda: cores.bordaSuave,
    espessura: 0.4,
  });
  caixaTexto(
    pagina,
    `Aulas alocadas: ${sala.totalAlocacoes} · Taxa de ocupação: ${Math.round(sala.taxaOcupacao * 100)}% · Alunos atendidos: ${sala.totalAlunosAtendidos} · Excesso de lotação: ${sala.excessosLotacao} aula(s)`,
    {
      x: MARGEM + 4,
      topo: cursor,
      largura: pagina.larguraUtil - 8,
      altura: 22,
      fonte: fontes.regular,
      tamanho: 8,
      cor: cores.texto,
      padding: 0,
      maxLinhas: 1,
    },
  );
  cursor += 30;
  return { pagina, cursor };
}

function desenharPaginasSalas(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  sala: ResumoOcupacaoSala,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  cores: CoresLayout,
): PaginaDesenho[] {
  const paginas: PaginaDesenho[] = [];
  if (sala.turnos.length === 0) {
    const { pagina, cursor } = criarPaginaSala(doc, dados, sala, fontes, brasao, cores, false);
    retangulo(pagina, MARGEM, cursor, pagina.larguraUtil, 26, {
      fundo: cores.papel,
      borda: cores.bordaSuave,
      espessura: 0.4,
    });
    caixaTexto(pagina, "Sem alocações para este espaço no filtro atual.", {
      x: MARGEM + 4,
      topo: cursor,
      largura: pagina.larguraUtil - 8,
      altura: 26,
      fonte: fontes.regular,
      tamanho: 8,
      cor: cores.textoSecundario,
      padding: 0,
      maxLinhas: 1,
    });
    return [pagina];
  }
  let indiceTurno = 0;
  let continuacao = false;
  while (indiceTurno < sala.turnos.length) {
    const { pagina, cursor: cursorInicial } = criarPaginaSala(
      doc,
      dados,
      sala,
      fontes,
      brasao,
      cores,
      continuacao,
    );
    paginas.push(pagina);
    let cursor = cursorInicial;
    let turnosNaPagina = 0;
    while (indiceTurno < sala.turnos.length) {
      const turno = sala.turnos[indiceTurno]!;
      const restantes = sala.turnos.length - indiceTurno;
      const cabecalhoTurno = 13;
      const alturaMinima = 16 + turno.linhas.length * 7 + cabecalhoTurno;
      const disponivel = pagina.base - cursor;
      if (turnosNaPagina > 0 && disponivel < alturaMinima) break;
      if (turnosNaPagina === 0 && disponivel < 20) break;
      caixaTexto(pagina, turno.nomeTurno, {
        x: MARGEM,
        topo: cursor,
        largura: pagina.larguraUtil,
        altura: 12,
        fonte: fontes.bold,
        tamanho: 8.5,
        cor: cores.texto,
        padding: 0,
        maxLinhas: 1,
      });
      cursor += cabecalhoTurno;
      const alturaDisponivel = Math.max(20, pagina.base - cursor);
      const alturaGrade =
        restantes <= 1
          ? alturaDisponivel
          : Math.max(alturaMinima - cabecalhoTurno, Math.min(alturaDisponivel, alturaDisponivel / Math.min(restantes, 3)));
      desenharGrade(pagina, dados, {
        x: MARGEM,
        topo: cursor,
        largura: pagina.larguraUtil,
        altura: Math.min(alturaDisponivel, alturaGrade),
        dias: dados.dias,
        linhas: turno.linhas,
        blocos: turno.blocos,
        fontes,
        compacto: turno.linhas.length > 8,
        mostrarLotacao: true,
        idTurno: turno.idTurno,
      });
      cursor += Math.min(alturaDisponivel, alturaGrade) + 8;
      indiceTurno += 1;
      turnosNaPagina += 1;
    }
    continuacao = true;
    if (turnosNaPagina === 0 && cursor >= pagina.base) {
      // Evita laço infinito em condições extremas: avança o turno mesmo sem espaço mínimo.
      indiceTurno += 1;
    }
  }
  return paginas;
}

function desenharQuadroMestre(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  quadro: PaginaQuadroMestre,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  cores: CoresLayout,
): PaginaDesenho {
  const tamanho = quadro.formato === "a3" ? A3_PAISAGEM : A4_PAISAGEM;
  const parte = quadro.totalPartes > 1 ? ` · Parte ${quadro.parte} de ${quadro.totalPartes}` : "";
  const pagina = criarPagina(
    doc,
    dados,
    fontes,
    brasao,
    `Quadro Mestre — ${quadro.nomeTurno}${parte}`,
    `${quadro.colunas.length} turma(s) neste quadro · ${dados.temResultado ? "Grade publicada" : "Sem resultado de otimização"}`,
    tamanho,
    cores,
  );
  const a3 = quadro.formato === "a3";
  const larguraTempo = a3 ? 48 : 34;
  const larguraTurma = (pagina.larguraUtil - larguraTempo) / Math.max(1, quadro.colunas.length);
  const alturaCabecalhoTurmas = a3 ? 26 : 22;
  const alturaCabecalhoDia = a3 ? 14 : 11;
  const dias = quadro.dias;
  const totalDias = Math.max(1, dias.length);
  const somaPesos = dias.reduce(
    (soma, dia) =>
      soma + dia.linhas.reduce((s, item) => s + (item.tipo === "intervalo" ? 0.55 : 1), 0),
    0,
  );
  const alturaDisponivel =
    pagina.base - pagina.topo - alturaCabecalhoTurmas - totalDias * alturaCabecalhoDia - 2;
  const unidade = Math.max(0.01, alturaDisponivel / Math.max(0.01, somaPesos));
  let cursor = pagina.topo;
  retangulo(pagina, MARGEM, cursor, larguraTempo, alturaCabecalhoTurmas, {
    fundo: cores.cabecalhoFundo,
    borda: cores.borda,
    espessura: 0.5,
  });
  caixaTexto(pagina, "Dia / Tempo", {
    x: MARGEM,
    topo: cursor,
    largura: larguraTempo,
    altura: alturaCabecalhoTurmas,
    fonte: fontes.bold,
    tamanho: a3 ? 7 : 5.6,
    cor: cores.texto,
    alinhamento: "centro",
    padding: 1,
    maxLinhas: 2,
  });
  quadro.colunas.forEach((coluna, indice) => {
    const xTurma = MARGEM + larguraTempo + indice * larguraTurma;
    retangulo(pagina, xTurma, cursor, larguraTurma, alturaCabecalhoTurmas, {
      fundo: cores.cabecalhoFundo,
      borda: cores.borda,
      espessura: 0.5,
    });
    caixaTexto(pagina, coluna.nomeCurto, {
      x: xTurma,
      topo: cursor,
      largura: larguraTurma,
      altura: alturaCabecalhoTurmas,
      fonte: fontes.bold,
      tamanho: a3 ? 7.6 : 6.2,
      cor: cores.texto,
      alinhamento: "centro",
      padding: 1,
      maxLinhas: 2,
    });
  });
  cursor += alturaCabecalhoTurmas;
  const colunaPorTurma = new Map(quadro.colunas.map((coluna, indice) => [coluna.idTurma, indice]));

  for (const dia of dias) {
    retangulo(pagina, MARGEM, cursor, pagina.larguraUtil, alturaCabecalhoDia, {
      fundo: cores.cabecalhoFundo,
      borda: cores.bordaSuave,
      espessura: 0.4,
    });
    caixaTexto(pagina, DIAS_SEMANA_COMPLETOS[dia.dia] ?? `Dia ${dia.dia}`, {
      x: MARGEM + 3,
      topo: cursor,
      largura: pagina.larguraUtil - 6,
      altura: alturaCabecalhoDia,
      fonte: fontes.bold,
      tamanho: a3 ? 7.2 : 5.8,
      cor: cores.texto,
      padding: 0,
      maxLinhas: 1,
    });
    cursor += alturaCabecalhoDia;
    const tops: number[] = [];
    const alts: number[] = [];
    dia.linhas.forEach((linhaAtual) => {
      const alturaLinha = unidade * (linhaAtual.tipo === "intervalo" ? 0.55 : 1);
      tops.push(cursor);
      alts.push(alturaLinha);
      if (linhaAtual.tipo === "intervalo") {
        hachurar(pagina, MARGEM, cursor, pagina.larguraUtil, alturaLinha, cores);
        const rotulo = `${linhaAtual.rotulo} · ${linhaAtual.intervaloMinutos ?? 0} min`;
        const tamanho = limitar(alturaLinha * 0.46, 4.4, 7);
        if (medir(fontes.bold, rotulo, tamanho) <= pagina.larguraUtil - 8) {
          caixaTexto(pagina, rotulo, {
            x: MARGEM,
            topo: cursor,
            largura: pagina.larguraUtil,
            altura: alturaLinha,
            fonte: fontes.bold,
            tamanho,
            cor: cores.texto,
            alinhamento: "centro",
            padding: 1,
            maxLinhas: 1,
          });
        }
      } else {
        retangulo(pagina, MARGEM, cursor, larguraTempo, alturaLinha, {
          fundo: cores.cabecalhoFundo,
          borda: cores.bordaSuave,
          espessura: 0.35,
        });
        caixaTexto(pagina, `${linhaAtual.indiceTempo + 1}º`, {
          x: MARGEM,
          topo: cursor,
          largura: larguraTempo,
          altura: alturaLinha,
          fonte: fontes.bold,
          tamanho: limitar(Math.min(6.2, larguraTempo / 6), 4.4, 6.2),
          cor: cores.texto,
          alinhamento: "centro",
          padding: 1,
          maxLinhas: 1,
        });
        quadro.colunas.forEach((_, indice) => {
          const xTurma = MARGEM + larguraTempo + indice * larguraTurma;
          retangulo(pagina, xTurma, cursor, larguraTurma, alturaLinha, {
            borda: cores.bordaSuave,
            espessura: 0.3,
          });
        });
      }
      cursor += alturaLinha;
    });
    for (const bloco of dia.blocos) {
      const indiceTurma = colunaPorTurma.get(bloco.idTurma);
      if (indiceTurma === undefined) continue;
      if (
        bloco.linhaInicio < 0 ||
        bloco.linhaFim >= dia.linhas.length ||
        bloco.linhaInicio > bloco.linhaFim
      ) {
        continue;
      }
      const xTurma = MARGEM + larguraTempo + indiceTurma * larguraTurma;
      const topoBloco = tops[bloco.linhaInicio]!;
      const fimBloco = tops[bloco.linhaFim]! + alts[bloco.linhaFim]!;
      const fill = cores.cellFill({
        corFundo: bloco.corFundo,
        corTexto: bloco.corTexto,
      });
      retangulo(pagina, xTurma + 0.7, topoBloco + 0.7, larguraTurma - 1.4, fimBloco - topoBloco - 1.4, {
        fundo: fill.fundo,
        borda: cores.borda,
        espessura: 0.45,
      });
      const textoDisciplina =
        dados.config.detalhes.disciplina === "nome"
          ? bloco.nomeDisciplina
          : bloco.siglaDisciplina;
      const conteudo = bloco.textoProfessor
        ? `${textoDisciplina} ${bloco.textoProfessor}`
        : textoDisciplina;
      const tamanho = limitar(
        Math.min(a3 ? 7.6 : 5.6, (larguraTurma - 3) / 3.4),
        4.1,
        a3 ? 8.2 : 6.2,
      );
      caixaTexto(pagina, conteudo, {
        x: xTurma + 1.2,
        topo: topoBloco + 1,
        largura: larguraTurma - 2.4,
        altura: fimBloco - topoBloco - 2,
        fonte: fontes.bold,
        tamanho,
        cor: fill.texto,
        alinhamento: "centro",
        padding: 0.5,
        maxLinhas: Math.max(1, Math.floor((fimBloco - topoBloco - 2) / (tamanho * 1.05))),
        lineHeight: tamanho * 1.05,
      });
    }
  }
  retangulo(pagina, MARGEM, pagina.topo, pagina.larguraUtil, cursor - pagina.topo, {
    borda: cores.borda,
    espessura: 0.7,
  });
  return pagina;
}

interface ColunaRelatorio {
  rotulo: string;
  largura: number;
  alinhamento?: "esquerda" | "centro" | "direita";
}

function desenharRelatorioAuditoria(
  doc: PDFDocument,
  dados: ExportacaoPreparada,
  fontes: { regular: PDFFont; bold: PDFFont },
  brasao: PDFImage | null,
  cores: CoresLayout,
): PaginaDesenho[] {
  const paginas: PaginaDesenho[] = [];
  const relatorio = dados.auditoria;
  let paginaAtual!: PaginaDesenho;
  let cursor = 0;

  const novaPagina = (subtitulo?: string) => {
    const pagina = criarPagina(
      doc,
      dados,
      fontes,
      brasao,
      "Relatório de Auditoria e Lotação",
      subtitulo ??
        `${dados.cenarioNome} · ${dados.temResultado ? "Auditoria do cenário" : "Cenário sem resultado de otimização"}`,
      A4_RETRATO,
      cores,
    );
    paginas.push(pagina);
    paginaAtual = pagina;
    cursor = pagina.topo;
  };

  const desenharTituloSecao = (titulo: string) => {
    if (cursor + 24 > paginaAtual.base) novaPagina(`${titulo} (continuação)`);
    caixaTexto(paginaAtual, titulo, {
      x: MARGEM,
      topo: cursor,
      largura: paginaAtual.larguraUtil,
      altura: 16,
      fonte: fontes.bold,
      tamanho: 10,
      cor: cores.texto,
      padding: 0,
      maxLinhas: 1,
    });
    cursor += 18;
  };

  const cabecalhoTabela = (colunas: ColunaRelatorio[]) => {
    if (cursor + 19 > paginaAtual.base) novaPagina();
    retangulo(paginaAtual, MARGEM, cursor, paginaAtual.larguraUtil, 18, {
      fundo: cores.cabecalhoFundo,
      borda: cores.borda,
      espessura: 0.4,
    });
    let x = MARGEM;
    for (const coluna of colunas) {
      caixaTexto(paginaAtual, coluna.rotulo, {
        x,
        topo: cursor,
        largura: coluna.largura,
        altura: 18,
        fonte: fontes.bold,
        tamanho: 7.2,
        cor: cores.texto,
        alinhamento: coluna.alinhamento ?? "esquerda",
        padding: 3,
        maxLinhas: 1,
      });
      x += coluna.largura;
    }
    cursor += 18;
  };

  const linhaTabela = (
    celulas: string[],
    larguras: number[],
    altura: number,
    alinhamentos?: Array<ColunaRelatorio["alinhamento"]>,
    fundo?: RGB,
  ) => {
    retangulo(paginaAtual, MARGEM, cursor, paginaAtual.larguraUtil, altura, {
      ...(fundo ? { fundo } : {}),
      borda: cores.bordaSuave,
      espessura: 0.3,
    });
    let x = MARGEM;
    celulas.forEach((celula, indice) => {
      const largura = larguras[indice] ?? 0;
      caixaTexto(paginaAtual, celula, {
        x,
        topo: cursor,
        largura,
        altura,
        fonte: fontes.regular,
        tamanho: 7.2,
        cor: cores.texto,
        alinhamento: alinhamentos?.[indice] ?? "esquerda",
        padding: 3,
        maxLinhas: Math.max(1, Math.floor((altura - 2) / 9)),
      });
      x += largura;
    });
    cursor += altura;
  };

  novaPagina();
  retangulo(paginaAtual, MARGEM, cursor, paginaAtual.larguraUtil, 20, {
    fundo: cores.cabecalhoFundo,
    borda: cores.bordaSuave,
    espessura: 0.4,
  });
  caixaTexto(
    paginaAtual,
    `Turmas: ${relatorio.totalTurmas} · Docentes: ${relatorio.totalProfessores} · Salas: ${relatorio.totalSalas} · Aulas alocadas: ${relatorio.totalAlocacoes} · Violações: ${relatorio.violacoes.length}`,
    {
      x: MARGEM + 4,
      topo: cursor,
      largura: paginaAtual.larguraUtil - 8,
      altura: 20,
      fonte: fontes.regular,
      tamanho: 8,
      cor: cores.texto,
      padding: 0,
      maxLinhas: 1,
    },
  );
  cursor += 28;

  // 1. Docentes.
  desenharTituloSecao("1. Resumo de docentes");
  const colDocentes: ColunaRelatorio[] = [
    { rotulo: "Docente", largura: 190 },
    { rotulo: "Carga prevista", largura: 80, alinhamento: "centro" },
    { rotulo: "Alocadas", largura: 55, alinhamento: "centro" },
    { rotulo: "Dias", largura: 40, alinhamento: "centro" },
    { rotulo: "Janelas", largura: 48, alinhamento: "centro" },
    { rotulo: "Situação", largura: 87, alinhamento: "centro" },
  ];
  cabecalhoTabela(colDocentes);
  if (relatorio.professores.length === 0) {
    if (cursor + 22 > paginaAtual.base) novaPagina();
    linhaTabela(["Nenhum docente no filtro atual."], [paginaAtual.larguraUtil], 22);
  }
  const rotuloSituacao: Record<string, string> = {
    abaixo: "Abaixo da carga",
    adequada: "Adequada",
    acima: "Acima da carga",
    sem_carga: "Sem carga",
  };
  for (const docente of relatorio.professores) {
    const alturaLinha = Math.max(
      19,
      10 + quebrar(fontes.regular, docente.nome, 7.2, 184).length * 9,
    );
    if (cursor + alturaLinha > paginaAtual.base) {
      novaPagina("Resumo de docentes (continuação)");
      cabecalhoTabela(colDocentes);
    }
    linhaTabela(
      [
        docente.nome,
        `${docente.cargaMinima}–${docente.cargaMaxima}`,
        String(docente.aulasAlocadas),
        String(docente.diasTrabalhados),
        String(docente.totalJanelas),
        rotuloSituacao[docente.situacaoCarga] ?? docente.situacaoCarga,
      ],
      colDocentes.map((c) => c.largura),
      alturaLinha,
      colDocentes.map((c) => c.alinhamento),
    );
  }
  cursor += 10;

  // 2. Salas.
  desenharTituloSecao("2. Ocupação de salas e laboratórios");
  const colSalas: ColunaRelatorio[] = [
    { rotulo: "Espaço", largura: 170 },
    { rotulo: "Tipo", largura: 76 },
    { rotulo: "Capac.", largura: 38, alinhamento: "centro" },
    { rotulo: "Aulas", largura: 38, alinhamento: "centro" },
    { rotulo: "Ocupação", largura: 55, alinhamento: "centro" },
    { rotulo: "Alunos", largura: 45, alinhamento: "centro" },
    { rotulo: "Excessos", largura: 45, alinhamento: "centro" },
  ];
  cabecalhoTabela(colSalas);
  if (relatorio.salas.length === 0) {
    if (cursor + 22 > paginaAtual.base) novaPagina();
    linhaTabela(["Nenhum espaço no filtro atual."], [paginaAtual.larguraUtil], 22);
  }
  for (const sala of relatorio.salas) {
    const alturaLinha = Math.max(
      18,
      10 + quebrar(fontes.regular, sala.nomeSala, 7.2, 164).length * 9,
    );
    if (cursor + alturaLinha > paginaAtual.base) {
      novaPagina("Ocupação de salas (continuação)");
      cabecalhoTabela(colSalas);
    }
    linhaTabela(
      [
        sala.nomeSala,
        ROTULOS_TIPO_SALA[sala.tipo],
        String(sala.capacidade),
        String(sala.totalAlocacoes),
        `${Math.round(sala.taxaOcupacao * 100)}%`,
        String(sala.totalAlunosAtendidos),
        String(sala.excessosLotacao),
      ],
      colSalas.map((c) => c.largura),
      alturaLinha,
      colSalas.map((c) => c.alinhamento),
    );
  }
  cursor += 10;

  // 3. Violações.
  desenharTituloSecao("3. Violações da auditoria");
  const colViolacoes: ColunaRelatorio[] = [
    { rotulo: "Regra", largura: 100 },
    { rotulo: "Origem", largura: 60 },
    { rotulo: "Rigor", largura: 56, alinhamento: "centro" },
    { rotulo: "Penal.", largura: 44, alinhamento: "direita" },
    { rotulo: "Descrição", largura: 235 },
  ];
  cabecalhoTabela(colViolacoes);
  if (relatorio.violacoes.length === 0) {
    if (cursor + 22 > paginaAtual.base) novaPagina();
    linhaTabela(
      ["Nenhuma violação registrada no cenário."],
      [paginaAtual.larguraUtil],
      22,
      undefined,
      cores.atencaoFundo,
    );
  }
  for (const violacao of relatorio.violacoes) {
    const alturaLinha = Math.max(
      20,
      10 + quebrar(fontes.regular, violacao.descricao, 7.2, 224).length * 9,
    );
    if (cursor + alturaLinha > paginaAtual.base) {
      novaPagina("Violações da auditoria (continuação)");
      cabecalhoTabela(colViolacoes);
    }
    linhaTabela(
      [
        violacao.idRegra,
        violacao.origem,
        violacao.rigor,
        violacao.penalidade.toFixed(1),
        violacao.descricao,
      ],
      colViolacoes.map((c) => c.largura),
      alturaLinha,
      colViolacoes.map((c) => c.alinhamento),
    );
  }
  if (!dados.temResultado) {
    if (cursor + 24 > paginaAtual.base) novaPagina();
    retangulo(paginaAtual, MARGEM, cursor, paginaAtual.larguraUtil, 20, {
      fundo: cores.atencaoFundo,
      borda: cores.bordaSuave,
      espessura: 0.4,
    });
    caixaTexto(
      paginaAtual,
      "Este cenário ainda não possui resultado de otimização; a auditoria será preenchida após a execução do motor.",
      {
        x: MARGEM + 4,
        topo: cursor,
        largura: paginaAtual.larguraUtil - 8,
        altura: 20,
        fonte: fontes.regular,
        tamanho: 7.2,
        cor: cores.atencaoTexto,
        padding: 0,
        maxLinhas: 2,
      },
    );
  }
  return paginas;
}

/** Carrega as fontes locais versionadas do próprio build (sem CDN). */
export async function carregarFontesPdfLocais(): Promise<FontesPdf> {
  const carregar = async (caminho: string, rotulo: string): Promise<Uint8Array> => {
    const resposta = await fetch(caminho);
    if (!resposta.ok) throw new Error(`${rotulo} indisponível no build local.`);
    return new Uint8Array(await resposta.arrayBuffer());
  };
  const [regular, bold] = await Promise.all([
    carregar("/fontes/public-sans-regular.ttf", "Fonte regular"),
    carregar("/fontes/public-sans-bold.ttf", "Fonte em negrito"),
  ]);
  return { regular, bold };
}

/** Gera o PDF vetorial do layout escolhido. Recebe as fontes já carregadas para permitir uso 100% offline. */
export async function gerarPdfExportacao(
  dados: ExportacaoPreparada,
  fontesBytes: FontesPdf,
  opcoes: OpcoesPdf = {},
): Promise<Uint8Array> {
  if (!fontesBytes.regular || !fontesBytes.bold) {
    throw new Error("As fontes locais Public Sans são obrigatórias para gerar o PDF.");
  }
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fontesBytes.regular, { subset: true });
  const bold = await doc.embedFont(fontesBytes.bold, { subset: true });
  const fontes = { regular, bold };
  const cores = criarCores(dados.config.estilo === "monocromatico");
  const brasao = opcoes.brasaoPng ? await doc.embedPng(opcoes.brasaoPng) : null;
  const geradoEm = opcoes.geradoEm ?? new Date(dados.geradoEm);
  doc.setTitle(`${ROTULOS_LAYOUT[dados.config.pdf.layout]} — ${dados.config.cabecalho.nomeEscola}`);
  doc.setAuthor(dados.config.cabecalho.nomeEscola);
  doc.setSubject(`GeraTable · ${dados.cenarioNome}`);
  doc.setCreator("GeraTable");
  doc.setProducer("GeraTable (pdf-lib)");
  doc.setCreationDate(geradoEm);
  doc.setModificationDate(geradoEm);

  const paginas: PaginaDesenho[] = [];
  switch (dados.config.pdf.layout) {
    case "mural_turmas": {
      for (const paginaDados of dados.mural) {
        paginas.push(desenharMural(doc, dados, paginaDados, fontes, brasao, cores));
      }
      break;
    }
    case "professores": {
      for (const paginaDados of dados.professores) {
        paginas.push(
          desenharPaginaProfessores(doc, dados, paginaDados, fontes, brasao, cores),
        );
      }
      break;
    }
    case "salas": {
      for (const paginaDados of dados.salas) {
        paginas.push(
          ...desenharPaginasSalas(doc, dados, paginaDados.sala, fontes, brasao, cores),
        );
      }
      break;
    }
    case "quadro_mestre": {
      for (const paginaDados of dados.quadroMestre) {
        paginas.push(
          desenharQuadroMestre(doc, dados, paginaDados, fontes, brasao, cores),
        );
      }
      break;
    }
    case "auditoria": {
      paginas.push(...desenharRelatorioAuditoria(doc, dados, fontes, brasao, cores));
      break;
    }
  }
  desenharRodapes(paginas, dados, fontes, geradoEm);
  return doc.save();
}
