"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronRight, FolderOpen, Redo2, Undo2 } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { mapaPreparacao, TITULOS, type Passo, type TelaGuiada } from "../../dominio/preparacao";
import { useArmazenamentoProjeto, usePodeDesfazer, usePodeRefazer } from "../../estado/armazenamento";
import { avisar, limparAviso } from "../../estado/aviso";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { otimizacaoEmAndamento, useOtimizacao } from "../../estado/otimizacao";
import type { NavegacaoLocal } from "../../servicos/banco-local";
import { useAcao } from "../acao";
import { IndicadorRede } from "../indicador-rede";
import { MarcaGeraTable } from "../marca";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { cn } from "../ui/utilitarios";
import { Aulas } from "./aulas";
import { ACAO, AJUDA, Contexto, PAINEL, Prosseguir, useGuia, type ContextoGuia } from "./base";
import { Calendario, Escola } from "./escola";
import { Disciplinas, Professores } from "./ensino";
import { ROTAS_AVANCADAS } from "./navegacao";
import { Geracao, Preferencias, Revisao } from "./revisao";
import { Salas, Turmas } from "./turmas";
import { Uso } from "./uso";

type Pedido = Parameters<ContextoGuia["confirmar"]>[0];

const ANTERIOR: Partial<Record<TelaGuiada, TelaGuiada>> = {
  calendario: "escola",
  turmas: "calendario",
  salas: "turmas",
  disciplinas: "turmas",
  professores: "disciplinas",
  aulas: "professores",
  preferencias: "aulas",
  revisao: "preferencias",
  geracao: "revisao",
  horarios: "uso",
  exportar: "horarios",
  ajustar: "uso",
  versoes: "uso",
  resultado: "revisao",
};

const ROTULOS: Record<Passo, string> = {
  escola: "Identificação",
  calendario: "Dias e horários",
  turmas: "Turmas",
  salas: "Salas",
  disciplinas: "Disciplinas",
  professores: "Professores",
  aulas: "Aulas de cada turma",
  preferencias: "Preferências",
  revisao: "Revisão",
  geracao: "Geração",
};

export function Guia() {
  const dados = useArmazenamentoProjeto((s) => s.projetoAtivo ?? s.rascunhoAtivo?.dados);
  return dados ? <ProjetoGuiado key={dados.projeto.id} dados={dados} /> : null;
}

