"use client";

import { useCallback } from "react";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { descreverEdicao, useArmazenamentoProjeto } from "../estado/armazenamento";
import { useInterfaceGrade } from "../estado/interface-grade";
import { useAviso } from "./ui/aviso";

type Edicao = ProjetoGrade | ((rascunho: ProjetoGrade) => void);
type Operacao = { ok: true; projeto: ProjetoGrade; descricao: string } | { ok: false; motivo: string };

function aplicarEdicao(edicao: Edicao) {
  const { alterarProjeto, substituirProjeto } = useArmazenamentoProjeto.getState();
  return typeof edicao === "function" ? alterarProjeto(edicao) : substituirProjeto(edicao);
}

/**
 * Edição do projeto com retorno na própria tela. Uma edição recusada não muda nada: `gravar` mostra o
 * motivo na página; `tentarGravar` o devolve, para o diálogo que pediu a edição continuar aberto com ele.
 */
export function useEdicao() {
  const retorno = useAviso();
  const { avisar, limparAviso } = retorno;

  const tentarGravar = useCallback(
    (edicao: Edicao, mensagem?: string): string | null => {
      const resultado = aplicarEdicao(edicao);
      if (!resultado.ok) return resultado.motivo;
      const { tipo, texto } = descreverEdicao(resultado, mensagem);
      if (texto) avisar(tipo, texto);
      else limparAviso();
      return null;
    },
    [avisar, limparAviso],
  );

  const gravar = useCallback(
    (edicao: Edicao, mensagem?: string): boolean => {
      const motivo = tentarGravar(edicao, mensagem);
      if (motivo) avisar("erro", motivo);
      return motivo === null;
    },
    [avisar, tentarGravar],
  );

  return { ...retorno, gravar, tentarGravar };
}

/** Grava uma operação da grade e devolve como contá-la. */
export function gravarOperacao(operacao: Operacao) {
  return operacao.ok
    ? descreverEdicao(aplicarEdicao(operacao.projeto), operacao.descricao)
    : descreverEdicao(operacao);
}

/** Grava uma operação e a conta no aviso da grade. Devolve o motivo quando ela é recusada. */
export function aplicarNaGrade(operacao: Operacao): string | null {
  const retorno = gravarOperacao(operacao);
  const { notificar } = useInterfaceGrade.getState();
  if (retorno.tipo === "erro") {
    notificar(retorno);
    return retorno.texto;
  }
  const gravado = useArmazenamentoProjeto.getState().projetoAtivo;
  notificar({
    ...retorno,
    aoDesfazer: () => {
      const { projetoAtivo, desfazer } = useArmazenamentoProjeto.getState();
      if (projetoAtivo !== gravado) {
        notificar({ tipo: "info", texto: "Houve outra edição depois desta. Use o Desfazer da barra." });
        return;
      }
      desfazer();
      notificar({ tipo: "sucesso", texto: "Operação desfeita." });
    },
  });
  return null;
}
