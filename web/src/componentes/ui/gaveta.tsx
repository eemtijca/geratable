"use client";

import type { ReactNode } from "react";
import { Drawer } from "@base-ui/react/drawer";
import { X } from "lucide-react";
import { useTelaPequena } from "./midia";
import { cn } from "./utilitarios";

export interface GavetaProps {
  aberto?: boolean;
  aoFechar: () => void;
  titulo: string;
  descricao?: string;
  /** No celular, sobe do pé da tela e deixa à vista o que está atrás, em vez de ocupar a tela toda. */
  folha?: boolean;
  children: ReactNode;
}

export function Gaveta({ aberto = true, aoFechar, titulo, descricao, folha = false, children }: GavetaProps) {
  const deBaixo = useTelaPequena() && folha;
  return (
    <Drawer.Root
      open={aberto}
      onOpenChange={(valor) => (valor ? undefined : aoFechar())}
      swipeDirection={deBaixo ? "down" : "right"}
    >
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-40 bg-tinta/60" />
        <Drawer.Viewport className={cn("fixed inset-0 z-50 flex justify-end", deBaixo && "flex-col")}>
          <Drawer.Popup
            className={cn(
              "flex w-full flex-col border-borda bg-painel shadow-overlay",
              deBaixo ? "max-h-[88dvh] rounded-t-xl border" : "h-dvh border-l sm:max-w-xl",
            )}
          >
            <Drawer.Content className="flex min-h-0 flex-1 flex-col">
              {deBaixo ? (
                <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-borda" aria-hidden="true" />
              ) : null}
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
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-transparent bg-secundaria text-tinta-secundaria hover:bg-borda hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-11 toque:w-11"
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
