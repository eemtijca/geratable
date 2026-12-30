import type { ComponentProps } from "react";
import { cn } from "./utilitarios";

type Variante = "primario" | "secundario" | "discreto" | "perigo";
type Tamanho = "sm" | "md" | "icone";

const VARIANTES: Record<Variante, string> = {
  primario:
    "border border-marca bg-marca text-white hover:bg-marca-hover active:bg-marca-texto disabled:border-borda disabled:bg-secundaria disabled:text-tinta-auxiliar",
  secundario:
    "border border-borda bg-painel text-tinta hover:border-borda-controle hover:bg-secundaria active:bg-borda/40 disabled:text-tinta-auxiliar disabled:hover:border-borda disabled:hover:bg-painel",
  discreto:
    "border border-transparent bg-transparent text-tinta-secundaria hover:bg-secundaria hover:text-tinta disabled:text-tinta-auxiliar",
  perigo:
    "border border-erro-texto bg-erro-texto text-white hover:bg-[#821f28] active:bg-[#6f1a22] disabled:border-borda disabled:bg-secundaria disabled:text-tinta-auxiliar",
};

const TAMANHOS: Record<Tamanho, string> = {
  sm: "h-9 gap-1.5 px-3.5 text-[13px] toque:h-10",
  md: "h-10 gap-2 px-4.5 text-sm toque:h-11",
  icone: "h-10 w-10 justify-center p-0 toque:h-11 toque:w-11",
};

export interface BotaoProps extends ComponentProps<"button"> {
  variante?: Variante;
  tamanho?: Tamanho;
}

/** A aparência de botão, que também serve ao link que é a ação da tela. */
export function classeBotao(variante: Variante = "secundario", tamanho: Tamanho = "md", className?: string): string {
  return cn(
    "inline-flex shrink-0 items-center justify-center rounded-full font-semibold transition-colors duration-100 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
    VARIANTES[variante],
    TAMANHOS[tamanho],
    className,
  );
}

export function Botao({ variante, tamanho, className, type = "button", ...props }: BotaoProps) {
  return <button type={type} className={classeBotao(variante, tamanho, className)} {...props} />;
}
