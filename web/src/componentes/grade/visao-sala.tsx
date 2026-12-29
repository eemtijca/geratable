"use client";

import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { detalharAlocacao } from "../../dominio/gradeAnalise";
import { Etiqueta } from "../ui/etiqueta";
import { Seletor } from "../ui/seletor";
import { CartaoAulaArrastavel } from "./cartao-aula";
import { CelulaSlot } from "./celula-slot";
import { agruparPorSlot, chavePosicao, larguraMinimaSemana, type PropsVisaoBase } from "./grade-utils";

export function VisaoSala({ idSala, ...base }: PropsVisaoBase & { idSala: string | null }) {
  const {
    projeto,
    alocacoes,
    detalhes,
    travadas,
    movidaDePorAlocacao,
    destacarAlteracoes,
    destaqueSlot,
    arrasto,
    aoAbrirAlocacao,
  } = base;
  const sala = projeto.entidades.salas.find((s) => s.id === idSala) ?? projeto.entidades.salas[0];
  const alocacoesDaSala = useMemo(
    () => alocacoes.filter((a) => sala && a.idSala === sala.id),
    [alocacoes, sala],
  );
  const turnosComAulas = useMemo(() => {
    const ids = [...new Set(alocacoesDaSala.map((a) => a.idTurno))];
    const ordenados = projeto.calendario.turnos.filter((t) => ids.includes(t.id));
    return ordenados.length > 0 ? ordenados : projeto.calendario.turnos;
  }, [alocacoesDaSala, projeto.calendario.turnos]);
  const [turnoId, setTurnoId] = useState(() => {
    const primeira = alocacoesDaSala[0]?.idTurno;
    return turnosComAulas.find((t) => t.id === primeira)?.id ?? turnosComAulas[0]?.id ?? "";
  });
  if (!sala) {
    return (
      <div className="rounded-md border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Selecione uma sala ou espaço para visualizar a grade.
      </div>
    );
  }
  const turno = turnosComAulas.find((t) => t.id === turnoId) ?? turnosComAulas[0]!;
  const dias = [...projeto.calendario.diasLetivos].sort((a, b) => a - b);
  const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
  const porSlot = agruparPorSlot(alocacoesDaSala.filter((a) => a.idTurno === turno.id));
  const excessos = alocacoesDaSala.filter((a) => detalharAlocacao(projeto, a).excessoLotacao).length;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-1">
        <span className="text-xs font-semibold text-tinta">{sala.nome}</span>
        <Etiqueta variante="neutra" className="tabular-nums">
          capacidade {sala.capacidade}
        </Etiqueta>
        <Etiqueta variante="neutra" className="tabular-nums">
          {alocacoesDaSala.length} aula(s)
        </Etiqueta>
        {excessos > 0 ? (
          <Etiqueta variante="erro" className="tabular-nums">
            <AlertTriangle aria-hidden="true" size={12} />
            {excessos} excesso(s) de lotação
          </Etiqueta>
        ) : null}
        {turnosComAulas.length > 1 ? (
          <div className="ml-auto w-36">
            <label htmlFor="turno-visao-sala" className="sr-only">
              Turno exibido
            </label>
            <Seletor
              id="turno-visao-sala"
              valor={turno.id}
              aoMudarValor={setTurnoId}
              opcoes={turnosComAulas.map((t) => ({ valor: t.id, rotulo: t.nome }))}
              className="h-9"
            />
          </div>
        ) : null}
      </div>
      <div className="rolagem-fina min-h-0 flex-1 overflow-auto rounded-md border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco" tabIndex={0} role="region" aria-label={`Grade da sala ${sala.nome}, turno ${turno.nome}`}>
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: larguraMinimaSemana(dias.length) }}
        >
          <caption className="sr-only">
            Grade semanal da sala {sala.nome}, turno {turno.nome}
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
                  return (
                    <td key={dia} className="border-b border-r border-borda p-0 align-top last:border-r-0">
                      <CelulaSlot
                        slot={{ dia, idTurno: turno.id, indiceTempo: tempo.indice }}
                        arrasto={arrasto}
                        className="min-h-[64px] border-0"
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
                              <div key={aloc.id} className="flex flex-col gap-0.5">
                                <CartaoAulaArrastavel
                                  projeto={projeto}
                                  alocacao={aloc}
                                  detalhe={detalhe}
                                  contexto="sala"
                                  travada={travadas.has(aloc.id)}
                                  {...(destacarAlteracoes && movidaDePorAlocacao.get(aloc.id)
                                    ? { movidaDe: movidaDePorAlocacao.get(aloc.id)! }
                                    : {})}
                                  destacado={destacado}
                                  aoAbrir={() => aoAbrirAlocacao(aloc.id)}
                                />
                                <Etiqueta
                                  variante={detalhe.excessoLotacao ? "erro" : "neutra"}
                                  className="w-fit tabular-nums"
                                >
                                  {detalhe.excessoLotacao ? <AlertTriangle aria-hidden="true" size={11} /> : null}
                                  {detalhe.quantidadeAlunos}/{detalhe.capacidadeSala ?? "—"} alunos
                                  {detalhe.excessoLotacao ? " · excesso" : ""}
                                </Etiqueta>
                              </div>
                            );
                          })}
                          {lista.length === 0 ? (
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
