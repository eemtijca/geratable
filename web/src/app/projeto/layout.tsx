import type { ReactNode } from "react";
import { ShellProjeto } from "../../componentes/shell-projeto";

export default function LayoutProjeto({ children }: { children: ReactNode }) {
  return <ShellProjeto>{children}</ShellProjeto>;
}
