// Raiz do contrato .grade.json v1 e validação completa com integridade.
import { z } from "./zod";
import { calendarioSchema } from "./calendario";
import { dataHoraSchema, textoObrigatorio, versaoEsquemaSchema } from "./comum";
import { entidadesSchema } from "./entidades";
import { eventoMatrizSchema } from "./matrizCurricular";
import { restricoesSchema } from "./restricoes";
import { cenarioSchema } from "./cenarios";
import { adicionarProblemasIntegridade, validarIntegridadeProjeto } from "./integridade";

export const projetoSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nomeEscola: textoObrigatorio(1, 160),
  anoLetivo: z.number().int().min(2000).max(2100),
  criadoEm: dataHoraSchema,
  atualizadoEm: dataHoraSchema,
});

export const projetoGradeBaseSchema = z.strictObject({
  versaoEsquema: versaoEsquemaSchema,
  projeto: projetoSchema,
  calendario: calendarioSchema,
  entidades: entidadesSchema,
  matrizCurricular: z.array(eventoMatrizSchema).min(1).max(1500),
  restricoes: restricoesSchema,
  cenarios: z.array(cenarioSchema).min(1).max(50),
});

export type Projeto = z.infer<typeof projetoSchema>;
export type ProjetoGrade = z.infer<typeof projetoGradeBaseSchema>;

export const projetoGradeSchema = projetoGradeBaseSchema.superRefine((projeto, ctx) => {
  adicionarProblemasIntegridade(ctx, validarIntegridadeProjeto(projeto));
});
