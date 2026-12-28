"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Activity, AlertTriangle, Clock3, ListOrdered, Square, WifiOff } from "lucide-react";
import { Botao } from "../ui/botao";
import { Gaveta } from "../ui/gaveta";
import { Etiqueta } from "../ui/etiqueta";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { useOtimizacao } from "../../estado/otimizacao";

const GraficoConvergencia = dynamic(
  () => import("./grafico-convergencia").then((modulo) => modulo.GraficoConvergencia),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-44 items-center justify-center rounded-md border border-dashed border-borda bg-papel text-xs text-tinta-secundaria">
        Carregando gráfico de convergência…
      </div>
    ),
  },
);

const ROTULOS_ESTADO: Record<string, string> = {
  ocioso: "Ocioso",
  criando: "Preparando requisição",
  enfileirada: "Na fila",
  executando: "Executando",
  cancelando: "Solicitando parada graciosa",
  concluida: "Concluída",
  cancelada: "Cancelada",
  erro: "Interrompida",
};

function formatarSegundos(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutos = Math.floor(total / 60);
  const segundos = total % 60;
  return `${minutos}:${String(segundos).padStart(2, "0")}`;
}

function formatarNumero(valor: number): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(valor);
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
  return <p className="mt-2 font-medium tabular-nums">Nova tentativa sugerida em {restantes} s.</p>;
}

