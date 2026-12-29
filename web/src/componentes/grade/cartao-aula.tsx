"use client";

import { useDraggable } from "@dnd-kit/core";
import { Lock } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Alocacao } from "../../contratos/resultado";
import type { DetalheAlocacao } from "../../dominio/gradeAnalise";
import { cn } from "../ui/utilitarios";
import { primeiroNome, type ContextoCartao } from "./grade-utils";

export interface CartaoAulaProps {
  projeto: ProjetoGrade;
  alocacao: Alocacao;
  detalhe: DetalheAlocacao;
  contexto: ContextoCartao;
  travada?: boolean;
  movidaDe?: string;
  destacado?: boolean;
  aoAbrir?: () => void;
  className?: string;
  compacto?: boolean;
  /** Sala que a visão já informa no topo: no cartão aparece só a que foge dela. */
  idSalaPadrao?: string;
  /** Continua a aula do tempo de cima: o bloco se emenda e não repete o texto. */
  continuaAcima?: boolean;
  /** Segue no tempo de baixo. */
  continuaAbaixo?: boolean;
}

/** Bloco na cor da disciplina. O texto usa o par da mesma cor, com contraste garantido pela paleta. */
const CLASSE_BLOCO =
  "relative flex w-full min-w-0 flex-1 flex-col items-stretch rounded-bloco border border-transparent px-1.5 py-1.5 text-left hover:border-current/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco";

function ConteudoCartao({
  detalhe,
  contexto,
  travada,
  movidaDe,
  compacto = false,
  idSalaPadrao,
  continuaAcima = false,
}: Pick<
  CartaoAulaProps,
  "detalhe" | "contexto" | "travada" | "movidaDe" | "compacto" | "idSalaPadrao" | "continuaAcima"
>) {
  const turmas = detalhe.nomesTurmas.join(", ");
  const nomesDocentes = compacto ? detalhe.nomesProfessores.map(primeiroNome) : detalhe.nomesProfessores;
  const docentes = nomesDocentes.join(", ") || "Sem docente";
  const principal = contexto === "professor" || contexto === "sala" ? turmas : docentes;
  const complemento = contexto === "sala" ? docentes : detalhe.nomeSala;
  const mostrarComplemento = !compacto && (contexto === "sala" || !idSalaPadrao || detalhe.idSala !== idSalaPadrao);
  const cadeado = travada ? (
    <Lock aria-hidden="true" size={12} className="absolute bottom-1.5 right-1.5" />
  ) : null;
  if (continuaAcima) return cadeado;
  return (
    <>
      <span
        className={cn(
          "min-w-0 font-bold leading-tight tracking-tight",
          compacto ? "truncate text-xs" : "line-clamp-2 break-words text-xs",
        )}
      >
        {compacto ? detalhe.siglaDisciplina : detalhe.nomeDisciplina}
      </span>
      <span className={cn("leading-tight", "text-[11px]", !compacto && "mt-0.5", compacto && (contexto === "professor" || contexto === "sala") ? "line-clamp-2 break-words" : "truncate")}>{principal}</span>
      {mostrarComplemento ? <span className="truncate text-[11px] leading-tight">{complemento}</span> : null}
      {movidaDe ? (
        <span className="mt-0.5 w-fit max-w-full truncate rounded-sm bg-painel px-1 text-[10px] font-semibold leading-4 text-atencao-texto">
          De: {movidaDe}
        </span>
      ) : null}
      {cadeado}
    </>
  );
}

function propsDoBloco({
  detalhe,
  contexto,
  travada,
  movidaDe,
  destacado,
  className,
  continuaAcima,
  continuaAbaixo,
}: CartaoAulaProps) {
  const docentes = detalhe.nomesProfessores.join(", ") || "sem docente";
  return {
    "aria-label": [
      detalhe.nomeDisciplina,
      detalhe.nomesTurmas.join(", "),
      docentes,
      detalhe.nomeSala,
      ...(travada ? ["travada"] : []),
      ...(movidaDe ? [`movida de ${movidaDe}`] : []),
    ].join(", ").concat(". Abrir ações da aula."),
    title: `${detalhe.nomeDisciplina} — ${contexto === "turma" ? docentes : detalhe.nomesTurmas.join(", ")} · ${detalhe.nomeSala}`,
    "data-aula-destacada": destacado || undefined,
    className: cn(
      CLASSE_BLOCO,
      continuaAcima && "rounded-t-none",
      continuaAbaixo && "rounded-b-none",
      destacado && "z-10 ring-2 ring-foco ring-offset-1",
      className,
    ),
    style: { backgroundColor: detalhe.corDisciplina, color: detalhe.corTextoDisciplina },
  };
}

export function CartaoAulaEstatico(props: CartaoAulaProps) {
  const { "aria-label": rotulo, ...bloco } = propsDoBloco(props);
  if (!props.aoAbrir) {
    return (
      <div {...bloco}>
        <ConteudoCartao {...props} />
      </div>
    );
  }
  return (
    <button type="button" onClick={props.aoAbrir} aria-label={rotulo} {...bloco}>
      <ConteudoCartao {...props} />
    </button>
  );
}

export function CartaoAulaArrastavel(props: CartaoAulaProps) {
  const { alocacao, aoAbrir, className } = props;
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
      {...propsDoBloco({
        ...props,
        className: cn(
          "touch-manipulation select-none [-webkit-touch-callout:none]",
          isDragging && "opacity-40",
          className,
        ),
      })}
    >
      <ConteudoCartao {...props} />
    </button>
  );
}
