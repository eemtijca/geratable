// Para onde uma aula pode ir. Cada exigência e cada regra é uma medida, tirada da grade com e sem a mudança:
// a mudança não pode criar nem aumentar um problema, e o que ela piora numa regra preferencial vira custo.
import type { Turno } from "../contratos/calendario";
import type { Cenario, Trava } from "../contratos/cenarios";
import type { Entidades, Professor, Sala, Turma } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { RegraPersonalizada, RestricoesGlobais } from "../contratos/restricoes";
import type { Alocacao } from "../contratos/resultado";
import { diasEmOrdem } from "./calendario";
import {
  antesDoIntervalo,
  chaveSlot,
  emSequencia,
  levarBloco,
  listarJanelas,
  obterBlocosEvento,
  seguidasDoEvento,
  travaCorrespondeAlocacao,
} from "./gradeBlocos";
import { compararComReferencia, custoDasMudancas } from "./perturbacao";
import { DIRETRIZES_GLOBAIS, type ChaveDiretrizGlobal } from "./regras";
import type { SlotGrade } from "./tipos";
import { agruparPor, indexarPorId, somar } from "./utilidades";

export type EstadoSlotViabilidade = "livre" | "aviso" | "troca" | "bloqueado";

export interface ResultadoSlotViabilidade extends SlotGrade {
  chave: string;
  estado: EstadoSlotViabilidade;
  /** Por que o horário está bloqueado. */
  motivo?: string;
  /** Quanto a mudança soma à penalidade da grade. */
  deltaPontuacao: number;
  /** A aula que viria para o lugar desta. */
  idAlocacaoTroca?: string;
  /** As aulas que mudam, já no lugar novo. Nenhuma, quando o bloco passa do fim do turno. */
  aulas: Alocacao[];
}

/** Se a aula ainda pode ir para o horário bloqueado, tirando da grade as que estão em conflito com ela. */
export function podeForcar({ estado, aulas }: ResultadoSlotViabilidade): boolean {
  return estado === "bloqueado" && aulas.length > 0;
}

/** De quem é a aula: por estas chaves ela é encontrada na grade. */
type Dono = `${"evento" | "turma" | "professor" | "sala" | "grupo"}:${string}`;
type AulasDe = (dono: Dono) => Alocacao[];

/** Quem tem aula na mudança: só neles uma medida pode variar. */
type Envolvidos = Record<"evento" | "turma" | "professor", string[]>;
/** O lugar de cada problema, quando em outro lugar ele é um problema novo; se não, só quantos são. */
type Problemas = readonly (string | number)[] | number;
/** Os problemas de cada envolvido, sempre na mesma ordem. */
type Medicao = (aulasDe: AulasDe, envolvidos: Envolvidos) => Problemas[];

interface Medida {
  motivo: string;
  /** Se a mudança não pode trazer um problema destes. */
  impede: boolean;
  peso: number;
  medir: Medicao;
}

interface Indices {
  dias: number[];
  turnos: Turno[];
  eventos: Map<string, EventoMatriz>;
  turmas: Map<string, Turma>;
  professores: Map<string, Professor>;
  salas: Map<string, Sala>;
  /** De cada turma, ela mesma, a de origem e os subgrupos: nenhuma tem aula ao mesmo tempo que a outra. */
  ligadas: Map<string, string[]>;
  aulas: Map<string, Alocacao>;
  aulasDe: AulasDe;
}

interface ContextoViabilidade extends Indices {
  entidades: Entidades;
  medidas: Medida[];
}

/** As salas que servem ao evento, a de costume primeiro. Vazia quando qualquer uma serve. */
export function salasDoEvento(
  { turmas, gruposRecursos }: Pick<Entidades, "turmas" | "gruposRecursos">,
  { idTurmas, requisitoSala }: EventoMatriz,
): string[] {
  switch (requisitoSala.modo) {
    case "sala_base":
      return idTurmas.flatMap((id) => turmas.find((turma) => turma.id === id)?.idSalaBase ?? []);
    case "sala_especifica":
      return requisitoSala.idSala ? [requisitoSala.idSala] : [];
    case "grupo_recursos":
      return gruposRecursos.find(({ id }) => id === requisitoSala.idGrupoRecursos)?.idsSalas ?? [];
    case "qualquer":
      return [];
  }
}

