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
import { rotuloDeBloco } from "./grade-utils";
import { PainelDaGrade } from "./painel-da-grade";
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
  const bloco = pendente.tamanho > 1 ? rotuloDeBloco(pendente.tamanho) : null;
  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        {...(permiteArraste ? { ...attributes, ...listeners } : {})}
        onClick={() => aoSelecionar(pendente)}
        aria-label={["Encaixar " + info.nome, info.detalhe, bloco].filter(Boolean).join(", ")}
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
          {bloco ? <Etiqueta className="mt-1">{bloco}</Etiqueta> : null}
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

/** As aulas sem horário. Sem nenhuma, o painel só fica onde serve de destino para o arraste. */
export function PainelBancada({
  projeto,
  idCenario,
  permiteArraste = true,
  emGaveta = false,
  aoSelecionarPendente,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  permiteArraste?: boolean;
  emGaveta?: boolean;
  aoSelecionarPendente: (pendente: BlocoPendente) => void;
}) {
  const pendentes = listarPendentesDoCenario(projeto, idCenario);
  const aulas = pendentes.reduce((soma, pendente) => soma + pendente.tamanho, 0);
  const { setNodeRef, isOver } = useDroppable({ id: "bancada", disabled: !permiteArraste });
  if (aulas === 0 && !permiteArraste) return null;
  return (
    <PainelDaGrade
      ref={setNodeRef}
      titulo="Bancada"
      aria-label="Bancada de não alocadas"
      emGaveta={emGaveta}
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
        <ul className={cn("divide-y divide-borda", emGaveta && "overflow-hidden rounded-lg border border-borda")}>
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
    </PainelDaGrade>
  );
}
