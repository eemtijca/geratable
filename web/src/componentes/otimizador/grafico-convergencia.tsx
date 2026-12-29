"use client";

import type { PontoConvergencia } from "../../estado/otimizacao";

function formatarNumero(valor: number): string {
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(valor);
}

function formatarTempo(ms: number): string {
  return `${formatarNumero(ms / 1000)} s`;
}

/** A legenda do gráfico já com os valores de agora. */
function Legenda({ ponto, comTracos }: { ponto: PontoConvergencia; comTracos: boolean }) {
  return (
    <>
      <span className="inline-flex items-center gap-1.5">
        {comTracos ? <span className="inline-block h-0.5 w-4 bg-[#2C5875]" aria-hidden="true" /> : null}
        Custo <strong className="font-semibold text-tinta">{formatarNumero(ponto.objetivo)}</strong>
      </span>
      <span className="inline-flex items-center gap-1.5">
        {comTracos ? (
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#0B6E4F]" aria-hidden="true" />
        ) : null}
        Limite inferior <strong className="font-semibold text-tinta">{formatarNumero(ponto.melhorLimite)}</strong>
      </span>
      <span>
        Folga <strong className="font-semibold text-tinta">{formatarNumero(ponto.folgaRelativa * 100)}%</strong>
      </span>
    </>
  );
}

const ESTILO_LEGENDA = "flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-tinta-secundaria";

export function GraficoConvergencia({ pontos }: { pontos: PontoConvergencia[] }) {
  const ultimos = pontos.slice(-120);
  const ultimo = ultimos.at(-1);
  if (!ultimo) return null;
  // Um ponto só não faz curva: o gráfico repetiria os números da legenda.
  if (ultimos.length === 1) {
    return (
      <p className={ESTILO_LEGENDA}>
        <Legenda ponto={ultimo} comTracos={false} />
      </p>
    );
  }
  const largura = 520;
  const altura = 190;
  const margem = { esquerda: 58, direita: 14, topo: 16, base: 34 };
  const larguraPlot = largura - margem.esquerda - margem.direita;
  const alturaPlot = altura - margem.topo - margem.base;
  const tempos = ultimos.map((p) => p.tempoMs);
  const valores = ultimos.flatMap((p) => [p.objetivo, p.melhorLimite]);
  const minX = Math.min(...tempos);
  const maxX = Math.max(...tempos, minX + 1);
  let minY = Math.min(...valores);
  let maxY = Math.max(...valores);
  if (maxY === minY) {
    minY -= 1;
    maxY += 1;
  } else {
    const folga = (maxY - minY) * 0.08;
    minY -= folga;
    maxY += folga;
  }
  const x = (valor: number) =>
    margem.esquerda + ((valor - minX) / Math.max(1, maxX - minX)) * larguraPlot;
  const y = (valor: number) =>
    margem.topo + alturaPlot - ((valor - minY) / Math.max(1e-9, maxY - minY)) * alturaPlot;
  const pontosObjetivo = ultimos.map((p) => `${x(p.tempoMs).toFixed(1)},${y(p.objetivo).toFixed(1)}`).join(" ");
  const pontosLimite = ultimos.map((p) => `${x(p.tempoMs).toFixed(1)},${y(p.melhorLimite).toFixed(1)}`).join(" ");
  const descricao = `Custo das grades encontradas ao longo do tempo, em ${ultimos.length} pontos. Aos ${formatarTempo(ultimo.tempoMs)}, custo ${formatarNumero(ultimo.objetivo)} e limite inferior ${formatarNumero(ultimo.melhorLimite)}.`;

  return (
    <figure className="rounded-lg border border-borda bg-painel p-2">
      <svg
        role="img"
        aria-label={descricao}
        viewBox={`0 0 ${largura} ${altura}`}
        className="h-48 w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((fracao) => {
          const valorY = minY + (maxY - minY) * fracao;
          const py = y(valorY);
          return (
            <g key={fracao}>
              <line
                x1={margem.esquerda}
                x2={largura - margem.direita}
                y1={py}
                y2={py}
                stroke="#D5DAD4"
                strokeWidth="1"
              />
              <text
                x={margem.esquerda - 6}
                y={py + 3}
                textAnchor="end"
                fontSize="10"
                fill="#4A544D"
              >
                {formatarNumero(valorY)}
              </text>
            </g>
          );
        })}
        <line
          x1={margem.esquerda}
          x2={margem.esquerda}
          y1={margem.topo}
          y2={altura - margem.base}
          stroke="#6F7A71"
          strokeWidth="1"
        />
        <line
          x1={margem.esquerda}
          x2={largura - margem.direita}
          y1={altura - margem.base}
          y2={altura - margem.base}
          stroke="#6F7A71"
          strokeWidth="1"
        />
        <text x={margem.esquerda} y={altura - 10} fontSize="10" fill="#4A544D">
          {formatarTempo(minX)}
        </text>
        <text x={largura - margem.direita} y={altura - 10} textAnchor="end" fontSize="10" fill="#4A544D">
          {formatarTempo(maxX)}
        </text>
        <polyline
          fill="none"
          stroke="#2C5875"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={pontosObjetivo}
        />
        <polyline
          fill="none"
          stroke="#0B6E4F"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeDasharray="5 3"
          points={pontosLimite}
        />
        {ultimos.map((ponto, indice) => (
          <g key={`${ponto.tempoMs}-${ponto.numeroSolucao}-${indice}`}>
            <circle cx={x(ponto.tempoMs)} cy={y(ponto.objetivo)} r="3" fill="#2C5875" />
            <circle cx={x(ponto.tempoMs)} cy={y(ponto.melhorLimite)} r="3" fill="#0B6E4F" />
          </g>
        ))}
      </svg>
      <figcaption className={`mt-1 px-1 ${ESTILO_LEGENDA}`}>
        <Legenda ponto={ultimo} comTracos />
      </figcaption>
      <details className="mt-2 rounded-sm border border-borda bg-papel px-2 py-1.5 text-xs">
        <summary className="cursor-pointer font-medium text-tinta-secundaria">Ver em tabela</summary>
        <div className="rolagem-fina mt-2 max-h-40 overflow-auto">
          <table className="w-full border-collapse text-left text-[11px]">
            <caption className="sr-only">Custo ao longo do tempo</caption>
            <thead>
              <tr className="border-b border-borda text-tinta-secundaria">
                <th scope="col" className="px-1 py-1">Tempo</th>
                <th scope="col" className="px-1 py-1">Grade</th>
                <th scope="col" className="px-1 py-1">Custo</th>
                <th scope="col" className="px-1 py-1">Limite inferior</th>
                <th scope="col" className="px-1 py-1">Folga</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {ultimos.slice(-20).map((ponto, indice) => (
                <tr key={`${ponto.numeroSolucao}-${ponto.tempoMs}-${indice}`} className="border-b border-borda/60 last:border-b-0">
                  <td className="px-1 py-0.5">{formatarTempo(ponto.tempoMs)}</td>
                  <td className="px-1 py-0.5">{ponto.numeroSolucao}</td>
                  <td className="px-1 py-0.5">{formatarNumero(ponto.objetivo)}</td>
                  <td className="px-1 py-0.5">{formatarNumero(ponto.melhorLimite)}</td>
                  <td className="px-1 py-0.5">{formatarNumero(ponto.folgaRelativa * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
