"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  CalendarRange,
  Download,
  FileText,
  GitCompareArrows,
  LayoutList,
  Loader2,
  Redo2,
  Save,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { MarcaGeraTable } from "./marca";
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

const AREAS = [
  { href: "/projeto/cadastros", rotulo: "Cadastros", Icone: LayoutList },
  { href: "/projeto/regras", rotulo: "Regras", Icone: SlidersHorizontal },
  { href: "/projeto/grade", rotulo: "Grade", Icone: CalendarRange },
  { href: "/projeto/cenarios", rotulo: "Cenários", Icone: GitCompareArrows },
  { href: "/projeto/exportar", rotulo: "Exportar", Icone: FileText },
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
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const [nomeLocal, setNomeLocal] = useState(projeto?.projeto.nomeEscola ?? "");
  const [feedbackBackup, setFeedbackBackup] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(
    null,
  );
  const [salvandoBackup, setSalvandoBackup] = useState(false);
  const ultimoId = useRef<string | null>(null);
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
    if (projeto && ultimoId.current !== `${projeto.projeto.id}|${projeto.projeto.nomeEscola}`) {
      ultimoId.current = `${projeto.projeto.id}|${projeto.projeto.nomeEscola}`;
      setNomeLocal(projeto.projeto.nomeEscola);
    }
  }, [projeto]);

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
    <div className="flex min-h-dvh flex-col bg-papel [--altura-cabecalho:3.5625rem] md:[--altura-cabecalho:6.0625rem]">
      <header
        ref={cabecalhoRef}
        className="sticky top-0 z-30 border-b border-borda bg-painel tela-baixa:static"
      >
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <MarcaGeraTable href="/" compacta soMonogramaNoCelular={Boolean(projeto)} />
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
                className="w-full min-w-0 max-w-[24rem] truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold toque:h-10 text-tinta hover:border-borda focus:border-borda-controle focus-visible:outline-2 focus-visible:outline-foco"
                title="Editar nome do projeto"
              />
            </div>
          ) : (
            <span className="text-sm font-medium text-tinta-secundaria">Projetos locais</span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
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
            {backupPendente && !telaPequena ? (
              <button
                type="button"
                onClick={() => void salvarBackupAtual()}
                disabled={salvandoBackup}
                aria-label={`Backup .grade.json pendente: ${edicoesSemBackup} alterações desde o último backup. Salvar agora.`}
                title={`Backup .grade.json pendente (${edicoesSemBackup} alterações). Salvar agora.`}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-atencao-texto/40 bg-atencao-fundo px-2 text-xs font-medium text-atencao-texto hover:bg-atencao-fundo/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:opacity-60"
              >
                <AlertTriangle aria-hidden="true" size={14} />
                <span className="hidden 2xl:inline">
                  Backup pendente <span className="tabular-nums">({edicoesSemBackup})</span>
                </span>
              </button>
            ) : null}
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
                  className={cn(
                    "hidden md:inline-flex",
                    backupPendente && "border-atencao-texto/50 bg-atencao-fundo text-atencao-texto",
                  )}
                  onClick={() => void salvarBackupAtual()}
                  disabled={salvandoBackup}
                  aria-label={
                    backupPendente
                      ? "Salvar backup .grade.json pendente (Ctrl+S)"
                      : "Salvar backup .grade.json (Ctrl+S)"
                  }
                >
                  {salvandoBackup ? (
                    <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                  ) : (
                    <Save aria-hidden="true" size={15} />
                  )}
                  Salvar backup .grade.json
                </Botao>
                <BotaoDica
                  rotulo={
                    backupPendente
                      ? "Backup .grade.json pendente — salvar agora"
                      : "Salvar backup .grade.json"
                  }
                  className={cn(
                    "md:hidden",
                    backupPendente && "border-atencao-texto/50 bg-atencao-fundo text-atencao-texto",
                  )}
                  onClick={() => void salvarBackupAtual()}
                  disabled={salvandoBackup}
                >
                  {salvandoBackup ? (
                    <Loader2 aria-hidden="true" size={18} className="animate-spin" />
                  ) : (
                    <Download aria-hidden="true" size={18} />
                  )}
                </BotaoDica>
              </>
            ) : null}
          </div>
        </div>
        {temFaixaDeEstado ? (
          <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 border-t border-borda px-3 py-1 text-[11px] font-medium md:hidden">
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
                  prefetch={false}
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
                  prefetch={false}
                  className="inline-flex h-10 items-center rounded-md border border-marca bg-marca px-3 text-sm font-medium text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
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

      {projeto ? (
        <nav
          aria-label="Áreas principais no celular"
          data-base-fixa="navegacao"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-borda bg-painel md:hidden"
        >
          {AREAS.map(({ href, rotulo, Icone }) => {
            const ativo = areaAtiva(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                prefetch={false}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium tela-baixa:min-h-11 tela-baixa:flex-row tela-baixa:gap-1.5",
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
