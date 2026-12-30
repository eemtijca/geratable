// Auditoria de um cenário do projeto: consulta segura para as telas e medida refeita depois de cada edição.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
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

/** Uma grade que cita o que saiu do projeto fica sem itens aqui e é medida de novo depois de `conferirProjeto`. */
function medir(projeto: ProjetoGrade, { id, resultado, perturbacao }: Cenario): void {
  if (!resultado || resultado.status === "inviavel") return;
  const { ativa, idCenarioBase } = perturbacao;
  const base = projeto.cenarios.find((cenario) => cenario.id === idCenarioBase)?.resultado;
  if (!ativa) delete resultado.diferencaPerturbacao;
  else if (base) {
    resultado.diferencaPerturbacao = calcularDiferencaPerturbacao({
      idCenarioBase: idCenarioBase!,
      eventos: projeto.matrizCurricular,
      alocacoesBase: base.alocacoes,
      alocacoesFinais: resultado.alocacoes,
    });
  }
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
