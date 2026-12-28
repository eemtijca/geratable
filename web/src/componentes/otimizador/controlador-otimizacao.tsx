"use client";

import { useEffect } from "react";
import { useOtimizacao } from "../../estado/otimizacao";

export function ControladorOtimizacao() {
  useEffect(() => {
    void useOtimizacao.getState().retomarSeNecessario();
    const aoVoltarParaAba = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void useOtimizacao.getState().retomarSeNecessario(true);
    };
    const aoVoltarOnline = () => {
      void useOtimizacao.getState().retomarSeNecessario(true);
    };
    document.addEventListener("visibilitychange", aoVoltarParaAba);
    window.addEventListener("online", aoVoltarOnline);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltarParaAba);
      window.removeEventListener("online", aoVoltarOnline);
    };
  }, []);
  return null;
}
