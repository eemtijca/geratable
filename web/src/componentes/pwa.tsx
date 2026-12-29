"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { RefreshCw, WifiOff, X } from "lucide-react";
import {
  assinarEstadoPwa,
  ativarAtualizacaoPwa,
  registrarServiceWorker,
  type EstadoPwa,
} from "../servicos/pwa";

export function RegistradorPwa() {
  useEffect(() => {
    void registrarServiceWorker();
  }, []);
  return null;
}

function assinarRede(aoMudar: () => void): () => void {
  window.addEventListener("online", aoMudar);
  window.addEventListener("offline", aoMudar);
  return () => {
    window.removeEventListener("online", aoMudar);
    window.removeEventListener("offline", aoMudar);
  };
}

export function useRedeDisponivel(): boolean {
  return useSyncExternalStore(
    assinarRede,
    () => navigator.onLine !== false,
    () => true,
  );
}

export function IndicadorRede() {
  const online = useRedeDisponivel();

  if (online) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      title="Sem conexão: os dados locais, a edição manual e a exportação continuam disponíveis."
      className="inline-flex items-center gap-1.5 rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-1.5 py-0.5 text-[11px] font-medium text-atencao-texto"
    >
      <WifiOff aria-hidden="true" size={13} />
      Offline<span className="max-[22rem]:sr-only"> — dados locais</span>
    </span>
  );
}

export function AvisoAtualizacaoPwa() {
  const [estado, setEstado] = useState<EstadoPwa>({
    suportado: false,
    controlado: false,
    atualizacaoDisponivel: false,
  });

  const [adiada, setAdiada] = useState(false);

  useEffect(() => assinarEstadoPwa(setEstado), []);

  if (!estado.atualizacaoDisponivel || adiada) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-convite-atualizacao=""
      className="fixed bottom-[calc(var(--altura-nav)+0.5rem)] right-3 z-40 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-md border border-borda-controle bg-painel py-2 pl-3 pr-1.5 text-xs text-tinta"
    >
      <span>Nova versão do GeraTable disponível.</span>
      <button
        type="button"
        onClick={() => ativarAtualizacaoPwa()}
        className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border border-marca bg-marca px-3.5 font-medium text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco sm:min-h-8 toque:min-h-10"
      >
        <RefreshCw aria-hidden="true" size={13} />
        Atualizar
      </button>
      <button
        type="button"
        aria-label="Atualizar depois"
        onClick={() => setAdiada(true)}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-tinta-secundaria hover:bg-secundaria hover:text-tinta focus-visible:outline-2 focus-visible:outline-foco toque:size-10"
      >
        <X aria-hidden="true" size={14} />
      </button>
    </div>
  );
}
