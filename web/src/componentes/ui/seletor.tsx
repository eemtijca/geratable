import type { ComponentProps } from "react";
import { BASE_ENTRADA } from "./entrada";
import { cn } from "./utilitarios";

export interface OpcaoSelecao {
  valor: string;
  rotulo: string;
  desabilitado?: boolean;
}

/** Uma opção solta ou várias reunidas sob um título. */
export type ItemDoSeletor = OpcaoSelecao | { grupo: string; opcoes: readonly OpcaoSelecao[] };

/** As opções de um dicionário de rótulos, na ordem dele. */
export function opcoesDe(rotulos: Record<string, string>): OpcaoSelecao[] {
  return Object.entries(rotulos).map(([valor, rotulo]) => ({ valor, rotulo }));
}

interface SeletorProps extends Omit<ComponentProps<"select">, "value" | "onChange" | "children"> {
  valor: string;
  aoMudarValor: (valor: string) => void;
  opcoes: readonly ItemDoSeletor[];
}

/** Lista suspensa do próprio sistema: no celular, abre o seletor que a pessoa já conhece. */
export function Seletor({ valor, aoMudarValor, opcoes, className, ...props }: SeletorProps) {
  const desenhar = ({ valor, rotulo, desabilitado }: OpcaoSelecao) => (
    <option key={valor} value={valor} disabled={desabilitado}>
      {rotulo}
    </option>
  );
  return (
    <select
      value={valor}
      onChange={(evento) => aoMudarValor(evento.target.value)}
      className={cn(BASE_ENTRADA, "seta-seletor h-9 truncate pr-9 toque:h-11", className)}
      {...props}
    >
      {opcoes.map((item) =>
        "grupo" in item ? (
          <optgroup key={item.grupo} label={item.grupo}>
            {item.opcoes.map(desenhar)}
          </optgroup>
        ) : (
          desenhar(item)
        ),
      )}
    </select>
  );
}
