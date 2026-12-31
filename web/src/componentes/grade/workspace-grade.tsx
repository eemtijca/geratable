"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Activity, ArrowRightLeft, FileText, Inbox, Play, ShieldCheck, type LucideIcon } from "lucide-react";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { aulasDe, detalharBancada, detalharGrade, ondeVer } from "../../dominio/gradeAnalise";
import type { SlotGrade } from "../../dominio/tipos";
import { somar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto, useCenarioAtivo } from "../../estado/armazenamento";
import {
  useInterfaceGrade,
  type EscalaCelular,
  type PainelGrade,
  type VisaoGrade,
} from "../../estado/interface-grade";
import { iniciarOtimizacao, otimizacaoEmAndamento, useOtimizacao } from "../../estado/otimizacao";
import { PainelConflitoIis } from "../otimizador/painel-conflito-iis";
import { Botao, classeBotao } from "../ui/botao";
import { useMidia, useTelaPequena } from "../ui/midia";
import { Segmentado } from "../ui/segmentado";
import { Seletor } from "../ui/seletor";
import { AgendaDia } from "./agenda-dia";
import { ArrasteDaGrade } from "./arraste";
import { DialogosDaGrade, type Aberto } from "./dialogos-da-grade";
import { PainelAuditoria } from "./painel-auditoria";
import { PainelBancada } from "./painel-bancada";
import { PainelDiff } from "./painel-diff";
import { TabelaSemana } from "./tabela-semana";
import { VisaoGeral } from "./visao-geral";

interface Visao {
  valor: VisaoGrade;
  rotulo: string;
  exibida: string;
  listar: (projeto: ProjetoGrade, cenario: Cenario) => readonly { id: string; nome: string }[];
}

const VISOES: Visao[] = [
  { valor: "turma", rotulo: "Turma", exibida: "Turma exibida", listar: ({ entidades }) => entidades.turmas },
  {
    valor: "professor",
    rotulo: "Professor",
    exibida: "Professor exibido",
    listar: ({ entidades }) => entidades.professores,
  },
  { valor: "sala", rotulo: "Sala", exibida: "Sala exibida", listar: ({ entidades }) => entidades.salas },
  {
    valor: "geral",
    rotulo: "Visão geral",
    exibida: "Turno exibido na visão geral",
    listar: ({ calendario, entidades }, { resultado }) => {
      const usados = new Set([...entidades.turmas, ...(resultado?.alocacoes ?? [])].map(({ idTurno }) => idTurno));
      return calendario.turnos.filter(({ id }) => usados.has(id));
    },
  },
];

const ESCALAS: { valor: EscalaCelular; rotulo: string }[] = [
  { valor: "dia", rotulo: "Dia" },
  { valor: "semana", rotulo: "Semana" },
];

const CLASSE_SELETOR = "h-10 rounded-full border-borda pl-4";

interface PropsDoCenario {
  projeto: ProjetoGrade;
  cenario: Cenario;
}

/** O que a visão em uso mostra: a escolha da pessoa ou, se ela não existe neste projeto, a primeira da lista. */
function useExibida({ projeto, cenario }: PropsDoCenario) {
  const visao = useInterfaceGrade((s) => s.visao);
  const escolha = useInterfaceGrade((s) => s.escolhas[visao]);
  const { exibida, listar } = VISOES.find(({ valor }) => valor === visao)!;
  const itens = listar(projeto, cenario);
  const { id } = itens.find((item) => item.id === escolha) ?? itens[0]!;
  return { visao, id, itens, rotulo: exibida };
}

