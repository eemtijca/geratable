"use client";

import { CheckCircle2, TriangleAlert } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { resumoAuditoriaCenario } from "../../dominio/gradeAnalise";
import { contar } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";

export function PainelAuditoria({ projeto, idCenario }: { projeto: ProjetoGrade; idCenario: string }) {
  const resumo = resumoAuditoriaCenario(projeto, idCenario);
  const naoConformes = resumo.itens.filter((item) => !item.satisfeita);
  const conformes = resumo.itens.filter((item) => item.satisfeita);
  return (
    <section aria-labelledby="titulo-painel-auditoria" className="shrink-0 overflow-hidden rounded-lg border border-borda bg-painel">
      <div className="flex items-center justify-between gap-2 min-h-14 border-b border-borda px-4 py-2">
        <h2 id="titulo-painel-auditoria" className="text-[17px] font-semibold tracking-tight text-tinta">
          Auditoria
        </h2>
        <Etiqueta variante={resumo.valido ? "valida" : "erro"}>
          {resumo.valido ? "Válida" : "Com alertas"}
        </Etiqueta>
      </div>
      <div className="p-4">
        <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <div className="min-w-0">
            <dt className="text-xs text-tinta-auxiliar">Obrigatória</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{resumo.penalidadeObrigatoria}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-tinta-auxiliar">Preferencial</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{resumo.penalidadePreferencial}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-tinta-auxiliar">Custo total</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{resumo.custoTotal}</dd>
          </div>
        </dl>
        {resumo.erros.length > 0 ? (
          <div role="alert" className="mt-4 rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-[13px] text-erro-texto">
            <p className="flex items-center gap-1 font-semibold">
              <TriangleAlert aria-hidden="true" size={13} />
              Apontamentos da auditoria
            </p>
            <ul className="mt-1 list-inside list-disc">
              {resumo.erros.slice(0, 6).map((erro, indice) => (
                <li key={`${indice}-${erro}`}>{erro}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {naoConformes.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-[13px] font-semibold text-tinta-secundaria">
              Itens com violação ({naoConformes.length})
            </h3>
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {naoConformes.map((item) => (
                <li key={item.id} className="rounded-md border border-atencao-texto/40 bg-atencao-fundo px-3 py-2 text-[13px] text-atencao-texto">
                  <p className="font-medium">{item.descricao}</p>
                  <p className="mt-0.5 tabular-nums">
                    {contar(item.violacoes, "violação", "violações")}, penalidade {item.penalidade}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {conformes.length > 0 ? (
          <div className="mt-4">
            <h3 className="flex items-center gap-1 text-[13px] font-semibold text-tinta-secundaria">
              <CheckCircle2 aria-hidden="true" size={12} />
              Itens conformes ({conformes.length})
            </h3>
            <ul className="mt-1.5 flex flex-col gap-1 text-[13px] text-tinta-secundaria">
              {conformes.map((item) => (
                <li key={item.id} className="flex justify-between gap-2">
                  <span className="min-w-0 break-words">{item.descricao}</span>
                  <span className="shrink-0 tabular-nums">0</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {resumo.itens.length === 0 && resumo.erros.length === 0 ? (
          <p className="mt-4 text-xs text-tinta-secundaria">Nenhum item de auditoria disponível para este cenário.</p>
        ) : null}
      </div>
    </section>
  );
}
