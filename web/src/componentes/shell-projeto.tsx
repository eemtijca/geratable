"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, Menu, Redo2, Save, Undo2 } from "lucide-react";
import { contar } from "../dominio/utilidades";
import {
  LIMITE_EDICOES_BACKUP,
  useArmazenamentoProjeto,
  useCenarioAtivo,
  usePodeDesfazer,
  usePodeRefazer,
  type EstadoSincronizacao,
} from "../estado/armazenamento";
import { useInterfaceGrade } from "../estado/interface-grade";
import { salvarBackup } from "../servicos/backup-projeto";
import { MarcaGeraTable } from "./marca";
import { MenuGaveta, MenuLateral, tituloDaArea } from "./menu-projeto";
import { ControladorOtimizacao } from "./otimizador/controlador-otimizacao";
import { PainelOtimizacao } from "./otimizador/painel-otimizacao";
import { IndicadorRede } from "./pwa";
import { Aviso } from "./ui/aviso";
import { Botao, classeBotao } from "./ui/botao";
import { BotaoDica } from "./ui/dica";
import { cn } from "./ui/utilitarios";

const BOTAO_DA_BARRA =
  "h-10 w-10 border-borda bg-painel hover:border-borda-controle toque:h-11 toque:w-11 disabled:bg-transparent disabled:hover:border-borda";

const SALVAMENTO: Record<EstadoSincronizacao, { texto: string; ponto: string }> = {
  ocioso: { texto: "", ponto: "" },
  salvando: { texto: "Salvando…", ponto: "bg-atencao-texto" },
  salvo: { texto: "Salvo localmente", ponto: "bg-valido-texto" },
  erro: { texto: "Erro ao salvar", ponto: "bg-erro-texto" },
};

function EstadoDoSalvamento({ className }: { className?: string }) {
  const salvamento = useArmazenamentoProjeto((s) => s.salvamento);
  const { texto, ponto } = SALVAMENTO[salvamento];
  return (
    <p
      role="status"
      className={cn(
        "items-center gap-1.5 text-xs font-medium",
        salvamento === "erro" ? "text-erro-texto" : "text-tinta-secundaria",
        className,
      )}
    >
      {texto ? <span aria-hidden="true" className={cn("inline-block size-2 rounded-full", ponto)} /> : null}
      {texto}
    </p>
  );
}

/** Backup pela barra, pelo menu ou por Ctrl+S. */
function useBackup() {
  const [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    if (salvando) return;
    setSalvando(true);
    const retorno = await salvarBackup();
    setSalvando(false);
    if (retorno) useInterfaceGrade.getState().notificar(retorno);
  };
  return { salvando, salvar };
}

/** O que não nasce de um editor aberto: backup, importação, otimização e operações da grade. */
function AvisoDoProjeto({ area }: { area: string }) {
  const notificacao = useInterfaceGrade((s) => s.notificacao);
  const notificar = useInterfaceGrade((s) => s.notificar);
  const erroPersistencia = useArmazenamentoProjeto((s) => s.erroPersistencia);

  useEffect(() => {
    if (!erroPersistencia) return;
    notificar({
      tipo: "erro",
      texto: `O navegador não salvou as alterações (${erroPersistencia}). Salve o backup para não perdê-las.`,
    });
    return () => {
      if (useInterfaceGrade.getState().notificacao?.tipo === "erro") notificar(null);
    };
  }, [erroPersistencia, notificar]);

  // O aviso pertence à área em que apareceu: na seguinte, ele já seria assunto antigo.
  const areaDoAviso = useRef(area);
  useEffect(() => {
    if (areaDoAviso.current === area) return;
    areaDoAviso.current = area;
    notificar(null);
  }, [area, notificar]);

  if (!notificacao) return null;
  const { vez, tipo, texto, aoDesfazer } = notificacao;
  return (
    <Aviso key={vez} flutuante tipo={tipo} aoFechar={() => notificar(null)} aoDesfazer={aoDesfazer}>
      {texto}
    </Aviso>
  );
}

function useAtalhos(salvar: () => Promise<void>) {
  const aoTeclar = useEffectEvent((evento: KeyboardEvent) => {
    if (!evento.ctrlKey && !evento.metaKey) return;
    const { projetoAtivo, desfazer, refazer } = useArmazenamentoProjeto.getState();
    const tecla = evento.key.toLowerCase();
    if (!projetoAtivo || !["s", "z", "y"].includes(tecla)) return;
    // Num campo de texto, Ctrl+Z e Ctrl+Y são do que se digita nele.
    const editavel = evento.target instanceof Element && evento.target.matches("input, textarea, select");
    if (tecla !== "s" && editavel) return;
    evento.preventDefault();
    if (tecla === "s") {
      if (!evento.repeat) void salvar();
    } else if (tecla === "y" || evento.shiftKey) refazer();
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
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const nomeCenario = useCenarioAtivo()?.nome ?? null;
  const podeDesfazer = usePodeDesfazer();
  const podeRefazer = usePodeRefazer();
  const [menuAberto, setMenuAberto] = useState(false);
  const { salvando, salvar } = useBackup();
  useAtalhos(salvar);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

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
      onClick={() => void salvar()}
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
      {projeto ? <MenuLateral projeto={projeto} nomeCenario={nomeCenario} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 bg-papel tela-baixa:static">
          <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-4">
            {projeto ? (
              <>
                <button
                  type="button"
                  aria-label="Abrir menu"
                  aria-haspopup="dialog"
                  aria-expanded={menuAberto}
                  onClick={() => setMenuAberto(true)}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-borda bg-painel text-tinta-secundaria hover:border-borda-controle hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco lg:hidden"
                >
                  <Menu aria-hidden="true" size={19} />
                </button>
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
                  <BotaoDica
                    rotulo="Desfazer (Ctrl+Z)"
                    className={BOTAO_DA_BARRA}
                    onClick={() => useArmazenamentoProjeto.getState().desfazer()}
                    disabled={!podeDesfazer}
                  >
                    <Undo2 aria-hidden="true" size={18} />
                  </BotaoDica>
                  <BotaoDica
                    rotulo="Refazer (Ctrl+Y)"
                    className={cn(BOTAO_DA_BARRA, !podeRefazer && "max-md:hidden")}
                    onClick={() => useArmazenamentoProjeto.getState().refazer()}
                    disabled={!podeRefazer}
                  >
                    <Redo2 aria-hidden="true" size={18} />
                  </BotaoDica>
                  {botaoBackup("max-md:hidden")}
                </>
              ) : null}
            </div>
          </div>
        </header>

        <main id="conteudo-principal" className="flex-1 pb-20 md:pb-6">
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
              {botaoBackup("w-full")}
            </div>
          }
        />
      ) : null}
      <AvisoDoProjeto area={pathname} />
      <ControladorOtimizacao />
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
