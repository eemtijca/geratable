// Persistência local em IndexedDB via Dexie.js. Nenhum dado sai do dispositivo.
import Dexie, { type Table } from "dexie";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/projetoGrade";
import { recuperarProjeto } from "../dominio/coerencia";
import type { Encerramento } from "../dominio/apresentacaoOtimizacao";
import type { ConfiguracaoExportacao } from "../dominio/exportacao/configuracao";
import type { BrasaoArmazenado } from "../dominio/exportacao/tipos";
import type { Passo, TelaGuiada } from "../dominio/preparacao";
import { validarConversao } from "../dominio/preparacao";
import { migrarRascunho, type RascunhoLocal } from "../dominio/rascunho";
import type { HorariosPreservados } from "../dominio/versoes";

export interface NavegacaoLocal {
  modo: "guiado" | "avancado";
  tela: TelaGuiada;
  idTurma?: string;
  idProfessor?: string;
  origem?: "branco";
  ajuste?: Passo;
  parcialAceito?: string;
  idProposta?: string;
  /** Consultar outro cenário no avançado não substitui a versão em uso. */
  idEmUso?: string;
  idConsulta?: string;
  ultimaGeracao?: { id: string; resolvidoEm: string; fim: Encerramento };
}

export interface ResumoRascunho {
  id: string;
  nome: string;
  atualizadoEm: string;
}

interface RegistroProjetoLocal {
  id: string;
  projeto: ProjetoGrade;
  historico?: HorariosPreservados[];
  atualizadoEm: string;
}

export interface ResumoProjetoLocal {
  id: string;
  nomeEscola: string;
  anoLetivo: number;
  turmas: number;
  professores: number;
  atualizadoEm: string;
}

interface RegistroMeta {
  chave: string;
  valor: string;
}

interface RegistroPreferenciasExportacao {
  idProjeto: string;
  configuracao: ConfiguracaoExportacao;
  atualizadoEm: string;
}

interface EstadoBackupLocal {
  idProjeto: string;
  edicoesDesdeBackup: number;
  nomeArquivo: string | null;
}

class BancoGeratable extends Dexie {
  projetos!: Table<RegistroProjetoLocal, string>;
  metadados!: Table<RegistroMeta, string>;
  preferenciasExportacao!: Table<RegistroPreferenciasExportacao, string>;
  brasoes!: Table<BrasaoArmazenado, string>;
  backupLocal!: Table<EstadoBackupLocal, string>;
  rascunhos!: Table<RascunhoLocal, string>;
  navegacao!: Table<NavegacaoLocal, string>;

  constructor(nomeBanco: string) {
    super(nomeBanco);
    this.version(1).stores({
      projetos: "id, atualizadoEm",
      metadados: "chave",
    });
    this.version(2).stores({
      projetos: "id, atualizadoEm",
      metadados: "chave",
      preferenciasExportacao: "idProjeto",
      brasoes: "idProjeto",
      backupLocal: "idProjeto",
    });
    this.version(3).stores({ rascunhos: "id", navegacao: "" });
  }
}

interface LeituraProjeto {
  projeto: ProjetoGrade;
  historico?: HorariosPreservados[];
  /** Vazio quando o registro estava íntegro. */
  ajustes: string[];
}

export interface RepositorioRascunhos {
  listarRascunhos(): Promise<ResumoRascunho[]>;
  obterRascunho(id: string): Promise<RascunhoLocal | null>;
  salvarRascunho(rascunho: RascunhoLocal, revisaoAnterior: number | null): Promise<void>;
  excluirRascunho(id: string): Promise<void>;
  converterRascunho(id: string, revisao: number): Promise<ProjetoGrade>;
}

