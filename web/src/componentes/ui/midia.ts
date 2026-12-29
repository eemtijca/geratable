"use client";

import { useCallback, useSyncExternalStore } from "react";

export function useMidia(consulta: string): boolean {
  const assinar = useCallback(
    (aoMudar: () => void) => {
      const midia = window.matchMedia(consulta);
      midia.addEventListener("change", aoMudar);
      return () => midia.removeEventListener("change", aoMudar);
    },
    [consulta],
  );
  return useSyncExternalStore(
    assinar,
    () => window.matchMedia(consulta).matches,
    () => false,
  );
}

/** Abaixo do breakpoint `md`: navegação inferior, agenda do dia e gavetas. */
export function useTelaPequena(): boolean {
  return useMidia("(width < 48rem)");
}

/** Abaixo do breakpoint `lg`: não cabem lista e detalhe lado a lado. */
export function useTelaEstreita(): boolean {
  return useMidia("(width < 64rem)");
}
