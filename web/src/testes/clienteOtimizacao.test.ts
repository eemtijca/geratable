// Testes do cliente HTTP/SSE seguro: cabeçalho, nunca query string, reconexão e retomada.
import { describe, expect, it, vi } from "vitest";
import { ARQUIVOS_CENARIOS, lerProjetoCenario } from "./auxiliares";
import { lerResultadoMotor } from "./auxiliaresGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import {
  CHAVE_SESSAO_OTIMIZACAO,
  ErroOtimizacao,
  abrirStreamEventos,
  acompanharOtimizacao,
  calcularTamanhoUtf8,
  consultarSnapshot,
  criarOtimizacao,
  criarReferenciaOtimizacao,
  interpretarRetryAfter,
  lerFluxoSse,
  lerReferenciaOtimizacao,
  limparReferenciaOtimizacao,
  pararOtimizacao,
  prepararRequisicaoOtimizacao,
  salvarReferenciaOtimizacao,
  verificarRetomada,
  type ImplementacaoFetch,
  type ProgressoOtimizacao,
} from "../servicos/cliente-otimizacao";

function respostaJson(corpo: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function streamTexto(texto: string, tamanhoPedaco = 11): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(texto);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += tamanhoPedaco) {
        controller.enqueue(bytes.slice(i, i + tamanhoPedaco));
      }
      controller.close();
    },
  });
}

function streamSse(texto: string): Response {
  return new Response(streamTexto(texto), {
    status: 200,
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  });
}

function criarStorageFalso(): Storage {
  const dados = new Map<string, string>();
  return {
    get length() {
      return dados.size;
    },
    clear: () => dados.clear(),
    getItem: (chave) => dados.get(chave) ?? null,
    key: (indice) => [...dados.keys()][indice] ?? null,
    removeItem: (chave) => {
      dados.delete(chave);
    },
    setItem: (chave, valor) => {
      dados.set(chave, valor);
    },
  };
}

const ID = "0123456789abcdef0123456789abcdef";
const TOKEN = "token-secreto-128-bits";