function ProjetoGuiado({ dados }: { dados: ProjetoGrade }) {
  const router = useRouter();
  const rascunho = useArmazenamentoProjeto((s) => !!s.rascunhoAtivo);
  const navegacao = useArmazenamentoProjeto((s) => s.navegacao);
  const { origem, idTurma, ajuste, idProfessor } = navegacao;
  const [pedido, confirmar] = useState<Pedido | null>(null);
  const { executar, ocupado } = useAcao();
  const mapa = useMemo(() => mapaPreparacao(dados, origem !== "branco"), [dados, origem]);
  const requerProjeto = ["uso", "horarios", "exportar", "resultado", "ajustar", "geracao", "versoes"].includes(
    navegacao.tela,
  );
  const tela =
    (rascunho && requerProjeto) || (mapa.impedimentos[navegacao.tela as Passo] && navegacao.tela !== "geracao")
      ? "preparacao"
      : navegacao.tela;
  const turma = dados.entidades.turmas.find((t) => t.id === idTurma) ?? dados.entidades.turmas[0];
  const titulo = tela === "aulas" && turma ? `O que a turma ${turma.nome} tem na semana?` : TITULOS[tela];
  const refTitulo = useRef<HTMLHeadingElement>(null);
  const fase = mapa.fases.find((f) => f.passos.includes(tela as Passo));
  const gerando = useOtimizacao(
    (s) => otimizacaoEmAndamento(s.estado) && s.origem?.idProjeto === dados.projeto.id,
  );
  const conversao = useArmazenamentoProjeto((s) => s.convertendo);
  const ocupadoAgora = ocupado || conversao;
  const nomeTela = fase ? ROTULOS[tela as Passo] : titulo;
  const inicio = fase ? `${nomeTela} — Preparação` : nomeTela;
  const proteger = (acao: () => void) => {
    if (!document.querySelector("[data-edicao-pendente]")) return acao();
    confirmar({
      titulo: "Há alterações por concluir",
      explicacao:
        "Cancele para continuar editando e salvar os campos preenchidos. Se sair agora, esses campos serão descartados.",
      acao: "Descartar e sair",
      perigo: true,
      realizar: acao,
    });
  };
  const aoVoltar = useEffectEvent((posicao: Pick<NavegacaoLocal, "tela" | "idTurma" | "ajuste">) => {
    const restaurar = () => void useArmazenamentoProjeto.getState().navegar({ modo: "guiado", ...posicao });
    if (!document.querySelector("[data-edicao-pendente]")) return restaurar();
    window.history.pushState({ guia: { tela, idTurma, ajuste } }, "", `#${tela}`);
    proteger(() => {
      window.history.replaceState({ guia: posicao }, "", `#${posicao.tela}`);
      restaurar();
    });
  });

  useEffect(() => {
    refTitulo.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [inicio, tela, idTurma]);

  // A rota é estática. A posição da aba acompanha o histórico sem pôr nomes ou identificadores na URL.
  useEffect(() => {
    const estado = useArmazenamentoProjeto.getState();
    const posicao = {
      tela: estado.navegacao.tela,
      idTurma: estado.navegacao.idTurma,
      ajuste: estado.navegacao.ajuste,
    };
    window.history.replaceState({ guia: posicao }, "", `#${posicao.tela}`);
    const voltar = (e: PopStateEvent) => {
      const guia = e.state?.guia;
      if (guia && Object.hasOwn(TITULOS, guia.tela)) {
        aoVoltar({ tela: guia.tela, idTurma: guia.idTurma, ajuste: guia.ajuste });
      }
    };
    const aoFechar = (evento: BeforeUnloadEvent) => {
      if (document.querySelector("[data-edicao-pendente]")) evento.preventDefault();
    };
    window.addEventListener("popstate", voltar);
    window.addEventListener("beforeunload", aoFechar);
    return () => {
      window.removeEventListener("popstate", voltar);
      window.removeEventListener("beforeunload", aoFechar);
    };
  }, []);

  const irAposSalvar = (destino: TelaGuiada, opcoes: Partial<NavegacaoLocal> = {}) =>
    void executar(async () => {
      const estado = useArmazenamentoProjeto.getState();
      const atual = estado.projetoAtivo ?? estado.rascunhoAtivo?.dados;
      if (!atual) return;
      const resumo = mapaPreparacao(atual);
      const motivo = resumo.impedimentos[destino as Passo];
      if (motivo && destino !== "geracao") return avisar({ tipo: "atencao", texto: motivo });
      await estado.salvarAgora();
      if (
        estado.rascunhoAtivo &&
        !resumo.minimos.length &&
        (destino === "revisao" || destino === "preferencias")
      ) {
        await estado.converterRascunho();
      }
      const posicao = {
        tela: destino,
        idTurma:
          destino === "aulas"
            ? resumo.bloqueios.find((p) => p.idTurma)?.idTurma
            : destino === "horarios" || destino === "exportar"
              ? idTurma
              : undefined,
        idConsulta: destino === "exportar" || destino === "horarios" ? navegacao.idConsulta : undefined,
        idProfessor: undefined,
        ajuste: ["preparacao", "ajustar", "uso"].includes(destino) ? undefined : ajuste,
        ...opcoes,
      };
      window.history.pushState({ guia: posicao }, "", `#${destino}`);
      await estado.navegar({ modo: "guiado", ...posicao });
    });

  const ir: ContextoGuia["ir"] = (destino, opcoes) => proteger(() => irAposSalvar(destino, opcoes));
  const avancado = (area: TelaGuiada = tela) =>
    proteger(() => {
      if (rascunho && mapa.minimos.length) return irAposSalvar("avancado");
      void executar(async () => {
        const estado = useArmazenamentoProjeto.getState();
        await estado.salvarAgora();
        if (estado.rascunhoAtivo) await estado.converterRascunho();
        await estado.navegar({ modo: "avancado" });
        useInterfaceGrade.setState({ painelOtimizadorAberto: gerando });
        router.push(ROTAS_AVANCADAS[area]);
      });
    });
  const voltar = () => {
    if (tela === "horarios" && navegacao.idConsulta) return ir("versoes");
    if (tela === "resultado" && (navegacao.idProposta || navegacao.idEmUso)) return ir("uso");
    const indice = dados.entidades.turmas.findIndex((t) => t.id === idTurma);
    if (tela === "aulas" && indice > 0) return ir("aulas", { idTurma: dados.entidades.turmas[indice - 1]!.id });
    if (ajuste && fase && tela !== "geracao") return ir("ajustar");
    if (tela === "disciplinas" && mapa.comSalas) return ir("salas");
    ir(ANTERIOR[tela] ?? "preparacao");
  };

  return (
    <Contexto.Provider
      value={{
        dados,
        mapa,
        rascunho,
        tela,
        idTurma,
        idProfessor,
        ajuste,
        ocupado: ocupadoAgora,
        ir,
        irAposSalvar,
        proteger,
        avancado,
        confirmar,
      }}
    >
      <title>{`${inicio} — GeraTable`}</title>
      <div className="min-h-dvh bg-papel text-sm text-tinta [overflow-wrap:anywhere]">
        <Cabecalho />
        <main
          id="conteudo-principal"
          tabIndex={-1}
          className="mx-auto flex min-h-[calc(100dvh-8rem)] w-full max-w-3xl flex-col gap-4 px-3 pt-5 pb-5 outline-none sm:gap-5 sm:px-6 sm:pt-8 lg:min-h-[calc(100dvh-4.35rem)] [&_input]:min-w-0 [&_input:not([type=checkbox])]:min-h-11 [&_input:not([type=checkbox])]:max-w-full [&_:focus]:scroll-mt-5 [&_:focus]:scroll-mb-24"
        >
          {tela !== "preparacao" && tela !== "uso" && (
            <nav className="flex flex-wrap items-center justify-between gap-x-2" aria-label="Navegação do projeto">
              <Botao className="min-h-11 -ml-3" tamanho="sm" variante="discreto" onClick={voltar}>
                <ArrowLeft size={16} aria-hidden="true" />
                Voltar
              </Botao>
              {fase && (
                <Botao tamanho="sm" className={ACAO} onClick={() => ir(ajuste ? "ajustar" : "preparacao")}>
                  {ajuste ? "Ajustar dados" : "Preparação"}
                </Botao>
              )}
            </nav>
          )}
          {gerando && tela !== "geracao" && (
            <Botao className={ACAO} onClick={() => ir("geracao")}>
              Acompanhar geração
            </Botao>
          )}
          {fase && !ajuste && <Indicador numero={fase.numero} />}
          <div>
            {fase && (
              <p className="mb-1 font-semibold text-marca-texto">
                {ajuste ? "Ajustar dados" : `Fase ${fase.numero} de 6`} · {fase.titulo}
                {fase.passos.length > 1 && ` · ${fase.passos.indexOf(tela as Passo) + 1} de ${fase.passos.length}`}
              </p>
            )}
            <h1
              ref={refTitulo}
              tabIndex={-1}
              className="text-[1.45rem] leading-tight font-bold tracking-tight outline-none sm:text-[1.75rem]"
            >
              {titulo}
            </h1>
            <p className="sr-only" role="status" aria-live="polite">
              {inicio} · {titulo}
            </p>
          </div>
          <Tela key={`${tela}-${idTurma ?? ""}-${idProfessor ?? ""}`} />
        </main>
        {pedido && (
          <Dialogo
            titulo={pedido.titulo}
            confirmar={pedido.acao}
            perigo={pedido.perigo}
            largura="sm"
            aoFechar={() => confirmar(null)}
            aoConfirmar={() => {
              confirmar(null);
              pedido.realizar();
            }}
          >
            <p className="text-sm leading-relaxed">{pedido.explicacao}</p>
          </Dialogo>
        )}
      </div>
    </Contexto.Provider>
  );
}

function Cabecalho() {
  const { dados, rascunho, avancado, ocupado, proteger } = useGuia();
  const router = useRouter();
  const salvamento = useArmazenamentoProjeto((s) => s.salvamento);
  const falha = useArmazenamentoProjeto((s) => s.falhaAoSalvar);
  const podeDesfazer = usePodeDesfazer();
  const podeRefazer = usePodeRefazer();
  const sair = async () => {
    await useArmazenamentoProjeto.getState().salvarAgora();
    if (useArmazenamentoProjeto.getState().falhaAoSalvar) return;
    limparAviso();
    router.push("/");
  };
  return (
    <header className="border-b border-borda bg-painel">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 sm:px-6">
        <MarcaGeraTable compacta soMonogramaNoCelular href="" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{dados.projeto.nomeEscola || "Novo projeto"}</p>
          <p className="text-xs text-tinta-secundaria">Modo guiado</p>
        </div>
        <Botao className="min-h-11" tamanho="sm" onClick={() => proteger(() => void sair())} disabled={ocupado}>
          <FolderOpen size={16} aria-hidden="true" />
          Projetos
        </Botao>
        <div className="flex w-full flex-wrap items-center gap-1 border-t border-borda pt-2 max-[400px]:gap-0 sm:gap-2 lg:w-auto lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
          <span
            role="status"
            className={cn("mr-auto text-xs text-tinta-secundaria", !rascunho && "max-[400px]:max-w-[3.5rem]")}
          >
            {falha
              ? "Alterações não salvas"
              : salvamento === "salvando"
                ? "Salvando…"
                : rascunho
                  ? "Rascunho salvo aqui"
                  : "Salvo aqui"}
          </span>
          <IndicadorRede />
          {!rascunho && (
            <>
              <Botao
                aria-label="Desfazer"
                tamanho="icone"
                className="size-11"
                variante="discreto"
                disabled={!podeDesfazer}
                onClick={useArmazenamentoProjeto.getState().desfazer}
              >
                <Undo2 size={17} aria-hidden="true" />
              </Botao>
              <Botao
                aria-label="Refazer"
                tamanho="icone"
                className="size-11"
                variante="discreto"
                disabled={!podeRefazer}
                onClick={useArmazenamentoProjeto.getState().refazer}
              >
                <Redo2 size={17} aria-hidden="true" />
              </Botao>
            </>
          )}
          <Botao className={ACAO} tamanho="sm" disabled={ocupado} onClick={() => avancado()}>
            Modo avançado <ChevronRight size={15} aria-hidden="true" />
          </Botao>
        </div>
      </div>
    </header>
  );
}

const FASES_CURTAS = ["Escola", "Turmas", "Ensino", "Aulas", "Preferências", "Revisão"];

function Indicador({ numero }: { numero: number }) {
  const { mapa, ir } = useGuia();
  return (
    <ol
      aria-label="Fases da preparação"
      className="grid grid-cols-6 gap-1 sm:grid-cols-[repeat(4,1fr)_1.4fr_1fr] sm:gap-2"
    >
      {mapa.fases.map((fase) => {
        const atual = numero === fase.numero;
        return (
          <li key={fase.numero} aria-current={atual ? "step" : undefined}>
            <button
              type="button"
              disabled={!!fase.impedimento}
              onClick={() => ir(fase.destino)}
              aria-label={`${fase.numero}. ${fase.titulo}. ${fase.estado}. ${fase.impedimento ?? ""}`}
              className={cn(
                "flex min-h-11 w-full items-center justify-center gap-1 rounded-md border border-borda bg-painel font-semibold focus-visible:outline-2 focus-visible:outline-foco disabled:bg-secundaria disabled:text-tinta-auxiliar",
                atual
                  ? "border-marca bg-marca text-white"
                  : fase.estado === "Completa" && "border-marca/30 bg-marca-tinta text-marca-texto",
              )}
            >
              {fase.numero}
              <span className="hidden sm:inline sm:text-xs">{FASES_CURTAS[fase.numero - 1]}</span>
              {fase.estado === "Completa" && <Check aria-hidden="true" size={14} />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Tela() {
  const { tela, mapa, ir } = useGuia();
  switch (tela) {
    case "preparacao":
      return <Preparacao />;
    case "escola":
      return <Escola />;
    case "calendario":
      return <Calendario />;
    case "turmas":
      return <Turmas />;
    case "salas":
      return <Salas />;
    case "disciplinas":
      return <Disciplinas />;
    case "professores":
      return <Professores />;
    case "aulas":
      return <Aulas />;
    case "preferencias":
      return <Preferencias />;
    case "revisao":
      return <Revisao />;
    case "geracao":
      return <Geracao />;
    case "avancado":
      return (
        <>
          <p className={AJUDA}>
            O Modo avançado e a cópia portátil precisam de um projeto válido. Complete os dados a seguir no Modo
            guiado.
          </p>
          <ul className={PAINEL}>
            {mapa.minimos.map(({ passo, motivo }) => (
              <li key={motivo} className="flex flex-wrap items-center justify-between gap-2">
                {motivo}
                {!mapa.impedimentos[passo] && (
                  <Botao className={ACAO} tamanho="sm" onClick={() => ir(passo)}>
                    {ROTULOS[passo]}
                  </Botao>
                )}
              </li>
            ))}
          </ul>
          <Prosseguir destino="preparacao">Ver preparação</Prosseguir>
        </>
      );
    default:
      return <Uso />;
  }
}

function Preparacao() {
  const { mapa, ir } = useGuia();
  const { fases, proxima } = mapa;
  return (
    <>
      <p className={AJUDA}>Revise qualquer fase disponível. As pendências mudam junto com os dados da escola.</p>
      <ol
        className="divide-y divide-borda overflow-hidden rounded-lg border border-borda bg-painel"
        aria-label="Fases da preparação"
      >
        {fases.map(({ numero, titulo, estado, resumo, destino, impedimento }) => {
          const atual = numero === proxima.numero;
          return (
            <li key={numero} aria-current={atual ? "step" : undefined}>
              <button
                type="button"
                onClick={() => ir(destino)}
                disabled={!!impedimento}
                className={cn(
                  "flex w-full items-center gap-3 p-3 text-left hover:bg-papel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco sm:p-4",
                  atual && "bg-marca-tinta",
                )}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full bg-secundaria font-semibold",
                    atual && "bg-marca text-white",
                  )}
                >
                  {numero}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span className="font-semibold">{titulo}</span>
                    <span
                      className={cn(
                        "text-xs font-semibold text-tinta-secundaria",
                        estado === "Completa" && "text-marca-texto",
                        estado === "Precisa de atenção" && "text-atencao-texto",
                      )}
                    >
                      {estado}
                    </span>
                  </span>
                  <span className="mt-1 block text-[13px] text-tinta-secundaria">{resumo}</span>
                </span>
                {!impedimento && <ChevronRight size={17} aria-hidden="true" className="shrink-0" />}
              </button>
            </li>
          );
        })}
      </ol>
      <Prosseguir destino={proxima.destino}>Próximo passo · {ROTULOS[proxima.destino]}</Prosseguir>
    </>
  );
}
