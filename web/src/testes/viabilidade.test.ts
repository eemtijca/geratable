// O mapa de destinos diante do auditor, que é quem decide se a grade vale.
import { describe, expect, it } from "vitest";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Alocacao } from "../contratos/resultado";
import { listarDestinos } from "../dominio/grade";
import { auditGradeSeguro, sincronizarResultado, type ResumoAuditoria } from "../dominio/gradeAuditoria";
import { chaveSlot, emSequencia } from "../dominio/gradeBlocos";
import { DIRETRIZES_GLOBAIS } from "../dominio/regras";
import { agruparPor } from "../dominio/utilidades";
import { avaliarDestinos, prepararContextoViabilidade } from "../dominio/viabilidade";
import { comATurmaVaga, projetoComResultado } from "./auxiliaresGrade";

/** O projeto com as aulas no lugar novo, seja ele possível ou não. */
function aplicar(projeto: ProjetoGrade, idCenario: string, mudadas: readonly Alocacao[]): ProjetoGrade {
  const novo = structuredClone(projeto);
  const resultado = novo.cenarios.find(({ id }) => id === idCenario)!.resultado!;
  resultado.alocacoes = resultado.alocacoes.map((aula) => mudadas.find(({ id }) => id === aula.id) ?? aula);
  sincronizarResultado(novo, idCenario);
  return novo;
}

/** Se a auditoria aponta algo que não apontava: um erro a mais ou uma regra obrigatória mais violada. */
function piorou(antes: ResumoAuditoria, depois: ResumoAuditoria): boolean {
  const violacoes = new Map(antes.itens.map(({ idRegra, violacoes: quantas }) => [idRegra, quantas]));
  return (
    depois.erros.some((erro) => !/obrigatóri[ao]/.test(erro) && !antes.erros.includes(erro)) ||
    depois.itens.some(({ idRegra, rigor, violacoes: quantas }) => rigor === "obrigatoria" && quantas > violacoes.get(idRegra)!)
  );
}

/** O auditor aceita duas aulas da mesma turma no mesmo horário, em salas e com professores diferentes. O mapa, não. */
function repeteTurma({ matrizCurricular, cenarios }: ProjetoGrade, idCenario: string): boolean {
  const { alocacoes } = cenarios.find(({ id }) => id === idCenario)!.resultado!;
  const ocupados = alocacoes.flatMap((aula) =>
    matrizCurricular.find(({ id }) => id === aula.idEvento)!.idTurmas.map((idTurma) => `${idTurma}|${chaveSlot(aula)}`),
  );
  return new Set(ocupados).size < ocupados.length;
}

/** Com teto de janelas por dia, é ele que impede, e não o rigor da diretriz. */
function diretrizesObrigatorias({ restricoes }: ProjetoGrade): void {
  for (const { chave } of DIRETRIZES_GLOBAIS) Object.assign(restricoes.globais[chave], { ativa: true, rigor: "obrigatoria" });
  delete restricoes.globais.janelasProfessores.limiteJanelasPorDia;
}

/** A grade pronta passa a ter problemas: ninguém dá aula no último dia. */
function semOUltimoDia({ calendario, entidades }: ProjetoGrade): void {
  const dia = Math.max(...calendario.diasLetivos);
  const horarios = calendario.turnos.flatMap(({ id, tempos }) =>
    tempos.map(({ indice }) => ({ dia, idTurno: id, indiceTempo: indice, status: "indisponivel" as const })),
  );
  for (const professor of entidades.professores) {
    professor.disponibilidade = [...professor.disponibilidade.filter((horario) => horario.dia !== dia), ...horarios];
  }
}

/** A grade pronta passa a ter problemas: metade das turmas muda de turno e leva as aulas para fora do dela. */
function mudarTurmasDeTurno({ calendario, entidades }: ProjetoGrade): void {
  entidades.turmas.forEach((turma, i) => {
    if (i % 2 === 0) turma.idTurno = calendario.turnos.find(({ id }) => id !== turma.idTurno)!.id;
  });
}

