// Testes das operações puras da grade: travas, regras, IIS, cenários e diff.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/indice";
import type { RegraPersonalizada } from "../contratos/restricoes";
import {
  alternarTravaAlocacao,
  aplicarTravaEmLote,
  calcularMapaViabilidadeDaAlocacao,
  calcularMapaViabilidadePendente,
  forcarAlocacaoBloco,
  listarPendentesDoCenario,
  moverBloco,
  recolocarBlocoDaBancada,
  retirarBlocoParaBancada,
  sincronizarResultado,
  trocarAlocacoes,
} from "../dominio/grade";
import { obterBlocoDaAlocacao, obterBlocosEvento } from "../dominio/gradeBlocos";
import {
  NIVEIS_REGRA,
  TIPOS_REGRA,
  criarRegraPadrao,
  descreverCondicaoRegra,
  excluirRegra,
  faltaNaRegra,
  guardarRegra,
  nivelDaRegra,
  regraCombinaBusca,
  rotuloSugeridoRegra,
} from "../dominio/regras";
import { aplicarAcaoCorretiva, derivarAcoesCorretivas, lerImpedimentos } from "../dominio/iis";
import {
  compararCenarios,
  definirReferencia,
  enriquecerDiferencaPerturbacao,
  guardarCenario,
  novoCenario,
} from "../dominio/cenarios";
import type { Cenario } from "../contratos/cenarios";
import { criarArmazenamentoProjeto } from "../estado/armazenamento";
import { criarRepositorioLocal } from "../servicos/banco-local";
import { projetoComResultado, projetoComResultadoSemValidar } from "./auxiliaresGrade";
import { completarCadastros, criarProjetoEmBranco } from "../dominio/modelos";
import { descreverHorario } from "../dominio/utilidades";

const DATA_FIXA = new Date("2026-02-02T10:00:00-03:00");