function turmasLigadas(turmas: readonly Turma[], { id, idTurmaPai }: Turma): string[] {
  const subgrupos = (idOrigem: string): string[] =>
    turmas.filter((turma) => turma.idTurmaPai === idOrigem).flatMap((turma) => [turma.id, ...subgrupos(turma.id)]);
  const origens: string[] = [];
  for (let pai = idTurmaPai; pai; pai = turmas.find((turma) => turma.id === pai)?.idTurmaPai) origens.push(pai);
  return [id, ...origens, ...subgrupos(id)];
}

function donosDaAula(eventos: Indices["eventos"], { idEvento, idSala }: Alocacao): Dono[] {
  const { idTurmas, idProfessores, requisitoSala } = eventos.get(idEvento)!;
  return [
    `evento:${idEvento}`,
    ...idTurmas.map((id): Dono => `turma:${id}`),
    ...idProfessores.map((id): Dono => `professor:${id}`),
    ...(idSala ? [`sala:${idSala}` as const] : []),
    ...(requisitoSala.idGrupoRecursos ? [`grupo:${requisitoSala.idGrupoRecursos}` as const] : []),
  ];
}

function indexar({ calendario, entidades, matrizCurricular }: ProjetoGrade, alocacoes: readonly Alocacao[]): Indices {
  const eventos = indexarPorId(matrizCurricular);
  const porDono = new Map<Dono, Alocacao[]>();
  for (const aula of alocacoes) {
    for (const dono of donosDaAula(eventos, aula)) porDono.set(dono, [...(porDono.get(dono) ?? []), aula]);
  }
  return {
    dias: diasEmOrdem(calendario),
    turnos: calendario.turnos,
    eventos,
    turmas: indexarPorId(entidades.turmas),
    professores: indexarPorId(entidades.professores),
    salas: indexarPorId(entidades.salas),
    ligadas: new Map(entidades.turmas.map((turma) => [turma.id, turmasLigadas(entidades.turmas, turma)])),
    aulas: indexarPorId(alocacoes),
    aulasDe: (dono) => porDono.get(dono) ?? [],
  };
}

/** A grade como fica com as aulas no lugar novo; as que ainda estavam fora dela entram. */
function comMudanca({ eventos, aulasDe }: Indices, mudadas: readonly Alocacao[]): AulasDe {
  const novas = mudadas.map((aula) => ({ aula, donos: donosDaAula(eventos, aula) }));
  return (dono) => [
    ...aulasDe(dono).filter(({ id }) => !mudadas.some((aula) => aula.id === id)),
    ...novas.filter(({ donos }) => donos.includes(dono)).map(({ aula }) => aula),
  ];
}

const tempoDa = ({ turnos }: Indices, { idTurno, indiceTempo }: SlotGrade) =>
  turnos.find(({ id }) => id === idTurno)?.tempos[indiceTempo];

export function cabeNoTurno(indices: Indices, aulas: readonly SlotGrade[]): boolean {
  return aulas.every((aula) => tempoDa(indices, aula) !== undefined);
}

function sobrepoem(indices: Indices, a: Alocacao, b: Alocacao): boolean {
  if (a.dia !== b.dia || a.id === b.id) return false;
  const [tempoA, tempoB] = [tempoDa(indices, a), tempoDa(indices, b)];
  if (!tempoA || !tempoB) return false;
  return tempoA.inicioMinutos < tempoB.fimMinutos && tempoB.inicioMinutos < tempoA.fimMinutos;
}

type DonosDe = (indices: Indices, aula: Alocacao) => Dono[];

/** Quem não pode estar em duas aulas ao mesmo tempo. */
const SEM_REPETIR: readonly { motivo: string; donos: DonosDe }[] = [
  {
    motivo: "A turma já tem aula neste horário",
    donos: ({ eventos, ligadas }, { idEvento }) =>
      eventos.get(idEvento)!.idTurmas.flatMap((id) => ligadas.get(id) ?? []).map((id): Dono => `turma:${id}`),
  },
  {
    motivo: "O professor já tem aula neste horário",
    donos: ({ eventos }, { idEvento }) =>
      eventos.get(idEvento)!.idProfessores.map((id): Dono => `professor:${id}`),
  },
  {
    motivo: "A sala já está ocupada neste horário",
    donos: (_indices, { idSala }) => (idSala ? [`sala:${idSala}`] : []),
  },
];

