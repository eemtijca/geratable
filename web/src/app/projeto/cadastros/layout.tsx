import type { ReactNode } from "react";

export default function LayoutCadastros({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[1440px] px-3 py-2 sm:px-4">{children}</div>;
}
