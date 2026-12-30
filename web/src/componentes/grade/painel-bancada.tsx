"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { AulaNaBancada } from "../../dominio/gradeAnalise";
import { contar, somar } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { cn } from "../ui/utilitarios";
import type { Arrastavel } from "./arraste";
import { rotuloDeBloco } from "./grade-utils";
import { PainelDaGrade } from "./painel-da-grade";
import { SiglaDisciplina } from "./sigla-disciplina";

/** Disciplina, turmas e professores de uma aula sem horário. */
export function DadosDaAula({ aula }: { aula: AulaNaBancada }) {
  const { disciplina, turmas, professores, tamanho } = aula;
  return (
    <>
      <SiglaDisciplina disciplina={disciplina} />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-semibold leading-snug">{disciplina.nome}</span>
        <span className="block break-words text-[13px] leading-snug text-tinta-auxiliar">
          {[...turmas, ...professores].map(({ nome }) => nome).join(", ")}
        </span>
        {tamanho > 1 ? <Etiqueta className="mt-1">{rotuloDeBloco(tamanho)}</Etiqueta> : null}
      </span>
    </>
  );
}

function LinhaPendente({ pendente, arrastavel, aoAbrir }: {
  pendente: AulaNaBancada;
  arrastavel: boolean;
  aoAbrir: () => void;
}) {
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: pendente.id,
    data: { pendente } satisfies Arrastavel,
    disabled: !arrastavel,
  });
  return (
    <LinhaQueAbre
      ref={setNodeRef}
      acao="Encaixar"
      aoAbrir={aoAbrir}
      className={cn(
        arrastavel && "touch-manipulation select-none [-webkit-touch-callout:none]",
        isDragging && "opacity-40",
      )}
      {...listeners}
    >
      <DadosDaAula aula={pendente} />
    </LinhaQueAbre>
  );
}

/** As aulas sem horário. Ao lado da grade, recebe também a aula que se arrasta para fora dela. */
export function PainelBancada({
  bancada,
  aoEscolher,
  aoLado = false,
  aoFechar,
}: {
  bancada: readonly AulaNaBancada[];
  aoEscolher: (pendente: AulaNaBancada) => void;
  aoLado?: boolean;
  aoFechar?: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "bancada", disabled: !aoLado });
  const aulas = somar(bancada, ({ tamanho }) => tamanho);
  if (aulas === 0 && !aoLado) return null;
  return (
    <PainelDaGrade
      ref={setNodeRef}
      titulo="Bancada"
      aria-label="Bancada de não alocadas"
      aoFechar={aoFechar}
      resumo={
        <p className="text-[13px] tabular-nums text-tinta-auxiliar">
          {aulas === 0 ? "vazia" : `${contar(aulas, "aula", "aulas")} para encaixar`}
        </p>
      }
      className={cn(isOver && "ring-2 ring-foco ring-offset-1")}
    >
      {aulas === 0 ? (
        <p className="px-4 py-3 text-sm text-tinta-secundaria">Arraste uma aula para cá para tirá-la da grade.</p>
      ) : (
        <Lista className={aoFechar ? undefined : "rounded-none border-0"}>
          {bancada.map((pendente) => (
            <LinhaPendente
              key={pendente.id}
              pendente={pendente}
              arrastavel={aoLado}
              aoAbrir={() => aoEscolher(pendente)}
            />
          ))}
        </Lista>
      )}
    </PainelDaGrade>
  );
}
