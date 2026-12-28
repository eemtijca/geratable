// Esquema Zod das diretrizes globais e dos oito templates polimórficos.
import { z } from "./zod";
import { textoObrigatorio } from "./comum";
import {
  acaoPreferenciaSchema,
  rigorSchema,
  tipoAlvoMaximoConsecutivasSchema,
  tipoAlvoPreferenciaSchema,
} from "./enums";

const idSchema = z.string().min(1).max(100);

const baseDiretriz = {
  ativa: z.boolean(),
  rigor: rigorSchema,
  peso: z.number().int().min(0).max(1_000_000),
};

export const restricoesGlobaisSchema = z.strictObject({
  janelasProfessores: z.strictObject({
    ...baseDiretriz,
    limiteJanelasPorDia: z.number().int().min(0).max(15).optional(),
  }),
  compactacaoDiasProfessores: z.strictObject(baseDiretriz),
  evitarMesmaDisciplinaDiasConsecutivos: z.strictObject(baseDiretriz),
  priorizarCargaCognitivaAltaInicio: z.strictObject({
    ...baseDiretriz,
    indiceMaximoTempo: z.number().int().min(0).max(14),
  }),
  proibirAulaIsoladaProfessor: z.strictObject(baseDiretriz),
  respeitarPreferenciasProfessores: z.strictObject(baseDiretriz),
});

const baseRegra = {
  id: idSchema,
  ativa: z.boolean(),
  rigor: rigorSchema,
  peso: z.number().int().min(0).max(1_000_000),
  rotulo: textoObrigatorio(1, 160),
};

export const regraMaximoConsecutivasSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("maximo_consecutivas"),
  tipoAlvo: tipoAlvoMaximoConsecutivasSchema,
  idsAlvos: z.array(idSchema).min(1).max(200),
  maximoTempos: z.number().int().min(1).max(15),
});

export const regraMaximoDiasTrabalhoSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("maximo_dias_trabalho"),
  idsProfessores: z.array(idSchema).min(1).max(200),
  maximoDias: z.number().int().min(1).max(7),
});

export const regraEvitarAposDisciplinaSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("evitar_apos_disciplina"),
  idsTurmas: z.array(idSchema).min(1).max(200),
  idDisciplinaPrimeira: idSchema,
  idDisciplinaSegunda: idSchema,
  ignorarSeSeparadasPorIntervalo: z.boolean(),
});

export const regraDescansoInterjornadaSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("descanso_interjornada"),
  idsProfessores: z.array(idSchema).min(1).max(200),
  idTurnoFinal: idSchema,
  indicesTemposFinais: z.array(z.number().int().min(0).max(14)).min(1).max(15),
  idTurnoInicial: idSchema,
  indicesTemposIniciais: z.array(z.number().int().min(0).max(14)).min(1).max(15),
});

export const regraEventosSincronizadosSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("eventos_sincronizados"),
  idsEventos: z.array(idSchema).min(2).max(200),
});

export const referenciaHorarioSchema = z.strictObject({
  dia: z.number().int().min(1).max(7),
  idTurno: idSchema,
  indiceTempo: z.number().int().min(0).max(14),
});

export const regraPreferenciaFaixaHorariaSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("preferencia_faixa_horaria"),
  tipoAlvo: tipoAlvoPreferenciaSchema,
  idsAlvos: z.array(idSchema).min(1).max(200),
  acao: acaoPreferenciaSchema,
  horarios: z.array(referenciaHorarioSchema).min(1).max(105),
});

export const regraIntervaloMinimoDiasSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("intervalo_minimo_dias"),
  idsTurmas: z.array(idSchema).min(1).max(200),
  idDisciplina: idSchema,
  minimoDias: z.number().int().min(1).max(7),
});

export const regraMaximoAulasDiaDisciplinaSchema = z.strictObject({
  ...baseRegra,
  tipo: z.literal("maximo_aulas_dia_disciplina"),
  idsTurmas: z.array(idSchema).min(1).max(200),
  idDisciplina: idSchema,
  maximoAulasPorDia: z.number().int().min(1).max(15),
});

export const regraPersonalizadaSchema = z.discriminatedUnion("tipo", [
  regraMaximoConsecutivasSchema,
  regraMaximoDiasTrabalhoSchema,
  regraEvitarAposDisciplinaSchema,
  regraDescansoInterjornadaSchema,
  regraEventosSincronizadosSchema,
  regraPreferenciaFaixaHorariaSchema,
  regraIntervaloMinimoDiasSchema,
  regraMaximoAulasDiaDisciplinaSchema,
]);

export const restricoesSchema = z.strictObject({
  globais: restricoesGlobaisSchema,
  regrasPersonalizadas: z.array(regraPersonalizadaSchema).max(100),
});

export type RestricoesGlobais = z.infer<typeof restricoesGlobaisSchema>;
export type RegraPersonalizada = z.infer<typeof regraPersonalizadaSchema>;
export type Restricoes = z.infer<typeof restricoesSchema>;
