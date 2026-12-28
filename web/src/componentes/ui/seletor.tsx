"use client";

import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "./utilitarios";

export interface OpcaoSelecao {
  valor: string;
  rotulo: string;
  desabilitado?: boolean;
}

export interface SeletorProps {
  id?: string;
  valor: string;
  aoMudarValor: (valor: string) => void;
  opcoes: OpcaoSelecao[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaInvalid?: boolean;
  ariaDescribedby?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

export function Seletor({
  id,
  valor,
  aoMudarValor,
  opcoes,
  placeholder = "Selecione",
  disabled,
  className,
  ariaInvalid,
  ariaDescribedby,
  "aria-invalid": ariaInvalidNativo,
  "aria-describedby": ariaDescribedbyNativo,
}: SeletorProps) {
  const invalido = ariaInvalid ?? ariaInvalidNativo;
  const descrito = ariaDescribedby ?? ariaDescribedbyNativo;
  return (
    <Select.Root
      items={opcoes.map((o) => ({ value: o.valor, label: o.rotulo }))}
      value={valor || null}
      onValueChange={(novo) => {
        if (typeof novo === "string") aoMudarValor(novo);
      }}
      disabled={disabled}
    >
      <Select.Trigger
        id={id}
        aria-invalid={invalido || undefined}
        aria-describedby={descrito}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-borda-controle bg-painel px-2.5 text-left text-sm text-tinta hover:border-tinta-secundaria focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco disabled:cursor-not-allowed disabled:bg-secundaria disabled:text-tinta-auxiliar data-placeholder:text-tinta-auxiliar aria-invalid:border-erro-texto sm:h-9",
          className,
        )}
      >
        <Select.Value placeholder={placeholder} className="truncate" />
        <Select.Icon className="shrink-0 text-tinta-secundaria">
          <ChevronDown aria-hidden="true" size={16} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={4} collisionPadding={8} className="z-50">
          <Select.Popup className="max-h-72 min-w-[var(--anchor-width)] overflow-y-auto rounded-md border border-borda bg-painel p-1 shadow-overlay focus-visible:outline-2 focus-visible:outline-foco">
            <Select.List>
              {opcoes.map((opcao) => (
                <Select.Item
                  key={opcao.valor}
                  value={opcao.valor}
                  disabled={opcao.desabilitado}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-tinta data-disabled:cursor-not-allowed data-disabled:text-tinta-auxiliar data-highlighted:bg-marca-tinta data-selected:text-marca-texto data-selected:font-semibold focus-visible:outline-2 focus-visible:outline-foco"
                >
                  <Select.ItemIndicator className="inline-flex w-4 shrink-0 text-marca-texto">
                    <Check aria-hidden="true" size={14} />
                  </Select.ItemIndicator>
                  <Select.ItemText>{opcao.rotulo}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
