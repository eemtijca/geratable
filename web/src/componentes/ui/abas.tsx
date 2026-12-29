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
        "rolagem-fina flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-full bg-secundaria p-0.5",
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
        "inline-flex h-9 shrink-0 items-center rounded-full border border-transparent px-4 text-sm font-semibold text-tinta-secundaria hover:text-tinta data-active:border-borda data-active:bg-painel data-active:text-tinta focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco toque:h-11",
        className,
      )}
      {...props}
    />
  );
}

export function PainelAba({ className, ...props }: ComponentProps<typeof Tabs.Panel>) {
  return <Tabs.Panel className={cn("min-w-0 focus-visible:outline-2 focus-visible:outline-foco", className)} {...props} />;
}
