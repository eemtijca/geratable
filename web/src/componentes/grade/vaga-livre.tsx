"use client";

import type { ReactNode } from "react";
import type { SlotGrade } from "../../dominio/tipos";
import { cn } from "../ui/utilitarios";

/** Horário sem aula. Vira botão quando há aula na bancada que pode ocupá-lo. */
export function VagaLivre({
  slot,
  descricao,
  aoVerVaga,
  className,
  children = "Livre",
}: {
  slot: SlotGrade;
  descricao: string;
  aoVerVaga?: (slot: SlotGrade) => void;
  className?: string;
  children?: ReactNode;
}) {
  const classe = cn(
    "flex w-full min-w-0 flex-1 flex-col items-start gap-1 rounded-bloco border border-dashed border-borda px-1.5 py-1.5 text-left text-[11px] font-medium leading-tight text-tinta-auxiliar",
    className,
  );
  if (!aoVerVaga) return <div className={classe}>{children}</div>;
  return (
    <button
      type="button"
      onClick={() => aoVerVaga(slot)}
      aria-label={`Livre, ${descricao}. Ver o que cabe.`}
      className={cn(
        classe,
        "hover:border-marca hover:bg-marca-tinta/50 hover:text-marca-texto focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
      )}
    >
      {children}
    </button>
  );
}
