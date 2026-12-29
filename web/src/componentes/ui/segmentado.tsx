"use client";

import { cn } from "./utilitarios";

/** Alternativas de uma mesma escolha, numa cápsula só. */
export function Segmentado<T extends string>({
  rotulo,
  opcoes,
  valor,
  aoMudar,
  className,
}: {
  rotulo: string;
  opcoes: readonly { valor: T; rotulo: string }[];
  valor: T;
  aoMudar: (valor: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={rotulo} className={cn("flex gap-0.5 rounded-full bg-secundaria p-0.5", className)}>
      {opcoes.map((opcao) => (
        <button
          key={opcao.valor}
          type="button"
          aria-pressed={valor === opcao.valor}
          onClick={() => aoMudar(opcao.valor)}
          className={cn(
            "inline-flex h-9 flex-auto items-center justify-center whitespace-nowrap rounded-full border px-2.5 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco sm:px-3.5 toque:h-10",
            valor === opcao.valor
              ? "border-borda bg-painel text-tinta"
              : "border-transparent text-tinta-secundaria hover:text-tinta",
          )}
        >
          {opcao.rotulo}
        </button>
      ))}
    </div>
  );
}
