"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, GitCompareArrows, Pencil } from "lucide-react";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { calcularProntidao } from "../dominio/prontidao";
import { resumirSituacaoGrade, type EstadoSituacao, type SituacaoGrade } from "../dominio/situacao";
import { contar } from "../dominio/utilidades";
import { LIMITE_EDICOES_BACKUP, useArmazenamentoProjeto } from "../estado/armazenamento";
import { useInterfaceGrade } from "../estado/interface-grade";
import { salvarBackupProjetoAtivo } from "../servicos/backup-projeto";
import { rotaDaEtapa } from "./menu-projeto";
import { useAviso } from "./ui/aviso";
import { Botao } from "./ui/botao";
import { Dialogo } from "./ui/dialogo";
import { Campo, Entrada } from "./ui/entrada";
import { Etiqueta } from "./ui/etiqueta";
import { useMidia } from "./ui/midia";
import { cn } from "./ui/utilitarios";

const CHAVE_ADIADAS = "geratable:pendencias-adiadas";

const ROTULO_ESTADO: Record<EstadoSituacao, string> = {
  sem_matriz: "Cadastros em preparo",
  sem_grade: "Pronta para otimizar",
  inviavel: "Cenário inviável",
  em_montagem: "Em montagem",
  completa: "Completa",
};

const CLASSE_LINHA =
  "flex w-full items-center gap-3 px-4 text-left hover:bg-papel active:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco";

