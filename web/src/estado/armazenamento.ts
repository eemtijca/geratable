// Store Zustand + Immer + Zundo com auto-save em IndexedDB via Dexie.
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { temporal } from "zundo";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { dataHoraIsoLocal, gerarId } from "../dominio/utilidades";
import { criarRepositorioLocal, type RepositorioLocal, type ResumoProjetoLocal } from "../servicos/banco-local";

export type EstadoSincronizacao = "ocioso" | "salvando" | "salvo" | "erro";

export interface EstadoArmazenamento {
  projetos: ResumoProjetoLocal[];
  projetoAtivo: ProjetoGrade | null;
  idProjetoAtivo: string | null;
  carregado: boolean;
  salvamento: EstadoSincronizacao;
  salvoEm: string | null;
  erroPersistencia: string | null;
  carregarInicial: () => Promise<void>;
  criarProjeto: (projeto: ProjetoGrade) => Promise<string>;
  abrirProjeto: (id: string) => Promise<boolean>;
  duplicarProjeto: (id: string) => Promise<string | null>;
  obterProjetoLocal: (id: string) => Promise<ProjetoGrade | null>;
  excluirProjeto: (id: string) => Promise<void>;
  renomearProjeto: (nome: string) => void;
  substituirProjeto: (projeto: ProjetoGrade) => void;
  alterarProjeto: (mutador: (rascunho: ProjetoGrade) => void) => void;
  desfazer: () => void;
  refazer: () => void;
  salvarAgora: () => Promise<void>;
  descartarTimer: () => void;
}

function atualizarTimestamp(projeto: ProjetoGrade): ProjetoGrade {
  return {
    ...projeto,
    projeto: { ...projeto.projeto, atualizadoEm: dataHoraIsoLocal() },
  };
}

function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : "Falha desconhecida ao salvar localmente";
}

