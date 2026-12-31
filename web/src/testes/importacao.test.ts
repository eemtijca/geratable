// Importação de CSV e Excel: leitura do arquivo, reconhecimento das colunas e a passada sobre as linhas.
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { conferirProjeto } from "../dominio/coerencia";
import { lerCsv, type AbaPlanilha } from "../dominio/importacao/codificacao";
import { importar, preverImportacao, resumirMudancas, type LeituraDaAba } from "../dominio/importacao/importar";
import { gerarPlanilhaModeloXlsx, lerXlsx } from "../dominio/importacao/planilha";
import { mapearAba, mapearColunas } from "../dominio/importacao/sinonimos";
import { criarModeloFundamental, criarProjetoEmBranco } from "../dominio/modelos";
import { calcularProntidao } from "../dominio/prontidao";
import { projetoComResultado } from "./auxiliaresGrade";

const dataFixa = new Date("2026-02-02T10:00:00-03:00");
const emBranco = () => criarProjetoEmBranco("Escola Nova", 2026, dataFixa);
const existente = () => criarModeloFundamental(dataFixa);

const csv = (texto: string, nome = "dados") => lerCsv(new TextEncoder().encode(texto), nome);
const celulas = (texto: string) => csv(texto).linhas.map((linha) => linha.celulas);

/** Importa as abas como a tela faz e garante que o resultado pode ser gravado. */
function importarAbas(partida: ProjetoGrade, abas: AbaPlanilha[], soOQueTraz = false) {
  const antes = structuredClone(partida);
  const resultado = importar(partida, abas.map(mapearAba), soOQueTraz);
  const conferido = conferirProjeto(resultado.projeto);
  expect(conferido.ok ? "" : conferido.motivo).toBe("");
  expect(partida).toEqual(antes);
  return resultado;
}
const importarCsvs = (partida: ProjetoGrade, ...textos: string[]) =>
  importarAbas(partida, textos.map((texto) => csv(texto)));
const nomes = (itens: readonly { nome: string }[]) => itens.map(({ nome }) => nome);
const matematicaDaPrimeiraTurma = ({ entidades, matrizCurricular }: ProjetoGrade) => {
  const { id: idDisciplina } = entidades.disciplinas.find(({ sigla }) => sigla === "MAT")!;
  return matrizCurricular.find((evento) => evento.idDisciplina === idDisciplina && evento.idTurmas[0] === entidades.turmas[0]!.id)!;
};
const erros = ({ leituras }: { leituras: LeituraDaAba[] }) =>
  leituras.flatMap((aba) => [...aba.erros, ...aba.recusadas.flatMap((recusada) => recusada.erros)]);

describe("leitura do CSV", () => {
  it("a lista dentro da célula não se confunde com o separador das colunas", () => {
    for (const [separador, lista] of [
      [";", "Matemática, Física, Química"],
      [",", "Matemática; Física; Química"],
      ["\t", "Matemática, Física; Química"],
    ] as const) {
      const linhas = [["Professor", "Disciplinas"], ["Pessoa Um", lista]].map((linha) => linha.join(separador));
      expect(celulas(linhas.join("\n"))).toEqual([["Pessoa Um", lista]]);
    }
    expect(celulas('"Nome, completo";Sigla\nHistória;HIS\n')).toEqual([["História", "HIS"]]);
    expect(celulas("Nome\nSala 1, bloco A\n")).toEqual([["Sala 1, bloco A"]]);
  });

  it("lê os acentos do UTF-8, do Windows-1252 e do UTF-8 gravado errado", () => {
    const texto = "Nome;Sigla\nEducação Física;EF\n";
    const latin1 = Uint8Array.from([...texto].map((letra) => letra.charCodeAt(0)));
    for (const bytes of [
      new TextEncoder().encode(texto),
      latin1,
      new TextEncoder().encode("Nome;Sigla\nEducaÃ§Ã£o FÃ­sica;EF\n"),
    ]) {
      expect(lerCsv(bytes, "dados").linhas).toEqual([{ numero: 2, celulas: ["Educação Física", "EF"] }]);
    }
  });

  it("o traço sozinho, “N/A” e “A definir” são uma célula vazia", () => {
    expect(celulas("Turma;Sala;Turno\n6º A;-; — \n-;N/A;-\n7º A;Sala 2-B;Manhã\n7º B;Nenhuma;a definir\n")).toEqual([
      ["6º A", "", ""],
      ["7º A", "Sala 2-B", "Manhã"],
      ["7º B", "", ""],
    ]);
  });

  it("pula o título e as linhas em branco sem perder a conta das linhas", () => {
    const aba = csv("Escola Tal;;\n;;\nTurma;Turno;Alunos\n;;\n6º A;Manhã;28\n");
    expect(aba.cabecalhos).toEqual(["Turma", "Turno", "Alunos"]);
    expect(aba.linhas).toEqual([{ numero: 5, celulas: ["6º A", "Manhã", "28"] }]);
  });
});

describe("leitura do Excel", () => {
  it("lê o que a célula mostra e trata fórmula com erro e mescla vazia como célula vazia", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Turmas");
    sheet.addRows([
      ["Escola Tal"],
      ["Turma", "Turno", "Alunos", "Sala"],
      ["6º A", "Manhã", 28, { formula: "VLOOKUP(A3,X:Y,2,0)", result: { error: "#N/A" } }],
      ["6º B", "", { formula: "14*2", result: 28 }, { error: "#REF!" }],
      [
        { richText: [{ text: "6º " }, { text: "C", font: { bold: true } }] },
        { text: "Tarde", hyperlink: "https://exemplo.test" },
        { formula: "0*2", result: 0 },
        { formula: "D1" },
      ],
    ]);
    sheet.mergeCells("B1:D1");
    sheet.mergeCells("B3:B4");
    const [aba] = await lerXlsx(new Uint8Array(await workbook.xlsx.writeBuffer()));
    expect(aba).toEqual({
      nome: "Turmas",
      cabecalhos: ["Turma", "Turno", "Alunos", "Sala"],
      linhas: [
        { numero: 3, celulas: ["6º A", "Manhã", "28", ""] },
        { numero: 4, celulas: ["6º B", "Manhã", "28", ""] },
        { numero: 5, celulas: ["6º C", "Tarde", "0", ""] },
      ],
    });
  });
});

