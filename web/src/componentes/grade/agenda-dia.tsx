"use client";

import { Fragment, useRef, type TouchEvent } from "react";
import { Ban, ChevronRight, Clock3, Lock, Star } from "lucide-react";
import type { DetalheAlocacao } from "../../dominio/gradeAnalise";
import { statusDisponibilidadeProfessor } from "../../dominio/gradeAnalise";
import { contar, formatarMinutos, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { cn } from "../ui/utilitarios";
import {
  agruparPorSlot,
  ehDestaque,
  janelasDoDia,
  recortarEntidade,
  rotuloIntervalo,
  trechosDoDia,
  type PropsVisaoBase,
  type VisaoEntidade,
} from "./grade-utils";

const DESLOCAMENTO_MINIMO_PX = 52;
const LINHA = "relative grid w-full grid-cols-[2.875rem_1.25rem_minmax(0,1fr)] items-stretch gap-x-2 px-4 text-left";

/** A cor da disciplina no trilho; nos horários vagos, um ponto vazado. */
function Trilho({ detalhe }: { detalhe?: DetalheAlocacao }) {
  return (
    <span aria-hidden="true" className="grid place-items-center">
      {detalhe ? (
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: detalhe.corTextoDisciplina, boxShadow: `0 0 0 4px ${detalhe.corDisciplina}` }}
        />
      ) : (
        <span className="size-[9px] rounded-full border-[1.5px] border-borda-controle bg-painel" />
      )}
    </span>
  );
}

function Hora({ inicio, fim }: { inicio: number; fim?: number }) {
  return (
    <span className="flex flex-col justify-center tabular-nums leading-tight">
      <span className={cn("text-sm", fim === undefined ? "text-tinta-auxiliar" : "font-semibold text-tinta-secundaria")}>
        {formatarMinutos(inicio)}
      </span>
      {fim !== undefined ? <span className="text-xs text-tinta-auxiliar">{formatarMinutos(fim)}</span> : null}
    </span>
  );
}

