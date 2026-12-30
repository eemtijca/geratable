// Coordenador global da otimização em andamento: SSE, snapshot mobile, parada graciosa e aplicação do resultado.
import { create } from "zustand";
import { guardarCenario } from "../dominio/cenarios";
import {
  ErroOtimizacao,
  acompanharOtimizacao,
  criarOtimizacao,
  criarReferenciaOtimizacao,
  eventoEhTerminal,
  lerReferenciaOtimizacao,
  limparReferenciaOtimizacao,
  pararOtimizacao,
  salvarReferenciaOtimizacao,
  verificarRetomada,
  type ProgressoOtimizacao,
  type ReferenciaOtimizacaoAtiva,
  type ResultadoRetomada,
} from "../servicos/cliente-otimizacao";
import { useArmazenamentoProjeto } from "./armazenamento";
import { useInterfaceGrade } from "./interface-grade";

export type EstadoExecucaoOtimizacao =
  | "ocioso"
  | "criando"
  | "enfileirada"
  | "executando"
  | "cancelando"
  | "concluida"
  | "cancelada"
  | "erro";

export function otimizacaoEmAndamento(estado: EstadoExecucaoOtimizacao): boolean {
  return ["criando", "enfileirada", "executando", "cancelando"].includes(estado);
}

export interface PontoConvergencia {
  tempoMs: number;
  numeroSolucao: number;
  objetivo: number;
  melhorLimite: number;
  folgaRelativa: number;
  estagioPerturbacao?: number;
}

export interface ErroApresentado {
  tipo: string;
  mensagem: string;
  problemas: string[];
  retryAfterSegundos?: number;
  codigo?: string;
}

export interface AcompanhamentoAtivo {
  idOtimizacao: string;
  idProjeto: string;
  idCenario: string;
  nomeCenario: string;
  iniciadoEm: number;
}

interface EstadoOtimizacao {
  estado: EstadoExecucaoOtimizacao;
  acompanhamento: AcompanhamentoAtivo | null;
  situacaoApi: string | null;
  posicaoFila: number | null;
  tempoEstimadoEsperaSegundos: number | null;
  eventos: ProgressoOtimizacao[];
  pontos: PontoConvergencia[];
  conexao: "conectado" | "reconectando" | "offline" | null;
  erro: ErroApresentado | null;
  terminal: string | null;
  iniciar: () => Promise<void>;
  parar: () => Promise<void>;
  retomarSeNecessario: (forcar?: boolean) => Promise<void>;
  registrarEvento: (evento: ProgressoOtimizacao) => void;
  definirConexao: (conexao: EstadoOtimizacao["conexao"]) => void;
  limparPainel: () => void;
}

interface StreamAtivo {
  idOtimizacao: string;
  controller: AbortController;
}
let streamAtivo: StreamAtivo | null = null;
let retomando = false;

function obterStorage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function apresentarErro(erro: unknown): ErroApresentado {
  if (erro instanceof ErroOtimizacao) {
    return {
      tipo: erro.tipo,
      mensagem: erro.message,
      problemas: erro.problemas,
      ...(erro.retryAfterSegundos !== undefined ? { retryAfterSegundos: erro.retryAfterSegundos } : {}),
      ...(erro.codigo ? { codigo: erro.codigo } : {}),
    };
  }
  return {
    tipo: "desconhecido",
    mensagem: erro instanceof Error ? erro.message : "Falha inesperada ao acompanhar a otimização.",
    problemas: [],
  };
}

/** O painel aberto já mostra a falha; o aviso na página é para quem o fechou. */
function avisarFalha(mensagem: string): void {
  const interfaceGrade = useInterfaceGrade.getState();
  if (!interfaceGrade.painelOtimizadorAberto) interfaceGrade.notificar({ tipo: "erro", texto: mensagem });
}

function fecharStreamAtivo(): void {
  if (streamAtivo) {
    streamAtivo.controller.abort();
    streamAtivo = null;
  }
}

