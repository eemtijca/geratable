// Situação da grade no Início e recortes da linha do tempo e da semana.
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import {
  agruparPorSlot,
  janelasDoDia,
  primeiroNome,
  recortarEntidade,
  trechosDoDia,
} from "../componentes/grade/grade-utils";
import { atendeContraste } from "../dominio/contraste";
import { coresDisciplinaParaFundo } from "../dominio/identidade";
import { resumirSituacaoGrade } from "../dominio/situacao";

describe("situação da grade", () => {
  it("conta o que tem horário, no total e por turma, e muda de estado conforme falta aula", () => {
    const { projeto } = projetoComResultado(1);
    const idCenario = projeto.cenarios[0]!.id;
    const completa = resumirSituacaoGrade(projeto, idCenario);
    expect(completa).toMatchObject({ estado: "completa", faltam: 0, percentual: 100, pendentes: [] });

    const alocacoes = projeto.cenarios[0]!.resultado!.alocacoes;
    const evento = projeto.matrizCurricular.find((e) => e.id === alocacoes[0]!.idEvento)!;
    const removida = alocacoes.shift()!;
    const parcial = resumirSituacaoGrade(projeto, idCenario);
    expect(parcial).toMatchObject({ estado: "em_montagem", faltam: 1, percentual: 99 });
    expect(parcial.aulasPrevistas).toBe(completa.aulasPrevistas);
    expect(parcial.pendentes.map((p) => p.idEvento)).toEqual([removida.idEvento]);
    expect(parcial.turmas.filter((t) => t.faltam > 0).map((t) => t.idTurma)).toEqual(evento.idTurmas);

    projeto.cenarios[0]!.resultado!.status = "inviavel";
    expect(resumirSituacaoGrade(projeto, idCenario)).toMatchObject({ estado: "inviavel", aulasNaGrade: 0 });
    delete projeto.cenarios[0]!.resultado;
    expect(resumirSituacaoGrade(projeto, idCenario).estado).toBe("sem_grade");
    projeto.matrizCurricular = [];
    expect(resumirSituacaoGrade(projeto, idCenario)).toMatchObject({ estado: "sem_matriz", percentual: 0 });
  });
});

describe("recortes do dia", () => {
  it("todos os trechos juntos cobrem cada tempo uma vez e nenhuma aula some", () => {
    const { projeto } = projetoComResultado(1);
    const alocacoes = projeto.cenarios[0]!.resultado!.alocacoes;
    let geminadas = 0;
    for (const turma of projeto.entidades.turmas) {
      const recorte = recortarEntidade(projeto, alocacoes, "turma", turma.id);
      const turno = recorte.turnos[0]!;
      const porSlot = agruparPorSlot(recorte.alocacoes);
      let aulas = 0;
      for (const dia of projeto.calendario.diasLetivos) {
        const trechos = trechosDoDia(turno.tempos, porSlot, dia, turno.id);
        expect(trechos.reduce((soma, t) => soma + t.extensao, 0)).toBe(turno.tempos.length);
        for (const trecho of trechos) {
          aulas += trecho.alocacoes.length * trecho.extensao;
          if (trecho.extensao === 1) continue;
          geminadas += 1;
          const doTrecho = turno.tempos.filter(
            (t) => t.indice >= trecho.tempo.indice && t.indice < trecho.fim.indice,
          );
          expect(doTrecho.every((t) => t.intervaloAposMinutos === 0), "o intervalo separa o bloco").toBe(true);
        }
      }
      expect(aulas).toBe(recorte.alocacoes.length);
    }
    expect(geminadas).toBeGreaterThan(0);
  });

  it("janela é o tempo vazio entre a primeira e a última aula do dia", () => {
    const { projeto } = projetoComResultado(1);
    const modelo = projeto.cenarios[0]!.resultado!.alocacoes[0]!;
    const em = (indiceTempo: number) => ({ ...modelo, dia: 1, indiceTempo });
    expect([...janelasDoDia([em(1), em(4)], 1, modelo.idTurno)]).toEqual([2, 3]);
    expect(janelasDoDia([em(1)], 1, modelo.idTurno).size).toBe(0);
    expect(janelasDoDia([em(1), em(4)], 2, modelo.idTurno).size).toBe(0);
  });
});

describe("texto dos blocos", () => {
  it("abrevia para o primeiro nome sem parar no tratamento", () => {
    expect(["Ana Lima", "Profª. Ana Lima", "Professora Ana", "Prof. Rui", "Profeta Elias"].map(primeiroNome)).toEqual([
      "Ana",
      "Ana",
      "Ana",
      "Rui",
      "Profeta",
    ]);
  });

  it("tem contraste de 4,5 para 1 sobre qualquer cor de disciplina", () => {
    const niveis = ["00", "33", "66", "80", "99", "CC", "FF"];
    for (const r of niveis)
      for (const g of niveis)
        for (const b of niveis) {
          const { fundo, texto } = coresDisciplinaParaFundo(`#${r}${g}${b}`);
          expect(atendeContraste(fundo, texto), `${texto} sobre ${fundo}`).toBe(true);
        }
  });
});