export function criarArmazenamentoProjeto(
  repositorio: RepositorioLocal = criarRepositorioLocal(),
  atrasoMs = 180,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let promessaSalvamento: Promise<void> | null = null;

  const store = create<EstadoArmazenamento>()(
    temporal(
      immer((set, get) => ({
        projetos: [],
        projetoAtivo: null,
        idProjetoAtivo: null,
        carregado: false,
        salvamento: "ocioso",
        salvoEm: null,
        erroPersistencia: null,

        carregarInicial: async () => {
          const temporalApi = store.temporal.getState();
          temporalApi.pause();
          try {
            const projetos = await repositorio.listarResumos();
            let idAtivo = await repositorio.obterProjetoAtivoId();
            if (idAtivo && !projetos.some((p) => p.id === idAtivo)) idAtivo = null;
            if (!idAtivo && projetos.length > 0) idAtivo = projetos[0]!.id;
            const projeto = idAtivo ? await repositorio.obterProjeto(idAtivo) : null;
            set({
              projetos,
              projetoAtivo: projeto,
              idProjetoAtivo: projeto ? projeto.projeto.id : null,
              carregado: true,
              salvamento: projeto ? "salvo" : "ocioso",
              salvoEm: projeto ? projeto.projeto.atualizadoEm : null,
              erroPersistencia: null,
            });
          } catch (erro) {
            set({
              carregado: true,
              salvamento: "erro",
              erroPersistencia: mensagemDeErro(erro),
            });
          } finally {
            temporalApi.resume();
            store.temporal.getState().clear();
          }
        },

        criarProjeto: async (projetoEntrada) => {
          const atuais = get().projetos.map((p) => p.id);
          const baseId = gerarId(projetoEntrada.projeto.id || "projeto", atuais);
          const agora = dataHoraIsoLocal();
          const projeto: ProjetoGrade = structuredClone(projetoEntrada);
          projeto.projeto.id = baseId;
          projeto.projeto.criadoEm = projeto.projeto.criadoEm || agora;
          projeto.projeto.atualizadoEm = agora;
          const temporalApi = store.temporal.getState();
          temporalApi.pause();
          set((estado) => {
            estado.projetoAtivo = projeto;
            estado.idProjetoAtivo = projeto.projeto.id;
          });
          temporalApi.resume();
          store.temporal.getState().clear();
          await repositorio.salvarProjeto(projeto);
          await repositorio.definirProjetoAtivoId(projeto.projeto.id);
          const projetos = await repositorio.listarResumos();
          set({
            projetos,
            salvamento: "salvo",
            salvoEm: projeto.projeto.atualizadoEm,
            erroPersistencia: null,
          });
          return projeto.projeto.id;
        },

        abrirProjeto: async (id) => {
          const projeto = await repositorio.obterProjeto(id);
          if (!projeto) return false;
          const temporalApi = store.temporal.getState();
          temporalApi.pause();
          set({
            projetoAtivo: projeto,
            idProjetoAtivo: projeto.projeto.id,
            salvamento: "salvo",
            salvoEm: projeto.projeto.atualizadoEm,
            erroPersistencia: null,
          });
          temporalApi.resume();
          store.temporal.getState().clear();
          await repositorio.definirProjetoAtivoId(id);
          return true;
        },

        duplicarProjeto: async (id) => {
          const original = await repositorio.obterProjeto(id);
          if (!original) return null;
          const projetos = await repositorio.listarResumos();
          const novoId = gerarId(`${original.projeto.id}_copia`, projetos.map((p) => p.id));
          const agora = dataHoraIsoLocal();
          const copia: ProjetoGrade = structuredClone(original);
          copia.projeto.id = novoId;
          copia.projeto.nomeEscola = `${original.projeto.nomeEscola} (cópia)`.slice(0, 160);
          copia.projeto.criadoEm = agora;
          copia.projeto.atualizadoEm = agora;
          await repositorio.salvarProjeto(copia);
          set({ projetos: await repositorio.listarResumos() });
          return novoId;
        },

        obterProjetoLocal: async (id) => repositorio.obterProjeto(id),

        excluirProjeto: async (id) => {
          await repositorio.excluirProjeto(id);
          const eraAtivo = get().idProjetoAtivo === id;
          if (eraAtivo) {
            const temporalApi = store.temporal.getState();
            temporalApi.pause();
            set({
              projetoAtivo: null,
              idProjetoAtivo: null,
              salvamento: "ocioso",
              salvoEm: null,
            });
            temporalApi.resume();
            store.temporal.getState().clear();
          }
          set({ projetos: await repositorio.listarResumos() });
        },

        renomearProjeto: (nome) => {
          if (!get().projetoAtivo) return;
          const limpo = nome.trim().slice(0, 160);
          if (!limpo) return;
          set((estado) => {
            if (!estado.projetoAtivo) return;
            estado.projetoAtivo.projeto.nomeEscola = limpo;
            estado.projetoAtivo.projeto.atualizadoEm = dataHoraIsoLocal();
          });
          agendarSalvamento();
        },

        substituirProjeto: (projeto) => {
          set((estado) => {
            estado.projetoAtivo = atualizarTimestamp(structuredClone(projeto));
            estado.idProjetoAtivo = estado.projetoAtivo.projeto.id;
          });
          agendarSalvamento();
        },

        alterarProjeto: (mutador) => {
          if (!get().projetoAtivo) return;
          set((estado) => {
            if (!estado.projetoAtivo) return;
            mutador(estado.projetoAtivo as ProjetoGrade);
            estado.projetoAtivo.projeto.atualizadoEm = dataHoraIsoLocal();
          });
          agendarSalvamento();
        },

        desfazer: () => {
          store.temporal.getState().undo();
          agendarSalvamento();
        },

        refazer: () => {
          store.temporal.getState().redo();
          agendarSalvamento();
        },

        salvarAgora: async () => {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          if (promessaSalvamento) {
            try {
              await promessaSalvamento;
            } catch {
              // O erro já foi refletido no estado.
            }
            promessaSalvamento = null;
          }
          promessaSalvamento = executarSalvamento();
          await promessaSalvamento;
          promessaSalvamento = null;
        },

        descartarTimer: () => {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
        },
      })),
      {
        limit: 60,
        partialize: (estado) => ({ projetoAtivo: estado.projetoAtivo }),
        equality: (anterior, atual) => anterior.projetoAtivo === atual.projetoAtivo,
      },
    ),
  );

  async function executarSalvamento(): Promise<void> {
    const estado = store.getState();
    const projeto = estado.projetoAtivo;
    if (!projeto) {
      store.setState({ salvamento: "ocioso" });
      return;
    }
    store.setState({ salvamento: "salvando", erroPersistencia: null });
    try {
      await repositorio.salvarProjeto(projeto);
      await repositorio.definirProjetoAtivoId(projeto.projeto.id);
      const projetos = await repositorio.listarResumos();
      const atual = store.getState();
      const aindaAtivo = atual.idProjetoAtivo === projeto.projeto.id;
      store.setState({
        projetos,
        ...(aindaAtivo ? { salvamento: "salvo" as const, salvoEm: dataHoraIsoLocal() } : {}),
        erroPersistencia: null,
      });
    } catch (erro) {
      store.setState({ salvamento: "erro", erroPersistencia: mensagemDeErro(erro) });
    }
  }

  function agendarSalvamento(): void {
    if (timer) clearTimeout(timer);
    store.setState({ salvamento: "salvando", erroPersistencia: null });
    timer = setTimeout(() => {
      timer = null;
      promessaSalvamento = executarSalvamento().finally(() => {
        promessaSalvamento = null;
      });
    }, atrasoMs);
  }

  return store;
}

export type ArmazenamentoProjeto = ReturnType<typeof criarArmazenamentoProjeto>;

export const useArmazenamentoProjeto = criarArmazenamentoProjeto();

export function usePodeDesfazer(store: ArmazenamentoProjeto = useArmazenamentoProjeto): boolean {
  return useSyncExternalStore(
    store.temporal.subscribe,
    () => store.temporal.getState().pastStates.length > 0,
    () => false,
  );
}

export function usePodeRefazer(store: ArmazenamentoProjeto = useArmazenamentoProjeto): boolean {
  return useSyncExternalStore(
    store.temporal.subscribe,
    () => store.temporal.getState().futureStates.length > 0,
    () => false,
  );
}