export function WorkspaceGrade() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const cenario = useCenarioAtivo();
  if (!projeto || !cenario) return null;
  const { resultado } = cenario;
  const inviavel = resultado?.status === "inviavel";
  const temGrade = !inviavel && resultado !== undefined && resultado.alocacoes.length > 0;
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-col gap-3 px-3 pb-4 pt-1 sm:px-4 xl:-mb-6 xl:h-[calc(100dvh-var(--altura-cabecalho))]">
      <h1 className="sr-only">Grade interativa</h1>
      <Barra projeto={projeto} cenario={cenario} temGrade={temGrade} inviavel={inviavel} />
      {temGrade ? <GradeInterativa key={cenario.id} projeto={projeto} cenario={cenario} /> : null}
      {inviavel ? (
        <div className="rolagem-fina min-h-0 flex-1 overflow-y-auto">
          <PainelConflitoIis projeto={projeto} cenario={cenario} />
        </div>
      ) : null}
      {!temGrade && !inviavel ? (
        <section className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-lg border border-borda bg-painel px-4 py-8 text-center">
          <h2 className="text-base font-semibold text-tinta">
            {resultado ? "Nenhuma aula na grade" : "Nenhuma grade ainda"}
          </h2>
          <p className="text-sm text-tinta-secundaria">As aulas serão distribuídas conforme as condições e preferências da escola.</p>
          <BotaoOtimizar rotulo="Gerar horários" />
        </section>
      ) : null}
    </div>
  );
}

/** Um botão para as duas coisas que se faz com a otimização: iniciar e, enquanto ela roda, acompanhar. */
function BotaoOtimizar({ rotulo = "Gerar outra versão", className }: { rotulo?: string; className?: string }) {
  const emAndamento = useOtimizacao((s) => otimizacaoEmAndamento(s.estado));
  const Icone = emAndamento ? Activity : Play;
  return (
    <Botao variante="primario" className={className} onClick={() => void iniciarOtimizacao()}>
      <Icone aria-hidden="true" size={15} />
      {emAndamento ? "Acompanhar" : rotulo}
    </Botao>
  );
}

function rotularCenario({ nome, resultado }: Cenario): string {
  if (!resultado) return `${nome} (sem grade)`;
  return resultado.status === "inviavel" ? `${nome} (inviável)` : nome;
}