describe("cliente HTTP de otimização", () => {
  it("projeta o cenário ativo, envia POST e valida o tamanho UTF-8", async () => {
    const projeto = lerProjetoCenario(ARQUIVOS_CENARIOS[0]);
    const idCenario = projeto.cenarios[0]!.id;
    const chamadas: { url: string; init?: RequestInit }[] = [];
    const fetchFalso: ImplementacaoFetch = async (url, init) => {
      chamadas.push({ url: String(url), ...(init ? { init } : {}) });
      return respostaJson(
        {
          idOtimizacao: ID,
          tokenAcesso: TOKEN,
          situacao: "na_fila",
          posicaoFila: 1,
          tempoEstimadoEsperaSegundos: 42,
          urls: {
            eventos: `/api/otimizacoes/${ID}/eventos`,
            consulta: `/api/otimizacoes/${ID}`,
            parada: `/api/otimizacoes/${ID}/parar`,
          },
        },
        202,
      );
    };
    const resposta = await criarOtimizacao(
      { projeto, idCenario },
      { fetchImpl: fetchFalso, baseUrl: "https://api.teste/" },
    );
    expect(resposta.criacao.idOtimizacao).toBe(ID);
    expect(resposta.criacao.tokenAcesso).toBe(TOKEN);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe("https://api.teste/api/otimizacoes");
    expect(chamadas[0]!.url).not.toContain(TOKEN);
    expect(chamadas[0]!.init?.method).toBe("POST");
    expect(JSON.parse(String(chamadas[0]!.init?.body))).toEqual(
      projetarRequisicaoOtimizacao(projeto, idCenario),
    );
    expect(resposta.bytes).toBe(calcularTamanhoUtf8(String(chamadas[0]!.init?.body)));
    expect(resposta.bytes).toBeLessThan(2 * 1024 * 1024);
  });

  it("mapeia 400, 401, 404, 413, 429 e falha de rede para mensagens amigáveis", async () => {
    const projeto = lerProjetoCenario(ARQUIVOS_CENARIOS[0]);
    const idCenario = projeto.cenarios[0]!.id;
    const casos: { status: number; corpo: unknown; headers?: Record<string, string>; tipo: string; trecho: string }[] = [
      {
        status: 400,
        corpo: { codigo: "limite_semantico_excedido", mensagem: "A requisição excede os tetos.", problemas: ["turmas: máximo 60"] },
        tipo: "validacao",
        trecho: "tetos",
      },
      { status: 401, corpo: { codigo: "token_invalido", mensagem: "x" }, tipo: "sessao", trecho: "15 minutos" },
      { status: 404, corpo: { codigo: "otimizacao_nao_encontrada", mensagem: "x" }, tipo: "sessao", trecho: "15 minutos" },
      { status: 413, corpo: { codigo: "payload_muito_grande", mensagem: "x" }, tipo: "payload", trecho: "2 MB" },
      {
        status: 429,
        corpo: { codigo: "limite_abuso", mensagem: "x" },
        headers: { "Retry-After": "75" },
        tipo: "limite",
        trecho: "fila de otimização",
      },
    ];
    for (const caso of casos) {
      const fetchFalso: ImplementacaoFetch = async () =>
        respostaJson(caso.corpo, caso.status, caso.headers ?? {});
      await expect(
        criarOtimizacao({ projeto, idCenario }, { fetchImpl: fetchFalso }),
      ).rejects.toMatchObject({ name: "ErroOtimizacao", tipo: caso.tipo });
      try {
        await criarOtimizacao({ projeto, idCenario }, { fetchImpl: fetchFalso });
      } catch (erro) {
        expect(erro).toBeInstanceOf(ErroOtimizacao);
        expect((erro as ErroOtimizacao).message).toContain(caso.trecho);
      }
    }
    // O painel lista os problemas e conta os segundos ao lado da mensagem: ela não repete nenhum dos dois.
    await expect(
      criarOtimizacao({ projeto, idCenario }, { fetchImpl: async () => respostaJson(casos[0]!.corpo, 400) }),
    ).rejects.toMatchObject({ message: "A requisição excede os tetos.", problemas: ["turmas: máximo 60"] });
    await expect(
      criarOtimizacao({ projeto, idCenario }, { fetchImpl: async () => respostaJson(casos[4]!.corpo, 429, casos[4]!.headers) }),
    ).rejects.toMatchObject({ message: expect.not.stringMatching(/\d/), retryAfterSegundos: 75 });
    await expect(
      criarOtimizacao({ projeto, idCenario }, { fetchImpl: async () => respostaJson(casos[4]!.corpo, 429) }),
    ).rejects.toMatchObject({ message: expect.stringContaining("Aguarde um pouco") });
    const fetchRede: ImplementacaoFetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await expect(criarOtimizacao({ projeto, idCenario }, { fetchImpl: fetchRede })).rejects.toMatchObject({
      tipo: "rede",
    });
    const projetoInvalido = { ...projeto, versaoEsquema: 99 };
    expect(() => prepararRequisicaoOtimizacao(projetoInvalido, idCenario)).toThrow(ErroOtimizacao);
  });

  it("interpreta Retry-After em segundos e em data HTTP", () => {
    expect(interpretarRetryAfter("120")).toBe(120);
    expect(interpretarRetryAfter("0")).toBe(0);
    const agora = Date.parse("2026-12-28T12:00:00Z");
    expect(interpretarRetryAfter("Mon, 28 Dec 2026 12:01:30 GMT", agora)).toBe(90);
    expect(interpretarRetryAfter("inválido")).toBeUndefined();
    expect(interpretarRetryAfter(null)).toBeUndefined();
  });
});

