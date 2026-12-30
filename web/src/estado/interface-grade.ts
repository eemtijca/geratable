// Estado efêmero de navegação e seleção das telas da grade (fora do histórico do Zundo).
import { create } from "zustand";
import type { Alocacao } from "../contratos/resultado";
import type { VisaoEntidade } from "../dominio/gradeAnalise";

export type VisaoGrade = VisaoEntidade | "geral";
/** Quanto da grade cabe na tela do celular de uma vez. */
export type EscalaCelular = "dia" | "semana";
/** O que fica ao lado da grade nas telas largas e, nas outras, abre por cima dela. */
export type PainelGrade = "bancada" | "alteracoes" | "auditoria";

export interface NotificacaoInterface {
  tipo: "sucesso" | "info" | "atencao" | "erro";
  texto: string;
  /** Presente quando o aviso conta uma operação que pode ser desfeita dali mesmo. */
  aoDesfazer?: () => void;
}

interface EstadoInterfaceGrade {
  visao: VisaoGrade;
  /** O que cada visão mostra: a turma, o professor, a sala ou, na visão geral, o turno. */
  escolhas: Partial<Record<VisaoGrade, string>>;
  escalaCelular: EscalaCelular;
  /** Dia mostrado na agenda do celular. */
  dia: number | null;
  destacarAlteracoes: boolean;
  /** Aula a que um atalho levou. O objeto é outro a cada salto, mesmo que a aula se repita. */
  destaque: { idAlocacao: string } | null;
  painelAberto: PainelGrade | null;
  painelOtimizadorAberto: boolean;
  /** Professor aberto na tela de professores. */
  idProfessorAberto: string | null;
  /** `vez` muda a cada aviso, mesmo quando o texto se repete. */
  notificacao: (NotificacaoInterface & { vez: number }) | null;
  /** Leva a grade à turma, ao professor, à sala ou ao turno e, se for o caso, destaca uma aula nela. */
  irPara: (visao: VisaoGrade, id: string, aula?: Pick<Alocacao, "id" | "dia">) => void;
  notificar: (notificacao: NotificacaoInterface | null) => void;
}

let avisosEmitidos = 0;

export const useInterfaceGrade = create<EstadoInterfaceGrade>((set) => ({
  visao: "turma",
  escolhas: {},
  escalaCelular: "dia",
  dia: null,
  destacarAlteracoes: false,
  destaque: null,
  painelAberto: null,
  painelOtimizadorAberto: false,
  idProfessorAberto: null,
  notificacao: null,
  irPara: (visao, id, aula) =>
    set(({ escolhas, dia }) => ({
      visao,
      escolhas: { ...escolhas, [visao]: id },
      dia: aula?.dia ?? dia,
      destaque: aula ? { idAlocacao: aula.id } : null,
      painelAberto: null,
    })),
  notificar: (notificacao) =>
    set({ notificacao: notificacao && { ...notificacao, vez: ++avisosEmitidos } }),
}));
