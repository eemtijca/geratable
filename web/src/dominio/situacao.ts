import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import { listarPendentesDoCenario } from "./grade";
import type { BlocoPendente } from "./gradeBlocos";

export type EstadoSituacao = "sem_matriz" | "sem_grade" | "inviavel" | "em_montagem" | "completa";

export interface SituacaoTurma {
  idTurma: string;
  nome: string;
  aulasPrevistas: number;
  aulasNaGrade: number;
  faltam: number;
}

export interface SituacaoGrade {
  estado: EstadoSituacao;
  aulasPrevistas: number;
  aulasNaGrade: number;
  faltam: number;
  /** Inteiro de 0 a 100; só chega a 100 quando nenhuma aula falta. */
  percentual: number;
  pendentes: BlocoPendente[];
  turmas: SituacaoTurma[];
}

/** Quanto da matriz curricular já tem horário no cenário, no total e por turma. */
export function resumirSituacaoGrade(projeto: ProjetoGrade, idCenario: string | null): SituacaoGrade {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario) ?? projeto.cenarios[0];
  const resultado = cenario?.resultado;
  const temGrade = resultado !== undefined && resultado.status !== "inviavel";

  const alocadasPorEvento = new Map<string, number>();
  if (temGrade) {
    for (const { idEvento } of resultado.alocacoes) {
      alocadasPorEvento.set(idEvento, (alocadasPorEvento.get(idEvento) ?? 0) + 1);
    }
  }
  const naGrade = (evento: EventoMatriz) =>
    Math.min(evento.aulasSemanais, alocadasPorEvento.get(evento.id) ?? 0);

  let aulasPrevistas = 0;
  let aulasNaGrade = 0;
  const porTurma = new Map<string, { previstas: number; naGrade: number }>();
  for (const evento of projeto.matrizCurricular) {
    aulasPrevistas += evento.aulasSemanais;
    aulasNaGrade += naGrade(evento);
    for (const idTurma of evento.idTurmas) {
      const soma = porTurma.get(idTurma) ?? { previstas: 0, naGrade: 0 };
      soma.previstas += evento.aulasSemanais;
      soma.naGrade += naGrade(evento);
      porTurma.set(idTurma, soma);
    }
  }

  const faltam = aulasPrevistas - aulasNaGrade;
  const estado: EstadoSituacao =
    aulasPrevistas === 0
      ? "sem_matriz"
      : resultado?.status === "inviavel"
        ? "inviavel"
        : !temGrade || resultado.alocacoes.length === 0
          ? "sem_grade"
          : faltam > 0
            ? "em_montagem"
            : "completa";

  return {
    estado,
    aulasPrevistas,
    aulasNaGrade,
    faltam,
    percentual: aulasPrevistas === 0 ? 0 : Math.floor((aulasNaGrade / aulasPrevistas) * 100),
    pendentes: temGrade && cenario ? listarPendentesDoCenario(projeto, cenario.id) : [],
    turmas: projeto.entidades.turmas.map((turma) => {
      const soma = porTurma.get(turma.id) ?? { previstas: 0, naGrade: 0 };
      return {
        idTurma: turma.id,
        nome: turma.nome,
        aulasPrevistas: soma.previstas,
        aulasNaGrade: soma.naGrade,
        faltam: soma.previstas - soma.naGrade,
      };
    }),
  };
}
