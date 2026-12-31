"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, GitCompareArrows, Pencil } from "lucide-react";
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { detalharBancada } from "../dominio/gradeAnalise";
import { calcularProntidao } from "../dominio/prontidao";
import { resumirSituacaoGrade, type EstadoSituacao } from "../dominio/situacao";
import { contar, enumerar } from "../dominio/utilidades";
import { dadosParaConsulta, type HorariosPreservados } from "../dominio/versoes";
import { LIMITE_EDICOES_BACKUP, useArmazenamentoProjeto, useVersaoEmUso } from "../estado/armazenamento";
import { useInterfaceGrade } from "../estado/interface-grade";
import { salvarBackup } from "../servicos/backup-projeto";
import { useAcao } from "./acao";
import { useEdicaoNoDialogo, type EditorProps } from "./edicao";
import { rotaDaEtapa } from "./menu-projeto";
import { EntradaGuia } from "./guiado/entrada";
import { ROTA_GUIA } from "./guiado/navegacao";
import { Botao, classeBotao } from "./ui/botao";
import { Dialogo } from "./ui/dialogo";
import { Campo, Entrada } from "./ui/entrada";
import { EntradaNumerica } from "./ui/entrada-numerica";
import { Etiqueta } from "./ui/etiqueta";
import { cn } from "./ui/utilitarios";

const CHAVE_ADIADAS = "geratable:pendencias-adiadas";

const ROTULO_ESTADO: Record<EstadoSituacao, string> = {
  sem_grade: "Pronta para gerar horários",
  inviavel: "Cenário inviável",
  em_montagem: "Em montagem",
  completa: "Completa",
};

const CLASSE_LINHA =
  "flex w-full items-center gap-3 px-4 text-left hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco";

function hoje(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** O navegador pode negar o armazenamento; nesse caso o adiamento vale só enquanto a tela estiver aberta. */
function lerAdiadas(idProjeto: string): boolean {
  try {
    return window.localStorage.getItem(CHAVE_ADIADAS) === `${idProjeto}|${hoje()}`;
  } catch {
    return false;
  }
}

function gravarAdiadas(idProjeto: string) {
  try {
    window.localStorage.setItem(CHAVE_ADIADAS, `${idProjeto}|${hoje()}`);
  } catch {
    // Sem armazenamento, a lista volta na próxima visita.
  }
}

function Seta({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full bg-secundaria text-tinta-secundaria",
        className,
      )}
    >
      <ChevronRight size={16} />
    </span>
  );
}

function Anel({ percentual }: { percentual: number }) {
  const raio = 34;
  const volta = 2 * Math.PI * raio;
  return (
    <span
      role="img"
      aria-label={`${percentual}% das aulas na grade`}
      className="relative grid size-[78px] shrink-0 place-items-center text-marca-texto"
    >
      <svg viewBox="0 0 78 78" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle cx="39" cy="39" r={raio} fill="none" stroke="var(--color-secundaria)" strokeWidth="4" />
        {percentual > 0 ? (
          <circle
            cx="39"
            cy="39"
            r={raio}
            fill="none"
            stroke="var(--color-marca)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${(volta * percentual) / 100} ${volta}`}
          />
        ) : null}
      </svg>
      <span aria-hidden="true" className="text-xl font-bold tracking-tight tabular-nums">
        {percentual}%
      </span>
    </span>
  );
}

function descreverPendentes(projeto: ProjetoGrade, cenario: Cenario): string {
  const nomes = detalharBancada(projeto, cenario).map(({ disciplina, turmas }) => `${disciplina.nome} no ${turmas[0]!.nome}`);
  const descricoes = [...new Set(nomes)];
  return enumerar(descricoes, descricoes.length > 3 ? 2 : 3);
}

interface Proximo {
  nome: string;
  detalhe?: string;
  href: string;
  etiqueta?: string;
  aoAbrir?: () => void;
}

