// Persistência local em IndexedDB via Dexie.js. Nenhum dado sai do dispositivo.
import Dexie, { type Table } from "dexie";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/projetoGrade";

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

class BancoGeratable extends Dexie {
  projetos!: Table<RegistroProjetoLocal, string>;
  metadados!: Table<RegistroMeta, string>;

  constructor(nomeBanco: string) {
    super(nomeBanco);
    this.version(1).stores({
      projetos: "id, atualizadoEm",
      metadados: "chave",
    });
  }
}

export interface RepositorioLocal {
  listarResumos(): Promise<ResumoProjetoLocal[]>;
  obterProjeto(id: string): Promise<ProjetoGrade | null>;
  salvarProjeto(projeto: ProjetoGrade): Promise<void>;
  excluirProjeto(id: string): Promise<void>;
  obterProjetoAtivoId(): Promise<string | null>;
  definirProjetoAtivoId(id: string | null): Promise<void>;
  obterCenarioAtivoId(idProjeto: string): Promise<string | null>;
  definirCenarioAtivoId(idProjeto: string, idCenario: string | null): Promise<void>;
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
      const validado = projetoGradeSchema.safeParse(registro.projeto);
      return validado.success ? (registro.projeto as ProjetoGrade) : null;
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
      await db.transaction("rw", db.projetos, db.metadados, async () => {
        await db.projetos.delete(id);
        const ativo = await db.metadados.get("projetoAtivoId");
        if (ativo?.valor === id) await db.metadados.delete("projetoAtivoId");
      });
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
    fechar() {
      banco?.close();
      banco = null;
    },
  };
}
