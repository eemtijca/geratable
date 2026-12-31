"use client";

import { useMemo, type ReactNode } from "react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { lerAuditoria, nomearViolado } from "../../dominio/auditoriaLegivel";
import { contar } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";
import { Recolhido } from "../ui/recolhido";
import { cn } from "../ui/utilitarios";
import { PainelDaGrade } from "./painel-da-grade";

const ITENS_A_VISTA = 6;

/** Os primeiros itens e quantos ficaram de fora. */
function ListaCurta<T>({ itens, className, children }: { itens: T[]; className: string; children: (item: T) => ReactNode }) {
  const restantes = itens.length - ITENS_A_VISTA;
  return (
    <ul className={cn("list-outside list-disc break-words", className)}>
      {itens.slice(0, ITENS_A_VISTA).map(children)}
      {restantes > 0 ? <li>e mais {restantes}</li> : null}
    </ul>
  );
}

function Total({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div>
      <dt className="text-xs text-tinta-auxiliar">{rotulo}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-tinta">{valor.toLocaleString("pt-BR")}</dd>
    </div>
  );
}

export function PainelAuditoria({
  projeto,
  idCenario,
  aoFechar,
}: {
  projeto: ProjetoGrade;
  idCenario: string;
  aoFechar?: () => void;
}) {
  const auditoria = useMemo(() => lerAuditoria(projeto, idCenario), [projeto, idCenario]);
  return (
    <PainelDaGrade
      titulo="Auditoria"
      aoFechar={aoFechar}
      resumo={
        <Etiqueta variante={auditoria.valida ? "valida" : "erro"} className="w-fit">
          {auditoria.valida ? "Válida" : "Com alertas"}
        </Etiqueta>
      }
    >
      <div className={cn("flex flex-col gap-4", !aoFechar && "p-4")}>
        {auditoria.problemas.length > 0 ? (
          <ListaCurta
            itens={auditoria.problemas}
            className="space-y-1 rounded-md bg-erro-fundo py-2.5 pl-8 pr-4 text-[13px] text-erro-texto"
          >
            {({ causa, onde }) => (
              <li key={causa}>
                {causa}
                {onde.length > 0 ? (
                  <ListaCurta itens={onde} className="pl-4 text-xs">
                    {(lugar) => <li key={lugar}>{lugar}</li>}
                  </ListaCurta>
                ) : null}
              </li>
            )}
          </ListaCurta>
        ) : null}
        {auditoria.violados.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {auditoria.violados.map((item) => (
              <li
                key={item.id}
                className={cn(
                  "rounded-md px-3 py-2 text-[13px]",
                  item.obrigatorio ? "bg-erro-fundo text-erro-texto" : "bg-atencao-fundo text-atencao-texto",
                )}
              >
                <p className="break-words font-medium">{nomearViolado(item)}</p>
                <p className="mt-0.5 tabular-nums">
                  {contar(item.violacoes, "ocorrência", "ocorrências")}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        {auditoria.atendidos.length > 0 ? (
          <Recolhido titulo={contar(auditoria.atendidos.length, "regra atendida", "regras atendidas")}>
            <ul className="flex flex-col gap-1.5 px-4 py-3 text-[13px] text-tinta-secundaria">
              {auditoria.atendidos.map((titulo, posicao) => (
                <li key={posicao} className="break-words">
                  {titulo}
                </li>
              ))}
            </ul>
          </Recolhido>
        ) : null}
        <Recolhido titulo="Detalhes do cálculo">
          <dl className="flex flex-col gap-2 p-3">
            <Total rotulo="Custo total" valor={auditoria.custoTotal} />
            <Total rotulo="Das regras obrigatórias" valor={auditoria.penalidadeObrigatoria} />
            {auditoria.violados.map((item) => <Total key={item.id} rotulo={item.titulo} valor={item.penalidade} />)}
          </dl>
        </Recolhido>
      </div>
    </PainelDaGrade>
  );
}
