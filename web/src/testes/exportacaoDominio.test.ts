// Testes da camada pura de preparação de exportação.
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import { criarConfiguracaoPadrao, resolverConfiguracao } from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import { criarModeloFundamental } from "../dominio/modelos";
import { resumirDocente } from "../dominio/gradeAnalise";
import type { ProjetoGrade } from "../contratos/projetoGrade";

function projetoGeminado(cruzarIntervalo: boolean): { projeto: ProjetoGrade; idTurma: string } {
  const projeto = criarModeloFundamental(new Date("2026-02-02T09:00:00-03:00"));
  const evento = projeto.matrizCurricular[0]!;
  evento.aulasSemanais = 2;
  evento.padraoBlocos = [2];
  evento.modoGeminacao = "rigido";
  evento.permiteDividirNoIntervalo = false;
  const idTurma = evento.idTurmas[0]!;
  const turma = projeto.entidades.turmas.find((t) => t.id === idTurma)!;
  const turno = projeto.calendario.turnos.find((t) => t.id === turma.idTurno)!;
  const cenario = projeto.cenarios[0]!;
  const indices = cruzarIntervalo ? [1, 2] : [0, 1];
  cenario.resultado = {
    status: "viavel",
    versaoMotor: "teste",
    resolvidoEm: cenario.criadoEm,
    metricas: {
      tempoMontagemMs: 1,
      tempoBuscaMs: 1,
      picoMemoriaMb: 1,
      custoTotal: 0,
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      otimoComprovado: false,
    },
    alocacoes: indices.map((indiceTempo, indice) => ({
      id: `aloc_${indice}`,
      idEvento: evento.id,
      dia: 1,
      idTurno: turno.id,
      indiceTempo,
    })),
    auditoria: [
      {
        id: "aud_1",
        idRegra: "janelasProfessores",
        origem: "global",
        rigor: "preferencial",
        satisfeita: false,
        violacoes: 1,
        penalidade: 100,
        descricao: "Janela detectada no teste sintético.",
      },
    ],
  };
  return { projeto, idTurma };
}