function aoMesmoTempo(indices: Indices, aula: Alocacao, donos: DonosDe, aulasDe: AulasDe): Alocacao[] {
  return donos(indices, aula).flatMap((dono) => aulasDe(dono).filter((outra) => sobrepoem(indices, aula, outra)));
}

/** As aulas da grade que não podem acontecer junto com esta, separadas pelo motivo. */
export function listarChoques(indices: Indices, aula: Alocacao): { motivo: string; aulas: Alocacao[] }[] {
  return SEM_REPETIR.map(({ motivo, donos }) => ({
    motivo,
    aulas: aoMesmoTempo(indices, aula, donos, indices.aulasDe),
  }));
}

/** Mede cada evento, turma ou professor da mudança, ou só os que a regra cita. */
function em(
  tipo: keyof Envolvidos,
  medir: (aulas: Alocacao[], id: string, aulasDe: AulasDe) => Problemas,
  citados?: readonly string[],
): Medicao {
  return (aulasDe, envolvidos) =>
    envolvidos[tipo]
      .filter((id) => !citados || citados.includes(id))
      .map((id) => medir(aulasDe(`${tipo}:${id}`), id, aulasDe));
}

const excesso = (quantidade: number, maximo: number) => Math.max(0, quantidade - maximo);
const diaDa = ({ dia }: SlotGrade) => dia;
const turnoDa = ({ dia, idTurno }: SlotGrade) => `${dia}|${idTurno}`;
const porDia = (aulas: readonly SlotGrade[]) => agruparPor(aulas, diaDa);
const porTurno = (aulas: readonly SlotGrade[]) => agruparPor(aulas, turnoDa);
/** O lugar de cada aula que passa do máximo no grupo dela. */
const passaDe = (
  maximo: number,
  grupos: Iterable<readonly SlotGrade[]>,
  lugarDa: (aula: SlotGrade) => string | number,
) => [...grupos].flatMap((grupo) => grupo.slice(maximo).map(lugarDa));
/** Os pares em que a primeira aula e a segunda, nesta ordem, atendem à condição. */
const listarPares = (aulas: readonly Alocacao[], condicao: (a: Alocacao, b: Alocacao) => boolean) =>
  aulas.flatMap((a) => aulas.filter((b) => a !== b && condicao(a, b)).map((b) => [a, b] as const));
/** Os tempos seguidos, sem intervalo no meio. Duas aulas no mesmo horário contam como uma. */
const temposSeguidos = ({ turnos }: Indices, aulas: readonly Alocacao[]) =>
  emSequencia([...new Map(aulas.map((aula) => [chaveSlot(aula), aula])).values()], (aula) =>
    antesDoIntervalo(turnos, aula),
  );

/** Se cada sequência se divide exatamente em blocos do padrão. Podem sobrar blocos: são aulas fora da grade. */
function divideEmBlocos(sequencias: readonly number[], blocos: readonly number[]): boolean {
  const [primeira, ...outras] = sequencias;
  if (primeira === undefined) return true;
  if (primeira === 0) return divideEmBlocos(outras, blocos);
  return [...new Set(blocos)].some((bloco) => {
    const restantes = blocos.filter((_, indice) => indice !== blocos.indexOf(bloco));
    return bloco <= primeira && divideEmBlocos([primeira - bloco, ...outras], restantes);
  });
}

/** Quantas aulas ficam sem bloco: as avulsas que faltam ao padrão para as sequências se dividirem nele. */
function contarSemBloco(sequencias: readonly number[], blocos: readonly number[]): number {
  let faltam = 0;
  while (!divideEmBlocos(sequencias, [...blocos, ...Array<number>(faltam).fill(1)])) faltam++;
  return faltam;
}

