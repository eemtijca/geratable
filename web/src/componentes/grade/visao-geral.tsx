"use client";

import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useTelaPequena } from "../ui/midia";
import { CartaoAulaEstatico } from "./cartao-aula";
import { chavePosicao, type PropsVisaoBase } from "./grade-utils";

const LARGURA_TURMA = 172;
const LARGURA_TURMA_CELULAR = 92;
const LARGURA_COLUNA = 108;
const ALTURA_LINHA = 70;

export function VisaoGeral({
  idTurno,
  aoAbrirAlocacao,
  ...base
}: PropsVisaoBase & { idTurno: string | null; aoAbrirAlocacao: (idAlocacao: string) => void }) {
  const {
    projeto,
    alocacoes,
    detalhes,
    travadas,
    movidaDePorAlocacao,
    destacarAlteracoes,
    destaqueSlot,
  } = base;
  const containerRef = useRef<HTMLDivElement>(null);
  const larguraTurma = useTelaPequena() ? LARGURA_TURMA_CELULAR : LARGURA_TURMA;
  const turno = projeto.calendario.turnos.find((t) => t.id === idTurno) ?? projeto.calendario.turnos[0];
  const turmas = useMemo(
    () => (turno ? projeto.entidades.turmas.filter((t) => t.idTurno === turno.id) : []),
    [projeto.entidades.turmas, turno],
  );
  const dias = useMemo(
    () => [...projeto.calendario.diasLetivos].sort((a, b) => a - b),
    [projeto.calendario.diasLetivos],
  );
  const tempos = useMemo(
    () => (turno ? [...turno.tempos].sort((a, b) => a.indice - b.indice) : []),
    [turno],
  );
  const colunas = useMemo(
    () =>
      dias.flatMap((dia) =>
        tempos.map((tempo) => ({
          dia,
          idTurno: turno?.id ?? "",
          indiceTempo: tempo.indice,
          rotulo: tempo.rotulo,
        })),
      ),
    [dias, tempos, turno],
  );
  const alocacoesPorTurmaSlot = useMemo(() => {
    const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
    const mapa = new Map<string, typeof alocacoes>();
    for (const aloc of alocacoes) {
      const evento = eventos.get(aloc.idEvento);
      if (!evento) continue;
      for (const idTurma of evento.idTurmas) {
        const chave = `${idTurma}|${chavePosicao(aloc)}`;
        const lista = mapa.get(chave);
        if (lista) lista.push(aloc);
        else mapa.set(chave, [aloc]);
      }
    }
    return mapa;
  }, [projeto.matrizCurricular, alocacoes]);

  // TanStack Virtual expõe funções não memoizáveis; o React Compiler apenas ignora este componente.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizador = useVirtualizer({
    count: turmas.length,
    getScrollElement: () => containerRef.current,
    estimateSize: () => ALTURA_LINHA,
    overscan: 4,
  });

  if (!turno || colunas.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
        Selecione um turno com tempos cadastrados para abrir a Visão Geral.
      </div>
    );
  }
  const larguraTotal = larguraTurma + colunas.length * LARGURA_COLUNA;
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-tinta-secundaria">
        <span className="font-semibold text-tinta">Visão Geral — {turno.nome}</span>
        <span className="tabular-nums">{turmas.length} turma(s)</span>
        <span className="tabular-nums">{alocacoes.length} aula(s) no cenário</span>
        <span>Matriz virtualizada com cabeçalho e primeira coluna fixos</span>
      </div>
      {turmas.length === 0 ? (
        <p className="rounded-md border border-dashed border-borda bg-painel p-4 text-sm text-tinta-secundaria">
          Nenhuma turma cadastrada neste turno.
        </p>
      ) : (
        <div
          ref={containerRef}
          className="rolagem-fina relative min-h-0 w-full max-w-full flex-1 overflow-auto rounded-md border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco"
          tabIndex={0}
          role="region"
          aria-label={`Visão geral virtualizada das turmas do turno ${turno.nome}`}
        >
          <div style={{ width: larguraTotal, minWidth: larguraTotal }}>
            <div className="sticky top-0 z-30 bg-papel">
              <div className="flex border-b border-borda" role="row">
                <div
                  className="sticky left-0 z-40 flex items-center border-r border-borda bg-papel px-2 text-xs font-semibold uppercase tracking-wide text-tinta-secundaria"
                  style={{ width: larguraTurma, minWidth: larguraTurma, height: 28 }}
                >
                  Turma
                </div>
                {dias.map((dia) => (
                  <div
                    key={dia}
                    className="flex items-center justify-center border-r border-borda px-2 text-xs font-semibold text-tinta-secundaria max-md:justify-start"
                    style={{ width: tempos.length * LARGURA_COLUNA, minWidth: tempos.length * LARGURA_COLUNA, height: 28 }}
                  >
                    {/* O bloco de um dia é mais largo que a tela do celular: o nome acompanha a rolagem. */}
                    <span className="sticky" style={{ left: larguraTurma + 8 }}>
                      {nomeDiaSemanaCompleto(dia)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex border-b border-borda" role="row">
                <div
                  className="sticky left-0 z-40 border-r border-borda bg-papel px-2 py-1 text-[10px] text-tinta-auxiliar"
                  style={{ width: larguraTurma, minWidth: larguraTurma, height: 26 }}
                >
                  dia × tempo
                </div>
                {colunas.map((coluna) => (
                  <div
                    key={`${coluna.dia}|${coluna.indiceTempo}`}
                    className="flex items-center justify-center border-r border-borda bg-papel px-1 text-[10px] font-medium tabular-nums text-tinta-secundaria"
                    style={{ width: LARGURA_COLUNA, minWidth: LARGURA_COLUNA, height: 26 }}
                  >
                    <span className="truncate" title={coluna.rotulo}>
                      {coluna.rotulo}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div style={{ height: virtualizador.getTotalSize(), position: "relative", width: larguraTotal }}>
              {virtualizador.getVirtualItems().map((item) => {
                const turma = turmas[item.index]!;
                return (
                  <div
                    key={turma.id}
                    role="row"
                    className="absolute left-0 top-0 flex border-b border-borda bg-painel"
                    style={{
                      width: larguraTotal,
                      height: item.size,
                      transform: `translateY(${item.start}px)`,
                    }}
                  >
                    <div
                      role="rowheader"
                      className="sticky left-0 z-20 flex flex-col justify-center border-r border-borda bg-painel px-2"
                      style={{ width: larguraTurma, minWidth: larguraTurma }}
                    >
                      <span className="truncate text-xs font-semibold text-tinta">{turma.nome}</span>
                      <span className="truncate text-[10px] text-tinta-secundaria">
                        {turma.quantidadeAlunos} alunos
                      </span>
                    </div>
                    {colunas.map((coluna) => {
                      const chave = `${turma.id}|${coluna.dia}|${coluna.idTurno}|${coluna.indiceTempo}`;
                      const lista = alocacoesPorTurmaSlot.get(chave) ?? [];
                      return (
                        <div
                          key={`${turma.id}|${coluna.dia}|${coluna.indiceTempo}`}
                          role="gridcell"
                          className="flex min-w-0 items-center border-r border-borda/60 p-1"
                          style={{ width: LARGURA_COLUNA, minWidth: LARGURA_COLUNA }}
                        >
                          {lista.map((aloc) => {
                            const detalhe = detalhes.get(aloc.id);
                            if (!detalhe) return null;
                            const destacado =
                              destaqueSlot?.dia === aloc.dia &&
                              destaqueSlot?.idTurno === aloc.idTurno &&
                              destaqueSlot?.indiceTempo === aloc.indiceTempo;
                            const movidaDe =
                              destacarAlteracoes ? movidaDePorAlocacao.get(aloc.id) : undefined;
                            return (
                              <CartaoAulaEstatico
                                key={aloc.id}
                                projeto={projeto}
                                alocacao={aloc}
                                detalhe={detalhe}
                                contexto="geral"
                                compacto
                                travada={travadas.has(aloc.id)}
                                {...(movidaDe ? { movidaDe } : {})}
                                destacado={destacado}
                                aoAbrir={() => aoAbrirAlocacao(aloc.id)}
                                className="min-h-[52px]"
                              />
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
