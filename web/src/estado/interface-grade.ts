// Estado efêmero de navegação e seleção das telas da grade (fora do histórico do Zundo).
import { create } from "zustand";

export type VisaoGrade = "turma" | "professor" | "sala" | "geral";
/** Quanto da grade cabe na tela do celular de uma vez. */
export type EscalaCelular = "dia" | "semana";

export interface DestaqueSlot {
  dia: number;
  idTurno: string;
  indiceTempo: number;
  idAlocacao?: string;
  origem: "jump" | "diff" | "busca";
}

export interface NotificacaoInterface {
  tipo: "sucesso" | "info" | "atencao" | "erro";
  texto: string;
  /** Presente quando o aviso conta uma operação que pode ser desfeita dali mesmo. */
  aoDesfazer?: () => void;
}

export interface ReotimizacaoPendente {
  idProjeto: string;
  idCenario: string;
  descricao: string;
}

interface EstadoInterfaceGrade {
  visao: VisaoGrade;
  escalaCelular: EscalaCelular;
  idTurmaSelecionada: string | null;
  idProfessorSelecionado: string | null;
  idSalaSelecionada: string | null;
  diaAgenda: number | null;
  destacarAlteracoes: boolean;
  filtroSeveridade: string | null;
  destaqueSlot: DestaqueSlot | null;
  painelOtimizadorAberto: boolean;
  painelAuditoriaAberto: boolean;
  bancadaAberta: boolean;
  professorDestaqueDisponibilidade: string | null;
  reotimizacaoPendente: ReotimizacaoPendente | null;
  /** `vez` muda a cada aviso, mesmo quando o texto se repete. */
  notificacao: (NotificacaoInterface & { vez: number }) | null;
  definirVisao: (visao: VisaoGrade) => void;
  definirEscalaCelular: (escala: EscalaCelular) => void;
  selecionarTurma: (id: string | null) => void;
  selecionarProfessor: (id: string | null) => void;
  selecionarSala: (id: string | null) => void;
  definirDiaAgenda: (dia: number | null) => void;
  alternarDestacarAlteracoes: (valor?: boolean) => void;
  definirFiltroSeveridade: (valor: string | null) => void;
  definirDestaqueSlot: (destaque: DestaqueSlot | null) => void;
  irPara: (destino: {
    visao?: VisaoGrade;
    idTurma?: string | null;
    idProfessor?: string | null;
    idSala?: string | null;
    destaque?: DestaqueSlot | null;
  }) => void;
  abrirPainelOtimizador: (aberto: boolean) => void;
  abrirPainelAuditoria: (aberto: boolean) => void;
  abrirBancada: (aberto: boolean) => void;
  definirProfessorDestaqueDisponibilidade: (id: string | null) => void;
  definirReotimizacaoPendente: (valor: ReotimizacaoPendente | null) => void;
  notificar: (notificacao: NotificacaoInterface | null) => void;
  limparSelecoes: () => void;
}

let avisosEmitidos = 0;

export const useInterfaceGrade = create<EstadoInterfaceGrade>((set) => ({
  visao: "turma",
  escalaCelular: "dia",
  idTurmaSelecionada: null,
  idProfessorSelecionado: null,
  idSalaSelecionada: null,
  diaAgenda: null,
  destacarAlteracoes: false,
  filtroSeveridade: null,
  destaqueSlot: null,
  painelOtimizadorAberto: false,
  painelAuditoriaAberto: false,
  bancadaAberta: false,
  professorDestaqueDisponibilidade: null,
  reotimizacaoPendente: null,
  notificacao: null,
  definirVisao: (visao) => set({ visao }),
  definirEscalaCelular: (escalaCelular) => set({ escalaCelular }),
  selecionarTurma: (idTurmaSelecionada) => set({ idTurmaSelecionada }),
  selecionarProfessor: (idProfessorSelecionado) => set({ idProfessorSelecionado }),
  selecionarSala: (idSalaSelecionada) => set({ idSalaSelecionada }),
  definirDiaAgenda: (diaAgenda) => set({ diaAgenda }),
  alternarDestacarAlteracoes: (valor) =>
    set((estado) => ({ destacarAlteracoes: valor ?? !estado.destacarAlteracoes })),
  definirFiltroSeveridade: (filtroSeveridade) => set({ filtroSeveridade }),
  definirDestaqueSlot: (destaqueSlot) => set({ destaqueSlot }),
  irPara: (destino) =>
    set((estado) => ({
      visao: destino.visao ?? estado.visao,
      idTurmaSelecionada: destino.idTurma ?? estado.idTurmaSelecionada,
      idProfessorSelecionado: destino.idProfessor ?? estado.idProfessorSelecionado,
      idSalaSelecionada: destino.idSala ?? estado.idSalaSelecionada,
      destaqueSlot: destino.destaque ?? estado.destaqueSlot,
      diaAgenda: destino.destaque?.dia ?? estado.diaAgenda,
    })),
  abrirPainelOtimizador: (painelOtimizadorAberto) => set({ painelOtimizadorAberto }),
  abrirPainelAuditoria: (painelAuditoriaAberto) => set({ painelAuditoriaAberto }),
  abrirBancada: (bancadaAberta) => set({ bancadaAberta }),
  definirProfessorDestaqueDisponibilidade: (professorDestaqueDisponibilidade) =>
    set({ professorDestaqueDisponibilidade }),
  definirReotimizacaoPendente: (reotimizacaoPendente) => set({ reotimizacaoPendente }),
  notificar: (notificacao) =>
    set({ notificacao: notificacao && { ...notificacao, vez: ++avisosEmitidos } }),
  limparSelecoes: () =>
    set({
      destaqueSlot: null,
      painelAuditoriaAberto: false,
      bancadaAberta: false,
      notificacao: null,
    }),
}));
