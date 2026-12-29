"use client";

import { useState, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { X } from "lucide-react";
import { cn } from "./utilitarios";

export interface PopoveroProps {
  gatilho: ReactNode;
  titulo: string;
  descricao?: string;
  children: ReactNode | ((fechar: () => void) => ReactNode);
  classNameGatilho?: string;
  largura?: string;
}

export function Popovero({
  gatilho,
  titulo,
  descricao,
  children,
  classNameGatilho,
  largura = "w-[min(92vw,26rem)]",
}: PopoveroProps) {
  const [aberto, setAberto] = useState(false);
  return (
    <Popover.Root open={aberto} onOpenChange={(valor) => setAberto(valor)}>
      <Popover.Trigger
        className={cn(
          "rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
          classNameGatilho,
        )}
      >
        {gatilho}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} collisionPadding={8} className="z-50">
          <Popover.Popup
            className={cn(
              "rolagem-fina max-h-[min(70dvh,34rem)] overflow-y-auto overscroll-contain rounded-lg border border-borda bg-painel p-3 shadow-overlay focus-visible:outline-2 focus-visible:outline-foco",
              largura,
            )}
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <Popover.Title className="text-sm font-semibold text-tinta">{titulo}</Popover.Title>
                {descricao ? (
                  <Popover.Description className="mt-0.5 text-xs text-tinta-secundaria">
                    {descricao}
                  </Popover.Description>
                ) : null}
              </div>
              <Popover.Close
                aria-label="Fechar edição rápida"
                className="inline-flex h-8 w-8 shrink-0 toque:h-10 toque:w-10 items-center justify-center rounded-full bg-secundaria text-tinta-secundaria hover:bg-borda hover:text-tinta focus-visible:outline-2 focus-visible:outline-foco"
              >
                <X aria-hidden="true" size={16} />
              </Popover.Close>
            </div>
            {typeof children === "function" ? children(() => setAberto(false)) : children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
