// Testes do PWA offline: manifesto, ícones, Service Worker determinístico e compatibilidade com CSP.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RAIZ_REPOSITORIO } from "./auxiliares";

const PUBLIC_WEB = path.join(RAIZ_REPOSITORIO, "web", "public");
const SW_SCRIPT = path.join(RAIZ_REPOSITORIO, "web", "scripts", "gerar-sw.mjs");
const temporarios: string[] = [];

function criarSaidaFake(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "geratable-sw-"));
  temporarios.push(dir);
  const arquivos: Record<string, string> = {
    "index.html": "<html>home</html>",
    "404.html": "404",
    "projeto/grade/index.html": "<html>grade</html>",
    "projeto/preparacao/index.html": "<html>preparação</html>",
    "projeto/preparacao/index.txt": "rsc-preparacao",
    "projeto/exportar/index.html": "<html>exportar</html>",
    "projeto/grade/index.txt": "rsc-grade",
    "_next/static/chunks/app.js": "console.log('app')",
    "fontes/public-sans-regular.ttf": "fonte-ttf",
    "fontes/public-sans-bold.ttf": "fonte-bold",
    "manifest.webmanifest": '{"name":"GeraTable"}',
    "icones/icon-192.png": "png",
    "icones/icon-512.png": "png",
    "escola-exemplo.grade.json": "{}",
    "api/otimizacoes.json": "nao-cachear",
    "saude/index.html": "nao-cachear",
    "metricas/index.html": "nao-cachear",
  };
  for (const [relativo, conteudo] of Object.entries(arquivos)) {
    const destino = path.join(dir, relativo);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, conteudo);
  }
  return dir;
}

interface ModuloSw {
  coletarPrecache(dir: string): { relativo: string; url: string; arquivo: string }[];
  calcularHashBuild(entradas: { relativo: string; arquivo: string; url: string }[]): string;
  gerarConteudoServiceWorker(opcoes: { versao: string; precache: string[] }): string;
  gerarServiceWorkerEm(dir: string): {
    versao: string;
    precache: string[];
    destino: string;
    nomeCache: string;
  };
  arquivoParaUrl(relativo: string): string;
}

async function carregarModuloSw(): Promise<ModuloSw> {
  return (await import(/* @vite-ignore */ pathToFileURL(SW_SCRIPT).href)) as ModuloSw;
}

