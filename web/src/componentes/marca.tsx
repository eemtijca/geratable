import Link from "next/link";
import { cn } from "./ui/utilitarios";

function Monograma({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      width="28"
      height="28"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect x="1.5" y="1.5" width="25" height="25" rx="6" fill="var(--color-painel)" stroke="var(--color-marca)" strokeWidth="2" />
      <path d="M9.5 2v24M18.5 2v24M2 9.5h24M2 18.5h24" stroke="var(--color-borda-controle)" strokeWidth="1" />
      <rect x="10.5" y="10.5" width="7" height="7" fill="var(--color-marca)" />
    </svg>
  );
}

export function MarcaGeraTable({
  href = "/",
  compacta = false,
  soMonogramaNoCelular = false,
}: {
  href?: string;
  compacta?: boolean;
  soMonogramaNoCelular?: boolean;
}) {
  const conteudo = (
    <span className="inline-flex items-center gap-2 text-tinta">
      <Monograma />
      <span
        className={cn(
          "flex flex-col leading-none",
          compacta ? "gap-0" : "gap-0.5",
          soMonogramaNoCelular && "max-md:sr-only",
        )}
      >
        <span className="text-base font-bold tracking-tight">
          Gera<span className="text-marca-texto">Table</span>
        </span>
        {!compacta ? (
          <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-tinta-auxiliar">
            Horários escolares
          </span>
        ) : null}
      </span>
    </span>
  );
  if (!href) return conteudo;
  return (
    <Link
      href={href}
      prefetch={false}
      className="inline-flex shrink-0 rounded-md toque:min-h-11 toque:min-w-10 toque:items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
    >
      {conteudo}
    </Link>
  );
}
