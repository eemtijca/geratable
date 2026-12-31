// Textos, medidas e dados que as visões e os painéis da grade têm em comum.
import type { Cenario } from "../../contratos/cenarios";
import type { Sala } from "../../contratos/entidades";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { AulaNaGrade, MarcaHorario, VisaoEntidade } from "../../dominio/gradeAnalise";
import { chaveSlot, type Bloco } from "../../dominio/gradeBlocos";
import type { SlotGrade } from "../../dominio/tipos";
import { nomeDiaSemana } from "../../dominio/utilidades";
import type { VisaoGrade } from "../../estado/interface-grade";

/** O que a semana e o dia recebem para mostrar a grade de uma turma, de um professor ou de uma sala. */
export interface PropsVisao {
  projeto: ProjetoGrade;
  /** A grade inteira do cenário. */
  grade: readonly AulaNaGrade[];
  visao: VisaoEntidade;
  id: string;
  aoAbrirAula: (idAlocacao: string) => void;
  /** Presente quando há na bancada aula que é da turma, do professor ou da sala: lista as que cabem no horário. */
  aoVerVaga?: (slot: SlotGrade) => void;
}

/** O que recebe tudo o que se abre por cima da grade. */
export interface ContextoDaGrade {
  projeto: ProjetoGrade;
  cenario: Cenario;
  grade: readonly AulaNaGrade[];
  /** Na visão de uma sala, as aulas que mudam de lugar ficam nela. */
  idSala: string | undefined;
  aoFechar: () => void;
}

/** As salas de aulas seguidas: “Laboratório 1, depois Laboratório 2”. */
export function descreverSalas(salas: readonly (Sala | undefined)[]): string {
  return salas
    .filter((sala, i) => i === 0 || sala !== salas[i - 1])
    .map((sala) => sala?.nome ?? "Sem sala")
    .join(", depois ");
}

/** Quem e onde, sem o que a visão já diz: na grade da turma, o professor e a sala; na do professor, a turma e a sala. */
export function descreverAula(bloco: Bloco<AulaNaGrade>, visao: VisaoGrade, abreviar = false) {
  const [{ turmas, professores }] = bloco;
  const nomesTurmas = turmas.map(({ nome }) => nome).join(", ");
  const docentes = professores.map(({ nome }) => (abreviar ? primeiroNome(nome) : nome)).join(", ");
  return {
    quem: visao === "professor" || visao === "sala" ? nomesTurmas : docentes,
    onde: visao === "sala" ? docentes : descreverSalas(bloco.map(({ sala }) => sala)),
  };
}

/** O que há de errado com a aula onde ela está, quando há. */
export function problemaDaAula(aula: AulaNaGrade, marcas: ReadonlyMap<string, MarcaHorario>): string | null {
  if (aula.excesso) return `${aula.alunos} alunos, acima da lotação`;
  return marcas.get(chaveSlot(aula)) === "indisponivel" ? "Fora da disponibilidade" : null;
}

/** O nome da aula para leitores de tela, com o estado que na tela aparece em cor ou ícone. */
export function rotularAula(partes: readonly string[], travada: boolean, origem: SlotGrade | undefined): string {
  const estado = [...(travada ? ["travada"] : []), ...(origem ? [`movida de ${posicaoCurta(origem)}`] : [])];
  return `${[...partes, ...estado].join(", ")}. Abrir ações da aula.`;
}

export function posicaoCurta({ dia, indiceTempo }: SlotGrade): string {
  return `${nomeDiaSemana(dia)} ${indiceTempo + 1}º`;
}

export function primeiroNome(nome: string): string {
  return nome.trim().replace(/^prof(?:essora?|a)?[.ªº]*\s+/i, "").split(/\s+/)[0] ?? nome;
}

/** Quanto a mudança pesa nas regras. Sem diferença não há o que dizer. */
export function efeitoNoCusto(delta: number): string | null {
  return delta === 0 ? null : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toLocaleString("pt-BR")} no custo`;
}

export function rotuloDeBloco(tempos: number): string {
  return tempos === 2 ? "aula dupla" : `${tempos} tempos seguidos`;
}

export function rotuloIntervalo(minutos: number): string {
  return `${minutos >= 30 ? "Intervalo / almoço" : "Intervalo"} de ${minutos} min`;
}

/**
 * Largura mínima da tabela semanal: 96 px para os tempos e 125 px por dia. As colunas têm largura
 * igual, então um nome longo se abrevia em vez de empurrar os outros dias para fora da tela.
 */
export function larguraMinimaSemana(quantidadeDias: number): number {
  return 96 + quantidadeDias * 125;
}
