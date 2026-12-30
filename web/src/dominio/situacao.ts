import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { agruparPor, somar } from "./utilidades";

export type EstadoSituacao = "sem_grade" | "inviavel" | "em_montagem" | "completa";

interface Contagem {
  aulasPrevistas: number;
  aulasNaGrade: number;
  faltam: number;
}

export interface SituacaoGrade extends Contagem {
  estado: EstadoSituacao;
  /** Inteiro de 0 a 100; só chega a 100 quando nenhuma aula falta. */
  percentual: number;
  turmas: (Contagem & { idTurma: string; nome: string })[];
}

/** Quanto da matriz curricular já tem horário no cenário, no total e por turma. */
export function resumirSituacaoGrade(
  { entidades, matrizCurricular }: ProjetoGrade,
  { resultado }: Pick<Cenario, "resultado">,
): SituacaoGrade {
  const inviavel = resultado?.status === "inviavel";
  const naGrade = agruparPor(inviavel ? [] : (resultado?.alocacoes ?? []), ({ idEvento }) => idEvento);
  const contagens = matrizCurricular.map(({ id, idTurmas, aulasSemanais }) => ({
    idTurmas,
    previstas: aulasSemanais,
    naGrade: Math.min(aulasSemanais, naGrade.get(id)?.length ?? 0),
  }));
  const resumir = (eventos: typeof contagens): Contagem => {
    const aulasPrevistas = somar(eventos, ({ previstas }) => previstas);
    const aulasNaGrade = somar(eventos, ({ naGrade }) => naGrade);
    return { aulasPrevistas, aulasNaGrade, faltam: aulasPrevistas - aulasNaGrade };
  };
  const total = resumir(contagens);
  const andamento = (): EstadoSituacao => {
    if (inviavel) return "inviavel";
    if (total.aulasNaGrade === 0) return "sem_grade";
    return total.faltam > 0 ? "em_montagem" : "completa";
  };
  return {
    ...total,
    estado: andamento(),
    percentual: Math.floor((total.aulasNaGrade / total.aulasPrevistas) * 100),
    turmas: entidades.turmas.map(({ id, nome }) => ({
      idTurma: id,
      nome,
      ...resumir(contagens.filter(({ idTurmas }) => idTurmas.includes(id))),
    })),
  };
}
