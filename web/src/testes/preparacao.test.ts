import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { projetoGradeSchema } from "../contratos/projetoGrade";
import { novaTurma } from "../dominio/cadastros";
import { criarModeloFundamental } from "../dominio/modelos";
import { impactoAlteracao, mapaPreparacao, validarConversao } from "../dominio/preparacao";
import { criarRascunho, migrarRascunho } from "../dominio/rascunho";
import { criarArmazenamentoProjeto } from "../estado/armazenamento";
import { arquivoDoProjeto } from "../servicos/arquivo-grade";
import { criarRepositorioLocal } from "../servicos/banco-local";

function banco() {
  const nome = `preparacao-${crypto.randomUUID()}`;
  const abrir = () => criarRepositorioLocal(nome);
  const repositorio = abrir();
  return { repositorio, abrir, store: criarArmazenamentoProjeto(repositorio, 5) };
}

describe("preparação derivada dos dados", () => {
  it("começa sem nomes ou cadastros provisórios, tem pré-requisitos e não admite backup", () => {
    const { dados } = criarRascunho("teste");
    expect(dados.projeto.nomeEscola).toBe("");
    for (const itens of [dados.calendario.turnos, dados.matrizCurricular, dados.entidades.disciplinas,
      dados.entidades.professores, dados.entidades.turmas, dados.entidades.salas]) expect(itens).toEqual([]);
    expect(() => arquivoDoProjeto(dados)).toThrow(/dados mínimos/);
    const mapa = mapaPreparacao(dados);
    expect(mapa.fases).toHaveLength(6);
    expect(mapa.proxima).toMatchObject({ estado: "Não iniciada", destino: "escola" });
    expect(mapa.impedimentos.aulas).toContain("turma");
    dados.projeto.nomeEscola = "Unidade de teste";
    expect(mapaPreparacao(dados).proxima.estado).toBe("Em preparação");
    expect(validarConversao(dados).ok).toBe(false);
  });

  it("distingue a validade do arquivo da preparação das aulas e mostra o impacto real", () => {
    const dados = criarModeloFundamental();
    const mapa = mapaPreparacao(dados, true);
    expect(mapa.proxima.destino).toBe("revisao");
    expect(mapa.fases.every((fase) => fase.estado === "Completa")).toBe(true);
    expect(mapa.comSalas).toBe(true);
    expect(mapaPreparacao(dados).comSalas).toBe(false);
    expect(impactoAlteracao(dados, "turno", dados.calendario.turnos[0]!.id)).toMatchObject({
      turmas: 2, aulas: 32, professores: 4,
    });
    const nova = novaTurma(dados, "Turma de teste");
    dados.entidades.turmas.push(nova);
    expect(validarConversao(dados).ok).toBe(true);
    const incompleto = mapaPreparacao(dados);
    expect(incompleto.proxima).toMatchObject({ destino: "aulas", estado: "Precisa de atenção" });
    expect(incompleto.bloqueios[0]?.motivo).toContain(nova.nome);
    dados.matrizCurricular[0]!.idProfessores = ["ausente"];
    expect(validarConversao(dados).ok).toBe(false);
  });
});

describe("rascunhos locais", () => {
  it("migra a versão anterior e recusa uma desconhecida sem alterar a original", () => {
    const r = criarRascunho("teste");
    expect(migrarRascunho({ versao: 0, id: r.id, dados: r.dados })).toEqual(r);
    expect(() => migrarRascunho({ ...r, versao: 2 })).toThrow(/original/);
    expect(r.versao).toBe(1);
  });

  it("salva, recarrega na fase aberta, retoma pela preparação e exclui sem criar projeto", async () => {
    const { repositorio, abrir, store } = banco();
    await store.getState().iniciarRascunho();
    const id = store.getState().rascunhoAtivo!.id;
    store.getState().editarRascunho((r) => { r.projeto.nomeEscola = "Escola de teste"; });
    await store.getState().navegar({ tela: "calendario" });
    expect(store.getState().projetoAtivo).toBeNull();
    expect(await repositorio.obterProjeto(id)).toBeNull();
    await expect(store.getState().converterRascunho()).rejects.toThrow(/ano letivo/);
    repositorio.fechar();
    const recarga = criarArmazenamentoProjeto(abrir());
    await recarga.getState().carregarInicial();
    expect(recarga.getState().navegacao.tela).toBe("calendario");
    expect(recarga.getState().rascunhos[0]?.nome).toBe("Escola de teste");
    await recarga.getState().abrirRascunho(id);
    expect(recarga.getState().navegacao.tela).toBe("preparacao");
    await recarga.getState().excluirRascunho(id);
    expect(recarga.getState().rascunhos).toEqual([]);
    expect(recarga.getState().projetos).toEqual([]);
    expect(recarga.getState().rascunhoAtivo).toBeNull();
  });

  it("transfere uma única vez em duas abas, recusa gravação atrasada e preserva o histórico entre modos", async () => {
    const { repositorio, abrir, store } = banco();
    await store.getState().iniciarRascunho();
    const id = store.getState().rascunhoAtivo!.id;
    const dados = criarModeloFundamental();
    dados.projeto.id = id;
    expect(store.getState().editarRascunho(dados).ok).toBe(true);
    await store.getState().salvarAgora();
    const antigo = store.getState().rascunhoAtivo!;
    const outro = abrir();
    await Promise.all([store.getState().converterRascunho(), outro.converterRascunho(id, antigo.revisao)]);
    expect(await repositorio.listarRascunhos()).toHaveLength(0);
    expect(await repositorio.listarResumos()).toHaveLength(1);
    await expect(outro.salvarRascunho(antigo, antigo.revisao)).rejects.toThrow(/outra aba/);
    expect(store.getState().rascunhoAtivo).toBeNull();
    const anterior = store.getState().projetoAtivo!;
    expect(projetoGradeSchema.safeParse(anterior).success).toBe(true);
    store.getState().alterarProjeto((p) => { p.entidades.turmas.push(novaTurma(p, "Turma extra")); });
    const editado = store.getState().projetoAtivo!;
    expect(mapaPreparacao(editado).proxima.destino).toBe("aulas");
    await store.getState().navegar({ modo: "avancado", tela: "aulas" });
    await store.getState().navegar({ modo: "guiado" });
    expect(store.getState().projetoAtivo).toBe(editado);
    expect(await arquivoDoProjeto(editado).text()).not.toContain("guiado");
    store.getState().desfazer();
    expect(store.getState().projetoAtivo).toBe(anterior);
    expect(mapaPreparacao(store.getState().projetoAtivo!).proxima.destino).toBe("revisao");
    await store.getState().salvarAgora();
    expect(await outro.obterNavegacao(id)).toMatchObject({ modo: "guiado", tela: "aulas" });
    await store.getState().criarProjeto(criarModeloFundamental());
    expect(store.getState().navegacao.modo).toBe("avancado");
  });
});
