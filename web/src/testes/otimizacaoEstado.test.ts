// A otimização do pedido ao fim: o que o painel mostra, o que entra no projeto e o que sobrevive a uma queda.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { ResultadoOtimizacao } from "../contratos/resultado";
import { projetoComResultado } from "./auxiliaresGrade";
import { armazenamentoFalso, json, sse } from "./auxiliaresOtimizacao";

type Estado = typeof import("../estado/otimizacao");
let estado: Estado;
let projeto: ProjetoGrade;
let resultado: ResultadoOtimizacao;
let guardado: ReturnType<typeof armazenamentoFalso>;
const servidor = vi.fn<typeof fetch>();

const evento = (nome: string, campos: object = {}) => `data: ${JSON.stringify({ evento: nome, ...campos })}\n\n`;
const progresso = (numeroSolucao: number) =>
  `id: ${numeroSolucao}-0\n${evento("progresso", { numeroSolucao, tempoMs: 10, objetivo: 9, melhorLimite: 3, folgaRelativa: 0.6 })}`;
const depois = () => vi.waitFor(() => expect(estado.otimizacaoEmAndamento(estado.useOtimizacao.getState().estado)).toBe(false));

/** Responde a cada conexão com uma resposta da lista; a última se repete. */
function responder(eventos: (() => Response)[], situacao: () => Response = () => json({ situacao: "executando" })) {
  let conexoes = 0;
  servidor.mockImplementation(async (url, opcoes) => {
    if (opcoes?.method === "POST") {
      return String(url).endsWith("/parar") ? json({}) : json({ idOtimizacao: "abc", tokenAcesso: "segredo" }, 202);
    }
    if (!String(url).endsWith("/eventos")) return situacao();
    return eventos[Math.min(conexoes++, eventos.length - 1)]!();
  });
}

async function modulos() {
  const { useArmazenamentoProjeto } = await import("../estado/armazenamento");
  const { useAviso } = await import("../estado/aviso");
  const { useInterfaceGrade } = await import("../estado/interface-grade");
  return { useArmazenamentoProjeto, useAviso, useInterfaceGrade };
}

beforeEach(async () => {
  vi.resetModules();
  servidor.mockReset();
  guardado = armazenamentoFalso();
  vi.stubGlobal("fetch", servidor);
  vi.stubGlobal("sessionStorage", guardado);
  ({ projeto, resultado } = projetoComResultado(1));
  const semGrade = structuredClone(projeto);
  delete semGrade.cenarios[0]!.resultado;
  const { useArmazenamentoProjeto } = await modulos();
  useArmazenamentoProjeto.setState({ projetoAtivo: semGrade, idCenarioAtivo: semGrade.cenarios[0]!.id });
  estado = await import("../estado/otimizacao");
});
afterEach(() => vi.unstubAllGlobals());

