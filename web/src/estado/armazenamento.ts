// Projeto aberto, com histórico de edições e salvamento automático em IndexedDB.
import { produce } from "immer";
import { useMemo } from "react";
import { create, useStore } from "zustand";
import { temporal } from "zundo";
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { ResultadoOtimizacao } from "../contratos/resultado";
import { apresentarResultado, type Encerramento, type SituacaoProposta } from "../dominio/apresentacaoOtimizacao";
import { guardarCenario, novoCenario } from "../dominio/cenarios";
import { conferirProjeto, podarDisponibilidade } from "../dominio/coerencia";
import { criarRascunho, migrarRascunho, type RascunhoLocal } from "../dominio/rascunho";
import { dataHoraIsoLocal, gerarId } from "../dominio/utilidades";
import { podeUsar, preservarHorarios, type HorariosPreservados } from "../dominio/versoes";
import { esquecerArquivo } from "../servicos/arquivo-grade";
import { repositorioLocal, type NavegacaoLocal, type RepositorioLocal, type ResumoProjetoLocal, type ResumoRascunho } from "../servicos/banco-local";
import { avisar } from "./aviso";

export type EstadoSincronizacao = "ocioso" | "salvando" | "salvo";
export const LIMITE_EDICOES_BACKUP = 5;

/** Uma edição recusada não muda nada; `aviso` conta o que saiu do lugar por causa de uma edição aceita. */
type ResultadoEdicao = { ok: true; aviso: string | null } | { ok: false; motivo: string };
type GravacaoResultado = ResultadoEdicao & { situacao?: SituacaoProposta; idDestino?: string; separada?: boolean };

interface EstadoArmazenamento {
  rascunhos: ResumoRascunho[];
  rascunhoAtivo: RascunhoLocal | null;
  convertendo: boolean;
  navegacao: NavegacaoLocal;
  historico: HorariosPreservados[];
  navegar: (mudanca: Partial<NavegacaoLocal>) => Promise<void>;
  iniciarRascunho: () => Promise<void>;
  abrirRascunho: (id: string) => Promise<void>;
  excluirRascunho: (id: string) => Promise<void>;
  editarRascunho: (edicao: ProjetoGrade | ((dados: ProjetoGrade) => void)) => ResultadoEdicao;
  converterRascunho: () => Promise<void>;
  projetos: ResumoProjetoLocal[];
  projetoAtivo: ProjetoGrade | null;
  /** Sempre um cenário do projeto aberto, mesmo depois de desfazer a criação do que estava em uso. */
  idCenarioAtivo: string | null;
  carregado: boolean;
  salvamento: EstadoSincronizacao;
  /** Por que as últimas alterações só existem na memória, ou `null` quando o navegador as salva. */
  falhaAoSalvar: string | null;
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
  /** Uma versão com horários nunca é sobrescrita. `null` se o projeto já não existe. */
  guardarResultado: (
    idProjeto: string,
    idCenario: string,
    resultado: ResultadoOtimizacao,
    fim?: Encerramento,
  ) => Promise<GravacaoResultado | null>;
  definirCenarioAtivo: (idCenario: string) => void;
  desfazer: () => void;
  refazer: () => void;
  /** Grava já o que esperava o intervalo entre edições e tenta de novo o que não foi salvo. */
  salvarAgora: () => Promise<void>;
}

/** O que vai para o banco do projeto aberto ou do que recebe uma grade sem estar aberto. */
interface Guardado extends Pick<EstadoArmazenamento, "idCenarioAtivo" | "edicoesSemBackup" | "ultimoBackupNome" | "historico"> {
  projetoAtivo: ProjetoGrade;
}

