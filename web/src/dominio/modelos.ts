// Geradores puros de modelos prontos da rede pública e da escola de exemplo.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { TempoTurno, Turno } from "../contratos/calendario";
import type { Disciplina, Professor, Sala, Turma, Unidade } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { RestricoesGlobais } from "../contratos/restricoes";
import type { Cenario } from "../contratos/cenarios";
import { PALETA_DISCIPLINAS, type ParDisciplina } from "./identidade";
import { dataHoraIsoLocal } from "./utilidades";

function criarTempos(
  inicioMinutos: number,
  quantidade: number,
  duracaoMinutos: number,
  intervalosApos: Record<number, number> = {},
): TempoTurno[] {
  const tempos: TempoTurno[] = [];
  let cursor = inicioMinutos;
  for (let i = 0; i < quantidade; i++) {
    const intervalo = intervalosApos[i] ?? 0;
    tempos.push({
      indice: i,
      rotulo: `${i + 1}º tempo`,
      inicioMinutos: cursor,
      fimMinutos: cursor + duracaoMinutos,
      intervaloAposMinutos: intervalo,
    });
    cursor += duracaoMinutos + intervalo;
  }
  return tempos;
}

function turno(id: string, nome: string, tempos: TempoTurno[]): Turno {
  return { id, nome, tempos };
}

function disciplinaDoPar(
  par: ParDisciplina,
  id: string,
  nome: string,
  sigla: string,
  cargaCognitiva?: Disciplina["cargaCognitiva"],
): Disciplina {
  return {
    id,
    sigla,
    nome,
    corHex: par.corHex,
    cargaCognitiva: cargaCognitiva ?? par.cargaCognitiva,
  };
}

function globaisPadrao(): RestricoesGlobais {
  return {
    janelasProfessores: { ativa: true, rigor: "preferencial", peso: 100 },
    compactacaoDiasProfessores: { ativa: true, rigor: "preferencial", peso: 50 },
    evitarMesmaDisciplinaDiasConsecutivos: { ativa: true, rigor: "preferencial", peso: 30 },
    priorizarCargaCognitivaAltaInicio: {
      ativa: true,
      rigor: "preferencial",
      peso: 40,
      indiceMaximoTempo: 3,
    },
    proibirAulaIsoladaProfessor: { ativa: true, rigor: "preferencial", peso: 20 },
    respeitarPreferenciasProfessores: { ativa: true, rigor: "preferencial", peso: 20 },
  };
}

function cenarioPadrao(criadoEm: string): Cenario {
  return {
    id: "cenario_base",
    nome: "Cenário base",
    situacao: "rascunho",
    criadoEm,
    opcoesOtimizador: {
      limiteTempoSegundos: 120,
      limiteFolgaRelativa: 0.01,
      modo: "do_zero",
    },
    travas: [],
    perturbacao: {
      ativa: false,
      pesos: {
        novoDiaProfessor: 1000,
        mudancaDiaTurma: 100,
        trocaHorarioMesmoDia: 10,
      },
    },
  };
}

function professor(
  id: string,
  nome: string,
  disciplinasHabilitadas: string[],
  maximoAulasDiarias = 6,
): Professor {
  return {
    id,
    nome,
    disciplinasHabilitadas,
    cargaSemanalMinima: 0,
    cargaSemanalMaxima: 40,
    maximoAulasDiarias,
    maximoAulasConsecutivas: maximoAulasDiarias,
    maximoDiasTrabalho: 5,
    disponibilidade: [],
  };
}

