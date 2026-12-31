"use client";

import { useMemo } from "react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { listarDestinosDoPendente } from "../../dominio/grade";
import type { AulaNaBancada } from "../../dominio/gradeAnalise";
import { chaveSlot } from "../../dominio/gradeBlocos";
import type { SlotGrade } from "../../dominio/tipos";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { Etiqueta } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { efeitoNoCusto } from "./grade-utils";
import { DadosDaAula } from "./painel-bancada";

/** As aulas da bancada diante de um horário livre: primeiro as que cabem, depois o motivo das outras. */
export function EncaixeNaVaga({
  projeto,
  idCenario,
  slot,
  bancada,
  idSala,
  aoEscolher,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  slot: SlotGrade;
  bancada: readonly AulaNaBancada[];
  idSala: string | undefined;
  aoEscolher: (pendente: AulaNaBancada, destino: ResultadoSlotViabilidade) => void;
}) {
  const avaliadas = useMemo(
    () =>
      bancada.map((pendente) => ({
        pendente,
        destino: listarDestinosDoPendente(projeto, idCenario, pendente, idSala).find(
          ({ chave }) => chave === chaveSlot(slot),
        ),
      })),
    [projeto, idCenario, slot, bancada, idSala],
  );
  const cabem = avaliadas.filter(({ destino }) => destino && destino.estado !== "bloqueado");
  const naoCabem = avaliadas.filter((avaliada) => !cabem.includes(avaliada));

  return (
    <div className="flex flex-col gap-3">
      {cabem.length === 0 ? (
        <p className="text-sm text-tinta-secundaria">Nenhuma aula da bancada cabe neste horário.</p>
      ) : (
        <Lista>
          {cabem.map(({ pendente, destino }) => (
            <LinhaQueAbre key={pendente.id} acao="Encaixar" aoAbrir={() => aoEscolher(pendente, destino!)}>
              <DadosDaAula aula={pendente} />
              <Etiqueta variante={destino!.estado === "aviso" ? "atencao" : "valida"}>
                {["Cabe", efeitoNoCusto(destino!.deltaPontuacao)].filter(Boolean).join(", ")}
              </Etiqueta>
            </LinhaQueAbre>
          ))}
        </Lista>
      )}
      {naoCabem.length > 0 ? (
        <section aria-label="Não cabem aqui">
          <h3 className="mb-1.5 px-1 text-[13px] font-semibold text-tinta-secundaria">Não cabem aqui</h3>
          <Lista>
            {naoCabem.map(({ pendente, destino }) => (
              <li key={pendente.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm text-tinta">
                <DadosDaAula aula={pendente} />
                <span className="w-full text-[13px] leading-snug text-erro-texto">
                  {destino?.motivo ?? "As turmas dela são de outro turno"}
                </span>
              </li>
            ))}
          </Lista>
        </section>
      ) : null}
    </div>
  );
}
