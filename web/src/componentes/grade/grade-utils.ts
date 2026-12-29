// Utilidades visuais compartilhadas pelas quatro visões da grade.
import type { Alocacao } from "../../contratos/resultado";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import type { DetalheAlocacao } from "../../dominio/gradeAnalise";
import type { SlotGrade } from "../../dominio/tipos";
import type { DestaqueSlot } from "../../estado/interface-grade";

export interface PropsVisaoBase {
  projeto: ProjetoGrade;
  idCenario: string;
  alocacoes: Alocacao[];
  detalhes: Map<string, DetalheAlocacao>;
  travadas: Set<string>;
  movidaDePorAlocacao: Map<string, string>;
  destacarAlteracoes: boolean;
  destaqueSlot: DestaqueSlot | null;
  arrasto: ArrastoGrade | null;
  aoAbrirAlocacao: (idAlocacao: string) => void;
}

export type ContextoCartao = "turma" | "professor" | "sala" | "geral";

export interface ArrastoGrade {
  tipo: "alocacao" | "pendente";
  idAlocacao?: string;
  idEvento?: string;
  tamanho?: number;
  idSalaAlvo?: string;
  mapa: Map<string, ResultadoSlotViabilidade>;
  rotuloOrigem: string;
}

export type EstadoVisual = "livre" | "aviso" | "troca" | "bloqueado";

export const VISUAL_ESTADO: Record<
  EstadoVisual,
  { rotulo: string; classe: string; celula: string }
> = {
  livre: {
    rotulo: "Livre",
    classe: "border-valido-texto/50 bg-valido-fundo text-valido-texto",
    celula: "border-valido-texto bg-valido-fundo/70",
  },
  aviso: {
    rotulo: "Aviso",
    classe: "border-atencao-texto/50 bg-atencao-fundo text-atencao-texto",
    celula: "border-atencao-texto bg-atencao-fundo/70",
  },
  troca: {
    rotulo: "Troca direta",
    classe: "border-info-texto/50 bg-info-fundo text-info-texto",
    celula: "border-info-texto bg-info-fundo/70",
  },
  bloqueado: {
    rotulo: "Bloqueado",
    classe: "border-erro-texto/50 bg-erro-fundo text-erro-texto",
    celula: "border-erro-texto bg-erro-fundo/60",
  },
};

export function chavePosicao(slot: Pick<SlotGrade, "dia" | "idTurno" | "indiceTempo">): string {
  return `${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`;
}

export function agruparPorSlot(alocacoes: readonly Alocacao[]): Map<string, Alocacao[]> {
  const mapa = new Map<string, Alocacao[]>();
  for (const aloc of alocacoes) {
    const chave = chavePosicao(aloc);
    const lista = mapa.get(chave);
    if (lista) lista.push(aloc);
    else mapa.set(chave, [aloc]);
  }
  return mapa;
}

/**
 * Largura mínima da tabela semanal: 96 px para os tempos e 125 px por dia. As colunas têm largura
 * igual, então um nome longo se abrevia em vez de empurrar os outros dias para fora da tela.
 */
export function larguraMinimaSemana(quantidadeDias: number): number {
  return 96 + quantidadeDias * 125;
}

export function rotuloIntervalo(minutos: number): string {
  return `${minutos >= 30 ? "Intervalo / almoço" : "Intervalo"} de ${minutos} min`;
}

export function nomeCurtoDia(dia: number): string {
  return ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"][dia - 1] ?? `D${dia}`;
}

export function posicaoCurta(dia: number, indiceTempo: number): string {
  return `${nomeCurtoDia(dia)} ${indiceTempo + 1}º`;
}
