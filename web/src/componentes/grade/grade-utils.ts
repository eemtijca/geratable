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
  /** Presente quando a bancada tem aulas da entidade em exibição: lista as que cabem no horário. */
  aoVerVaga?: (slot: SlotGrade) => void;
  /** Semana inteira na largura do celular. */
  compacta?: boolean;
  aoAbrirDia?: (dia: number) => void;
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
  cores: { fundo: string; texto: string };
}

export type EstadoVisual = "livre" | "aviso" | "troca" | "bloqueado";

export const VISUAL_ESTADO: Record<
  EstadoVisual,
  { rotulo: string; classe: string; celula: string }
> = {
  livre: {
    rotulo: "Livre",
    classe: "border-transparent bg-valido-fundo text-valido-texto",
    celula: "border-valido-texto bg-valido-fundo/70",
  },
  aviso: {
    rotulo: "Aviso",
    classe: "border-transparent bg-atencao-fundo text-atencao-texto",
    celula: "border-atencao-texto bg-atencao-fundo/70",
  },
  troca: {
    rotulo: "Troca",
    classe: "border-transparent bg-info-fundo text-info-texto",
    celula: "border-info-texto bg-info-fundo/70",
  },
  bloqueado: {
    rotulo: "Bloqueado",
    classe: "border-transparent bg-erro-fundo text-erro-texto",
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

/** Quanto a mudança pesa nas regras. Sem diferença não há o que dizer. */
export function efeitoNoCusto(delta: number | undefined): string | null {
  return delta ? `${delta > 0 ? "+" : "−"}${Math.abs(delta).toLocaleString("pt-BR")} no custo` : null;
}

export function rotuloDeBloco(tempos: number): string {
  return tempos === 2 ? "aula dupla" : `${tempos} tempos seguidos`;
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

export type VisaoEntidade = "turma" | "professor" | "sala";

export interface RecorteEntidade {
  id: string | null;
  nome: string;
  alocacoes: Alocacao[];
  turnos: ProjetoGrade["calendario"]["turnos"];
}

/** Aulas da turma, do docente ou da sala em exibição, com os turnos em que elas acontecem. */
export function recortarEntidade(
  projeto: ProjetoGrade,
  alocacoes: readonly Alocacao[],
  visao: VisaoEntidade,
  idEscolhido: string | null,
): RecorteEntidade {
  const { turmas, professores, salas } = projeto.entidades;
  const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  const escolher = <T extends { id: string }>(lista: readonly T[]): T | undefined =>
    lista.find((item) => item.id === idEscolhido) ?? lista[0];

  if (visao === "turma") {
    const turma = escolher(turmas);
    return {
      id: turma?.id ?? null,
      nome: turma?.nome ?? "Turma",
      alocacoes: turma ? alocacoes.filter((a) => eventos.get(a.idEvento)?.idTurmas.includes(turma.id)) : [],
      turnos: projeto.calendario.turnos.filter((t) => t.id === turma?.idTurno),
    };
  }
  const entidade = visao === "professor" ? escolher(professores) : escolher(salas);
  const recorte = !entidade
    ? []
    : alocacoes.filter((a) =>
        visao === "professor"
          ? eventos.get(a.idEvento)?.idProfessores.includes(entidade.id)
          : a.idSala === entidade.id,
      );
  const usados = new Set(recorte.map((a) => a.idTurno));
  const turnos = projeto.calendario.turnos.filter((t) => usados.has(t.id));
  return {
    id: entidade?.id ?? null,
    nome: entidade?.nome ?? (visao === "professor" ? "Professor" : "Sala"),
    alocacoes: recorte,
    turnos: turnos.length > 0 ? turnos : projeto.calendario.turnos,
  };
}

type Tempo = ProjetoGrade["calendario"]["turnos"][number]["tempos"][number];

export interface TrechoDoDia {
  tempo: Tempo;
  /** Último tempo do trecho: difere de `tempo` nas aulas de dois ou mais tempos seguidos. */
  fim: Tempo;
  extensao: number;
  alocacoes: Alocacao[];
}

/**
 * Percorre os tempos de um dia juntando os seguidos da mesma aula. Um intervalo separa o trecho, e um
 * horário com mais de uma aula fica sozinho, para nenhuma delas sumir.
 */
export function trechosDoDia(
  tempos: readonly Tempo[],
  porSlot: ReadonlyMap<string, Alocacao[]>,
  dia: number,
  idTurno: string,
): TrechoDoDia[] {
  const trechos: TrechoDoDia[] = [];
  for (const tempo of [...tempos].sort((a, b) => a.indice - b.indice)) {
    const alocacoes = porSlot.get(chavePosicao({ dia, idTurno, indiceTempo: tempo.indice })) ?? [];
    const anterior = trechos.at(-1);
    if (
      anterior &&
      alocacoes.length === 1 &&
      anterior.alocacoes.length === 1 &&
      anterior.alocacoes[0]!.idEvento === alocacoes[0]!.idEvento &&
      anterior.alocacoes[0]!.idSala === alocacoes[0]!.idSala &&
      anterior.fim.intervaloAposMinutos === 0
    ) {
      anterior.fim = tempo;
      anterior.extensao += 1;
    } else {
      trechos.push({ tempo, fim: tempo, extensao: 1, alocacoes });
    }
  }
  return trechos;
}

/** Altura da linha na escala do tempo, sem passar do mínimo em que o texto e o toque cabem. */
export function alturaDoTempo(tempo: Tempo, pixelsPorMinuto: number, minimo: number): number {
  return Math.max(minimo, Math.round((tempo.fimMinutos - tempo.inicioMinutos) * pixelsPorMinuto));
}

/** Tempos vazios entre a primeira e a última aula do docente em um dia. */
export function janelasDoDia(alocacoes: readonly Alocacao[], dia: number, idTurno: string): Set<number> {
  const indices = new Set(
    alocacoes.filter((a) => a.dia === dia && a.idTurno === idTurno).map((a) => a.indiceTempo),
  );
  const janelas = new Set<number>();
  if (indices.size < 2) return janelas;
  const ultimo = Math.max(...indices);
  for (let i = Math.min(...indices) + 1; i < ultimo; i++) if (!indices.has(i)) janelas.add(i);
  return janelas;
}

export function ehDestaque(destaque: DestaqueSlot | null, aloc: Alocacao): boolean {
  return (
    destaque !== null &&
    chavePosicao(destaque) === chavePosicao(aloc) &&
    (!destaque.idAlocacao || destaque.idAlocacao === aloc.id)
  );
}

export function primeiroNome(nome: string): string {
  return nome.trim().replace(/^prof(?:essora?|a)?[.ªº]*\s+/i, "").split(/\s+/)[0] ?? nome;
}
