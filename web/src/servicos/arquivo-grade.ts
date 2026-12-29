// Abertura e salvamento do arquivo portátil .grade.json com File System Access API e fallback Blob.
import { carregarProjetoGrade, type ErroContrato, type ResultadoLeituraProjeto } from "../contratos/migracao";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { normalizarTexto } from "../dominio/utilidades";
import { PERMANENCIA_URL_DOWNLOAD_MS } from "./compartilhamento";

export interface ResultadoAberturaGrade {
  sucesso: boolean;
  projeto?: ProjetoGrade;
  codigo?: ErroContrato["codigo"];
  mensagem?: string;
  detalhes?: string[];
}

export interface ArquivoEscritaSessao {
  write(dados: string | Uint8Array | Blob): Promise<void>;
  close(): Promise<void>;
}

export interface HandleArquivoSessao {
  name: string;
  getFile?(): Promise<File>;
  createWritable(): Promise<ArquivoEscritaSessao>;
  queryPermission?(descricao?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(descricao?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

export interface ResultadoAberturaComSeletor {
  arquivo: File;
  handle: HandleArquivoSessao;
}

export type ModoSalvamentoBackup =
  | { modo: "handle"; nomeArquivo: string }
  | { modo: "download"; nomeArquivo: string }
  | { modo: "cancelado" };

export class ErroSalvamentoArquivo extends Error {
  constructor(
    mensagem: string,
    readonly causa?: unknown,
  ) {
    super(mensagem);
    this.name = "ErroSalvamentoArquivo";
  }
}

const handlesDaSessao = new Map<string, HandleArquivoSessao>();

export function mensagemErroContrato(erro: ErroContrato): { mensagem: string; detalhes: string[] } {
  if (erro.codigo === "json_invalido") {
    return {
      mensagem: "O arquivo selecionado não contém um JSON válido.",
      detalhes: [erro.mensagem],
    };
  }
  if (erro.codigo === "versao_nao_suportada") {
    return {
      mensagem: `Versão de esquema não suportada (${String(erro.versaoRecebida ?? "desconhecida")}). Esta versão do GeraTable aceita somente versaoEsquema=1.`,
      detalhes: erro.caminho ? [`Campo: ${erro.caminho}`] : [],
    };
  }
  return {
    mensagem: "O projeto não atende ao contrato .grade.json v1.",
    detalhes: (erro.problemas ?? []).slice(0, 8).map((p) => `${p.caminho}: ${p.mensagem}`),
  };
}

export function abrirProjetoGradeTexto(texto: string): ResultadoAberturaGrade {
  const resultado: ResultadoLeituraProjeto = carregarProjetoGrade(texto);
  if (resultado.sucesso) return { sucesso: true, projeto: resultado.projeto };
  const { mensagem, detalhes } = mensagemErroContrato(resultado.erro);
  return { sucesso: false, codigo: resultado.erro.codigo, mensagem, detalhes };
}

export function serializarProjetoGrade(projeto: ProjetoGrade): string {
  return JSON.stringify(projeto, null, 2);
}

export function nomeArquivoGrade(projeto: ProjetoGrade): string {
  const base = normalizarTexto(projeto.projeto.nomeEscola)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "projeto";
  return `${base}.grade.json`;
}

export function baixarArquivoTexto(nomeArquivo: string, conteudo: string, tipoMime: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([conteudo], { type: tipoMime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), PERMANENCIA_URL_DOWNLOAD_MS);
}

export function baixarProjetoGrade(projeto: ProjetoGrade): void {
  baixarArquivoTexto(
    nomeArquivoGrade(projeto),
    serializarProjetoGrade(projeto),
    "application/json;charset=utf-8",
  );
}

export async function lerArquivoComoTexto(arquivo: File): Promise<string> {
  return arquivo.text();
}

export function baixarPlanilhaXlsx(bytes: Uint8Array, nome = "planilha-modelo-geratable.xlsx"): void {
  if (typeof document === "undefined") return;
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  const blob = new Blob([copia], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), PERMANENCIA_URL_DOWNLOAD_MS);
}

interface JanelaSeletorArquivos extends Window {
  showOpenFilePicker?: (opcoes?: {
    multiple?: boolean;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<HandleArquivoSessao[]>;
  showSaveFilePicker?: (opcoes?: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<HandleArquivoSessao>;
}

function janela(): JanelaSeletorArquivos | null {
  if (typeof window === "undefined") return null;
  return window as unknown as JanelaSeletorArquivos;
}

export function suportaFileSystemAccess(): boolean {
  const atual = janela();
  return Boolean(atual?.showOpenFilePicker && atual.showSaveFilePicker);
}

export function ehCancelamentoUsuario(erro: unknown): boolean {
  return (
    erro instanceof DOMException
      ? erro.name === "AbortError"
      : typeof erro === "object" &&
          erro !== null &&
          "name" in erro &&
          (erro as { name?: unknown }).name === "AbortError"
  );
}

export function registrarHandleSessao(idProjeto: string, handle: HandleArquivoSessao): void {
  handlesDaSessao.set(idProjeto, handle);
}

export function obterHandleSessao(idProjeto: string): HandleArquivoSessao | null {
  return handlesDaSessao.get(idProjeto) ?? null;
}

export function limparHandlesSessao(): void {
  handlesDaSessao.clear();
}

/** Abre o seletor nativo de arquivo quando disponível; retorna null em cancelamento. */
export async function abrirProjetoGradeComSeletor(): Promise<ResultadoAberturaComSeletor | null> {
  const atual = janela();
  if (!atual?.showOpenFilePicker) throw new Error("Seletor de arquivos não suportado neste navegador.");
  try {
    const [handle] = await atual.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: "Projeto GeraTable (.grade.json)",
          accept: { "application/json": [".json", ".grade.json"] },
        },
      ],
    });
    if (!handle) return null;
    const arquivo = await handle.getFile!();
    return { arquivo, handle };
  } catch (erro) {
    if (ehCancelamentoUsuario(erro)) return null;
    throw erro;
  }
}

async function garantirPermissaoEscrita(handle: HandleArquivoSessao): Promise<boolean> {
  if (handle.queryPermission) {
    const estado = await handle.queryPermission({ mode: "readwrite" });
    if (estado === "granted") return true;
  }
  if (handle.requestPermission) {
    const estado = await handle.requestPermission({ mode: "readwrite" });
    return estado === "granted";
  }
  return true;
}

export async function salvarProjetoComHandle(
  projeto: ProjetoGrade,
  handle: HandleArquivoSessao,
): Promise<void> {
  const permitido = await garantirPermissaoEscrita(handle);
  if (!permitido) throw new ErroSalvamentoArquivo("Permissão de escrita negada para o arquivo selecionado.");
  try {
    const escritor = await handle.createWritable();
    await escritor.write(serializarProjetoGrade(projeto));
    await escritor.close();
  } catch (erro) {
    if (ehCancelamentoUsuario(erro)) throw erro;
    throw new ErroSalvamentoArquivo("Não foi possível gravar o arquivo .grade.json no disco.", erro);
  }
}

/**
 * Salva o projeto no arquivo já autorizado na sessão (Ctrl+S) ou abre o seletor nativo.
 * Sem File System Access, baixa via Blob. Cancelamentos do usuário são silenciosos.
 */
export async function salvarProjetoGradeInteligente(
  projeto: ProjetoGrade,
  opcoes: { sempreBaixar?: boolean } = {},
): Promise<ModoSalvamentoBackup> {
  const nomeArquivo = nomeArquivoGrade(projeto);
  if (opcoes.sempreBaixar || !suportaFileSystemAccess()) {
    baixarProjetoGrade(projeto);
    return { modo: "download", nomeArquivo };
  }
  const atual = janela()!;
  let handle = handlesDaSessao.get(projeto.projeto.id) ?? null;
  if (!handle) {
    try {
      handle = await atual.showSaveFilePicker!({
        suggestedName: nomeArquivo,
        types: [
          {
            description: "Projeto GeraTable (.grade.json)",
            accept: { "application/json": [".json"] },
          },
        ],
      });
    } catch (erro) {
      if (ehCancelamentoUsuario(erro)) return { modo: "cancelado" };
      throw new ErroSalvamentoArquivo("Não foi possível abrir o seletor de salvamento.", erro);
    }
  }
  try {
    await salvarProjetoComHandle(projeto, handle);
    handlesDaSessao.set(projeto.projeto.id, handle);
    return { modo: "handle", nomeArquivo: handle.name || nomeArquivo };
  } catch (erro) {
    if (ehCancelamentoUsuario(erro)) return { modo: "cancelado" };
    if (erro instanceof ErroSalvamentoArquivo) throw erro;
    throw new ErroSalvamentoArquivo("Falha ao salvar o backup .grade.json.", erro);
  }
}
