// Testes reais de geração dos cinco layouts PDF vetoriais e cobertura da fonte local.
import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDict, PDFDocument, PDFName, PDFPage } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { projetoComResultado } from "./auxiliaresGrade";
import {
  CONFIGURACAO_PADRAO,
  type ConfiguracaoExportacao,
  type LayoutPdf,
} from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import { ROTULOS_LAYOUT } from "../dominio/exportacao/tipos";
import { gerarPdfExportacao, type FontesPdf } from "../servicos/exportacao/pdf";

const FONTES: FontesPdf = {
  regular: new Uint8Array(
    fs.readFileSync(path.join(RAIZ_REPOSITORIO, "web", "public", "fontes", "public-sans-regular.ttf")),
  ),
  bold: new Uint8Array(
    fs.readFileSync(path.join(RAIZ_REPOSITORIO, "web", "public", "fontes", "public-sans-bold.ttf")),
  ),
};

function inspecionarFontes(documento: PDFDocument): {
  temFontFile2: boolean;
  temToUnicode: boolean;
  baseFonts: string[];
  temEncodingWinAnsi: boolean;
} {
  let temFontFile2 = false;
  let temToUnicode = false;
  let temEncodingWinAnsi = false;
  const baseFonts: string[] = [];
  for (const [, objeto] of documento.context.enumerateIndirectObjects()) {
    if (!(objeto instanceof PDFDict)) continue;
    if (objeto.has(PDFName.of("FontFile2"))) temFontFile2 = true;
    if (objeto.has(PDFName.of("ToUnicode"))) temToUnicode = true;
    const base = objeto.get(PDFName.of("BaseFont"));
    if (base instanceof PDFName) baseFonts.push(base.asString());
    const encoding = objeto.get(PDFName.of("Encoding"));
    if (encoding instanceof PDFName && encoding.asString().includes("WinAnsi")) {
      temEncodingWinAnsi = true;
    }
  }
  return { temFontFile2, temToUnicode, baseFonts, temEncodingWinAnsi };
}

function configurar(
  layout: LayoutPdf,
  pdf: Partial<ConfiguracaoExportacao["pdf"]> = {},
  estilo: ConfiguracaoExportacao["estilo"] = "colorido",
): ConfiguracaoExportacao {
  return {
    ...CONFIGURACAO_PADRAO,
    estilo,
    pdf: { ...CONFIGURACAO_PADRAO.pdf, ...pdf, layout },
    cabecalho: { subtituloVigencia: "Válido a partir de 02/02/2027" },
  };
}

/** Os textos do documento, na ordem em que são escritos. */
async function textosDoPdf(preparada: ReturnType<typeof prepararExportacao>): Promise<string[]> {
  const escrita = vi.spyOn(PDFPage.prototype, "drawText");
  try {
    await gerarPdfExportacao(preparada, FONTES);
    return escrita.mock.calls.map(([texto]) => texto);
  } finally {
    escrita.mockRestore();
  }
}

