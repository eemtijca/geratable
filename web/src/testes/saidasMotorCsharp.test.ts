// Validação cruzada dos resultados emitidos pelo MotorCli C# contra o Zod estrito.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encontrarNulos } from "./auxiliares";
import { projetoGradeSchema } from "../contratos/indice";

type ResultadoResumo = {
  status?: string;
  diagnosticoInviabilidade?: unknown;
  diferencaPerturbacao?: unknown;
};
type ProjetoResumo = {
  cenarios?: Array<{ resultado?: ResultadoResumo }>;
};

const ambiente = process.env.GERATABLE_SAIDA_CSHARP;
const criado = ambiente ? fs.existsSync(ambiente) : false;
if (ambiente) {
  expect(fs.existsSync(ambiente), `Diretório inexistente: ${ambiente}`).toBe(true);
}

describe.skipIf(!ambiente || !criado)("saídas MotorCli C# -> Zod", () => {
  it("valida cenário viável, diagnóstico IIS e diferença de perturbação sem nulos", () => {
    const arquivos = fs
      .readdirSync(ambiente as string)
      .filter((nome) => /^projeto_com_resultado_.*\.grade\.json$/.test(nome))
      .sort();
    expect(arquivos.length).toBeGreaterThanOrEqual(3);

    let viuViavel = false;
    let viuInviavel = false;
    let viuPerturbacao = false;
    for (const nome of arquivos) {
      const texto = fs.readFileSync(path.join(ambiente as string, nome), "utf8");
      expect(texto, nome).not.toContain(":null");
      const bruto = JSON.parse(texto) as unknown;
      expect(encontrarNulos(bruto), nome).toEqual([]);
      const resultado = projetoGradeSchema.safeParse(bruto);
      expect(resultado.success, `${nome}: ${resultado.success ? "" : resultado.error.message}`).toBe(
        true,
      );
      const projeto = bruto as ProjetoResumo;
      for (const cenario of projeto.cenarios ?? []) {
        const resultadoCenario = cenario.resultado;
        if (resultadoCenario?.status === "viavel" || resultadoCenario?.status === "otimo") {
          viuViavel = true;
        }
        if (resultadoCenario?.diagnosticoInviabilidade) {
          viuInviavel = true;
        }
        if (resultadoCenario?.diferencaPerturbacao) {
          viuPerturbacao = true;
        }
      }
    }
    expect(viuViavel, "nenhuma saída viável/ótima validada").toBe(true);
    expect(viuInviavel, "nenhuma saída com diagnosticoInviabilidade validada").toBe(true);
    expect(viuPerturbacao, "nenhuma saída com diferencaPerturbacao validada").toBe(true);
  });
});
