"use client";

import { useEffect, useState } from "react";
import { RefreshCw, WifiOff } from "lucide-react";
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

export function IndicadorRede({ className }: { className?: string }) {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine !== false);
    atualizar();
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  if (online) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      title="Sem conexão: os dados locais, a edição manual e a exportação continuam disponíveis."
      className={
        className ??
        "inline-flex items-center gap-1.5 rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-1.5 py-0.5 text-[11px] font-medium text-atencao-texto"
      }
    >
      <WifiOff aria-hidden="true" size={13} />
      <span className="hidden sm:inline">Offline — dados locais</span>
      <span className="sm:hidden">Offline</span>
    </span>
  );
}

export function AvisoAtualizacaoPwa() {
  const [estado, setEstado] = useState<EstadoPwa>({
    suportado: false,
    controlado: false,
    atualizacaoDisponivel: false,
  });

  useEffect(() => assinarEstadoPwa(setEstado), []);

  if (!estado.atualizacaoDisponivel) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 right-3 z-40 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-md border border-borda-controle bg-painel px-3 py-2 text-xs text-tinta sm:bottom-4"
    >
      <span>Nova versão do GeraTable disponível.</span>
      <button
        type="button"
        onClick={() => ativarAtualizacaoPwa()}
        className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md border border-marca bg-marca px-2.5 font-medium text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco sm:min-h-8"
      >
        <RefreshCw aria-hidden="true" size={13} />
        Atualizar
      </button>
    </div>
  );
}
