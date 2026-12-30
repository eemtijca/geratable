// Situação da grade no Início e o que cada visão da grade mostra.
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import { primeiroNome } from "../componentes/grade/grade-utils";
import { atendeContraste } from "../dominio/contraste";
import { detalharBancada, detalharGrade, juntarSeguidas, marcarHorarios, recortarGrade } from "../dominio/gradeAnalise";
import { chaveSlot, listarJanelas, obterBlocoDaAlocacao } from "../dominio/gradeBlocos";
import { coresDisciplinaParaFundo } from "../dominio/identidade";
import { resumirSituacaoGrade } from "../dominio/situacao";

describe("situação da grade", () => {
  it("conta o que tem horário, no total e por turma, e muda de estado conforme falta aula", () => {
    const { projeto } = projetoComResultado(1);
    const cenario = projeto.cenarios[0]!;
    const completa = resumirSituacaoGrade(projeto, cenario);
    expect(completa).toMatchObject({ estado: "completa", faltam: 0, percentual: 100 });
    expect(detalharBancada(projeto, cenario)).toEqual([]);

    const removida = cenario.resultado!.alocacoes.shift()!;
    const evento = projeto.matrizCurricular.find((e) => e.id === removida.idEvento)!;
    const parcial = resumirSituacaoGrade(projeto, cenario);
    expect(parcial).toMatchObject({ estado: "em_montagem", faltam: 1, percentual: 99 });
    expect(parcial.aulasPrevistas).toBe(completa.aulasPrevistas);
    expect(parcial.turmas.filter((t) => t.faltam > 0).map((t) => t.idTurma)).toEqual(evento.idTurmas);
    expect(detalharBancada(projeto, cenario)).toMatchObject([
      { idEvento: evento.id, tamanho: 1, disciplina: { id: evento.idDisciplina }, turmas: evento.idTurmas.map((id) => ({ id })) },
    ]);

    cenario.resultado!.status = "inviavel";
    expect(resumirSituacaoGrade(projeto, cenario)).toMatchObject({ estado: "inviavel", aulasNaGrade: 0 });
    delete cenario.resultado;
    expect(resumirSituacaoGrade(projeto, cenario)).toMatchObject({ estado: "sem_grade", percentual: 0 });
  });
});

describe("recortes da grade", () => {
  function abrir(numero: number) {
    const { projeto } = projetoComResultado(numero);
    return { projeto, grade: detalharGrade(projeto, projeto.cenarios[0]!) };
  }

  it("cada aula da turma aparece uma vez, e só divide o cartão com a que sai do lugar junto com ela", () => {
    const { projeto, grade } = abrir(1);
    let duplas = 0;
    let vizinhas = 0;
    for (const { id } of projeto.entidades.turmas) {
      const { aulas, cartoes, turnos } = recortarGrade(projeto, grade, "turma", id);
      expect(cartoes.flat().map((aula) => aula.id).sort()).toEqual(aulas.map((aula) => aula.id).sort());
      for (const cartao of cartoes) {
        if (cartao.length > 1) duplas++;
        expect(obterBlocoDaAlocacao(projeto, grade, cartao[0].id)).toEqual(cartao);
      }
      // No papel, duas avulsas seguidas também viram uma célula só; o intervalo sempre separa.
      const naImpressao = juntarSeguidas(turnos, aulas);
      vizinhas += cartoes.length - naImpressao.length;
      for (const [primeira, ...outras] of naImpressao) {
        const { tempos } = turnos.find((turno) => turno.id === primeira.idTurno)!;
        outras.forEach((aula, i) => {
          const { idEvento, dia, idTurno, idSala, indiceTempo } = primeira;
          expect(aula).toMatchObject({ idEvento, dia, idTurno, idSala, indiceTempo: indiceTempo + i + 1 });
          expect(tempos[indiceTempo + i]!.intervaloAposMinutos).toBe(0);
        });
      }
    }
    expect(duplas).toBeGreaterThan(0);
    expect(vizinhas).toBeGreaterThan(0);
  });

  it("a turma que mudou de turno continua mostrando as aulas que já tinha no outro", () => {
    const { projeto, grade } = abrir(5);
    const turma = projeto.entidades.turmas[0]!;
    const anterior = turma.idTurno;
    turma.idTurno = projeto.calendario.turnos.find(({ id }) => id !== anterior)!.id;
    const { aulas, turnos } = recortarGrade(projeto, grade, "turma", turma.id);
    expect(aulas.length).toBeGreaterThan(0);
    expect(turnos.map(({ id }) => id).sort()).toEqual([anterior, turma.idTurno].sort());
  });

  it("janela é o tempo vazio entre a primeira e a última aula do dia", () => {
    const aula = (dia: number, indiceTempo: number) => ({ dia, idTurno: "manha", indiceTempo });
    expect(listarJanelas([aula(1, 1), aula(1, 4)])).toEqual([aula(1, 2), aula(1, 3)]);
    expect(listarJanelas([aula(1, 1), aula(2, 4)])).toEqual([]);
  });

  it("no horário do professor, o indisponível vence a janela, e a janela vence o preferencial", () => {
    const horario = (indiceTempo: number) => ({ dia: 1, idTurno: "manha", indiceTempo });
    const professor = {
      ...projetoComResultado(1).projeto.entidades.professores[0]!,
      disponibilidade: [
        { ...horario(1), status: "indisponivel" as const },
        { ...horario(2), status: "preferencial" as const },
        { ...horario(4), status: "preferencial" as const },
        { ...horario(5), status: "disponivel" as const },
      ],
    };
    const marcas = marcarHorarios(professor, [horario(0), horario(3)]);
    expect([0, 1, 2, 3, 4, 5].map((indice) => marcas.get(chaveSlot(horario(indice))))).toEqual([
      undefined,
      "indisponivel",
      "janela",
      undefined,
      "preferencial",
      undefined,
    ]);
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