const NAVEGACAO_INICIAL: NavegacaoLocal = { modo: "avancado", tela: "preparacao" };
const SEM_PROJETO = {
  rascunhoAtivo: null,
  convertendo: false,
  navegacao: NAVEGACAO_INICIAL,
  historico: [] as HorariosPreservados[],
  projetoAtivo: null,
  idCenarioAtivo: null,
  salvamento: "ocioso",
  falhaAoSalvar: null,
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

/** A versão escolhida pela escola independe do cenário que está sendo inspecionado na grade. */
export function idParaUso({ navegacao, projetoAtivo, idCenarioAtivo }:
  Pick<EstadoArmazenamento, "navegacao" | "projetoAtivo" | "idCenarioAtivo">) {
  return projetoAtivo?.cenarios.find((c) => c.id === navegacao.idEmUso)?.id ?? idCenarioAtivo;
}

export function cenarioEmUso(estado: EstadoArmazenamento) {
  const id = idParaUso(estado);
  return estado.historico.find((h) => h.cenario.id === id)?.cenario ??
    estado.projetoAtivo?.cenarios.find((c) => c.id === id);
}

/** Projetos anteriores à escolha de versão só têm um cenário aberto. Um rascunho ou
 * uma grade incompleta ainda não reconhecida não recebe a indicação de uso. */
function cenarioAdotado(
  estado: Pick<EstadoArmazenamento, "projetoAtivo" | "historico" | "navegacao">,
  candidato: Cenario | undefined,
): Cenario | undefined {
  if (!estado.projetoAtivo || !candidato?.resultado?.alocacoes.length) return;
  if (estado.historico.some((h) => h.cenario.id === candidato.id)) return candidato;
  if (podeUsar(apresentarResultado(estado.projetoAtivo, candidato), estado.navegacao.parcialAceito)) return candidato;
}

/** A causa mais comum tem nome. Das outras basta a primeira linha: nas seguintes, o banco local a repete. */
function causaDe(erro: unknown): string {
  if (!(erro instanceof Error)) return "falha desconhecida";
  if (/quota/i.test(`${erro.name} ${erro.message}`)) return "falta espaço no aparelho";
  return erro.message.split("\n")[0]!.trim();
}

export function criarArmazenamentoProjeto(
  repositorio: RepositorioLocal = repositorioLocal,
  atrasoMs = 180,
) {
  let espera: ReturnType<typeof setTimeout> | null = null;
  let fila: Promise<unknown> = Promise.resolve();
  let revisaoSalva: number | null = null;

  const store = create<EstadoArmazenamento>()(
    temporal(
      (set, get) => ({
        ...SEM_PROJETO,
        projetos: [],
        rascunhos: [],
        carregado: false,

        dispensarAjustes: () => {
          set({ ajustesAoAbrir: [] });
          agendarSalvamento();
        },

        marcarBackupRealizado: async (nomeArquivo) => {
          set({ edicoesSemBackup: 0, ultimoBackupNome: nomeArquivo });
          const { projetoAtivo } = get();
          // O arquivo já está salvo: deixar de anotar isso não é uma falha do backup.
          if (projetoAtivo) await anotarBackup({ ...get(), projetoAtivo }).catch(() => undefined);
        },

        carregarInicial: async () => {
          try {
            await naFila(async () => {
              const projetos = await repositorio.listarResumos();
              const rascunhos = await repositorio.listarRascunhos();
              const ultimo = await repositorio.obterProjetoAtivoId();
              const id = projetos.find((p) => p.id === ultimo)?.id ?? projetos[0]?.id;
              const aberto = ultimo && rascunhos.some((r) => r.id === ultimo)
                ? await lerRascunho(ultimo) : id ? await lerProjeto(id) : null;
              // Uma segunda carga não fecha o que já está aberto.
              if (!get().projetoAtivo && !get().rascunhoAtivo) trocarProjeto({ projetos, rascunhos, ...(aberto ?? SEM_PROJETO) });
            });
          } catch (erro) {
            const texto = `O navegador não abriu os projetos salvos neste aparelho (${causaDe(erro)}).`;
            avisar({ tipo: "erro", texto });
          }
          set({ carregado: true });
        },

        navegar: (mudanca) => {
          const { projetoAtivo, rascunhoAtivo, navegacao: anterior } = get();
          const id = projetoAtivo?.projeto.id ?? rascunhoAtivo?.id;
          if (!id) return Promise.resolve();
          const navegacao = { ...anterior, ...mudanca };
          set({ navegacao });
          return naFila(() => repositorio.salvarNavegacao(id, navegacao)).catch(() => {
            avisar({ tipo: "atencao", texto: "O navegador não guardou a última tela aberta." });
          });
        },

        iniciarRascunho: () => naFila(async () => {
          await gravarPendente();
          exigirBackup();
          const id = `projeto_${Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join("_")}`;
          const rascunho = criarRascunho(id);
          await repositorio.salvarRascunho(rascunho, null);
          trocarProjeto({ ...await lerRascunho(id), rascunhos: await repositorio.listarRascunhos() });
        }),

        abrirRascunho: (id) => naFila(async () => {
          await gravarPendente();
          if (get().rascunhoAtivo?.id === id && get().falhaAoSalvar) return;
          exigirBackup();
          const aberto = await lerRascunho(id);
          trocarProjeto({ ...aberto, navegacao: { ...aberto.navegacao, tela: "preparacao" } });
          await repositorio.definirProjetoAtivoId(id);
          await repositorio.salvarNavegacao(id, get().navegacao);
        }),

        excluirRascunho: (id) => naFila(async () => {
          await repositorio.excluirRascunho(id);
          if (get().rascunhoAtivo?.id === id) {
            if (espera) clearTimeout(espera);
            espera = null;
            trocarProjeto(SEM_PROJETO);
          }
          set({ rascunhos: await repositorio.listarRascunhos() });
        }),

        editarRascunho: (edicao) => {
          const atual = get().rascunhoAtivo;
          if (!atual || get().convertendo) return { ok: false, motivo: "Aguarde a abertura do projeto." };
          const dados = typeof edicao === "function" ? produce(atual.dados, (r) => { edicao(r); }) : edicao;
          try {
            const candidato = dados.calendario === atual.dados.calendario ? dados : podarDisponibilidade(dados).projeto;
            const rascunhoAtivo = migrarRascunho({ ...atual, revisao: atual.revisao + 1, dados: carimbarEdicao(candidato) });
            set({ rascunhoAtivo });
            agendarSalvamento();
            void naFila(gravarPendente);
            return { ok: true, aviso: null };
          } catch {
            return { ok: false, motivo: "Revise os valores e o tamanho dos cadastros. Os dados anteriores foram mantidos." };
          }
        },

        converterRascunho: () => naFila(async () => {
          const atual = get().rascunhoAtivo;
          if (!atual) return;
          set({ convertendo: true });
          try {
            await gravarPendente();
            exigirBackup();
            await repositorio.converterRascunho(atual.id, atual.revisao);
            const aberto = await lerProjeto(atual.id);
            if (!aberto) throw new Error("Reabra o projeto na lista de projetos salvos.");
            trocarProjeto({ ...aberto, rascunhos: await repositorio.listarRascunhos(), projetos: await repositorio.listarResumos() });
          } finally {
            set({ convertendo: false });
          }
        }),

        criarProjeto: (entrada) =>
          naFila(async () => {
            await gravarPendente();
            exigirBackup();
            const existentes = [...await repositorio.listarResumos(), ...await repositorio.listarRascunhos()].map((p) => p.id);
            const projeto = carimbarEdicao(structuredClone(entrada));
            projeto.projeto.id = gerarId(entrada.projeto.id || "projeto", existentes);
            trocarProjeto({ ...SEM_PROJETO, projetoAtivo: projeto, idCenarioAtivo: cenarioValido(projeto, null) });
            await gravar();
            return projeto.projeto.id;
          }),

        abrirProjeto: (id) =>
          naFila(async () => {
            await gravarPendente();
            if (soNaMemoria(id)) return true;
            exigirBackup();
            const aberto = await lerProjeto(id);
            if (!aberto) return false;
            trocarProjeto(aberto);
            // Qual foi o último a ser aberto é só uma comodidade: sem essa anotação, ele abre do mesmo jeito.
            await repositorio.definirProjetoAtivoId(id).catch(() => undefined);
            return true;
          }),

        duplicarProjeto: async (id) => {
          const original = await get().obterProjetoLocal(id);
          if (!original) return null;
          const existentes = [...await repositorio.listarResumos(), ...await repositorio.listarRascunhos()].map((p) => p.id);
          const agora = dataHoraIsoLocal();
          const copia: ProjetoGrade = structuredClone(original);
          copia.projeto = {
            ...copia.projeto,
            id: gerarId(`${original.projeto.id}_copia`, existentes),
            nomeEscola: `${original.projeto.nomeEscola} (cópia)`.slice(0, 160),
            criadoEm: agora,
            atualizadoEm: agora,
          };
          await repositorio.salvarProjeto(copia).catch((erro) => {
            throw new Error(`O navegador não salvou a cópia (${causaDe(erro)}).`);
          });
          set({ projetos: await repositorio.listarResumos() });
          return copia.projeto.id;
        },

        obterProjetoLocal: (id) =>
          naFila(async () => {
            await gravarPendente();
            return soNaMemoria(id) ? get().projetoAtivo : ((await repositorio.obterProjeto(id))?.projeto ?? null);
          }),

        excluirProjeto: (id) =>
          naFila(async () => {
            await repositorio.excluirProjeto(id);
            esquecerArquivo(id);
            if (get().projetoAtivo?.projeto.id === id) trocarProjeto(SEM_PROJETO);
            set({ projetos: await repositorio.listarResumos() });
            // O espaço que ele ocupava pode ser o que faltava para salvar o projeto aberto.
            await gravarPendente();
          }),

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

        guardarResultado: (idProjeto, idCenario, resultado, fim = "proposta") =>
          naFila(async (): Promise<GravacaoResultado | null> => {
            const aberto = get().projetoAtivo?.projeto.id === idProjeto;
            const dono = aberto ? get() : await lerProjeto(idProjeto);
            const projeto = dono?.projetoAtivo;
            if (!projeto) return null;
            const cenario = projeto.cenarios.find(({ id }) => id === idCenario);
            if (!cenario) return { ok: false, motivo: "O cenário da otimização não existe mais neste projeto." };
            const preservar = !!cenario.resultado?.alocacoes.length || dono.historico.some((h) => h.cenario.id === idCenario);
            if (preservar && projeto.cenarios.length >= 50) {
              return { ok: false, motivo: "Já há 50 versões. Libere espaço no Modo avançado e tente de novo." };
            }
            const destino = preservar ? novoCenario(projeto.cenarios, `Versão ${projeto.cenarios.length + 1}`, cenario) : cenario;
            const comGrade = guardarCenario(projeto, { ...destino, resultado });
            const conferido = conferirProjeto(carimbarEdicao(comGrade));
            if (!conferido.ok) return conferido;
            const guardado = conferido.projeto.cenarios.find((c) => c.id === destino.id)!;
            const { situacao } = apresentarResultado(conferido.projeto, guardado, fim);
            const separada = destino.id !== idParaUso(dono);
            const navegacao: NavegacaoLocal = {
              ...dono.navegacao,
              idEmUso: !separada && situacao === "completa" ? destino.id : separada ? idParaUso(dono) ?? undefined : dono.navegacao.idEmUso,
              idProposta: separada ? destino.id : undefined,
              ultimaGeracao: { id: destino.id, resolvidoEm: resultado.resolvidoEm, fim },
            };
            const retorno = { ok: true as const, situacao, idDestino: destino.id, separada };
            if (aberto) {
              aplicarEdicao(conferido.projeto);
              set({ navegacao });
              await gravarPendente();
            } else {
              await escrever({
                ...dono,
                projetoAtivo: conferido.projeto,
                edicoesSemBackup: dono.edicoesSemBackup + 1,
              });
            }
            await repositorio.salvarNavegacao(idProjeto, navegacao);
            return { ...retorno, aviso: [...dono.ajustesAoAbrir, ...conferido.avisos].join(" ") || null };
          }).catch((erro) => ({ ok: false, motivo: `O navegador não salvou a grade (${causaDe(erro)}).` })),

        definirCenarioAtivo: (idCenario) => {
          const { projetoAtivo, navegar, navegacao } = get();
          if (!projetoAtivo?.cenarios.some((c) => c.id === idCenario)) return;
          if (!projetoAtivo.cenarios.some((c) => c.id === navegacao.idEmUso)) {
            const anterior = cenarioAdotado(get(), cenarioEmUso(get()));
            if (anterior) void navegar({ idEmUso: anterior.id });
          }
          set({ idCenarioAtivo: idCenario });
          void repositorio.definirCenarioAtivoId(projetoAtivo.projeto.id, idCenario);
        },

        desfazer: () => andarNoHistorico("undo"),
        refazer: () => andarNoHistorico("redo"),

        salvarAgora: () => naFila(gravarPendente),
      }),
      {
        limit: 60,
        partialize: (estado) => ({ projetoAtivo: estado.projetoAtivo, historico: estado.historico }),
        equality: (anterior, atual) => anterior.projetoAtivo === atual.projetoAtivo,
      },
    ),
  );

  /** Troca o projeto aberto sem deixar o anterior ao alcance do Desfazer. */
  function trocarProjeto(estado: Partial<EstadoArmazenamento>): void {
    revisaoSalva = estado.rascunhoAtivo?.revisao ?? null;
    store.temporal.getState().pause();
    store.setState(estado);
    store.temporal.getState().resume();
    store.temporal.getState().clear();
  }

  async function lerRascunho(id: string) {
    const rascunhoAtivo = await repositorio.obterRascunho(id);
    if (!rascunhoAtivo) throw new Error("Esta preparação mudou em outra aba. Atualize a lista.");
    const navegacao: NavegacaoLocal = await repositorio.obterNavegacao(id) ?? { modo: "guiado", tela: "preparacao", origem: "branco" };
    return { ...SEM_PROJETO, rascunhoAtivo, navegacao, salvamento: "salvo" as const };
  }

  /** O estado da tela para um projeto guardado, ou `null` se ele não existe ou não pode ser lido. */
  async function lerProjeto(id: string) {
    const lido = await repositorio.obterProjeto(id);
    if (!lido) return null;
    const backup = await repositorio.obterEstadoBackup(id);
    return {
      ...SEM_PROJETO,
      projetoAtivo: lido.projeto,
      historico: lido.historico ?? [],
      navegacao: await repositorio.obterNavegacao(id) ?? NAVEGACAO_INICIAL,
      idCenarioAtivo: cenarioValido(lido.projeto, await repositorio.obterCenarioAtivoId(id)),
      salvamento: "salvo" as const,
      ajustesAoAbrir: lido.ajustes,
      edicoesSemBackup: backup?.edicoesDesdeBackup ?? 0,
      ultimoBackupNome: backup?.nomeArquivo ?? null,
    };
  }

  /** Só o que pode ser lido de volta é gravado: a edição que quebraria o projeto é recusada com o motivo. */
  function gravarEdicao(candidato: ProjetoGrade): ResultadoEdicao {
    const estado = store.getState();
    if (!estado.projetoAtivo) return { ok: false, motivo: "Abra um projeto antes de editar." };
    const conferido = conferirProjeto(carimbarEdicao(candidato));
    if (!conferido.ok) return conferido;
    const historico = preservarHorarios(estado.projetoAtivo, conferido.projeto, estado.historico,
      idParaUso(estado), estado.navegacao.parcialAceito);
    aplicarEdicao(conferido.projeto, historico);
    return { ok: true, aviso: conferido.avisos.join(" ") || null };
  }

  function aplicarEdicao(projetoAtivo: ProjetoGrade | null, historico = store.getState().historico): void {
    store.setState(({ idCenarioAtivo, edicoesSemBackup }) => ({
      projetoAtivo,
      historico,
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

  async function anotarBackup({ projetoAtivo, edicoesSemBackup, ultimoBackupNome }: Guardado): Promise<void> {
    await repositorio.salvarEstadoBackup({
      idProjeto: projetoAtivo.projeto.id,
      edicoesDesdeBackup: edicoesSemBackup,
      nomeArquivo: ultimoBackupNome,
    });
  }

  /** Leva ao banco o projeto e o que se anota dele. */
  async function escrever(guardado: Guardado): Promise<void> {
    const { projetoAtivo, idCenarioAtivo } = guardado;
    await Promise.all([
      repositorio.salvarProjeto(projetoAtivo, guardado.historico),
      repositorio.definirCenarioAtivoId(projetoAtivo.projeto.id, idCenarioAtivo),
      anotarBackup(guardado),
    ]);
    store.setState({ projetos: await repositorio.listarResumos() });
  }

  /** Uma operação no banco por vez: a troca de projeto não atropela a gravação do que está aberto, e vice-versa. */
  function naFila<T>(operacao: () => Promise<T>): Promise<T> {
    const vez = fila.then(operacao);
    fila = vez.catch(() => undefined);
    return vez;
  }

  async function gravar(): Promise<void> {
    const estado = store.getState();
    const { projetoAtivo, rascunhoAtivo } = estado;
    try {
      if (rascunhoAtivo) {
        await repositorio.salvarRascunho(rascunhoAtivo, revisaoSalva);
        revisaoSalva = rascunhoAtivo.revisao;
        store.setState({ rascunhos: await repositorio.listarRascunhos() });
      } else if (projetoAtivo) {
        await escrever({ ...estado, projetoAtivo });
        await repositorio.definirProjetoAtivoId(projetoAtivo.projeto.id);
      } else return;
      // Uma edição feita enquanto esta era gravada ainda espera a sua vez.
      store.setState({ salvamento: espera ? "salvando" : "salvo", falhaAoSalvar: null });
    } catch (erro) {
      store.setState({ salvamento: "ocioso", falhaAoSalvar: causaDe(erro) });
    }
  }

  function agendarSalvamento(): void {
    if (espera) clearTimeout(espera);
    store.setState({ salvamento: "salvando" });
    espera = setTimeout(() => void naFila(gravarPendente), atrasoMs);
  }

  /** O que espera o intervalo entre edições ou não foi salvo na última tentativa. */
  async function gravarPendente(): Promise<void> {
    if (!espera && !store.getState().falhaAoSalvar) return;
    if (espera) clearTimeout(espera);
    espera = null;
    await gravar();
  }

  /** Com a gravação falhando, o que está no banco é mais antigo que o projeto aberto. */
  function soNaMemoria(id: string): boolean {
    const { projetoAtivo, falhaAoSalvar } = store.getState();
    return falhaAoSalvar !== null && projetoAtivo?.projeto.id === id;
  }

  /** O que só existe na memória se perderia na troca de projeto. */
  function exigirBackup(): void {
    const { projetoAtivo, falhaAoSalvar, edicoesSemBackup, ultimoBackupNome } = store.getState();
    if (store.getState().rascunhoAtivo && falhaAoSalvar) throw new Error(`Não foi possível salvar esta preparação (${falhaAoSalvar}).`);
    if (!projetoAtivo || !falhaAoSalvar || (edicoesSemBackup === 0 && ultimoBackupNome)) return;
    throw new Error(`Salve antes o backup de ${projetoAtivo.projeto.nomeEscola}, que só está na memória desta página.`);
  }

  return store;
}

export const useArmazenamentoProjeto = criarArmazenamentoProjeto();

export function useCenarioAtivo(): Cenario | undefined {
  return useArmazenamentoProjeto((s) => s.projetoAtivo?.cenarios.find((c) => c.id === s.idCenarioAtivo));
}

/** A conferência de uma grade grande não precisa rodar a cada ajuste de impressão. */
export function useVersaoEmUso() {
  const emUso = useArmazenamentoProjeto(cenarioEmUso);
  const projetoAtivo = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const historico = useArmazenamentoProjeto((s) => s.historico);
  const navegacao = useArmazenamentoProjeto((s) => s.navegacao);
  const adotado = useMemo(
    () => cenarioAdotado({ projetoAtivo, historico, navegacao }, emUso),
    [projetoAtivo, historico, navegacao, emUso],
  );
  return { emUso, adotado, historico };
}

export function usePodeDesfazer(): boolean {
  return useStore(useArmazenamentoProjeto.temporal, (historico) => historico.pastStates.length > 0);
}

export function usePodeRefazer(): boolean {
  return useStore(useArmazenamentoProjeto.temporal, (historico) => historico.futureStates.length > 0);
}
