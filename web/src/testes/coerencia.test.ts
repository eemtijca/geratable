// O que é gravado precisa poder ser lido de volta: conferência das edições e recuperação do que já se perdeu.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gravar } from "../componentes/edicao";
import type { Cenario } from "../contratos/cenarios";
import { projetarRequisicaoOtimizacao, projetoGradeSchema, type ProjetoGrade } from "../contratos/indice";
import { auditarGrade } from "../dominio/auditor";
import { conferirProjeto, recuperarProjeto } from "../dominio/coerencia";
import { sincronizarResultado } from "../dominio/gradeAuditoria";
import { excluirRegra } from "../dominio/regras";
import { dataHoraIsoLocal } from "../dominio/utilidades";
import { criarArmazenamentoProjeto, useArmazenamentoProjeto } from "../estado/armazenamento";
import { useAviso } from "../estado/aviso";
import { criarRepositorioLocal } from "../servicos/banco-local";
import { RAIZ_REPOSITORIO } from "./auxiliares";
import { projetoComResultado } from "./auxiliaresGrade";

function editar(projeto: ProjetoGrade, mutador: (rascunho: ProjetoGrade) => void): ProjetoGrade {
  const copia = structuredClone(projeto);
  mutador(copia);
  return copia;
}

function aceitar(projeto: ProjetoGrade) {
  const conferido = conferirProjeto(projeto);
  if (!conferido.ok) throw new Error(`Edição recusada: ${conferido.motivo}`);
  const lido = projetoGradeSchema.safeParse(conferido.projeto);
  expect(lido.error?.issues ?? []).toEqual([]);
  return conferido;
}

function recusar(projeto: ProjetoGrade): string {
  const conferido = conferirProjeto(projeto);
  if (conferido.ok) throw new Error("A edição deveria ter sido recusada");
  return conferido.motivo;
}

const aulasNaGrade = (projeto: ProjetoGrade) => projeto.cenarios[0]!.resultado!.alocacoes.length;

/** Evento que nenhuma regra cita: pode ser excluído sem que outra recusa entre na frente. */
function eventoLivre(projeto: ProjetoGrade): string {
  const citados = projeto.restricoes.regrasPersonalizadas.flatMap((regra) =>
    regra.tipo === "eventos_sincronizados" ? regra.idsEventos : [],
  );
  return projeto.matrizCurricular.find((evento) => !citados.includes(evento.id))!.id;
}

