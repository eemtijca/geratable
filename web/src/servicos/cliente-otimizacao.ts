// Cliente HTTP/SSE seguro da ApiWeb: token apenas em cabeçalho, projeção enxuta e retomada mobile.
import { projetoGradeSchema } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao, type RequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import { resultadoOtimizacaoSchema, type ResultadoOtimizacao } from "../contratos/resultado";

export const LIMITE_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const CHAVE_SESSAO_OTIMIZACAO = "geratable:otimizacao-ativa";
export const VALIDADE_REFERENCIA_MS = 15 * 60 * 1000;

export type TipoErroOtimizacao =
  | "validacao"
  | "sessao"
  | "payload"
  | "limite"
  | "rede"
  | "servidor"
  | "cancelado"
  | "desconhecido";

export class ErroOtimizacao extends Error {
  readonly tipo: TipoErroOtimizacao;
  readonly status?: number;
  readonly codigo?: string;
  readonly retryAfterSegundos?: number;
  readonly problemas: string[];

  constructor(entrada: {
    tipo: TipoErroOtimizacao;
    mensagem: string;
    status?: number;
    codigo?: string;
    retryAfterSegundos?: number;
    problemas?: string[];
  }) {
    super(entrada.mensagem);
    this.name = "ErroOtimizacao";
    this.tipo = entrada.tipo;
    this.status = entrada.status;
    this.codigo = entrada.codigo;
    this.retryAfterSegundos = entrada.retryAfterSegundos;
    this.problemas = entrada.problemas ?? [];
  }
}

export interface RespostaCriacao {
  idOtimizacao: string;
  tokenAcesso: string;
  situacao: string;
  posicaoFila?: number;
  tempoEstimadoEsperaSegundos?: number;
  urls: { eventos: string; consulta: string; parada: string };
}

export interface ReferenciaOtimizacaoAtiva {
  idOtimizacao: string;
  tokenAcesso: string;
  ultimoEventoId?: string;
  idProjeto: string;
  idCenario: string;
  criadoEm: number;
  expiraEm: number;
}

export interface ProgressoOtimizacao {
  evento: string;
  idOtimizacao?: string;
  situacao?: string;
  posicaoFila?: number;
  tempoEstimadoEsperaSegundos?: number;
  tempoMs?: number;
  numeroSolucao?: number;
  objetivo?: number;
  melhorLimite?: number;
  folgaRelativa?: number;
  janelasTotais?: number;
  estagioPerturbacao?: number;
  resultado?: ResultadoOtimizacao;
  codigoErro?: string;
}

export interface EventoSse {
  id?: string;
  evento: string;
  dados: string;
  retry?: number;
}

export type EventoTerminal = "concluido" | "cancelado" | "tempo_esgotado" | "erro";

export interface SnapshotOtimizacao {
  idOtimizacao: string;
  situacao: string;
  posicaoFila?: number;
  tempoEstimadoEsperaSegundos?: number;
  criadoEm?: string;
  iniciadoEm?: string;
  concluidoEm?: string;
  paradaSolicitada?: boolean;
  ultimoProgresso?: ProgressoOtimizacao;
  resultado?: ResultadoOtimizacao;
  codigoErro?: string;
}

export type ImplementacaoFetch = (entrada: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface OpcoesCliente {
  baseUrl?: string;
  fetchImpl?: ImplementacaoFetch;
  signal?: AbortSignal;
}

export function urlBaseApi(): string {
  const valor = process.env.NEXT_PUBLIC_API_URL ?? "";
  return valor.replace(/\/+$/, "");
}

export function montarUrlApi(caminho: string, baseUrl = urlBaseApi()): string {
  const base = baseUrl.replace(/\/+$/, "");
  const rota = caminho.startsWith("/") ? caminho : `/${caminho}`;
  return `${base}${rota}`;
}

function obterFetch(opcoes?: OpcoesCliente): ImplementacaoFetch {
  return opcoes?.fetchImpl ?? ((entrada, init) => fetch(entrada, init));
}

export function calcularTamanhoUtf8(texto: string): number {
  return new TextEncoder().encode(texto).length;
}

export function prepararRequisicaoOtimizacao(
  projeto: unknown,
  idCenario: string,
): { requisicao: RequisicaoOtimizacao; json: string; bytes: number } {
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    const problemas = validado.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new ErroOtimizacao({
      tipo: "validacao",
      codigo: "projeto_invalido",
      mensagem: "O projeto local possui inconsistências e não pode ser enviado. Revise os cadastros e as regras.",
      problemas,
    });
  }
  let requisicao: RequisicaoOtimizacao;
  try {
    requisicao = projetarRequisicaoOtimizacao(validado.data, idCenario);
  } catch (erro) {
    throw new ErroOtimizacao({
      tipo: "validacao",
      codigo: "cenario_invalido",
      mensagem: erro instanceof Error ? erro.message : "Não foi possível preparar o cenário ativo.",
    });
  }
  const json = JSON.stringify(requisicao);
  const bytes = calcularTamanhoUtf8(json);
  if (bytes > LIMITE_PAYLOAD_BYTES) {
    throw new ErroOtimizacao({
      tipo: "payload",
      codigo: "payload_muito_grande",
      mensagem: `O recorte do cenário tem ${(bytes / (1024 * 1024)).toFixed(2)} MB e excede o limite de 2 MB da API.`,
    });
  }
  return { requisicao, json, bytes };
}

