// Módulo isolado de ExcelJS para a planilha administrativa (.xlsx). Importar apenas dinamicamente.
import ExcelJS from "exceljs";
import {
  DIAS_SEMANA_CURTOS,
  ROTULOS_TIPO_SALA,
  type CelulaBloco,
  type DadosPlanilhaExportacao,
  type ExportacaoPreparada,
  type GradePlanilhaEntidade,
  type LinhaResumoSala,
  type QuadroPlanilhaTurno,
  type ResumoPlanilhaDocente,
} from "../../dominio/exportacao/tipos";

const ABA_BASE = "Base Plana (Dados)";
const ABA_RESUMO = "Resumo e Lotação";
const ABA_TURMAS = "Turmas";
const ABA_PROFESSORES = "Professores";
const ABA_SALAS = "Salas e Recursos";

interface TemaExcel {
  monocromatico: boolean;
  marca: string;
  marcaTexto: string;
  papel: string;
  borda: string;
  bordaSuave: string;
  cabecalhoFundo: string;
  cabecalhoTexto: string;
  intervaloFundo: string;
  atencaoFundo: string;
  atencaoTexto: string;
}

function criarTema(monocromatico: boolean): TemaExcel {
  return {
    monocromatico,
    marca: monocromatico ? "FF3F3F3F" : "FF008241",
    marcaTexto: monocromatico ? "FFFFFFFF" : "FFFFFFFF",
    papel: "FFFFFFFF",
    borda: monocromatico ? "FF1F1F1F" : "FF6F7A71",
    bordaSuave: monocromatico ? "FF7F7F7F" : "FFB7C0B8",
    cabecalhoFundo: monocromatico ? "FFE6E6E6" : "FFEEF0ED",
    cabecalhoTexto: "FF18201B",
    intervaloFundo: "FFE6E6E6",
    atencaoFundo: "FFFBF1DD",
    atencaoTexto: "FF8A5A00",
  };
}

function argb(hex: string): string {
  return `FF${hex.replace("#", "").toUpperCase()}`;
}

function limite31(nome: string): string {
  return nome.replace(/[\[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Planilha";
}

function nomeAbaUnico(desejado: string, usados: Set<string>): string {
  const base = limite31(desejado);
  if (!usados.has(base.toLowerCase())) {
    usados.add(base.toLowerCase());
    return base;
  }
  for (let indice = 2; indice < 1000; indice++) {
    const sufixo = ` (${indice})`;
    const candidato = `${base.slice(0, 31 - sufixo.length)}${sufixo}`;
    if (!usados.has(candidato.toLowerCase())) {
      usados.add(candidato.toLowerCase());
      return candidato;
    }
  }
  let contador = 1;
  const fallback = "Planilha";
  while (usados.has(`${fallback}${contador}`.toLowerCase())) contador += 1;
  usados.add(`${fallback}${contador}`.toLowerCase());
  return `${fallback}${contador}`;
}

function aplicarBordaCelula(cell: ExcelJS.Cell, cor: string): void {
  const borda = { style: "thin" as const, color: { argb: cor } };
  cell.border = { top: borda, left: borda, bottom: borda, right: borda };
}

function estiloCelula(
  cell: ExcelJS.Cell,
  opcoes: {
    fundo?: string;
    texto?: string;
    negrito?: boolean;
    tamanho?: number;
    alinhamento?: ExcelJS.Alignment["horizontal"];
    wrap?: boolean;
    borda?: string;
  },
): void {
  if (opcoes.fundo) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opcoes.fundo } };
  }
  cell.font = {
    name: "Public Sans",
    size: opcoes.tamanho ?? 10,
    bold: opcoes.negrito ?? false,
    color: { argb: opcoes.texto ?? "FF18201B" },
  };
  cell.alignment = {
    horizontal: opcoes.alinhamento ?? "left",
    vertical: "middle",
    wrapText: opcoes.wrap ?? false,
  };
  if (opcoes.borda) aplicarBordaCelula(cell, opcoes.borda);
}

function nomeDisciplinaExcel(
  dados: ExportacaoPreparada,
  bloco: Pick<CelulaBloco, "siglaDisciplina" | "nomeDisciplina">,
): string {
  return dados.config.detalhes.disciplina === "nome" ? bloco.nomeDisciplina : bloco.siglaDisciplina;
}

function configurarPagina(
  sheet: ExcelJS.Worksheet,
  opcoes: {
    paisagem?: boolean;
    papel?: number;
    fitToWidth?: number;
    fitToHeight?: number;
    linhasTitulo?: string;
  } = {},
): void {
  sheet.pageSetup = {
    orientation: opcoes.paisagem === false ? "portrait" : "landscape",
    paperSize: opcoes.papel ?? 9,
    fitToPage: true,
    fitToWidth: opcoes.fitToWidth ?? 1,
    fitToHeight: opcoes.fitToHeight ?? 0,
    margins: { left: 0.35, right: 0.35, top: 0.55, bottom: 0.55, header: 0.2, footer: 0.2 },
    ...(opcoes.linhasTitulo ? { printTitlesRow: opcoes.linhasTitulo } : {}),
  };
  sheet.headerFooter.oddFooter = "&LGerado localmente pelo GeraTable&C&Página &P de &N&R&D";
}

