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

export function Acompanhamento() {
  const execucao = useOtimizacao();
  const { origem, estado, erro } = execucao;
  const relato = apresentarGeracao(execucao, origem?.limiteSegundos ?? 180);
  return (
    <div className="grid gap-3 text-sm text-tinta-secundaria">
      <div role={estado === "erro" ? "alert" : "status"} aria-atomic="true">
        <p className="text-lg font-semibold text-tinta">{relato.titulo}</p>
        <p className="mt-1">{relato.descricao}</p>
      </div>
      {relato.emCurso && origem && (
        <>
          <p>{relato.duracao}</p>
          <TempoDecorrido desde={origem.criadoEm} />
          {erro && <p role="alert">O pedido de parada não chegou. Tente de novo.</p>}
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