describe("reconhecimento das colunas", () => {
  const mapear = (cabecalho: string, nome = "Planilha1") => {
    const { categoria, campos } = mapearAba({ nome, cabecalhos: cabecalho.split(";") });
    return { categoria, campos };
  };

  it("aceita os nomes que as escolas dão às colunas", () => {
    expect(mapear("Componente Curricular;Abreviação;Esforço cognitivo;Cor da disciplina")).toEqual({
      categoria: "Disciplinas",
      campos: ["nome", "sigla", "cargaCognitiva", "corHex"],
    });
    expect(mapear("Turma;Disciplina;Professor;Aulas")).toEqual({
      categoria: "Matriz",
      campos: ["turmas", "disciplina", "professores", "aulasSemanais"],
    });
    expect(mapear("Nome completo do(a) professor(a);Disciplinas que leciona")).toEqual({
      categoria: "Professores",
      campos: ["nome", "disciplinasHabilitadas"],
    });
  });

  it("sem a coluna das turmas não há matriz", () => {
    expect(mapear("Professor;Disciplina")).toEqual({ categoria: "Professores", campos: ["nome", "disciplinasHabilitadas"] });
    expect(mapear("Professor;Matéria;Carga horária").campos).toEqual(["nome", "disciplinasHabilitadas", "cargaSemanalMaxima"]);
    expect(mapear("Professor;Disciplina;Carga horária mínima;Carga horária máxima").campos.slice(2)).toEqual([
      "cargaSemanalMinima",
      "cargaSemanalMaxima",
    ]);
  });

  it("não adivinha o conteúdo de uma coluna “Nome” sozinha, a menos que a aba diga", () => {
    expect(mapear("Nome").categoria).toBeNull();
    expect(mapear("Nome", "Professores 2026").categoria).toBe("Professores");
  });

  it("deixa de fora a coluna que só se parece com um campo", () => {
    expect(mapearColunas(["", "Nº", "Turma", "Obs.", "Ano letivo"], "Turmas").campos).toEqual([null, null, "nome", null, null]);
    expect(mapear("Disciplina;Carga horária")).toEqual({ categoria: "Disciplinas", campos: ["nome", null] });
    expect(mapear("Disciplina;Carga")).toEqual({ categoria: "Disciplinas", campos: ["nome", "cargaCognitiva"] });
    expect(mapear("Nome do responsável;Telefone").categoria).toBeNull();
  });
});

