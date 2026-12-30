// Regras puras da matriz curricular: o que um evento propõe, o que muda junto com ele e como descrevê-lo.
import type { Professor, Turma } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { guardarNaLista } from "./cadastros";
import { descreverBlocos, gerarId } from "./utilidades";

type Geminacao = EventoMatriz["modoGeminacao"];

const repetir = (bloco: number, vezes: number) => Array.from({ length: vezes }, () => bloco);

/** O padrão de blocos só vale na geminação rígida e na preferencial; nas outras o otimizador não o considera. */
export function usaBlocos(geminacao: Geminacao): boolean {
  return geminacao === "rigido" || geminacao === "preferencial";
}

/** O arranjo mais comum: duplas e, se sobrar, uma avulsa. Onde os blocos não valem, só aulas avulsas. */
export function blocosComuns(geminacao: Geminacao, aulas: number): number[] {
  const duplas = usaBlocos(geminacao) ? Math.floor(aulas / 2) : 0;
  return [...repetir(2, duplas), ...repetir(1, aulas - 2 * duplas)];
}

/** Os arranjos possíveis das aulas da semana em blocos de até três, começando pelos que só têm duplas. */
export function arranjosDeBlocos(aulas: number): number[][] {
  const arranjos: number[][] = [];
  for (let triplas = 0; triplas * 3 <= aulas; triplas++) {
    const resto = aulas - triplas * 3;
    for (let duplas = Math.floor(resto / 2); duplas >= 0; duplas--) {
      arranjos.push([...repetir(3, triplas), ...repetir(2, duplas), ...repetir(1, resto - duplas * 2)]);
    }
  }
  return arranjos;
}

/** Acerta o que depende do resto do evento: os blocos somam as aulas, e o limite diário comporta o maior deles. */
export function acertarEvento(evento: EventoMatriz): EventoMatriz {
  const { aulasSemanais, modoGeminacao } = evento;
  const soma = evento.padraoBlocos.reduce((total, bloco) => total + bloco, 0);
  const padraoBlocos = soma === aulasSemanais ? evento.padraoBlocos : blocosComuns(modoGeminacao, aulasSemanais);
  const maiorBloco = usaBlocos(modoGeminacao) ? Math.max(...padraoBlocos) : 1;
  const maximoAulasPorDia = Math.min(Math.max(evento.maximoAulasPorDia, maiorBloco), aulasSemanais, 15);
  return { ...evento, padraoBlocos, maximoAulasPorDia };
}

/**
 * Evento novo já preenchido: igual ao que outra turma da mesma série tem na disciplina ou, sem um assim,
 * com duas aulas avulsas e quem é o único habilitado.
 */
export function proporEvento(projeto: ProjetoGrade, idDisciplina: string, turma?: Turma): EventoMatriz {
  const { turmas, professores } = projeto.entidades;
  const daMesmaSerie = new Set(turmas.filter((item) => item.serie === turma?.serie).map((item) => item.id));
  const parecido = projeto.matrizCurricular.find(
    (evento) => evento.idDisciplina === idDisciplina && evento.idTurmas.some((id) => daMesmaSerie.has(id)),
  );
  const habilitados = professores.filter((professor) => professor.disciplinasHabilitadas.includes(idDisciplina));
  const base: Omit<EventoMatriz, "id" | "idTurmas"> = parecido ?? {
    idDisciplina,
    idProfessores: habilitados.length === 1 ? [habilitados[0]!.id] : [],
    aulasSemanais: 2,
    padraoBlocos: [1, 1],
    modoGeminacao: "livre",
    permiteDividirNoIntervalo: false,
    maximoAulasPorDia: 2,
    requisitoSala: { modo: "sala_base" },
  };
  const evento: EventoMatriz = { ...structuredClone(base), id: "", idTurmas: turma ? [turma.id] : [] };
  if (evento.requisitoSala.modo === "sala_base" && turma && !turma.idSalaBase) {
    evento.requisitoSala = { modo: "qualquer" };
  }
  return evento;
}

/** Grava o evento e habilita na disciplina quem foi escolhido para dá-la. */
export function guardarEvento(rascunho: ProjetoGrade, evento: EventoMatriz): void {
  const { matrizCurricular, entidades } = rascunho;
  const { idDisciplina, idTurmas, idProfessores } = evento;
  const id = evento.id || gerarId(`ev_${idDisciplina}_${idTurmas.join("_")}`, matrizCurricular.map((item) => item.id));
  guardarNaLista(matrizCurricular, { ...acertarEvento(evento), id });
  for (const { id: idProfessor, disciplinasHabilitadas } of entidades.professores) {
    if (idProfessores.includes(idProfessor) && !disciplinasHabilitadas.includes(idDisciplina)) {
      disciplinasHabilitadas.push(idDisciplina);
    }
  }
}