describe("otimização", () => {
  it("volta do último evento quando a conexão cai, e aplica a grade no fim", async () => {
    responder([
      () => sse(`retry: 1\n\n${evento("na_fila", { posicaoFila: 1, tempoEstimadoEsperaSegundos: 30 })}${progresso(1)}`),
      () => json({}, 503),
      () => sse(progresso(2) + evento("concluido", { resultado })),
    ]);
    await estado.iniciarOtimizacao();
    await depois();
    const conexoes = servidor.mock.calls.filter(([url]) => String(url).endsWith("/eventos"));
    expect(conexoes.map(([, opcoes]) => (opcoes?.headers as Record<string, string>)["Last-Event-ID"])).toEqual([
      undefined,
      "1-0",
      "1-0",
    ]);
    const { eventos, ...final } = estado.useOtimizacao.getState();
    expect(final).toMatchObject({ estado: "concluida", semContato: false, erro: null });
    expect(eventos.flatMap(({ numeroSolucao }) => numeroSolucao ?? [])).toEqual([1, 2]);
    const { useArmazenamentoProjeto, useAviso, useInterfaceGrade } = await modulos();
    expect(useInterfaceGrade.getState().painelOtimizadorAberto).toBe(false);
    const aplicado = useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!.resultado!;
    expect(aplicado.alocacoes).toHaveLength(resultado.alocacoes.length);
    expect(useAviso.getState().aviso).toMatchObject({ tipo: "sucesso", texto: "Otimização concluída e aplicada." });
    expect(guardado.getItem("geratable:otimizacao-ativa")).toBeNull();
  });

  it("recebe pela situação atual a grade que ficou pronta com a página fechada", async () => {
    const criadoEm = Date.now();
    guardado.setItem(
      "geratable:otimizacao-ativa",
      JSON.stringify({ idOtimizacao: "abc", tokenAcesso: "segredo", idProjeto: projeto.projeto.id, idCenario: projeto.cenarios[0]!.id, criadoEm }),
    );
    responder([], () => json({ situacao: "concluido", resultado }));
    await estado.retomarOtimizacao();
    expect(estado.useOtimizacao.getState()).toMatchObject({
      estado: "concluida",
      origem: { idProjeto: projeto.projeto.id, nomeCenario: projeto.cenarios[0]!.nome, iniciadaEm: criadoEm },
    });
    const { useArmazenamentoProjeto } = await modulos();
    expect(useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!.resultado).toBeDefined();
  });

  it("guarda o resultado para quando o projeto voltar, se outro estiver aberto", async () => {
    responder([() => sse(evento("concluido", { resultado }))]);
    const { useArmazenamentoProjeto, useAviso } = await modulos();
    const { projetoAtivo: original } = useArmazenamentoProjeto.getState();
    const outro = structuredClone(original!);
    outro.projeto.id = "outro_projeto";
    const pedido = estado.iniciarOtimizacao();
    useArmazenamentoProjeto.setState({ projetoAtivo: outro });
    await pedido;
    await depois();
    expect(estado.useOtimizacao.getState().estado).toBe("ocioso");
    expect(useAviso.getState().aviso?.texto).toContain("Volte ao projeto dela");
    await estado.retomarOtimizacao();
    expect(useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!.resultado).toBeUndefined();

    useArmazenamentoProjeto.setState({ projetoAtivo: original });
    responder([], () => json({ situacao: "concluido", resultado }));
    await estado.retomarOtimizacao();
    expect(useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!.resultado).toBeDefined();
  });

  it("não insiste quando o servidor já não tem a otimização", async () => {
    responder([() => json({}, 404)]);
    await estado.iniciarOtimizacao();
    await depois();
    expect(servidor.mock.calls.filter(([url]) => String(url).endsWith("/eventos"))).toHaveLength(1);
    expect(estado.useOtimizacao.getState()).toMatchObject({
      estado: "erro",
      erro: { message: expect.stringContaining("não está mais no servidor") },
    });
    // Com o painel aberto, a falha aparece nele e não se repete no aviso.
    const { useAviso, useInterfaceGrade } = await modulos();
    expect(useInterfaceGrade.getState().painelOtimizadorAberto).toBe(true);
    expect(useAviso.getState().aviso).toBeNull();
  });

  it("recusada, mostra o erro e não deixa uma “Última otimização” para reabrir", async () => {
    servidor.mockResolvedValue(json({}, 500));
    await estado.iniciarOtimizacao();
    expect(estado.useOtimizacao.getState()).toMatchObject({
      estado: "erro",
      origem: null,
      erro: { message: expect.stringContaining("erro interno") },
    });
  });

  it("parada, usa a melhor grade; sem nenhuma, diz que não encontrou", async () => {
    const parar = async (final: object) => {
      let soltar: (resposta: Response) => void = () => undefined;
      const preso = new Promise<Response>((pronto) => (soltar = pronto));
      responder([]);
      const comum = servidor.getMockImplementation()!;
      servidor.mockImplementation((url, opcoes) => (String(url).endsWith("/eventos") ? preso : comum(url, opcoes)));
      await estado.iniciarOtimizacao();
      await vi.waitFor(() => expect(estado.useOtimizacao.getState().estado).toBe("executando"));
      await estado.pararOtimizacao();
      expect(estado.useOtimizacao.getState().estado).toBe("cancelando");
      soltar(sse(evento("cancelado", final)));
      await depois();
      expect(estado.useOtimizacao.getState().estado).toBe("cancelada");
      return (await modulos()).useAviso.getState().aviso?.texto;
    };
    expect(await parar({})).toBe("A otimização parou antes de encontrar uma grade.");
    expect(await parar({ resultado: { ...resultado, status: "cancelado" } })).toBe(
      "Otimização parada. A melhor grade encontrada foi aplicada.",
    );
  });

  it("volta a oferecer a parada quando o pedido dela não chega", async () => {
    responder([() => new Response(new ReadableStream())]);
    await estado.iniciarOtimizacao();
    await vi.waitFor(() => expect(estado.useOtimizacao.getState().estado).toBe("executando"));
    servidor.mockRejectedValue(new TypeError("Failed to fetch"));
    await estado.pararOtimizacao();
    expect(estado.useOtimizacao.getState()).toMatchObject({
      estado: "executando",
      erro: { message: expect.stringContaining("conexão com o servidor") },
    });
  });
});
