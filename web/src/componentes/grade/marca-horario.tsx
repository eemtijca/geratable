import { Ban, Clock3, Star } from "lucide-react";
import type { MarcaHorario as Marca } from "../../dominio/gradeAnalise";
import { Etiqueta } from "../ui/etiqueta";

const MARCAS = {
  indisponivel: { rotulo: "Indisponível", variante: "neutra", Icone: Ban },
  preferencial: { rotulo: "Preferencial", variante: "atencao", Icone: Star },
  janela: { rotulo: "Janela", variante: "info", Icone: Clock3 },
} as const;

/** O que se diz de um horário vago. Sem marca, ele só está livre. */
export function MarcaHorario({ marca, compacta = false }: { marca: Marca | undefined; compacta?: boolean }) {
  if (!marca) return "Livre";
  const { rotulo, variante, Icone } = MARCAS[marca];
  return (
    <Etiqueta variante={variante}>
      <Icone aria-hidden="true" size={12} />
      <span className={compacta ? "sr-only" : undefined}>{rotulo}</span>
    </Etiqueta>
  );
}
