"use client";

// Gravação do projeto a pedido das telas. O que mudou vai para o aviso, com o Desfazer. A recusa, que não muda
// nada, aparece onde a pessoa está: no diálogo que pediu a edição ou, sem um, no aviso.
import { useState } from "react";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { excluirDoCadastro, porQueNaoExcluir, type Cadastro } from "../dominio/cadastros";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { avisar, limparAviso, type Aviso } from "../estado/aviso";

/** O projeto já mudado, a função que o muda ou a operação que o domínio preparou. */
type Edicao =
  | ProjetoGrade
  | ((rascunho: ProjetoGrade) => void)
  | { ok: true; projeto: ProjetoGrade; descricao: string }
  | { ok: false; motivo: string };

/** O “Desfazer” do aviso de uma edição. Se outra vier depois, ele diz que já não vale. */
function desfazerEstaEdicao(): NonNullable<Aviso["acao"]> {
  const gravado = useArmazenamentoProjeto.getState().projetoAtivo;
  const aoTocar = () => {
    const { projetoAtivo, desfazer } = useArmazenamentoProjeto.getState();
    if (projetoAtivo !== gravado) {
      return avisar({ tipo: "erro", texto: "Houve outra edição depois desta. Use o Desfazer da barra." });
    }
    desfazer();
    avisar({ tipo: "sucesso", texto: "Operação desfeita." });
  };
  return { rotulo: "Desfazer", aoTocar };
}

/** Devolve `null` quando grava, ou o motivo da recusa. */
function tentarGravar(edicao: Edicao, mensagem?: string): string | null {
  if (typeof edicao === "object" && "ok" in edicao) {
    return edicao.ok ? tentarGravar(edicao.projeto, edicao.descricao) : edicao.motivo;
  }
  const { alterarProjeto, substituirProjeto, rascunhoAtivo, editarRascunho } = useArmazenamentoProjeto.getState();
  if (rascunhoAtivo) {
    const edicaoLocal = editarRascunho(edicao);
    if (!edicaoLocal.ok) return edicaoLocal.motivo;
    if (mensagem) avisar({ tipo: "sucesso", texto: mensagem });
    else limparAviso();
    return null;
  }
  const resultado = typeof edicao === "function" ? alterarProjeto(edicao) : substituirProjeto(edicao);
  if (!resultado.ok) return resultado.motivo;
  const texto = [mensagem, resultado.aviso].filter(Boolean).join(" ");
  if (texto) avisar({ tipo: resultado.aviso ? "atencao" : "sucesso", texto, acao: desfazerEstaEdicao() });
  else limparAviso();
  return null;
}

/** Edição pedida na própria página. Devolve se gravou. */
export function gravar(edicao: Edicao, mensagem?: string): boolean {
  const motivo = tentarGravar(edicao, mensagem);
  if (motivo) avisar({ tipo: "erro", texto: motivo });
  return motivo === null;
}

/** O que todo editor em diálogo recebe da tela que o abre. */
export interface EditorProps {
  projeto: ProjetoGrade;
  aoFechar: () => void;
}

/** Edição pedida por um diálogo ou painel, que mostra o `erro`. `concluir` e `excluir` o fecham quando gravam. */
export function useEdicaoNoDialogo(aoFechar: () => void) {
  const [erro, setErro] = useState<string | null>(null);
  const tentar = (edicao: Edicao, mensagem?: string): boolean => {
    const motivo = tentarGravar(edicao, mensagem);
    setErro(motivo);
    return motivo === null;
  };
  const concluir = (edicao: Edicao, mensagem?: string): boolean => {
    const gravou = tentar(edicao, mensagem);
    if (gravou) aoFechar();
    return gravou;
  };
  const excluir = (cadastro: Cadastro, { id, nome }: { id: string; nome: string }) => {
    const motivo = porQueNaoExcluir(useArmazenamentoProjeto.getState().projetoAtivo!, cadastro, id);
    if (motivo) setErro(motivo);
    else concluir((rascunho) => excluirDoCadastro(rascunho, cadastro, id), `${nome} saiu do cadastro.`);
  };
  return { erro, setErro, tentar, concluir, excluir };
}