export interface RepositorioLocal extends RepositorioRascunhos {
  obterNavegacao(id: string): Promise<NavegacaoLocal | undefined>;
  salvarNavegacao(id: string, navegacao: NavegacaoLocal): Promise<void>;
  listarResumos(): Promise<ResumoProjetoLocal[]>;
  obterProjeto(id: string): Promise<LeituraProjeto | null>;
  salvarProjeto(projeto: ProjetoGrade, historico?: HorariosPreservados[]): Promise<void>;
  excluirProjeto(id: string): Promise<void>;
  obterProjetoAtivoId(): Promise<string | null>;
  definirProjetoAtivoId(id: string | null): Promise<void>;
  obterCenarioAtivoId(idProjeto: string): Promise<string | null>;
  definirCenarioAtivoId(idProjeto: string, idCenario: string | null): Promise<void>;
  obterPreferenciasExportacao(idProjeto: string): Promise<ConfiguracaoExportacao | null>;
  salvarPreferenciasExportacao(idProjeto: string, configuracao: ConfiguracaoExportacao): Promise<void>;
  obterBrasao(idProjeto: string): Promise<BrasaoArmazenado | null>;
  salvarBrasao(braso: BrasaoArmazenado): Promise<void>;
  removerBrasao(idProjeto: string): Promise<void>;
  obterEstadoBackup(idProjeto: string): Promise<EstadoBackupLocal | null>;
  salvarEstadoBackup(estado: EstadoBackupLocal): Promise<void>;
  fechar(): void;
}

function resumir(registro: RegistroProjetoLocal): ResumoProjetoLocal {
  return {
    id: registro.id,
    nomeEscola: registro.projeto.projeto.nomeEscola,
    anoLetivo: registro.projeto.projeto.anoLetivo,
    turmas: registro.projeto.entidades.turmas.length,
    professores: registro.projeto.entidades.professores.length,
    atualizadoEm: registro.atualizadoEm,
  };
}

function copiarBytes(bytes: ArrayBuffer): ArrayBuffer {
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(new Uint8Array(bytes));
  return copia.buffer;
}

