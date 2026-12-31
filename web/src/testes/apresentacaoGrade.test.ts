// Situação da grade no Início e o que cada visão da grade mostra.
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import { descreverSalas, primeiroNome } from "../componentes/grade/grade-utils";
import type { Sala } from "../contratos/entidades";
import { atendeContraste } from "../dominio/contraste";
import {
  detalharBancada,
  detalharGrade,
  juntarSeguidas,
  marcarHorarios,
  ondeVer,
  recortarGrade,
} from "../dominio/gradeAnalise";
import { antesDoIntervalo, chaveSlot, emSequencia, listarJanelas, obterBlocoDaAlocacao } from "../dominio/gradeBlocos";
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

  it.each([1, 3])("cada aula aparece uma vez, no cartão das que saem do lugar junto com ela: Cenário 0%i", (numero) => {
    const { projeto, grade } = abrir(numero);
    const { turnos } = projeto.calendario;
    const quantos = { duplos: 0, emDuasSalas: 0, vizinhos: 0 };
    for (const { id } of projeto.entidades.turmas) {
      const { aulas, cartoes } = recortarGrade(projeto, grade, "turma", id);
      expect(cartoes.flat().map((aula) => aula.id).sort()).toEqual(aulas.map((aula) => aula.id).sort());
      for (const cartao of cartoes) {
        // Só o intervalo, que tem uma linha para ele, parte o bloco em dois cartões.
        const bloco = obterBlocoDaAlocacao(projeto, grade, cartao[0].id)!;
        expect(emSequencia(bloco, (aula) => antesDoIntervalo(turnos, aula))).toContainEqual(cartao);
        if (cartao.length > 1) quantos.duplos++;
        if (cartao.some(({ idSala }) => idSala !== cartao[0].idSala)) quantos.emDuasSalas++;
      }
      // Duas avulsas seguidas são dois cartões, porque cada uma sai sozinha.
      quantos.vizinhos += cartoes.length - juntarSeguidas(turnos, aulas).length;
    }
    expect(quantos.duplos).toBeGreaterThan(0);
    expect(numero === 1 ? quantos.vizinhos : quantos.emDuasSalas).toBeGreaterThan(0);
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

  it("para mostrar uma aula, muda o mínimo do que está na tela", () => {
    const { projeto } = projetoComResultado(3);
    const { turmas, professores } = projeto.entidades;
    const daGrade = detalharGrade(projeto, projeto.cenarios[0]!).find(({ idSala }) => idSala)!;
    const aula = { ...daGrade, turmas: turmas.slice(0, 2), professores: professores.slice(0, 2) };
    for (const [visao, donos] of [["turma", turmas], ["professor", professores]] as const) {
      const [primeiro, segundo, outro] = donos.map(({ id }) => id);
      expect(ondeVer(aula, visao, segundo!)).toEqual([visao, segundo]);
      expect(ondeVer(aula, visao, outro!)).toEqual([visao, primeiro]);
    }
    expect(ondeVer(aula, "sala", "outra")).toEqual(["sala", aula.idSala]);
    // A visão que não tem como mostrá-la dá lugar à da turma.
    expect(ondeVer({ ...aula, idSala: undefined }, "sala", "outra")).toEqual(["turma", turmas[0]!.id]);
    expect(ondeVer(aula, "geral", aula.idTurno)).toEqual(["turma", turmas[0]!.id]);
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
  it("diz as salas na ordem em que o bloco passa por elas", () => {
    const [uma, outra] = projetoComResultado(3).projeto.entidades.salas as [Sala, Sala];
    expect(descreverSalas([uma, uma])).toBe(uma.nome);
    expect(descreverSalas([uma, outra, outra, uma])).toBe(`${uma.nome}, depois ${outra.nome}, depois ${uma.nome}`);
    expect(descreverSalas([undefined, outra])).toBe(`Sem sala, depois ${outra.nome}`);
  });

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
