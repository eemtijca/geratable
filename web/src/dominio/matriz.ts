// Regras puras da matriz curricular: o que um evento propõe, o que muda junto com ele e como descrevê-lo.
import type { Professor, Turma } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { excluirDoCadastro, guardarNaLista, porQueNaoExcluir } from "./cadastros";
import { descreverBlocos, gerarId } from "./utilidades";

type Geminacao = EventoMatriz["modoGeminacao"];

export const ROTULOS_GEMINACAO: Record<Geminacao, string> = {
  livre: "Tanto faz",
  preferencial: "Se possível",
  rigido: "Sempre",
  proibido: "Nunca",
};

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

/** Acerta o que depende do resto: os blocos somam as aulas, e o limite diário comporta o maior deles e a semana. */
export function acertarEvento(evento: EventoMatriz, diasLetivos: number): EventoMatriz {
  const { aulasSemanais, modoGeminacao } = evento;
  const soma = evento.padraoBlocos.reduce((total, bloco) => total + bloco, 0);
  const padraoBlocos = soma === aulasSemanais ? evento.padraoBlocos : blocosComuns(modoGeminacao, aulasSemanais);
  const maiorBloco = usaBlocos(modoGeminacao) ? Math.max(...padraoBlocos) : 1;
  const minimoPorDia = Math.max(maiorBloco, Math.ceil(aulasSemanais / diasLetivos));
  const maximoAulasPorDia = Math.min(Math.max(evento.maximoAulasPorDia, minimoPorDia), aulasSemanais, 15);
  return { ...evento, padraoBlocos, maximoAulasPorDia };
}

type RequisitoSala = EventoMatriz["requisitoSala"];

/** A aula que outra turma tem na sala base dela fica em qualquer uma quando esta turma não tem a sua. */
function salaPara(turma: Turma | undefined, requisito: RequisitoSala): RequisitoSala {
  return requisito.modo === "sala_base" && turma && !turma.idSalaBase ? { modo: "qualquer" } : requisito;
}

export const A_DEFINIR = "Docente a definir";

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
  const habilitados = professores.filter(
    ({ nome, disciplinasHabilitadas }) => nome !== A_DEFINIR && disciplinasHabilitadas.includes(idDisciplina),
  );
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
  return {
    ...structuredClone(base),
    id: "",
    idTurmas: turma ? [turma.id] : [],
    requisitoSala: salaPara(turma, base.requisitoSala),
  };
}