/** Quem hoje tem aulas seguidas passa a preferi-las; quem não tem passa a proibi-las. */
function trocarGeminacao({ matrizCurricular, cenarios }: ProjetoGrade): void {
  for (const evento of matrizCurricular) {
    const aulas = cenarios[0]!.resultado!.alocacoes.filter(({ idEvento }) => idEvento === evento.id);
    evento.modoGeminacao = emSequencia(aulas).length < aulas.length ? "preferencial" : "proibido";
  }
}

describe("mapa de destinos", () => {
  it.each<[string, number, number, (projeto: ProjetoGrade) => void]>([
    ["blocos rígidos e grupos de salas", 1, 0, () => undefined],
    ["eventos sincronizados e turno integral", 3, 0, () => undefined],
    ["turnos de durações diferentes e duas unidades", 4, 0, () => undefined],
    ["a grade de referência e as travas", 7, 1, () => undefined],
    ["os oito tipos de regra, obrigatórios e preferenciais", 8, 0, () => undefined],
    ["as seis diretrizes obrigatórias", 4, 0, diretrizesObrigatorias],
    [
      "o teto de janelas por dia",
      8,
      0,
      ({ restricoes }) => Object.assign(restricoes.globais.janelasProfessores, { ativa: true, limiteJanelasPorDia: 1 }),
    ],
    ["aulas que é melhor juntar ou que não podem ficar juntas", 2, 0, trocarGeminacao],
    ["professores que deixaram de vir num dia da grade pronta", 2, 0, semOUltimoDia],
    ["turmas que mudaram de turno com a grade pronta", 5, 0, mudarTurmasDeTurno],
  ])("concorda com a auditoria: %s", (_o_que, numero, indice, preparar) => {
    const { projeto } = projetoComResultado(numero, indice);
    const { id: idCenario, resultado } = projeto.cenarios[indice]!;
    preparar(projeto);
    sincronizarResultado(projeto, idCenario);
    const antes = auditGradeSeguro(projeto, idCenario);
    const { alocacoes } = resultado!;
    const destinos = alocacoes
      .filter((_, i) => i % Math.ceil(alocacoes.length / 150) === 0)
      .flatMap(({ id }) => listarDestinos(projeto, idCenario, id))
      .filter(({ aulas }) => aulas.length > 0);
    const possiveis = destinos.filter(({ estado }) => estado !== "bloqueado");
    const bloqueados = destinos.filter(({ estado }) => estado === "bloqueado");
    const sortear = (lista: typeof destinos) => lista.filter((_, i) => i % Math.ceil(lista.length / 30) === 0);
    const divergencias: string[] = [];
    for (const { estado, motivo, deltaPontuacao, aulas, chave } of [...sortear(possiveis), ...sortear(bloqueados)]) {
      const novo = aplicar(projeto, idCenario, aulas);
      const depois = auditGradeSeguro(novo, idCenario);
      const impedido = piorou(antes, depois) || repeteTurma(novo, idCenario);
      const custo = depois.custoTotal - antes.custoTotal;
      const confere = estado === "bloqueado" ? impedido : !impedido && Math.abs(custo - deltaPontuacao) < 1e-6;
      if (!confere) divergencias.push(`${aulas[0]!.idEvento} em ${chave}: ${motivo ?? deltaPontuacao}; auditoria: ${custo}`);
    }
    expect(divergencias).toEqual([]);
    expect(possiveis.length).toBeGreaterThan(10);
    for (const { motivo } of bloqueados) expect(motivo).toMatch(/^\p{Lu}.{5,}[^.]$/u);
  });

  it("procura outra sala do grupo quando a da aula está ocupada, mas respeita a que a pessoa escolheu", () => {
    const { projeto } = projetoComResultado(1);
    const [cenario] = projeto.cenarios;
    const { alocacoes } = cenario!.resultado!;
    cenario!.travas = [];
    const evento = projeto.matrizCurricular.find(({ requisitoSala }) => requisitoSala.modo === "sala_base")!;
    const [base, outra] = projeto.entidades.salas;
    projeto.entidades.gruposRecursos.push({ id: "grupo_teste", nome: "Grupo", idsSalas: [base!.id, outra!.id] });
    evento.requisitoSala = { modo: "grupo_recursos", idGrupoRecursos: "grupo_teste" };
    const aula = alocacoes.find(({ idEvento }) => idEvento === evento.id)!;
    aula.idSala = base!.id;
    const usadas = (idSala?: string) =>
      new Set(
        listarDestinos(projeto, cenario!.id, aula.id, idSala)
          .filter(({ estado }) => estado === "livre" || estado === "aviso")
          .map((destino) => destino.aulas[0]!.idSala),
      );
    expect([...usadas()].every((id) => id === base!.id || id === outra!.id)).toBe(true);
    expect([...usadas(outra!.id)]).toEqual([outra!.id]);
  });

  it("deixa cada aula do bloco na sala que ela tem, e só as põe todas em uma quando a de alguma está ocupada", () => {
    const { projeto } = projetoComResultado(3);
    const vezes = { nasSuas: 0, emUmaSo: 0, naExibida: 0 };
    for (const { bloco, resultado } of comATurmaVaga(projeto, ({ idSala }, outra) => idSala !== outra.idSala)) {
      const ocupada = (aula: Alocacao) =>
        resultado.alocacoes.some(
          (outra) => !bloco.includes(outra) && outra.idSala === aula.idSala && chaveSlot(outra) === chaveSlot(aula),
        );
      for (const idSala of [undefined, bloco.at(-1)!.idSala]) {
        for (const { estado, aulas } of listarDestinos(projeto, projeto.cenarios[0]!.id, bloco[0].id, idSala)) {
          if (estado === "bloqueado") continue;
          const nasSuas = aulas.map((aula, i) => ({ ...aula, idSala: bloco[i]!.idSala }));
          if (!nasSuas.some(ocupada)) {
            expect(aulas).toEqual(nasSuas);
            vezes.nasSuas++;
          } else {
            const salas = new Set(aulas.map((aula) => aula.idSala));
            expect(salas.size).toBe(1);
            // Na visão de uma sala, é nela que o bloco fica.
            if (idSala) expect(salas).toContain(idSala);
            vezes[idSala ? "naExibida" : "emUmaSo"]++;
          }
        }
      }
    }
    expect(Math.min(...Object.values(vezes))).toBeGreaterThan(0);
  });

  it("cobra o mesmo em qualquer sala, e por isso a primeira que serve já é a melhor", () => {
    let comCusto = 0;
    for (const numero of [1, 3, 8]) {
      const { projeto } = projetoComResultado(numero);
      const { gruposRecursos } = projeto.entidades;
      for (const { bloco, evento } of comATurmaVaga(projeto)) {
        const grupo = gruposRecursos.find(({ id }) => id === evento.requisitoSala.idGrupoRecursos);
        if (!grupo) continue;
        const contexto = prepararContextoViabilidade(projeto, projeto.cenarios[0]!);
        const possiveis = grupo.idsSalas
          .flatMap((idSala) => avaliarDestinos(contexto, bloco, idSala))
          .filter(({ estado }) => estado === "livre" || estado === "aviso");
        for (const mesmoHorario of agruparPor(possiveis, ({ chave }) => chave).values()) {
          const custos = new Set(mesmoHorario.map(({ deltaPontuacao }) => deltaPontuacao));
          expect(custos.size).toBe(1);
          if (mesmoHorario.length > 1 && !custos.has(0)) comCusto++;
        }
      }
    }
    expect(comCusto).toBeGreaterThan(0);
  });

  it("avalia todos os horários de uma aula em menos de 10 ms, em média, na maior escola", () => {
    const { projeto } = projetoComResultado(5);
    const [cenario] = projeto.cenarios;
    const { alocacoes } = cenario!.resultado!;
    const antes = structuredClone(alocacoes);
    const contexto = prepararContextoViabilidade(projeto, cenario!);
    const amostra = alocacoes.filter((_, i) => i % 37 === 0).slice(0, 8);
    const medir = () => amostra.forEach((aula) => expect(avaliarDestinos(contexto, [aula]).length).toBeGreaterThan(20));
    medir();
    const inicio = performance.now();
    const rodadas = 5;
    for (let rodada = 0; rodada < rodadas; rodada++) medir();
    expect((performance.now() - inicio) / (rodadas * amostra.length)).toBeLessThan(10);
    expect(alocacoes).toEqual(antes);
  });
});
