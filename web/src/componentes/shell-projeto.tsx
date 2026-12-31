"use client";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, Menu, Redo2, Save, Undo2 } from "lucide-react";
import { contar } from "../dominio/utilidades";
import { requisitosMinimos } from "../dominio/preparacao";
import {
  LIMITE_EDICOES_BACKUP,
  useArmazenamentoProjeto,
  useCenarioAtivo,
  usePodeDesfazer,
  usePodeRefazer,
  type EstadoSincronizacao,
} from "../estado/armazenamento";
import { salvarBackup } from "../servicos/backup-projeto";
import { useAcao } from "./acao";
import { EntradaGuia } from "./guiado/entrada";
import { ROTA_GUIA } from "./guiado/navegacao";
import { MarcaGeraTable } from "./marca";
import { MenuGaveta, MenuLateral, tituloDaArea } from "./menu-projeto";
import { PainelOtimizacao } from "./otimizador/painel-otimizacao";
import { useRetomada } from "./otimizador/acompanhamento";
import { IndicadorRede } from "./indicador-rede";
import { Botao, classeBotao } from "./ui/botao";
import { cn } from "./ui/utilitarios";

const SALVAMENTO: Record<EstadoSincronizacao, { texto: string; ponto: string }> = {
  ocioso: { texto: "", ponto: "" },
  salvando: { texto: "Salvando…", ponto: "bg-atencao-texto" },
  salvo: { texto: "Salvo localmente", ponto: "bg-valido-texto" },
};

function EstadoDoSalvamento({ className }: { className?: string }) {
  const salvamento = useArmazenamentoProjeto((s) => s.salvamento);
  const { texto, ponto } = SALVAMENTO[salvamento];
  return (
    <p role="status" className={cn("items-center gap-1.5 text-xs font-medium text-tinta-secundaria", className)}>
      {texto ? <span aria-hidden="true" className={cn("inline-block size-2 rounded-full", ponto)} /> : null}
      {texto}
    </p>
  );
}

function useAtalhos(salvar: () => void) {
  const aoTeclar = useEffectEvent((evento: KeyboardEvent) => {
    if (!evento.ctrlKey && !evento.metaKey) return;
    const { projetoAtivo, desfazer, refazer } = useArmazenamentoProjeto.getState();
    const tecla = evento.key.toLowerCase();
    if (!projetoAtivo || !["s", "z", "y"].includes(tecla)) return;
    // Num campo de texto, Ctrl+Z e Ctrl+Y são do que se digita nele.
    const editavel = evento.target instanceof Element && evento.target.matches("input, textarea, select");
    if (tecla !== "s" && editavel) return;
    evento.preventDefault();
    const editorAberto = document.querySelector("form") !== null;
    if (tecla === "s") {
      if (!evento.repeat) salvar();
    } else if (editorAberto) return;
    else if (tecla === "y" || evento.shiftKey) refazer();
    else desfazer();
  });
  useEffect(() => {
    const ouvir = (evento: KeyboardEvent) => aoTeclar(evento);
    window.addEventListener("keydown", ouvir);
    return () => window.removeEventListener("keydown", ouvir);
  }, []);
}

