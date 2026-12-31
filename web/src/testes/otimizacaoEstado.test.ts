// A otimização do pedido ao fim: o que o painel mostra, o que entra no projeto e o que sobrevive a uma queda.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { ResultadoOtimizacao } from "../contratos/resultado";
import { criarModeloFundamental } from "../dominio/modelos";
import { projetoComResultado } from "./auxiliaresGrade";
import { armazenamentoFalso, armazenamentoNegado, json, sse } from "./auxiliaresOtimizacao";

type Estado = typeof import("../estado/otimizacao");
let estado: Estado;
let projeto: ProjetoGrade;
let resultado: ResultadoOtimizacao;
let guardado: ReturnType<typeof armazenamentoFalso>;
const servidor = vi.fn<typeof fetch>();

const evento = (nome: string, campos: object = {}) => `data: ${JSON.stringify({ evento: nome, ...campos })}\n\n`;
const progresso = (numeroSolucao: number) =>
  `id: ${numeroSolucao}-0\n${evento("progresso", { numeroSolucao, tempoMs: 10, objetivo: 9, melhorLimite: 3, folgaRelativa: 0.6 })}`;
const depois = () =>
  vi.waitFor(() => expect(estado.otimizacaoEmAndamento(estado.useOtimizacao.getState().estado)).toBe(false), 5000);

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

