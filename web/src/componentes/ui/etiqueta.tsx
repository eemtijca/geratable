import type { ComponentProps, CSSProperties } from "react";
import { cn } from "./utilitarios";

type VarianteEtiqueta = "neutra" | "marca" | "valida" | "atencao" | "erro" | "info" | "disciplina";

const VARIANTES: Record<VarianteEtiqueta, string> = {
  neutra: "border-borda bg-secundaria text-tinta-secundaria",
  marca: "border-marca bg-marca-tinta text-marca-texto",
  valida: "border-valido-texto/40 bg-valido-fundo text-valido-texto",
  atencao: "border-atencao-texto/40 bg-atencao-fundo text-atencao-texto",
  erro: "border-erro-texto/40 bg-erro-fundo text-erro-texto",
  info: "border-info-texto/40 bg-info-fundo text-info-texto",
  disciplina: "border-transparent",
};

export interface EtiquetaProps extends ComponentProps<"span"> {
  variante?: VarianteEtiqueta;
  fundo?: string;
  texto?: string;
}

export function Etiqueta({
  variante = "neutra",
  fundo,
  texto,
  className,
  style,
  ...props
}: EtiquetaProps) {
  const estilo: CSSProperties | undefined =
    variante === "disciplina" && fundo && texto
      ? { backgroundColor: fundo, color: texto, ...style }
      : style;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 truncate rounded-sm border px-1.5 py-0.5 text-xs font-medium leading-4",
        VARIANTES[variante],
        className,
      )}
      style={estilo}
      {...props}
    />
  );
}