function criarProjetoEstruturado(entrada: {
  id: string;
  nomeEscola: string;
  anoLetivo: number;
  criadoEm: string;
  diasLetivos: number[];
  turnos: Turno[];
  disciplinas: Disciplina[];
  salas: Sala[];
  turmas: Turma[];
  professores: Professor[];
  eventos: EventoMatriz[];
  gruposRecursos?: ProjetoGrade["entidades"]["gruposRecursos"];
  unidades?: Unidade[];
}): ProjetoGrade {
  return {
    versaoEsquema: 1,
    projeto: {
      id: entrada.id,
      nomeEscola: entrada.nomeEscola,
      anoLetivo: entrada.anoLetivo,
      criadoEm: entrada.criadoEm,
      atualizadoEm: entrada.criadoEm,
    },
    calendario: {
      diasLetivos: entrada.diasLetivos,
      turnos: entrada.turnos,
    },
    entidades: {
      unidades: entrada.unidades ?? [{ id: "unidade_principal", nome: "Unidade Principal", deslocamentosMinutos: {} }],
      disciplinas: entrada.disciplinas,
      gruposRecursos: entrada.gruposRecursos ?? [],
      salas: entrada.salas,
      turmas: entrada.turmas,
      professores: entrada.professores,
    },
    matrizCurricular: entrada.eventos,
    restricoes: {
      globais: globaisPadrao(),
      regrasPersonalizadas: [],
    },
    cenarios: [cenarioPadrao(entrada.criadoEm)],
  };
}

function eventoMatriz(entrada: {
  id: string;
  idDisciplina: string;
  idTurmas: string[];
  idProfessores: string[];
  aulasSemanais: number;
  modoGeminacao?: EventoMatriz["modoGeminacao"];
  requisitoSala?: EventoMatriz["requisitoSala"];
}): EventoMatriz {
  const modo = entrada.modoGeminacao ?? "livre";
  const padraoBlocos =
    modo === "rigido" && entrada.aulasSemanais % 2 === 0
      ? Array.from({ length: entrada.aulasSemanais / 2 }, () => 2)
      : Array.from({ length: entrada.aulasSemanais }, () => 1);
  return {
    id: entrada.id,
    idDisciplina: entrada.idDisciplina,
    idTurmas: entrada.idTurmas,
    idProfessores: entrada.idProfessores,
    aulasSemanais: entrada.aulasSemanais,
    padraoBlocos,
    modoGeminacao: modo,
    permiteDividirNoIntervalo: false,
    maximoAulasPorDia: Math.min(3, entrada.aulasSemanais),
    requisitoSala: entrada.requisitoSala ?? { modo: "sala_base" },
  };
}