const CLASSE_CAPSULA =
  "inline-flex h-10 items-center gap-1.5 rounded-full bg-secundaria px-4 text-sm font-semibold text-tinta hover:bg-borda focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-11";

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
        <circle cx="39" cy="39" r={raio} fill="none" stroke="var(--cor-secundaria)" strokeWidth="4" />
        {percentual > 0 ? (
          <circle
            cx="39"
            cy="39"
            r={raio}
            fill="none"
            stroke="var(--cor-marca)"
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

function descreverPendentes(projeto: ProjetoGrade, situacao: SituacaoGrade): string {
  const todas = situacao.pendentes.map((pendente) => {
    const evento = projeto.matrizCurricular.find((e) => e.id === pendente.idEvento);
    const disciplina = projeto.entidades.disciplinas.find((d) => d.id === evento?.idDisciplina)?.nome ?? "Aula";
    const turma = projeto.entidades.turmas.find((t) => t.id === evento?.idTurmas[0])?.nome;
    return turma ? `${disciplina} no ${turma}` : disciplina;
  });
  const descricoes = [...new Set(todas)];
  if (descricoes.length <= 3) return new Intl.ListFormat("pt-BR").format(descricoes);
  return `${descricoes.slice(0, 2).join(", ")} e mais ${descricoes.length - 2}`;
}

interface Proximo {
  nome: string;
  detalhe: string;
  href: string;
  etiqueta?: string;
  aoAbrir?: () => void;
}

export function InicioProjeto() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  if (!projeto) return null;
  return <Conteudo key={projeto.projeto.id} projeto={projeto} />;
}

function Conteudo({ projeto }: { projeto: ProjetoGrade }) {
  const idCenarioAtivo = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const bancadaVisivelNaGrade = useMidia("(width >= 80rem)");
  const [adiadas, setAdiadas] = useState(() => lerAdiadas(projeto.projeto.id));
  const [nomeEditado, setNomeEditado] = useState<string | null>(null);
  const { aviso, avisar } = useAviso();

  const cenario = projeto.cenarios.find((c) => c.id === idCenarioAtivo) ?? projeto.cenarios[0];
  const situacao = useMemo(() => resumirSituacaoGrade(projeto, cenario?.id ?? null), [projeto, cenario]);
  const etapas = useMemo(
    () => calcularProntidao(projeto).etapas.filter((etapa) => etapa.estado !== "verde"),
    [projeto],
  );
  const bloqueio = etapas.find((etapa) => etapa.estado === "vermelho");

  const proximo: Proximo = (() => {
    if (situacao.estado === "sem_matriz" || (situacao.estado === "sem_grade" && bloqueio)) {
      const etapa = bloqueio ?? etapas[0];
      return {
        nome: etapa ? `Completar ${etapa.titulo.toLocaleLowerCase("pt-BR")}` : "Montar a matriz curricular",
        detalhe: etapa?.resumo ?? "Defina quantas aulas cada turma tem por semana.",
        href: etapa ? rotaDaEtapa(etapa.chave) : rotaDaEtapa("matriz"),
      };
    }
    if (situacao.estado === "sem_grade") {
      return {
        nome: "Otimizar a grade",
        detalhe: `${contar(situacao.aulasPrevistas, "aula espera", "aulas esperam")} um horário.`,
        href: "/projeto/grade",
      };
    }
    if (situacao.estado === "inviavel") {
      return {
        nome: "Resolver os conflitos",
        detalhe: "As regras e os dados atuais não admitem nenhuma grade.",
        href: "/projeto/grade",
      };
    }
    if (situacao.estado === "em_montagem") {
      return {
        nome: `Encaixar ${contar(situacao.faltam, "aula", "aulas")}`,
        etiqueta: "na bancada",
        detalhe: descreverPendentes(projeto, situacao),
        href: "/projeto/grade",
        aoAbrir: () => {
          if (!bancadaVisivelNaGrade) useInterfaceGrade.getState().abrirBancada(true);
        },
      };
    }
    return {
      nome: "Exportar os horários",
      detalhe: "PDF por turma, professor ou sala, e planilha Excel.",
      href: "/projeto/exportar",
    };
  })();

  const salvarBackup = async () => {
    const resultado = await salvarBackupProjetoAtivo();
    if (resultado.tipo === "erro") avisar("erro", resultado.mensagem);
    else if (resultado.tipo === "salvo") avisar("sucesso", `Backup salvo: ${resultado.nomeArquivo}`);
  };

  const pendencias: { chave: string; nome: string; detalhe: string; href?: string; aoTocar?: () => void }[] = [];
  if (edicoesSemBackup >= LIMITE_EDICOES_BACKUP) {
    pendencias.push({
      chave: "backup",
      nome: "Salvar o backup",
      detalhe: `${contar(edicoesSemBackup, "alteração existe", "alterações existem")} só neste aparelho`,
      aoTocar: () => void salvarBackup(),
    });
  }
  for (const etapa of etapas) {
    pendencias.push({ chave: etapa.chave, nome: etapa.titulo, detalhe: etapa.resumo, href: rotaDaEtapa(etapa.chave) });
  }

  const confirmarNome = (evento: FormEvent) => {
    evento.preventDefault();
    const limpo = nomeEditado?.trim();
    if (!limpo) return;
    if (limpo !== projeto.projeto.nomeEscola) useArmazenamentoProjeto.getState().renomearProjeto(limpo);
    setNomeEditado(null);
  };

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
          aria-label="Editar nome do projeto"
          title="Editar nome do projeto"
          onClick={() => setNomeEditado(projeto.projeto.nomeEscola)}
        >
          <Pencil aria-hidden="true" size={16} />
        </Botao>
      </div>

      {aviso}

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
                  {ROTULO_ESTADO[situacao.estado]}
                </span>
                <span className="text-[1.45rem] font-bold leading-tight tracking-tight tabular-nums text-tinta">
                  {situacao.aulasNaGrade} de {contar(situacao.aulasPrevistas, "aula", "aulas")}
                </span>
                {cenario ? (
                  <span className="flex max-w-full items-center gap-1.5 text-sm text-tinta-secundaria">
                    <GitCompareArrows aria-hidden="true" size={16} />
                    <span className="min-w-0 truncate">{cenario.nome}</span>
                  </span>
                ) : null}
              </div>
              <Anel percentual={situacao.percentual} />
            </div>
            <Link
              href={proximo.href}
              prefetch={false}
              onClick={proximo.aoAbrir}
              className="flex min-h-[4.75rem] items-center gap-3 border-t border-borda bg-marca-tinta px-4 py-3 hover:bg-borda/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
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
                <span className="text-[13px] text-tinta-secundaria">{proximo.detalhe}</span>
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
                <button
                  type="button"
                  onClick={() => {
                    gravarAdiadas(projeto.projeto.id);
                    setAdiadas(true);
                  }}
                  aria-label="Hoje não: esconder as pendências até amanhã"
                  className={CLASSE_CAPSULA}
                >
                  Hoje não
                </button>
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
            <Link href="/projeto/grade" prefetch={false} className={CLASSE_CAPSULA}>
              Ver a grade
              <ChevronRight aria-hidden="true" size={16} />
            </Link>
          </TopoCartao>
          {situacao.turmas.length === 0 ? (
            <p className="p-4 text-sm text-tinta-secundaria">
              Nenhuma turma cadastrada.{" "}
              <Link href={rotaDaEtapa("turmas")} prefetch={false} className="font-semibold text-marca-texto underline">
                Cadastrar turmas
              </Link>
            </p>
          ) : (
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
                    href="/projeto/grade"
                    prefetch={false}
                    onClick={() => useInterfaceGrade.getState().irPara({ visao: "turma", idTurma: turma.idTurma })}
                    className={cn(CLASSE_LINHA, "min-h-[3.75rem] flex-wrap justify-between gap-x-2 gap-y-1 py-2 pr-3")}
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-[15px] font-semibold leading-snug text-tinta">
                        {turma.nome}
                      </span>
                      <span className="block text-[13px] tabular-nums text-tinta-auxiliar">
                        {contar(turma.aulasPrevistas, "aula", "aulas")}
                      </span>
                    </span>
                    {situacao.estado === "em_montagem" && turma.faltam > 0 ? (
                      <Etiqueta variante="atencao" className="shrink-0 tabular-nums">
                        {turma.faltam === 1 ? "falta 1" : `faltam ${turma.faltam}`}
                      </Etiqueta>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Dialogo
        aberto={nomeEditado !== null}
        aoMudarAberto={(aberto) => {
          if (!aberto) setNomeEditado(null);
        }}
        titulo="Nome do projeto"
        descricao="Aparece no menu, na lista de projetos e nos arquivos exportados."
        largura="sm"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setNomeEditado(null)}>
              Cancelar
            </Botao>
            <Botao variante="primario" type="submit" form="form-nome-projeto" disabled={!nomeEditado?.trim()}>
              Salvar nome
            </Botao>
          </>
        }
      >
        <form id="form-nome-projeto" onSubmit={confirmarNome}>
          <Campo id="nome-projeto-ativo" rotulo="Nome da escola ou do projeto" obrigatorio>
            <Entrada
              id="nome-projeto-ativo"
              value={nomeEditado ?? ""}
              maxLength={160}
              onChange={(evento) => setNomeEditado(evento.target.value)}
            />
          </Campo>
        </form>
      </Dialogo>
    </div>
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