function criarPonto(evento: ProgressoOtimizacao): PontoConvergencia | null {
  if (
    typeof evento.tempoMs !== "number" ||
    typeof evento.numeroSolucao !== "number" ||
    typeof evento.objetivo !== "number" ||
    typeof evento.melhorLimite !== "number" ||
    typeof evento.folgaRelativa !== "number"
  ) {
    return null;
  }
  return {
    tempoMs: evento.tempoMs,
    numeroSolucao: evento.numeroSolucao,
    objetivo: evento.objetivo,
    melhorLimite: evento.melhorLimite,
    folgaRelativa: evento.folgaRelativa,
    ...(typeof evento.estagioPerturbacao === "number"
      ? { estagioPerturbacao: evento.estagioPerturbacao }
      : {}),
  };
}

function estadoPorEvento(evento: ProgressoOtimizacao): EstadoExecucaoOtimizacao {
  switch (evento.evento) {
    case "na_fila":
    case "posicao_fila":
      return "enfileirada";
    case "executando":
    case "progresso":
      return "executando";
    case "concluido":
      return "concluida";
    case "cancelado":
      return "cancelada";
    case "tempo_esgotado":
    case "erro":
      return "erro";
    default:
      return "executando";
  }
}

function aplicarResultadoSePossivel(
  referencia: ReferenciaOtimizacaoAtiva,
  evento: ProgressoOtimizacao,
): { aplicado: boolean; mensagem: string } {
  if (!evento.resultado) return { aplicado: false, mensagem: "" };
  const resultado = evento.resultado;
  const aplicar =
    evento.evento === "concluido" ||
    resultado.status === "inviavel" ||
    resultado.alocacoes.length > 0;
  if (!aplicar) return { aplicado: false, mensagem: "" };
  const armazenamento = useArmazenamentoProjeto.getState();
  const ativo = armazenamento.projetoAtivo;
  if (!ativo || ativo.projeto.id !== referencia.idProjeto) {
    return {
      aplicado: false,
      mensagem: "O resultado chegou, mas o projeto de origem não está ativo neste dispositivo.",
    };
  }
  const cenario = ativo.cenarios.find(({ id }) => id === referencia.idCenario);
  if (!cenario) return { aplicado: false, mensagem: "O cenário da otimização não existe mais neste projeto." };
  const gravado = armazenamento.substituirProjeto(guardarCenario(ativo, { ...cenario, resultado }));
  if (!gravado.ok) return { aplicado: false, mensagem: gravado.motivo };
  armazenamento.definirCenarioAtivo(referencia.idCenario);
  return {
    aplicado: true,
    mensagem:
      resultado.status === "cancelado"
        ? "Otimização parada. A melhor grade encontrada foi aplicada."
        : "Otimização concluída e aplicada.",
  };
}

function finalizarComEvento(
  referencia: ReferenciaOtimizacaoAtiva,
  evento: ProgressoOtimizacao,
): void {
  fecharStreamAtivo();
  registrarTerminal(referencia, evento);
}

