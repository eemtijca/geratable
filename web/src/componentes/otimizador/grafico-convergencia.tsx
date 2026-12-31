"use client";

import type { EventoOtimizacao } from "../../servicos/cliente-otimizacao";
import { Rolagem } from "../ui/rolagem";

/** Uma grade encontrada, com o custo dela e o menor custo que ainda é possível. */
export type PontoConvergencia = Required<
  Pick<EventoOtimizacao, "tempoMs" | "numeroSolucao" | "objetivo" | "melhorLimite" | "folgaRelativa">
>;

const SERIES = [
  { campo: "objetivo", rotulo: "Custo", traco: "stroke-info-texto", marca: "fill-info-texto" },
  {
    campo: "melhorLimite",
    rotulo: "Limite inferior",
    traco: "stroke-valido-texto [stroke-dasharray:5_3]",
    marca: "fill-valido-texto",
  },
] as const;

const LARGURA = 360;
const ALTURA = 170;
const AREA = { esquerda: 52, direita: 352, topo: 10, base: 146 };

const formato = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const numero = (valor: number) => formato.format(valor);
const segundos = (ms: number) => `${numero(ms / 1000)} s`;
const porcento = (fracao: number) => `${numero(fracao * 100)}%`;

/** Leva um valor do intervalo dos dados para o da tela. */
function escala(de: number, ate: number, inicio: number, fim: number) {
  return (valor: number) => inicio + ((valor - de) / (ate - de || 1)) * (fim - inicio);
}

/** A legenda já traz os valores de agora. */
function Legenda({ ponto, comTracos }: { ponto: PontoConvergencia; comTracos: boolean }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-tinta-secundaria">
      {SERIES.map(({ campo, rotulo, traco }) => (
        <span key={campo} className="inline-flex items-center gap-1.5">
          {comTracos ? (
            <svg aria-hidden="true" width="16" height="2">
              <line x2="16" y1="1" y2="1" strokeWidth="2" className={traco} />
            </svg>
          ) : null}
          {rotulo} <strong className="font-semibold text-tinta">{numero(ponto[campo])}</strong>
        </span>
      ))}
      <span>
        Folga <strong className="font-semibold text-tinta">{porcento(ponto.folgaRelativa)}</strong>
      </span>
    </p>
  );
}

export function GraficoConvergencia({ pontos }: { pontos: readonly PontoConvergencia[] }) {
  const ultimo = pontos.at(-1);
  if (!ultimo) return null;
  // Um ponto só não faz curva: o gráfico repetiria os números da legenda.
  if (pontos.length === 1) return <Legenda ponto={ultimo} comTracos={false} />;

  const tempos = pontos.map(({ tempoMs }) => tempoMs);
  const custos = pontos.flatMap(({ objetivo, melhorLimite }) => [objetivo, melhorLimite]);
  const [inicio, fim] = [Math.min(...tempos), Math.max(...tempos)];
  const [menor, maior] = [Math.min(...custos), Math.max(...custos)];
  const x = escala(inicio, fim, AREA.esquerda, AREA.direita);
  const y = escala(menor, maior, AREA.base, AREA.topo);

  return (
    <figure className="rounded-lg border border-borda bg-painel p-2">
      <svg
        role="img"
        aria-label={`Custo das ${pontos.length} grades encontradas. A última, aos ${segundos(ultimo.tempoMs)}, tem custo ${numero(ultimo.objetivo)}, com limite inferior ${numero(ultimo.melhorLimite)}.`}
        viewBox={`0 0 ${LARGURA} ${ALTURA}`}
        className="mx-auto w-full max-w-md fill-tinta-secundaria text-[10px]"
      >
        {/* Os eixos vão do menor ao maior valor que existe, sem números inventados no meio. */}
        {[...new Set([menor, maior])].map((valor) => (
          <g key={valor}>
            <line x1={AREA.esquerda} x2={AREA.direita} y1={y(valor)} y2={y(valor)} className="stroke-borda" />
            <text x={AREA.esquerda - 6} y={y(valor) + 3} textAnchor="end">
              {numero(valor)}
            </text>
          </g>
        ))}
        <text x={AREA.esquerda} y={ALTURA - 8}>
          {segundos(inicio)}
        </text>
        <text x={AREA.direita} y={ALTURA - 8} textAnchor="end">
          {segundos(fim)}
        </text>
        {SERIES.map(({ campo, traco, marca }) => (
          <g key={campo}>
            <polyline
              points={pontos.map((ponto) => `${x(ponto.tempoMs)},${y(ponto[campo])}`).join(" ")}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              className={`fill-none ${traco}`}
            />
            {pontos.map((ponto, indice) => (
              <circle key={indice} cx={x(ponto.tempoMs)} cy={y(ponto[campo])} r="3" className={marca} />
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 px-1">
        <Legenda ponto={ultimo} comTracos />
      </figcaption>
      <details className="mt-2 rounded-sm border border-borda bg-papel px-2 py-1.5 text-xs">
        <summary className="cursor-pointer font-medium text-tinta-secundaria">Ver em tabela</summary>
        <Rolagem aria-label="Custo ao longo do tempo" className="mt-2 max-h-40 rounded-none border-0 bg-papel">
          <table className="w-full text-left text-[11px] tabular-nums [&_:is(td,th)]:px-1 [&_:is(td,th)]:py-0.5">
            <caption className="sr-only">Custo ao longo do tempo</caption>
            <thead className="text-tinta-secundaria">
              <tr>
                {["Tempo", "Grade", "Custo", "Limite inferior", "Folga"].map((titulo) => (
                  <th key={titulo} scope="col">
                    {titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pontos.map((ponto, indice) => (
                <tr key={indice} className="border-t border-borda/60">
                  <td>{segundos(ponto.tempoMs)}</td>
                  <td>{ponto.numeroSolucao}</td>
                  <td>{numero(ponto.objetivo)}</td>
                  <td>{numero(ponto.melhorLimite)}</td>
                  <td>{porcento(ponto.folgaRelativa)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      </details>
    </figure>
  );
}
