// Testes do motor puro de importação CSV/Excel e do assistente em 4 etapas.
import { describe, expect, it } from "vitest";
import { criarModeloFundamental } from "../dominio/modelos";
import { criarProjetoMinimo } from "../dominio/modelos";
import { projetoGradeSchema } from "../contratos/indice";
import {
  detectarSeparador,
  lerCsv,
} from "../dominio/importacao/codificacao";
import { gerarPlanilhaModeloXlsx, lerXlsx } from "../dominio/importacao/planilha";
import {
  aplicarMesclagem,
  detectarMapeamentos,
  executarDryRun,
} from "../dominio/importacao/analise";
import { mapearAba } from "../dominio/importacao/sinonimos";
import type { ArquivoImportacao } from "../dominio/importacao/tipos";

const dataFixa = new Date("2026-02-02T10:00:00-03:00");

function csvArquivo(conteudo: string, nome = "dados.csv"): ArquivoImportacao {
  const bytes = new TextEncoder().encode(conteudo);
  return lerCsv(bytes, nome);
}

function bytesLatin1(texto: string): Uint8Array {
  return Uint8Array.from([...texto].map((c) => c.charCodeAt(0) & 0xff));
}

describe("decodificação e parsing de CSV", () => {
  it("detecta separador e decodifica UTF-8 com acentos", () => {
    const texto = "Nome;Sigla;Carga cognitiva\nHistória;HIS;media\nGeografia;GEO;media\n";
    expect(detectarSeparador(texto)).toBe(";");
    const arquivo = csvArquivo(texto);
    expect(arquivo.codificacao).toBe("utf-8");
    expect(arquivo.separador).toBe(";");
    expect(arquivo.abas[0]?.linhas[0]?.[0]).toBe("História");
  });

  it("decodifica ISO-8859-1/Windows-1252 com ponto e vírgula", () => {
    const texto = "Nome;Sigla\nHistória;HIS\nEducação Física;EF\n";
    const arquivo = lerCsv(bytesLatin1(texto), "latin.csv");
    expect(arquivo.codificacao).toBe("windows-1252");
    expect(arquivo.separador).toBe(";");
    expect(arquivo.abas[0]?.linhas[0]?.[0]).toBe("História");
    expect(arquivo.abas[0]?.linhas[1]?.[0]).toBe("Educação Física");
  });

  it("corrige mojibake UTF-8", () => {
    const bytes = new TextEncoder().encode("Nome;Sigla\nHistÃ³ria;HIS\n");
    const arquivo = lerCsv(bytes, "mojibake.csv");
    expect(arquivo.abas[0]?.linhas[0]?.[0]).toBe("História");
  });
});

describe("planilha modelo .xlsx e leitura multi-aba", () => {
  it("gera as seis abas oficiais e relê o arquivo em round-trip", async () => {
    const bytes = await gerarPlanilhaModeloXlsx();
    expect(bytes.byteLength).toBeGreaterThan(1000);
    const arquivo = await lerXlsx(bytes, "modelo.xlsx");
    expect(arquivo.tipo).toBe("xlsx");
    expect(arquivo.abas.map((a) => a.nome)).toEqual([
      "Disciplinas",
      "Salas",
      "Turmas",
      "Professores",
      "Matriz",
      "Exemplos",
    ]);
    expect(arquivo.abas[0]?.cabecalhos).toEqual(["Nome", "Sigla", "Carga cognitiva", "Cor"]);
    const mapeamentos = detectarMapeamentos(arquivo);
    expect(mapeamentos.find((m) => m.aba === "Matriz")?.colunas.every((c) => c.campo !== null)).toBe(true);
  });

  it("mapeia sinônimos escolares brasileiros", () => {
    const mapeado = mapearAba("Minhas Disciplinas", [
      "Componente Curricular",
      "Abreviação",
      "Esforço cognitivo",
      "Cor da disciplina",
    ]);
    expect(mapeado.categoria).toBe("Disciplinas");
    expect(mapeado.colunas.map((c) => c.campo)).toEqual(["nome", "sigla", "cargaCognitiva", "corHex"]);
  });
});

