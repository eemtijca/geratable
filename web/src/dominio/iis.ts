// Derivação e aplicação das ações corretivas de um clique do Conflict Debugger (IIS).
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Cenario } from "../contratos/cenarios";
import type { DiagnosticoInviabilidade } from "../contratos/resultado";
import type { RegraPersonalizada, RestricoesGlobais } from "../contratos/restricoes";
import { projetoGradeSchema } from "../contratos/indice";
import { normalizarTexto } from "./utilidades";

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
  descricao: string;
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
      const chaveEdit = `${acao.id}:disponibilidade`;
      if (!vistos.has(chaveEdit)) {
        vistos.add(chaveEdit);
        resultado.push({
          id: chaveEdit,
          idAcaoSugerida: acao.id,
          tipo: "editar_disponibilidade",
          rotulo: idProfessor ? "Abrir disponibilidade do docente" : "Abrir cadastro de professores",
          descricao: idProfessor
            ? "Ir para a matriz de disponibilidade do professor relacionado ao conflito."
            : "Revisar a disponibilidade dos docentes envolvidos no núcleo.",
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
            rotulo: `Destravar ${alvo.length} aula(s)`,
            descricao: "Remove as travas relacionadas ao conflito para permitir uma nova grade.",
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
      const rotuloRegra = regraCustom?.rotulo ?? idRegra;
      const chaveRelaxar = `${acao.id}:${idRegra}:relaxar`;
      if (!vistos.has(chaveRelaxar)) {
        vistos.add(chaveRelaxar);
        const disponivel = ativa && rigor === "obrigatoria";
        resultado.push({
          id: chaveRelaxar,
          idAcaoSugerida: acao.id,
          tipo: "relaxar_regra",
          rotulo: "Relaxar para preferencial",
          descricao: `“${rotuloRegra}” passa a ser preferencial com peso ${PESO_SUGERIDO_RELACHAMENTO}.`,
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
          descricao: `Desativa temporariamente “${rotuloRegra}” neste cenário.`,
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
          ? "Regra relaxada para preferencial. O cenário está pronto para uma nova otimização."
          : acao.tipo === "desativar_regra"
            ? "Regra desativada temporariamente. O cenário está pronto para uma nova otimização."
            : "Travas relacionadas ao conflito removidas. O cenário está pronto para uma nova otimização.",
      limparResultadoInviavel: limpou,
    };
  } catch (erro) {
    return { ok: false, motivo: erro instanceof Error ? erro.message : "Falha ao aplicar a correção." };
  }
}

export function descricaoRegraCorretiva(regra: RegraPersonalizada): string {
  return `${regra.rotulo} (${regra.rigor === "obrigatoria" ? "obrigatória" : "preferencial"})`;
}

export interface ResumoRegraConflitante {
  idRegra: string;
  origem: "global" | "personalizada";
  descricao: string;
  entidades: string[];
  rotulo: string;
}

export function resolverRegrasConflitantes(
  projeto: ProjetoGrade,
  diagnostico: DiagnosticoInviabilidade,
): ResumoRegraConflitante[] {
  return diagnostico.regrasConflitantes.map((conflito) => {
    const regra = projeto.restricoes.regrasPersonalizadas.find((r) => r.id === conflito.idRegra);
    return {
      idRegra: conflito.idRegra,
      origem: conflito.origem === "global" ? "global" : "personalizada",
      descricao: conflito.descricao,
      entidades: conflito.entidades,
      rotulo: regra?.rotulo ?? conflito.idRegra,
    };
  });
}

// Mantém a compatibilidade de enumeração de regras personalizadas sem expor tipos do contrato.
export type { RegraPersonalizada };
