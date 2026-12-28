// Teste estático obrigatório de fronteira do domínio puro.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";

const DIR_DOMINIO = path.join(RAIZ_REPOSITORIO, "web", "src", "dominio");
const PACOTES_PROIBIDOS = ["react", "react-dom", "next", "zustand", "zundo", "dexie", "exceljs"];
const CAMINHOS_PROIBIDOS = ["../estado", "../servicos", "../componentes", "../app", "@/estado", "@/servicos", "@/componentes", "@/app"];
const GLOBAIS_PROIBIDOS = new Set(["window", "document", "localStorage", "sessionStorage", "indexedDB", "navigator"]);

function listarArquivos(dir: string): string[] {
  const saida: string[] = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) saida.push(...listarArquivos(completo));
    else if (/\.(ts|tsx)$/.test(entrada.name)) saida.push(completo);
  }
  return saida;
}

describe("fronteira do domínio puro", () => {
  const arquivos = listarArquivos(DIR_DOMINIO);

  it("não importa React, DOM, Next, Zustand, Zundo, Dexie ou estados/serviços", () => {
    const violacoes: string[] = [];
    for (const arquivo of arquivos) {
      const fonte = ts.createSourceFile(arquivo, fs.readFileSync(arquivo, "utf8"), ts.ScriptTarget.Latest, true);
      const relativo = path.relative(RAIZ_REPOSITORIO, arquivo);
      const visitar = (node: ts.Node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const modulo = node.moduleSpecifier.text;
          const ehPlanilha = arquivo.endsWith(path.join("importacao", "planilha.ts"));
          if (PACOTES_PROIBIDOS.includes(modulo) && !(ehPlanilha && modulo === "exceljs")) {
            violacoes.push(`${relativo}: importa pacote proibido ${modulo}`);
          }
          if (CAMINHOS_PROIBIDOS.some((p) => modulo.includes(p))) {
            violacoes.push(`${relativo}: importa camada proibida ${modulo}`);
          }
          if (modulo.includes("planilha") && !ehPlanilha && !arquivo.includes(`${path.sep}testes${path.sep}`)) {
            violacoes.push(`${relativo}: importa planilha estaticamente`);
          }
        }
        if (ts.isIdentifier(node) && GLOBAIS_PROIBIDOS.has(node.text)) {
          const pai = node.parent;
          if (ts.isPropertyAccessExpression(pai) || ts.isVariableDeclaration(pai) || ts.isIdentifier(pai)) {
            violacoes.push(`${relativo}: referência a global de navegador ${node.text}`);
          }
        }
        ts.forEachChild(node, visitar);
      };
      visitar(fonte);
    }
    expect(violacoes).toEqual([]);
  });

  it("não usa barrel index.ts em domínio e ExcelJS fica isolado", () => {
    expect(fs.existsSync(path.join(DIR_DOMINIO, "index.ts"))).toBe(false);
    const usosExcel = arquivos.filter((a) => fs.readFileSync(a, "utf8").includes('from "exceljs"'));
    expect(usosExcel.map((a) => path.basename(a))).toEqual(["planilha.ts"]);
  });
});

describe("rotas estáticas e isolamento de planilha", () => {
  it("não usa segmentos dinâmicos no App Router", () => {
    const dirApp = path.join(RAIZ_REPOSITORIO, "web", "src", "app");
    const pastas: string[] = [];
    const visitar = (dir: string) => {
      for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entrada.isDirectory()) continue;
        if (entrada.name.startsWith("[") || entrada.name.startsWith("(")) pastas.push(entrada.name);
        visitar(path.join(dir, entrada.name));
      }
    };
    visitar(dirApp);
    expect(pastas).toEqual([]);
  });

  it("nenhuma tela fora do assistente importa planilha estaticamente", () => {
    const base = path.join(RAIZ_REPOSITORIO, "web", "src");
    const violacoes: string[] = [];
    const visitar = (dir: string) => {
      for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
        const completo = path.join(dir, entrada.name);
        if (entrada.isDirectory()) {
          visitar(completo);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entrada.name)) continue;
        if (completo.endsWith(path.join("importacao", "assistente-importacao.tsx"))) continue;
        const texto = fs.readFileSync(completo, "utf8");
        if (/import\s+[^;]*from\s+["'][^"']*planilha["']/.test(texto)) {
          violacoes.push(path.relative(RAIZ_REPOSITORIO, completo));
        }
      }
    };
    visitar(path.join(base, "componentes"));
    visitar(path.join(base, "app"));
    expect(violacoes).toEqual([]);
  });
});
