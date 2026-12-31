"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Square, WifiOff } from "lucide-react";
import { contar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { otimizacaoEmAndamento, useOtimizacao, type EstadoExecucaoOtimizacao } from "../../estado/otimizacao";
import { Botao } from "../ui/botao";
import { Gaveta } from "../ui/gaveta";

const GraficoConvergencia = dynamic(
  () => import("./grafico-convergencia").then((modulo) => modulo.GraficoConvergencia),
  { ssr: false, loading: () => <div className="h-64 rounded-lg border border-borda bg-papel" /> },
);

const ROTULOS_ESTADO: Record<EstadoExecucaoOtimizacao, string> = {
  ocioso: "Nenhuma otimização em andamento",
  criando: "Preparando",
  enfileirada: "Na fila",
  executando: "Executando",
  cancelando: "Parando",
  concluida: "Concluída",
  cancelada: "Cancelada",
  erro: "Interrompida",
};

const PROBLEMAS_A_VISTA = 4;

function formatarSegundos(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function ContagemRegressiva({ segundos }: { segundos: number }) {
  const [restantes, setRestantes] = useState(segundos);
  useEffect(() => {
    if (segundos <= 0) return;
    const timer = window.setInterval(() => {
      setRestantes((valor) => (valor > 0 ? valor - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [segundos]);
  if (restantes <= 0) return null;
  return <p className="mt-1 font-medium tabular-nums">Tente de novo em {restantes} s.</p>;
}

export function PainelOtimizacao() {
  const aberto = useInterfaceGrade((s) => s.painelOtimizadorAberto);
  const abrirPainel = useInterfaceGrade((s) => s.abrirPainelOtimizador);
  const estado = useOtimizacao((s) => s.estado);
  const terminal = useOtimizacao((s) => s.terminal);
  const acompanhamento = useOtimizacao((s) => s.acompanhamento);
  const posicaoFila = useOtimizacao((s) => s.posicaoFila);
  const estimativa = useOtimizacao((s) => s.tempoEstimadoEsperaSegundos);
  const eventos = useOtimizacao((s) => s.eventos);
  const pontos = useOtimizacao((s) => s.pontos);
  const conexao = useOtimizacao((s) => s.conexao);
  const erro = useOtimizacao((s) => s.erro);
  const parar = useOtimizacao((s) => s.parar);
  const variosCenarios = useArmazenamentoProjeto((s) => (s.projetoAtivo?.cenarios.length ?? 0) > 1);
  const [agora, setAgora] = useState(() => Date.now());

  const naFila = estado === "criando" || estado === "enfileirada";
  const ativo = otimizacaoEmAndamento(estado);

  useEffect(() => {
    if (!ativo) return;
    const timer = window.setInterval(() => setAgora(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [ativo]);

  const progresso = [...eventos].reverse().find((evento) => evento.evento === "progresso");
  const situacao = [
    ROTULOS_ESTADO[estado],
    ativo && progresso?.estagioPerturbacao ? `etapa ${progresso.estagioPerturbacao} de 2` : null,
  ];
  const detalhes = naFila
    ? [
        posicaoFila !== null ? `${posicaoFila}º lugar` : null,
        estimativa !== null ? `espera de cerca de ${estimativa} s` : null,
      ]
    : [
        progresso?.numeroSolucao
          ? contar(progresso.numeroSolucao, "grade encontrada", "grades encontradas")
          : estado === "executando"
            ? "Procurando a primeira grade"
            : null,
        typeof progresso?.janelasTotais === "number"
          ? contar(progresso.janelasTotais, "janela de professor", "janelas de professores")
          : null,
      ];
  const falhaDaRede =
    !ativo || erro
      ? null
      : conexao === "offline"
        ? "Sem internet. O acompanhamento volta com a conexão."
        : conexao === "reconectando"
          ? "Reconectando"
          : null;

  return (
    <Gaveta
      aberto={aberto}
      aoMudarAberto={abrirPainel}
      titulo="Otimização"
      {...(variosCenarios && acompanhamento ? { descricao: acompanhamento.nomeCenario } : {})}
    >
      <div className="flex flex-col gap-4" data-estado-otimizacao={estado} data-pontos={pontos.length}>
        {terminal === "offline" ? null : (
          <div className="text-[13px] tabular-nums text-tinta-secundaria">
            <div className="flex items-baseline justify-between gap-3">
              <p role="status" className="text-base font-semibold text-tinta">
                {situacao.filter(Boolean).join(", ")}
              </p>
              {acompanhamento ? (
                <p>
                  <span className="sr-only">Tempo decorrido: </span>
                  {formatarSegundos(agora - acompanhamento.iniciadoEm)}
                </p>
              ) : null}
            </div>
            <p className="mt-0.5 empty:hidden">{detalhes.filter(Boolean).join(", ")}</p>
            {falhaDaRede ? (
              <p className="mt-1.5 flex items-center gap-1.5 font-medium text-atencao-texto">
                <WifiOff aria-hidden="true" size={14} />
                {falhaDaRede}
              </p>
            ) : null}
          </div>
        )}

        {pontos.length > 0 ? <GraficoConvergencia pontos={pontos} /> : null}

        {erro ? (
          <div role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo p-3 text-xs text-erro-texto">
            <p className="flex items-start gap-1.5 font-semibold">
              <AlertTriangle aria-hidden="true" size={15} className="shrink-0" />
              {erro.mensagem}
            </p>
            {erro.problemas.length > 0 ? (
              <ul className="mt-1.5 list-inside list-disc">
                {erro.problemas.slice(0, PROBLEMAS_A_VISTA).map((problema) => (
                  <li key={problema}>{problema}</li>
                ))}
                {/* Sem contar quantos: o servidor também corta a lista que envia. */}
                {erro.problemas.length > PROBLEMAS_A_VISTA ? <li>e outros</li> : null}
              </ul>
            ) : null}
            {erro.retryAfterSegundos ? (
              <ContagemRegressiva
                key={`${erro.mensagem}:${erro.retryAfterSegundos}`}
                segundos={erro.retryAfterSegundos}
              />
            ) : null}
          </div>
        ) : null}

        {ativo && estado !== "cancelando" ? (
          <Botao variante="perigo" className="h-11 w-full" onClick={() => void parar()}>
            <Square aria-hidden="true" size={15} />
            Parar e Usar Melhor Grade
          </Botao>
        ) : null}
      </div>
    </Gaveta>
  );
}
