// A auditoria com os nomes e horários da escola, em vez das mensagens que o auditor divide com o Python e o C#.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { projetoGradeSchema } from "../contratos/projetoGrade";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { projetoComResultado } from "./auxiliaresGrade";
import { PROBLEMA_DESCONHECIDO, escreverProblema, lerAuditoria } from "../dominio/auditoriaLegivel";
import { auditGradeSeguro, sincronizarResultado } from "../dominio/gradeAuditoria";
import { descreverCondicaoRegra } from "../dominio/regras";
import { descreverHorario } from "../dominio/utilidades";

const lerProblemas = (...argumentos: Parameters<typeof lerAuditoria>) =>
  lerAuditoria(...argumentos).problemas.map(escreverProblema);

vi.mock("../dominio/gradeAuditoria", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../dominio/gradeAuditoria")>();
  return { ...original, auditGradeSeguro: vi.fn(original.auditGradeSeguro) };
});

/** Identificador, nome de campo do contrato ou valor entre aspas: nada disso é para a escola ler. */
const INTERNO = /[a-z]_[a-z0-9]|[a-z][A-Z]|'|\bslot\b|\bNone\b|\(s\)|\(ões\)/;

/** Cada mensagem escrita em `auditor.ts`, com um valor de exemplo no lugar de cada expressão. */
function mensagensDoAuditor(exemplo: (expressao: string) => string): string[] {
  const fonte = fs.readFileSync(path.join(RAIZ_REPOSITORIO, "web", "src", "dominio", "auditor.ts"), "utf8");
  const mensagens = [...fonte.matchAll(/erro\("([^"]+)"\)/g)].map(([, texto]) => texto!);
  for (const { index } of fonte.matchAll(/erro\(`/g)) {
    let posicao = index + "erro(`".length;
    let texto = "";
    while (fonte[posicao] !== "`") {
      if (!fonte.startsWith("${", posicao)) {
        texto += fonte[posicao++];
        continue;
      }
      const inicio = (posicao += 2);
      for (let abertas = 1; abertas > 0; posicao++) {
        if (fonte[posicao] === "{") abertas++;
        else if (fonte[posicao] === "}") abertas--;
      }
      texto += exemplo(fonte.slice(inicio, posicao - 1));
    }
    mensagens.push(texto);
  }
  return mensagens;
}

describe("auditoria em português da escola", () => {
  it("traduz toda mensagem do auditor", () => {
    const { projeto } = projetoComResultado(8);
    const { entidades, calendario, matrizCurricular } = projeto;
    const exemplos: [RegExp, string][] = [
      [/basesOrdenadas/, `'${entidades.salas[0]!.id}'`],
      [/padraoBlocos/, "2, 2"],
      [/idEvento/, matrizCurricular[0]!.id],
      [/idProfessor/, entidades.professores[0]!.id],
      [/idTurma|^pai$|^filho$/, entidades.turmas[0]!.id],
      [/idSala/, entidades.salas[0]!.id],
      [/idGrupo/, entidades.gruposRecursos[0]!.id],
      [/unidade/, entidades.unidades[0]!.id],
      [/idTurno/, calendario.turnos[0]!.id],
      [/\bdia$/, "2"],
      [/indiceTempo/, "0"],
      [/\.id$|chave|tipo/, "id_interno"],
    ];
    const mensagens = mensagensDoAuditor(
      (expressao) => exemplos.find(([padrao]) => padrao.test(expressao))?.[1] ?? "3",
    );
    expect(mensagens.length).toBeGreaterThan(40);

    const vazia = { valido: false, penalidadeObrigatoria: 0, penalidadePreferencial: 0, custoTotal: 0, itens: [] };
    const problemas = mensagens.flatMap((mensagem) => {
      vi.mocked(auditGradeSeguro).mockReturnValueOnce({ ...vazia, erros: [mensagem] });
      return lerProblemas(projeto, projeto.cenarios[0]!.id);
    });
    expect(problemas.length).toBeGreaterThan(30);
    expect(problemas).not.toContain(PROBLEMA_DESCONHECIDO);
    expect(problemas.filter((problema) => INTERNO.test(problema))).toEqual([]);

    // Os mesmos avisos sobre cadastros que não existem: nenhum identificador chega à tela.
    const ausentes = mensagensDoAuditor((expressao) =>
      /^slot\w*\.dia|\bdia$|\.dia$|indiceTempo|length|quantidade|bonds|maxim|alunos|capacidade|concorrentes|size|necessario|inicio|limite/i.test(expressao)
        ? "2"
        : "ausente_9",
    ).flatMap((mensagem) => {
      vi.mocked(auditGradeSeguro).mockReturnValueOnce({ ...vazia, erros: [mensagem] });
      return lerProblemas(projeto, projeto.cenarios[0]!.id);
    });
    expect(ausentes.filter((problema) => INTERNO.test(problema))).toEqual([]);
  });

  it("mensagem que ninguém traduziu vira aviso genérico, sem o texto do auditor", () => {
    const { projeto } = projetoComResultado(8);
    const cenario = projeto.cenarios[0]!;
    vi.mocked(auditGradeSeguro).mockReturnValueOnce({
      valido: false,
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      custoTotal: 0,
      itens: [],
      erros: ["regra nova sala_7: evento_3 fora do lugar", "Tempo inexistente: turno_1/9"],
    });
    expect(lerProblemas(projeto, cenario.id)).toEqual([PROBLEMA_DESCONHECIDO]);

    // O auditor de verdade, em um arquivo alterado por fora.
    const aulas = cenario.resultado!.alocacoes;
    aulas.push({ ...aulas[0]! });
    aulas.push({ ...aulas[1]!, id: "aula_estranha", idEvento: "evento_que_nao_existe" });
    const auditoria = lerAuditoria(projeto, cenario.id);
    expect(auditoria.valida).toBe(false);
    const causas = auditoria.problemas.map(({ causa }) => causa);
    expect(causas).toEqual(expect.arrayContaining(["Aula registrada mais de uma vez", "Aula fora da matriz"]));
    expect(auditoria.problemas.map(escreverProblema).filter((problema) => INTERNO.test(problema))).toEqual([]);
  });

  it("nomeia as regras como a tela de Regras, com as violadas à vista e as atendidas à parte", () => {
    const { projeto, resultado } = projetoComResultado(8);
    const auditoria = lerAuditoria(projeto, projeto.cenarios[0]!.id);
    expect(auditoria.valida).toBe(true);
    expect(auditoria.problemas).toEqual([]);
    expect(auditoria.custoTotal).toBe(resultado.metricas.custoTotal);
    expect(auditoria.violados).toHaveLength(resultado.auditoria.filter((item) => item.violacoes > 0).length);
    expect(auditoria.atendidos).toHaveLength(resultado.auditoria.filter((item) => item.violacoes === 0).length);

    const titulos = [...auditoria.violados.map(({ titulo }) => titulo), ...auditoria.atendidos];
    for (const regra of projeto.restricoes.regrasPersonalizadas.filter(({ ativa }) => ativa)) {
      expect(titulos).toContain(descreverCondicaoRegra(regra, projeto));
    }
    expect(titulos.filter((titulo) => INTERNO.test(titulo))).toEqual([]);
  });

  it("mudar uma regra depois de gerar a grade recalcula o custo sem alarme", () => {
    const { projeto, resultado } = projetoComResultado(5);
    projeto.restricoes.globais.janelasProfessores.peso = 777;
    const auditoria = lerAuditoria(projeto, projeto.cenarios[0]!.id);
    expect(auditoria.custoTotal).toBeGreaterThan(resultado.metricas.custoTotal);
    expect(auditoria.valida).toBe(true);
    expect(auditoria.problemas).toEqual([]);
  });

  it("diz o choque uma vez, com nomes e horário, e conta juntas as aulas fora da grade", () => {
    const { projeto } = projetoComResultado(5);
    const cenario = projeto.cenarios[0]!;
    const { alocacoes } = cenario.resultado!;
    const eventos = new Map(projeto.matrizCurricular.map((evento) => [evento.id, evento]));
    const [primeira] = alocacoes;
    const [idProfessor] = eventos.get(primeira!.idEvento)!.idProfessores;
    const outra = alocacoes.find(
      (aula) =>
        aula.idTurno === primeira!.idTurno &&
        aula.idEvento !== primeira!.idEvento &&
        eventos.get(aula.idEvento)!.idProfessores.includes(idProfessor!),
    )!;
    outra.dia = primeira!.dia;
    outra.indiceTempo = primeira!.indiceTempo;
    const professor = projeto.entidades.professores.find(({ id }) => id === idProfessor)!.nome;
    const horario = descreverHorario(projeto.calendario.turnos, primeira!);

    expect(lerAuditoria(projeto, cenario.id).valida).toBe(false);
    const problemas = lerProblemas(projeto, cenario.id);
    expect(problemas.filter((problema) => problema.startsWith(professor))).toEqual([
      `${professor}: duas aulas ao mesmo tempo (${horario})`,
    ]);
    expect(problemas.filter((problema) => INTERNO.test(problema))).toEqual([]);

    const comBancada = projetoComResultado(5).projeto;
    const naBancada = comBancada.matrizCurricular.slice(0, 3);
    const resultado = comBancada.cenarios[0]!.resultado!;
    resultado.alocacoes = resultado.alocacoes.filter(({ idEvento }) => !naBancada.some(({ id }) => id === idEvento));
    const aulas = naBancada.reduce((soma, { aulasSemanais }) => soma + aulasSemanais, 0);
    expect(lerAuditoria(comBancada, cenario.id)).toMatchObject({
      valida: false,
      problemas: [{ causa: `${aulas} aulas fora da grade`, onde: [] }],
    });
  });

  it("avisa quando trocar a turma de uma aula põe duas no mesmo horário", () => {
    const { projeto } = projetoComResultado(1);
    const { calendario, cenarios, entidades, matrizCurricular } = projeto;
    const { alocacoes } = cenarios[0]!.resultado!;
    const horario = (aula: (typeof alocacoes)[number]) => descreverHorario(calendario.turnos, aula);
    const daAula = (id: string) => matrizCurricular.find((evento) => evento.id === id)!;
    const primeira = alocacoes[0]!;
    const segunda = alocacoes.find(
      (aula) =>
        aula !== primeira &&
        horario(aula) === horario(primeira) &&
        !daAula(aula.idEvento).idTurmas.some((id) => daAula(primeira.idEvento).idTurmas.includes(id)),
    )!;
    expect(lerAuditoria(projeto, cenarios[0]!.id).valida).toBe(true);

    daAula(segunda.idEvento).idTurmas = [...daAula(primeira.idEvento).idTurmas];
    const { valida, problemas } = lerAuditoria(projeto, cenarios[0]!.id);
    const turma = entidades.turmas.find(({ id }) => id === daAula(primeira.idEvento).idTurmas[0])!;
    expect(valida).toBe(false);
    const choque = problemas.find(({ causa }) => causa === `${turma.nome}: duas aulas ao mesmo tempo`);
    expect(choque?.onde).toContain(horario(primeira));
  });

  it("diz o padrão de blocos com as palavras da Matriz", () => {
    const { projeto } = projetoComResultado(8);
    const evento = projeto.matrizCurricular[0]!;
    const vazia = { valido: false, penalidadeObrigatoria: 0, penalidadePreferencial: 0, custoTotal: 0, itens: [] };
    const ler = (blocos: string) => {
      const erros = [`evento ${evento.id}: alocações não formam os blocos rígidos [${blocos}]`];
      vi.mocked(auditGradeSeguro).mockReturnValueOnce({ ...vazia, erros });
      return lerProblemas(projeto, projeto.cenarios[0]!.id)[0]!.split(": ").at(-1);
    };
    expect(ler("2, 2, 1")).toBe("fora do padrão de 2 duplas");
    expect(ler("3, 2")).toBe("fora do padrão de 1 dupla e 1 tripla");
    expect(ler("1, 1")).toBe("fora do padrão de aulas avulsas");
  });

  it("reúne sob uma causa os lugares em que ela se repete", () => {
    const { projeto, resultado } = projetoComResultado(5);
    const professor = projeto.entidades.professores[0]!;
    const daPessoa = new Set(
      projeto.matrizCurricular.filter(({ idProfessores }) => idProfessores.includes(professor.id)).map(({ id }) => id),
    );
    const aulas = resultado.alocacoes.filter(({ idEvento }) => daPessoa.has(idEvento)).slice(0, 3);
    professor.disponibilidade = aulas.map(({ dia, idTurno, indiceTempo }) => ({
      dia,
      idTurno,
      indiceTempo,
      status: "indisponivel",
    }));
    const [problema, ...outros] = lerAuditoria(projeto, projeto.cenarios[0]!.id).problemas;
    expect(outros).toEqual([]);
    expect(problema!.causa).toBe(`${professor.nome}: horário indisponível`);
    expect(problema!.onde).toHaveLength(3);
    for (const aula of aulas) {
      const horario = descreverHorario(projeto.calendario.turnos, aula);
      expect(problema!.onde.filter((lugar) => lugar.startsWith(`${horario}, `))).toHaveLength(1);
    }
  });

  it("a comparação com a grade base não vira alerta quando não existe, e avisa uma vez quando envelhece", () => {
    const titulo = "Mudar pouco em relação à grade base";
    const { projeto } = projetoComResultado(7, 1);
    const [base, cenario] = projeto.cenarios;
    expect(lerAuditoria(projeto, cenario!.id).violados.map((item) => item.titulo)).toContain(titulo);

    const antiga = structuredClone(projeto);
    const alocacoesDaBase = antiga.cenarios[0]!.resultado!.alocacoes;
    for (const { idEvento, origem } of cenario!.resultado!.diferencaPerturbacao!.alteracoes) {
      const aula = alocacoesDaBase.find((item) => item.idEvento === idEvento && item.dia === origem.dia)!;
      aula.dia = (aula.dia % 5) + 1;
    }
    expect(base!.id).toBe(antiga.cenarios[0]!.id);
    expect(lerProblemas(antiga, cenario!.id)).toEqual(["A comparação com a grade base está desatualizada"]);

    // Uma aula na bancada, de um lado ou do outro, não envelhece a comparação, que acaba de ser refeita.
    for (const [i, problemas] of [[], ["1 aula fora da grade"]].entries()) {
      const semUmaAula = structuredClone(projeto);
      semUmaAula.cenarios[i]!.resultado!.alocacoes.pop();
      sincronizarResultado(semUmaAula, semUmaAula.cenarios[i]!.id);
      expect(lerProblemas(semUmaAula, cenario!.id)).toEqual(problemas);

      // Os totais trocados por fora, que o contrato aceita quando o percentual acompanha, continuam apontados.
      const diferenca = semUmaAula.cenarios[1]!.resultado!.diferencaPerturbacao!;
      diferenca.totaisPreservados -= 10;
      diferenca.percentualPreservado =
        (diferenca.totaisPreservados * 100) / (diferenca.totaisPreservados + diferenca.totaisAlterados);
      expect(projetoGradeSchema.safeParse(semUmaAula).success).toBe(true);
      expect(lerProblemas(semUmaAula, cenario!.id)).toEqual([
        ...problemas,
        "A comparação com a grade base está desatualizada",
      ]);
    }

    const semComparacao = structuredClone(projeto);
    delete semComparacao.cenarios[1]!.resultado!.diferencaPerturbacao;
    const auditoria = lerAuditoria(semComparacao, cenario!.id);
    expect(auditoria.valida).toBe(true);
    expect(auditoria.problemas).toEqual([]);
    expect([...auditoria.atendidos, ...auditoria.violados.map((item) => item.titulo)]).not.toContain(titulo);
  });
});
