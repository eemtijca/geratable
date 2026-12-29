// Diagnóstico da grade impossível (IIS) nas palavras da escola e correções de um clique.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Cenario } from "../contratos/cenarios";
import type { DiagnosticoInviabilidade } from "../contratos/resultado";
import type { RestricoesGlobais } from "../contratos/restricoes";
import { projetoGradeSchema } from "../contratos/indice";
import { nivelPorPeso, nomearRegra, nomeEvento } from "./regras";
import { contar, descreverHorario, normalizarTexto } from "./utilidades";

export const PESO_SUGERIDO_RELACHAMENTO = 100;

export type TipoAcaoCorretiva =
  | "relaxar_regra"
  | "desativar_regra"
  | "destravar_aulas"
  | "editar_disponibilidade";

export interface AcaoCorretivaDerivada {
  id: string;
  idAcaoSugerida: string;
  tipo: TipoAcaoCorretiva;
  rotulo: string;
  idRegra?: string;
  origemRegra?: "global" | "personalizada";
  entidadesConflitantes: string[];
  idsTravasAlvo?: string[];
  idProfessorAlvo?: string;
  disponivel: boolean;
  motivoIndisponivel?: string;
}

export interface NavegacaoCorretiva {
  rota: string;
  idProfessor?: string;
  idTurma?: string;
  foco?: "disponibilidade";
}

export type ResultadoAcaoCorretiva =
  | { ok: true; projeto?: ProjetoGrade; navegacao?: NavegacaoCorretiva; descricao: string; limparResultadoInviavel?: boolean }
  | { ok: false; motivo: string };

function chaveGlobal(id: string): id is keyof RestricoesGlobais {
  return [
    "janelasProfessores",
    "compactacaoDiasProfessores",
    "evitarMesmaDisciplinaDiasConsecutivos",
    "priorizarCargaCognitivaAltaInicio",
    "proibirAulaIsoladaProfessor",
    "respeitarPreferenciasProfessores",
  ].includes(id);
}

export function dadoDiagnosticoInviabilidade(
  projeto: ProjetoGrade,
  idCenario: string,
): DiagnosticoInviabilidade | null {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario?.resultado || cenario.resultado.status !== "inviavel") return null;
  return cenario.resultado.diagnosticoInviabilidade ?? null;
}

function professorDeEventos(projeto: ProjetoGrade, entidades: readonly string[]): string | undefined {
  for (const idEntidade of entidades) {
    const evento = projeto.matrizCurricular.find((e) => e.id === idEntidade);
    if (evento?.idProfessores[0]) return evento.idProfessores[0];
  }
  for (const idEntidade of entidades) {
    if (projeto.entidades.professores.some((p) => p.id === idEntidade)) return idEntidade;
  }
  return undefined;
}

