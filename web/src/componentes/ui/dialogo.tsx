"use client";

import type { ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { cn } from "./utilitarios";

const LARGURAS = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
} as const;

export interface DialogoProps {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  titulo: string;
  descricao?: string;
  children: ReactNode;
  rodape?: ReactNode;
  /** Falha da ação do rodapé. Fica fora da área rolável, junto do botão que a disparou. */
  erro?: string | null;
  largura?: keyof typeof LARGURAS;
}

export function Dialogo({
  aberto,
  aoMudarAberto,
  titulo,
  descricao,
  children,
  rodape,
  erro,
  largura = "md",
}: DialogoProps) {
  return (
    <Dialog.Root open={aberto} onOpenChange={(valor) => aoMudarAberto(valor)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-tinta/60" />
        <Dialog.Popup
          className={cn(
            "fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-borda bg-painel shadow-overlay",
            LARGURAS[largura],
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-borda px-4 py-3">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold tracking-tight text-tinta">{titulo}</Dialog.Title>
              {descricao ? (
                <Dialog.Description className="mt-1 text-xs text-tinta-secundaria">
                  {descricao}
                </Dialog.Description>
              ) : null}
            </div>
            <Dialog.Close
              aria-label="Fechar diálogo"
              className="inline-flex h-9 w-9 shrink-0 toque:h-11 toque:w-11 items-center justify-center rounded-full border border-transparent bg-secundaria text-tinta-secundaria hover:bg-borda hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
            >
              <X aria-hidden="true" size={18} />
            </Dialog.Close>
          </div>
          <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
          {erro ? (
            <p role="alert" className="border-t border-erro-texto/40 bg-erro-fundo px-4 py-2 text-xs text-erro-texto">
              {erro}
            </p>
          ) : null}
          {rodape ? (
            <div className="flex flex-wrap justify-end gap-2 border-t border-borda bg-papel px-4 py-3">
              {rodape}
            </div>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
