// Modelos prontos, prontidão e operações puras de cadastro.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  criarEscolaExemplo,
  criarModeloFundamental,
  criarModeloMedioRegular,
  criarModeloTempoIntegralEeep,
  criarProjetoMinimo,
} from "../dominio/modelos";
import { projetoGradeSchema } from "../contratos/indice";
import { calcularProntidao, descreverCarga } from "../dominio/prontidao";
import {
  adicionarDisciplinasPadrao,
  bloquearDiaProfessor,
  clonarEstruturaMatriz,
  criarSubgrupos,
  criarTurmasEmLote,
  definirDisponibilidade,
  gerarSalasBaseParaTurmasSemSala,
  inverterDisponibilidadeProfessor,
  liberarTurnoProfessor,
} from "../dominio/operacoes";
import { calcularDiferencaPerturbacao } from "../dominio/perturbacao";
import { RAIZ_REPOSITORIO } from "./auxiliares";

const dataFixa = new Date("2026-02-02T10:00:00-03:00");

describe("modelos prontos e escola de exemplo", () => {
  it.each([
    ["fundamental", criarModeloFundamental(dataFixa)],
    ["médio", criarModeloMedioRegular(dataFixa)],
    ["integral/EEEP", criarModeloTempoIntegralEeep(dataFixa)],
    ["escola de exemplo", criarEscolaExemplo(dataFixa)],
    ["projeto mínimo", criarProjetoMinimo("Escola Importada", 2026, dataFixa)],
  ])("gera projeto v1 válido: %s", (_, projeto) => {
    const validado = projetoGradeSchema.safeParse(projeto);
    expect(validado.success, validado.success ? "" : validado.error.message).toBe(true);
    const prontidao = calcularProntidao(projeto);
    expect(prontidao.etapas).toHaveLength(6);
    expect(prontidao.etapas.every((e) => e.estado !== "vermelho")).toBe(true);
  });

  it("modelo integral tem 9 tempos, almoço e base técnica", () => {
    const projeto = criarModeloTempoIntegralEeep(dataFixa);
    const turno = projeto.calendario.turnos[0]!;
    expect(turno.tempos).toHaveLength(9);
    expect(turno.tempos.some((t) => t.intervaloAposMinutos >= 45)).toBe(true);
    expect(projeto.entidades.disciplinas.some((d) => d.id === "base_tecnica")).toBe(true);
  });

  it("calcula saldo de folga docente e taxa de preenchimento da turma", () => {
    const projeto = criarModeloFundamental(dataFixa);
    const prontidao = calcularProntidao(projeto);
    expect(prontidao.professores.length).toBeGreaterThan(0);
    for (const p of prontidao.professores) {
      expect(p.saldoFolga).toBe(p.horariosDisponiveis - p.aulasAtribuidas);
    }
    for (const t of prontidao.turmas) {
      expect(t.capacidadeSemanal).toBe(25);
      expect(t.taxaPreenchimento).toBeCloseTo((t.aulasPlanejadas / 25) * 100, 6);
    }
  });

  it("junta os problemas de uma etapa em uma frase e deixa em branco a que está pronta", () => {
    const projeto = criarModeloFundamental(dataFixa);
    const resumo = (chave: string) => calcularProntidao(projeto).etapas.find((etapa) => etapa.chave === chave)!;
    expect(resumo("calendario")).toMatchObject({ estado: "verde", resumo: "" });

    projeto.calendario.diasLetivos = [1];
    expect(resumo("calendario")).toMatchObject({ estado: "ambar", resumo: "Só 1 dia letivo na semana" });

    projeto.matrizCurricular[0]!.idProfessores = [];
    expect(resumo("matriz").resumo).toMatch(/^\d+ turmas? com mais aulas que tempos e 1 evento sem professor$/);
    expect(resumo("matriz").estado).toBe("vermelho");

    const semTempos = structuredClone(projeto);
    for (const turno of semTempos.calendario.turnos) turno.tempos = [];
    const matriz = calcularProntidao(semTempos).etapas.find(({ chave }) => chave === "matriz")!;
    expect(matriz.resumo).toMatch(/turmas? sem tempos no turno/);
    expect(matriz.resumo).not.toContain("mais aulas que tempos");

    projeto.matrizCurricular = [];
    expect(resumo("matriz")).toMatchObject({ estado: "vermelho", resumo: "Nenhuma aula cadastrada" });

    // Cada causa aparece só na etapa em que se corrige.
    projeto.entidades.salas = [];
    expect(resumo("espacos")).toMatchObject({ estado: "vermelho", resumo: "Nenhuma sala cadastrada" });
  });

  it("na carga do professor, só o problema vem depois do número", () => {
    const saldo = {
      idProfessor: "p",
      nome: "Pessoa",
      aulasAtribuidas: 18,
      cargaSemanalMinima: 10,
      cargaSemanalMaxima: 20,
      horariosDisponiveis: 25,
      saldoFolga: 7,
      estado: "verde" as const,
    };
    expect(descreverCarga(saldo)).toBe("18 de 20 aulas");
    expect(descreverCarga({ ...saldo, aulasAtribuidas: 22 })).toBe("22 de 20 aulas, acima do máximo");
    expect(descreverCarga({ ...saldo, aulasAtribuidas: 8 })).toBe("8 de 20 aulas, abaixo do mínimo de 10");
    expect(descreverCarga({ ...saldo, saldoFolga: -1 })).toBe("18 de 20 aulas, 1 horário livre a menos");
    expect(descreverCarga({ ...saldo, saldoFolga: -3 })).toBe("18 de 20 aulas, 3 horários livres a menos");
    expect(descreverCarga({ ...saldo, saldoFolga: 0 })).toBe("18 de 20 aulas, sem folga");
    expect(descreverCarga({ ...saldo, cargaSemanalMaxima: 1, aulasAtribuidas: 1, cargaSemanalMinima: 0 })).toBe("1 de 1 aula");
  });
});

