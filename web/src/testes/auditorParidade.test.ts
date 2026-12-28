// Paridade do validador TypeScript contra as saídas reais do MotorCli nos 8 cenários.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARQUIVOS_CENARIOS, RAIZ_REPOSITORIO, lerProjetoCenario } from "./auxiliares";
import { auditarGrade, idAuditoriaSeguro } from "../dominio/auditor";
import { projetarRequisicaoOtimizacao, resultadoOtimizacaoSchema } from "../contratos/indice";
import { idSeguro } from "../dominio/hash";

const DIR_FIXTURES = path.join(RAIZ_REPOSITORIO, "web", "src", "testes", "fixtures", "saidas-motor");
const PARIDADE_CSHARP = JSON.parse(
  fs.readFileSync(path.join(RAIZ_REPOSITORIO, "web", "src", "testes", "fixtures", "paridade-auditoria.json"), "utf8"),
) as Array<{
  cenario: string;
  valido: boolean;
  erros: string[];
  penalidadeObrigatoria: number;
  penalidadePreferencial: number;
  custoTotal: number;
  contagens: Record<string, number>;
  itens: Array<{
    id: string;
    idRegra: string;
    origem: string;
    rigor: string;
    satisfeita: boolean;
    violacoes: number;
    penalidade: number;
    descricao: string;
  }>;
}>;

function carregarResultadoFixture(indice: number) {
  const nome = `resultado_${String(indice + 1).padStart(2, "0")}.json`;
  const texto = fs.readFileSync(path.join(DIR_FIXTURES, nome), "utf8");
  return resultadoOtimizacaoSchema.parse(JSON.parse(texto));
}

describe("paridade do auditor TypeScript com o auditor C#", () => {
  it("reproduz idSeguro com SHA-1", () => {
    expect(idSeguro("aud_global_", "chave")).toBe("aud_global_chave");
    expect(idSeguro("aud_regra_", "a".repeat(100))).toBe("aud_regra__7f900025");
    expect(idAuditoriaSeguro("aud_regra_", "a".repeat(100))).toBe("aud_regra__7f900025");
  });

  it.each(ARQUIVOS_CENARIOS.map((arquivo, i) => [arquivo, i] as const))(
    "cenário %s: auditoria recalculada idêntica à do backend",
    (arquivo, indice) => {
      const projeto = lerProjetoCenario(arquivo);
      const cenario = projeto.cenarios.find((c) => c.perturbacao.ativa) ?? projeto.cenarios[0]!;
      const requisicao = projetarRequisicaoOtimizacao(projeto, cenario.id);
      const resultado = carregarResultadoFixture(indice);
      const relatorio = auditarGrade(requisicao, resultado);
      expect(relatorio.erros, arquivo).toEqual([]);
      expect(relatorio.valido, arquivo).toBe(true);
      expect(relatorio.custoTotal).toBe(resultado.metricas.custoTotal);
      expect(relatorio.penalidadeObrigatoria).toBe(resultado.metricas.penalidadeObrigatoria);
      expect(relatorio.penalidadePreferencial).toBe(resultado.metricas.penalidadePreferencial);
      const esperado = PARIDADE_CSHARP[indice]!;
      expect(esperado.cenario).toBe(arquivo);
      expect(relatorio.valido).toBe(esperado.valido);
      expect(relatorio.erros).toEqual(esperado.erros);
      expect(relatorio.penalidadeObrigatoria).toBe(esperado.penalidadeObrigatoria);
      expect(relatorio.penalidadePreferencial).toBe(esperado.penalidadePreferencial);
      expect(relatorio.custoTotal).toBe(esperado.custoTotal);
      expect(relatorio.contagens).toEqual(esperado.contagens);
      const formatarItens = (itens: typeof relatorio.itens | typeof esperado.itens) =>
        [...itens]
          .map((i) => ({
            id: i.id,
            idRegra: i.idRegra,
            origem: i.origem,
            rigor: i.rigor,
            satisfeita: i.satisfeita,
            violacoes: i.violacoes,
            penalidade: i.penalidade,
            descricao: i.descricao,
          }))
          .sort((a, b) => `${a.origem}:${a.idRegra}`.localeCompare(`${b.origem}:${b.idRegra}`));
      expect(formatarItens(relatorio.itens)).toEqual(formatarItens(esperado.itens));
      expect(relatorio.itens.length).toBe(resultado.auditoria.length);
      for (const emitido of resultado.auditoria) {
        const recalculado = relatorio.itens.find(
          (i) => i.origem === emitido.origem && i.idRegra === emitido.idRegra,
        );
        expect(recalculado, `${arquivo}: ${emitido.idRegra}`).toBeDefined();
        expect(recalculado!.satisfeita).toBe(emitido.satisfeita);
        expect(recalculado!.violacoes).toBe(emitido.violacoes);
        expect(recalculado!.penalidade).toBeCloseTo(emitido.penalidade, 6);
        expect(recalculado!.rigor).toBe(emitido.rigor);
      }
      if (resultado.status !== "inviavel") {
        expect(relatorio.contagens.janelasTotais).toBeGreaterThanOrEqual(0);
      }
    },
  );
});
