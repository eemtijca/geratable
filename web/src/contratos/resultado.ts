// Esquema Zod do resultado da otimização, auditoria, IIS e perturbação.
import { z } from "./zod";
import { dataHoraSchema, textoObrigatorio } from "./comum";
import {
  origemRegraSchema,
  rigorSchema,
  severidadePerturbacaoSchema,
  statusResultadoSchema,
} from "./enums";

const idSchema = z.string().min(1).max(100);

export const metricasResultadoSchema = z.strictObject({
  tempoMontagemMs: z.number().int().min(0).max(86_400_000),
  tempoBuscaMs: z.number().int().min(0).max(86_400_000),
  picoMemoriaMb: z.number().min(0).max(65_536),
  custoTotal: z.number().min(0).max(1_000_000_000),
  penalidadeObrigatoria: z.number().min(0).max(1_000_000_000),
  penalidadePreferencial: z.number().min(0).max(1_000_000_000),
  folgaRelativa: z.number().min(0).max(1).optional(),
  otimoComprovado: z.boolean(),
});

export const alocacaoSchema = z.strictObject({
  id: idSchema,
  idEvento: idSchema,
  dia: z.number().int().min(1).max(7),
  idTurno: idSchema,
  indiceTempo: z.number().int().min(0).max(14),
  idSala: idSchema.optional(),
});

export const itemAuditoriaSchema = z.strictObject({
  id: idSchema,
  idRegra: idSchema,
  origem: origemRegraSchema,
  rigor: rigorSchema,
  satisfeita: z.boolean(),
  violacoes: z.number().int().min(0).max(1_000_000),
  penalidade: z.number().min(0).max(1_000_000_000),
  descricao: textoObrigatorio(1, 500),
});

export const regraConflitanteSchema = z.strictObject({
  origem: origemRegraSchema,
  idRegra: idSchema,
  entidades: z.array(z.string().min(1).max(100)).min(1).max(50),
  descricao: textoObrigatorio(1, 500),
});

export const acaoSugeridaSchema = z.strictObject({
  id: idSchema,
  descricao: textoObrigatorio(1, 300),
  idsRegras: z.array(idSchema).min(1).max(20),
});

export const diagnosticoInviabilidadeSchema = z.strictObject({
  tempoCalculoMs: z.number().int().min(0).max(86_400_000),
  minimalidadeVerificada: z.boolean(),
  resumo: textoObrigatorio(1, 1000),
  regrasConflitantes: z.array(regraConflitanteSchema).min(1).max(100),
  acoesSugeridas: z.array(acaoSugeridaSchema).min(1).max(50),
});

export const posicaoAlocacaoSchema = z.strictObject({
  dia: z.number().int().min(1).max(7),
  idTurno: idSchema,
  indiceTempo: z.number().int().min(0).max(14),
  idSala: idSchema.optional(),
});

export const contagemSeveridadeSchema = z.strictObject({
  novoDiaProfessor: z.number().int().min(0).max(1_000_000),
  mudancaDiaTurma: z.number().int().min(0).max(1_000_000),
  trocaHorarioMesmoDia: z.number().int().min(0).max(1_000_000),
});

export const alteracaoPerturbacaoSchema = z.strictObject({
  id: idSchema,
  idEvento: idSchema,
  severidade: severidadePerturbacaoSchema,
  origem: posicaoAlocacaoSchema,
  destino: posicaoAlocacaoSchema,
});

export const diferencaPerturbacaoSchema = z.strictObject({
  idCenarioBase: idSchema,
  totaisPreservados: z.number().int().min(0).max(1_000_000),
  totaisAlterados: z.number().int().min(0).max(1_000_000),
  percentualPreservado: z.number().min(0).max(100),
  contagemPorSeveridade: contagemSeveridadeSchema,
  alteracoes: z.array(alteracaoPerturbacaoSchema).max(1_000_000),
});

export const resultadoOtimizacaoSchema = z.strictObject({
  status: statusResultadoSchema,
  versaoMotor: textoObrigatorio(1, 80),
  resolvidoEm: dataHoraSchema,
  metricas: metricasResultadoSchema,
  alocacoes: z.array(alocacaoSchema),
  auditoria: z.array(itemAuditoriaSchema),
  diagnosticoInviabilidade: diagnosticoInviabilidadeSchema.optional(),
  diferencaPerturbacao: diferencaPerturbacaoSchema.optional(),
});

export type MetricasResultado = z.infer<typeof metricasResultadoSchema>;
export type Alocacao = z.infer<typeof alocacaoSchema>;
export type ItemAuditoria = z.infer<typeof itemAuditoriaSchema>;
export type DiagnosticoInviabilidade = z.infer<typeof diagnosticoInviabilidadeSchema>;
export type PosicaoAlocacao = z.infer<typeof posicaoAlocacaoSchema>;
export type DiferencaPerturbacao = z.infer<typeof diferencaPerturbacaoSchema>;
export type ResultadoOtimizacao = z.infer<typeof resultadoOtimizacaoSchema>;
