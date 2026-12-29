"use client";

import { AlertTriangle, ArrowRightLeft, Check, Lock } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { cn } from "../ui/utilitarios";
import { VISUAL_ESTADO } from "./grade-utils";
import type { SlotGrade } from "../../dominio/tipos";

export interface SeletorDestinoProps {
  projeto: ProjetoGrade;
  mapa: ResultadoSlotViabilidade[];
  slotAtual?: Pick<SlotGrade, "dia" | "idTurno" | "indiceTempo">;
  idSalaAlvo?: string;
  aoEscolher: (slot: SlotGrade) => void;
  aoForcar?: (slot: SlotGrade) => void;
  textoAcao?: string;
}

function Icone({ estado }: { estado: ResultadoSlotViabilidade["estado"] }) {
  if (estado === "livre") return <Check aria-hidden="true" size={13} />;
  if (estado === "aviso") return <AlertTriangle aria-hidden="true" size={13} />;
  if (estado === "troca") return <ArrowRightLeft aria-hidden="true" size={13} />;
  return <Lock aria-hidden="true" size={13} />;
}

export function SeletorDestino({
  projeto,
  mapa,
  slotAtual,
  idSalaAlvo,
  aoEscolher,
  aoForcar,
  textoAcao = "Mover para cá",
}: SeletorDestinoProps) {
  const ordemDias = new Map(projeto.calendario.diasLetivos.map((dia, indice) => [dia, indice]));
  const ordemTurnos = new Map(projeto.calendario.turnos.map((turno, indice) => [turno.id, indice]));
  const ordenado = [...mapa].sort(
    (a, b) =>
      (ordemDias.get(a.dia) ?? a.dia) - (ordemDias.get(b.dia) ?? b.dia) ||
      (ordemTurnos.get(a.idTurno) ?? 99) - (ordemTurnos.get(b.idTurno) ?? 99) ||
      a.indiceTempo - b.indiceTempo,
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {(["livre", "aviso", "troca", "bloqueado"] as const).map((estado) => (
          <span
            key={estado}
            className={cn("inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-medium", VISUAL_ESTADO[estado].classe)}
          >
            <Icone estado={estado} />
            {VISUAL_ESTADO[estado].rotulo}
          </span>
        ))}
      </div>
      <p className="text-xs text-tinta-secundaria">
        O mapa foi calculado uma única vez ao abrir este modo. Escolha um destino ou use “Forçar alocação” quando estiver bloqueado.
      </p>
      {ordenado.length === 0 ? (
        <p className="rounded-md border border-dashed border-borda bg-papel px-3 py-3 text-xs text-tinta-secundaria">
          Nenhum horário candidato para este evento.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {ordenado.map((item) => {
            const visual = VISUAL_ESTADO[item.estado];
            const turno = projeto.calendario.turnos.find((t) => t.id === item.idTurno);
            const tempo = turno?.tempos.find((t) => t.indice === item.indiceTempo);
            const sala = item.idSala
              ? projeto.entidades.salas.find((s) => s.id === item.idSala)?.nome ?? item.idSala
              : idSalaAlvo
                ? projeto.entidades.salas.find((s) => s.id === idSalaAlvo)?.nome ?? idSalaAlvo
                : undefined;
            const mesmoAtual =
              slotAtual?.dia === item.dia &&
              slotAtual?.idTurno === item.idTurno &&
              slotAtual?.indiceTempo === item.indiceTempo;
            const rotuloLocal = `${nomeDiaSemanaCompleto(item.dia)}, ${tempo?.rotulo ?? `${item.indiceTempo + 1}º tempo`}, ${turno?.nome ?? item.idTurno}${sala ? `, ${sala}` : ""}`;
            const destino: SlotGrade = {
              dia: item.dia,
              idTurno: item.idTurno,
              indiceTempo: item.indiceTempo,
              ...(item.idSala ?? idSalaAlvo ? { idSala: item.idSala ?? idSalaAlvo } : {}),
            };
            const delta = item.deltaPontuacao;
            return (
              <li
                key={item.chave}
                className={cn(
                  "flex flex-col gap-1.5 rounded-md border p-2 sm:flex-row sm:items-center sm:justify-between",
                  visual.classe,
                )}
                data-destino-estado={item.estado}
                data-destino-chave={item.chave}
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                    <Icone estado={item.estado} />
                    <span>{rotuloLocal}</span>
                    <span className="rounded-sm border border-current/30 px-1 text-[10px] font-semibold uppercase tracking-wide">
                      {visual.rotulo}
                    </span>
                    {typeof delta === "number" && delta !== 0 ? (
                      <span className="text-xs font-semibold tabular-nums">
                        {delta > 0 ? `+${delta}` : delta} na pontuação
                      </span>
                    ) : null}
                  </p>
                  {item.estado === "bloqueado" && item.motivo ? (
                    <p className="mt-0.5 text-xs">{item.motivo}</p>
                  ) : item.estado === "troca" ? (
                    <p className="mt-0.5 text-xs">A aula que ocupa este horário será movida para o seu lugar.</p>
                  ) : item.estado === "aviso" ? (
                    <p className="mt-0.5 text-xs">Movimento permitido com aumento de penalidade; o delta aparece acima.</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {item.estado === "bloqueado" ? (
                    aoForcar ? (
                      <button
                        type="button"
                        onClick={() => aoForcar(destino)}
                        aria-label={`Forçar alocação em ${rotuloLocal}`}
                        className="inline-flex h-11 items-center justify-center rounded-md border border-erro-texto bg-painel px-3 text-xs font-semibold text-erro-texto hover:bg-erro-fundo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco sm:h-9 toque:h-11"
                      >
                        Forçar alocação
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      disabled={mesmoAtual}
                      onClick={() => aoEscolher(destino)}
                      aria-label={`${item.estado === "troca" ? "Trocar com" : textoAcao} ${rotuloLocal}`}
                      className="inline-flex h-11 items-center justify-center rounded-md border border-current bg-painel px-3 text-xs font-semibold hover:bg-papel disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco sm:h-9 toque:h-11"
                    >
                      {mesmoAtual ? "Horário atual" : item.estado === "troca" ? "Trocar" : textoAcao}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
