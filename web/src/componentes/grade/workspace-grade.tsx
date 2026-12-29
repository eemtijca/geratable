"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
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
  Play,
  ShieldCheck,
} from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Alocacao } from "../../contratos/resultado";
import { enriquecerDiferencaPerturbacao } from "../../dominio/cenarios";
import {
  calcularMapaViabilidadeDaAlocacao,
  calcularMapaViabilidadePendente,
  forcarAlocacaoBloco,
  listarPendentesDoCenario,
  moverBloco,
  recolocarBlocoDaBancada,
  retirarBlocoParaBancada,
  type ResultadoOperacaoGrade,
} from "../../dominio/grade";
import type { BlocoPendente } from "../../dominio/gradeBlocos";
import { detalharAlocacao } from "../../dominio/gradeAnalise";
import { resumirSituacaoGrade } from "../../dominio/situacao";
import type { SlotGrade } from "../../dominio/tipos";
import { contar, formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade, type EscalaCelular, type VisaoGrade } from "../../estado/interface-grade";
import { useOtimizacao } from "../../estado/otimizacao";
import { aplicarNaGrade } from "../edicao";
import { Aviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Gaveta } from "../ui/gaveta";
import { GavetaInferior } from "../ui/gaveta-inferior";
import { Interruptor } from "../ui/interruptor";
import { useMidia, useTelaPequena } from "../ui/midia";
import { cn } from "../ui/utilitarios";
import { Seletor } from "../ui/seletor";
import { PainelConflitoIis } from "../otimizador/painel-conflito-iis";
import { AgendaDia } from "./agenda-dia";
import { anunciosDoArraste, INSTRUCOES_DO_ARRASTE } from "./anuncios-arraste";
import { EncaixeNaVaga } from "./encaixe-na-vaga";
import { PainelAuditoria } from "./painel-auditoria";
import { descreverPendente, PainelBancada } from "./painel-bancada";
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

const ESCALAS: { valor: EscalaCelular; rotulo: string }[] = [
  { valor: "dia", rotulo: "Dia" },
  { valor: "semana", rotulo: "Semana" },
];

const EM_ANDAMENTO = ["criando", "enfileirada", "executando", "cancelando"];

/** Soltar a menos disto do ponto inicial é um toque demorado, não um movimento. */
const DESLOCAMENTO_DE_TOQUE_PX = 8;

const CLASSE_SELETOR = "h-10 rounded-full border-borda px-4 font-semibold";