export function criarRepositorioLocal(nomeBanco = "geratable-local"): RepositorioLocal {
  let banco: BancoGeratable | null = null;
  const obterBanco = () => {
    if (!banco) banco = new BancoGeratable(nomeBanco);
    return banco;
  };
  return {
    async obterNavegacao(id) {
      return obterBanco().navegacao.get(id);
    },
    async salvarNavegacao(id, navegacao) {
      await obterBanco().navegacao.put(navegacao, id);
    },
    async listarRascunhos() {
      const registros = await obterBanco().rascunhos.toArray();
      return registros.map(({ id, dados }) => ({
        id, nome: dados.projeto.nomeEscola, atualizadoEm: dados.projeto.atualizadoEm,
      })).sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    },
    async obterRascunho(id) {
      const registro = await obterBanco().rascunhos.get(id);
      return registro ? migrarRascunho(registro) : null;
    },
    async salvarRascunho(entrada, revisaoAnterior) {
      const db = obterBanco();
      const registro = migrarRascunho(entrada);
      await db.transaction("rw", [db.rascunhos, db.projetos, db.metadados, db.navegacao], async () => {
        const { id } = registro;
        const anterior = await db.rascunhos.get(id);
        if ((anterior ? migrarRascunho(anterior).revisao : null) !== revisaoAnterior || await db.projetos.get(id)) {
          throw new Error("Esta preparação mudou em outra aba. Reabra a versão salva antes de editar.");
        }
        await db.rascunhos.put(registro);
        if (!anterior) {
          await db.navegacao.put({ modo: "guiado", tela: "escola", origem: "branco" }, id);
          await db.metadados.put({ chave: "projetoAtivoId", valor: id });
        }
      });
    },
    async excluirRascunho(id) {
      const db = obterBanco();
      await db.transaction("rw", [db.rascunhos, db.metadados, db.navegacao], async () => {
        if (!await db.rascunhos.get(id)) return;
        await db.rascunhos.delete(id);
        await db.navegacao.delete(id);
        if ((await db.metadados.get("projetoAtivoId"))?.valor === id) await db.metadados.delete("projetoAtivoId");
      });
    },
    async converterRascunho(id, revisao) {
      const db = obterBanco();
      // O ID é reservado na criação. A transação relê o registro, valida e transfere sua posse uma única vez.
      return db.transaction("rw", [db.rascunhos, db.projetos, db.metadados], async () => {
        const registro = await db.rascunhos.get(id);
        if (!registro) {
          const existente = await db.projetos.get(id);
          if (existente) return existente.projeto;
          throw new Error("Esta preparação já foi removida.");
        }
        const atual = migrarRascunho(registro);
        if (atual.revisao !== revisao) throw new Error("A preparação mudou em outra aba. Reabra para revisar.");
        const resultado = validarConversao(atual.dados);
        if (!resultado.ok) throw new Error(resultado.motivo);
        const { projeto } = resultado;
        await db.projetos.add({ id, projeto, atualizadoEm: projeto.projeto.atualizadoEm });
        await db.rascunhos.delete(id);
        await db.metadados.put({ chave: "projetoAtivoId", valor: id });
        return projeto;
      });
    },
    async listarResumos() {
      const registros = await obterBanco().projetos.toArray();
      return registros.map(resumir).sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    },
    async obterProjeto(id: string) {
      const registro = await obterBanco().projetos.get(id);
      if (!registro) return null;
      const { projeto } = registro;
      const leitura = projetoGradeSchema.safeParse(projeto).success ? { projeto, ajustes: [] } : recuperarProjeto(projeto);
      return leitura && registro.historico ? { ...leitura, historico: registro.historico } : leitura;
    },
    async salvarProjeto(projeto, historico) {
      const id = projeto.projeto.id;
      await obterBanco().projetos.put({
        id,
        projeto: structuredClone(projeto),
        ...(historico?.length ? { historico } : {}),
        atualizadoEm: projeto.projeto.atualizadoEm,
      });
    },
    async excluirProjeto(id: string) {
      const db = obterBanco();
      await db.transaction(
        "rw",
        [db.projetos, db.metadados, db.preferenciasExportacao, db.brasoes, db.backupLocal, db.navegacao],
        async () => {
          await db.projetos.delete(id);
          await db.navegacao.delete(id);
          await db.preferenciasExportacao.delete(id);
          await db.brasoes.delete(id);
          await db.backupLocal.delete(id);
          const ativo = await db.metadados.get("projetoAtivoId");
          if (ativo?.valor === id) await db.metadados.delete("projetoAtivoId");
          await db.metadados.delete(`cenarioAtivo:${id}`);
          await db.metadados.delete(`backup:${id}`);
        },
      );
    },
    async obterProjetoAtivoId() {
      const registro = await obterBanco().metadados.get("projetoAtivoId");
      return registro?.valor ?? null;
    },
    async definirProjetoAtivoId(id: string | null) {
      const db = obterBanco();
      if (id === null) await db.metadados.delete("projetoAtivoId");
      else await db.metadados.put({ chave: "projetoAtivoId", valor: id });
    },
    async obterCenarioAtivoId(idProjeto: string) {
      const registro = await obterBanco().metadados.get(`cenarioAtivo:${idProjeto}`);
      return registro?.valor ?? null;
    },
    async definirCenarioAtivoId(idProjeto: string, idCenario: string | null) {
      const db = obterBanco();
      const chave = `cenarioAtivo:${idProjeto}`;
      if (idCenario === null) await db.metadados.delete(chave);
      else await db.metadados.put({ chave, valor: idCenario });
    },
    async obterPreferenciasExportacao(idProjeto: string) {
      const registro = await obterBanco().preferenciasExportacao.get(idProjeto);
      return registro ? structuredClone(registro.configuracao) : null;
    },
    async salvarPreferenciasExportacao(idProjeto: string, configuracao: ConfiguracaoExportacao) {
      await obterBanco().preferenciasExportacao.put({
        idProjeto,
        configuracao: structuredClone(configuracao),
        atualizadoEm: new Date().toISOString(),
      });
    },
    async obterBrasao(idProjeto: string) {
      const registro = await obterBanco().brasoes.get(idProjeto);
      if (!registro) return null;
      return {
        ...registro,
        bytes: copiarBytes(registro.bytes),
      };
    },
    async salvarBrasao(braso: BrasaoArmazenado) {
      await obterBanco().brasoes.put({
        ...braso,
        bytes: copiarBytes(braso.bytes),
      });
    },
    async removerBrasao(idProjeto: string) {
      await obterBanco().brasoes.delete(idProjeto);
    },
    async obterEstadoBackup(idProjeto: string) {
      const registro = await obterBanco().backupLocal.get(idProjeto);
      return registro ? { ...registro } : null;
    },
    async salvarEstadoBackup(estado: EstadoBackupLocal) {
      await obterBanco().backupLocal.put({ ...estado });
    },
    fechar() {
      banco?.close();
      banco = null;
    },
  };
}

/** O banco da aplicação. Abre só no primeiro uso. */
export const repositorioLocal = criarRepositorioLocal();