function escreverCabecalho(
  sheet: ExcelJS.Worksheet,
  linha: number,
  colunas: string[],
  larguras: number[],
  tema: TemaExcel,
  opcoes: { linhaTitulo?: string } = {},
): number {
  let cursor = linha;
  if (opcoes.linhaTitulo) {
    const ultimaColuna = Math.max(1, colunas.length);
    sheet.mergeCells(cursor, 1, cursor, ultimaColuna);
    const titulo = sheet.getCell(cursor, 1);
    titulo.value = opcoes.linhaTitulo;
    estiloCelula(titulo, {
      fundo: tema.marca,
      texto: tema.marcaTexto,
      negrito: true,
      tamanho: 12,
      alinhamento: "left",
    });
    sheet.getRow(cursor).height = 24;
    cursor += 1;
  }
  colunas.forEach((rotulo, indice) => {
    const cell = sheet.getCell(cursor, indice + 1);
    cell.value = rotulo;
    estiloCelula(cell, {
      fundo: tema.marca,
      texto: tema.marcaTexto,
      negrito: true,
      tamanho: 9,
      alinhamento: "center",
      wrap: true,
      borda: tema.borda,
    });
    if (larguras[indice] && (sheet.getColumn(indice + 1).width ?? 0) < larguras[indice]!) {
      sheet.getColumn(indice + 1).width = larguras[indice]!;
    }
  });
  sheet.getRow(cursor).height = 28;
  return cursor + 1;
}

function escreverGradeExcel(
  sheet: ExcelJS.Worksheet,
  linhaInicial: number,
  dados: ExportacaoPreparada,
  entidade: GradePlanilhaEntidade,
  tema: TemaExcel,
  opcoes: { mostrarLotacao?: boolean; titulo?: string } = {},
): { proximaLinha: number; ultimaLinha: number } {
  const dias = entidade.dias;
  const colunas = 1 + dias.length;
  let cursor = linhaInicial;
  const titulo = opcoes.titulo ?? entidade.titulo;
  sheet.mergeCells(cursor, 1, cursor, colunas);
  const cellTitulo = sheet.getCell(cursor, 1);
  cellTitulo.value = titulo;
  estiloCelula(cellTitulo, {
    fundo: tema.cabecalhoFundo,
    texto: tema.cabecalhoTexto,
    negrito: true,
    tamanho: 11,
    borda: tema.borda,
  });
  sheet.getRow(cursor).height = 22;
  cursor += 1;
  const linhaCabecalho = cursor;
  const cellHora = sheet.getCell(cursor, 1);
  cellHora.value = "Horário";
  estiloCelula(cellHora, {
    fundo: tema.cabecalhoFundo,
    texto: tema.cabecalhoTexto,
    negrito: true,
    tamanho: 8,
    alinhamento: "center",
    borda: tema.borda,
  });
  sheet.getColumn(1).width = Math.max(sheet.getColumn(1).width ?? 0, 22);
  dias.forEach((dia, indice) => {
    const cell = sheet.getCell(cursor, indice + 2);
    cell.value = DIAS_SEMANA_CURTOS[dia] ?? `D${dia}`;
    estiloCelula(cell, {
      fundo: tema.cabecalhoFundo,
      texto: tema.cabecalhoTexto,
      negrito: true,
      tamanho: 9,
      alinhamento: "center",
      borda: tema.borda,
    });
    sheet.getColumn(indice + 2).width = Math.max(sheet.getColumn(indice + 2).width ?? 0, 22);
  });
  sheet.getRow(cursor).height = 20;
  cursor += 1;
  const primeiraLinhaConteudo = cursor;
  const linhaPorIndice = new Map<number, number>();
  entidade.linhas.forEach((linhaAtual, indiceLinha) => {
    const linhaExcel = sheet.getRow(cursor);
    if (linhaAtual.tipo === "intervalo") {
      sheet.mergeCells(cursor, 1, cursor, colunas);
      const cell = sheet.getCell(cursor, 1);
      cell.value = `${linhaAtual.rotulo} · ${linhaAtual.intervaloMinutos ?? 0} min`;
      estiloCelula(cell, {
        fundo: tema.intervaloFundo,
        texto: tema.cabecalhoTexto,
        negrito: true,
        tamanho: 8,
        alinhamento: "center",
        borda: tema.borda,
      });
      linhaExcel.height = 14;
    } else {
      linhaPorIndice.set(linhaAtual.indiceTempo, indiceLinha);
      const cell = sheet.getCell(cursor, 1);
      cell.value = `${linhaAtual.indiceTempo + 1}º · ${linhaAtual.horario}`;
      estiloCelula(cell, {
        fundo: tema.cabecalhoFundo,
        texto: tema.cabecalhoTexto,
        negrito: true,
        tamanho: 8,
        alinhamento: "center",
        wrap: true,
        borda: tema.borda,
      });
      dias.forEach((_, indiceDia) => {
        const cellDia = sheet.getCell(cursor, indiceDia + 2);
        estiloCelula(cellDia, {
          fundo: tema.papel,
          texto: "FF18201B",
          tamanho: 8,
          wrap: true,
          borda: tema.bordaSuave,
        });
      });
      linhaExcel.height = 25;
    }
    cursor += 1;
  });

  for (const bloco of entidade.blocos) {
    const indiceDia = dias.indexOf(bloco.dia);
    if (indiceDia < 0) continue;
    if (bloco.linhaInicio < 0 || bloco.linhaFim >= entidade.linhas.length) continue;
    const linhaInicio = primeiraLinhaConteudo + bloco.linhaInicio;
    const linhaFim = primeiraLinhaConteudo + bloco.linhaFim;
    const coluna = indiceDia + 2;
    if (linhaFim > linhaInicio) {
      sheet.mergeCells(linhaInicio, coluna, linhaFim, coluna);
    }
    const cell = sheet.getCell(linhaInicio, coluna);
    const linhas = [
      nomeDisciplinaExcel(dados, bloco),
      ...(bloco.nomesProfessores.length > 0 ? [bloco.nomesProfessores.join(" / ")] : []),
      ...(dados.config.detalhes.incluirSala && bloco.nomeSala ? [bloco.nomeSala] : []),
      ...(opcoes.mostrarLotacao
        ? [`${bloco.quantidadeAlunos}/${bloco.capacidadeSala ?? "—"}${bloco.excessoLotacao ? " (excesso)" : ""}`]
        : []),
    ];
    cell.value = linhas.join("\n");
    estiloCelula(cell, {
      fundo: tema.monocromatico ? tema.papel : argb(bloco.corFundo),
      texto: tema.monocromatico ? "FF000000" : argb(bloco.corTexto),
      negrito: true,
      tamanho: 8,
      alinhamento: "center",
      wrap: true,
      borda: tema.borda,
    });
  }
  for (let coluna = 1; coluna <= colunas; coluna++) {
    const cell = sheet.getCell(linhaCabecalho, coluna);
    aplicarBordaCelula(cell, tema.borda);
  }
  return { proximaLinha: cursor, ultimaLinha: cursor - 1 };
}

