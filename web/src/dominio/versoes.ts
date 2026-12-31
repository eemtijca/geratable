import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Alocacao } from "../contratos/resultado";
import { apresentarResultado } from "./apresentacaoOtimizacao";
import { agruparPor, contar, enumerar } from "./utilidades";

/** O contrato tem um calendário e um cadastro para todos os cenários. Guarde para consulta
 * as referências de uma grade em uso que perderia o contexto ao mudar esses dados. O histórico
 * é imutável e local, pertence ao cenário e nunca é entrada para edição ou geração. */
export interface HorariosPreservados {
  cenario: Cenario;
  calendario: ProjetoGrade["calendario"];
  entidades: ProjetoGrade["entidades"];
  matrizCurricular: ProjetoGrade["matrizCurricular"];
  restricoes: ProjetoGrade["restricoes"];
}

export function podeUsar(leitura: ReturnType<typeof apresentarResultado>, parcialAceito?: string) {
  return (
    leitura.situacao === "completa" ||
    (leitura.situacao === "incompleta" && !leitura.condicoes.length && parcialAceito === leitura.chave)
  );
}

/** Nomes corrigidos, cores e siglas não alteram a distribuição das aulas. */
function estrutura(projeto: ProjetoGrade) {
  const { calendario, entidades, matrizCurricular, restricoes } = projeto;
  return JSON.stringify({ calendario, entidades, matrizCurricular, restricoes }, (chave, valor) =>
    ["nome", "corHex", "sigla"].includes(chave) ? undefined : valor,
  );
}

export function preservarHorarios(
  antes: ProjetoGrade,
  depois: ProjetoGrade,
  historico: HorariosPreservados[],
  emUso: string | null,
  parcialAceito?: string,
) {
  const mantidos = historico.filter((h) => depois.cenarios.some((c) => c.id === h.cenario.id));
  const cenario = antes.cenarios.find((c) => c.id === emUso);
  if (
    !cenario?.resultado?.alocacoes.length ||
    !depois.cenarios.some((c) => c.id === emUso) ||
    mantidos.some((h) => h.cenario.id === emUso)
  )
    return mantidos;
  const { calendario, entidades, matrizCurricular, restricoes } = antes;
  if (
    calendario === depois.calendario &&
    entidades === depois.entidades &&
    matrizCurricular === depois.matrizCurricular &&
    restricoes === depois.restricoes
  )
    return mantidos;
  if (estrutura(antes) === estrutura(depois) || !podeUsar(apresentarResultado(antes, cenario), parcialAceito))
    return mantidos;
  return [...mantidos, { cenario, calendario, entidades, matrizCurricular, restricoes }];
}

/** Leitura de uma versão existente com os vínculos válidos na época da geração. */
export function dadosParaConsulta(projeto: ProjetoGrade, versao?: HorariosPreservados): ProjetoGrade {
  if (!versao) return projeto;
  const { calendario, entidades, matrizCurricular, restricoes, cenario } = versao;
  const nomes = new Map(projeto.entidades.professores.map((p) => [p.id, p.nome]));
  return {
    ...projeto,
    calendario,
    matrizCurricular,
    restricoes,
    entidades: {
      ...entidades,
      professores: entidades.professores.map((p) => ({ ...p, nome: nomes.get(p.id) ?? p.nome })),
    },
    cenarios: projeto.cenarios.map((c) => (c.id === cenario.id ? cenario : c)),
  };
}

/** A mesma aula pode ter outro identificador na nova geração. Comparamos horários por evento, não IDs de alocação. */
export function compararHorarios(atual: Cenario, proposta: Cenario) {
  const porAula = (c: Cenario) => agruparPor(c.resultado?.alocacoes ?? [], (a) => a.idEvento);
  const horario = (a: Alocacao) => JSON.stringify([a.dia, a.idTurno, a.indiceTempo]);
  const antes = porAula(atual);
  const depois = porAula(proposta);
  let iguais = 0,
    mudaram = 0,
    novas = 0,
    retiradas = 0;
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
  const resumo =
    enumerar([
      contar(mudaram, "aula mudou de horário", "aulas mudaram de horário"),
      contar(iguais, "continuou igual", "continuaram iguais"),
      ...(novas ? [contar(novas, "aula entrou", "aulas entraram")] : []),
      ...(retiradas ? [contar(retiradas, "aula saiu", "aulas saíram")] : []),
    ]) + ".";
  return { iguais, mudaram, novas, retiradas, resumo };
}
