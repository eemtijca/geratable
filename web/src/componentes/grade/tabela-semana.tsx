"use client";

import { Fragment, type ReactNode } from "react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Alocacao } from "../../contratos/resultado";
import type { SlotGrade } from "../../dominio/tipos";
import { contar, formatarMinutos, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { cn } from "../ui/utilitarios";
import { CartaoAulaArrastavel } from "./cartao-aula";
import { CelulaSlot } from "./celula-slot";
import {
  agruparPorSlot,
  alturaDoTempo,
  chavePosicao,
  ehDestaque,
  larguraMinimaSemana,
  rotuloIntervalo,
  trechosDoDia,
  type PropsVisaoBase,
  type VisaoEntidade,
} from "./grade-utils";
import { VagaLivre } from "./vaga-livre";

const ESCALA = { pixelsPorMinuto: 1.4, alturaMinima: 68 };
/** No celular a semana inteira cabe na largura: sigla, primeiro nome e linhas mais baixas. */
const ESCALA_COMPACTA = { pixelsPorMinuto: 1.1, alturaMinima: 54 };

interface CelulaDaVisao {
  className?: string;
  /** Substitui o "Livre" quando a célula não tem aula. */
  vazia?: ReactNode;
  /** Fica acima das aulas da célula. */
  antes?: ReactNode;
}

export interface TabelaSemanaProps extends PropsVisaoBase {
  legenda: string;
  rotulo: string;
  contexto: VisaoEntidade;
  turno: ProjetoGrade["calendario"]["turnos"][number];
  /** Aulas da entidade, já filtradas pelo turno. */
  aulas: readonly Alocacao[];
  /** Sala informada fora da tabela, que os cartões não repetem. */
  idSalaPadrao?: string;
  descreverCelula?: (slot: SlotGrade) => CelulaDaVisao;
  aposCartao?: (alocacao: Alocacao) => ReactNode;
}

/** A semana em escala de tempo: cada linha tem a altura da duração do seu tempo. */
export function TabelaSemana({
  legenda,
  rotulo,
  contexto,
  turno,
  aulas,
  idSalaPadrao,
  descreverCelula,
  aposCartao,
  projeto,
  detalhes,
  travadas,
  movidaDePorAlocacao,
  destacarAlteracoes,
  destaqueSlot,
  arrasto,
  aoAbrirAlocacao,
  aoVerVaga,
  compacta = false,
  aoAbrirDia,
}: TabelaSemanaProps) {
  const dias = [...projeto.calendario.diasLetivos].sort((a, b) => a - b);
  const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
  const porSlot = agruparPorSlot(aulas);
  const escala = compacta ? ESCALA_COMPACTA : ESCALA;
  const emendas = new Map<string, { acima: boolean; abaixo: boolean }>();
  for (const dia of dias) {
    for (const trecho of trechosDoDia(tempos, porSlot, dia, turno.id)) {
      for (let i = 0; i < trecho.extensao; i++) {
        emendas.set(chavePosicao({ dia, idTurno: turno.id, indiceTempo: trecho.tempo.indice + i }), {
          acima: i > 0,
          abaixo: i < trecho.extensao - 1,
        });
      }
    }
  }

  return (
    <div
      className="rolagem-fina min-h-0 flex-1 overflow-auto rounded-lg border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco"
      tabIndex={0}
      role="region"
      aria-label={rotulo}
    >
      <table
        className="w-full table-fixed border-separate border-spacing-0 text-sm"
        style={{ minWidth: compacta ? `${2.75 * (dias.length + 1)}rem` : larguraMinimaSemana(dias.length) }}
      >
        <caption className="sr-only">{legenda}</caption>
        <thead>
          <tr>
            <th scope="col" className={cn(
                "sticky left-0 top-0 z-30 border-b border-r border-borda bg-painel",
                compacta ? "w-11" : "w-24",
              )}>
              <span className="sr-only">Tempo</span>
            </th>
            {dias.map((dia) => {
              const total = contar(aulas.filter((a) => a.dia === dia).length, "aula", "aulas");
              return (
                <th
                  key={dia}
                  scope="col"
                  className={cn(
                    "sticky top-0 z-20 border-b border-r border-borda bg-painel text-center font-normal last:border-r-0",
                    compacta ? "p-0" : "px-2 py-2",
                  )}
                >
                  {compacta ? (
                    <button
                      type="button"
                      onClick={() => aoAbrirDia?.(dia)}
                      aria-label={`${nomeDiaSemanaCompleto(dia)}, ${total}. Abrir o dia.`}
                      className="flex min-h-13 w-full flex-col items-center justify-center leading-tight hover:bg-papel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                    >
                      <span className="text-sm font-semibold text-tinta">{nomeDiaSemana(dia)}</span>
                      <span className="text-[11px] tabular-nums text-tinta-auxiliar">{total}</span>
                    </button>
                  ) : (
                    <>
                      <span className="block truncate text-[13px] font-semibold text-tinta">
                        {nomeDiaSemanaCompleto(dia)}
                      </span>
                      <span className="block text-xs tabular-nums text-tinta-auxiliar">{total}</span>
                    </>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {tempos.map((tempo) => {
            const altura = alturaDoTempo(tempo, escala.pixelsPorMinuto, escala.alturaMinima);
            return (
              <Fragment key={tempo.indice}>
                <tr style={{ height: altura }}>
                  <th
                    scope="row"
                    className={cn(
                      "sticky left-0 z-10 border-b border-r border-borda bg-painel py-1.5 text-right align-top",
                      compacta ? "px-1" : "px-2",
                    )}
                  >
                    <span className={cn(
                        "block font-semibold tabular-nums text-tinta-secundaria",
                        compacta ? "text-[11px]" : "text-xs",
                      )}>
                      {formatarMinutos(tempo.inicioMinutos)}
                    </span>
                    <span className={
                        compacta
                          ? "sr-only"
                          : "block break-words text-[11px] font-normal leading-tight text-tinta-auxiliar"
                      }>
                      {tempo.rotulo}
                    </span>
                  </th>
                  {dias.map((dia) => {
                    const slot = { dia, idTurno: turno.id, indiceTempo: tempo.indice };
                    const chave = chavePosicao(slot);
                    const lista = porSlot.get(chave) ?? [];
                    const emenda = emendas.get(chave) ?? { acima: false, abaixo: false };
                    const celula = descreverCelula?.(slot) ?? {};
                    return (
                      <td
                        key={dia}
                        className={cn(
                          "h-px border-b border-r border-borda p-0 align-top last:border-r-0",
                          emenda.abaixo && "border-b-0",
                        )}
                      >
                        <CelulaSlot
                          slot={slot}
                          arrasto={arrasto}
                          className={cn(
                            "flex h-full flex-col gap-0.5 border-0 p-0.5",
                            celula.className,
                            emenda.acima && "pt-0",
                            emenda.abaixo && "pb-0",
                          )}
                          style={{ minHeight: altura }}
                        >
                          {celula.antes}
                          {lista.map((aloc) => {
                            const detalhe = detalhes.get(aloc.id);
                            if (!detalhe) return null;
                            const movidaDe = destacarAlteracoes ? movidaDePorAlocacao.get(aloc.id) : undefined;
                            return (
                              <Fragment key={aloc.id}>
                                <CartaoAulaArrastavel
                                  projeto={projeto}
                                  alocacao={aloc}
                                  detalhe={detalhe}
                                  contexto={contexto}
                                  {...(idSalaPadrao ? { idSalaPadrao } : {})}
                                  compacto={compacta}
                                  className={compacta ? "min-h-10 px-1" : undefined}
                                  travada={travadas.has(aloc.id)}
                                  {...(movidaDe ? { movidaDe } : {})}
                                  destacado={ehDestaque(destaqueSlot, aloc)}
                                  continuaAcima={emenda.acima}
                                  continuaAbaixo={emenda.abaixo}
                                  aoAbrir={() => aoAbrirAlocacao(aloc.id)}
                                />
                                {aposCartao?.(aloc)}
                              </Fragment>
                            );
                          })}
                          {lista.length === 0
                            ? celula.vazia ?? (
                                <VagaLivre
                                  slot={slot}
                                  descricao={`${nomeDiaSemanaCompleto(dia)}, ${tempo.rotulo}`}
                                  {...(aoVerVaga ? { aoVerVaga } : {})}
                                />
                              )
                            : null}
                        </CelulaSlot>
                      </td>
                    );
                  })}
                </tr>
                {tempo.intervaloAposMinutos > 0 ? (
                  <tr>
                    <td
                      colSpan={dias.length + 1}
                      className="border-b border-borda bg-papel px-2 py-1 text-[11px] text-tinta-auxiliar"
                    >
                      <span className="sticky left-2">{rotuloIntervalo(tempo.intervaloAposMinutos)}</span>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
