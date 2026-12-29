import type { ComponentProps } from "react";
import { cn } from "./utilitarios";

type Variante = "primario" | "secundario" | "discreto" | "perigo";
type Tamanho = "sm" | "md" | "icone";

const VARIANTES: Record<Variante, string> = {
  primario:
    "border border-marca bg-marca text-white hover:bg-marca-hover active:bg-marca-texto disabled:border-borda disabled:bg-secundaria disabled:text-tinta-auxiliar",
  secundario:
    "border border-borda-controle bg-painel text-tinta hover:bg-secundaria active:bg-borda/40 disabled:border-borda disabled:text-tinta-auxiliar",
  discreto:
    "border border-transparent bg-transparent text-tinta-secundaria hover:bg-secundaria hover:text-tinta disabled:text-tinta-auxiliar",
  perigo:
    "border border-erro-texto bg-erro-texto text-white hover:bg-[#821f28] active:bg-[#6f1a22] disabled:border-borda disabled:bg-secundaria disabled:text-tinta-auxiliar",
};

const TAMANHOS: Record<Tamanho, string> = {
  sm: "h-8 gap-1.5 px-2.5 text-xs toque:h-10",
  md: "h-9 gap-2 px-3 text-sm toque:h-11",
  icone: "h-9 w-9 justify-center p-0 toque:h-11 toque:w-11",
};

export interface BotaoProps extends ComponentProps<"button"> {
  variante?: Variante;
  tamanho?: Tamanho;
}

export function Botao({
  variante = "secundario",
  tamanho = "md",
  className,
  type = "button",
  ...props
}: BotaoProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md font-medium transition-colors duration-100 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
        VARIANTES[variante],
        TAMANHOS[tamanho],
        className,
      )}
      {...props}
    />
  );
}
