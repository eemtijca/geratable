// Validacao cruzada dos resultados emitidos pelo laboratorio Python contra o Zod.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encontrarNulos } from "./auxiliares";
import { projetoGradeSchema } from "../contratos/indice";

const ambiente = process.env.GERATABLE_SAIDA_PYTHON;
const criado = ambiente ? fs.existsSync(ambiente) : false;
if (ambiente) {
  expect(fs.existsSync(ambiente), `Diretório inexistente: ${ambiente}`).toBe(true);
}

describe.skipIf(!ambiente || !criado)("saídas Python -> Zod", () => {
  it("valida todos os projetos com resultado emitidos pelo Python", () => {
    const arquivos = fs
      .readdirSync(ambiente as string)
      .filter((nome) => /^projeto_com_resultado_.*\.grade\.json$/.test(nome))
      .sort();
    expect(arquivos.length).toBeGreaterThan(0);
    for (const nome of arquivos) {
      const texto = fs.readFileSync(path.join(ambiente as string, nome), "utf8");
      expect(texto, nome).not.toContain(":null");
      const bruto = JSON.parse(texto) as unknown;
      expect(encontrarNulos(bruto), nome).toEqual([]);
      const resultado = projetoGradeSchema.safeParse(bruto);
      expect(resultado.success, `${nome}: ${resultado.success ? "" : resultado.error.message}`).toBe(
        true,
      );
    }
  });
});
