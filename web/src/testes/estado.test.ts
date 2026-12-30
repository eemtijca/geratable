// Testes Local-First: auto-save no IndexedDB, restauração, undo/redo e .grade.json.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { novasTurmas } from "../dominio/cadastros";
import { eventosCopiados } from "../dominio/matriz";
import { criarModeloFundamental } from "../dominio/modelos";
import { criarArmazenamentoProjeto } from "../estado/armazenamento";
import { criarRepositorioLocal } from "../servicos/banco-local";
import { arquivoDoProjeto, lerProjetoGrade } from "../servicos/arquivo-grade";
import { projetoGradeSchema } from "../contratos/indice";

const dataFixa = new Date("2026-02-02T10:00:00-03:00");

function nomeBancoUnico(sufixo: string): string {
  return `geratable-teste-${sufixo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe("estado Local-First com IndexedDB e Zundo", () => {
  it("salva automaticamente, restaura o projeto ativo e mantém múltiplos projetos", async () => {
    const nome = nomeBancoUnico("autosave");
    const repo = criarRepositorioLocal(nome);
    const store = criarArmazenamentoProjeto(repo, 5);
    await store.getState().carregarInicial();
    expect(store.getState().carregado).toBe(true);
    const base = criarModeloFundamental(dataFixa);
    const id1 = await store.getState().criarProjeto(base);
    const copia = criarModeloFundamental(dataFixa);
    copia.projeto.nomeEscola = "Outra escola";
    const id2 = await store.getState().criarProjeto(copia);
    expect(id1).not.toBe(id2);
    await store.getState().abrirProjeto(id1);
    store.getState().alterarProjeto((rascunho) => {
      rascunho.projeto.nomeEscola = "Escola Editada";
    });
    expect(store.getState().salvamento).toBe("salvando");
    await store.getState().salvarAgora();
    expect(store.getState().salvamento).toBe("salvo");
    expect(store.getState().projetoAtivo?.projeto.nomeEscola).toBe("Escola Editada");
    repo.fechar();

    const repoRecarga = criarRepositorioLocal(nome);
    const storeRecarga = criarArmazenamentoProjeto(repoRecarga, 5);
    await storeRecarga.getState().carregarInicial();
    expect(storeRecarga.getState().projetos).toHaveLength(2);
    expect(storeRecarga.getState().projetoAtivo?.projeto.id).toBe(id1);
    expect(storeRecarga.getState().projetoAtivo?.projeto.nomeEscola).toBe("Escola Editada");
    const duplicado = await storeRecarga.getState().duplicarProjeto(id1);
    expect(duplicado).toBeTruthy();
    expect((await storeRecarga.getState().projetos).length).toBe(3);
    await storeRecarga.getState().excluirProjeto(id1);
    expect(storeRecarga.getState().projetoAtivo).toBeNull();
    repoRecarga.fechar();
  });

  it("a carga inicial não fecha o projeto aberto enquanto ela lia o banco", async () => {
    const repo = criarRepositorioLocal(nomeBancoUnico("corrida"));
    const store = criarArmazenamentoProjeto(repo, 5);
    const carga = store.getState().carregarInicial();
    const id = await store.getState().criarProjeto(criarModeloFundamental(dataFixa));
    await carga;
    expect(store.getState().carregado).toBe(true);
    expect(store.getState().projetoAtivo?.projeto.id).toBe(id);
    repo.fechar();
  });

  it("desfaz e refaz, um passo por edição, as turmas criadas e a matriz copiada para elas", async () => {
    const repo = criarRepositorioLocal(nomeBancoUnico("undo"));
    const store = criarArmazenamentoProjeto(repo, 5);
    await store.getState().carregarInicial();
    await store.getState().criarProjeto(criarModeloFundamental(dataFixa));
    const projeto = () => store.getState().projetoAtivo!;
    const inicial = structuredClone(projeto());
    const [modelo] = inicial.entidades.turmas;

    store.getState().alterarProjeto((rascunho) => {
      rascunho.entidades.turmas.push(...novasTurmas(rascunho, { ...modelo!, serie: "7º Ano" }, "A, B"));
    });
    expect(projeto().entidades.turmas).toHaveLength(inicial.entidades.turmas.length + 2);
    expect(store.temporal.getState().pastStates).toHaveLength(1);
    store.getState().desfazer();
    expect(projeto().entidades.turmas).toEqual(inicial.entidades.turmas);
    store.getState().refazer();
    expect(projeto().entidades.turmas).toHaveLength(inicial.entidades.turmas.length + 2);
    await store.getState().salvarAgora();
    expect(projetoGradeSchema.safeParse(projeto()).success).toBe(true);

    const antesDaCopia = structuredClone(projeto());
    const novas = antesDaCopia.entidades.turmas.slice(-2).map(({ id }) => id);
    store.getState().alterarProjeto((rascunho) => {
      rascunho.matrizCurricular.push(...eventosCopiados(antesDaCopia, modelo!.id, novas, true).eventos);
    });
    expect(projeto().matrizCurricular.length).toBeGreaterThan(antesDaCopia.matrizCurricular.length);
    expect(store.temporal.getState().pastStates).toHaveLength(2);
    store.getState().desfazer();
    expect(projeto().matrizCurricular).toEqual(antesDaCopia.matrizCurricular);
    repo.fechar();
  });

  it("a troca de projeto não perde a edição que esperava a vez de ser salva", async () => {
    const repo = criarRepositorioLocal(nomeBancoUnico("troca"));
    const store = criarArmazenamentoProjeto(repo, 60_000);
    const primeiro = await store.getState().criarProjeto(criarModeloFundamental(dataFixa));
    const segundo = await store.getState().criarProjeto(criarModeloFundamental(dataFixa));
    store.getState().alterarProjeto((rascunho) => {
      rascunho.projeto.nomeEscola = "Editada antes da troca";
    });
    await store.getState().abrirProjeto(primeiro);
    expect(store.getState().projetoAtivo?.projeto.id).toBe(primeiro);
    expect((await store.getState().obterProjetoLocal(segundo))?.projeto.nomeEscola).toBe("Editada antes da troca");
    repo.fechar();
  });

  it("abre o próprio .grade.json e explica por que outro não abre", async () => {
    const projeto = criarModeloFundamental(dataFixa);
    const arquivo = arquivoDoProjeto(projeto);
    expect(arquivo.name).toMatch(/\.grade\.json$/);
    const texto = await arquivo.text();
    expect(lerProjetoGrade(texto)).toEqual(projeto);
    expect(() => lerProjetoGrade("{")).toThrow("não contém um JSON válido");
    expect(() => lerProjetoGrade(JSON.stringify({ versaoEsquema: 2 }))).toThrow("não suportada (2)");
    const invalido = JSON.parse(texto) as Record<string, unknown>;
    (invalido.projeto as Record<string, unknown>).anoLetivo = 1999;
    expect(() => lerProjetoGrade(JSON.stringify(invalido))).toThrow(
      expect.objectContaining({ detalhes: expect.arrayContaining([expect.stringContaining("anoLetivo")]) }),
    );
  });
});
