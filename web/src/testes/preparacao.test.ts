import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { projetoGradeSchema } from "../contratos/projetoGrade";
import { novaTurma } from "../dominio/cadastros";
import { novoCenario } from "../dominio/cenarios";
import { criarModeloFundamental } from "../dominio/modelos";
import { impactoAlteracao, mapaPreparacao, validarConversao } from "../dominio/preparacao";
import { criarRascunho, migrarRascunho } from "../dominio/rascunho";
import { dadosParaConsulta } from "../dominio/versoes";
import { cenarioEmUso, criarArmazenamentoProjeto } from "../estado/armazenamento";
import { arquivoDoProjeto } from "../servicos/arquivo-grade";
import { criarRepositorioLocal } from "../servicos/banco-local";
import { projetoComResultado } from "./auxiliaresGrade";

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
    for (const itens of [
      dados.calendario.turnos,
      dados.matrizCurricular,
      dados.entidades.disciplinas,
      dados.entidades.professores,
      dados.entidades.turmas,
      dados.entidades.salas,
    ])
      expect(itens).toEqual([]);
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
      turmas: 2,
      aulas: 32,
      professores: 4,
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

describe("horários em uso", () => {
  it("mantém o calendário anterior para consulta após um ajuste, desfazer, refazer e recarregar", async () => {
    const { store, abrir } = banco();
    const { projeto, resultado } = projetoComResultado(1);
    const id = await store.getState().criarProjeto(projeto);
    store.getState().alterarProjeto((p) => {
      p.entidades.professores[0]!.nome = "Docente de teste";
    });
    expect(store.getState().historico).toHaveLength(0);
    const dia = resultado.alocacoes[0]!.dia;
    const mudanca = store.getState().alterarProjeto((p) => {
      p.calendario.diasLetivos = p.calendario.diasLetivos.filter((d) => d !== dia);
    });
    expect(mudanca.ok).toBe(true);
    expect(store.getState().historico).toHaveLength(1);
    store.getState().desfazer();
    expect(store.getState().historico).toHaveLength(0);
    store.getState().refazer();
    await store.getState().salvarAgora();
    const reaberto = criarArmazenamentoProjeto(abrir());
    await reaberto.getState().carregarInicial();
    const salvo = reaberto.getState();
    expect(salvo.projetos).toHaveLength(1);
    expect(salvo.projetoAtivo!.calendario.diasLetivos).not.toContain(dia);
    const consulta = dadosParaConsulta(salvo.projetoAtivo!, salvo.historico[0]);
    expect(consulta.calendario.diasLetivos).toContain(dia);
    expect(consulta.entidades.professores[0]!.nome).toBe("Docente de teste");
    expect(cenarioEmUso(salvo)?.resultado).toEqual(resultado);
    expect(await arquivoDoProjeto(salvo.projetoAtivo!).text()).not.toContain("historico");
    await salvo.guardarResultado(id, salvo.idCenarioAtivo!, resultado);
    expect(reaberto.getState().projetoAtivo!.cenarios).toHaveLength(2);
    expect(cenarioEmUso(reaberto.getState())?.resultado).toEqual(resultado);
  });

  it("mantém a grade original de um projeto importado ao consultar outro cenário e reabrir", async () => {
    const { store, abrir } = banco();
    const { projeto } = projetoComResultado(1);
    const original = projeto.cenarios[0]!;
    const outro = novoCenario(projeto.cenarios, "Alternativa", original);
    projeto.cenarios.push(outro);
    await store.getState().criarProjeto(projeto);
    expect(store.getState().navegacao.idEmUso).toBeUndefined();
    store.getState().definirCenarioAtivo(outro.id);
    await store.getState().salvarAgora();

    const reaberto = criarArmazenamentoProjeto(abrir());
    await reaberto.getState().carregarInicial();
    expect(reaberto.getState().idCenarioAtivo).toBe(outro.id);
    expect(cenarioEmUso(reaberto.getState())?.id).toBe(original.id);
  });

  it("consultar a proposta no avançado não a adota", async () => {
    const { store } = banco();
    const { projeto, resultado } = projetoComResultado(1);
    const id = await store.getState().criarProjeto(projeto);
    const anterior = store.getState().idCenarioAtivo!;
    await store.getState().guardarResultado(id, anterior, resultado);
    const proposta = store.getState().navegacao.idProposta!;
    store.getState().definirCenarioAtivo(proposta);
    expect(store.getState().idCenarioAtivo).toBe(proposta);
    expect(cenarioEmUso(store.getState())?.id).toBe(anterior);
    await store.getState().navegar({ modo: "guiado", idEmUso: proposta });
    expect(cenarioEmUso(store.getState())?.id).toBe(proposta);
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
    store.getState().editarRascunho((r) => {
      r.projeto.nomeEscola = "Escola de teste";
    });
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
    store.getState().alterarProjeto((p) => {
      p.entidades.turmas.push(novaTurma(p, "Turma extra"));
    });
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
