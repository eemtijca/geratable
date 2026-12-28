// Fachada segura de auditoria de um cenário para as consultas da interface.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import { auditarGrade, type RelatorioAuditoria } from "./auditor";

export interface ResumoAuditoria {
  valido: boolean;
  erros: string[];
  penalidadeObrigatoria: number;
  penalidadePreferencial: number;
  custoTotal: number;
  itens: RelatorioAuditoria["itens"];
}

export function auditGradeSeguro(projeto: ProjetoGrade, idCenario: string): ResumoAuditoria {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario?.resultado) {
    return {
      valido: false,
      erros: ["O cenário ainda não possui resultado de otimização."],
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      custoTotal: 0,
      itens: [],
    };
  }
  try {
    const requisicao = projetarRequisicaoOtimizacao(projeto, idCenario);
    const relatorio = auditarGrade(requisicao, cenario.resultado);
    return {
      valido: relatorio.valido,
      erros: relatorio.erros,
      penalidadeObrigatoria: relatorio.penalidadeObrigatoria,
      penalidadePreferencial: relatorio.penalidadePreferencial,
      custoTotal: relatorio.custoTotal,
      itens: relatorio.itens,
    };
  } catch (erro) {
    return {
      valido: false,
      erros: [erro instanceof Error ? erro.message : "Não foi possível auditar o cenário."],
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      custoTotal: 0,
      itens: [],
    };
  }
}