/** Alternativas de uma mesma escolha, numa cápsula só. */
function Segmentado<T extends string>({
  rotulo,
  opcoes,
  valor,
  aoMudar,
  className,
}: {
  rotulo: string;
  opcoes: readonly { valor: T; rotulo: string }[];
  valor: T;
  aoMudar: (valor: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={rotulo} className={cn("flex gap-0.5 rounded-full bg-secundaria p-0.5", className)}>
      {opcoes.map((opcao) => (
        <button
          key={opcao.valor}
          type="button"
          aria-pressed={valor === opcao.valor}
          onClick={() => aoMudar(opcao.valor)}
          className={cn(
            "inline-flex h-9 flex-auto items-center justify-center whitespace-nowrap rounded-full border px-2.5 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco sm:px-3.5 toque:h-10",
            valor === opcao.valor
              ? "border-borda bg-painel text-tinta"
              : "border-transparent text-tinta-secundaria hover:text-tinta",
          )}
        >
          {opcao.rotulo}
        </button>
      ))}
    </div>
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

function rotuloDaVaga(projeto: ProjetoGrade, slot: SlotGrade): string {
  const tempo = projeto.calendario.turnos
    .find((turno) => turno.id === slot.idTurno)
    ?.tempos.find((item) => item.indice === slot.indiceTempo);
  return [nomeDiaSemanaCompleto(slot.dia), tempo ? formatarMinutos(tempo.inicioMinutos) : null]
    .filter(Boolean)
    .join(", ");
}

export function WorkspaceGrade() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idCenario = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const definirCenarioAtivo = useArmazenamentoProjeto((s) => s.definirCenarioAtivo);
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
  const paineisAoLado = useMidia("(width >= 80rem)");
  const escalaCelular = useInterfaceGrade((s) => s.escalaCelular);
  const [vaga, setVaga] = useState<SlotGrade | null>(null);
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

  // No toque, arrastar o dedo rola a grade; segurar por um instante é o que levanta a aula. Um sensor
  // de ponteiro único não serve: o navegador cancela o ponteiro assim que a rolagem começa.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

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
  const situacao = useMemo(
    () => (projeto ? resumirSituacaoGrade(projeto, idCenario) : null),
    [projeto, idCenario],
  );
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

  // Um salto troca de dia, de visão ou de turma: sem rolar até a aula, o destaque fica fora da tela
  // do celular. A espera deixa a gaveta fechar e devolver a rolagem à página.
  const destaqueVisto = useRef(destaqueSlot);
  useEffect(() => {
    if (destaqueVisto.current === destaqueSlot) return;
    destaqueVisto.current = destaqueSlot;
    if (!destaqueSlot) return;
    const temporizador = window.setTimeout(() => {
      const visivel = [...document.querySelectorAll<HTMLElement>("[data-aula-destacada]")].find(
        (elemento) => elemento.offsetParent !== null,
      );
      visivel?.scrollIntoView({ block: "center", inline: "center" });
    }, 80);
    return () => window.clearTimeout(temporizador);
  }, [destaqueSlot]);

  // O aviso pertence à visita: ao voltar de outra tela, uma mensagem antiga não reaparece.
  useEffect(() => () => useInterfaceGrade.getState().notificar(null), []);

  if (!projeto || !idCenario || !cenario) {
    return null;
  }

  const aplicarResultado = (result: ResultadoOperacaoGrade, fechar?: boolean): boolean => {
    const aceito = aplicarNaGrade(result) === null;
    if (aceito && fechar) setIdAberto(null);
    return aceito;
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
    notificar(null);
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
        cores: {
          fundo: detalhes.get(dados.idAlocacao)?.corDisciplina ?? "#FFFFFF",
          texto: detalhes.get(dados.idAlocacao)?.corTextoDisciplina ?? "#18201B",
        },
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
    const { nome, cores } = descreverPendente(projeto, dados.pendente.idEvento);
    setArrasto({
      tipo: "pendente",
      idEvento: dados.pendente.idEvento,
      tamanho: dados.pendente.tamanho,
      ...(idSalaAlvo ? { idSalaAlvo } : {}),
      mapa: new Map(calculado.mapa.map((item) => [item.chave, item])),
      rotuloOrigem: nome,
      cores,
    });
  };

  const aoTerminarArraste = (evento: DragEndEvent) => {
    const arrastoAtual = arrasto;
    setArrasto(null);
    if (!arrastoAtual) return;
    if (Math.hypot(evento.delta.x, evento.delta.y) < DESLOCAMENTO_DE_TOQUE_PX) {
      const dados = evento.active.data.current as { pendente?: BlocoPendente } | undefined;
      if (arrastoAtual.idAlocacao) setIdAberto(arrastoAtual.idAlocacao);
      else if (dados?.pendente) abrirPendente(dados.pendente);
      return;
    }
    if (!evento.over) return;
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
      const origem = alocacoes.find((a) => a.id === arrastoAtual.idAlocacao);
      const voltouAoLugar =
        origem !== undefined &&
        chavePosicao(origem) === chavePosicao(slot) &&
        (!arrastoAtual.idSalaAlvo || arrastoAtual.idSalaAlvo === origem.idSala);
      if (voltouAoLugar) return;
      const avaliacao = arrastoAtual.mapa.get(chavePosicao(slot));
      if (!avaliacao) return;
      if (avaliacao.estado === "bloqueado") {
        notificar(null);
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

  // Com um diálogo aberto o aviso da página fica atrás dele: a falha aparece dentro do próprio diálogo.
  const erroDaOperacao = notificacao?.tipo === "erro" ? notificacao.texto : null;

  const pendentesDaVisao =
    !resultado || resultado.status === "inviavel" || visao === "geral"
      ? []
      : listarPendentesDoCenario(projeto, idCenario).filter((pendente) => {
          const evento = projeto.matrizCurricular.find((e) => e.id === pendente.idEvento);
          if (visao === "turma") return evento?.idTurmas.includes(turmaSelecionada ?? "") ?? false;
          if (visao === "professor") return evento?.idProfessores.includes(professorSelecionado ?? "") ?? false;
          return true;
        });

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
    ...(pendentesDaVisao.length > 0 ? { aoVerVaga: setVaga } : {}),
    compacta: telaPequena,
    aoAbrirDia: (dia) => {
      useInterfaceGrade.getState().definirDiaAgenda(dia);
      useInterfaceGrade.getState().definirEscalaCelular("dia");
    },
  };

  const renderizarVisaoSemanal = () => {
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
        className={CLASSE_SELETOR}
        aria-label="Turma exibida"
      />
    ) : visao === "professor" ? (
      <Seletor
        id="seletor-entidade-grade"
        valor={professorSelecionado ?? ""}
        aoMudarValor={(valor) => useInterfaceGrade.getState().selecionarProfessor(valor)}
        opcoes={projeto.entidades.professores.map((p) => ({ valor: p.id, rotulo: p.nome }))}
        className={CLASSE_SELETOR}
        aria-label="Professor exibido"
      />
    ) : visao === "sala" ? (
      <Seletor
        id="seletor-entidade-grade"
        valor={salaSelecionada ?? ""}
        aoMudarValor={(valor) => useInterfaceGrade.getState().selecionarSala(valor)}
        opcoes={projeto.entidades.salas.map((s) => ({ valor: s.id, rotulo: s.nome }))}
        className={CLASSE_SELETOR}
        aria-label="Sala exibida"
      />
    ) : (
      <Seletor
        id="seletor-entidade-grade"
        valor={turnoGeralSelecionado ?? ""}
        aoMudarValor={setTurnoGeral}
        opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
        className={CLASSE_SELETOR}
        aria-label="Turno exibido na visão geral"
      />
    );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      accessibility={{
        announcements: anunciosDoArraste(projeto),
        screenReaderInstructions: INSTRUCOES_DO_ARRASTE,
      }}
      onDragStart={aoIniciarArraste}
      onDragEnd={aoTerminarArraste}
      onDragCancel={() => setArrasto(null)}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-col gap-3 px-3 pb-4 pt-1 sm:px-4 xl:-mb-6 xl:h-[calc(100dvh-var(--altura-cabecalho))]">
        <h1 className="sr-only">Grade interativa</h1>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:flex md:flex-wrap">
          <Segmentado
            rotulo="Visão da grade"
            opcoes={VISÕES}
            valor={visao}
            aoMudar={(valor) => useInterfaceGrade.getState().definirVisao(valor)}
            className="col-span-2"
          />
          <div className="min-w-0 md:w-40 lg:w-52">{entidadeSeletor}</div>
          <Botao
            variante="primario"
            className="md:order-last"
            onClick={() => void useOtimizacao.getState().iniciar()}
            disabled={EM_ANDAMENTO.includes(estadoOtimizacao)}
          >
            <Play aria-hidden="true" size={15} />
            Otimizar
          </Botao>
          <div className="flex min-w-0 items-center gap-2 max-md:col-span-2 md:ml-auto">
            <div className="min-w-0 flex-1 md:w-40 md:flex-none lg:w-52">
              <Seletor
                id="seletor-cenario-grade"
                valor={idCenario}
                aoMudarValor={(valor) => {
                  definirCenarioAtivo(valor);
                  setArrasto(null);
                  setIdAberto(null);
                  setVaga(null);
                  useInterfaceGrade.getState().definirDestaqueSlot(null);
                }}
                opcoes={projeto.cenarios.map((c) => ({
                  valor: c.id,
                  rotulo: `${c.nome}${c.resultado?.status === "inviavel" ? " (inviável)" : c.resultado ? "" : " (sem grade)"}`,
                }))}
                className="h-10 rounded-full border-borda px-4"
                aria-label="Cenário ativo"
              />
            </div>
            {telaPequena && visao !== "geral" ? (
              <Segmentado
                rotulo="Quanto mostrar"
                opcoes={ESCALAS}
                valor={escalaCelular}
                aoMudar={(valor) => useInterfaceGrade.getState().definirEscalaCelular(valor)}
                className="shrink-0"
              />
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-md:order-last">
          {situacao && situacao.aulasNaGrade > 0 ? (
            <p className="mr-auto px-1 text-[13px] tabular-nums text-tinta-auxiliar">
              <span className="font-semibold text-tinta-secundaria">{situacao.aulasNaGrade}</span> de{" "}
              {contar(situacao.aulasPrevistas, "aula", "aulas")} com horário
            </p>
          ) : (
            <span className="mr-auto" />
          )}
          {temDiff ? (
            <label className="hidden shrink-0 items-center gap-2 text-[13px] font-medium text-tinta sm:inline-flex">
              <Interruptor
                marcado={destacarAlteracoes}
                aoMudarMarcado={() => useInterfaceGrade.getState().alternarDestacarAlteracoes()}
                ariaLabel="Destacar alterações de perturbação"
              />
              Destacar alterações
            </label>
          ) : null}
          <div className="rolagem-fina -mx-3 -my-1 flex items-center gap-1.5 overflow-x-auto px-3 py-1 max-md:w-screen md:m-0 md:flex-wrap md:overflow-visible md:p-0">
            <Botao
              tamanho="sm"
              className="max-md:hidden xl:hidden"
              onClick={() => useInterfaceGrade.getState().abrirBancada(true)}
            >
              <Inbox aria-hidden="true" size={14} />
              Bancada
            </Botao>
            {temDiff ? (
              <Botao tamanho="sm" className="xl:hidden" onClick={() => setPainelDiffAberto(true)}>
                <ArrowRightLeft aria-hidden="true" size={14} />
                Alterações
              </Botao>
            ) : null}
            <Botao
              tamanho="sm"
              className="xl:hidden"
              onClick={() => useInterfaceGrade.getState().abrirPainelAuditoria(true)}
            >
              <ShieldCheck aria-hidden="true" size={14} />
              Auditoria
            </Botao>
            <Botao tamanho="sm" onClick={() => useInterfaceGrade.getState().abrirPainelOtimizador(true)}>
              <Activity aria-hidden="true" size={14} />
              Otimizador
            </Botao>
            <Link
              href="/projeto/exportar"
              prefetch={false}
              aria-label="Exportar PDF, Excel ou backup .grade.json"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-borda bg-painel px-3.5 text-[13px] font-semibold text-tinta hover:border-borda-controle hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-10"
            >
              <FileText aria-hidden="true" size={14} />
              Exportar
            </Link>
          </div>
        </div>

        {notificacao ? (
          <Aviso
            key={notificacao.vez}
            tipo={notificacao.tipo}
            aoFechar={() => notificar(null)}
            {...(notificacao.aoDesfazer ? { aoDesfazer: notificacao.aoDesfazer } : {})}
          >
            {notificacao.texto}
          </Aviso>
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
              disabled={EM_ANDAMENTO.includes(estadoOtimizacao)}
            >
              <Play aria-hidden="true" size={14} />
              Otimizar novamente
            </Botao>
          </div>
        ) : null}

        {!resultado ? (
          <section className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-lg border border-borda bg-painel px-4 py-8 text-center">
            <h2 className="text-base font-semibold text-tinta">Cenário sem grade otimizada</h2>
            <p className="text-sm text-tinta-secundaria">
              Revise as regras e as travas e inicie uma otimização. O resultado será aplicado automaticamente a este cenário local.
            </p>
            <Botao
              variante="primario"
              onClick={() => void useOtimizacao.getState().iniciar()}
              disabled={EM_ANDAMENTO.includes(estadoOtimizacao)}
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
          <section className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-lg border border-borda bg-painel px-4 py-8 text-center">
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
          <div className="flex min-h-0 flex-1 gap-3">
            <section aria-label="Workspace da grade" className="flex min-w-0 flex-1 flex-col gap-3 xl:min-h-0">
              {visao === "geral" ? (
                <div className="h-[68dvh] min-h-[22rem] xl:h-auto xl:min-h-0 xl:flex-1">{renderizarVisaoSemanal()}</div>
              ) : telaPequena && escalaCelular === "dia" ? (
                <AgendaDia
                  {...propsVisao}
                  visao={visao}
                  idEntidade={
                    visao === "turma" ? turmaSelecionada : visao === "professor" ? professorSelecionado : salaSelecionada
                  }
                />
              ) : (
                <div className="flex min-h-0 min-w-0 flex-1">{renderizarVisaoSemanal()}</div>
              )}
              {telaPequena ? (
                <PainelBancada
                  projeto={projeto}
                  idCenario={idCenario}
                  permiteArraste={false}
                  aoSelecionarPendente={abrirPendente}
                />
              ) : null}
            </section>
            {paineisAoLado ? (
              <aside
                className="rolagem-fina flex min-h-0 w-64 shrink-0 flex-col gap-3 overflow-y-auto min-[90rem]:w-[300px]"
                aria-label="Painéis laterais da grade"
              >
                <PainelBancada projeto={projeto} idCenario={idCenario} aoSelecionarPendente={abrirPendente} />
                {temDiff ? <PainelDiff projeto={projeto} idCenario={idCenario} /> : null}
                <PainelAuditoria projeto={projeto} idCenario={idCenario} />
              </aside>
            ) : null}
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
                ? `${nomeDiaSemanaCompleto(detalheAberto.dia)}, ${detalheAberto.nomesTurmas.join(", ")}`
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
                ? `${nomeDiaSemanaCompleto(detalheAberto.dia)}, ${detalheAberto.nomesTurmas.join(", ")}`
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
            <PainelDiff projeto={projeto} idCenario={idCenario} aoSaltar={() => setPainelDiffAberto(false)} />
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
          erro={erroDaOperacao}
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
          erro={erroDaOperacao}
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

        <Dialogo
          aberto={vaga !== null}
          aoMudarAberto={(aberto) => {
            if (!aberto) setVaga(null);
          }}
          titulo={vaga ? rotuloDaVaga(projeto, vaga) : "Horário livre"}
          descricao="Aulas da bancada que podem ocupar este horário."
          largura="lg"
          erro={erroDaOperacao}
        >
          {vaga ? (
            <EncaixeNaVaga
              projeto={projeto}
              idCenario={idCenario}
              slot={vaga}
              pendentes={pendentesDaVisao}
              {...(visao === "sala" && salaSelecionada ? { idSalaAlvo: salaSelecionada } : {})}
              aoEscolher={(pendente, destino) => {
                const res = recolocarBlocoDaBancada(projeto, idCenario, pendente.idEvento, pendente.tamanho, destino);
                if (aplicarResultado(res)) setVaga(null);
              }}
            />
          ) : null}
        </Dialogo>
      </div>
      <DragOverlay dropAnimation={null}>
        {arrasto ? (
          <div
            className="w-fit rounded-bloco px-2.5 py-2 text-xs font-bold shadow-overlay"
            style={{ backgroundColor: arrasto.cores.fundo, color: arrasto.cores.texto }}
          >
            {arrasto.rotuloOrigem}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
