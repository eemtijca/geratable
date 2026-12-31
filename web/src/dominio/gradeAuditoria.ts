// Auditoria de um cenário do projeto: consulta segura para as telas e medida refeita depois de cada edição.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import type { DiferencaPerturbacao } from "../contratos/resultado";
import { auditarGrade, type RelatorioAuditoria } from "./auditor";
import { calcularDiferencaPerturbacao } from "./perturbacao";

export type ResumoAuditoria = Pick<
  RelatorioAuditoria,
  "valido" | "erros" | "penalidadeObrigatoria" | "penalidadePreferencial" | "custoTotal" | "itens"
>;

function semAuditoria(erro: string): ResumoAuditoria {
  return {
    valido: false,
    erros: [erro],
    penalidadeObrigatoria: 0,
    penalidadePreferencial: 0,
    custoTotal: 0,
    itens: [],
  };
}

export function auditGradeSeguro(projeto: ProjetoGrade, idCenario: string): ResumoAuditoria {
  const resultado = projeto.cenarios.find(({ id }) => id === idCenario)?.resultado;
  if (!resultado) return semAuditoria("O cenário ainda não possui resultado de otimização.");
  try {
    return auditarGrade(projetarRequisicaoOtimizacao(projeto, idCenario), resultado);
  } catch (erro) {
    return semAuditoria(erro instanceof Error ? erro.message : "Não foi possível auditar o cenário.");
  }
}

/** A comparação da grade com a de referência, como fica se for refeita agora. */
export function compararComBase(
  { cenarios, matrizCurricular }: ProjetoGrade,
  { resultado, perturbacao: { idCenarioBase } }: Cenario,
): DiferencaPerturbacao | undefined {
  const base = cenarios.find(({ id }) => id === idCenarioBase)?.resultado;
  if (!idCenarioBase || !base || !resultado) return undefined;
  return calcularDiferencaPerturbacao({
    idCenarioBase,
    eventos: matrizCurricular,
    alocacoesBase: base.alocacoes,
    alocacoesFinais: resultado.alocacoes,
  });
}

/** Uma grade que cita o que saiu do projeto fica sem itens aqui e é medida de novo depois de `conferirProjeto`. */
function medir(projeto: ProjetoGrade, cenario: Cenario): void {
  const { id, resultado, perturbacao } = cenario;
  if (!resultado || resultado.status === "inviavel") return;
  const comparacao = compararComBase(projeto, cenario);
  if (!perturbacao.ativa) delete resultado.diferencaPerturbacao;
  else if (comparacao) resultado.diferencaPerturbacao = comparacao;
  const { itens, penalidadeObrigatoria, penalidadePreferencial, custoTotal } = auditGradeSeguro(projeto, id);
  resultado.auditoria = itens;
  resultado.metricas = { ...resultado.metricas, penalidadeObrigatoria, penalidadePreferencial, custoTotal };
}

/**
 * Refaz a comparação com a referência, a auditoria e as métricas do cenário e de cada um que o tem como
 * referência. O projeto recebido é alterado.
 */
export function sincronizarResultado(projeto: ProjetoGrade, idCenario: string): void {
  for (const cenario of projeto.cenarios) {
    const { ativa, idCenarioBase } = cenario.perturbacao;
    if (cenario.id === idCenario || (ativa && idCenarioBase === idCenario)) medir(projeto, cenario);
  }
}
