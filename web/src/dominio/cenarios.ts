// Operações puras de cenários A/B, configuração de opções e comparação enriquecida.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Cenario, ConfiguracaoPerturbacao, OpcoesOtimizador } from "../contratos/cenarios";
import type { Alocacao, DiferencaPerturbacao, ResultadoOtimizacao } from "../contratos/resultado";
import { projetoGradeSchema } from "../contratos/indice";
import { projetarRequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import { auditarGrade } from "./auditor";
import { calcularDiferencaPerturbacao } from "./perturbacao";
import { dataHoraIsoLocal, gerarId, nomeDiaSemana } from "./utilidades";

export const ROTULOS_SITUACAO: Readonly<Record<Cenario["situacao"], string>> = {
  rascunho: "Rascunho",
  em_revisao: "Em revisão",
  publicado: "Publicado",
  arquivado: "Arquivado",
};

export interface OpcoesDuplicacaoCenario {
  manterAlocacoes: boolean;
  manterTravas: boolean;
}

export function criarCenario(
  projetoEntrada: ProjetoGrade,
  nome: string,
): { ok: true; projeto: ProjetoGrade; id: string } | { ok: false; motivo: string } {
  const nomeLimpo = nome.trim();
  if (!nomeLimpo) return { ok: false, motivo: "Informe um nome para o cenário." };
  if (projetoEntrada.cenarios.length >= 50) return { ok: false, motivo: "O limite de 50 cenários foi atingido." };
  const projeto = structuredClone(projetoEntrada);
  const existentes = projeto.cenarios.map((c) => c.id);
  const id = gerarId(`cenario_${nomeLimpo}`, existentes);
  const agora = dataHoraIsoLocal();
  projeto.cenarios.push({
    id,
    nome: nomeLimpo.slice(0, 160),
    situacao: "rascunho",
    criadoEm: agora,
    opcoesOtimizador: {
      limiteTempoSegundos: 120,
      limiteFolgaRelativa: 0.01,
      modo: "do_zero",
    },
    travas: [],
    perturbacao: {
      ativa: false,
      pesos: {
        novoDiaProfessor: 1000,
        mudancaDiaTurma: 100,
        trocaHorarioMesmoDia: 10,
      },
    },
  });
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return { ok: false, motivo: validado.error.issues[0]?.message ?? "Cenário inválido." };
  }
  return { ok: true, projeto, id };
}

export function duplicarCenario(
  projetoEntrada: ProjetoGrade,
  idOrigem: string,
  opcoes: OpcoesDuplicacaoCenario,
): { ok: true; projeto: ProjetoGrade; id: string } | { ok: false; motivo: string } {
  const origem = projetoEntrada.cenarios.find((c) => c.id === idOrigem);
  if (!origem) return { ok: false, motivo: "Cenário de origem inexistente." };
  if (projetoEntrada.cenarios.length >= 50) return { ok: false, motivo: "O limite de 50 cenários foi atingido." };
  const projeto = structuredClone(projetoEntrada);
  const existentes = projeto.cenarios.map((c) => c.id);
  const id = gerarId(`${idOrigem}_copia`, existentes);
  const copia: Cenario = structuredClone(origem);
  copia.id = id;
  copia.nome = `${origem.nome} (cópia)`.slice(0, 160);
  copia.situacao = "rascunho";
  copia.criadoEm = dataHoraIsoLocal();
  if (!opcoes.manterTravas) copia.travas = [];
  if (!opcoes.manterAlocacoes) delete copia.resultado;
  projeto.cenarios.push(copia);
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return { ok: false, motivo: validado.error.issues.map((i) => i.message).slice(0, 2).join(" ") };
  }
  return { ok: true, projeto, id };
}

