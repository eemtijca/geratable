// Testes da camada pura de preparação de exportação.
import { describe, expect, it } from "vitest";
import { projetoComResultado } from "./auxiliaresGrade";
import {
  CONFIGURACAO_PADRAO,
  resolverConfiguracao,
  type ConfiguracaoExportacao,
} from "../dominio/exportacao/configuracao";
import { prepararExportacao } from "../dominio/exportacao/preparacao";
import { chaveSlot } from "../dominio/gradeBlocos";
import { criarModeloFundamental, criarModeloTempoIntegralEeep } from "../dominio/modelos";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { CelulaBloco } from "../dominio/exportacao/tipos";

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
    const prepContinuo = prepararExportacao(continuo.projeto, continuo.projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    const paginaContinuo = prepContinuo.mural.find((p) => p.idTurma === continuo.idTurma)!;
    expect(paginaContinuo.blocos).toHaveLength(1);
    expect(paginaContinuo.blocos[0]!.linhaInicio).toBe(0);
    expect(paginaContinuo.blocos[0]!.linhaFim).toBe(1);
    expect(paginaContinuo.linhas[0]?.tipo).toBe("tempo");
    expect(paginaContinuo.linhas[1]?.tipo).toBe("tempo");

    const comIntervalo = projetoGeminado(true);
    const prepIntervalo = prepararExportacao(
      comIntervalo.projeto,
      comIntervalo.projeto.cenarios[0]!.id,
      CONFIGURACAO_PADRAO,
    );
    const paginaIntervalo = prepIntervalo.mural.find((p) => p.idTurma === comIntervalo.idTurma)!;
    expect(paginaIntervalo.blocos.length).toBe(2);
    for (const bloco of paginaIntervalo.blocos) {
      expect(bloco.linhaFim).toBe(bloco.linhaInicio);
      expect(paginaIntervalo.linhas[bloco.linhaInicio]?.tipo).toBe("tempo");
    }
    expect(paginaIntervalo.linhas.some((linha) => linha.tipo === "intervalo")).toBe(true);
  });

  it("junta em uma célula as aulas seguidas da mesma sala, e só elas", () => {
    let emDuasSalas = 0;
    for (const numero of [1, 3]) {
      const { projeto, resultado } = projetoComResultado(numero);
      const { mural } = prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
      const aulas = new Map(resultado.alocacoes.map((aula) => [aula.id, aula]));
      for (const { blocos } of mural) {
        const celulas = blocos.map(({ idsAlocacoes }) => idsAlocacoes.map((id) => aulas.get(id)!));
        for (const [primeira, ...outras] of celulas) {
          const { idEvento, dia, idTurno, idSala, indiceTempo } = primeira!;
          outras.forEach((aula, i) =>
            expect(aula).toMatchObject({ idEvento, dia, idTurno, idSala, indiceTempo: indiceTempo + i + 1 }),
          );
        }
        emDuasSalas += celulas.filter(([aula], i) => {
          const antes = celulas[i - 1]?.at(-1);
          return antes?.idEvento === aula!.idEvento && antes.dia === aula!.dia && antes.idSala !== aula!.idSala;
        }).length;
      }
    }
    expect(emDuasSalas).toBeGreaterThan(0);
  });

  it("prepara a Base Plana do Cenário 05 com 900 aulas e colunas exatas", () => {
    const { projeto } = projetoComResultado(5, 0);
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    expect(preparada.mural).toHaveLength(36);
    expect(preparada.basePlana).toHaveLength(900);
    expect(Object.keys(preparada.basePlana[0]!)).toEqual([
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
    for (const linha of preparada.basePlana) {
      expect(linha.Inicio).toMatch(/^\d{2}:\d{2}$/);
      expect(linha.Fim).toMatch(/^\d{2}:\d{2}$/);
      expect(["Sim", "Não"]).toContain(linha.Travada);
      expect(linha.Turma.length).toBeGreaterThan(0);
    }
  });

  it("aplica filtros combinados de turma, docente, sala e turno em modelos e Base Plana", () => {
    const { projeto } = projetoComResultado(5, 0);
    const cenario = projeto.cenarios[0]!;
    const primeira = cenario.resultado!.alocacoes[0]!;
    const evento = projeto.matrizCurricular.find((e) => e.id === primeira.idEvento)!;
    const idTurma = evento.idTurmas[0]!;
    const idProfessor = evento.idProfessores[0]!;
    const idSala = primeira.idSala!;
    const preparada = prepararExportacao(projeto, cenario.id, {
      ...CONFIGURACAO_PADRAO,
      filtros: {
        turmas: [idTurma],
        professores: [idProfessor],
        salas: [idSala],
        turnos: [primeira.idTurno],
        tiposSala: null,
      },
    });
    expect(preparada.professores).toHaveLength(1);
    expect(preparada.salas).toHaveLength(1);
    expect(preparada.mural.map((pagina) => pagina.idTurma)).toEqual([idTurma]);
    expect(preparada.basePlana.length).toBeGreaterThan(0);
    for (const linha of preparada.basePlana) {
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

  it("um filtro escolhe o que aparece e não muda a carga, as janelas nem a ocupação de ninguém", () => {
    const { projeto } = projetoComResultado(5, 0);
    const preparar = (filtros: Partial<ConfiguracaoExportacao["filtros"]> = {}) =>
      prepararExportacao(projeto, projeto.cenarios[0]!.id, {
        ...CONFIGURACAO_PADRAO,
        filtros: { ...CONFIGURACAO_PADRAO.filtros, ...filtros },
      });
    const inteira = preparar();
    const [turma] = projeto.entidades.turmas;
    const daTurma = preparar({ turmas: [turma!.id] });
    const semQuadros = (item: object) => ({ ...item, turnos: undefined });
    const quemTemAula = new Set(daTurma.basePlana.flatMap(({ Professor }) => Professor.split("; ")));
    expect(quemTemAula.size).toBeGreaterThan(1);
    expect(daTurma.professores.map(semQuadros)).toEqual(
      inteira.professores.filter(({ nome }) => quemTemAula.has(nome)).map(semQuadros),
    );
    const salasUsadas = new Set(daTurma.basePlana.map(({ Sala }) => Sala));
    expect(daTurma.salas.map(semQuadros)).toEqual(
      inteira.salas.filter(({ nomeSala }) => salasUsadas.has(nomeSala)).map(semQuadros),
    );
    expect(daTurma.professores.flatMap(({ turnos }) => turnos.flatMap(({ blocos }) => blocos)).length).toBeLessThan(
      daTurma.professores.reduce((soma, { aulasAlocadas }) => soma + aulasAlocadas, 0),
    );

    // Quem foi escolhido pelo nome tem a sua folha mesmo sem aula.
    projeto.entidades.professores.push({ ...projeto.entidades.professores[0]!, id: "prof_novo", nome: "Sem Aula Ainda" });
    expect(preparar({ professores: ["prof_novo"] }).professores.map(({ nome }) => nome)).toEqual(["Sem Aula Ainda"]);
    expect(preparar({ turmas: [turma!.id] }).professores.map(({ nome }) => nome)).not.toContain("Sem Aula Ainda");
    expect(preparar().professores).toHaveLength(projeto.entidades.professores.length);
  });

  it("aulas no mesmo horário dividem a célula, e nenhuma some do papel", () => {
    const { projeto } = projetoComResultado(2, 0);
    const { alocacoes } = projeto.cenarios[0]!.resultado!;
    const [quem] = projeto.entidades.professores;
    // Trocar professores na matriz com a grade pronta põe uma pessoa em dois lugares.
    for (const evento of projeto.matrizCurricular.slice(0, 12)) evento.idProfessores = [quem!.id];
    const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    const conferir = (blocos: CelulaBloco[], esperadas: string[]) => {
      const horarios = blocos.flatMap(({ coluna, linhaInicio, linhaFim }) =>
        Array.from({ length: linhaFim - linhaInicio + 1 }, (_, passo) => `${coluna}|${linhaInicio + passo}`),
      );
      expect(new Set(horarios).size).toBe(horarios.length);
      expect(blocos.flatMap(({ idsAlocacoes }) => idsAlocacoes).sort()).toEqual(esperadas.sort());
    };
    const eventos = new Map(projeto.matrizCurricular.map((evento) => [evento.id, evento]));
    const aulasDe = (campo: "idTurmas" | "idProfessores", id: string) =>
      alocacoes.filter(({ idEvento }) => eventos.get(idEvento)![campo].includes(id)).map((aula) => aula.id);
    for (const pagina of preparada.mural) conferir(pagina.blocos, aulasDe("idTurmas", pagina.idTurma));
    for (const { idProfessor, turnos } of preparada.professores) {
      const porTurno = turnos.map(({ blocos }) => blocos);
      if (porTurno.length === 1) conferir(porTurno[0]!, aulasDe("idProfessores", idProfessor));
    }
    const emChoque = preparada.professores[0]!.turnos.flatMap(({ blocos }) => blocos).filter(({ detalhes }) =>
      detalhes.some((detalhe) => detalhe.startsWith("+ ")),
    );
    expect(emChoque.length).toBeGreaterThan(0);
    for (const { idsAlocacoes, detalhes, linhaInicio, linhaFim } of emChoque) {
      expect(linhaFim).toBe(linhaInicio);
      expect(detalhes.filter((detalhe) => detalhe.startsWith("+ "))).toHaveLength(idsAlocacoes.length - 1);
    }
  });

  it("a turma que mudou de turno depois da grade continua com as aulas dela no papel", () => {
    const { projeto } = projetoComResultado(5, 0);
    const [turma] = projeto.entidades.turmas;
    const anterior = projeto.calendario.turnos.find(({ id }) => id === turma!.idTurno)!;
    const novo = projeto.calendario.turnos.find(({ id }) => id !== turma!.idTurno)!;
    const aulas = (mural: { idTurma: string; blocos: CelulaBloco[] }[]) =>
      mural.filter(({ idTurma }) => idTurma === turma!.id).flatMap(({ blocos }) => blocos.flatMap((b) => b.idsAlocacoes));
    const preparar = () => prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    const antes = preparar();
    turma!.idTurno = novo.id;
    const depois = preparar();
    expect(aulas(antes.mural).length).toBeGreaterThan(0);
    expect(aulas(depois.mural)).toEqual(aulas(antes.mural));
    expect(depois.mural.find(({ idTurma }) => idTurma === turma!.id)!.nomeTurno).toBe(anterior.nome);
    const comColuna = depois.quadros.filter(({ colunas }) => colunas.some(({ idTurma }) => idTurma === turma!.id));
    expect(comColuna.map(({ idTurno }) => idTurno).sort()).toEqual([anterior.id, novo.id].sort());
  });

  it("cada coluna do quadro se distingue das outras, mesmo com grupos da mesma turma", () => {
    const projeto = criarModeloTempoIntegralEeep();
    const { quadros } = prepararExportacao(projeto, projeto.cenarios[0]!.id, CONFIGURACAO_PADRAO);
    for (const { colunas } of quadros) expect(new Set(colunas.map(({ nome }) => nome)).size).toBe(colunas.length);
  });

  it("consolida carga, dias, janelas, lotação e auditoria completas", () => {
    const { projeto } = projetoComResultado(5, 0);
    const cenario = projeto.cenarios[0]!;
    const preparada = prepararExportacao(projeto, cenario.id, CONFIGURACAO_PADRAO);
    expect(preparada.professores).toHaveLength(projeto.entidades.professores.length);
    expect(preparada.salas).toHaveLength(projeto.entidades.salas.length);
    const esperadas = (cenario.resultado?.auditoria ?? []).filter((item) => !item.satisfeita);
    expect(preparada.violados.map((item) => [item.violacoes, item.penalidade])).toEqual(
      esperadas.map((item) => [item.violacoes, item.penalidade]),
    );
    expect(preparada.problemas).toEqual([]);
    for (const docente of preparada.professores.slice(0, 8)) {
      const eventos = projeto.matrizCurricular.filter((evento) => evento.idProfessores.includes(docente.idProfessor));
      const aulas = cenario.resultado!.alocacoes.filter((aula) => eventos.some(({ id }) => id === aula.idEvento));
      const temposPorDia = new Map<string, number[]>();
      for (const { dia, idTurno, indiceTempo } of aulas) {
        const chave = `${dia}|${idTurno}`;
        temposPorDia.set(chave, [...(temposPorDia.get(chave) ?? []), indiceTempo]);
      }
      const janelas = [...temposPorDia.values()].map((tempos) => Math.max(...tempos) - Math.min(...tempos) + 1 - tempos.length);
      expect(docente.aulasAlocadas).toBe(aulas.length);
      expect(docente.diasTrabalhados).toBe(new Set(aulas.map(({ dia }) => dia)).size);
      expect(docente.totalJanelas).toBe(janelas.reduce((soma, quantas) => soma + quantas, 0));
      expect(["abaixo", "adequada", "acima", "sem_carga"]).toContain(docente.situacaoCarga);
    }
    for (const sala of preparada.salas) {
      expect(sala.taxaOcupacao).toBeGreaterThanOrEqual(0);
      expect(sala.taxaOcupacao).toBeLessThanOrEqual(1);
      expect(sala.capacidade).toBeGreaterThan(0);
    }
  });

  it("põe um professor por folha, ou dois quando a pessoa pede e os quadros cabem", () => {
    const { projeto } = projetoComResultado(2, 0);
    const paginar = (professoresPorPagina: 1 | 2) => {
      const pdf = { ...CONFIGURACAO_PADRAO.pdf, professoresPorPagina };
      const preparada = prepararExportacao(projeto, projeto.cenarios[0]!.id, { ...CONFIGURACAO_PADRAO, pdf });
      expect(preparada.fichas.flatMap(({ professores }) => professores)).toEqual(preparada.professores);
      return new Set(preparada.fichas.map(({ professores }) => professores.length));
    };
    expect(paginar(1)).toEqual(new Set([1]));
    expect(paginar(2)).toEqual(new Set([1, 2]));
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
    // As aulas que a conjunta passa a tomar saem da grade: em choque, elas dividiriam a célula com ela.
    const resultado = projeto.cenarios[0]!.resultado!;
    const horarios = new Set(resultado.alocacoes.filter(({ idEvento }) => idEvento === conjunta.id).map(chaveSlot));
    resultado.alocacoes = resultado.alocacoes.filter((aula) => {
      const { id, idTurmas, idProfessores } = eventos.get(aula.idEvento)!;
      const disputa =
        idTurmas.some((turma) => conjunta.idTurmas.includes(turma)) ||
        idProfessores.some((professor) => conjunta.idProfessores.includes(professor));
      return id === conjunta.id || !disputa || !horarios.has(chaveSlot(aula));
    });
    const nomes = (lista: readonly { id: string; nome: string }[], ids: readonly string[]) =>
      ids.map((id) => lista.find((item) => item.id === id)!.nome);
    const alocacoes = new Map(projeto.cenarios[0]!.resultado!.alocacoes.map((aula) => [aula.id, aula]));
    const deQuem = (bloco: CelulaBloco) => {
      const { idTurmas, idProfessores } = eventos.get(alocacoes.get(bloco.idsAlocacoes[0]!)!.idEvento)!;
      return {
        turmas: nomes(projeto.entidades.turmas, idTurmas),
        professores: nomes(projeto.entidades.professores, idProfessores),
      };
    };
    const preparar = (detalhes: Partial<ConfiguracaoExportacao["detalhes"]> = {}) =>
      prepararExportacao(projeto, projeto.cenarios[0]!.id, {
        ...CONFIGURACAO_PADRAO,
        detalhes: { ...CONFIGURACAO_PADRAO.detalhes, ...detalhes },
      });
    const preparada = preparar();

    const salas = new Map(projeto.entidades.salas.map(({ id, nome }) => [id, nome]));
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
    for (const professor of preparada.professores) {
      for (const bloco of professor.turnos.flatMap((turno) => turno.blocos)) {
        const colegas = deQuem(bloco).professores.filter((nome) => nome !== professor.nome);
        if (colegas.length > 0) comColega++;
        expect(bloco.detalhes[0]).toBe(deQuem(bloco).turmas.join(" / "));
        expect(bloco.detalhes.slice(1, -1)).toEqual(colegas.length > 0 ? [colegas.join(" / ")] : []);
        expect(bloco.detalhes.join()).not.toContain(professor.nome);
      }
    }
    expect(comColega).toBeGreaterThan(0);

    for (const sala of preparada.salas) {
      for (const bloco of sala.turnos.flatMap((turno) => turno.blocos)) {
        expect(bloco.detalhes[0]).toMatch(new RegExp(`^${deQuem(bloco).turmas.join(" / ")} · \\d+/${sala.capacidade}`));
        expect(bloco.detalhes[1]).toBe(deQuem(bloco).professores.join(" / "));
        expect(bloco.detalhes).not.toContain(sala.nomeSala);
      }
    }

    const semNomes = preparar({ ocultarProfessores: true });
    const blocosDeTurma = [
      ...semNomes.mural.flatMap((pagina) => pagina.blocos),
      ...semNomes.salas.flatMap((sala) => sala.turnos.flatMap((turno) => turno.blocos)),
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
    const comSalaHomonima = preparar({ ocultarProfessores: true }).professores.flatMap((professor) =>
      professor.turnos.flatMap((turno) => turno.blocos),
    );
    expect(comSalaHomonima.some(({ detalhes }) => detalhes.length === 1)).toBe(true);
    for (const { detalhes } of comSalaHomonima) expect(new Set(detalhes).size).toBe(detalhes.length);
  });

  it("o relatório de auditoria repete o painel da Grade: regras de hoje, choques e situação por extenso", () => {
    const { projeto } = projetoComResultado(5);
    const cenario = projeto.cenarios[0]!;
    const preparar = (alvo: ProjetoGrade) => prepararExportacao(alvo, cenario.id, CONFIGURACAO_PADRAO);
    expect(preparar(projeto).cenarioSituacao).toBe("Rascunho");
    cenario.situacao = "publicado";
    expect(preparar(projeto).cenarioSituacao).toBe("Publicado");

    const titulos = (alteracoes: Partial<ProjetoGrade["restricoes"]["globais"]["janelasProfessores"]>) => {
      const alterado = structuredClone(projeto);
      Object.assign(alterado.restricoes.globais.janelasProfessores, alteracoes);
      return preparar(alterado).violados.map(({ titulo }) => titulo);
    };
    expect(titulos({})).toContain("Evitar janelas de professores");
    expect(titulos({ ativa: false })).not.toContain("Evitar janelas de professores");
    expect(titulos({ rigor: "obrigatoria" })).toContain("Evitar janelas de professores (obrigatória)");

    const [primeira, segunda] = cenario.resultado!.alocacoes.filter((aula, _indice, todas) => aula.idTurno === todas[0]!.idTurno);
    segunda!.idSala = primeira!.idSala!;
    segunda!.dia = primeira!.dia;
    segunda!.indiceTempo = primeira!.indiceTempo;
    expect(preparar(projeto).problemas.join()).toContain("ao mesmo tempo");
  });

  it("um filtro salvo não sobrevive ao que ele filtrava, e o que a pessoa esvaziou continua vazio", () => {
    const { projeto } = projetoComResultado(1, 0);
    const { salas, turmas } = projeto.entidades;
    const comFiltros = (filtros: Partial<ConfiguracaoExportacao["filtros"]>) =>
      resolverConfiguracao(projeto, { filtros }).filtros;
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
    expect(preparada.temGrade).toBe(false);
    projeto.cenarios[0]!.resultado = { ...projeto.cenarios[0]!.resultado!, status: "inviavel", alocacoes: [] };
    expect(prepararExportacao(projeto, projeto.cenarios[0]!.id, config).temGrade).toBe(false);
    expect(preparada.basePlana).toEqual([]);
    expect(preparada.mural.every((pagina) => pagina.blocos.length === 0)).toBe(true);
  });

  it("o cabeçalho segue o projeto, mesmo com o nome e o ano copiados em preferências antigas", () => {
    const { projeto } = projetoComResultado(1, 0);
    const config = resolverConfiguracao(projeto, {
      cabecalho: { nomeEscola: "Nome antigo", anoLetivo: 2001, subtituloVigencia: "Válido a partir de março" },
    });
    expect(config.cabecalho).toEqual({ subtituloVigencia: "Válido a partir de março" });
    projeto.projeto.nomeEscola = "Escola Renomeada";
    projeto.projeto.anoLetivo = 2030;
    const { nomeEscola, anoLetivo } = prepararExportacao(projeto, projeto.cenarios[0]!.id, config);
    expect({ nomeEscola, anoLetivo }).toEqual({ nomeEscola: "Escola Renomeada", anoLetivo: 2030 });
  });

  it("uma preferência que não serve mais volta ao padrão sem levar as outras junto", () => {
    const { projeto } = projetoComResultado(1, 0);
    expect(resolverConfiguracao(projeto)).toEqual(CONFIGURACAO_PADRAO);
    expect(resolverConfiguracao(projeto, "ilegível")).toEqual(CONFIGURACAO_PADRAO);
    const { pdf, estilo } = resolverConfiguracao(projeto, {
      estilo: "aquarela",
      pdf: { layout: "que_nao_existe_mais", incluirLinhaAssinatura: true },
    });
    expect(estilo).toBe("colorido");
    expect(pdf).toEqual({ ...CONFIGURACAO_PADRAO.pdf, incluirLinhaAssinatura: true });
  });
});
