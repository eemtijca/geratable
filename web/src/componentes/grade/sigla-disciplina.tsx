import { cn } from "../ui/utilitarios";

export function SiglaDisciplina({
  sigla,
  fundo,
  texto,
  className,
}: {
  sigla: string;
  fundo: string;
  texto: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid h-8 w-12 shrink-0 place-items-center overflow-hidden rounded-bloco px-1 text-xs font-bold tracking-tight",
        className,
      )}
      style={{ backgroundColor: fundo, color: texto }}
    >
      <span className="max-w-full truncate">{sigla}</span>
    </span>
  );
}
