import { cloneElement, isValidElement, useState, type ComponentProps, type ReactNode } from "react";
import { Search } from "lucide-react";
import { cn } from "./utilitarios";

const BASE_ENTRADA =
  "w-full rounded-md border border-borda-controle bg-painel px-2.5 py-1.5 text-sm text-tinta placeholder:text-tinta-auxiliar hover:border-tinta-secundaria focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco disabled:cursor-not-allowed disabled:bg-secundaria disabled:text-tinta-auxiliar aria-invalid:border-erro-texto aria-invalid:bg-erro-fundo/40";

export function Entrada({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(BASE_ENTRADA, "h-9 toque:h-11", className)} {...props} />;
}

export function AreaTexto({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(BASE_ENTRADA, "min-h-20", className)} {...props} />;
}

export function SelecaoNativa({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(BASE_ENTRADA, "h-9 pr-8 toque:h-11", className)} {...props} />;
}

/** A partir de quantos itens uma lista ganha campo de busca. */
const ITENS_PARA_BUSCAR = 9;

/** Busca de uma lista. Sem o campo na tela, o termo digitado antes não filtra: não haveria como limpá-lo. */
export function useBusca(totalDeItens: number) {
  const [termo, setBusca] = useState("");
  const buscavel = totalDeItens >= ITENS_PARA_BUSCAR;
  return { buscavel, busca: buscavel ? termo : "", setBusca };
}

export function CampoBusca({ rotulo, className, ...props }: ComponentProps<"input"> & { rotulo: string }) {
  return (
    <div className={cn("relative", className)}>
      <Search
        aria-hidden="true"
        size={15}
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-tinta-auxiliar"
      />
      <Entrada type="search" aria-label={rotulo} placeholder={rotulo} className="pl-8" {...props} />
    </div>
  );
}

interface PropsCampo {
  id: string;
  /** Quase todo campo é obrigatório, então só o opcional se identifica, com “(opcional)” no fim. */
  rotulo: string;
  erro?: string;
  dica?: string;
  className?: string;
  children: ReactNode;
}

export function Campo({
  id,
  rotulo,
  erro,
  dica,
  className,
  children,
}: PropsCampo) {
  const idDica = dica ? `${id}-dica` : undefined;
  const idErro = erro ? `${id}-erro` : undefined;
  const descrito = [idErro, idDica].filter(Boolean).join(" ") || undefined;
  let conteudo = children;
  if (isValidElement<Record<string, unknown>>(children)) {
    const tipo = children.type;
    const ehControle =
      typeof tipo !== "string" || ["input", "textarea", "select"].includes(tipo);
    if (ehControle) {
      const propsAtuais = children.props;
      conteudo = cloneElement(children, {
        "aria-invalid": propsAtuais["aria-invalid"] ?? (erro ? true : undefined),
        "aria-describedby": propsAtuais["aria-describedby"] ?? descrito,
      });
    }
  }
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-xs font-semibold tracking-wide text-tinta-secundaria">
        {rotulo}
      </label>
      {conteudo}
      {dica ? (
        <p id={idDica} className="text-xs text-tinta-auxiliar">
          {dica}
        </p>
      ) : null}
      {erro ? (
        <p id={idErro} role="alert" className="text-xs font-medium text-erro-texto">
          {erro}
        </p>
      ) : null}
    </div>
  );
}

export function descricaoCampo(id: string, erro?: string, dica?: string): string | undefined {
  const ids = [erro ? `${id}-erro` : null, dica ? `${id}-dica` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}
