// Testes reais de geração dos cinco layouts PDF vetoriais e cobertura da fonte local.
import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDict, PDFDocument, PDFName, PDFPage } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { projetoComResultado } from "./auxiliaresGrade";
import { criarConfiguracaoPadrao } from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import type {
  ConfiguracaoExportacao,
  EstiloExportacao,
  LayoutPdf,
} from "../dominio/exportacao/tipos";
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
  base: ConfiguracaoExportacao,
  layout: LayoutPdf,
  estilo: EstiloExportacao = "colorido",
): ConfiguracaoExportacao {
  return {
    ...base,
    estilo,
    pdf: { ...base.pdf, layout },
    cabecalho: {
      ...base.cabecalho,
      subtituloVigencia: "Válido a partir de 02/02/2027",
    },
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
    const config = configurar(criarConfiguracaoPadrao(projeto), "mural_turmas");
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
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
    const base = criarConfiguracaoPadrao(projeto);
    const layouts: LayoutPdf[] = [
      "mural_turmas",
      "professores",
      "salas",
      "quadro_mestre",
      "auditoria",
    ];
    for (const layout of layouts) {
      for (const estilo of ["colorido", "monocromatico"] as const) {
        const config = configurar(base, layout, estilo);
        if (layout === "quadro_mestre") config.pdf.formatoQuadroMestre = "a3";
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
    const base = criarConfiguracaoPadrao(projeto);
    const a3 = configurar(base, "quadro_mestre");
    a3.pdf.formatoQuadroMestre = "a3";
    const prepA3 = prepararExportacao(projeto, projeto.cenarios[0]!.id, a3);
    const turnos = prepA3.turnosSelecionados.length;
    expect(prepA3.quadroMestre).toHaveLength(turnos);
    expect(Math.max(...prepA3.quadroMestre.map((p) => p.colunas.length))).toBeGreaterThanOrEqual(18);
    const pdfA3 = await PDFDocument.load(await gerarPdfExportacao(prepA3, FONTES));
    expect(pdfA3.getPageCount()).toBe(turnos);

    const a4 = configurar(base, "quadro_mestre");
    a4.pdf.formatoQuadroMestre = "a4";
    const prepA4 = prepararExportacao(projeto, projeto.cenarios[0]!.id, a4);
    expect(prepA4.quadroMestre.length).toBeGreaterThan(turnos);
    for (const pagina of prepA4.quadroMestre) {
      expect(pagina.totalPartes).toBeGreaterThan(1);
      expect(pagina.colunas.length).toBeLessThanOrEqual(10);
    }
    for (const pagina of prepA4.quadroMestre) {
      const ids = new Set<string>();
      for (const dia of pagina.dias) {
        for (const bloco of dia.blocos) ids.add(bloco.idTurma);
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
    const config = configurar(criarConfiguracaoPadrao(projeto), "mural_turmas");
    config.cabecalho.nomeEscola = "Escola Estadual Coração — 1ª Série";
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
    const base = criarConfiguracaoPadrao(projeto);
    const ler = async (layout: LayoutPdf) =>
      (await textosDoPdf(prepararExportacao(projeto, projeto.cenarios[0]!.id, configurar(base, layout)))).join("\n");

    const auditoria = await ler("auditoria");
    expect(auditoria).toContain("Rascunho");
    expect(auditoria).not.toMatch(/publicad|sem grade/i);
    // Nenhum id de regra, professor ou sala, nem chave de diretriz.
    expect(auditoria).not.toMatch(/\b(?:regra|prof|sala|turma|disc|ev)_|[a-z][A-Z][a-z]/);

    // Cada ficha leva o nome do professor uma vez, no título, e as aulas dizem a turma.
    const { nome } = projeto.entidades.professores[0]!;
    const config = configurar(base, "professores");
    config.pdf.incluirLinhaAssinatura = false;
    config.filtros.professores = [projeto.entidades.professores[0]!.id];
    const ficha = await textosDoPdf(prepararExportacao(projeto, projeto.cenarios[0]!.id, config));
    expect(ficha.filter((texto) => texto.includes(nome))).toHaveLength(1);
    const evento = projeto.matrizCurricular.find(({ idProfessores }) => idProfessores.includes(projeto.entidades.professores[0]!.id))!;
    expect(ficha.join("\n")).toContain(projeto.entidades.turmas.find(({ id }) => id === evento.idTurmas[0])!.nome);

    delete projeto.cenarios[0]!.resultado;
    expect(await ler("mural_turmas")).toContain("Cenário ainda sem grade");
    expect(await ler("auditoria")).toContain("Este cenário ainda não tem grade para auditar.");
  });

  it("mescla blocos geminados sem atravessar intervalo e aceita brasão PNG opcional", async () => {
    const { projeto } = projetoComResultado(1, 0);
    const config = configurar(criarConfiguracaoPadrao(projeto), "mural_turmas");
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
    for (const pagina of preparada.mural) {
      for (const bloco of pagina.blocos) {
        if (bloco.tamanho > 1) {
          for (let linha = bloco.linhaInicio; linha <= bloco.linhaFim; linha++) {
            expect(pagina.linhas[linha]?.tipo).toBe("tempo");
          }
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