export function AgendaDia({
  visao,
  idEntidade,
  projeto,
  alocacoes,
  detalhes,
  travadas,
  movidaDePorAlocacao,
  destacarAlteracoes,
  destaqueSlot,
  aoAbrirAlocacao,
  aoVerVaga,
}: PropsVisaoBase & { visao: VisaoEntidade; idEntidade: string | null }) {
  const diaAgenda = useInterfaceGrade((s) => s.diaAgenda);
  const definirDiaAgenda = useInterfaceGrade((s) => s.definirDiaAgenda);
  const toque = useRef<{ x: number; y: number } | null>(null);

  const dias = [...projeto.calendario.diasLetivos].sort((a, b) => a - b);
  if (dias.length === 0) return null;
  const diaAtual = diaAgenda && dias.includes(diaAgenda) ? diaAgenda : dias[0]!;
  const recorte = recortarEntidade(projeto, alocacoes, visao, idEntidade);
  const doDia = recorte.alocacoes.filter((a) => a.dia === diaAtual);
  const porSlot = agruparPorSlot(doDia);
  const ocupados = porSlot.size;
  const tempos = recorte.turnos.reduce((soma, turno) => soma + turno.tempos.length, 0);

  const trocarDia = (delta: number) => {
    const proximo = dias[dias.indexOf(diaAtual) + delta];
    if (proximo !== undefined) definirDiaAgenda(proximo);
  };
  const aoIniciarToque = (evento: TouchEvent<HTMLDivElement>) => {
    const primeiro = evento.touches[0];
    toque.current =
      primeiro && evento.touches.length === 1 ? { x: primeiro.clientX, y: primeiro.clientY } : null;
  };
  const aoTerminarToque = (evento: TouchEvent<HTMLDivElement>) => {
    const inicio = toque.current;
    const ultimo = evento.changedTouches[0];
    toque.current = null;
    if (!inicio || !ultimo) return;
    const dx = inicio.x - ultimo.clientX;
    const dy = inicio.y - ultimo.clientY;
    if (Math.abs(dx) < DESLOCAMENTO_MINIMO_PX || Math.abs(dx) < Math.abs(dy)) return;
    trocarDia(dx > 0 ? 1 : -1);
  };

  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      onTouchStart={aoIniciarToque}
      onTouchEnd={aoTerminarToque}
      data-dia-agenda={diaAtual}
    >
      <div role="group" aria-label="Dia exibido" className="flex gap-0.5 rounded-lg border border-borda bg-painel p-1">
        {dias.map((dia) => {
          const total = recorte.alocacoes.filter((a) => a.dia === dia).length;
          const atual = dia === diaAtual;
          return (
            <button
              key={dia}
              type="button"
              aria-pressed={atual}
              aria-label={`${nomeDiaSemanaCompleto(dia)}, ${contar(total, "aula", "aulas")}`}
              onClick={() => definirDiaAgenda(dia)}
              className={cn(
                "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center rounded-[14px] px-0.5 leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
                atual ? "bg-marca text-white" : "text-tinta hover:bg-secundaria",
              )}
            >
              <span className="text-base font-semibold">{nomeDiaSemana(dia)}</span>
              <span className={cn("max-w-full truncate text-xs tabular-nums", atual ? "text-white" : "text-tinta-auxiliar")}>
                {dias.length > 5 ? total : contar(total, "aula", "aulas")}
              </span>
            </button>
          );
        })}
      </div>

      <section aria-labelledby="titulo-dia-agenda" className="overflow-hidden rounded-lg border border-borda bg-painel">
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-borda px-4 py-2">
          <h2 id="titulo-dia-agenda" aria-live="polite" className="text-[17px] font-semibold tracking-tight text-tinta">
            {nomeDiaSemanaCompleto(diaAtual)}
          </h2>
          <p className="text-[13px] tabular-nums text-tinta-auxiliar">
            {contar(doDia.length, "aula", "aulas")}
            {tempos > ocupados ? `, ${contar(tempos - ocupados, "livre", "livres")}` : ""}
          </p>
        </div>
        {recorte.turnos.map((turno) => {
          const trechos = trechosDoDia(turno.tempos, porSlot, diaAtual, turno.id);
          const janelas = visao === "professor" ? janelasDoDia(doDia, diaAtual, turno.id) : new Set<number>();
          return (
            <div key={turno.id} className="[&+&]:border-t [&+&]:border-borda">
              {recorte.turnos.length > 1 ? (
                <h3 className="px-4 pt-3 text-[13px] font-semibold text-tinta-secundaria">{turno.nome}</h3>
              ) : null}
              <ol
                aria-label={`Turno ${turno.nome}`}
                className="relative py-1.5 before:absolute before:bottom-8 before:left-[5rem] before:top-8 before:w-px before:bg-borda before:content-['']"
              >
                {trechos.map(({ tempo, fim, extensao, alocacoes: lista }) => {
                  const status =
                    visao === "professor" && recorte.id
                      ? statusDisponibilidadeProfessor(projeto, recorte.id, diaAtual, turno.id, tempo.indice)
                      : "disponivel";
                  const slot = { dia: diaAtual, idTurno: turno.id, indiceTempo: tempo.indice };
                  return (
                    <Fragment key={tempo.indice}>
                      {lista.map((aloc) => {
                        const detalhe = detalhes.get(aloc.id);
                        if (!detalhe) return null;
                        const travada = travadas.has(aloc.id);
                        const movidaDe = destacarAlteracoes ? movidaDePorAlocacao.get(aloc.id) : undefined;
                        const destacada = ehDestaque(destaqueSlot, aloc);
                        const docentes = detalhe.nomesProfessores.join(", ") || "Sem docente";
                        const pessoas = visao === "turma" ? docentes : detalhe.nomesTurmas.join(", ");
                        const complemento = visao === "sala" ? docentes : detalhe.nomeSala;
                        return (
                          <li key={aloc.id}>
                            <button
                              type="button"
                              onClick={() => aoAbrirAlocacao(aloc.id)}
                              data-aula-destacada={destacada || undefined}
                              aria-label={[
                                detalhe.nomeDisciplina,
                                `${formatarMinutos(tempo.inicioMinutos)} a ${formatarMinutos(fim.fimMinutos)}`,
                                pessoas,
                                complemento,
                                ...(travada ? ["travada"] : []),
                                ...(movidaDe ? [`movida de ${movidaDe}`] : []),
                              ].join(", ").concat(". Abrir ações da aula.")}
                              className={cn(
                                LINHA,
                                "py-2.5 hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco",
                                extensao > 1 ? "min-h-[5.5rem]" : "min-h-[4.25rem]",
                                destacada && "bg-marca-tinta hover:bg-marca-tinta",
                              )}
                            >
                              <Hora inicio={tempo.inicioMinutos} fim={fim.fimMinutos} />
                              <Trilho detalhe={detalhe} />
                              <span className="flex min-w-0 flex-col justify-center gap-0.5 pl-1">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="min-w-0 break-words text-[15px] font-semibold leading-snug tracking-tight text-tinta">
                                    {detalhe.nomeDisciplina}
                                  </span>
                                  {travada ? <Lock aria-hidden="true" size={14} className="text-tinta-auxiliar" /> : null}
                                </span>
                                <span className="break-words text-[13px] leading-snug text-tinta-auxiliar">
                                  {pessoas}, {complemento}
                                </span>
                                {extensao > 1 || movidaDe || detalhe.excessoLotacao || status === "indisponivel" ? (
                                  <span className="mt-0.5 flex flex-wrap gap-1">
                                    {extensao > 1 ? (
                                      <Etiqueta>{extensao === 2 ? "aula dupla" : `${extensao} tempos seguidos`}</Etiqueta>
                                    ) : null}
                                    {movidaDe ? <Etiqueta variante="atencao">De: {movidaDe}</Etiqueta> : null}
                                    {detalhe.excessoLotacao ? <Etiqueta variante="erro">Excesso de lotação</Etiqueta> : null}
                                    {status === "indisponivel" ? (
                                      <Etiqueta variante="erro">Fora da disponibilidade</Etiqueta>
                                    ) : null}
                                  </span>
                                ) : null}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                      {lista.length === 0 ? (
                        <li>
                          {(() => {
                            const conteudo = (
                              <>
                                <Hora inicio={tempo.inicioMinutos} />
                                <Trilho />
                                <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 pl-1 text-sm text-tinta-auxiliar">
                                  <span className="flex flex-wrap items-center gap-1.5">
                                    {status === "indisponivel" ? (
                                      <Etiqueta>
                                        <Ban aria-hidden="true" size={12} />
                                        Indisponível
                                      </Etiqueta>
                                    ) : status === "preferencial" ? (
                                      <Etiqueta variante="atencao">
                                        <Star aria-hidden="true" size={12} />
                                        Preferencial
                                      </Etiqueta>
                                    ) : null}
                                    {janelas.has(tempo.indice) ? (
                                      <Etiqueta variante="info">
                                        <Clock3 aria-hidden="true" size={12} />
                                        Janela real
                                      </Etiqueta>
                                    ) : status === "disponivel" ? (
                                      "Livre"
                                    ) : null}
                                  </span>
                                  {aoVerVaga && status !== "indisponivel" ? (
                                    <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-marca-texto">
                                      Ver o que cabe
                                      <ChevronRight aria-hidden="true" size={15} />
                                    </span>
                                  ) : null}
                                </span>
                              </>
                            );
                            return aoVerVaga && status !== "indisponivel" ? (
                              <button
                                type="button"
                                onClick={() => aoVerVaga(slot)}
                                className={cn(
                                  LINHA,
                                  "min-h-12 py-1.5 hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco",
                                )}
                              >
                                {conteudo}
                              </button>
                            ) : (
                              <div className={cn(LINHA, "min-h-12 py-1.5")}>{conteudo}</div>
                            );
                          })()}
                        </li>
                      ) : null}
                      {fim.intervaloAposMinutos > 0 ? (
                        <li className={cn(LINHA, "min-h-9 items-center text-[13px] text-tinta-auxiliar")}>
                          <span className="text-sm tabular-nums">{formatarMinutos(fim.fimMinutos)}</span>
                          <span className="col-start-3 pl-1">{rotuloIntervalo(fim.intervaloAposMinutos)}</span>
                        </li>
                      ) : null}
                    </Fragment>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </section>
    </div>
  );
}
