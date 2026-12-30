// Arquivo portátil .grade.json: gravação direta com File System Access, onde o navegador a oferece, ou download.
import { carregarProjetoGrade, type ErroContrato } from "../contratos/migracao";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { normalizarTexto } from "../dominio/utilidades";
import { baixarArquivoParaDispositivo } from "./compartilhamento";

export interface HandleArquivoSessao {
  name: string;
  getFile?(): Promise<File>;
  createWritable(): Promise<{ write(dados: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(descricao?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(descricao?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

export type ResultadoSalvamento = { modo: "handle" | "download"; nomeArquivo: string } | { modo: "cancelado" };

/** Falha contada a quem pediu para abrir ou salvar; `detalhes` aponta os campos do arquivo. */
export class ErroArquivoGrade extends Error {
  constructor(
    mensagem: string,
    readonly detalhes: string[] = [],
  ) {
    super(mensagem);
    this.name = "ErroArquivoGrade";
  }
}

const TIPO_GRADE = "application/json";
const handlesDaSessao = new Map<string, HandleArquivoSessao>();

function explicarErroContrato(erro: ErroContrato): ErroArquivoGrade {
  if (erro.codigo === "json_invalido") {
    return new ErroArquivoGrade("O arquivo selecionado não contém um JSON válido.", [erro.mensagem]);
  }
  if (erro.codigo === "versao_nao_suportada") {
    return new ErroArquivoGrade(
      `Versão de esquema não suportada (${String(erro.versaoRecebida ?? "desconhecida")}). Esta versão do GeraTable aceita somente versaoEsquema=1.`,
    );
  }
  return new ErroArquivoGrade(
    "O projeto não atende ao contrato .grade.json v1.",
    (erro.problemas ?? []).slice(0, 8).map((p) => `${p.caminho}: ${p.mensagem}`),
  );
}

/** Lê o conteúdo de um arquivo, ou lança o motivo de ele não abrir. */
export function lerProjetoGrade(texto: string): ProjetoGrade {
  const resultado = carregarProjetoGrade(texto);
  if (!resultado.sucesso) throw explicarErroContrato(resultado.erro);
  return resultado.projeto;
}

function serializarProjetoGrade(projeto: ProjetoGrade): string {
  return JSON.stringify(projeto, null, 2);
}

function nomeArquivoGrade(projeto: ProjetoGrade): string {
  const base = normalizarTexto(projeto.projeto.nomeEscola)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "projeto"}.grade.json`;
}

export function arquivoDoProjeto(projeto: ProjetoGrade): File {
  return new File([serializarProjetoGrade(projeto)], nomeArquivoGrade(projeto), { type: TIPO_GRADE });
}

interface SeletorDeArquivos {
  showOpenFilePicker?: (opcoes: object) => Promise<HandleArquivoSessao[]>;
  showSaveFilePicker?: (opcoes: object) => Promise<HandleArquivoSessao>;
}

function seletorDeArquivos(): Required<SeletorDeArquivos> | null {
  if (typeof window === "undefined") return null;
  const janela = window as unknown as SeletorDeArquivos;
  return janela.showOpenFilePicker && janela.showSaveFilePicker ? (janela as Required<SeletorDeArquivos>) : null;
}

export function suportaFileSystemAccess(): boolean {
  return seletorDeArquivos() !== null;
}

function ehCancelamento(erro: unknown): boolean {
  return typeof erro === "object" && erro !== null && "name" in erro && erro.name === "AbortError";
}

/** Os próximos backups do projeto passam a gravar neste arquivo, sem perguntar onde. */
export function registrarHandleSessao(idProjeto: string, handle: HandleArquivoSessao): void {
  handlesDaSessao.set(idProjeto, handle);
}

/** Pede um arquivo no seletor do sistema; `null` se a pessoa desiste. */
export async function abrirProjetoGradeComSeletor(): Promise<{ arquivo: File; handle: HandleArquivoSessao } | null> {
  try {
    const [handle] = await seletorDeArquivos()!.showOpenFilePicker({
      multiple: false,
      types: [{ description: "Projeto GeraTable (.grade.json)", accept: { [TIPO_GRADE]: [".json", ".grade.json"] } }],
    });
    return handle ? { arquivo: await handle.getFile!(), handle } : null;
  } catch (erro) {
    if (ehCancelamento(erro)) return null;
    throw erro;
  }
}

async function podeEscrever(handle: HandleArquivoSessao): Promise<boolean> {
  if ((await handle.queryPermission?.({ mode: "readwrite" })) === "granted") return true;
  return handle.requestPermission ? (await handle.requestPermission({ mode: "readwrite" })) === "granted" : true;
}

/**
 * Salva no arquivo já escolhido nesta sessão ou pergunta onde. Sem File System Access, ou para uma cópia
 * avulsa, baixa o arquivo.
 */
export async function salvarProjetoGrade(projeto: ProjetoGrade, { copia = false } = {}): Promise<ResultadoSalvamento> {
  const nomeArquivo = nomeArquivoGrade(projeto);
  const seletor = copia ? null : seletorDeArquivos();
  if (!seletor) {
    baixarArquivoParaDispositivo(arquivoDoProjeto(projeto));
    return { modo: "download", nomeArquivo };
  }
  const { id } = projeto.projeto;
  try {
    const handle =
      handlesDaSessao.get(id) ??
      (await seletor.showSaveFilePicker({
        suggestedName: nomeArquivo,
        types: [{ description: "Projeto GeraTable (.grade.json)", accept: { [TIPO_GRADE]: [".json"] } }],
      }));
    if (!(await podeEscrever(handle))) {
      throw new ErroArquivoGrade("Permissão de escrita negada para o arquivo selecionado.");
    }
    const escritor = await handle.createWritable();
    await escritor.write(serializarProjetoGrade(projeto));
    await escritor.close();
    handlesDaSessao.set(id, handle);
    return { modo: "handle", nomeArquivo: handle.name || nomeArquivo };
  } catch (erro) {
    if (ehCancelamento(erro)) return { modo: "cancelado" };
    // O arquivo pode ter sido movido ou apagado: a próxima tentativa volta a perguntar onde salvar.
    handlesDaSessao.delete(id);
    throw erro instanceof ErroArquivoGrade
      ? erro
      : new ErroArquivoGrade("Não foi possível gravar o arquivo .grade.json no disco.");
  }
}