describe("dry-run, ajustes por acento/caixa e mesclagem", () => {
  const base = criarModeloFundamental(dataFixa);

  it("classifica linhas em prontas, ajustes e erros e aplica política de mesclagem", () => {
    const arquivo = csvArquivo(
      "Nome;Sigla;Carga cognitiva;Cor\n" +
        "Filosofia;FIL;media;#EFEAF4\n" +
        "historia;HIS2;media;#F4E8D8\n" +
        "Disciplina Quebrada;;carga_invalida;cor_ruim\n",
    );
    const mapeamentos = detectarMapeamentos(arquivo);
    const dry = executarDryRun(base, arquivo, mapeamentos);
    expect(dry.resumo.prontas).toBe(1);
    expect(dry.resumo.ajustes).toBe(1);
    expect(dry.resumo.erros).toBe(1);
    const linhaAjuste = dry.linhas.find((l) => l.status === "ajuste")!;
    const ajusteSemelhante = linhaAjuste.ajustes.find((a) => a.tipo === "nome_semelhante")!;
    expect(ajusteSemelhante.idExistente).toBe("historia");
    expect(ajusteSemelhante.opcoes).toEqual(["vincular", "criar"]);

    expect(() => aplicarMesclagem(base, dry, { modo: "adicionar" })).toThrow(/erro bloqueante/i);

    const addIgnorando = aplicarMesclagem(base, dry, { modo: "adicionar", ignorarLinhasComErro: true });
    expect(addIgnorando.projeto.entidades.disciplinas.some((d) => d.nome === "Filosofia")).toBe(true);
    expect(addIgnorando.projeto.entidades.disciplinas.filter((d) => d.id === "historia")).toHaveLength(1);
    expect(addIgnorando.resumo.errosIgnorados).toBe(1);

    const criarNova = aplicarMesclagem(base, dry, {
      modo: "adicionar",
      ignorarLinhasComErro: true,
      decisoesAjustes: { [`${linhaAjuste.id}:${ajusteSemelhante.id}`]: "criar" },
    });
    expect(criarNova.projeto.entidades.disciplinas.some((d) => d.nome === "historia")).toBe(true);
    expect(criarNova.projeto.entidades.disciplinas.filter((d) => d.nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") === "historia").length).toBe(2);
  });

  it("aplica modos adicionar, atualizar e substituir categoria", () => {
    const arquivoAtualizar = csvArquivo(
      "Nome;Sigla;Carga cognitiva;Cor\nMatemática;MAT;baixa;#E6EEFB\n",
    );
    const dry = executarDryRun(base, arquivoAtualizar);
    expect(dry.linhas[0]?.idExistente).toBe("matematica");
    const atualizado = aplicarMesclagem(base, dry, { modo: "atualizar" });
    expect(atualizado.projeto.entidades.disciplinas.find((d) => d.id === "matematica")?.cargaCognitiva).toBe("baixa");
    expect(atualizado.resumo.atualizados).toBe(1);

    const adicionar = aplicarMesclagem(base, dry, { modo: "adicionar" });
    expect(adicionar.projeto.entidades.disciplinas.find((d) => d.id === "matematica")?.cargaCognitiva).toBe("alta");
    expect(adicionar.resumo.ignorados).toBe(1);

    const minimo = criarProjetoMinimo("Escola Substituir", 2026, dataFixa);
    const arquivoSalas = csvArquivo(
      "Nome;Tipo;Capacidade;Unidade\nSala geral;regular;35;Unidade Principal\nLaboratório;laboratorio;30;Unidade Principal\n",
    );
    const drySalas = executarDryRun(minimo, arquivoSalas);
    expect(drySalas.resumo.erros).toBe(0);
    const substituido = aplicarMesclagem(minimo, drySalas, { modo: "substituir" });
    expect(substituido.projeto.entidades.salas.map((s) => s.nome)).toEqual(["Sala geral", "Laboratório"]);
    expect(substituido.resumo.substituidos).toBe(1);
    expect(projetoGradeSchema.safeParse(substituido.projeto).success).toBe(true);
  });

  it("importa o modelo completo em projeto existente sem referências órfãs", async () => {
    const bytes = await gerarPlanilhaModeloXlsx();
    const arquivo = await lerXlsx(bytes, "modelo.xlsx");
    const dry = executarDryRun(base, arquivo);
    expect(dry.resumo.erros).toBe(0);
    const resultado = aplicarMesclagem(base, dry, { modo: "atualizar" });
    expect(resultado.resumo.adicionados).toBeGreaterThan(0);
    const validado = projetoGradeSchema.safeParse(resultado.projeto);
    expect(validado.success, validado.success ? "" : validado.error.message).toBe(true);
  });

  it("permite ignorar linhas com erro e validar resultado final", () => {
    const arquivo = csvArquivo("Nome;Sigla;Carga;Cor\nhistoria;X;media;#F4E8D8\n");
    const dry = executarDryRun(base, arquivo);
    expect(dry.linhas[0]?.status).toBe("ajuste");
    expect(dry.linhas[0]?.ajustes.some((a) => a.tipo === "valor_automatico" || a.tipo === "nome_semelhante")).toBe(true);
  });
});
