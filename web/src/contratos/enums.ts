// Enumerações literais do contrato .grade.json v1.
import { z } from "./zod";

export const cargaCognitivaSchema = z.enum(["alta", "media", "baixa"]);
export const tipoSalaSchema = z.enum(["regular", "laboratorio", "quadra", "auditorio", "outro"]);
export const segmentoEnsinoSchema = z.enum([
  "fundamental_1",
  "fundamental_2",
  "medio",
  "medio_integral",
  "eja",
]);
export const statusDisponibilidadeSchema = z.enum(["disponivel", "indisponivel", "preferencial"]);
export const modoGeminacaoSchema = z.enum(["rigido", "preferencial", "proibido", "livre"]);
export const modoRequisitoSalaSchema = z.enum([
  "sala_base",
  "sala_especifica",
  "grupo_recursos",
  "qualquer",
]);
export const rigorSchema = z.enum(["obrigatoria", "preferencial"]);
export const tipoAlvoMaximoConsecutivasSchema = z.enum(["professor", "turma"]);
export const tipoAlvoPreferenciaSchema = z.enum(["professor", "turma", "disciplina", "evento"]);
export const acaoPreferenciaSchema = z.enum(["proibir", "priorizar", "evitar"]);
export const situacaoCenarioSchema = z.enum(["rascunho", "em_revisao", "publicado", "arquivado"]);
export const modoOtimizadorSchema = z.enum([
  "do_zero",
  "completar_destravadas",
  "perturbacao_minima",
]);
export const statusResultadoSchema = z.enum([
  "otimo",
  "viavel",
  "inviavel",
  "tempo_esgotado_sem_solucao",
  "cancelado",
]);
export const origemRegraSchema = z.enum(["global", "personalizada", "estrutural"]);
export const severidadePerturbacaoSchema = z.enum([
  "novo_dia_professor",
  "mudanca_dia_turma",
  "troca_horario_mesmo_dia",
]);
