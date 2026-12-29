"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ChevronRight } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { BlocoPendente } from "../../dominio/gradeBlocos";
import { listarPendentesDoCenario } from "../../dominio/grade";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import { contar } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";
import { cn } from "../ui/utilitarios";
import { SiglaDisciplina } from "./sigla-disciplina";

export function descreverPendente(projeto: ProjetoGrade, idEvento: string) {
  const evento = projeto.matrizCurricular.find((e) => e.id === idEvento);
  const disciplina = projeto.entidades.disciplinas.find((d) => d.id === evento?.idDisciplina);
  const nomes = (ids: readonly string[], lista: readonly { id: string; nome: string }[]) =>
    ids.map((id) => lista.find((item) => item.id === id)?.nome ?? id).join(", ");
  const turmas = nomes(evento?.idTurmas ?? [], projeto.entidades.turmas);
  const docentes = nomes(evento?.idProfessores ?? [], projeto.entidades.professores);
  return {
    nome: disciplina?.nome ?? evento?.idDisciplina ?? idEvento,
    sigla: disciplina?.sigla ?? "?",
    cores: coresDisciplinaParaFundo(disciplina?.corHex ?? "#eef0ed"),
    detalhe: [turmas, docentes || "sem docente"].filter(Boolean).join(", "),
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
  const info = descreverPendente(projeto, pendente.idEvento);
  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        {...(permiteArraste ? { ...attributes, ...listeners } : {})}
        onClick={() => aoSelecionar(pendente)}
        aria-label={`Alocar bloco pendente de ${info.nome}, ${info.detalhe}, ${contar(pendente.tamanho, "aula", "aulas")}.`}
        className={cn(
          "flex min-h-[3.875rem] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco",
          permiteArraste && "touch-manipulation select-none [-webkit-touch-callout:none]",
          isDragging && "opacity-40",
        )}
      >
        <SiglaDisciplina sigla={info.sigla} fundo={info.cores.fundo} texto={info.cores.texto} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[15px] font-semibold leading-snug text-tinta">{info.nome}</span>
          <span className="block break-words text-[13px] leading-snug text-tinta-auxiliar">{info.detalhe}</span>
          {pendente.tamanho > 1 ? (
            <Etiqueta className="mt-1">
              {pendente.tamanho === 2 ? "aula dupla" : `${pendente.tamanho} tempos seguidos`}
            </Etiqueta>
          ) : null}
        </span>
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-secundaria text-tinta-secundaria"
        >
          <ChevronRight size={16} />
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
  const aulas = pendentes.reduce((soma, pendente) => soma + pendente.tamanho, 0);
  const { setNodeRef, isOver } = useDroppable({ id: "bancada", disabled: !permiteArraste });
  return (
    <section
      ref={setNodeRef}
      aria-label="Bancada de não alocadas"
      className={cn(
        "shrink-0 overflow-hidden rounded-lg border border-borda bg-painel",
        isOver && "ring-2 ring-foco ring-offset-1",
      )}
    >
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-borda px-4 py-2">
        <h2 className="text-[17px] font-semibold tracking-tight text-tinta">Bancada</h2>
        <p className="text-[13px] tabular-nums text-tinta-auxiliar">
          {aulas === 0 ? "vazia" : `${contar(aulas, "aula", "aulas")} para encaixar`}
        </p>
      </div>
      {pendentes.length === 0 ? (
        <p className="px-4 py-3.5 text-sm text-tinta-secundaria">
          {permiteArraste
            ? "Todas as aulas têm horário. Arraste uma para cá para tirá-la da grade."
            : "Todas as aulas têm horário. Para tirar uma da grade, toque nela e escolha “Tirar da grade”."}
        </p>
      ) : (
        <ul className="divide-y divide-borda">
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
      )}
    </section>
  );
}
