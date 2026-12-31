"use client";

import { Switch } from "@base-ui/react/switch";
import { cn } from "./utilitarios";

interface InterruptorProps {
  marcado: boolean;
  aoMudarMarcado: (marcado: boolean) => void;
  ariaLabel: string;
}

export function Interruptor({ marcado, aoMudarMarcado, ariaLabel }: InterruptorProps) {
  return (
    <Switch.Root
      checked={marcado}
      onCheckedChange={(novo) => aoMudarMarcado(novo)}
      aria-label={ariaLabel}
      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-borda-controle bg-secundaria p-0.5 data-checked:border-marca data-checked:bg-marca focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:before:absolute toque:before:-inset-x-1 toque:before:-inset-y-2.5 toque:before:content-['']"
    >
      <Switch.Thumb className="block h-4 w-4 rounded-full bg-painel transition-transform duration-100 data-checked:translate-x-5" />
    </Switch.Root>
  );
}

/** Uma escolha de sim ou não; a linha inteira é a área de toque. */
export function Opcao({
  rotulo,
  className,
  ...estado
}: { rotulo: string; className?: string } & Omit<InterruptorProps, "ariaLabel">) {
  return (
    <label className={cn("flex min-h-11 items-center justify-between gap-3 text-sm text-tinta", className)}>
      {rotulo}
      <Interruptor ariaLabel={rotulo} {...estado} />
    </label>
  );
}