function escreverBasePlana(
  sheet: ExcelJS.Worksheet,
  base: DadosPlanilhaExportacao["basePlana"],
  tema: TemaExcel,
): void {
  const cabecalhos = ["Dia", "Turno", "Tempo", "Inicio", "Fim", "Turma", "Disciplina", "Professor", "Sala", "Travada"];
  const larguras = [18, 12, 14, 9, 9, 22, 30, 32, 24, 10];
  sheet.columns = cabecalhos.map((cabecalho, indice) => ({
    header: cabecalho,
    key: `coluna${indice}`,
    width: larguras[indice],
  }));
  const linhaCabecalho = sheet.getRow(1);
  linhaCabecalho.height = 24;
  cabecalhos.forEach((_, indice) => {
    const cell = linhaCabecalho.getCell(indice + 1);
    estiloCelula(cell, {
      fundo: tema.marca,
      texto: tema.marcaTexto,
      negrito: true,
      tamanho: 9,
      alinhamento: "center",
      wrap: true,
      borda: tema.borda,
    });
  });
  base.forEach((linha, indice) => {
    const row = sheet.getRow(indice + 2);
    cabecalhos.forEach((cabecalho, coluna) => {
      const cell = row.getCell(coluna + 1);
      const valor = linha[cabecalho as keyof typeof linha];
      cell.value = valor;
      estiloCelula(cell, {
        fundo: tema.papel,
        texto: "FF18201B",
        tamanho: 9,
        borda: tema.bordaSuave,
      });
    });
    row.height = 18;
  });
  const ultimaLinha = Math.max(1, base.length + 1);
  sheet.views = [{ state: "frozen", ySplit: 1, activeCell: "A2" }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: ultimaLinha, column: 10 },
  };
  configurarPagina(sheet, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0, linhasTitulo: "1:1" });
}