function registrarTerminal(
  referencia: ReferenciaOtimizacaoAtiva,
  evento: ProgressoOtimizacao,
): void {
  limparReferenciaOtimizacao(obterStorage());
  const interfaceGrade = useInterfaceGrade.getState();
  const aplicacao = aplicarResultadoSePossivel(referencia, evento);
  const estadoFinal = estadoPorEvento(evento);
  const erroTerminal =
    evento.evento === "erro" || evento.evento === "tempo_esgotado"
      ? {
          tipo: "servidor",
          mensagem:
            evento.evento === "tempo_esgotado"
              ? "O tempo limite foi esgotado antes de uma solução completa."
              : "O servidor falhou durante a otimização. Tente novamente.",
          problemas: [],
          ...(evento.codigoErro ? { codigo: evento.codigoErro } : {}),
        }
      : null;
  useOtimizacao.setState({
    estado: estadoFinal,
    terminal: evento.evento,
    situacaoApi: evento.situacao ?? evento.evento,
    conexao: "conectado",
    erro: erroTerminal,
  });
  if (evento.evento === "concluido" || evento.evento === "cancelado" || evento.evento === "tempo_esgotado") {
    if (aplicacao.aplicado && evento.resultado?.status === "inviavel") {
      // A própria tela da grade passa a mostrar as regras em conflito.
      useInterfaceGrade.setState({ painelOtimizadorAberto: false });
    } else if (aplicacao.aplicado) {
      interfaceGrade.notificar({ tipo: "sucesso", texto: aplicacao.mensagem });
    } else if (aplicacao.mensagem) {
      interfaceGrade.notificar({ tipo: "erro", texto: aplicacao.mensagem });
    } else if (evento.evento === "cancelado") {
      interfaceGrade.notificar({ tipo: "info", texto: "Otimização cancelada sem novo resultado." });
    }
  } else if (erroTerminal) {
    avisarFalha(erroTerminal.mensagem);
  }
}

async function iniciarStream(referencia: ReferenciaOtimizacaoAtiva): Promise<void> {
  fecharStreamAtivo();
  const controller = new AbortController();
  streamAtivo = { idOtimizacao: referencia.idOtimizacao, controller };
  let referenciaAtual = { ...referencia };
  let terminalRecebido: ProgressoOtimizacao | null = null;
  const retorno = await acompanharOtimizacao({
    referencia: {
      idOtimizacao: referencia.idOtimizacao,
      tokenAcesso: referencia.tokenAcesso,
      ...(referencia.ultimoEventoId ? { ultimoEventoId: referencia.ultimoEventoId } : {}),
    },
    signal: controller.signal,
    aoEvento: (evento) => {
      useOtimizacao.getState().registrarEvento(evento);
      if (eventoEhTerminal(evento.evento)) terminalRecebido = evento;
    },
    aoAtualizarUltimoEvento: (ultimoEventoId) => {
      referenciaAtual = { ...referenciaAtual, ultimoEventoId };
      salvarReferenciaOtimizacao(obterStorage(), referenciaAtual);
    },
    aoMudarConexao: (conexao) => useOtimizacao.getState().definirConexao(conexao),
  });
  if (streamAtivo?.controller === controller) {
    streamAtivo = null;
  }
  if (controller.signal.aborted) return;
  const terminal = terminalRecebido ?? retorno.eventoTerminal;
  if (terminal) {
    finalizarComEvento(referenciaAtual, terminal);
    return;
  }
  if (retorno.erro) {
    limparReferenciaOtimizacao(obterStorage());
    useOtimizacao.setState({
      estado: retorno.erro.tipo === "cancelado" ? "cancelada" : "erro",
      erro: retorno.erro.tipo === "cancelado" ? null : apresentarErro(retorno.erro),
      terminal: retorno.erro.tipo === "cancelado" ? "cancelado" : "erro",
    });
  }
}

function estadoSnapshotParaPainel(snapshot: Awaited<ReturnType<typeof verificarRetomada>>): void {
  if (snapshot.estado !== "ativo") return;
  const snap = snapshot.snapshot;
  const progresso = snap.ultimoProgresso;
  const ponto = progresso ? criarPonto(progresso) : null;
  useOtimizacao.setState((estado) => ({
    estado: snap.situacao === "na_fila" ? "enfileirada" : "executando",
    situacaoApi: snap.situacao,
    posicaoFila: snap.posicaoFila ?? estado.posicaoFila,
    tempoEstimadoEsperaSegundos:
      snap.tempoEstimadoEsperaSegundos ?? estado.tempoEstimadoEsperaSegundos,
    pontos: ponto ? [...estado.pontos, ponto].slice(-400) : estado.pontos,
    eventos: progresso ? [...estado.eventos, progresso].slice(-80) : estado.eventos,
  }));
}

