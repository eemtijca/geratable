// Validação e normalização local do brasão escolar (PNG/JPEG/WebP -> PNG até 512 px).
import type { BrasaoArmazenado } from "../dominio/exportacao/tipos";

export const BRASAO_TAMANHO_MAX_BYTES = 2 * 1024 * 1024;
export const BRASAO_TIPOS_ACEITOS = ["image/png", "image/jpeg", "image/webp"] as const;
const LADO_MAXIMO_DA_ORIGEM = 4096;
const LADO_MAXIMO = 512;

type TipoImagemBrasao = (typeof BRASAO_TIPOS_ACEITOS)[number];

/** O tipo que o conteúdo mostra, seja qual for a extensão do arquivo. */
export function detectarTipoImagemBrasao(bytes: Uint8Array): TipoImagemBrasao | null {
  const inicio = String.fromCharCode(...bytes.subarray(0, 12));
  if (inicio.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (inicio.startsWith("\xff\xd8\xff")) return "image/jpeg";
  return inicio.startsWith("RIFF") && inicio.endsWith("WEBP") ? "image/webp" : null;
}

export function validarArquivoBrasao(arquivo: Pick<File, "size" | "type" | "name">): void {
  if (arquivo.size <= 0) throw new Error("O arquivo de brasão está vazio.");
  if (arquivo.size > BRASAO_TAMANHO_MAX_BYTES) {
    throw new Error("O brasão deve ter no máximo 2 MB.");
  }
  if (arquivo.type && !BRASAO_TIPOS_ACEITOS.includes(arquivo.type as TipoImagemBrasao)) {
    throw new Error("Formato de brasão não aceito. Use PNG, JPEG ou WebP.");
  }
}

function nomeLimpo(nome: string): string {
  const base = nome.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 60) || "brasao";
  return `${base}.png`;
}

/** Decodifica, confere as dimensões e regrava o brasão como PNG de até 512 px por lado. */
export async function normalizarBrasao(idProjeto: string, arquivo: File): Promise<BrasaoArmazenado> {
  validarArquivoBrasao(arquivo);
  const original = await arquivo.arrayBuffer();
  const tipo = detectarTipoImagemBrasao(new Uint8Array(original));
  if (!tipo) throw new Error("O conteúdo do arquivo não é um PNG, JPEG ou WebP válido.");
  const imagem = await createImageBitmap(new Blob([original], { type: tipo })).catch(() => {
    throw new Error("Não foi possível decodificar a imagem do brasão.");
  });
  try {
    const lado = Math.max(imagem.width, imagem.height);
    if (lado > LADO_MAXIMO_DA_ORIGEM) {
      throw new Error("O brasão excede o limite seguro de 4096 pixels por lado.");
    }
    const escala = Math.min(1, LADO_MAXIMO / lado);
    const tela = document.createElement("canvas");
    tela.width = Math.max(1, Math.round(imagem.width * escala));
    tela.height = Math.max(1, Math.round(imagem.height * escala));
    tela.getContext("2d")!.drawImage(imagem, 0, 0, tela.width, tela.height);
    const png = await new Promise<Blob | null>((resolver) => tela.toBlob(resolver, "image/png"));
    if (!png) throw new Error("Não foi possível converter o brasão para PNG.");
    return {
      idProjeto,
      nomeArquivo: nomeLimpo(arquivo.name),
      tipoMime: "image/png",
      largura: tela.width,
      altura: tela.height,
      bytes: await png.arrayBuffer(),
      atualizadoEm: new Date().toISOString(),
    };
  } finally {
    imagem.close();
  }
}
