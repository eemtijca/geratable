"use client";

import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { AulaNaGrade } from "../../dominio/gradeAnalise";
import type { Bloco } from "../../dominio/gradeBlocos";
import { agruparPor, contar, descreverHorario, formatarMinutos, indexarPorId } from "../../dominio/utilidades";
import { podeForcar, type EstadoSlotViabilidade, type ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { Botao } from "../ui/botao";
import { Etiqueta } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Recolhido } from "../ui/recolhido";
import { descreverSalas, efeitoNoCusto } from "./grade-utils";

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
  /** As aulas que vão mudar de lugar. As da bancada ainda não têm um. */
  atual?: Bloco<AulaNaGrade>;
  aoEscolher: (destino: ResultadoSlotViabilidade) => void;
  aoForcar?: (destino: ResultadoSlotViabilidade) => void;
}) {
  const possiveis = ORDEM.flatMap((estado) => destinos.filter((destino) => destino.estado === estado));
  const bloqueados = destinos.filter(({ estado }) => estado === "bloqueado");
  const salas = indexarPorId(projeto.entidades.salas);
  const salasDe = ({ aulas, idAlocacaoTroca }: Pick<ResultadoSlotViabilidade, "aulas" | "idAlocacaoTroca">) =>
    descreverSalas(aulas.filter(({ id }) => id !== idAlocacaoTroca).map(({ idSala }) => salas.get(idSala ?? "")));
  // O que é igual em todos os destinos não ajuda a escolher entre eles.
  const turnos = projeto.calendario.turnos.filter(({ id }) => destinos.some(({ idTurno }) => idTurno === id));
  const lugares = [...destinos, { aulas: atual ?? [] }].filter(({ aulas }) => aulas.length > 0);
  const variaSala = new Set(lugares.map(salasDe)).size > 1;

  const complemento = (destino: ResultadoSlotViabilidade) => {
    const tempo = turnos.find(({ id }) => id === destino.idTurno)!.tempos[destino.indiceTempo]!;
    return [formatarMinutos(tempo.inicioMinutos), ...(variaSala ? [salasDe(destino)] : [])].join(", ");
  };
  const nomearAula = (id: string | undefined) => {
    const aula = grade.find((item) => item.id === id)!;
    return [aula.disciplina, ...aula.turmas].map(({ nome }) => nome).join(", ");
  };

  return (
    <div className="flex flex-col gap-3">
      {atual ? (
        <p className="text-sm text-tinta-secundaria">Horário atual: {descreverHorario(turnos, atual[0])}</p>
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
                          <Botao
                            tamanho="sm"
                            onClick={() => aoForcar(destino)}
                            aria-label={`Forçar alocação em ${nome}, ${complemento(destino)}`}
                            className="border-erro-texto/50 text-erro-texto hover:border-erro-texto hover:bg-erro-fundo"
                          >
                            Forçar
                          </Botao>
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
