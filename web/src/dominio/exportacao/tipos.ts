// Tipos puros da exportação local (PDF, Excel e backup), sem dependências de UI ou navegador.
import type { Sala } from "../../contratos/entidades";
import type { ItemAuditoriaLegivel } from "../auditoriaLegivel";
import type { ConfiguracaoExportacao, LayoutPdf } from "./configuracao";

export interface BrasaoArmazenado {
  idProjeto: string;
  nomeArquivo: string;
  tipoMime: "image/png";
  largura: number;
  altura: number;
  bytes: ArrayBuffer;
  atualizadoEm: string;
}

export const ROTULOS_LAYOUT: Record<LayoutPdf, string> = {
  mural_turmas: "Mural de Turmas",
  professores: "Horários de Professores",
  salas: "Ocupação de Salas e Laboratórios",
  quadro_mestre: "Quadro Mestre da Coordenação",
  auditoria: "Relatório de Auditoria e Lotação",
};

export type SituacaoCarga = "abaixo" | "adequada" | "acima" | "sem_carga";

export const ROTULOS_SITUACAO_CARGA: Record<SituacaoCarga, string> = {
  abaixo: "Abaixo da carga",
  adequada: "Adequada",
  acima: "Acima da carga",
  sem_carga: "Sem carga",
};

/** No papel só quem está fora da carga recebe texto: com “Adequada” em toda linha, a exceção some no meio. */
export function destacarSituacaoCarga(situacao: SituacaoCarga): string {
  return situacao === "adequada" ? "" : ROTULOS_SITUACAO_CARGA[situacao];
}

/** O nome que a pessoa escolheu ver nas aulas: a sigla ou o nome inteiro da disciplina. */
export function nomearDisciplina(
  { detalhes }: ConfiguracaoExportacao,
  { siglaDisciplina, nomeDisciplina }: { siglaDisciplina: string; nomeDisciplina: string },
): string {
  return detalhes.disciplina === "nome" ? nomeDisciplina : siglaDisciplina;
}

export type LinhaGrade =
  | { tipo: "tempo"; indiceTempo: number; rotulo: string; horario: string }
  | { tipo: "intervalo"; rotulo: string };

interface BlocoNaFolha {
  id: string;
  dia: number;
  linhaInicio: number;
  linhaFim: number;
  siglaDisciplina: string;
  nomeDisciplina: string;
  corFundo: string;
  corTexto: string;
}

export interface CelulaBloco extends BlocoNaFolha {
  idEvento: string;
  idsAlocacoes: string[];
  /** Linhas abaixo da disciplina, sem o nome que já dá título à grade. */
  detalhes: string[];
}

export interface GradeTurnoExportacao {
  idTurno: string;
  nomeTurno: string;
  linhas: LinhaGrade[];
  blocos: CelulaBloco[];
}

export interface PaginaMural {
  idTurma: string;
  nomeTurma: string;
  /** Turno e, quando as salas aparecem, a sala base. */
  complemento: string;
  linhas: LinhaGrade[];
  blocos: CelulaBloco[];
}

export interface ResumoProfessorExportacao {
  idProfessor: string;
  nome: string;
  cargaMinima: number;
  cargaMaxima: number;
  aulasAlocadas: number;
  diasTrabalhados: number;
  totalJanelas: number;
  situacaoCarga: SituacaoCarga;
  /** Tempos vagos entre aulas do mesmo dia, como `dia|turno|tempo`. */
  chavesJanela: string[];
  turnos: GradeTurnoExportacao[];
}

export interface PaginaProfessores {
  professores: ResumoProfessorExportacao[];
}

export interface ResumoOcupacaoSala {
  idSala: string;
  nomeSala: string;
  tipo: Sala["tipo"];
  capacidade: number;
  totalAlocacoes: number;
  taxaOcupacao: number;
  totalAlunosAtendidos: number;
  excessosLotacao: number;
  turnos: GradeTurnoExportacao[];
}

export interface BlocoQuadroMestre extends BlocoNaFolha {
  idTurma: string;
  textoProfessor: string;
}

/** Todas as turmas de um turno, dia a dia. */
export interface QuadroTurno {
  idTurno: string;
  nomeTurno: string;
  colunas: { idTurma: string; nomeCurto: string }[];
  dias: { dia: number; linhas: LinhaGrade[]; blocos: BlocoQuadroMestre[] }[];
}

/** O quadro de um turno, com as colunas que cabem na folha. */
export interface PaginaQuadroMestre extends QuadroTurno {
  formato: "a3" | "a4";
  parte: number;
  totalPartes: number;
}

export interface LinhaBasePlana {
  Dia: string;
  Turno: string;
  Tempo: string;
  Inicio: string;
  Fim: string;
  Turma: string;
  Disciplina: string;
  Professor: string;
  Sala: string;
  Travada: "Sim" | "Não";
}

/** Tudo o que a prévia, o PDF e a planilha mostram, já filtrado e nomeado. */
export interface ExportacaoPreparada {
  config: ConfiguracaoExportacao;
  nomeEscola: string;
  anoLetivo: number;
  cenarioNome: string;
  cenarioSituacao: string;
  temResultado: boolean;
  geradoEm: string;
  dias: number[];
  mural: PaginaMural[];
  professores: ResumoProfessorExportacao[];
  /** Os professores divididos em folhas de um ou dois. */
  fichas: PaginaProfessores[];
  salas: ResumoOcupacaoSala[];
  quadros: QuadroTurno[];
  /** Os quadros divididos em folhas com as turmas que cabem no papel. */
  quadroMestre: PaginaQuadroMestre[];
  basePlana: LinhaBasePlana[];
  /** O mesmo que o painel de auditoria da Grade mostra. */
  problemas: string[];
  violados: ItemAuditoriaLegivel[];
}
