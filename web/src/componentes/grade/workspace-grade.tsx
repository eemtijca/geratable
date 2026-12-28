"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  Activity,
  ArrowRightLeft,
  FileText,
  Inbox,
  LayoutGrid,
  Play,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Alocacao } from "../../contratos/resultado";
import { enriquecerDiferencaPerturbacao } from "../../dominio/cenarios";
import {
  calcularMapaViabilidadeDaAlocacao,
  calcularMapaViabilidadePendente,
  forcarAlocacaoBloco,
  moverBloco,
  recolocarBlocoDaBancada,
  retirarBlocoParaBancada,
  type ResultadoOperacaoGrade,
} from "../../dominio/grade";
import type { BlocoPendente } from "../../dominio/gradeBlocos";
import { detalharAlocacao } from "../../dominio/gradeAnalise";
import { nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade, type VisaoGrade } from "../../estado/interface-grade";
import { useOtimizacao } from "../../estado/otimizacao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Gaveta } from "../ui/gaveta";
import { GavetaInferior } from "../ui/gaveta-inferior";
import { Interruptor } from "../ui/interruptor";
import { Seletor } from "../ui/seletor";
import { PainelConflitoIis } from "../otimizador/painel-conflito-iis";
import { AgendaMobile } from "./agenda-mobile";
import { PainelAuditoria } from "./painel-auditoria";
import { PainelBancada } from "./painel-bancada";
import { PainelDiff } from "./painel-diff";
import { PainelInspecao } from "./painel-inspecao";
import { SeletorDestino } from "./seletor-destino";
import { VisaoGeral } from "./visao-geral";
import { VisaoProfessor } from "./visao-professor";
import { VisaoSala } from "./visao-sala";
import { VisaoTurma } from "./visao-turma";
import {
  chavePosicao,
  posicaoCurta,
  type ArrastoGrade,
  type PropsVisaoBase,
} from "./grade-utils";

const VISÕES: { valor: VisaoGrade; rotulo: string }[] = [
  { valor: "turma", rotulo: "Turma" },
  { valor: "professor", rotulo: "Professor" },
  { valor: "sala", rotulo: "Sala" },
  { valor: "geral", rotulo: "Visão geral" },
];

function assinarTelaPequena(callback: () => void): () => void {
  const midia = window.matchMedia("(max-width: 767px)");
  midia.addEventListener("change", callback);
  return () => midia.removeEventListener("change", callback);
}

