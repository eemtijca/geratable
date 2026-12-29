"use client";

import { useState } from "react";
import { Ban, Clock3, Star } from "lucide-react";
import { contar, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { resumirDocente, statusDisponibilidadeProfessor } from "../../dominio/gradeAnalise";
import { Etiqueta } from "../ui/etiqueta";
import { Seletor } from "../ui/seletor";
import { janelasDoDia, recortarEntidade, type PropsVisaoBase } from "./grade-utils";
import { TabelaSemana } from "./tabela-semana";
import { VagaLivre } from "./vaga-livre";

export function VisaoProfessor({
  idProfessor,
  ...base
}: PropsVisaoBase & { idProfessor: string | null }) {
  const { projeto, idCenario, alocacoes, aoVerVaga, compacta } = base;
  const recorte = recortarEntidade(projeto, alocacoes, "professor", idProfessor);
  const professor = projeto.entidades.professores.find((p) => p.id === recorte.id);
  const [turnoId, setTurnoId] = useState(() => recorte.alocacoes[0]?.idTurno ?? "");
  const turno = recorte.turnos.find((t) => t.id === turnoId) ?? recorte.turnos[0];
  if (!professor || !turno) {
    return (
      <div className="rounded-lg border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Selecione um professor para visualizar a grade.
      </div>
    );
  }
  const resumo = resumirDocente(projeto, idCenario, professor.id);
  const janelas = new Map(
    projeto.calendario.diasLetivos.map((dia) => [dia, janelasDoDia(recorte.alocacoes, dia, turno.id)]),
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <Etiqueta variante="neutra" className="tabular-nums">
          {contar(resumo.aulas, "aula", "aulas")} de {resumo.cargaMaxima}
        </Etiqueta>
        <Etiqueta variante="neutra" className="tabular-nums">
          {contar(resumo.diasTrabalhados, "dia", "dias")}
        </Etiqueta>
        <Etiqueta variante={resumo.totalJanelas > 0 ? "info" : "valida"} className="tabular-nums">
          <Clock3 aria-hidden="true" size={12} />
          {resumo.totalJanelas === 0 ? "sem janelas" : contar(resumo.totalJanelas, "janela", "janelas")}
        </Etiqueta>
        {resumo.janelas.length > 0 ? (
          <span className="text-xs text-tinta-secundaria">
            {resumo.janelas.map((j) => `${nomeDiaSemanaCompleto(j.dia)} (${j.quantidade})`).join(", ")}
          </span>
        ) : null}
        {recorte.turnos.length > 1 ? (
          <Seletor
            id="turno-visao-professor"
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
        contexto="professor"
        turno={turno}
        aulas={recorte.alocacoes.filter((a) => a.idTurno === turno.id)}
        rotulo={`Grade do professor ${professor.nome}, turno ${turno.nome}`}
        legenda={`Grade semanal do professor ${professor.nome}, turno ${turno.nome}`}
        descreverCelula={(slot) => {
          const status = statusDisponibilidadeProfessor(projeto, professor.id, slot.dia, slot.idTurno, slot.indiceTempo);
          if (status === "indisponivel") {
            return {
              className: "bg-secundaria/70",
              vazia: (
                <span className="flex items-center gap-1 p-1.5 text-[11px] font-medium text-tinta-secundaria">
                  <Ban aria-hidden="true" size={12} />
                  <span className={compacta ? "sr-only" : undefined}>Indisponível</span>
                </span>
              ),
            };
          }
          const janela = janelas.get(slot.dia)?.has(slot.indiceTempo) ?? false;
          if (!janela && status !== "preferencial") return {};
          return {
            vazia: (
              <VagaLivre
                slot={slot}
                descricao={nomeDiaSemanaCompleto(slot.dia)}
                {...(aoVerVaga ? { aoVerVaga } : {})}
                className={janela ? "border-info-texto/40 text-info-texto" : "border-atencao-texto/40 text-atencao-texto"}
              >
                <span className="flex items-center gap-1 font-semibold">
                  {janela ? <Clock3 aria-hidden="true" size={12} /> : <Star aria-hidden="true" size={12} />}
                  <span className={compacta ? "sr-only" : undefined}>{janela ? "Janela real" : "Preferencial"}</span>
                </span>
              </VagaLivre>
            ),
          };
        }}
        aposCartao={(aloc) =>
          statusDisponibilidadeProfessor(projeto, professor.id, aloc.dia, aloc.idTurno, aloc.indiceTempo) ===
          "indisponivel" ? (
            <span className="px-1 text-[10px] font-semibold text-erro-texto">Fora da disponibilidade</span>
          ) : null
        }
      />
    </div>
  );
}
