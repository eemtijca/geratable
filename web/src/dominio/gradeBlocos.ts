// Agrupamento determinístico de alocações em blocos geminados e blocos pendentes.
import type { Trava } from "../contratos/cenarios";
import type { Alocacao } from "../contratos/resultado";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { SlotGrade } from "./tipos";

export interface BlocoAlocacao {
  id: string;
  idEvento: string;
  idsAlocacoes: string[];
  slots: SlotGrade[];
  idSala?: string;
  tamanho: number;
}

export function chaveSlot(slot: SlotGrade): string {
  return `${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`;
}

/** Uma trava sem sala prende só o horário. */
export function travaCorrespondeAlocacao(trava: Trava, aloc: Alocacao): boolean {
  return (
    trava.idEvento === aloc.idEvento &&
    chaveSlot(trava) === chaveSlot(aloc) &&
    (trava.idSala === undefined || trava.idSala === aloc.idSala)
  );
}

export function alocacaoTravada(travas: readonly Trava[], aloc: Alocacao): boolean {
  return travas.some((trava) => travaCorrespondeAlocacao(trava, aloc));
}

function compararAlocacoes(a: Alocacao, b: Alocacao): number {
  return (
    a.dia - b.dia ||
    a.idTurno.localeCompare(b.idTurno) ||
    a.indiceTempo - b.indiceTempo ||
    a.id.localeCompare(b.id)
  );
}

export function obterBlocosEvento(
  evento: EventoMatriz,
  todasAlocacoes: readonly Alocacao[],
): BlocoAlocacao[] {
  const restantes = todasAlocacoes
    .filter((aloc) => aloc.idEvento === evento.id)
    .sort(compararAlocacoes);
  const blocos: BlocoAlocacao[] = [];
  const padrao = evento.padraoBlocos.length > 0 ? evento.padraoBlocos : [1];

  for (const tamanhoBruto of padrao) {
    if (restantes.length === 0) break;
    const tamanho = Math.max(1, Math.min(tamanhoBruto, restantes.length));
    const primeiro = restantes.shift()!;
    const grupo: Alocacao[] = [primeiro];
    for (let k = 1; k < tamanho; k++) {
      const indiceBuscado = primeiro.indiceTempo + k;
      const posicao = restantes.findIndex(
        (aloc) =>
          aloc.dia === primeiro.dia &&
          aloc.idTurno === primeiro.idTurno &&
          aloc.indiceTempo === indiceBuscado,
      );
      if (posicao < 0) break;
      grupo.push(...restantes.splice(posicao, 1));
    }
    blocos.push(montarBloco(evento.id, grupo));
  }

  for (const restante of restantes) {
    blocos.push(montarBloco(evento.id, [restante]));
  }

  return blocos.sort((a, b) => {
    const sa = a.slots[0]!;
    const sb = b.slots[0]!;
    return (
      sa.dia - sb.dia ||
      sa.idTurno.localeCompare(sb.idTurno) ||
      sa.indiceTempo - sb.indiceTempo ||
      a.idEvento.localeCompare(b.idEvento) ||
      a.id.localeCompare(b.id)
    );
  });
}

function montarBloco(idEvento: string, alocacoes: Alocacao[]): BlocoAlocacao {
  const ordenadas = [...alocacoes].sort(compararAlocacoes);
  const slots: SlotGrade[] = ordenadas.map((aloc) => ({
    dia: aloc.dia,
    idTurno: aloc.idTurno,
    indiceTempo: aloc.indiceTempo,
    ...(aloc.idSala !== undefined ? { idSala: aloc.idSala } : {}),
  }));
  const primeiro = ordenadas[0]!;
  return {
    id: `bloco:${primeiro.id}`,
    idEvento,
    idsAlocacoes: ordenadas.map((a) => a.id),
    slots,
    ...(primeiro.idSala !== undefined ? { idSala: primeiro.idSala } : {}),
    tamanho: ordenadas.length,
  };
}

export function obterBlocosDaGrade(
  eventos: readonly EventoMatriz[],
  alocacoes: readonly Alocacao[],
): BlocoAlocacao[] {
  const porEvento = new Map<string, Alocacao[]>();
  for (const aloc of alocacoes) {
    const lista = porEvento.get(aloc.idEvento);
    if (lista) lista.push(aloc);
    else porEvento.set(aloc.idEvento, [aloc]);
  }
  const resultado: BlocoAlocacao[] = [];
  for (const evento of eventos) {
    const doEvento = porEvento.get(evento.id);
    if (doEvento) resultado.push(...obterBlocosEvento(evento, doEvento));
  }
  return resultado;
}

export function obterBlocoDaAlocacao(
  eventos: readonly EventoMatriz[],
  alocacoes: readonly Alocacao[],
  idAlocacao: string,
): BlocoAlocacao | null {
  const aloc = alocacoes.find((a) => a.id === idAlocacao);
  if (!aloc) return null;
  const evento = eventos.find((e) => e.id === aloc.idEvento);
  if (!evento) return null;
  const blocos = obterBlocosEvento(evento, alocacoes);
  return blocos.find((b) => b.idsAlocacoes.includes(idAlocacao)) ?? null;
}

export interface BlocoPendente {
  id: string;
  idEvento: string;
  tamanho: number;
}

/** Lista os blocos que faltam para completar a carga semanal de cada evento. */
export function listarBlocosPendentes(
  eventos: readonly EventoMatriz[],
  alocacoes: readonly Alocacao[],
): BlocoPendente[] {
  const pendentes: BlocoPendente[] = [];
  for (const evento of eventos) {
    const atuais = alocacoes.filter((a) => a.idEvento === evento.id);
    const faltamAulas = Math.max(0, evento.aulasSemanais - atuais.length);
    if (faltamAulas === 0) continue;
    const tamanhosAtuais = new Map<number, number>();
    for (const bloco of obterBlocosEvento(evento, atuais)) {
      tamanhosAtuais.set(bloco.tamanho, (tamanhosAtuais.get(bloco.tamanho) ?? 0) + 1);
    }
    const tamanhosPendentes: number[] = [];
    for (const tamanho of evento.padraoBlocos) {
      const quantidade = tamanhosAtuais.get(tamanho) ?? 0;
      if (quantidade > 0) {
        tamanhosAtuais.set(tamanho, quantidade - 1);
      } else {
        tamanhosPendentes.push(Math.max(1, tamanho));
      }
    }
    let soma = tamanhosPendentes.reduce((total, n) => total + n, 0);
    while (soma > faltamAulas && tamanhosPendentes.length > 0) {
      const maior = Math.max(...tamanhosPendentes);
      const indice = tamanhosPendentes.lastIndexOf(maior);
      tamanhosPendentes.splice(indice, 1);
      soma -= maior;
    }
    while (soma < faltamAulas) {
      tamanhosPendentes.push(1);
      soma += 1;
    }
    tamanhosPendentes.forEach((tamanho, indice) => {
      pendentes.push({
        id: `pendente:${evento.id}:${indice}:${tamanho}`,
        idEvento: evento.id,
        tamanho,
      });
    });
  }
  return pendentes;
}

export function tamanhoBlocoDaAlocacao(
  eventos: readonly EventoMatriz[],
  alocacoes: readonly Alocacao[],
  idAlocacao: string,
): number {
  return obterBlocoDaAlocacao(eventos, alocacoes, idAlocacao)?.tamanho ?? 1;
}
