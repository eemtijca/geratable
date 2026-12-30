// A otimização: pedido, acompanhamento e aplicação da grade que o servidor devolve.
import { create } from "zustand";
import {
  ErroOtimizacao,
  abrirEventos,
  consultarOtimizacao,
  criarOtimizacao,
  esquecerReferencia,
  guardarReferencia,
  lerReferencia,
  pedirParada,
  type EventoOtimizacao,
  type OrigemOtimizacao,
  type ReferenciaOtimizacao,
} from "../servicos/cliente-otimizacao";
import { useArmazenamentoProjeto } from "./armazenamento";
import { avisar, type Aviso } from "./aviso";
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
  /** Ausente quando nenhuma chegou a começar. */
  origem: OrigemOtimizacao | null;
  /** O que o servidor contou até agora, em ordem. */
  eventos: readonly EventoOtimizacao[];
  semContato: boolean;
  erro: ErroOtimizacao | null;
}

const OCIOSA: EstadoOtimizacao = { estado: "ocioso", origem: null, eventos: [], semContato: false, erro: null };

export const useOtimizacao = create<EstadoOtimizacao>(() => OCIOSA);

/** Falhas seguidas até desistir do servidor: uns 15 minutos, o tempo que ele guarda um resultado. */
const MAXIMO_DE_FALHAS = 300;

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

/** Com outro projeto aberto, o aviso diz de qual é a otimização. */
function anunciar(tipo: Aviso["tipo"], texto: string): void {
  const { origem } = useOtimizacao.getState();
  const aberto = useArmazenamentoProjeto.getState().projetoAtivo?.projeto.id;
  avisar({ tipo, texto: origem && origem.idProjeto !== aberto ? `${origem.nomeEscola}: ${texto}` : texto });
}

function falhar(erro: ErroOtimizacao): void {
  useOtimizacao.setState({ estado: "erro", erro });
  // O painel aberto já mostra a falha: o aviso é para quem o fechou.
  if (!useInterfaceGrade.getState().painelOtimizadorAberto) anunciar("erro", erro.message);
}

export async function iniciarOtimizacao(): Promise<void> {
  const { projetoAtivo: projeto, idCenarioAtivo } = useArmazenamentoProjeto.getState();
  const cenario = projeto?.cenarios.find(({ id }) => id === idCenarioAtivo);
  if (!projeto || !cenario) return;
  useInterfaceGrade.setState({ painelOtimizadorAberto: true });
  if (otimizacaoEmAndamento(useOtimizacao.getState().estado)) return;

  const origem: OrigemOtimizacao = {
    idProjeto: projeto.projeto.id,
    nomeEscola: projeto.projeto.nomeEscola,
    idCenario: cenario.id,
    nomeCenario: cenario.nome,
    criadoEm: Date.now(),
  };
  useOtimizacao.setState({ ...OCIOSA, estado: "criando", origem });
  try {
    const referencia = { ...origem, ...(await criarOtimizacao(projeto, cenario.id)) };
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
  const referencia = emCurso ?? lerReferencia();
  if (!referencia) return;
  if (!emCurso) useOtimizacao.setState({ ...OCIOSA, estado: "criando", origem: referencia });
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
  let falhas = 0;
  while (!signal.aborted) {
    try {
      if (await registrar(referencia, await consultarOtimizacao(referencia, signal))) return;
      for await (const { id, retry, evento } of abrirEventos(referencia, referencia.ultimoId, signal)) {
        falhas = 0;
        if (retry) esperaMs = Number(retry);
        if (id) referencia.ultimoId = id;
        if (evento && (await registrar(referencia, evento))) return;
      }
    } catch (erro) {
      if (signal.aborted) return;
      const falha = comoErro(erro);
      falhas += 1;
      if (!falha.passageiro || falhas > MAXIMO_DE_FALHAS) {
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
async function registrar(referencia: ReferenciaOtimizacao, evento: EventoOtimizacao): Promise<boolean> {
  const novo = ESTADO_POR_EVENTO[evento.evento];
  if (novo && !otimizacaoEmAndamento(novo)) {
    emCurso = null;
    esquecerReferencia();
    await encerrar(referencia, evento, novo);
    return true;
  }
  useOtimizacao.setState(({ estado, eventos }) => ({
    estado: estado === "cancelando" ? estado : (novo ?? estado),
    eventos: [...eventos, evento],
    semContato: false,
  }));
  return false;
}

/** Aplica a grade, se houver, ao projeto de que ela saiu, e conta como terminou. */
async function encerrar(
  { idProjeto, idCenario }: ReferenciaOtimizacao,
  { evento, resultado }: EventoOtimizacao,
  estado: EstadoExecucaoOtimizacao,
): Promise<void> {
  if (evento === "erro") {
    return falhar(new ErroOtimizacao("O servidor falhou durante a otimização. Tente novamente."));
  }
  if (evento === "tempo_esgotado") {
    return falhar(new ErroOtimizacao("O tempo limite foi esgotado antes de uma solução completa."));
  }
  const inviavel = resultado?.status === "inviavel";
  const temGrade = resultado !== undefined && resultado.alocacoes.length > 0;
  let consequencia: string | null = null;
  if (inviavel || temGrade) {
    const gravado = await useArmazenamentoProjeto.getState().guardarResultado(idProjeto, idCenario, resultado);
    // Quem excluiu o projeto não espera mais por ela.
    if (!gravado) return useOtimizacao.setState(OCIOSA);
    if (!gravado.ok) return falhar(new ErroOtimizacao(gravado.motivo));
    consequencia = gravado.aviso;
  }
  // O painel sai da frente do que a pessoa esperava: a grade ou, sem ela, as regras em conflito.
  useOtimizacao.setState({ estado });
  useInterfaceGrade.setState({ painelOtimizadorAberto: false });
  const fim = inviavel
    ? "Nenhuma grade atende a todas as regras obrigatórias."
    : !temGrade
      ? "A otimização parou antes de encontrar uma grade."
      : estado === "concluida"
        ? "Otimização concluída e aplicada."
        : "Otimização parada. A melhor grade encontrada foi aplicada.";
  anunciar(temGrade && !consequencia ? "sucesso" : "atencao", [fim, consequencia].filter(Boolean).join(" "));
}