describe("operações puras de cadastro", () => {
  it("cria turmas em lote atomicamente e sem duplicar nomes", () => {
    const base = criarModeloFundamental(dataFixa);
    const { projeto, idsCriados } = criarTurmasEmLote(base, {
      serie: "7º Ano",
      idTurno: "tarde",
      segmento: "fundamental_2",
      letras: "A, B, C",
      quantidadeAlunos: 29,
    });
    expect(idsCriados).toHaveLength(3);
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
    const repetido = criarTurmasEmLote(projeto, {
      serie: "7º Ano",
      idTurno: "tarde",
      segmento: "fundamental_2",
      letras: ["A", "D"],
    });
    expect(repetido.idsCriados).toHaveLength(1);
  });

  it("gera salas base para turmas sem sala e mantém integridade", () => {
    const base = criarModeloFundamental(dataFixa);
    const semSalas = structuredClone(base);
    semSalas.entidades.turmas = semSalas.entidades.turmas.map((t) => {
      const copia = { ...t };
      delete copia.idSalaBase;
      return copia;
    });
    semSalas.entidades.salas = [];
    semSalas.matrizCurricular = semSalas.matrizCurricular.map((e) => ({
      ...e,
      requisitoSala: { modo: "qualquer" as const },
    }));
    const { projeto, idsSalasCriadas } = gerarSalasBaseParaTurmasSemSala(semSalas);
    expect(idsSalasCriadas).toHaveLength(semSalas.entidades.turmas.length);
    expect(projeto.entidades.turmas.every((t) => t.idSalaBase)).toBe(true);
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
  });

  it("adiciona disciplinas padrão sem repetir cores ou siglas", () => {
    const base = criarModeloFundamental(dataFixa);
    const { projeto, idsCriados } = adicionarDisciplinasPadrao(base, "medio");
    expect(idsCriados.length).toBeGreaterThan(0);
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
    const novas = projeto.entidades.disciplinas.filter((d) => idsCriados.includes(d.id));
    expect(new Set(novas.map((d) => d.corHex)).size).toBe(novas.length);
  });

  it("divide turma em subgrupos vinculados e bloqueia subgrupo de subgrupo", () => {
    const base = criarModeloFundamental(dataFixa);
    const { projeto, idsCriados } = criarSubgrupos(base, "turma_6a", ["Eletiva A", "Eletiva B"]);
    expect(idsCriados).toHaveLength(2);
    const filho = projeto.entidades.turmas.find((t) => t.id === idsCriados[0]);
    expect(filho?.idTurmaPai).toBe("turma_6a");
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
    expect(() => criarSubgrupos(projeto, idsCriados[0]!, ["Neto"])).toThrow();
  });

  it("clona estrutura da matriz mantendo ou limpando professores", () => {
    const base = criarModeloFundamental(dataFixa);
    const semSalas = structuredClone(base);
    semSalas.entidades.turmas.push({
      id: "turma_7a",
      nome: "7º Ano A",
      serie: "7º ano",
      segmento: "fundamental_2",
      idTurno: "manha",
      idUnidade: "unidade_principal",
      quantidadeAlunos: 30,
      idSalaBase: "sala_6a",
    });
    const comProf = clonarEstruturaMatriz(semSalas, "turma_6a", ["turma_7a"], true);
    expect(comProf.idsEventosCriados.length).toBeGreaterThan(0);
    expect(comProf.projeto.matrizCurricular.filter((e) => e.idTurmas[0] === "turma_7a").every((e) => e.idProfessores.length > 0)).toBe(true);
    expect(projetoGradeSchema.safeParse(comProf.projeto).success).toBe(true);
    const semProf = clonarEstruturaMatriz(semSalas, "turma_6a", ["turma_7a"], false);
    expect(semProf.projeto.matrizCurricular.filter((e) => e.idTurmas[0] === "turma_7a").every((e) => e.idProfessores.length > 0)).toBe(true);
    const originais = new Set(base.entidades.professores.map((p) => p.id));
    expect(semProf.projeto.matrizCurricular.filter((e) => e.idTurmas[0] === "turma_7a").every((e) => e.idProfessores.every((id) => !originais.has(id)))).toBe(true);
    expect(projetoGradeSchema.safeParse(semProf.projeto).success).toBe(true);
  });

  it("pinta disponibilidade esparsa, bloqueia dia, libera turno e inverte", () => {
    const base = criarModeloFundamental(dataFixa);
    const pintado = definirDisponibilidade(base, "prof_edf", [
      { dia: 1, idTurno: "manha", indiceTempo: 0, status: "indisponivel" },
      { dia: 1, idTurno: "manha", indiceTempo: 1, status: "preferencial" },
      { dia: 1, idTurno: "manha", indiceTempo: 1, status: "disponivel" },
    ]);
    const prof = pintado.entidades.professores.find((p) => p.id === "prof_edf")!;
    expect(prof.disponibilidade).toHaveLength(1);
    expect(prof.disponibilidade[0]?.status).toBe("indisponivel");
    const bloqueado = bloquearDiaProfessor(base, "prof_edf", 1);
    expect(bloqueado.entidades.professores.find((p) => p.id === "prof_edf")!.disponibilidade.length).toBe(10);
    const liberado = liberarTurnoProfessor(bloqueado, "prof_edf", "manha");
    expect(liberado.entidades.professores.find((p) => p.id === "prof_edf")!.disponibilidade.length).toBe(5);
    const invertido = inverterDisponibilidadeProfessor(base, "prof_edf");
    expect(invertido.entidades.professores.find((p) => p.id === "prof_edf")!.disponibilidade.length).toBe(50);
    expect(projetoGradeSchema.safeParse(invertido).success).toBe(true);
  });

  it("calcula diff de perturbação com severidades hierárquicas", () => {
    const base = criarModeloFundamental(dataFixa);
    const eventos = base.matrizCurricular.slice(0, 1);
    const alocBase = [{ id: "a1", idEvento: eventos[0]!.id, dia: 1, idTurno: "manha", indiceTempo: 0 }];
    const alocFinal = [{ ...alocBase[0]!, id: "a1f", dia: 1, idTurno: "manha", indiceTempo: 1 }];
    const { diferenca, custo } = calcularDiferencaPerturbacao({
      idCenarioBase: "base",
      pesos: { novoDiaProfessor: 1000, mudancaDiaTurma: 100, trocaHorarioMesmoDia: 10 },
      eventos,
      alocacoesBase: alocBase,
      alocacoesFinais: alocFinal,
    });
    expect(diferenca.totaisAlterados).toBe(1);
    expect(diferenca.contagemPorSeveridade.trocaHorarioMesmoDia).toBe(1);
    expect(custo).toBe(10);
    expect(diferenca.percentualPreservado).toBe(0);
  });
});

describe("escola de exemplo servida em public", () => {
  it("public/escola-exemplo.grade.json é um projeto v1 válido e completo", () => {
    const caminho = path.join(RAIZ_REPOSITORIO, "web", "public", "escola-exemplo.grade.json");
    const projeto = projetoGradeSchema.parse(JSON.parse(fs.readFileSync(caminho, "utf8")));
    expect(projeto.entidades.turmas.length).toBeGreaterThanOrEqual(5);
    expect(projeto.entidades.professores.length).toBeGreaterThanOrEqual(4);
    expect(projeto.matrizCurricular.length).toBeGreaterThan(20);
    const prontidao = calcularProntidao(projeto);
    expect(prontidao.etapas.every((e) => e.estado !== "vermelho")).toBe(true);
  });
});
