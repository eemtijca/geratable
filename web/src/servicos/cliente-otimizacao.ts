// Cliente HTTP e SSE da ApiWeb. O token de cada otimização vai só em cabeçalho, nunca na URL.
import { LIMITE_REQUISICAO_BYTES } from "../contratos/comum";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import { resultadoOtimizacaoSchema } from "../contratos/resultado";
import { z } from "../contratos/zod";
import type { FalhaGeracao } from "../dominio/apresentacaoOtimizacao";

const CHAVE_REFERENCIA = "geratable:otimizacao-ativa";

const criacaoSchema = z.object({ idOtimizacao: z.string(), tokenAcesso: z.string() });

const origemSchema = z.object({
  idProjeto: z.string(),
  nomeEscola: z.string(),
  idCenario: z.string(),
  nomeCenario: z.string(),
  criadoEm: z.number(),
  limiteSegundos: z.number().optional(),
});

const referenciaSchema = origemSchema.extend(criacaoSchema.shape);

/** De que projeto e cenário saiu uma otimização, e quando. */
export type OrigemOtimizacao = z.infer<typeof origemSchema>;

/** O que é preciso para acompanhar uma otimização e aplicar o resultado dela. */
export type ReferenciaOtimizacao = z.infer<typeof referenciaSchema>;

const numero = z.number().optional();

const eventoSchema = z.object({
  evento: z.string(),
  codigoErro: z.string().nullish(),
  posicaoFila: numero,
  tempoEstimadoEsperaSegundos: numero,
  tempoMs: numero,
  numeroSolucao: numero,
  objetivo: numero,
  melhorLimite: numero,
  folgaRelativa: numero,
  janelasTotais: numero,
  estagioPerturbacao: numero,
  resultado: resultadoOtimizacaoSchema.optional(),
});

/** Posição na fila, grade encontrada ou fim. Cada evento traz só os campos que tem a contar. */
export type EventoOtimizacao = z.infer<typeof eventoSchema>;

const recusaSchema = z.object({ mensagem: z.string().optional(), problemas: z.array(z.string()).optional() });

export class ErroOtimizacao extends Error {
  readonly motivo: FalhaGeracao;
  /** Pode deixar de acontecer com uma nova tentativa. */
  readonly passageiro: boolean;
  /** O que o servidor recusou no projeto. */
  readonly problemas: readonly string[];
  /** Em quanto tempo o servidor aceita outro pedido. */
  readonly esperaSegundos: number | undefined;
  readonly tentarApos: number | undefined;

  constructor(
    mensagem: string,
    { motivo = "servico", passageiro = false, problemas = [], esperaSegundos }: Partial<Omit<ErroOtimizacao, keyof Error>> = {},
  ) {
    super(mensagem);
    this.name = "ErroOtimizacao";
    this.motivo = motivo;
    this.passageiro = passageiro;
    this.problemas = problemas;
    if (esperaSegundos && Number.isFinite(esperaSegundos) && esperaSegundos > 0) {
      this.esperaSegundos = Math.ceil(esperaSegundos);
      this.tentarApos = Date.now() + this.esperaSegundos * 1000;
    }
  }
}

function semConexao(): ErroOtimizacao {
  return new ErroOtimizacao(
    "A otimização automática precisa de conexão com o servidor. Sem ela, a grade ainda pode ser editada à mão e exportada.",
    { passageiro: true, motivo: "conexao" },
  );
}

function grandeDemais(): ErroOtimizacao {
  return new ErroOtimizacao("O projeto passa do limite de 2 MB que o servidor aceita.", { motivo: "tamanho" });
}

async function lerRecusa(resposta: Response): Promise<ErroOtimizacao> {
  const { status, headers } = resposta;
  const { data } = recusaSchema.safeParse(await resposta.json().catch(() => null));
  if (status === 401 || status === 404) {
    return new ErroOtimizacao(
      "Esta otimização não está mais no servidor, que guarda o resultado por até 15 minutos. Comece outra.",
      { motivo: "expirou" },
    );
  }
  if (status === 413) return grandeDemais();
  if (status === 429) {
    return new ErroOtimizacao("A fila de otimização está ocupada ou a sua rede fez pedidos demais.", {
      motivo: "ocupado",
      passageiro: true,
      esperaSegundos: Number(headers.get("Retry-After")) || undefined,
    });
  }
  if (status >= 500) {
    return new ErroOtimizacao("O serviço de otimização encontrou um erro interno. Tente novamente em instantes.", {
      passageiro: true,
    });
  }
  return new ErroOtimizacao(data?.mensagem ?? "O servidor recusou o projeto. Revise os cadastros e as regras.", {
    problemas: data?.problemas,
    motivo: "dados",
  });
}

async function pedir(caminho: string, opcoes: RequestInit): Promise<Response> {
  if (navigator.onLine === false) throw semConexao();
  const base = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
  const resposta = await fetch(`${base}/api/otimizacoes${caminho}`, opcoes).catch(() => {
    throw semConexao();
  });
  if (!resposta.ok) throw await lerRecusa(resposta);
  return resposta;
}

