"use client";

import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Entrada } from "./entrada";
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
  placeholderBusca = "Filtrar opções",
  maxAltura = "max-h-48",
  disabled,
  ariaLabel,
}: SeletorMultiploProps) {
  const [busca, setBusca] = useState("");
  const idBusca = useId();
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
      <div className="border-b border-borda p-2">
        <label htmlFor={idBusca} className="sr-only">
          {placeholderBusca}
        </label>
        <div className="relative">
          <Search
            aria-hidden="true"
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-tinta-auxiliar"
          />
          <Entrada
            id={idBusca}
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={placeholderBusca}
            className="h-9 pl-8 text-xs"
            disabled={disabled}
          />
        </div>
        <p className="mt-1 text-[11px] text-tinta-auxiliar tabular-nums">
          {selecionados.length} selecionado(s) de {opcoes.length}
        </p>
      </div>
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
