// Projetos de partida: em branco ou com uma escola pequena montada pelos mesmos cadastros que a interface usa.
import type { Turno } from "../contratos/calendario";
import type { Turma } from "../contratos/entidades";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import {
  criarSalasBase,
  novaDisciplina,
  novaSala,
  novaTurma,
  novasDisciplinasPadrao,
  novasTurmas,
  novoProfessor,
  type SiglaPadrao,
} from "./cadastros";
import { montarTempos, temposDoPeriodo } from "./calendario";
import { novoCenario } from "./cenarios";
import { guardarEvento, guardarEventoProvisorio, proporEvento } from "./matriz";
import { dataHoraIsoLocal, indexarPorId } from "./utilidades";

/** Só o calendário, a unidade e as diretrizes mais comuns: o resto vem de quem chama. */
export function criarProjetoEmBranco(nomeEscola: string, anoLetivo: number, agora = new Date()): ProjetoGrade {
  const criadoEm = dataHoraIsoLocal(agora);
  return {
    versaoEsquema: 1,
    projeto: { id: `projeto_${agora.getTime().toString(36)}`, nomeEscola, anoLetivo, criadoEm, atualizadoEm: criadoEm },
    calendario: {
      diasLetivos: [1, 2, 3, 4, 5],
      turnos: [{ id: "manha", nome: "Manhã", tempos: temposDoPeriodo("Manhã") }],
    },
    entidades: {
      unidades: [{ id: "unidade_principal", nome: "Unidade Principal", deslocamentosMinutos: {} }],
      disciplinas: [],
      gruposRecursos: [],
      salas: [],
      turmas: [],
      professores: [],
    },
    matrizCurricular: [],
    restricoes: {
      globais: {
        janelasProfessores: { ativa: true, rigor: "preferencial", peso: 100 },
        compactacaoDiasProfessores: { ativa: true, rigor: "preferencial", peso: 50 },
        evitarMesmaDisciplinaDiasConsecutivos: { ativa: true, rigor: "preferencial", peso: 30 },
        priorizarCargaCognitivaAltaInicio: { ativa: true, rigor: "preferencial", peso: 40, indiceMaximoTempo: 3 },
        proibirAulaIsoladaProfessor: { ativa: true, rigor: "preferencial", peso: 20 },
        respeitarPreferenciasProfessores: { ativa: true, rigor: "preferencial", peso: 20 },
      },
      regrasPersonalizadas: [],
    },
    cenarios: [{ ...novoCenario([], "Cenário base"), criadoEm }],
  };
}

/** Põe um cadastro provisório onde o contrato exige ao menos um e ainda não há nenhum. */
export function completarCadastros(rascunho: ProjetoGrade): void {
  const { disciplinas, turmas, salas } = rascunho.entidades;
  if (disciplinas.length === 0) disciplinas.push(novaDisciplina(rascunho, "Disciplina inicial"));
  if (turmas.length === 0) turmas.push(novaTurma(rascunho, "Turma inicial"));
  if (salas.length === 0) criarSalasBase(rascunho);
  if (rascunho.matrizCurricular.length === 0) guardarEventoProvisorio(rascunho);
}

interface Modelo {
  nomeEscola: string;
  turnos: Turno[];
  /** Duas turmas, A e B, no primeiro turno. */
  serie: string;
  segmento: Turma["segmento"];
  alunos: number;
  /** Aulas de cada turma na semana. */
  aulas: Partial<Record<SiglaPadrao, number>>;
  professores: Record<string, readonly SiglaPadrao[]>;
}

function montar(modelo: Modelo, agora: Date): ProjetoGrade {
  const projeto = criarProjetoEmBranco(modelo.nomeEscola, agora.getFullYear(), agora);
  const { calendario, entidades } = projeto;
  calendario.turnos = modelo.turnos;
  entidades.disciplinas = novasDisciplinasPadrao(projeto, Object.keys(modelo.aulas) as SiglaPadrao[]);
  const { segmento, serie, alunos } = modelo;
  const turma = { ...novaTurma(projeto, serie), serie, segmento, quantidadeAlunos: alunos };
  entidades.turmas = novasTurmas(projeto, turma, "A, B");
  criarSalasBase(projeto);
  const idPorSigla = new Map(entidades.disciplinas.map(({ id, sigla }) => [sigla, id]));
  for (const [nome, siglas] of Object.entries(modelo.professores)) {
    const disciplinasHabilitadas = siglas.map((sigla) => idPorSigla.get(sigla)!);
    entidades.professores.push({ ...novoProfessor(projeto, nome), disciplinasHabilitadas });
  }
  for (const turmaDoModelo of entidades.turmas) {
    for (const [sigla, aulasSemanais] of Object.entries(modelo.aulas)) {
      const evento = proporEvento(projeto, idPorSigla.get(sigla)!, turmaDoModelo);
      if (sigla === "EF") evento.requisitoSala = { modo: "qualquer" };
      guardarEvento(projeto, { ...evento, aulasSemanais });
    }
  }
  return projeto;
}

