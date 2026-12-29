"use client";

import type { CSSProperties, ReactNode } from "react";
import { useDroppable } from "@dnd-kit/core";
import { AlertTriangle, ArrowRightLeft, Check, Lock, X } from "lucide-react";
import type { SlotGrade } from "../../dominio/tipos";
import { cn } from "../ui/utilitarios";
import { chavePosicao, VISUAL_ESTADO, type ArrastoGrade } from "./grade-utils";

function IconeEstado({ estado }: { estado: "livre" | "aviso" | "troca" | "bloqueado" }) {
  if (estado === "livre") return <Check aria-hidden="true" size={11} />;
  if (estado === "aviso") return <AlertTriangle aria-hidden="true" size={11} />;
  if (estado === "troca") return <ArrowRightLeft aria-hidden="true" size={11} />;
  return <Lock aria-hidden="true" size={11} />;
}

export interface CelulaSlotProps {
  slot: SlotGrade;
  arrasto: ArrastoGrade | null;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
  idDroppable?: string;
  mostrarMarcador?: boolean;
}

export function CelulaSlot({
  slot,
  arrasto,
  children,
  className,
  style,
  onClick,
  idDroppable,
  mostrarMarcador = true,
}: CelulaSlotProps) {
  const chave = chavePosicao(slot);
  const { setNodeRef, isOver } = useDroppable({
    id: idDroppable ?? `slot:${chave}`,
    data: { tipo: "slot", slot },
  });
  const avaliacao = arrasto?.mapa.get(chave);
  const estado = avaliacao?.estado;
  const visual = estado ? VISUAL_ESTADO[estado] : null;
  const delta = avaliacao?.deltaPontuacao;
  return (
    <div
      ref={setNodeRef}
      data-slot-chave={chave}
      data-viabilidade-estado={estado}
      onClick={onClick}
      style={style}
      className={cn(
        "relative min-h-[52px] min-w-0 border-b border-r border-borda p-1 align-top transition-colors",
        className,
        arrasto && visual && visual.celula,
        arrasto && !visual && "bg-secundaria/40",
        isOver && "ring-2 ring-inset ring-foco",
      )}
    >
      {children}
      {arrasto && mostrarMarcador && estado && visual ? (
        <span
          className={cn(
            "pointer-events-none absolute right-1 top-1 z-10 inline-flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded-sm border px-1 py-0.5 text-[10px] font-semibold leading-none",
            visual.classe,
          )}
          title={avaliacao?.motivo}
        >
          <IconeEstado estado={estado} />
          <span className="truncate">{visual.rotulo}</span>
          {typeof delta === "number" && delta !== 0 ? (
            <span className="tabular-nums">{delta > 0 ? `+${delta}` : delta}</span>
          ) : null}
        </span>
      ) : null}
      {arrasto && !mostrarMarcador && estado && visual && avaliacao?.motivo ? (
        <span
          className="pointer-events-none absolute inset-x-1 bottom-1 z-10 truncate rounded-sm border border-erro-texto/40 bg-erro-fundo px-1 py-0.5 text-[10px] font-medium text-erro-texto"
          title={avaliacao.motivo}
        >
          <X aria-hidden="true" size={10} className="mr-0.5 inline" />
          {avaliacao.motivo}
        </span>
      ) : null}
    </div>
  );
}
