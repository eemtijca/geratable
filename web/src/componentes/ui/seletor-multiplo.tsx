"use client";

import { useMemo, useState } from "react";
import { CampoBusca, ITENS_PARA_BUSCAR } from "./entrada";
import { normalizarTexto } from "../../dominio/utilidades";

export interface OpcaoMultipla {
  valor: string;
  rotulo: string;
  detalhe?: string;
}

export interface SeletorMultiploProps {
  id: string;
  opcoes: OpcaoMultipla[];
  selecionados: string[];
  aoMudarSelecionados: (selecionados: string[]) => void;
  placeholderBusca?: string;
  maxAltura?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export function SeletorMultiplo({
  id,
  opcoes,
  selecionados,
  aoMudarSelecionados,
  placeholderBusca = "Buscar",
  maxAltura = "max-h-48",
  disabled,
  ariaLabel,
}: SeletorMultiploProps) {
  const [busca, setBusca] = useState("");
  const selecionadosSet = useMemo(() => new Set(selecionados), [selecionados]);
  const filtradas = useMemo(() => {
    const termo = normalizarTexto(busca);
    if (!termo) return opcoes;
    return opcoes.filter(
      (o) => normalizarTexto(o.rotulo).includes(termo) || normalizarTexto(o.detalhe ?? "").includes(termo),
    );
  }, [busca, opcoes]);

  const alternar = (valor: string) => {
    if (disabled) return;
    if (selecionadosSet.has(valor)) {
      aoMudarSelecionados(selecionados.filter((v) => v !== valor));
    } else {
      aoMudarSelecionados([...selecionados, valor]);
    }
  };

  return (
    <div className="rounded-md border border-borda bg-painel">
      {opcoes.length >= ITENS_PARA_BUSCAR ? (
        <div className="flex items-center gap-2 border-b border-borda p-2">
          <CampoBusca
            rotulo={placeholderBusca}
            className="min-w-0 flex-1"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            disabled={disabled}
          />
          {selecionados.length > 0 ? (
            <span className="text-xs tabular-nums text-tinta-secundaria">
              {selecionados.length} de {opcoes.length}
              <span className="sr-only"> opções marcadas</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <ul
        id={id}
        aria-label={ariaLabel}
        className={`rolagem-fina ${maxAltura} divide-y divide-borda overflow-y-auto overscroll-contain`}
      >
        {filtradas.length === 0 ? (
          <li className="px-3 py-2 text-xs text-tinta-secundaria">Nenhuma opção encontrada.</li>
        ) : (
          filtradas.map((opcao) => {
            const marcado = selecionadosSet.has(opcao.valor);
            return (
              <li key={opcao.valor}>
                <label className="flex min-h-10 cursor-pointer toque:min-h-11 items-center gap-2 px-3 py-1.5 text-sm text-tinta hover:bg-papel">
                  <input
                    type="checkbox"
                    checked={marcado}
                    disabled={disabled}
                    onChange={() => alternar(opcao.valor)}
                    className="size-4 accent-[#008241]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{opcao.rotulo}</span>
                    {opcao.detalhe ? (
                      <span className="block truncate text-xs text-tinta-secundaria">{opcao.detalhe}</span>
                    ) : null}
                  </span>
                </label>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
