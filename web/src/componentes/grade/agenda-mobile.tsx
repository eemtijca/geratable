"use client";

import { Fragment, useMemo, useRef, useState, type TouchEvent } from "react";
import { Ban, ChevronLeft, ChevronRight, Clock3, Lock, Star } from "lucide-react";
import type { Alocacao } from "../../contratos/resultado";
import { formatarMinutos, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { statusDisponibilidadeProfessor } from "../../dominio/gradeAnalise";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { CartaoAulaEstatico } from "./cartao-aula";
import { cn } from "../ui/utilitarios";
import { agruparPorSlot, chavePosicao, rotuloIntervalo, type PropsVisaoBase } from "./grade-utils";

const DESLOCAMENTO_MINIMO_PX = 52;

export function AgendaMobile({
  visao,
  idTurma,
  idProfessor,
  idSala,
  ...base
}: PropsVisaoBase & {
  visao: "turma" | "professor" | "sala";
  idTurma: string | null;
  idProfessor: string | null;
  idSala: string | null;
}) {
  const {
    projeto,
    alocacoes,
    detalhes,
    travadas,
    movidaDePorAlocacao,
    destacarAlteracoes,
    destaqueSlot,
    aoAbrirAlocacao,
  } = base;
  const diaAgenda = useInterfaceGrade((s) => s.diaAgenda);
  const definirDiaAgenda = useInterfaceGrade((s) => s.definirDiaAgenda);
  const [panoramica, setPanoramica] = useState(false);
  const toque = useRef<{ x: number; y: number } | null>(null);

  const dias = useMemo(
    () => [...projeto.calendario.diasLetivos].sort((a, b) => a - b),
    [projeto.calendario.diasLetivos],
  );
  const diaAtual = diaAgenda && dias.includes(diaAgenda) ? diaAgenda : dias[0] ?? 1;
  const turma = projeto.entidades.turmas.find((t) => t.id === idTurma) ?? projeto.entidades.turmas[0];
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor) ?? projeto.entidades.professores[0];
  const sala = projeto.entidades.salas.find((s) => s.id === idSala) ?? projeto.entidades.salas[0];
  const eventos = useMemo(() => new Map(projeto.matrizCurricular.map((e) => [e.id, e])), [projeto.matrizCurricular]);

  const alocacoesDaEntidade = useMemo(() => {
    if (visao === "turma" && turma) {
      return alocacoes.filter((a) => eventos.get(a.idEvento)?.idTurmas.includes(turma.id));
    }
    if (visao === "professor" && professor) {
      return alocacoes.filter((a) => eventos.get(a.idEvento)?.idProfessores.includes(professor.id));
    }
    if (visao === "sala" && sala) {
      return alocacoes.filter((a) => a.idSala === sala.id);
    }
    return [];
  }, [visao, turma, professor, sala, alocacoes, eventos]);

  const turnosRelevantes = useMemo(() => {
    if (visao === "turma" && turma) {
      return projeto.calendario.turnos.filter((t) => t.id === turma.idTurno);
    }
    const ids = new Set(alocacoesDaEntidade.map((a) => a.idTurno));
    const filtrados = projeto.calendario.turnos.filter((t) => ids.has(t.id));
    return filtrados.length > 0 ? filtrados : projeto.calendario.turnos;
  }, [visao, turma, alocacoesDaEntidade, projeto.calendario.turnos]);

  const nomeEntidade =
    visao === "turma" ? turma?.nome ?? "Turma" : visao === "professor" ? professor?.nome ?? "Professor" : sala?.nome ?? "Sala";

  const trocarDia = (delta: number) => {
    const proximo = dias.indexOf(diaAtual) + delta;
    if (proximo >= 0 && proximo < dias.length) definirDiaAgenda(dias[proximo]!);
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

  if (dias.length === 0) return null;
  const porSlot = agruparPorSlot(alocacoesDaEntidade.filter((a) => a.dia === diaAtual));
  const porSlotTodos = agruparPorSlot(alocacoesDaEntidade);

  const renderizarCartao = (aloc: Alocacao, chaveContexto: "turma" | "professor" | "sala" | "geral") => {
    const detalhe = detalhes.get(aloc.id);
    if (!detalhe) return null;
    const destacado =
      destaqueSlot?.dia === aloc.dia &&
      destaqueSlot?.idTurno === aloc.idTurno &&
      destaqueSlot?.indiceTempo === aloc.indiceTempo;
    return (
      <CartaoAulaEstatico
        key={aloc.id}
        projeto={projeto}
        alocacao={aloc}
        detalhe={detalhe}
        contexto={chaveContexto}
        travada={travadas.has(aloc.id)}
        {...(destacarAlteracoes && movidaDePorAlocacao.get(aloc.id)
          ? { movidaDe: movidaDePorAlocacao.get(aloc.id)! }
          : {})}
        destacado={destacado}
        aoAbrir={() => aoAbrirAlocacao(aloc.id)}
        className="min-h-12"
      />
    );
  };

  const renderizarCelulaPanoramica = (aloc: Alocacao, rotuloTempo: string) => {
    const detalhe = detalhes.get(aloc.id);
    if (!detalhe) return null;
    const travada = travadas.has(aloc.id);
    const movidaDe = destacarAlteracoes ? movidaDePorAlocacao.get(aloc.id) : undefined;
    const destacada = destaqueSlot !== null && chavePosicao(destaqueSlot) === chavePosicao(aloc);
    // A turma ou o docente escolhido já está no título: a célula mostra a outra ponta da aula.
    const acompanhantes = (visao === "turma" ? detalhe.nomesProfessores : detalhe.nomesTurmas).join(", ");
    return (
      <button
        key={aloc.id}
        type="button"
        onClick={() => aoAbrirAlocacao(aloc.id)}
        data-aula-destacada={destacada || undefined}
        aria-label={[
          detalhe.nomeDisciplina,
          nomeDiaSemanaCompleto(aloc.dia),
          rotuloTempo,
          acompanhantes,
          travada ? "travada" : null,
          movidaDe ? `movida de ${movidaDe}` : null,
        ]
          .filter(Boolean)
          .join(", ")}
        className={cn(
          "mb-0.5 flex min-h-12 w-full min-w-0 flex-col items-start justify-center gap-0.5 rounded-sm border border-borda bg-painel py-0.5 pl-1 text-left last:mb-0 focus-visible:outline-2 focus-visible:outline-foco",
          destacada && "ring-2 ring-foco",
        )}
        style={{ borderLeft: `3px solid ${detalhe.corTextoDisciplina}` }}
      >
        <span className="flex max-w-full items-center gap-0.5">
          <span
            className="truncate rounded-sm px-1 text-[10px] font-semibold"
            style={{ backgroundColor: detalhe.corDisciplina, color: detalhe.corTextoDisciplina }}
          >
            {detalhe.siglaDisciplina}
          </span>
          {travada ? <Lock aria-hidden="true" size={10} className="shrink-0 text-tinta-secundaria" /> : null}
        </span>
        <span className="line-clamp-2 max-w-full text-[10px] leading-tight text-tinta">
          {acompanhantes || "Sem docente"}
        </span>
        {movidaDe ? (
          <span className="max-w-full truncate text-[10px] leading-tight font-medium text-atencao-texto">
            De: {movidaDe}
          </span>
        ) : null}
      </button>
    );
  };

  const janelasProfessor = (idTurno: string, indice: number): boolean => {
    if (visao !== "professor" || !professor) return false;
    const indices = alocacoesDaEntidade
      .filter((a) => a.dia === diaAtual && a.idTurno === idTurno)
      .map((a) => a.indiceTempo)
      .sort((a, b) => a - b);
    if (indices.length < 2) return false;
    const primeiro = indices[0]!;
    const ultimo = indices[indices.length - 1]!;
    return indice > primeiro && indice < ultimo && !indices.includes(indice);
  };

  // Com todos os dias na faixa, as setas são o primeiro item a ceder espaço em telas estreitas.
  const classeSeta = cn(
    "h-11 w-11 shrink-0 items-center justify-center rounded-md text-tinta-secundaria hover:bg-secundaria disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-foco",
    dias.length > 5 ? "hidden" : "hidden min-[22.5rem]:inline-flex",
  );

  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      {...(panoramica ? {} : { onTouchStart: aoIniciarToque, onTouchEnd: aoTerminarToque })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-tinta">{nomeEntidade}</p>
          <p className="text-[11px] text-tinta-secundaria">
            {panoramica ? "Toque em uma aula para abrir as ações" : "Deslize para trocar de dia"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPanoramica((valor) => !valor)}
          aria-pressed={panoramica}
          className="inline-flex h-11 items-center rounded-md border border-borda-controle bg-painel px-3 text-xs font-medium text-tinta hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
        >
          {panoramica ? "Voltar à agenda do dia" : "Semana panorâmica"}
        </button>
      </div>

      {!panoramica ? (
        <>
          <div className="flex items-center gap-1 rounded-md border border-borda bg-painel p-1">
            <button
              type="button"
              aria-label="Dia letivo anterior"
              onClick={() => trocarDia(-1)}
              disabled={dias.indexOf(diaAtual) <= 0}
              className={classeSeta}
            >
              <ChevronLeft aria-hidden="true" size={18} />
            </button>
            <div className="flex min-w-0 flex-1 gap-1">
              {dias.map((dia) => (
                <button
                  key={dia}
                  type="button"
                  aria-pressed={dia === diaAtual}
                  aria-label={nomeDiaSemanaCompleto(dia)}
                  onClick={() => definirDiaAgenda(dia)}
                  className={
                    dia === diaAtual
                      ? "min-h-11 min-w-0 flex-1 rounded-md border border-marca bg-marca-tinta text-xs font-semibold text-marca-texto"
                      : "min-h-11 min-w-0 flex-1 rounded-md border border-transparent text-xs font-medium text-tinta-secundaria hover:bg-secundaria"
                  }
                >
                  {nomeDiaSemana(dia)}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label="Próximo dia letivo"
              onClick={() => trocarDia(1)}
              disabled={dias.indexOf(diaAtual) >= dias.length - 1}
              className={classeSeta}
            >
              <ChevronRight aria-hidden="true" size={18} />
            </button>
          </div>

          <div className="flex flex-col gap-3" data-dia-agenda={diaAtual}>
            <h3 aria-live="polite" className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
              {nomeDiaSemanaCompleto(diaAtual)}
            </h3>
            {turnosRelevantes.map((turno) => {
              const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
              return (
                <section key={turno.id} className="rounded-md border border-borda bg-painel" aria-label={`Turno ${turno.nome}`}>
                  <h4 className="border-b border-borda bg-papel px-3 py-1.5 text-xs font-semibold text-tinta-secundaria">
                    {turno.nome}
                  </h4>
                  <ol className="divide-y divide-borda">
                    {tempos.map((tempo) => {
                      const chave = chavePosicao({ dia: diaAtual, idTurno: turno.id, indiceTempo: tempo.indice });
                      const lista = porSlot.get(chave) ?? [];
                      const status =
                        visao === "professor" && professor
                          ? statusDisponibilidadeProfessor(projeto, professor.id, diaAtual, turno.id, tempo.indice)
                          : "disponivel";
                      const janela = janelasProfessor(turno.id, tempo.indice);
                      return (
                        <Fragment key={tempo.indice}>
                          <li className="flex gap-2 px-2.5 py-2">
                            <div className="max-w-[35%] shrink-0 border-r border-borda pr-2">
                              <p className="text-xs font-semibold text-tinta">{tempo.rotulo}</p>
                              <p className="text-[11px] whitespace-nowrap tabular-nums text-tinta-auxiliar">
                                {formatarMinutos(tempo.inicioMinutos)}–{formatarMinutos(tempo.fimMinutos)}
                              </p>
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                              {lista.map((aloc) => renderizarCartao(aloc, visao))}
                              {lista.length === 0 ? (
                                <div className="flex min-h-11 flex-wrap items-center gap-1.5 text-[11px] text-tinta-secundaria">
                                  {status === "indisponivel" ? (
                                    <Etiqueta variante="neutra">
                                      <Ban aria-hidden="true" size={12} />
                                      Indisponível
                                    </Etiqueta>
                                  ) : status === "preferencial" ? (
                                    <Etiqueta variante="atencao">
                                      <Star aria-hidden="true" size={12} />
                                      Preferencial
                                    </Etiqueta>
                                  ) : null}
                                  {janela ? (
                                    <Etiqueta variante="info">
                                      <Clock3 aria-hidden="true" size={12} />
                                      Janela real
                                    </Etiqueta>
                                  ) : null}
                                  {status === "disponivel" && !janela ? <span>Livre</span> : null}
                                </div>
                              ) : null}
                            </div>
                          </li>
                          {tempo.intervaloAposMinutos > 0 ? (
                            <li className="bg-secundaria px-2.5 py-1.5 text-[11px] text-tinta-secundaria">
                              {rotuloIntervalo(tempo.intervaloAposMinutos)}
                            </li>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </div>
        </>
      ) : (
        <div className="rolagem-fina overflow-x-auto rounded-md border border-borda bg-painel">
          <div style={{ minWidth: `calc(2rem + ${dias.length} * 3rem)` }}>
            {turnosRelevantes.map((turno) => {
              const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
              return (
                <section key={turno.id} aria-label={`Semana panorâmica do turno ${turno.nome}`}>
                  <h3 className="border-b border-borda bg-papel px-2 py-1.5 text-xs font-semibold text-tinta-secundaria">
                    {turno.nome}
                  </h3>
                  <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
                    <caption className="sr-only">Semana panorâmica do turno {turno.nome}</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="sticky left-0 z-10 w-8 border-b border-r border-borda bg-papel py-1.5 text-center text-[10px] font-semibold text-tinta-secundaria">
                          <span className="sr-only">Tempo</span>
                        </th>
                        {dias.map((dia) => (
                          <th key={dia} scope="col" className="border-b border-borda bg-papel py-1.5 text-center text-[11px] font-semibold text-tinta-secundaria">
                            {nomeDiaSemana(dia)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tempos.map((tempo) => (
                        <Fragment key={tempo.indice}>
                          <tr>
                            <th scope="row" className="sticky left-0 z-10 border-b border-r border-borda bg-painel text-center text-[11px] font-medium text-tinta-secundaria">
                              {tempo.indice + 1}º
                            </th>
                            {dias.map((dia) => {
                              const chave = chavePosicao({ dia, idTurno: turno.id, indiceTempo: tempo.indice });
                              const lista = porSlotTodos.get(chave) ?? [];
                              return (
                                <td key={dia} className="border-b border-r border-borda/70 p-0.5 align-top last:border-r-0">
                                  {lista.length > 0 ? (
                                    lista.map((aloc) => renderizarCelulaPanoramica(aloc, tempo.rotulo))
                                  ) : (
                                    <div className="min-h-12" aria-hidden="true" />
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                          {tempo.intervaloAposMinutos > 0 ? (
                            <tr>
                              <td
                                colSpan={dias.length + 1}
                                className="border-b border-borda bg-secundaria px-2 py-0.5 text-[10px] text-tinta-secundaria"
                              >
                                {rotuloIntervalo(tempo.intervaloAposMinutos)}
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
