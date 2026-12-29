import type { ReactNode } from "react";
import { NavegacaoCadastros } from "../../../componentes/navegacao-cadastros";

export default function LayoutCadastros({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col md:min-h-[calc(100dvh-var(--altura-cabecalho))] md:flex-row">
      <NavegacaoCadastros />
      <div className="min-w-0 flex-1 px-3 py-4 sm:px-4 sm:py-5">{children}</div>
    </div>
  );
}
