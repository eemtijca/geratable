import type { ComponentProps, ReactNode } from "react";
import { cn } from "./utilitarios";

interface TabelaProps {
  legenda: string;
  legendaOculta?: boolean;
  children: ReactNode;
  className?: string;
  containerClassName?: string;
  /**
   * Sem largura para a tabela, exibe cada linha como cartão; as células usam `data-rotulo`,
   * `data-celula` e a variante `cartao:`.
   */
  emCartoes?: boolean;
}

export function ContainerTabela({
  legenda,
  legendaOculta = false,
  children,
  className,
  containerClassName,
  emCartoes = false,
}: TabelaProps) {
  return (
    <div
      className={cn(
        "rolagem-fina max-w-full overflow-x-auto rounded-md border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
        emCartoes && "@container/tabela",
        containerClassName,
      )}
      tabIndex={0}
      role="region"
      aria-label={legenda}
    >
      <table role="table" className={cn("w-full border-collapse text-sm", emCartoes && "tabela-cartoes", className)}>
        <caption className={legendaOculta ? "sr-only" : "border-b border-borda bg-papel px-3 py-2 text-left text-xs font-semibold text-tinta-secundaria"}>
          {legenda}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function CabecalhoTabela(props: ComponentProps<"thead">) {
  return <thead role="rowgroup" className="bg-papel text-left text-xs uppercase tracking-wide text-tinta-secundaria" {...props} />;
}

export function CelulaCabecalho({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="col"
      role="columnheader"
      className={cn(
        "sticky top-0 border-b border-borda bg-papel px-2.5 py-2 font-semibold",
        className,
      )}
      {...props}
    />
  );
}

export function LinhaTabela({ className, ...props }: ComponentProps<"tr">) {
  return <tr role="row" className={cn("border-b border-borda last:border-b-0 hover:bg-papel/70", className)} {...props} />;
}

export function CelulaTabela({ className, ...props }: ComponentProps<"td">) {
  return <td role="cell" className={cn("px-2.5 py-1.5 align-top text-tinta", className)} {...props} />;
}

export function CelulaCabecalhoLinha({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      scope="row"
      role="rowheader"
      className={cn("px-2.5 py-1.5 text-left align-top font-medium text-tinta", className)}
      {...props}
    />
  );
}

export function EstadoVazio({ titulo, descricao, acao }: { titulo: string; descricao: string; acao?: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-borda bg-painel px-4 py-6 text-center">
      <p className="text-sm font-semibold text-tinta">{titulo}</p>
      <p className="mx-auto mt-1 max-w-xl text-xs text-tinta-secundaria">{descricao}</p>
      {acao ? <div className="mt-4 flex justify-center">{acao}</div> : null}
    </div>
  );
}
