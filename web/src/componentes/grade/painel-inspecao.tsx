"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRightLeft,
  Clock3,
  ExternalLink,
  Lock,
  MapPin,
  Unlock,
  Users,
} from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { enriquecerDiferencaPerturbacao } from "../../dominio/cenarios";
import {
  alternarTravaAlocacao,
  aplicarTravaEmLote,
  calcularMapaViabilidadeDaAlocacao,
  forcarAlocacaoBloco,
  moverBloco,
  retirarBlocoParaBancada,
  type ResultadoOperacaoGrade,
} from "../../dominio/grade";
import { obterBlocoDaAlocacao } from "../../dominio/gradeBlocos";
import { inspecionarAlocacao } from "../../dominio/gradeAnalise";
import { nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { aplicarNaGrade, gravarOperacao } from "../edicao";
import { Botao } from "../ui/botao";
import { Etiqueta } from "../ui/etiqueta";
import { SeletorDestino } from "./seletor-destino";

export interface PainelInspecaoProps {
  projeto: ProjetoGrade;
  idCenario: string;
  idAlocacao: string;
  idSalaAlvo?: string;
  aoFechar?: () => void;
}

export function PainelInspecao({
  projeto,
  idCenario,
  idAlocacao,
  idSalaAlvo,
  aoFechar,
}: PainelInspecaoProps) {
  const inspecao = inspecionarAlocacao(projeto, idCenario, idAlocacao);
  const [modoMover, setModoMover] = useState(false);
  const [mapa, setMapa] = useState<ResultadoSlotViabilidade[] | null>(null);
  const [erroLocal, setErroLocal] = useState<{ texto: string } | null>(null);
  const [retornoLote, setRetornoLote] = useState<ReturnType<typeof gravarOperacao> | null>(null);
  const [aguardando, setAguardando] = useState(false);
  const [voltouDoMapa, setVoltouDoMapa] = useState(false);
  const alerta = useRef<HTMLParagraphElement>(null);

  // O botão que falhou pode estar no fim de uma lista longa: a gaveta rola até a explicação.
  useEffect(() => {
    if (erroLocal) alerta.current?.scrollIntoView({ block: "nearest" });
  }, [erroLocal]);

  if (!inspecao) {
    return (
      <p className="rounded-md border border-dashed border-borda bg-papel p-3 text-sm text-tinta-secundaria">
        Esta aula não está mais alocada na grade atual.
      </p>
    );
  }
  const { detalhe, conflitos, itensViolados, travada } = inspecao;
  const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, projeto.cenarios.find((c) => c.id === idCenario)?.resultado?.alocacoes ?? [], idAlocacao);
  const turno = projeto.calendario.turnos.find((t) => t.id === detalhe.idTurno);
  const tempo = turno?.tempos.find((t) => t.indice === detalhe.indiceTempo);
  const alteracoes = enriquecerDiferencaPerturbacao(projeto, idCenario).alteracoes;
  const alteracao = alteracoes.find(
    (alt) =>
      alt.idEvento === detalhe.idEvento &&
      alt.destino.dia === detalhe.dia &&
      alt.destino.idTurno === detalhe.idTurno &&
      alt.destino.indiceTempo === detalhe.indiceTempo,
  );

  const aplicarResultado = (resultado: ResultadoOperacaoGrade): boolean => {
    const motivo = aplicarNaGrade(resultado);
    setRetornoLote(null);
    setErroLocal(motivo === null ? null : { texto: motivo });
    return motivo === null;
  };

  const alternarTrava = () => {
    aplicarResultado(alternarTravaAlocacao(projeto, idCenario, idAlocacao));
  };

  const enviarParaBancada = () => {
    if (aplicarResultado(retirarBlocoParaBancada(projeto, idCenario, idAlocacao))) aoFechar?.();
  };

  const entrarModoMover = () => {
    if (mapa === null) {
      const calculado = calcularMapaViabilidadeDaAlocacao(projeto, idCenario, idAlocacao, idSalaAlvo);
      if (!calculado.ok) {
        setErroLocal({ texto: calculado.motivo });
        return;
      }
      setMapa(calculado.mapa);
    }
    setErroLocal(null);
    setModoMover(true);
  };

  const concluirMovimento = (resultado: ResultadoOperacaoGrade) => {
    if (!aplicarResultado(resultado)) return;
    setModoMover(false);
    aoFechar?.();
  };

  const escolherDestino = (destino: { dia: number; idTurno: string; indiceTempo: number; idSala?: string }) => {
    setAguardando(true);
    const resultado = moverBloco(projeto, idCenario, idAlocacao, destino);
    setAguardando(false);
    concluirMovimento(resultado);
  };

  const forcarDestino = (destino: { dia: number; idTurno: string; indiceTempo: number; idSala?: string }) => {
    setAguardando(true);
    const resultado = forcarAlocacaoBloco(projeto, idCenario, idAlocacao, destino);
    setAguardando(false);
    concluirMovimento(resultado);
  };

  const aplicarLote = (escopo: Parameters<typeof aplicarTravaEmLote>[2], travar: boolean) => {
    setRetornoLote(gravarOperacao(aplicarTravaEmLote(projeto, idCenario, escopo, travar)));
  };

  const irPara = (visao: "turma" | "professor" | "sala", id: string) => {
    useInterfaceGrade.getState().irPara({
      visao,
      ...(visao === "turma" ? { idTurma: id } : {}),
      ...(visao === "professor" ? { idProfessor: id } : {}),
      ...(visao === "sala" ? { idSala: id } : {}),
      destaque: {
        dia: detalhe.dia,
        idTurno: detalhe.idTurno,
        indiceTempo: detalhe.indiceTempo,
        idAlocacao,
        origem: "jump",
      },
    });
    aoFechar?.();
  };

  if (modoMover && mapa) {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          autoFocus
          onClick={() => {
            setErroLocal(null);
            setVoltouDoMapa(true);
            setModoMover(false);
          }}
          className="inline-flex h-10 w-fit items-center gap-1.5 rounded-md border border-borda-controle bg-painel px-2.5 text-xs font-medium text-tinta hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Voltar aos detalhes
        </button>
        <div className="rounded-md border border-borda bg-papel p-2.5">
          <p className="text-sm font-semibold text-tinta">{detalhe.nomeDisciplina}</p>
          <p className="text-xs text-tinta-secundaria">
            {detalhe.nomesTurmas.join(", ")} · {detalhe.nomesProfessores.join(", ")}
          </p>
        </div>
        {erroLocal ? (
          <p
            ref={alerta}
            role="alert"
            className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto"
          >
            {erroLocal.texto}
          </p>
        ) : null}
        <SeletorDestino
          projeto={projeto}
          mapa={mapa}
          slotAtual={{ dia: detalhe.dia, idTurno: detalhe.idTurno, indiceTempo: detalhe.indiceTempo }}
          {...(idSalaAlvo ? { idSalaAlvo } : {})}
          aoEscolher={escolherDestino}
          aoForcar={forcarDestino}
        />
        {aguardando ? <p className="text-xs text-tinta-secundaria">Aplicando…</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-md border border-borda bg-papel p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">Aula selecionada</p>
        <p className="mt-1 text-base font-semibold text-tinta">{detalhe.nomeDisciplina}</p>
        <p className="mt-0.5 flex items-start gap-1.5 text-xs text-tinta-secundaria">
          <Clock3 aria-hidden="true" size={13} className="mt-px" />
          <span className="min-w-0">
            {nomeDiaSemanaCompleto(detalhe.dia)}, {tempo?.rotulo ?? `${detalhe.indiceTempo + 1}º tempo`} · {turno?.nome ?? detalhe.idTurno}
          </span>
        </p>
        <p className="mt-0.5 flex items-start gap-1.5 text-xs text-tinta-secundaria">
          <MapPin aria-hidden="true" size={13} className="mt-px" />
          <span className="min-w-0">
            {detalhe.nomeSala} · {detalhe.quantidadeAlunos} alunos
            {detalhe.capacidadeSala !== undefined ? ` / ${detalhe.capacidadeSala} lugares` : ""}
          </span>
        </p>
        <p className="mt-0.5 flex items-start gap-1.5 text-xs text-tinta-secundaria">
          <Users aria-hidden="true" size={13} className="mt-px" />
          <span className="min-w-0">
            {detalhe.nomesTurmas.join(", ")} · {detalhe.nomesProfessores.join(", ")}
          </span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {travada ? (
            <Etiqueta variante="info">
              <Lock aria-hidden="true" size={12} />
              Travada
            </Etiqueta>
          ) : (
            <Etiqueta variante="neutra">Sem trava</Etiqueta>
          )}
          {bloco && bloco.tamanho > 1 ? (
            <Etiqueta variante="marca">Bloco de {bloco.tamanho} tempos</Etiqueta>
          ) : null}
          {alteracao ? (
            <Etiqueta variante="atencao">
              <ArrowRightLeft aria-hidden="true" size={12} />
              Movida de {alteracao.origemResumo}
            </Etiqueta>
          ) : null}
        </div>
      </div>

      {erroLocal ? (
        <p
          ref={alerta}
          role="alert"
          className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto"
        >
          {erroLocal.texto}
        </p>
      ) : null}

      {conflitos.length > 0 ? (
        <div className="rounded-md border border-erro-texto/40 bg-erro-fundo p-2.5 text-xs text-erro-texto">
          <p className="font-semibold">Conflitos e alertas desta aula</p>
          <ul className="mt-1 list-inside list-disc">
            {conflitos.map((conflito) => (
              <li key={`${conflito.tipo}:${conflito.descricao}`}>{conflito.descricao}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-xs text-valido-texto">
          Nenhum conflito local detectado nesta alocação.
        </p>
      )}

      {itensViolados.length > 0 ? (
        <div className="rounded-md border border-borda bg-painel p-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">
            Penalidades de auditoria no cenário
          </p>
          <ul className="mt-1.5 flex flex-col gap-1 text-xs text-tinta-secundaria">
            {itensViolados.map((item) => (
              <li key={item.id} className="flex justify-between gap-2">
                <span>{item.descricao}</span>
                <span className="shrink-0 tabular-nums text-tinta">{item.penalidade}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-2">
        <Botao
          variante="primario"
          autoFocus={voltouDoMapa}
          className="h-12 w-full justify-start"
          onClick={entrarModoMover}
        >
          <ArrowRightLeft aria-hidden="true" size={16} />
          Mover ou trocar de horário
        </Botao>
        <Botao variante="secundario" className="h-12 w-full justify-start" onClick={alternarTrava}>
          {travada ? <Unlock aria-hidden="true" size={16} /> : <Lock aria-hidden="true" size={16} />}
          {travada ? "Destravar aula" : "Travar aula"}
        </Botao>
        <Botao variante="secundario" className="h-12 w-full justify-start" onClick={enviarParaBancada}>
          Enviar bloco para a bancada
        </Botao>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">Ir para</h3>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {detalhe.idTurmas[0] ? (
            <Botao
              variante="secundario"
              className="h-11 justify-start"
              onClick={() => irPara("turma", detalhe.idTurmas[0]!)}
            >
              <ExternalLink aria-hidden="true" size={14} />
              Turma
            </Botao>
          ) : null}
          {detalhe.idProfessores[0] ? (
            <Botao
              variante="secundario"
              className="h-11 justify-start"
              onClick={() => irPara("professor", detalhe.idProfessores[0]!)}
            >
              <ExternalLink aria-hidden="true" size={14} />
              Professor
            </Botao>
          ) : null}
          {detalhe.idSala ? (
            <Botao
              variante="secundario"
              className="h-11 justify-start"
              onClick={() => irPara("sala", detalhe.idSala!)}
            >
              <ExternalLink aria-hidden="true" size={14} />
              Sala
            </Botao>
          ) : null}
        </div>
      </div>

      <div className="rounded-md border border-borda bg-papel p-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">Travas em lote</h3>
        <p className="mt-0.5 text-[11px] text-tinta-secundaria">
          Travar ou destravar todas as aulas de uma entidade ou de um dia inteiro em um único passo.
        </p>
        <div className="mt-2 flex flex-col gap-2">
          {detalhe.idTurmas[0] ? (
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-tinta">
                Turma {detalhe.nomesTurmas[0]}
              </span>
              <span className="flex gap-1.5">
                <Botao
                  tamanho="sm"
                  onClick={() => aplicarLote({ tipo: "turma", idTurma: detalhe.idTurmas[0]! }, true)}
                >
                  Travar turma
                </Botao>
                <Botao
                  tamanho="sm"
                  onClick={() => aplicarLote({ tipo: "turma", idTurma: detalhe.idTurmas[0]! }, false)}
                >
                  Destravar turma
                </Botao>
              </span>
            </div>
          ) : null}
          {detalhe.idProfessores[0] ? (
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-tinta">
                Professor {detalhe.nomesProfessores[0]}
              </span>
              <span className="flex gap-1.5">
                <Botao
                  tamanho="sm"
                  onClick={() => aplicarLote({ tipo: "professor", idProfessor: detalhe.idProfessores[0]! }, true)}
                >
                  Travar professor
                </Botao>
                <Botao
                  tamanho="sm"
                  onClick={() => aplicarLote({ tipo: "professor", idProfessor: detalhe.idProfessores[0]! }, false)}
                >
                  Destravar professor
                </Botao>
              </span>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-xs font-medium text-tinta">
              Dia {nomeDiaSemanaCompleto(detalhe.dia)}
            </span>
            <span className="flex gap-1.5">
              <Botao tamanho="sm" onClick={() => aplicarLote({ tipo: "dia", dia: detalhe.dia }, true)}>
                Travar dia
              </Botao>
              <Botao tamanho="sm" onClick={() => aplicarLote({ tipo: "dia", dia: detalhe.dia }, false)}>
                Destravar dia
              </Botao>
            </span>
          </div>
          {retornoLote ? (
            <p
              role={retornoLote.tipo === "erro" ? "alert" : "status"}
              className={
                retornoLote.tipo === "erro"
                  ? "text-xs font-medium text-erro-texto"
                  : "text-xs font-medium text-valido-texto"
              }
            >
              {retornoLote.texto}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