export function InicioProjeto() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const { emUso, adotado, historico } = useVersaoEmUso();
  if (!projeto || !emUso) return null;
  return (
    <Conteudo
      key={projeto.projeto.id}
      projeto={projeto}
      cenario={emUso}
      adotado={!!adotado}
      preservada={historico.find((h) => h.cenario.id === emUso.id)}
    />
  );
}

interface ConteudoProps {
  projeto: ProjetoGrade;
  cenario: Cenario;
  adotado: boolean;
  preservada?: HorariosPreservados;
}

function Conteudo({ projeto, cenario, adotado, preservada }: ConteudoProps) {
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const [adiadas, setAdiadas] = useState(() => lerAdiadas(projeto.projeto.id));
  const [editando, setEditando] = useState(false);
  const { executar } = useAcao();

  // A grade preservada tem a própria matriz. Os cadastros e o backup continuam no projeto atual.
  const situacao = useMemo(
    () => resumirSituacaoGrade(dadosParaConsulta(projeto, preservada), cenario),
    [projeto, preservada, cenario],
  );
  const rotaGrade = preservada ? ROTA_GUIA : "/projeto/grade";
  const abrirGrade = (idTurma?: string) => {
    const estado = useArmazenamentoProjeto.getState();
    if (preservada) {
      void estado.navegar({ modo: "guiado", tela: "horarios", idConsulta: undefined, idTurma });
      return;
    }
    if (estado.idCenarioAtivo !== cenario.id) estado.definirCenarioAtivo(cenario.id);
    if (idTurma) useInterfaceGrade.getState().irPara("turma", idTurma);
  };
  const etapas = useMemo(
    () => calcularProntidao(projeto).etapas.filter((etapa) => etapa.estado !== "verde"),
    [projeto],
  );
  const bloqueio = etapas.find((etapa) => etapa.estado === "vermelho");
  const emPreparo = situacao.estado === "sem_grade" && bloqueio !== undefined;

  const proximo: Proximo = (() => {
    if (preservada) {
      return {
        nome: "Consultar horários anteriores aos ajustes",
        href: rotaGrade,
        aoAbrir: () => abrirGrade(),
      };
    }
    if (emPreparo) {
      return {
        nome: `Completar ${bloqueio.titulo.toLocaleLowerCase("pt-BR")}`,
        detalhe: bloqueio.resumo,
        href: rotaDaEtapa(bloqueio.chave),
      };
    }
    if (situacao.estado === "sem_grade") {
      return {
        nome: "Gerar horários",
        href: "/projeto/grade",
        aoAbrir: () => abrirGrade(),
      };
    }
    if (situacao.estado === "inviavel") {
      return {
        nome: "Resolver os conflitos",
        detalhe: "As regras e os dados atuais não admitem nenhuma grade",
        href: "/projeto/grade",
        aoAbrir: () => abrirGrade(),
      };
    }
    if (situacao.estado === "em_montagem") {
      return {
        nome: `Encaixar ${contar(situacao.faltam, "aula", "aulas")}`,
        etiqueta: "na bancada",
        detalhe: descreverPendentes(projeto, cenario),
        href: "/projeto/grade",
        aoAbrir: () => {
          abrirGrade();
          useInterfaceGrade.setState({ painelAberto: "bancada" });
        },
      };
    }
    return {
      nome: "Exportar os horários",
      href: "/projeto/exportar",
    };
  })();

  const pendencias: { chave: string; nome: string; detalhe: string; href?: string; aoTocar?: () => void }[] = [];
  if (edicoesSemBackup >= LIMITE_EDICOES_BACKUP) {
    pendencias.push({
      chave: "backup",
      nome: "Salvar o backup",
      detalhe: `${contar(edicoesSemBackup, "alteração existe", "alterações existem")} só neste aparelho`,
      aoTocar: () => void executar(salvarBackup),
    });
  }
  for (const etapa of etapas) {
    pendencias.push({ chave: etapa.chave, nome: etapa.titulo, detalhe: etapa.resumo, href: rotaDaEtapa(etapa.chave) });
  }

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-3 px-3 pt-1 sm:px-4">
      <div className="flex items-start justify-between gap-3 px-1 pb-1">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight text-tinta sm:text-[1.75rem] sm:leading-9">
            {projeto.projeto.nomeEscola}
          </h1>
          <p className="mt-0.5 text-sm text-tinta-auxiliar">
            Ano letivo de {projeto.projeto.anoLetivo}, {contar(projeto.entidades.turmas.length, "turma", "turmas")} e{" "}
            {contar(projeto.entidades.professores.length, "professor", "professores")}
          </p>
        </div>
        <Botao
          tamanho="icone"
          aria-label="Editar projeto"
          title="Editar projeto"
          onClick={() => setEditando(true)}
        >
          <Pencil aria-hidden="true" size={16} />
        </Botao>
      </div>

      {situacao.estado === "sem_grade" && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borda bg-painel p-3 text-sm">
        <p>{etapas.length ? "Confira as pendências da escola passo a passo." : "Confira os dados da escola antes de gerar os horários."}</p>
        <EntradaGuia revisao />
      </div>}
      <div className="grid items-start gap-3 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          <section
            aria-label="Situação da grade"
            className="overflow-hidden rounded-lg border border-borda bg-painel"
          >
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 flex-col items-start gap-1">
                <span
                  className={cn(
                    "flex items-center gap-2.5 pl-1 text-[13px] font-semibold",
                    situacao.estado === "inviavel" ? "text-erro-texto" : "text-marca-texto",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-[7px] rounded-full ring-4",
                      situacao.estado === "inviavel" ? "bg-erro-texto ring-erro-fundo" : "bg-marca ring-marca-tinta",
                    )}
                  />
                  {emPreparo ? "Cadastros em preparo" : ROTULO_ESTADO[situacao.estado]}
                </span>
                <span className="text-[1.45rem] font-bold leading-tight tracking-tight tabular-nums text-tinta">
                  {situacao.estado === "completa" ? null : `${situacao.aulasNaGrade} de `}
                  {contar(situacao.aulasPrevistas, "aula", "aulas")}
                </span>
                <span className="flex max-w-full items-center gap-1.5 text-sm text-tinta-secundaria">
                  <GitCompareArrows aria-hidden="true" size={16} />
                  <span className="min-w-0 truncate">{adotado ? "Em uso · " : ""}{cenario.nome}</span>
                </span>
              </div>
              <Anel percentual={situacao.percentual} />
            </div>
            <Link
              href={proximo.href}
              prefetch={false}
              onClick={proximo.aoAbrir}
              className="flex min-h-14 items-center gap-3 border-t border-borda bg-marca-tinta px-4 py-3 hover:bg-borda/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-[13px] text-tinta-secundaria">Próximo</span>
                  <span className="text-base font-semibold tracking-tight text-tinta">{proximo.nome}</span>
                  {proximo.etiqueta ? (
                    <Etiqueta variante="neutra" className="bg-painel">
                      {proximo.etiqueta}
                    </Etiqueta>
                  ) : null}
                </span>
                {proximo.detalhe ? (
                  <span className="text-[13px] text-tinta-secundaria">{proximo.detalhe}</span>
                ) : null}
              </span>
              <Seta className="bg-painel" />
            </Link>
          </section>

          {pendencias.length > 0 && !adiadas ? (
            <section
              aria-labelledby="titulo-pendencias"
              className="overflow-hidden rounded-lg border border-borda bg-painel"
            >
              <TopoCartao id="titulo-pendencias" titulo="Pendências">
                <Botao
                  tamanho="sm"
                  aria-label="Hoje não: esconder as pendências até amanhã"
                  onClick={() => {
                    gravarAdiadas(projeto.projeto.id);
                    setAdiadas(true);
                  }}
                >
                  Hoje não
                </Botao>
              </TopoCartao>
              <ul className="divide-y divide-borda">
                {pendencias.map((pendencia) => {
                  const texto = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold leading-snug text-tinta">{pendencia.nome}</span>
                        <span className="block text-[13px] text-tinta-auxiliar">{pendencia.detalhe}</span>
                      </span>
                      <Seta />
                    </>
                  );
                  return (
                    <li key={pendencia.chave}>
                      {pendencia.href ? (
                        <Link href={pendencia.href} prefetch={false} className={cn(CLASSE_LINHA, "min-h-[3.75rem] py-2.5")}>
                          {texto}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={pendencia.aoTocar}
                          className={cn(CLASSE_LINHA, "min-h-[3.75rem] py-2.5")}
                        >
                          {texto}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        <section aria-labelledby="titulo-turmas" className="overflow-hidden rounded-lg border border-borda bg-painel">
          <TopoCartao id="titulo-turmas" titulo="Turmas">
            <Link href={rotaGrade} prefetch={false} onClick={() => abrirGrade()} className={classeBotao("secundario", "sm")}>
              Ver a grade
              <ChevronRight aria-hidden="true" size={16} />
            </Link>
          </TopoCartao>
          <ul className="grid grid-cols-2 gap-px bg-borda">
            {situacao.turmas.map((turma, indice) => (
              <li
                key={turma.idTurma}
                className={cn(
                  "flex bg-painel",
                  indice === situacao.turmas.length - 1 && situacao.turmas.length % 2 === 1 && "col-span-2",
                )}
              >
                <Link
                  href={rotaGrade}
                  prefetch={false}
                  onClick={() => abrirGrade(turma.idTurma)}
                  className={cn(CLASSE_LINHA, "min-h-12 flex-wrap justify-between gap-x-2 gap-y-1 py-2 pr-3")}
                >
                  <span className="min-w-0 break-words text-[15px] font-semibold leading-snug text-tinta">
                    {turma.nome}
                  </span>
                  {turma.aulasPrevistas === 0 ? (
                    <Etiqueta variante="atencao">sem aulas</Etiqueta>
                  ) : situacao.estado === "em_montagem" && turma.faltam > 0 ? (
                    <Etiqueta variante="atencao" className="shrink-0 tabular-nums">
                      {turma.faltam === 1 ? "falta 1" : `faltam ${turma.faltam}`}
                    </Etiqueta>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {editando ? (
        <DialogoProjeto projeto={projeto} aoFechar={() => setEditando(false)} />
      ) : null}
    </div>
  );
}

function DialogoProjeto({ projeto, aoFechar }: EditorProps) {
  const [nome, setNome] = useState(projeto.projeto.nomeEscola);
  const [ano, setAno] = useState(projeto.projeto.anoLetivo);
  const { erro, concluir } = useEdicaoNoDialogo(aoFechar);
  return (
    <Dialogo
      aoFechar={aoFechar}
      titulo="Editar projeto"
      largura="sm"
      erro={erro}
      bloqueado={!nome.trim()}
      aoConfirmar={() =>
        concluir((rascunho) => {
          rascunho.projeto.nomeEscola = nome.trim();
          rascunho.projeto.anoLetivo = ano;
        })
      }
    >
      <div className="flex flex-col gap-3">
        <Campo id="projeto-nome" rotulo="Nome da escola">
          <Entrada id="projeto-nome" value={nome} maxLength={160} onChange={(evento) => setNome(evento.target.value)} />
        </Campo>
        <Campo id="projeto-ano" rotulo="Ano letivo">
          <EntradaNumerica id="projeto-ano" minimo={2000} maximo={2100} valor={ano} aoMudarValor={setAno} />
        </Campo>
      </div>
    </Dialogo>
  );
}

function TopoCartao({ id, titulo, children }: { id: string; titulo: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-borda py-1.5 pl-4 pr-3">
      <h2 id={id} className="text-[17px] font-semibold tracking-tight text-tinta">
        {titulo}
      </h2>
      {children}
    </div>
  );
}
