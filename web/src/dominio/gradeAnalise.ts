// O que as telas e o papel mostram da grade: cada aula com seus nomes, a bancada e o recorte de quem é mostrado.
import type { Turno } from "../contratos/calendario";
import type { Cenario } from "../contratos/cenarios";
import type { Disciplina, Professor, Sala, Turma } from "../contratos/entidades";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Alocacao, DiferencaPerturbacao } from "../contratos/resultado";
import {
  alocacaoTravada,
  antesDoIntervalo,
  chaveSlot,
  emSequencia,
  listarBlocosPendentes,
  listarJanelas,
  obterBlocosEvento,
  type Bloco,
  type BlocoPendente,
} from "./gradeBlocos";
import type { SlotGrade } from "./tipos";
import { agruparPor, indexarPorId, nomeDiaSemana, somar } from "./utilidades";
import { listarChoques, prepararContextoViabilidade } from "./viabilidade";

/** O que é da aula, esteja ela na grade ou na bancada. */
export interface DadosDaAula {
  disciplina: Disciplina;
  turmas: Turma[];
  professores: Professor[];
}

export interface AulaNaGrade extends Alocacao, DadosDaAula {
  sala: Sala | undefined;
  alunos: number;
  /** A sala tem menos lugares do que alunos. */
  excesso: boolean;
  travada: boolean;
  /** De onde a aula saiu, quando ela não está onde a grade de referência a põe. */
  mudanca: Pick<DiferencaPerturbacao["alteracoes"][number], "severidade" | "origem"> | undefined;
}

export type AulaNaBancada = BlocoPendente & DadosDaAula;

function dadosPorEvento({ entidades, matrizCurricular }: ProjetoGrade): Map<string, DadosDaAula> {
  const disciplinas = indexarPorId(entidades.disciplinas);
  const turmas = indexarPorId(entidades.turmas);
  const professores = indexarPorId(entidades.professores);
  return new Map(
    matrizCurricular.map((evento) => [
      evento.id,
      {
        disciplina: disciplinas.get(evento.idDisciplina)!,
        turmas: evento.idTurmas.map((id) => turmas.get(id)!),
        professores: evento.idProfessores.map((id) => professores.get(id)!),
      },
    ]),
  );
}

export function detalharBancada(projeto: ProjetoGrade, { resultado }: Pick<Cenario, "resultado">): AulaNaBancada[] {
  const dados = dadosPorEvento(projeto);
  return listarBlocosPendentes(projeto, resultado?.alocacoes ?? []).map((pendente) => ({
    ...pendente,
    ...dados.get(pendente.idEvento)!,
  }));
}

export function detalharGrade(
  projeto: ProjetoGrade,
  { resultado, travas }: Pick<Cenario, "resultado" | "travas">,
): AulaNaGrade[] {
  const dados = dadosPorEvento(projeto);
  const salas = indexarPorId(projeto.entidades.salas);
  const lugar = (idEvento: string, horario: SlotGrade) => `${idEvento}|${chaveSlot(horario)}`;
  const mudancas = new Map(
    resultado?.diferencaPerturbacao?.alteracoes.map((alteracao) => [
      lugar(alteracao.idEvento, alteracao.destino),
      alteracao,
    ]),
  );
  return (resultado?.alocacoes ?? []).map((aula) => {
    const daAula = dados.get(aula.idEvento)!;
    const sala = salas.get(aula.idSala ?? "");
    const alunos = somar(daAula.turmas, ({ quantidadeAlunos }) => quantidadeAlunos);
    return {
      ...aula,
      ...daAula,
      sala,
      alunos,
      excesso: sala !== undefined && alunos > sala.capacidade,
      travada: alocacaoTravada(travas, aula),
      mudanca: mudancas.get(lugar(aula.idEvento, aula)),
    };
  });
}

/** Aulas seguidas do mesmo evento, sem intervalo no meio, que se mostram como uma só. */
export function juntarSeguidas(turnos: readonly Turno[], aulas: readonly AulaNaGrade[]): Bloco<AulaNaGrade>[] {
  return [...agruparPor(aulas, ({ idEvento }) => idEvento).values()].flatMap((doEvento) =>
    emSequencia(doEvento, (aula) => antesDoIntervalo(turnos, aula)),
  );
}

export type VisaoEntidade = "turma" | "professor" | "sala";

export function aulasDe<A extends DadosDaAula & { idSala?: string }>(
  aulas: readonly A[],
  visao: VisaoEntidade,
  id: string,
): A[] {
  return aulas.filter(({ turmas, professores, idSala }) => {
    if (visao === "sala") return idSala === id;
    return (visao === "turma" ? turmas : professores).some((dono) => dono.id === id);
  });
}

