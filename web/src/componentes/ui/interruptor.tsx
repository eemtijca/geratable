"use client";

import { Switch } from "@base-ui/react/switch";

export interface InterruptorProps {
  id?: string;
  marcado: boolean;
  aoMudarMarcado: (marcado: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  ariaDescribedby?: string;
}

export function Interruptor({
  id,
  marcado,
  aoMudarMarcado,
  disabled,
  ariaLabel,
  ariaDescribedby,
}: InterruptorProps) {
  return (
    <Switch.Root
      id={id}
      checked={marcado}
      onCheckedChange={(novo) => aoMudarMarcado(novo)}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedby}
      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-borda-controle bg-secundaria p-0.5 data-checked:border-marca data-checked:bg-marca focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:cursor-not-allowed disabled:opacity-60 toque:before:absolute toque:before:-inset-x-1 toque:before:-inset-y-2.5 toque:before:content-['']"
    >
      <Switch.Thumb className="block h-4 w-4 rounded-full bg-painel transition-transform duration-100 data-checked:translate-x-5" />
    </Switch.Root>
  );
}
