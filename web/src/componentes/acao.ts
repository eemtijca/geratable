"use client";

import { useState } from "react";
import { avisar, limparAviso } from "../estado/aviso";
import { ErroArquivoGrade } from "../servicos/arquivo-grade";

/** Ações que levam tempo, uma por vez. O que der errado vai para o aviso. */
export function useAcao() {
  /** Nome da ação em curso, para a tela que marca o botão dela. */
  const [emCurso, setEmCurso] = useState<string | null>(null);
  const ocupado = emCurso !== null;

  const executar = async (acao: () => Promise<void>, nome = "acao") => {
    if (ocupado) return;
    setEmCurso(nome);
    limparAviso();
    try {
      await acao();
    } catch (erro) {
      avisar({
        tipo: "erro",
        texto: erro instanceof Error ? erro.message : "Não foi possível concluir a ação.",
        detalhes: erro instanceof ErroArquivoGrade ? erro.detalhes : undefined,
      });
    } finally {
      setEmCurso(null);
    }
  };

  return { ocupado, emCurso, executar };
}
