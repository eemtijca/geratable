// A otimização: pedido, acompanhamento e aplicação da grade que o servidor devolve.
import { create } from "zustand";
import { guardarCenario } from "../dominio/cenarios";
import {
  ErroOtimizacao,
  VALIDADE_MS,
  abrirEventos,
  consultarOtimizacao,
  criarOtimizacao,
  esquecerReferencia,
  guardarReferencia,
  lerReferencia,
  pedirParada,
  type EventoOtimizacao,
  type ReferenciaOtimizacao,
} from "../servicos/cliente-otimizacao";
import { useArmazenamentoProjeto } from "./armazenamento";
import { avisar } from "./aviso";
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

const ESTADO_POR_EVENTO: Readonly<Partial<Record<string, EstadoExecucaoOtimizacao>>> = {
  na_fila: "enfileirada",
  posicao_fila: "enfileirada",
  executando: "executando",
  progresso: "executando",
  concluido: "concluida",
  cancelado: "cancelada",
  tempo_esgotado: "erro",
  erro: "erro",
};

export function otimizacaoEmAndamento(estado: EstadoExecucaoOtimizacao): boolean {
  return ["criando", "enfileirada", "executando", "cancelando"].includes(estado);
}

interface EstadoOtimizacao {
  estado: EstadoExecucaoOtimizacao;
  /** De onde é a otimização do painel. Ausente quando nenhuma chegou a começar. */
  origem: { idProjeto: string; nomeCenario: string; iniciadaEm: number } | null;
  /** O que o servidor contou até agora, em ordem. */
  eventos: readonly EventoOtimizacao[];
  semContato: boolean;
  erro: ErroOtimizacao | null;
}

const OCIOSA: EstadoOtimizacao = { estado: "ocioso", origem: null, eventos: [], semContato: false, erro: null };

export const useOtimizacao = create<EstadoOtimizacao>(() => OCIOSA);

interface OtimizacaoAcompanhada extends ReferenciaOtimizacao {
  /** O último evento que chegou, de onde a próxima conexão continua. */
  ultimoId?: string;
}

/** A otimização que esta página acompanha. */
let emCurso: OtimizacaoAcompanhada | null = null;
/** Uma conexão por vez: abrir outra encerra a anterior. */
let conexao = new AbortController();

function comoErro(erro: unknown): ErroOtimizacao {
  if (erro instanceof ErroOtimizacao) return erro;
  return new ErroOtimizacao("O servidor respondeu de um jeito inesperado. Recarregue a página e tente de novo.");
}

function falhar(erro: ErroOtimizacao): void {
  useOtimizacao.setState({ estado: "erro", erro });
  // O painel aberto já mostra a falha: o aviso é para quem o fechou.
  if (!useInterfaceGrade.getState().painelOtimizadorAberto) avisar({ tipo: "erro", texto: erro.message });
}

export async function iniciarOtimizacao(): Promise<void> {
  const { projetoAtivo: projeto, idCenarioAtivo } = useArmazenamentoProjeto.getState();
  const cenario = projeto?.cenarios.find(({ id }) => id === idCenarioAtivo);
  if (!projeto || !cenario) return;
  useInterfaceGrade.setState({ painelOtimizadorAberto: true });
  if (otimizacaoEmAndamento(useOtimizacao.getState().estado)) return;

  const idProjeto = projeto.projeto.id;
  const criadoEm = Date.now();
  useOtimizacao.setState({
    ...OCIOSA,
    estado: "criando",
    origem: { idProjeto, nomeCenario: cenario.nome, iniciadaEm: criadoEm },
  });
  try {
    const criada = await criarOtimizacao(projeto, cenario.id);
    const referencia = { ...criada, idProjeto, idCenario: cenario.id, criadoEm };
    guardarReferencia(referencia);
    void acompanhar(referencia);
  } catch (erro) {
    useOtimizacao.setState({ origem: null });
    falhar(comoErro(erro));
  }
}

export async function pararOtimizacao(): Promise<void> {
  if (!emCurso) return;
  const { estado } = useOtimizacao.getState();
  useOtimizacao.setState({ estado: "cancelando", erro: null });
  try {
    await pedirParada(emCurso);
  } catch (erro) {
    // Ela continua no servidor: o painel volta a oferecer a parada.
    if (emCurso) useOtimizacao.setState({ estado, erro: comoErro(erro) });
  }
}

