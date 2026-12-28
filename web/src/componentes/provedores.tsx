"use client";

import type { ReactNode } from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { AvisoAtualizacaoPwa, RegistradorPwa } from "./pwa";

export function Provedores({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delay={250} closeDelay={0}>
      <RegistradorPwa />
      {children}
      <AvisoAtualizacaoPwa />
    </Tooltip.Provider>
  );
}
