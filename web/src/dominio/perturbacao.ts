// Cálculo puro do diff de perturbação entre duas grades.
import type { Alocacao, DiferencaPerturbacao } from "../contratos/resultado";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { PesosPerturbacao } from "./tipos";

/** As mudanças em relação ao cenário base, da que mais pesa para a que menos pesa. */
export const MUDANCAS = [
  { severidade: "novo_dia_professor", peso: "novoDiaProfessor", rotulo: "Novo dia do professor" },
  { severidade: "mudanca_dia_turma", peso: "mudancaDiaTurma", rotulo: "Mudança de dia" },
  { severidade: "troca_horario_mesmo_dia", peso: "trocaHorarioMesmoDia", rotulo: "Troca no mesmo dia" },
] as const;

export interface EntradaDiferencaPerturbacao {
  idCenarioBase: string;
  pesos: PesosPerturbacao;
  eventos: readonly EventoMatriz[];
  alocacoesBase: readonly Alocacao[];
  alocacoesFinais: readonly Alocacao[];
}

function chavePosicao(dia: number, idTurno: string, indiceTempo: number): string {
  return `${dia}|${idTurno}|${indiceTempo}`;
}

function arredondarDuasCasas(valor: number): number {
  const fator = 100;
  const escalado = valor * fator;
  const piso = Math.floor(escalado);
  const diferenca = escalado - piso;
  const arredondado =
    Math.abs(diferenca - 0.5) < 1e-9
      ? piso % 2 === 0
        ? piso
        : piso + 1
      : Math.round(escalado);
  return arredondado / fator;
}

export function calcularDiferencaPerturbacao(
  entrada: EntradaDiferencaPerturbacao,
): { diferenca: DiferencaPerturbacao; custo: number } {
  const eventosPorId = new Map(entrada.eventos.map((e) => [e.id, e]));
  const ordemEvento = new Map(entrada.eventos.map((e, i) => [e.id, i]));
  const diasBaseProfessor = new Map<string, Set<number>>();
  for (const aloc of entrada.alocacoesBase) {
    const evento = eventosPorId.get(aloc.idEvento);
    if (!evento) continue;
    for (const idProfessor of evento.idProfessores) {
      let dias = diasBaseProfessor.get(idProfessor);
      if (!dias) {
        dias = new Set();
        diasBaseProfessor.set(idProfessor, dias);
      }
      dias.add(aloc.dia);
    }
  }

  const basePorEvento = new Map<string, Alocacao[]>();
  const finalPorEvento = new Map<string, Alocacao[]>();
  for (const aloc of entrada.alocacoesBase) {
    const lista = basePorEvento.get(aloc.idEvento);
    if (lista) lista.push(aloc);
    else basePorEvento.set(aloc.idEvento, [aloc]);
  }
  for (const aloc of entrada.alocacoesFinais) {
    const lista = finalPorEvento.get(aloc.idEvento);
    if (lista) lista.push(aloc);
    else finalPorEvento.set(aloc.idEvento, [aloc]);
  }

  const idsEventos = [...new Set([...basePorEvento.keys(), ...finalPorEvento.keys()])].sort(
    (a, b) => (ordemEvento.get(a) ?? 999999) - (ordemEvento.get(b) ?? 999999),
  );
  const alteracoes: DiferencaPerturbacao["alteracoes"] = [];
  const contagem = {
    novoDiaProfessor: 0,
    mudancaDiaTurma: 0,
    trocaHorarioMesmoDia: 0,
  };
  let preservados = 0;
  let custo = 0;

  for (const idEvento of idsEventos) {
    const base = [...(basePorEvento.get(idEvento) ?? [])];
    const finais = [...(finalPorEvento.get(idEvento) ?? [])];
    const usadosFinal = new Set<number>();
    const restantesBase: Alocacao[] = [];
    for (const alocBase of base) {
      const indiceFinal = finais.findIndex(
        (f, i) =>
          !usadosFinal.has(i) &&
          f.dia === alocBase.dia &&
          f.idTurno === alocBase.idTurno &&
          f.indiceTempo === alocBase.indiceTempo,
      );
      if (indiceFinal >= 0) {
        usadosFinal.add(indiceFinal);
        preservados++;
      } else {
        restantesBase.push(alocBase);
      }
    }
    const restantesFinal = finais.filter((_, i) => !usadosFinal.has(i));
    restantesBase.sort(
      (a, b) =>
        a.dia - b.dia || a.idTurno.localeCompare(b.idTurno) || a.indiceTempo - b.indiceTempo,
    );
    restantesFinal.sort(
      (a, b) =>
        a.dia - b.dia || a.idTurno.localeCompare(b.idTurno) || a.indiceTempo - b.indiceTempo,
    );
    const evento = eventosPorId.get(idEvento);
    for (let i = 0; i < Math.min(restantesBase.length, restantesFinal.length); i++) {
      const origem = restantesBase[i]!;
      const destino = restantesFinal[i]!;
      let severidade: "novo_dia_professor" | "mudanca_dia_turma" | "troca_horario_mesmo_dia";
      if (origem.dia === destino.dia) {
        severidade = "troca_horario_mesmo_dia";
        contagem.trocaHorarioMesmoDia++;
        custo += entrada.pesos.trocaHorarioMesmoDia;
      } else {
        const novoDia =
          !evento ||
          evento.idProfessores.some((idProfessor) => {
            const dias = diasBaseProfessor.get(idProfessor);
            return !dias || !dias.has(destino.dia);
          });
        if (novoDia) {
          severidade = "novo_dia_professor";
          contagem.novoDiaProfessor++;
          custo += entrada.pesos.novoDiaProfessor;
        } else {
          severidade = "mudanca_dia_turma";
          contagem.mudancaDiaTurma++;
          custo += entrada.pesos.mudancaDiaTurma;
        }
      }
      alteracoes.push({
        id: `alt_${String(alteracoes.length + 1).padStart(6, "0")}`,
        idEvento,
        severidade,
        origem: {
          dia: origem.dia,
          idTurno: origem.idTurno,
          indiceTempo: origem.indiceTempo,
          ...(origem.idSala !== undefined ? { idSala: origem.idSala } : {}),
        },
        destino: {
          dia: destino.dia,
          idTurno: destino.idTurno,
          indiceTempo: destino.indiceTempo,
          ...(destino.idSala !== undefined ? { idSala: destino.idSala } : {}),
        },
      });
    }
  }

  const total = preservados + alteracoes.length;
  const percentualPreservado = total > 0 ? arredondarDuasCasas((preservados * 100) / total) : 0;
  return {
    diferenca: {
      idCenarioBase: entrada.idCenarioBase,
      totaisPreservados: preservados,
      totaisAlterados: alteracoes.length,
      percentualPreservado,
      contagemPorSeveridade: contagem,
      alteracoes,
    },
    custo,
  };
}

export function posicaoIgual(
  a: { dia: number; idTurno: string; indiceTempo: number; idSala?: string },
  b: { dia: number; idTurno: string; indiceTempo: number; idSala?: string },
): boolean {
  return (
    chavePosicao(a.dia, a.idTurno, a.indiceTempo) ===
      chavePosicao(b.dia, b.idTurno, b.indiceTempo) && (a.idSala ?? "") === (b.idSala ?? "")
  );
}
