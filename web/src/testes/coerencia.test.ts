// O que é gravado precisa poder ser lido de volta: conferência das edições e recuperação do que já se perdeu.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projetarRequisicaoOtimizacao, projetoGradeSchema, type ProjetoGrade } from "../contratos/indice";
import { auditarGrade } from "../dominio/auditor";
import { alterarTempo } from "../dominio/calendario";
import { conferirProjeto, recuperarProjeto } from "../dominio/coerencia";
import { sincronizarResultado } from "../dominio/grade";
import { excluirRegraPersonalizada } from "../dominio/regras";
import { dataHoraIsoLocal } from "../dominio/utilidades";
import { criarArmazenamentoProjeto, descreverEdicao } from "../estado/armazenamento";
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
        for (const professor of rascunho.entidades.professores) {
          professor.disponibilidade = professor.disponibilidade.filter((item) => item.dia !== 3);
        }
      }),
    );
    expect(naQuarta.length).toBeGreaterThan(1);
    expect(aulasNaGrade(novo)).toBe(aulasNaGrade(projeto) - naQuarta.length);
    expect(novo.cenarios[0]!.travas.map((trava) => trava.id)).toEqual(["trava_1"]);
    expect(avisos[0]).toBe(`${naQuarta.length} aulas voltaram para a bancada.`);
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
    expect(motivos[2]).toBe("O calendário aceita até 6 turnos.");
    for (const motivo of motivos) expect(motivo).not.toMatch(/entidades\.|calendario\.|\.\d+\./);
  });

  it("descarta o diagnóstico de inviabilidade quando uma das regras em conflito é excluída", () => {
    const { projeto, resultado } = projetoComResultado(6);
    const conflitantes = resultado.diagnosticoInviabilidade!.regrasConflitantes.map((regra) => regra.idRegra);
    expect(conflitantes).toHaveLength(3);
    for (const id of conflitantes) {
      const excluida = excluirRegraPersonalizada(projeto, id);
      if (!excluida.ok) throw new Error(`${id}: ${excluida.motivos.join("; ")}`);
      const gravada = aceitar(excluida.projeto);
      expect(gravada.projeto.cenarios[0]!.resultado).toBeUndefined();
      expect(gravada.avisos).toEqual(["O diagnóstico de inviabilidade anterior foi descartado."]);

      const direta = aceitar(
        editar(projeto, (r) => {
          r.restricoes.regrasPersonalizadas = r.restricoes.regrasPersonalizadas.filter((regra) => regra.id !== id);
        }),
      );
      expect(direta.projeto.cenarios[0]!.resultado).toBeUndefined();
      expect(direta.avisos).toEqual(["O diagnóstico de inviabilidade anterior foi descartado."]);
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
      sincronizarResultado(r, cenario);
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
        const excluida = excluirRegraPersonalizada(projeto, regra.id);
        if (!excluida.ok) throw new Error(`${regra.id}: ${excluida.motivos.join("; ")}`);
        const { projeto: novo } = aceitar(excluida.projeto);
        const citadas = novo.cenarios.flatMap((c) => c.resultado?.auditoria.map((item) => item.idRegra) ?? []);
        expect(citadas).not.toContain(regra.id);
        testadas++;
      }
    }
    expect(testadas).toBeGreaterThan(30);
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
    expect(gravam.sort()).toEqual(["edicao.ts", "importacao/assistente-importacao.tsx"]);
  });
});

describe("linha do tempo de um turno", () => {
  const tempos = [
    { indice: 0, rotulo: "1º tempo", inicioMinutos: 420, fimMinutos: 470, intervaloAposMinutos: 0 },
    { indice: 1, rotulo: "2º tempo", inicioMinutos: 470, fimMinutos: 520, intervaloAposMinutos: 15 },
    { indice: 2, rotulo: "3º tempo", inicioMinutos: 535, fimMinutos: 585, intervaloAposMinutos: 0 },
  ];
  const horarios = (resultado: ReturnType<typeof alterarTempo>) =>
    resultado.ok ? resultado.tempos.map((tempo) => [tempo.inicioMinutos, tempo.fimMinutos]) : resultado.motivo;

  it("adia os tempos seguintes quando um fim ou um intervalo cresce, sem mudar a duração deles", () => {
    expect(horarios(alterarTempo(tempos, { ...tempos[0]!, fimMinutos: 480 }))).toEqual([
      [420, 480],
      [480, 530],
      [545, 595],
    ]);
    const intervalo = alterarTempo(tempos, { ...tempos[1]!, intervaloAposMinutos: 30 });
    expect(horarios(intervalo)).toEqual([
      [420, 470],
      [470, 520],
      [550, 600],
    ]);
    expect(intervalo).toMatchObject({ aviso: "1 tempo seguinte foi adiado para não sobrepor." });
  });

  it("não mexe nos seguintes quando sobra espaço", () => {
    expect(alterarTempo(tempos, { ...tempos[1]!, intervaloAposMinutos: 5 })).toMatchObject({ aviso: null });
    expect(horarios(alterarTempo(tempos, { ...tempos[2]!, inicioMinutos: 540 }))).toEqual([
      [420, 470],
      [470, 520],
      [540, 585],
    ]);
  });

  it("recusa com o motivo o que não tem como ser resolvido adiando", () => {
    expect(horarios(alterarTempo(tempos, { ...tempos[2]!, inicioMinutos: 500 }))).toBe(
      "3º tempo não pode começar às 08:20: 2º tempo termina às 08:40 e tem 15 min de intervalo.",
    );
    expect(horarios(alterarTempo(tempos, { ...tempos[0]!, fimMinutos: 400 }))).toMatch(/o fim vem depois do início/);
    expect(horarios(alterarTempo(tempos, { ...tempos[0]!, fimMinutos: 1400 }))).toMatch(/passaria de 24:00/);
    expect(horarios(alterarTempo(tempos, { ...tempos[0]!, intervaloAposMinutos: 241 }))).toMatch(/0 a 240/);
    expect(tempos[2]!.inicioMinutos).toBe(535);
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
    expect(descreverEdicao(resultado, "Feito.")).toEqual({
      tipo: "erro",
      texto: "A matriz curricular precisa manter ao menos um evento.",
    });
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
    expect(resultado.ok && resultado.aviso).toMatch(/da grade\. Use Desfazer para voltar atrás\.$/);
    expect(descreverEdicao(resultado, "Evento removido.").tipo).toBe("atencao");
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
    store.getState().renomearProjeto("Escola do futuro");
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