/** Ocupa a vaga da disciplina até alguém ser escolhido. Com outro nome ele já é alguém, e a vaga pede um novo. */
function docenteADefinir(professores: readonly Professor[], idDisciplina: string): Professor {
  const cadastrado = professores.find(
    ({ nome, disciplinasHabilitadas }) => nome === A_DEFINIR && disciplinasHabilitadas.includes(idDisciplina),
  );
  return cadastrado ?? {
    id: gerarId(`a_definir_${idDisciplina}`, professores.map(({ id }) => id)),
    nome: A_DEFINIR,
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
 * Grava o evento e habilita na disciplina quem foi escolhido para dá-la. Sem ninguém escolhido, entra um
 * docente a definir, porque o contrato exige alguém em cada evento. Ele sai quando a vaga é preenchida.
 */
export function guardarEvento(rascunho: ProjetoGrade, evento: EventoMatriz): void {
  const { calendario, matrizCurricular, entidades } = rascunho;
  const { idDisciplina, idTurmas } = evento;
  const idProfessores = [...evento.idProfessores];
  if (idProfessores.length === 0) {
    const provisorio = docenteADefinir(entidades.professores, idDisciplina);
    if (!entidades.professores.some(({ id }) => id === provisorio.id)) entidades.professores.push(provisorio);
    idProfessores.push(provisorio.id);
  }
  const id = evento.id || gerarId(`ev_${idDisciplina}_${idTurmas.join("_")}`, matrizCurricular.map((item) => item.id));
  const antes = matrizCurricular.find((item) => item.id === id)?.idProfessores ?? [];
  guardarNaLista(matrizCurricular, { ...acertarEvento(evento, calendario.diasLetivos.length), id, idProfessores });
  for (const { id: idProfessor, disciplinasHabilitadas } of entidades.professores) {
    if (idProfessores.includes(idProfessor) && !disciplinasHabilitadas.includes(idDisciplina)) {
      disciplinasHabilitadas.push(idDisciplina);
    }
  }
  const daVaga = entidades.professores.find((item) => item.nome === A_DEFINIR && antes.includes(item.id));
  if (daVaga && !porQueNaoExcluir(rascunho, "professores", daVaga.id)) {
    excluirDoCadastro(rascunho, "professores", daVaga.id);
  }
}

/** Uma aula qualquer, para o projeto que não tem nenhuma: o contrato exige ao menos um evento. */
export function guardarEventoProvisorio(rascunho: ProjetoGrade): void {
  const { disciplinas, turmas, professores } = rascunho.entidades;
  const professor = professores.find(({ disciplinasHabilitadas }) => disciplinasHabilitadas.length > 0);
  const idDisciplina = professor?.disciplinasHabilitadas[0] ?? disciplinas[0]!.id;
  const evento = proporEvento(rascunho, idDisciplina, turmas[0]);
  guardarEvento(rascunho, { ...evento, aulasSemanais: 1, idProfessores: professor ? [professor.id] : [] });
}

/**
 * Os eventos de uma turma refeitos para outras, sem as disciplinas que cada uma já tem. Sem manter os
 * professores, cada disciplina fica com um docente a definir.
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
  const professores = [...entidades.professores];
  const aDefinir = (idDisciplina: string): string => {
    const provisorio = docenteADefinir(professores, idDisciplina);
    if (!professores.includes(provisorio)) professores.push(provisorio);
    return provisorio.id;
  };
  const eventos = idsDestinos.flatMap((idTurma) => {
    const turma = entidades.turmas.find(({ id }) => id === idTurma);
    return matrizCurricular
      .filter((evento) => evento.idTurmas.includes(idOrigem) && !jaTem(idTurma, evento.idDisciplina))
      .map((evento) => {
        const id = gerarId(`ev_${evento.idDisciplina}_${idTurma}`, ids);
        ids.add(id);
        return {
          ...structuredClone(evento),
          id,
          idTurmas: [idTurma],
          requisitoSala: salaPara(turma, evento.requisitoSala),
          ...(manterProfessores ? {} : { idProfessores: [aDefinir(evento.idDisciplina)] }),
        };
      });
  });
  return { eventos, professores: professores.slice(entidades.professores.length) };
}

/** O que foge do comum na distribuição das aulas: o comum são aulas avulsas, duas ou três por dia. */
export function descreverRitmo(evento: EventoMatriz): string {
  const { modoGeminacao, padraoBlocos, permiteDividirNoIntervalo, maximoAulasPorDia, aulasSemanais } = evento;
  const blocos = descreverBlocos(padraoBlocos);
  return [
    modoGeminacao === "rigido" && (blocos || "aulas avulsas"),
    modoGeminacao === "preferencial" && blocos && `${blocos} se possível`,
    modoGeminacao === "proibido" && "sem aulas seguidas",
    modoGeminacao !== "livre" && permiteDividirNoIntervalo && "pode dividir no intervalo",
    (maximoAulasPorDia > 3 || (maximoAulasPorDia === 1 && aulasSemanais > 1)) && `até ${maximoAulasPorDia} por dia`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Só o que foge do comum, com a sala quando não é a base da turma. */
export function descreverParticularidades({ entidades }: ProjetoGrade, evento: EventoMatriz): string {
  const { modo, idSala, idGrupoRecursos } = evento.requisitoSala;
  return [
    descreverRitmo(evento),
    modo === "sala_especifica" && entidades.salas.find((sala) => sala.id === idSala)?.nome,
    modo === "grupo_recursos" && entidades.gruposRecursos.find((grupo) => grupo.id === idGrupoRecursos)?.nome,
    modo === "qualquer" && "qualquer sala",
  ]
    .filter(Boolean)
    .join(", ");
}

interface GrupoDeEventos {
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
