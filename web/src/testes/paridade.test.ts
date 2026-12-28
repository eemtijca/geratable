// Verificação cruzada dos JSONs reemitidos pelo System.Text.Json contra o Zod.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARQUIVOS_CENARIOS, RAIZ_REPOSITORIO, encontrarNulos } from "./auxiliares";
import {
  projetoGradeSchema,
  requisicaoOtimizacaoSchema,
  resultadoOtimizacaoSchema,
} from "../contratos/indice";

const ambiente = process.env.GERATABLE_ROUNDTRIP_CSHARP;
if (ambiente && !fs.existsSync(ambiente)) {
  throw new Error(`GERATABLE_ROUNDTRIP_CSHARP aponta para diretório inexistente: ${ambiente}`);
}
const diretorio = ambiente ?? path.join(RAIZ_REPOSITORIO, "artifacts", "roundtrip-csharp");
const disponivel = fs.existsSync(diretorio);

describe.skipIf(!disponivel)("paridade C# -> Zod", () => {
  it("valida os oito cenários reemitidos pelo C#", () => {
    for (const arquivo of ARQUIVOS_CENARIOS) {
      const caminho = path.join(diretorio, `roundtrip_${arquivo}`);
      expect(fs.existsSync(caminho), caminho).toBe(true);
      const texto = fs.readFileSync(caminho, "utf8");
      expect(texto).not.toContain(":null");
      const bruto = JSON.parse(texto) as unknown;
      expect(encontrarNulos(bruto)).toEqual([]);
      const resultado = projetoGradeSchema.safeParse(bruto);
      expect(resultado.success, resultado.success ? "" : resultado.error.message).toBe(true);
    }
  });

  it("valida RequisicaoOtimizacao do Cenário 05 reemitida pelo C#", () => {
    const caminho = path.join(diretorio, "requisicao_05.json");
    const texto = fs.readFileSync(caminho, "utf8");
    expect(texto).not.toContain(":null");
    expect(Buffer.byteLength(texto, "utf8")).toBeLessThan(2 * 1024 * 1024);
    const resultado = requisicaoOtimizacaoSchema.safeParse(JSON.parse(texto));
    expect(resultado.success, resultado.success ? "" : resultado.error.message).toBe(true);
  });

  it("valida os resultados com IIS e perturbação reemitidos pelo C#", () => {
    for (const arquivo of ["resultado_iis.json", "resultado_perturbacao.json"]) {
      const texto = fs.readFileSync(path.join(diretorio, arquivo), "utf8");
      expect(texto).not.toContain(":null");
      const bruto = JSON.parse(texto) as unknown;
      expect(encontrarNulos(bruto)).toEqual([]);
      const resultado = resultadoOtimizacaoSchema.safeParse(bruto);
      expect(resultado.success, `${arquivo}: ${resultado.success ? "" : resultado.error.message}`).toBe(
        true,
      );
    }
  });
});
