// Gera o snippet Caddy de cabeçalhos de segurança com hashes SHA-256 dos scripts
// inline do Next.js e dos atributos style inline emitidos no build estático.
// Uso: node scripts/gerar-csp.mjs [--html out] [--saida ../build/caddy/seguranca.caddy]
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR_SCRIPT = path.dirname(fileURLToPath(import.meta.url));
const DIR_WEB = path.resolve(DIR_SCRIPT, "..");
const DIR_RAIZ = path.resolve(DIR_WEB, "..");

export const POLITICA_PERMISSOES =
  "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()";

function listaHtml(diretorio, prefixo = "") {
  const arquivos = [];
  for (const entrada of fs.readdirSync(diretorio, { withFileTypes: true })) {
    const relativo = prefixo ? `${prefixo}/${entrada.name}` : entrada.name;
    const completo = path.join(diretorio, entrada.name);
    if (entrada.isDirectory()) arquivos.push(...listaHtml(completo, relativo));
    else if (entrada.isFile() && entrada.name.endsWith(".html")) arquivos.push(relativo);
  }
  return arquivos.sort();
}

function decodificarEntidades(valor) {
  return valor
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function hashSha256Csp(conteudo) {
  const digest = crypto.createHash("sha256").update(conteudo, "utf8").digest("base64");
  return `'sha256-${digest}'`;
}

export function extrairHashesDoHtml(html) {
  const scripts = [];
  const estilos = [];
  const regexScript = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let correspondencia;
  while ((correspondencia = regexScript.exec(html)) !== null) {
    const atributos = correspondencia[1];
    if (/\bsrc\s*=/i.test(atributos)) continue;
    scripts.push(hashSha256Csp(correspondencia[2]));
  }
  const regexEstilo = /\sstyle="([^"]*)"/gi;
  while ((correspondencia = regexEstilo.exec(html)) !== null) {
    estilos.push(hashSha256Csp(decodificarEntidades(correspondencia[1])));
  }
  return { scripts, estilos };
}

export function montarPoliticaCsp({ scripts, estilos }) {
  const diretorios = [
    "default-src 'self'",
    `script-src 'self'${scripts.length ? ` ${scripts.join(" ")}` : ""}`,
    "style-src 'self'",
  ];
  if (estilos.length) {
    diretorios.push(`style-src-attr 'unsafe-hashes' ${estilos.join(" ")}`);
  } else {
    diretorios.push("style-src-attr 'none'");
  }
  diretorios.push(
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  );
  return diretorios.join("; ");
}

export function gerarCabecalhosHtml(diretorioHtml) {
  const scripts = new Set();
  const estilos = new Set();
  const paginas = listaHtml(diretorioHtml);
  if (paginas.length === 0) {
    throw new Error(`Nenhum HTML encontrado em ${diretorioHtml}`);
  }
  for (const relativo of paginas) {
    const html = fs.readFileSync(path.join(diretorioHtml, relativo), "utf8");
    const extraido = extrairHashesDoHtml(html);
    for (const item of extraido.scripts) scripts.add(item);
    for (const item of extraido.estilos) estilos.add(item);
  }
  const scriptsOrdenados = [...scripts].sort();
  const estilosOrdenados = [...estilos].sort();
  return {
    paginas,
    scripts: scriptsOrdenados,
    estilos: estilosOrdenados,
    csp: montarPoliticaCsp({ scripts: scriptsOrdenados, estilos: estilosOrdenados }),
  };
}

export function montarSnippetCaddy({ csp }) {
  return `# Gerado automaticamente por web/scripts/gerar-csp.mjs a partir de web/out/.
# Não edite manualmente: regenere o build web para atualizar os hashes.
header {
\tContent-Security-Policy "${csp}"
\tX-Content-Type-Options "nosniff"
\tReferrer-Policy "no-referrer"
\tX-Frame-Options "DENY"
\tPermissions-Policy "${POLITICA_PERMISSOES}"
\tStrict-Transport-Security "max-age=31536000; includeSubDomains"
}
header -Server
`;
}

function argumento(nome, padrao) {
  const indice = process.argv.indexOf(nome);
  return indice >= 0 && process.argv[indice + 1] ? process.argv[indice + 1] : padrao;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = path.resolve(process.cwd(), argumento("--html", path.join(DIR_WEB, "out")));
  const saida = path.resolve(
    process.cwd(),
    argumento("--saida", path.join(DIR_RAIZ, "build", "caddy", "seguranca.caddy")),
  );
  const resumo = path.resolve(
    process.cwd(),
    argumento("--resumo", path.join(DIR_RAIZ, "build", "caddy", "seguranca.json")),
  );
  const resultado = gerarCabecalhosHtml(html);
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  fs.writeFileSync(saida, montarSnippetCaddy(resultado), "utf8");
  fs.writeFileSync(
    resumo,
    `${JSON.stringify(
      {
        paginas: resultado.paginas.length,
        scriptsInline: resultado.scripts.length,
        estilosInline: resultado.estilos.length,
        csp: resultado.csp,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  console.log(
    `CSP gerada: ${resultado.paginas.length} páginas, ${resultado.scripts.length} hashes de script, ${resultado.estilos.length} hashes de estilo -> ${saida}`,
  );
}
