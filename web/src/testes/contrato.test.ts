// Testes de validação, migração, integridade e projeção do contrato v1.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ARQUIVOS_CENARIOS,
  RAIZ_REPOSITORIO,
  caminhoCenario,
  encontrarNulos,
  lerProjetoCenario,
  lerTextoCenario,
} from "./auxiliares";
import {
  LIMITE_REQUISICAO_BYTES,
  carregarProjetoGrade,
  projetoGradeSchema,
  projetarRequisicaoOtimizacao,
  requisicaoOtimizacaoSchema,
  type ProjetoGrade,
} from "../contratos/indice";

function clonarCenario(arquivo: string): Record<string, unknown> {
  return JSON.parse(lerTextoCenario(arquivo)) as Record<string, unknown>;
}

describe("contrato .grade.json v1", () => {
  it.each(ARQUIVOS_CENARIOS)("valida o cenário %s sem nulos e com integridade", (arquivo) => {
    const bruto = JSON.parse(lerTextoCenario(arquivo)) as unknown;
    expect(encontrarNulos(bruto)).toEqual([]);
    const resultado = projetoGradeSchema.safeParse(bruto);
    expect(resultado.success, resultado.success ? "" : resultado.error.message).toBe(true);
    const lido = carregarProjetoGrade(JSON.stringify(bruto));
    expect(lido.sucesso).toBe(true);
  });

  it("mantém os oito arquivos de benchmark presentes", () => {
    const arquivos = fs
      .readdirSync(path.join(RAIZ_REPOSITORIO, "benchmarks", "cenarios"))
      .filter((nome) => nome.endsWith(".grade.json"))
      .sort();
    expect(arquivos).toEqual([...ARQUIVOS_CENARIOS]);
  });

  it("retorna erro estruturado para versão não suportada", () => {
    const bruto = clonarCenario(ARQUIVOS_CENARIOS[0]);
    bruto.versaoEsquema = 2;
    const resultado = carregarProjetoGrade(bruto);
    expect(resultado.sucesso).toBe(false);
    if (!resultado.sucesso) {
      expect(resultado.erro.codigo).toBe("versao_nao_suportada");
      expect(resultado.erro.versaoRecebida).toBe(2);
      expect(resultado.erro.caminho).toBe("versaoEsquema");
    }
  });

  it("retorna erro estruturado para JSON malformado e raiz inválida", () => {
    const malformado = carregarProjetoGrade("{");
    expect(malformado.sucesso).toBe(false);
    if (!malformado.sucesso) expect(malformado.erro.codigo).toBe("json_invalido");

    const lista = carregarProjetoGrade("[]");
    expect(lista.sucesso).toBe(false);
    if (!lista.sucesso) expect(lista.erro.codigo).toBe("json_invalido");
  });

  it("rejeita faixa numérica, enum e campo desconhecido", () => {
    const anoInvalido = clonarCenario(ARQUIVOS_CENARIOS[0]);
    (anoInvalido.projeto as Record<string, unknown>).anoLetivo = 1999;
    expect(projetoGradeSchema.safeParse(anoInvalido).success).toBe(false);

    const enumInvalido = clonarCenario(ARQUIVOS_CENARIOS[0]);
    const entidades = enumInvalido.entidades as { disciplinas: Array<Record<string, unknown>> };
    entidades.disciplinas[0]!.cargaCognitiva = "altissima";
    expect(projetoGradeSchema.safeParse(enumInvalido).success).toBe(false);

    const campoDesconhecido = clonarCenario(ARQUIVOS_CENARIOS[0]);
    campoDesconhecido.campoInventado = true;
    expect(projetoGradeSchema.safeParse(campoDesconhecido).success).toBe(false);

    const semObrigatorio = clonarCenario(ARQUIVOS_CENARIOS[0]);
    delete semObrigatorio.projeto;
    expect(projetoGradeSchema.safeParse(semObrigatorio).success).toBe(false);
  });

  it("rejeita integridade referencial quebrada e campos opcionais nulos", () => {
    const refInvalida = clonarCenario(ARQUIVOS_CENARIOS[0]);
    const matriz = refInvalida.matrizCurricular as Array<Record<string, unknown>>;
    matriz[0]!.idDisciplina = "disciplina_inexistente";
    expect(projetoGradeSchema.safeParse(refInvalida).success).toBe(false);

    const nuloExplicito = clonarCenario(ARQUIVOS_CENARIOS[0]);
    const turmas = (nuloExplicito.entidades as { turmas: Array<Record<string, unknown>> }).turmas;
    turmas[0]!.idTurmaPai = null;
    expect(projetoGradeSchema.safeParse(nuloExplicito).success).toBe(false);
  });

  it("projeta o cenário ativo do Cenário 05 respeitando o teto de 2 MB", () => {
    const projeto05 = lerProjetoCenario(ARQUIVOS_CENARIOS[4]);
    const requisicao = projetarRequisicaoOtimizacao(projeto05, projeto05.cenarios[0]!.id);
    const validada = requisicaoOtimizacaoSchema.safeParse(requisicao);
    expect(validada.success, validada.success ? "" : validada.error.message).toBe(true);
    const json = JSON.stringify(requisicao);
    const bytes = Buffer.byteLength(json, "utf8");
    expect(bytes).toBeLessThan(LIMITE_REQUISICAO_BYTES);
    expect(bytes).toBeLessThan(400 * 1024);
    expect(JSON.parse(json)).not.toHaveProperty("alocacoesBase");
    expect(json).not.toContain(":null");
  });

  it("projeta cenário de perturbação com alocações base e valida travas", () => {
    const projeto07 = lerProjetoCenario(ARQUIVOS_CENARIOS[6]);
    const cenario = projeto07.cenarios[1]!;
    const requisicao = projetarRequisicaoOtimizacao(projeto07, cenario.id);
    expect(requisicao.perturbacao.ativa).toBe(true);
    expect(requisicao.alocacoesBase).toHaveLength(580);
    expect(requisicao.travas).toHaveLength(87);
    expect(requisicaoOtimizacaoSchema.safeParse(requisicao).success).toBe(true);
  });

  it("rejeita requisição com perturbação ativa sem alocações base", () => {
    const projeto07 = lerProjetoCenario(ARQUIVOS_CENARIOS[6]);
    const requisicao = projetarRequisicaoOtimizacao(projeto07, projeto07.cenarios[1]!.id);
    const semBase = { ...requisicao };
    delete semBase.alocacoesBase;
    expect(requisicaoOtimizacaoSchema.safeParse(semBase).success).toBe(false);
  });

  it("mantém a matriz e os totais declarados dos cenários", () => {
    const esperados: Record<(typeof ARQUIVOS_CENARIOS)[number], number> = {
      "01_escola_pequena_referencia.grade.json": 200,
      "02_escola_media_multiturno.grade.json": 580,
      "03_tempo_integral_tecnico.grade.json": 620,
      "04_turnos_duracoes_diferentes.grade.json": 340,
      "05_escola_grande_estresse_vps.grade.json": 900,
      "06_inviavel_iis_combinatorio.grade.json": 300,
      "07_perturbacao_minima_meio_semestre.grade.json": 580,
      "08_catalogo_completo_regras.grade.json": 154,
    };
    for (const arquivo of ARQUIVOS_CENARIOS) {
      const projeto: ProjetoGrade = lerProjetoCenario(arquivo);
      const total = projeto.matrizCurricular.reduce(
        (soma, evento) => soma + evento.aulasSemanais * evento.idTurmas.length,
        0,
      );
      expect(total, arquivo).toBe(esperados[arquivo]);
    }
  });

  it("protege arquivos locais de ambiente e mantém os cenários versionados", () => {
    const gitignore = fs.readFileSync(path.join(RAIZ_REPOSITORIO, ".gitignore"), "utf8");
    expect(gitignore).toContain(".env");
    expect(fs.existsSync(path.join(RAIZ_REPOSITORIO, ".env.example"))).toBe(true);
    expect(fs.existsSync(caminhoCenario(ARQUIVOS_CENARIOS[0]))).toBe(true);
  });
});