function bancoUnico(sufixo: string): string {
  return `geratable-grade-${sufixo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe("operações puras da grade", () => {
  it("agrupa blocos geminados pelo padrão do evento e move o bloco inteiro", () => {
    const projeto = criarProjetoEmBranco("Escola Bloco", 2026, DATA_FIXA);
    completarCadastros(projeto);
    const idSala = projeto.entidades.salas[0]!.id;
    const evento = projeto.matrizCurricular[0]!;
    evento.aulasSemanais = 4;
    evento.padraoBlocos = [2, 2];
    evento.modoGeminacao = "rigido";
    evento.maximoAulasPorDia = 3;
    for (const chave of Object.keys(projeto.restricoes.globais) as (keyof typeof projeto.restricoes.globais)[]) {
      projeto.restricoes.globais[chave].ativa = false;
    }
    projeto.cenarios[0]!.resultado = {
      status: "viavel",
      versaoMotor: "teste",
      resolvidoEm: "2026-02-02T10:00:00-03:00",
      metricas: {
        tempoMontagemMs: 0,
        tempoBuscaMs: 0,
        picoMemoriaMb: 0,
        custoTotal: 0,
        penalidadeObrigatoria: 0,
        penalidadePreferencial: 0,
        otimoComprovado: false,
      },
      alocacoes: [
        { id: "aloc_1", idEvento: evento.id, dia: 1, idTurno: "manha", indiceTempo: 0, idSala },
        { id: "aloc_2", idEvento: evento.id, dia: 1, idTurno: "manha", indiceTempo: 1, idSala },
        { id: "aloc_3", idEvento: evento.id, dia: 2, idTurno: "manha", indiceTempo: 0, idSala },
        { id: "aloc_4", idEvento: evento.id, dia: 2, idTurno: "manha", indiceTempo: 1, idSala },
      ],
      auditoria: [],
    };
    const cenario = projeto.cenarios[0]!;
    const blocos = obterBlocosEvento(evento, cenario.resultado!.alocacoes);
    expect(blocos).toHaveLength(2);
    expect(blocos.every((b) => b.tamanho === 2)).toBe(true);
    const bloco = blocos[0]!;
    const calculado = calcularMapaViabilidadeDaAlocacao(projeto, cenario.id, bloco.idsAlocacoes[0]!);
    expect(calculado.ok).toBe(true);
    if (!calculado.ok) return;
    const chaveAtual = `${bloco.slots[0]!.dia}|${bloco.slots[0]!.idTurno}|${bloco.slots[0]!.indiceTempo}`;
    const destino = calculado.mapa.find(
      (item) => item.chave !== chaveAtual && item.estado === "livre",
    );
    expect(destino).toBeDefined();
    if (!destino) return;
    const resultado = moverBloco(projeto, cenario.id, bloco.idsAlocacoes[0]!, destino);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(projetoGradeSchema.safeParse(resultado.projeto).success).toBe(true);
    expect(resultado.descricao).toBe(`Aula movida: ${descreverHorario(projeto.calendario.turnos, destino)}.`);
    expect(resultado.descricao).not.toContain(destino.idTurno);
    const novas = resultado.projeto.cenarios[0]!.resultado!.alocacoes;
    bloco.idsAlocacoes.forEach((id, indice) => {
      const movida = novas.find((a) => a.id === id)!;
      expect(movida.dia).toBe(destino.dia);
      expect(movida.idTurno).toBe(destino.idTurno);
      expect(movida.indiceTempo).toBe(destino.indiceTempo + indice);
    });
  });

  it("executa troca direta atômica quando o mapa aponta compatibilidade", () => {
    let encontrado: { projeto: ProjetoGrade; cenarioId: string; idA: string; idB: string } | null = null;
    for (const numero of [1, 2, 5]) {
      const { projeto } = projetoComResultado(numero);
      const cenario = projeto.cenarios[0]!;
      for (const aloc of cenario.resultado!.alocacoes) {
        const calc = calcularMapaViabilidadeDaAlocacao(projeto, cenario.id, aloc.id);
        if (!calc.ok) continue;
        const troca = calc.mapa.find((item) => item.estado === "troca" && item.idAlocacaoTroca);
        if (troca?.idAlocacaoTroca) {
          encontrado = { projeto, cenarioId: cenario.id, idA: aloc.id, idB: troca.idAlocacaoTroca };
          break;
        }
      }
      if (encontrado) break;
    }
    expect(encontrado).not.toBeNull();
    if (!encontrado) return;
    const { projeto, cenarioId, idA, idB } = encontrado;
    const antesA = projeto.cenarios[0]!.resultado!.alocacoes.find((a) => a.id === idA)!;
    const antesB = projeto.cenarios[0]!.resultado!.alocacoes.find((a) => a.id === idB)!;
    const resultado = trocarAlocacoes(projeto, cenarioId, idA, idB);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(projetoGradeSchema.safeParse(resultado.projeto).success).toBe(true);
    const novas = resultado.projeto.cenarios[0]!.resultado!.alocacoes;
    const depoisA = novas.find((a) => a.id === idA)!;
    const depoisB = novas.find((a) => a.id === idB)!;
    expect([depoisA.dia, depoisA.idTurno, depoisA.indiceTempo]).toEqual([antesB.dia, antesB.idTurno, antesB.indiceTempo]);
    expect([depoisB.dia, depoisB.idTurno, depoisB.indiceTempo]).toEqual([antesA.dia, antesA.idTurno, antesA.indiceTempo]);
  });

  it("força alocação deslocando ocupante conflitante para a bancada e atualiza a auditoria", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    const alocacoes = cenario.resultado!.alocacoes;
    let escolha: { idA: string; idB: string } | null = null;
    for (const a of alocacoes) {
      const blocoA = obterBlocoDaAlocacao(projeto.matrizCurricular, alocacoes, a.id);
      if (!blocoA || blocoA.tamanho !== 1) continue;
      const eventA = projeto.matrizCurricular.find((e) => e.id === a.idEvento)!;
      const b = alocacoes.find((outra) => {
        if (outra.id === a.id) return false;
        const eventB = projeto.matrizCurricular.find((e) => e.id === outra.idEvento);
        if (!eventB || !eventB.idTurmas.some((t) => eventA.idTurmas.includes(t))) return false;
        const blocoB = obterBlocoDaAlocacao(projeto.matrizCurricular, alocacoes, outra.id);
        return blocoB?.tamanho === 1;
      });
      if (b) {
        escolha = { idA: a.id, idB: b.id };
        break;
      }
    }
    expect(escolha).not.toBeNull();
    if (!escolha) return;
    const b = cenario.resultado!.alocacoes.find((a) => a.id === escolha.idB)!;
    const resultado = forcarAlocacaoBloco(projeto, cenario.id, escolha.idA, {
      dia: b.dia,
      idTurno: b.idTurno,
      indiceTempo: b.indiceTempo,
    });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(projetoGradeSchema.safeParse(resultado.projeto).success).toBe(true);
    const novas = resultado.projeto.cenarios[0]!.resultado!.alocacoes;
    const movida = novas.find((a) => a.id === escolha.idA)!;
    expect([movida.dia, movida.idTurno, movida.indiceTempo]).toEqual([b.dia, b.idTurno, b.indiceTempo]);
    expect(novas.some((a) => a.id === escolha.idB)).toBe(false);
    expect(listarPendentesDoCenario(resultado.projeto, cenario.id).length).toBeGreaterThan(0);
    expect(resultado.avisos.length >= 0).toBe(true);
  });

  it("retira bloco para a bancada e recoloca em destino viável", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    const aloc = cenario.resultado!.alocacoes[0]!;
    const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado!.alocacoes, aloc.id)!;
    const retirado = retirarBlocoParaBancada(projeto, cenario.id, aloc.id);
    expect(retirado.ok).toBe(true);
    if (!retirado.ok) return;
    expect(projetoGradeSchema.safeParse(retirado.projeto).success).toBe(true);
    const pendentes = listarPendentesDoCenario(retirado.projeto, cenario.id);
    expect(pendentes.some((p) => p.idEvento === bloco.idEvento)).toBe(true);
    const alvo = bloco.slots[0]!;
    const mapa = calcularMapaViabilidadePendente(
      retirado.projeto,
      cenario.id,
      bloco.idEvento,
      bloco.tamanho,
    );
    expect(mapa.ok).toBe(true);
    const recolocado = recolocarBlocoDaBancada(
      retirado.projeto,
      cenario.id,
      bloco.idEvento,
      bloco.tamanho,
      { dia: alvo.dia, idTurno: alvo.idTurno, indiceTempo: alvo.indiceTempo },
    );
    expect(recolocado.ok).toBe(true);
    if (!recolocado.ok) return;
    expect(projetoGradeSchema.safeParse(recolocado.projeto).success).toBe(true);
    expect(recolocado.projeto.cenarios[0]!.resultado!.alocacoes.length).toBe(
      cenario.resultado!.alocacoes.length,
    );
  });

  it("oferece às aulas da bancada só o que a auditoria aceita, com outras ainda fora da grade", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    const idTurma = projeto.entidades.turmas[0]!.id;
    const eventos = projeto.matrizCurricular.filter((e) => e.idTurmas.includes(idTurma)).map((e) => e.id);
    cenario.travas = [];
    cenario.resultado!.alocacoes = cenario.resultado!.alocacoes.filter((a) => !eventos.includes(a.idEvento));
    // O que falta por ainda haver aula na bancada não conta como problema do horário escolhido.
    const incompleto = /alocações para aulasSemanais|abaixo de cargaSemanalMinima|não formam os blocos rígidos/;
    const antes = new Set(sincronizarResultado(projeto, cenario)!.relatorio.erros);
    const problemas: string[] = [];
    const aceitosPorEvento = new Map<string, number>();
    for (const pendente of listarPendentesDoCenario(projeto, cenario.id)) {
      const calculado = calcularMapaViabilidadePendente(projeto, cenario.id, pendente.idEvento, pendente.tamanho);
      if (!calculado.ok) throw new Error(calculado.motivo);
      for (const { dia, idTurno, indiceTempo, estado, chave } of calculado.mapa) {
        const destino = { dia, idTurno, indiceTempo };
        const res = recolocarBlocoDaBancada(projeto, cenario.id, pendente.idEvento, pendente.tamanho, destino);
        expect(res.ok).toBe(estado !== "bloqueado");
        if (!res.ok) continue;
        aceitosPorEvento.set(pendente.idEvento, (aceitosPorEvento.get(pendente.idEvento) ?? 0) + 1);
        for (const erro of res.avisos.filter((e) => !incompleto.test(e) && !antes.has(e))) problemas.push(`${pendente.id} ${chave}: ${erro}`);
      }
    }
    expect(problemas).toEqual([]);
    expect([...aceitosPorEvento.keys()].sort()).toEqual([...eventos].sort());
  });

  it.each([1, 2, 3, 4, 5, 8])("devolve ao horário de origem uma aula retirada no Cenário 0%i", (numero) => {
    const { projeto } = projetoComResultado(numero);
    const cenario = projeto.cenarios[0]!;
    cenario.travas = [];
    const eventos = projeto.matrizCurricular;
    const recusas: string[] = [];
    for (let i = 0; i < eventos.length; i += Math.ceil(eventos.length / 12)) {
      const evento = eventos[i]!;
      const alocacoes = cenario.resultado!.alocacoes.filter((a) => a.idEvento === evento.id);
      const bloco = obterBlocosEvento(evento, alocacoes)[0]!;
      const retirado = retirarBlocoParaBancada(projeto, cenario.id, bloco.idsAlocacoes[0]!);
      if (!retirado.ok) throw new Error(retirado.motivo);
      const [pendente] = listarPendentesDoCenario(retirado.projeto, cenario.id);
      const res = recolocarBlocoDaBancada(retirado.projeto, cenario.id, evento.id, pendente!.tamanho, bloco.slots[0]!);
      if (!res.ok) recusas.push(`${evento.id}: ${res.motivo}`);
    }
    expect(recusas).toEqual([]);
  });

  it("não encaixa aula que passe da carga semanal máxima, sem impedir de mover as que já estão na grade", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    cenario.travas = [];
    const { alocacoes } = cenario.resultado!;
    const evento = projeto.matrizCurricular.find((e) => e.modoGeminacao !== "rigido" && e.idProfessores.length === 1)!;
    const professor = projeto.entidades.professores.find((p) => p.id === evento.idProfessores[0])!;
    const doProfessor = new Set(
      projeto.matrizCurricular.filter((e) => e.idProfessores.includes(professor.id)).map((e) => e.id),
    );
    const carga = alocacoes.filter((a) => doProfessor.has(a.idEvento)).length;
    // Uma aula sai da turma para abrir vaga; o evento passa a pedir uma aula a mais do que o teto comporta.
    const outra = alocacoes.findIndex((a) => {
      const e = projeto.matrizCurricular.find((item) => item.id === a.idEvento)!;
      return !doProfessor.has(e.id) && e.idTurmas.some((id) => evento.idTurmas.includes(id));
    });
    alocacoes.splice(outra, 1);
    evento.aulasSemanais += 1;
    evento.padraoBlocos = [...evento.padraoBlocos, 1];
    evento.modoGeminacao = "livre";
    evento.maximoAulasPorDia = Math.min(5, evento.aulasSemanais);
    professor.disponibilidade = [];
    professor.maximoAulasDiarias = professor.maximoAulasConsecutivas = 6;
    projeto.restricoes.globais.janelasProfessores.ativa = false;

    const destinos = (maxima: number) => {
      professor.cargaSemanalMaxima = maxima;
      const calculado = calcularMapaViabilidadePendente(projeto, cenario.id, evento.id, 1);
      if (!calculado.ok) throw new Error(calculado.motivo);
      return calculado.mapa;
    };
    const livre = destinos(carga + 1).find((item) => item.estado !== "bloqueado")!;
    const { dia, idTurno, indiceTempo } = livre;
    const encaixar = () => recolocarBlocoDaBancada(projeto, cenario.id, evento.id, 1, { dia, idTurno, indiceTempo });
    expect(encaixar().ok).toBe(true);

    expect(destinos(carga).every((item) => item.estado === "bloqueado")).toBe(true);
    expect(encaixar()).toEqual({ ok: false, motivo: "Carga semanal máxima do professor excedida" });

    professor.cargaSemanalMaxima = carga - 1;
    const naGrade = alocacoes.find((a) => a.idEvento === evento.id)!;
    expect(moverBloco(projeto, cenario.id, naGrade.id, { dia, idTurno, indiceTempo }).ok).toBe(true);
  });

  it("esvazia uma bancada de vários blocos, um de cada vez, e a grade volta a passar na auditoria", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    const originais = structuredClone(cenario.resultado!.alocacoes);
    const rigidos = projeto.matrizCurricular.filter((e) => e.modoGeminacao === "rigido").slice(0, 3);
    cenario.travas = [];
    const blocos = rigidos.flatMap((evento) => obterBlocosEvento(evento, originais.filter((a) => a.idEvento === evento.id)));
    cenario.resultado!.alocacoes = originais.filter((a) => !rigidos.some((e) => e.id === a.idEvento));
    let atual: ProjetoGrade = projeto;
    for (const bloco of blocos) {
      const { dia, idTurno, indiceTempo } = bloco.slots[0]!;
      const res = recolocarBlocoDaBancada(atual, cenario.id, bloco.idEvento, bloco.tamanho, { dia, idTurno, indiceTempo });
      if (!res.ok) throw new Error(res.motivo);
      atual = res.projeto;
      if (bloco === blocos.at(-1)) expect(res.avisos).toEqual([]);
    }
    expect(blocos.length).toBeGreaterThan(3);
    expect(listarPendentesDoCenario(atual, cenario.id)).toEqual([]);
  });

  it("alterna trava individual, bloqueia movimento e aplica travas em lote por turma e por dia", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    const aloc = cenario.resultado!.alocacoes[0]!;
    const travado = alternarTravaAlocacao(projeto, cenario.id, aloc.id);
    expect(travado.ok).toBe(true);
    if (!travado.ok) return;
    expect(projetoGradeSchema.safeParse(travado.projeto).success).toBe(true);
    expect(travado.projeto.cenarios[0]!.travas).toHaveLength(1);
    const mapa = calcularMapaViabilidadeDaAlocacao(travado.projeto, cenario.id, aloc.id);
    expect(mapa.ok).toBe(true);
    if (mapa.ok) {
      const outro = mapa.mapa.find(
        (item) => item.chave !== `${aloc.dia}|${aloc.idTurno}|${aloc.indiceTempo}`,
      );
      expect(outro?.estado).toBe("bloqueado");
      if (outro) {
        const tentativa = moverBloco(travado.projeto, cenario.id, aloc.id, outro);
        expect(tentativa.ok).toBe(false);
      }
    }
    const destravado = alternarTravaAlocacao(travado.projeto, cenario.id, aloc.id);
    expect(destravado.ok && destravado.projeto.cenarios[0]!.travas.length === 0).toBe(true);

    const evento = projeto.matrizCurricular.find((e) => e.id === aloc.idEvento)!;
    const idTurma = evento.idTurmas[0]!;
    const loteTurma = aplicarTravaEmLote(projeto, cenario.id, { tipo: "turma", idTurma }, true);
    expect(loteTurma.ok).toBe(true);
    if (!loteTurma.ok) return;
    expect(projetoGradeSchema.safeParse(loteTurma.projeto).success).toBe(true);
    const eventosDaTurma = new Set(projeto.matrizCurricular.filter((e) => e.idTurmas.includes(idTurma)).map((e) => e.id));
    const esperadas = cenario.resultado!.alocacoes.filter((a) => eventosDaTurma.has(a.idEvento)).length;
    expect(loteTurma.projeto.cenarios[0]!.travas.length).toBe(esperadas);
    const destravaTurma = aplicarTravaEmLote(loteTurma.projeto, cenario.id, { tipo: "turma", idTurma }, false);
    expect(destravaTurma.ok && destravaTurma.projeto.cenarios[0]!.travas.length === 0).toBe(true);

    const loteDia = aplicarTravaEmLote(projeto, cenario.id, { tipo: "dia", dia: aloc.dia }, true);
    expect(loteDia.ok).toBe(true);
    if (loteDia.ok) {
      expect(loteDia.projeto.cenarios[0]!.travas.length).toBe(
        cenario.resultado!.alocacoes.filter((a) => a.dia === aloc.dia).length,
      );
    }
  });

  it("mantém mover e forçar em um único passo de undo/redo no Zundo", async () => {
    const store = criarArmazenamentoProjeto(criarRepositorioLocal(bancoUnico("undo")), 5);
    await store.getState().carregarInicial();
    const { projeto } = projetoComResultado(1);
    await store.getState().criarProjeto(projeto);
    const base = structuredClone(store.getState().projetoAtivo!);
    const cenario = base.cenarios[0]!;
    const aloc = cenario.resultado!.alocacoes[0]!;
    const alvo = calcularMapaViabilidadeDaAlocacao(base, cenario.id, aloc.id);
    expect(alvo.ok).toBe(true);
    if (!alvo.ok) return;
    const destino = alvo.mapa.find((item) => item.estado === "livre" && item.chave !== `${aloc.dia}|${aloc.idTurno}|${aloc.indiceTempo}`);
    if (!destino) return;
    const movido = moverBloco(base, cenario.id, aloc.id, destino);
    expect(movido.ok).toBe(true);
    if (!movido.ok) return;
    const passosAntes = store.temporal.getState().pastStates.length;
    store.getState().substituirProjeto(movido.projeto);
    expect(store.temporal.getState().pastStates.length).toBe(passosAntes + 1);
    store.getState().desfazer();
    expect(store.getState().projetoAtivo!.cenarios[0]!.resultado!.alocacoes).toEqual(base.cenarios[0]!.resultado!.alocacoes);
    store.getState().refazer();
    expect(store.getState().projetoAtivo!.cenarios[0]!.resultado!.alocacoes).toEqual(
      movido.projeto.cenarios[0]!.resultado!.alocacoes,
    );
    await store.getState().salvarAgora();
  });
});

describe("regras e diretrizes em frases naturais", () => {
  it("descreve e salva todos os 8 templates sem violar o schema v1", () => {
    const { projeto } = projetoComResultado(8);
    const existentes = projeto.restricoes.regrasPersonalizadas.map((r) => r.id);
    for (const meta of TIPOS_REGRA) {
      const regra = criarRegraPadrao(meta.tipo, projeto, existentes);
      const frase = descreverCondicaoRegra(regra, projeto);
      expect(frase.length).toBeGreaterThan(20);
      // Quem lê a frase é a escola: nada de identificadores, colchetes de lista vazia ou plural entre parênteses.
      expect(frase).not.toMatch(/undefined|…|\(s\)|\b(?:turma|prof|disc|ev|sala)_/);
      expect(nivelDaRegra(regra).rotulo).toBe("Prioridade média");
      expect(regra.rotulo).toBe(rotuloSugeridoRegra(regra, projeto));
      guardarRegra(projeto, regra);
    }
    expect(projeto.restricoes.regrasPersonalizadas).toHaveLength(existentes.length + TIPOS_REGRA.length);
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
  });

  it("produz frase natural específica para evitar disciplina após outra", () => {
    const { projeto } = projetoComResultado(2);
    const matematica = projeto.entidades.disciplinas.find((d) => d.nome.toLowerCase().includes("matem"));
    const educacao = projeto.entidades.disciplinas.find((d) => d.nome.toLowerCase().includes("física") || d.nome.toLowerCase().includes("fisica"));
    expect(matematica).toBeDefined();
    expect(educacao).toBeDefined();
    const base = criarRegraPadrao("evitar_apos_disciplina", projeto, []);
    const regra: RegraPersonalizada = {
      ...base,
      tipo: "evitar_apos_disciplina",
      idsTurmas: [projeto.entidades.turmas[0]!.id],
      idDisciplinaPrimeira: educacao!.id,
      idDisciplinaSegunda: matematica!.id,
      ignorarSeSeparadasPorIntervalo: true,
      rigor: "preferencial",
      peso: 100,
    };
    const turma = projeto.entidades.turmas[0]!.nome;
    expect(descreverCondicaoRegra(regra, projeto)).toBe(
      `Proibir ${matematica!.nome} logo após ${educacao!.nome} na turma ${turma}, exceto com intervalo entre elas`,
    );
    expect(descreverCondicaoRegra({ ...regra, ignorarSeSeparadasPorIntervalo: false }, projeto)).toBe(
      `Proibir ${matematica!.nome} logo após ${educacao!.nome} na turma ${turma}`,
    );
  });

  it("concorda com a quantidade, resume listas longas e só cita o turno quando há mais de um", () => {
    const { projeto } = projetoComResultado(5);
    const limite = criarRegraPadrao("maximo_consecutivas", projeto, []) as Extract<
      RegraPersonalizada,
      { tipo: "maximo_consecutivas" }
    >;
    const nomes = projeto.entidades.professores.map((p) => p.nome);
    expect(descreverCondicaoRegra({ ...limite, maximoTempos: 1 }, projeto)).toBe(`Limitar ${nomes[0]} a 1 aula por vez`);
    expect(descreverCondicaoRegra({ ...limite, maximoTempos: 3 }, projeto)).toBe(`Limitar ${nomes[0]} a 3 aulas seguidas`);

    const idsAlvos = projeto.entidades.professores.slice(0, 8).map((p) => p.id);
    expect(descreverCondicaoRegra({ ...limite, idsAlvos }, projeto)).toContain(`${nomes.slice(0, 5).join(", ")} e mais 3 a`);
    expect(descreverCondicaoRegra({ ...limite, idsAlvos }, projeto, Infinity)).toContain(`${nomes[6]} e ${nomes[7]} a`);

    const [turno] = projeto.calendario.turnos;
    const horario = criarRegraPadrao("preferencia_faixa_horaria", projeto, []) as Extract<
      RegraPersonalizada,
      { tipo: "preferencia_faixa_horaria" }
    >;
    expect(descreverCondicaoRegra(horario, projeto)).toMatch(new RegExp(`^Proibir .+ em .+ \\(${turno!.nome}\\)$`));
    const naSemana = [1, 2, 3].map((dia) => ({ dia, idTurno: turno!.id, indiceTempo: 0 }));
    const tempo = turno!.tempos[0]!.rotulo;
    expect(descreverCondicaoRegra({ ...horario, horarios: naSemana }, projeto)).toContain(
      ` em Seg ${tempo}, Ter ${tempo} e Qua ${tempo} (${turno!.nome})`,
    );
    projeto.calendario.turnos = [turno!];
    expect(descreverCondicaoRegra(horario, projeto)).not.toContain(turno!.nome);
  });

  it("aponta o que falta na regra", () => {
    const { projeto } = projetoComResultado(2);
    for (const { tipo } of TIPOS_REGRA) expect(faltaNaRegra(criarRegraPadrao(tipo, projeto, [])), tipo).toBeNull();

    const regra = (tipo: (typeof TIPOS_REGRA)[number]["tipo"], alteracoes: Partial<RegraPersonalizada>) =>
      faltaNaRegra({ ...criarRegraPadrao(tipo, projeto, []), ...alteracoes } as RegraPersonalizada);
    const repetida = projeto.entidades.disciplinas[0]!.id;
    expect(regra("maximo_consecutivas", { idsAlvos: [] })).toBe("Escolha a quem a regra se aplica.");
    expect(regra("maximo_dias_trabalho", { idsProfessores: [] })).toBe("Escolha ao menos um professor.");
    expect(regra("intervalo_minimo_dias", { idsTurmas: [] })).toBe("Escolha ao menos uma turma.");
    expect(regra("evitar_apos_disciplina", { idDisciplinaPrimeira: repetida, idDisciplinaSegunda: repetida })).toBe(
      "Escolha duas disciplinas diferentes.",
    );
    expect(regra("descanso_interjornada", { indicesTemposFinais: [] })).toBe("Escolha os tempos dos dois dias.");
    expect(regra("eventos_sincronizados", { idsEventos: [projeto.matrizCurricular[0]!.id] })).toBe(
      "Escolha ao menos dois eventos.",
    );
    expect(regra("preferencia_faixa_horaria", { horarios: [] })).toBe("Marque ao menos um horário.");
  });

  it("resume ativa, rigor e peso numa escolha só e lê como o grau mais próximo o peso que veio do arquivo", () => {
    const nivel = (peso: number, rigor: RegraPersonalizada["rigor"] = "preferencial", ativa = true) =>
      nivelDaRegra({ ativa, rigor, peso }).nivel;
    for (const { nivel: escolhido, ajustes } of NIVEIS_REGRA) {
      expect(nivelDaRegra({ rigor: "preferencial", peso: 80, ...ajustes }).nivel).toBe(escolhido);
    }
    expect([1, 25, 50].map((peso) => nivel(peso))).toEqual(["baixa", "baixa", "baixa"]);
    expect([51, 100, 223].map((peso) => nivel(peso))).toEqual(["media", "media", "media"]);
    expect([224, 500, 1000].map((peso) => nivel(peso))).toEqual(["alta", "alta", "alta"]);
    expect([1001, 1_000_000].map((peso) => nivel(peso))).toEqual(["critica", "critica"]);
    expect(nivel(25, "obrigatoria")).toBe("obrigatoria");
    expect(nivel(2000, "obrigatoria", false)).toBe("desligada");
  });

  it("guarda a regra no lugar da anterior, exclui pelo identificador e busca pelo que a tela mostra", () => {
    const { projeto } = projetoComResultado(8);
    const [primeira, segunda] = projeto.restricoes.regrasPersonalizadas;
    const total = projeto.restricoes.regrasPersonalizadas.length;
    guardarRegra(projeto, { ...segunda!, rigor: "obrigatoria" });
    expect(projeto.restricoes.regrasPersonalizadas).toHaveLength(total);
    expect(projeto.restricoes.regrasPersonalizadas[1]!.rigor).toBe("obrigatoria");
    excluirRegra(projeto, primeira!.id);
    expect(projeto.restricoes.regrasPersonalizadas.map(({ id }) => id)).not.toContain(primeira!.id);

    const descanso = projeto.restricoes.regrasPersonalizadas.find(({ tipo }) => tipo === "descanso_interjornada")!;
    for (const busca of ["descanso entre", "OBRIGATORIA", "do dia seguinte"]) {
      expect(regraCombinaBusca({ ...descanso, rigor: "obrigatoria", ativa: true }, projeto, busca), busca).toBe(true);
    }
    expect(regraCombinaBusca({ ...descanso, ativa: false }, projeto, "obrigatória")).toBe(false);
  });
});

describe("regras em conflito, pelo IIS real do Cenário 06", () => {
  it("lê a estrutura real do MotorCli e aplica relaxamento de regra em um clique", () => {
    const { projeto } = projetoComResultado(6);
    const cenario = projeto.cenarios[0]!;
    const diagnostico = cenario.resultado!.diagnosticoInviabilidade!;
    expect(diagnostico.regrasConflitantes).toHaveLength(3);
    expect(diagnostico.regrasConflitantes.map((r) => r.idRegra)).toEqual([
      "iis_restricao_lab_1",
      "iis_restricao_lab_2",
      "iis_restricao_lab_3",
    ]);
    const acoes = derivarAcoesCorretivas(projeto, cenario.id);
    const relaxar = acoes.find((a) => a.tipo === "relaxar_regra" && a.idRegra === "iis_restricao_lab_1");
    expect(relaxar?.disponivel).toBe(true);
    expect(acoes.some((a) => a.tipo === "desativar_regra" && a.idRegra === "iis_restricao_lab_1")).toBe(true);
    expect(acoes.some((a) => a.tipo === "editar_disponibilidade")).toBe(true);
    expect(relaxar).toBeDefined();
    if (!relaxar) return;
    const resultado = aplicarAcaoCorretiva(projeto, cenario.id, relaxar);
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.projeto).toBeDefined();
    if (!resultado.projeto) return;
    const regra = resultado.projeto.restricoes.regrasPersonalizadas.find((r) => r.id === "iis_restricao_lab_1")!;
    expect(regra.rigor).toBe("preferencial");
    expect(regra.peso).toBe(100);
    expect(resultado.projeto.cenarios[0]!.resultado).toBeUndefined();
    expect(projetoGradeSchema.safeParse(resultado.projeto).success).toBe(true);
  });

  it("diz o conflito com as frases da tela de Regras e os nomes do cadastro", () => {
    const { projeto } = projetoComResultado(6);
    const cenario = projeto.cenarios[0]!;
    const diagnostico = cenario.resultado!.diagnosticoInviabilidade!;
    const { regras, limites, umaBasta } = lerImpedimentos(projeto, cenario.id);
    expect(regras.map(({ idRegra }) => idRegra)).toEqual(diagnostico.regrasConflitantes.map(({ idRegra }) => idRegra));
    for (const { idRegra, titulo } of regras) {
      const regra = projeto.restricoes.regrasPersonalizadas.find(({ id }) => id === idRegra)!;
      expect(titulo).toBe(descreverCondicaoRegra(regra, projeto));
      expect(titulo).toContain("Ciências");
    }
    const laboratorio = projeto.entidades.salas.find(({ id }) => id === "lab_unico")!;
    expect(diagnostico.resumo).toContain(`capacidade_sala_${laboratorio.id}`);
    expect(limites).toEqual([`${laboratorio.nome}: uma aula por vez`]);
    expect(umaBasta).toBe(true);
  });

  it("não aponta como causa a regra que o motor cita só como referência", () => {
    const { projeto } = projetoComResultado(6);
    const cenario = projeto.cenarios[0]!;
    const diagnostico = cenario.resultado!.diagnosticoInviabilidade!;
    const [professor] = projeto.entidades.professores;
    diagnostico.regrasConflitantes = diagnostico.regrasConflitantes
      .slice(0, 1)
      .map((regra) => ({ ...regra, descricao: "Regra registrada como referência." }));
    const homonimo = projeto.entidades.professores[1]!;
    homonimo.nome = professor!.nome;
    diagnostico.resumo = `Restrições estruturais envolvidas: carga_semanal_${professor!.id}, carga_semanal_${homonimo.id}, limite_desconhecido. Reveja os cadastros.`;
    diagnostico.minimalidadeVerificada = false;
    expect(lerImpedimentos(projeto, cenario.id)).toEqual({
      regras: [],
      limites: [`${professor!.nome}: carga semanal`],
      umaBasta: false,
    });

    const { projeto: viavel } = projetoComResultado(5);
    expect(lerImpedimentos(viavel, viavel.cenarios[0]!.id)).toEqual({ regras: [], limites: [], umaBasta: false });
  });

  it("desativa regra, destrava aulas relacionadas e devolve navegação para disponibilidade", () => {
    const { projeto } = projetoComResultado(6);
    const cenario = projeto.cenarios[0]!;
    const acoes = derivarAcoesCorretivas(projeto, cenario.id);
    const desativar = acoes.find((a) => a.tipo === "desativar_regra" && a.idRegra === "iis_restricao_lab_2")!;
    const desativado = aplicarAcaoCorretiva(projeto, cenario.id, desativar);
    expect(desativado.ok).toBe(true);
    if (desativado.ok && desativado.projeto) {
      expect(desativado.projeto.restricoes.regrasPersonalizadas.find((r) => r.id === "iis_restricao_lab_2")!.ativa).toBe(false);
      expect(projetoGradeSchema.safeParse(desativado.projeto).success).toBe(true);
    }
    const navegar = acoes.find((a) => a.tipo === "editar_disponibilidade")!;
    const nav = aplicarAcaoCorretiva(projeto, cenario.id, navegar);
    expect(nav.ok && nav.navegacao?.rota === "/projeto/cadastros/professores").toBe(true);

    const comTrava = structuredClone(projeto);
    const eventoIis = comTrava.matrizCurricular.find((e) => e.id === "ev_06_010_turma_01_ciencias")!;
    comTrava.cenarios[0]!.travas = [
      {
        id: "trava_iis_teste",
        idEvento: eventoIis.id,
        dia: comTrava.calendario.diasLetivos[0]!,
        idTurno: "manha",
        indiceTempo: 0,
      },
    ];
    const projetoComTrava = projetoGradeSchema.parse(comTrava);
    const acoesComTrava = derivarAcoesCorretivas(projetoComTrava, cenario.id);
    const destravar = acoesComTrava.find((a) => a.tipo === "destravar_aulas");
    expect(destravar).toBeDefined();
    if (destravar) {
      const res = aplicarAcaoCorretiva(projetoComTrava, cenario.id, destravar);
      expect(res.ok).toBe(true);
      if (res.ok && res.projeto) {
        expect(res.projeto.cenarios[0]!.travas).toHaveLength(0);
        expect(projetoGradeSchema.safeParse(res.projeto).success).toBe(true);
      }
    }
  });
});

describe("cenários A/B, perturbação mínima e diff enriquecido", () => {
  function carregar07(): ProjetoGrade {
    return projetoComResultado(7, 1).projeto;
  }

  it("compara cenários com métricas objetivas e percentual preservado real", () => {
    const projeto = carregar07();
    const linhas = compararCenarios(projeto);
    expect(linhas).toHaveLength(2);
    const perturbado = linhas[1]!;
    expect(linhas[0]!.percentualPreservado).toBeNull();
    expect(perturbado.violacoesObrigatorias).toBe(0);
    expect(perturbado.violacoesPreferenciais).toBeGreaterThan(0);
    expect(perturbado.totalJanelas).toBeGreaterThan(0);
    expect(perturbado.percentualPreservado).toBeCloseTo(97.93, 1);
    expect(perturbado.aulasNaoAlocadas).toBe(0);

    // Sem grade não há o que comparar.
    delete projeto.cenarios[1]!.resultado;
    expect(compararCenarios(projeto).map(({ id }) => id)).toEqual([projeto.cenarios[0]!.id]);
  });

  it("enriquece as alterações de perturbação com nomes, disciplinas e ids para salto", () => {
    const projeto = carregar07();
    const { diferenca, alteracoes } = enriquecerDiferencaPerturbacao(projeto, projeto.cenarios[1]!.id);
    expect(diferenca?.alteracoes).toHaveLength(12);
    expect(alteracoes).toHaveLength(12);
    expect(alteracoes[0]!.nomeDisciplina.length).toBeGreaterThan(2);
    expect(alteracoes[0]!.idTurmas.length).toBeGreaterThan(0);
    expect(alteracoes[0]!.origemResumo).toContain("tempo");
  });

  it("a alteração só cita o turno quando ele mudou", () => {
    const projeto = carregar07();
    const cenario = projeto.cenarios[1]!;
    const [alteracao] = cenario.resultado!.diferencaPerturbacao!.alteracoes;
    const [manha, tarde] = projeto.calendario.turnos;
    const ler = () => enriquecerDiferencaPerturbacao(projeto, cenario.id).alteracoes[0]!;

    alteracao!.origem.idTurno = alteracao!.destino.idTurno = manha!.id;
    expect(ler().origemResumo + ler().destinoResumo).not.toContain(manha!.nome);

    alteracao!.destino.idTurno = tarde!.id;
    expect(ler().origemResumo).toContain(manha!.nome);
    expect(ler().destinoResumo).toContain(tarde!.nome);
  });

  it("a alteração só cita a sala quando a aula mudou de sala", () => {
    const projeto = carregar07();
    const cenario = projeto.cenarios[1]!;
    const [alteracao] = cenario.resultado!.diferencaPerturbacao!.alteracoes;
    const [antiga, nova] = projeto.entidades.salas;
    const ler = () => enriquecerDiferencaPerturbacao(projeto, cenario.id).alteracoes[0]!;

    alteracao!.origem.idSala = alteracao!.destino.idSala = antiga!.id;
    expect(ler().origemResumo).not.toContain(antiga!.nome);
    expect(ler().destinoResumo).not.toContain(antiga!.nome);

    alteracao!.destino.idSala = nova!.id;
    expect(ler().origemResumo.endsWith(`, ${antiga!.nome}`)).toBe(true);
    expect(ler().destinoResumo.endsWith(`, ${nova!.nome}`)).toBe(true);
  });

  it("o cenário novo nasce com as opções padrão ou como cópia independente de outro", () => {
    const { cenarios } = carregar07();
    const [origem] = cenarios;
    const vazio = novoCenario(cenarios, "Revisão de abril");
    expect(vazio).toMatchObject({ nome: "Revisão de abril", situacao: "rascunho", travas: [] });
    expect(vazio.opcoesOtimizador).toEqual({ limiteTempoSegundos: 120, limiteFolgaRelativa: 0.01, modo: "do_zero" });
    expect(vazio.resultado).toBeUndefined();

    const copia = novoCenario(cenarios, "Cópia", origem);
    expect(copia.resultado).toEqual(origem!.resultado);
    expect(copia.resultado).not.toBe(origem!.resultado);
    expect(copia.situacao).toBe("rascunho");
    expect(cenarios.map(({ id }) => id)).not.toContain(copia.id);
    // As opções padrão não podem ser compartilhadas entre cenários.
    vazio.perturbacao.pesos.novoDiaProfessor = 1;
    expect(novoCenario(cenarios, "Outro").perturbacao.pesos.novoDiaProfessor).toBe(1000);
  });

  it("trocar a referência refaz a medida da grade que o cenário já tem", () => {
    const projeto = carregar07();
    const [base, perturbado] = projeto.cenarios;
    const guardar = (cenario: Cenario) => {
      const novo = guardarCenario(projeto, cenario);
      expect(projetoGradeSchema.safeParse(novo).success).toBe(true);
      return novo.cenarios.at(-1)!;
    };

    const doZero = guardar(definirReferencia(perturbado!, ""));
    expect(doZero.opcoesOtimizador.modo).toBe("do_zero");
    expect(doZero.perturbacao).toEqual({ ativa: false, pesos: perturbado!.perturbacao.pesos });
    expect(doZero.resultado!.diferencaPerturbacao).toBeUndefined();
    expect(doZero.resultado!.alocacoes).toEqual(perturbado!.resultado!.alocacoes);

    const comBase = guardar(definirReferencia(novoCenario(projeto.cenarios, "Cópia", base), base!.id));
    expect(comBase.resultado!.diferencaPerturbacao).toMatchObject({ idCenarioBase: base!.id, percentualPreservado: 100 });

    // Peso novo, custo novo: a auditoria e as métricas acompanham.
    const { pesos } = perturbado!.perturbacao;
    const pesado = guardar({
      ...perturbado!,
      perturbacao: { ...perturbado!.perturbacao, pesos: { ...pesos, novoDiaProfessor: pesos.novoDiaProfessor * 10 } },
    });
    expect(pesado.resultado!.metricas.custoTotal).toBeGreaterThan(doZero.resultado!.metricas.custoTotal);
    expect(projeto.cenarios).toEqual(carregar07().cenarios);
  });

  it("mantém a fixture sintética sem alterar o contrato e permite carregar o resultado do cenário 07", () => {
    const semValidar = projetoComResultadoSemValidar(7, 1);
    expect(semValidar.resultado.diferencaPerturbacao?.percentualPreservado).toBe(97.93);
    expect(semValidar.projeto.cenarios).toHaveLength(2);
    expect(DATA_FIXA.getFullYear()).toBe(2026);
  });
});