export function interpretarRetryAfter(valor: string | null, agoraMs = Date.now()): number | undefined {
  if (!valor) return undefined;
  const segundos = Number(valor);
  if (Number.isFinite(segundos) && segundos >= 0) return Math.ceil(segundos);
  const data = Date.parse(valor);
  if (Number.isFinite(data)) return Math.max(0, Math.ceil((data - agoraMs) / 1000));
  return undefined;
}

async function lerCorpoErro(resposta: Response): Promise<{ codigo?: string; mensagem?: string; problemas: string[] }> {
  try {
    const texto = await resposta.text();
    if (!texto) return { problemas: [] };
    const json = JSON.parse(texto) as {
      codigo?: unknown;
      mensagem?: unknown;
      problemas?: unknown;
    };
    return {
      ...(typeof json.codigo === "string" ? { codigo: json.codigo } : {}),
      ...(typeof json.mensagem === "string" ? { mensagem: json.mensagem } : {}),
      problemas: Array.isArray(json.problemas)
        ? json.problemas.filter((p): p is string => typeof p === "string").slice(0, 10)
        : [],
    };
  } catch {
    return { problemas: [] };
  }
}

export function criarErroHttp(
  status: number,
  resposta: Response,
  corpo: { codigo?: string; mensagem?: string; problemas: string[] },
): ErroOtimizacao {
  if (status === 413) {
    return new ErroOtimizacao({
      tipo: "payload",
      status,
      ...(corpo.codigo ? { codigo: corpo.codigo } : {}),
      mensagem: "O arquivo ou recorte enviado ultrapassa o limite de 2 MB aceito pela API.",
      problemas: corpo.problemas,
    });
  }
  if (status === 401 || status === 404) {
    return new ErroOtimizacao({
      tipo: "sessao",
      status,
      ...(corpo.codigo ? { codigo: corpo.codigo } : {}),
      mensagem:
        "A sessão de cálculo não está mais disponível (o resultado expira em até 15 minutos). Inicie uma nova otimização.",
      problemas: corpo.problemas,
    });
  }
  if (status === 429) {
    const retryAfterSegundos = interpretarRetryAfter(resposta.headers.get("Retry-After"));
    const espera = retryAfterSegundos !== undefined ? ` Tente novamente em ${retryAfterSegundos} s.` : " Aguarde um pouco antes de tentar novamente.";
    return new ErroOtimizacao({
      tipo: "limite",
      status,
      ...(corpo.codigo ? { codigo: corpo.codigo } : {}),
      ...(retryAfterSegundos !== undefined ? { retryAfterSegundos } : {}),
      mensagem:
        corpo.codigo === "limite_sse_excedido"
          ? `Há conexões de acompanhamento demais abertas.${espera}`
          : `A fila de otimização está ocupada ou o limite de solicitações por rede foi atingido.${espera}`,
      problemas: corpo.problemas,
    });
  }
  if (status === 400) {
    const detalhe = corpo.problemas.length > 0 ? ` ${corpo.problemas.slice(0, 2).join("; ")}` : "";
    return new ErroOtimizacao({
      tipo: "validacao",
      status,
      ...(corpo.codigo ? { codigo: corpo.codigo } : {}),
      mensagem: `${corpo.mensagem ?? "A API recusou a requisição por falha de validação ou limite semântico."}${detalhe}`,
      problemas: corpo.problemas,
    });
  }
  return new ErroOtimizacao({
    tipo: status >= 500 ? "servidor" : "desconhecido",
    status,
    ...(corpo.codigo ? { codigo: corpo.codigo } : {}),
    mensagem:
      status >= 500
        ? "O serviço de otimização encontrou um erro interno. Tente novamente em instantes."
        : corpo.mensagem ?? `A API respondeu com HTTP ${status}.`,
    problemas: corpo.problemas,
  });
}

