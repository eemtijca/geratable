"use client";

import { Fragment, useRef, type ReactNode, type TouchEvent } from "react";
import { ChevronRight, Lock } from "lucide-react";
import type { TempoTurno } from "../../contratos/calendario";
import type { Disciplina } from "../../contratos/entidades";
import { diasEmOrdem } from "../../dominio/calendario";
import { recortarGrade } from "../../dominio/gradeAnalise";
import { chaveSlot } from "../../dominio/gradeBlocos";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import { contar, formatarMinutos, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { cn } from "../ui/utilitarios";
import {
  descreverAula,
  posicaoCurta,
  problemaDaAula,
  rotularAula,
  rotuloDeBloco,
  rotuloIntervalo,
  type PropsVisao,
} from "./grade-utils";
import { MarcaHorario } from "./marca-horario";
import { SalaBase } from "./sala-base";

const DESLOCAMENTO_MINIMO_PX = 52;
const CLASSE_LINHA =
  "relative grid w-full grid-cols-[2.875rem_1.25rem_minmax(0,1fr)] items-stretch gap-x-2 px-4 text-left";
const CLASSE_TOCAVEL =
  "hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco";

/** O horário e o trilho, que na aula tem a cor da disciplina e no horário vago é um ponto vazado. */
function Linha({ inicio, fim, disciplina, children }: {
  inicio: TempoTurno;
  fim?: TempoTurno;
  disciplina?: Disciplina;
  children: ReactNode;
}) {
  const cores = disciplina && coresDisciplinaParaFundo(disciplina.corHex);
  return (
    <>
      <span className="flex flex-col justify-center text-sm tabular-nums leading-tight text-tinta-auxiliar">
        <span className={fim && "font-semibold text-tinta-secundaria"}>{formatarMinutos(inicio.inicioMinutos)}</span>
        {fim ? <span className="text-xs">{formatarMinutos(fim.fimMinutos)}</span> : null}
      </span>
      <span aria-hidden="true" className="grid place-items-center">
        {cores ? (
          <span
            className="size-2.5 rounded-full"
            style={{ backgroundColor: cores.texto, boxShadow: `0 0 0 4px ${cores.fundo}` }}
          />
        ) : (
          <span className="size-[9px] rounded-full border-[1.5px] border-borda-controle bg-painel" />
        )}
      </span>
      {children}
    </>
  );
}

/** Um dia por vez, em linha do tempo, com a faixa dos dias em cima. */
export function AgendaDia({ projeto, grade, visao, id, aoAbrirAula, aoVerVaga }: PropsVisao) {
  const escolhido = useInterfaceGrade((s) => s.dia);
  const destaque = useInterfaceGrade((s) => s.destaque);
  const mostrarMudancas = useInterfaceGrade((s) => s.destacarAlteracoes);
  const toque = useRef<{ x: number; y: number } | null>(null);

  const dias = diasEmOrdem(projeto.calendario);
  const dia = dias.find((item) => item === escolhido) ?? dias[0]!;
  const { aulas, cartoes, turnos, marcas } = recortarGrade(projeto, grade, visao, id);
  const ocupados = new Set(aulas.map(chaveSlot));
  const idSalaBase =
    visao === "turma" ? projeto.entidades.turmas.find((turma) => turma.id === id)?.idSalaBase : undefined;

  const mostrar = (novo: number) => useInterfaceGrade.setState({ dia: novo });
  const aoIniciarToque = ({ touches }: TouchEvent) => {
    const dedo = touches[0];
    toque.current = dedo && touches.length === 1 ? { x: dedo.clientX, y: dedo.clientY } : null;
  };
  const aoTerminarToque = ({ changedTouches }: TouchEvent) => {
    const inicio = toque.current;
    const dedo = changedTouches[0];
    toque.current = null;
    if (!inicio || !dedo) return;
    const dx = inicio.x - dedo.clientX;
    if (Math.abs(dx) < Math.max(DESLOCAMENTO_MINIMO_PX, Math.abs(inicio.y - dedo.clientY))) return;
    const vizinho = dias[dias.indexOf(dia) + Math.sign(dx)];
    if (vizinho !== undefined) mostrar(vizinho);
  };

  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      onTouchStart={aoIniciarToque}
      onTouchEnd={aoTerminarToque}
      data-dia-agenda={dia}
    >
      <div role="group" aria-label="Dia exibido" className="flex gap-0.5 rounded-lg border border-borda bg-painel p-1">
        {dias.map((item) => {
          const total = aulas.filter((aula) => aula.dia === item).length;
          const atual = item === dia;
          return (
            <button
              key={item}
              type="button"
              aria-pressed={atual}
              aria-label={`${nomeDiaSemanaCompleto(item)}, ${contar(total, "aula", "aulas")}`}
              onClick={() => mostrar(item)}
              className={cn(
                "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center rounded-[14px] px-0.5 leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
                atual ? "bg-marca text-white" : "text-tinta hover:bg-secundaria",
              )}
            >
              <span className="text-base font-semibold">{nomeDiaSemana(item)}</span>
              <span className={cn("max-w-full truncate text-xs tabular-nums", !atual && "text-tinta-auxiliar")}>
                {dias.length > 5 ? total : contar(total, "aula", "aulas")}
              </span>
            </button>
          );
        })}
      </div>

      <section aria-labelledby="titulo-dia-agenda" className="overflow-hidden rounded-lg border border-borda bg-painel">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-b border-borda px-4 py-2">
          <h2 id="titulo-dia-agenda" aria-live="polite" className="text-[17px] font-semibold tracking-tight text-tinta">
            {nomeDiaSemanaCompleto(dia)}
          </h2>
          {visao === "turma" ? <SalaBase projeto={projeto} idTurma={id} /> : null}
        </div>
        {turnos.map((turno) => (
          <div key={turno.id} className="[&+&]:border-t [&+&]:border-borda">
            {turnos.length > 1 ? (
              <h3 className="px-4 pt-3 text-[13px] font-semibold text-tinta-secundaria">{turno.nome}</h3>
            ) : null}
            <ol
              aria-label={`Turno ${turno.nome}`}
              className="relative py-1.5 before:absolute before:bottom-8 before:left-[5rem] before:top-8 before:w-px before:bg-borda before:content-['']"
            >
              {turno.tempos.map((tempo) => {
                const slot = { dia, idTurno: turno.id, indiceTempo: tempo.indice };
                const marca = marcas.get(chaveSlot(slot));
                const cabeAlgo = aoVerVaga && marca !== "indisponivel";
                const vaga = (
                  <Linha inicio={tempo}>
                    <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 pl-1 text-sm text-tinta-auxiliar">
                      <MarcaHorario marca={marca} />
                      {cabeAlgo ? (
                        <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-marca-texto">
                          Ver o que cabe
                          <ChevronRight aria-hidden="true" size={15} />
                        </span>
                      ) : null}
                    </span>
                  </Linha>
                );
                return (
                  <Fragment key={tempo.indice}>
                    {cartoes
                      .filter(([primeira]) => chaveSlot(primeira) === chaveSlot(slot))
                      .map((bloco) => {
                        const [aula] = bloco;
                        const fim = turno.tempos[tempo.indice + bloco.length - 1]!;
                        const { quem, onde } = descreverAula(bloco, visao);
                        const travada = bloco.some((item) => item.travada);
                        const origem = mostrarMudancas ? aula.mudanca?.origem : undefined;
                        const problema = bloco.map((item) => problemaDaAula(item, marcas)).find(Boolean);
                        const destacada = bloco.some((item) => item.id === destaque?.idAlocacao);
                        const horario = `${formatarMinutos(tempo.inicioMinutos)} a ${formatarMinutos(fim.fimMinutos)}`;
                        return (
                          <li key={aula.id}>
                            <button
                              type="button"
                              onClick={() => aoAbrirAula(aula.id)}
                              data-aula-destacada={destacada || undefined}
                              aria-label={rotularAula([aula.disciplina.nome, horario, quem, onde], travada, origem)}
                              className={cn(
                                CLASSE_LINHA,
                                CLASSE_TOCAVEL,
                                "py-2.5",
                                bloco.length > 1 ? "min-h-[5.5rem]" : "min-h-[4.25rem]",
                                destacada && "bg-marca-tinta hover:bg-marca-tinta",
                              )}
                            >
                              <Linha inicio={tempo} fim={fim} disciplina={aula.disciplina}>
                                <span className="flex min-w-0 flex-col justify-center gap-0.5 pl-1">
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <span className="min-w-0 break-words text-[15px] font-semibold leading-snug tracking-tight text-tinta">
                                      {aula.disciplina.nome}
                                    </span>
                                    {travada ? <Lock aria-hidden="true" size={14} className="text-tinta-auxiliar" /> : null}
                                  </span>
                                  <span className="break-words text-[13px] leading-snug text-tinta-auxiliar">
                                    {idSalaBase && bloco.every(({ idSala }) => idSala === idSalaBase)
                                      ? quem
                                      : `${quem}, ${onde}`}
                                  </span>
                                  <span className="mt-0.5 flex flex-wrap gap-1 empty:hidden">
                                    {bloco.length > 1 ? <Etiqueta>{rotuloDeBloco(bloco.length)}</Etiqueta> : null}
                                    {origem ? <Etiqueta variante="atencao">De: {posicaoCurta(origem)}</Etiqueta> : null}
                                    {problema ? <Etiqueta variante="erro">{problema}</Etiqueta> : null}
                                  </span>
                                </span>
                              </Linha>
                            </button>
                          </li>
                        );
                      })}
                    {ocupados.has(chaveSlot(slot)) ? null : (
                      <li>
                        {cabeAlgo ? (
                          <button
                            type="button"
                            onClick={() => aoVerVaga(slot)}
                            className={cn(CLASSE_LINHA, CLASSE_TOCAVEL, "min-h-12 py-1.5")}
                          >
                            {vaga}
                          </button>
                        ) : (
                          <div className={cn(CLASSE_LINHA, "min-h-12 py-1.5")}>{vaga}</div>
                        )}
                      </li>
                    )}
                    {tempo.intervaloAposMinutos > 0 ? (
                      <li className={cn(CLASSE_LINHA, "min-h-9 items-center text-[13px] text-tinta-auxiliar")}>
                        <span className="text-sm tabular-nums">{formatarMinutos(tempo.fimMinutos)}</span>
                        <span className="col-start-3 pl-1">{rotuloIntervalo(tempo.intervaloAposMinutos)}</span>
                      </li>
                    ) : null}
                  </Fragment>
                );
              })}
            </ol>
          </div>
        ))}
      </section>
    </div>
  );
}
