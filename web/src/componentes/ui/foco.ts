"use client";

import { useEffect } from "react";

/**
 * O foco volta sozinho a quem abriu o diálogo. Quando a edição tirou esse botão da página, como o cartão da aula que
 * mudou de horário, vai para o conteúdo: sem isso, quem usa o teclado recomeça do topo.
 */
export function useFocoAoFechar(): void {
  useEffect(
    () => () => {
      window.setTimeout(() => {
        if (document.activeElement === document.body) document.querySelector("main")?.focus();
      });
    },
    [],
  );
}
