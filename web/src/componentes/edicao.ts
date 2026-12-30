"use client";

import { useCallback, useState } from "react";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { excluirDoCadastro, porQueNaoExcluir, type Cadastro } from "../dominio/cadastros";
import { descreverEdicao, useArmazenamentoProjeto } from "../estado/armazenamento";
import { useInterfaceGrade } from "../estado/interface-grade";
import { useAviso } from "./ui/aviso";

export type Edicao = ProjetoGrade | ((rascunho: ProjetoGrade) => void);
/** Grava e devolve `null`, ou o motivo da recusa. */
export type TentarGravar = (edicao: Edicao, mensagem?: string) => string | null;
/** O que todo editor em diálogo recebe da tela que o abre. */
export interface EditorProps {
  projeto: ProjetoGrade;
  tentarGravar: TentarGravar;
  aoFechar: () => void;
}
type Operacao = { ok: true; projeto: ProjetoGrade; descricao: string } | { ok: false; motivo: string };

function aplicarEdicao(edicao: Edicao) {
  const { alterarProjeto, substituirProjeto } = useArmazenamentoProjeto.getState();
  return typeof edicao === "function" ? alterarProjeto(edicao) : substituirProjeto(edicao);
}

/** O “Desfazer” do aviso de uma edição. Se outra vier depois, ele diz que já não vale. */
function desfazerEstaEdicao(avisar: (tipo: "info" | "sucesso", texto: string) => void): () => void {
  const gravado = useArmazenamentoProjeto.getState().projetoAtivo;
  return () => {
    const { projetoAtivo, desfazer } = useArmazenamentoProjeto.getState();
    if (projetoAtivo !== gravado) {
      avisar("info", "Houve outra edição depois desta. Use o Desfazer da barra.");
      return;
    }
    desfazer();
    avisar("sucesso", "Operação desfeita.");
  };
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
      if (texto) avisar(tipo, texto, desfazerEstaEdicao(avisar));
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

/** Edição pedida por um diálogo: aceita, ele se fecha; recusada, continua aberto com o motivo. */
export function useEdicaoNoDialogo(tentarGravar: TentarGravar, aoFechar: () => void) {
  const [erro, setErro] = useState<string | null>(null);
  const concluir = (edicao: Edicao, mensagem?: string): boolean => {
    const motivo = tentarGravar(edicao, mensagem);
    if (motivo) setErro(motivo);
    else aoFechar();
    return motivo === null;
  };
  const excluir = (cadastro: Cadastro, { id, nome }: { id: string; nome: string }) => {
    const motivo = porQueNaoExcluir(useArmazenamentoProjeto.getState().projetoAtivo!, cadastro, id);
    if (motivo) setErro(motivo);
    else concluir((rascunho) => excluirDoCadastro(rascunho, cadastro, id), `${nome} saiu do cadastro.`);
  };
  return { erro, setErro, concluir, excluir };
}

/** Grava uma operação e a conta no aviso do projeto. Devolve o motivo quando ela é recusada. */
export function aplicarOperacao(operacao: Operacao): string | null {
  const retorno = operacao.ok
    ? descreverEdicao(aplicarEdicao(operacao.projeto), operacao.descricao)
    : descreverEdicao(operacao);
  const { notificar } = useInterfaceGrade.getState();
  if (retorno.tipo === "erro") {
    notificar(retorno);
    return retorno.texto;
  }
  notificar({ ...retorno, aoDesfazer: desfazerEstaEdicao((tipo, texto) => notificar({ tipo, texto })) });
  return null;
}

/** Operação pedida por um painel ou diálogo. `concluir` também o fecha, quando ela é aceita. */
export function useOperacao(aoFechar: () => void) {
  const [erro, setErro] = useState<string | null>(null);
  const aplicar = (operacao: Operacao): boolean => {
    const motivo = aplicarOperacao(operacao);
    setErro(motivo);
    return motivo === null;
  };
  const concluir = (operacao: Operacao) => {
    if (aplicar(operacao)) aoFechar();
  };
  return { erro, aplicar, concluir };
}