/** Volta à otimização que a página perdeu de vista ao recarregar ou ao ficar em segundo plano. */
export async function retomarOtimizacao(): Promise<void> {
  const projeto = useArmazenamentoProjeto.getState().projetoAtivo;
  const referencia = emCurso ?? (projeto && lerReferencia(projeto.projeto.id));
  if (!referencia) return;
  if (!emCurso) {
    const nomeCenario = projeto?.cenarios.find(({ id }) => id === referencia.idCenario)?.nome ?? "";
    useOtimizacao.setState({
      ...OCIOSA,
      estado: "criando",
      origem: { idProjeto: referencia.idProjeto, nomeCenario, iniciadaEm: referencia.criadoEm },
    });
  }
  await acompanhar(referencia);
}

/**
 * Acompanha até o fim. Cada conexão começa pela situação atual, que já pode trazer o resultado, e segue pelos eventos.
 * Se cair, volta a partir do último que chegou.
 */
async function acompanhar(referencia: OtimizacaoAcompanhada): Promise<void> {
  conexao.abort();
  const { signal } = (conexao = new AbortController());
  emCurso = referencia;
  let esperaMs = 3000;
  let prazo = Date.now() + VALIDADE_MS;
  while (!signal.aborted) {
    try {
      if (registrar(referencia, await consultarOtimizacao(referencia, signal))) return;
      for await (const { id, retry, evento } of abrirEventos(referencia, referencia.ultimoId, signal)) {
        prazo = Date.now() + VALIDADE_MS;
        if (retry) esperaMs = Number(retry);
        if (id) referencia.ultimoId = id;
        if (evento && registrar(referencia, evento)) return;
      }
    } catch (erro) {
      if (signal.aborted) return;
      const falha = comoErro(erro);
      if (!falha.passageiro || Date.now() > prazo) {
        emCurso = null;
        esquecerReferencia();
        return falhar(falha);
      }
      useOtimizacao.setState({ semContato: true });
    }
    await new Promise((pronto) => setTimeout(pronto, esperaMs));
  }
}

/** Leva ao painel o que o servidor contou. Devolve se a otimização terminou. */
function registrar(referencia: ReferenciaOtimizacao, evento: EventoOtimizacao): boolean {
  const novo = ESTADO_POR_EVENTO[evento.evento];
  if (novo && !otimizacaoEmAndamento(novo)) {
    emCurso = null;
    encerrar(referencia, evento, novo);
    return true;
  }
  useOtimizacao.setState(({ estado, eventos }) => ({
    estado: estado === "cancelando" ? estado : (novo ?? estado),
    eventos: [...eventos, evento],
    semContato: false,
  }));
  return false;
}

/** Aplica a grade, se houver, e conta como terminou. */
function encerrar(
  { idProjeto, idCenario }: ReferenciaOtimizacao,
  { evento, resultado }: EventoOtimizacao,
  estado: EstadoExecucaoOtimizacao,
): void {
  const { projetoAtivo, substituirProjeto, definirCenarioAtivo } = useArmazenamentoProjeto.getState();
  if (projetoAtivo?.projeto.id !== idProjeto) {
    // A referência continua guardada: o resultado entra quando o projeto voltar a ser aberto.
    useOtimizacao.setState(OCIOSA);
    avisar({
      tipo: "atencao",
      texto: "A otimização terminou. Volte ao projeto dela em até 15 minutos para receber o resultado.",
    });
    return;
  }
  esquecerReferencia();
  if (evento === "erro") {
    return falhar(new ErroOtimizacao("O servidor falhou durante a otimização. Tente novamente."));
  }
  if (evento === "tempo_esgotado") {
    return falhar(new ErroOtimizacao("O tempo limite foi esgotado antes de uma solução completa."));
  }
  const cenario = projetoAtivo.cenarios.find(({ id }) => id === idCenario);
  if (!cenario) return falhar(new ErroOtimizacao("O cenário da otimização não existe mais neste projeto."));
  const inviavel = resultado?.status === "inviavel";
  const temGrade = resultado !== undefined && resultado.alocacoes.length > 0;
  if (inviavel || temGrade) {
    const gravado = substituirProjeto(guardarCenario(projetoAtivo, { ...cenario, resultado }));
    if (!gravado.ok) return falhar(new ErroOtimizacao(gravado.motivo));
    definirCenarioAtivo(idCenario);
  }
  // O painel sai da frente do que a pessoa esperava: a grade ou, sem ela, as regras em conflito.
  useOtimizacao.setState({ estado });
  useInterfaceGrade.setState({ painelOtimizadorAberto: false });
  if (inviavel) return;
  if (!temGrade) return avisar({ tipo: "atencao", texto: "A otimização parou antes de encontrar uma grade." });
  avisar({
    tipo: "sucesso",
    texto:
      estado === "concluida"
        ? "Otimização concluída e aplicada."
        : "Otimização parada. A melhor grade encontrada foi aplicada.",
  });
}
