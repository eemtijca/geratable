"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { Gaveta } from "../ui/gaveta";
import { cn } from "../ui/utilitarios";

/** Painel ao lado da grade ou, com `aoFechar`, na gaveta que se abre por cima dela. */
export function PainelDaGrade({
  titulo,
  resumo,
  aoFechar,
  className,
  children,
  ...props
}: ComponentProps<"section"> & { titulo: string; resumo?: ReactNode; aoFechar?: () => void }) {
  const idTitulo = useId();
  if (aoFechar) {
    return (
      <Gaveta folha aoFechar={aoFechar} titulo={titulo}>
        <div className="flex flex-col gap-3">
          {resumo}
          {children}
        </div>
      </Gaveta>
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