function escreverResumo(
  sheet: ExcelJS.Worksheet,
  dados: ExportacaoPreparada,
  tema: TemaExcel,
): void {
  const base = dados.planilha.basePlana;
  const ultimaLinhaBase = Math.max(2, base.length + 1);
  const intervaloProfessores = `'${ABA_BASE}'!$H$2:$H$${ultimaLinhaBase}`;
  const intervaloSala = `'${ABA_BASE}'!$I$2:$I$${ultimaLinhaBase}`;
  const colunas = [
    "Docente",
    "Carga mínima",
    "Carga máxima",
    "Aulas alocadas",
    "Aulas acima do máximo",
    "Dias trabalhados",
    "Janelas",
    "Situação",
  ];
  const larguras = [32, 13, 13, 15, 20, 15, 11, 18];
  let cursor = escreverCabecalho(sheet, 1, colunas, larguras, tema, {
    linhaTitulo: "Resumo e Lotação — quadro administrativo",
  });
  const primeiraLinhaDocente = cursor;
  const docentes = dados.planilha.docentes;
  docentes.forEach((docente: ResumoPlanilhaDocente) => {
    const linha = cursor;
    const valores: (string | number | ExcelJS.CellFormulaValue)[] = [
      docente.nome,
      docente.cargaMinima,
      docente.cargaMaxima,
      {
        formula: `COUNTIF(${intervaloProfessores},$A${linha})`,
        result: docente.aulasAlocadas,
      },
      { formula: `MAX(0,D${linha}-C${linha})`, result: Math.max(0, docente.aulasAlocadas - docente.cargaMaxima) },
      docente.diasTrabalhados,
      docente.totalJanelas,
      docente.situacaoCarga === "abaixo"
        ? "Abaixo da carga"
        : docente.situacaoCarga === "acima"
          ? "Acima da carga"
          : docente.situacaoCarga === "sem_carga"
            ? "Sem carga"
            : "Adequada",
    ];
    valores.forEach((valor, indice) => {
      const cell = sheet.getCell(linha, indice + 1);
      cell.value = valor;
      estiloCelula(cell, {
        fundo: tema.papel,
        texto: "FF18201B",
        negrito: indice === 0,
        tamanho: 9,
        alinhamento: indice === 0 ? "left" : "center",
        wrap: indice === 0,
        borda: tema.bordaSuave,
      });
    });
    sheet.getRow(linha).height = 19;
    cursor += 1;
  });
  if (docentes.length === 0) {
    sheet.getCell(cursor, 1).value = "Nenhum docente no filtro atual.";
    estiloCelula(sheet.getCell(cursor, 1), {
      fundo: tema.atencaoFundo,
      texto: tema.atencaoTexto,
      tamanho: 9,
      borda: tema.bordaSuave,
    });
    for (let coluna = 2; coluna <= colunas.length; coluna++) {
      estiloCelula(sheet.getCell(cursor, coluna), {
        fundo: tema.atencaoFundo,
        texto: tema.atencaoTexto,
        borda: tema.bordaSuave,
      });
    }
    cursor += 1;
  }
  const ultimaLinhaDocente = Math.max(primeiraLinhaDocente, cursor - 1);
  if (docentes.length > 0) {
    const linhaTotais = cursor;
    const totais: (string | ExcelJS.CellFormulaValue)[] = [
      "TOTAIS",
      "",
      "",
      { formula: `SUM(D${primeiraLinhaDocente}:D${ultimaLinhaDocente})`, result: docentes.reduce((s, d) => s + d.aulasAlocadas, 0) },
      {
        formula: `SUM(E${primeiraLinhaDocente}:E${ultimaLinhaDocente})`,
        result: docentes.reduce((s, d) => s + Math.max(0, d.aulasAlocadas - d.cargaMaxima), 0),
      },
      { formula: `SUM(F${primeiraLinhaDocente}:F${ultimaLinhaDocente})`, result: docentes.reduce((s, d) => s + d.diasTrabalhados, 0) },
      { formula: `SUM(G${primeiraLinhaDocente}:G${ultimaLinhaDocente})`, result: docentes.reduce((s, d) => s + d.totalJanelas, 0) },
      "",
    ];
    totais.forEach((valor, indice) => {
      const cell = sheet.getCell(linhaTotais, indice + 1);
      if (valor !== "") cell.value = valor;
      estiloCelula(cell, {
        fundo: tema.cabecalhoFundo,
        texto: tema.cabecalhoTexto,
        negrito: true,
        tamanho: 9,
        alinhamento: indice === 0 ? "left" : "center",
        borda: tema.borda,
      });
    });
    sheet.getRow(linhaTotais).height = 20;
    cursor += 2;
  } else {
    cursor += 1;
  }

  cursor = escreverCabecalho(sheet, cursor, ["Espaço", "Tipo", "Capacidade", "Aulas alocadas", "Ocupação", "Excessos de lotação"], [32, 20, 12, 15, 12, 19], tema, {
    linhaTitulo: "Ocupação consolidada de salas e laboratórios",
  });
  dados.planilha.salas.forEach((sala: LinhaResumoSala) => {
    const linha = cursor;
    const valores: (string | number | ExcelJS.CellFormulaValue)[] = [
      sala.nomeSala,
      ROTULOS_TIPO_SALA[sala.tipo],
      sala.capacidade,
      { formula: `COUNTIF(${intervaloSala},$A${linha})`, result: sala.totalAlocacoes },
      `${Math.round(sala.taxaOcupacao * 100)}%`,
      sala.excessosLotacao,
    ];
    valores.forEach((valor, indice) => {
      const cell = sheet.getCell(linha, indice + 1);
      cell.value = valor;
      estiloCelula(cell, {
        fundo: tema.papel,
        texto: "FF18201B",
        tamanho: 9,
        alinhamento: indice === 0 || indice === 1 ? "left" : "center",
        wrap: indice === 0,
        borda: tema.bordaSuave,
      });
    });
    sheet.getRow(linha).height = 19;
    cursor += 1;
  });
  if (dados.planilha.salas.length === 0) {
    sheet.getCell(cursor, 1).value = "Nenhum espaço no filtro atual.";
    estiloCelula(sheet.getCell(cursor, 1), {
      fundo: tema.atencaoFundo,
      texto: tema.atencaoTexto,
      tamanho: 9,
      borda: tema.bordaSuave,
    });
    cursor += 1;
  }
  sheet.views = [{ state: "frozen", ySplit: 2, activeCell: "A3" }];
  configurarPagina(sheet, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0, linhasTitulo: "1:2" });
  // Garante que todas as linhas de resumo tenham ao menos a altura padrão.
  for (let linha = 1; linha < cursor; linha++) {
    if (!sheet.getRow(linha).height) sheet.getRow(linha).height = 16;
  }
}

