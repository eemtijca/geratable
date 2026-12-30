// Persistência local em IndexedDB via Dexie.js. Nenhum dado sai do dispositivo.
import Dexie, { type Table } from "dexie";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/projetoGrade";
import { recuperarProjeto } from "../dominio/coerencia";
import type { ConfiguracaoExportacao } from "../dominio/exportacao/configuracao";
import type { BrasaoArmazenado } from "../dominio/exportacao/tipos";

export interface RegistroProjetoLocal {
  id: string;
  projeto: ProjetoGrade;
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

export interface RegistroPreferenciasExportacao {
  idProjeto: string;
  configuracao: ConfiguracaoExportacao;
  atualizadoEm: string;
}

export interface EstadoBackupLocal {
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
  }
}

export interface LeituraProjeto {
  projeto: ProjetoGrade;
  /** Vazio quando o registro estava íntegro. */
  ajustes: string[];
}

export interface RepositorioLocal {
  listarResumos(): Promise<ResumoProjetoLocal[]>;
  obterProjeto(id: string): Promise<LeituraProjeto | null>;
  salvarProjeto(projeto: ProjetoGrade): Promise<void>;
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
    async listarResumos() {
      const registros = await obterBanco().projetos.toArray();
      return registros.map(resumir).sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
    },
    async obterProjeto(id: string) {
      const registro = await obterBanco().projetos.get(id);
      if (!registro) return null;
      const { projeto } = registro;
      return projetoGradeSchema.safeParse(projeto).success ? { projeto, ajustes: [] } : recuperarProjeto(projeto);
    },
    async salvarProjeto(projeto: ProjetoGrade) {
      const id = projeto.projeto.id;
      await obterBanco().projetos.put({
        id,
        projeto: structuredClone(projeto),
        atualizadoEm: projeto.projeto.atualizadoEm,
      });
    },
    async excluirProjeto(id: string) {
      const db = obterBanco();
      await db.transaction(
        "rw",
        [db.projetos, db.metadados, db.preferenciasExportacao, db.brasoes, db.backupLocal],
        async () => {
          await db.projetos.delete(id);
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