export function criarModeloFundamental(agora = new Date()): ProjetoGrade {
  return montar(
    {
      nomeEscola: "Escola Estadual Modelo Fundamental",
      turnos: [
        { id: "manha", nome: "Manhã", tempos: temposDoPeriodo("Manhã") },
        { id: "tarde", nome: "Tarde", tempos: temposDoPeriodo("Tarde") },
      ],
      serie: "6º Ano",
      segmento: "fundamental_2",
      alunos: 28,
      aulas: { LP: 3, MAT: 3, CIE: 2, HIS: 2, GEO: 2, ING: 1, ART: 1, EF: 2 },
      professores: {
        "Ana Paula Ferreira": ["LP", "ING", "ART"],
        "Carlos Eduardo Souza": ["MAT", "CIE"],
        "Mariana Alves Costa": ["HIS", "GEO"],
        "Rafael Lima Santos": ["EF"],
      },
    },
    agora,
  );
}

export function criarModeloMedioRegular(agora = new Date()): ProjetoGrade {
  return montar(
    {
      nomeEscola: "Escola Estadual Modelo Ensino Médio",
      turnos: [
        { id: "manha", nome: "Manhã", tempos: temposDoPeriodo("Manhã") },
        { id: "noite", nome: "Noite", tempos: montarTempos(19 * 60, 5, 45, { 1: 15 }) },
      ],
      serie: "1º Ano",
      segmento: "medio",
      alunos: 32,
      aulas: { LP: 3, MAT: 3, BIO: 2, FIS: 2, QUI: 2, HIS: 2, GEO: 2, FIL: 1, ING: 1, ART: 1, EF: 2 },
      professores: {
        "Beatriz Nogueira": ["LP", "ART"],
        "Diego Martins": ["MAT", "FIS"],
        "Helena Ribeiro": ["BIO", "QUI"],
        "João Pedro Carvalho": ["HIS", "GEO", "FIL"],
        "Luciana Prado": ["ING"],
        "Marcos Vinícius Silva": ["EF"],
      },
    },
    agora,
  );
}

export function criarModeloTempoIntegralEeep(agora = new Date()): ProjetoGrade {
  const projeto = montar(
    {
      nomeEscola: "Escola Estadual Modelo Tempo Integral",
      turnos: [
        { id: "integral", nome: "Tempo Integral", tempos: montarTempos(7 * 60, 9, 50, { 1: 15, 4: 60, 5: 15 }) },
      ],
      serie: "1º Ano Integral",
      segmento: "medio_integral",
      alunos: 36,
      aulas: { LP: 4, MAT: 4, BIO: 3, FIS: 3, QUI: 3, HIS: 3, GEO: 2, ING: 2, ART: 2, EF: 2, PV: 2, BTP: 4 },
      professores: {
        "Camila Andrade": ["LP", "ART", "PV"],
        "Bruno Henrique Costa": ["MAT", "FIS"],
        "Daniela Rocha": ["BIO", "QUI"],
        "Eduardo Vieira": ["HIS", "GEO"],
        "Fernanda Lopes": ["ING"],
        "Gustavo Pereira": ["EF"],
        "Patrícia Moura": ["BTP"],
      },
    },
    agora,
  );
  // As aulas da base técnica acontecem no laboratório.
  const laboratorio = { ...novaSala(projeto, "Laboratório Integrado"), tipo: "laboratorio" as const, capacidade: 40 };
  projeto.entidades.salas.push(laboratorio);
  const disciplinas = indexarPorId(projeto.entidades.disciplinas);
  for (const evento of projeto.matrizCurricular) {
    if (disciplinas.get(evento.idDisciplina)!.sigla !== "BTP") continue;
    evento.requisitoSala = { modo: "sala_especifica", idSala: laboratorio.id };
  }
  return projeto;
}