/** Onde ver a aula mudando o mínimo na tela: quem já está em exibição, outro da mesma visão ou a turma dela. */
export function ondeVer(aula: AulaNaGrade, visao: VisaoEntidade | "geral", id: string): [VisaoEntidade, string] {
  if (visao !== "geral" && aulasDe([aula], visao, id).length > 0) return [visao, id];
  if (visao === "professor") return [visao, aula.professores[0]!.id];
  if (visao === "sala" && aula.idSala) return [visao, aula.idSala];
  return ["turma", aula.turmas[0]!.id];
}

/** O que se diz de um horário do professor, além de ter aula ou não. */
export type MarcaHorario = "indisponivel" | "preferencial" | "janela";

/** Horário vago entre duas aulas do dia é janela, salvo se o professor não pode vir nele. */
export function marcarHorarios({ disponibilidade }: Professor, aulas: readonly SlotGrade[]): Map<string, MarcaHorario> {
  const marcas = new Map<string, MarcaHorario>(listarJanelas(aulas).map((janela) => [chaveSlot(janela), "janela"]));
  for (const horario of disponibilidade) {
    const { status } = horario;
    if (status === "indisponivel") marcas.set(chaveSlot(horario), status);
    if (status === "preferencial" && !marcas.has(chaveSlot(horario))) marcas.set(chaveSlot(horario), status);
  }
  return marcas;
}

interface RecorteDaGrade {
  aulas: AulaNaGrade[];
  /** As mesmas aulas, juntas quando andam juntas: um toque abre o cartão inteiro. */
  cartoes: Bloco<AulaNaGrade>[];
  /**
   * Os turnos em que pode haver aula: o da turma, os das turmas do professor ou, na sala, todos os que têm turmas.
   * Entram também os das aulas que já estão na grade: a turma pode ter mudado de turno depois.
   */
  turnos: Turno[];
  /** Só os horários de professor têm marcas. */
  marcas: ReadonlyMap<string, MarcaHorario>;
}

/** A parte da grade que é da turma, do professor ou da sala. */
export function recortarGrade(
  { calendario, entidades, matrizCurricular }: ProjetoGrade,
  grade: readonly AulaNaGrade[],
  visao: VisaoEntidade,
  id: string,
): RecorteDaGrade {
  const aulas = aulasDe(grade, visao, id);
  const professor = entidades.professores.find((item) => visao === "professor" && item.id === id);
  const doProfessor = matrizCurricular.filter(({ idProfessores }) => idProfessores.includes(id));
  const idsTurmas = visao === "turma" ? [id] : doProfessor.flatMap(({ idTurmas }) => idTurmas);
  const turmas = entidades.turmas.filter((turma) => visao === "sala" || idsTurmas.includes(turma.id));
  const usados = new Set([...turmas, ...aulas].map(({ idTurno }) => idTurno));
  const turnos = calendario.turnos.filter((turno) => usados.has(turno.id));
  const eventos = matrizCurricular.filter((evento) => aulas.some(({ idEvento }) => idEvento === evento.id));
  const blocos = eventos.flatMap((evento) => obterBlocosEvento(calendario.turnos, evento, grade));
  return {
    aulas,
    cartoes: blocos.flatMap((bloco) =>
      juntarSeguidas(
        turnos,
        bloco.filter((aula) => aulas.includes(aula)),
      ),
    ),
    turnos: turnos.length > 0 ? turnos : calendario.turnos,
    marcas: professor ? marcarHorarios(professor, aulas) : new Map(),
  };
}

/** O que está errado com as aulas no lugar em que elas estão. */
export function listarConflitos(projeto: ProjetoGrade, cenario: Cenario, aulas: readonly AulaNaGrade[]): string[] {
  const contexto = prepararContextoViabilidade(projeto, cenario);
  const conflitos = aulas.flatMap((aula) => [
    ...aula.professores
      .filter((professor) => marcarHorarios(professor, []).get(chaveSlot(aula)) === "indisponivel")
      .map(({ nome }) => `Horário indisponível de ${nome}`),
    ...listarChoques(contexto, aula)
      .filter((choque) => choque.aulas.length > 0)
      .map(({ motivo }) => motivo),
    ...(aula.excesso ? ["A turma não cabe na sala"] : []),
  ]);
  return [...new Set(conflitos)];
}

/** “Ter, 3º tempo”. O turno e a sala só entram quando diferem dos da outra posição: a turma já diz os de sempre. */
export function descreverPosicao(projeto: ProjetoGrade, posicao: SlotGrade, outra: SlotGrade): string {
  const { calendario, entidades } = projeto;
  const turno = calendario.turnos.find(({ id }) => id === posicao.idTurno);
  const sala = entidades.salas.find(({ id }) => id === posicao.idSala);
  return [
    nomeDiaSemana(posicao.dia),
    turno?.tempos.find(({ indice }) => indice === posicao.indiceTempo)?.rotulo ?? `${posicao.indiceTempo + 1}º tempo`,
    posicao.idTurno !== outra.idTurno && turno?.nome,
    posicao.idSala !== outra.idSala && sala?.nome,
  ]
    .filter(Boolean)
    .join(", ");
}
