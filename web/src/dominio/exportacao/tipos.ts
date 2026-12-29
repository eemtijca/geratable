// Tipos puros da exportação local (PDF, Excel e backup), sem dependências de UI ou navegador.
import type { Disciplina } from "../../contratos/entidades";
import type { ItemAuditoriaLegivel } from "../auditoriaLegivel";

type CargaCognitiva = Disciplina["cargaCognitiva"];

export type EstiloExportacao = "colorido" | "monocromatico";
export type LayoutPdf =
  | "mural_turmas"
  | "professores"
  | "salas"
  | "quadro_mestre"
  | "auditoria";
export type TipoSalaExportacao = "regular" | "laboratorio" | "quadra" | "auditorio" | "outro";
export type ModoDisciplina = "sigla" | "nome";
export type FormatoQuadroMestre = "a3" | "a4";

export interface FiltrosExportacao {
  /** null representa "todos"; lista vazia representa seleção vazia. */
  turmas: string[] | null;
  professores: string[] | null;
  salas: string[] | null;
  turnos: string[] | null;
  tiposSala: TipoSalaExportacao[] | null;
}

export interface ConfiguracaoExportacao {
  cabecalho: {
    nomeEscola: string;
    anoLetivo: number;
    subtituloVigencia: string;
  };
  estilo: EstiloExportacao;
  detalhes: {
    disciplina: ModoDisciplina;
    incluirSala: boolean;
    ocultarProfessores: boolean;
    incluirRodape: boolean;
  };
  pdf: {
    layout: LayoutPdf;
    professoresPorPagina: 1 | 2;
    incluirLinhaAssinatura: boolean;
    formatoQuadroMestre: FormatoQuadroMestre;
  };
  excel: {
    abasIndividuais: boolean;
  };
  filtros: FiltrosExportacao;
}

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

