"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./utilitarios";

const VARIANTES = {
  sucesso: "border-valido-texto/40 bg-valido-fundo text-valido-texto",
  info: "border-info-texto/40 bg-info-fundo text-info-texto",
  atencao: "border-atencao-texto/40 bg-atencao-fundo text-atencao-texto",
  erro: "border-erro-texto/40 bg-erro-fundo text-erro-texto",
} as const;

const PERMANENCIA_MS = 6000;

export interface AvisoProps {
  tipo: keyof typeof VARIANTES;
  children: ReactNode;
  aoFechar: () => void;
  aoDesfazer?: () => void;
  /** Fixo no pé da tela também no computador: o retorno de um atalho que vale em qualquer área. */
  flutuante?: boolean;
  className?: string;
}

/**
 * Retorno de uma ação da página. Em telas de toque o aviso fica fixo no pé da tela:
 * o botão que o disparou costuma estar várias telas abaixo do topo, e uma faixa no fluxo
 * deslocaria o conteúdo sob o dedo. Fixo, o de sucesso sai sozinho; os demais esperam o fechamento.
 * Cada mensagem precisa de uma `key` própria, para o tempo contar de novo mesmo se o texto se repetir.
 */
export function Aviso({ tipo, children, aoFechar, aoDesfazer, flutuante = false, className }: AvisoProps) {
  const fecharSozinho = useEffectEvent(() => aoFechar());

  useEffect(() => {
    if (tipo !== "sucesso") return;
    if (!flutuante && !window.matchMedia("(pointer: coarse), (width < 48rem)").matches) return;
    const temporizador = window.setTimeout(() => fecharSozinho(), PERMANENCIA_MS);
    return () => window.clearTimeout(temporizador);
  }, [tipo, flutuante]);

  const urgente = tipo === "erro" || tipo === "atencao";
  return (
    <div
      role={urgente ? "alert" : "status"}
      className={cn(
        "flex items-start justify-between gap-2 rounded-md border px-3 py-2 text-xs",
        "toque:fixed toque:inset-x-3 toque:bottom-[calc(var(--altura-nav)+var(--altura-convite)+0.5rem)] toque:z-30 toque:items-center toque:text-[13px] toque:md:left-auto toque:md:w-96",
        flutuante && "fixed bottom-[calc(var(--altura-convite)+0.5rem)] right-3 z-30 md:w-96",
        VARIANTES[tipo],
        className,
      )}
    >
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {aoDesfazer ? (
        <button
          type="button"
          onClick={aoDesfazer}
          className="-my-1 inline-flex h-7 shrink-0 items-center rounded-full bg-painel px-3 font-semibold hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-foco toque:h-10"
        >
          Desfazer
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Fechar aviso"
        onClick={aoFechar}
        className="-my-1 -mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-painel/60 focus-visible:outline-2 focus-visible:outline-foco toque:size-10"
      >
        <X aria-hidden="true" size={14} />
      </button>
    </div>
  );
}

type Conteudo = Pick<AvisoProps, "tipo" | "aoDesfazer"> & { conteudo: ReactNode };

/** Retorno único de uma tela: a mensagem nova substitui a anterior, seja ela sucesso ou erro. */
export function useAviso(aparencia: Pick<AvisoProps, "className" | "flutuante"> = {}) {
  const [atual, setAtual] = useState<(Conteudo & { vez: number }) | null>(null);
  const vez = useRef(0);
  const avisar = useCallback((tipo: AvisoProps["tipo"], conteudo: ReactNode, aoDesfazer?: () => void) => {
    vez.current += 1;
    setAtual({ tipo, conteudo, aoDesfazer, vez: vez.current });
  }, []);
  const limparAviso = useCallback(() => setAtual(null), []);
  const aviso = atual ? (
    <Aviso
      key={atual.vez}
      tipo={atual.tipo}
      aoFechar={limparAviso}
      aoDesfazer={atual.aoDesfazer}
      {...aparencia}
    >
      {atual.conteudo}
    </Aviso>
  ) : null;
  return { aviso, avisar, limparAviso };
}
