// Esquema Zod dos eventos da matriz curricular.
import { z } from "./zod";
import { modoGeminacaoSchema, modoRequisitoSalaSchema } from "./enums";

export const requisitoSalaSchema = z.strictObject({
  modo: modoRequisitoSalaSchema,
  idSala: z.string().min(1).max(100).optional(),
  idGrupoRecursos: z.string().min(1).max(100).optional(),
});

export const eventoMatrizSchema = z.strictObject({
  id: z.string().min(1).max(100),
  idDisciplina: z.string().min(1).max(100),
  idTurmas: z.array(z.string().min(1).max(100)).min(1).max(200),
  idProfessores: z.array(z.string().min(1).max(100)).min(1).max(200),
  aulasSemanais: z.number().int().min(1).max(100),
  padraoBlocos: z.array(z.number().int().min(1).max(3)).min(1).max(50),
  modoGeminacao: modoGeminacaoSchema,
  permiteDividirNoIntervalo: z.boolean(),
  maximoAulasPorDia: z.number().int().min(1).max(15),
  requisitoSala: requisitoSalaSchema,
});

export type RequisitoSala = z.infer<typeof requisitoSalaSchema>;
export type EventoMatriz = z.infer<typeof eventoMatrizSchema>;
