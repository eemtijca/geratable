"use client";

import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { diasEmOrdem } from "../../dominio/calendario";
import type { AulaNaGrade } from "../../dominio/gradeAnalise";
import { chaveSlot } from "../../dominio/gradeBlocos";
import { nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useTelaPequena } from "../ui/midia";
import { cn } from "../ui/utilitarios";
import { CartaoAula } from "./cartao-aula";

const LARGURA_TURMA = 172;
const LARGURA_TURMA_CELULAR = 92;
const LARGURA_COLUNA = 108;
const ALTURA_LINHA = 70;
const CLASSE_CELULA = "border-b border-r border-borda";
const CLASSE_TITULO = "sticky z-20 bg-papel text-xs font-semibold text-tinta-secundaria";

/** Todas as turmas de um turno, uma por linha. Só as linhas à vista vão para a página. */
export function VisaoGeral({
  projeto,
  grade,
  idTurno,
  aoAbrirAula,
}: {
  projeto: ProjetoGrade;
  grade: readonly AulaNaGrade[];
  idTurno: string;
  aoAbrirAula: (idAlocacao: string) => void;
}) {
  const rolagem = useRef<HTMLDivElement>(null);
  const larguraTurma = useTelaPequena() ? LARGURA_TURMA_CELULAR : LARGURA_TURMA;
  const dias = diasEmOrdem(projeto.calendario);
  const { nome, tempos } = projeto.calendario.turnos.find(({ id }) => id === idTurno)!;
  const colunas = dias.flatMap((dia) =>
    tempos.map(({ indice, rotulo }) => ({ dia, idTurno, indiceTempo: indice, rotulo })),
  );
  // Por turma e horário. Entra também a turma que mudou de turno e ainda tem aula neste.
  const { turmas, aulas } = useMemo(() => {
    const aulas = new Map<string, AulaNaGrade[]>();
    const comAula = new Set<string>();
    for (const aula of grade) {
      if (aula.idTurno !== idTurno) continue;
      for (const { id } of aula.turmas) {
        const chave = `${id}|${chaveSlot(aula)}`;
        aulas.set(chave, [...(aulas.get(chave) ?? []), aula]);
        comAula.add(id);
      }
    }
    const turmas = projeto.entidades.turmas.filter((turma) => turma.idTurno === idTurno || comAula.has(turma.id));
    return { turmas, aulas };
  }, [grade, projeto.entidades.turmas, idTurno]);

  // TanStack Virtual expõe funções não memoizáveis; o React Compiler apenas ignora este componente.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizador = useVirtualizer({
    count: turmas.length,
    getScrollElement: () => rolagem.current,
    estimateSize: () => ALTURA_LINHA,
    overscan: 4,
  });
  const linhas = virtualizador.getVirtualItems();
  const acima = linhas[0]?.start ?? 0;
  const abaixo = virtualizador.getTotalSize() - (linhas.at(-1)?.end ?? 0);

  return (
    <div
      ref={rolagem}
      className="rolagem-fina h-full overflow-auto rounded-lg border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-foco"
      tabIndex={0}
      role="region"
      aria-label={`Visão geral do turno ${nome}`}
    >
      <table
        className="table-fixed border-separate border-spacing-0"
        style={{ width: larguraTurma + colunas.length * LARGURA_COLUNA }}
        aria-rowcount={turmas.length + 2}
      >
        <thead>
          <tr>
            <th
              rowSpan={2}
              scope="col"
              className={cn(CLASSE_CELULA, CLASSE_TITULO, "left-0 top-0 z-30 px-2 text-left")}
              style={{ width: larguraTurma }}
            >
              Turma
            </th>
            {dias.map((dia) => (
              <th
                key={dia}
                scope="colgroup"
                colSpan={tempos.length}
                className={cn(CLASSE_CELULA, CLASSE_TITULO, "top-0 h-7 px-2 text-left")}
              >
                {/* O bloco de um dia é mais largo que a tela do celular: o nome acompanha a rolagem. */}
                <span className="sticky" style={{ left: larguraTurma + 8 }}>
                  {nomeDiaSemanaCompleto(dia)}
                </span>
              </th>
            ))}
          </tr>
          <tr>
            {colunas.map((coluna) => (
              <th
                key={chaveSlot(coluna)}
                scope="col"
                title={coluna.rotulo}
                className={cn(
                  CLASSE_CELULA,
                  CLASSE_TITULO,
                  "top-7 h-[26px] truncate px-1 text-center text-[10px] font-medium tabular-nums",
                )}
              >
                {coluna.rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {acima > 0 ? <tr aria-hidden="true" style={{ height: acima }} /> : null}
          {linhas.map(({ index }) => {
            const turma = turmas[index]!;
            return (
              <tr key={turma.id} aria-rowindex={index + 3} style={{ height: ALTURA_LINHA }}>
                <th
                  scope="row"
                  className={cn(
                    CLASSE_CELULA,
                    "sticky left-0 z-10 truncate bg-painel px-2 text-left text-xs font-semibold text-tinta",
                  )}
                >
                  {turma.nome}
                </th>
                {colunas.map((coluna) => (
                  <td key={chaveSlot(coluna)} className={cn(CLASSE_CELULA, "p-0")}>
                    <div className="flex h-[69px] items-center p-1">
                      {aulas.get(`${turma.id}|${chaveSlot(coluna)}`)?.map((aula) => (
                        <CartaoAula
                          key={aula.id}
                          aula={aula}
                          visao="geral"
                          compacto
                          className="min-h-[52px]"
                          onClick={() => aoAbrirAula(aula.id)}
                        />
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            );
          })}
          {abaixo > 0 ? <tr aria-hidden="true" style={{ height: abaixo }} /> : null}
        </tbody>
      </table>
    </div>
  );
}
