// Web Share API com fallback transparente para download local, sem alerta em cancelamento do usuário.
export interface NavegadorCompartilhamento {
  share?: (dados: { files: File[]; title?: string; text?: string }) => Promise<void>;
  canShare?: (dados: { files?: File[] }) => boolean;
}

export interface OpcoesCompartilhamento {
  titulo?: string;
  texto?: string;
  navegador?: NavegadorCompartilhamento;
  baixar?: (arquivo: File) => void;
}

export type ResultadoCompartilhamento =
  | { modo: "compartilhado" }
  | { modo: "download"; motivo: "nao_suportado" | "falha" }
  | { modo: "cancelado" };

function ehAbortError(erro: unknown): boolean {
  return (
    (typeof DOMException !== "undefined" && erro instanceof DOMException && erro.name === "AbortError") ||
    (typeof erro === "object" &&
      erro !== null &&
      "name" in erro &&
      (erro as { name?: unknown }).name === "AbortError")
  );
}

function navegadorPadrao(): NavegadorCompartilhamento | null {
  if (typeof navigator === "undefined") return null;
  return navigator as unknown as NavegadorCompartilhamento;
}

export function suportaWebShare(
  navegador: NavegadorCompartilhamento | null = navegadorPadrao(),
): boolean {
  return Boolean(navegador && typeof navegador.share === "function");
}

export function podeCompartilharArquivos(
  arquivo: File,
  navegador: NavegadorCompartilhamento | null = navegadorPadrao(),
): boolean {
  if (!navegador || typeof navegador.share !== "function") return false;
  if (typeof navegador.canShare !== "function") return false;
  try {
    return Boolean(navegador.canShare({ files: [arquivo] }));
  } catch {
    return false;
  }
}

export function baixarArquivoParaDispositivo(arquivo: File): void {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = arquivo.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Compartilha o arquivo via menu nativo quando suportado.
 * Cancelamento (AbortError) é silencioso: não baixa nem sinaliza erro.
 * Somente ausência de suporte ou falha real recorre ao download local.
 */
export async function compartilharOuBaixar(
  arquivo: File,
  opcoes: OpcoesCompartilhamento = {},
): Promise<ResultadoCompartilhamento> {
  const navegador = opcoes.navegador ?? navegadorPadrao();
  const baixar = opcoes.baixar ?? baixarArquivoParaDispositivo;
  if (!navegador || !podeCompartilharArquivos(arquivo, navegador)) {
    baixar(arquivo);
    return { modo: "download", motivo: "nao_suportado" };
  }
  try {
    await navegador.share!({
      files: [arquivo],
      ...(opcoes.titulo ? { title: opcoes.titulo } : {}),
      ...(opcoes.texto ? { text: opcoes.texto } : {}),
    });
    return { modo: "compartilhado" };
  } catch (erro) {
    if (ehAbortError(erro)) return { modo: "cancelado" };
    baixar(arquivo);
    return { modo: "download", motivo: "falha" };
  }
}