/** O que a grade precisa respeitar sempre. A ordem é a do motivo que aparece quando há mais de um. */
function medidasDaGrade(indices: Indices, entidades: Entidades, travas: readonly Trava[]): Medida[] {
  const { turnos, eventos, turmas, professores, salas } = indices;
  const evento = (id: string) => eventos.get(id)!;
  const professor = (id: string) => professores.get(id)!;
  const grupos = indexarPorId(entidades.gruposRecursos);
  const deslocamentos = new Map(entidades.unidades.map(({ id, deslocamentosMinutos }) => [id, deslocamentosMinutos]));
  const indisponiveis = new Set(
    entidades.professores.flatMap(({ id, disponibilidade }) =>
      disponibilidade.filter(({ status }) => status === "indisponivel").map((horario) => `${id}|${chaveSlot(horario)}`),
    ),
  );
  const alunosDo = (id: string) => somar(evento(id).idTurmas, (idTurma) => turmas.get(idTurma)?.quantidadeAlunos ?? 0);
  const unidades = new Map(
    [...eventos.values()].map((doEvento) => [
      doEvento.id,
      salas.get(salasDoEvento(entidades, doEvento)[0] ?? "")?.idUnidade ?? turmas.get(doEvento.idTurmas[0]!)?.idUnidade,
    ]),
  );
  const seguidas = (aulas: Alocacao[], id: string) => seguidasDoEvento(turnos, evento(id), aulas);
  const faltaTempo = (a: Alocacao, b: Alocacao) => {
    const [saida, chegada] = [unidades.get(a.idEvento), unidades.get(b.idEvento)];
    if (a.dia !== b.dia || saida === chegada) return false;
    const espera = (tempoDa(indices, b)?.inicioMinutos ?? 0) - (tempoDa(indices, a)?.fimMinutos ?? 0);
    return espera >= 0 && espera < (deslocamentos.get(saida ?? "")?.[chegada ?? ""] ?? 0);
  };
  const impede = (motivo: string, medir: Medicao): Medida => ({ motivo, impede: true, peso: 0, medir });

  return [
    impede(
      "A aula está travada",
      em("evento", (aulas, id) => {
        const doEvento = travas.filter(({ idEvento }) => idEvento === id);
        return doEvento.filter((trava) => !aulas.some((aula) => travaCorrespondeAlocacao(trava, aula))).map(chaveSlot);
      }),
    ),
    impede(
      "Fora do turno da turma",
      em("evento", (aulas, id) => {
        const aceitos = evento(id).idTurmas.map((idTurma) => turmas.get(idTurma)?.idTurno);
        return aulas.filter(({ idTurno }) => !aceitos.includes(idTurno)).map(chaveSlot);
      }),
    ),
    impede(
      "Professor indisponível neste horário",
      em("evento", (aulas, id) =>
        aulas
          .map(chaveSlot)
          .flatMap((chave) => evento(id).idProfessores.filter((dela) => indisponiveis.has(`${dela}|${chave}`)).map(() => chave)),
      ),
    ),
    ...SEM_REPETIR.map(({ motivo, donos }) =>
      impede(
        motivo,
        em("evento", (aulas, _id, aulasDe) =>
          aulas.flatMap((aula) => aoMesmoTempo(indices, aula, donos, aulasDe).map(() => chaveSlot(aula))),
        ),
      ),
    ),
    impede(
      "As salas do grupo já estão todas ocupadas",
      em("evento", (aulas, id, aulasDe) => {
        const grupo = grupos.get(evento(id).requisitoSala.idGrupoRecursos ?? "");
        if (!grupo) return 0;
        const simultaneas = (aula: Alocacao) => aulasDe(`grupo:${grupo.id}`).filter((b) => sobrepoem(indices, aula, b));
        return aulas.filter((aula) => simultaneas(aula).length >= grupo.idsSalas.length).map(chaveSlot);
      }),
    ),
    impede(
      "Não dá tempo de o professor mudar de unidade",
      em("professor", (aulas) =>
        listarPares(aulas, faltaTempo).map(([a, b]) => `${chaveSlot(a)} a ${chaveSlot(b)}`),
      ),
    ),
    impede(
      "A aula pede outra sala",
      em("evento", (aulas, id) => {
        const aceitas = salasDoEvento(entidades, evento(id));
        const qualquer = evento(id).requisitoSala.modo === "qualquer";
        return aulas.map(({ idSala = "" }) => idSala).filter((idSala) => !qualquer && !aceitas.includes(idSala));
      }),
    ),
    impede(
      "A turma não cabe na sala",
      em("evento", (aulas, id) => {
        const cabe = (idSala: string) => (salas.get(idSala)?.capacidade ?? Infinity) >= alunosDo(id);
        return aulas.map(({ idSala = "" }) => idSala).filter((idSala) => !cabe(idSala));
      }),
    ),
    impede(
      "Separaria aulas que são seguidas",
      em("evento", (aulas, id) => {
        const { modoGeminacao, padraoBlocos } = evento(id);
        const tamanhos = seguidas(aulas, id).map(({ length }) => length);
        return modoGeminacao === "rigido" ? contarSemBloco(tamanhos, padraoBlocos) : 0;
      }),
    ),
    impede(
      "Juntaria aulas que não podem ser seguidas",
      em("evento", (aulas, id) =>
        evento(id).modoGeminacao === "proibido" ? passaDe(1, seguidas(aulas, id), turnoDa) : 0,
      ),
    ),
    impede(
      "Passa do máximo de aulas da disciplina no dia",
      em("evento", (aulas, id) => passaDe(evento(id).maximoAulasPorDia, porDia(aulas).values(), diaDa)),
    ),
    impede(
      "Passa da carga semanal do professor",
      em("professor", (aulas, id) => excesso(aulas.length, professor(id).cargaSemanalMaxima)),
    ),
    impede(
      "Passa do máximo de dias do professor",
      em("professor", (aulas, id) => excesso(porDia(aulas).size, professor(id).maximoDiasTrabalho)),
    ),
    impede(
      "Passa do máximo de aulas do professor no dia",
      em("professor", (aulas, id) => passaDe(professor(id).maximoAulasDiarias, porDia(aulas).values(), diaDa)),
    ),
    impede(
      "Passa do máximo de aulas seguidas do professor",
      em("professor", (aulas, id) =>
        passaDe(professor(id).maximoAulasConsecutivas, temposSeguidos(indices, aulas), turnoDa),
      ),
    ),
    {
      motivo: "Separaria aulas que é melhor serem seguidas",
      impede: false,
      peso: 1,
      medir: em("evento", (aulas, id) => {
        const { modoGeminacao, padraoBlocos } = evento(id);
        if (modoGeminacao !== "preferencial") return 0;
        const pares = somar(seguidas(aulas, id), ({ length }) => length - 1);
        return excesso(somar(padraoBlocos, (bloco) => bloco - 1), pares);
      }),
    },
  ];
}

