"use client";

import { Etiqueta } from "../ui/etiqueta";
import { recortarEntidade, type PropsVisaoBase } from "./grade-utils";
import { SalaBase } from "./sala-base";
import { TabelaSemana } from "./tabela-semana";

export function VisaoTurma({ idTurma, ...base }: PropsVisaoBase & { idTurma: string | null }) {
  const { projeto, alocacoes } = base;
  const recorte = recortarEntidade(projeto, alocacoes, "turma", idTurma);
  const turma = projeto.entidades.turmas.find((t) => t.id === recorte.id);
  const turno = recorte.turnos[0];
  if (!turma || !turno) {
    return (
      <div className="rounded-lg border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Nenhuma turma cadastrada.
      </div>
    );
  }
  const pai = turma.idTurmaPai ? projeto.entidades.turmas.find((t) => t.id === turma.idTurmaPai) : undefined;
  const subgrupos = projeto.entidades.turmas.filter((t) => t.idTurmaPai === turma.id);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1 empty:hidden">
        <SalaBase projeto={projeto} idTurma={turma.id} />
        {pai ? <Etiqueta>Subgrupo de {pai.nome}</Etiqueta> : null}
        {subgrupos.length > 0 ? <Etiqueta>Subgrupos: {subgrupos.map((s) => s.nome).join(", ")}</Etiqueta> : null}
      </div>
      <TabelaSemana
        {...base}
        contexto="turma"
        turno={turno}
        aulas={recorte.alocacoes}
        {...(turma.idSalaBase ? { idSalaPadrao: turma.idSalaBase } : {})}
        rotulo={`Grade da turma ${turma.nome}`}
        legenda={`Grade semanal da turma ${turma.nome}, turno ${turno.nome}`}
      />
    </div>
  );
}