export const ROTULOS_TIPO_SALA: Record<TipoSalaExportacao, string> = {
  regular: "Sala regular",
  laboratorio: "Laboratório",
  quadra: "Quadra",
  auditorio: "Auditório",
  outro: "Outro espaço",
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

export const DIAS_SEMANA_COMPLETOS: Record<number, string> = {
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
  7: "Domingo",
};

export const DIAS_SEMANA_CURTOS: Record<number, string> = {
  1: "Seg",
  2: "Ter",
  3: "Qua",
  4: "Qui",
  5: "Sex",
  6: "Sáb",
  7: "Dom",
};

export interface LinhaGrade {
  tipo: "tempo" | "intervalo";
  /** Índice do tempo no turno (para intervalos, é o tempo anterior ao intervalo). */
  indiceTempo: number;
  rotulo: string;
  horario: string;
  intervaloMinutos?: number;
}

export interface CelulaBloco {
  id: string;
  dia: number;
  linhaInicio: number;
  linhaFim: number;
  idEvento: string;
  idsAlocacoes: string[];
  idDisciplina: string;
  siglaDisciplina: string;
  nomeDisciplina: string;
  /** Linhas abaixo da disciplina, sem o nome que já dá título à grade. */
  detalhes: string[];
  iniciaisProfessores: string;
  corFundo: string;
  corTexto: string;
  cargaCognitiva: CargaCognitiva;
  travada: boolean;
  tamanho: number;
}

export interface GradeTurnoExportacao {
  idTurno: string;
  nomeTurno: string;
  linhas: LinhaGrade[];
  /** Blocos por coluna de dia. */
  blocos: CelulaBloco[];
  /** Chaves dia|turno|indiceTempo de janelas docentes (apenas grades de professor). */
  chavesJanela: string[];
}

export interface PaginaMural {
  tipo: "mural";
  idTurma: string;
  nomeTurma: string;
  /** Turno e, quando as salas aparecem, a sala base. */
  complemento: string;
  dias: number[];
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
  turnos: GradeTurnoExportacao[];
}

export interface PaginaProfessores {
  tipo: "professores";
  professores: ResumoProfessorExportacao[];
}

export interface ResumoOcupacaoSala {
  idSala: string;
  nomeSala: string;
  tipo: TipoSalaExportacao;
  capacidade: number;
  totalAlocacoes: number;
  taxaOcupacao: number;
  totalAlunosAtendidos: number;
  excessosLotacao: number;
  turnos: GradeTurnoExportacao[];
}

export interface PaginaSala {
  tipo: "sala";
  sala: ResumoOcupacaoSala;
}

export interface ColunaQuadroTurma {
  idTurma: string;
  nomeTurma: string;
  nomeCurto: string;
}

export interface BlocoQuadroMestre {
  id: string;
  dia: number;
  idTurma: string;
  linhaInicio: number;
  linhaFim: number;
  siglaDisciplina: string;
  nomeDisciplina: string;
  textoProfessor: string;
  corFundo: string;
  corTexto: string;
}

export interface PaginaQuadroMestre {
  tipo: "quadro_mestre";
  idTurno: string;
  nomeTurno: string;
  formato: FormatoQuadroMestre;
  parte: number;
  totalPartes: number;
  colunas: ColunaQuadroTurma[];
  dias: { dia: number; linhas: LinhaGrade[]; blocos: BlocoQuadroMestre[] }[];
}

export interface LinhaResumoDocente {
  idProfessor: string;
  nome: string;
  cargaMinima: number;
  cargaMaxima: number;
  aulasAlocadas: number;
  diasTrabalhados: number;
  totalJanelas: number;
  situacaoCarga: SituacaoCarga;
}

export interface LinhaResumoSala {
  idSala: string;
  nomeSala: string;
  tipo: TipoSalaExportacao;
  capacidade: number;
  totalAlocacoes: number;
  taxaOcupacao: number;
  totalAlunosAtendidos: number;
  excessosLotacao: number;
}

export interface RelatorioAuditoriaExportacao {
  professores: LinhaResumoDocente[];
  salas: LinhaResumoSala[];
  /** O mesmo que o painel de auditoria da Grade mostra. */
  problemas: string[];
  violados: ItemAuditoriaLegivel[];
  totalAlocacoes: number;
  totalTurmas: number;
  totalProfessores: number;
  totalSalas: number;
  temResultado: boolean;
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

export interface ResumoPlanilhaDocente {
  idProfessor: string;
  nome: string;
  cargaMinima: number;
  cargaMaxima: number;
  aulasAlocadas: number;
  diasTrabalhados: number;
  totalJanelas: number;
  situacaoCarga: SituacaoCarga;
}

export interface QuadroPlanilhaTurno {
  idTurno: string;
  nomeTurno: string;
  nomeAba: string;
  colunas: ColunaQuadroTurma[];
  dias: { dia: number; linhas: LinhaGrade[]; blocos: BlocoQuadroMestre[] }[];
}

export interface GradePlanilhaEntidade {
  id: string;
  titulo: string;
  complemento?: string;
  linhas: LinhaGrade[];
  dias: number[];
  blocos: CelulaBloco[];
}

export interface DadosPlanilhaExportacao {
  docentes: ResumoPlanilhaDocente[];
  salas: LinhaResumoSala[];
  quadrosPorTurno: QuadroPlanilhaTurno[];
  gradesTurmas: GradePlanilhaEntidade[];
  gradesProfessores: GradePlanilhaEntidade[];
  basePlana: LinhaBasePlana[];
}

export interface ExportacaoPreparada {
  config: ConfiguracaoExportacao;
  cenarioId: string;
  cenarioNome: string;
  cenarioSituacao: string;
  temResultado: boolean;
  geradoEm: string;
  dias: number[];
  turnosSelecionados: { id: string; nome: string }[];
  mural: PaginaMural[];
  professores: PaginaProfessores[];
  salas: PaginaSala[];
  quadroMestre: PaginaQuadroMestre[];
  auditoria: RelatorioAuditoriaExportacao;
  planilha: DadosPlanilhaExportacao;
  resumo: {
    turmas: number;
    professores: number;
    salas: number;
    turnos: number;
    alocacoes: number;
  };
}