/** As diretrizes globais ativas. O teto de janelas por dia, quando existe, é o que impede no lugar do rigor. */
function medidasDasDiretrizes(indices: Indices, projeto: ProjetoGrade): Medida[] {
  const { eventos, professores } = indices;
  const { entidades, matrizCurricular } = projeto;
  const globais: RestricoesGlobais = projeto.restricoes.globais;
  const disciplinas = indexarPorId(entidades.disciplinas);
  const diasNecessarios = (id: string) => {
    const carga = somar(matrizCurricular, ({ idProfessores, aulasSemanais }) => (idProfessores.includes(id) ? aulasSemanais : 0));
    return Math.ceil(carga / Math.max(1, professores.get(id)!.maximoAulasDiarias));
  };
  const minimoDeDias = new Map(entidades.professores.map(({ id }) => [id, diasNecessarios(id)]));
  const preferenciais = new Map(
    entidades.professores.map(({ id, disponibilidade }) => [
      id,
      new Set(disponibilidade.filter(({ status }) => status === "preferencial").map(chaveSlot)),
    ]),
  );
  const medicoes: Record<ChaveDiretrizGlobal, Medicao> = {
    janelasProfessores: em("professor", (aulas) => listarJanelas(aulas).map(turnoDa)),
    compactacaoDiasProfessores: em("professor", (aulas, id) => excesso(porDia(aulas).size, minimoDeDias.get(id)!)),
    evitarMesmaDisciplinaDiasConsecutivos: em("turma", (aulas) =>
      [...agruparPor(aulas, ({ idEvento }) => eventos.get(idEvento)!.idDisciplina)].flatMap(([id, daDisciplina]) => {
        const dias = porDia(daDisciplina);
        return [...dias.keys()].filter((dia) => dias.has(dia + 1)).map((dia) => `${id}|${dia}`);
      }),
    ),
    priorizarCargaCognitivaAltaInicio: em("evento", (aulas, id) => {
      const { indiceMaximoTempo } = globais.priorizarCargaCognitivaAltaInicio;
      const alta = disciplinas.get(eventos.get(id)!.idDisciplina)?.cargaCognitiva === "alta";
      return alta ? aulas.filter(({ indiceTempo }) => indiceTempo > indiceMaximoTempo).map(chaveSlot) : 0;
    }),
    proibirAulaIsoladaProfessor: em("professor", (aulas) =>
      [...porTurno(aulas)].filter(([, { length }]) => length === 1).map(([lugar]) => lugar),
    ),
    respeitarPreferenciasProfessores: em("professor", (aulas, id) => {
      const horarios = preferenciais.get(id)!;
      return horarios.size > 0 ? aulas.map(chaveSlot).filter((chave) => !horarios.has(chave)) : 0;
    }),
  };
  const { ativa, limiteJanelasPorDia: teto } = globais.janelasProfessores;
  const comTeto = ativa && teto !== undefined;
  return [
    ...DIRETRIZES_GLOBAIS.filter(({ chave }) => globais[chave].ativa).map(({ chave, titulo }) => ({
      motivo: `Regra obrigatória: ${titulo}`,
      impede: globais[chave].rigor === "obrigatoria" && !(chave === "janelasProfessores" && comTeto),
      peso: globais[chave].peso,
      medir: medicoes[chave],
    })),
    ...(comTeto
      ? [
          {
            motivo: "Passa do máximo de janelas do professor no dia",
            impede: true,
            peso: 0,
            medir: em("professor", (aulas) => passaDe(teto, porTurno(listarJanelas(aulas)).values(), turnoDa)),
          },
        ]
      : []),
  ];
}

