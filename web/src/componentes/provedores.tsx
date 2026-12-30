"use client";

import type { ReactNode } from "react";
import { CSPProvider } from "@base-ui/react/csp-provider";
import { Tooltip } from "@base-ui/react/tooltip";
import { AvisoAtualizacaoPwa, RegistradorPwa } from "./pwa";
import { AvisoDoAplicativo } from "./ui/aviso";

/** A CSP recusa `<style>` inline: os ajustes que a biblioteca injetaria ficam nas classes do projeto. */
export function Provedores({ children }: { children: ReactNode }) {
  return (
    <CSPProvider disableStyleElements>
      <Tooltip.Provider delay={250} closeDelay={0}>
        <RegistradorPwa />
        {children}
        <AvisoDoAplicativo />
        <AvisoAtualizacaoPwa />
      </Tooltip.Provider>
    </CSPProvider>
  );
}
