"use client";

import { Fragment, useId } from "react";
import { AlertTriangle, Clock3 } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { diasEmOrdem } from "../../dominio/calendario";
import { juntarSeguidas, recortarGrade, type AulaNaGrade, type VisaoEntidade } from "../../dominio/gradeAnalise";
import { chaveSlot, listarJanelas } from "../../dominio/gradeBlocos";
import {
  agruparPor,
  contar,
  descreverHorario,
  enumerar,
  formatarMinutos,
  nomeDiaSemana,
  nomeDiaSemanaCompleto,
} from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { Etiqueta } from "../ui/etiqueta";
import { useTelaPequena } from "../ui/midia";
import { cn } from "../ui/utilitarios";
import { CelulaSlot } from "./arraste";
import { CartaoArrastavel } from "./cartao-aula";
import { larguraMinimaSemana, problemaDaAula, rotuloIntervalo, type PropsVisao } from "./grade-utils";
import { MarcaHorario } from "./marca-horario";
import { SalaBase } from "./sala-base";

/** A altura da linha segue a duração do tempo, sem passar do mínimo em que o texto e o toque cabem. */
const ESCALA = { pixelsPorMinuto: 1.4, alturaMinima: 68 };
/** No celular a semana inteira cabe na largura: sigla, primeiro nome e linhas mais baixas. */
const ESCALA_COMPACTA = { pixelsPorMinuto: 1.1, alturaMinima: 54 };

const CLASSE_VAGA =
  "flex w-full min-w-0 flex-1 flex-col items-start rounded-bloco border border-dashed border-borda px-1.5 py-1.5 text-left text-[11px] font-medium leading-tight text-tinta-auxiliar";

