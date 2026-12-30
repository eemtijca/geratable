// Auditoria automatizada de contraste da identidade visual (#008241).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { razaoContraste } from "../dominio/contraste";
import { PALETA_DISCIPLINAS } from "../dominio/identidade";

const CSS = fs.readFileSync(path.join(RAIZ_REPOSITORIO, "web", "src", "app", "globals.css"), "utf8");

/** A cor que a interface usa de fato, lida do CSS. */
function cor(nome: string): string {
  const valor = new RegExp(`--color-${nome}: (#[0-9a-f]{6});`).exec(CSS)?.[1];
  expect(valor, `cor ausente no CSS: ${nome}`).toBeDefined();
  return valor!;
}

describe("identidade visual e contraste WCAG AA", () => {
  it.each([
    ["marca", "white", 4.5],
    ["marca-hover", "white", 4.5],
    ["marca-texto", "papel", 4.5],
    ["tinta", "papel", 7],
    ["tinta-secundaria", "papel", 4.5],
    ["tinta-auxiliar", "papel", 4.5],
    ["valido-texto", "valido-fundo", 4.5],
    ["atencao-texto", "atencao-fundo", 4.5],
    ["erro-texto", "erro-fundo", 4.5],
    ["info-texto", "info-fundo", 4.5],
    // Contorno de controle e de foco: 3:1.
    ["borda-controle", "painel", 3],
    ["borda-controle", "papel", 3],
    ["foco", "painel", 3],
  ])("%s sobre %s atinge %d:1", (texto, fundo, minimo) => {
    expect(razaoContraste(cor(fundo), cor(texto))).toBeGreaterThanOrEqual(minimo);
  });

  it("a paleta tem doze disciplinas distintas, todas com contraste AA", () => {
    expect(new Set(PALETA_DISCIPLINAS.map(({ corHex }) => corHex)).size).toBe(12);
    for (const { corHex, corTexto } of PALETA_DISCIPLINAS) {
      expect(razaoContraste(corHex, corTexto), corHex).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("CSS global não usa gradientes decorativos, glassmorphism ou emojis", () => {
    expect(CSS).not.toMatch(/gradient\(/i);
    expect(CSS).not.toMatch(/backdrop-filter/i);
    expect(CSS).not.toMatch(/#(7c3aed|6366f1|8b5cf6)/i);
    expect(CSS).not.toMatch(/[😀-🙏🚀✨🔥]/u);
    expect(cor("marca")).toBe("#008241");
  });
});

function listarFontesUi(dir: string): string[] {
  const saida: string[] = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) saida.push(...listarFontesUi(completo));
    else if (/\.(tsx|ts|css)$/.test(entrada.name)) saida.push(completo);
  }
  return saida;
}

describe("auditoria anti-AI slop das telas", () => {
  it("proíbe gradientes decorativos, glassmorphism, emojis, hero de marketing e sombras difusas", () => {
    const base = path.join(RAIZ_REPOSITORIO, "web", "src");
    const arquivos = [
      ...listarFontesUi(path.join(base, "componentes")),
      ...listarFontesUi(path.join(base, "app")),
    ];
    const violacoes: string[] = [];
    for (const arquivo of arquivos) {
      const texto = fs.readFileSync(arquivo, "utf8");
      const relativo = path.relative(RAIZ_REPOSITORIO, arquivo);
      if (/linear-gradient|radial-gradient|bg-gradient-|backdrop-blur|backdrop-filter|bg-clip-text/i.test(texto)) {
        violacoes.push(`${relativo}: gradiente/glassmorphism`);
      }
      if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(texto)) {
        violacoes.push(`${relativo}: emoji`);
      }
      if (/\b(bg|text|from|via|to)-(indigo|violet|purple|fuchsia)-\d{3}/.test(texto)) {
        violacoes.push(`${relativo}: paleta roxa padrão`);
      }
      if (/\bshadow-(sm|md|lg|xl|2xl)\b/.test(texto)) {
        violacoes.push(`${relativo}: sombra difusa fora de overlay`);
      }
    }
    expect(violacoes).toEqual([]);
  });

  it("mantém as seis telas de cadastro, a home e o assistente de importação", () => {
    const base = path.join(RAIZ_REPOSITORIO, "web", "src", "componentes");
    for (const arquivo of [
      "pagina-inicial.tsx",
      "cadastros/calendario.tsx",
      "cadastros/espacos.tsx",
      "cadastros/disciplinas.tsx",
      "cadastros/turmas.tsx",
      "cadastros/professores.tsx",
      "cadastros/matriz.tsx",
      "importacao/assistente-importacao.tsx",
    ]) {
      expect(fs.existsSync(path.join(base, arquivo)), arquivo).toBe(true);
    }
  });

  it("mantém os recursos da grade com alternativas acessíveis ao arraste e gráfico em SVG", () => {
    const base = path.join(RAIZ_REPOSITORIO, "web", "src", "componentes");
    for (const arquivo of [
      "grade/workspace-grade.tsx",
      "grade/agenda-dia.tsx",
      "grade/tabela-semana.tsx",
      "grade/visao-geral.tsx",
      "grade/painel-diff.tsx",
      "regras/tela-regras.tsx",
      "cenarios/tela-cenarios.tsx",
      "otimizador/painel-otimizacao.tsx",
      "otimizador/grafico-convergencia.tsx",
      "otimizador/painel-conflito-iis.tsx",
    ]) {
      expect(fs.existsSync(path.join(base, arquivo)), arquivo).toBe(true);
    }
    const grafico = fs.readFileSync(path.join(base, "otimizador", "grafico-convergencia.tsx"), "utf8");
    expect(grafico).toContain('role="img"');
    expect(grafico).toContain("<details");
    expect(grafico).not.toMatch(/recharts/i);
    const inspecao = fs.readFileSync(path.join(base, "grade", "painel-inspecao.tsx"), "utf8");
    expect(inspecao).toContain("Mover ou trocar de horário");
    expect(inspecao).toContain("Travas em lote");
    const arraste = fs.readFileSync(path.join(base, "grade", "arraste.tsx"), "utf8");
    expect(arraste).not.toContain("onPointerMove");
    expect(arraste).not.toContain("onDragMove");
    const identificadores = fs.readFileSync(path.join(base, "grade", "seletor-destino.tsx"), "utf8");
    expect(identificadores).toContain("Forçar alocação");
    expect(identificadores).toContain("data-destino-estado");
    expect(fs.readFileSync(path.join(base, "otimizador", "controlador-otimizacao.tsx"), "utf8")).toContain("visibilitychange");
    expect(fs.readFileSync(path.join(base, "grade", "grade-utils.ts"), "utf8")).toContain("acima da lotação");
    expect(fs.readFileSync(path.join(base, "grade", "marca-horario.tsx"), "utf8")).toContain("Janela");
    expect(fs.readFileSync(path.join(base, "grade", "painel-bancada.tsx"), "utf8")).toContain("Bancada de não alocadas");
  });

  it("mantém a Central de Exportação, o PWA e as fontes locais em conformidade visual e de bundle", () => {
    const base = path.join(RAIZ_REPOSITORIO, "web");
    for (const arquivo of [
      "src/app/projeto/exportar/page.tsx",
      "src/componentes/exportacao/central-exportacao.tsx",
      "src/componentes/exportacao/previa-exportacao.tsx",
      "src/servicos/exportacao/arquivo.ts",
      "src/servicos/exportacao/pdf.ts",
      "src/servicos/exportacao/planilha.ts",
      "src/servicos/pwa.ts",
      "src/servicos/compartilhamento.ts",
      "src/servicos/brasao-local.ts",
      "public/manifest.webmanifest",
      "public/fontes/public-sans-regular.ttf",
      "public/fontes/public-sans-bold.ttf",
      "public/icones/icon-192.png",
      "public/icones/icon-512.png",
      "public/icones/icon-maskable-512.png",
      "public/icones/apple-touch-icon.png",
      "scripts/gerar-sw.mjs",
    ]) {
      expect(fs.existsSync(path.join(base, arquivo)), arquivo).toBe(true);
    }
    expect(fs.existsSync(path.join(base, "public", "sw.js"))).toBe(false);
    const central = fs.readFileSync(
      path.join(base, "src", "componentes", "exportacao", "central-exportacao.tsx"),
      "utf8",
    );
    // Ocultar os professores não os tira das abas de dados: quem compartilha a planilha precisa saber.
    expect(central.replace(/\s+/g, " ")).toContain(
      "Os nomes dos professores, ocultos nas aulas, continuam nas abas deles, em “Resumo e Lotação” e em “Base Plana (Dados)”.",
    );
    const pdf = fs.readFileSync(path.join(base, "src", "servicos", "exportacao", "pdf.ts"), "utf8");
    expect(pdf).toContain("embedFont");
    expect(pdf).toContain("registerFontkit");
    expect(pdf).not.toMatch(/StandardFonts|WinAnsiEncoding/);
    const xlsx = fs.readFileSync(
      path.join(base, "src", "servicos", "exportacao", "planilha.ts"),
      "utf8",
    );
    expect(xlsx).toContain("COUNTIF");
    expect(xlsx).toContain("fullCalcOnLoad = true");
    expect(xlsx).toContain('const ABA_BASE = "Base Plana (Dados)"');
    expect(xlsx).toContain("'${ABA_BASE}'!");
    const brasao = fs.readFileSync(path.join(base, "src", "servicos", "brasao-local.ts"), "utf8");
    expect(brasao).toContain("2 * 1024 * 1024");
    expect(brasao).toContain("LADO_MAXIMO = 512");
    const imagem = fs.readFileSync(path.join(base, "src", "componentes", "exportacao", "brasao.tsx"), "utf8");
    expect(imagem).toContain("return () => URL.revokeObjectURL(url)");
    const shell = fs.readFileSync(
      path.join(base, "src", "componentes", "shell-projeto.tsx"),
      "utf8",
    );
    expect(shell).toContain('tecla === "s"');
    expect(shell).toContain("evento.preventDefault()");
    const grade = fs.readFileSync(
      path.join(base, "src", "componentes", "grade", "workspace-grade.tsx"),
      "utf8",
    );
    expect(grade).toContain('href="/projeto/exportar"');
    const manifest = JSON.parse(
      fs.readFileSync(path.join(base, "public", "manifest.webmanifest"), "utf8"),
    ) as { theme_color: string; background_color: string };
    expect(manifest.theme_color).toBe("#008241");
    expect(manifest.background_color).toBe("#F7F8F6");
  });

  it("ExcelJS e pdf-lib só chegam por importação dinâmica, e nenhum código roda por texto", () => {
    const base = path.join(RAIZ_REPOSITORIO, "web", "src");
    const pesados = /(?:exportacao\/pdf|\/planilha|^exceljs|^pdf-lib|^@pdf-lib\/fontkit)$/;
    const donos = ["dominio/importacao/planilha.ts", "servicos/exportacao/pdf.ts", "servicos/exportacao/planilha.ts"];
    const dinamicas: string[] = [];
    for (const arquivo of listarFontesUi(base)) {
      const relativo = path.relative(base, arquivo).split(path.sep).join("/");
      if (relativo.startsWith("testes/")) continue;
      const texto = fs.readFileSync(arquivo, "utf8");
      expect(texto, relativo).not.toMatch(/\beval\s*\(|new Function\s*\(|dangerouslySetInnerHTML/);
      for (const [, tipo, origem] of texto.matchAll(/^import\s+(type\s)?[^;]*?from\s+["']([^"']+)["']/gm)) {
        const caminho = origem!.replace(/^\.\//, `${path.posix.dirname(relativo)}/`);
        if (!tipo && pesados.test(caminho)) expect(donos, `${relativo} importa ${origem}`).toContain(relativo);
      }
      if (/\bimport\(\s*["'][^"']*(?:planilha|pdf)["']/.test(texto)) dinamicas.push(relativo);
    }
    expect(dinamicas.sort()).toEqual(["componentes/importacao/assistente-importacao.tsx", "servicos/exportacao/arquivo.ts"]);
  });
});
