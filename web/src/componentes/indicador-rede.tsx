"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

function assinarRede(aoMudar: () => void): () => void {
  window.addEventListener("online", aoMudar);
  window.addEventListener("offline", aoMudar);
  return () => {
    window.removeEventListener("online", aoMudar);
    window.removeEventListener("offline", aoMudar);
  };
}

export function useOnline() {
  return useSyncExternalStore(
    assinarRede,
    () => navigator.onLine,
    () => true,
  );
}

export function IndicadorRede() {
  const online = useOnline();
  if (online) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      title="Só a geração de horários precisa de internet."
      className="inline-flex items-center gap-1.5 rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-1.5 py-0.5 text-[11px] font-medium text-atencao-texto"
    >
      <WifiOff aria-hidden="true" size={13} />
      Offline
    </span>
  );
}