describe("projeto novo", () => {
  it.each([
    ["disciplinas", "Disciplina;Sigla\nMatemática;MAT\nHistória;HIS\n"],
    ["salas", "Sala;Lugares\nSala 1;35\nLaboratório;20\n"],
    ["turmas", "Turma;Turno;Alunos\n6º A;Manhã;28\n1º EM;Tarde;40\n"],
    ["professores", "Professor;Disciplina\nPessoa Um;Matemática\nPessoa Dois;História, Geografia\n"],
    ["a matriz", "Turma;Disciplina;Professor;Aulas\n6º A;Matemática;Pessoa Um;5\n6º A;História;;3\n"],
  ])("basta uma lista: %s", (_, texto) => {
    const { leituras, projeto } = importarCsvs(emBranco(), texto);
    expect(erros({ leituras })).toEqual([]);
    expect(leituras[0]!.aceitas).toBe(2);
    expect(calcularProntidao(projeto).etapas.filter(({ estado }) => estado === "vermelho")).toEqual([]);
  });

  it("a planilha modelo entra inteira, sem nenhum cadastro provisório", async () => {
    const abas = await lerXlsx(await gerarPlanilhaModeloXlsx());
    expect(nomes(abas)).toEqual(["Disciplinas", "Salas", "Turmas", "Professores", "Matriz", "Exemplos"]);
    const mapeadas = abas.map(mapearAba);
    expect(mapeadas.map(({ categoria }) => categoria)).toEqual([...nomes(abas.slice(0, 5)), null]);
    expect(mapeadas.slice(0, 5).flatMap(({ campos }) => campos)).not.toContain(null);

    const resultado = importarAbas(emBranco(), abas);
    expect(erros(resultado)).toEqual([]);
    const { entidades, matrizCurricular, calendario } = resultado.projeto;
    expect(nomes(entidades.disciplinas)).toEqual(["Língua Portuguesa", "Matemática", "Ciências"]);
    expect(nomes(entidades.salas)).toEqual(["Sala 101", "Laboratório de Ciências"]);
    expect(nomes(entidades.turmas)).toEqual(["6º Ano A"]);
    expect(nomes(entidades.professores)).toEqual(["Ana Souza", "Bruno Lima"]);
    expect(nomes(calendario.turnos)).toEqual(["Manhã"]);
    expect(matrizCurricular.map(({ padraoBlocos, requisitoSala }) => [padraoBlocos, requisitoSala.modo])).toEqual([
      [[2, 2, 1], "sala_base"],
      [[2, 2, 1], "sala_base"],
      [[1, 1, 1], "sala_especifica"],
    ]);
  });

  it("a matriz sozinha cadastra o que cita, com sala, turno e limites que a comportam", () => {
    const disciplinas = ["Matemática", "História", "Física", "Química", "Artes", "Inglês"];
    const linhas = ["7º A", "7º B"].flatMap((turma) => disciplinas.map((nome) => `${turma};${nome};Pessoa Um;6`));
    const { projeto } = importarCsvs(emBranco(), ["Turma;Disciplina;Professor;Aulas", ...linhas].join("\n"));
    const { entidades, calendario } = projeto;
    expect(nomes(entidades.disciplinas)).toEqual(disciplinas);
    expect(nomes(entidades.salas)).toEqual(["Sala 7º A", "Sala 7º B"]);
    expect(entidades.turmas.map(({ serie, idSalaBase }) => [serie, idSalaBase])).toEqual(
      entidades.salas.map(({ id }) => ["7º", id]),
    );
    // 36 aulas por turma e 72 da mesma pessoa, em cinco dias.
    expect(calendario.turnos[0]!.tempos).toHaveLength(8);
    expect(entidades.professores[0]).toMatchObject({ cargaSemanalMaxima: 72, maximoAulasDiarias: 15 });
    expect(new Set(projeto.matrizCurricular.map(({ requisitoSala }) => requisitoSala.modo))).toEqual(new Set(["sala_base"]));
  });

  it("junta a série e a letra que vêm em colunas separadas", () => {
    const turmas = (texto: string) =>
      importarCsvs(emBranco(), texto).projeto.entidades.turmas.map(({ nome, serie }) => `${nome} (${serie})`);
    const esperadas = ["6º ano A (6º ano)", "6º ano B (6º ano)", "7º ano A (7º ano)", "Manhã 1 (EJA)"];
    expect(turmas("Série;Turma\n6º ano;A\n6º ano;B\n7º ano;A\nEJA;Manhã 1\n")).toEqual(esperadas);
    expect(
      turmas("Matéria;Ano;Turma;Aulas\nArtes;6º ano;A;2\nArtes;6º ano;B;2\nArtes;7º ano;A;2\nArtes;EJA;Manhã 1;2\n"),
    ).toEqual(esperadas);
  });

  it("separa quem vem na mesma célula, sem partir um nome que se escreve com “e” ou com barra", () => {
    const citados = (turmas: string, disciplinas = "Artes") => {
      const { projeto } = importarCsvs(
        emBranco(),
        `Turma;Disciplina;Aulas\n${turmas};Física;2\n`,
        `Professor;Disciplinas\nPessoa Um;${disciplinas}\n`,
      );
      return [projeto.entidades.turmas, projeto.entidades.disciplinas].map(nomes);
    };
    for (const escrito of ["6A/6B", "6A e 6B", "6A + 6B", "6A, B", "6A e B"]) {
      expect(citados(escrito)[0]).toEqual(["6A", "6B"]);
    }
    expect(citados("6º ano A, B e C")[0]).toEqual(["6º ano A", "6º ano B", "6º ano C"]);
    expect(citados("1º/2º ano")[0]).toEqual(["1º/2º ano"]);
    // “Física” e “Artes” aparecem sozinhas na planilha. “Arte” e “Cultura”, não.
    expect(citados("6A", "Física e Artes, Artes")[1]).toEqual(["Física", "Artes"]);
    expect(citados("6A", "Arte e Cultura, C++")[1]).toEqual(["Arte e Cultura", "C++", "Física"]);
  });

  it("o que fica de fora da importação não diz o que é um nome por si", () => {
    const professores = "Professor;Disciplinas;Observações\nPessoa Um;Arte e Cultura;Arte\nPessoa Dois;História;Cultura\n";
    const exemplos = "Exemplo;Resposta\n1;Arte\n2;Cultura\n";
    expect(csv(exemplos)).toMatchObject({ linhas: [{ celulas: ["1", "Arte"] }, { celulas: ["2", "Cultura"] }] });
    expect(mapearAba(csv(exemplos)).categoria).toBeNull();
    const { projeto, leituras } = importarCsvs(emBranco(), professores, exemplos);
    expect(erros({ leituras })).toEqual([]);
    expect(nomes(projeto.entidades.disciplinas)).toEqual(["Arte e Cultura", "História"]);
  });

  it("quem não diz a unidade fica na que a planilha dá a todos os outros", () => {
    const { entidades } = importarCsvs(
      emBranco(),
      "Sala;Lugares\nSala 1;35\n",
      "Turma;Escola;Sala\n6º A;Escola Tal;Sala 1\n",
    ).projeto;
    expect(nomes(entidades.unidades)).toEqual(["Escola Tal"]);
    // Se a coluna só diz a exceção, o resto não está nela.
    const comAnexo = importarCsvs(emBranco(), "Turma;Unidade\n6º A;\n6º B;Anexo\n").projeto.entidades;
    expect(nomes(comAnexo.unidades)).toEqual(["Unidade Principal", "Anexo"]);
  });

  it("a sala sem número de lugares comporta quem a usa, e a que tem o número é conferida", () => {
    const lugares = (salas: string, turmas: string) => {
      const { projeto, leituras } = importarCsvs(emBranco(), salas, `Turma;Sala;Alunos\n${turmas}`);
      return [projeto.entidades.salas.map(({ capacidade }) => capacidade), erros({ leituras })];
    };
    expect(lugares("Sala\nSala 1\n", "1º A;Sala 1;38\n")).toEqual([[38], []]);
    expect(lugares("Sala\nSala 1\n", "1º A;Sala 1;28\n1º B;Sala 1;500\n")).toEqual([
      [30],
      ["Alunos deve ser um número inteiro de 1 a 200"],
    ]);
  });

  it("citar só cadastra o que a planilha não lista", () => {
    const resultado = importarCsvs(
      emBranco(),
      "Turma;Turno\n6º A;Manhã\n",
      "Turma;Disciplina;Professor;Aulas\n6º A;Artes;Pessoa Um;2\n6° A;Matemática;Pessoa Um;5\n6º B;Artes;Pessoa Dois;2\n",
    );
    expect(erros(resultado)).toEqual(["Turma inexistente: 6º B"]);
    expect(nomes(resultado.projeto.entidades.professores)).toEqual(["Pessoa Um"]);
  });

  it("cadastra os turnos citados e pede o turno a quem ficou sem ele", () => {
    const resultado = importarCsvs(emBranco(), "Turma;Turno\n6º A;\n6º B;Vespertino\n6º C;\n");
    expect(resultado.leituras[0]!.recusadas.map(({ linha, erros: motivos }) => [linha.numero, motivos])).toEqual([
      [2, ["Informe o turno"]],
      [4, ["Informe o turno"]],
    ]);
    const [turno, ...outros] = resultado.projeto.calendario.turnos;
    expect(outros).toEqual([]);
    expect(turno).toMatchObject({ nome: "Vespertino", tempos: [{ inicioMinutos: 13 * 60 }, {}, {}, {}, {}] });
    expect(importarCsvs(emBranco(), "Turma\n6º A\n6º B\n").leituras[0]!.preenchidos).toContain("Turno: Manhã");
  });

  it("cada turno começa na sua hora, seja qual for o nome que a escola lhe dá", () => {
    const turnos = (...citados: string[]) => {
      const linhas = citados.map((turno, i) => `${i + 6}º A;${turno}`);
      const { projeto } = importarCsvs(emBranco(), ["Turma;Turno", ...linhas].join("\n"));
      return projeto.calendario.turnos.map(({ nome, tempos }) => `${nome} ${tempos[0]!.inicioMinutos / 60}h`);
    };
    expect(turnos("M", "T", "N")).toEqual(["M 7h", "T 13h", "N 19h"]);
    expect(turnos("2º turno", "1º turno", "Integral")).toEqual(["2º turno 13h", "1º turno 7h", "Integral 7h"]);
    expect(turnos("Turno A", "Turno B")).toEqual(["Turno A 7h", "Turno B 13h"]);
    // Escritos de dois jeitos na mesma planilha, continuam um só. Dois turnos pela manhã continuam dois.
    expect(turnos("Matutino", "manhã", "M")).toEqual(["Matutino 7h"]);
    expect(turnos("Manhã 1", "Manhã 2")).toEqual(["Manhã 1 7h", "Manhã 2 7h"]);
  });

  it("reconhece a mesma turma escrita de jeitos diferentes", () => {
    const turmas = ["6º A", "6ºA", "6° A", "6o A", "6 a", "6A"];
    const linhas = turmas.map((turma, i) => `${turma};Disciplina ${i};Pessoa Um;2`);
    const { entidades } = importarCsvs(emBranco(), ["Turma;Disciplina;Professor;Aulas", ...linhas].join("\n")).projeto;
    expect(nomes(entidades.turmas)).toEqual(["6º A"]);
    const parecidas = "Turma;Disciplina;Aulas\n1ª série A;C;2\n1a Série A;C++;2\n1 Série B;C;2\n";
    const { projeto } = importarCsvs(emBranco(), parecidas);
    expect(nomes(projeto.entidades.turmas)).toEqual(["1ª série A", "1 Série B"]);
    expect(nomes(projeto.entidades.disciplinas)).toEqual(["C", "C++"]);
  });

  it("o subgrupo herda da turma de que sai, venha ela antes ou depois", () => {
    const { projeto } = importarCsvs(
      emBranco(),
      "Turma;Turno;Série;Alunos;Sala base;Subgrupo de\n6º A inglês;;;14;;6º A\n6º A;Tarde;6º ano;28;Sala 7;\n",
    );
    const [subgrupo, origem] = ["6º A inglês", "6º A"].map((nome) =>
      projeto.entidades.turmas.find((turma) => turma.nome === nome),
    );
    const { serie, idTurno, idSalaBase } = origem!;
    expect(subgrupo).toMatchObject({ idTurmaPai: origem!.id, quantidadeAlunos: 14, serie, idTurno, idSalaBase });
    expect(projeto.entidades.salas).toHaveLength(1);
    const deTras = importarCsvs(emBranco(), "Turma;Subgrupo de\nDupla;Metade\nMetade;6º A\n6º A;\n");
    expect(erros(deTras)).toEqual([]);
    expect(nomes(deTras.projeto.entidades.turmas)).toEqual(["6º A", "Metade", "Dupla"]);
    expect(erros(importarCsvs(existente(), "Turma;Subgrupo de\n6º Ano A;6º Ano B\n6º Ano B;6º Ano A\n"))).toEqual([
      "6º Ano B não pode ser subgrupo de 6º Ano A",
    ]);
  });

  it("não toma a turma de um turno pela de mesmo nome do outro", () => {
    const linhas = "1º A;Manhã;Artes;2\n1º A;Noite;Artes;2\n1º B;Noite;Artes;2\n";
    const { projeto, leituras } = importarCsvs(emBranco(), `Turma;Turno;Disciplina;Aulas\n${linhas}`);
    expect(erros({ leituras })).toEqual(["1º A não é do turno Noite"]);
    expect(projeto.entidades.turmas.map(({ nome, idTurno }) => [nome, idTurno])).toEqual([
      ["1º A", projeto.calendario.turnos[0]!.id],
      ["1º B", projeto.calendario.turnos[1]!.id],
    ]);
  });
});