export function criarModeloFundamental(agora = new Date()): ProjetoGrade {
  const criadoEm = dataHoraIsoLocal(agora);
  const turnos = [
    turno("manha", "Manhã", criarTempos(420, 5, 50, { 1: 15 })),
    turno("tarde", "Tarde", criarTempos(780, 5, 50, { 1: 15 })),
  ];
  const disciplinas = [
    disciplinaDoPar(PALETA_DISCIPLINAS[0]!, "lingua_portuguesa", "Língua Portuguesa", "LP", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[1]!, "matematica", "Matemática", "MAT", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[2]!, "ciencias", "Ciências", "CIE", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[3]!, "historia", "História", "HIS", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[4]!, "geografia", "Geografia", "GEO", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[8]!, "ingles", "Língua Inglesa", "ING", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[9]!, "arte", "Arte", "ART", "baixa"),
    disciplinaDoPar(PALETA_DISCIPLINAS[10]!, "educacao_fisica", "Educação Física", "EF", "baixa"),
  ];
  const salas: Sala[] = [
    { id: "sala_6a", nome: "Sala 6º Ano A", idUnidade: "unidade_principal", capacidade: 30, tipo: "regular", disciplinasExclusivas: [] },
    { id: "sala_6b", nome: "Sala 6º Ano B", idUnidade: "unidade_principal", capacidade: 30, tipo: "regular", disciplinasExclusivas: [] },
  ];
  const turmas: Turma[] = [
    { id: "turma_6a", nome: "6º Ano A", serie: "6º ano", segmento: "fundamental_2", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 28, idSalaBase: "sala_6a" },
    { id: "turma_6b", nome: "6º Ano B", serie: "6º ano", segmento: "fundamental_2", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 28, idSalaBase: "sala_6b" },
  ];
  const professores: Professor[] = [
    professor("prof_linguagens", "Ana Paula Ferreira", ["lingua_portuguesa", "ingles", "arte"]),
    professor("prof_exatas", "Carlos Eduardo Souza", ["matematica", "ciencias"]),
    professor("prof_humanas", "Mariana Alves Costa", ["historia", "geografia"]),
    professor("prof_edf", "Rafael Lima Santos", ["educacao_fisica"]),
  ];
  const habilitado = (idDisciplina: string) => professores.find((p) => p.disciplinasHabilitadas.includes(idDisciplina))!.id;
  const cargas: Record<string, number> = {
    lingua_portuguesa: 3,
    matematica: 3,
    ciencias: 2,
    historia: 2,
    geografia: 2,
    ingles: 1,
    arte: 1,
    educacao_fisica: 2,
  };
  const eventos: EventoMatriz[] = [];
  for (const turma of turmas) {
    for (const disciplina of disciplinas) {
      eventos.push(
        eventoMatriz({
          id: `ev_${turma.id}_${disciplina.id}`,
          idDisciplina: disciplina.id,
          idTurmas: [turma.id],
          idProfessores: [habilitado(disciplina.id)],
          aulasSemanais: cargas[disciplina.id] ?? 1,
          requisitoSala: disciplina.id === "educacao_fisica" ? { modo: "qualquer" } : { modo: "sala_base" },
        }),
      );
    }
  }
  return criarProjetoEstruturado({
    id: "projeto_modelo_fundamental",
    nomeEscola: "Escola Estadual Modelo Fundamental",
    anoLetivo: agora.getFullYear(),
    criadoEm,
    diasLetivos: [1, 2, 3, 4, 5],
    turnos,
    disciplinas,
    salas,
    turmas,
    professores,
    eventos,
  });
}

