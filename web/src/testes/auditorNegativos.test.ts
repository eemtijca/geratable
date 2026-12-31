// Testes negativos portados do auditor independente C#.
import { describe, expect, it } from "vitest";
import type { RequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import type { ResultadoOtimizacao } from "../contratos/resultado";
import type { Turno } from "../contratos/calendario";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { Professor } from "../contratos/entidades";
import { auditarGrade } from "../dominio/auditor";

function tempo(indice: number, inicio: number, duracao = 50, intervaloApos = 0) {
  return {
    indice,
    rotulo: `Tempo ${indice + 1}`,
    inicioMinutos: inicio,
    fimMinutos: inicio + duracao,
    intervaloAposMinutos: intervaloApos,
  };
}

function turno(id: string, nome: string, tempos: Turno["tempos"]): Turno {
  return { id, nome, tempos };
}

function evento(
  id: string,
  idDisciplina: string,
  idTurmas: string[],
  idProfessores: string[],
  extra: Partial<EventoMatriz> = {},
): EventoMatriz {
  return {
    id,
    idDisciplina,
    idTurmas,
    idProfessores,
    aulasSemanais: 1,
    padraoBlocos: [1],
    modoGeminacao: "livre",
    permiteDividirNoIntervalo: true,
    maximoAulasPorDia: 1,
    requisitoSala: { modo: "qualquer" },
    ...extra,
  };
}

function professor(id: string, habilitadas = ["disc_a", "disc_b", "disc_c"]): Professor {
  return {
    id,
    nome: `Professor ${id}`,
    disciplinasHabilitadas: habilitadas,
    cargaSemanalMinima: 0,
    cargaSemanalMaxima: 30,
    maximoAulasDiarias: 8,
    maximoAulasConsecutivas: 8,
    maximoDiasTrabalho: 7,
    disponibilidade: [],
  };
}

function requisicaoMinima(over: Partial<RequisicaoOtimizacao> = {}): RequisicaoOtimizacao {
  const base: RequisicaoOtimizacao = {
    versaoEsquema: 1,
    calendario: {
      diasLetivos: [1],
      turnos: [
        turno("manha", "Manhã", [tempo(0, 420), tempo(1, 470)]),
        turno("noite", "Noite", [tempo(0, 1140, 45), tempo(1, 1185, 45)]),
      ],
    },
    entidades: {
      unidades: [{ id: "unidade_a", nome: "Unidade A", deslocamentosMinutos: {} }],
      disciplinas: [
        { id: "disc_a", sigla: "A", nome: "Disciplina A", corHex: "#FDE8E4", cargaCognitiva: "baixa" },
        { id: "disc_b", sigla: "B", nome: "Disciplina B", corHex: "#E6EEFB", cargaCognitiva: "media" },
        { id: "disc_c", sigla: "C", nome: "Disciplina C", corHex: "#E3F3E8", cargaCognitiva: "baixa" },
      ],
      gruposRecursos: [],
      salas: [
        { id: "sala_1", nome: "Sala 1", idUnidade: "unidade_a", capacidade: 30, tipo: "regular", disciplinasExclusivas: [] },
      ],
      turmas: [
        { id: "turma_manha", nome: "Turma Manhã", serie: "1º", segmento: "medio", idTurno: "manha", idUnidade: "unidade_a", quantidadeAlunos: 20 },
        { id: "turma_noite", nome: "Turma Noite", serie: "1º", segmento: "medio", idTurno: "noite", idUnidade: "unidade_a", quantidadeAlunos: 20 },
      ],
      professores: [professor("prof_1")],
    },
    matrizCurricular: [evento("ev_a", "disc_a", ["turma_manha"], ["prof_1"])],
    restricoes: {
      globais: {
        janelasProfessores: { ativa: false, rigor: "preferencial", peso: 0 },
        compactacaoDiasProfessores: { ativa: false, rigor: "preferencial", peso: 0 },
        evitarMesmaDisciplinaDiasConsecutivos: { ativa: false, rigor: "preferencial", peso: 0 },
        priorizarCargaCognitivaAltaInicio: { ativa: false, rigor: "preferencial", peso: 0, indiceMaximoTempo: 1 },
        proibirAulaIsoladaProfessor: { ativa: false, rigor: "preferencial", peso: 0 },
        respeitarPreferenciasProfessores: { ativa: false, rigor: "preferencial", peso: 0 },
      },
      regrasPersonalizadas: [],
    },
    opcoesOtimizador: { limiteTempoSegundos: 10, limiteFolgaRelativa: 0.01, modo: "do_zero" },
    travas: [],
    perturbacao: { ativa: false, pesos: { novoDiaProfessor: 1000, mudancaDiaTurma: 100, trocaHorarioMesmoDia: 10 } },
  };
  return { ...base, ...over };
}

function resultadoCom(
  alocacoes: ResultadoOtimizacao["alocacoes"],
  extra: Partial<ResultadoOtimizacao> = {},
): ResultadoOtimizacao {
  return {
    status: "viavel",
    versaoMotor: "teste",
    resolvidoEm: "2026-02-01T09:00:00-03:00",
    metricas: {
      tempoMontagemMs: 1,
      tempoBuscaMs: 1,
      picoMemoriaMb: 10,
      custoTotal: 0,
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      otimoComprovado: false,
    },
    alocacoes,
    auditoria: [],
    ...extra,
  };
}

function aloc(id: string, idEvento: string, dia: number, idTurno: string, indiceTempo: number) {
  return { id, idEvento, dia, idTurno, indiceTempo };
}

describe("auditor TypeScript — negativos estruturais", () => {
  it("detecta choque em minutos absolutos entre turnos", () => {
    const req = requisicaoMinima({
      calendario: {
        diasLetivos: [1],
        turnos: [
          turno("manha", "Manhã", [tempo(0, 420, 50), tempo(1, 470, 50)]),
          turno("noite", "Noite", [tempo(0, 430, 60), tempo(1, 490, 60)]),
        ],
      },
      matrizCurricular: [
        evento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
        evento("ev_c", "disc_c", ["turma_noite"], ["prof_1"]),
      ],
    });
    const rel = auditarGrade(req, resultadoCom([aloc("a1", "ev_a", 1, "manha", 0), aloc("a2", "ev_c", 1, "noite", 0)]));
    expect(rel.valido).toBe(false);
    expect(rel.erros.some((e) => e.includes("choque em minutos absolutos"))).toBe(true);
  });

  it("detecta duas aulas da turma no mesmo horário", () => {
    const base = requisicaoMinima();
    const req = requisicaoMinima({
      entidades: { ...base.entidades, professores: [professor("prof_1"), professor("prof_2")] },
      matrizCurricular: [
        evento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
        evento("ev_b", "disc_b", ["turma_manha"], ["prof_2"]),
      ],
    });
    const rel = auditarGrade(req, resultadoCom([aloc("a1", "ev_a", 1, "manha", 0), aloc("a2", "ev_b", 1, "manha", 0)]));
    expect(rel.erros).toEqual(["turma turma_manha: duas aulas no mesmo slot (1, 'manha', 0)"]);
  });

  it("detecta deslocamento insuficiente entre unidades", () => {
    const req = requisicaoMinima({
      entidades: {
        ...requisicaoMinima().entidades,
        unidades: [
          { id: "unidade_a", nome: "Unidade A", deslocamentosMinutos: { unidade_b: 20 } },
          { id: "unidade_b", nome: "Unidade B", deslocamentosMinutos: { unidade_a: 20 } },
        ],
        turmas: [
          { id: "turma_manha", nome: "Turma Manhã", serie: "1º", segmento: "medio", idTurno: "manha", idUnidade: "unidade_a", quantidadeAlunos: 20 },
          { id: "turma_b", nome: "Turma B", serie: "1º", segmento: "medio", idTurno: "manha", idUnidade: "unidade_b", quantidadeAlunos: 20 },
        ],
      },
      matrizCurricular: [
        evento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
        evento("ev_b", "disc_b", ["turma_b"], ["prof_1"]),
      ],
    });
    const rel = auditarGrade(req, resultadoCom([aloc("a1", "ev_a", 1, "manha", 0), aloc("a2", "ev_b", 1, "manha", 1)]));
    expect(rel.valido).toBe(false);
    expect(rel.erros.some((e) => e.includes("deslocamento insuficiente"))).toBe(true);
  });

  it("detecta geminada rígida partida por intervalo", () => {
    const req = requisicaoMinima({
      calendario: {
        diasLetivos: [1],
        turnos: [turno("manha", "Manhã", [tempo(0, 420, 50, 15), tempo(1, 485, 50), tempo(2, 535, 50)])],
      },
      matrizCurricular: [
        evento("ev_g", "disc_a", ["turma_manha"], ["prof_1"], {
          aulasSemanais: 2,
          padraoBlocos: [2],
          modoGeminacao: "rigido",
          permiteDividirNoIntervalo: false,
          maximoAulasPorDia: 2,
        }),
      ],
    });
    const rel = auditarGrade(req, resultadoCom([aloc("a1", "ev_g", 1, "manha", 0), aloc("a2", "ev_g", 1, "manha", 1)]));
    expect(rel.valido).toBe(false);
    expect(rel.erros.some((e) => e.includes("blocos rígidos"))).toBe(true);
  });

  it("não soma janelas entre turnos e conta janela real no mesmo turno", () => {
    const turnos = [
      turno("manha", "Manhã", [tempo(0, 420, 50), tempo(1, 470, 50), tempo(2, 520, 50)]),
      turno("noite", "Noite", [tempo(0, 1140, 45), tempo(1, 1185, 45), tempo(2, 1230, 45)]),
    ];
    const falsa = requisicaoMinima({
      calendario: { diasLetivos: [1], turnos },
      matrizCurricular: [
        evento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
        evento("ev_c", "disc_c", ["turma_noite"], ["prof_1"]),
      ],
    });
    const relFalsa = auditarGrade(falsa, resultadoCom([aloc("a1", "ev_a", 1, "manha", 0), aloc("a2", "ev_c", 1, "noite", 2)]));
    expect(relFalsa.valido).toBe(true);
    expect(relFalsa.contagens.janelasTotais).toBe(0);

    const real = requisicaoMinima({
      calendario: { diasLetivos: [1], turnos },
      matrizCurricular: [
        evento("ev_a", "disc_a", ["turma_manha"], ["prof_1"]),
        evento("ev_b", "disc_b", ["turma_manha"], ["prof_1"]),
        evento("ev_c", "disc_c", ["turma_noite"], ["prof_1"]),
      ],
    });
    const relReal = auditarGrade(real, resultadoCom([
      aloc("a1", "ev_a", 1, "manha", 0),
      aloc("a2", "ev_b", 1, "manha", 2),
      aloc("a3", "ev_c", 1, "noite", 1),
    ]));
    expect(relReal.valido).toBe(true);
    expect(relReal.contagens.janelasTotais).toBe(1);
  });

  it("detecta quebra de trava, divergência de métrica e item divergente", () => {
    const req = requisicaoMinima({
      travas: [{ id: "tr1", idEvento: "ev_a", dia: 1, idTurno: "manha", indiceTempo: 1 }],
    });
    const relTrava = auditarGrade(req, resultadoCom([aloc("a1", "ev_a", 1, "manha", 0)]));
    expect(relTrava.valido).toBe(false);
    expect(relTrava.erros.some((e) => e.includes("trava tr1"))).toBe(true);

    const reqGlobais = requisicaoMinima();
    reqGlobais.restricoes.globais.proibirAulaIsoladaProfessor = {
      ativa: true,
      rigor: "preferencial",
      peso: 10,
    };
    const itemEsperado = {
      id: "aud_global_proibirAulaIsoladaProfessor",
      idRegra: "proibirAulaIsoladaProfessor",
      origem: "global" as const,
      rigor: "preferencial" as const,
      satisfeita: false,
      violacoes: 1,
      penalidade: 10,
      descricao: "Ocorrências de professor em turno/dia com exatamente uma aula.",
    };
    const valido = resultadoCom([aloc("a1", "ev_a", 1, "manha", 0)], {
      auditoria: [itemEsperado],
      metricas: { ...resultadoCom([]).metricas, custoTotal: 10, penalidadePreferencial: 10 },
    });
    const relValido = auditarGrade(reqGlobais, valido);
    expect(relValido.valido).toBe(true);
    expect(relValido.custoTotal).toBe(10);

    const divergente = resultadoCom([aloc("a1", "ev_a", 1, "manha", 0)], {
      auditoria: [{ ...itemEsperado, penalidade: 999 }],
      metricas: { ...resultadoCom([]).metricas, custoTotal: 10, penalidadePreferencial: 10 },
    });
    const relDiv = auditarGrade(reqGlobais, divergente);
    expect(relDiv.valido).toBe(false);
    expect(relDiv.erros.some((e) => e.includes("penalidade"))).toBe(true);

    const metricaErrada = resultadoCom([aloc("a1", "ev_a", 1, "manha", 0)], {
      metricas: { ...resultadoCom([]).metricas, custoTotal: 123 },
    });
    expect(auditarGrade(requisicaoMinima(), metricaErrada).erros.some((e) => e.includes("metricas.custoTotal"))).toBe(true);
  });
});