describe("projeto que já existe", () => {
  it("muda só o que a planilha traz", () => {
    const projeto = existente();
    const { disciplinas, professores, turmas } = projeto.entidades;
    professores[1]!.disponibilidade = [{ dia: 1, idTurno: "manha", indiceTempo: 0, status: "indisponivel" }];
    const resultado = importarCsvs(
      projeto,
      "Disciplina;Sigla\nmatematica;MT\n",
      "Professor;Disciplina;Dias de trabalho\ncarlos eduardo souza;Matemática;4\n",
      "Turma;Alunos\n6° ano a;25\n",
    );
    expect(erros(resultado)).toEqual([]);
    const { entidades } = resultado.projeto;
    expect(entidades.disciplinas[1]).toEqual({ ...disciplinas[1], sigla: "MT" });
    // Ciências continua com ele, porque é ele quem a dá na matriz.
    expect(entidades.professores[1]).toEqual({ ...professores[1], maximoDiasTrabalho: 4 });
    expect(entidades.turmas[0]).toEqual({ ...turmas[0], quantidadeAlunos: 25 });
    expect(resumirMudancas(projeto, resultado.projeto)).toEqual([
      ["Mudam", "1 disciplina, 1 turma e 1 professor"],
    ]);
  });

  it("importar outra vez a mesma planilha não muda nada", async () => {
    const abas = await lerXlsx(await gerarPlanilhaModeloXlsx());
    for (const partida of [emBranco(), existente()]) {
      const { projeto } = importarAbas(partida, abas);
      expect(resumirMudancas(projeto, importarAbas(projeto, abas).projeto)).toEqual([]);
    }
  });

  it("acha o turno pelo outro nome dele", () => {
    const { projeto, leituras } = importarCsvs(
      existente(),
      "Turma;Turno\n7º A;Matutino\n7º B;T\n7º C;3º turno\n7º D;Integral\n",
    );
    expect(erros({ leituras })).toEqual(["Turno inexistente: 3º turno", "Turno inexistente: Integral"]);
    expect(projeto.entidades.turmas.slice(2).map(({ idTurno }) => idTurno)).toEqual(["manha", "tarde"]);
    // Com um turno só, a célula em branco não deixa dúvida.
    const soManha = existente();
    soManha.calendario.turnos.pop();
    expect(erros(importarCsvs(soManha, "Turma;Turno\n7º A;\n7º B;Manhã\n"))).toEqual([]);
  });

  it("atualiza a aula que a turma já tem, sem duplicá-la", () => {
    const projeto = existente();
    const original = matematicaDaPrimeiraTurma(projeto);
    const resultado = importarCsvs(projeto, "Turma;Disciplina;Aulas\n6º Ano A;MAT;4\n");
    const aulas = resultado.projeto.matrizCurricular.filter(({ id }) => id === original.id);
    expect(aulas).toEqual([{ ...original, aulasSemanais: 4, padraoBlocos: [1, 1, 1, 1] }]);
    expect(resultado.projeto.matrizCurricular).toHaveLength(projeto.matrizCurricular.length);
  });

  it("quem é escalado na matriz passa a dar a disciplina", () => {
    const { projeto, leituras } = importarCsvs(
      existente(),
      "Disciplina\nFilosofia\n",
      "Turma;Disciplina;Professor;Aulas\n6º Ano A;Filosofia;Mariana Alves Costa;1\n",
    );
    expect(erros({ leituras })).toEqual([]);
    const { disciplinas, professores } = projeto.entidades;
    const habilitados = professores.filter((professor) =>
      professor.disciplinasHabilitadas.includes(disciplinas.at(-1)!.id),
    );
    expect(nomes(habilitados)).toEqual(["Mariana Alves Costa"]);
  });

  it("a vaga em branco fica com o único habilitado do cadastro ou a definir, venham as linhas na ordem que vierem", () => {
    const linhas = ["6º A;Matemática;Pessoa Um;5", "6º B;Matemática;;5", "7º A;Matemática;Pessoa Dois;5"];
    const quemDa = (partida: ProjetoGrade, ordem: string[], ...outras: string[]) => {
      const texto = ["Turma;Disciplina;Professor;Aulas", ...ordem].join("\n");
      const { entidades, matrizCurricular } = importarCsvs(partida, texto, ...outras).projeto;
      const turma = entidades.turmas.find(({ nome }) => nome === "6º B")!;
      const { idProfessores } = matrizCurricular.find(({ idTurmas }) => idTurmas.includes(turma.id))!;
      return entidades.professores.find(({ id }) => id === idProfessores[0])!.nome;
    };
    for (const ordem of [linhas, [...linhas].reverse(), [linhas[1]!, linhas[0]!, linhas[2]!]]) {
      // Ser citado em outra linha não diz que a vaga é da pessoa.
      expect(quemDa(emBranco(), ordem)).toBe("Docente a definir");
    }
    const lista = "Professor;Disciplina\nPessoa Um;Matemática\nPessoa Dois;História\n";
    expect(quemDa(emBranco(), linhas, lista)).toBe("Pessoa Um");
  });

  it("o docente a definir sai quando a planilha diz quem dá a aula", () => {
    const { projeto } = importarCsvs(emBranco(), "Turma;Disciplina;Professor;Aulas\n6º A;Matemática;A definir;5\n");
    expect(nomes(projeto.entidades.professores)).toEqual(["Docente a definir"]);
    const professores = "Professor;Disciplina\nPessoa Um;Matemática\n";
    for (const aula of ["6º A;Matemática;;5", "6º A;Matemática;Pessoa Um;5"]) {
      const { entidades } = importarCsvs(projeto, professores, `Turma;Disciplina;Professor;Aulas\n${aula}\n`).projeto;
      expect(nomes(entidades.professores)).toEqual(aula.includes("Pessoa") ? ["Pessoa Um"] : ["Docente a definir", "Pessoa Um"]);
    }
  });

  it("entre duas salas com o mesmo nome, vale a da unidade da turma", () => {
    const partida = existente();
    const { salas, unidades } = partida.entidades;
    unidades.push({ ...unidades[0]!, id: "anexo", nome: "Anexo" });
    salas.push(
      { ...salas[0]!, id: "lab_anexo", nome: "Laboratório", idUnidade: "anexo" },
      { ...salas[0]!, id: "lab", nome: "Laboratório" },
    );
    const { projeto } = importarCsvs(partida, "Turma;Disciplina;Sala\n6º Ano A;MAT;Laboratório\n");
    expect(matematicaDaPrimeiraTurma(projeto).requisitoSala).toEqual({ modo: "sala_especifica", idSala: "lab" });
  });

  it("cada linha atualiza a aula que mais se parece com ela, venham na ordem que vierem", () => {
    const projeto = existente();
    const portugues = projeto.matrizCurricular.find(({ idDisciplina, idTurmas }) => {
      const { disciplinas, turmas } = projeto.entidades;
      return idDisciplina === disciplinas.find(({ sigla }) => sigla === "LP")!.id && idTurmas[0] === turmas[0]!.id;
    })!;
    const daTurma = ({ matrizCurricular }: ProjetoGrade) =>
      matrizCurricular.filter(
        ({ idDisciplina, idTurmas }) => idDisciplina === portugues.idDisciplina && idTurmas[0] === portugues.idTurmas[0],
      );
    const [ana, , mariana] = projeto.entidades.professores;
    const linhas = [`6º Ano A;LP;${mariana!.nome};2`, `6º Ano A;LP;${ana!.nome};3`];
    for (const ordem of [linhas, [...linhas].reverse()]) {
      const { projeto: depois } = importarCsvs(projeto, ["Turma;Disciplina;Professor;Aulas", ...ordem].join("\n"));
      // As aulas que já estão na grade continuam com Ana.
      expect(daTurma(depois).find(({ id }) => id === portugues.id)).toEqual(portugues);
      expect(daTurma(depois).map(({ idProfessores }) => idProfessores[0]).sort()).toEqual([ana!.id, mariana!.id].sort());
    }
  });

  it("a aula no laboratório e a da sala base não trocam de lugar", () => {
    const projeto = existente();
    projeto.entidades.salas.push({ ...projeto.entidades.salas[0]!, id: "lab", nome: "Laboratório" });
    const teoria = matematicaDaPrimeiraTurma(projeto);
    const pratica: typeof teoria = {
      ...structuredClone(teoria),
      id: "ev_pratica",
      aulasSemanais: 1,
      padraoBlocos: [1],
      maximoAulasPorDia: 1,
      requisitoSala: { modo: "sala_especifica", idSala: "lab" },
    };
    projeto.matrizCurricular.push(pratica);
    const { projeto: depois } = importarCsvs(
      projeto,
      `Turma;Disciplina;Professor;Aulas;Sala\n6º Ano A;MAT;Carlos Eduardo Souza;1;Laboratório\n6º Ano A;MAT;Carlos Eduardo Souza;${teoria.aulasSemanais};\n`,
    );
    expect(depois.matrizCurricular).toEqual(projeto.matrizCurricular);
  });

  it("sem uma linha para ela, a aula só sai a pedido", () => {
    const projeto = existente();
    const abas = [csv("Turma;Disciplina;Aulas\n6º Ano A;MAT;4\n")];
    expect(importarAbas(projeto, abas).projeto.matrizCurricular).toHaveLength(projeto.matrizCurricular.length);
    expect(importarAbas(projeto, abas, true).projeto.matrizCurricular).toHaveLength(1);
  });

  it("a linha com erro fica de fora inteira, com um motivo só para cada problema", () => {
    const projeto = existente();
    const resultado = importarCsvs(
      projeto,
      "Professor;Disciplinas\nPessoa Nova;Alquimia, Alquimia\nCarlos Eduardo Souza;Matemática\nCarlos Eduardo Souza;História\n",
    );
    expect(resultado.leituras[0]!.recusadas).toEqual([
      { linha: { numero: 2, celulas: ["Pessoa Nova", "Alquimia, Alquimia"] }, erros: ["Disciplina inexistente: Alquimia"] },
      { linha: { numero: 4, celulas: ["Carlos Eduardo Souza", "História"] }, erros: ["Nome repetido na planilha"] },
    ]);
    expect(resumirMudancas(projeto, resultado.projeto)).toEqual([]);
  });

  it("a pedido, retira o que não está na planilha e diz por que o resto fica", () => {
    const projeto = existente();
    projeto.entidades.salas.push({ ...projeto.entidades.salas[0]!, id: "sala_vazia", nome: "Sala vazia" });
    const abas = [csv("Sala;Lugares\nSala 6º Ano A;32\nSala nova;20\n")];
    expect(resumirMudancas(projeto, importarAbas(projeto, abas).projeto)).toEqual([
      ["Entram", "1 sala"],
      ["Mudam", "1 sala"],
    ]);

    const resultado = importarAbas(projeto, abas, true);
    expect(resumirMudancas(projeto, resultado.projeto)).toEqual([
      ["Entram", "1 sala"],
      ["Mudam", "1 sala"],
      ["Saem", "1 sala"],
    ]);
    expect(resultado.ficam).toEqual([expect.stringContaining("Sala 6º Ano B")]);

    const comErro = importarAbas(projeto, [csv("Sala;Lugares\nSala 6º Ano A;32\nSala nova;muitos\n")], true);
    expect(resumirMudancas(projeto, comErro.projeto).map(([verbo]) => verbo)).not.toContain("Saem");
    expect(comErro.ficam).toEqual(["Salas: nada sai enquanto houver linha com erro."]);
  });

  it("trocar a matriz inteira libera quem só estava na antiga", () => {
    const projeto = existente();
    const abas = [
      csv("Professor;Disciplina\nCarlos Eduardo Souza;Matemática\n"),
      csv("Turma;Disciplina;Professor;Aulas\n6º Ano A;Matemática;Carlos Eduardo Souza;5\n6º Ano B;Matemática;Carlos Eduardo Souza;5\n"),
    ];
    const resultado = importarAbas(projeto, abas, true);
    expect(resultado.ficam).toEqual([]);
    expect(nomes(resultado.projeto.entidades.professores)).toEqual(["Carlos Eduardo Souza"]);
    expect(resultado.projeto.matrizCurricular).toHaveLength(2);
  });
});

