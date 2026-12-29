// Web Share API com fallback transparente para download local, sem alerta em cancelamento do usuário.
export interface NavegadorCompartilhamento {
  share?: (dados: { files: File[]; title?: string; text?: string }) => Promise<void>;
  canShare?: (dados: { files?: File[] }) => boolean;
  userActivation?: { isActive: boolean };
}

export interface OpcoesCompartilhamento {
  titulo?: string;
  texto?: string;
  navegador?: NavegadorCompartilhamento;
  baixar?: (arquivo: File) => void;
  /** Quando a geração do arquivo consome a validade do toque, pede um novo em vez de baixar. */
  permiteNovoToque?: boolean;
}

export type ResultadoCompartilhamento =
  | { modo: "compartilhado" }
  | { modo: "download"; motivo: "nao_suportado" | "falha" }
  | { modo: "aguarda_toque" }
  | { modo: "cancelado" };

/**
 * Tempo até liberar a URL temporária de um download. No celular o navegador pergunta antes de
 * baixar e só lê o conteúdo depois da resposta: liberar cedo demais interrompe o arquivo.
 */
export const PERMANENCIA_URL_DOWNLOAD_MS = 40_000;

function temNome(erro: unknown, nome: string): boolean {
  return typeof erro === "object" && erro !== null && "name" in erro && erro.name === nome;
}

function navegadorPadrao(): NavegadorCompartilhamento | null {
  if (typeof navigator === "undefined") return null;
  return navigator as unknown as NavegadorCompartilhamento;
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

/**
 * Diz se o menu do dispositivo aceita aquele tipo de arquivo. Há navegadores que compartilham PDF
 * e recusam planilha ou JSON, então a resposta depende do formato, não só da existência da API.
 */
export function podeCompartilharFormato(
  nomeArquivo: string,
  tipoMime: string,
  navegador: NavegadorCompartilhamento | null = navegadorPadrao(),
): boolean {
  if (typeof File === "undefined") return false;
  return podeCompartilharArquivos(new File([" "], nomeArquivo, { type: tipoMime }), navegador);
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
  setTimeout(() => URL.revokeObjectURL(url), PERMANENCIA_URL_DOWNLOAD_MS);
}

/**
 * Compartilha o arquivo via menu nativo quando suportado.
 * Cancelamento (AbortError) é silencioso: não baixa nem sinaliza erro.
 * O navegador só abre o menu logo após um toque; se gerar o arquivo demorar mais que isso, ele
 * recusa com NotAllowedError e o arquivo pronto pode ser compartilhado no toque seguinte. A mesma
 * recusa com o toque ainda valendo é do formato, e outro toque não mudaria a resposta.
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
  const toqueValendo = navegador.userActivation?.isActive ?? false;
  try {
    await navegador.share!({
      files: [arquivo],
      ...(opcoes.titulo ? { title: opcoes.titulo } : {}),
      ...(opcoes.texto ? { text: opcoes.texto } : {}),
    });
    return { modo: "compartilhado" };
  } catch (erro) {
    if (temNome(erro, "AbortError")) return { modo: "cancelado" };
    if (opcoes.permiteNovoToque && !toqueValendo && temNome(erro, "NotAllowedError")) {
      return { modo: "aguarda_toque" };
    }
    baixar(arquivo);
    return { modo: "download", motivo: "falha" };
  }
}
