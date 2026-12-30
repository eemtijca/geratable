// Projeto aberto, com histórico de edições e salvamento automático em IndexedDB.
import { produce } from "immer";
import { create, useStore } from "zustand";
import { temporal } from "zundo";
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { conferirProjeto } from "../dominio/coerencia";
import { dataHoraIsoLocal, gerarId } from "../dominio/utilidades";
import { criarRepositorioLocal, type RepositorioLocal, type ResumoProjetoLocal } from "../servicos/banco-local";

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
  /** Sempre um cenário do projeto aberto, mesmo depois de desfazer a criação do que estava em uso. */
  idCenarioAtivo: string | null;
  carregado: boolean;
  salvamento: EstadoSincronizacao;
  erroPersistencia: string | null;
  /** O que precisou mudar para o projeto salvo voltar a abrir. Ao dispensar, a versão ajustada é salva. */
  ajustesAoAbrir: string[];
  edicoesSemBackup: number;
  ultimoBackupNome: string | null;
  dispensarAjustes: () => void;
  marcarBackupRealizado: (nomeArquivo: string) => Promise<void>;
  carregarInicial: () => Promise<void>;
  criarProjeto: (projeto: ProjetoGrade) => Promise<string>;
  abrirProjeto: (id: string) => Promise<boolean>;
  duplicarProjeto: (id: string) => Promise<string | null>;
  obterProjetoLocal: (id: string) => Promise<ProjetoGrade | null>;
  excluirProjeto: (id: string) => Promise<void>;
  substituirProjeto: (projeto: ProjetoGrade) => ResultadoEdicao;
  alterarProjeto: (mutador: (rascunho: ProjetoGrade) => void) => ResultadoEdicao;
  definirCenarioAtivo: (idCenario: string) => void;
  desfazer: () => void;
  refazer: () => void;
  /** Grava já o que esperava o intervalo entre edições. */
  salvarAgora: () => Promise<void>;
}

const SEM_PROJETO = {
  projetoAtivo: null,
  idCenarioAtivo: null,
  salvamento: "ocioso",
  erroPersistencia: null,
  ajustesAoAbrir: [],
  edicoesSemBackup: 0,
  ultimoBackupNome: null,
} satisfies Partial<EstadoArmazenamento>;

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

/** A primeira linha basta: nas seguintes, o banco local repete o erro com o nome técnico dele. */
function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message.split("\n")[0]!.trim() : "falha desconhecida";
}