describe("geração vetorial de PDF", () => {
  it("gera o Mural de Turmas do Cenário 05 com 36 páginas A4 paisagem e fonte embutida", async () => {
    const { projeto } = projetoComResultado(5, 0);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, configurar("mural_turmas"));
    expect(preparada.mural).toHaveLength(36);
    const inicio = performance.now();
    const bytes = await gerarPdfExportacao(preparada, FONTES);
    const duracao = performance.now() - inicio;
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
    const documento = await PDFDocument.load(bytes);
    expect(documento.getPageCount()).toBe(36);
    const pagina = documento.getPage(0);
    expect(Math.round(pagina.getWidth())).toBe(842);
    expect(Math.round(pagina.getHeight())).toBe(595);
    const fontes = inspecionarFontes(documento);
    expect(fontes.temFontFile2).toBe(true);
    expect(fontes.temToUnicode).toBe(true);
    expect(fontes.baseFonts.some((fonte) => /Helvetica|Times|Courier/i.test(fonte))).toBe(false);
    console.log(
      `EXPORTACAO_PDF_MURAL_MS=${duracao.toFixed(1)} BYTES=${bytes.byteLength} PAGINAS=${documento.getPageCount()}`,
    );
  });

  it("gera todos os cinco layouts nos estilos Colorido Pastel e Econômico P&B", async () => {
    const { projeto } = projetoComResultado(5, 0);
    for (const layout of Object.keys(ROTULOS_LAYOUT) as LayoutPdf[]) {
      for (const estilo of ["colorido", "monocromatico"] as const) {
        const config = configurar(layout, { formatoQuadroMestre: "a3" }, estilo);
        const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
        const bytes = await gerarPdfExportacao(preparada, FONTES);
        const documento = await PDFDocument.load(bytes);
        expect(documento.getPageCount(), `${layout}/${estilo}`).toBeGreaterThan(0);
        if (layout === "quadro_mestre" && estilo === "colorido") {
          const pagina = documento.getPage(0);
          expect(Math.round(pagina.getWidth())).toBe(1191);
          expect(Math.round(pagina.getHeight())).toBe(842);
        }
      }
    }
  }, 60_000);

  it("mantém o Quadro Mestre em A3 com uma página por turno e em A4 com continuação sem cortar colunas", async () => {
    const { projeto } = projetoComResultado(5, 0);
    const preparar = (formatoQuadroMestre: "a3" | "a4") =>
      prepararExportacao(projeto, projeto.cenarios[0]!.id, configurar("quadro_mestre", { formatoQuadroMestre }));
    const prepA3 = preparar("a3");
    const turnos = prepA3.quadros.length;
    expect(prepA3.quadroMestre).toHaveLength(turnos);
    expect(Math.max(...prepA3.quadroMestre.map((p) => p.colunas.length))).toBeGreaterThanOrEqual(18);
    const pdfA3 = await PDFDocument.load(await gerarPdfExportacao(prepA3, FONTES));
    expect(pdfA3.getPageCount()).toBe(turnos);

    const prepA4 = preparar("a4");
    expect(prepA4.quadroMestre.length).toBeGreaterThan(turnos);
    for (const pagina of prepA4.quadroMestre) {
      expect(pagina.totalPartes).toBeGreaterThan(1);
      expect(pagina.colunas.length).toBeLessThanOrEqual(10);
    }
    for (const pagina of prepA4.quadroMestre) {
      const ids = new Set<string>();
      for (const dia of pagina.dias) {
        for (const bloco of dia.blocos) ids.add(String(bloco.coluna));
      }
      for (const id of ids) expect(pagina.colunas.some((c) => c.idTurma === id)).toBe(true);
    }
    const pdfA4 = await PDFDocument.load(await gerarPdfExportacao(prepA4, FONTES));
    expect(pdfA4.getPageCount()).toBe(prepA4.quadroMestre.length);
  }, 60_000);

  it("embute a Public Sans TTF com cobertura completa dos caracteres portugueses e ordinais", async () => {
    const caracteres = "áéíóúâêôãõçÁÉÍÓÚÂÊÔÃÕÇºª";
    for (const bytes of [FONTES.regular, FONTES.bold]) {
      const doc = await PDFDocument.create();
      doc.registerFontkit(fontkit);
      const fonte = await doc.embedFont(bytes, { subset: true });
      const conjuntos = new Set(fonte.getCharacterSet());
      for (const caractere of caracteres) {
        expect(conjuntos.has(caractere.codePointAt(0)!), `glifo ausente: ${caractere}`).toBe(true);
        expect(() => fonte.encodeText(caractere)).not.toThrow();
      }
    }
    const { projeto } = projetoComResultado(1, 0);
    projeto.projeto.nomeEscola = "Escola Estadual Coração — 1ª Série";
    const config = configurar("mural_turmas");
    config.cabecalho.subtituloVigencia = "Válido a partir de 02/02/2027 — Educação, Ciências e Gestão";
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
    const bytes = await gerarPdfExportacao(preparada, FONTES);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(0);
    const fontes = inspecionarFontes(doc);
    expect(fontes.temFontFile2).toBe(true);
    expect(fontes.temToUnicode).toBe(true);
    expect(fontes.temEncodingWinAnsi).toBe(false);
    expect(fontes.baseFonts.some((fonte) => /Helvetica|Times|Courier/i.test(fonte))).toBe(false);
  });

  it("diz a situação do cenário, só reclama da grade que falta e não mostra identificadores", async () => {
    const { projeto } = projetoComResultado(8, 0);
    const ler = async (layout: LayoutPdf) =>
      (await textosDoPdf(prepararExportacao(projeto, projeto.cenarios[0]!.id, configurar(layout)))).join("\n");

    const auditoria = await ler("auditoria");
    expect(auditoria).toContain("Rascunho");
    expect(auditoria).not.toMatch(/publicad|sem grade/i);
    // Nenhum id de regra, professor ou sala, nem chave de diretriz.
    expect(auditoria).not.toMatch(/\b(?:regra|prof|sala|turma|disc|ev)_|[a-z][A-Z][a-z]/);

    // Cada ficha leva o nome do professor uma vez, no título, e as aulas dizem a turma.
    const { id, nome } = projeto.entidades.professores[0]!;
    const config = configurar("professores");
    const ficha = await textosDoPdf(
      prepararExportacao(projeto, projeto.cenarios[0]!.id, {
        ...config,
        filtros: { ...config.filtros, professores: [id] },
      }),
    );
    expect(ficha.filter((texto) => texto.includes(nome))).toHaveLength(1);
    const evento = projeto.matrizCurricular.find(({ idProfessores }) => idProfessores.includes(id))!;
    expect(ficha.join("\n")).toContain(projeto.entidades.turmas.find(({ id }) => id === evento.idTurmas[0])!.nome);

    delete projeto.cenarios[0]!.resultado;
    expect(await ler("mural_turmas")).toContain("Cenário ainda sem grade");
    expect(await ler("auditoria")).toContain("Este cenário ainda não tem grade para auditar.");
  });

  it("não baixa folha em branco, e o que não cabe no Quadro Mestre termina em reticências", async () => {
    const { projeto } = projetoComResultado(5, 0);
    const semTurmas = configurar("mural_turmas");
    semTurmas.filtros = { ...semTurmas.filtros, turmas: [] };
    await expect(
      gerarPdfExportacao(prepararExportacao(projeto, projeto.cenarios[0]!.id, semTurmas), FONTES),
    ).rejects.toThrow("Nenhuma página com os filtros atuais.");

    const palavras = "Alfa Beta Gama Delta Épsilon Zeta Eta Teta Iota Capa Lambda Ômicron Rô Sigma Tau Ômega".split(" ");
    for (const disciplina of projeto.entidades.disciplinas) disciplina.nome = palavras.join(" ");
    const quadro = configurar("quadro_mestre", { formatoQuadroMestre: "a4" });
    quadro.detalhes = { ...quadro.detalhes, disciplina: "nome", ocultarProfessores: true };
    const textos = await textosDoPdf(prepararExportacao(projeto, projeto.cenarios[0]!.id, quadro));
    const daAula = (texto = "") => palavras.some((palavra) => texto.startsWith(palavra)) && !texto.startsWith("Alfa");
    const ultimas = textos.filter(
      (texto, indice) => (texto.startsWith("Alfa") || daAula(texto)) && !daAula(textos[indice + 1]),
    );
    expect(ultimas.length).toBeGreaterThan(0);
    for (const texto of ultimas) expect(texto).toMatch(/(…|Ômega)$/);
    expect(ultimas.some((texto) => texto.endsWith("…"))).toBe(true);
  }, 60_000);

  it("no Econômico P&B, nada sai colorido", async () => {
    const { projeto } = projetoComResultado(5, 0);
    const pintura = vi.spyOn(PDFPage.prototype, "drawRectangle");
    try {
      for (const layout of Object.keys(ROTULOS_LAYOUT) as LayoutPdf[]) {
        const config = configurar(layout, {}, "monocromatico");
        await gerarPdfExportacao(prepararExportacao(projeto, projeto.cenarios[0]!.id, config), FONTES);
      }
      const cores = pintura.mock.calls.flatMap(([opcoes]) => (opcoes?.color?.type === "RGB" ? [opcoes.color] : []));
      expect(cores.length).toBeGreaterThan(0);
      for (const { red, green, blue } of cores) expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThan(0.05);
    } finally {
      pintura.mockRestore();
    }
  }, 60_000);

  it("mescla blocos geminados sem atravessar intervalo e aceita brasão PNG opcional", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, configurar("mural_turmas"));
    for (const pagina of preparada.mural) {
      for (const bloco of pagina.blocos) {
        for (let linha = bloco.linhaInicio; linha <= bloco.linhaFim; linha++) {
          expect(pagina.linhas[linha]?.tipo).toBe("tempo");
        }
      }
    }
    const png = fs.readFileSync(
      path.join(RAIZ_REPOSITORIO, "web", "public", "icones", "icon-192.png"),
    );
    const bytes = await gerarPdfExportacao(preparada, FONTES, {
      brasaoPng: new Uint8Array(png),
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(0);
  });
});
