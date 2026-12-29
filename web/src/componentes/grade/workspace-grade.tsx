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
import { Activity, ArrowRightLeft, FileText, Inbox, Play, ShieldCheck } from "lucide-react";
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
import type { SlotGrade } from "../../dominio/tipos";
import { formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade, type EscalaCelular, type VisaoGrade } from "../../estado/interface-grade";
import { otimizacaoEmAndamento, useOtimizacao } from "../../estado/otimizacao";
import { aplicarNaGrade } from "../edicao";
import { Aviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Gaveta } from "../ui/gaveta";
import { GavetaInferior } from "../ui/gaveta-inferior";
import { useMidia, useTelaPequena } from "../ui/midia";
import { cn } from "../ui/utilitarios";
import { Segmentado } from "../ui/segmentado";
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

/** Soltar a menos disto do ponto inicial é um toque demorado, não um movimento. */
const DESLOCAMENTO_DE_TOQUE_PX = 8;

const CLASSE_SELETOR = "h-10 rounded-full border-borda px-4 font-semibold";

/** Um botão para as duas coisas que se faz com a otimização: iniciar e, enquanto ela roda, acompanhar. */
function BotaoOtimizar({ rotulo = "Otimizar", className }: { rotulo?: string; className?: string }) {
  const emAndamento = useOtimizacao((s) => otimizacaoEmAndamento(s.estado));
  const Icone = emAndamento ? Activity : Play;
  return (
    <Botao variante="primario" className={className} onClick={() => void useOtimizacao.getState().iniciar()}>
      <Icone aria-hidden="true" size={15} />
      {emAndamento ? "Acompanhar" : rotulo}
    </Botao>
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
  const bancadaAberta = useInterfaceGrade((s) => s.bancadaAberta);
  const auditoriaAberta = useInterfaceGrade((s) => s.painelAuditoriaAberto);
  const notificar = useInterfaceGrade((s) => s.notificar);
  const otimizou = useOtimizacao((s) => s.acompanhamento !== null && !otimizacaoEmAndamento(s.estado));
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
  const inviavel = resultado?.status === "inviavel";
  const temGrade = !inviavel && alocacoes.length > 0;
  const variosCenarios = projeto.cenarios.length > 1;
  const escolheEscala = temGrade && telaPequena && visao !== "geral";
  const pendentes = temGrade ? listarPendentesDoCenario(projeto, idCenario) : [];
  const aulasNaBancada = pendentes.reduce((soma, pendente) => soma + pendente.tamanho, 0);

  // Com um diálogo aberto o aviso da página fica atrás dele: a falha aparece dentro do próprio diálogo.
  const erroDaOperacao = notificacao?.tipo === "erro" ? notificacao.texto : null;

  const pendentesDaVisao = pendentes.filter((pendente) => {
    const evento = projeto.matrizCurricular.find((e) => e.id === pendente.idEvento);
    if (visao === "turma") return evento?.idTurmas.includes(turmaSelecionada ?? "") ?? false;
    if (visao === "professor") return evento?.idProfessores.includes(professorSelecionado ?? "") ?? false;
    return visao === "sala";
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
  const GavetaDaAula = telaPequena ? GavetaInferior : Gaveta;
  const aulaPendente = pendenteSelecionado && descreverPendente(projeto, pendenteSelecionado.pendente.idEvento);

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
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 empty:hidden md:flex md:flex-wrap">
          {temGrade ? (
            <>
              <Segmentado
                rotulo="Visão da grade"
                opcoes={VISÕES}
                valor={visao}
                aoMudar={(valor) => useInterfaceGrade.getState().definirVisao(valor)}
                className="col-span-2"
              />
              <div className="min-w-0 md:w-40 lg:w-52">{entidadeSeletor}</div>
            </>
          ) : null}
          {temGrade || inviavel ? <BotaoOtimizar className="md:order-last" /> : null}
          {variosCenarios || escolheEscala ? (
            <div className="flex min-w-0 items-center gap-2 max-md:col-span-2 md:ml-auto">
              {variosCenarios ? (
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
              ) : null}
              {escolheEscala ? (
                <Segmentado
                  rotulo="Quanto mostrar"
                  opcoes={ESCALAS}
                  valor={escalaCelular}
                  aoMudar={(valor) => useInterfaceGrade.getState().definirEscalaCelular(valor)}
                  className={variosCenarios ? "shrink-0" : "flex-1"}
                />
              ) : null}
            </div>
          ) : null}
        </div>
        {temGrade ? (
          <div
            className={cn(
              "rolagem-fina -mx-3 -my-1 flex items-center gap-1.5 overflow-x-auto px-3 py-1 max-md:order-last max-md:w-screen md:m-0 md:flex-wrap md:justify-end md:overflow-visible md:p-0",
              !otimizou && "xl:hidden",
            )}
          >
            {aulasNaBancada > 0 ? (
              <Botao
                tamanho="sm"
                className="max-md:hidden xl:hidden"
                onClick={() => useInterfaceGrade.getState().abrirBancada(true)}
              >
                <Inbox aria-hidden="true" size={14} />
                Bancada ({aulasNaBancada})
              </Botao>
            ) : null}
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
            {otimizou ? (
              <Botao tamanho="sm" onClick={() => useInterfaceGrade.getState().abrirPainelOtimizador(true)}>
                <Activity aria-hidden="true" size={14} />
                Última otimização
              </Botao>
            ) : null}
            <Link
              href="/projeto/exportar"
              prefetch={false}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-borda bg-painel px-3.5 text-[13px] font-semibold text-tinta hover:border-borda-controle hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-10 lg:hidden"
            >
              <FileText aria-hidden="true" size={14} />
              Exportar
            </Link>
          </div>
        ) : null}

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

        {inviavel ? (
          <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto">
            <PainelConflitoIis projeto={projeto} idCenario={idCenario} />
          </div>
        ) : !temGrade ? (
          <section className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-lg border border-borda bg-painel px-4 py-8 text-center">
            <h2 className="text-base font-semibold text-tinta">
              {resultado ? "Nenhuma aula na grade" : "Nenhuma grade ainda"}
            </h2>
            <p className="text-sm text-tinta-secundaria">
              O otimizador distribui as aulas da matriz conforme as regras.
            </p>
            <BotaoOtimizar rotulo="Otimizar agora" />
          </section>
        ) : (
          <div className="flex min-h-0 flex-1 gap-3">
            <section aria-label="Grade" className="flex min-w-0 flex-1 flex-col gap-3 xl:min-h-0">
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

        {idAbertoValido ? (
          <GavetaDaAula
            aberto
            aoMudarAberto={(aberto) => {
              if (!aberto) setIdAberto(null);
            }}
            titulo={detalheAberto?.nomeDisciplina ?? "Aula"}
          >
            <PainelInspecao
              projeto={projeto}
              idCenario={idCenario}
              idAlocacao={idAbertoValido}
              {...(visao === "sala" && salaSelecionada ? { idSalaAlvo: salaSelecionada } : {})}
              aoFechar={() => setIdAberto(null)}
            />
          </GavetaDaAula>
        ) : null}

        {bancadaAberta ? (
          <GavetaInferior
            aberto
            aoMudarAberto={(aberto) => useInterfaceGrade.getState().abrirBancada(aberto)}
            titulo="Bancada"
          >
            <PainelBancada
              projeto={projeto}
              idCenario={idCenario}
              permiteArraste={false}
              emGaveta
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
            titulo="Auditoria"
          >
            <PainelAuditoria projeto={projeto} idCenario={idCenario} emGaveta />
          </GavetaInferior>
        ) : null}
        {painelDiffAberto ? (
          <GavetaInferior aberto aoMudarAberto={setPainelDiffAberto} titulo="Alterações">
            <PainelDiff projeto={projeto} idCenario={idCenario} emGaveta aoSaltar={() => setPainelDiffAberto(false)} />
          </GavetaInferior>
        ) : null}

        <Dialogo
          aberto={confirmacaoForca !== null}
          aoMudarAberto={(aberto) => {
            if (!aberto) setConfirmacaoForca(null);
          }}
          titulo="Forçar alocação"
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
                Forçar
              </Botao>
            </>
          }
        >
          <p className="text-sm font-semibold text-erro-texto">{confirmacaoForca?.motivo}</p>
          <p className="mt-1.5 text-sm text-tinta">
            As aulas em conflito vão para a bancada, e a violação aparece na auditoria.
          </p>
        </Dialogo>

        <Dialogo
          aberto={pendenteSelecionado !== null}
          aoMudarAberto={(aberto) => {
            if (!aberto) setPendenteSelecionado(null);
          }}
          titulo={`Encaixar ${aulaPendente?.nome ?? "aula"}`}
          {...(aulaPendente ? { descricao: aulaPendente.detalhe } : {})}
          largura="lg"
          erro={erroDaOperacao}
        >
          {pendenteSelecionado ? (
            <SeletorDestino
              projeto={projeto}
              mapa={pendenteSelecionado.mapa}
              {...(visao === "sala" && salaSelecionada ? { idSalaAlvo: salaSelecionada } : {})}
              acao="Encaixar em"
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
