"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "../ui/utilitarios";

/** Painel ao lado da grade. Na gaveta, que já tem título e moldura, fica só o conteúdo. */
export function PainelDaGrade({
  titulo,
  resumo,
  emGaveta = false,
  className,
  children,
  ...props
}: ComponentProps<"section"> & { titulo: string; resumo?: ReactNode; emGaveta?: boolean }) {
  const idTitulo = useId();
  if (emGaveta) {
    return (
      <div className="flex flex-col gap-3">
        {resumo}
        {children}
      </div>
    );
  }
  return (
    <section
      aria-labelledby={props["aria-label"] ? undefined : idTitulo}
      className={cn("shrink-0 overflow-hidden rounded-lg border border-borda bg-painel", className)}
      {...props}
    >
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-borda px-4 py-2">
        <h2 id={idTitulo} className="text-[17px] font-semibold tracking-tight text-tinta">
          {titulo}
        </h2>
        {resumo}
      </div>
      {children}
    </section>
  );
}
