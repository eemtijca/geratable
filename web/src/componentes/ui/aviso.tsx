"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { limparAviso, useAviso, type Aviso } from "../../estado/aviso";
import { cn } from "./utilitarios";

const CORES: Record<Aviso["tipo"], string> = {
  sucesso: "border-valido-texto/40 bg-valido-fundo text-valido-texto",
  atencao: "border-atencao-texto/40 bg-atencao-fundo text-atencao-texto",
  erro: "border-erro-texto/40 bg-erro-fundo text-erro-texto",
};

const PERMANENCIA_MS = 6000;

/**
 * O retorno das ações, fixo ao pé da tela: o botão que o disparou costuma estar várias telas abaixo do topo, e
 * uma faixa no fluxo deslocaria o conteúdo sob o dedo. O de sucesso sai sozinho; o de erro, ao trocar de página;
 * o de atenção conta uma consequência da edição e espera ser lido.
 */
export function AvisoDoAplicativo() {
  const { aviso, vez } = useAviso();
  const pagina = usePathname();

  useEffect(() => {
    if (aviso?.tipo !== "sucesso") return;
    const temporizador = window.setTimeout(limparAviso, PERMANENCIA_MS);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  useEffect(
    () => () => {
      if (useAviso.getState().aviso?.tipo === "erro") limparAviso();
    },
    [pagina],
  );

  if (!aviso) return null;
  const { tipo, texto, detalhes, aoDesfazer } = aviso;
  return (
    <div
      key={vez}
      role={tipo === "sucesso" ? "status" : "alert"}
      className={cn(
        "fixed inset-x-3 bottom-[calc(var(--altura-convite)+0.5rem)] z-30 flex items-start gap-2 rounded-md border px-3 py-2 text-[13px] md:left-auto md:w-96",
        CORES[tipo],
      )}
    >
      {/* O botão fica na linha de um texto curto e desce quando ele é longo. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-2 gap-y-1">
        <div className="rolagem-fina max-h-[40dvh] min-w-0 flex-auto overflow-y-auto break-words toque:py-1.5">
          {texto}
          {detalhes?.length ? (
            <ul className="mt-1 list-outside list-disc pl-4 text-xs">
              {detalhes.map((detalhe) => (
                <li key={detalhe}>{detalhe}</li>
              ))}
            </ul>
          ) : null}
        </div>
        {aoDesfazer ? (
          <button
            type="button"
            onClick={aoDesfazer}
            className="-my-1 inline-flex h-7 items-center rounded-full bg-painel px-3 font-semibold hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-foco toque:h-10"
          >
            Desfazer
          </button>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Fechar aviso"
        onClick={limparAviso}
        className="-my-1 -mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-painel/60 focus-visible:outline-2 focus-visible:outline-foco toque:size-10"
      >
        <X aria-hidden="true" size={14} />
      </button>
    </div>
  );
}
