"use client";

import { useMemo, useState } from "react";
import { Ban, Clock3, Star } from "lucide-react";
import { formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { resumirDocente, statusDisponibilidadeProfessor } from "../../dominio/gradeAnalise";
import { Etiqueta } from "../ui/etiqueta";
import { Seletor } from "../ui/seletor";
import { CartaoAulaArrastavel } from "./cartao-aula";
import { CelulaSlot } from "./celula-slot";
import { agruparPorSlot, chavePosicao, larguraMinimaSemana, type PropsVisaoBase } from "./grade-utils";

export function VisaoProfessor({
  idProfessor,
  ...base
}: PropsVisaoBase & { idProfessor: string | null }) {
  const {
    projeto,
    idCenario,
    alocacoes,
    detalhes,
    travadas,
    movidaDePorAlocacao,
    destacarAlteracoes,
    destaqueSlot,
    arrasto,
    aoAbrirAlocacao,
  } = base;
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor) ?? projeto.entidades.professores[0];
  const eventosDoProf = useMemo(
    () => new Set(projeto.matrizCurricular.filter((e) => professor && e.idProfessores.includes(professor.id)).map((e) => e.id)),
    [projeto.matrizCurricular, professor],
  );
  const alocacoesDoProf = useMemo(
    () => alocacoes.filter((a) => eventosDoProf.has(a.idEvento)),
    [alocacoes, eventosDoProf],
  );
  const turnosComAulas = useMemo(() => {
    const ids = [...new Set(alocacoesDoProf.map((a) => a.idTurno))];
    const ordenados = projeto.calendario.turnos.filter((t) => ids.includes(t.id));
    return ordenados.length > 0 ? ordenados : projeto.calendario.turnos;
  }, [alocacoesDoProf, projeto.calendario.turnos]);
  const [turnoId, setTurnoId] = useState(() => {
    const primeira = alocacoesDoProf[0]?.idTurno;
    return turnosComAulas.find((t) => t.id === primeira)?.id ?? turnosComAulas[0]?.id ?? "";
  });
  if (!professor) {
    return (
      <div className="rounded-md border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Selecione um professor para visualizar a grade.
      </div>
    );
  }
  const turno = turnosComAulas.find((t) => t.id === turnoId) ?? turnosComAulas[0]!;
  const resumo = resumirDocente(projeto, idCenario, professor.id);
  const dias = [...projeto.calendario.diasLetivos].sort((a, b) => a - b);
  const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
  const porSlot = agruparPorSlot(alocacoesDoProf.filter((a) => a.idTurno === turno.id));
  const janelas = new Set<string>();
  for (const dia of dias) {
    const indices = alocacoesDoProf
      .filter((a) => a.dia === dia && a.idTurno === turno.id)
      .map((a) => a.indiceTempo)
      .sort((a, b) => a - b);
    if (indices.length < 2) continue;
    const primeiro = indices[0]!;
    const ultimo = indices[indices.length - 1]!;
    for (let i = primeiro + 1; i < ultimo; i++) {
      if (!indices.includes(i)) janelas.add(`${dia}|${turno.id}|${i}`);
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <span className="text-xs font-semibold text-tinta">{professor.nome}</span>
        <Etiqueta variante="neutra" className="tabular-nums">
          {resumo.aulas} aulas
        </Etiqueta>
        <Etiqueta variante="neutra" className="tabular-nums">
          {resumo.diasTrabalhados} dias
        </Etiqueta>
        <Etiqueta variante={resumo.totalJanelas > 0 ? "info" : "valida"} className="tabular-nums">
          <Clock3 aria-hidden="true" size={12} />
          {resumo.totalJanelas} janela(s)
        </Etiqueta>
        <Etiqueta variante="neutra" className="tabular-nums">
          carga máxima {resumo.cargaMaxima}
        </Etiqueta>
        {turnosComAulas.length > 1 ? (
          <div className="ml-auto w-36">
            <label htmlFor="turno-visao-professor" className="sr-only">
              Turno exibido
            </label>
            <Seletor
              id="turno-visao-professor"
              valor={turno.id}
              aoMudarValor={setTurnoId}
              opcoes={turnosComAulas.map((t) => ({ valor: t.id, rotulo: t.nome }))}
              className="h-9"
            />
          </div>
        ) : null}
      </div>
      {resumo.janelas.length > 0 ? (
        <p className="px-1 text-[11px] text-tinta-secundaria">
          Janelas reais:{" "}
          {resumo.janelas
            .map((j) => `${nomeDiaSemanaCompleto(j.dia)} (${j.quantidade})`)
            .join(", ")}
          . Elas também aparecem marcadas nas células vazias entre a primeira e a última aula do dia.
        </p>
      ) : null}
      <div className="rolagem-fina min-h-0 flex-1 overflow-auto rounded-md border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco" tabIndex={0} role="region" aria-label={`Grade do professor ${professor.nome}, turno ${turno.nome}`}>
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: larguraMinimaSemana(dias.length) }}
        >
          <caption className="sr-only">
            Grade semanal do professor {professor.nome}, turno {turno.nome}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-30 w-24 border-b border-r border-borda bg-papel px-2 py-2 text-left text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
                Tempo
              </th>
              {dias.map((dia) => (
                <th key={dia} scope="col" className="sticky top-0 z-20 border-b border-r border-borda bg-papel px-2 py-2 text-left text-xs font-semibold text-tinta-secundaria last:border-r-0">
                  {nomeDiaSemanaCompleto(dia)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tempos.map((tempo) => (
              <tr key={tempo.indice}>
                <th scope="row" className="sticky left-0 z-10 border-b border-r border-borda bg-painel px-2 py-2 text-left align-top text-xs font-semibold text-tinta">
                  <span className="block">{tempo.rotulo}</span>
                  <span className="mt-0.5 block text-[10px] font-normal tabular-nums text-tinta-auxiliar">
                    {formatarMinutos(tempo.inicioMinutos)}–{formatarMinutos(tempo.fimMinutos)}
                  </span>
                </th>
                {dias.map((dia) => {
                  const chave = chavePosicao({ dia, idTurno: turno.id, indiceTempo: tempo.indice });
                  const lista = porSlot.get(chave) ?? [];
                  const status = statusDisponibilidadeProfessor(projeto, professor.id, dia, turno.id, tempo.indice);
                  const ehJanela = janelas.has(chave);
                  const fundo =
                    status === "indisponivel"
                      ? "bg-secundaria/70"
                      : status === "preferencial"
                        ? "bg-atencao-fundo/40"
                        : undefined;
                  return (
                    <td key={dia} className="border-b border-r border-borda p-0 align-top last:border-r-0">
                      <CelulaSlot
                        slot={{ dia, idTurno: turno.id, indiceTempo: tempo.indice }}
                        arrasto={arrasto}
                        className={`min-h-[62px] border-0 ${fundo ?? ""}`}
                      >
                        <div className="flex flex-col gap-1">
                          {status === "indisponivel" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-tinta-secundaria">
                              <Ban aria-hidden="true" size={11} />
                              Indisponível
                            </span>
                          ) : status === "preferencial" ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-atencao-texto">
                              <Star aria-hidden="true" size={11} />
                              Preferencial
                            </span>
                          ) : null}
                          {ehJanela ? (
                            <span className="inline-flex w-fit items-center gap-1 rounded-sm border border-info-texto/40 bg-info-fundo px-1.5 py-0.5 text-[10px] font-semibold text-info-texto">
                              <Clock3 aria-hidden="true" size={11} />
                              Janela real
                            </span>
                          ) : null}
                          {lista.map((aloc) => {
                            const detalhe = detalhes.get(aloc.id);
                            if (!detalhe) return null;
                            const destacado =
                              destaqueSlot?.dia === aloc.dia &&
                              destaqueSlot?.idTurno === aloc.idTurno &&
                              destaqueSlot?.indiceTempo === aloc.indiceTempo &&
                              (!destaqueSlot.idAlocacao || destaqueSlot.idAlocacao === aloc.id);
                            return (
                              <div key={aloc.id} className="flex flex-col gap-0.5">
                                <CartaoAulaArrastavel
                                  projeto={projeto}
                                  alocacao={aloc}
                                  detalhe={detalhe}
                                  contexto="professor"
                                  travada={travadas.has(aloc.id)}
                                  {...(destacarAlteracoes && movidaDePorAlocacao.get(aloc.id)
                                    ? { movidaDe: movidaDePorAlocacao.get(aloc.id)! }
                                    : {})}
                                  destacado={destacado}
                                  aoAbrir={() => aoAbrirAlocacao(aloc.id)}
                                />
                                {status === "indisponivel" ? (
                                  <span className="text-[10px] font-semibold text-erro-texto">
                                    Fora da disponibilidade
                                  </span>
                                ) : null}
                              </div>
                            );
                          })}
                          {lista.length === 0 && !ehJanela && status === "disponivel" ? (
                            <span className="block text-[10px] text-tinta-auxiliar">Livre</span>
                          ) : null}
                        </div>
                      </CelulaSlot>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
