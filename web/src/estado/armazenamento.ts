// Store Zustand + Immer + Zundo com auto-save em IndexedDB via Dexie.
import { useSyncExternalStore } from "react";
import { produce } from "immer";
import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { temporal } from "zundo";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { conferirProjeto } from "../dominio/coerencia";
import { dataHoraIsoLocal, gerarId } from "../dominio/utilidades";
import {
  criarRepositorioLocal,
  type EstadoBackupLocal,
  type RepositorioLocal,
  type ResumoProjetoLocal,
} from "../servicos/banco-local";

export type EstadoSincronizacao = "ocioso" | "salvando" | "salvo" | "erro";
export const LIMITE_EDICOES_BACKUP = 5;

/** Uma edição recusada não muda nada; `aviso` conta o que saiu do lugar por causa de uma edição aceita. */
export type ResultadoEdicao = { ok: true; aviso: string | null } | { ok: false; motivo: string };

/** Como contar a edição a quem a pediu: o que foi feito, o que saiu do lugar ou por que foi recusada. */
export function descreverEdicao(
  resultado: ResultadoEdicao,
  mensagem?: string,
): { tipo: "sucesso" | "atencao" | "erro"; texto: string } {
  if (!resultado.ok) return { tipo: "erro", texto: resultado.motivo };
  return {
    tipo: resultado.aviso ? "atencao" : "sucesso",
    texto: [mensagem, resultado.aviso].filter(Boolean).join(" "),
  };
}

export interface EstadoArmazenamento {
  projetos: ResumoProjetoLocal[];
  projetoAtivo: ProjetoGrade | null;
  idProjetoAtivo: string | null;
  idCenarioAtivo: string | null;
  carregado: boolean;
  salvamento: EstadoSincronizacao;
  salvoEm: string | null;
  erroPersistencia: string | null;
  /** O que precisou mudar para o projeto salvo voltar a abrir. Ao dispensar, a versão ajustada é salva. */
  ajustesAoAbrir: string[];
  edicoesSemBackup: number;
  ultimoBackupNome: string | null;
  ultimoBackupEm: string | null;
  dispensarAjustes: () => void;
  marcarBackupRealizado: (nomeArquivo: string) => Promise<void>;
  carregarInicial: () => Promise<void>;
  criarProjeto: (projeto: ProjetoGrade) => Promise<string>;
  abrirProjeto: (id: string) => Promise<boolean>;
  duplicarProjeto: (id: string) => Promise<string | null>;
  obterProjetoLocal: (id: string) => Promise<ProjetoGrade | null>;
  excluirProjeto: (id: string) => Promise<void>;
  renomearProjeto: (nome: string) => void;
  substituirProjeto: (projeto: ProjetoGrade) => ResultadoEdicao;
  alterarProjeto: (mutador: (rascunho: ProjetoGrade) => void) => ResultadoEdicao;
  definirCenarioAtivo: (idCenario: string | null) => void;
  desfazer: () => void;
  refazer: () => void;
  salvarAgora: () => Promise<void>;
  descartarTimer: () => void;
}

/** Carimba a edição sem ficar antes da criação: o relógio deste aparelho pode estar atrás do que criou o arquivo. */
function carimbarEdicao(projeto: ProjetoGrade): ProjetoGrade {
  const agora = dataHoraIsoLocal();
  const { criadoEm } = projeto.projeto;
  return {
    ...projeto,
    projeto: { ...projeto.projeto, atualizadoEm: Date.parse(agora) < Date.parse(criadoEm) ? criadoEm : agora },
  };
}