export function ShellProjeto({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const rascunho = useArmazenamentoProjeto((s) => s.rascunhoAtivo);
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const nomeCenario = useCenarioAtivo()?.nome ?? null;
  const podeDesfazer = usePodeDesfazer();
  const podeRefazer = usePodeRefazer();
  const [menuAberto, setMenuAberto] = useState(false);
  const { ocupado: salvando, executar } = useAcao();
  const salvar = () => void executar(salvarBackup);
  useAtalhos(salvar);
  useRetomada();

  useEffect(() => {
    const { carregado, carregarInicial, salvarAgora } = useArmazenamentoProjeto.getState();
    if (!carregado) void carregarInicial();
    // Em segundo plano, a página pode ser encerrada sem aviso: a última edição não espera a vez dela.
    const aoEsconder = () => {
      if (document.visibilityState === "hidden") void salvarAgora();
    };
    document.addEventListener("visibilitychange", aoEsconder);
    return () => document.removeEventListener("visibilitychange", aoEsconder);
  }, []);

  const guiado = pathname.replace(/\/$/, "") === ROTA_GUIA;
  if (carregado && (projeto || rascunho) && guiado) {
    return <><AjustesAoAbrir />{children}</>;
  }
  if (carregado && rascunho) {
    return (
      <main id="conteudo-principal" className="mx-auto grid max-w-xl gap-4 p-5">
        <h1 className="text-xl font-semibold">Conclua a preparação para abrir o Modo avançado</h1>
        <ul className="list-disc pl-4 text-sm">
          {requisitosMinimos(rascunho.dados).map((p) => <li key={p.motivo}>{p.motivo}</li>)}
        </ul>
        <EntradaGuia revisao />
        <Link href="/" prefetch={false} className={classeBotao()}>Voltar aos projetos</Link>
      </main>
    );
  }

  const botaoBackup = (className: string) => (
    <Botao
      className={cn(
        edicoesSemBackup >= LIMITE_EDICOES_BACKUP && "border-atencao-texto/50 bg-atencao-fundo text-atencao-texto",
        className,
      )}
      title={
        edicoesSemBackup > 0
          ? `${contar(edicoesSemBackup, "alteração", "alterações")} desde o último backup (Ctrl+S)`
          : "Ctrl+S"
      }
      onClick={salvar}
      disabled={salvando}
    >
      {salvando ? (
        <Loader2 aria-hidden="true" size={16} className="animate-spin" />
      ) : (
        <Save aria-hidden="true" size={16} />
      )}
      Salvar backup
    </Botao>
  );

  return (
    <div className="flex min-h-dvh bg-papel [--altura-cabecalho:3.5rem] tela-baixa:[--altura-cabecalho:0px]">
      {guiado && <title>Preparação — GeraTable</title>}
      {projeto ? <MenuLateral projeto={projeto} nomeCenario={nomeCenario} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 bg-papel tela-baixa:static">
          <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-4">
            {projeto ? (
              <>
                <Botao
                  tamanho="icone"
                  aria-label="Abrir menu"
                  aria-haspopup="dialog"
                  aria-expanded={menuAberto}
                  onClick={() => setMenuAberto(true)}
                  className="lg:hidden"
                >
                  <Menu aria-hidden="true" size={19} />
                </Botao>
                <p aria-hidden="true" className="min-w-0 truncate text-lg font-semibold tracking-tight text-tinta">
                  {tituloDaArea(pathname)}
                </p>
              </>
            ) : (
              <MarcaGeraTable href="/" compacta />
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <IndicadorRede />
              {projeto ? (
                <>
                  <EstadoDoSalvamento className="hidden px-2 md:flex" />
                  <div className="hidden sm:block"><EntradaGuia /></div>
                  <Botao
                    tamanho="icone"
                    title="Desfazer (Ctrl+Z)"
                    aria-label="Desfazer (Ctrl+Z)"
                    onClick={() => useArmazenamentoProjeto.getState().desfazer()}
                    disabled={!podeDesfazer}
                  >
                    <Undo2 aria-hidden="true" size={18} />
                  </Botao>
                  <Botao
                    tamanho="icone"
                    title="Refazer (Ctrl+Y)"
                    aria-label="Refazer (Ctrl+Y)"
                    className={podeRefazer ? undefined : "max-md:hidden"}
                    onClick={() => useArmazenamentoProjeto.getState().refazer()}
                    disabled={!podeRefazer}
                  >
                    <Redo2 aria-hidden="true" size={18} />
                  </Botao>
                  {botaoBackup("max-md:hidden")}
                </>
              ) : null}
            </div>
          </div>
        </header>

        <main id="conteudo-principal" tabIndex={-1} className="flex-1 pb-20 outline-none md:pb-6">
          {!carregado ? (
            <div className="mx-auto max-w-[1440px] px-4 py-8" role="status">
              <div className="h-5 w-48 rounded-sm bg-secundaria" />
              <div className="mt-4 h-24 max-w-2xl rounded-lg border border-borda bg-painel" />
              <span className="sr-only">Carregando projeto local…</span>
            </div>
          ) : projeto ? (
            <>
              <AjustesAoAbrir />
              {children}
            </>
          ) : (
            <section className="mx-auto mt-12 max-w-xl rounded-lg border border-borda bg-painel p-5">
              <h1 className="mb-4 text-lg font-semibold text-tinta">Nenhum projeto ativo</h1>
              <Link href="/" prefetch={false} className={classeBotao("primario")}>
                Abrir ou criar um projeto
              </Link>
            </section>
          )}
        </main>
      </div>

      {projeto ? (
        <MenuGaveta
          aberto={menuAberto}
          aoMudarAberto={setMenuAberto}
          projeto={projeto}
          nomeCenario={nomeCenario}
          rodape={
            <div className="flex flex-col gap-2 pb-1 pt-2 md:hidden">
              <EstadoDoSalvamento className="flex" />
              <div className="sm:hidden"><EntradaGuia /></div>
              {botaoBackup("w-full")}
            </div>
          }
        />
      ) : null}
      <PainelOtimizacao />
    </div>
  );
}

/** O que mudou para um projeto inconsistente voltar a abrir. Fica no topo de toda área até ser lido. */
function AjustesAoAbrir() {
  const ajustes = useArmazenamentoProjeto((s) => s.ajustesAoAbrir);
  if (ajustes.length === 0) return null;
  return (
    <div className="mx-auto max-w-[1440px] px-3 pt-4 sm:px-4">
      <section
        aria-labelledby="titulo-ajustes-ao-abrir"
        className="rounded-md border border-atencao-texto/40 bg-atencao-fundo p-3 text-sm text-atencao-texto"
      >
        <h2 id="titulo-ajustes-ao-abrir" className="font-semibold">
          O projeto tinha dados inconsistentes e foi ajustado
        </h2>
        <ul className="mt-1.5 list-outside list-disc space-y-0.5 pl-4 text-xs">
          {ajustes.map((ajuste) => (
            <li key={ajuste}>{ajuste}</li>
          ))}
        </ul>
        <Botao
          tamanho="sm"
          className="mt-3"
          onClick={() => useArmazenamentoProjeto.getState().dispensarAjustes()}
        >
          Entendi
        </Botao>
      </section>
    </div>
  );
}

/** O nome curto da área já está na barra; o título completo fica para leitores de tela. */
export function CabecalhoPagina({ titulo, acoes }: { titulo: string; acoes?: ReactNode }) {
  return (
    <>
      <h1 className="sr-only">{titulo}</h1>
      {acoes ? <div className="flex flex-wrap items-center gap-2 sm:justify-end">{acoes}</div> : null}
    </>
  );
}
