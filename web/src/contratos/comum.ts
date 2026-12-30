// Primitivas compartilhadas pelo contrato .grade.json v1 em Zod.
import { z } from "./zod";

export const VERSAO_ESQUEMA = 1 as const;
export const LIMITE_REQUISICAO_BYTES = 2 * 1024 * 1024;

export const corHexSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Cor hexadecimal inválida");

export const dataHoraSchema = z.iso.datetime({ offset: true });

export const textoObrigatorio = (minimo: number, maximo: number) =>
  z.string().min(minimo).max(maximo).refine((valor) => valor.trim().length > 0, {
    message: "Texto não pode conter apenas espaços",
  });

export const versaoEsquemaSchema = z.literal(VERSAO_ESQUEMA);
