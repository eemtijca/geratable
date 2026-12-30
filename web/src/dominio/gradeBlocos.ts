// Como as aulas se arrumam na semana: sequências, blocos, janelas, travas e o que falta alocar.
import type { Trava } from "../contratos/cenarios";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { Alocacao } from "../contratos/resultado";
import type { SlotGrade } from "./tipos";
import { agruparPor } from "./utilidades";

/** Aulas seguidas que andam juntas, na ordem do dia. */
export type Bloco<A extends Alocacao = Alocacao> = [A, ...A[]];

export function chaveSlot({ dia, idTurno, indiceTempo }: SlotGrade): string {
  return `${dia}|${idTurno}|${indiceTempo}`;
}

/** A ordem da semana: dia, turno e tempo. */
export function compararAlocacoes(a: Alocacao, b: Alocacao): number {
  return (
    a.dia - b.dia ||
    a.idTurno.localeCompare(b.idTurno) ||
    a.indiceTempo - b.indiceTempo ||
    a.id.localeCompare(b.id)
  );
}

/** Aulas em tempos seguidos do mesmo dia. `separa` interrompe a sequência entre uma aula e a seguinte. */
export function emSequencia<A extends Alocacao>(
  aulas: readonly A[],
  separa: (aula: A, seguinte: A) => boolean = () => false,
): Bloco<A>[] {
  const sequencias: Bloco<A>[] = [];
  for (const aula of [...aulas].sort(compararAlocacoes)) {
    const atual = sequencias.at(-1);
    const anterior = atual?.at(-1);
    const seguinte = anterior && chaveSlot({ ...anterior, indiceTempo: anterior.indiceTempo + 1 });
    if (atual && anterior && seguinte === chaveSlot(aula) && !separa(anterior, aula)) atual.push(aula);
    else sequencias.push([aula]);
  }
  return sequencias;
}

/**
 * As aulas do evento nos blocos da matriz, do maior para o menor: cada bloco fica com a menor sequência que o
 * comporta, e as aulas que sobram são avulsas.
 */
export function obterBlocosEvento<A extends Alocacao>(evento: EventoMatriz, alocacoes: readonly A[]): Bloco<A>[] {
  const blocos: Bloco<A>[] = [];
  let soltas = alocacoes.filter(({ idEvento }) => idEvento === evento.id);
  for (const tamanho of evento.padraoBlocos.filter((bloco) => bloco > 1).sort((a, b) => b - a)) {
    const [sequencia] = emSequencia(soltas)
      .filter(({ length }) => length >= tamanho)
      .sort((a, b) => a.length - b.length);
    if (!sequencia) continue;
    const bloco = sequencia.slice(0, tamanho) as Bloco<A>;
    blocos.push(bloco);
    soltas = soltas.filter((aula) => !bloco.includes(aula));
  }
  return [...blocos, ...soltas.map((aula): Bloco<A> => [aula])].sort(([a], [b]) => compararAlocacoes(a, b));
}

export function obterBlocoDaAlocacao<A extends Alocacao>(
  eventos: readonly EventoMatriz[],
  alocacoes: readonly A[],
  idAlocacao: string,
): Bloco<A> | null {
  const aula = alocacoes.find(({ id }) => id === idAlocacao);
  const evento = eventos.find(({ id }) => id === aula?.idEvento);
  if (!aula || !evento) return null;
  return obterBlocosEvento(evento, alocacoes).find((bloco) => bloco.includes(aula)) ?? null;
}

/** As aulas do bloco a partir do destino, na sala que ele diz ou na que já tinham. */
export function levarBloco(bloco: readonly Alocacao[], destino: SlotGrade): Alocacao[] {
  const { dia, idTurno, indiceTempo, idSala } = destino;
  return bloco.map((aula) => ({
    ...aula,
    dia,
    idTurno,
    indiceTempo: indiceTempo + aula.indiceTempo - bloco[0]!.indiceTempo,
    ...(idSala === undefined ? {} : { idSala }),
  }));
}

/** Tempos vagos entre a primeira e a última aula de cada dia, turno a turno. */
export function listarJanelas(aulas: readonly SlotGrade[]): SlotGrade[] {
  return [...agruparPor(aulas, ({ dia, idTurno }) => `${dia}|${idTurno}`).values()].flatMap((doTurno) => {
    const { dia, idTurno } = doTurno[0]!;
    const ocupados = doTurno.map(({ indiceTempo }) => indiceTempo);
    const primeiro = Math.min(...ocupados);
    return Array.from({ length: Math.max(...ocupados) - primeiro }, (_, passo) => primeiro + passo)
      .filter((indiceTempo) => !ocupados.includes(indiceTempo))
      .map((indiceTempo) => ({ dia, idTurno, indiceTempo }));
  });
}

/** Uma trava sem sala prende só o horário. */
export function travaCorrespondeAlocacao(trava: Trava, aula: Alocacao): boolean {
  return (
    trava.idEvento === aula.idEvento &&
    chaveSlot(trava) === chaveSlot(aula) &&
    (trava.idSala === undefined || trava.idSala === aula.idSala)
  );
}

export function alocacaoTravada(travas: readonly Trava[], aula: Alocacao): boolean {
  return travas.some((trava) => travaCorrespondeAlocacao(trava, aula));
}

export interface BlocoPendente {
  id: string;
  idEvento: string;
  tamanho: number;
}

/** Os blocos que faltam para completar as aulas semanais de cada evento, os maiores primeiro. */
export function listarBlocosPendentes(
  eventos: readonly EventoMatriz[],
  alocacoes: readonly Alocacao[],
): BlocoPendente[] {
  const porEvento = agruparPor(alocacoes, ({ idEvento }) => idEvento);
  return eventos.flatMap((evento) => {
    const naGrade = porEvento.get(evento.id) ?? [];
    let faltam = evento.aulasSemanais - naGrade.length;
    if (faltam <= 0) return [];
    const prontos = obterBlocosEvento(evento, naGrade).map(({ length }) => length);
    const tamanhos: number[] = [];
    for (const tamanho of [...evento.padraoBlocos].sort((a, b) => a - b)) {
      const pronto = prontos.indexOf(tamanho);
      if (pronto >= 0) prontos.splice(pronto, 1);
      else if (tamanho <= faltam) {
        tamanhos.push(tamanho);
        faltam -= tamanho;
      }
    }
    // Um bloco do padrão pode estar partido na grade: o que falta dele entra como aula avulsa.
    while (faltam-- > 0) tamanhos.push(1);
    return tamanhos
      .sort((a, b) => b - a)
      .map((tamanho, indice) => ({ id: `pendente:${evento.id}:${indice}:${tamanho}`, idEvento: evento.id, tamanho }));
  });
}
