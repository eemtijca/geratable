"use client";

import { useEffect, useState } from "react";
import { Square } from "lucide-react";
import { apresentarGeracao } from "../../dominio/apresentacaoOtimizacao";
import { pararOtimizacao, retomarOtimizacao, useOtimizacao } from "../../estado/otimizacao";
import { Botao } from "../ui/botao";

/** Uma única assinatura, inclusive quando a pessoa troca de modo durante a geração. */
export function useRetomada() {
  useEffect(() => {
    const retomar = () => {
      if (document.visibilityState === "visible") void retomarOtimizacao();
    };
    retomar();
    document.addEventListener("visibilitychange", retomar);
    return () => document.removeEventListener("visibilitychange", retomar);
  }, []);
}

function TempoDecorrido({ desde }: { desde: number }) {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    const relogio = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(relogio);
  }, []);
  const segundos = Math.max(0, Math.floor((agora - desde) / 1000));
  return (
    <p className="tabular-nums">
      Tempo decorrido {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, "0")}
    </p>
  );
}

/** O prazo de espera vem do servidor. Voltar à aba não reinicia a contagem. */
export function useEsperaGeracao() {
  const erro = useOtimizacao((s) => (s.estado === "erro" ? s.erro : null));
  const ate = erro?.tentarApos;
  const [agora, atualizar] = useState(Date.now);
  useEffect(() => {
    if (!ate) return;
    const relogio = window.setInterval(() => {
      const instante = Date.now();
      atualizar(instante);
      if (instante >= ate) window.clearInterval(relogio);
    }, 1000);
    return () => window.clearInterval(relogio);
  }, [ate]);
  return ate && erro?.esperaSegundos
    ? Math.min(erro.esperaSegundos, Math.max(0, Math.ceil((ate - agora) / 1000)))
    : undefined;
}

export function Acompanhamento({ espera }: { espera?: number }) {
  const execucao = useOtimizacao();
  const { origem, estado, erro } = execucao;
  const relato = apresentarGeracao(
    erro && espera !== undefined
      ? { ...execucao, erro: { motivo: erro.motivo, esperaSegundos: espera } }
      : execucao,
    origem?.limiteSegundos ?? 180,
  );
  return (
    <div className="grid gap-3 text-sm text-tinta-secundaria">
      <div role={estado === "erro" ? "alert" : "status"} aria-atomic="true">
        <p className="text-lg font-semibold text-tinta">{relato.titulo}</p>
        {espera === undefined && <p className="mt-1">{relato.descricao}</p>}
      </div>
      {espera !== undefined && <p role={espera ? "timer" : "status"}>{relato.descricao}</p>}
      {relato.emCurso && origem && (
        <>
          <p>{relato.duracao}</p>
          <TempoDecorrido desde={origem.criadoEm} />
          {erro && <p role="alert">O pedido de parada não chegou. Tente de novo.</p>}
          {relato.podeCancelar && (
            <Botao className="min-h-11 w-full" onClick={() => void pararOtimizacao()}>
              {relato.acao}
            </Botao>
          )}
          {estado === "executando" && (
            <>
              <p id="ajuda-parada">
                {relato.podeParar
                  ? "Ao parar, você mantém a melhor proposta encontrada até agora."
                  : "Você poderá parar e guardar o resultado assim que recebermos uma proposta e houver conexão."}
              </p>
              <Botao
                className="h-auto min-h-11 w-full py-2"
                aria-describedby="ajuda-parada"
                disabled={!relato.podeParar}
                onClick={() => void pararOtimizacao()}
              >
                <Square aria-hidden="true" size={15} className="shrink-0" />
                {relato.podeParar ? relato.acao : "Parar a geração"}
              </Botao>
            </>
          )}
        </>
      )}
    </div>
  );
}
