import type { ComponentProps } from "react";
import { cn } from "./utilitarios";

/** Área com rolagem própria. Recebe o foco, para rolar também pelo teclado, e por isso precisa de um nome. */
export function Rolagem({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="region"
      tabIndex={0}
      className={cn(
        "rolagem-fina overflow-auto rounded-lg border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco",
        className,
      )}
      {...props}
    />
  );
}