async function erroDeResposta(resposta: Response): Promise<ErroOtimizacao> {
  const corpo = await lerCorpoErro(resposta);
  return criarErroHttp(resposta.status, resposta, corpo);
}

function erroDeRede(erro: unknown): ErroOtimizacao {
  if (erro instanceof ErroOtimizacao) return erro;
  if (erro instanceof DOMException && erro.name === "AbortError") {
    return new ErroOtimizacao({ tipo: "cancelado", mensagem: "Acompanhamento cancelado." });
  }
  return new ErroOtimizacao({
    tipo: "rede",
    mensagem:
      "Sem conexão com o serviço de otimização. Verifique sua rede; o trabalho local continua salvo neste dispositivo.",
  });
}

function extrairResultado(valor: unknown): ResultadoOtimizacao | undefined {
  if (valor === undefined || valor === null) return undefined;
  const validado = resultadoOtimizacaoSchema.safeParse(valor);
  if (!validado.success) {
    throw new ErroOtimizacao({
      tipo: "servidor",
      codigo: "resultado_invalido",
      mensagem: "O resultado recebido não segue o contrato .grade.json v1.",
      problemas: validado.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`),
    });
  }
  return validado.data;
}

export async function criarOtimizacao(
  entrada: { projeto: unknown; idCenario: string },
  opcoes?: OpcoesCliente,
): Promise<{ criacao: RespostaCriacao; requisicao: RequisicaoOtimizacao; bytes: number }> {
  const { requisicao, json, bytes } = prepararRequisicaoOtimizacao(entrada.projeto, entrada.idCenario);
  const fetchImpl = obterFetch(opcoes);
  let resposta: Response;
  try {
    resposta = await fetchImpl(montarUrlApi("/api/otimizacoes", opcoes?.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: json,
      ...(opcoes?.signal ? { signal: opcoes.signal } : {}),
    });
  } catch (erro) {
    throw erroDeRede(erro);
  }
  if (!resposta.ok) throw await erroDeResposta(resposta);
  let dados: unknown;
  try {
    dados = await resposta.json();
  } catch {
    throw new ErroOtimizacao({ tipo: "servidor", mensagem: "Resposta inválida ao criar a otimização." });
  }
  const obj = dados as Record<string, unknown>;
  if (typeof obj.idOtimizacao !== "string" || typeof obj.tokenAcesso !== "string") {
    throw new ErroOtimizacao({ tipo: "servidor", mensagem: "Resposta de criação incompleta recebida da API." });
  }
  const urls = obj.urls as Record<string, unknown> | undefined;
  const criacao: RespostaCriacao = {
    idOtimizacao: obj.idOtimizacao,
    tokenAcesso: obj.tokenAcesso,
    situacao: typeof obj.situacao === "string" ? obj.situacao : "na_fila",
    ...(typeof obj.posicaoFila === "number" ? { posicaoFila: obj.posicaoFila } : {}),
    ...(typeof obj.tempoEstimadoEsperaSegundos === "number"
      ? { tempoEstimadoEsperaSegundos: obj.tempoEstimadoEsperaSegundos }
      : {}),
    urls: {
      eventos: typeof urls?.eventos === "string" ? urls.eventos : `/api/otimizacoes/${obj.idOtimizacao}/eventos`,
      consulta: typeof urls?.consulta === "string" ? urls.consulta : `/api/otimizacoes/${obj.idOtimizacao}`,
      parada: typeof urls?.parada === "string" ? urls.parada : `/api/otimizacoes/${obj.idOtimizacao}/parar`,
    },
  };
  return { criacao, requisicao, bytes };
}

export function criarReferenciaOtimizacao(
  criacao: RespostaCriacao,
  idProjeto: string,
  idCenario: string,
  agora = Date.now(),
): ReferenciaOtimizacaoAtiva {
  return {
    idOtimizacao: criacao.idOtimizacao,
    tokenAcesso: criacao.tokenAcesso,
    idProjeto,
    idCenario,
    criadoEm: agora,
    expiraEm: agora + VALIDADE_REFERENCIA_MS,
  };
}

export function salvarReferenciaOtimizacao(storage: Storage | undefined, referencia: ReferenciaOtimizacaoAtiva): void {
  if (!storage) return;
  storage.setItem(CHAVE_SESSAO_OTIMIZACAO, JSON.stringify(referencia));
}

export function lerReferenciaOtimizacao(
  storage: Storage | undefined,
  agora = Date.now(),
): ReferenciaOtimizacaoAtiva | null {
  if (!storage) return null;
  const bruto = storage.getItem(CHAVE_SESSAO_OTIMIZACAO);
  if (!bruto) return null;
  try {
    const obj = JSON.parse(bruto) as Partial<ReferenciaOtimizacaoAtiva>;
    const valida =
      typeof obj.idOtimizacao === "string" &&
      typeof obj.tokenAcesso === "string" &&
      typeof obj.idProjeto === "string" &&
      typeof obj.idCenario === "string" &&
      typeof obj.criadoEm === "number" &&
      typeof obj.expiraEm === "number";
    if (!valida) {
      storage.removeItem(CHAVE_SESSAO_OTIMIZACAO);
      return null;
    }
    if (obj.expiraEm! <= agora) {
      storage.removeItem(CHAVE_SESSAO_OTIMIZACAO);
      return null;
    }
    return obj as ReferenciaOtimizacaoAtiva;
  } catch {
    storage.removeItem(CHAVE_SESSAO_OTIMIZACAO);
    return null;
  }
}

export function limparReferenciaOtimizacao(storage: Storage | undefined): void {
  if (!storage) return;
  storage.removeItem(CHAVE_SESSAO_OTIMIZACAO);
}

function cabecalhosToken(token: string, extras?: Record<string, string>): Record<string, string> {
  return { "X-Token-Otimizacao": token, Accept: "application/json", ...extras };
}

export async function consultarSnapshot(
  referencia: Pick<ReferenciaOtimizacaoAtiva, "idOtimizacao" | "tokenAcesso">,
  opcoes?: OpcoesCliente,
): Promise<SnapshotOtimizacao> {
  const fetchImpl = obterFetch(opcoes);
  let resposta: Response;
  try {
    resposta = await fetchImpl(
      montarUrlApi(`/api/otimizacoes/${encodeURIComponent(referencia.idOtimizacao)}`, opcoes?.baseUrl),
      {
        method: "GET",
        headers: cabecalhosToken(referencia.tokenAcesso),
        ...(opcoes?.signal ? { signal: opcoes.signal } : {}),
      },
    );
  } catch (erro) {
    throw erroDeRede(erro);
  }
  if (!resposta.ok) throw await erroDeResposta(resposta);
  let bruto: unknown;
  try {
    bruto = await resposta.json();
  } catch {
    throw new ErroOtimizacao({ tipo: "servidor", mensagem: "Snapshot inválido recebido da API." });
  }
  const obj = bruto as Record<string, unknown>;
  if (typeof obj.idOtimizacao !== "string" || typeof obj.situacao !== "string") {
    throw new ErroOtimizacao({ tipo: "servidor", mensagem: "Snapshot sem identificação ou situação." });
  }
  const resultado = extrairResultado(obj.resultado);
  const ultimoProgresso =
    obj.ultimoProgresso && typeof obj.ultimoProgresso === "object"
      ? (obj.ultimoProgresso as ProgressoOtimizacao)
      : undefined;
  return {
    idOtimizacao: obj.idOtimizacao,
    situacao: obj.situacao,
    ...(typeof obj.posicaoFila === "number" ? { posicaoFila: obj.posicaoFila } : {}),
    ...(typeof obj.tempoEstimadoEsperaSegundos === "number"
      ? { tempoEstimadoEsperaSegundos: obj.tempoEstimadoEsperaSegundos }
      : {}),
    ...(typeof obj.criadoEm === "string" ? { criadoEm: obj.criadoEm } : {}),
    ...(typeof obj.iniciadoEm === "string" ? { iniciadoEm: obj.iniciadoEm } : {}),
    ...(typeof obj.concluidoEm === "string" ? { concluidoEm: obj.concluidoEm } : {}),
    ...(typeof obj.paradaSolicitada === "boolean" ? { paradaSolicitada: obj.paradaSolicitada } : {}),
    ...(ultimoProgresso ? { ultimoProgresso } : {}),
    ...(resultado ? { resultado } : {}),
    ...(typeof obj.codigoErro === "string" ? { codigoErro: obj.codigoErro } : {}),
  };
}

export async function pararOtimizacao(
  referencia: Pick<ReferenciaOtimizacaoAtiva, "idOtimizacao" | "tokenAcesso">,
  opcoes?: OpcoesCliente,
): Promise<{ idOtimizacao: string; situacao: string; paradaSolicitada: boolean }> {
  const fetchImpl = obterFetch(opcoes);
  let resposta: Response;
  try {
    resposta = await fetchImpl(
      montarUrlApi(`/api/otimizacoes/${encodeURIComponent(referencia.idOtimizacao)}/parar`, opcoes?.baseUrl),
      {
        method: "POST",
        headers: cabecalhosToken(referencia.tokenAcesso),
        ...(opcoes?.signal ? { signal: opcoes.signal } : {}),
      },
    );
  } catch (erro) {
    throw erroDeRede(erro);
  }
  if (!resposta.ok) throw await erroDeResposta(resposta);
  try {
    const dados = (await resposta.json()) as Record<string, unknown>;
    return {
      idOtimizacao: typeof dados.idOtimizacao === "string" ? dados.idOtimizacao : referencia.idOtimizacao,
      situacao: typeof dados.situacao === "string" ? dados.situacao : "cancelado",
      paradaSolicitada: dados.paradaSolicitada !== false,
    };
  } catch {
    return {
      idOtimizacao: referencia.idOtimizacao,
      situacao: "cancelado",
      paradaSolicitada: true,
    };
  }
}

/** Lê um fluxo SSE textual até o fim ou até o aborto, sem usar EventSource nem token na URL. */
export async function lerFluxoSse(
  fluxo: ReadableStream<Uint8Array>,
  aoEvento: (evento: EventoSse) => void,
  signal?: AbortSignal,
  aoReceberRetry?: (retryMs: number) => void,
): Promise<void> {
  const leitor = fluxo.getReader();
  const decodificador = new TextDecoder("utf-8");
  let buffer = "";
  let idAtual: string | undefined;
  let eventoAtual: string | undefined;
  let retryAtual: number | undefined;
  let dados: string[] = [];

  const processarLinha = (linha: string) => {
    if (linha === "") {
      if (dados.length > 0 || eventoAtual !== undefined) {
        aoEvento({
          ...(idAtual !== undefined ? { id: idAtual } : {}),
          evento: eventoAtual ?? "message",
          dados: dados.join("\n"),
          ...(retryAtual !== undefined ? { retry: retryAtual } : {}),
        });
      }
      eventoAtual = undefined;
      dados = [];
      retryAtual = undefined;
      return;
    }
    if (linha.startsWith(":")) return;
    const doisPontos = linha.indexOf(":");
    const campo = doisPontos >= 0 ? linha.slice(0, doisPontos) : linha;
    let valor = doisPontos >= 0 ? linha.slice(doisPontos + 1) : "";
    if (valor.startsWith(" ")) valor = valor.slice(1);
    if (campo === "id") idAtual = valor;
    else if (campo === "event") eventoAtual = valor;
    else if (campo === "data") dados.push(valor);
    else if (campo === "retry") {
      const n = Number(valor);
      if (Number.isFinite(n) && n >= 0) {
        retryAtual = n;
        aoReceberRetry?.(n);
      }
    }
  };

  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const { done, value } = await leitor.read();
      if (done) break;
      buffer += decodificador.decode(value, { stream: true });
      let quebra = buffer.indexOf("\n");
      while (quebra >= 0) {
        const linha = buffer.slice(0, quebra).replace(/\r$/, "");
        buffer = buffer.slice(quebra + 1);
        processarLinha(linha);
        quebra = buffer.indexOf("\n");
      }
    }
    buffer += decodificador.decode();
    if (buffer.length > 0) {
      for (const linha of buffer.split("\n")) processarLinha(linha.replace(/\r$/, ""));
      processarLinha("");
    }
  } finally {
    leitor.releaseLock();
  }
}

export function interpretarDadosEvento(eventoSse: EventoSse): ProgressoOtimizacao {
  let dados: ProgressoOtimizacao = { evento: eventoSse.evento };
  if (eventoSse.dados.trim()) {
    try {
      dados = { ...(JSON.parse(eventoSse.dados) as ProgressoOtimizacao), evento: eventoSse.evento };
    } catch {
      throw new ErroOtimizacao({
        tipo: "servidor",
        codigo: "evento_sse_invalido",
        mensagem: "Evento SSE recebido com dados inválidos.",
      });
    }
  }
  if (dados.evento === "concluido" || dados.evento === "cancelado" || dados.evento === "tempo_esgotado" || dados.evento === "erro") {
    const resultado = extrairResultado((dados as { resultado?: unknown }).resultado);
    if (resultado) dados.resultado = resultado;
  }
  return dados;
}

export function eventoEhTerminal(evento: string): evento is EventoTerminal {
  return evento === "concluido" || evento === "cancelado" || evento === "tempo_esgotado" || evento === "erro";
}

export async function abrirStreamEventos(
  entrada: {
    referencia: Pick<ReferenciaOtimizacaoAtiva, "idOtimizacao" | "tokenAcesso" | "ultimoEventoId">;
    aoEvento: (evento: ProgressoOtimizacao, sse: EventoSse) => void;
    aoAtualizarUltimoEvento?: (ultimoEventoId: string) => void;
    aoReceberRetry?: (retryMs: number) => void;
  },
  opcoes?: OpcoesCliente,
): Promise<{ ultimoEventoId?: string; eventoTerminal?: ProgressoOtimizacao }> {
  const fetchImpl = obterFetch(opcoes);
  const cabecalhos: Record<string, string> = {
    "X-Token-Otimizacao": entrada.referencia.tokenAcesso,
    Accept: "text/event-stream",
  };
  if (entrada.referencia.ultimoEventoId) {
    cabecalhos["Last-Event-ID"] = entrada.referencia.ultimoEventoId;
  }
  let resposta: Response;
  try {
    resposta = await fetchImpl(
      montarUrlApi(`/api/otimizacoes/${encodeURIComponent(entrada.referencia.idOtimizacao)}/eventos`, opcoes?.baseUrl),
      {
        method: "GET",
        headers: cabecalhos,
        ...(opcoes?.signal ? { signal: opcoes.signal } : {}),
      },
    );
  } catch (erro) {
    throw erroDeRede(erro);
  }
  if (!resposta.ok) throw await erroDeResposta(resposta);
  if (!resposta.body) {
    throw new ErroOtimizacao({ tipo: "servidor", mensagem: "A API não devolveu fluxo SSE." });
  }
  let ultimoEventoId = entrada.referencia.ultimoEventoId;
  let terminal: ProgressoOtimizacao | undefined;
  await lerFluxoSse(
    resposta.body,
    (eventoSse) => {
      if (eventoSse.id) {
        ultimoEventoId = eventoSse.id;
        entrada.aoAtualizarUltimoEvento?.(eventoSse.id);
      }
      if (eventoSse.retry !== undefined) entrada.aoReceberRetry?.(eventoSse.retry);
      const evento = interpretarDadosEvento(eventoSse);
      entrada.aoEvento(evento, eventoSse);
      if (eventoEhTerminal(evento.evento)) terminal = evento;
    },
    opcoes?.signal,
    entrada.aoReceberRetry,
  );
  return { ...(ultimoEventoId ? { ultimoEventoId } : {}), ...(terminal ? { eventoTerminal: terminal } : {}) };
}

export interface OpcoesAcompanhamento extends OpcoesCliente {
  referencia: Pick<ReferenciaOtimizacaoAtiva, "idOtimizacao" | "tokenAcesso" | "ultimoEventoId">;
  aoEvento: (evento: ProgressoOtimizacao) => void;
  aoAtualizarUltimoEvento?: (ultimoEventoId: string) => void;
  aoMudarConexao?: (estado: "conectado" | "reconectando" | "offline") => void;
  intervaloReconexaoMs?: number;
  maxTentativas?: number;
}

/** Abre o stream e reconecta com Last-Event-ID até um evento terminal ou cancelamento. */
export async function acompanharOtimizacao(
  opcoes: OpcoesAcompanhamento,
): Promise<{ eventoTerminal?: ProgressoOtimizacao; erro?: ErroOtimizacao; ultimoEventoId?: string }> {
  const intervaloPadrao = opcoes.intervaloReconexaoMs ?? 3000;
  const maxTentativas = opcoes.maxTentativas ?? 20;
  let ultimoEventoId = opcoes.referencia.ultimoEventoId;
  let retryMs = intervaloPadrao;
  let tentativas = 0;
  while (!opcoes.signal?.aborted) {
    try {
      opcoes.aoMudarConexao?.("conectado");
      const resultado = await abrirStreamEventos(
        {
          referencia: {
            idOtimizacao: opcoes.referencia.idOtimizacao,
            tokenAcesso: opcoes.referencia.tokenAcesso,
            ...(ultimoEventoId ? { ultimoEventoId } : {}),
          },
          aoEvento: (evento) => {
            tentativas = 0;
            opcoes.aoEvento(evento);
          },
          aoAtualizarUltimoEvento: (id) => {
            ultimoEventoId = id;
            opcoes.aoAtualizarUltimoEvento?.(id);
          },
          aoReceberRetry: (ms) => {
            retryMs = ms;
          },
        },
        opcoes,
      );
      if (resultado.eventoTerminal) {
        return { eventoTerminal: resultado.eventoTerminal, ...(resultado.ultimoEventoId ? { ultimoEventoId: resultado.ultimoEventoId } : {}) };
      }
      if (resultado.ultimoEventoId) ultimoEventoId = resultado.ultimoEventoId;
    } catch (erro) {
      if (erro instanceof DOMException && erro.name === "AbortError") {
        return {
          erro: new ErroOtimizacao({ tipo: "cancelado", mensagem: "Acompanhamento cancelado." }),
          ...(ultimoEventoId ? { ultimoEventoId } : {}),
        };
      }
      const erroConvertido = erro instanceof ErroOtimizacao ? erro : erroDeRede(erro);
      if (erroConvertido.tipo === "cancelado") {
        return { erro: erroConvertido, ...(ultimoEventoId ? { ultimoEventoId } : {}) };
      }
      if (erroConvertido.tipo !== "rede" && erroConvertido.tipo !== "servidor" && erroConvertido.tipo !== "limite") {
        return { erro: erroConvertido, ...(ultimoEventoId ? { ultimoEventoId } : {}) };
      }
      tentativas++;
      if (tentativas > maxTentativas) {
        return { erro: erroConvertido, ...(ultimoEventoId ? { ultimoEventoId } : {}) };
      }
      opcoes.aoMudarConexao?.(erroConvertido.tipo === "rede" ? "offline" : "reconectando");
    }
    const espera = opcoes.signal?.aborted ? 0 : retryMs;
    if (espera > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, espera);
        opcoes.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    }
  }
  return {
    erro: new ErroOtimizacao({ tipo: "cancelado", mensagem: "Acompanhamento cancelado." }),
    ...(ultimoEventoId ? { ultimoEventoId } : {}),
  };
}

export type ResultadoRetomada =
  | { estado: "terminal"; situacao: string; resultado?: ResultadoOtimizacao; codigoErro?: string; evento: ProgressoOtimizacao }
  | { estado: "ativo"; snapshot: SnapshotOtimizacao };

/** Consulta o snapshot para retomada mobile sem perder o stream nem o resultado concluído. */
export async function verificarRetomada(
  referencia: Pick<ReferenciaOtimizacaoAtiva, "idOtimizacao" | "tokenAcesso">,
  opcoes?: OpcoesCliente,
): Promise<ResultadoRetomada> {
  const snapshot = await consultarSnapshot(referencia, opcoes);
  const terminal = snapshot.situacao === "concluido" || snapshot.situacao === "cancelado" || snapshot.situacao === "tempo_esgotado" || snapshot.situacao === "erro";
  if (terminal) {
    return {
      estado: "terminal",
      situacao: snapshot.situacao,
      ...(snapshot.resultado ? { resultado: snapshot.resultado } : {}),
      ...(snapshot.codigoErro ? { codigoErro: snapshot.codigoErro } : {}),
      evento: {
        ...(snapshot.ultimoProgresso ? { ...snapshot.ultimoProgresso } : {}),
        evento: snapshot.situacao,
        idOtimizacao: snapshot.idOtimizacao,
        situacao: snapshot.situacao,
        ...(snapshot.resultado ? { resultado: snapshot.resultado } : {}),
        ...(snapshot.codigoErro ? { codigoErro: snapshot.codigoErro } : {}),
      },
    };
  }
  return { estado: "ativo", snapshot };
}
