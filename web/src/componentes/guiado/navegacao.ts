"use client";

import type { TelaGuiada } from "../../dominio/preparacao";
import { apresentarResultado } from "../../dominio/apresentacaoOtimizacao";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { otimizacaoEmAndamento, useOtimizacao } from "../../estado/otimizacao";

export const ROTA_GUIA = "/projeto/preparacao";
export const ROTAS_AVANCADAS: Record<TelaGuiada, string> = {
  preparacao: "/projeto",
  escola: "/projeto",
  calendario: "/projeto/cadastros",
  turmas: "/projeto/cadastros/turmas",
  salas: "/projeto/cadastros/espacos",
  disciplinas: "/projeto/cadastros/disciplinas",
  professores: "/projeto/cadastros/professores",
  aulas: "/projeto/cadastros/matriz",
  preferencias: "/projeto/regras",
  revisao: "/projeto",
  geracao: "/projeto/grade",
  avancado: "/projeto",
  resultado: "/projeto/grade",
  horarios: "/projeto/grade",
  uso: "/projeto/grade",
  exportar: "/projeto/exportar",
  ajustar: "/projeto",
  versoes: "/projeto/cenarios",
};

export function entradaGuiada(retomar = false): TelaGuiada {
  const { projetoAtivo, navegacao, idCenarioAtivo } = useArmazenamentoProjeto.getState();
  const ativo = projetoAtivo?.cenarios.find((c) => c.id === idCenarioAtivo);
  if (!projetoAtivo || !ativo) return "preparacao";
  const execucao = useOtimizacao.getState();
  if (execucao.origem?.idProjeto === projetoAtivo.projeto.id && otimizacaoEmAndamento(execucao.estado)) return "geracao";
  if (retomar && !["geracao", "preparacao", "avancado"].includes(navegacao.tela)) return navegacao.tela;
  if (!ativo.resultado) return "preparacao";
  const leitura = apresentarResultado(projetoAtivo, ativo);
  if (leitura.situacao === "completa" || (leitura.situacao === "incompleta" && !leitura.condicoes.length && leitura.chave === navegacao.parcialAceito)) return "uso";
  return "resultado";
}
