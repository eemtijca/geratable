// Testes positivos e negativos dos oito templates polimórficos de regras.
import { describe, expect, it } from "vitest";
import { ARQUIVOS_CENARIOS, lerProjetoCenario } from "./auxiliares";
import {
  projetoGradeSchema,
  regraPersonalizadaSchema,
  type RegraPersonalizada,
} from "../contratos/indice";

type TipoRegra = RegraPersonalizada["tipo"];

const TIPOS: TipoRegra[] = [
  "maximo_consecutivas",
  "maximo_dias_trabalho",
  "evitar_apos_disciplina",
  "descanso_interjornada",
  "eventos_sincronizados",
  "preferencia_faixa_horaria",
  "intervalo_minimo_dias",
  "maximo_aulas_dia_disciplina",
];

function tornarInvalida(regra: RegraPersonalizada): Record<string, unknown> {
  const copia = structuredClone(regra) as unknown as Record<string, unknown>;
  switch (regra.tipo) {
    case "maximo_consecutivas":
      copia.maximoTempos = 0;
      break;
    case "maximo_dias_trabalho":
      copia.maximoDias = 8;
      break;
    case "evitar_apos_disciplina":
      copia.idsTurmas = [];
      break;
    case "descanso_interjornada":
      copia.indicesTemposFinais = [];
      break;
    case "eventos_sincronizados":
      copia.idsEventos = ["apenas_um"];
      break;
    case "preferencia_faixa_horaria":
      copia.horarios = [];
      break;
    case "intervalo_minimo_dias":
      copia.minimoDias = 0;
      break;
    case "maximo_aulas_dia_disciplina":
      copia.maximoAulasPorDia = 0;
      break;
  }
  return copia;
}

describe("regras personalizadas polimórficas", () => {
  const projeto08 = lerProjetoCenario(ARQUIVOS_CENARIOS[7]);
  const regras = projeto08.restricoes.regrasPersonalizadas;

  it("o Cenário 08 contém os oito tipos nos dois rigores", () => {
    for (const tipo of TIPOS) {
      expect(regras.some((r) => r.tipo === tipo && r.rigor === "obrigatoria"), tipo).toBe(true);
      expect(regras.some((r) => r.tipo === tipo && r.rigor === "preferencial"), tipo).toBe(true);
    }
  });

  it.each(TIPOS)("aceita e rejeita variações inválidas do template %s", (tipo) => {
    const regra = regras.find((r) => r.tipo === tipo);
    expect(regra).toBeDefined();
    if (!regra) return;
    const positivo = regraPersonalizadaSchema.safeParse(regra);
    expect(positivo.success, positivo.success ? "" : positivo.error.message).toBe(true);
    const negativo = regraPersonalizadaSchema.safeParse(tornarInvalida(regra));
    expect(negativo.success).toBe(false);
  });

  it("rejeita discriminador desconhecido e campo extra", () => {
    const valida = regras[0]!;
    expect(
      regraPersonalizadaSchema.safeParse({ ...valida, tipo: "regra_desconhecida" }).success,
    ).toBe(false);
    expect(regraPersonalizadaSchema.safeParse({ ...valida, campoExtra: 1 }).success).toBe(false);
  });

  it("rejeita rótulo acima de 160 caracteres e peso negativo", () => {
    const valida = regras[0]!;
    expect(
      regraPersonalizadaSchema.safeParse({ ...valida, rotulo: "x".repeat(161) }).success,
    ).toBe(false);
    expect(regraPersonalizadaSchema.safeParse({ ...valida, peso: -1 }).success).toBe(false);
  });

  it("rejeita disciplinas iguais em evitar_apos_disciplina na integridade do projeto", () => {
    const bruto = JSON.parse(
      JSON.stringify(projeto08),
    ) as typeof projeto08;
    const regra = bruto.restricoes.regrasPersonalizadas.find(
      (r) => r.tipo === "evitar_apos_disciplina",
    );
    if (!regra || regra.tipo !== "evitar_apos_disciplina") throw new Error("Regra ausente");
    regra.idDisciplinaSegunda = regra.idDisciplinaPrimeira;
    expect(projetoGradeSchema.safeParse(bruto).success).toBe(false);
  });
});