function useTelaPequena(): boolean {
  return useSyncExternalStore(
    assinarTelaPequena,
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
}

function calcularTravadas(cenario: ProjetoGrade["cenarios"][number] | undefined, alocacoes: Alocacao[]): Set<string> {
  const set = new Set<string>();
  if (!cenario?.resultado) return set;
  for (const aloc of alocacoes) {
    const travada = cenario.travas.some(
      (t) =>
        t.idEvento === aloc.idEvento &&
        t.dia === aloc.dia &&
        t.idTurno === aloc.idTurno &&
        t.indiceTempo === aloc.indiceTempo &&
        (t.idSala === undefined || t.idSala === aloc.idSala),
    );
    if (travada) set.add(aloc.id);
  }
  return set;
}

export function WorkspaceGrade() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idCenario = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const definirCenarioAtivo = useArmazenamentoProjeto((s) => s.definirCenarioAtivo);
  const substituirProjeto = useArmazenamentoProjeto((s) => s.substituirProjeto);
  const visao = useInterfaceGrade((s) => s.visao);
  const idTurma = useInterfaceGrade((s) => s.idTurmaSelecionada);
  const idProfessor = useInterfaceGrade((s) => s.idProfessorSelecionado);
  const idSala = useInterfaceGrade((s) => s.idSalaSelecionada);
  const destaqueSlot = useInterfaceGrade((s) => s.destaqueSlot);
  const destacarAlteracoes = useInterfaceGrade((s) => s.destacarAlteracoes);
  const notificacao = useInterfaceGrade((s) => s.notificacao);
  const reotimizacaoPendente = useInterfaceGrade((s) => s.reotimizacaoPendente);
  const bancadaAberta = useInterfaceGrade((s) => s.bancadaAberta);
  const auditoriaAberta = useInterfaceGrade((s) => s.painelAuditoriaAberto);
  const notificar = useInterfaceGrade((s) => s.notificar);
  const estadoOtimizacao = useOtimizacao((s) => s.estado);
  const telaPequena = useTelaPequena();
  const [arrasto, setArrasto] = useState<ArrastoGrade | null>(null);
  const [idAberto, setIdAberto] = useState<string | null>(null);
  const [turnoGeral, setTurnoGeral] = useState<string>("");
  const [confirmacaoForca, setConfirmacaoForca] = useState<{
    idAlocacao: string;
    destino: { dia: number; idTurno: string; indiceTempo: number; idSala?: string };
    motivo: string;
  } | null>(null);
  const [pendenteSelecionado, setPendenteSelecionado] = useState<{
    pendente: BlocoPendente;
    mapa: ResultadoSlotViabilidade[];
  } | null>(null);
  const [painelDiffAberto, setPainelDiffAberto] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const cenario = projeto?.cenarios.find((c) => c.id === idCenario) ?? projeto?.cenarios[0];
  const resultado = cenario?.resultado;
  const alocacoes = useMemo(() => resultado?.alocacoes ?? [], [resultado?.alocacoes]);
  const detalhes = useMemo(() => {
    const mapa = new Map<string, ReturnType<typeof detalharAlocacao>>();
    if (!projeto) return mapa;
    for (const aloc of alocacoes) mapa.set(aloc.id, detalharAlocacao(projeto, aloc));
    return mapa;
  }, [projeto, alocacoes]);
  const travadas = useMemo(() => calcularTravadas(cenario, alocacoes), [cenario, alocacoes]);
  const diferenca = useMemo(
    () => (projeto && idCenario ? enriquecerDiferencaPerturbacao(projeto, idCenario) : { diferenca: null, alteracoes: [] }),
    [projeto, idCenario],
  );
  const movidaDePorAlocacao = useMemo(() => {
    const mapa = new Map<string, string>();
    if (!diferenca.diferenca) return mapa;
    for (const aloc of alocacoes) {
      const alt = diferenca.alteracoes.find(
        (item) =>
          item.idEvento === aloc.idEvento &&
          item.destino.dia === aloc.dia &&
          item.destino.idTurno === aloc.idTurno &&
          item.destino.indiceTempo === aloc.indiceTempo,
      );
      if (alt) mapa.set(aloc.id, posicaoCurta(alt.origem.dia, alt.origem.indiceTempo));
    }
    return mapa;
  }, [diferenca, alocacoes]);
  useEffect(() => {
    if (!projeto) return;
    if (!idTurma || !projeto.entidades.turmas.some((t) => t.id === idTurma)) {
      useInterfaceGrade.getState().selecionarTurma(projeto.entidades.turmas[0]?.id ?? null);
    }
    if (!idProfessor || !projeto.entidades.professores.some((p) => p.id === idProfessor)) {
      useInterfaceGrade.getState().selecionarProfessor(projeto.entidades.professores[0]?.id ?? null);
    }
    if (!idSala || !projeto.entidades.salas.some((s) => s.id === idSala)) {
      useInterfaceGrade.getState().selecionarSala(projeto.entidades.salas[0]?.id ?? null);
    }
  }, [projeto, idTurma, idProfessor, idSala]);

  useEffect(() => {
    if (!projeto) return;
    const dia = useInterfaceGrade.getState().diaAgenda;
    if (dia === null || !projeto.calendario.diasLetivos.includes(dia)) {
      useInterfaceGrade.getState().definirDiaAgenda(projeto.calendario.diasLetivos[0] ?? 1);
    }
  }, [projeto]);

  useEffect(() => {
    if (
      reotimizacaoPendente &&
      reotimizacaoPendente.idProjeto === projeto?.projeto.id &&
      reotimizacaoPendente.idCenario === idCenario &&
      resultado &&
      resultado.status !== "inviavel"
    ) {
      useInterfaceGrade.getState().definirReotimizacaoPendente(null);
    }
  }, [reotimizacaoPendente, projeto?.projeto.id, idCenario, resultado]);

  if (!projeto || !idCenario || !cenario) {
    return null;
  }

  const aplicarResultado = (result: ResultadoOperacaoGrade, fechar?: boolean): boolean => {
    if (!result.ok) {
      notificar({ tipo: "erro", texto: result.motivo });
      return false;
    }
    substituirProjeto(result.projeto);
    notificar({ tipo: "sucesso", texto: result.descricao });
    if (fechar) setIdAberto(null);
    return true;
  };

  const aplicarDestino = (
    idAlocacao: string,
    destino: { dia: number; idTurno: string; indiceTempo: number; idSala?: string },
  ) => {
    const resultadoMov = moverBloco(projeto, idCenario, idAlocacao, destino);
    if (aplicarResultado(resultadoMov, true)) setConfirmacaoForca(null);
  };

  const abrirPendente = (pendente: BlocoPendente) => {
    const idSalaAlvo = visao === "sala" ? idSala ?? undefined : undefined;
    const calculado = calcularMapaViabilidadePendente(projeto, idCenario, pendente.idEvento, pendente.tamanho, idSalaAlvo);
    if (!calculado.ok) {
      notificar({ tipo: "erro", texto: calculado.motivo });
      return;
    }
    setPendenteSelecionado({ pendente, mapa: calculado.mapa });
  };

  const aoIniciarArraste = (evento: DragStartEvent) => {
    const dados = evento.active.data.current as
      | { tipo: "alocacao"; idAlocacao: string }
      | { tipo: "pendente"; pendente: BlocoPendente }
      | undefined;
    if (!dados) return;
    const idSalaAlvo = visao === "sala" ? idSala ?? undefined : undefined;
    if (dados.tipo === "alocacao") {
      const calculado = calcularMapaViabilidadeDaAlocacao(projeto, idCenario, dados.idAlocacao, idSalaAlvo);
      if (!calculado.ok) {
        notificar({ tipo: "erro", texto: calculado.motivo });
        return;
      }
      setArrasto({
        tipo: "alocacao",
        idAlocacao: dados.idAlocacao,
        ...(idSalaAlvo ? { idSalaAlvo } : {}),
        mapa: new Map(calculado.mapa.map((item) => [item.chave, item])),
        rotuloOrigem: detalhes.get(dados.idAlocacao)?.nomeDisciplina ?? "Aula",
      });
      return;
    }
    const calculado = calcularMapaViabilidadePendente(
      projeto,
      idCenario,
      dados.pendente.idEvento,
      dados.pendente.tamanho,
      idSalaAlvo,
    );
    if (!calculado.ok) {
      notificar({ tipo: "erro", texto: calculado.motivo });
      return;
    }
    setArrasto({
      tipo: "pendente",
      idEvento: dados.pendente.idEvento,
      tamanho: dados.pendente.tamanho,
      ...(idSalaAlvo ? { idSalaAlvo } : {}),
      mapa: new Map(calculado.mapa.map((item) => [item.chave, item])),
      rotuloOrigem: "Bloco da bancada",
    });
  };

  const aoTerminarArraste = (evento: DragEndEvent) => {
    const arrastoAtual = arrasto;
    setArrasto(null);
    if (!arrastoAtual || !evento.over) return;
    const overId = String(evento.over.id);
    if (overId === "bancada") {
      if (arrastoAtual.tipo === "alocacao" && arrastoAtual.idAlocacao) {
        const res = retirarBlocoParaBancada(projeto, idCenario, arrastoAtual.idAlocacao);
        aplicarResultado(res, true);
      }
      return;
    }
    const dadosOver = evento.over.data.current as
      | { tipo: "slot"; slot: { dia: number; idTurno: string; indiceTempo: number } }
      | undefined;
    if (!dadosOver || dadosOver.tipo !== "slot") return;
    const slot = dadosOver.slot;
    const destino = {
      ...slot,
      ...(arrastoAtual.idSalaAlvo ? { idSala: arrastoAtual.idSalaAlvo } : {}),
    };
    if (arrastoAtual.tipo === "pendente" && arrastoAtual.idEvento) {
      const res = recolocarBlocoDaBancada(
        projeto,
        idCenario,
        arrastoAtual.idEvento,
        arrastoAtual.tamanho ?? 1,
        destino,
      );
      aplicarResultado(res);
      return;
    }
    if (arrastoAtual.tipo === "alocacao" && arrastoAtual.idAlocacao) {
      const avaliacao = arrastoAtual.mapa.get(chavePosicao(slot));
      if (!avaliacao) return;
      if (avaliacao.estado === "bloqueado") {
        setConfirmacaoForca({
          idAlocacao: arrastoAtual.idAlocacao,
          destino,
          motivo: avaliacao.motivo ?? "Movimento bloqueado pelas restrições.",
        });
        return;
      }
      aplicarDestino(arrastoAtual.idAlocacao, destino);
    }
  };

  const temDiff = Boolean(diferenca.diferenca);
  const turmaSelecionada = idTurma ?? projeto.entidades.turmas[0]?.id ?? null;
  const professorSelecionado = idProfessor ?? projeto.entidades.professores[0]?.id ?? null;
  const salaSelecionada = idSala ?? projeto.entidades.salas[0]?.id ?? null;
  const turnoComTurmas =
    projeto.calendario.turnos.find((t) => projeto.entidades.turmas.some((turma) => turma.idTurno === t.id)) ??
    projeto.calendario.turnos[0];
  const turnoGeralSelecionado =
    turnoGeral && projeto.calendario.turnos.some((t) => t.id === turnoGeral)
      ? turnoGeral
      : turnoComTurmas?.id ?? null;
  const idAbertoValido = idAberto && alocacoes.some((a) => a.id === idAberto) ? idAberto : null;
  const pendenteAtivo =
    reotimizacaoPendente &&
    reotimizacaoPendente.idProjeto === projeto.projeto.id &&
    reotimizacaoPendente.idCenario === idCenario
      ? reotimizacaoPendente
      : null;

  const propsVisao: PropsVisaoBase = {
    projeto,
    idCenario,
    alocacoes,
    detalhes,
    travadas,
    movidaDePorAlocacao,
    destacarAlteracoes,
    destaqueSlot,
    arrasto,
    aoAbrirAlocacao: (id) => setIdAberto(id),
  };

  const renderizarVisaoDesktop = () => {
    switch (visao) {
      case "turma":
        return <VisaoTurma key={`turma:${turmaSelecionada}`} {...propsVisao} idTurma={turmaSelecionada} />;
      case "professor":
        return <VisaoProfessor key={`professor:${professorSelecionado}`} {...propsVisao} idProfessor={professorSelecionado} />;
      case "sala":
        return <VisaoSala key={`sala:${salaSelecionada}`} {...propsVisao} idSala={salaSelecionada} />;
      case "geral":
        return <VisaoGeral key={`geral:${turnoGeralSelecionado}`} {...propsVisao} idTurno={turnoGeralSelecionado} />;
    }
  };

  const detalheAberto = idAbertoValido ? detalhes.get(idAbertoValido) : undefined;
  const painelInspecao = idAbertoValido ? (
    <PainelInspecao
      projeto={projeto}
      idCenario={idCenario}
      idAlocacao={idAbertoValido}
      {...(visao === "sala" && salaSelecionada ? { idSalaAlvo: salaSelecionada } : {})}
      aoFechar={() => setIdAberto(null)}
    />
  ) : null;

  const entidadeSeletor =
    visao === "turma" ? (
      <Seletor
        id="seletor-entidade-grade"
        valor={turmaSelecionada ?? ""}
        aoMudarValor={(valor) => useInterfaceGrade.getState().selecionarTurma(valor)}
        opcoes={projeto.entidades.turmas.map((t) => ({ valor: t.id, rotulo: t.nome }))}
        className="h-9 w-full min-w-[9rem] sm:w-48"
        aria-label="Turma exibida"
      />
    ) : visao === "professor" ? (
      <Seletor
        id="seletor-entidade-grade"
        valor={professorSelecionado ?? ""}
        aoMudarValor={(valor) => useInterfaceGrade.getState().selecionarProfessor(valor)}
        opcoes={projeto.entidades.professores.map((p) => ({ valor: p.id, rotulo: p.nome }))}
        className="h-9 w-full min-w-[9rem] sm:w-52"
        aria-label="Professor exibido"
      />
    ) : visao === "sala" ? (
      <Seletor
        id="seletor-entidade-grade"
        valor={salaSelecionada ?? ""}
        aoMudarValor={(valor) => useInterfaceGrade.getState().selecionarSala(valor)}
        opcoes={projeto.entidades.salas.map((s) => ({ valor: s.id, rotulo: s.nome }))}
        className="h-9 w-full min-w-[9rem] sm:w-48"
        aria-label="Sala exibida"
      />
    ) : (
      <Seletor
        id="seletor-entidade-grade"
        valor={turnoGeralSelecionado ?? ""}
        aoMudarValor={setTurnoGeral}
        opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
        className="h-9 w-full min-w-[9rem] sm:w-44"
        aria-label="Turno exibido na visão geral"
      />
    );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={aoIniciarArraste}
      onDragEnd={aoTerminarArraste}
      onDragCancel={() => setArrasto(null)}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-col gap-2 px-2 py-2 sm:px-3 xl:h-[calc(100dvh-7.75rem)]">
        <h1 className="sr-only">Grade interativa</h1>
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-borda bg-painel px-2.5 py-2">
          <div className="w-full min-w-[10rem] sm:w-52">
            <Seletor
              id="seletor-cenario-grade"
              valor={idCenario}
              aoMudarValor={(valor) => {
                definirCenarioAtivo(valor);
                setArrasto(null);
                setIdAberto(null);
                useInterfaceGrade.getState().definirDestaqueSlot(null);
              }}
              opcoes={projeto.cenarios.map((c) => ({
                valor: c.id,
                rotulo: `${c.nome}${c.resultado?.status === "inviavel" ? " (inviável)" : c.resultado ? "" : " (sem grade)"}`,
              }))}
              className="h-9"
              aria-label="Cenário ativo"
            />
          </div>
          <div role="group" aria-label="Visão da grade" className="flex flex-wrap gap-1">
            {VISÕES.map((item) => (
              <button
                key={item.valor}
                type="button"
                aria-pressed={visao === item.valor}
                onClick={() => useInterfaceGrade.getState().definirVisao(item.valor)}
                className={
                  visao === item.valor
                    ? "inline-flex h-9 items-center gap-1.5 rounded-md border border-marca bg-marca-tinta px-2.5 text-xs font-semibold text-marca-texto"
                    : "inline-flex h-9 items-center gap-1.5 rounded-md border border-borda-controle bg-painel px-2.5 text-xs font-medium text-tinta-secundaria hover:bg-secundaria"
                }
              >
                {item.valor === "geral" ? <LayoutGrid aria-hidden="true" size={13} /> : null}
                {item.valor === "professor" ? <Users aria-hidden="true" size={13} /> : null}
                {item.rotulo}
              </button>
            ))}
          </div>
          <div className="min-w-[9rem] flex-1 sm:max-w-[14rem]">{entidadeSeletor}</div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Botao
              variante="primario"
              tamanho="sm"
              onClick={() => void useOtimizacao.getState().iniciar()}
              disabled={["criando", "enfileirada", "executando", "cancelando"].includes(estadoOtimizacao)}
            >
              <Play aria-hidden="true" size={14} />
              Otimizar
            </Botao>
            <Botao
              variante="secundario"
              tamanho="sm"
              onClick={() => useInterfaceGrade.getState().abrirPainelOtimizador(true)}
            >
              <Activity aria-hidden="true" size={14} />
              Otimizador
            </Botao>
            <Link
              href="/projeto/exportar"
              prefetch={false}
              aria-label="Exportar PDF, Excel ou backup .grade.json"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-borda-controle bg-painel px-2.5 text-xs font-medium text-tinta hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
            >
              <FileText aria-hidden="true" size={14} />
              Exportar
            </Link>
            {temDiff ? (
              <label className="hidden items-center gap-1.5 text-xs font-medium text-tinta sm:inline-flex">
                <Interruptor
                  marcado={destacarAlteracoes}
                  aoMudarMarcado={() => useInterfaceGrade.getState().alternarDestacarAlteracoes()}
                  ariaLabel="Destacar alterações de perturbação"
                />
                Destacar alterações
              </label>
            ) : null}
            <Botao
              variante="secundario"
              tamanho="sm"
              className="lg:hidden"
              onClick={() => useInterfaceGrade.getState().abrirBancada(true)}
            >
              <Inbox aria-hidden="true" size={14} />
              Bancada
            </Botao>
            {temDiff ? (
              <Botao
                variante="secundario"
                tamanho="sm"
                className="lg:hidden"
                onClick={() => setPainelDiffAberto(true)}
              >
                <ArrowRightLeft aria-hidden="true" size={14} />
                Alterações
              </Botao>
            ) : null}
            <Botao
              variante="secundario"
              tamanho="sm"
              className="lg:hidden"
              onClick={() => useInterfaceGrade.getState().abrirPainelAuditoria(true)}
            >
              <ShieldCheck aria-hidden="true" size={14} />
              Auditoria
            </Botao>
          </div>
        </div>

        {notificacao ? (
          <div
            role={notificacao.tipo === "erro" ? "alert" : "status"}
            className={
              notificacao.tipo === "erro"
                ? "flex items-start justify-between gap-2 rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto"
                : notificacao.tipo === "sucesso"
                  ? "flex items-start justify-between gap-2 rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-xs text-valido-texto"
                  : "flex items-start justify-between gap-2 rounded-md border border-info-texto/40 bg-info-fundo px-3 py-2 text-xs text-info-texto"
            }
          >
            <span>{notificacao.texto}</span>
            <button
              type="button"
              aria-label="Fechar aviso"
              onClick={() => notificar(null)}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm hover:bg-painel/50 focus-visible:outline-2 focus-visible:outline-foco"
            >
              <X aria-hidden="true" size={13} />
            </button>
          </div>
        ) : null}

        {pendenteAtivo ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-marca bg-marca-tinta px-3 py-2 text-xs text-marca-texto">
            <span>
              <strong className="font-semibold">Correção aplicada:</strong> {pendenteAtivo.descricao}
            </span>
            <Botao
              variante="primario"
              tamanho="sm"
              onClick={() => void useOtimizacao.getState().iniciar()}
              disabled={["criando", "enfileirada", "executando", "cancelando"].includes(estadoOtimizacao)}
            >
              <Play aria-hidden="true" size={14} />
              Otimizar novamente
            </Botao>
          </div>
        ) : null}

        {!resultado ? (
          <section className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-md border border-borda bg-painel px-4 py-8 text-center">
            <h2 className="text-base font-semibold text-tinta">Cenário sem grade otimizada</h2>
            <p className="text-sm text-tinta-secundaria">
              Revise as regras e as travas e inicie uma otimização. O resultado será aplicado automaticamente a este cenário local.
            </p>
            <Botao
              variante="primario"
              onClick={() => void useOtimizacao.getState().iniciar()}
              disabled={["criando", "enfileirada", "executando", "cancelando"].includes(estadoOtimizacao)}
            >
              <Play aria-hidden="true" size={15} />
              Otimizar agora
            </Botao>
          </section>
        ) : resultado.status === "inviavel" ? (
          <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto">
            <PainelConflitoIis projeto={projeto} idCenario={idCenario} />
          </div>
        ) : alocacoes.length === 0 ? (
          <section className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-md border border-borda bg-painel px-4 py-8 text-center">
            <h2 className="text-base font-semibold text-tinta">Grade sem aulas alocadas</h2>
            <p className="text-sm text-tinta-secundaria">
              O resultado não contém alocações. Ajuste as regras ou os dados e execute uma nova otimização.
            </p>
            <Botao variante="primario" onClick={() => void useOtimizacao.getState().iniciar()}>
              <Play aria-hidden="true" size={15} />
              Otimizar novamente
            </Botao>
          </section>
        ) : (
          <div className="flex min-h-0 flex-1 gap-2">
            <section
              aria-label="Workspace da grade"
              className="flex min-h-[30rem] min-w-0 flex-1 flex-col rounded-md border border-borda bg-painel p-2 xl:min-h-0"
            >
              <div className="hidden min-h-0 min-w-0 flex-1 md:flex">{renderizarVisaoDesktop()}</div>
              <div className={visao === "geral" ? "h-[68dvh] min-h-[22rem] md:hidden" : "min-h-0 flex-1 md:hidden"}>
                {visao === "geral" ? (
                  <VisaoGeral
                    key={`geral-mobile:${turnoGeralSelecionado}`}
                    {...propsVisao}
                    idTurno={turnoGeralSelecionado}
                  />
                ) : (
                  <AgendaMobile
                    key={`agenda:${visao}:${turmaSelecionada}:${professorSelecionado}:${salaSelecionada}`}
                    {...propsVisao}
                    visao={visao}
                    idTurma={turmaSelecionada}
                    idProfessor={professorSelecionado}
                    idSala={salaSelecionada}
                  />
                )}
              </div>
            </section>
            <aside
              className="rolagem-fina hidden min-h-0 w-[300px] shrink-0 flex-col gap-2 overflow-y-auto pr-0.5 lg:flex"
              aria-label="Painéis laterais da grade"
            >
              <PainelBancada projeto={projeto} idCenario={idCenario} aoSelecionarPendente={abrirPendente} />
              {temDiff ? <PainelDiff projeto={projeto} idCenario={idCenario} /> : null}
              <PainelAuditoria projeto={projeto} idCenario={idCenario} />
            </aside>
          </div>
        )}

        {idAbertoValido && !telaPequena ? (
          <Gaveta
            aberto
            aoMudarAberto={(aberto) => {
              if (!aberto) setIdAberto(null);
            }}
            titulo={detalheAberto?.nomeDisciplina ?? "Inspeção da aula"}
            descricao={
              detalheAberto
                ? `${nomeDiaSemanaCompleto(detalheAberto.dia)} · ${detalheAberto.nomeSala}`
                : "Detalhes e ações da alocação"
            }
          >
            {painelInspecao}
          </Gaveta>
        ) : null}
        {idAbertoValido && telaPequena ? (
          <GavetaInferior
            aberto
            aoMudarAberto={(aberto) => {
              if (!aberto) setIdAberto(null);
            }}
            titulo={detalheAberto?.nomeDisciplina ?? "Ações da aula"}
            descricao={
              detalheAberto
                ? `${nomeDiaSemanaCompleto(detalheAberto.dia)} · ${detalheAberto.indiceTempo + 1}º tempo · ${detalheAberto.nomeSala}`
                : "Toque para mover, travar ou ir para outra visão"
            }
          >
            {painelInspecao}
          </GavetaInferior>
        ) : null}

        {bancadaAberta ? (
          <GavetaInferior
            aberto
            aoMudarAberto={(aberto) => useInterfaceGrade.getState().abrirBancada(aberto)}
            titulo="Bancada de não alocadas"
            descricao="Blocos sem alocação no cenário ativo"
          >
            <PainelBancada
              projeto={projeto}
              idCenario={idCenario}
              permiteArraste={false}
              aoSelecionarPendente={(pendente) => {
                useInterfaceGrade.getState().abrirBancada(false);
                abrirPendente(pendente);
              }}
            />
          </GavetaInferior>
        ) : null}
        {auditoriaAberta ? (
          <GavetaInferior
            aberto
            aoMudarAberto={(aberto) => useInterfaceGrade.getState().abrirPainelAuditoria(aberto)}
            titulo="Painel de auditoria"
            descricao="Resultado do auditor independente local"
          >
            <PainelAuditoria projeto={projeto} idCenario={idCenario} />
          </GavetaInferior>
        ) : null}
        {painelDiffAberto ? (
          <GavetaInferior
            aberto
            aoMudarAberto={setPainelDiffAberto}
            titulo="Alterações de perturbação"
            descricao="Resumo, filtro e saltos para cada mudança"
          >
            <PainelDiff projeto={projeto} idCenario={idCenario} />
          </GavetaInferior>
        ) : null}

        <Dialogo
          aberto={confirmacaoForca !== null}
          aoMudarAberto={(aberto) => {
            if (!aberto) setConfirmacaoForca(null);
          }}
          titulo="Forçar alocação"
          descricao="O destino está bloqueado. Ao forçar, ocupantes conflitantes são enviados para a bancada de não alocadas e a violação fica destacada na auditoria."
          largura="sm"
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setConfirmacaoForca(null)}>
                Cancelar
              </Botao>
              <Botao
                variante="perigo"
                onClick={() => {
                  if (!confirmacaoForca) return;
                  const res = forcarAlocacaoBloco(
                    projeto,
                    idCenario,
                    confirmacaoForca.idAlocacao,
                    confirmacaoForca.destino,
                  );
                  if (aplicarResultado(res, true)) setConfirmacaoForca(null);
                }}
              >
                Forçar alocação
              </Botao>
            </>
          }
        >
          {confirmacaoForca ? (
            <p className="text-sm text-tinta">
              <strong className="font-semibold">Motivo:</strong> {confirmacaoForca.motivo}
            </p>
          ) : null}
        </Dialogo>

        <Dialogo
          aberto={pendenteSelecionado !== null}
          aoMudarAberto={(aberto) => {
            if (!aberto) setPendenteSelecionado(null);
          }}
          titulo="Alocar bloco da bancada"
          descricao="Escolha um destino disponível. O bloco inteiro será recolocado e a auditoria será atualizada."
          largura="lg"
        >
          {pendenteSelecionado ? (
            <SeletorDestino
              projeto={projeto}
              mapa={pendenteSelecionado.mapa}
              {...(visao === "sala" && salaSelecionada ? { idSalaAlvo: salaSelecionada } : {})}
              textoAcao="Alocar aqui"
              aoEscolher={(destino) => {
                const res = recolocarBlocoDaBancada(
                  projeto,
                  idCenario,
                  pendenteSelecionado.pendente.idEvento,
                  pendenteSelecionado.pendente.tamanho,
                  destino,
                );
                if (aplicarResultado(res)) setPendenteSelecionado(null);
              }}
            />
          ) : null}
        </Dialogo>
      </div>
      <DragOverlay dropAnimation={null}>
        {arrasto ? (
          <div className="rounded-md border border-marca bg-painel px-2.5 py-1.5 text-xs font-semibold text-tinta shadow-overlay">
            {arrasto.rotuloOrigem}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