describe("conferência de cada edição antes de gravar", () => {
  it("devolve o próprio projeto quando não há o que ajustar", () => {
    for (const numero of [1, 2, 5, 8]) {
      const { projeto } = projetoComResultado(numero);
      expect(conferirProjeto(projeto)).toEqual({ ok: true, projeto, avisos: [] });
    }
  });

  it("devolve à bancada as aulas de um dia que deixou de ser letivo, com as travas dele", () => {
    const { projeto } = projetoComResultado(8);
    const cenario = projeto.cenarios[0]!;
    const naQuarta = cenario.resultado!.alocacoes.filter((aula) => aula.dia === 3);
    const outroDia = cenario.resultado!.alocacoes.find((aula) => aula.dia !== 3)!;
    cenario.travas = [naQuarta[0]!, outroDia].map((aula, i) => ({
      id: `trava_${i}`,
      idEvento: aula.idEvento,
      dia: aula.dia,
      idTurno: aula.idTurno,
      indiceTempo: aula.indiceTempo,
    }));
    const { projeto: novo, avisos } = aceitar(
      editar(projeto, (rascunho) => {
        rascunho.calendario.diasLetivos = rascunho.calendario.diasLetivos.filter((dia) => dia !== 3);
      }),
    );
    expect(naQuarta.length).toBeGreaterThan(1);
    expect(aulasNaGrade(novo)).toBe(aulasNaGrade(projeto) - naQuarta.length);
    expect(novo.cenarios[0]!.travas.map((trava) => trava.id)).toEqual(["trava_1"]);
    expect(avisos[0]).toBe(`${naQuarta.length} aulas voltaram para a bancada.`);
    const naoSobrou = novo.entidades.professores.every(({ disponibilidade }) => disponibilidade.every(({ dia }) => dia !== 3));
    expect(naoSobrou).toBe(true);
    // A auditoria gravada é a da grade nova, não a que veio do otimizador.
    const resultado = novo.cenarios[0]!.resultado!;
    const refeita = auditarGrade(projetarRequisicaoOtimizacao(novo, novo.cenarios[0]!.id), resultado);
    expect(resultado.auditoria).toEqual(refeita.itens);
    expect(resultado.auditoria).not.toEqual(cenario.resultado!.auditoria);
  });

  it("tira da grade as aulas de um evento excluído e deixa sem sala as que usavam uma sala excluída", () => {
    const { projeto } = projetoComResultado(8);
    const idEvento = eventoLivre(projeto);
    const doEvento = projeto.cenarios[0]!.resultado!.alocacoes.filter((aula) => aula.idEvento === idEvento).length;
    const semEvento = aceitar(
      editar(projeto, (rascunho) => {
        rascunho.matrizCurricular = rascunho.matrizCurricular.filter((item) => item.id !== idEvento);
      }),
    );
    expect(aulasNaGrade(semEvento.projeto)).toBe(aulasNaGrade(projeto) - doEvento);
    expect(semEvento.avisos.join(" ")).toMatch(/(aula saiu|aulas saíram) da grade/);

    const comSalaExtra = editar(projeto, (rascunho) => {
      rascunho.entidades.salas.push({ ...rascunho.entidades.salas[0]!, id: "sala_extra", nome: "Sala extra" });
      rascunho.cenarios[0]!.resultado!.alocacoes.at(-1)!.idSala = "sala_extra";
    });
    const semSala = aceitar(
      editar(comSalaExtra, (rascunho) => {
        rascunho.entidades.salas = rascunho.entidades.salas.filter((sala) => sala.id !== "sala_extra");
      }),
    );
    expect(aulasNaGrade(semSala.projeto)).toBe(aulasNaGrade(projeto));
    expect(semSala.avisos).toEqual(["1 aula ficou sem sala definida."]);
  });

  it("tira o que foi excluído das regras que continuam valendo e recusa quando a regra perderia o sentido", () => {
    const { projeto } = projetoComResultado(8);
    const professor = { ...projeto.entidades.professores[0]!, id: "prof_extra", nome: "Docente extra" };
    const regra = {
      id: "regra_extra",
      rotulo: "Até 3 dias por semana",
      tipo: "maximo_dias_trabalho" as const,
      ativa: true,
      rigor: "preferencial" as const,
      peso: 10,
      maximoDias: 3,
    };
    const comRegra = (idsProfessores: string[]) =>
      editar(projeto, (rascunho) => {
        rascunho.entidades.professores.push(professor);
        rascunho.restricoes.regrasPersonalizadas.push({ ...regra, idsProfessores });
      });
    const semProfessor = (base: ProjetoGrade) =>
      editar(base, (rascunho) => {
        rascunho.entidades.professores = rascunho.entidades.professores.filter((item) => item.id !== "prof_extra");
      });

    const outro = projeto.entidades.professores[1]!.id;
    const podada = aceitar(semProfessor(comRegra(["prof_extra", outro])));
    expect(podada.projeto.restricoes.regrasPersonalizadas.at(-1)).toMatchObject({ idsProfessores: [outro] });
    expect(podada.avisos).toEqual(["A regra “Até 3 dias por semana” foi ajustada."]);

    expect(recusar(semProfessor(comRegra(["prof_extra"])))).toBe(
      "A regra “Até 3 dias por semana” depende do que seria retirado. Ajuste ou exclua a regra antes.",
    );
  });

  it("explica a recusa com os nomes da escola, e não com o caminho do contrato", () => {
    const { projeto } = projetoComResultado(8);
    const turma = projeto.entidades.turmas.find((item) => item.idSalaBase)!;
    const sala = projeto.entidades.salas.find((item) => item.id === turma.idSalaBase)!;
    const evento = projeto.matrizCurricular[0]!;
    const professor = projeto.entidades.professores.find((item) => item.id === evento.idProfessores[0])!;
    const disciplina = projeto.entidades.disciplinas.find((item) => item.id === evento.idDisciplina)!;

    const motivos = [
      editar(projeto, (r) => (r.entidades.salas.find((item) => item.id === sala.id)!.capacidade = 1)),
      editar(projeto, (r) => {
        const alvo = r.entidades.professores.find((item) => item.id === professor.id)!;
        alvo.disciplinasHabilitadas = r.entidades.disciplinas
          .map((item) => item.id)
          .filter((id) => id !== disciplina.id);
      }),
      editar(projeto, (r) => {
        while (r.calendario.turnos.length <= 6) {
          r.calendario.turnos.push({ ...r.calendario.turnos[0]!, id: `turno_${r.calendario.turnos.length}` });
        }
      }),
    ].map(recusar);
    expect(motivos[0]).toContain(`${sala.nome} é a sala base de ${turma.nome}`);
    expect(motivos[1]).toContain(`${professor.nome} dá ${disciplina.nome} na matriz`);
    expect(motivos[2]).toBe("O projeto aceita até 6 turnos.");
    for (const motivo of motivos) expect(motivo).not.toMatch(/entidades\.|calendario\.|\.\d+\./);
  });

  it("descarta o diagnóstico de inviabilidade quando uma das regras em conflito é excluída", () => {
    const { projeto, resultado } = projetoComResultado(6);
    const conflitantes = resultado.diagnosticoInviabilidade!.regrasConflitantes.map((regra) => regra.idRegra);
    expect(conflitantes).toHaveLength(3);
    for (const id of conflitantes) {
      const gravada = aceitar(editar(projeto, (r) => excluirRegra(r, id)));
      expect(gravada.projeto.cenarios[0]!.resultado).toBeUndefined();
      expect(gravada.avisos).toEqual(["O diagnóstico de inviabilidade anterior foi descartado."]);
    }
  });

  it("recalcula a auditoria de todos os cenários quando uma regra é só ajustada", () => {
    const projeto = editar(projetoComResultado(8).projeto, (r) => {
      const [primeiro, segundo] = r.matrizCurricular;
      // Um evento sem aulas na grade: excluí-lo não solta nada, só encurta a regra.
      r.matrizCurricular.push({ ...structuredClone(primeiro!), id: "ev_sem_aulas" });
      r.restricoes.regrasPersonalizadas = [
        {
          id: "regra_sincronia",
          rotulo: "Juntos",
          tipo: "eventos_sincronizados",
          ativa: true,
          rigor: "preferencial",
          peso: 100,
          idsEventos: [primeiro!.id, segundo!.id, "ev_sem_aulas"],
        },
      ];
      const cenario = r.cenarios[0]!;
      cenario.resultado!.auditoria = cenario.resultado!.auditoria.filter((item) => item.origem !== "personalizada");
      sincronizarResultado(r, cenario.id);
      r.cenarios.push({ ...structuredClone(cenario), id: "copia", nome: "Cópia" });
    });
    const semEvento = editar(projeto, (r) => {
      r.matrizCurricular = r.matrizCurricular.filter((evento) => evento.id !== "ev_sem_aulas");
    });
    const recebido = structuredClone(semEvento);
    const { projeto: novo, avisos } = aceitar(semEvento);
    expect(avisos).toEqual(["A regra “Juntos” foi ajustada."]);
    expect(semEvento).toEqual(recebido);
    const item = (p: ProjetoGrade) => p.cenarios[0]!.resultado!.auditoria.find((a) => a.idRegra === "regra_sincronia");
    expect(item(novo)).not.toEqual(item(projeto));
    for (const cenario of novo.cenarios) {
      const esperado = auditarGrade(projetarRequisicaoOtimizacao(novo, cenario.id), cenario.resultado!);
      expect(cenario.resultado!.auditoria).toEqual(esperado.itens);
      expect(cenario.resultado!.metricas.custoTotal).toBe(esperado.custoTotal);
    }
  });

  it("deixa excluir qualquer regra personalizada depois de otimizar", () => {
    let testadas = 0;
    for (const numero of [2, 3, 5, 8]) {
      const { projeto } = projetoComResultado(numero);
      for (const regra of projeto.restricoes.regrasPersonalizadas) {
        const { projeto: novo } = aceitar(editar(projeto, (r) => excluirRegra(r, regra.id)));
        const citadas = novo.cenarios.flatMap((c) => c.resultado?.auditoria.map((item) => item.idRegra) ?? []);
        expect(citadas).not.toContain(regra.id);
        testadas++;
      }
    }
    expect(testadas).toBeGreaterThan(30);
  });

  it.each<[string, (base: Cenario) => void]>([
    ["descartada", (base) => void delete base.resultado],
    ["que ficou sem aulas", (base) => void (base.resultado!.alocacoes = [])],
  ])("o cenário que partia de uma grade %s passa a gerar do zero, e o aviso diz qual", (_como, esvaziar) => {
    const { projeto } = projetoComResultado(7, 1);
    const derivado = projeto.cenarios[1]!;
    const { projeto: novo, avisos } = aceitar(editar(projeto, ({ cenarios }) => esvaziar(cenarios[0]!)));
    const { opcoesOtimizador, perturbacao, resultado } = novo.cenarios[1]!;
    expect(opcoesOtimizador.modo).toBe("do_zero");
    expect(perturbacao).toEqual({ ativa: false, pesos: derivado.perturbacao.pesos });
    expect(resultado!.alocacoes).toEqual(derivado.resultado!.alocacoes);
    // Sem referência, a distância até ela sai da medida.
    expect(resultado!.diferencaPerturbacao).toBeUndefined();
    expect(resultado!.auditoria).toEqual(auditarGrade(projetarRequisicaoOtimizacao(novo, derivado.id), resultado!).itens);
    expect(resultado!.auditoria.length).toBe(derivado.resultado!.auditoria.length - 1);
    expect(avisos).toEqual([`“${derivado.nome}” vai gerar do zero ao otimizar, porque a grade de referência não existe mais.`]);
  });
});

