"use client";

import { useMemo } from "react";
import type { PropsVisaoBase } from "./grade-utils";
import { agruparPorSlot, chavePosicao, larguraMinimaSemana, rotuloIntervalo } from "./grade-utils";
import { CelulaSlot } from "./celula-slot";
import { CartaoAulaArrastavel } from "./cartao-aula";
import { formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";

export function VisaoTurma({ idTurma, ...base }: PropsVisaoBase & { idTurma: string | null }) {
  const { projeto, alocacoes, detalhes, travadas, movidaDePorAlocacao, destacarAlteracoes, destaqueSlot, arrasto, aoAbrirAlocacao } = base;
  const turma = projeto.entidades.turmas.find((t) => t.id === idTurma) ?? projeto.entidades.turmas[0];
  const turno = projeto.calendario.turnos.find((t) => t.id === turma?.idTurno);
  const eventosDaTurma = useMemo(
    () => new Set(projeto.matrizCurricular.filter((e) => turma && e.idTurmas.includes(turma.id)).map((e) => e.id)),
    [projeto.matrizCurricular, turma],
  );
  const alocacoesDaTurma = useMemo(
    () => alocacoes.filter((a) => eventosDaTurma.has(a.idEvento)),
    [alocacoes, eventosDaTurma],
  );
  const porSlot = useMemo(() => agruparPorSlot(alocacoesDaTurma), [alocacoesDaTurma]);
  if (!turma || !turno) {
    return (
      <div className="rounded-md border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Selecione uma turma com turno cadastrado para visualizar a grade.
      </div>
    );
  }
  const pai = turma.idTurmaPai ? projeto.entidades.turmas.find((t) => t.id === turma.idTurmaPai) : undefined;
  const subgrupos = projeto.entidades.turmas.filter((t) => t.idTurmaPai === turma.id);
  const dias = [...projeto.calendario.diasLetivos].sort((a, b) => a - b);
  const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-tinta-secundaria">
        <span className="font-semibold text-tinta">{turma.nome}</span>
        <span>{turno.nome}</span>
        <span className="tabular-nums">{alocacoesDaTurma.length} aula(s) alocada(s)</span>
        {pai ? <Etiqueta variante="info">Subgrupo de {pai.nome}</Etiqueta> : null}
        {subgrupos.length > 0 ? (
          <Etiqueta variante="marca">
            Subgrupos vinculados: {subgrupos.map((s) => s.nome).join(", ")}
          </Etiqueta>
        ) : null}
      </div>
      <div className="rolagem-fina min-h-0 flex-1 overflow-auto rounded-md border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco" tabIndex={0} role="region" aria-label={`Grade da turma ${turma.nome}`}>
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: larguraMinimaSemana(dias.length) }}
        >
          <caption className="sr-only">
            Grade semanal da turma {turma.nome}, turno {turno.nome}
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 top-0 z-30 w-24 border-b border-r border-borda bg-papel px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-tinta-secundaria"
              >
                Tempo
              </th>
              {dias.map((dia) => (
                <th
                  key={dia}
                  scope="col"
                  className="sticky top-0 z-20 border-b border-r border-borda bg-papel px-2 py-2 text-left text-xs font-semibold text-tinta-secundaria last:border-r-0"
                >
                  {nomeDiaSemanaCompleto(dia)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tempos.map((tempo) => (
              <FragmentoTempo
                key={tempo.indice}
                tempo={tempo}
                turnoId={turno.id}
                dias={dias}
                porSlot={porSlot}
                {...{ projeto, detalhes, travadas, movidaDePorAlocacao, destacarAlteracoes, destaqueSlot, arrasto, aoAbrirAlocacao }}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FragmentoTempo({
  tempo,
  turnoId,
  dias,
  porSlot,
  projeto,
  detalhes,
  travadas,
  movidaDePorAlocacao,
  destacarAlteracoes,
  destaqueSlot,
  arrasto,
  aoAbrirAlocacao,
}: {
  tempo: { indice: number; rotulo: string; inicioMinutos: number; fimMinutos: number; intervaloAposMinutos: number };
  turnoId: string;
  dias: number[];
  porSlot: Map<string, import("../../contratos/resultado").Alocacao[]>;
  projeto: PropsVisaoBase["projeto"];
  detalhes: PropsVisaoBase["detalhes"];
  travadas: PropsVisaoBase["travadas"];
  movidaDePorAlocacao: PropsVisaoBase["movidaDePorAlocacao"];
  destacarAlteracoes: boolean;
  destaqueSlot: PropsVisaoBase["destaqueSlot"];
  arrasto: PropsVisaoBase["arrasto"];
  aoAbrirAlocacao: PropsVisaoBase["aoAbrirAlocacao"];
}) {
  return (
    <>
      <tr>
        <th
          scope="row"
          className="sticky left-0 z-10 border-b border-r border-borda bg-painel px-2 py-2 text-left align-top text-xs font-semibold text-tinta"
        >
          <span className="block">{tempo.rotulo}</span>
          <span className="mt-0.5 block text-[10px] font-normal tabular-nums text-tinta-auxiliar">
            {formatarMinutos(tempo.inicioMinutos)}–{formatarMinutos(tempo.fimMinutos)}
          </span>
        </th>
        {dias.map((dia) => {
          const chave = chavePosicao({ dia, idTurno: turnoId, indiceTempo: tempo.indice });
          const lista = porSlot.get(chave) ?? [];
          return (
            <td key={dia} className="border-b border-r border-borda p-0 align-top last:border-r-0">
              <CelulaSlot
                slot={{ dia, idTurno: turnoId, indiceTempo: tempo.indice }}
                arrasto={arrasto}
                className="min-h-[62px] border-0"
              >
                <div className="flex flex-col gap-1">
                  {lista.map((aloc) => {
                    const detalhe = detalhes.get(aloc.id);
                    if (!detalhe) return null;
                    const destacado =
                      destaqueSlot?.dia === aloc.dia &&
                      destaqueSlot?.idTurno === aloc.idTurno &&
                      destaqueSlot?.indiceTempo === aloc.indiceTempo &&
                      (!destaqueSlot.idAlocacao || destaqueSlot.idAlocacao === aloc.id);
                    return (
                      <CartaoAulaArrastavel
                        key={aloc.id}
                        projeto={projeto}
                        alocacao={aloc}
                        detalhe={detalhe}
                        contexto="turma"
                        travada={travadas.has(aloc.id)}
                        {...(destacarAlteracoes && movidaDePorAlocacao.get(aloc.id)
                          ? { movidaDe: movidaDePorAlocacao.get(aloc.id)! }
                          : {})}
                        destacado={destacado}
                        aoAbrir={() => aoAbrirAlocacao(aloc.id)}
                      />
                    );
                  })}
                </div>
              </CelulaSlot>
            </td>
          );
        })}
      </tr>
      {tempo.intervaloAposMinutos > 0 ? (
        <tr>
          <th
            scope="row"
            className="sticky left-0 z-10 border-b border-r border-borda bg-secundaria px-2 py-1.5 text-left text-[11px] font-semibold text-tinta-secundaria"
          >
            Intervalo
          </th>
          <td colSpan={dias.length} className="border-b border-borda bg-secundaria px-2 py-1.5 text-[11px] text-tinta-secundaria">
            {rotuloIntervalo(tempo.intervaloAposMinutos)} após {tempo.rotulo}
          </td>
        </tr>
      ) : null}
    </>
  );
}