function docenteADefinir(idDisciplina: string): Professor {
  return {
    id: gerarId(`a_definir_${idDisciplina}`, []),
    nome: "Docente a definir",
    disciplinasHabilitadas: [idDisciplina],
    cargaSemanalMinima: 0,
    cargaSemanalMaxima: 150,
    maximoAulasDiarias: 15,
    maximoAulasConsecutivas: 15,
    maximoDiasTrabalho: 7,
    disponibilidade: [],
  };
}

/**
 * Os eventos de uma turma refeitos para outras, sem as disciplinas que cada uma já tem. Sem manter os
 * professores, cada disciplina fica com um docente a definir, porque o contrato exige alguém em cada evento.
 */
export function eventosCopiados(
  { entidades, matrizCurricular }: ProjetoGrade,
  idOrigem: string,
  idsDestinos: readonly string[],
  manterProfessores: boolean,
): { eventos: EventoMatriz[]; professores: Professor[] } {
  const ids = new Set(matrizCurricular.map((evento) => evento.id));
  const jaTem = (idTurma: string, idDisciplina: string) =>
    matrizCurricular.some((evento) => evento.idDisciplina === idDisciplina && evento.idTurmas.includes(idTurma));
  const eventos = idsDestinos.flatMap((idTurma) =>
    matrizCurricular
      .filter((evento) => evento.idTurmas.includes(idOrigem) && !jaTem(idTurma, evento.idDisciplina))
      .map((evento) => {
        const id = gerarId(`ev_${evento.idDisciplina}_${idTurma}`, ids);
        ids.add(id);
        const provisorio = manterProfessores ? {} : { idProfessores: [docenteADefinir(evento.idDisciplina).id] };
        return { ...structuredClone(evento), id, idTurmas: [idTurma], ...provisorio };
      }),
  );
  const cadastrados = new Set(entidades.professores.map((professor) => professor.id));
  const professores = manterProfessores
    ? []
    : [...new Set(eventos.map((evento) => evento.idDisciplina))]
        .map(docenteADefinir)
        .filter((professor) => !cadastrados.has(professor.id));
  return { eventos, professores };
}

/** Só o que foge do comum: aulas avulsas, duas ou três por dia e a sala base da turma. */
export function descreverParticularidades({ entidades }: ProjetoGrade, evento: EventoMatriz): string {
  const { modoGeminacao, padraoBlocos, permiteDividirNoIntervalo, maximoAulasPorDia, aulasSemanais } = evento;
  const { modo, idSala, idGrupoRecursos } = evento.requisitoSala;
  const blocos = descreverBlocos(padraoBlocos);
  return [
    modoGeminacao === "rigido" && (blocos || "aulas avulsas"),
    modoGeminacao === "preferencial" && blocos && `${blocos} se possível`,
    modoGeminacao === "proibido" && "sem aulas seguidas",
    modoGeminacao !== "livre" && permiteDividirNoIntervalo && "pode dividir no intervalo",
    (maximoAulasPorDia > 3 || (maximoAulasPorDia === 1 && aulasSemanais > 1)) && `até ${maximoAulasPorDia} por dia`,
    modo === "sala_especifica" && entidades.salas.find((sala) => sala.id === idSala)?.nome,
    modo === "grupo_recursos" && entidades.gruposRecursos.find((grupo) => grupo.id === idGrupoRecursos)?.nome,
    modo === "qualquer" && "qualquer sala",
  ]
    .filter(Boolean)
    .join(", ");
}

export interface GrupoDeEventos {
  chave: string;
  /** Uma turma, ou várias quando as aulas são conjuntas. */
  turmas: Turma[];
  eventos: EventoMatriz[];
}

/** Eventos reunidos pelas turmas que atendem, na ordem do cadastro. Uma turma sem evento também aparece. */
export function agruparPorTurmas({ entidades: { turmas }, matrizCurricular }: ProjetoGrade): GrupoDeEventos[] {
  const grupos = new Map(turmas.map((turma): [string, GrupoDeEventos] => [
    turma.id,
    { chave: turma.id, turmas: [turma], eventos: [] },
  ]));
  for (const evento of matrizCurricular) {
    const atendidas = turmas.filter((turma) => evento.idTurmas.includes(turma.id));
    const chave = atendidas.map((turma) => turma.id).join("|");
    const grupo = grupos.get(chave) ?? { chave, turmas: atendidas, eventos: [] };
    grupo.eventos.push(evento);
    grupos.set(chave, grupo);
  }
  const ordem = (grupo: GrupoDeEventos) => turmas.indexOf(grupo.turmas[0]!);
  return [...grupos.values()].sort((a, b) => ordem(a) - ordem(b));
}