export function derivarAcoesCorretivas(
  projeto: ProjetoGrade,
  idCenario: string,
): AcaoCorretivaDerivada[] {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  const diagnostico = dadoDiagnosticoInviabilidade(projeto, idCenario);
  if (!cenario || !diagnostico) return [];

  const conflitosPorRegra = new Map<string, string[]>();
  for (const conflito of diagnostico.regrasConflitantes) {
    conflitosPorRegra.set(conflito.idRegra, [...conflito.entidades]);
  }
  const resultado: AcaoCorretivaDerivada[] = [];
  const vistos = new Set<string>();

  for (const acao of diagnostico.acoesSugeridas) {
    const descricaoNormalizada = normalizarTexto(acao.descricao);
    const ehEstrutural =
      descricaoNormalizada.includes("reavaliar capacidade") ||
      descricaoNormalizada.includes("disponibilidade") ||
      descricaoNormalizada.includes("travas estruturais");
    if (ehEstrutural) {
      const entidades = [...new Set(acao.idsRegras.flatMap((id) => conflitosPorRegra.get(id) ?? []))];
      const idProfessor = professorDeEventos(projeto, entidades);
      const nome = idProfessor && nomeDoProfessor(projeto, idProfessor);
      const chaveEdit = `${acao.id}:disponibilidade`;
      if (!vistos.has(chaveEdit)) {
        vistos.add(chaveEdit);
        resultado.push({
          id: chaveEdit,
          idAcaoSugerida: acao.id,
          tipo: "editar_disponibilidade",
          rotulo: `Rever disponibilidade ${nome ? `de ${nome}` : "dos professores"}`,
          entidadesConflitantes: entidades,
          ...(idProfessor ? { idProfessorAlvo: idProfessor } : {}),
          disponivel: true,
        });
      }
      const travasAlvo = cenario.travas.filter(
        (trava) =>
          entidades.includes(trava.idEvento) ||
          projeto.matrizCurricular
            .find((e) => e.id === trava.idEvento)
            ?.idProfessores.some((p) => p === idProfessor),
      );
      if (cenario.travas.length > 0) {
        const alvo = travasAlvo.length > 0 ? travasAlvo : cenario.travas;
        const chaveTrava = `${acao.id}:destravar`;
        if (!vistos.has(chaveTrava)) {
          vistos.add(chaveTrava);
          resultado.push({
            id: chaveTrava,
            idAcaoSugerida: acao.id,
            tipo: "destravar_aulas",
            rotulo: `Destravar ${contar(alvo.length, "aula", "aulas")}`,
            entidadesConflitantes: entidades,
            idsTravasAlvo: alvo.map((t) => t.id),
            disponivel: true,
          });
        }
      }
      continue;
    }

    for (const idRegra of acao.idsRegras) {
      const entidades = conflitosPorRegra.get(idRegra) ?? [];
      const regraCustom = projeto.restricoes.regrasPersonalizadas.find((r) => r.id === idRegra);
      const ehGlobal = chaveGlobal(idRegra);
      if (!regraCustom && !ehGlobal) continue;
      const origem = regraCustom ? "personalizada" : "global";
      const ativa = regraCustom ? regraCustom.ativa : projeto.restricoes.globais[idRegra as keyof RestricoesGlobais].ativa;
      const rigor = regraCustom
        ? regraCustom.rigor
        : projeto.restricoes.globais[idRegra as keyof RestricoesGlobais].rigor;
      const chaveRelaxar = `${acao.id}:${idRegra}:relaxar`;
      if (!vistos.has(chaveRelaxar)) {
        vistos.add(chaveRelaxar);
        const disponivel = ativa && rigor === "obrigatoria";
        resultado.push({
          id: chaveRelaxar,
          idAcaoSugerida: acao.id,
          tipo: "relaxar_regra",
          rotulo: "Relaxar para preferencial",
          idRegra,
          origemRegra: origem,
          entidadesConflitantes: entidades,
          disponivel,
          ...(!disponivel
            ? { motivoIndisponivel: !ativa ? "A regra já está desativada." : "A regra já é preferencial." }
            : {}),
        });
      }
      const chaveDesativar = `${acao.id}:${idRegra}:desativar`;
      if (!vistos.has(chaveDesativar)) {
        vistos.add(chaveDesativar);
        resultado.push({
          id: chaveDesativar,
          idAcaoSugerida: acao.id,
          tipo: "desativar_regra",
          rotulo: "Desativar regra",
          idRegra,
          origemRegra: origem,
          entidadesConflitantes: entidades,
          disponivel: ativa,
          ...(!ativa ? { motivoIndisponivel: "A regra já está desativada." } : {}),
        });
      }
    }
  }

  return resultado;
}

function alterarRegra(
  projeto: ProjetoGrade,
  acao: AcaoCorretivaDerivada,
): ProjetoGrade {
  const copia = structuredClone(projeto);
  if (!acao.idRegra) throw new Error("Ação sem regra alvo.");
  if (acao.origemRegra === "personalizada") {
    const regra = copia.restricoes.regrasPersonalizadas.find((r) => r.id === acao.idRegra);
    if (!regra) throw new Error("Regra personalizada não encontrada.");
    if (acao.tipo === "relaxar_regra") {
      regra.rigor = "preferencial";
      regra.peso = PESO_SUGERIDO_RELACHAMENTO;
    } else if (acao.tipo === "desativar_regra") {
      regra.ativa = false;
    }
    return copia;
  }
  if (chaveGlobal(acao.idRegra)) {
    const diretriz = copia.restricoes.globais[acao.idRegra] as RestricoesGlobais[keyof RestricoesGlobais];
    if (acao.tipo === "relaxar_regra") {
      diretriz.rigor = "preferencial";
      diretriz.peso = PESO_SUGERIDO_RELACHAMENTO;
    } else if (acao.tipo === "desativar_regra") {
      diretriz.ativa = false;
    }
    return copia;
  }
  throw new Error("Regra global não encontrada.");
}

function limparResultadoInviavel(copia: ProjetoGrade, idCenario: string): boolean {
  const cenario = copia.cenarios.find((c) => c.id === idCenario);
  if (cenario?.resultado?.status === "inviavel") {
    delete cenario.resultado;
    return true;
  }
  return false;
}

