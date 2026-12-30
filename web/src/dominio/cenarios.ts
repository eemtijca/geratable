// Operações puras de cenários: criação, referência, gravação e comparação.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import type { ItemAuditoria } from "../contratos/resultado";
import { auditarGrade } from "./auditor";
import { guardarNaLista } from "./cadastros";
import { sincronizarResultado } from "./gradeAuditoria";
import { dataHoraIsoLocal, gerarId, somar } from "./utilidades";

export const ROTULOS_SITUACAO: Readonly<Record<Cenario["situacao"], string>> = {
  rascunho: "Rascunho",
  em_revisao: "Em revisão",
  publicado: "Publicado",
  arquivado: "Arquivado",
};

const PADRAO: Pick<Cenario, "opcoesOtimizador" | "travas" | "perturbacao"> = {
  opcoesOtimizador: { limiteTempoSegundos: 120, limiteFolgaRelativa: 0.01, modo: "do_zero" },
  travas: [],
  perturbacao: {
    ativa: false,
    pesos: { novoDiaProfessor: 1000, mudancaDiaTurma: 100, trocaHorarioMesmoDia: 10 },
  },
};

/** Cenário em rascunho, com as opções padrão ou com a grade, as travas e as opções de `origem`. */
export function novoCenario(existentes: readonly Cenario[], nome: string, origem?: Cenario): Cenario {
  return {
    ...structuredClone(origem ?? PADRAO),
    id: gerarId(nome, existentes.map((cenario) => cenario.id)),
    nome,
    situacao: "rascunho",
    criadoEm: dataHoraIsoLocal(),
  };
}

/** Com referência, otimizar muda o mínimo em relação à grade dela; sem, gera do zero. */
export function definirReferencia(cenario: Cenario, idCenarioBase: string): Cenario {
  const { pesos } = cenario.perturbacao;
  return {
    ...cenario,
    opcoesOtimizador: { ...cenario.opcoesOtimizador, modo: idCenarioBase ? "perturbacao_minima" : "do_zero" },
    perturbacao: idCenarioBase ? { ativa: true, idCenarioBase, pesos } : { ativa: false, pesos },
  };
}

/** Guarda o cenário e refaz a medida da grade dele e das que o têm como referência. */
export function guardarCenario(projeto: ProjetoGrade, cenario: Cenario): ProjetoGrade {
  const novo = structuredClone(projeto);
  guardarNaLista(novo.cenarios, structuredClone(cenario));
  sincronizarResultado(novo, cenario.id);
  return novo;
}

/** Guarda o que se edita de um cenário com a grade que `idDaGrade` tem agora: a otimização pode acabar com o editor aberto. */
export function guardarEdicao(
  projeto: ProjetoGrade,
  edicao: Omit<Cenario, "resultado" | "travas">,
  idDaGrade: string,
): ProjetoGrade {
  const { resultado, travas = [] } = projeto.cenarios.find(({ id }) => id === idDaGrade) ?? {};
  return guardarCenario(projeto, { ...edicao, resultado, travas });
}

export interface ComparacaoCenario {
  id: string;
  nome: string;
  violacoesObrigatorias: number;
  violacoesPreferenciais: number;
  aulasNaoAlocadas: number;
  totalJanelas: number;
  diasTrabalhoDocente: number;
  /** Só existe no cenário que muda o mínimo em relação a outro. */
  percentualPreservado: number | null;
  custoTotal: number;
}

/** O que o auditor mede hoje em cada cenário com grade. */
export function compararCenarios(projeto: ProjetoGrade): ComparacaoCenario[] {
  const { matrizCurricular: eventos } = projeto;
  const aulasPrevistas = somar(eventos, ({ aulasSemanais }) => aulasSemanais);
  const professores = new Map(eventos.map((evento) => [evento.id, evento.idProfessores]));
  return projeto.cenarios.flatMap(({ id, nome, resultado }) => {
    if (!resultado?.alocacoes.length) return [];
    const { alocacoes } = resultado;
    const { itens, contagens, custoTotal } = auditarGrade(projetarRequisicaoOtimizacao(projeto, id), resultado);
    const violacoes = (rigor: ItemAuditoria["rigor"]) =>
      somar(itens, (item) => (item.rigor === rigor ? item.violacoes : 0));
    const diasDeTrabalho = new Set(
      alocacoes.flatMap(({ idEvento, dia }) => (professores.get(idEvento) ?? []).map((docente) => `${dia}:${docente}`)),
    );
    return [
      {
        id,
        nome,
        violacoesObrigatorias: violacoes("obrigatoria"),
        violacoesPreferenciais: violacoes("preferencial"),
        aulasNaoAlocadas: Math.max(0, aulasPrevistas - alocacoes.length),
        totalJanelas: contagens.janelasTotais ?? 0,
        diasTrabalhoDocente: diasDeTrabalho.size,
        percentualPreservado: resultado.diferencaPerturbacao?.percentualPreservado ?? null,
        custoTotal,
      },
    ];
  });
}