/** O que se mostra, de qual cenário, e o botão de otimizar. */
function Barra({ projeto, cenario, temGrade, inviavel }: PropsDoCenario & { temGrade: boolean; inviavel: boolean }) {
  const { visao, id, itens, rotulo } = useExibida({ projeto, cenario });
  const escalaCelular = useInterfaceGrade((s) => s.escalaCelular);
  const escolheEscala = useTelaPequena() && temGrade && visao !== "geral";
  const variosCenarios = projeto.cenarios.length > 1;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 empty:hidden md:flex md:flex-wrap">
      {temGrade ? (
        <>
          <Segmentado
            rotulo="Visão da grade"
            opcoes={VISOES}
            valor={visao}
            aoMudar={(valor) => useInterfaceGrade.setState({ visao: valor })}
            className="col-span-2"
          />
          <div className="min-w-0 md:w-40 lg:w-52">
            <Seletor
              id="seletor-entidade-grade"
              valor={id}
              aoMudarValor={(valor) =>
                useInterfaceGrade.setState(({ escolhas }) => ({ escolhas: { ...escolhas, [visao]: valor } }))
              }
              opcoes={itens.map((item) => ({ valor: item.id, rotulo: item.nome }))}
              className={`${CLASSE_SELETOR} font-semibold`}
              aria-label={rotulo}
            />
          </div>
        </>
      ) : null}
      {temGrade || inviavel ? <BotaoOtimizar className="md:order-last" /> : null}
      {variosCenarios || escolheEscala ? (
        <div className="flex min-w-0 items-center gap-2 max-md:col-span-2 md:ml-auto">
          {variosCenarios ? (
            <div className="min-w-0 flex-1 md:w-40 md:flex-none lg:w-52">
              <Seletor
                id="seletor-cenario-grade"
                valor={cenario.id}
                aoMudarValor={(valor) => useArmazenamentoProjeto.getState().definirCenarioAtivo(valor)}
                opcoes={projeto.cenarios.map((item) => ({ valor: item.id, rotulo: rotularCenario(item) }))}
                className={CLASSE_SELETOR}
                aria-label="Cenário ativo"
              />
            </div>
          ) : null}
          {escolheEscala ? (
            <Segmentado
              rotulo="Quanto mostrar"
              opcoes={ESCALAS}
              valor={escalaCelular}
              aoMudar={(valor) => useInterfaceGrade.setState({ escalaCelular: valor })}
              className={variosCenarios ? "shrink-0" : "flex-1"}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A grade do cenário com a bancada, as alterações e a auditoria ao lado ou, sem espaço, em gavetas. */
function GradeInterativa({ projeto, cenario }: PropsDoCenario) {
  const { visao, id } = useExibida({ projeto, cenario });
  const porDia = useInterfaceGrade((s) => s.escalaCelular === "dia");
  const destaque = useInterfaceGrade((s) => s.destaque);
  const painelAberto = useInterfaceGrade((s) => s.painelAberto);
  const telaPequena = useTelaPequena();
  const aoLado = useMidia("(width >= 80rem)");
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const grade = useMemo(() => detalharGrade(projeto, cenario), [projeto, cenario]);
  const bancada = useMemo(() => detalharBancada(projeto, cenario), [projeto, cenario]);
  const diferenca = cenario.resultado?.diferencaPerturbacao;

  // Um salto troca de dia, de visão ou de turma: sem rolar até a aula, ela fica fora da tela do celular.
  // A espera deixa a gaveta fechar e devolver a rolagem à página.
  useEffect(() => {
    if (!destaque) return;
    const temporizador = window.setTimeout(
      () =>
        document.querySelector("[data-aula-destacada]")?.scrollIntoView({ block: "center", inline: "center" }),
      80,
    );
    return () => window.clearTimeout(temporizador);
  }, [destaque]);
  useEffect(() => () => useInterfaceGrade.setState({ destaque: null }), []);

  // O painel que já está na página não abre outro por cima dela: pedir a bancada no celular leva até ela.
  const refBancada = useRef<HTMLDivElement>(null);
  const naPagina = aoLado || (telaPequena && painelAberto === "bancada");
  useEffect(() => {
    if (!painelAberto || !naPagina) return;
    useInterfaceGrade.setState({ painelAberto: null });
    refBancada.current?.scrollIntoView();
    refBancada.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [painelAberto, naPagina]);

  const idSala = visao === "sala" ? id : undefined;
  // Sem sala definida, a aula da bancada pode ir para qualquer uma.
  const bancadaDaVisao = visao === "geral" ? [] : visao === "sala" ? bancada : aulasDe(bancada, visao, id);
  const aoAbrirAula = (idAula: string) => setAberto({ tipo: "aula", id: idAula });
  const propsVisao = visao !== "geral" && {
    projeto,
    grade,
    visao,
    id,
    aoAbrirAula,
    aoVerVaga: bancadaDaVisao.length > 0 ? (slot: SlotGrade) => setAberto({ tipo: "vaga", slot }) : undefined,
  };

  const mostrarPainel = (painel: PainelGrade, aoFechar?: () => void) => {
    switch (painel) {
      case "bancada":
        return (
          <PainelBancada
            bancada={bancada}
            aoLado={aoLado}
            aoFechar={aoFechar}
            aoEscolher={(pendente) => {
              aoFechar?.();
              setAberto({ tipo: "pendente", id: pendente.id });
            }}
          />
        );
      case "alteracoes":
        return diferenca ? (
          <PainelDiff
            projeto={projeto}
            grade={grade}
            diferenca={diferenca}
            aoEscolher={(aula) => useInterfaceGrade.getState().irPara(...ondeVer(aula, visao, id), aula)}
            aoFechar={aoFechar}
          />
        ) : null;
      case "auditoria":
        return <PainelAuditoria projeto={projeto} idCenario={cenario.id} aoFechar={aoFechar} />;
    }
  };

  return (
    <ArrasteDaGrade projeto={projeto} grade={grade} idCenario={cenario.id} idSala={idSala} aoAbrir={setAberto}>
      <div className="rolagem-fina -mx-3 -my-1 flex items-center gap-1.5 overflow-x-auto px-3 py-1 empty:hidden max-md:order-last max-md:w-screen md:m-0 md:flex-wrap md:justify-end md:overflow-visible md:p-0">
        {aoLado ? null : (
          <>
            {bancada.length > 0 && !telaPequena ? (
              <BotaoPainel painel="bancada" Icone={Inbox}>
                Bancada ({somar(bancada, ({ tamanho }) => tamanho)})
              </BotaoPainel>
            ) : null}
            {diferenca ? (
              <BotaoPainel painel="alteracoes" Icone={ArrowRightLeft}>
                Alterações
              </BotaoPainel>
            ) : null}
            <BotaoPainel painel="auditoria" Icone={ShieldCheck}>
              Auditoria
            </BotaoPainel>
          </>
        )}
        <BotaoUltimaOtimizacao projeto={projeto} />
        <Link href="/projeto/exportar" prefetch={false} className={classeBotao("secundario", "sm", "lg:hidden")}>
          <FileText aria-hidden="true" size={14} />
          Exportar
        </Link>
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        <section aria-label="Grade" className="flex min-w-0 flex-1 flex-col gap-3 xl:min-h-0">
          {!propsVisao ? (
            <div className="h-[68dvh] min-h-[22rem] xl:h-auto xl:min-h-0 xl:flex-1">
              <VisaoGeral key={id} projeto={projeto} grade={grade} idTurno={id} aoAbrirAula={aoAbrirAula} />
            </div>
          ) : telaPequena && porDia ? (
            <AgendaDia {...propsVisao} />
          ) : (
            <TabelaSemana key={id} {...propsVisao} />
          )}
          {telaPequena ? (
            <div ref={refBancada} className="scroll-mt-[calc(var(--altura-cabecalho)+0.75rem)] empty:hidden">
              {mostrarPainel("bancada")}
            </div>
          ) : null}
        </section>
        {aoLado ? (
          <aside
            className="rolagem-fina flex min-h-0 w-64 shrink-0 flex-col gap-3 overflow-y-auto min-[90rem]:w-[300px]"
            aria-label="Painéis laterais da grade"
          >
            {mostrarPainel("bancada")}
            {mostrarPainel("alteracoes")}
            {mostrarPainel("auditoria")}
          </aside>
        ) : null}
      </div>
      {painelAberto && !naPagina
        ? mostrarPainel(painelAberto, () => useInterfaceGrade.setState({ painelAberto: null }))
        : null}
      {aberto ? (
        <DialogosDaGrade
          aberto={aberto}
          projeto={projeto}
          cenario={cenario}
          grade={grade}
          bancada={bancada}
          bancadaDaVisao={bancadaDaVisao}
          idSala={idSala}
          aoFechar={() => setAberto(null)}
        />
      ) : null}
    </ArrasteDaGrade>
  );
}

function BotaoPainel({ painel, Icone, children }: { painel: PainelGrade; Icone: LucideIcon; children: ReactNode }) {
  return (
    <Botao tamanho="sm" onClick={() => useInterfaceGrade.setState({ painelAberto: painel })}>
      <Icone aria-hidden="true" size={14} />
      {children}
    </Botao>
  );
}

function BotaoUltimaOtimizacao({ projeto }: { projeto: ProjetoGrade }) {
  const terminou = useOtimizacao(
    ({ estado, origem }) => origem?.idProjeto === projeto.projeto.id && !otimizacaoEmAndamento(estado),
  );
  if (!terminou) return null;
  return (
    <Botao tamanho="sm" onClick={() => useInterfaceGrade.setState({ painelOtimizadorAberto: true })}>
      <Activity aria-hidden="true" size={14} />
      Última geração
    </Botao>
  );
}
