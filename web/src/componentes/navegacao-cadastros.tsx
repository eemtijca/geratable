"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { calcularProntidao } from "../dominio/prontidao";
import type { EstadoProntidao } from "../dominio/tipos";
import { cn } from "./ui/utilitarios";

const ROTAS_ETAPAS = [
  { chave: "calendario", href: "/projeto/cadastros", rotulo: "Calendário e turnos" },
  { chave: "espacos", href: "/projeto/cadastros/espacos", rotulo: "Espaços" },
  { chave: "disciplinas", href: "/projeto/cadastros/disciplinas", rotulo: "Disciplinas" },
  { chave: "turmas", href: "/projeto/cadastros/turmas", rotulo: "Turmas e subgrupos" },
  { chave: "professores", href: "/projeto/cadastros/professores", rotulo: "Professores e disponibilidade" },
  { chave: "matriz", href: "/projeto/cadastros/matriz", rotulo: "Matriz curricular" },
] as const;

function IconeEstado({ estado, tamanho = 15 }: { estado: EstadoProntidao; tamanho?: number }) {
  if (estado === "verde") {
    return (
      <>
        <CheckCircle2 aria-hidden="true" size={tamanho} className="text-valido-texto" />
        <span className="sr-only">Pronto</span>
      </>
    );
  }
  if (estado === "ambar") {
    return (
      <>
        <AlertTriangle aria-hidden="true" size={tamanho} className="text-atencao-texto" />
        <span className="sr-only">Atenção</span>
      </>
    );
  }
  return (
    <>
      <XCircle aria-hidden="true" size={tamanho} className="text-erro-texto" />
      <span className="sr-only">Erro bloqueante</span>
    </>
  );
}

export function NavegacaoCadastros() {
  const pathname = usePathname() ?? "";
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const prontidao = useMemo(() => (projeto ? calcularProntidao(projeto) : null), [projeto]);
  const faixaRef = useRef<HTMLElement>(null);
  const montada = prontidao !== null;

  // A faixa mostra cerca de duas das seis etapas no celular: traz a atual para o centro.
  useEffect(() => {
    const faixa = faixaRef.current;
    const atual = faixa?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!faixa || !atual) return;
    faixa.scrollLeft = atual.offsetLeft - (faixa.clientWidth - atual.offsetWidth) / 2;
  }, [pathname, montada]);

  if (!prontidao) return null;

  const porChave = new Map(prontidao.etapas.map((e) => [e.chave, e]));
  const verdes = prontidao.etapas.filter((e) => e.estado === "verde").length;
  const ambar = prontidao.etapas.filter((e) => e.estado === "ambar").length;
  const vermelhas = prontidao.etapas.filter((e) => e.estado === "vermelho").length;

  const ehAtivo = (href: string) =>
    href === "/projeto/cadastros" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      <div className="border-b border-borda bg-painel px-3 py-2 md:hidden">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
            Prontidão dos cadastros
          </span>
          <span className="text-xs tabular-nums text-tinta-secundaria">{verdes}/6 prontas</span>
        </div>
        <div
          role="img"
          aria-label={`Termômetro de prontidão: ${verdes} prontas, ${ambar} em atenção, ${vermelhas} com erro`}
          className="mb-2 flex h-1.5 gap-0.5"
        >
          {prontidao.etapas.map((etapa) => (
            <span
              key={etapa.chave}
              className={cn(
                "flex-1 rounded-sm",
                etapa.estado === "verde"
                  ? "bg-valido-texto"
                  : etapa.estado === "ambar"
                    ? "bg-atencao-texto"
                    : "bg-erro-texto",
              )}
            />
          ))}
        </div>
        <nav ref={faixaRef} aria-label="Etapas de cadastro" className="rolagem-fina flex gap-2 overflow-x-auto pb-1">
          {ROTAS_ETAPAS.map((etapa, indice) => {
            const dados = porChave.get(etapa.chave);
            const ativo = ehAtivo(etapa.href);
            return (
              <Link
                key={etapa.chave}
                href={etapa.href}
                prefetch={false}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex min-h-12 min-w-[10.5rem] shrink-0 flex-col justify-center gap-0.5 rounded-md border px-2.5 py-1.5 text-xs",
                  ativo
                    ? "border-marca bg-marca-tinta text-marca-texto"
                    : "border-borda bg-painel text-tinta-secundaria",
                )}
              >
                <span className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-tinta-auxiliar">
                  Etapa {indice + 1}
                  <span className="tabular-nums">{dados?.contagem ?? 0}</span>
                </span>
                <span className="flex items-center gap-1.5 font-medium leading-tight">
                  <IconeEstado estado={dados?.estado ?? "ambar"} tamanho={13} />
                  <span className="leading-tight">{etapa.rotulo}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      </div>

      <aside className="hidden w-64 shrink-0 border-r border-borda bg-painel md:block">
        <div className="rolagem-fina sticky top-[var(--altura-cabecalho)] max-h-[calc(100dvh-var(--altura-cabecalho))] overflow-y-auto px-3 py-4">
          <div className="mb-3 rounded-md border border-borda bg-papel p-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
                Prontidão
              </h2>
              <span className="text-xs tabular-nums text-tinta-secundaria">{verdes}/6 prontas</span>
            </div>
            <div
              role="img"
              aria-label={`Termômetro de prontidão: ${verdes} prontas, ${ambar} em atenção, ${vermelhas} com erro`}
              className="mt-2 flex h-1.5 gap-0.5"
            >
              {prontidao.etapas.map((etapa) => (
                <span
                  key={etapa.chave}
                  className={cn(
                    "flex-1 rounded-sm",
                    etapa.estado === "verde"
                      ? "bg-valido-texto"
                      : etapa.estado === "ambar"
                        ? "bg-atencao-texto"
                        : "bg-erro-texto",
                  )}
                />
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-snug text-tinta-secundaria">
              O termômetro acompanha os cadastros em tempo real e aponta o que falta antes da
              otimização.
            </p>
          </div>

          <nav aria-label="Etapas de cadastro" className="flex flex-col gap-0.5">
            {ROTAS_ETAPAS.map((etapa, indice) => {
              const dados = porChave.get(etapa.chave);
              const ativo = ehAtivo(etapa.href);
              return (
                <Link
                  key={etapa.chave}
                  href={etapa.href}
                  prefetch={false}
                  aria-current={ativo ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2 py-2 text-sm transition-colors toque:min-h-11",
                    ativo
                      ? "bg-marca-tinta font-semibold text-marca-texto"
                      : "text-tinta-secundaria hover:bg-secundaria hover:text-tinta",
                  )}
                >
                  <span className="w-4 shrink-0 text-right text-[11px] tabular-nums text-tinta-auxiliar">
                    {indice + 1}
                  </span>
                  <IconeEstado estado={dados?.estado ?? "ambar"} />
                  <span className="min-w-0 flex-1 leading-tight">{etapa.rotulo}</span>
                  <span className="shrink-0 text-xs tabular-nums text-tinta-auxiliar">
                    {dados?.contagem ?? 0}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
      </aside>
    </>
  );
}
