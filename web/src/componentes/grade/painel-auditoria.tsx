"use client";

import { CheckCircle2, ShieldCheck, TriangleAlert } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { resumoAuditoriaCenario } from "../../dominio/gradeAnalise";
import { Etiqueta } from "../ui/etiqueta";

export function PainelAuditoria({ projeto, idCenario }: { projeto: ProjetoGrade; idCenario: string }) {
  const resumo = resumoAuditoriaCenario(projeto, idCenario);
  const naoConformes = resumo.itens.filter((item) => !item.satisfeita);
  const conformes = resumo.itens.filter((item) => item.satisfeita);
  return (
    <section aria-labelledby="titulo-painel-auditoria" className="flex min-h-0 flex-col rounded-md border border-borda bg-papel">
      <div className="flex items-center justify-between gap-2 border-b border-borda px-2.5 py-2">
        <h2 id="titulo-painel-auditoria" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
          <ShieldCheck aria-hidden="true" size={14} />
          Auditoria independente
        </h2>
        <Etiqueta variante={resumo.valido ? "valida" : "erro"}>
          {resumo.valido ? "Válida" : "Com alertas"}
        </Etiqueta>
      </div>
      <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto p-2.5">
        <dl className="grid grid-cols-[auto_auto_auto] gap-2 text-xs">
          <div className="rounded-md border border-borda bg-painel p-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-tinta-secundaria">Obrigatória</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{resumo.penalidadeObrigatoria}</dd>
          </div>
          <div className="rounded-md border border-borda bg-painel p-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-tinta-secundaria">Preferencial</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{resumo.penalidadePreferencial}</dd>
          </div>
          <div className="rounded-md border border-borda bg-painel p-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-tinta-secundaria">Custo total</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-tinta">{resumo.custoTotal}</dd>
          </div>
        </dl>
        {resumo.erros.length > 0 ? (
          <div role="alert" className="mt-2.5 rounded-md border border-erro-texto/40 bg-erro-fundo p-2 text-xs text-erro-texto">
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
          <div className="mt-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              Itens com violação ({naoConformes.length})
            </h3>
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {naoConformes.map((item) => (
                <li key={item.id} className="rounded-md border border-atencao-texto/40 bg-atencao-fundo p-2 text-xs text-atencao-texto">
                  <p className="font-medium">{item.descricao}</p>
                  <p className="mt-0.5 tabular-nums">
                    {item.violacoes} violação(ões) · penalidade {item.penalidade}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {conformes.length > 0 ? (
          <div className="mt-2.5">
            <h3 className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              <CheckCircle2 aria-hidden="true" size={12} />
              Itens conformes ({conformes.length})
            </h3>
            <ul className="mt-1.5 flex flex-col gap-1 text-[11px] text-tinta-secundaria">
              {conformes.map((item) => (
                <li key={item.id} className="flex justify-between gap-2">
                  <span className="truncate">{item.descricao}</span>
                  <span className="shrink-0 tabular-nums">0</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {resumo.itens.length === 0 && resumo.erros.length === 0 ? (
          <p className="mt-2.5 text-xs text-tinta-secundaria">Nenhum item de auditoria disponível para este cenário.</p>
        ) : null}
      </div>
    </section>
  );
}
