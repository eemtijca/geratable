"use client";

import type { ComponentProps } from "react";
import { Tabs } from "@base-ui/react/tabs";
import { cn } from "./utilitarios";

export function Abas(props: ComponentProps<typeof Tabs.Root>) {
  return <Tabs.Root {...props} />;
}

export function AbasLista({ className, ...props }: ComponentProps<typeof Tabs.List>) {
  return (
    <Tabs.List
      className={cn(
        "rolagem-fina flex gap-1 overflow-x-auto border-b border-borda",
        className,
      )}
      {...props}
    />
  );
}

export function Aba({ className, ...props }: ComponentProps<typeof Tabs.Tab>) {
  return (
    <Tabs.Tab
      className={cn(
        "inline-flex h-9 shrink-0 items-center rounded-t-md border-b-2 border-transparent px-3 text-sm font-medium text-tinta-secundaria hover:bg-secundaria hover:text-tinta data-active:border-marca data-active:text-marca-texto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco toque:h-11",
        className,
      )}
      {...props}
    />
  );
}

export function PainelAba({ className, ...props }: ComponentProps<typeof Tabs.Panel>) {
  return <Tabs.Panel className={cn("min-w-0 focus-visible:outline-2 focus-visible:outline-foco", className)} {...props} />;
}