export function PainelOtimizacao() {
  const aberto = useInterfaceGrade((s) => s.painelOtimizadorAberto);
  const abrirPainel = useInterfaceGrade((s) => s.abrirPainelOtimizador);
  const estado = useOtimizacao((s) => s.estado);
  const acompanhamento = useOtimizacao((s) => s.acompanhamento);
  const posicaoFila = useOtimizacao((s) => s.posicaoFila);
  const estimativa = useOtimizacao((s) => s.tempoEstimadoEsperaSegundos);
  const eventos = useOtimizacao((s) => s.eventos);
  const pontos = useOtimizacao((s) => s.pontos);
  const conexao = useOtimizacao((s) => s.conexao);
  const erro = useOtimizacao((s) => s.erro);
  const parar = useOtimizacao((s) => s.parar);
  const [agora, setAgora] = useState(() => Date.now());

  const ativo = estado === "criando" || estado === "enfileirada" || estado === "executando" || estado === "cancelando";

  useEffect(() => {
    if (!ativo) return;
    const timer = window.setInterval(() => setAgora(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [ativo]);

  const ultimoProgresso = [...eventos].reverse().find((evento) => evento.evento === "progresso");
  const decorrido = acompanhamento ? Math.max(0, agora - acompanhamento.iniciadoEm) : 0;
  const conexaoRotulo =
    conexao === "offline"
      ? "Sem conexão — reconectando quando a rede voltar"
      : conexao === "reconectando"
        ? "Reconectando com Last-Event-ID…"
        : conexao === "conectado"
          ? "Conectado ao stream SSE"
          : null;

  return (
    <Gaveta
      aberto={aberto}
      aoMudarAberto={abrirPainel}
      titulo="Otimizador em tempo real"
      descricao={acompanhamento?.nomeCenario ?? "Acompanhe fila, progresso, convergência e parada graciosa."}
    >
      <div className="flex flex-col gap-4" data-estado-otimizacao={estado} data-pontos={pontos.length}>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-borda bg-papel p-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              <Activity aria-hidden="true" size={14} />
              Estado
            </p>
            <p className="mt-1 text-sm font-semibold text-tinta">{ROTULOS_ESTADO[estado] ?? estado}</p>
            {conexaoRotulo ? (
              <p className="mt-1 flex items-center gap-1 text-[11px] text-tinta-secundaria">
                {conexao === "offline" ? <WifiOff aria-hidden="true" size={12} /> : null}
                {conexaoRotulo}
              </p>
            ) : null}
          </div>
          <div className="rounded-md border border-borda bg-papel p-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              <Clock3 aria-hidden="true" size={14} />
              Tempo decorrido
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-tinta">{formatarSegundos(decorrido)}</p>
            {typeof ultimoProgresso?.tempoMs === "number" ? (
              <p className="mt-1 text-[11px] tabular-nums text-tinta-secundaria">
                Motor: {formatarSegundos(ultimoProgresso.tempoMs)} · {formatarNumero(ultimoProgresso.tempoMs)} ms
              </p>
            ) : null}
          </div>
          <div className="rounded-md border border-borda bg-papel p-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              <ListOrdered aria-hidden="true" size={14} />
              Fila
            </p>
            {estado === "enfileirada" || estado === "criando" ? (
              <p className="mt-1 text-sm font-semibold tabular-nums text-tinta">
                {posicaoFila !== null ? `${posicaoFila}º lugar` : "Preparando…"}
              </p>
            ) : (
              <p className="mt-1 text-sm font-semibold text-tinta">Fora da fila</p>
            )}
            {typeof estimativa === "number" && (estado === "enfileirada" || estado === "criando") ? (
              <p className="mt-1 text-[11px] text-tinta-secundaria">
                Espera estimada: {estimativa} s
              </p>
            ) : null}
          </div>
          <div className="rounded-md border border-borda bg-papel p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-tinta-secundaria">Soluções</p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-tinta">
              {ultimoProgresso?.numeroSolucao ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-tinta-secundaria">
              {pontos.length} ponto(s) no gráfico
            </p>
          </div>
        </div>

        {ultimoProgresso ? (
          <div className="grid grid-cols-3 gap-2 rounded-md border border-borda bg-painel p-3 text-sm">
            <div>
              <p className="text-[11px] font-medium text-tinta-secundaria">Objetivo atual</p>
              <p className="mt-0.5 font-semibold tabular-nums text-tinta">
                {typeof ultimoProgresso.objetivo === "number" ? formatarNumero(ultimoProgresso.objetivo) : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-tinta-secundaria">Melhor limite</p>
              <p className="mt-0.5 font-semibold tabular-nums text-tinta">
                {typeof ultimoProgresso.melhorLimite === "number" ? formatarNumero(ultimoProgresso.melhorLimite) : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-tinta-secundaria">Folga relativa</p>
              <p className="mt-0.5 font-semibold tabular-nums text-tinta">
                {typeof ultimoProgresso.folgaRelativa === "number"
                  ? `${formatarNumero(ultimoProgresso.folgaRelativa * 100)}%`
                  : "—"}
              </p>
            </div>
            {typeof ultimoProgresso.janelasTotais === "number" ? (
              <div className="col-span-3 flex flex-wrap items-center gap-1.5 border-t border-borda pt-2 text-xs text-tinta-secundaria">
                <Etiqueta variante="info" className="tabular-nums">
                  {ultimoProgresso.janelasTotais} janelas
                </Etiqueta>
                {typeof ultimoProgresso.estagioPerturbacao === "number" ? (
                  <Etiqueta variante="atencao" className="tabular-nums">
                    Estágio {ultimoProgresso.estagioPerturbacao} da perturbação
                  </Etiqueta>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-borda bg-papel px-3 py-2 text-xs text-tinta-secundaria">
            {ativo
              ? "Aguardando o primeiro relato de progresso do motor."
              : "Nenhum progresso registrado nesta sessão."}
          </p>
        )}

        <GraficoConvergencia pontos={pontos} />

        {erro ? (
          <div role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo p-3 text-xs text-erro-texto">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle aria-hidden="true" size={15} />
              {erro.mensagem}
            </p>
            {erro.problemas.length > 0 ? (
              <ul className="mt-1.5 list-inside list-disc">
                {erro.problemas.slice(0, 4).map((problema) => (
                  <li key={problema}>{problema}</li>
                ))}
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

        {ativo ? (
          <Botao
            variante="perigo"
            className="h-11 w-full"
            disabled={estado === "cancelando"}
            onClick={() => void parar()}
          >
            <Square aria-hidden="true" size={15} />
            {estado === "cancelando" ? "Parada solicitada…" : "Parar e Usar Melhor Grade"}
          </Botao>
        ) : null}
        <p className="text-[11px] text-tinta-secundaria">
          O token efêmero é enviado somente no cabeçalho HTTP e nunca aparece na URL do stream.
        </p>
      </div>
    </Gaveta>
  );
}
