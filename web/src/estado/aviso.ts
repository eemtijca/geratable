// O aviso do aplicativo: um por vez, em qualquer página. O novo toma o lugar do anterior.
import { create } from "zustand";

export interface Aviso {
  tipo: "sucesso" | "atencao" | "erro";
  texto: string;
  /** Os problemas que o texto resume. */
  detalhes?: readonly string[];
  /** O que se pode fazer dali mesmo, como desfazer a edição que o aviso conta. */
  acao?: { rotulo: string; aoTocar: () => void };
}

/** `vez` muda a cada aviso, mesmo quando o texto se repete. */
export const useAviso = create<{ aviso: Aviso | null; vez: number }>(() => ({ aviso: null, vez: 0 }));

export function avisar(aviso: Aviso): void {
  useAviso.setState(({ vez }) => ({ aviso, vez: vez + 1 }));
}

export function limparAviso(): void {
  useAviso.setState({ aviso: null });
}
