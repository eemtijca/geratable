// Arquivo portátil .grade.json: gravação direta com File System Access, onde o navegador a oferece, ou download.
import { carregarProjetoGrade, type ErroContrato } from "../contratos/migracao";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/projetoGrade";
import { contar, nomeParaArquivo } from "../dominio/utilidades";
import { baixarArquivoParaDispositivo } from "./compartilhamento";

export interface HandleArquivoSessao {
  name: string;
  getFile?(): Promise<File>;
  createWritable(): Promise<{ write(dados: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(descricao?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(descricao?: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

type ResultadoSalvamento = { modo: "handle" | "download"; nomeArquivo: string } | { modo: "cancelado" };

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
const MAXIMO_DETALHES = 3;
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
  const problemas = (erro.problemas ?? []).map((p) => `${p.caminho}: ${p.mensagem}`);
  const restantes = problemas.length - MAXIMO_DETALHES;
  return new ErroArquivoGrade("O projeto não atende ao contrato .grade.json v1.", [
    ...problemas.slice(0, MAXIMO_DETALHES),
    ...(restantes > 0 ? [`E mais ${contar(restantes, "problema", "problemas")}.`] : []),
  ]);
}

/** Lê o conteúdo de um arquivo, ou lança o motivo de ele não abrir. */
export function lerProjetoGrade(texto: string): ProjetoGrade {
  const resultado = carregarProjetoGrade(texto);
  if (!resultado.sucesso) throw explicarErroContrato(resultado.erro);
  return resultado.projeto;
}

export function arquivoDoProjeto(projeto: ProjetoGrade): File {
  if (!projetoGradeSchema.safeParse(projeto).success) {
    throw new ErroArquivoGrade("Conclua os dados mínimos do projeto antes de salvar um backup.");
  }
  const nome = `${nomeParaArquivo(projeto.projeto.nomeEscola)}.grade.json`;
  return new File([JSON.stringify(projeto, null, 2)], nome, { type: TIPO_GRADE });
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

/** Para o projeto que saiu deste aparelho: outro com o mesmo identificador não grava sobre o backup dele. */
export function esquecerArquivo(idProjeto: string): void {
  handlesDaSessao.delete(idProjeto);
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
  const arquivo = arquivoDoProjeto(projeto);
  const seletor = copia ? null : seletorDeArquivos();
  if (!seletor) {
    baixarArquivoParaDispositivo(arquivo);
    return { modo: "download", nomeArquivo: arquivo.name };
  }
  const { id } = projeto.projeto;
  try {
    const handle =
      handlesDaSessao.get(id) ??
      (await seletor.showSaveFilePicker({
        suggestedName: arquivo.name,
        types: [{ description: "Projeto GeraTable (.grade.json)", accept: { [TIPO_GRADE]: [".json"] } }],
      }));
    if (!(await podeEscrever(handle))) {
      throw new ErroArquivoGrade("Permissão de escrita negada para o arquivo selecionado.");
    }
    const escritor = await handle.createWritable();
    await escritor.write(await arquivo.text());
    await escritor.close();
    handlesDaSessao.set(id, handle);
    return { modo: "handle", nomeArquivo: handle.name || arquivo.name };
  } catch (erro) {
    if (ehCancelamento(erro)) return { modo: "cancelado" };
    // O arquivo pode ter sido movido ou apagado: a próxima tentativa volta a perguntar onde salvar.
    handlesDaSessao.delete(id);
    throw erro instanceof ErroArquivoGrade
      ? erro
      : new ErroArquivoGrade("Não foi possível gravar o arquivo .grade.json no disco.");
  }
}
