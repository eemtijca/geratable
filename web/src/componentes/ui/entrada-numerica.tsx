"use client";

import { useState, type ComponentProps } from "react";
import { Entrada } from "./entrada";

export interface EntradaNumericaProps
  extends Omit<ComponentProps<"input">, "type" | "value" | "min" | "max" | "onChange"> {
  valor: number | null | undefined;
  minimo: number;
  maximo: number;
  aoMudarValor: (valor: number) => void;
  /** Aceita fração; sem isso o campo é de números inteiros. */
  decimal?: boolean;
  /** Presente quando o campo é opcional: chamado ao apagar o conteúdo. */
  aoLimpar?: () => void;
}

/**
 * Número que pode ser apagado e redigitado. O texto intermediário fica só no campo, e ao perder o foco
 * aparece o valor que vale. Sem isso, trocar “3” por “5” pelo teclado do celular é impossível, porque
 * apagar o “3” é recusado. Fora da faixa vale o limite mais próximo: 300 em um campo de 1 a 180 é 180.
 */
export function EntradaNumerica({
  valor,
  minimo,
  maximo,
  aoMudarValor,
  aoLimpar,
  decimal = false,
  onBlur,
  "aria-invalid": invalidoExterno,
  ...props
}: EntradaNumericaProps) {
  const [texto, setTexto] = useState<string | null>(null);
  const ajustar = (numero: number) => Math.min(maximo, Math.max(minimo, decimal ? numero : Math.round(numero)));
  const ajustado = Boolean(texto) && Number(texto) !== ajustar(Number(texto));

  return (
    <Entrada
      {...props}
      type="number"
      inputMode={decimal ? "decimal" : "numeric"}
      min={minimo}
      max={maximo}
      step={decimal ? "any" : 1}
      value={texto ?? valor ?? ""}
      aria-invalid={invalidoExterno ?? (ajustado || undefined)}
      onChange={(evento) => {
        const digitado = evento.target.value.trim();
        setTexto(digitado);
        if (!digitado) {
          if (!evento.target.validity.badInput) aoLimpar?.();
          return;
        }
        const numero = ajustar(Number(digitado));
        if (numero !== valor) aoMudarValor(numero);
      }}
      onBlur={(evento) => {
        setTexto(null);
        onBlur?.(evento);
      }}
    />
  );
}
