// Linha do tempo de um turno: um tempo depois do outro, e a folga entre dois é o intervalo.
import type { Calendario, TempoTurno, Turno } from "../contratos/calendario";
import { formatarMinutos, normalizarTexto } from "./utilidades";

const FIM_DO_DIA = 24 * 60;
export const MAXIMO_TEMPOS = 15;

type Tempos = readonly TempoTurno[];
type ResultadoTempos = { ok: true; tempos: TempoTurno[] } | { ok: false; motivo: string };

/** Os dias letivos do mais cedo para o mais tarde na semana: o arquivo pode trazê-los em outra ordem. */
export function diasEmOrdem({ diasLetivos }: Pick<Calendario, "diasLetivos">): number[] {
  return [...diasLetivos].sort((a, b) => a - b);
}

/** Tempos seguidos e de mesma duração. `intervalosApos` diz quantos minutos de folga há depois de cada posição. */
export function montarTempos(
  inicioMinutos: number,
  quantidade: number,
  duracaoMinutos: number,
  intervalosApos: Record<number, number> = {},
): TempoTurno[] {
  let cursor = inicioMinutos;
  return Array.from({ length: quantidade }, (_, indice) => {
    const intervaloAposMinutos = indice < quantidade - 1 ? (intervalosApos[indice] ?? 0) : 0;
    const tempo = {
      indice,
      rotulo: `${indice + 1}º tempo`,
      inicioMinutos: cursor,
      fimMinutos: cursor + duracaoMinutos,
      intervaloAposMinutos,
    };
    cursor = tempo.fimMinutos + intervaloAposMinutos;
    return tempo;
  });
}

/** Adia só o necessário para acabar com sobreposições, sem mudar durações. Devolve quantos tempos adiou. */
export function encadearTempos(tempos: TempoTurno[]): number {
  let adiados = 0;
  for (let i = 1; i < tempos.length; i++) {
    const anterior = tempos[i - 1]!;
    const tempo = tempos[i]!;
    const inicioMinimo = anterior.fimMinutos + anterior.intervaloAposMinutos;
    if (tempo.inicioMinutos >= inicioMinimo) continue;
    tempo.fimMinutos += inicioMinimo - tempo.inicioMinutos;
    tempo.inicioMinutos = inicioMinimo;
    adiados++;
  }
  return adiados;
}

export function terminaDepoisDaMeiaNoite(tempos: Tempos): boolean {
  return tempos.some((tempo) => tempo.fimMinutos > FIM_DO_DIA);
}

/**
 * Muda o início ou o fim de um tempo e leva junto os seguintes, que guardam a duração e os intervalos.
 * Mudar o início do primeiro move o turno todo; mudar o de outro abre ou fecha o intervalo antes dele.
 * 00:00 no fim é a meia-noite que fecha o dia.
 */
export function mudarHorario(
  tempos: Tempos,
  indice: number,
  campo: "inicioMinutos" | "fimMinutos",
  minutos: number,
): ResultadoTempos {
  const diferenca = (campo === "fimMinutos" && minutos === 0 ? FIM_DO_DIA : minutos) - tempos[indice]![campo];
  const novos = tempos.map((tempo, i) => ({
    ...tempo,
    inicioMinutos: tempo.inicioMinutos + (i > indice || (i === indice && campo === "inicioMinutos") ? diferenca : 0),
    fimMinutos: tempo.fimMinutos + (i >= indice ? diferenca : 0),
  }));
  const mudado = novos[indice]!;
  const anterior = novos[indice - 1];
  if (mudado.fimMinutos <= mudado.inicioMinutos) {
    return { ok: false, motivo: `${mudado.rotulo} precisa terminar depois das ${formatarMinutos(mudado.inicioMinutos)}.` };
  }
  if (anterior && mudado.inicioMinutos < anterior.fimMinutos) {
    return {
      ok: false,
      motivo: `${mudado.rotulo} não pode começar às ${formatarMinutos(mudado.inicioMinutos)}: ${anterior.rotulo} termina às ${formatarMinutos(anterior.fimMinutos)}.`,
    };
  }
  if (anterior) {
    anterior.intervaloAposMinutos = mudado.inicioMinutos - anterior.fimMinutos;
    if (anterior.intervaloAposMinutos > 240) return { ok: false, motivo: "O intervalo entre dois tempos vai até 4 horas." };
  }
  if (terminaDepoisDaMeiaNoite(novos)) return { ok: false, motivo: "Com essa mudança o turno passaria de 24:00." };
  return { ok: true, tempos: novos };
}

/** Mais um tempo no fim do turno, com a duração do último. */
export function acrescentarTempo(tempos: Tempos): ResultadoTempos {
  const ultimo = tempos.at(-1)!;
  const [novo] = montarTempos(ultimo.fimMinutos + ultimo.intervaloAposMinutos, 1, ultimo.fimMinutos - ultimo.inicioMinutos);
  const novos = [...tempos, { ...novo!, indice: tempos.length, rotulo: `${tempos.length + 1}º tempo` }];
  if (terminaDepoisDaMeiaNoite(novos)) return { ok: false, motivo: "Mais um tempo passaria de 24:00." };
  return { ok: true, tempos: novos };
}

const PERIODOS = [
  { nome: "Manhã", inicio: 7 * 60, outrosNomes: /manha|matutino/ },
  { nome: "Tarde", inicio: 13 * 60, outrosNomes: /tarde|vespertino/ },
  { nome: "Noite", inicio: 19 * 60, outrosNomes: /noite|noturno/ },
];

/** Os horários mais comuns no período do dia que o nome do turno indica ou, sem indicar, pela manhã. */
export function temposDoPeriodo(nome: string): TempoTurno[] {
  const { inicio } = PERIODOS.find(({ outrosNomes }) => outrosNomes.test(normalizarTexto(nome))) ?? PERIODOS[0]!;
  return montarTempos(inicio, 5, 50, { 1: 15 });
}

/** O próximo turno mais provável: o período do dia ainda livre, com o formato do último turno. */
export function proporTurno(turnos: readonly Turno[]) {
  const tempos = turnos.at(-1)?.tempos ?? temposDoPeriodo("");
  const quantidade = tempos.length;
  const duracao = tempos[0]!.fimMinutos - tempos[0]!.inicioMinutos;
  const antesDoIntervalo = tempos.find((tempo) => tempo.intervaloAposMinutos > 0);
  const livre = PERIODOS.find(
    ({ nome, inicio }) =>
      turnos.every((turno) => {
        const comeco = turno.tempos[0]!.inicioMinutos;
        const fim = turno.tempos.at(-1)!.fimMinutos;
        return normalizarTexto(turno.nome) !== normalizarTexto(nome) && (fim <= inicio || comeco > inicio);
      }) && inicio + quantidade * duracao <= FIM_DO_DIA,
  );
  return {
    nome: livre?.nome ?? "",
    inicio: livre?.inicio ?? PERIODOS[0]!.inicio,
    quantidade,
    duracao,
    intervaloDepoisDe: (antesDoIntervalo?.indice ?? 1) + 1,
    intervalo: antesDoIntervalo?.intervaloAposMinutos ?? 0,
  };
}
