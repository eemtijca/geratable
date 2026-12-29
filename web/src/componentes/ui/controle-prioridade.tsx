"use client";

import { NIVEIS_PRIORIDADE, nivelPorPeso } from "../../dominio/regras";
import { cn } from "./utilitarios";
import { EntradaNumerica } from "./entrada-numerica";

export interface ControlePrioridadeProps {
  idBase: string;
  peso: number;
  aoMudarPeso: (peso: number) => void;
  disabled?: boolean;
}

export function ControlePrioridade({ idBase, peso, aoMudarPeso, disabled }: ControlePrioridadeProps) {
  const nivelAtual = nivelPorPeso(peso);
  const opcoes = NIVEIS_PRIORIDADE.filter((n) => n.chave !== "personalizada");
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Nível de prioridade" className="flex flex-wrap gap-1.5">
        {opcoes.map((nivel) => {
          const ativo = nivelAtual.chave === nivel.chave;
          return (
            <button
              key={nivel.chave}
              type="button"
              aria-pressed={ativo}
              title={nivel.descricao}
              disabled={disabled}
              onClick={() => aoMudarPeso(nivel.peso ?? 0)}
              className={cn(
                "h-9 rounded-full border px-3.5 text-xs font-medium toque:h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:cursor-not-allowed disabled:opacity-60",
                ativo
                  ? "border-marca bg-marca-tinta text-marca-texto"
                  : "border-borda-controle bg-painel text-tinta-secundaria hover:bg-secundaria",
              )}
            >
              {nivel.rotulo}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <label htmlFor={`${idBase}-peso`} className="shrink-0 text-xs font-medium text-tinta-secundaria">
          Peso exato
        </label>
        <EntradaNumerica
          id={`${idBase}-peso`}
          minimo={0}
          maximo={1_000_000}
          valor={peso}
          disabled={disabled}
          aoMudarValor={aoMudarPeso}
          className="h-9 w-28 tabular-nums"
        />
        <span className="text-xs text-tinta-auxiliar">
          {nivelAtual.chave === "personalizada" ? "Nível personalizado" : nivelAtual.descricao}
        </span>
      </div>
    </div>
  );
}
