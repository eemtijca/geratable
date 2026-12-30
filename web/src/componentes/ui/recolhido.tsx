import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./utilitarios";

/** Detalhe que a maioria não precisa ver: o título diz o que há dentro, e o resumo, como está. */
export function Recolhido({
  titulo,
  resumo,
  aberto,
  className,
  children,
}: {
  titulo: ReactNode;
  resumo?: string;
  aberto?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details open={aberto} className={cn("group overflow-hidden rounded-lg border border-borda bg-painel", className)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-[15px] font-semibold text-tinta hover:bg-papel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
          {titulo}
          <span className="text-xs font-normal text-tinta-secundaria empty:hidden">{resumo}</span>
        </span>
        <ChevronDown aria-hidden="true" size={18} className="shrink-0 text-tinta-auxiliar group-open:rotate-180" />
      </summary>
      <div className="border-t border-borda">{children}</div>
    </details>
  );
}
