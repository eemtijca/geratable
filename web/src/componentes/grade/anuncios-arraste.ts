// Textos do arraste para leitores de tela. Os padrões do dnd-kit são em inglês e leem os
// identificadores internos da alocação e da célula.
import type { Announcements, Over, ScreenReaderInstructions } from "@dnd-kit/core";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { SlotGrade } from "../../dominio/tipos";
import { descreverHorario } from "../../dominio/utilidades";

export const INSTRUCOES_DO_ARRASTE: ScreenReaderInstructions = {
  draggable: "Também é possível segurar e arrastar até outro horário.",
};

function descreverDestino(projeto: ProjetoGrade, destino: Pick<Over, "id" | "data"> | null): string {
  if (destino?.id === "bancada") return "Bancada de não alocadas";
  const dados = destino?.data.current as { slot?: SlotGrade } | undefined;
  return dados?.slot ? descreverHorario(projeto.calendario.turnos, dados.slot) : "Fora da grade";
}

export function anunciosDoArraste(projeto: ProjetoGrade): Announcements {
  return {
    onDragStart: () => "Arraste iniciado. Leve até o horário de destino e solte.",
    onDragOver: ({ over }) => descreverDestino(projeto, over),
    // Mover, trocar ou recusar já produz um aviso próprio na tela, com região viva.
    onDragEnd: ({ over }) => (over ? undefined : "Arraste cancelado. Nada mudou."),
    onDragCancel: () => "Arraste cancelado. Nada mudou.",
  };
}
