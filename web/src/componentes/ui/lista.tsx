import type { ComponentProps, ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "./utilitarios";

export function Lista({ rotulo, className, children }: { rotulo?: string; className?: string; children: ReactNode }) {
  return (
    <ul
      aria-label={rotulo}
      className={cn("divide-y divide-borda overflow-hidden rounded-lg border border-borda bg-painel", className)}
    >
      {children}
    </ul>
  );
}

/** No lugar de uma lista que ainda não tem itens. */
export function EstadoVazio({ titulo, descricao, acao }: { titulo: string; descricao?: string; acao?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-borda bg-painel px-4 py-6 text-center">
      <p className="text-sm font-semibold text-tinta">{titulo}</p>
      {descricao ? <p className="mx-auto mt-1 max-w-xl text-xs text-tinta-secundaria">{descricao}</p> : null}
      {acao ? <div className="mt-4 flex justify-center">{acao}</div> : null}
    </div>
  );
}

/** Linha que abre o item, ou leva a ele, ao toque, com a seta que avisa disso. `extra` é o que age sem abrir. */
export function LinhaQueAbre({
  acao,
  aoAbrir,
  atual,
  extra,
  className,
  children,
  ...props
}: Omit<ComponentProps<"li">, "onClick"> & {
  /** O que o toque faz, para leitores de tela: “Editar sala”. O nome do item vem do conteúdo da linha. */
  acao: string;
  aoAbrir: () => void;
  /** O item em uso, ou já aberto ao lado da lista. */
  atual?: boolean;
  extra?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1",
        atual ? "bg-marca-tinta" : "hover:bg-papel",
        className,
      )}
      {...props}
    >
      <button
        type="button"
        aria-current={atual || undefined}
        onClick={aoAbrir}
        className="flex min-h-11 min-w-48 flex-1 items-center gap-3 px-3 py-2 text-left text-sm text-tinta focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="sr-only">{acao} </span>
          {children}
        </span>
        <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-tinta-auxiliar" />
      </button>
      {extra ? <div className="flex w-full items-center gap-2 px-3 pb-2 sm:w-auto sm:pb-0 sm:pl-0">{extra}</div> : null}
    </li>
  );
}
