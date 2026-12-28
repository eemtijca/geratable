// Esquema Zod das entidades escolares do contrato v1.
import { z } from "./zod";
import { corHexSchema, textoObrigatorio } from "./comum";
import {
  cargaCognitivaSchema,
  segmentoEnsinoSchema,
  statusDisponibilidadeSchema,
  tipoSalaSchema,
} from "./enums";

export const unidadeSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nome: textoObrigatorio(1, 120),
  deslocamentosMinutos: z.record(z.string(), z.number().int().min(0).max(600)),
});

export const disciplinaSchema = z.strictObject({
  id: z.string().min(1).max(100),
  sigla: textoObrigatorio(1, 12),
  nome: textoObrigatorio(1, 120),
  corHex: corHexSchema,
  cargaCognitiva: cargaCognitivaSchema,
});

export const grupoRecursosSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nome: textoObrigatorio(1, 120),
  idsSalas: z.array(z.string().min(1).max(100)).min(1).max(200),
});

export const salaSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nome: textoObrigatorio(1, 120),
  idUnidade: z.string().min(1).max(100),
  capacidade: z.number().int().min(1).max(1000),
  tipo: tipoSalaSchema,
  disciplinasExclusivas: z.array(z.string().min(1).max(100)).max(200),
});

export const turmaSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nome: textoObrigatorio(1, 120),
  serie: textoObrigatorio(1, 80),
  segmento: segmentoEnsinoSchema,
  idTurno: z.string().min(1).max(100),
  idUnidade: z.string().min(1).max(100),
  quantidadeAlunos: z.number().int().min(1).max(200),
  idSalaBase: z.string().min(1).max(100).optional(),
  idTurmaPai: z.string().min(1).max(100).optional(),
});

export const disponibilidadeProfessorSchema = z.strictObject({
  dia: z.number().int().min(1).max(7),
  idTurno: z.string().min(1).max(100),
  indiceTempo: z.number().int().min(0).max(14),
  status: statusDisponibilidadeSchema,
});

export const professorSchema = z.strictObject({
  id: z.string().min(1).max(100),
  nome: textoObrigatorio(1, 120),
  disciplinasHabilitadas: z.array(z.string().min(1).max(100)).min(1).max(200),
  cargaSemanalMinima: z.number().int().min(0).max(150),
  cargaSemanalMaxima: z.number().int().min(0).max(150),
  maximoAulasDiarias: z.number().int().min(1).max(15),
  maximoAulasConsecutivas: z.number().int().min(1).max(15),
  maximoDiasTrabalho: z.number().int().min(1).max(7),
  disponibilidade: z.array(disponibilidadeProfessorSchema).max(500),
});

export const entidadesSchema = z.strictObject({
  unidades: z.array(unidadeSchema).min(1).max(20),
  disciplinas: z.array(disciplinaSchema).min(1).max(200),
  gruposRecursos: z.array(grupoRecursosSchema).max(100),
  salas: z.array(salaSchema).min(1).max(200),
  turmas: z.array(turmaSchema).min(1).max(60),
  professores: z.array(professorSchema).max(150),
});

export type Unidade = z.infer<typeof unidadeSchema>;
export type Disciplina = z.infer<typeof disciplinaSchema>;
export type GrupoRecursos = z.infer<typeof grupoRecursosSchema>;
export type Sala = z.infer<typeof salaSchema>;
export type Turma = z.infer<typeof turmaSchema>;
export type Professor = z.infer<typeof professorSchema>;
export type Entidades = z.infer<typeof entidadesSchema>;