export function excluirCenario(
  projetoEntrada: ProjetoGrade,
  idCenario: string,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivo: string } {
  if (projetoEntrada.cenarios.length <= 1) {
    return { ok: false, motivo: "O projeto precisa manter ao menos um cenário." };
  }
  const projeto = structuredClone(projetoEntrada);
  projeto.cenarios = projeto.cenarios.filter((c) => c.id !== idCenario);
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivo:
        "Este cenário é base de perturbação ou possui vínculos. Ajuste os cenários dependentes antes de excluir. " +
        (validado.error.issues[0]?.message ?? ""),
    };
  }
  return { ok: true, projeto };
}

export interface AlteracoesCenario {
  nome?: string;
  situacao?: Cenario["situacao"];
  opcoesOtimizador?: OpcoesOtimizador;
  perturbacao?: ConfiguracaoPerturbacao;
}

export function atualizarCenario(
  projetoEntrada: ProjetoGrade,
  idCenario: string,
  alteracoes: AlteracoesCenario,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivos: string[] } {
  const projeto = structuredClone(projetoEntrada);
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario) return { ok: false, motivos: ["Cenário inexistente."] };
  if (alteracoes.nome !== undefined) cenario.nome = alteracoes.nome.trim().slice(0, 160);
  if (alteracoes.situacao !== undefined) cenario.situacao = alteracoes.situacao;
  if (alteracoes.opcoesOtimizador !== undefined) {
    cenario.opcoesOtimizador = { ...alteracoes.opcoesOtimizador };
    if (alteracoes.opcoesOtimizador.modo === "perturbacao_minima" && !cenario.perturbacao.ativa) {
      const base =
        projeto.cenarios.find((c) => c.id !== cenario.id && c.resultado && c.situacao === "publicado") ??
        projeto.cenarios.find((c) => c.id !== cenario.id && c.resultado);
      if (base) {
        cenario.perturbacao = {
          ...cenario.perturbacao,
          ativa: true,
          idCenarioBase: base.id,
        };
      }
    } else if (alteracoes.opcoesOtimizador.modo !== "perturbacao_minima" && cenario.perturbacao.ativa) {
      cenario.perturbacao = { ativa: false, pesos: cenario.perturbacao.pesos };
    }
  }
  if (alteracoes.perturbacao !== undefined) {
    cenario.perturbacao = {
      ...alteracoes.perturbacao,
      pesos: { ...alteracoes.perturbacao.pesos },
    };
    if (cenario.perturbacao.ativa && cenario.opcoesOtimizador.modo !== "perturbacao_minima") {
      cenario.opcoesOtimizador = { ...cenario.opcoesOtimizador, modo: "perturbacao_minima" };
    } else if (!cenario.perturbacao.ativa && cenario.opcoesOtimizador.modo === "perturbacao_minima") {
      cenario.opcoesOtimizador = { ...cenario.opcoesOtimizador, modo: "do_zero" };
    }
  }
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivos: validado.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, projeto };
}

export function aplicarResultadoAoCenario(
  projetoEntrada: ProjetoGrade,
  idCenario: string,
  resultado: ResultadoOtimizacao,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivo: string } {
  const projeto = structuredClone(projetoEntrada);
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario) return { ok: false, motivo: "O cenário da otimização não existe mais neste projeto." };
  cenario.resultado = structuredClone(resultado);
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivo: validado.error.issues[0]?.message ?? "O resultado recebido não se encaixa no cenário atual.",
    };
  }
  return { ok: true, projeto };
}

export interface LinhaComparacaoCenario {
  id: string;
  nome: string;
  situacao: Cenario["situacao"];
  idCenarioBase?: string;
  possuiResultado: boolean;
  statusResultado: string | null;
  violacoesObrigatorias: number | null;
  violacoesPreferenciais: number | null;
  penalidadeObrigatoria: number | null;
  penalidadePreferencial: number | null;
  totalJanelas: number | null;
  diasTrabalhoDocente: number | null;
  aulasAlocadas: number | null;
  aulasNaoAlocadas: number | null;
  totalTravas: number;
  custoTotal: number | null;
  percentualPreservado: number | null;
  erro?: string;
}