describe("prévia da importação", () => {
  const prever = (existenteOuNulo: ProjetoGrade | null, texto: string, soOQueTraz = false) =>
    preverImportacao(existenteOuNulo, emBranco(), [mapearAba(csv(texto))], soOQueTraz);

  it("conta o que a planilha tira da grade antes de a pessoa importar", () => {
    const { projeto, resultado } = projetoComResultado(1);
    const { entidades, matrizCurricular } = projeto;
    const { id, idTurmas, idDisciplina, aulasSemanais } = matrizCurricular[0]!;
    const turma = entidades.turmas.find((item) => item.id === idTurmas[0])!.nome;
    const disciplina = entidades.disciplinas.find((item) => item.id === idDisciplina)!.nome;
    const soUmaAula = `Turma;Disciplina;Aulas\n${turma};${disciplina};${aulasSemanais}\n`;
    expect(prever(projeto, soUmaAula)).toMatchObject({
      avisos: [],
      impedimento: "O projeto já tem tudo o que a planilha traz.",
    });
    const previa = prever(projeto, soUmaAula, true);
    const perdidas = resultado.alocacoes.filter(({ idEvento }) => idEvento !== id).length;
    expect(previa.impedimento).toBeNull();
    expect(previa.avisos[0]).toBe(`${perdidas} aulas saíram da grade.`);
    // Quem grava o projeto o confere de novo e dá os mesmos avisos.
    expect(conferirProjeto(previa.projeto)).toMatchObject({ ok: true, avisos: previa.avisos });
  });

  it("diz por que ainda não dá para importar", () => {
    expect(prever(null, "Turma;Disciplina\n6º A;Matemática\n").impedimento).toMatch(/^Nenhuma linha entra/);
    expect(prever(null, "Turma;Disciplina;Aulas\n6º A;Matemática;5\n").impedimento).toBeNull();
    const turmas = Array.from({ length: 61 }, (_, i) => `Turma ${i};Matemática;2`);
    expect(prever(null, ["Turma;Disciplina;Aulas", ...turmas].join("\n")).impedimento).toBe("O projeto aceita até 60 turmas.");
  });
});

