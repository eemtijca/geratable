// Comparação de uma grade com a de referência: o que ficou no lugar, o que mudou e quanto pesa.
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { Alocacao, DiferencaPerturbacao } from "../contratos/resultado";
import { chaveSlot, compararAlocacoes } from "./gradeBlocos";
import type { PesosPerturbacao } from "./tipos";
import { agruparPor, somar } from "./utilidades";

/** As mudanças em relação ao cenário base, da que mais pesa para a que menos pesa. */
export const MUDANCAS = [
  { severidade: "novo_dia_professor", peso: "novoDiaProfessor", rotulo: "Novo dia do professor" },
  { severidade: "mudanca_dia_turma", peso: "mudancaDiaTurma", rotulo: "Mudança de dia" },
  { severidade: "troca_horario_mesmo_dia", peso: "trocaHorarioMesmoDia", rotulo: "Troca no mesmo dia" },
] as const;

type Severidade = (typeof MUDANCAS)[number]["severidade"];

interface Mudanca {
  severidade: Severidade;
  origem: Alocacao;
  destino: Alocacao;
}

export function custoDasMudancas(
  mudancas: readonly { severidade: Severidade }[],
  pesos: PesosPerturbacao,
): number {
  return somar(MUDANCAS, ({ severidade, peso }) => {
    return pesos[peso] * mudancas.filter((mudanca) => mudanca.severidade === severidade).length;
  });
}

/**
 * Prepara a grade de referência e devolve quem compara com ela as aulas de um evento. As que saíram do lugar
 * são casadas, na ordem da semana, com as que apareceram em outro.
 */
export function compararComReferencia(
  eventos: readonly EventoMatriz[],
  referencia: readonly Alocacao[],
): (evento: EventoMatriz, aulas: readonly Alocacao[]) => { preservadas: number; mudancas: Mudanca[] } {
  const porEvento = agruparPor(referencia, ({ idEvento }) => idEvento);
  const diasDoProfessor = new Set(
    eventos.flatMap(({ id, idProfessores }) =>
      idProfessores.flatMap((idProfessor) => (porEvento.get(id) ?? []).map(({ dia }) => `${idProfessor}|${dia}`)),
    ),
  );
  return (evento, aulas) => {
    const antes = [...(porEvento.get(evento.id) ?? [])].sort(compararAlocacoes);
    const novas = [...aulas].sort(compararAlocacoes);
    const saidas = antes.filter((aula) => {
      const lugar = novas.findIndex((nova) => chaveSlot(nova) === chaveSlot(aula));
      if (lugar >= 0) novas.splice(lugar, 1);
      return lugar < 0;
    });
    const classificar = (origem: Alocacao, { dia }: Alocacao): Severidade => {
      if (origem.dia === dia) return "troca_horario_mesmo_dia";
      const todosVinham = evento.idProfessores.every((id) => diasDoProfessor.has(`${id}|${dia}`));
      return todosVinham ? "mudanca_dia_turma" : "novo_dia_professor";
    };
    return {
      preservadas: antes.length - saidas.length,
      mudancas: novas.slice(0, saidas.length).map((destino, indice) => {
        const origem = saidas[indice]!;
        return { severidade: classificar(origem, destino), origem, destino };
      }),
    };
  };
}

/** Duas casas, com o meio arredondado para o par, como no motor. */
function arredondar(valor: number): number {
  const centesimos = valor * 100;
  const piso = Math.floor(centesimos);
  const noMeio = Math.abs(centesimos - piso - 0.5) < 1e-9;
  return (noMeio ? piso + (piso % 2) : Math.round(centesimos)) / 100;
}

function posicaoDe({ dia, idTurno, indiceTempo, idSala }: Alocacao): DiferencaPerturbacao["alteracoes"][number]["origem"] {
  return { dia, idTurno, indiceTempo, ...(idSala === undefined ? {} : { idSala }) };
}

export function calcularDiferencaPerturbacao({
  idCenarioBase,
  eventos,
  alocacoesBase,
  alocacoesFinais,
}: {
  idCenarioBase: string;
  eventos: readonly EventoMatriz[];
  alocacoesBase: readonly Alocacao[];
  alocacoesFinais: readonly Alocacao[];
}): DiferencaPerturbacao {
  const comparar = compararComReferencia(eventos, alocacoesBase);
  const finais = agruparPor(alocacoesFinais, ({ idEvento }) => idEvento);
  const comparacoes = eventos.map((evento) => comparar(evento, finais.get(evento.id) ?? []));
  const mudancas = comparacoes.flatMap((comparacao) => comparacao.mudancas);
  const preservadas = somar(comparacoes, (comparacao) => comparacao.preservadas);
  const quantas = (severidade: Severidade) => mudancas.filter((mudanca) => mudanca.severidade === severidade).length;
  const total = preservadas + mudancas.length;
  return {
    idCenarioBase,
    totaisPreservados: preservadas,
    totaisAlterados: mudancas.length,
    percentualPreservado: total > 0 ? arredondar((preservadas * 100) / total) : 0,
    contagemPorSeveridade: {
      novoDiaProfessor: quantas("novo_dia_professor"),
      mudancaDiaTurma: quantas("mudanca_dia_turma"),
      trocaHorarioMesmoDia: quantas("troca_horario_mesmo_dia"),
    },
    alteracoes: mudancas.map(({ severidade, origem, destino }, indice) => ({
      id: `alt_${String(indice + 1).padStart(6, "0")}`,
      idEvento: origem.idEvento,
      severidade,
      origem: posicaoDe(origem),
      destino: posicaoDe(destino),
    })),
  };
}