function escreverQuadroGeral(
  sheet: ExcelJS.Worksheet,
  quadro: QuadroPlanilhaTurno,
  dados: ExportacaoPreparada,
  tema: TemaExcel,
): void {
  const totalColunas = 2 + quadro.colunas.length;
  const cabecalhos = ["Dia", "Tempo", ...quadro.colunas.map((c) => c.nomeCurto)];
  sheet.mergeCells(1, 1, 1, totalColunas);
  const titulo = sheet.getCell(1, 1);
  titulo.value = `Quadro Geral — ${quadro.nomeTurno}`;
  estiloCelula(titulo, {
    fundo: tema.marca,
    texto: tema.marcaTexto,
    negrito: true,
    tamanho: 12,
    borda: tema.borda,
  });
  sheet.getRow(1).height = 24;
  cabecalhos.forEach((cabecalho, indice) => {
    const cell = sheet.getCell(2, indice + 1);
    cell.value = cabecalho;
    estiloCelula(cell, {
      fundo: tema.cabecalhoFundo,
      texto: tema.cabecalhoTexto,
      negrito: true,
      tamanho: 8,
      alinhamento: "center",
      wrap: true,
      borda: tema.borda,
    });
    sheet.getColumn(indice + 1).width = indice === 0 ? 16 : indice === 1 ? 11 : 17;
  });
  sheet.getRow(2).height = 28;
  sheet.views = [{ state: "frozen", xSplit: 2, ySplit: 2, activeCell: "C3" }];

  let cursor = 3;
  const inicioDia = new Map<number, { primeira: number; ultima: number }>();
  const linhaPorDiaLinha = new Map<string, number>();
  for (const dia of quadro.dias) {
    const primeira = cursor;
    for (let indiceLinha = 0; indiceLinha < dia.linhas.length; indiceLinha++) {
      const linhaAtual = dia.linhas[indiceLinha]!;
      linhaPorDiaLinha.set(`${dia.dia}|${indiceLinha}`, cursor);
      if (linhaAtual.tipo === "intervalo") {
        if (totalColunas > 2) sheet.mergeCells(cursor, 2, cursor, totalColunas);
        const cell = sheet.getCell(cursor, 1);
        cell.value = "";
        estiloCelula(cell, { fundo: tema.intervaloFundo, borda: tema.borda });
        const cellIntervalo = sheet.getCell(cursor, 2);
        cellIntervalo.value = `${linhaAtual.rotulo} · ${linhaAtual.intervaloMinutos ?? 0} min`;
        estiloCelula(cellIntervalo, {
          fundo: tema.intervaloFundo,
          texto: tema.cabecalhoTexto,
          negrito: true,
          tamanho: 7,
          alinhamento: "center",
          borda: tema.borda,
        });
        sheet.getRow(cursor).height = 13;
      } else {
        const cellDia = sheet.getCell(cursor, 1);
        cellDia.value = indiceLinha === 0 ? (DIAS_SEMANA_CURTOS[dia.dia] ?? `D${dia.dia}`) : "";
        estiloCelula(cellDia, {
          fundo: tema.cabecalhoFundo,
          texto: tema.cabecalhoTexto,
          negrito: true,
          tamanho: 8,
          alinhamento: "center",
          wrap: true,
          borda: tema.borda,
        });
        const cellTempo = sheet.getCell(cursor, 2);
        cellTempo.value = `${linhaAtual.indiceTempo + 1}º`;
        estiloCelula(cellTempo, {
          fundo: tema.cabecalhoFundo,
          texto: tema.cabecalhoTexto,
          negrito: true,
          tamanho: 7.5,
          alinhamento: "center",
          borda: tema.bordaSuave,
        });
        for (let coluna = 3; coluna <= totalColunas; coluna++) {
          const cell = sheet.getCell(cursor, coluna);
          estiloCelula(cell, {
            fundo: tema.papel,
            texto: "FF18201B",
            tamanho: 7.5,
            alinhamento: "center",
            wrap: true,
            borda: tema.bordaSuave,
          });
        }
        sheet.getRow(cursor).height = 20;
      }
      cursor += 1;
    }
    inicioDia.set(dia.dia, { primeira, ultima: cursor - 1 });
  }
  for (const dia of quadro.dias) {
    const intervalo = inicioDia.get(dia.dia);
    if (!intervalo) continue;
    if (intervalo.primeira < intervalo.ultima) {
      // Não mescla a coluna A quando há intervalos intercalados com células mescladas na coluna B.
      const temIntervalo = dia.linhas.some((linha) => linha.tipo === "intervalo");
      if (!temIntervalo) sheet.mergeCells(intervalo.primeira, 1, intervalo.ultima, 1);
      const cellDia = sheet.getCell(intervalo.primeira, 1);
      cellDia.value = DIAS_SEMANA_CURTOS[dia.dia] ?? `D${dia.dia}`;
      cellDia.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    }
    for (const bloco of dia.blocos) {
      const indiceTurma = quadro.colunas.findIndex((coluna) => coluna.idTurma === bloco.idTurma);
      if (indiceTurma < 0) continue;
      const linhaInicio = linhaPorDiaLinha.get(`${dia.dia}|${bloco.linhaInicio}`);
      const linhaFim = linhaPorDiaLinha.get(`${dia.dia}|${bloco.linhaFim}`);
      if (linhaInicio === undefined || linhaFim === undefined) continue;
      const coluna = 3 + indiceTurma;
      if (linhaFim > linhaInicio) sheet.mergeCells(linhaInicio, coluna, linhaFim, coluna);
      const cell = sheet.getCell(linhaInicio, coluna);
      const textoDisciplina =
        dados.config.detalhes.disciplina === "nome" ? bloco.nomeDisciplina : bloco.siglaDisciplina;
      cell.value = bloco.textoProfessor ? `${textoDisciplina}\n${bloco.textoProfessor}` : textoDisciplina;
      estiloCelula(cell, {
        fundo: tema.monocromatico ? tema.papel : argb(bloco.corFundo),
        texto: tema.monocromatico ? "FF000000" : argb(bloco.corTexto),
        negrito: true,
        tamanho: 7.5,
        alinhamento: "center",
        wrap: true,
        borda: tema.borda,
      });
    }
  }
  // Reaplica preenchimento de cabeçalho após as mesclagens.
  for (let coluna = 1; coluna <= totalColunas; coluna++) {
    estiloCelula(sheet.getCell(2, coluna), {
      fundo: tema.cabecalhoFundo,
      texto: tema.cabecalhoTexto,
      negrito: true,
      tamanho: 8,
      alinhamento: "center",
      wrap: true,
      borda: tema.borda,
    });
  }
  configurarPagina(sheet, {
    paisagem: true,
    papel: quadro.colunas.length > 10 ? 8 : 9,
    fitToWidth: 1,
    fitToHeight: 0,
    linhasTitulo: "1:2",
  });
}