describe("stream SSE via fetch e recuperação", () => {
  it("envia token somente no cabeçalho, aceita Last-Event-ID e entrega resultado terminal", async () => {
    const resultado = lerResultadoMotor(1);
    const texto =
      `retry: 1200\n\n` +
      `: heartbeat\n\n` +
      `id: 1-0\nevent: na_fila\ndata: {"evento":"na_fila","idOtimizacao":"${ID}","situacao":"na_fila","posicaoFila":2,"tempoEstimadoEsperaSegundos":30}\n\n` +
      `id: 2-0\nevent: progresso\ndata: {"evento":"progresso","idOtimizacao":"${ID}","situacao":"executando","tempoMs":150,"numeroSolucao":1,"objetivo":900,"melhorLimite":800,"folgaRelativa":0.1,"janelasTotais":5,"estagioPerturbacao":1}\n\n` +
      `id: 3-0\nevent: concluido\ndata: ${JSON.stringify({ evento: "concluido", idOtimizacao: ID, situacao: "concluido", resultado })}\n\n`;
    const chamadas: { url: string; init?: RequestInit }[] = [];
    const fetchFalso: ImplementacaoFetch = async (url, init) => {
      chamadas.push({ url: String(url), ...(init ? { init } : {}) });
      return streamSse(texto);
    };
    const eventos: ProgressoOtimizacao[] = [];
    let ultimoId: string | undefined;
    let retryRecebido: number | undefined;
    const retorno = await abrirStreamEventos(
      {
        referencia: { idOtimizacao: ID, tokenAcesso: TOKEN, ultimoEventoId: "0-0" },
        aoEvento: (evento) => eventos.push(evento),
        aoAtualizarUltimoEvento: (id) => {
          ultimoId = id;
        },
        aoReceberRetry: (ms) => {
          retryRecebido = ms;
        },
      },
      { fetchImpl: fetchFalso, baseUrl: "https://api.teste" },
    );
    expect(chamadas).toHaveLength(1);
    const url = chamadas[0]!.url;
    expect(url).toBe(`https://api.teste/api/otimizacoes/${ID}/eventos`);
    expect(url).not.toContain(TOKEN);
    expect(url).not.toContain("?");
    const cabecalhos = chamadas[0]!.init?.headers as Record<string, string>;
    expect(cabecalhos["X-Token-Otimizacao"]).toBe(TOKEN);
    expect(cabecalhos["Last-Event-ID"]).toBe("0-0");
    expect(cabecalhos.Accept).toBe("text/event-stream");
    expect(eventos.map((e) => e.evento)).toEqual(["na_fila", "progresso", "concluido"]);
    expect(eventos[1]!.numeroSolucao).toBe(1);
    expect(eventos[1]!.objetivo).toBe(900);
    expect(retryRecebido).toBe(1200);
    expect(ultimoId).toBe("3-0");
    expect(retorno.ultimoEventoId).toBe("3-0");
    expect(retorno.eventoTerminal?.evento).toBe("concluido");
    expect(retorno.eventoTerminal?.resultado?.status).toBe(resultado.status);
  });

  it("faz parser robusto de chunks divididos, CRLF, comentários e múltiplas linhas de dados", async () => {
    const texto =
      ": comentário\r\n" +
      "id: 10-0\r\nevent: progresso\r\n" +
      'data: {"evento":"progresso",\r\ndata: "tempoMs":10}\r\n\r\n';
    const eventos: { id?: string; evento: string; dados: string }[] = [];
    await lerFluxoSse(streamTexto(texto, 3), (evento) => eventos.push(evento));
    expect(eventos).toHaveLength(1);
    expect(eventos[0]!.id).toBe("10-0");
    expect(eventos[0]!.evento).toBe("progresso");
    expect(JSON.parse(eventos[0]!.dados)).toEqual({ evento: "progresso", tempoMs: 10 });
  });

  it("reconecta automaticamente com Last-Event-ID e retoma até o evento terminal", async () => {
    const primeiro =
      `id: 1-0\nevent: progresso\ndata: {"evento":"progresso","tempoMs":10,"numeroSolucao":1,"objetivo":100,"melhorLimite":90,"folgaRelativa":0.1}\n\n`;
    const segundo =
      `id: 2-0\nevent: concluido\ndata: ${JSON.stringify({ evento: "concluido", situacao: "concluido", resultado: lerResultadoMotor(1) })}\n\n`;
    const cabecalhosRecebidos: Record<string, string>[] = [];
    let chamada = 0;
    const fetchFalso: ImplementacaoFetch = async (_url, init) => {
      cabecalhosRecebidos.push(init?.headers as Record<string, string>);
      chamada++;
      return streamSse(chamada === 1 ? primeiro : segundo);
    };
    const eventos: ProgressoOtimizacao[] = [];
    const atualizados: string[] = [];
    const retorno = await acompanharOtimizacao({
      referencia: { idOtimizacao: ID, tokenAcesso: TOKEN },
      fetchImpl: fetchFalso,
      intervaloReconexaoMs: 0,
      maxTentativas: 3,
      aoEvento: (evento) => eventos.push(evento),
      aoAtualizarUltimoEvento: (id) => atualizados.push(id),
    });
    expect(chamada).toBe(2);
    expect(cabecalhosRecebidos[0]!["Last-Event-ID"]).toBeUndefined();
    expect(cabecalhosRecebidos[1]!["Last-Event-ID"]).toBe("1-0");
    expect(cabecalhosRecebidos.every((c) => c["X-Token-Otimizacao"] === TOKEN)).toBe(true);
    expect(eventos.map((e) => e.evento)).toEqual(["progresso", "concluido"]);
    expect(atualizados).toEqual(["1-0", "2-0"]);
    expect(retorno.eventoTerminal?.resultado?.alocacoes.length).toBeGreaterThan(0);
  });

  it("consulta snapshot e retomada por visibilitychange, aplicando resultado ou mantendo stream ativo", async () => {
    const resultado = lerResultadoMotor(1);
    const chamadas: { url: string; init?: RequestInit }[] = [];
    let modo: "ativo" | "concluido" = "ativo";
    const fetchFalso: ImplementacaoFetch = async (url, init) => {
      chamadas.push({ url: String(url), ...(init ? { init } : {}) });
      if (modo === "ativo") {
        return respostaJson({
          idOtimizacao: ID,
          situacao: "executando",
          ultimoProgresso: {
            evento: "progresso",
            tempoMs: 50,
            numeroSolucao: 2,
            objetivo: 500,
            melhorLimite: 400,
            folgaRelativa: 0.2,
          },
        });
      }
      return respostaJson({ idOtimizacao: ID, situacao: "concluido", resultado });
    };
    const ativo = await verificarRetomada({ idOtimizacao: ID, tokenAcesso: TOKEN }, { fetchImpl: fetchFalso });
    expect(ativo.estado).toBe("ativo");
    if (ativo.estado === "ativo") {
      expect(ativo.snapshot.ultimoProgresso?.numeroSolucao).toBe(2);
      expect(ativo.snapshot.situacao).toBe("executando");
    }
    modo = "concluido";
    const terminal = await verificarRetomada({ idOtimizacao: ID, tokenAcesso: TOKEN }, { fetchImpl: fetchFalso });
    expect(terminal.estado).toBe("terminal");
    if (terminal.estado === "terminal") {
      expect(terminal.resultado?.status).toBe(resultado.status);
      expect(terminal.evento.evento).toBe("concluido");
    }
    expect(chamadas).toHaveLength(2);
    for (const chamada of chamadas) {
      expect(chamada.url).toContain(`/api/otimizacoes/${ID}`);
      expect(chamada.url).not.toContain(TOKEN);
      expect(chamada.url).not.toContain("?");
      expect((chamada.init?.headers as Record<string, string>)["X-Token-Otimizacao"]).toBe(TOKEN);
    }
    const snapshot = await consultarSnapshot({ idOtimizacao: ID, tokenAcesso: TOKEN }, { fetchImpl: fetchFalso });
    expect(snapshot.resultado?.status).toBe(resultado.status);
  });

  it("solicita parada graciosa por POST com token no cabeçalho e sem token na URL", async () => {
    let capturado: { url: string; init?: RequestInit } | null = null;
    const fetchFalso: ImplementacaoFetch = async (url, init) => {
      capturado = { url: String(url), ...(init ? { init } : {}) };
      return respostaJson({ idOtimizacao: ID, situacao: "cancelado", paradaSolicitada: true }, 202);
    };
    const resposta = await pararOtimizacao(
      { idOtimizacao: ID, tokenAcesso: TOKEN },
      { fetchImpl: fetchFalso, baseUrl: "http://localhost:8080" },
    );
    expect(resposta.paradaSolicitada).toBe(true);
    expect(capturado).not.toBeNull();
    expect(capturado!.url).toBe(`http://localhost:8080/api/otimizacoes/${ID}/parar`);
    expect(capturado!.url).not.toContain(TOKEN);
    expect(capturado!.init?.method).toBe("POST");
    expect((capturado!.init?.headers as Record<string, string>)["X-Token-Otimizacao"]).toBe(TOKEN);
  });

  it("persiste referência efêmera por no máximo 15 minutos e limpa ao expirar ou concluir", () => {
    const storage = criarStorageFalso();
    const agora = Date.parse("2026-12-28T12:00:00Z");
    const referencia = criarReferenciaOtimizacao(
      {
        idOtimizacao: ID,
        tokenAcesso: TOKEN,
        situacao: "na_fila",
        urls: { eventos: "", consulta: "", parada: "" },
      },
      "projeto_1",
      "cenario_1",
      agora,
    );
    expect(referencia.expiraEm - referencia.criadoEm).toBe(15 * 60 * 1000);
    salvarReferenciaOtimizacao(storage, referencia);
    expect(storage.getItem(CHAVE_SESSAO_OTIMIZACAO)).toContain(ID);
    expect(storage.getItem(CHAVE_SESSAO_OTIMIZACAO)).toContain(TOKEN);
    expect(lerReferenciaOtimizacao(storage, agora + 1000)?.idOtimizacao).toBe(ID);
    expect(lerReferenciaOtimizacao(storage, agora + 15 * 60 * 1000)).toBeNull();
    expect(storage.getItem(CHAVE_SESSAO_OTIMIZACAO)).toBeNull();
    salvarReferenciaOtimizacao(storage, referencia);
    limparReferenciaOtimizacao(storage);
    expect(lerReferenciaOtimizacao(storage, agora)).toBeNull();
    storage.setItem(CHAVE_SESSAO_OTIMIZACAO, "{inválido");
    expect(lerReferenciaOtimizacao(storage, agora)).toBeNull();
    expect(storage.getItem(CHAVE_SESSAO_OTIMIZACAO)).toBeNull();
  });

  it("trata 401 no snapshot como sessão expirada", async () => {
    const fetchFalso = vi.fn(async () => respostaJson({ codigo: "token_invalido", mensagem: "x" }, 401));
    await expect(
      consultarSnapshot({ idOtimizacao: ID, tokenAcesso: TOKEN }, { fetchImpl: fetchFalso }),
    ).rejects.toMatchObject({ tipo: "sessao", status: 401 });
  });
});
