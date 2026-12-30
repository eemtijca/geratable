// Operações puras de cenários A/B: criação, opções, comparação e alterações em relação à referência.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import type { DiferencaPerturbacao, ItemAuditoria } from "../contratos/resultado";
import { auditarGrade } from "./auditor";
import { guardarNaLista } from "./cadastros";
import { sincronizarResultado } from "./grade";
import { calcularDiferencaPerturbacao } from "./perturbacao";
import { dataHoraIsoLocal, gerarId, nomeDiaSemana } from "./utilidades";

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

/** Guarda o cenário e refaz a medida da grade dele em relação à referência que passou a valer. */
export function guardarCenario(projeto: ProjetoGrade, cenario: Cenario): ProjetoGrade {
  const guardado = structuredClone(cenario);
  const novo = { ...projeto, cenarios: [...projeto.cenarios] };
  guardarNaLista(novo.cenarios, guardado);
  if (guardado.resultado && guardado.resultado.status !== "inviavel") sincronizarResultado(novo, guardado);
  return novo;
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
  const aulasPrevistas = eventos.reduce((soma, evento) => soma + evento.aulasSemanais, 0);
  const professores = new Map(eventos.map((evento) => [evento.id, evento.idProfessores]));
  return projeto.cenarios.flatMap(({ id, nome, perturbacao, resultado }) => {
    if (!resultado?.alocacoes.length) return [];
    const { alocacoes } = resultado;
    const requisicao = projetarRequisicaoOtimizacao(projeto, id);
    const { itens, contagens, custoTotal } = auditarGrade(requisicao, resultado);
    const violacoes = (rigor: ItemAuditoria["rigor"]) =>
      itens.reduce((soma, item) => soma + (item.rigor === rigor ? item.violacoes : 0), 0);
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
        percentualPreservado: requisicao.alocacoesBase
          ? calcularDiferencaPerturbacao({
              idCenarioBase: perturbacao.idCenarioBase!,
              pesos: perturbacao.pesos,
              eventos,
              alocacoesBase: requisicao.alocacoesBase,
              alocacoesFinais: alocacoes,
            }).diferenca.percentualPreservado
          : null,
        custoTotal,
      },
    ];
  });
}

interface PosicaoDaAula {
  dia: number;
  idTurno: string;
  indiceTempo: number;
  idSala?: string;
}

export interface AlteracaoPerturbacaoEnriquecida {
  id: string;
  idEvento: string;
  idDisciplina: string;
  nomeDisciplina: string;
  siglaDisciplina: string;
  corDisciplina: string;
  idTurmas: string[];
  idProfessores: string[];
  nomesTurmas: string[];
  nomesProfessores: string[];
  severidade: "novo_dia_professor" | "mudanca_dia_turma" | "troca_horario_mesmo_dia";
  origem: PosicaoDaAula;
  destino: PosicaoDaAula;
  origemResumo: string;
  destinoResumo: string;
}

export interface DiferencaEnriquecida {
  diferenca: DiferencaPerturbacao | null;
  alteracoes: AlteracaoPerturbacaoEnriquecida[];
}

/** O turno e a sala só entram quando mudaram: a turma da aula já diz os de sempre. */
function resumirPosicao(projeto: ProjetoGrade, posicao: PosicaoDaAula, outra: PosicaoDaAula): string {
  const turno = projeto.calendario.turnos.find((t) => t.id === posicao.idTurno);
  const sala = projeto.entidades.salas.find((s) => s.id === posicao.idSala);
  return [
    nomeDiaSemana(posicao.dia),
    turno?.tempos.find((t) => t.indice === posicao.indiceTempo)?.rotulo ?? `${posicao.indiceTempo + 1}º tempo`,
    posicao.idTurno !== outra.idTurno && turno?.nome,
    posicao.idSala !== outra.idSala && (sala?.nome ?? posicao.idSala),
  ]
    .filter(Boolean)
    .join(", ");
}

export function enriquecerDiferencaPerturbacao(
  projeto: ProjetoGrade,
  idCenario: string,
): DiferencaEnriquecida {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario?.resultado?.diferencaPerturbacao) return { diferenca: null, alteracoes: [] };
  const diferenca = cenario.resultado.diferencaPerturbacao;
  const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  const disciplinas = new Map(projeto.entidades.disciplinas.map((d) => [d.id, d]));
  const turmas = new Map(projeto.entidades.turmas.map((t) => [t.id, t]));
  const professores = new Map(projeto.entidades.professores.map((p) => [p.id, p]));
  const alteracoes = diferenca.alteracoes.map((alt) => {
    const evento = eventos.get(alt.idEvento);
    const disciplina = evento ? disciplinas.get(evento.idDisciplina) : undefined;
    return {
      id: alt.id,
      idEvento: alt.idEvento,
      idDisciplina: evento?.idDisciplina ?? "",
      nomeDisciplina: disciplina?.nome ?? evento?.idDisciplina ?? alt.idEvento,
      siglaDisciplina: disciplina?.sigla ?? "?",
      corDisciplina: disciplina?.corHex ?? "#EEF0ED",
      idTurmas: evento?.idTurmas ?? [],
      idProfessores: evento?.idProfessores ?? [],
      nomesTurmas: (evento?.idTurmas ?? []).map((id) => turmas.get(id)?.nome ?? id),
      nomesProfessores: (evento?.idProfessores ?? []).map((id) => professores.get(id)?.nome ?? id),
      severidade: alt.severidade,
      origem: alt.origem,
      destino: alt.destino,
      origemResumo: resumirPosicao(projeto, alt.origem, alt.destino),
      destinoResumo: resumirPosicao(projeto, alt.destino, alt.origem),
    };
  });
  return { diferenca, alteracoes };
}
