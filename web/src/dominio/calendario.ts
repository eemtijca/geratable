// Linha do tempo de um turno: um tempo depois do outro, e a folga entre dois é o intervalo.
import type { Calendario, TempoTurno, Turno } from "../contratos/calendario";
import { chaveDeNome, formatarMinutos } from "./utilidades";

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

/** O turno sem o último tempo nem o intervalo que vinha antes dele. */
export function retirarUltimoTempo(tempos: Tempos): TempoTurno[] {
  return tempos.slice(0, -1).map((tempo, i) => (i === tempos.length - 2 ? { ...tempo, intervaloAposMinutos: 0 } : tempo));
}

const PERIODOS = [
  { nome: "Manhã", inicio: 7 * 60, nomes: ["manha", "matutino", "mat", "m", "1 turno"] },
  { nome: "Tarde", inicio: 13 * 60, nomes: ["tarde", "vespertino", "vesp", "t", "2 turno"] },
  { nome: "Noite", inicio: 19 * 60, nomes: ["noite", "noturno", "not", "n", "3 turno"] },
];

/** “Matutino”, “M” e “1º turno” são a mesma manhã. “Manhã B” já é outro turno. */
export function mesmoPeriodo(a: string, b: string): boolean {
  return PERIODOS.some(({ nomes }) => [a, b].every((nome) => nomes.includes(chaveDeNome(nome).replace(/\.$/, ""))));
}

/** O período do dia de que o nome fala, inteiro (“2º turno”) ou em uma das palavras (“Ensino Médio, tarde”). */
function periodoDe(nome: string) {
  const chave = chaveDeNome(nome);
  const partes = [chave, ...chave.split(/[^a-z]+/)];
  return PERIODOS.find(({ nomes }) => partes.some((parte) => nomes.includes(parte)));
}

/** O primeiro período em que ninguém tem aula, e de quando a quando os turnos vizinhos o deixam livre. */
function periodoLivre(turnos: readonly Turno[]) {
  const ocupados = turnos.map(({ nome, tempos }) => ({
    periodo: periodoDe(nome),
    comeco: tempos[0]!.inicioMinutos,
    fim: tempos.at(-1)!.fimMinutos,
  }));
  for (const periodo of PERIODOS) {
    // O turno que passa um pouco da hora só encosta no período seguinte. Quem o toma está em aula no meio dele.
    const meio = periodo.inicio + 120;
    const antes = ocupados.filter(({ fim }) => fim <= meio);
    const depois = ocupados.filter(({ comeco }) => comeco > meio);
    if (antes.length + depois.length < ocupados.length) continue;
    if (ocupados.some((ocupado) => ocupado.periodo === periodo)) continue;
    return {
      nome: periodo.nome,
      inicio: Math.max(periodo.inicio, ...antes.map(({ fim }) => fim)),
      fim: Math.min(FIM_DO_DIA, ...depois.map(({ comeco }) => comeco)),
    };
  }
  return undefined;
}

/** Os horários mais comuns no período de que o nome fala ou, se ele não diz qual, no primeiro ainda livre. */
export function temposDoPeriodo(nome: string, turnos: readonly Turno[] = []): TempoTurno[] {
  // O integral começa com a manhã, haja ou não outro turno nela.
  const periodo = /integral/i.test(nome) ? undefined : (periodoDe(nome) ?? periodoLivre(turnos));
  return montarTempos(periodo?.inicio ?? PERIODOS[0]!.inicio, 5, 50, { 1: 15 });
}

/** O próximo turno mais provável: o período ainda livre, com o formato do último turno e os tempos que couberem. */
export function proporTurno(turnos: readonly Turno[]) {
  const tempos = turnos.at(-1)?.tempos ?? temposDoPeriodo("");
  const duracao = tempos[0]!.fimMinutos - tempos[0]!.inicioMinutos;
  const antesDoIntervalo = tempos.slice(0, -1).find((tempo) => tempo.intervaloAposMinutos > 0);
  const posicao = antesDoIntervalo?.indice ?? 1;
  const intervalo = antesDoIntervalo?.intervaloAposMinutos ?? 0;
  const livre = periodoLivre(turnos) ?? { nome: "", inicio: PERIODOS[0]!.inicio, fim: FIM_DO_DIA };
  const cabem = montarTempos(livre.inicio, tempos.length, duracao, { [posicao]: intervalo }).filter(
    ({ fimMinutos }) => fimMinutos <= livre.fim,
  );
  return {
    nome: livre.nome,
    inicio: livre.inicio,
    quantidade: Math.max(1, cabem.length),
    duracao,
    intervaloDepoisDe: posicao + 1,
    intervalo,
  };
}
