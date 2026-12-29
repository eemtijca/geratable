// Linha do tempo de um turno: cada tempo começa depois do anterior e do intervalo dele.
import type { TempoTurno } from "../contratos/calendario";
import { contar, formatarMinutos } from "./utilidades";

const FIM_DO_DIA = 24 * 60;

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

export function terminaDepoisDaMeiaNoite(tempos: readonly TempoTurno[]): boolean {
  return tempos.some((tempo) => tempo.fimMinutos > FIM_DO_DIA);
}

/**
 * Troca um tempo do turno. Quando ele cresce sobre os seguintes, eles são adiados. A troca é recusada
 * quando ele terminaria antes de começar ou começaria antes de o anterior terminar, porque aí não há como
 * saber qual dos horários deve ceder.
 */
export function alterarTempo(
  tempos: readonly TempoTurno[],
  alterado: TempoTurno,
): { ok: true; tempos: TempoTurno[]; aviso: string | null } | { ok: false; motivo: string } {
  if (alterado.fimMinutos <= alterado.inicioMinutos) {
    return {
      ok: false,
      motivo: `${alterado.rotulo} não pode ir das ${formatarMinutos(alterado.inicioMinutos)} às ${formatarMinutos(alterado.fimMinutos)}: o fim vem depois do início.`,
    };
  }
  const { intervaloAposMinutos } = alterado;
  if (!Number.isInteger(intervaloAposMinutos) || intervaloAposMinutos < 0 || intervaloAposMinutos > 240) {
    return { ok: false, motivo: "O intervalo é um número inteiro de 0 a 240 minutos." };
  }
  const novos = tempos.map((tempo) => ({ ...(tempo.indice === alterado.indice ? alterado : tempo) }));
  const anterior = novos[alterado.indice - 1];
  if (anterior && alterado.inicioMinutos < anterior.fimMinutos + anterior.intervaloAposMinutos) {
    const intervalo = anterior.intervaloAposMinutos > 0 ? ` e tem ${anterior.intervaloAposMinutos} min de intervalo` : "";
    return {
      ok: false,
      motivo: `${alterado.rotulo} não pode começar às ${formatarMinutos(alterado.inicioMinutos)}: ${anterior.rotulo} termina às ${formatarMinutos(anterior.fimMinutos)}${intervalo}.`,
    };
  }
  const adiados = encadearTempos(novos);
  if (terminaDepoisDaMeiaNoite(novos)) return { ok: false, motivo: "Com essa mudança o turno passaria de 24:00." };
  const aviso =
    adiados > 0
      ? `${contar(adiados, "tempo seguinte foi adiado", "tempos seguintes foram adiados")} para não sobrepor.`
      : null;
  return { ok: true, tempos: novos, aviso };
}