function medicaoDaRegra(indices: Indices, regra: RegraPersonalizada): Medicao {
  const { turnos, eventos } = indices;
  const disciplinaDa = ({ idEvento }: Alocacao) => eventos.get(idEvento)!.idDisciplina;
  switch (regra.tipo) {
    case "maximo_consecutivas":
      return em(
        regra.tipoAlvo,
        (aulas) => passaDe(regra.maximoTempos, temposSeguidos(indices, aulas), turnoDa),
        regra.idsAlvos,
      );
    case "maximo_dias_trabalho":
      return em("professor", (aulas) => excesso(porDia(aulas).size, regra.maximoDias), regra.idsProfessores);
    case "evitar_apos_disciplina": {
      const { idDisciplinaPrimeira, idDisciplinaSegunda, ignorarSeSeparadasPorIntervalo } = regra;
      const seguida = (a: Alocacao, b: Alocacao) =>
        disciplinaDa(a) === idDisciplinaPrimeira &&
        disciplinaDa(b) === idDisciplinaSegunda &&
        chaveSlot({ ...a, indiceTempo: a.indiceTempo + 1 }) === chaveSlot(b) &&
        !(ignorarSeSeparadasPorIntervalo && antesDoIntervalo(turnos, a));
      return em("turma", (aulas) => listarPares(aulas, seguida).map(([a]) => chaveSlot(a)), regra.idsTurmas);
    }
    case "descanso_interjornada": {
      const { idTurnoFinal, indicesTemposFinais, idTurnoInicial, indicesTemposIniciais } = regra;
      return em(
        "professor",
        (aulas) => {
          const dias = (turno: string, indicesTempo: readonly number[]) =>
            porDia(aulas.filter((aula) => aula.idTurno === turno && indicesTempo.includes(aula.indiceTempo)));
          const cedo = dias(idTurnoInicial, indicesTemposIniciais);
          return [...dias(idTurnoFinal, indicesTemposFinais).keys()].filter((dia) => cedo.has(dia + 1));
        },
        regra.idsProfessores,
      );
    }
    case "eventos_sincronizados":
      return (aulasDe, envolvidos) => {
        if (!envolvidos.evento.some((id) => regra.idsEventos.includes(id))) return [];
        const [primeiro = [], ...outros] = regra.idsEventos.map((id) => aulasDe(`evento:${id}`).map(chaveSlot));
        return outros.map((outro) => [
          ...primeiro.filter((chave) => !outro.includes(chave)),
          ...outro.filter((chave) => !primeiro.includes(chave)),
        ]);
      };
    case "preferencia_faixa_horaria": {
      const horarios = new Set(regra.horarios.map(chaveSlot));
      const citado = ({ id, idProfessores, idTurmas, idDisciplina }: EventoMatriz) =>
        ({ evento: [id], professor: idProfessores, turma: idTurmas, disciplina: [idDisciplina] })[regra.tipoAlvo].some(
          (alvo) => regra.idsAlvos.includes(alvo),
        );
      const contraria = (aula: Alocacao) => horarios.has(chaveSlot(aula)) !== (regra.acao === "priorizar");
      return em("evento", (aulas, id) => (citado(eventos.get(id)!) ? aulas.filter(contraria).map(chaveSlot) : 0));
    }
    case "intervalo_minimo_dias":
      return em(
        "turma",
        (aulas) =>
          listarPares(
            aulas.filter((aula) => disciplinaDa(aula) === regra.idDisciplina),
            (a, b) => chaveSlot(a) < chaveSlot(b) && b.dia - a.dia < regra.minimoDias,
          ).map(([a, b]) => `${a.dia} a ${b.dia}`),
        regra.idsTurmas,
      );
    case "maximo_aulas_dia_disciplina":
      return em(
        "turma",
        (aulas) => {
          const daDisciplina = aulas.filter((aula) => disciplinaDa(aula) === regra.idDisciplina);
          return passaDe(regra.maximoAulasPorDia, porDia(daDisciplina).values(), diaDa);
        },
        regra.idsTurmas,
      );
  }
}