/** Sem JSON na resposta, quem respondeu foi algo no caminho até o servidor, como a página de entrada de uma rede. */
function lerJson(resposta: Response): Promise<unknown> {
  return resposta.json().catch(() => {
    throw semConexao();
  });
}

function autorizar({ tokenAcesso }: ReferenciaOtimizacao): Record<string, string> {
  return { "X-Token-Otimizacao": tokenAcesso };
}

export async function criarOtimizacao(
  projeto: ProjetoGrade,
  idCenario: string,
): Promise<Pick<ReferenciaOtimizacao, "idOtimizacao" | "tokenAcesso">> {
  const corpo = JSON.stringify(projetarRequisicaoOtimizacao(projeto, idCenario));
  if (new TextEncoder().encode(corpo).length > LIMITE_REQUISICAO_BYTES) throw grandeDemais();
  const resposta = await pedir("", { method: "POST", headers: { "Content-Type": "application/json" }, body: corpo });
  return criacaoSchema.parse(await lerJson(resposta));
}

/** A situação de agora, no formato dos eventos. */
export async function consultarOtimizacao(
  referencia: ReferenciaOtimizacao,
  signal: AbortSignal,
): Promise<EventoOtimizacao> {
  const resposta = await pedir(`/${referencia.idOtimizacao}`, { headers: autorizar(referencia), signal });
  const situacao = z.looseObject({ situacao: z.string() }).parse(await lerJson(resposta));
  const emCurso = situacao.situacao === "executando" || situacao.situacao === "na_fila";
  const anterior = emCurso ? eventoSchema.safeParse(situacao.ultimoProgresso).data : undefined;
  const evento = emCurso && situacao.paradaSolicitada ? "parando" : situacao.situacao;
  return eventoSchema.parse({ ...anterior, ...situacao, evento });
}

/** Pede para o motor parar. A melhor grade que ele tiver chega como evento. */
export async function pedirParada(referencia: ReferenciaOtimizacao): Promise<void> {
  await pedir(`/${referencia.idOtimizacao}/parar`, { method: "POST", headers: autorizar(referencia) });
}

interface MensagemSse {
  id?: string;
  /** Quanto esperar antes de reconectar. */
  retry?: string;
  evento?: EventoOtimizacao;
}

/** Os eventos que vêm depois de `ultimoId`. Lidos com `fetch` porque o EventSource não envia cabeçalhos. */
export async function* abrirEventos(
  referencia: ReferenciaOtimizacao,
  ultimoId: string | undefined,
  signal: AbortSignal,
): AsyncGenerator<MensagemSse> {
  const headers = { ...autorizar(referencia), ...(ultimoId ? { "Last-Event-ID": ultimoId } : {}) };
  const { body } = await pedir(`/${referencia.idOtimizacao}/eventos`, { headers, signal });
  if (!body) return;
  for await (const bloco of lerBlocos(body)) {
    const { id, retry, data } = lerCampos(bloco);
    yield { id, retry, evento: data === undefined ? undefined : eventoSchema.parse(JSON.parse(data)) };
  }
}

/** Uma linha em branco separa os blocos. O que a conexão deixou pela metade volta na próxima. */
async function* lerBlocos(corpo: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<string> {
  const leitor = corpo.pipeThrough(new TextDecoderStream()).getReader();
  let texto = "";
  try {
    for (;;) {
      const { done, value } = await leitor.read().catch(() => {
        throw semConexao();
      });
      if (done) return;
      const blocos = (texto + value).split(/\r?\n\r?\n/);
      texto = blocos.pop()!;
      yield* blocos;
    }
  } finally {
    void leitor.cancel().catch(() => undefined);
  }
}

/** Cada linha é `campo: valor`. As de comentário começam pelos dois-pontos e ficam sem nome. */
function lerCampos(bloco: string): Partial<Record<string, string>> {
  return Object.fromEntries(bloco.split(/\r?\n/).map((linha) => linha.split(/: ?(.*)/s, 2)));
}

/** O navegador pode negar o armazenamento da aba. Sem ele, só não se volta à otimização depois de recarregar a página. */
function tentar<T>(acesso: () => T): T | null {
  try {
    return acesso();
  } catch {
    return null;
  }
}

/** Guarda a referência enquanto a aba existir, para o acompanhamento sobreviver a uma recarga da página. */
export function guardarReferencia(referencia: ReferenciaOtimizacao): void {
  tentar(() => sessionStorage.setItem(CHAVE_REFERENCIA, JSON.stringify(referencia)));
}

export function esquecerReferencia(): void {
  tentar(() => sessionStorage.removeItem(CHAVE_REFERENCIA));
}

/** A otimização que esta aba acompanhava. O servidor é quem diz se ainda a tem. */
export function lerReferencia(): ReferenciaOtimizacao | null {
  return tentar(() => referenciaSchema.parse(JSON.parse(sessionStorage.getItem(CHAVE_REFERENCIA) ?? "null")));
}
