// Validação e normalização local do brasão escolar (PNG/JPEG/WebP -> PNG até 512 px).
import type { BrasaoArmazenado } from "../dominio/exportacao/tipos";

export const BRASAO_TAMANHO_MAX_BYTES = 2 * 1024 * 1024;
export const BRASAO_DIMENSAO_MAXIMA_ORIGEM = 4096;
export const BRASAO_DIMENSAO_MAXIMA_PNG = 512;
export const BRASAO_TIPOS_ACEITOS = ["image/png", "image/jpeg", "image/webp"] as const;

export type TipoImagemBrasao = "image/png" | "image/jpeg" | "image/webp";

export interface BrasaoNormalizado {
  nomeArquivo: string;
  tipoMime: "image/png";
  largura: number;
  altura: number;
  bytes: ArrayBuffer;
}

export function detectarTipoImagemBrasao(bytes: Uint8Array): TipoImagemBrasao | null {
  if (bytes.length >= 8) {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (png.every((valor, indice) => bytes[indice] === valor)) return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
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

async function carregarImagem(
  blob: Blob,
): Promise<{ largura: number; altura: number; desenhar: (contexto: CanvasRenderingContext2D, largura: number, altura: number) => void; liberar: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    return {
      largura: bitmap.width,
      altura: bitmap.height,
      desenhar: (contexto, largura, altura) => contexto.drawImage(bitmap, 0, 0, largura, altura),
      liberar: () => bitmap.close(),
    };
  }
  if (typeof document === "undefined") {
    throw new Error("Este navegador não suporta a leitura de imagens para o brasão.");
  }
  const url = URL.createObjectURL(blob);
  try {
    const imagem = await new Promise<HTMLImageElement>((resolve, reject) => {
      const elemento = new Image();
      elemento.onload = () => resolve(elemento);
      elemento.onerror = () => reject(new Error("Não foi possível decodificar a imagem do brasão."));
      elemento.src = url;
    });
    return {
      largura: imagem.naturalWidth || imagem.width,
      altura: imagem.naturalHeight || imagem.height,
      desenhar: (contexto, largura, altura) => contexto.drawImage(imagem, 0, 0, largura, altura),
      liberar: () => URL.revokeObjectURL(url),
    };
  } catch (erro) {
    URL.revokeObjectURL(url);
    throw erro;
  }
}

/** Decodifica, valida dimensões e reencoda o brasão como PNG de até 512 px. */
export async function normalizarBrasao(arquivo: File): Promise<BrasaoNormalizado> {
  validarArquivoBrasao(arquivo);
  const bytesOriginais = new Uint8Array(await arquivo.arrayBuffer());
  const tipoDetectado = detectarTipoImagemBrasao(bytesOriginais);
  if (!tipoDetectado) {
    throw new Error("O conteúdo do arquivo não é um PNG, JPEG ou WebP válido.");
  }
  const blobOriginal = new Blob([bytesOriginais], { type: tipoDetectado });
  let imagem: Awaited<ReturnType<typeof carregarImagem>>;
  try {
    imagem = await carregarImagem(blobOriginal);
  } catch {
    throw new Error("Não foi possível decodificar a imagem do brasão.");
  }
  try {
    if (imagem.largura <= 0 || imagem.altura <= 0) {
      throw new Error("A imagem do brasão não possui dimensões válidas.");
    }
    if (
      imagem.largura > BRASAO_DIMENSAO_MAXIMA_ORIGEM ||
      imagem.altura > BRASAO_DIMENSAO_MAXIMA_ORIGEM
    ) {
      throw new Error("O brasão excede o limite seguro de 4096 pixels por lado.");
    }
    const escala = Math.min(1, BRASAO_DIMENSAO_MAXIMA_PNG / Math.max(imagem.largura, imagem.altura));
    const largura = Math.max(1, Math.round(imagem.largura * escala));
    const altura = Math.max(1, Math.round(imagem.altura * escala));
    if (typeof document === "undefined") {
      throw new Error("A normalização de brasão exige um navegador com canvas.");
    }
    const canvas = document.createElement("canvas");
    canvas.width = largura;
    canvas.height = altura;
    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("Não foi possível preparar o canvas do brasão.");
    imagem.desenhar(contexto, largura, altura);
    const blobPng = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Não foi possível converter o brasão para PNG."));
      }, "image/png");
    });
    const bytes = new Uint8Array(await blobPng.arrayBuffer());
    if (detectarTipoImagemBrasao(bytes) !== "image/png") {
      throw new Error("A conversão do brasão não produziu um PNG válido.");
    }
    return {
      nomeArquivo: nomeLimpo(arquivo.name),
      tipoMime: "image/png",
      largura,
      altura,
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    };
  } finally {
    imagem.liberar();
  }
}

export function brasaoParaRegistro(
  idProjeto: string,
  normalizado: BrasaoNormalizado,
  atualizadoEm = new Date().toISOString(),
): BrasaoArmazenado {
  return {
    idProjeto,
    nomeArquivo: normalizado.nomeArquivo,
    tipoMime: normalizado.tipoMime,
    largura: normalizado.largura,
    altura: normalizado.altura,
    bytes: normalizado.bytes,
    atualizadoEm,
  };
}

/** Cria uma URL de pré-visualização; o chamador deve revogar ao desmontar/trocar o brasão. */
export function criarUrlBrasao(bytes: ArrayBuffer): string {
  return URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
}
