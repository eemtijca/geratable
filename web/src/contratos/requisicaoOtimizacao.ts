// Contrato do recorte de rede RequisicaoOtimizacao e projeção do cenário ativo.
import { z } from "./zod";
import { calendarioSchema } from "./calendario";
import { versaoEsquemaSchema } from "./comum";
import { entidadesSchema } from "./entidades";
import { eventoMatrizSchema } from "./matrizCurricular";
import { restricoesSchema } from "./restricoes";
import { configuracaoPerturbacaoSchema, opcoesOtimizadorSchema, travaSchema } from "./cenarios";
import { alocacaoSchema } from "./resultado";
import { adicionarProblemasIntegridade, validarIntegridadeRequisicao } from "./integridade";
import type { ProjetoGrade } from "./projetoGrade";

export const requisicaoOtimizacaoBaseSchema = z.strictObject({
  versaoEsquema: versaoEsquemaSchema,
  calendario: calendarioSchema,
  entidades: entidadesSchema,
  matrizCurricular: z.array(eventoMatrizSchema).min(1).max(1500),
  restricoes: restricoesSchema,
  opcoesOtimizador: opcoesOtimizadorSchema,
  travas: z.array(travaSchema),
  perturbacao: configuracaoPerturbacaoSchema,
  alocacoesBase: z.array(alocacaoSchema).optional(),
});

export type RequisicaoOtimizacao = z.infer<typeof requisicaoOtimizacaoBaseSchema>;

export const requisicaoOtimizacaoSchema = requisicaoOtimizacaoBaseSchema.superRefine(
  (requisicao, ctx) => {
    adicionarProblemasIntegridade(ctx, validarIntegridadeRequisicao(requisicao));
  },
);

export function projetarRequisicaoOtimizacao(
  projeto: ProjetoGrade,
  idCenario: string,
): RequisicaoOtimizacao {
  const cenario = projeto.cenarios.find((item) => item.id === idCenario);
  if (!cenario) {
    throw new Error(`Cenário ativo inexistente: ${idCenario}`);
  }

  let alocacoesBase: RequisicaoOtimizacao["alocacoesBase"];
  if (cenario.perturbacao.ativa) {
    const idBase = cenario.perturbacao.idCenarioBase;
    if (!idBase) {
      throw new Error("Cenário de perturbação sem idCenarioBase");
    }
    const base = projeto.cenarios.find((item) => item.id === idBase);
    if (!base?.resultado) {
      throw new Error(`Cenário base sem resultado: ${idBase}`);
    }
    alocacoesBase = base.resultado.alocacoes.map((alocacao) => ({ ...alocacao }));
  }

  const requisicao: RequisicaoOtimizacao = {
    versaoEsquema: projeto.versaoEsquema,
    calendario: projeto.calendario,
    entidades: projeto.entidades,
    matrizCurricular: projeto.matrizCurricular,
    restricoes: projeto.restricoes,
    opcoesOtimizador: cenario.opcoesOtimizador,
    travas: cenario.travas,
    perturbacao: cenario.perturbacao,
    ...(alocacoesBase ? { alocacoesBase } : {}),
  };

  return requisicaoOtimizacaoSchema.parse(requisicao);
}
