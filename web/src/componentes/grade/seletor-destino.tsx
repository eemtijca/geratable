"use client";

import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { AulaNaGrade } from "../../dominio/gradeAnalise";
import { agruparPor, contar, descreverHorario, formatarMinutos } from "../../dominio/utilidades";
import { podeForcar, type EstadoSlotViabilidade, type ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { Etiqueta } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Recolhido } from "../ui/recolhido";
import { efeitoNoCusto } from "./grade-utils";

/** Do que não mexe no resto da grade para o que mexe. */
const ORDEM: EstadoSlotViabilidade[] = ["livre", "aviso", "troca"];

/** Os horários para onde a aula pode ir e, recolhidos, os bloqueados com o motivo. */
export function SeletorDestino({
  projeto,
  grade,
  destinos,
  atual,
  aoEscolher,
  aoForcar,
}: {
  projeto: ProjetoGrade;
  grade: readonly AulaNaGrade[];
  destinos: readonly ResultadoSlotViabilidade[];
  /** A aula que vai mudar de lugar. As da bancada ainda não têm um. */
  atual?: AulaNaGrade;
  aoEscolher: (destino: ResultadoSlotViabilidade) => void;
  aoForcar?: (destino: ResultadoSlotViabilidade) => void;
}) {
  const possiveis = ORDEM.flatMap((estado) => destinos.filter((destino) => destino.estado === estado));
  const bloqueados = destinos.filter(({ estado }) => estado === "bloqueado");
  // O que é igual em todos os destinos não ajuda a escolher entre eles.
  const turnos = projeto.calendario.turnos.filter(({ id }) => destinos.some(({ idTurno }) => idTurno === id));
  const primeiras = destinos.flatMap(({ aulas }) => aulas.slice(0, 1));
  const variaSala = new Set([...primeiras, ...(atual ? [atual] : [])].map(({ idSala }) => idSala)).size > 1;

  const complemento = ({ idTurno, indiceTempo, aulas }: ResultadoSlotViabilidade) => {
    const tempo = turnos.find(({ id }) => id === idTurno)!.tempos[indiceTempo]!;
    const sala = variaSala && projeto.entidades.salas.find(({ id }) => id === aulas[0]?.idSala);
    return [formatarMinutos(tempo.inicioMinutos), sala && sala.nome].filter(Boolean).join(", ");
  };
  const nomearAula = (id: string | undefined) => {
    const aula = grade.find((item) => item.id === id)!;
    return [aula.disciplina, ...aula.turmas].map(({ nome }) => nome).join(", ");
  };

  return (
    <div className="flex flex-col gap-3">
      {atual ? (
        <p className="text-sm text-tinta-secundaria">Horário atual: {descreverHorario(turnos, atual)}</p>
      ) : null}
      {possiveis.length === 0 ? (
        <p className="text-sm text-tinta-secundaria">Nenhum horário aceita esta aula.</p>
      ) : (
        <Lista>
          {possiveis.map((destino) => {
            const troca = destino.estado === "troca";
            const custo = efeitoNoCusto(destino.deltaPontuacao);
            return (
              <LinhaQueAbre
                key={destino.chave}
                acao={troca ? "Trocar para" : atual ? "Mover para" : "Encaixar em"}
                aoAbrir={() => aoEscolher(destino)}
                data-destino-estado={destino.estado}
                data-destino-chave={destino.chave}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug">{descreverHorario(turnos, destino)}</span>
                  <span className="block text-[13px] leading-snug text-tinta-auxiliar">{complemento(destino)}</span>
                  {troca ? (
                    <span className="block text-[13px] font-medium leading-snug text-info-texto">
                      Troca com {nomearAula(destino.idAlocacaoTroca)}
                    </span>
                  ) : null}
                </span>
                {custo ? (
                  <Etiqueta variante={destino.deltaPontuacao > 0 ? "atencao" : "valida"} className="tabular-nums">
                    {custo}
                  </Etiqueta>
                ) : null}
              </LinhaQueAbre>
            );
          })}
        </Lista>
      )}
      {bloqueados.length > 0 ? (
        <Recolhido
          titulo={contar(bloqueados.length, "horário bloqueado", "horários bloqueados")}
          aberto={possiveis.length === 0}
        >
          <ul className="divide-y divide-borda">
            {[...agruparPor(bloqueados, ({ motivo }) => motivo)].map(([motivo, doMotivo]) => (
              <li key={motivo} className="px-4 py-2.5">
                <h3 className="text-[13px] font-semibold leading-snug text-erro-texto">{motivo}</h3>
                <ul>
                  {doMotivo.map((destino) => {
                    const nome = descreverHorario(turnos, destino);
                    return (
                      <li
                        key={destino.chave}
                        data-destino-estado={destino.estado}
                        data-destino-chave={destino.chave}
                        className="flex min-h-10 items-center justify-between gap-2 py-1"
                      >
                        <span className="min-w-0 text-sm text-tinta">{nome}</span>
                        {aoForcar && podeForcar(destino) ? (
                          <button
                            type="button"
                            onClick={() => aoForcar(destino)}
                            aria-label={`Forçar alocação em ${nome}, ${complemento(destino)}`}
                            className="inline-flex h-8 shrink-0 items-center justify-center rounded-full border border-erro-texto/50 bg-painel px-3.5 text-xs font-semibold text-erro-texto hover:bg-erro-fundo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-11"
                          >
                            Forçar
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </Recolhido>
      ) : null}
    </div>
  );
}
