"use client";

import { ChevronRight } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { contar, descreverHorario, formatarMinutos } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";
import { Recolhido } from "../ui/recolhido";
import { efeitoNoCusto } from "./grade-utils";
import type { SlotGrade } from "../../dominio/tipos";

export interface SeletorDestinoProps {
  projeto: ProjetoGrade;
  mapa: ResultadoSlotViabilidade[];
  slotAtual?: Pick<SlotGrade, "dia" | "idTurno" | "indiceTempo">;
  idSalaAlvo?: string;
  aoEscolher: (slot: SlotGrade) => void;
  aoForcar?: (slot: SlotGrade) => void;
  /** Dito pelo leitor de tela antes do horário; na tela, o contexto já diz. */
  acao?: string;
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

export function SeletorDestino({
  projeto,
  mapa,
  slotAtual,
  idSalaAlvo,
  aoEscolher,
  aoForcar,
  acao = "Mover para",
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
  const bloqueadosPorMotivo = new Map<string, ResultadoSlotViabilidade[]>();
  for (const item of candidatos) {
    if (item.estado !== "bloqueado") continue;
    const motivo = item.motivo ?? "Bloqueado pelas restrições";
    bloqueadosPorMotivo.set(motivo, [...(bloqueadosPorMotivo.get(motivo) ?? []), item]);
  }
  // O que é igual em todos os destinos não ajuda a escolher entre eles.
  const turnos = projeto.calendario.turnos.filter(({ id }) => candidatos.some(({ idTurno }) => idTurno === id));
  const variaSala = new Set(candidatos.map((item) => item.idSala ?? idSalaAlvo)).size > 1;

  const descrever = (item: ResultadoSlotViabilidade) => {
    const tempo = turnos.find((t) => t.id === item.idTurno)?.tempos.find((t) => t.indice === item.indiceTempo);
    const idSala = item.idSala ?? idSalaAlvo;
    const detalhe = [
      tempo ? formatarMinutos(tempo.inicioMinutos) : null,
      variaSala && idSala ? projeto.entidades.salas.find((s) => s.id === idSala)?.nome : null,
    ]
      .filter(Boolean)
      .join(", ");
    const destino: SlotGrade = {
      dia: item.dia,
      idTurno: item.idTurno,
      indiceTempo: item.indiceTempo,
      ...(idSala ? { idSala } : {}),
    };
    return { nome: descreverHorario(turnos, item), detalhe, destino };
  };

  return (
    <div className="flex flex-col gap-3">
      {slotAtual ? (
        <p className="text-sm text-tinta-secundaria">Horário atual: {descreverHorario(turnos, slotAtual)}</p>
      ) : null}
      {possiveis.length === 0 ? (
        <p className="text-sm text-tinta-secundaria">Nenhum horário aceita esta aula.</p>
      ) : (
        <ul className="divide-y divide-borda overflow-hidden rounded-lg border border-borda bg-painel">
          {possiveis.map((item) => {
            const { nome, detalhe, destino } = descrever(item);
            const outra =
              item.estado === "troca" && item.idAlocacaoTroca ? descreverAlocacao?.(item.idAlocacaoTroca) : null;
            const custo = efeitoNoCusto(item.deltaPontuacao);
            return (
              <li key={item.chave} data-destino-estado={item.estado} data-destino-chave={item.chave}>
                <button
                  type="button"
                  onClick={() => aoEscolher(destino)}
                  className="flex min-h-[3.75rem] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-tinta">
                      <span className="sr-only">{item.estado === "troca" ? "Trocar para" : acao} </span>
                      {nome}
                    </span>
                    <span className="block text-[13px] leading-snug text-tinta-auxiliar">{detalhe}</span>
                    {item.estado === "troca" ? (
                      <span className="block text-[13px] font-medium leading-snug text-info-texto">
                        Troca com {outra ?? "a aula que está lá"}
                      </span>
                    ) : null}
                  </span>
                  {custo ? (
                    <Etiqueta
                      variante={(item.deltaPontuacao ?? 0) > 0 ? "atencao" : "valida"}
                      className="shrink-0 tabular-nums"
                    >
                      {custo}
                    </Etiqueta>
                  ) : null}
                  <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-tinta-auxiliar" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {bloqueadosPorMotivo.size > 0 ? (
        <Recolhido
          titulo={contar(candidatos.length - possiveis.length, "horário bloqueado", "horários bloqueados")}
          aberto={possiveis.length === 0}
        >
          <ul className="divide-y divide-borda">
            {[...bloqueadosPorMotivo].map(([motivo, itens]) => (
              <li key={motivo} className="px-4 py-2.5">
                <h3 className="text-[13px] font-semibold leading-snug text-erro-texto">{motivo}</h3>
                <ul>
                  {itens.map((item) => {
                    const { nome, detalhe, destino } = descrever(item);
                    return (
                      <li
                        key={item.chave}
                        data-destino-estado={item.estado}
                        data-destino-chave={item.chave}
                        className="flex min-h-10 items-center justify-between gap-2 py-1"
                      >
                        <span className="min-w-0 text-sm text-tinta">{nome}</span>
                        {aoForcar ? (
                          <button
                            type="button"
                            onClick={() => aoForcar(destino)}
                            aria-label={`Forçar alocação em ${nome}, ${detalhe}`}
                            className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border border-erro-texto/50 bg-painel px-3.5 text-xs font-semibold text-erro-texto hover:bg-erro-fundo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-11"
                          >
                            Forçar
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </Recolhido>
      ) : null}
    </div>
  );
}
