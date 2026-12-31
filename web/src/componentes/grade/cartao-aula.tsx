"use client";

import type { ComponentProps } from "react";
import { useDraggable } from "@dnd-kit/core";
import { Lock } from "lucide-react";
import type { AulaNaGrade } from "../../dominio/gradeAnalise";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import { useInterfaceGrade, type VisaoGrade } from "../../estado/interface-grade";
import { cn } from "../ui/utilitarios";
import { useLevada, type Arrastavel } from "./arraste";
import { descreverAula, posicaoCurta, rotularAula } from "./grade-utils";

interface CartaoAulaProps extends ComponentProps<"button"> {
  aula: AulaNaGrade;
  visao: VisaoGrade;
  compacto?: boolean;
  /** Sala que a visão já informa no topo: no cartão aparece só a que foge dela. */
  idSalaBase?: string;
  /** A aula do tempo de cima, quando esta a continua: o bloco se emenda e só diz a sala, se ela mudou. */
  acima?: AulaNaGrade;
  /** Segue no tempo de baixo. */
  continuaAbaixo?: boolean;
}

/** Bloco na cor da disciplina. O texto usa o par da mesma cor, com contraste garantido pela paleta. */
export function CartaoAula({
  aula,
  visao,
  compacto = false,
  idSalaBase,
  acima,
  continuaAbaixo = false,
  className,
  ...props
}: CartaoAulaProps) {
  const destacada = useInterfaceGrade(({ destaque }) => destaque?.idAlocacao === aula.id);
  const mostrarMudancas = useInterfaceGrade(({ destacarAlteracoes }) => destacarAlteracoes);
  const { disciplina, travada } = aula;
  const { fundo, texto } = coresDisciplinaParaFundo(disciplina.corHex);
  const origem = mostrarMudancas ? aula.mudanca?.origem : undefined;
  const completa = descreverAula([aula], visao);
  const { quem, onde } = descreverAula([aula], visao, compacto);
  const salaDita = acima ? aula.idSala === acima.idSala : idSalaBase !== undefined && aula.idSala === idSalaBase;
  const partes = [disciplina.nome, completa.quem, completa.onde];
  return (
    <button
      type="button"
      title={partes.join(", ")}
      aria-label={rotularAula(partes, travada, origem)}
      data-aula-destacada={destacada || undefined}
      className={cn(
        "relative flex w-full min-w-0 flex-1 flex-col items-stretch rounded-bloco border border-transparent px-1.5 py-1.5 text-left leading-tight hover:border-current/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
        acima && "rounded-t-none",
        continuaAbaixo && "rounded-b-none",
        destacada && "z-10 ring-2 ring-foco ring-offset-1",
        className,
      )}
      style={{ backgroundColor: fundo, color: texto }}
      {...props}
    >
      {acima ? null : (
        <>
          <span
            className={cn(
              "min-w-0 text-xs font-bold leading-tight tracking-tight",
              compacto ? "truncate" : "line-clamp-2 break-words",
            )}
          >
            {compacto ? disciplina.sigla : disciplina.nome}
          </span>
          <span
            className={cn(
              "text-[11px] leading-tight",
              compacto && (visao === "professor" || visao === "sala") ? "line-clamp-2 break-words" : "truncate",
            )}
          >
            {quem}
          </span>
        </>
      )}
      {compacto || salaDita ? null : (
        <span className={cn("text-[11px] leading-tight", acima ? "line-clamp-2 break-words" : "truncate")}>{onde}</span>
      )}
      {origem && !acima ? (
        <span className="mt-0.5 w-fit max-w-full truncate rounded-sm bg-painel px-1 text-[10px] font-semibold leading-4 text-atencao-texto">
          De: {posicaoCurta(origem)}
        </span>
      ) : null}
      {travada ? <Lock aria-hidden="true" size={12} className="absolute bottom-1.5 right-1.5" /> : null}
    </button>
  );
}

/** Aula travada não sai do lugar: só abre. */
export function CartaoArrastavel({ className, ...props }: CartaoAulaProps) {
  const { aula } = props;
  const levada = useLevada(aula.id);
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `aula:${aula.id}`,
    data: { aula } satisfies Arrastavel,
    attributes: { roleDescription: "aula arrastável" },
    disabled: aula.travada,
  });
  return (
    <CartaoAula
      ref={setNodeRef}
      className={cn(
        "touch-manipulation select-none [-webkit-touch-callout:none]",
        levada && "opacity-40",
        className,
      )}
      {...(aula.travada ? {} : { ...attributes, ...listeners })}
      {...props}
    />
  );
}