export function criarModeloMedioRegular(agora = new Date()): ProjetoGrade {
  const criadoEm = dataHoraIsoLocal(agora);
  const turnos = [
    turno("manha", "Manhã", criarTempos(420, 5, 50, { 1: 15 })),
    turno("noite", "Noite", criarTempos(1140, 5, 45, { 1: 15 })),
  ];
  const disciplinas = [
    disciplinaDoPar(PALETA_DISCIPLINAS[0]!, "lingua_portuguesa", "Língua Portuguesa", "LP", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[1]!, "matematica", "Matemática", "MAT", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[5]!, "biologia", "Biologia", "BIO", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[6]!, "fisica", "Física", "FIS", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[7]!, "quimica", "Química", "QUI", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[3]!, "historia", "História", "HIS", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[4]!, "geografia", "Geografia", "GEO", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[11]!, "filosofia", "Filosofia", "FIL", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[8]!, "ingles", "Língua Inglesa", "ING", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[9]!, "arte", "Arte", "ART", "baixa"),
    disciplinaDoPar(PALETA_DISCIPLINAS[10]!, "educacao_fisica", "Educação Física", "EF", "baixa"),
  ];
  const salas: Sala[] = [
    { id: "sala_1a", nome: "Sala 1º Ano A", idUnidade: "unidade_principal", capacidade: 35, tipo: "regular", disciplinasExclusivas: [] },
    { id: "sala_1b", nome: "Sala 1º Ano B", idUnidade: "unidade_principal", capacidade: 35, tipo: "regular", disciplinasExclusivas: [] },
  ];
  const turmas: Turma[] = [
    { id: "turma_1a", nome: "1º Ano A", serie: "1º ano", segmento: "medio", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 32, idSalaBase: "sala_1a" },
    { id: "turma_1b", nome: "1º Ano B", serie: "1º ano", segmento: "medio", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 32, idSalaBase: "sala_1b" },
  ];
  const professores: Professor[] = [
    professor("prof_lp", "Beatriz Nogueira", ["lingua_portuguesa", "arte"]),
    professor("prof_mat", "Diego Martins", ["matematica", "fisica"]),
    professor("prof_nat", "Helena Ribeiro", ["biologia", "quimica"]),
    professor("prof_hum", "João Pedro Carvalho", ["historia", "geografia", "filosofia"]),
    professor("prof_ing", "Luciana Prado", ["ingles"]),
    professor("prof_ef", "Marcos Vinícius Silva", ["educacao_fisica"]),
  ];
  const habilitado = (idDisciplina: string) => professores.find((p) => p.disciplinasHabilitadas.includes(idDisciplina))!.id;
  const cargas: Record<string, number> = {
    lingua_portuguesa: 3,
    matematica: 3,
    biologia: 2,
    fisica: 2,
    quimica: 2,
    historia: 2,
    geografia: 2,
    filosofia: 1,
    ingles: 1,
    arte: 1,
    educacao_fisica: 2,
  };
  const eventos: EventoMatriz[] = [];
  for (const turma of turmas) {
    for (const disciplina of disciplinas) {
      eventos.push(
        eventoMatriz({
          id: `ev_${turma.id}_${disciplina.id}`,
          idDisciplina: disciplina.id,
          idTurmas: [turma.id],
          idProfessores: [habilitado(disciplina.id)],
          aulasSemanais: cargas[disciplina.id] ?? 1,
          requisitoSala: disciplina.id === "educacao_fisica" ? { modo: "qualquer" } : { modo: "sala_base" },
        }),
      );
    }
  }
  return criarProjetoEstruturado({
    id: "projeto_modelo_medio_regular",
    nomeEscola: "Escola Estadual Modelo Ensino Médio",
    anoLetivo: agora.getFullYear(),
    criadoEm,
    diasLetivos: [1, 2, 3, 4, 5],
    turnos,
    disciplinas,
    salas,
    turmas,
    professores,
    eventos,
  });
}

