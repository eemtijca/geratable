"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarRange,
  Download,
  GitCompareArrows,
  LayoutList,
  Redo2,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { MarcaGeraTable } from "./marca";
import { BotaoDica } from "./ui/dica";
import { Botao } from "./ui/botao";
import { cn } from "./ui/utilitarios";
import {
  useArmazenamentoProjeto,
  usePodeDesfazer,
  usePodeRefazer,
} from "../estado/armazenamento";
import { baixarProjetoGrade } from "../servicos/arquivo-grade";
import { ControladorOtimizacao } from "./otimizador/controlador-otimizacao";
import { PainelOtimizacao } from "./otimizador/painel-otimizacao";

const AREAS = [
  { href: "/projeto/cadastros", rotulo: "Cadastros", Icone: LayoutList },
  { href: "/projeto/regras", rotulo: "Regras", Icone: SlidersHorizontal },
  { href: "/projeto/grade", rotulo: "Grade", Icone: CalendarRange },
  { href: "/projeto/cenarios", rotulo: "Cenários", Icone: GitCompareArrows },
] as const;

function areaAtiva(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function ShellProjeto({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const salvamento = useArmazenamentoProjeto((s) => s.salvamento);
  const erroPersistencia = useArmazenamentoProjeto((s) => s.erroPersistencia);
  const podeDesfazer = usePodeDesfazer();
  const podeRefazer = usePodeRefazer();
  const [nomeLocal, setNomeLocal] = useState(projeto?.projeto.nomeEscola ?? "");
  const ultimoId = useRef<string | null>(null);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

  useEffect(() => {
    if (projeto && ultimoId.current !== `${projeto.projeto.id}|${projeto.projeto.nomeEscola}`) {
      ultimoId.current = `${projeto.projeto.id}|${projeto.projeto.nomeEscola}`;
      setNomeLocal(projeto.projeto.nomeEscola);
    }
  }, [projeto]);

  useEffect(() => {
    const tratador = (evento: KeyboardEvent) => {
      const alvo = evento.target as HTMLElement | null;
      const editavel =
        alvo !== null &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName) || alvo.isContentEditable);
      if (editavel) return;
      const tecla = evento.key.toLowerCase();
      if ((evento.ctrlKey || evento.metaKey) && tecla === "z") {
        evento.preventDefault();
        const estado = useArmazenamentoProjeto.getState();
        if (evento.shiftKey) estado.refazer();
        else estado.desfazer();
      } else if ((evento.ctrlKey || evento.metaKey) && tecla === "y") {
        evento.preventDefault();
        useArmazenamentoProjeto.getState().refazer();
      }
    };
    window.addEventListener("keydown", tratador);
    return () => window.removeEventListener("keydown", tratador);
  }, []);

  const textoSalvamento =
    salvamento === "salvando"
      ? "Salvando…"
      : salvamento === "salvo"
        ? "Salvo localmente"
        : salvamento === "erro"
          ? "Erro ao salvar"
          : "Sem alterações";

  const confirmarNome = () => {
    if (!projeto) return;
    const limpo = nomeLocal.trim();
    if (limpo && limpo !== projeto.projeto.nomeEscola) {
      useArmazenamentoProjeto.getState().renomearProjeto(limpo);
    } else {
      setNomeLocal(projeto.projeto.nomeEscola);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-papel">
      <header className="sticky top-0 z-30 border-b border-borda bg-painel">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <MarcaGeraTable href="/" compacta />
          <span className="hidden h-6 w-px bg-borda md:block" aria-hidden="true" />
          {projeto ? (
            <div className="flex min-w-0 flex-1 items-center">
              <label htmlFor="nome-projeto-ativo" className="sr-only">
                Nome do projeto
              </label>
              <input
                id="nome-projeto-ativo"
                value={nomeLocal}
                maxLength={160}
                onChange={(evento) => setNomeLocal(evento.target.value)}
                onBlur={confirmarNome}
                onKeyDown={(evento) => {
                  if (evento.key === "Enter") {
                    evento.currentTarget.blur();
                  } else if (evento.key === "Escape") {
                    setNomeLocal(projeto.projeto.nomeEscola);
                    evento.currentTarget.blur();
                  }
                }}
                className="w-full min-w-0 max-w-[24rem] truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-tinta hover:border-borda focus:border-borda-controle focus-visible:outline-2 focus-visible:outline-foco"
                title="Editar nome do projeto"
              />
            </div>
          ) : (
            <span className="text-sm font-medium text-tinta-secundaria">Projetos locais</span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
            <span
              role="status"
              aria-live="polite"
              aria-label={textoSalvamento}
              title={erroPersistencia ?? textoSalvamento}
              className={cn(
                "hidden items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium lg:inline-flex",
                salvamento === "erro" ? "text-erro-texto" : "text-tinta-secundaria",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "inline-block size-2 rounded-full",
                  salvamento === "erro"
                    ? "bg-erro-texto"
                    : salvamento === "salvo"
                      ? "bg-valido-texto"
                      : salvamento === "salvando"
                        ? "bg-atencao-texto"
                        : "bg-borda-controle",
                )}
              />
              {textoSalvamento}
            </span>
            <BotaoDica
              rotulo="Desfazer (Ctrl+Z)"
              onClick={() => useArmazenamentoProjeto.getState().desfazer()}
              disabled={!podeDesfazer || !projeto}
            >
              <Undo2 aria-hidden="true" size={18} />
            </BotaoDica>
            <BotaoDica
              rotulo="Refazer (Ctrl+Y)"
              onClick={() => useArmazenamentoProjeto.getState().refazer()}
              disabled={!podeRefazer || !projeto}
            >
              <Redo2 aria-hidden="true" size={18} />
            </BotaoDica>
            {projeto ? (
              <>
                <Botao
                  variante="secundario"
                  tamanho="sm"
                  className="hidden md:inline-flex"
                  onClick={() => baixarProjetoGrade(projeto)}
                >
                  <Download aria-hidden="true" size={15} />
                  Baixar backup .grade.json
                </Botao>
                <BotaoDica
                  rotulo="Baixar backup .grade.json"
                  className="md:hidden"
                  onClick={() => baixarProjetoGrade(projeto)}
                >
                  <Download aria-hidden="true" size={18} />
                </BotaoDica>
              </>
            ) : null}
          </div>
        </div>
        {projeto ? (
          <nav
            aria-label="Áreas principais"
            className="mx-auto hidden max-w-[1440px] items-center gap-1 px-4 md:flex"
          >
            {AREAS.map(({ href, rotulo, Icone }) => {
              const ativo = areaAtiva(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={ativo ? "page" : undefined}
                  className={cn(
                    "inline-flex h-10 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors",
                    ativo
                      ? "border-marca text-marca-texto"
                      : "border-transparent text-tinta-secundaria hover:bg-secundaria hover:text-tinta",
                  )}
                >
                  <Icone aria-hidden="true" size={16} />
                  {rotulo}
                </Link>
              );
            })}
          </nav>
        ) : null}
      </header>

      <main id="conteudo-principal" className="flex-1 pb-20 md:pb-0">
        {!carregado ? (
          <div className="mx-auto max-w-[1440px] px-4 py-8" role="status" aria-live="polite">
            <div className="h-5 w-48 rounded-sm bg-secundaria" />
            <div className="mt-4 h-24 max-w-2xl rounded-md border border-borda bg-painel" />
            <span className="sr-only">Carregando projeto local…</span>
          </div>
        ) : !projeto ? (
          <div className="mx-auto max-w-xl px-4 py-12">
            <section className="rounded-md border border-borda bg-painel p-5">
              <h1 className="text-lg font-semibold text-tinta">Nenhum projeto ativo</h1>
              <p className="mt-2 text-sm text-tinta-secundaria">
                Abra um projeto salvo neste dispositivo ou crie um novo a partir de um modelo da rede pública.
              </p>
              <div className="mt-4">
                <Link
                  href="/"
                  className="inline-flex h-10 items-center rounded-md border border-marca bg-marca px-3 text-sm font-medium text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                >
                  Ir para projetos locais
                </Link>
              </div>
            </section>
          </div>
        ) : (
          children
        )}
      </main>

      {projeto ? (
        <nav
          aria-label="Áreas principais no celular"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-borda bg-painel md:hidden"
        >
          {AREAS.map(({ href, rotulo, Icone }) => {
            const ativo = areaAtiva(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium",
                  ativo ? "text-marca-texto" : "text-tinta-secundaria",
                )}
              >
                <Icone aria-hidden="true" size={20} />
                {rotulo}
              </Link>
            );
          })}
        </nav>
      ) : null}
      <ControladorOtimizacao />
      <PainelOtimizacao />
    </div>
  );
}

export function CabecalhoPagina({
  titulo,
  descricao,
  acoes,
}: {
  titulo: string;
  descricao?: string;
  acoes?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-borda pb-3">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-tinta sm:text-xl">{titulo}</h1>
        {descricao ? <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">{descricao}</p> : null}
      </div>
      {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
    </div>
  );
}
