"use client";

import { useState } from "react";
import { NIVEIS_PRIORIDADE, nivelPorPeso } from "../../dominio/regras";
import { EntradaNumerica } from "./entrada-numerica";
import { Seletor } from "./seletor";
import { cn } from "./utilitarios";

type Rigor = "obrigatoria" | "preferencial";

const RIGORES: { valor: Rigor; rotulo: string }[] = [
  { valor: "obrigatoria", rotulo: "Obrigatória" },
  { valor: "preferencial", rotulo: "Preferencial" },
];

export interface ControleRigorProps {
  /** De quem é o ajuste, para os nomes acessíveis: a tela mostra vários destes controles. */
  alvo: string;
  rigor: Rigor;
  peso: number;
  /** A prioridade some quando não tem efeito, em vez de ficar visível e inerte. */
  comPrioridade: boolean;
  aoMudar: (alteracoes: { rigor?: Rigor; peso?: number }) => void;
}

export function ControleRigor({ alvo, rigor, peso, comPrioridade, aoMudar }: ControleRigorProps) {
  const [personalizando, setPersonalizando] = useState(false);
  const nivel = personalizando ? "personalizada" : nivelPorPeso(peso).chave;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={`Rigor: ${alvo}`} className="flex gap-1.5">
        {RIGORES.map((opcao) => (
          <button
            key={opcao.valor}
            type="button"
            aria-pressed={rigor === opcao.valor}
            onClick={() => aoMudar({ rigor: opcao.valor })}
            className={cn(
              "h-9 rounded-full border px-3.5 text-xs font-medium toque:h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco",
              rigor === opcao.valor
                ? "border-marca bg-marca-tinta text-marca-texto"
                : "border-borda-controle bg-painel text-tinta-secundaria hover:bg-secundaria",
            )}
          >
            {opcao.rotulo}
          </button>
        ))}
      </div>
      {comPrioridade ? (
        <Seletor
          aria-label={`Prioridade: ${alvo}`}
          valor={nivel}
          aoMudarValor={(chave) => {
            const escolhido = NIVEIS_PRIORIDADE.find((opcao) => opcao.chave === chave);
            setPersonalizando(chave === "personalizada");
            if (escolhido?.peso !== undefined) aoMudar({ peso: escolhido.peso });
          }}
          opcoes={NIVEIS_PRIORIDADE.map((opcao) => ({ valor: opcao.chave, rotulo: opcao.rotulo }))}
          className="w-40 toque:w-48"
        />
      ) : null}
      {comPrioridade && nivel === "personalizada" ? (
        <EntradaNumerica
          aria-label={`Peso: ${alvo}`}
          minimo={0}
          maximo={1_000_000}
          valor={peso}
          aoMudarValor={(novo) => aoMudar({ peso: novo })}
          className="w-22 tabular-nums"
        />
      ) : null}
    </div>
  );
}