describe("resposta de cada edição", () => {
  it("nenhuma tela grava o projeto sem olhar se a edição foi aceita", () => {
    const componentes = path.join(RAIZ_REPOSITORIO, "web", "src", "componentes");
    const gravam = fs
      .readdirSync(componentes, { recursive: true, encoding: "utf8" })
      .filter((nome) => /\.tsx?$/.test(nome))
      .filter((nome) => /\b(?:substituirProjeto|alterarProjeto)\(/.test(fs.readFileSync(path.join(componentes, nome), "utf8")))
      .map((nome) => nome.split(path.sep).join("/"));
    expect(gravam).toEqual(["edicao.ts"]);
  });

  it("o que mudou vai para o aviso, com um Desfazer que só vale para aquela edição", async () => {
    await useArmazenamentoProjeto.getState().criarProjeto(projetoComResultado(8).projeto);
    const projeto = () => useArmazenamentoProjeto.getState().projetoAtivo!;
    const aviso = () => useAviso.getState().aviso!;
    const renomear = (nome: string) => gravar((rascunho) => void (rascunho.projeto.nomeEscola = nome), "Projeto renomeado.");
    const total = aulasNaGrade(projeto());
    const idEvento = eventoLivre(projeto());

    const recusada = gravar((rascunho) => {
      rascunho.restricoes.regrasPersonalizadas = [];
      rascunho.matrizCurricular = [];
    }, "Feito.");
    expect(recusada).toBe(false);
    expect(aviso()).toEqual({ tipo: "erro", texto: "A matriz curricular precisa manter ao menos um evento." });

    const aceita = gravar((rascunho) => {
      rascunho.matrizCurricular = rascunho.matrizCurricular.filter(({ id }) => id !== idEvento);
    }, "Evento removido.");
    expect(aceita).toBe(true);
    expect(aulasNaGrade(projeto())).toBeLessThan(total);
    expect(aviso()).toMatchObject({ tipo: "atencao", texto: expect.stringMatching(/^Evento removido\. .+ da grade\.$/) });
    aviso().acao!.aoTocar();
    expect(aulasNaGrade(projeto())).toBe(total);
    expect(aviso()).toEqual({ tipo: "sucesso", texto: "Operação desfeita." });

    expect(renomear("Primeira")).toBe(true);
    expect(aviso()).toMatchObject({ tipo: "sucesso", texto: "Projeto renomeado." });
    const desfazerPrimeira = aviso().acao!.aoTocar;
    renomear("Segunda");
    desfazerPrimeira();
    expect(aviso()).toMatchObject({ tipo: "erro", texto: expect.stringContaining("Houve outra edição") });
    expect(projeto().projeto.nomeEscola).toBe("Segunda");
  });
});

describe("projeto que já estava gravado com inconsistência", () => {
  const { projeto } = projetoComResultado(8);
  const quebras: Record<string, (rascunho: ProjetoGrade) => void> = {
    "tempos sobrepostos": (r) => (r.calendario.turnos[0]!.tempos[0]!.intervaloAposMinutos = 45),
    "índice de tempo repetido": (r) => {
      const { tempos } = r.calendario.turnos[0]!;
      const ultimo = tempos.at(-1)!;
      tempos.push({ ...ultimo, indice: 0, inicioMinutos: ultimo.fimMinutos, fimMinutos: ultimo.fimMinutos + 50 });
    },
    "turnos demais": (r) => {
      while (r.calendario.turnos.length < 8) {
        r.calendario.turnos.push({ ...r.calendario.turnos[0]!, id: `turno_${r.calendario.turnos.length}` });
      }
    },
    "dia retirado com aulas": (r) => (r.calendario.diasLetivos = r.calendario.diasLetivos.filter((dia) => dia !== 3)),
    "evento retirado com aulas": (r) => void r.matrizCurricular.shift(),
    "sala base pequena": (r) => {
      const { idSalaBase } = r.entidades.turmas.find((turma) => turma.idSalaBase)!;
      r.entidades.salas.find((sala) => sala.id === idSalaBase)!.capacidade = 1;
    },
    "sala base ausente": (r) => {
      const turma = r.entidades.turmas.find((item) => item.idSalaBase)!;
      r.matrizCurricular.find((evento) => evento.idTurmas.includes(turma.id))!.requisitoSala = { modo: "sala_base" };
      delete turma.idSalaBase;
    },
    "habilitação ausente": (r) => {
      const evento = r.matrizCurricular[0]!;
      const professor = r.entidades.professores.find((item) => item.id === evento.idProfessores[0])!;
      professor.disciplinasHabilitadas = r.entidades.disciplinas
        .map((item) => item.id)
        .filter((id) => id !== evento.idDisciplina);
    },
    "regra sobre disciplina ausente": (r) => {
      const regra = r.restricoes.regrasPersonalizadas.find((item) => item.tipo === "intervalo_minimo_dias")!;
      if (regra.tipo === "intervalo_minimo_dias") regra.idDisciplina = "disciplina_excluida";
    },
    "edição antes da criação": (r) => {
      r.projeto.criadoEm = "2026-02-02T08:00:00-03:00";
      r.projeto.atualizadoEm = "2026-02-01T08:00:00-03:00";
    },
    "disponibilidade em horário ausente": (r) =>
      void r.entidades.professores[0]!.disponibilidade.push({
        dia: 1,
        idTurno: r.calendario.turnos[0]!.id,
        indiceTempo: 14,
        status: "indisponivel",
      }),
    "sala base excluída": (r) => (r.entidades.turmas[0]!.idSalaBase = "sala_excluida"),
    "matriz vazia": (r) => (r.matrizCurricular = []),
  };

  it.each(Object.entries(quebras))("volta a abrir: %s", (_nome, quebrar) => {
    const gravado = editar(projeto, quebrar);
    expect(projetoGradeSchema.safeParse(gravado).success).toBe(false);
    const recuperado = recuperarProjeto(gravado);
    expect(projetoGradeSchema.safeParse(recuperado?.projeto).success).toBe(true);
    expect(recuperado!.ajustes.length).toBeGreaterThan(0);
    expect(new Set(recuperado!.ajustes).size).toBe(recuperado!.ajustes.length);
  });

  it("junta várias quebras em uma recuperação só e não altera o registro lido", () => {
    const gravado = editar(projeto, (r) => {
      for (const nome of ["tempos sobrepostos", "dia retirado com aulas", "sala base pequena"]) quebras[nome]!(r);
    });
    const antes = structuredClone(gravado);
    const recuperado = recuperarProjeto(gravado);
    expect(projetoGradeSchema.safeParse(recuperado?.projeto).success).toBe(true);
    expect(recuperado!.ajustes.length).toBeGreaterThanOrEqual(3);
    expect(gravado).toEqual(antes);
  });

  it("devolve nulo quando não há conserto automático", () => {
    expect(recuperarProjeto(null as unknown as ProjetoGrade)).toBeNull();
    expect(recuperarProjeto({ versaoEsquema: 1 } as unknown as ProjetoGrade)).toBeNull();
    const depoisDaMeiaNoite = editar(projeto, (r) => {
      const { tempos } = r.calendario.turnos[0]!;
      tempos[0]!.fimMinutos = 1400;
    });
    expect(recuperarProjeto(depoisDaMeiaNoite)).toBeNull();
  });
});

describe("armazenamento local", () => {
  afterEach(() => vi.unstubAllEnvs());

  async function abrirArmazenamento(nome = `coerencia-${Math.random().toString(36).slice(2)}`) {
    const repositorio = criarRepositorioLocal(nome);
    const store = criarArmazenamentoProjeto(repositorio, 5);
    await store.getState().carregarInicial();
    return { repositorio, store, nome };
  }

  it("recusa a edição que quebraria o projeto sem mudar nada nem ocupar o histórico", async () => {
    const { store, repositorio } = await abrirArmazenamento();
    await store.getState().criarProjeto(projetoComResultado(8).projeto);
    const antes = store.getState().projetoAtivo;
    const resultado = store.getState().alterarProjeto((rascunho) => {
      rascunho.restricoes.regrasPersonalizadas = [];
      rascunho.matrizCurricular = [];
    });
    expect(resultado).toEqual({ ok: false, motivo: "A matriz curricular precisa manter ao menos um evento." });
    expect(store.getState().projetoAtivo).toBe(antes);
    expect(store.temporal.getState().pastStates).toHaveLength(0);
    expect(store.getState().edicoesSemBackup).toBe(0);
    repositorio.fechar();
  });

  it("conta o que saiu do lugar, e Desfazer traz as aulas de volta em um passo", async () => {
    const { store, repositorio, nome } = await abrirArmazenamento();
    await store.getState().criarProjeto(projetoComResultado(8).projeto);
    const total = aulasNaGrade(store.getState().projetoAtivo!);
    const resultado = store.getState().alterarProjeto((rascunho) => {
      const idEvento = eventoLivre(rascunho);
      rascunho.matrizCurricular = rascunho.matrizCurricular.filter((evento) => evento.id !== idEvento);
    });
    expect(resultado.ok && resultado.aviso).toMatch(/da grade\.$/);
    expect(aulasNaGrade(store.getState().projetoAtivo!)).toBeLessThan(total);

    await store.getState().salvarAgora();
    const recarga = criarArmazenamentoProjeto(criarRepositorioLocal(nome), 5);
    await recarga.getState().carregarInicial();
    expect(aulasNaGrade(recarga.getState().projetoAtivo!)).toBeLessThan(total);
    expect(recarga.getState().ajustesAoAbrir).toEqual([]);

    store.getState().desfazer();
    expect(aulasNaGrade(store.getState().projetoAtivo!)).toBe(total);
    repositorio.fechar();
  });

  it("guarda por que o navegador não salvou, e a edição seguinte tenta de novo", async () => {
    const { store, repositorio } = await abrirArmazenamento();
    const renomear = (nome: string) => store.getState().alterarProjeto((r) => void (r.projeto.nomeEscola = nome));
    await store.getState().criarProjeto(projetoComResultado(8).projeto);
    vi.spyOn(repositorio, "salvarProjeto")
      .mockRejectedValueOnce(new Error("The quota has been exceeded.\nQuotaExceededError"))
      .mockRejectedValueOnce(new Error("Conexão perdida\nInvalidStateError: Conexão perdida"));

    renomear("Não coube");
    await store.getState().salvarAgora();
    expect(store.getState()).toMatchObject({ salvamento: "ocioso", falhaAoSalvar: "falta espaço no aparelho" });
    renomear("Ainda não");
    expect(store.getState()).toMatchObject({ salvamento: "salvando", falhaAoSalvar: "falta espaço no aparelho" });
    await store.getState().salvarAgora();
    expect(store.getState()).toMatchObject({ salvamento: "ocioso", falhaAoSalvar: "Conexão perdida" });
    renomear("Coube");
    await store.getState().salvarAgora();
    expect(store.getState()).toMatchObject({ salvamento: "salvo", falhaAoSalvar: null });
    repositorio.fechar();
  });

  it("diz por que a cópia de um projeto não foi salva", async () => {
    const { store, repositorio } = await abrirArmazenamento();
    const id = await store.getState().criarProjeto(projetoComResultado(8).projeto);
    vi.spyOn(repositorio, "salvarProjeto").mockRejectedValueOnce(new DOMException("", "QuotaExceededError"));
    await expect(store.getState().duplicarProjeto(id)).rejects.toThrow(
      "O navegador não salvou a cópia (falta espaço no aparelho).",
    );
    expect(store.getState().projetos).toHaveLength(1);
    repositorio.fechar();
  });

  it("não deixa a troca de projeto perder o que o navegador não salvou", async () => {
    const { store, repositorio } = await abrirArmazenamento();
    const { criarProjeto, abrirProjeto, obterProjetoLocal, marcarBackupRealizado } = store.getState();
    const outro = await criarProjeto(projetoComResultado(8).projeto);
    const aberto = await criarProjeto(projetoComResultado(8).projeto);
    const salvar = vi.spyOn(repositorio, "salvarProjeto").mockRejectedValue(new Error("Sem espaço"));
    store.getState().alterarProjeto((rascunho) => void (rascunho.projeto.nomeEscola = "Só na memória"));

    await expect(abrirProjeto(outro)).rejects.toThrow("Salve antes o backup de Só na memória");
    await expect(criarProjeto(projetoComResultado(8).projeto)).rejects.toThrow("Salve antes o backup");
    expect(await abrirProjeto(aberto)).toBe(true);
    expect(store.getState().projetoAtivo!.projeto.nomeEscola).toBe("Só na memória");
    expect((await obterProjetoLocal(aberto))!.projeto.nomeEscola).toBe("Só na memória");

    await marcarBackupRealizado("copia.grade.json");
    expect(await abrirProjeto(outro)).toBe(true);
    expect(store.getState()).toMatchObject({ falhaAoSalvar: null, projetoAtivo: { projeto: { id: outro } } });
    salvar.mockRestore();
    repositorio.fechar();
  });

  it("salva o projeto aberto quando a exclusão de outro abre espaço", async () => {
    const { store, repositorio } = await abrirArmazenamento();
    const outro = await store.getState().criarProjeto(projetoComResultado(8).projeto);
    const aberto = await store.getState().criarProjeto(projetoComResultado(8).projeto);
    vi.spyOn(repositorio, "salvarProjeto").mockRejectedValueOnce(new Error("Sem espaço"));
    store.getState().alterarProjeto((rascunho) => void (rascunho.projeto.nomeEscola = "Coube depois"));
    await store.getState().salvarAgora();
    await store.getState().excluirProjeto(outro);
    expect(store.getState().falhaAoSalvar).toBeNull();
    expect((await repositorio.obterProjeto(aberto))!.projeto.projeto.nomeEscola).toBe("Coube depois");
    repositorio.fechar();
  });

  it("abre o projeto que estava ilegível, diz o que ajustou e só então regrava", async () => {
    const { store, repositorio, nome } = await abrirArmazenamento();
    const quebrado = editar(projetoComResultado(8).projeto, (rascunho) => {
      rascunho.calendario.turnos[0]!.tempos[0]!.intervaloAposMinutos = 45;
    });
    await repositorio.salvarProjeto(quebrado);
    await store.getState().carregarInicial();
    expect(store.getState().projetoAtivo?.projeto.id).toBe(quebrado.projeto.id);
    expect(store.getState().ajustesAoAbrir.join(" ")).toContain("se sobrepunham");

    store.getState().dispensarAjustes();
    expect(store.getState().ajustesAoAbrir).toEqual([]);
    await store.getState().salvarAgora();
    const recarga = criarArmazenamentoProjeto(criarRepositorioLocal(nome), 5);
    await recarga.getState().carregarInicial();
    expect(recarga.getState().projetoAtivo).not.toBeNull();
    expect(recarga.getState().ajustesAoAbrir).toEqual([]);
    repositorio.fechar();
  });

  it("não deixa a data da edição ficar antes da criação quando o relógio está atrasado", async () => {
    const { store, repositorio } = await abrirArmazenamento();
    const projeto = projetoComResultado(8).projeto;
    projeto.projeto.criadoEm = projeto.projeto.atualizadoEm = "2099-01-01T08:00:00-03:00";
    await store.getState().criarProjeto(projeto);
    store.getState().alterarProjeto((rascunho) => {
      rascunho.projeto.nomeEscola = "Escola do futuro";
    });
    const { criadoEm, atualizadoEm } = store.getState().projetoAtivo!.projeto;
    expect(Date.parse(atualizadoEm)).toBeGreaterThanOrEqual(Date.parse(criadoEm));
    repositorio.fechar();
  });

  it("carimba o instante certo em qualquer fuso", () => {
    const instante = new Date("2026-02-02T13:00:00Z");
    for (const [fuso, esperado] of [
      ["America/Fortaleza", "2026-02-02T10:00:00-03:00"],
      ["UTC", "2026-02-02T13:00:00+00:00"],
      ["Asia/Kolkata", "2026-02-02T18:30:00+05:30"],
    ] as const) {
      vi.stubEnv("TZ", fuso);
      expect(dataHoraIsoLocal(instante)).toBe(esperado);
    }
  });
});
