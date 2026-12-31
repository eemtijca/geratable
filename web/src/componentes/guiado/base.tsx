"use client";

import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { ArrowRight, Pencil, Trash2 } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { MapaPreparacao, Passo, TelaGuiada } from "../../dominio/preparacao";
import type { NavegacaoLocal } from "../../servicos/banco-local";
import { Botao } from "../ui/botao";
import { BASE_ENTRADA } from "../ui/entrada";
import { cn } from "../ui/utilitarios";

export interface ContextoGuia {
  dados: ProjetoGrade;
  mapa: MapaPreparacao;
  rascunho: boolean;
  tela: TelaGuiada;
  ajuste?: Passo;
  idTurma?: string;
  idProfessor?: string;
  ocupado: boolean;
  ir: (tela: TelaGuiada, opcoes?: Partial<NavegacaoLocal>) => void;
  irAposSalvar: (tela: TelaGuiada, opcoes?: Partial<NavegacaoLocal>) => void;
  proteger: (acao: () => void) => void;
  avancado: (area?: TelaGuiada) => void;
  confirmar: (pedido: {
    titulo: string;
    explicacao: string;
    acao: string;
    realizar: () => void;
    perigo?: boolean;
  }) => void;
}

export const Contexto = createContext<ContextoGuia | null>(null);
export function useGuia() {
  const guia = useContext(Contexto);
  if (!guia) throw new Error("Abra o Modo guiado.");
  return guia;
}

export const PAINEL = "grid min-w-0 gap-4 rounded-lg border border-borda bg-painel p-4 sm:p-5";
export const AJUDA = "text-sm leading-relaxed text-tinta-secundaria";
export const SUBTITULO = "text-base font-semibold text-tinta";
export const CAMPO = cn(BASE_ENTRADA, "min-h-11 min-w-0 max-w-full");
export const ACAO = "h-auto min-h-11 max-w-full py-2";

/** O projeto só recebe uma ficha quando a ação do formulário termina. */
export function Formulario({ pendente, ...props }: ComponentProps<"form"> & { pendente?: boolean }) {
  const [alterado, marcar] = useState(false);
  return (
    <form
      {...props}
      onChangeCapture={() => marcar(true)}
      data-edicao-pendente={(pendente ?? alterado) || undefined}
    />
  );
}

export function Opcoes({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(CAMPO, className)} {...props}>
      {children}
    </select>
  );
}

export function Marcacao({ children, ...props }: ComponentProps<"input">) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md py-1.5 text-sm has-disabled:cursor-default">
      <input type="checkbox" className="size-5 shrink-0 accent-marca" {...props} />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

export function Rodape({ children }: { children: ReactNode }) {
  const { rascunho } = useGuia();
  return (
    <>
      {rascunho && (
        <p className="text-xs leading-relaxed text-tinta-secundaria">
          O rascunho fica neste navegador. Ao validar os dados mínimos, você poderá salvar um backup.
        </p>
      )}
      <div className="sticky bottom-0 z-10 -mx-3 mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-borda bg-papel px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] tela-baixa:static sm:mx-0 sm:px-0">
        {children}
      </div>
    </>
  );
}

export function Prosseguir({
  children,
  destino,
  bloqueado,
  aoTocar,
  form,
}: {
  children: ReactNode;
  destino?: TelaGuiada;
  bloqueado?: boolean;
  aoTocar?: () => void;
  form?: string;
}) {
  const { ir, ocupado, ajuste, tela } = useGuia();
  const revisando =
    ajuste && !["revisao", "preferencias", "aulas"].includes(tela) && destino && destino !== "salas";
  const proxima = revisando ? "revisao" : destino;
  return (
    <Rodape>
      <Botao
        variante="primario"
        className={cn(ACAO, "w-full transition-none sm:w-auto")}
        disabled={bloqueado || ocupado}
        form={form}
        type={form ? "submit" : "button"}
        onClick={aoTocar ?? (proxima ? () => ir(proxima) : undefined)}
      >
        {revisando ? "Voltar à revisão" : children}
        <ArrowRight aria-hidden="true" size={17} className="shrink-0" />
      </Botao>
    </Rodape>
  );
}

export function Alternativa({ children, area }: { children: ReactNode; area?: TelaGuiada }) {
  const { avancado } = useGuia();
  return (
    <details className="text-sm text-tinta-secundaria">
      <summary className="cursor-pointer py-3 font-medium">{children}</summary>
      <Botao className={ACAO} onClick={() => avancado(area)}>
        Continuar no Modo avançado
      </Botao>
    </details>
  );
}

export function Item({
  nome,
  detalhe,
  editar,
  excluir,
}: {
  nome: string;
  detalhe: ReactNode;
  editar?: () => void;
  excluir?: () => void;
}) {
  const { proteger } = useGuia();
  const abrirEditor = () =>
    editar &&
    proteger(() => {
      editar();
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("main form input:not([type=checkbox])")?.focus(),
      );
    });
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 p-3 text-sm">
      <div className="min-w-0 flex-1 basis-44">
        <p className="font-semibold text-tinta">{nome}</p>
        <div className="mt-1 text-tinta-secundaria">{detalhe}</div>
      </div>
      {editar && (
        <Botao tamanho="sm" className={ACAO} aria-label={`Editar ${nome}`} onClick={abrirEditor}>
          <Pencil size={14} aria-hidden="true" /> Editar
        </Botao>
      )}
      {excluir && (
        <Botao
          variante="discreto"
          className="size-11"
          tamanho="icone"
          aria-label={`Excluir ${nome}`}
          onClick={excluir}
        >
          <Trash2 size={16} aria-hidden="true" />
        </Botao>
      )}
    </li>
  );
}

type Erros = Record<string, string | undefined>;

/** Os IDs dos campos definem a ordem de leitura do resumo e o primeiro controle a corrigir. */
export function useErros() {
  const [erros, setErros] = useState<Erros>({});
  const validar = (proximos: Erros) => {
    setErros(proximos);
    const primeiro = Object.keys(proximos).find((id) => proximos[id]);
    if (!primeiro) return true;
    requestAnimationFrame(() => document.getElementById(primeiro)?.focus());
    return false;
  };
  const mensagens = Object.values(erros).filter(Boolean);
  const resumo = mensagens.length > 1 && (
    <div role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo p-3 text-sm text-erro-texto">
      <p className="font-semibold">Confira estes campos</p>
      <ul className="list-disc pl-5">
        {mensagens.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );
  return { erros, validar, resumo };
}

export function Erro({ id, texto }: { id: string; texto?: string }) {
  return (
    texto && (
      <p role="alert" id={`${id}-erro`} className="text-sm text-erro-texto">
        {texto}
      </p>
    )
  );
}

export function inteiro(texto: string, minimo: number, maximo: number) {
  return /^\d+$/.test(texto) && Number(texto) >= minimo && Number(texto) <= maximo;
}

export function alternar<T>(lista: readonly T[], valor: T) {
  return lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor];
}
