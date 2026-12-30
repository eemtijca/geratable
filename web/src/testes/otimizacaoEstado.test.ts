// O estado da otimização quando o servidor recusa o pedido.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { useOtimizacao } from "../estado/otimizacao";
import { projetoComResultado } from "./auxiliaresGrade";

afterEach(() => vi.unstubAllGlobals());

describe("otimização que não chega a começar", () => {
  it("mostra o erro e não deixa uma “Última otimização” para reabrir", async () => {
    const { projeto } = projetoComResultado(1);
    useArmazenamentoProjeto.setState({ projetoAtivo: projeto, idCenarioAtivo: projeto.cenarios[0]!.id });
    const pedido = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", pedido);
    await useOtimizacao.getState().iniciar();
    expect(pedido).toHaveBeenCalled();
    expect(useOtimizacao.getState()).toMatchObject({ estado: "erro", acompanhamento: null });
    expect(useOtimizacao.getState().erro).not.toBeNull();
  });
});
