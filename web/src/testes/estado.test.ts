// Testes Local-First: auto-save no IndexedDB, restauração, undo/redo e .grade.json.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { criarModeloFundamental } from "../dominio/modelos";
import { clonarEstruturaMatriz, criarTurmasEmLote } from "../dominio/operacoes";
import { criarArmazenamentoProjeto } from "../estado/armazenamento";
import { criarRepositorioLocal } from "../servicos/banco-local";
import {
  abrirProjetoGradeTexto,
  baixarPlanilhaXlsx,
  nomeArquivoGrade,
  serializarProjetoGrade,
} from "../servicos/arquivo-grade";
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
    store.getState().renomearProjeto("Escola Editada");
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

  it("desfaz e refaz criação de turmas em lote e clonagem de matriz sem referências órfãs", async () => {
    const nome = nomeBancoUnico("undo");
    const repo = criarRepositorioLocal(nome);
    const store = criarArmazenamentoProjeto(repo, 5);
    await store.getState().carregarInicial();
    await store.getState().criarProjeto(criarModeloFundamental(dataFixa));
    const inicial = structuredClone(store.getState().projetoAtivo!);
    const lote = criarTurmasEmLote(inicial, {
      serie: "7º Ano",
      idTurno: "manha",
      segmento: "fundamental_2",
      letras: "A, B",
      quantidadeAlunos: 28,
    });
    store.getState().substituirProjeto(lote.projeto);
    expect(store.getState().projetoAtivo!.entidades.turmas).toHaveLength(inicial.entidades.turmas.length + 2);
    expect(store.temporal.getState().pastStates.length).toBe(1);
    store.getState().desfazer();
    expect(store.getState().projetoAtivo!.entidades.turmas).toHaveLength(inicial.entidades.turmas.length);
    expect(store.getState().projetoAtivo!.matrizCurricular).toEqual(inicial.matrizCurricular);
    store.getState().refazer();
    expect(store.getState().projetoAtivo!.entidades.turmas).toHaveLength(inicial.entidades.turmas.length + 2);
    await store.getState().salvarAgora();
    expect(projetoGradeSchema.safeParse(store.getState().projetoAtivo).success).toBe(true);

    const comNova = store.getState().projetoAtivo!;
    const clone = clonarEstruturaMatriz(comNova, "turma_6a", ["turma_7a"], true);
    const antesClone = structuredClone(comNova);
    store.getState().substituirProjeto(clone.projeto);
    expect(store.temporal.getState().pastStates.length).toBe(2);
    const idsClone = new Set(clone.idsEventosCriados);
    store.getState().desfazer();
    expect(store.getState().projetoAtivo!.matrizCurricular).toEqual(antesClone.matrizCurricular);
    expect(store.getState().projetoAtivo!.matrizCurricular.every((e) => !idsClone.has(e.id))).toBe(true);
    repo.fechar();
  });

  it("abre e salva .grade.json com mensagens estruturadas", () => {
    const projeto = criarModeloFundamental(dataFixa);
    const texto = serializarProjetoGrade(projeto);
    const lido = abrirProjetoGradeTexto(texto);
    expect(lido.sucesso).toBe(true);
    expect(nomeArquivoGrade(projeto)).toMatch(/\.grade\.json$/);
    expect(abrirProjetoGradeTexto("{").codigo).toBe("json_invalido");
    const versao = abrirProjetoGradeTexto(JSON.stringify({ versaoEsquema: 2 }));
    expect(versao.codigo).toBe("versao_nao_suportada");
    expect(versao.mensagem).toContain("versão");
    const invalido = JSON.parse(texto) as Record<string, unknown>;
    (invalido.projeto as Record<string, unknown>).anoLetivo = 1999;
    expect(abrirProjetoGradeTexto(JSON.stringify(invalido)).codigo).toBe("validacao");
    expect(() => baixarPlanilhaXlsx(new Uint8Array([1, 2, 3]))).not.toThrow();
  });
});