/** Segura os eventos até o teste entregá-los. */
function prenderEventos(situacao = "executando"): (resposta: Response) => void {
  let soltar: (resposta: Response) => void = () => undefined;
  const presos = new Promise<Response>((pronto) => (soltar = pronto));
  responder([], () => json({ situacao }));
  const comum = servidor.getMockImplementation()!;
  servidor.mockImplementation((url, opcoes) => (String(url).endsWith("/eventos") ? presos : comum(url, opcoes)));
  return soltar;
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
afterEach(async () => {
  // O salvamento que este teste deixou agendado não pode cair no meio do seguinte, que usa o mesmo banco.
  await (await modulos()).useArmazenamentoProjeto.getState().salvarAgora();
  vi.unstubAllGlobals();
});

describe("otimização", () => {
  it("mantém a versão atual quando recebe outra e registra o fim por tempo mesmo com aulas pendentes", async () => {
    const { useArmazenamentoProjeto, useAviso } = await modulos();
    responder([() => sse(evento("concluido", { resultado }))]);
    await estado.iniciarOtimizacao();
    await depois();
    const anterior = useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!;
    const parcial = { ...resultado, alocacoes: resultado.alocacoes.slice(1) };
    responder([() => sse(evento("tempo_esgotado", { resultado: parcial }))]);
    await estado.iniciarOtimizacao();
    await depois();
    const { projetoAtivo, idCenarioAtivo, navegacao } = useArmazenamentoProjeto.getState();
    expect(projetoAtivo!.cenarios[0]).toEqual(anterior);
    expect(idCenarioAtivo).toBe(anterior.id);
    expect(navegacao.idProposta).toBe(projetoAtivo!.cenarios.at(-1)!.id);
    expect(navegacao.idProposta).not.toBe(idCenarioAtivo);
    expect(projetoAtivo!.cenarios.at(-1)!.resultado!.alocacoes).toEqual(parcial.alocacoes);
    expect(estado.useOtimizacao.getState()).toMatchObject({ fim: "tempo", situacao: "incompleta" });
    expect(useAviso.getState().aviso?.tipo).toBe("atencao");
  });

  it("não envia um rascunho para a geração", async () => {
    const { useArmazenamentoProjeto } = await modulos();
    await useArmazenamentoProjeto.getState().iniciarRascunho();
    await estado.iniciarOtimizacao();
    expect(servidor).not.toHaveBeenCalled();
  });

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
    expect(useAviso.getState().aviso).toMatchObject({ tipo: "sucesso", texto: "Seus horários estão prontos." });
    expect(guardado.getItem("geratable:otimizacao-ativa")).toBeNull();
  });

  it("aplica a grade mesmo quando o navegador nega o armazenamento da aba", async () => {
    vi.stubGlobal("sessionStorage", armazenamentoNegado());
    await expect(estado.retomarOtimizacao()).resolves.toBeUndefined();
    responder([() => sse(progresso(1) + evento("concluido", { resultado }))]);
    await estado.iniciarOtimizacao();
    await depois();
    expect(estado.useOtimizacao.getState()).toMatchObject({ estado: "concluida", erro: null });
    const { useArmazenamentoProjeto } = await modulos();
    const aplicado = useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!.resultado!;
    expect(aplicado.alocacoes).toHaveLength(resultado.alocacoes.length);
  });

  it("recebe pela situação atual a grade que ficou pronta com a página fechada", async () => {
    const [cenario] = projeto.cenarios;
    const origem = { idProjeto: projeto.projeto.id, nomeEscola: "Escola", idCenario: cenario!.id, nomeCenario: cenario!.nome, criadoEm: 1 };
    guardado.setItem("geratable:otimizacao-ativa", JSON.stringify({ idOtimizacao: "abc", tokenAcesso: "segredo", ...origem }));
    responder([], () => json({ situacao: "concluido", resultado }));
    await estado.retomarOtimizacao();
    expect(estado.useOtimizacao.getState()).toMatchObject({ estado: "concluida", origem });
    const { useArmazenamentoProjeto } = await modulos();
    expect(useArmazenamentoProjeto.getState().projetoAtivo!.cenarios[0]!.resultado).toBeDefined();
  });

  it("leva a grade ao projeto dela, mesmo com outro aberto", async () => {
    const { useArmazenamentoProjeto, useAviso } = await modulos();
    const { criarProjeto, obterProjetoLocal, abrirProjeto } = useArmazenamentoProjeto.getState();
    const dono = await criarProjeto(useArmazenamentoProjeto.getState().projetoAtivo!);
    const soltar = prenderEventos();
    await estado.iniciarOtimizacao();
    const outro = await criarProjeto(criarModeloFundamental());
    soltar(sse(evento("concluido", { resultado })));
    await depois();
    expect(useAviso.getState().aviso).toMatchObject({
      tipo: "sucesso",
      texto: `${projeto.projeto.nomeEscola}: Seus horários estão prontos.`,
    });
    expect((await obterProjetoLocal(dono))!.cenarios[0]!.resultado!.alocacoes).toHaveLength(resultado.alocacoes.length);
    const { projetoAtivo } = useArmazenamentoProjeto.getState();
    expect(projetoAtivo!.projeto.id).toBe(outro);
    expect(projetoAtivo!.cenarios[0]!.resultado).toBeUndefined();
    await abrirProjeto(dono);
    expect(useArmazenamentoProjeto.getState().edicoesSemBackup).toBe(1);
  });

  it("não perde a grade que chega no meio de uma troca de projeto", async () => {
    const { useArmazenamentoProjeto } = await modulos();
    const { criarProjeto, guardarResultado, obterProjetoLocal } = useArmazenamentoProjeto.getState();
    const dono = await criarProjeto(useArmazenamentoProjeto.getState().projetoAtivo!);
    const chegada = guardarResultado(dono, projeto.cenarios[0]!.id, resultado);
    await criarProjeto(criarModeloFundamental());
    expect(await chegada).toMatchObject({ ok: true, aviso: null, situacao: "completa", separada: false });
    expect((await obterProjetoLocal(dono))!.cenarios[0]!.resultado).toBeDefined();
  });

  it("deixa de lado a grade de um projeto que foi excluído", async () => {
    const { useArmazenamentoProjeto, useAviso } = await modulos();
    const dono = await useArmazenamentoProjeto.getState().criarProjeto(useArmazenamentoProjeto.getState().projetoAtivo!);
    const soltar = prenderEventos();
    await estado.iniciarOtimizacao();
    await useArmazenamentoProjeto.getState().excluirProjeto(dono);
    soltar(sse(evento("concluido", { resultado })));
    await depois();
    expect(estado.useOtimizacao.getState().estado).toBe("ocioso");
    expect(useAviso.getState().aviso).toBeNull();
    expect(await useArmazenamentoProjeto.getState().obterProjetoLocal(dono)).toBeNull();
  });

  it("diz o que não coube mais na grade quando o cadastro mudou durante a otimização", async () => {
    const { useArmazenamentoProjeto, useAviso } = await modulos();
    const soltar = prenderEventos();
    await estado.iniciarOtimizacao();
    const edicao = useArmazenamentoProjeto.getState().alterarProjeto((rascunho) => void rascunho.matrizCurricular.pop());
    expect(edicao).toEqual({ ok: true, aviso: null });
    soltar(sse(evento("concluido", { resultado })));
    await depois();
    expect(useAviso.getState().aviso).toMatchObject({
      tipo: "atencao",
      texto: expect.stringMatching(/.+ da grade\.$/),
    });
  });

  it("desiste depois de muitas falhas seguidas, e uma resposta recomeça a conta", async () => {
    const falhas = (quantas: number) => Array.from({ length: quantas }, () => () => json({}, 503));
    responder([() => sse("retry: 1\n\n"), ...falhas(200), () => sse(progresso(1)), ...falhas(301)]);
    await estado.iniciarOtimizacao();
    await depois();
    expect(servidor.mock.calls.filter(([url]) => String(url).endsWith("/eventos"))).toHaveLength(1 + 200 + 1 + 301);
    expect(estado.useOtimizacao.getState()).toMatchObject({ estado: "erro", erro: { passageiro: true } });
    expect(guardado.getItem("geratable:otimizacao-ativa")).toBeNull();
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

  it("aguarda o prazo informado pelo servidor antes de enviar outro pedido", async () => {
    servidor.mockResolvedValue(new Response("{}", { status: 429, headers: { "Retry-After": "30" } }));
    await estado.iniciarOtimizacao();
    expect(estado.useOtimizacao.getState().erro).toMatchObject({ motivo: "ocupado", esperaSegundos: 30 });
    await estado.iniciarOtimizacao();
    expect(servidor).toHaveBeenCalledTimes(1);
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

  it("cancela na fila sem gerar horários nem deixar pedido para retomar", async () => {
    const { useArmazenamentoProjeto, useAviso } = await modulos();
    const antes = useArmazenamentoProjeto.getState().projetoAtivo;
    const soltar = prenderEventos("na_fila");
    await estado.iniciarOtimizacao();
    await vi.waitFor(() => expect(estado.useOtimizacao.getState().estado).toBe("enfileirada"));
    await estado.pararOtimizacao();
    await estado.pararOtimizacao();
    expect(servidor.mock.calls.filter(([url]) => String(url).endsWith("/parar"))).toHaveLength(1);
    soltar(sse(evento("cancelado", { codigoErro: "cancelado_na_fila" })));
    await depois();
    expect(useAviso.getState().aviso?.texto).toBe("Pedido cancelado na fila.");
    expect(guardado.getItem("geratable:otimizacao-ativa")).toBeNull();
    expect(useArmazenamentoProjeto.getState().projetoAtivo).toBe(antes);
  });

  it("parada, usa a melhor grade; sem nenhuma, diz que não encontrou", async () => {
    const parar = async (final: object) => {
      const soltar = prenderEventos();
      await estado.iniciarOtimizacao();
      await vi.waitFor(() => expect(estado.useOtimizacao.getState().estado).toBe("executando"));
      await estado.pararOtimizacao();
      expect(estado.useOtimizacao.getState().estado).toBe("cancelando");
      soltar(sse(evento("cancelado", final)));
      await depois();
      expect(estado.useOtimizacao.getState().estado).toBe("cancelada");
      return (await modulos()).useAviso.getState().aviso?.texto;
    };
    expect(await parar({})).toBe("A geração parou sem uma proposta.");
    expect(await parar({ resultado: { ...resultado, status: "cancelado" } })).toBe(
      "Você pediu para parar. Guardamos a melhor proposta encontrada até aquele momento.",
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
