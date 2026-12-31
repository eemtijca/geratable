import type { Cenario } from "../contratos/cenarios";
import type { Alocacao } from "../contratos/resultado";
import { agruparPor, contar, enumerar } from "./utilidades";

/** A mesma aula pode ter outro identificador na nova geração. Comparamos horários por evento, não IDs de alocação. */
export function compararHorarios(atual: Cenario, proposta: Cenario) {
  const porAula = (c: Cenario) => agruparPor(c.resultado?.alocacoes ?? [], (a) => a.idEvento);
  const horario = (a: Alocacao) => JSON.stringify([a.dia, a.idTurno, a.indiceTempo]);
  const antes = porAula(atual);
  const depois = porAula(proposta);
  let iguais = 0, mudaram = 0, novas = 0, retiradas = 0;
  for (const id of new Set([...antes.keys(), ...depois.keys()])) {
    const origem = antes.get(id) ?? [];
    const destino = depois.get(id) ?? [];
    const horarios = destino.map(horario);
    let mantidas = 0;
    for (const aula of origem) {
      const posicao = horarios.indexOf(horario(aula));
      if (posicao < 0) continue;
      horarios.splice(posicao, 1);
      mantidas++;
    }
    iguais += mantidas;
    mudaram += Math.min(origem.length, destino.length) - mantidas;
    novas += Math.max(0, destino.length - origem.length);
    retiradas += Math.max(0, origem.length - destino.length);
  }
  const resumo = enumerar([
    contar(mudaram, "aula mudou de horário", "aulas mudaram de horário"),
    contar(iguais, "continuou igual", "continuaram iguais"),
    ...(novas ? [contar(novas, "aula entrou", "aulas entraram")] : []),
    ...(retiradas ? [contar(retiradas, "aula saiu", "aulas saíram")] : []),
  ]) + ".";
  return { iguais, mudaram, novas, retiradas, resumo };
}
