"use client";

import type { FormEvent, ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Trash2, X } from "lucide-react";
import { Botao } from "./botao";
import { cn } from "./utilitarios";

const LARGURAS = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
} as const;

export interface DialogoProps {
  aberto?: boolean;
  aoFechar: () => void;
  titulo: string;
  descricao?: string;
  children?: ReactNode;
  largura?: keyof typeof LARGURAS;
  /** Ação principal, pelo botão ou pela tecla Enter. Sem ela, o diálogo só mostra e se fecha pelo X. */
  aoConfirmar?: () => void;
  confirmar?: string;
  bloqueado?: boolean;
  perigo?: boolean;
  /** Presente quando o diálogo edita algo que pode ser excluído. */
  aoExcluir?: () => void;
  /** Por que a ação não foi feita. Fica fora da área rolável, junto do botão que a disparou. */
  erro?: string | null;
}

export function Dialogo({
  aberto = true,
  aoFechar,
  titulo,
  descricao,
  children,
  largura = "md",
  aoConfirmar,
  confirmar = "Salvar",
  bloqueado,
  perigo,
  aoExcluir,
  erro,
}: DialogoProps) {
  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    evento.stopPropagation();
    if (!bloqueado) aoConfirmar?.();
  };
  return (
    <Dialog.Root open={aberto} onOpenChange={(valor) => (valor ? undefined : aoFechar())}>
      <Dialog.Portal>
        {/* Aberto de dentro de uma gaveta, o diálogo também a escurece. */}
        <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-tinta/60" />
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
          <form noValidate onSubmit={enviar} className="flex min-h-0 flex-1 flex-col">
            {children ? (
              <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
            ) : null}
            {erro ? (
              <p role="alert" className="border-t border-erro-texto/40 bg-erro-fundo px-4 py-2 text-xs text-erro-texto">
                {erro}
              </p>
            ) : null}
            {aoConfirmar ? (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-borda bg-papel px-4 py-3">
                {aoExcluir ? (
                  <Botao variante="discreto" onClick={aoExcluir} className="-ml-2 mr-auto px-3">
                    <Trash2 aria-hidden="true" size={15} />
                    Excluir
                  </Botao>
                ) : null}
                <Botao onClick={aoFechar}>Cancelar</Botao>
                <Botao type="submit" variante={perigo ? "perigo" : "primario"} disabled={bloqueado}>
                  {confirmar}
                </Botao>
              </div>
            ) : null}
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
