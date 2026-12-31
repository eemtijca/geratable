// O cliente da ApiWeb: token só em cabeçalho, recusas em português e eventos lidos por `fetch`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import {
  abrirEventos,
  consultarOtimizacao,
  criarOtimizacao,
  esquecerReferencia,
  guardarReferencia,
  lerReferencia,
  pedirParada,
} from "../servicos/cliente-otimizacao";
import { ARQUIVOS_CENARIOS, lerProjetoCenario } from "./auxiliares";
import { REFERENCIA, armazenamentoFalso, armazenamentoNegado, json, sse } from "./auxiliaresOtimizacao";
import { lerResultadoMotor } from "./auxiliaresGrade";

const { signal } = new AbortController();
const projeto = lerProjetoCenario(ARQUIVOS_CENARIOS[0]);
const idCenario = projeto.cenarios[0]!.id;
const servidor = vi.fn<typeof fetch>();
const pedidos = () =>
  servidor.mock.calls.map(([url, opcoes]) => ({
    url: String(url),
    metodo: opcoes?.method ?? "GET",
    cabecalhos: opcoes?.headers as Record<string, string>,
    corpo: opcoes?.body,
  }));

beforeEach(() => {
  servidor.mockReset();
  vi.stubGlobal("fetch", servidor);
  vi.stubGlobal("sessionStorage", armazenamentoFalso());
  vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.teste/");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function lerTudo(ultimoId?: string) {
  const mensagens = [];
  for await (const mensagem of abrirEventos(REFERENCIA, ultimoId, signal)) mensagens.push(mensagem);
  return mensagens;
}

describe("pedidos", () => {
  it("envia só o recorte do cenário", async () => {
    servidor.mockResolvedValue(json({ idOtimizacao: "abc", tokenAcesso: "segredo", situacao: "na_fila", urls: {} }, 202));
    expect(await criarOtimizacao(projeto, idCenario)).toEqual({ idOtimizacao: "abc", tokenAcesso: "segredo" });
    const [pedido] = pedidos();
    expect(pedido).toMatchObject({ url: "https://api.teste/api/otimizacoes", metodo: "POST" });
    expect(JSON.parse(String(pedido!.corpo))).toEqual(projetarRequisicaoOtimizacao(projeto, idCenario));
  });

  it("leva o token no cabeçalho, e nunca na URL", async () => {
    servidor.mockImplementation(async (url) =>
      String(url).endsWith("/eventos") ? sse("") : json({ situacao: "executando" }),
    );
    await consultarOtimizacao(REFERENCIA, signal);
    await lerTudo();
    await pedirParada(REFERENCIA);
    const base = `https://api.teste/api/otimizacoes/${REFERENCIA.idOtimizacao}`;
    expect(pedidos().map(({ url, metodo }) => [metodo, url])).toEqual([
      ["GET", base],
      ["GET", `${base}/eventos`],
      ["POST", `${base}/parar`],
    ]);
    for (const { cabecalhos } of pedidos()) expect(cabecalhos["X-Token-Otimizacao"]).toBe(REFERENCIA.tokenAcesso);
  });

  it("retoma a primeira proposta e a parada solicitada pela situação atual", async () => {
    servidor.mockResolvedValue(json({ situacao: "executando", paradaSolicitada: true,
      ultimoProgresso: { evento: "progresso", numeroSolucao: 1, objetivo: 23 } }));
    expect(await consultarOtimizacao(REFERENCIA, signal)).toEqual({ evento: "parando", numeroSolucao: 1, objetivo: 23 });
  });

  it("conta a situação de agora como um evento", async () => {
    const resultado = lerResultadoMotor(1);
    servidor.mockResolvedValue(json({ idOtimizacao: "abc", situacao: "concluido", paradaSolicitada: false, resultado }));
    expect(await consultarOtimizacao(REFERENCIA, signal)).toEqual({ evento: "concluido", resultado });
  });
});

describe("recusas", () => {
  const recusar = (status: number, corpo: unknown = {}, cabecalhos = {}) => {
    servidor.mockImplementation(async () => json(corpo, status, cabecalhos));
    return expect(criarOtimizacao(projeto, idCenario)).rejects;
  };

  it("explica cada uma, e diz quais podem passar com uma nova tentativa", async () => {
    await recusar(400, { mensagem: "Excede os tetos.", problemas: ["turmas: máximo 60"] }).toMatchObject({
      message: "Excede os tetos.",
      problemas: ["turmas: máximo 60"],
      passageiro: false,
    });
    await recusar(401).toMatchObject({ message: expect.stringContaining("15 minutos"), passageiro: false });
    await recusar(404).toMatchObject({ message: expect.stringContaining("15 minutos"), passageiro: false });
    await recusar(413).toMatchObject({ message: expect.stringContaining("2 MB"), passageiro: false });
    await recusar(500, "<html>").toMatchObject({ message: expect.stringContaining("erro interno"), passageiro: true });
  });

  it("deixa a espera à parte da mensagem, para a tela contar os segundos", async () => {
    await recusar(429, {}, { "Retry-After": "75" }).toMatchObject({
      message: expect.not.stringMatching(/\d/),
      esperaSegundos: 75,
      passageiro: true,
    });
    await recusar(429).toMatchObject({ esperaSegundos: undefined });
  });

  it("trata como falta de conexão a rede caída e a página de entrada que responde no lugar do servidor", async () => {
    const semConexao = { message: expect.stringContaining("precisa de conexão com o servidor"), passageiro: true };
    vi.stubGlobal("navigator", { onLine: false });
    await expect(criarOtimizacao(projeto, idCenario)).rejects.toMatchObject(semConexao);
    expect(servidor).not.toHaveBeenCalled();
    vi.stubGlobal("navigator", { onLine: true });
    servidor.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(criarOtimizacao(projeto, idCenario)).rejects.toMatchObject(semConexao);
    servidor.mockResolvedValueOnce(new Response("<html>Aceite os termos</html>"));
    await expect(criarOtimizacao(projeto, idCenario)).rejects.toMatchObject(semConexao);
  });
});

describe("eventos", () => {
  it("lê identificador, espera e dados, com pedaços cortados em qualquer ponto", async () => {
    servidor.mockResolvedValue(
      sse(
        "retry: 1200\n\n: heartbeat\n\n" +
          'id: 7-0\r\nevent: progresso\r\ndata: {"evento":"progresso","numeroSolucao":2,"desconhecido":"ação"}\r\n\r\n' +
          'id: 8-0\nevent: progresso\ndata: {"evento":"progres',
        3,
      ),
    );
    const mensagens = await lerTudo("6-0");
    expect(pedidos()[0]!.cabecalhos["Last-Event-ID"]).toBe("6-0");
    expect(mensagens.map(({ retry }) => retry)).toEqual(["1200", undefined, undefined]);
    // O evento que a conexão cortou no meio fica de fora: o servidor o reenvia a partir do último inteiro.
    expect(mensagens.flatMap(({ id, evento }) => (evento ? [[id, evento]] : []))).toEqual([
      ["7-0", { evento: "progresso", numeroSolucao: 2 }],
    ]);
  });

  it("trata a conexão que cai no meio como falta de conexão", async () => {
    const corpo = new ReadableStream({ start: (controle) => controle.error(new TypeError("network error")) });
    servidor.mockResolvedValue(new Response(corpo));
    await expect(lerTudo()).rejects.toMatchObject({ passageiro: true });
  });
});

describe("referência da otimização em andamento", () => {
  it("fica na aba até alguém a esquecer", () => {
    expect(lerReferencia()).toBeNull();
    guardarReferencia(REFERENCIA);
    expect(lerReferencia()).toEqual(REFERENCIA);
    esquecerReferencia();
    expect(lerReferencia()).toBeNull();
  });

  it("faz de conta que não há nenhuma quando o navegador nega o armazenamento ou o que está nele não se lê", () => {
    vi.stubGlobal("sessionStorage", armazenamentoNegado());
    expect(() => guardarReferencia(REFERENCIA)).not.toThrow();
    expect(() => esquecerReferencia()).not.toThrow();
    expect(lerReferencia()).toBeNull();
    for (const guardado of ["{", "[]", JSON.stringify({ ...REFERENCIA, tokenAcesso: undefined })]) {
      vi.stubGlobal("sessionStorage", { getItem: () => guardado });
      expect(lerReferencia()).toBeNull();
    }
  });
});
