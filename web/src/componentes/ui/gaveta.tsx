"use client";

import type { ReactNode } from "react";
import { Drawer } from "@base-ui/react/drawer";
import { X } from "lucide-react";

export interface GavetaProps {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  titulo: string;
  descricao?: string;
  children: ReactNode;
}

export function Gaveta({ aberto, aoMudarAberto, titulo, descricao, children }: GavetaProps) {
  return (
    <Drawer.Root open={aberto} onOpenChange={(valor) => aoMudarAberto(valor)} swipeDirection="right">
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-40 bg-tinta/60" />
        <Drawer.Viewport className="fixed inset-0 z-50 flex justify-end">
          <Drawer.Popup className="flex h-dvh w-full flex-col border-l border-borda bg-painel shadow-overlay sm:max-w-xl">
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-borda px-4 py-3">
                <div className="min-w-0">
                  <Drawer.Title className="text-lg font-semibold tracking-tight text-tinta">{titulo}</Drawer.Title>
                  {descricao ? (
                    <Drawer.Description className="mt-1 text-xs text-tinta-secundaria">
                      {descricao}
                    </Drawer.Description>
                  ) : null}
                </div>
                <Drawer.Close
                  aria-label="Fechar painel"
                  className="inline-flex h-10 w-10 shrink-0 toque:h-11 toque:w-11 items-center justify-center rounded-full border border-transparent bg-secundaria text-tinta-secundaria hover:bg-borda hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                >
                  <X aria-hidden="true" size={18} />
                </Drawer.Close>
              </div>
              <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
