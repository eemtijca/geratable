"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { contar, formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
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
  /** Nome da aula que sairia do destino, nas trocas. */
  descreverAlocacao?: (idAlocacao: string) => string | null;
}

/** Quanto cada destino mexe no resto da grade: primeiro os que não mexem em nada. */
const SIMPLICIDADE: Record<ResultadoSlotViabilidade["estado"], number> = {
  livre: 0,
  aviso: 1,
  troca: 2,
  bloqueado: 3,
};

function comSinal(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

export function SeletorDestino({
  projeto,
  mapa,
  slotAtual,
  idSalaAlvo,
  aoEscolher,
  aoForcar,
  textoAcao = "Mover para cá",
  descreverAlocacao,
}: SeletorDestinoProps) {
  const ordemDias = new Map(projeto.calendario.diasLetivos.map((dia, indice) => [dia, indice]));
  const ordemTurnos = new Map(projeto.calendario.turnos.map((turno, indice) => [turno.id, indice]));
  const candidatos = mapa
    .filter(
      (item) =>
        !slotAtual ||
        item.dia !== slotAtual.dia ||
        item.idTurno !== slotAtual.idTurno ||
        item.indiceTempo !== slotAtual.indiceTempo,
    )
    .sort(
      (a, b) =>
        SIMPLICIDADE[a.estado] - SIMPLICIDADE[b.estado] ||
        (ordemDias.get(a.dia) ?? a.dia) - (ordemDias.get(b.dia) ?? b.dia) ||
        (ordemTurnos.get(a.idTurno) ?? 99) - (ordemTurnos.get(b.idTurno) ?? 99) ||
        a.indiceTempo - b.indiceTempo,
    );
  const possiveis = candidatos.filter((item) => item.estado !== "bloqueado");
  const bloqueados = candidatos.filter((item) => item.estado === "bloqueado");

  const descrever = (item: ResultadoSlotViabilidade) => {
    const turno = projeto.calendario.turnos.find((t) => t.id === item.idTurno);
    const tempo = turno?.tempos.find((t) => t.indice === item.indiceTempo);
    const idSala = item.idSala ?? idSalaAlvo;
    const sala = idSala ? projeto.entidades.salas.find((s) => s.id === idSala)?.nome ?? idSala : null;
    const nome = `${nomeDiaSemanaCompleto(item.dia)}, ${tempo?.rotulo ?? `${item.indiceTempo + 1}º tempo`}`;
    const detalhe = [tempo ? formatarMinutos(tempo.inicioMinutos) : null, turno?.nome ?? item.idTurno, sala]
      .filter(Boolean)
      .join(", ");
    const destino: SlotGrade = {
      dia: item.dia,
      idTurno: item.idTurno,
      indiceTempo: item.indiceTempo,
      ...(idSala ? { idSala } : {}),
    };
    return { nome, detalhe, destino };
  };

  if (candidatos.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-borda bg-papel px-3 py-3 text-sm text-tinta-secundaria">
        Nenhum horário candidato para este evento.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-tinta-secundaria">
        {possiveis.length === 0
          ? "Nenhum horário aceita esta aula sem violar uma restrição obrigatória."
          : possiveis.length === 1
            ? "1 destino possível."
            : `${possiveis.length} destinos possíveis. Os mais simples vêm primeiro.`}
      </p>
      {possiveis.length > 0 ? (
        <ul className="divide-y divide-borda overflow-hidden rounded-lg border border-borda bg-painel">
          {possiveis.map((item) => {
            const { nome, detalhe, destino } = descrever(item);
            const visual = VISUAL_ESTADO[item.estado];
            const outra =
              item.estado === "troca" && item.idAlocacaoTroca ? descreverAlocacao?.(item.idAlocacaoTroca) : null;
            const efeito =
              item.estado === "troca"
                ? `Troca de lugar com ${outra ?? "a aula que está lá"}`
                : item.estado === "aviso"
                  ? "Permitido, com perda de pontuação"
                  : null;
            return (
              <li key={item.chave} data-destino-estado={item.estado} data-destino-chave={item.chave}>
                <button
                  type="button"
                  onClick={() => aoEscolher(destino)}
                  aria-label={`${item.estado === "troca" ? "Trocar com" : textoAcao} ${nome}, ${detalhe}`}
                  className="flex min-h-[3.75rem] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-tinta">{nome}</span>
                    <span className="block text-[13px] leading-snug text-tinta-auxiliar">{detalhe}</span>
                    {efeito ? <span className="block text-[13px] leading-snug text-tinta-secundaria">{efeito}</span> : null}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className={`rounded-sm px-2 py-0.5 text-xs font-semibold ${visual.classe}`}>{visual.rotulo}</span>
                    {typeof item.deltaPontuacao === "number" && item.deltaPontuacao !== 0 ? (
                      <span className="text-xs font-medium tabular-nums text-tinta-secundaria">
                        {comSinal(item.deltaPontuacao)} de penalidade
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight aria-hidden="true" size={16} className="text-tinta-auxiliar" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {bloqueados.length > 0 ? (
        <details className="group overflow-hidden rounded-lg border border-borda bg-painel" open={possiveis.length === 0}>
          <summary className="flex min-h-[3.75rem] cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 hover:bg-papel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-tinta">
                {contar(bloqueados.length, "horário bloqueado", "horários bloqueados")}
              </span>
              <span className="block text-[13px] text-tinta-auxiliar">Ver o motivo de cada um</span>
            </span>
            <ChevronDown aria-hidden="true" size={18} className="text-tinta-auxiliar group-open:rotate-180" />
          </summary>
          <ul className="divide-y divide-borda border-t border-borda">
            {bloqueados.map((item) => {
              const { nome, detalhe, destino } = descrever(item);
              return (
                <li
                  key={item.chave}
                  data-destino-estado={item.estado}
                  data-destino-chave={item.chave}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="text-sm font-semibold text-tinta">{nome}</p>
                    <p className="text-[13px] leading-snug text-erro-texto">{item.motivo ?? "Bloqueado pelas restrições."}</p>
                  </div>
                  {aoForcar ? (
                    <button
                      type="button"
                      onClick={() => aoForcar(destino)}
                      aria-label={`Forçar alocação em ${nome}, ${detalhe}`}
                      className="inline-flex h-9 items-center justify-center rounded-full border border-erro-texto/50 bg-painel px-3.5 text-xs font-semibold text-erro-texto hover:bg-erro-fundo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-11"
                    >
                      Forçar alocação
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
