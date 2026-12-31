import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { ChaveDiretrizGlobal } from "./regras";

export const ESCOLHAS: readonly { titulo: string; chaves: ChaveDiretrizGlobal[] }[] = [
  {
    titulo: "Evitar horários livres entre aulas e aulas isoladas dos professores",
    chaves: ["janelasProfessores", "proibirAulaIsoladaProfessor"],
  },
  { titulo: "Distribuir cada disciplina ao longo da semana", chaves: ["evitarMesmaDisciplinaDiasConsecutivos"] },
  {
    titulo: "Colocar as disciplinas que exigem mais concentração no início do turno",
    chaves: ["priorizarCargaCognitivaAltaInicio"],
  },
  { titulo: "Respeitar os horários preferidos pelos professores", chaves: ["respeitarPreferenciasProfessores"] },
];

export function preferenciasDaEscola({ restricoes: { globais } }: ProjetoGrade) {
  return ESCOLHAS.map(({ titulo, chaves }) => {
    const ativas = chaves.filter((c) => globais[c].ativa).length;
    const mista = ativas > 0 && ativas < chaves.length;
    const obrigatoria = chaves.some(
      (c) =>
        globais[c].rigor === "obrigatoria" ||
        (c === "janelasProfessores" && globais[c].limiteJanelasPorDia !== undefined),
    );
    const descricao = mista
      ? globais.janelasProfessores.ativa
        ? "Só horários livres"
        : "Só aulas isoladas"
      : ativas
        ? "Sim"
        : "Não";
    return { titulo, chaves, ativa: ativas === chaves.length, mista, obrigatoria, descricao };
  });
}

/** Os atalhos mudam apenas a ativação. Importância, limites e condições personalizadas são preservados. */
export function escolherPreferencias(projeto: ProjetoGrade, chaves: ChaveDiretrizGlobal[], ativa: boolean) {
  const { globais } = projeto.restricoes;
  for (const chave of chaves) {
    if (
      globais[chave].rigor === "obrigatoria" ||
      (chave === "janelasProfessores" && globais[chave].limiteJanelasPorDia !== undefined)
    )
      continue;
    globais[chave].ativa = ativa;
  }
}