function escreverSalas(
  sheet: ExcelJS.Worksheet,
  dados: ExportacaoPreparada,
  tema: TemaExcel,
): void {
  let cursor = escreverCabecalho(
    sheet,
    1,
    ["Espaço", "Tipo", "Capacidade", "Aulas alocadas", "Taxa de ocupação", "Alunos atendidos", "Excesso de lotação"],
    [30, 20, 12, 15, 15, 15, 19],
    tema,
    { linhaTitulo: "Salas, laboratórios e recursos compartilhados" },
  );
  for (const sala of dados.planilha.salas) {
    const valores = [
      sala.nomeSala,
      ROTULOS_TIPO_SALA[sala.tipo],
      sala.capacidade,
      sala.totalAlocacoes,
      `${Math.round(sala.taxaOcupacao * 100)}%`,
      sala.totalAlunosAtendidos,
      sala.excessosLotacao,
    ];
    valores.forEach((valor, indice) => {
      const cell = sheet.getCell(cursor, indice + 1);
      cell.value = valor;
      estiloCelula(cell, {
        fundo: tema.papel,
        texto: "FF18201B",
        tamanho: 9,
        alinhamento: indice === 0 || indice === 1 ? "left" : "center",
        wrap: indice === 0,
        borda: tema.bordaSuave,
      });
    });
    sheet.getRow(cursor).height = 19;
    cursor += 1;
  }
  if (dados.planilha.salas.length === 0) {
    sheet.getCell(cursor, 1).value = "Nenhum espaço no filtro atual.";
    estiloCelula(sheet.getCell(cursor, 1), {
      fundo: tema.atencaoFundo,
      texto: tema.atencaoTexto,
      borda: tema.bordaSuave,
    });
    cursor += 1;
  }
  sheet.views = [{ state: "frozen", ySplit: 2, activeCell: "A3" }];
  configurarPagina(sheet, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0, linhasTitulo: "1:2" });
}

