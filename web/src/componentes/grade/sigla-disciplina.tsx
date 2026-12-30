import type { Disciplina } from "../../contratos/entidades";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";

/** A disciplina nas listas: a sigla sobre a cor dela, a mesma dos blocos da grade. */
export function SiglaDisciplina({ disciplina }: { disciplina: Disciplina }) {
  const { fundo, texto } = coresDisciplinaParaFundo(disciplina.corHex);
  return (
    <span
      className="grid h-8 w-12 shrink-0 place-items-center overflow-hidden rounded-bloco px-1 text-xs font-bold tracking-tight"
      style={{ backgroundColor: fundo, color: texto }}
    >
      <span className="max-w-full truncate">{disciplina.sigla}</span>
    </span>
  );
}
