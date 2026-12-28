// Esquema Zod do calendário letivo e dos turnos.
import { z } from "./zod";
import { textoObrigatorio } from "./comum";

export const tempoTurnoSchema = z.strictObject({
  indice: z.number().int().min(0).max(14),
  rotulo: textoObrigatorio(1, 40),
  inicioMinutos: z.number().int().min(0).max(1439),
  fimMinutos: z.number().int().min(1).max(1440),
  intervaloAposMinutos: z.number().int().min(0).max(240),
});

export const turnoSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nome: textoObrigatorio(1, 80),
  tempos: z.array(tempoTurnoSchema).min(1).max(15),
});

export const calendarioSchema = z.strictObject({
  diasLetivos: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  turnos: z.array(turnoSchema).min(1).max(6),
});

export type TempoTurno = z.infer<typeof tempoTurnoSchema>;
export type Turno = z.infer<typeof turnoSchema>;
export type Calendario = z.infer<typeof calendarioSchema>;