export const useOtimizacao = create<EstadoOtimizacao>((set, get) => ({
  estado: "ocioso",
  acompanhamento: null,
  situacaoApi: null,
  posicaoFila: null,
  tempoEstimadoEsperaSegundos: null,
  eventos: [],
  pontos: [],
  conexao: null,
  erro: null,
  terminal: null,

  iniciar: async () => {
    const estadoAtual = get();
    if (otimizacaoEmAndamento(estadoAtual.estado)) {
      useInterfaceGrade.setState({ painelOtimizadorAberto: true });
      return;
    }
    const armazenamento = useArmazenamentoProjeto.getState();
    const projeto = armazenamento.projetoAtivo;
    const idCenario = armazenamento.idCenarioAtivo;
    if (!projeto || !idCenario) {
      useInterfaceGrade.getState().notificar({
        tipo: "erro",
        texto: "Abra um projeto e selecione um cenário antes de otimizar.",
      });
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const erroOffline = {
        tipo: "offline",
        mensagem:
          "A otimização automática precisa de conexão com o servidor. Sem internet, você pode continuar editando manualmente, desfazendo alterações e exportando PDF, Excel e backup localmente.",
        problemas: [],
      };
      set({
        estado: "erro",
        erro: erroOffline,
        terminal: "offline",
        conexao: "offline",
      });
      useInterfaceGrade.setState({ painelOtimizadorAberto: true });
      return;
    }
    const cenario = projeto.cenarios.find((c) => c.id === idCenario);
    set({
      estado: "criando",
      acompanhamento: {
        idOtimizacao: "",
        idProjeto: projeto.projeto.id,
        idCenario,
        nomeCenario: cenario?.nome ?? idCenario,
        iniciadoEm: Date.now(),
      },
      situacaoApi: "criando",
      posicaoFila: null,
      tempoEstimadoEsperaSegundos: null,
      eventos: [],
      pontos: [],
      conexao: null,
      erro: null,
      terminal: null,
    });
    useInterfaceGrade.setState({ painelOtimizadorAberto: true });
    try {
      const controller = new AbortController();
      const resposta = await criarOtimizacao(
        { projeto, idCenario },
        { signal: controller.signal },
      );
      const referencia = criarReferenciaOtimizacao(
        resposta.criacao,
        projeto.projeto.id,
        idCenario,
      );
      salvarReferenciaOtimizacao(obterStorage(), referencia);
      set({
        estado: resposta.criacao.situacao === "na_fila" ? "enfileirada" : "executando",
        acompanhamento: {
          idOtimizacao: referencia.idOtimizacao,
          idProjeto: projeto.projeto.id,
          idCenario,
          nomeCenario: cenario?.nome ?? idCenario,
          iniciadoEm: Date.now(),
        },
        situacaoApi: resposta.criacao.situacao,
        posicaoFila: resposta.criacao.posicaoFila ?? null,
        tempoEstimadoEsperaSegundos: resposta.criacao.tempoEstimadoEsperaSegundos ?? null,
      });
      void iniciarStream(referencia);
    } catch (erro) {
      const apresentado = apresentarErro(erro);
      // A otimização não chegou a começar, então não há o que reabrir depois como “Última otimização”.
      set({ estado: "erro", erro: apresentado, terminal: "erro", acompanhamento: null });
      if (apresentado.tipo !== "rede" && apresentado.tipo !== "limite") {
        useInterfaceGrade.setState({ painelOtimizadorAberto: true });
      }
      avisarFalha(apresentado.mensagem);
    }
  },

  parar: async () => {
    const storage = obterStorage();
    const referencia = lerReferenciaOtimizacao(storage);
    if (!referencia) {
      useInterfaceGrade.getState().notificar({
        tipo: "info",
        texto: "Não há otimização ativa para interromper.",
      });
      return;
    }
    set({ estado: "cancelando" });
    try {
      await pararOtimizacao(referencia);
    } catch (erro) {
      const apresentado = apresentarErro(erro);
      set({ estado: "erro", erro: apresentado, terminal: "erro" });
      if (apresentado.tipo === "sessao") {
        limparReferenciaOtimizacao(storage);
        fecharStreamAtivo();
      }
      avisarFalha(apresentado.mensagem);
    }
  },

  retomarSeNecessario: async (forcar = false) => {
    if (retomando) return;
    const storage = obterStorage();
    const referencia = lerReferenciaOtimizacao(storage);
    if (!referencia) return;
    if (!forcar && streamAtivo?.idOtimizacao === referencia.idOtimizacao && !streamAtivo.controller.signal.aborted) {
      return;
    }
    retomando = true;
    try {
      if (streamAtivo?.idOtimizacao === referencia.idOtimizacao) {
        fecharStreamAtivo();
      }
      const retomada: ResultadoRetomada = await verificarRetomada(referencia);
      if (retomada.estado === "terminal") {
        useOtimizacao.getState().registrarEvento(retomada.evento);
        finalizarComEvento(referencia, retomada.evento);
        return;
      }
      const armazenamento = useArmazenamentoProjeto.getState();
      const cenario = armazenamento.projetoAtivo?.cenarios.find((c) => c.id === referencia.idCenario);
      set({
        estado: retomada.snapshot.situacao === "na_fila" ? "enfileirada" : "executando",
        acompanhamento:
          armazenamento.projetoAtivo?.projeto.id === referencia.idProjeto
            ? {
                idOtimizacao: referencia.idOtimizacao,
                idProjeto: referencia.idProjeto,
                idCenario: referencia.idCenario,
                nomeCenario: cenario?.nome ?? referencia.idCenario,
                iniciadoEm: referencia.criadoEm,
              }
            : get().acompanhamento,
        situacaoApi: retomada.snapshot.situacao,
        posicaoFila: retomada.snapshot.posicaoFila ?? null,
        tempoEstimadoEsperaSegundos: retomada.snapshot.tempoEstimadoEsperaSegundos ?? null,
        conexao: "reconectando",
        erro: null,
        terminal: null,
      });
      estadoSnapshotParaPainel(retomada);
      salvarReferenciaOtimizacao(storage, referencia);
      void iniciarStream(referencia);
    } catch (erro) {
      const apresentado = apresentarErro(erro);
      if (apresentado.tipo === "sessao") {
        limparReferenciaOtimizacao(storage);
        set({ estado: "erro", erro: apresentado, terminal: "erro" });
      } else if (apresentado.tipo === "rede") {
        set({ conexao: "offline", erro: apresentado });
      } else {
        set({ estado: "erro", erro: apresentado, terminal: "erro" });
      }
    } finally {
      retomando = false;
    }
  },

  registrarEvento: (evento) => {
    set((estado) => {
      const novosEventos = [...estado.eventos, evento].slice(-80);
      const ponto = criarPonto(evento);
      const novosPontos = ponto ? [...estado.pontos, ponto].slice(-400) : estado.pontos;
      const proximoEstado =
        estado.estado === "cancelando" && !eventoEhTerminal(evento.evento)
          ? "cancelando"
          : estadoPorEvento(evento);
      return {
        estado: proximoEstado,
        eventos: novosEventos,
        pontos: novosPontos,
        situacaoApi: evento.situacao ?? estado.situacaoApi,
        posicaoFila: typeof evento.posicaoFila === "number" ? evento.posicaoFila : estado.posicaoFila,
        tempoEstimadoEsperaSegundos:
          typeof evento.tempoEstimadoEsperaSegundos === "number"
            ? evento.tempoEstimadoEsperaSegundos
            : estado.tempoEstimadoEsperaSegundos,
      };
    });
  },

  definirConexao: (conexao) => set({ conexao }),

  limparPainel: () =>
    set({
      estado: "ocioso",
      acompanhamento: null,
      situacaoApi: null,
      posicaoFila: null,
      tempoEstimadoEsperaSegundos: null,
      eventos: [],
      pontos: [],
      conexao: null,
      erro: null,
      terminal: null,
    }),
}));
