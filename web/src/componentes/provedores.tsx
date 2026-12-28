"use client";

import type { ReactNode } from "react";
import { Tooltip } from "@base-ui/react/tooltip";

export function Provedores({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delay={250} closeDelay={0}>
      {children}
    </Tooltip.Provider>
  );
}