function cenarioValido(projeto: ProjetoGrade | null, idCenario: string | null): string | null {
  const cenarios = projeto?.cenarios ?? [];
  return cenarios.some((c) => c.id === idCenario) ? idCenario : cenarios[0]?.id ?? null;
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
  let timerBackup: ReturnType<typeof setTimeout> | null = null;
  const backupPendente = new Map<string, EstadoBackupLocal>();

  async function persistirBackupsPendentes(): Promise<void> {
    if (timerBackup) {
      clearTimeout(timerBackup);
      timerBackup = null;
    }
    const itens = [...backupPendente.values()];
    backupPendente.clear();
    await Promise.all(itens.map((item) => repositorio.salvarEstadoBackup(item).catch(() => undefined)));
  }

  function agendarBackupPendente(estado: EstadoBackupLocal): void {
    backupPendente.set(estado.idProjeto, estado);
    if (timerBackup) clearTimeout(timerBackup);
    timerBackup = setTimeout(() => {
      timerBackup = null;
      void persistirBackupsPendentes();
    }, 350);
  }

  const store = create<EstadoArmazenamento>()(
    temporal(
      immer((set, get) => ({
        projetos: [],
        projetoAtivo: null,
        idProjetoAtivo: null,
        idCenarioAtivo: null,
        carregado: false,
        salvamento: "ocioso",
        salvoEm: null,
        erroPersistencia: null,
        ajustesAoAbrir: [],
        edicoesSemBackup: 0,
        ultimoBackupNome: null,
        ultimoBackupEm: null,

        dispensarAjustes: () => {
          set({ ajustesAoAbrir: [] });
          agendarSalvamento();
        },

        marcarBackupRealizado: async (nomeArquivo) => {
          const estado = get();
          const idProjeto = estado.idProjetoAtivo ?? estado.projetoAtivo?.projeto.id;
          if (!idProjeto) return;
          const agora = dataHoraIsoLocal();
          set({
            edicoesSemBackup: 0,
            ultimoBackupNome: nomeArquivo,
            ultimoBackupEm: agora,
          });
          const registro: EstadoBackupLocal = {
            idProjeto,
            edicoesDesdeBackup: 0,
            ultimoBackupEm: agora,
            nomeArquivo,
          };
          backupPendente.delete(idProjeto);
          await repositorio.salvarEstadoBackup(registro).catch(() => undefined);
        },

        carregarInicial: async () => {
          const temporalApi = store.temporal.getState();
          temporalApi.pause();
          try {
            const projetos = await repositorio.listarResumos();
            let idAtivo = await repositorio.obterProjetoAtivoId();
            if (idAtivo && !projetos.some((p) => p.id === idAtivo)) idAtivo = null;
            if (!idAtivo && projetos.length > 0) idAtivo = projetos[0]!.id;
            const lido = idAtivo ? await repositorio.obterProjeto(idAtivo) : null;
            const projeto = lido?.projeto ?? null;
            const idCenario = cenarioValido(
              projeto,
              projeto ? await repositorio.obterCenarioAtivoId(projeto.projeto.id) : null,
            );
            const backup = projeto ? await repositorio.obterEstadoBackup(projeto.projeto.id) : null;
            // Um projeto aberto durante a leitura é a escolha mais recente: a carga não o substitui.
            if (get().projetoAtivo) {
              set({ carregado: true });
              return;
            }
            set({
              projetos,
              projetoAtivo: projeto,
              idProjetoAtivo: projeto ? projeto.projeto.id : null,
              idCenarioAtivo: idCenario,
              carregado: true,
              salvamento: projeto ? "salvo" : "ocioso",
              salvoEm: projeto ? projeto.projeto.atualizadoEm : null,
              erroPersistencia: null,
              ajustesAoAbrir: lido?.ajustes ?? [],
              edicoesSemBackup: backup?.edicoesDesdeBackup ?? 0,
              ultimoBackupNome: backup?.nomeArquivo ?? null,
              ultimoBackupEm: backup?.ultimoBackupEm ?? null,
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
          const projeto = carimbarEdicao(structuredClone(projetoEntrada));
          projeto.projeto.id = baseId;
          const temporalApi = store.temporal.getState();
          temporalApi.pause();
          const idCenarioInicial = projeto.cenarios[0]?.id ?? null;
          set((estado) => {
            estado.projetoAtivo = projeto;
            estado.idProjetoAtivo = projeto.projeto.id;
            estado.idCenarioAtivo = idCenarioInicial;
          });
          temporalApi.resume();
          store.temporal.getState().clear();
          await repositorio.salvarProjeto(projeto);
          await repositorio.definirProjetoAtivoId(projeto.projeto.id);
          await repositorio.definirCenarioAtivoId(projeto.projeto.id, idCenarioInicial);
          const projetos = await repositorio.listarResumos();
          set({
            projetos,
            salvamento: "salvo",
            salvoEm: projeto.projeto.atualizadoEm,
            erroPersistencia: null,
            ajustesAoAbrir: [],
            edicoesSemBackup: 0,
            ultimoBackupNome: null,
            ultimoBackupEm: null,
          });
          return projeto.projeto.id;
        },

        abrirProjeto: async (id) => {
          const lido = await repositorio.obterProjeto(id);
          if (!lido) return false;
          const { projeto, ajustes } = lido;
          const temporalApi = store.temporal.getState();
          temporalApi.pause();
          const idCenario = cenarioValido(projeto, await repositorio.obterCenarioAtivoId(id));
          const backup = await repositorio.obterEstadoBackup(id);
          set({
            projetoAtivo: projeto,
            idProjetoAtivo: projeto.projeto.id,
            idCenarioAtivo: idCenario,
            salvamento: "salvo",
            salvoEm: projeto.projeto.atualizadoEm,
            erroPersistencia: null,
            ajustesAoAbrir: ajustes,
            edicoesSemBackup: backup?.edicoesDesdeBackup ?? 0,
            ultimoBackupNome: backup?.nomeArquivo ?? null,
            ultimoBackupEm: backup?.ultimoBackupEm ?? null,
          });
          temporalApi.resume();
          store.temporal.getState().clear();
          await repositorio.definirProjetoAtivoId(id);
          await repositorio.definirCenarioAtivoId(id, idCenario);
          return true;
        },

        duplicarProjeto: async (id) => {
          const original = (await repositorio.obterProjeto(id))?.projeto;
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

        obterProjetoLocal: async (id) => (await repositorio.obterProjeto(id))?.projeto ?? null,

        excluirProjeto: async (id) => {
          await repositorio.excluirProjeto(id);
          const eraAtivo = get().idProjetoAtivo === id;
          if (eraAtivo) {
            const temporalApi = store.temporal.getState();
            temporalApi.pause();
            set({
              projetoAtivo: null,
              idProjetoAtivo: null,
              idCenarioAtivo: null,
              salvamento: "ocioso",
              salvoEm: null,
              ajustesAoAbrir: [],
              edicoesSemBackup: 0,
              ultimoBackupNome: null,
              ultimoBackupEm: null,
            });
            temporalApi.resume();
            store.temporal.getState().clear();
          }
          set({ projetos: await repositorio.listarResumos() });
        },

        renomearProjeto: (nome) => {
          const limpo = nome.trim().slice(0, 160);
          if (!limpo) return;
          get().alterarProjeto((rascunho) => {
            rascunho.projeto.nomeEscola = limpo;
          });
        },

        substituirProjeto: (projeto) => gravarEdicao(structuredClone(projeto)),

        alterarProjeto: (mutador) => {
          const { projetoAtivo } = get();
          if (!projetoAtivo) return { ok: false, motivo: "Abra um projeto antes de editar." };
          return gravarEdicao(
            produce(projetoAtivo, (rascunho) => {
              mutador(rascunho);
            }),
          );
        },

        definirCenarioAtivo: (idCenario) => {
          const estado = get();
          if (!estado.projetoAtivo) return;
          const valido =
            idCenario === null || estado.projetoAtivo.cenarios.some((c) => c.id === idCenario);
          if (!valido) return;
          set({
            idCenarioAtivo: idCenario ?? estado.projetoAtivo.cenarios[0]?.id ?? null,
          });
          if (estado.idProjetoAtivo) {
            void repositorio.definirCenarioAtivoId(
              estado.idProjetoAtivo,
              idCenario ?? estado.projetoAtivo.cenarios[0]?.id ?? null,
            );
          }
        },

        desfazer: () => {
          store.temporal.getState().undo();
          registrarPassoNoHistorico();
        },

        refazer: () => {
          store.temporal.getState().redo();
          registrarPassoNoHistorico();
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
          await persistirBackupsPendentes();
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

  /** Só o que pode ser lido de volta é gravado: a edição que quebraria o projeto é recusada com o motivo. */
  function gravarEdicao(candidato: ProjetoGrade): ResultadoEdicao {
    const conferido = conferirProjeto(carimbarEdicao(candidato));
    if (!conferido.ok) return conferido;
    const { projeto, avisos } = conferido;
    store.setState({
      projetoAtivo: projeto,
      idProjetoAtivo: projeto.projeto.id,
      idCenarioAtivo: cenarioValido(projeto, store.getState().idCenarioAtivo),
    });
    registrarEdicaoBackup();
    agendarSalvamento();
    return { ok: true, aviso: avisos.length > 0 ? [...avisos, "Use Desfazer para voltar atrás."].join(" ") : null };
  }

  function registrarPassoNoHistorico(): void {
    const { projetoAtivo, idCenarioAtivo } = store.getState();
    store.setState({ idCenarioAtivo: cenarioValido(projetoAtivo, idCenarioAtivo) });
    registrarEdicaoBackup();
    agendarSalvamento();
  }

  function registrarEdicaoBackup(): void {
    const estado = store.getState();
    const idProjeto = estado.idProjetoAtivo ?? estado.projetoAtivo?.projeto.id;
    if (!idProjeto) return;
    const proximo = estado.edicoesSemBackup + 1;
    store.setState({ edicoesSemBackup: proximo });
    agendarBackupPendente({
      idProjeto,
      edicoesDesdeBackup: proximo,
      ultimoBackupEm: estado.ultimoBackupEm,
      nomeArquivo: estado.ultimoBackupNome,
    });
  }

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
      const cenarioAtual = store.getState().idCenarioAtivo;
      if (cenarioAtual) await repositorio.definirCenarioAtivoId(projeto.projeto.id, cenarioAtual);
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