afterEach(() => {
  for (const dir of temporarios.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function dimensoesPng(caminho: string): { largura: number; altura: number } {
  const bytes = fs.readFileSync(caminho);
  return {
    largura: bytes.readUInt32BE(16),
    altura: bytes.readUInt32BE(20),
  };
}

describe("PWA e Service Worker determinístico", () => {
  it("possui manifesto instalável, ícones institucionais e referências no layout", () => {
    const manifesto = JSON.parse(
      fs.readFileSync(path.join(PUBLIC_WEB, "manifest.webmanifest"), "utf8"),
    ) as Record<string, unknown>;
    expect(manifesto.lang).toBe("pt-BR");
    expect(manifesto.start_url).toBe("/");
    expect(manifesto.scope).toBe("/");
    expect(manifesto.display).toBe("standalone");
    expect(manifesto.theme_color).toBe("#008241");
    expect(manifesto.background_color).toBe("#F7F8F6");
    expect(String(manifesto.description).length).toBeGreaterThan(30);
    const icones = manifesto.icons as { src: string; sizes: string; purpose: string }[];
    expect(icones.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(icones.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(icones.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
    expect(dimensoesPng(path.join(PUBLIC_WEB, "icones", "icon-192.png"))).toEqual({
      largura: 192,
      altura: 192,
    });
    expect(dimensoesPng(path.join(PUBLIC_WEB, "icones", "icon-512.png"))).toEqual({
      largura: 512,
      altura: 512,
    });
    expect(
      dimensoesPng(path.join(PUBLIC_WEB, "icones", "icon-maskable-512.png")),
    ).toEqual({ largura: 512, altura: 512 });
    expect(
      dimensoesPng(path.join(PUBLIC_WEB, "icones", "apple-touch-icon.png")),
    ).toEqual({ largura: 180, altura: 180 });
    const svg = fs.readFileSync(path.join(PUBLIC_WEB, "icones", "icone.svg"), "utf8");
    expect(svg).toContain("#008241");
    expect(svg).toContain("#F7F8F6");
    const layout = fs.readFileSync(
      path.join(RAIZ_REPOSITORIO, "web", "src", "app", "layout.tsx"),
      "utf8",
    );
    expect(layout).toContain('manifest: "/manifest.webmanifest"');
    expect(layout).toContain('themeColor: "#008241"');
    expect(layout).toContain("apple-touch-icon.png");
    expect(layout).not.toMatch(/fonts\.googleapis|https?:\/\//);
  });

  it("gera precache completo e determinístico excluindo API, saúde e métricas", async () => {
    const modulo = await carregarModuloSw();
    const dir = criarSaidaFake();
    const resultado = modulo.gerarServiceWorkerEm(dir);
    expect(resultado.precache).toContain("/");
    expect(resultado.precache).toContain("/projeto/grade/");
    expect(resultado.precache).toContain("/projeto/preparacao/");
    expect(resultado.precache).toContain("/projeto/preparacao/index.txt");
    expect(resultado.precache).toContain("/projeto/exportar/");
    expect(resultado.precache).toContain("/projeto/grade/index.txt");
    expect(resultado.precache).toContain("/_next/static/chunks/app.js");
    expect(resultado.precache).toContain("/fontes/public-sans-regular.ttf");
    expect(resultado.precache).toContain("/fontes/public-sans-bold.ttf");
    expect(resultado.precache).toContain("/manifest.webmanifest");
    expect(resultado.precache).toContain("/icones/icon-192.png");
    expect(resultado.precache).toContain("/escola-exemplo.grade.json");
    expect(resultado.precache.some((url) => url.startsWith("/api"))).toBe(false);
    expect(resultado.precache.some((url) => url.startsWith("/saude"))).toBe(false);
    expect(resultado.precache.some((url) => url.startsWith("/metricas"))).toBe(false);
    expect(resultado.precache).not.toContain("/sw.js");

    const conteudo1 = fs.readFileSync(resultado.destino, "utf8");
    const versao1 = resultado.versao;
    expect(resultado.nomeCache).toBe(`geratable-${versao1}`);
    expect(conteudo1).toContain("const PRECACHE = [");
    expect(conteudo1).toContain("/fontes/public-sans-regular.ttf");
    expect(conteudo1).toContain("cache.addAll(PRECACHE)");
    expect(conteudo1).toContain("ehRedeSomente");
    expect(conteudo1).toContain('url.pathname.startsWith("/api/")');
    expect(conteudo1).toContain('url.pathname === "/saude"');
    expect(conteudo1).toContain('url.pathname === "/metricas"');
    expect(conteudo1).toContain("text/event-stream");
    expect(conteudo1).toContain("ATIVAR_ATUALIZACAO");
    expect(conteudo1).toContain('dados.tipo === "ATIVAR_ATUALIZACAO"');
    expect(conteudo1).toContain("self.clients.claim()");
    expect(conteudo1).not.toMatch(/cache\.put\s*\(/);
    expect(conteudo1).not.toMatch(/\beval\s*\(|new Function\s*\(/);
    // skipWaiting só é chamado no manipulador de mensagem, nunca em install/activate.
    expect(conteudo1.indexOf("self.skipWaiting()")).toBeGreaterThan(
      conteudo1.indexOf('addEventListener("message"'),
    );

    const segunda = modulo.gerarServiceWorkerEm(dir);
    expect(segunda.versao).toBe(versao1);
    expect(fs.readFileSync(resultado.destino, "utf8")).toBe(conteudo1);

    fs.writeFileSync(path.join(dir, "fontes", "public-sans-bold.ttf"), "fonte-bold-alterada");
    const terceira = modulo.gerarServiceWorkerEm(dir);
    expect(terceira.versao).not.toBe(versao1);
  });

  it("mapeia index.html para rotas limpas", async () => {
    const modulo = await carregarModuloSw();
    expect(modulo.arquivoParaUrl("index.html")).toBe("/");
    expect(modulo.arquivoParaUrl("projeto/grade/index.html")).toBe("/projeto/grade/");
    expect(modulo.arquivoParaUrl("_next/static/chunks/app.js")).toBe("/_next/static/chunks/app.js");
  });

  it("oferece a versão nova e só recarrega a página depois que alguém a pede", async () => {
    const instalando = new EventTarget();
    const registro = Object.assign(new EventTarget(), {
      waiting: null as { postMessage: (mensagem: unknown) => void } | null,
      installing: instalando,
      update: () => Promise.resolve(),
    });
    const register = vi.fn(async () => registro);
    const serviceWorker = Object.assign(new EventTarget(), { controller: {}, register });
    const reload = vi.fn();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubGlobal("navigator", { serviceWorker });
    vi.stubGlobal("window", { location: { reload } });
    const { registrarServiceWorker } = await import("../servicos/pwa");

    const oferecer = vi.fn<(atualizar: () => void) => void>();
    await registrarServiceWorker(oferecer);
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    expect(oferecer).not.toHaveBeenCalled();

    const postMessage = vi.fn();
    registro.dispatchEvent(new Event("updatefound"));
    registro.waiting = { postMessage };
    instalando.dispatchEvent(new Event("statechange"));
    expect(oferecer).toHaveBeenCalledOnce();

    // Outra aba pode ter trocado a versão: esta segue como está até alguém pedir.
    serviceWorker.dispatchEvent(new Event("controllerchange"));
    expect(reload).not.toHaveBeenCalled();
    oferecer.mock.lastCall![0]();
    expect(postMessage).toHaveBeenCalledWith({ tipo: "ATIVAR_ATUALIZACAO" });
    serviceWorker.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledOnce();
  });
});
