"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, Loader2, Menu, Redo2, Save, Undo2 } from "lucide-react";
import { MarcaGeraTable } from "./marca";
import { MenuGaveta, MenuLateral, tituloDaArea } from "./menu-projeto";
import { BotaoDica } from "./ui/dica";
import { Botao } from "./ui/botao";
import { cn } from "./ui/utilitarios";
import {
  LIMITE_EDICOES_BACKUP,
  useArmazenamentoProjeto,
  usePodeDesfazer,
  usePodeRefazer,
} from "../estado/armazenamento";
import { salvarBackupProjetoAtivo, type ResultadoBackupProjeto } from "../servicos/backup-projeto";
import { ControladorOtimizacao } from "./otimizador/controlador-otimizacao";
import { PainelOtimizacao } from "./otimizador/painel-otimizacao";
import { useMidia, useTelaPequena } from "./ui/midia";
import { IndicadorRede, useRedeDisponivel } from "./pwa";

const BOTAO_DA_BARRA =
  "h-10 w-10 border-borda bg-painel hover:border-borda-controle toque:h-11 toque:w-11 disabled:bg-transparent disabled:hover:border-borda";

export function ShellProjeto({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const salvamento = useArmazenamentoProjeto((s) => s.salvamento);
  const erroPersistencia = useArmazenamentoProjeto((s) => s.erroPersistencia);
  const idCenarioAtivo = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const podeDesfazer = usePodeDesfazer();
  const podeRefazer = usePodeRefazer();
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const [feedbackBackup, setFeedbackBackup] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(
    null,
  );
  const [salvandoBackup, setSalvandoBackup] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const timerFeedback = useRef<number | null>(null);
  const cabecalhoRef = useRef<HTMLElement>(null);
  const backupPendente = edicoesSemBackup >= LIMITE_EDICOES_BACKUP;
  const telaPequena = useTelaPequena();
  const telaBaixa = useMidia("(height < 30rem)");
  const online = useRedeDisponivel();
  const temFaixaDeEstado =
    telaPequena && (Boolean(feedbackBackup) || salvamento === "erro" || !online || (backupPendente && Boolean(projeto)));

  // Avisos e navegação fixos ficam logo abaixo do cabeçalho, cuja altura varia com a faixa de estado. Em
  // tela baixa ele deixa de ser fixo sem mudar de tamanho, e só a troca de consulta avisa disso.
  useEffect(() => {
    const cabecalho = cabecalhoRef.current;
    if (!cabecalho) return;
    const observador = new ResizeObserver(() => {
      const fixo = getComputedStyle(cabecalho).position === "sticky";
      cabecalho.parentElement?.style.setProperty(
        "--altura-cabecalho",
        `${fixo ? cabecalho.offsetHeight : 0}px`,
      );
    });
    observador.observe(cabecalho);
    return () => observador.disconnect();
  }, [telaBaixa]);

  const tratarResultadoBackup = useCallback((resultado: ResultadoBackupProjeto) => {
    if (resultado.tipo === "cancelado") return;
    if (resultado.tipo === "erro") {
      setFeedbackBackup({ tipo: "erro", texto: resultado.mensagem });
    } else {
      setFeedbackBackup({
        tipo: "ok",
        texto:
          resultado.modo === "handle"
            ? `Salvo em ${resultado.nomeArquivo}`
            : `Backup baixado: ${resultado.nomeArquivo}`,
      });
    }
    if (timerFeedback.current) window.clearTimeout(timerFeedback.current);
    timerFeedback.current = window.setTimeout(() => setFeedbackBackup(null), 5000);
  }, []);

  const salvarBackupAtual = useCallback(async () => {
    if (salvandoBackup) return;
    setSalvandoBackup(true);
    try {
      const resultado = await salvarBackupProjetoAtivo();
      tratarResultadoBackup(resultado);
    } finally {
      setSalvandoBackup(false);
    }
  }, [salvandoBackup, tratarResultadoBackup]);

  useEffect(() => {
    return () => {
      if (timerFeedback.current) window.clearTimeout(timerFeedback.current);
    };
  }, []);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

  useEffect(() => {
    const tratador = (evento: KeyboardEvent) => {
      const tecla = evento.key.toLowerCase();
      const comando = evento.ctrlKey || evento.metaKey;
      const alvo = evento.target as HTMLElement | null;
      const editavel =
        alvo !== null &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName) || alvo.isContentEditable);
      if (comando && tecla === "s") {
        const estado = useArmazenamentoProjeto.getState();
        if (!estado.projetoAtivo) return;
        evento.preventDefault();
        if (evento.repeat || salvandoBackup) return;
        setSalvandoBackup(true);
        void salvarBackupProjetoAtivo()
          .then(tratarResultadoBackup)
          .finally(() => setSalvandoBackup(false));
        return;
      }
      if (editavel) return;
      if (comando && tecla === "z") {
        evento.preventDefault();
        const estado = useArmazenamentoProjeto.getState();
        if (evento.shiftKey) estado.refazer();
        else estado.desfazer();
      } else if (comando && tecla === "y") {
        evento.preventDefault();
        useArmazenamentoProjeto.getState().refazer();
      }
    };
    window.addEventListener("keydown", tratador);
    return () => window.removeEventListener("keydown", tratador);
  }, [salvandoBackup, tratarResultadoBackup]);

  const textoSalvamento =
    salvamento === "salvando"
      ? "Salvando…"
      : salvamento === "salvo"
        ? "Salvo localmente"
        : salvamento === "erro"
          ? "Erro ao salvar"
          : "Sem alterações";

  const nomeCenario =
    projeto?.cenarios.find((c) => c.id === idCenarioAtivo)?.nome ?? projeto?.cenarios[0]?.nome ?? null;
  const rotuloBackup = backupPendente
    ? "Salvar backup .grade.json pendente (Ctrl+S)"
    : "Salvar backup .grade.json (Ctrl+S)";
  const iconeBackup = salvandoBackup ? (
    <Loader2 aria-hidden="true" size={16} className="animate-spin" />
  ) : (
    <Save aria-hidden="true" size={16} />
  );
  const rodapeMenu = (
    <>
      <p
        className={cn(
          "text-xs",
          salvamento === "erro"
            ? "text-erro-texto"
            : backupPendente
              ? "text-atencao-texto"
              : "text-tinta-secundaria",
        )}
      >
        {textoSalvamento}
        {backupPendente ? ", backup pendente" : ""}
      </p>
      <Botao
        variante="secundario"
        tamanho="sm"
        className="mt-2 w-full md:hidden"
        onClick={() => void salvarBackupAtual()}
        disabled={salvandoBackup}
      >
        {iconeBackup}
        Salvar backup .grade.json
      </Botao>
    </>
  );

  return (
    <div className="flex min-h-dvh bg-papel [--altura-cabecalho:3.5rem]">
      {projeto ? <MenuLateral projeto={projeto} nomeCenario={nomeCenario} rodape={rodapeMenu} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header ref={cabecalhoRef} className="sticky top-0 z-30 bg-papel tela-baixa:static">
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
              {!telaPequena ? <IndicadorRede /> : null}
              {feedbackBackup && !telaPequena ? (
                <span
                  role={feedbackBackup.tipo === "erro" ? "alert" : "status"}
                  aria-live={feedbackBackup.tipo === "erro" ? "assertive" : "polite"}
                  title={feedbackBackup.texto}
                  className={cn(
                    "sr-only max-w-[15rem] truncate text-xs font-medium xl:not-sr-only xl:inline",
                    feedbackBackup.tipo === "erro" ? "text-erro-texto" : "text-valido-texto",
                  )}
                >
                  {feedbackBackup.texto}
                </span>
              ) : null}
              <span
                role="status"
                aria-live="polite"
                aria-label={textoSalvamento}
                title={erroPersistencia ?? textoSalvamento}
                className={cn(
                  "hidden items-center gap-1.5 px-2 py-1 text-xs font-medium lg:inline-flex",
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
              {projeto ? (
                <>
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
                  <Botao
                    variante="secundario"
                    className={cn(
                      "hidden md:inline-flex",
                      backupPendente && "border-atencao-texto/50 bg-atencao-fundo text-atencao-texto",
                    )}
                    onClick={() => void salvarBackupAtual()}
                    disabled={salvandoBackup}
                    aria-label={rotuloBackup}
                    title={
                      backupPendente ? `${edicoesSemBackup} alterações desde o último backup.` : undefined
                    }
                  >
                    {iconeBackup}
                    Salvar backup .grade.json
                  </Botao>
                  {backupPendente ? (
                    <BotaoDica
                      rotulo={rotuloBackup}
                      className={cn(
                        BOTAO_DA_BARRA,
                        "border-atencao-texto/50 bg-atencao-fundo text-atencao-texto md:hidden",
                      )}
                      onClick={() => void salvarBackupAtual()}
                      disabled={salvandoBackup}
                    >
                      {iconeBackup}
                    </BotaoDica>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
          {temFaixaDeEstado ? (
            <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1.5 text-xs font-medium md:hidden">
              {feedbackBackup ? (
                <span
                  role={feedbackBackup.tipo === "erro" ? "alert" : "status"}
                  className={cn(
                    "min-w-0 break-words",
                    feedbackBackup.tipo === "erro" ? "text-erro-texto" : "text-valido-texto",
                  )}
                >
                  {feedbackBackup.texto}
                </span>
              ) : null}
              {salvamento === "erro" ? (
                <span role="alert" className="min-w-0 break-words text-erro-texto">
                  {textoSalvamento}
                  {erroPersistencia ? `: ${erroPersistencia}` : null}
                </span>
              ) : null}
              <IndicadorRede />
              {backupPendente && projeto ? (
                <span className="inline-flex items-center gap-1 text-atencao-texto">
                  <AlertTriangle aria-hidden="true" size={13} />
                  Backup pendente <span className="tabular-nums">({edicoesSemBackup})</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </header>

        <main id="conteudo-principal" className="flex-1 pb-20 md:pb-6">
          {!carregado ? (
            <div className="mx-auto max-w-[1440px] px-4 py-8" role="status" aria-live="polite">
              <div className="h-5 w-48 rounded-sm bg-secundaria" />
              <div className="mt-4 h-24 max-w-2xl rounded-lg border border-borda bg-painel" />
              <span className="sr-only">Carregando projeto local…</span>
            </div>
          ) : !projeto ? (
            <div className="mx-auto max-w-xl px-4 py-12">
              <section className="rounded-lg border border-borda bg-painel p-5">
                <h1 className="text-lg font-semibold text-tinta">Nenhum projeto ativo</h1>
                <p className="mt-2 text-sm text-tinta-secundaria">
                  Abra um projeto salvo neste dispositivo ou crie um novo a partir de um modelo da rede pública.
                </p>
                <div className="mt-4">
                  <Link
                    href="/"
                    prefetch={false}
                    className="inline-flex h-11 items-center rounded-full border border-marca bg-marca px-4.5 text-sm font-semibold text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                  >
                    Ir para projetos locais
                  </Link>
                </div>
              </section>
            </div>
          ) : (
            <>
              <AjustesAoAbrir />
              {children}
            </>
          )}
        </main>
      </div>

      {projeto ? (
        <MenuGaveta
          aberto={menuAberto}
          aoMudarAberto={setMenuAberto}
          projeto={projeto}
          nomeCenario={nomeCenario}
          rodape={rodapeMenu}
        />
      ) : null}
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
          O projeto salvo tinha dados inconsistentes e foi ajustado para abrir
        </h2>
        <ul className="mt-1.5 list-outside list-disc space-y-0.5 pl-4 text-xs">
          {ajustes.map((ajuste) => (
            <li key={ajuste}>{ajuste}</li>
          ))}
        </ul>
        <Botao
          variante="secundario"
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
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl flex-1 basis-80">
        <h1 className="sr-only">{titulo}</h1>
        {descricao ? <p className="text-pretty text-sm text-tinta-secundaria">{descricao}</p> : null}
      </div>
      {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
    </div>
  );
}