describe("conferência das linhas", () => {
  const importada = (texto: string, partida = existente()) => importarCsvs(partida, texto).leituras[0]!;

  it("diz uma vez por aba o que falta em todas as linhas", () => {
    expect(importada("Nome;Sigla\nFilosofia;FIL\nSociologia;SOC\n").preenchidos).toEqual(["Carga cognitiva: média"]);
    const { erros: comuns, recusadas } = importada("Professor;Carga máxima\nPessoa Um;20\nPessoa Dois;abc\n");
    expect(comuns).toEqual(["Informe ao menos uma disciplina"]);
    expect(recusadas.map(({ linha, erros: proprios }) => [linha.numero, proprios])).toEqual([
      [3, ["Máximo de aulas por semana deve ser um número inteiro de 0 a 150"]],
    ]);
    expect(importada("Turma;Disciplina\n6º Ano A;Xadrez\n")).toMatchObject({
      erros: [],
      recusadas: [{ erros: ["Disciplina inexistente: Xadrez"] }],
    });
  });

  it("toda linha com erro se corrige, mesmo quando o erro é o mesmo em todas", () => {
    const daLinha = (texto: string) => {
      const { erros: daAba, recusadas } = importada(texto);
      return { daAba, linhas: recusadas.map(({ linha, erros: proprios }) => [linha.numero, ...proprios]) };
    };
    expect(daLinha("Turma;Turno\n7º A;Integral\n7º B;Integral\n")).toEqual({
      daAba: [],
      linhas: [
        [2, "Turno inexistente: Integral"],
        [3, "Turno inexistente: Integral"],
      ],
    });
    expect(daLinha("Professor;Disciplinas\nPessoa Um;\n")).toEqual({
      daAba: [],
      linhas: [[2, "Informe ao menos uma disciplina"]],
    });
    // Sem a coluna, não há o que corrigir na linha: o erro é da aba, que abre a escolha das colunas.
    expect(daLinha("Professor;Aulas por dia\nPessoa Um;5\n")).toEqual({
      daAba: ["Informe ao menos uma disciplina"],
      linhas: [],
    });
  });

  it("conta as linhas em que faltou o que a coluna traz nas outras", () => {
    const { preenchidos } = importada(
      "Turma;Disciplina;Professor;Aulas\n6º Ano A;Xadrez;Rafael Lima Santos;2\n6º Ano B;Xadrez;;2\n",
      importarCsvs(existente(), "Disciplina\nXadrez\n").projeto,
    );
    expect(preenchidos).toEqual([
      "Aulas geminadas: Tanto faz",
      "Sala: sala base",
      "Máximo por dia: 2",
      "Professores: a definir (1 linha)",
    ]);
    // Sem a coluna, também se diz, porque um docente a definir é uma pendência.
    const semColuna = "Turma;Disciplina;Aulas\n6º A;Matemática;5\n6º A;Artes;2\n6º B;Matemática;5\n";
    const lista = "Professor;Disciplina\nPessoa Um;Matemática\n";
    expect(importarCsvs(emBranco(), semColuna, lista).leituras[0]!.preenchidos).toEqual([
      "Aulas geminadas: Tanto faz",
      "Sala: sala base",
      "Máximo por dia: 2",
      "Professores: o único habilitado (2 linhas)",
      "Professores: a definir (1 linha)",
    ]);
  });

  it("o valor que ninguém informou não gera erro", () => {
    // Quatro aulas por dia limitam as seguidas, e 24 no mínimo elevam o máximo de 20.
    const { projeto } = importarCsvs(
      existente(),
      "Professor;Disciplinas;Carga mínima;Aulas por dia\nPessoa Nova;Matemática;24;4\n",
    );
    expect(projeto.entidades.professores.at(-1)).toMatchObject({ cargaSemanalMaxima: 24, maximoAulasConsecutivas: 4 });
    // A turma sem número de alunos cabe na sala que a planilha lhe dá.
    const turmas = importarCsvs(emBranco(), "Sala;Lugares\nSala 1;22\n", "Turma;Sala\n6º A;Sala 1\n").projeto.entidades.turmas;
    expect(turmas).toMatchObject([{ quantidadeAlunos: 22 }]);
    // O que a planilha diz continua conferido.
    expect(erros(importarCsvs(emBranco(), "Sala;Lugares\nSala 1;22\n", "Turma;Sala;Alunos\n6º A;Sala 1;30\n"))).toEqual([
      "Sala 1 tem 22 lugares para 30 alunos",
    ]);
  });

  it("lê a sala, os blocos e o limite diário da matriz", () => {
    const partida = existente();
    partida.entidades.salas.push({ ...partida.entidades.salas[0]!, id: "lab", nome: "Laboratório" });
    partida.entidades.gruposRecursos.push({ id: "labs", nome: "Laboratórios", idsSalas: ["lab"] });
    const ler = (cabecalho: string, valor: string) => {
      const { projeto, leituras } = importarCsvs(partida, `Turma;Disciplina;Aulas;${cabecalho}\n6º Ano A;MAT;4;"${valor}"\n`);
      return erros({ leituras })[0] ?? matematicaDaPrimeiraTurma(projeto);
    };
    expect(ler("Sala", "Laboratório")).toMatchObject({ requisitoSala: { modo: "sala_especifica", idSala: "lab" } });
    expect(ler("Sala", "Sala 6º Ano A")).toMatchObject({ requisitoSala: { modo: "sala_base" } });
    expect(ler("Sala", "qualquer sala")).toMatchObject({ requisitoSala: { modo: "qualquer" } });
    expect(ler("Grupo de recursos", "laboratorios")).toMatchObject({ requisitoSala: { idGrupoRecursos: "labs" } });
    expect(ler("Sala", "Sala 99")).toBe("Sala inexistente: Sala 99");
    expect(ler("Blocos", "2;2")).toMatchObject({ padraoBlocos: [2, 2], modoGeminacao: "preferencial" });
    expect(ler("Aulas geminadas", "Sempre")).toMatchObject({ padraoBlocos: [2, 2], modoGeminacao: "rigido" });
    expect(ler("Blocos", "2x2")).toMatchObject({ padraoBlocos: [2, 2] });
    for (const escrito of ["3;3", "4 avulsas", "1 dupla e 2 avulsas"]) {
      expect(ler("Blocos", escrito)).toBe("Blocos deve somar as aulas por semana, com até 3 em cada um, como 2;2;1");
    }
    expect(ler("Blocos", "3;1")).toMatchObject({ padraoBlocos: [3, 1], maximoAulasPorDia: 3 });
    expect(ler("Máximo por dia", "1")).toMatchObject({ maximoAulasPorDia: 1 });
    const apertado = "Turma;Disciplina;Aulas;Blocos;Máximo por dia\n6º Ano A;MAT;4;2+2;1\n";
    expect(erros(importarCsvs(partida, apertado))).toEqual(["Máximo por dia precisa ser ao menos 2"]);
    expect(erros(importarCsvs(partida, "Turma;Disciplina;Aulas\n6º Ano A;Arte;51\n"))).toEqual([
      "Aulas por semana deve ser um número inteiro de 1 a 50",
    ]);
  });

  it("“sala de aula” e “comum” são a sala da turma, e não um lugar com esse nome", () => {
    const lerSalas = (texto: string, partida = emBranco()) => {
      const { projeto, leituras } = importarCsvs(partida, texto);
      expect(erros({ leituras })).toEqual([]);
      const modos = projeto.matrizCurricular.map(({ requisitoSala: { modo, idSala } }) => idSala ?? modo);
      return { modos: [...new Set(modos)], salas: nomes(projeto.entidades.salas) };
    };
    for (const nome of ["Sala de aula", "COMUM", "sala própria", "Regular", "Não", "Nenhuma", "N/A"]) {
      expect(lerSalas(`Turma;Disciplina;Aulas;Sala\n6º A;Matemática;5;${nome}\n6º B;Matemática;5;${nome}\n`)).toEqual({
        modos: ["sala_base"],
        salas: ["Sala 6º A", "Sala 6º B"],
      });
    }
    // Se há uma sala com esse nome, é dela que se fala.
    const comBase = emBranco();
    comBase.entidades.salas.push({
      ...existente().entidades.salas[0]!,
      id: "comum",
      idUnidade: comBase.entidades.unidades[0]!.id,
      nome: "Comum",
    });
    expect(lerSalas("Turma;Disciplina;Aulas;Sala\n6º A;Matemática;5;Comum\n", comBase).modos).toEqual(["comum"]);
    // O requisito decide antes do lugar que a planilha também traz.
    const separados = "Turma;Disciplina;Aulas;Requisito de sala;Sala\n6º A;Artes;2;sala_base;Sala 9\n6º A;Física;2;sala_especifica;Laboratório\n";
    expect(lerSalas(separados)).toEqual({
      modos: ["sala_base", "sala_laboratorio"],
      salas: ["Sala 6º A", "Laboratório"],
    });
  });

  it("lê os números como se escrevem aqui", () => {
    const lugares = (escrito: string) => {
      const { projeto, leituras } = importarCsvs(emBranco(), `Sala;Lugares\nQuadra;${escrito}\n`);
      return erros({ leituras })[0] ?? projeto.entidades.salas[0]!.capacidade;
    };
    expect(["30", "30,0", "30.00", "1.000"].map(lugares)).toEqual([30, 30, 30, 1000]);
    for (const escrito of ["2,5", "1.500", "0", "trinta"]) {
      expect(lugares(escrito)).toBe("Lugares deve ser um número inteiro de 1 a 1000");
    }
  });

  it("fala de campos e valores com o nome que a tela usa", () => {
    const leituras = [
      "Turma;Segmento;Turno\n9º Z;creche;Manhã\n",
      "Disciplina;Turmas;Aulas semanais\nMatemática;6º Z;3\n",
      "Professor;Disciplinas;Consecutivas\nPessoa Nova;Matemática;20\n",
      "Sala;Tipo\nSala Nova;oficina\n",
      "Disciplina;Cor;Sigla\nXadrez;azul;SIGLA MUITO LONGA\n",
    ].map((texto) => importada(texto));
    const mensagens = leituras.flatMap((aba) => [...aba.preenchidos, ...erros({ leituras: [aba] })]);
    expect(mensagens).toContain("Segmento deve ser Fundamental I, Fundamental II, Ensino Médio, Médio Integral ou EJA");
    expect(mensagens).toContain("Aulas seguidas deve ser um número inteiro de 1 a 15");
    expect(mensagens.filter((mensagem) => /_|[a-z][A-Z]|assumid/.test(mensagem))).toEqual([]);
  });

  it("uma planilha com mil aulas é conferida enquanto a pessoa ainda olha para a tela", () => {
    const linhas = Array.from({ length: 1000 }, (_, i) =>
      [`Turma ${i % 50}`, `Disciplina ${i % 20}`, `Pessoa ${i % 100}`, "2"].join(";"),
    );
    const aba = csv(["Turma;Disciplina;Professor;Aulas", ...linhas].join("\n"));
    const inicio = performance.now();
    const { leituras } = importar(emBranco(), [mapearAba(aba)]);
    expect(leituras[0]!.aceitas).toBe(1000);
    expect(performance.now() - inicio).toBeLessThan(2000);
  });
});
