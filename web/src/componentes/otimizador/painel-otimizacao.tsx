"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Square, WifiOff } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { contar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import {
  otimizacaoEmAndamento,
  pararOtimizacao,
  retomarOtimizacao,
  useOtimizacao,
  type EstadoExecucaoOtimizacao,
} from "../../estado/otimizacao";
import type { ErroOtimizacao, EventoOtimizacao, OrigemOtimizacao } from "../../servicos/cliente-otimizacao";
import { Botao } from "../ui/botao";
import { Gaveta } from "../ui/gaveta";
import type { PontoConvergencia } from "./grafico-convergencia";

const GraficoConvergencia = dynamic(
  () => import("./grafico-convergencia").then((modulo) => modulo.GraficoConvergencia),
  { ssr: false, loading: () => <div className="h-64 rounded-lg border border-borda bg-papel" /> },
);

const ROTULOS: Readonly<Record<EstadoExecucaoOtimizacao, string>> = {
  ocioso: "",
  criando: "Preparando",
  enfileirada: "Na fila",
  executando: "Executando",
  cancelando: "Parando",
  concluida: "Concluída",
  cancelada: "Cancelada",
  erro: "Interrompida",
};

const PROBLEMAS_A_VISTA = 4;

/** A primeira grade pode chegar antes de o motor conhecer o limite inferior: sem ele, não há o que comparar. */
function temLimite(evento: EventoOtimizacao): evento is EventoOtimizacao & PontoConvergencia {
  return evento.melhorLimite !== undefined && evento.folgaRelativa !== undefined;
}

/** Segundos desde um instante, contados enquanto estão na tela. */
function useSegundosDesde(instante: number): number {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(relogio);
  }, []);
  return Math.max(0, Math.floor((agora - instante) / 1000));
}

function TempoDecorrido({ desde }: { desde: number }) {
  const segundos = useSegundosDesde(desde);
  return (
    <p>
      <span className="sr-only">Tempo decorrido: </span>
      {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, "0")}
    </p>
  );
}

function TempoDeEspera({ segundos }: { segundos: number }) {
  const [inicio] = useState(Date.now);
  const restantes = segundos - useSegundosDesde(inicio);
  return restantes > 0 ? <p className="mt-1 font-medium tabular-nums">Tente de novo em {restantes} s.</p> : null;
}

/** De qual projeto e cenário ela é, quando há mais de um a que poderia pertencer. */
function deOnde(origem: OrigemOtimizacao, projeto: ProjetoGrade | null): string | undefined {
  if (origem.idProjeto !== projeto?.projeto.id) return `${origem.nomeEscola}, ${origem.nomeCenario}`;
  return projeto.cenarios.length > 1 ? origem.nomeCenario : undefined;
}

/** O que há a contar em cada situação: o lugar na fila, a melhor grade até agora ou a falta dela. */
function descrever(
  estado: EstadoExecucaoOtimizacao,
  melhor: EventoOtimizacao | undefined,
  eventos: readonly EventoOtimizacao[],
): string | null {
  if (melhor) {
    const { numeroSolucao = 0, janelasTotais } = melhor;
    const encontradas = contar(numeroSolucao, "grade encontrada", "grades encontradas");
    if (janelasTotais === undefined) return encontradas;
    return `${encontradas}, ${contar(janelasTotais, "janela de professor", "janelas de professores")}`;
  }
  if (estado === "executando") return "Procurando a primeira grade";
  if (estado === "cancelada") return "Nenhuma grade encontrada";
  const fila = eventos.filter(({ posicaoFila }) => posicaoFila !== undefined).at(-1);
  if (estado !== "enfileirada" || !fila) return null;
  return `${fila.posicaoFila}º lugar, espera de cerca de ${fila.tempoEstimadoEsperaSegundos} s`;
}

function Situacao() {
  const { estado, origem, eventos, semContato } = useOtimizacao();
  // Sem origem, o servidor recusou o pedido e o erro já diz tudo.
  if (!origem) return null;
  const emAndamento = otimizacaoEmAndamento(estado);
  const melhor = eventos.filter(({ evento }) => evento === "progresso").at(-1);
  const etapa = emAndamento && melhor?.estagioPerturbacao ? `, etapa ${melhor.estagioPerturbacao} de 2` : "";
  return (
    <div className="text-[13px] tabular-nums text-tinta-secundaria">
      <div className="flex items-baseline justify-between gap-3">
        <p role="status" className="text-base font-semibold text-tinta">
          {ROTULOS[estado]}
          {etapa}
        </p>
        {emAndamento ? <TempoDecorrido desde={origem.criadoEm} /> : null}
      </div>
      <p className="mt-0.5 empty:hidden">{descrever(estado, melhor, eventos)}</p>
      {emAndamento && semContato ? (
        <p className="mt-1.5 flex items-center gap-1.5 font-medium text-atencao-texto">
          <WifiOff aria-hidden="true" size={14} />
          Sem contato com o servidor. Tentando de novo.
        </p>
      ) : null}
    </div>
  );
}

function Falha({ erro: { message, problemas, esperaSegundos } }: { erro: ErroOtimizacao }) {
  return (
    <div role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo p-3 text-xs text-erro-texto">
      <p className="flex items-start gap-1.5 font-semibold">
        <AlertTriangle aria-hidden="true" size={15} className="shrink-0" />
        {message}
      </p>
      {problemas.length > 0 ? (
        <ul className="mt-1.5 list-inside list-disc">
          {problemas.slice(0, PROBLEMAS_A_VISTA).map((problema) => (
            <li key={problema}>{problema}</li>
          ))}
          {/* Sem contar quantos: o servidor também corta a lista que envia. */}
          {problemas.length > PROBLEMAS_A_VISTA ? <li>e outros</li> : null}
        </ul>
      ) : null}
      {esperaSegundos ? <TempoDeEspera segundos={esperaSegundos} /> : null}
    </div>
  );
}

export function PainelOtimizacao() {
  const aberto = useInterfaceGrade((s) => s.painelOtimizadorAberto);
  const { estado, origem, eventos, erro } = useOtimizacao();
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const pontos = eventos.filter(temLimite);

  // Em segundo plano, o celular corta a conexão sem avisar a página: ao voltar para ela, o acompanhamento recomeça.
  useEffect(() => {
    const retomar = () => {
      if (document.visibilityState === "visible") void retomarOtimizacao();
    };
    retomar();
    document.addEventListener("visibilitychange", retomar);
    return () => document.removeEventListener("visibilitychange", retomar);
  }, []);

  return (
    <Gaveta
      aberto={aberto && estado !== "ocioso"}
      aoFechar={() => useInterfaceGrade.setState({ painelOtimizadorAberto: false })}
      titulo="Otimização"
      descricao={origem ? deOnde(origem, projeto) : undefined}
    >
      <div className="flex flex-col gap-4" data-estado-otimizacao={estado} data-pontos={pontos.length}>
        <Situacao />
        {pontos.length > 0 ? <GraficoConvergencia pontos={pontos} /> : null}
        {erro ? <Falha erro={erro} /> : null}
        {estado === "enfileirada" || estado === "executando" ? (
          <Botao variante="perigo" className="h-11 w-full" onClick={() => void pararOtimizacao()}>
            <Square aria-hidden="true" size={15} />
            Parar e Usar Melhor Grade
          </Botao>
        ) : null}
      </div>
    </Gaveta>
  );
}
