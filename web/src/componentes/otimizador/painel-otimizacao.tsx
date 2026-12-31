"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { idParaUso, useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { iniciarOtimizacao, otimizacaoEmAndamento, useOtimizacao } from "../../estado/otimizacao";
import type { EventoOtimizacao } from "../../servicos/cliente-otimizacao";
import { Botao } from "../ui/botao";
import { Gaveta } from "../ui/gaveta";
import { Acompanhamento, useEsperaGeracao } from "./acompanhamento";
import type { PontoConvergencia } from "./grafico-convergencia";
import { PainelConflitoIis } from "./painel-conflito-iis";
import { ResumoDaProposta } from "./resultado";

const GraficoConvergencia = dynamic(
  () => import("./grafico-convergencia").then((modulo) => modulo.GraficoConvergencia),
  { ssr: false, loading: () => <div className="h-64 rounded-lg border border-borda bg-papel" /> },
);

/** A primeira grade pode chegar antes de o motor conhecer o limite inferior. */
function temLimite(evento: EventoOtimizacao): evento is EventoOtimizacao & PontoConvergencia {
  return evento.melhorLimite !== undefined && evento.folgaRelativa !== undefined;
}

function DetalhesCalculo() {
  const { eventos, erro, idDestino, origem } = useOtimizacao();
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const resultado =
    projeto?.projeto.id === origem?.idProjeto
      ? projeto?.cenarios.find((c) => c.id === idDestino)?.resultado
      : undefined;
  const [aberto, setAberto] = useState(false);
  const pontos = eventos.filter(temLimite);
  const melhor = eventos.filter((e) => e.numeroSolucao !== undefined).at(-1);
  const fila = eventos.filter((e) => e.posicaoFila !== undefined).at(-1);
  const diagnostico = resultado?.diagnosticoInviabilidade;

  return (
    <details
      className="border-t border-borda text-[13px] text-tinta-secundaria"
      onToggle={(e) => setAberto(e.currentTarget.open)}
    >
      <summary className="cursor-pointer py-3 font-semibold">Detalhes do cálculo</summary>
      {aberto && (
        <div className="grid gap-2 break-words tabular-nums">
          {fila && (
            <p>
              Posição na fila {fila.posicaoFila} · espera estimada de {fila.tempoEstimadoEsperaSegundos} s
            </p>
          )}
          {melhor && (
            <p>
              Propostas {melhor.numeroSolucao} · custo {melhor.objetivo}
              {melhor.janelasTotais !== undefined && ` · janelas ${melhor.janelasTotais}`}
              {melhor.estagioPerturbacao && ` · etapa ${melhor.estagioPerturbacao} de 2`}
            </p>
          )}
          {pontos.length > 0 && <GraficoConvergencia pontos={pontos} />}
          {resultado && (
            <p>
              Montagem {resultado.metricas.tempoMontagemMs} ms · busca {resultado.metricas.tempoBuscaMs} ms
            </p>
          )}
          {diagnostico && (
            <p>
              {diagnostico.resumo} Diagnóstico em {diagnostico.tempoCalculoMs} ms.
            </p>
          )}
          {erro && (
            <>
              <p>{erro.message}</p>
              {erro.problemas.map((item, i) => (
                <p key={i}>{item}</p>
              ))}
            </>
          )}
          {!melhor && !fila && !erro && !resultado && <p>Aguardando informações do servidor.</p>}
        </div>
      )}
    </details>
  );
}

export function PainelOtimizacao() {
  const espera = useEsperaGeracao();
  const aberto = useInterfaceGrade((s) => s.painelOtimizadorAberto);
  const { estado, origem, eventos, idDestino } = useOtimizacao();
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const ativo = useArmazenamentoProjeto(idParaUso);
  const doProjeto = origem?.idProjeto === projeto?.projeto.id;
  const destino = doProjeto ? projeto?.cenarios.find((c) => c.id === idDestino) : undefined;
  const fechar = () => useInterfaceGrade.setState({ painelOtimizadorAberto: false });
  return (
    <Gaveta
      aberto={aberto && estado !== "ocioso"}
      aoFechar={fechar}
      titulo={otimizacaoEmAndamento(estado) ? "Gerando horários" : "Geração de horários"}
      descricao={doProjeto ? (destino?.nome ?? origem?.nomeCenario) : origem?.nomeEscola}
    >
      <div
        className="flex flex-col gap-4"
        data-estado-otimizacao={estado}
        data-pontos={eventos.filter(temLimite).length}
      >
        <Acompanhamento espera={espera} />
        {/* A gaveta continua montada ao fechar. Nesse momento a grade já mostra o resultado. */}
        {aberto && projeto && destino && (
          <>
            {ativo !== destino.id && (
              <p className="text-sm">A versão em uso foi mantida. Confira a nova proposta antes de adotá-la.</p>
            )}
            {destino.resultado?.status === "inviavel" ? (
              <PainelConflitoIis projeto={projeto} cenario={destino} aoCorrigir={fechar} />
            ) : (
              <ResumoDaProposta projeto={projeto} cenario={destino} aoAdotar={fechar} />
            )}
          </>
        )}
        {estado === "erro" && projeto && (
          <Botao disabled={!!espera} onClick={() => void iniciarOtimizacao()}>
            Tentar de novo
          </Botao>
        )}
        <DetalhesCalculo />
      </div>
    </Gaveta>
  );
}