export function aplicarAcaoCorretiva(
  projeto: ProjetoGrade,
  idCenario: string,
  acao: AcaoCorretivaDerivada,
): ResultadoAcaoCorretiva {
  if (!acao.disponivel) return { ok: false, motivo: acao.motivoIndisponivel ?? "Ação indisponível." };
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario) return { ok: false, motivo: "Cenário inexistente." };

  if (acao.tipo === "editar_disponibilidade") {
    return {
      ok: true,
      navegacao: {
        rota: "/projeto/cadastros/professores",
        ...(acao.idProfessorAlvo ? { idProfessor: acao.idProfessorAlvo } : {}),
        foco: "disponibilidade",
      },
      descricao: "Abrindo disponibilidade docente.",
    };
  }

  try {
    let copia = structuredClone(projeto);
    if (acao.tipo === "relaxar_regra" || acao.tipo === "desativar_regra") {
      copia = alterarRegra(copia, acao);
    } else if (acao.tipo === "destravar_aulas") {
      const ids = new Set(acao.idsTravasAlvo ?? []);
      const alvo = copia.cenarios.find((c) => c.id === idCenario) as Cenario;
      alvo.travas = alvo.travas.filter((t) => !ids.has(t.id));
    }
    const limpou = limparResultadoInviavel(copia, idCenario);
    const validado = projetoGradeSchema.safeParse(copia);
    if (!validado.success) {
      return {
        ok: false,
        motivo: validado.error.issues[0]?.message ?? "A ação gerou um projeto inválido.",
      };
    }
    return {
      ok: true,
      projeto: copia,
      descricao:
        acao.tipo === "relaxar_regra"
          ? `Regra relaxada para preferencial, ${nivelPorPeso(PESO_SUGERIDO_RELACHAMENTO).rotulo.toLowerCase()}.`
          : acao.tipo === "desativar_regra"
            ? "Regra desativada."
            : `${contar(acao.idsTravasAlvo?.length ?? 0, "aula destravada", "aulas destravadas")}.`,
      limparResultadoInviavel: limpou,
    };
  } catch (erro) {
    return { ok: false, motivo: erro instanceof Error ? erro.message : "Falha ao aplicar a correção." };
  }
}

export interface ImpedimentosDaGrade {
  regras: { idRegra: string; titulo: string }[];
  /** Limites do cadastro que entram no conflito sem ser regra: sala disputada, carga do professor, trava. */
  limites: string[];
  /** O motor comprovou que mexer em uma só das regras já basta. */
  umaBasta: boolean;
}

type Nomear = (projeto: ProjetoGrade, id: string) => string | undefined;

const nomeDoProfessor: Nomear = (projeto, id) => projeto.entidades.professores.find((p) => p.id === id)?.nome;
const nomeDoEvento: Nomear = (projeto, id) =>
  projeto.matrizCurricular.some((e) => e.id === id) ? nomeEvento(projeto, id) : undefined;

/** O motor cita os limites do cadastro no resumo por um nome interno: o prefixo e o id do que é limitado. */
const LIMITES: readonly (readonly [prefixo: string, nomear: Nomear, limite: string])[] = [
  ["capacidade_sala_", (projeto, id) => projeto.entidades.salas.find((s) => s.id === id)?.nome, "uma aula por vez"],
  ["capacidade_grupo_", (projeto, id) => projeto.entidades.gruposRecursos.find((g) => g.id === id)?.nome, "salas do grupo"],
  ["carga_semanal_", nomeDoProfessor, "carga semanal"],
  ["limite_diario_", nomeDoProfessor, "aulas por dia"],
  ["limite_dias_", nomeDoProfessor, "dias de trabalho"],
  ["limite_consecutivas_", nomeDoProfessor, "aulas seguidas"],
  ["deslocamento_", nomeDoProfessor, "deslocamento entre unidades"],
  ["geminacao_proibida_", nomeDoEvento, "aulas seguidas proibidas"],
  ["maximo_aulas_dia_evento_", nomeDoEvento, "aulas por dia"],
  [
    "trava_",
    (projeto, id) => {
      const trava = projeto.cenarios.flatMap((cenario) => cenario.travas).find((t) => t.id === id);
      return trava && `${nomeEvento(projeto, trava.idEvento)}, ${descreverHorario(projeto.calendario.turnos, trava)}`;
    },
    "aula travada",
  ],
];

function lerLimites(projeto: ProjetoGrade, resumo: string): string[] {
  const citados = /Restrições estruturais envolvidas: (.+?)\.(?= |$)/.exec(resumo)?.[1]?.split(", ") ?? [];
  const limites = citados.flatMap((citado) => {
    for (const [prefixo, nomear, limite] of LIMITES) {
      const nome = citado.startsWith(prefixo) && nomear(projeto, citado.slice(prefixo.length));
      if (nome) return [`${nome}: ${limite}`];
    }
    return [];
  });
  return [...new Set(limites)];
}

/** Sem regra no conflito, o motor preenche a lista com uma qualquer, "como referência": ela não é a causa. */
const APENAS_REFERENCIA = /registrada como referência|^Restrições estruturais de recursos/;

export function lerImpedimentos(projeto: ProjetoGrade, idCenario: string): ImpedimentosDaGrade {
  const diagnostico = dadoDiagnosticoInviabilidade(projeto, idCenario);
  if (!diagnostico) return { regras: [], limites: [], umaBasta: false };
  return {
    regras: diagnostico.regrasConflitantes
      .filter((conflito) => !APENAS_REFERENCIA.test(conflito.descricao))
      .map((conflito) => ({ idRegra: conflito.idRegra, titulo: nomearRegra(projeto, conflito) ?? conflito.idRegra })),
    limites: lerLimites(projeto, diagnostico.resumo),
    umaBasta: diagnostico.minimalidadeVerificada,
  };
}
