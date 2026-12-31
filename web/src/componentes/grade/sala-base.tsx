import { DoorOpen } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { Etiqueta } from "../ui/etiqueta";

/** A sala da turma, dita uma vez: nas aulas aparece só a sala que foge dela. */
export function SalaBase({ projeto, idTurma }: { projeto: ProjetoGrade; idTurma: string }) {
  const idSala = projeto.entidades.turmas.find((turma) => turma.id === idTurma)?.idSalaBase;
  const sala = projeto.entidades.salas.find((item) => item.id === idSala);
  if (!sala) return null;
  return (
    <Etiqueta>
      <DoorOpen aria-hidden="true" size={13} />
      <span className="sr-only">Sala base: </span>
      {sala.nome}
    </Etiqueta>
  );
}