/** A semana de uma turma, de um professor ou de uma sala, com todos os turnos em que há aula. */
export function TabelaSemana({ projeto, grade, visao, id, aoAbrirAula, aoVerVaga }: PropsVisao) {
  const idLegenda = useId();
  const compacta = useTelaPequena();
  const { pixelsPorMinuto, alturaMinima } = compacta ? ESCALA_COMPACTA : ESCALA;
  const dias = diasEmOrdem(projeto.calendario);
  const { aulas, turnos, marcas } = recortarGrade(projeto, grade, visao, id);
  const porHorario = agruparPor(aulas, chaveSlot);
  // Num horário com mais de uma aula nada se emenda, para o texto de nenhuma delas sumir.
  const sozinhas = aulas.filter((aula) => porHorario.get(chaveSlot(aula))!.length === 1);
  const emendas = new Map(
    juntarSeguidas(turnos, sozinhas).flatMap((bloco) =>
      bloco.map((aula, posicao) => [aula.id, { acima: posicao > 0, abaixo: posicao < bloco.length - 1 }] as const),
    ),
  );
  const { turmas, professores, salas } = projeto.entidades;
  const [quem, lista] = {
    turma: ["da turma", turmas],
    professor: ["do professor", professores],
    sala: ["da sala", salas],
  }[visao] as [string, readonly { id: string; nome: string }[]];
  const idSalaBase = visao === "turma" ? turmas.find((turma) => turma.id === id)?.idSalaBase : undefined;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1 empty:hidden">
        <Resumo projeto={projeto} aulas={aulas} visao={visao} id={id} />
      </div>
      <div
        className="rolagem-fina min-h-0 flex-1 overflow-auto rounded-lg border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco"
        tabIndex={0}
        role="region"
        aria-labelledby={idLegenda}
      >
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: compacta ? `${2.75 * (dias.length + 1)}rem` : larguraMinimaSemana(dias.length) }}
        >
          <caption id={idLegenda} className="sr-only">
            Grade {quem} {lista.find((item) => item.id === id)?.nome}
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className={cn(
                  "sticky left-0 top-0 z-30 border-b border-r border-borda bg-painel",
                  compacta ? "w-11" : "w-24",
                )}
              >
                <span className="sr-only">Tempo</span>
              </th>
              {dias.map((dia) => {
                const total = contar(aulas.filter((aula) => aula.dia === dia).length, "aula", "aulas");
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
                        onClick={() => useInterfaceGrade.setState({ dia, escalaCelular: "dia" })}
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
          {turnos.map((turno) => (
            <tbody key={turno.id}>
              {turnos.length > 1 ? (
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={dias.length + 1}
                    className="border-b border-borda bg-papel px-2 py-1.5 text-left text-[13px] font-semibold text-tinta-secundaria"
                  >
                    <span className="sticky left-2">{turno.nome}</span>
                  </th>
                </tr>
              ) : null}
              {turno.tempos.map((tempo) => {
                const duracao = tempo.fimMinutos - tempo.inicioMinutos;
                const altura = Math.max(alturaMinima, Math.round(duracao * pixelsPorMinuto));
                return (
                  <Fragment key={tempo.indice}>
                    <tr style={{ height: altura }}>
                      <th
                        scope="row"
                        className={cn(
                          "sticky left-0 z-10 border-b border-r border-borda bg-painel py-1.5 text-right align-top",
                          compacta ? "px-1 text-[11px]" : "px-2 text-xs",
                        )}
                      >
                        <span className="block font-semibold tabular-nums text-tinta-secundaria">
                          {formatarMinutos(tempo.inicioMinutos)}
                        </span>
                        <span
                          className={
                            compacta
                              ? "sr-only"
                              : "block break-words text-[11px] font-normal leading-tight text-tinta-auxiliar"
                          }
                        >
                          {tempo.rotulo}
                        </span>
                      </th>
                      {dias.map((dia) => {
                        const slot = { dia, idTurno: turno.id, indiceTempo: tempo.indice };
                        const marca = marcas.get(chaveSlot(slot));
                        const doHorario = porHorario.get(chaveSlot(slot)) ?? [];
                        const emenda = emendas.get(doHorario[0]?.id ?? "");
                        const vago = <MarcaHorario marca={marca} compacta={compacta} />;
                        return (
                          <td
                            key={dia}
                            className={cn(
                              "h-px border-b border-r border-borda p-0 align-top last:border-r-0",
                              emenda?.abaixo && "border-b-0",
                            )}
                          >
                            <CelulaSlot
                              slot={slot}
                              className={cn(
                                marca === "indisponivel" && "bg-secundaria/70",
                                emenda?.acima && "pt-0",
                                emenda?.abaixo && "pb-0",
                              )}
                              style={{ minHeight: altura }}
                            >
                              {doHorario.map((aula) => (
                                <Fragment key={aula.id}>
                                  <CartaoArrastavel
                                    aula={aula}
                                    visao={visao}
                                    compacto={compacta}
                                    idSalaBase={idSalaBase}
                                    continuaAcima={emenda?.acima}
                                    continuaAbaixo={emenda?.abaixo}
                                    className={compacta ? "min-h-10 px-1" : undefined}
                                    onClick={() => aoAbrirAula(aula.id)}
                                  />
                                  <Problema texto={problemaDaAula(aula, marcas)} compacto={compacta} />
                                </Fragment>
                              ))}
                              {doHorario.length > 0 ? null : aoVerVaga && marca !== "indisponivel" ? (
                                <button
                                  type="button"
                                  onClick={() => aoVerVaga(slot)}
                                  className={cn(
                                    CLASSE_VAGA,
                                    "hover:border-marca hover:bg-marca-tinta/50 hover:text-marca-texto focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco",
                                  )}
                                >
                                  {vago}
                                  <span className="sr-only">, {descreverHorario(turnos, slot)}. Ver o que cabe.</span>
                                </button>
                              ) : (
                                <div className={CLASSE_VAGA}>{vago}</div>
                              )}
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
          ))}
        </table>
      </div>
    </div>
  );
}

function Problema({ texto, compacto }: { texto: string | null; compacto: boolean }) {
  if (!texto) return null;
  return (
    <span className="flex items-center gap-1 px-1 text-[10px] font-semibold leading-tight text-erro-texto">
      <AlertTriangle aria-hidden="true" size={11} />
      <span className={compacto ? "sr-only" : undefined}>{texto}</span>
    </span>
  );
}

/** O que vale para a semana toda de quem está em exibição. */
function Resumo({
  projeto,
  aulas,
  visao,
  id,
}: {
  projeto: ProjetoGrade;
  aulas: readonly AulaNaGrade[];
  visao: VisaoEntidade;
  id: string;
}) {
  const { turmas, professores, salas } = projeto.entidades;
  if (visao === "turma") {
    const origem = turmas.find((turma) => turma.id === turmas.find((item) => item.id === id)?.idTurmaPai);
    const subgrupos = turmas.filter(({ idTurmaPai }) => idTurmaPai === id);
    return (
      <>
        <SalaBase projeto={projeto} idTurma={id} />
        {origem ? <Etiqueta>Subgrupo de {origem.nome}</Etiqueta> : null}
        {subgrupos.length > 0 ? <Etiqueta>Subgrupos: {enumerar(subgrupos.map(({ nome }) => nome))}</Etiqueta> : null}
      </>
    );
  }
  const total = contar(aulas.length, "aula", "aulas");
  if (visao === "professor") {
    const maximo = professores.find((professor) => professor.id === id)?.cargaSemanalMaxima;
    const janelas = listarJanelas(aulas).length;
    return (
      <>
        <Etiqueta className="tabular-nums">
          {total} de {maximo}
        </Etiqueta>
        <Etiqueta className="tabular-nums">{contar(new Set(aulas.map(({ dia }) => dia)).size, "dia", "dias")}</Etiqueta>
        {janelas > 0 ? (
          <Etiqueta variante="info" className="tabular-nums">
            <Clock3 aria-hidden="true" size={12} />
            {contar(janelas, "janela", "janelas")}
          </Etiqueta>
        ) : null}
      </>
    );
  }
  const excessos = aulas.filter(({ excesso }) => excesso).length;
  return (
    <>
      <Etiqueta className="tabular-nums">
        {contar(salas.find((sala) => sala.id === id)?.capacidade ?? 0, "lugar", "lugares")}
      </Etiqueta>
      <Etiqueta className="tabular-nums">{total}</Etiqueta>
      {excessos > 0 ? (
        <Etiqueta variante="erro" className="tabular-nums">
          <AlertTriangle aria-hidden="true" size={12} />
          {contar(excessos, "aula acima", "aulas acima")} da lotação
        </Etiqueta>
      ) : null}
    </>
  );
}
