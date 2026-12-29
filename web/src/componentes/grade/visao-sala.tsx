"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { contar } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";
import { Seletor } from "../ui/seletor";
import { recortarEntidade, type PropsVisaoBase } from "./grade-utils";
import { TabelaSemana } from "./tabela-semana";

export function VisaoSala({ idSala, ...base }: PropsVisaoBase & { idSala: string | null }) {
  const { projeto, alocacoes, detalhes } = base;
  const recorte = recortarEntidade(projeto, alocacoes, "sala", idSala);
  const sala = projeto.entidades.salas.find((s) => s.id === recorte.id);
  const [turnoId, setTurnoId] = useState(() => recorte.alocacoes[0]?.idTurno ?? "");
  const turno = recorte.turnos.find((t) => t.id === turnoId) ?? recorte.turnos[0];
  if (!sala || !turno) {
    return (
      <div className="rounded-lg border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Selecione uma sala ou espaço para visualizar a grade.
      </div>
    );
  }
  const excessos = recorte.alocacoes.filter((a) => detalhes.get(a.id)?.excessoLotacao).length;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <Etiqueta variante="neutra" className="tabular-nums">
          {contar(sala.capacidade, "lugar", "lugares")}
        </Etiqueta>
        <Etiqueta variante="neutra" className="tabular-nums">
          {contar(recorte.alocacoes.length, "aula", "aulas")}
        </Etiqueta>
        {excessos > 0 ? (
          <Etiqueta variante="erro" className="tabular-nums">
            <AlertTriangle aria-hidden="true" size={12} />
            {contar(excessos, "aula acima", "aulas acima")} da lotação
          </Etiqueta>
        ) : null}
        {recorte.turnos.length > 1 ? (
          <Seletor
            id="turno-visao-sala"
            aria-label="Turno exibido"
            valor={turno.id}
            aoMudarValor={setTurnoId}
            opcoes={recorte.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
            className="ml-auto w-40 rounded-full border-borda px-4"
          />
        ) : null}
      </div>
      <TabelaSemana
        {...base}
        contexto="sala"
        turno={turno}
        aulas={recorte.alocacoes.filter((a) => a.idTurno === turno.id)}
        rotulo={`Grade da sala ${sala.nome}, turno ${turno.nome}`}
        legenda={`Grade semanal da sala ${sala.nome}, turno ${turno.nome}`}
        aposCartao={(aloc) => {
          const detalhe = detalhes.get(aloc.id);
          if (!detalhe) return null;
          return (
            <span
              className={
                detalhe.excessoLotacao
                  ? "flex items-center gap-1 px-1 text-[10px] font-semibold tabular-nums text-erro-texto"
                  : "px-1 text-[10px] tabular-nums text-tinta-auxiliar"
              }
            >
              {detalhe.excessoLotacao ? <AlertTriangle aria-hidden="true" size={11} /> : null}
              {detalhe.quantidadeAlunos}/{detalhe.capacidadeSala ?? "—"}
              <span className={base.compacta ? "sr-only" : undefined}>
                {" "}
                alunos{detalhe.excessoLotacao ? ", excesso" : ""}
              </span>
            </span>
          );
        }}
      />
    </div>
  );
}
