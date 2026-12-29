"use client";

import { useDraggable } from "@dnd-kit/core";
import { ArrowRightLeft, Lock } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Alocacao } from "../../contratos/resultado";
import type { DetalheAlocacao } from "../../dominio/gradeAnalise";
import { cn } from "../ui/utilitarios";
import type { ContextoCartao } from "./grade-utils";

export interface CartaoAulaProps {
  projeto: ProjetoGrade;
  alocacao: Alocacao;
  detalhe: DetalheAlocacao;
  contexto: ContextoCartao;
  travada?: boolean;
  movidaDe?: string;
  destacado?: boolean;
  arrastando?: boolean;
  aoAbrir?: () => void;
  className?: string;
  compacto?: boolean;
}

function ConteudoCartao({
  detalhe,
  contexto,
  travada,
  movidaDe,
  destacado,
  compacto = false,
}: {
  detalhe: DetalheAlocacao;
  contexto: ContextoCartao;
  travada?: boolean;
  movidaDe?: string;
  destacado?: boolean;
  compacto?: boolean;
}) {
  const linhaSecundaria =
    contexto === "turma"
      ? detalhe.nomesProfessores.join(", ")
      : contexto === "professor"
        ? detalhe.nomesTurmas.join(", ")
        : contexto === "sala"
          ? `${detalhe.nomesTurmas.join(", ")} · ${detalhe.nomesProfessores.join(", ")}`
          : detalhe.nomesProfessores.join(", ");
  const detalhes = `${linhaSecundaria || "Sem docente"} · ${detalhe.nomeSala}`;
  return (
    <span
      title={`${detalhe.nomeDisciplina} — ${detalhes}`}
      className={cn(
        "flex min-w-0 flex-1 flex-col gap-0.5 border-l-4 py-1 pl-1.5 pr-1 text-left",
        destacado && "rounded-sm ring-2 ring-foco",
      )}
      style={{ borderLeftColor: detalhe.corTextoDisciplina }}
    >
      <span className="flex items-center gap-1">
        <span
          className="max-w-full shrink-0 truncate rounded-sm border border-transparent px-1 py-0.5 text-[10px] font-semibold leading-none"
          style={{ backgroundColor: detalhe.corDisciplina, color: detalhe.corTextoDisciplina }}
        >
          {detalhe.siglaDisciplina}
        </span>
        <span className={cn("min-w-0 flex-1 truncate font-semibold text-tinta", compacto ? "text-[11px]" : "text-xs")}>
          {detalhe.nomeDisciplina}
        </span>
        {travada ? (
          <Lock aria-label="Aula travada" className="shrink-0 text-tinta-secundaria" size={12} />
        ) : null}
      </span>
      {!compacto ? (
        <span className="truncate text-[11px] leading-tight text-tinta-secundaria">{detalhes}</span>
      ) : (
        <span className="truncate text-[10px] leading-tight text-tinta-secundaria">
          {contexto === "professor" ? detalhe.nomesTurmas.join(", ") : linhaSecundaria}
        </span>
      )}
      {movidaDe && !compacto ? (
        <span className="truncate text-[10px] font-medium leading-tight text-atencao-texto">
          De: {movidaDe}
        </span>
      ) : null}
    </span>
  );
}

export function CartaoAulaEstatico(props: CartaoAulaProps) {
  const { detalhe, contexto, travada, movidaDe, destacado, aoAbrir, className, compacto } = props;
  const Elemento = aoAbrir ? "button" : "div";
  return (
    <Elemento
      {...(aoAbrir
        ? {
            type: "button" as const,
            onClick: aoAbrir,
            "aria-label": `${detalhe.nomeDisciplina}, ${detalhe.nomesTurmas.join(", ")}, ${detalhe.nomesProfessores.join(", ")}, ${detalhe.nomeSala}. Abrir ações da aula.`,
          }
        : {})}
      data-aula-destacada={destacado || undefined}
      className={cn(
        "flex w-full min-w-0 items-stretch rounded-md border border-borda bg-painel text-left hover:border-borda-controle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
        className,
      )}
    >
      <ConteudoCartao
        detalhe={detalhe}
        contexto={contexto}
        travada={travada}
        movidaDe={movidaDe}
        destacado={destacado}
        compacto={compacto}
      />
    </Elemento>
  );
}

export function CartaoAulaArrastavel({
  alocacao,
  detalhe,
  contexto,
  travada,
  movidaDe,
  destacado,
  aoAbrir,
  className,
  compacto,
}: CartaoAulaProps & { compacto?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `aloc:${alocacao.id}`,
    data: { tipo: "alocacao", idAlocacao: alocacao.id },
    attributes: { roleDescription: "aula arrastável" },
  });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={(evento) => {
        evento.stopPropagation();
        aoAbrir?.();
      }}
      aria-label={`${detalhe.nomeDisciplina}, ${detalhe.nomesTurmas.join(", ")}, ${detalhe.nomesProfessores.join(", ")}, ${detalhe.nomeSala}${travada ? ", travada" : ""}. Clique para abrir as ações da aula.`}
      data-aula-destacada={destacado || undefined}
      className={cn(
        "flex w-full min-w-0 touch-manipulation items-stretch rounded-md border border-borda bg-painel text-left select-none [-webkit-touch-callout:none] hover:border-borda-controle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
        isDragging && "opacity-40",
        className,
      )}
    >
      <ConteudoCartao
        detalhe={detalhe}
        contexto={contexto}
        travada={travada}
        movidaDe={movidaDe}
        destacado={destacado}
        compacto={compacto}
      />
    </button>
  );
}

export function MarcaMovida({ movidaDe }: { movidaDe: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-1.5 py-0.5 text-[10px] font-medium text-atencao-texto">
      <ArrowRightLeft aria-hidden="true" size={11} />
      De: {movidaDe}
    </span>
  );
}