export function criarModeloTempoIntegralEeep(agora = new Date()): ProjetoGrade {
  const criadoEm = dataHoraIsoLocal(agora);
  const turnos = [
    turno("integral", "Tempo Integral", criarTempos(420, 9, 50, { 1: 15, 4: 60, 5: 15 })),
  ];
  const disciplinas = [
    disciplinaDoPar(PALETA_DISCIPLINAS[0]!, "lingua_portuguesa", "Língua Portuguesa", "LP", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[1]!, "matematica", "Matemática", "MAT", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[5]!, "biologia", "Biologia", "BIO", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[6]!, "fisica", "Física", "FIS", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[7]!, "quimica", "Química", "QUI", "alta"),
    disciplinaDoPar(PALETA_DISCIPLINAS[3]!, "historia", "História", "HIS", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[4]!, "geografia", "Geografia", "GEO", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[8]!, "ingles", "Língua Inglesa", "ING", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[9]!, "arte", "Arte", "ART", "baixa"),
    disciplinaDoPar(PALETA_DISCIPLINAS[10]!, "educacao_fisica", "Educação Física", "EF", "baixa"),
    disciplinaDoPar(PALETA_DISCIPLINAS[11]!, "projeto_vida", "Projeto de Vida", "PV", "media"),
    disciplinaDoPar(PALETA_DISCIPLINAS[2]!, "base_tecnica", "Base Técnica e Profissional", "BTP", "alta"),
  ];
  const salas: Sala[] = [
    { id: "sala_integral_a", nome: "Sala Integral A", idUnidade: "unidade_principal", capacidade: 40, tipo: "regular", disciplinasExclusivas: [] },
    { id: "sala_integral_b", nome: "Sala Integral B", idUnidade: "unidade_principal", capacidade: 40, tipo: "regular", disciplinasExclusivas: [] },
    { id: "lab_integral", nome: "Laboratório Integrado", idUnidade: "unidade_principal", capacidade: 40, tipo: "laboratorio", disciplinasExclusivas: [] },
  ];
  const turmas: Turma[] = [
    { id: "turma_integral_a", nome: "1º Ano Integral A", serie: "1º ano", segmento: "medio_integral", idTurno: "integral", idUnidade: "unidade_principal", quantidadeAlunos: 36, idSalaBase: "sala_integral_a" },
    { id: "turma_integral_b", nome: "1º Ano Integral B", serie: "1º ano", segmento: "medio_integral", idTurno: "integral", idUnidade: "unidade_principal", quantidadeAlunos: 36, idSalaBase: "sala_integral_b" },
  ];
  const professores: Professor[] = [
    professor("prof_lp", "Camila Andrade", ["lingua_portuguesa", "arte", "projeto_vida"], 9),
    professor("prof_mat", "Bruno Henrique Costa", ["matematica", "fisica"], 9),
    professor("prof_nat", "Daniela Rocha", ["biologia", "quimica"], 9),
    professor("prof_hum", "Eduardo Vieira", ["historia", "geografia", "projeto_vida"], 9),
    professor("prof_ing", "Fernanda Lopes", ["ingles"], 9),
    professor("prof_ef", "Gustavo Pereira", ["educacao_fisica"], 9),
    professor("prof_tecnico", "Patrícia Moura", ["base_tecnica"], 9),
  ];
  const habilitado = (idDisciplina: string) => professores.find((p) => p.disciplinasHabilitadas.includes(idDisciplina))!.id;
  const cargas: Record<string, number> = {
    lingua_portuguesa: 4,
    matematica: 4,
    biologia: 3,
    fisica: 3,
    quimica: 3,
    historia: 3,
    geografia: 2,
    ingles: 2,
    arte: 2,
    educacao_fisica: 2,
    projeto_vida: 2,
    base_tecnica: 4,
  };
  const eventos: EventoMatriz[] = [];
  for (const turma of turmas) {
    for (const disciplina of disciplinas) {
      eventos.push(
        eventoMatriz({
          id: `ev_${turma.id}_${disciplina.id}`,
          idDisciplina: disciplina.id,
          idTurmas: [turma.id],
          idProfessores: [habilitado(disciplina.id)],
          aulasSemanais: cargas[disciplina.id] ?? 2,
          requisitoSala:
            disciplina.id === "base_tecnica"
              ? { modo: "grupo_recursos", idGrupoRecursos: "grupo_laboratorios" }
              : disciplina.id === "educacao_fisica"
                ? { modo: "qualquer" }
                : { modo: "sala_base" },
        }),
      );
    }
  }
  return criarProjetoEstruturado({
    id: "projeto_modelo_tempo_integral_eeep",
    nomeEscola: "Escola Estadual Modelo Tempo Integral",
    anoLetivo: agora.getFullYear(),
    criadoEm,
    diasLetivos: [1, 2, 3, 4, 5],
    turnos,
    disciplinas,
    salas,
    gruposRecursos: [{ id: "grupo_laboratorios", nome: "Laboratórios Integrados", idsSalas: ["lab_integral"] }],
    turmas,
    professores,
    eventos,
  });
}

