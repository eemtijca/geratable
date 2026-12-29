// Tipos auxiliares compartilhados pelo domínio puro.
export interface PesosPerturbacao {
  novoDiaProfessor: number;
  mudancaDiaTurma: number;
  trocaHorarioMesmoDia: number;
}

export interface SlotGrade {
  dia: number;
  idTurno: string;
  indiceTempo: number;
  idSala?: string;
}

export type EstadoProntidao = "verde" | "ambar" | "vermelho";

export interface EtapaProntidao {
  chave: "calendario" | "espacos" | "disciplinas" | "turmas" | "professores" | "matriz";
  titulo: string;
  estado: EstadoProntidao;
  /** O que falta nesta etapa; vazio quando está em ordem. */
  resumo: string;
}

export interface SaldoProfessor {
  idProfessor: string;
  nome: string;
  aulasAtribuidas: number;
  cargaSemanalMaxima: number;
  cargaSemanalMinima: number;
  horariosDisponiveis: number;
  saldoFolga: number;
  estado: EstadoProntidao;
}

export interface PreenchimentoTurma {
  idTurma: string;
  nome: string;
  aulasPlanejadas: number;
  capacidadeSemanal: number;
  taxaPreenchimento: number;
  estado: EstadoProntidao;
}

export interface RelatorioProntidao {
  etapas: EtapaProntidao[];
  professores: SaldoProfessor[];
  turmas: PreenchimentoTurma[];
}