describe("preparação pura da exportação", () => {
  it("mescla geminadas consecutivas e nunca atravessa intervalo ou almoço", () => {
    const continuo = projetoGeminado(false);
    const prepContinuo = prepararExportacao(
      continuo.projeto,
      continuo.projeto.cenarios[0]!.id,
      criarConfiguracaoPadrao(continuo.projeto),
    );
    const paginaContinuo = prepContinuo.mural.find((p) => p.idTurma === continuo.idTurma)!;
    expect(paginaContinuo.blocos).toHaveLength(1);
    expect(paginaContinuo.blocos[0]!.tamanho).toBe(2);
    expect(paginaContinuo.blocos[0]!.linhaInicio).toBe(0);
    expect(paginaContinuo.blocos[0]!.linhaFim).toBe(1);
    expect(paginaContinuo.linhas[0]?.tipo).toBe("tempo");
    expect(paginaContinuo.linhas[1]?.tipo).toBe("tempo");

    const comIntervalo = projetoGeminado(true);
    const prepIntervalo = prepararExportacao(
      comIntervalo.projeto,
      comIntervalo.projeto.cenarios[0]!.id,
      criarConfiguracaoPadrao(comIntervalo.projeto),
    );
    const paginaIntervalo = prepIntervalo.mural.find((p) => p.idTurma === comIntervalo.idTurma)!;
    expect(paginaIntervalo.blocos.length).toBe(2);
    for (const bloco of paginaIntervalo.blocos) {
      expect(bloco.tamanho).toBe(1);
      expect(paginaIntervalo.linhas[bloco.linhaInicio]?.tipo).toBe("tempo");
      expect(paginaIntervalo.linhas[bloco.linhaFim]?.tipo).toBe("tempo");
    }
    expect(paginaIntervalo.linhas.some((linha) => linha.tipo === "intervalo")).toBe(true);
  });

  it("prepara a Base Plana do Cenário 05 com 900 aulas e colunas exatas", () => {
    const { projeto } = projetoComResultado(5, 0);
    const config = criarConfiguracaoPadrao(projeto);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
    expect(preparada.resumo.turmas).toBe(36);
    expect(preparada.resumo.alocacoes).toBe(900);
    expect(preparada.planilha.basePlana).toHaveLength(900);
    expect(Object.keys(preparada.planilha.basePlana[0]!)).toEqual([
      "Dia",
      "Turno",
      "Tempo",
      "Inicio",
      "Fim",
      "Turma",
      "Disciplina",
      "Professor",
      "Sala",
      "Travada",
    ]);
    for (const linha of preparada.planilha.basePlana) {
      expect(linha.Inicio).toMatch(/^\d{2}:\d{2}$/);
      expect(linha.Fim).toMatch(/^\d{2}:\d{2}$/);
      expect(["Sim", "Não"]).toContain(linha.Travada);
      expect(linha.Turma.length).toBeGreaterThan(0);
    }
  });

  it("aplica filtros combinados de turma, docente, sala e turno em modelos e Base Plana", () => {
    const { projeto } = projetoComResultado(5, 0);
    const config = criarConfiguracaoPadrao(projeto);
    const cenario = projeto.cenarios[0]!;
    const primeira = cenario.resultado!.alocacoes[0]!;
    const evento = projeto.matrizCurricular.find((e) => e.id === primeira.idEvento)!;
    const idTurma = evento.idTurmas[0]!;
    const idProfessor = evento.idProfessores[0]!;
    const idSala = primeira.idSala!;
    config.filtros = {
      turmas: [idTurma],
      professores: [idProfessor],
      salas: [idSala],
      turnos: [primeira.idTurno],
      tiposSala: null,
    };
    const preparada = prepararExportacao(projeto, cenario.id, config);
    expect(preparada.resumo.turmas).toBe(1);
    expect(preparada.resumo.professores).toBe(1);
    expect(preparada.resumo.salas).toBe(1);
    expect(preparada.mural).toHaveLength(1);
    expect(preparada.mural[0]!.idTurma).toBe(idTurma);
    expect(preparada.resumo.alocacoes).toBeGreaterThan(0);
    expect(preparada.planilha.basePlana.length).toBe(preparada.resumo.alocacoes);
    for (const linha of preparada.planilha.basePlana) {
      expect(linha.Turma.split(" / ")).toContain(
        projeto.entidades.turmas.find((t) => t.id === idTurma)!.nome,
      );
      expect(linha.Professor.split("; ")).toContain(
        projeto.entidades.professores.find((p) => p.id === idProfessor)!.nome,
      );
      expect(linha.Sala).toBe(projeto.entidades.salas.find((s) => s.id === idSala)!.nome);
      expect(linha.Turno).toBe(
        projeto.calendario.turnos.find((t) => t.id === primeira.idTurno)!.nome,
      );
    }
  });

  it("consolida carga, dias, janelas, lotação e auditoria completas", () => {
    const { projeto } = projetoComResultado(5, 0);
    const cenario = projeto.cenarios[0]!;
    const preparada = prepararExportacao(
      projeto,
      cenario.id,
      criarConfiguracaoPadrao(projeto),
    );
    expect(preparada.auditoria.professores).toHaveLength(projeto.entidades.professores.length);
    expect(preparada.auditoria.salas).toHaveLength(projeto.entidades.salas.length);
    const esperadas = (cenario.resultado?.auditoria ?? []).filter((item) => !item.satisfeita);
    expect(preparada.auditoria.violacoes).toHaveLength(esperadas.length);
    for (const docente of preparada.auditoria.professores.slice(0, 8)) {
      const resumo = resumirDocente(projeto, cenario.id, docente.idProfessor);
      expect(docente.aulasAlocadas).toBe(resumo.aulas);
      expect(docente.diasTrabalhados).toBe(resumo.diasTrabalhados);
      expect(docente.totalJanelas).toBe(resumo.totalJanelas);
      expect(["abaixo", "adequada", "acima", "sem_carga"]).toContain(docente.situacaoCarga);
    }
    for (const sala of preparada.auditoria.salas) {
      expect(sala.taxaOcupacao).toBeGreaterThanOrEqual(0);
      expect(sala.taxaOcupacao).toBeLessThanOrEqual(1);
      expect(sala.capacidade).toBeGreaterThan(0);
    }
    expect(preparada.salas).toHaveLength(projeto.entidades.salas.length);
    for (const pagina of preparada.professores) {
      expect(pagina.professores.length).toBeGreaterThanOrEqual(1);
      expect(pagina.professores.length).toBeLessThanOrEqual(2);
    }
  });

  it("lida com cenário sem resultado e com preferências locais antigas sem quebrar", () => {
    const { projeto } = projetoComResultado(1, 0);
    const semResultado = structuredClone(projeto);
    delete semResultado.cenarios[0]!.resultado;
    const config = resolverConfiguracao(semResultado, {
      estilo: "monocromatico",
      detalhes: { disciplina: "nome", incluirSala: false, ocultarProfessores: true, incluirRodape: true },
      filtros: { turmas: ["turma_inexistente"], professores: null, salas: null, turnos: null, tiposSala: null },
      pdf: { layout: "quadro_mestre", professoresPorPagina: 2, incluirLinhaAssinatura: true, formatoQuadroMestre: "a4" },
    });
    expect(config.estilo).toBe("monocromatico");
    expect(config.detalhes.ocultarProfessores).toBe(true);
    expect(config.filtros.turmas).toEqual([]);
    expect(config.pdf.formatoQuadroMestre).toBe("a4");
    const preparada = prepararExportacao(semResultado, semResultado.cenarios[0]!.id, config);
    expect(preparada.temResultado).toBe(false);
    expect(preparada.planilha.basePlana).toEqual([]);
    expect(preparada.mural.every((pagina) => pagina.blocos.length === 0)).toBe(true);
  });
});
