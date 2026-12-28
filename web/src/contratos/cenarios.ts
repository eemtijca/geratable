// Esquema Zod de cenários, opções, travas e perturbação mínima.
import { z } from "./zod";
import { dataHoraSchema, textoObrigatorio } from "./comum";
import { modoOtimizadorSchema, situacaoCenarioSchema } from "./enums";
import { resultadoOtimizacaoSchema } from "./resultado";

const idSchema = z.string().min(1).max(100);

export const opcoesOtimizadorSchema = z.strictObject({
  limiteTempoSegundos: z.number().int().min(1).max(180),
  limiteFolgaRelativa: z.number().min(0).max(1),
  modo: modoOtimizadorSchema,
});

export const travaSchema = z.strictObject({
  id: idSchema,
  idEvento: idSchema,
  dia: z.number().int().min(1).max(7),
  idTurno: idSchema,
  indiceTempo: z.number().int().min(0).max(14),
  idSala: idSchema.optional(),
});

export const pesosPerturbacaoSchema = z.strictObject({
  novoDiaProfessor: z.number().int().min(0).max(1_000_000),
  mudancaDiaTurma: z.number().int().min(0).max(1_000_000),
  trocaHorarioMesmoDia: z.number().int().min(0).max(1_000_000),
});

export const configuracaoPerturbacaoSchema = z.strictObject({
  ativa: z.boolean(),
  idCenarioBase: idSchema.optional(),
  pesos: pesosPerturbacaoSchema,
});

export const cenarioSchema = z.strictObject({
  id: idSchema,
  nome: textoObrigatorio(1, 160),
  situacao: situacaoCenarioSchema,
  criadoEm: dataHoraSchema,
  opcoesOtimizador: opcoesOtimizadorSchema,
  travas: z.array(travaSchema),
  perturbacao: configuracaoPerturbacaoSchema,
  resultado: resultadoOtimizacaoSchema.optional(),
});

export type OpcoesOtimizador = z.infer<typeof opcoesOtimizadorSchema>;
export type Trava = z.infer<typeof travaSchema>;
export type ConfiguracaoPerturbacao = z.infer<typeof configuracaoPerturbacaoSchema>;
export type Cenario = z.infer<typeof cenarioSchema>;