function quebrarPaginas(sheet: ExcelJS.Worksheet, ultimaLinha: number, ultimaColuna: number): void {
  if (ultimaLinha < 1) return;
  const linha = sheet.getRow(ultimaLinha);
  linha.addPageBreak(1, Math.max(1, ultimaColuna));
}

/** Gera a pasta de trabalho administrativa pronta para Excel/LibreOffice. */
export async function gerarPlanilhaExportacao(
  dados: ExportacaoPreparada,
  geradoEm = new Date(dados.geradoEm),
): Promise<Uint8Array> {
  const tema = criarTema(dados.config.estilo === "monocromatico");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = dados.config.cabecalho.nomeEscola || "GeraTable";
  workbook.lastModifiedBy = "GeraTable";
  workbook.title = `GeraTable — ${dados.config.cabecalho.nomeEscola}`;
  workbook.subject = `Cenário: ${dados.cenarioNome}`;
  workbook.description = "Planilha administrativa gerada localmente pelo GeraTable.";
  workbook.created = geradoEm;
  workbook.modified = geradoEm;
  workbook.calcProperties.fullCalcOnLoad = true;

  const usados = new Set<string>();
  const abaResumo = nomeAbaUnico(ABA_RESUMO, usados);
  const sheetResumo = workbook.addWorksheet(abaResumo, {
    properties: { tabColor: { argb: tema.marca } },
  });
  escreverResumo(sheetResumo, dados, tema);

  const quadros = dados.planilha.quadrosPorTurno;
  for (const quadro of quadros) {
    const nome = nomeAbaUnico(`Quadro Geral - ${quadro.nomeTurno}`, usados);
    const sheet = workbook.addWorksheet(nome, {
      properties: { tabColor: { argb: tema.marca } },
    });
    escreverQuadroGeral(sheet, { ...quadro, nomeAba: nome }, dados, tema);
  }
  if (quadros.length === 0) {
    const nome = nomeAbaUnico("Quadro Geral", usados);
    const sheet = workbook.addWorksheet(nome);
    sheet.getCell(1, 1).value = "Nenhum turno com turmas no filtro atual.";
    estiloCelula(sheet.getCell(1, 1), {
      fundo: tema.atencaoFundo,
      texto: tema.atencaoTexto,
      borda: tema.bordaSuave,
    });
  }

  const usarAbasIndividuais = dados.config.excel.abasIndividuais;
  const sheetTurmas = !usarAbasIndividuais
    ? workbook.addWorksheet(nomeAbaUnico(ABA_TURMAS, usados), {
        properties: { tabColor: { argb: tema.marca } },
      })
    : null;
  let cursorTurmas = 1;
  const gruposTurmas = new Map<string, GradePlanilhaEntidade[]>();
  for (const grade of dados.planilha.gradesTurmas) {
    const lista = gruposTurmas.get(grade.id) ?? [];
    lista.push(grade);
    gruposTurmas.set(grade.id, lista);
  }
  for (const [id, grades] of gruposTurmas) {
    if (usarAbasIndividuais) {
      const sheet = workbook.addWorksheet(nomeAbaUnico(grades[0]!.titulo, usados), {
        properties: { tabColor: { argb: tema.marca } },
      });
      let linha = 1;
      let ultimaLinha = 1;
      for (const grade of grades) {
        const resultado = escreverGradeExcel(sheet, linha, dados, grade, tema);
        linha = resultado.proximaLinha + 1;
        ultimaLinha = resultado.ultimaLinha;
      }
      configurarPagina(sheet, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0 });
      void id;
      void ultimaLinha;
    } else if (sheetTurmas) {
      for (const grade of grades) {
        const resultado = escreverGradeExcel(sheetTurmas, cursorTurmas, dados, grade, tema);
        quebrarPaginas(sheetTurmas, resultado.ultimaLinha, 1 + grade.dias.length);
        sheetTurmas.getRow(resultado.proximaLinha).height = 8;
        cursorTurmas = resultado.proximaLinha + 1;
      }
    }
  }
  if (sheetTurmas) {
    if (dados.planilha.gradesTurmas.length === 0) {
      sheetTurmas.getCell(1, 1).value = "Nenhuma turma no filtro atual.";
      estiloCelula(sheetTurmas.getCell(1, 1), {
        fundo: tema.atencaoFundo,
        texto: tema.atencaoTexto,
        borda: tema.bordaSuave,
      });
    }
    sheetTurmas.views = [{ state: "frozen", ySplit: 1, activeCell: "A2" }];
    configurarPagina(sheetTurmas, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0 });
  }

  const sheetProfessores = !usarAbasIndividuais
    ? workbook.addWorksheet(nomeAbaUnico(ABA_PROFESSORES, usados), {
        properties: { tabColor: { argb: tema.marca } },
      })
    : null;
  let cursorProfessores = 1;
  const gruposProfessores = new Map<string, GradePlanilhaEntidade[]>();
  for (const grade of dados.planilha.gradesProfessores) {
    const lista = gruposProfessores.get(grade.id) ?? [];
    lista.push(grade);
    gruposProfessores.set(grade.id, lista);
  }
  const docentesComGrades = new Set(dados.planilha.gradesProfessores.map((g) => g.id));
  for (const docente of dados.planilha.docentes) {
    if (!docentesComGrades.has(docente.idProfessor) && usarAbasIndividuais) {
      const sheet = workbook.addWorksheet(nomeAbaUnico(docente.nome, usados), {
        properties: { tabColor: { argb: tema.marca } },
      });
      sheet.getCell(1, 1).value = `${docente.nome} — sem aulas alocadas no filtro atual.`;
      estiloCelula(sheet.getCell(1, 1), {
        fundo: tema.atencaoFundo,
        texto: tema.atencaoTexto,
        borda: tema.bordaSuave,
      });
    }
  }
  for (const [id, grades] of gruposProfessores) {
    const docente = dados.planilha.docentes.find((d) => d.idProfessor === id);
    if (usarAbasIndividuais) {
      const sheet = workbook.addWorksheet(nomeAbaUnico(docente?.nome ?? grades[0]!.titulo, usados), {
        properties: { tabColor: { argb: tema.marca } },
      });
      const resultado = escreverGradeExcel(sheet, 1, dados, grades[0]!, tema, {
        titulo: docente?.nome ?? grades[0]!.titulo,
      });
      let linha = resultado.proximaLinha + 1;
      let ultimaLinha = resultado.ultimaLinha;
      for (const grade of grades.slice(1)) {
        const r = escreverGradeExcel(sheet, linha, dados, grade, tema, { titulo: grade.titulo });
        linha = r.proximaLinha + 1;
        ultimaLinha = r.ultimaLinha;
      }
      configurarPagina(sheet, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0 });
      void ultimaLinha;
    } else if (sheetProfessores) {
      let ultimaLinhaGrupo = cursorProfessores;
      for (const grade of grades) {
        const resultado = escreverGradeExcel(
          sheetProfessores,
          cursorProfessores,
          dados,
          grade,
          tema,
          { titulo: grade.titulo },
        );
        ultimaLinhaGrupo = resultado.ultimaLinha;
        sheetProfessores.getRow(resultado.proximaLinha).height = 8;
        cursorProfessores = resultado.proximaLinha + 1;
      }
      quebrarPaginas(sheetProfessores, ultimaLinhaGrupo, 1 + grades[0]!.dias.length);
    }
  }
  if (sheetProfessores) {
    if (dados.planilha.docentes.length === 0) {
      sheetProfessores.getCell(1, 1).value = "Nenhum docente no filtro atual.";
      estiloCelula(sheetProfessores.getCell(1, 1), {
        fundo: tema.atencaoFundo,
        texto: tema.atencaoTexto,
        borda: tema.bordaSuave,
      });
    }
    for (const docente of dados.planilha.docentes) {
      if (docentesComGrades.has(docente.idProfessor)) continue;
      const linha = cursorProfessores;
      sheetProfessores.mergeCells(linha, 1, linha, 1 + dados.dias.length);
      const cell = sheetProfessores.getCell(linha, 1);
      cell.value = `${docente.nome} — sem aulas alocadas no filtro atual.`;
      estiloCelula(cell, {
        fundo: tema.atencaoFundo,
        texto: tema.atencaoTexto,
        tamanho: 9,
        borda: tema.bordaSuave,
      });
      sheetProfessores.getRow(linha).height = 20;
      cursorProfessores = linha + 2;
    }
    sheetProfessores.views = [{ state: "frozen", ySplit: 1, activeCell: "A2" }];
    configurarPagina(sheetProfessores, { paisagem: true, papel: 9, fitToWidth: 1, fitToHeight: 0 });
  }

  const sheetSalas = workbook.addWorksheet(nomeAbaUnico(ABA_SALAS, usados), {
    properties: { tabColor: { argb: tema.marca } },
  });
  escreverSalas(sheetSalas, dados, tema);

  const sheetBase = workbook.addWorksheet(nomeAbaUnico(ABA_BASE, usados), {
    properties: { tabColor: { argb: tema.marca } },
  });
  escreverBasePlana(sheetBase, dados.planilha.basePlana, tema);

  const buffer = (await workbook.xlsx.writeBuffer()) as unknown;
  if (buffer instanceof Uint8Array) {
    const copia = new Uint8Array(buffer.byteLength);
    copia.set(buffer);
    return copia;
  }
  return new Uint8Array(buffer as ArrayBuffer);
}
