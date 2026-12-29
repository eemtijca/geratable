"use client";

import type { ComponentProps, ReactNode } from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { cn } from "./utilitarios";

export interface BotaoDicaProps extends ComponentProps<"button"> {
  rotulo: string;
  children: ReactNode;
  tamanhoIcone?: "md" | "sm";
}

export function BotaoDica({
  rotulo,
  children,
  className,
  tamanhoIcone = "md",
  type = "button",
  ...props
}: BotaoDicaProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        type={type}
        aria-label={rotulo}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full border border-transparent text-tinta-secundaria hover:bg-secundaria hover:text-tinta disabled:cursor-not-allowed disabled:text-tinta-auxiliar focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
          tamanhoIcone === "md" ? "h-9 w-9 toque:h-10 toque:w-10" : "h-8 w-8 toque:h-10 toque:w-10",
          className,
        )}
        {...props}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} className="z-50">
          <Tooltip.Popup className="rounded-md border border-tinta bg-tinta px-2 py-1 text-xs text-white shadow-overlay">
            {rotulo}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