export function criarEscolaExemplo(agora = new Date()): ProjetoGrade {
  const base = criarModeloMedioRegular(agora);
  const salasExtras: Sala[] = [
    { id: "sala_2a", nome: "Sala 2º Ano A", idUnidade: "unidade_principal", capacidade: 35, tipo: "regular", disciplinasExclusivas: [] },
    { id: "sala_2b", nome: "Sala 2º Ano B", idUnidade: "unidade_principal", capacidade: 35, tipo: "regular", disciplinasExclusivas: [] },
    { id: "sala_3a", nome: "Sala 3º Ano A", idUnidade: "unidade_principal", capacidade: 35, tipo: "regular", disciplinasExclusivas: [] },
  ];
  const turmasExtras: Turma[] = [
    { id: "turma_2a", nome: "2º Ano A", serie: "2º ano", segmento: "medio", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 33, idSalaBase: "sala_2a" },
    { id: "turma_2b", nome: "2º Ano B", serie: "2º ano", segmento: "medio", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 33, idSalaBase: "sala_2b" },
    { id: "turma_3a", nome: "3º Ano A", serie: "3º ano", segmento: "medio", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 31, idSalaBase: "sala_3a" },
  ];
  const professores = base.entidades.professores.map((p) => ({
    ...p,
    cargaSemanalMaxima: 60,
    maximoAulasDiarias: 6,
    maximoAulasConsecutivas: 6,
    disponibilidade: p.disponibilidade.map((d) => ({ ...d })),
  }));
  const habilitado = (idDisciplina: string) =>
    professores.find((p) => p.disciplinasHabilitadas.includes(idDisciplina))?.id ?? professores[0]!.id;
  const eventos = [...base.matrizCurricular];
  const cargas: Record<string, number> = {
    lingua_portuguesa: 3,
    matematica: 3,
    biologia: 2,
    fisica: 2,
    quimica: 2,
    historia: 2,
    geografia: 2,
    filosofia: 1,
    ingles: 1,
    arte: 1,
    educacao_fisica: 2,
  };
  for (const turma of turmasExtras) {
    for (const disciplina of base.entidades.disciplinas) {
      eventos.push(
        eventoMatriz({
          id: `ev_${turma.id}_${disciplina.id}`,
          idDisciplina: disciplina.id,
          idTurmas: [turma.id],
          idProfessores: [habilitado(disciplina.id)],
          aulasSemanais: cargas[disciplina.id] ?? 1,
          requisitoSala: disciplina.id === "educacao_fisica" ? { modo: "qualquer" } : { modo: "sala_base" },
        }),
      );
    }
  }
  return {
    ...base,
    projeto: {
      ...base.projeto,
      id: "projeto_escola_exemplo",
      nomeEscola: "Escola Estadual de Ensino Médio Boa Esperança",
    },
    entidades: {
      ...base.entidades,
      salas: [...base.entidades.salas, ...salasExtras],
      turmas: [...base.entidades.turmas, ...turmasExtras],
      professores,
    },
    matrizCurricular: eventos,
  };
}

export function criarProjetoMinimo(
  nomeEscola: string,
  anoLetivo: number,
  agora = new Date(),
): ProjetoGrade {
  const criadoEm = dataHoraIsoLocal(agora);
  return criarProjetoEstruturado({
    id: "projeto_importado",
    nomeEscola: nomeEscola.trim() || "Novo projeto escolar",
    anoLetivo,
    criadoEm,
    diasLetivos: [1, 2, 3, 4, 5],
    turnos: [turno("manha", "Manhã", criarTempos(420, 5, 50, { 1: 15 }))],
    disciplinas: [disciplinaDoPar(PALETA_DISCIPLINAS[0]!, "disciplina_geral", "Disciplina inicial", "GER", "media")],
    salas: [{ id: "sala_geral", nome: "Sala geral", idUnidade: "unidade_principal", capacidade: 30, tipo: "regular", disciplinasExclusivas: [] }],
    turmas: [{ id: "turma_geral", nome: "Turma inicial", serie: "Série inicial", segmento: "fundamental_2", idTurno: "manha", idUnidade: "unidade_principal", quantidadeAlunos: 25, idSalaBase: "sala_geral" }],
    professores: [professor("prof_geral", "Professor inicial", ["disciplina_geral"], 5)],
    eventos: [eventoMatriz({ id: "ev_geral", idDisciplina: "disciplina_geral", idTurmas: ["turma_geral"], idProfessores: ["prof_geral"], aulasSemanais: 1 })],
  });
}
