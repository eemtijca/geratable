// Testes dos exemplos completos de resultado, IIS e diferença de perturbação.
import { describe, expect, it } from "vitest";
import {
  ARQUIVOS_CENARIOS,
  criarResultadoIis,
  criarResultadoPerturbacao,
  encontrarNulos,
  lerProjetoCenario,
} from "./auxiliares";
import {
  resultadoOtimizacaoSchema,
  type ResultadoOtimizacao,
} from "../contratos/indice";

describe("resultado da otimização, IIS e perturbação", () => {
  const projeto06 = lerProjetoCenario(ARQUIVOS_CENARIOS[5]);
  const projeto07 = lerProjetoCenario(ARQUIVOS_CENARIOS[6]);

  it("valida resultado inviável com diagnóstico IIS completo", () => {
    const resultado = criarResultadoIis(projeto06);
    const validado = resultadoOtimizacaoSchema.safeParse(resultado);
    expect(validado.success, validado.success ? "" : validado.error.message).toBe(true);
    expect(resultado.status).toBe("inviavel");
    expect(resultado.diagnosticoInviabilidade?.minimalidadeVerificada).toBe(true);
    expect(resultado.diagnosticoInviabilidade?.regrasConflitantes.length).toBeGreaterThan(0);
    expect(resultado.diagnosticoInviabilidade?.acoesSugeridas.length).toBeGreaterThan(0);
    const reserializado = JSON.parse(JSON.stringify(resultado)) as unknown;
    expect(encontrarNulos(reserializado)).toEqual([]);
  });

  it("valida resultado viável com diferença de perturbação completa", () => {
    const resultado = criarResultadoPerturbacao(projeto07);
    const validado = resultadoOtimizacaoSchema.safeParse(resultado);
    expect(validado.success, validado.success ? "" : validado.error.message).toBe(true);
    expect(resultado.status).toBe("viavel");
    expect(resultado.diferencaPerturbacao?.totaisAlterados).toBe(1);
    expect(resultado.diferencaPerturbacao?.alteracoes).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(resultado))).not.toHaveProperty("diagnosticoInviabilidade");
  });

  it("rejeita status inválido, métrica negativa e bloco IIS incompleto", () => {
    const base = criarResultadoIis(projeto06);
    expect(resultadoOtimizacaoSchema.safeParse({ ...base, status: "desconhecido" }).success).toBe(
      false,
    );
    const metricaInvalida: ResultadoOtimizacao = {
      ...base,
      metricas: { ...base.metricas, picoMemoriaMb: -1 },
    };
    expect(resultadoOtimizacaoSchema.safeParse(metricaInvalida).success).toBe(false);
    const iisIncompleto = {
      ...base,
      diagnosticoInviabilidade: { resumo: "sem campos obrigatórios" },
    };
    expect(resultadoOtimizacaoSchema.safeParse(iisIncompleto).success).toBe(false);
    expect(
      resultadoOtimizacaoSchema.safeParse({
        ...base,
        diferencaPerturbacao: {
          ...criarResultadoPerturbacao(projeto07).diferencaPerturbacao,
          percentualPreservado: 150,
        },
      }).success,
    ).toBe(false);
  });

  it("aceita resultado sem blocos opcionais e sem propriedades nulas", () => {
    const base = criarResultadoIis(projeto06);
    const simples: ResultadoOtimizacao = {
      ...base,
      status: "viavel",
      metricas: {
        tempoMontagemMs: 1,
        tempoBuscaMs: 1,
        picoMemoriaMb: 1,
        custoTotal: 0,
        penalidadeObrigatoria: 0,
        penalidadePreferencial: 0,
        otimoComprovado: true,
      },
      diagnosticoInviabilidade: undefined,
      diferencaPerturbacao: undefined,
    };
    const json = JSON.stringify(simples);
    expect(json).not.toContain("diagnosticoInviabilidade");
    expect(json).not.toContain("diferencaPerturbacao");
    expect(resultadoOtimizacaoSchema.safeParse(simples).success).toBe(true);
  });
});
