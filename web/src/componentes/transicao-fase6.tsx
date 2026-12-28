import Link from "next/link";

export function TransicaoFase6({
  titulo,
  descricao,
  itens,
}: {
  titulo: string;
  descricao: string;
  itens: string[];
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <section className="rounded-md border border-borda bg-painel p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-tinta-auxiliar">Fase 6</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-tinta">{titulo}</h1>
        <p className="mt-2 text-sm text-tinta-secundaria">{descricao}</p>
        <ul className="mt-4 list-inside list-disc space-y-1 text-sm text-tinta-secundaria">
          {itens.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link
            href="/projeto/cadastros"
            prefetch={false}
            className="inline-flex h-10 items-center rounded-md border border-marca bg-marca px-3 text-sm font-medium text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
          >
            Voltar aos cadastros
          </Link>
          <Link
            href="/"
            prefetch={false}
            className="inline-flex h-10 items-center rounded-md border border-borda-controle bg-painel px-3 text-sm font-medium text-tinta hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
          >
            Ir para projetos locais
          </Link>
        </div>
      </section>
    </div>
  );
}
