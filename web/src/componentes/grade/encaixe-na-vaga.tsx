"use client";

import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { calcularMapaViabilidadePendente } from "../../dominio/grade";
import type { BlocoPendente } from "../../dominio/gradeBlocos";
import type { SlotGrade } from "../../dominio/tipos";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { Etiqueta } from "../ui/etiqueta";
import { chavePosicao, VISUAL_ESTADO } from "./grade-utils";
import { descreverPendente } from "./painel-bancada";
import { SiglaDisciplina } from "./sigla-disciplina";

/** As aulas da bancada diante de um horário livre: primeiro as que cabem, depois o motivo das outras. */
export function EncaixeNaVaga({
  projeto,
  idCenario,
  slot,
  pendentes,
  idSalaAlvo,
  aoEscolher,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  slot: SlotGrade;
  pendentes: readonly BlocoPendente[];
  idSalaAlvo?: string;
  aoEscolher: (pendente: BlocoPendente, destino: SlotGrade) => void;
}) {
  const { cabem, naoCabem } = useMemo(() => {
    const chave = chavePosicao(slot);
    const cabem: { pendente: BlocoPendente; avaliacao: ResultadoSlotViabilidade }[] = [];
    const naoCabem: { pendente: BlocoPendente; motivo: string }[] = [];
    for (const pendente of pendentes) {
      const calculado = calcularMapaViabilidadePendente(
        projeto,
        idCenario,
        pendente.idEvento,
        pendente.tamanho,
        idSalaAlvo,
      );
      const avaliacao = calculado.ok ? calculado.mapa.find((item) => item.chave === chave) : undefined;
      if (avaliacao && avaliacao.estado !== "bloqueado") cabem.push({ pendente, avaliacao });
      else {
        naoCabem.push({
          pendente,
          motivo:
            avaliacao?.motivo ?? (calculado.ok ? "O bloco não cabe a partir deste horário." : calculado.motivo),
        });
      }
    }
    return { cabem, naoCabem };
  }, [projeto, idCenario, slot, pendentes, idSalaAlvo]);

  return (
    <div className="flex flex-col gap-3">
      {cabem.length === 0 ? (
        <p className="text-sm text-tinta-secundaria">Nenhuma aula da bancada cabe neste horário.</p>
      ) : (
        <ul className="divide-y divide-borda overflow-hidden rounded-lg border border-borda bg-painel">
          {cabem.map(({ pendente, avaliacao }) => {
            const info = descreverPendente(projeto, pendente.idEvento);
            const visual = VISUAL_ESTADO[avaliacao.estado];
            const idSala = avaliacao.idSala ?? idSalaAlvo;
            return (
              <li key={pendente.id}>
                <button
                  type="button"
                  onClick={() => aoEscolher(pendente, { ...slot, ...(idSala ? { idSala } : {}) })}
                  className="flex min-h-[3.75rem] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                >
                  <SiglaDisciplina sigla={info.sigla} fundo={info.cores.fundo} texto={info.cores.texto} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[15px] font-semibold leading-snug text-tinta">{info.nome}</span>
                    <span className="block break-words text-[13px] leading-snug text-tinta-auxiliar">{info.detalhe}</span>
                    {pendente.tamanho > 1 ? <Etiqueta className="mt-1">{pendente.tamanho} tempos seguidos</Etiqueta> : null}
                  </span>
                  <span className={`shrink-0 rounded-sm px-2 py-0.5 text-xs font-semibold ${visual.classe}`}>
                    {avaliacao.estado === "livre" ? "Cabe" : visual.rotulo}
                  </span>
                  <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-tinta-auxiliar" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {naoCabem.length > 0 ? (
        <div>
          <h3 className="px-1 text-[13px] font-semibold text-tinta-secundaria">Não cabem aqui</h3>
          <ul className="mt-1.5 divide-y divide-borda overflow-hidden rounded-lg border border-borda bg-painel">
            {naoCabem.map(({ pendente, motivo }) => {
              const info = descreverPendente(projeto, pendente.idEvento);
              return (
                <li key={pendente.id} className="px-4 py-2.5">
                  <p className="break-words text-sm font-semibold text-tinta">{info.nome}</p>
                  <p className="text-[13px] leading-snug text-tinta-auxiliar">{info.detalhe}</p>
                  <p className="text-[13px] leading-snug text-erro-texto">{motivo}</p>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