/** O quanto cada evento se afasta da grade de referência do cenário. */
function medidasDaReferencia(projeto: ProjetoGrade, { perturbacao }: Cenario): Medida[] {
  const base = projeto.cenarios.find(({ id }) => id === perturbacao.idCenarioBase)?.resultado;
  if (!perturbacao.ativa || !base) return [];
  const comparar = compararComReferencia(projeto.matrizCurricular, base.alocacoes);
  const eventos = indexarPorId(projeto.matrizCurricular);
  return [
    {
      motivo: "Afasta a grade da referência",
      impede: false,
      peso: 1,
      medir: em("evento", (aulas, id) =>
        custoDasMudancas(comparar(eventos.get(id)!, aulas).mudancas, perturbacao.pesos),
      ),
    },
  ];
}

export function prepararContextoViabilidade(projeto: ProjetoGrade, cenario: Cenario): ContextoViabilidade {
  const { entidades, restricoes } = projeto;
  const indices = indexar(projeto, cenario.resultado?.alocacoes ?? []);
  return {
    ...indices,
    entidades,
    medidas: [
      ...medidasDaGrade(indices, entidades, cenario.travas),
      ...medidasDasDiretrizes(indices, projeto),
      ...restricoes.regrasPersonalizadas
        .filter(({ ativa }) => ativa)
        .map((regra) => ({
          motivo: `Regra obrigatória: ${regra.rotulo}`,
          impede: regra.rigor === "obrigatoria",
          peso: regra.peso,
          medir: medicaoDaRegra(indices, regra),
        })),
      ...medidasDaReferencia(projeto, cenario),
    ],
  };
}

const quantos = (problemas: Problemas) => (typeof problemas === "number" ? problemas : problemas.length);

/** Se há um problema que não havia, ou mais dele do que havia no mesmo lugar. */
function piorou(antes: Problemas, depois: Problemas): boolean {
  if (typeof antes === "number" || typeof depois === "number") return quantos(depois) > quantos(antes);
  const vezes = (lugares: typeof depois, lugar: string | number) => lugares.filter((item) => item === lugar).length;
  return depois.some((lugar) => vezes(depois, lugar) > vezes(antes, lugar));
}

/** Devolve quem compara com a grade de hoje uma mudança nas aulas destes eventos. */
function comparador(contexto: ContextoViabilidade, idsEventos: readonly string[]) {
  const { aulasDe, eventos, medidas } = contexto;
  const daMudanca = idsEventos.map((id) => eventos.get(id)!);
  const envolvidos: Envolvidos = {
    evento: [...idsEventos],
    turma: [...new Set(daMudanca.flatMap(({ idTurmas }) => idTurmas))],
    professor: [...new Set(daMudanca.flatMap(({ idProfessores }) => idProfessores))],
  };
  const hoje: Problemas[][] = [];
  return (mudadas: readonly Alocacao[]): { motivo: string } | { custo: number } => {
    const depois = comMudanca(contexto, mudadas);
    let custo = 0;
    for (const [indice, { motivo, impede, peso, medir }] of medidas.entries()) {
      const antes = (hoje[indice] ??= medir(aulasDe, envolvidos));
      const agora = medir(depois, envolvidos);
      if (impede && agora.some((problemas, envolvido) => piorou(antes[envolvido]!, problemas))) return { motivo };
      custo += (somar(agora, quantos) - somar(antes, quantos)) * peso;
    }
    return { custo };
  };
}

/**
 * Troca a aula de lugar com a que ocupa o destino, quando as duas cabem no lugar uma da outra. A que faz parte de
 * uma dupla não troca sozinha.
 */