export function criarArmazenamentoProjeto(
  repositorio: RepositorioLocal = criarRepositorioLocal(),
  atrasoMs = 180,
) {
  let espera: ReturnType<typeof setTimeout> | null = null;
  let salvamentoEmCurso: Promise<void> = Promise.resolve();

  const store = create<EstadoArmazenamento>()(
    temporal(
      (set, get) => ({
        ...SEM_PROJETO,
        projetos: [],
        carregado: false,

        dispensarAjustes: () => {
          set({ ajustesAoAbrir: [] });
          agendarSalvamento();
        },

        marcarBackupRealizado: async (nomeArquivo) => {
          set({ edicoesSemBackup: 0, ultimoBackupNome: nomeArquivo });
          // O arquivo já está salvo: deixar de anotar isso não é uma falha do backup.
          await salvarEstadoBackup().catch(() => undefined);
        },

        carregarInicial: async () => {
          try {
            const projetos = await repositorio.listarResumos();
            const ultimo = await repositorio.obterProjetoAtivoId();
            const id = projetos.find((p) => p.id === ultimo)?.id ?? projetos[0]?.id;
            const aberto = id ? await lerProjeto(id) : null;
            // Um projeto aberto durante a leitura é a escolha mais recente: a carga não o substitui.
            if (!get().projetoAtivo) trocarProjeto({ projetos, ...(aberto ?? SEM_PROJETO) });
            set({ carregado: true });
          } catch (erro) {
            set({ carregado: true, salvamento: "erro", erroPersistencia: mensagemDeErro(erro) });
          }
        },

        criarProjeto: async (entrada) => {
          await concluirSalvamento();
          const existentes = (await repositorio.listarResumos()).map((p) => p.id);
          const projeto = carimbarEdicao(structuredClone(entrada));
          projeto.projeto.id = gerarId(entrada.projeto.id || "projeto", existentes);
          trocarProjeto({ ...SEM_PROJETO, projetoAtivo: projeto, idCenarioAtivo: cenarioValido(projeto, null) });
          await gravar();
          return projeto.projeto.id;
        },

        abrirProjeto: async (id) => {
          await concluirSalvamento();
          const aberto = await lerProjeto(id);
          if (!aberto) return false;
          trocarProjeto(aberto);
          await repositorio.definirProjetoAtivoId(id);
          await repositorio.definirCenarioAtivoId(id, aberto.idCenarioAtivo);
          return true;
        },

        duplicarProjeto: async (id) => {
          const original = (await repositorio.obterProjeto(id))?.projeto;
          if (!original) return null;
          const existentes = (await repositorio.listarResumos()).map((p) => p.id);
          const agora = dataHoraIsoLocal();
          const copia: ProjetoGrade = structuredClone(original);
          copia.projeto = {
            ...copia.projeto,
            id: gerarId(`${original.projeto.id}_copia`, existentes),
            nomeEscola: `${original.projeto.nomeEscola} (cópia)`.slice(0, 160),
            criadoEm: agora,
            atualizadoEm: agora,
          };
          await repositorio.salvarProjeto(copia);
          set({ projetos: await repositorio.listarResumos() });
          return copia.projeto.id;
        },

        obterProjetoLocal: async (id) => (await repositorio.obterProjeto(id))?.projeto ?? null,

        excluirProjeto: async (id) => {
          await concluirSalvamento();
          await repositorio.excluirProjeto(id);
          if (get().projetoAtivo?.projeto.id === id) trocarProjeto(SEM_PROJETO);
          set({ projetos: await repositorio.listarResumos() });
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
          const { projetoAtivo } = get();
          if (!projetoAtivo?.cenarios.some((c) => c.id === idCenario)) return;
          set({ idCenarioAtivo: idCenario });
          void repositorio.definirCenarioAtivoId(projetoAtivo.projeto.id, idCenario);
        },

        desfazer: () => andarNoHistorico("undo"),
        refazer: () => andarNoHistorico("redo"),

        salvarAgora: concluirSalvamento,
      }),
      {
        limit: 60,
        partialize: (estado) => ({ projetoAtivo: estado.projetoAtivo }),
        equality: (anterior, atual) => anterior.projetoAtivo === atual.projetoAtivo,
      },
    ),
  );

  /** Troca o projeto aberto sem deixar o anterior ao alcance do Desfazer. */
  function trocarProjeto(estado: Partial<EstadoArmazenamento>): void {
    store.temporal.getState().pause();
    store.setState(estado);
    store.temporal.getState().resume();
    store.temporal.getState().clear();
  }

  /** O estado da tela para um projeto guardado, ou `null` se ele não existe ou não pode ser lido. */
  async function lerProjeto(id: string) {
    const lido = await repositorio.obterProjeto(id);
    if (!lido) return null;
    const backup = await repositorio.obterEstadoBackup(id);
    return {
      ...SEM_PROJETO,
      projetoAtivo: lido.projeto,
      idCenarioAtivo: cenarioValido(lido.projeto, await repositorio.obterCenarioAtivoId(id)),
      salvamento: "salvo" as const,
      ajustesAoAbrir: lido.ajustes,
      edicoesSemBackup: backup?.edicoesDesdeBackup ?? 0,
      ultimoBackupNome: backup?.nomeArquivo ?? null,
    };
  }

  /** Só o que pode ser lido de volta é gravado: a edição que quebraria o projeto é recusada com o motivo. */
  function gravarEdicao(candidato: ProjetoGrade): ResultadoEdicao {
    const conferido = conferirProjeto(carimbarEdicao(candidato));
    if (!conferido.ok) return conferido;
    aplicarEdicao(conferido.projeto);
    return { ok: true, aviso: conferido.avisos.join(" ") || null };
  }

  function aplicarEdicao(projetoAtivo: ProjetoGrade | null): void {
    store.setState(({ idCenarioAtivo, edicoesSemBackup }) => ({
      projetoAtivo,
      idCenarioAtivo: cenarioValido(projetoAtivo, idCenarioAtivo),
      edicoesSemBackup: edicoesSemBackup + 1,
    }));
    agendarSalvamento();
  }

  /** Um passo no histórico também é uma edição: precisa ser salvo e conta para o próximo backup. */
  function andarNoHistorico(passo: "undo" | "redo"): void {
    const { projetoAtivo } = store.getState();
    store.temporal.getState()[passo]();
    const atual = store.getState().projetoAtivo;
    if (atual !== projetoAtivo) aplicarEdicao(atual);
  }

  async function salvarEstadoBackup(): Promise<void> {
    const { projetoAtivo, edicoesSemBackup, ultimoBackupNome } = store.getState();
    if (!projetoAtivo) return;
    await repositorio.salvarEstadoBackup({
      idProjeto: projetoAtivo.projeto.id,
      edicoesDesdeBackup: edicoesSemBackup,
      nomeArquivo: ultimoBackupNome,
    });
  }

  async function gravar(): Promise<void> {
    const { projetoAtivo, idCenarioAtivo } = store.getState();
    if (!projetoAtivo) return;
    const { id } = projetoAtivo.projeto;
    await Promise.all([
      repositorio.salvarProjeto(projetoAtivo),
      repositorio.definirProjetoAtivoId(id),
      repositorio.definirCenarioAtivoId(id, idCenarioAtivo),
      salvarEstadoBackup(),
    ]);
    // Uma edição feita enquanto esta era gravada ainda espera a sua vez.
    store.setState({ projetos: await repositorio.listarResumos(), salvamento: espera ? "salvando" : "salvo" });
  }

  function agendarSalvamento(): void {
    if (espera) clearTimeout(espera);
    store.setState({ salvamento: "salvando", erroPersistencia: null });
    espera = setTimeout(() => void concluirSalvamento(), atrasoMs);
  }

  /** Grava o que estava à espera e o que já ia a caminho, para nada ficar para trás numa troca de projeto. */
  function concluirSalvamento(): Promise<void> {
    if (espera) {
      clearTimeout(espera);
      espera = null;
      salvamentoEmCurso = salvamentoEmCurso
        .then(gravar)
        .catch((erro: unknown) => store.setState({ salvamento: "erro", erroPersistencia: mensagemDeErro(erro) }));
    }
    return salvamentoEmCurso;
  }

  return store;
}

export const useArmazenamentoProjeto = criarArmazenamentoProjeto();

export function useCenarioAtivo(): Cenario | undefined {
  return useArmazenamentoProjeto((s) => s.projetoAtivo?.cenarios.find((c) => c.id === s.idCenarioAtivo));
}

export function usePodeDesfazer(): boolean {
  return useStore(useArmazenamentoProjeto.temporal, (historico) => historico.pastStates.length > 0);
}

export function usePodeRefazer(): boolean {
  return useStore(useArmazenamentoProjeto.temporal, (historico) => historico.futureStates.length > 0);
}
