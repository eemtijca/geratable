// Testes da camada pura de preparação de exportação.
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import { criarConfiguracaoPadrao, resolverConfiguracao } from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import { criarModeloFundamental } from "../dominio/modelos";
import { atualizarDiretrizGlobal } from "../dominio/regras";
import { resumirDocente } from "../dominio/gradeAnalise";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { CelulaBloco, ConfiguracaoExportacao } from "../dominio/exportacao/tipos";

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
    expect(preparada.auditoria.violados.map((item) => [item.violacoes, item.penalidade])).toEqual(
      esperadas.map((item) => [item.violacoes, item.penalidade]),
    );
    expect(preparada.auditoria.problemas).toEqual([]);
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

  it("cada célula diz o que o título da folha não diz", () => {
    const { projeto } = projetoComResultado(8);
    // Nenhum cenário traz aula conjunta: a primeira passa a ter duas turmas do mesmo turno e dois professores.
    const conjunta = projeto.matrizCurricular[0]!;
    const { idTurno } = projeto.entidades.turmas.find(({ id }) => id === conjunta.idTurmas[0])!;
    conjunta.idTurmas.push(
      projeto.entidades.turmas.find((turma) => turma.idTurno === idTurno && turma.id !== conjunta.idTurmas[0])!.id,
    );
    conjunta.idProfessores.push(projeto.entidades.professores.find(({ id }) => id !== conjunta.idProfessores[0])!.id);
    const eventos = new Map(projeto.matrizCurricular.map((evento) => [evento.id, evento]));
    const nomes = (lista: readonly { id: string; nome: string }[], ids: readonly string[]) =>
      ids.map((id) => lista.find((item) => item.id === id)!.nome);
    const deQuem = (bloco: CelulaBloco) => {
      const { idTurmas, idProfessores } = eventos.get(bloco.idEvento)!;
      return {
        turmas: nomes(projeto.entidades.turmas, idTurmas),
        professores: nomes(projeto.entidades.professores, idProfessores),
      };
    };
    const preparar = (detalhes: Partial<ConfiguracaoExportacao["detalhes"]> = {}) => {
      const config = criarConfiguracaoPadrao(projeto);
      return prepararExportacao(projeto, projeto.cenarios[0]!.id, {
        ...config,
        detalhes: { ...config.detalhes, incluirSala: true, ocultarProfessores: false, ...detalhes },
      });
    };
    const preparada = preparar();

    const salas = new Map(projeto.entidades.salas.map(({ id, nome }) => [id, nome]));
    const alocacoes = new Map(projeto.cenarios[0]!.resultado!.alocacoes.map((aula) => [aula.id, aula]));
    let foraDaSalaBase = 0;
    for (const pagina of preparada.mural) {
      const { idSalaBase } = projeto.entidades.turmas.find(({ id }) => id === pagina.idTurma)!;
      const salaBase = idSalaBase && salas.get(idSalaBase);
      expect(pagina.complemento).toMatch(salaBase ? new RegExp(`^Turno: .+ · Sala base: ${salaBase}$`) : /^Turno: [^·]+$/);
      for (const bloco of pagina.blocos) {
        const { idSala } = alocacoes.get(bloco.idsAlocacoes[0]!)!;
        if (idSala !== idSalaBase) foraDaSalaBase++;
        expect(bloco.detalhes).toEqual([
          deQuem(bloco).professores.join(" / "),
          ...(idSala === idSalaBase ? [] : [salas.get(idSala!)]),
        ]);
      }
    }
    expect(foraDaSalaBase).toBeGreaterThan(0);

    let comColega = 0;
    for (const professor of preparada.professores.flatMap((pagina) => pagina.professores)) {
      for (const bloco of professor.turnos.flatMap((turno) => turno.blocos)) {
        const colegas = deQuem(bloco).professores.filter((nome) => nome !== professor.nome);
        if (colegas.length > 0) comColega++;
        expect(bloco.detalhes[0]).toBe(deQuem(bloco).turmas.join(" / "));
        expect(bloco.detalhes.slice(1, -1)).toEqual(colegas.length > 0 ? [colegas.join(" / ")] : []);
        expect(bloco.detalhes.join()).not.toContain(professor.nome);
      }
    }
    expect(comColega).toBeGreaterThan(0);

    for (const { sala } of preparada.salas) {
      for (const bloco of sala.turnos.flatMap((turno) => turno.blocos)) {
        expect(bloco.detalhes[0]).toMatch(new RegExp(`^${deQuem(bloco).turmas.join(" / ")} · \\d+/${sala.capacidade}`));
        expect(bloco.detalhes[1]).toBe(deQuem(bloco).professores.join(" / "));
        expect(bloco.detalhes).not.toContain(sala.nomeSala);
      }
    }

    const semNomes = preparar({ ocultarProfessores: true });
    const blocosDeTurma = [
      ...semNomes.mural.flatMap((pagina) => pagina.blocos),
      ...semNomes.planilha.gradesTurmas.flatMap((grade) => grade.blocos),
      ...semNomes.salas.flatMap(({ sala }) => sala.turnos.flatMap((turno) => turno.blocos)),
    ];
    expect(blocosDeTurma.length).toBeGreaterThan(0);
    for (const bloco of blocosDeTurma) {
      for (const nome of deQuem(bloco).professores) expect(bloco.detalhes.join()).not.toContain(nome);
    }
    const semSalas = preparar({ incluirSala: false }).mural;
    expect(semSalas.flatMap(({ blocos }) => blocos.map((bloco) => bloco.detalhes.length))).not.toContain(2);
    expect(semSalas.map(({ complemento }) => complemento).join()).not.toContain("Sala base");

    for (const { nome, idSalaBase } of projeto.entidades.turmas) {
      const sala = projeto.entidades.salas.find(({ id }) => id === idSalaBase);
      if (sala) sala.nome = nome;
    }
    const comSalaHomonima = preparar({ ocultarProfessores: true }).professores.flatMap((pagina) =>
      pagina.professores.flatMap((professor) => professor.turnos.flatMap((turno) => turno.blocos)),
    );
    expect(comSalaHomonima.some(({ detalhes }) => detalhes.length === 1)).toBe(true);
    for (const { detalhes } of comSalaHomonima) expect(new Set(detalhes).size).toBe(detalhes.length);
  });

  it("o relatório de auditoria repete o painel da Grade: regras de hoje, choques e situação por extenso", () => {
    const { projeto } = projetoComResultado(5);
    const cenario = projeto.cenarios[0]!;
    const config = criarConfiguracaoPadrao(projeto);
    expect(prepararExportacao(projeto, cenario.id, config).cenarioSituacao).toBe("Rascunho");
    cenario.situacao = "publicado";
    expect(prepararExportacao(projeto, cenario.id, config).cenarioSituacao).toBe("Publicado");

    const semJanelas = atualizarDiretrizGlobal(projeto, "janelasProfessores", { ativa: false });
    if (!semJanelas.ok) throw new Error(semJanelas.motivos.join());
    const titulos = (p: ProjetoGrade) =>
      prepararExportacao(p, cenario.id, config).auditoria.violados.map(({ titulo }) => titulo);
    expect(titulos(projeto)).toContain("Evitar janelas de professores");
    expect(titulos(semJanelas.projeto)).not.toContain("Evitar janelas de professores");
    const obrigatoria = atualizarDiretrizGlobal(projeto, "janelasProfessores", { rigor: "obrigatoria" });
    if (!obrigatoria.ok) throw new Error(obrigatoria.motivos.join());
    expect(titulos(obrigatoria.projeto)).toContain("Evitar janelas de professores (obrigatória)");

    const [primeira, segunda] = cenario.resultado!.alocacoes.filter((aula, _indice, todas) => aula.idTurno === todas[0]!.idTurno);
    segunda!.idSala = primeira!.idSala!;
    segunda!.dia = primeira!.dia;
    segunda!.indiceTempo = primeira!.indiceTempo;
    expect(prepararExportacao(projeto, cenario.id, config).auditoria.problemas.join()).toContain("ao mesmo tempo");
  });

  it("um filtro salvo não sobrevive ao que ele filtrava, e o que a pessoa esvaziou continua vazio", () => {
    const { projeto } = projetoComResultado(1, 0);
    const { salas, turmas } = projeto.entidades;
    const comFiltros = (filtros: Partial<ReturnType<typeof criarConfiguracaoPadrao>["filtros"]>) => {
      const salva = criarConfiguracaoPadrao(projeto);
      return resolverConfiguracao(projeto, { ...salva, filtros: { ...salva.filtros, ...filtros } }).filtros;
    };
    for (const sala of salas) sala.tipo = "laboratorio";
    expect(comFiltros({ tiposSala: ["laboratorio"] }).tiposSala).toEqual(["laboratorio"]);
    for (const sala of salas) sala.tipo = "regular";
    expect(comFiltros({ tiposSala: ["laboratorio"] }).tiposSala).toBeNull();
    expect(comFiltros({ turmas: ["turma_que_saiu", turmas[1]!.id] }).turmas).toEqual([turmas[1]!.id]);
    expect(comFiltros({ turmas: ["turma_que_saiu"] }).turmas).toBeNull();
    expect(comFiltros({ turmas: [] }).turmas).toEqual([]);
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
    expect(config.filtros.turmas).toBeNull();
    expect(config.pdf.formatoQuadroMestre).toBe("a4");
    const preparada = prepararExportacao(semResultado, semResultado.cenarios[0]!.id, config);
    expect(preparada.temResultado).toBe(false);
    expect(preparada.planilha.basePlana).toEqual([]);
    expect(preparada.mural.every((pagina) => pagina.blocos.length === 0)).toBe(true);
  });
});