function avaliarTroca(contexto: ContextoViabilidade, aula: Alocacao, destino: SlotGrade) {
  const { turnos, eventos, aulasDe } = contexto;
  const avulsa = ({ id, idEvento }: Alocacao) =>
    obterBlocosEvento(turnos, eventos.get(idEvento)!, aulasDe(`evento:${idEvento}`)).some(
      ([primeira, ...outras]) => primeira.id === id && outras.length === 0,
    );
  const ocupante = donosDaAula(eventos, aula)
    .flatMap(aulasDe)
    .find((outra) => chaveSlot(outra) === chaveSlot(destino) && outra.idEvento !== aula.idEvento && avulsa(outra));
  if (!ocupante) return null;
  const { dia, idTurno, indiceTempo } = aula;
  const aulas = [...levarBloco([aula], destino), ...levarBloco([ocupante], { dia, idTurno, indiceTempo })];
  const resultado = comparador(contexto, [aula.idEvento, ocupante.idEvento])(aulas);
  return "custo" in resultado ? { aulas, idAlocacaoTroca: ocupante.id, deltaPontuacao: resultado.custo } : resultado;
}

/**
 * As salas a tentar para o bloco. `undefined` vem primeiro e deixa cada aula na sala que ela tem, se ainda serve; as
 * outras são para o bloco inteiro. Com uma sala em exibição, só ela serve, e basta que uma das aulas já esteja nela.
 */
export function salasPossiveis(
  { entidades, eventos }: ContextoViabilidade,
  bloco: readonly Alocacao[],
  exibida?: string,
): (string | undefined)[] {
  const servem = exibida ? [exibida] : salasDoEvento(entidades, eventos.get(bloco[0]!.idEvento)!);
  const serve = ({ idSala }: Alocacao) => servem.includes(idSala ?? "");
  const ficam = servem.length === 0 || (exibida ? bloco.some(serve) : bloco.every(serve));
  const outras = servem.filter((sala) => bloco.some(({ idSala }) => idSala !== sala));
  return ficam ? [undefined, ...outras] : outras;
}

/**
 * Cada horário do turno das turmas, com o que acontece se o bloco for para lá. Aquele em que ele já está só entra
 * quando a sala precisa mudar.
 */
export function avaliarDestinos(
  contexto: ContextoViabilidade,
  bloco: readonly Alocacao[],
  idSala?: string,
): ResultadoSlotViabilidade[] {
  const [primeira] = bloco;
  if (!primeira) return [];
  const evento = contexto.eventos.get(primeira.idEvento)!;
  const comparar = comparador(contexto, [evento.id]);
  const salas = salasPossiveis(contexto, bloco, idSala);
  const ficaNaSala = salas[0] === undefined;
  const idsTurnos = evento.idTurmas.map((id) => contexto.turmas.get(id)!.idTurno);
  const doTurno = contexto.turnos.filter(({ id }) => idsTurnos.includes(id));
  const horarios = contexto.dias
    .flatMap((dia) =>
      doTurno.flatMap(({ id: idTurno, tempos }) =>
        tempos.map(({ indice }) => ({ dia, idTurno, indiceTempo: indice, idSala })),
      ),
    )
    .filter((horario) => !ficaNaSala || chaveSlot(horario) !== chaveSlot(primeira));
  return horarios.map((horario) => {
    const chave = chaveSlot(horario);
    const aulas = levarBloco(bloco, { ...horario, idSala: salas[0] });
    const bloqueado = { ...horario, chave, aulas, estado: "bloqueado", deltaPontuacao: 0 } as const;
    if (!cabeNoTurno(contexto, aulas)) return { ...bloqueado, aulas: [], motivo: "O bloco passa do fim do turno" };
    let motivo = "";
    // Nenhuma regra dá custo à sala: a primeira que serve já é a melhor.
    for (const sala of salas) {
      const naSala = levarBloco(bloco, { ...horario, idSala: sala });
      const resultado = comparar(naSala);
      if ("custo" in resultado) {
        const { custo } = resultado;
        return { ...horario, chave, aulas: naSala, estado: custo > 0 ? "aviso" : "livre", deltaPontuacao: custo };
      }
      motivo ||= resultado.motivo;
    }
    const podeTrocar = bloco.length === 1 && ficaNaSala && contexto.aulas.has(primeira.id);
    const troca = podeTrocar ? avaliarTroca(contexto, primeira, horario) : null;
    if (troca && "motivo" in troca) return { ...bloqueado, motivo: troca.motivo };
    return troca ? { ...horario, chave, estado: "troca", ...troca } : { ...bloqueado, motivo };
  });
}
