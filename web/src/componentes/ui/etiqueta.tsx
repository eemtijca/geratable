import type { ComponentProps, CSSProperties } from "react";
import { cn } from "./utilitarios";

type VarianteEtiqueta = "neutra" | "marca" | "valida" | "atencao" | "erro" | "info" | "disciplina";

const VARIANTES: Record<VarianteEtiqueta, string> = {
  neutra: "bg-secundaria text-tinta-secundaria",
  marca: "bg-marca-tinta text-marca-texto",
  valida: "bg-valido-fundo text-valido-texto",
  atencao: "bg-atencao-fundo text-atencao-texto",
  erro: "bg-erro-fundo text-erro-texto",
  info: "bg-info-fundo text-info-texto",
  disciplina: "",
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
        "inline-flex max-w-full items-center gap-1 truncate rounded-sm border border-transparent px-1.5 py-0.5 text-xs font-semibold leading-4",
        VARIANTES[variante],
        className,
      )}
      style={estilo}
      {...props}
    />
  );
}