function contarDiasTrabalhoDocente(
  projeto: ProjetoGrade,
  alocacoes: readonly Alocacao[],
): number {
  const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  const diasPorProfessor = new Map<string, Set<number>>();
  for (const aloc of alocacoes) {
    const evento = eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const idProf of evento.idProfessores) {
      let dias = diasPorProfessor.get(idProf);
      if (!dias) {
        dias = new Set<number>();
        diasPorProfessor.set(idProf, dias);
      }
      dias.add(aloc.dia);
    }
  }
  let total = 0;
  for (const dias of diasPorProfessor.values()) total += dias.size;
  return total;
}

export function compararCenarios(projeto: ProjetoGrade): LinhaComparacaoCenario[] {
  const totalPrevisto = projeto.matrizCurricular.reduce((soma, e) => soma + e.aulasSemanais, 0);
  return projeto.cenarios.map((cenario) => {
    const base: LinhaComparacaoCenario = {
      id: cenario.id,
      nome: cenario.nome,
      situacao: cenario.situacao,
      ...(cenario.perturbacao.idCenarioBase ? { idCenarioBase: cenario.perturbacao.idCenarioBase } : {}),
      possuiResultado: Boolean(cenario.resultado),
      statusResultado: cenario.resultado?.status ?? null,
      violacoesObrigatorias: null,
      violacoesPreferenciais: null,
      penalidadeObrigatoria: null,
      penalidadePreferencial: null,
      totalJanelas: null,
      diasTrabalhoDocente: null,
      aulasAlocadas: cenario.resultado ? cenario.resultado.alocacoes.length : null,
      aulasNaoAlocadas: cenario.resultado
        ? Math.max(0, totalPrevisto - cenario.resultado.alocacoes.length)
        : null,
      totalTravas: cenario.travas.length,
      custoTotal: null,
      percentualPreservado: cenario.resultado?.diferencaPerturbacao?.percentualPreservado ?? null,
    };
    if (!cenario.resultado) return base;
    try {
      const requisicao = projetarRequisicaoOtimizacao(projeto, cenario.id);
      const relatorio = auditarGrade(requisicao, cenario.resultado);
      const obrigatorias = relatorio.itens
        .filter((item) => item.rigor === "obrigatoria")
        .reduce((soma, item) => soma + item.violacoes, 0);
      const preferenciais = relatorio.itens
        .filter((item) => item.rigor === "preferencial")
        .reduce((soma, item) => soma + item.violacoes, 0);
      let percentual = base.percentualPreservado;
      if (cenario.perturbacao.ativa && cenario.perturbacao.idCenarioBase) {
        const baseCen = projeto.cenarios.find((c) => c.id === cenario.perturbacao.idCenarioBase);
        if (baseCen?.resultado) {
          percentual = calcularDiferencaPerturbacao({
            idCenarioBase: baseCen.id,
            pesos: cenario.perturbacao.pesos,
            eventos: projeto.matrizCurricular,
            alocacoesBase: baseCen.resultado.alocacoes,
            alocacoesFinais: cenario.resultado.alocacoes,
          }).diferenca.percentualPreservado;
        }
      }
      return {
        ...base,
        statusResultado: cenario.resultado.status,
        violacoesObrigatorias: obrigatorias,
        violacoesPreferenciais: preferenciais,
        penalidadeObrigatoria: relatorio.penalidadeObrigatoria,
        penalidadePreferencial: relatorio.penalidadePreferencial,
        totalJanelas: relatorio.contagens.janelasTotais ?? 0,
        diasTrabalhoDocente: contarDiasTrabalhoDocente(projeto, cenario.resultado.alocacoes),
        custoTotal: relatorio.custoTotal,
        percentualPreservado: percentual,
      };
    } catch (erro) {
      return {
        ...base,
        erro: erro instanceof Error ? erro.message : "Falha ao auditar o cenário.",
      };
    }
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
