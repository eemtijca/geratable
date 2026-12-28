// Primitivas compartilhadas pelo contrato .grade.json v1 em Zod.
import { z } from "./zod";

export const VERSAO_ESQUEMA = 1 as const;
export const PROFUNDIDADE_MAXIMA_JSON = 16;
export const LIMITE_REQUISICAO_BYTES = 2 * 1024 * 1024;

export const identificadorSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/, "Identificador inválido");

export const corHexSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Cor hexadecimal inválida");

export const dataHoraSchema = z.iso.datetime({ offset: true });

export const textoObrigatorio = (minimo: number, maximo: number) =>
  z.string().min(minimo).max(maximo).refine((valor) => valor.trim().length > 0, {
    message: "Texto não pode conter apenas espaços",
  });

export const versaoEsquemaSchema = z.literal(VERSAO_ESQUEMA);

export function possuiDuplicados<T>(valores: readonly T[]): boolean {
  return new Set(valores).size !== valores.length;
}

export function idsUnicos(campo: string) {
  return (ids: readonly string[], ctx: z.RefinementCtx): void => {
    if (possuiDuplicados(ids)) {
      ctx.addIssue({
        code: "custom",
        path: [campo],
        message: `${campo}: id duplicado`,
      });
    }
  };
}
