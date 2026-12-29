"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { GripVertical, Inbox, MapPin } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { BlocoPendente } from "../../dominio/gradeBlocos";
import { listarPendentesDoCenario } from "../../dominio/grade";
import { cn } from "../ui/utilitarios";

function rotuloEvento(projeto: ProjetoGrade, idEvento: string): { titulo: string; detalhe: string } {
  const evento = projeto.matrizCurricular.find((e) => e.id === idEvento);
  if (!evento) return { titulo: idEvento, detalhe: "" };
  const disciplina = projeto.entidades.disciplinas.find((d) => d.id === evento.idDisciplina);
  const turmas = evento.idTurmas
    .map((id) => projeto.entidades.turmas.find((t) => t.id === id)?.nome ?? id)
    .join(", ");
  return {
    titulo: `${disciplina?.sigla ?? "?"} · ${disciplina?.nome ?? evento.idDisciplina}`,
    detalhe: turmas,
  };
}

function ItemPendente({
  projeto,
  pendente,
  permiteArraste,
  aoSelecionar,
}: {
  projeto: ProjetoGrade;
  pendente: BlocoPendente;
  permiteArraste: boolean;
  aoSelecionar: (pendente: BlocoPendente) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `pendente:${pendente.id}`,
    data: { tipo: "pendente", pendente },
    attributes: { roleDescription: "bloco arrastável" },
    disabled: !permiteArraste,
  });
  const info = rotuloEvento(projeto, pendente.idEvento);
  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        {...(permiteArraste ? { ...attributes, ...listeners } : {})}
        onClick={() => aoSelecionar(pendente)}
        aria-label={`Alocar bloco pendente de ${info.titulo}, ${info.detalhe}, ${pendente.tamanho} aula(s).`}
        className={cn(
          "flex w-full items-start gap-2 rounded-md border border-borda bg-painel p-2 text-left hover:border-borda-controle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
          permiteArraste && "touch-manipulation select-none [-webkit-touch-callout:none]",
          isDragging && "opacity-40",
        )}
      >
        {permiteArraste ? (
          <GripVertical aria-hidden="true" size={15} className="mt-0.5 shrink-0 text-tinta-auxiliar" />
        ) : (
          <MapPin aria-hidden="true" size={15} className="mt-0.5 shrink-0 text-tinta-auxiliar" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold text-tinta">{info.titulo}</span>
          <span className="block truncate text-[11px] text-tinta-secundaria">{info.detalhe}</span>
          <span className="mt-1 inline-flex rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-1.5 py-0.5 text-[10px] font-semibold text-atencao-texto tabular-nums">
            Bloco de {pendente.tamanho} aula(s)
          </span>
        </span>
      </button>
    </li>
  );
}

export function PainelBancada({
  projeto,
  idCenario,
  permiteArraste = true,
  aoSelecionarPendente,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  permiteArraste?: boolean;
  aoSelecionarPendente: (pendente: BlocoPendente) => void;
}) {
  const pendentes = listarPendentesDoCenario(projeto, idCenario);
  const { setNodeRef, isOver } = useDroppable({ id: "bancada", disabled: !permiteArraste });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby="titulo-bancada"
      className={cn(
        "flex min-h-0 flex-col rounded-md border border-borda bg-papel",
        isOver && "ring-2 ring-foco ring-offset-1",
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-borda px-2.5 py-2">
        <h2 id="titulo-bancada" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
          <Inbox aria-hidden="true" size={14} />
          Bancada de não alocadas
        </h2>
        <span className="rounded-sm border border-borda bg-painel px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-tinta">
          {pendentes.length}
        </span>
      </div>
      <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto p-2">
        {pendentes.length === 0 ? (
          <p className="rounded-md border border-dashed border-borda bg-painel px-2.5 py-3 text-xs text-tinta-secundaria">
            Nenhuma aula fora da grade.{" "}
            {permiteArraste
              ? "Arraste uma aula para cá para retirá-la da grade."
              : "Para retirar uma aula, abra-a na grade e escolha “Enviar bloco para a bancada”."}
          </p>
        ) : (
          <>
            <p className="mb-2 text-[11px] text-tinta-secundaria">
              {permiteArraste
                ? "Arraste um bloco para a grade ou clique para escolher um destino."
                : "Toque em um bloco para escolher o destino."}
            </p>
            <ul className="flex flex-col gap-1.5">
              {pendentes.map((pendente) => (
                <ItemPendente
                  key={pendente.id}
                  projeto={projeto}
                  pendente={pendente}
                  permiteArraste={permiteArraste}
                  aoSelecionar={aoSelecionarPendente}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
