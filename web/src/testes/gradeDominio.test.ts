// Testes das operações puras da grade: travas, regras, IIS, cenários e diff.
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/indice";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { RegraPersonalizada } from "../contratos/restricoes";
import type { Alocacao } from "../contratos/resultado";
import {
  forcarAlocacaoBloco,
  listarDestinos,
  listarDestinosDoPendente,
  moverBloco,
  recolocarBlocoDaBancada,
  retirarBlocoParaBancada,
  travarAulas,
  type ResultadoOperacaoGrade,
} from "../dominio/grade";
import { guardarNaLista } from "../dominio/cadastros";
import { conferirProjeto } from "../dominio/coerencia";
import { descreverPosicao } from "../dominio/gradeAnalise";
import { auditGradeSeguro, sincronizarResultado } from "../dominio/gradeAuditoria";
import { chaveSlot, listarBlocosPendentes, obterBlocosEvento } from "../dominio/gradeBlocos";
import {
  NIVEIS_REGRA,
  TIPOS_REGRA,
  criarRegraPadrao,
  descreverCondicaoRegra,
  excluirRegra,
  faltaNaRegra,
  nivelDaRegra,
  regraCombinaBusca,
  rotuloSugeridoRegra,
  type TipoRegraPersonalizada,
} from "../dominio/regras";
import { lerConflito, relaxarRegra, soltarTravas } from "../dominio/iis";
import {
  compararCenarios,
  definirReferencia,
  guardarCenario,
  guardarEdicao,
  novoCenario,
} from "../dominio/cenarios";
import type { Cenario } from "../contratos/cenarios";
import { criarArmazenamentoProjeto } from "../estado/armazenamento";
import { criarRepositorioLocal } from "../servicos/banco-local";
import { comATurmaVaga, projetoComResultado, projetoComResultadoSemValidar } from "./auxiliaresGrade";
import type { SlotGrade } from "../dominio/tipos";
import { descreverHorario } from "../dominio/utilidades";

function bancoUnico(sufixo: string): string {
  return `geratable-grade-${sufixo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Projeto do cenário com a grade do motor. Sem travas, qualquer aula pode sair do lugar. */
function abrir(numero: number, { travas = false } = {}) {
  const { projeto } = projetoComResultado(numero);
  const cenario = projeto.cenarios[0]!;
  if (!travas) cenario.travas = [];
  return { projeto, cenario, alocacoes: cenario.resultado!.alocacoes };
}

/** O projeto depois da mudança, que tem de ter sido aceita e continuar no contrato. */
function aceita(resultado: ResultadoOperacaoGrade) {
  if (!resultado.ok) throw new Error(resultado.motivo);
  expect(projetoGradeSchema.safeParse(resultado.projeto).error?.issues ?? []).toEqual([]);
  return { ...resultado, aulas: resultado.projeto.cenarios[0]!.resultado!.alocacoes };
}

const lugar = ({ dia, idTurno, indiceTempo }: SlotGrade) => ({ dia, idTurno, indiceTempo });

const pendentes = (projeto: ProjetoGrade) =>
  listarBlocosPendentes(projeto, projeto.cenarios[0]!.resultado!.alocacoes);
/** Todos os blocos das aulas que estão na grade. */
const blocosDe = ({ calendario }: Pick<ProjetoGrade, "calendario">, eventos: readonly EventoMatriz[], alocacoes: readonly Alocacao[]) =>
  eventos.flatMap((evento) => obterBlocosEvento(calendario.turnos, evento, alocacoes));

/** A primeira destas aulas que pode sair de onde está, e para onde. */
function acharDestino(projeto: ProjetoGrade, idCenario: string, aulas: readonly Alocacao[], estados = /livre|aviso|troca/) {
  for (const aula of aulas) {
    const destino = listarDestinos(projeto, idCenario, aula.id).find(({ estado }) => estados.test(estado));
    if (destino) return { aula, destino };
  }
  throw new Error("Nenhuma destas aulas pode sair do lugar");
}

describe("mudanças na grade", () => {
  it("move o bloco inteiro, na ordem, e diz para onde", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    // Um dia vazio dá lugar às aulas duplas: as dele saem da grade.
    cenario.resultado!.alocacoes = alocacoes.filter(({ dia }) => dia !== 5);
    const duplas = blocosDe(projeto, projeto.matrizCurricular, cenario.resultado!.alocacoes).filter(
      ({ length }) => length === 2,
    );
    const { aula, destino } = acharDestino(projeto, cenario.id, duplas.map(([primeira]) => primeira), /livre|aviso/);
    const bloco = duplas.find(([primeira]) => primeira === aula)!;
    const { descricao, aulas } = aceita(moverBloco(projeto, cenario.id, bloco[1]!.id, destino));
    expect(descricao).toBe(`Aula movida: ${descreverHorario(projeto.calendario.turnos, destino)}.`);
    expect(bloco.map(({ id }) => lugar(aulas.find((aula) => aula.id === id)!))).toEqual([
      lugar(destino),
      { ...lugar(destino), indiceTempo: destino.indiceTempo + 1 },
    ]);
  });

  it("move o bloco em duas salas sem trocar a de nenhuma aula, e diz a sala quando precisa trocar", () => {
    const { projeto } = projetoComResultado(3);
    const [{ id: idCenario }] = projeto.cenarios as [Cenario];
    const { turnos } = projeto.calendario;
    const salasDe = (aulas: readonly Alocacao[]) => aulas.map(({ idSala }) => idSala);
    const descricoes = { mantidas: 0, trocadas: 0 };
    for (const { bloco } of comATurmaVaga(projeto, ({ idSala }, outra) => idSala !== outra.idSala)) {
      const levadas = (aulas: readonly Alocacao[]) => bloco.map(({ id }) => aulas.find((aula) => aula.id === id)!);
      for (const destino of listarDestinos(projeto, idCenario, bloco[0].id)) {
        if (!/livre|aviso/.test(destino.estado)) continue;
        const { descricao, aulas } = aceita(moverBloco(projeto, idCenario, bloco[0].id, destino));
        const [idSala, ...outras] = salasDe(levadas(aulas));
        const mantidas = String(salasDe(bloco)) === String([idSala, ...outras]);
        const sala = mantidas ? "" : `, ${projeto.entidades.salas.find(({ id }) => id === idSala)!.nome}`;
        expect(descricao).toBe(`Aula movida: ${descreverHorario(turnos, destino)}${sala}.`);
        descricoes[mantidas ? "mantidas" : "trocadas"]++;

        const forcadas = aceita(forcarAlocacaoBloco(projeto, idCenario, bloco[0].id, lugar(destino))).aulas;
        expect(salasDe(levadas(forcadas))).toEqual(salasDe(bloco));
      }
    }
    expect(Math.min(...Object.values(descricoes))).toBeGreaterThan(0);
  });

  it("reconhece a aula dupla mesmo depois de uma avulsa, e a separa no intervalo se a matriz não deixa atravessá-lo", () => {
    const { projeto } = abrir(1);
    const [turno] = projeto.calendario.turnos;
    const intervalo = turno!.tempos.findIndex(({ intervaloAposMinutos }) => intervaloAposMinutos > 0);
    const blocos = (indiceTempo: number, permiteDividirNoIntervalo: boolean) => {
      const evento = { ...projeto.matrizCurricular[0]!, padraoBlocos: [2, 1, 1], permiteDividirNoIntervalo };
      const aulas = [
        [1, 0],
        [2, 1],
        [4, indiceTempo],
        [4, indiceTempo + 1],
      ].map(([dia, tempo], i) => ({
        id: `aula_${i}`,
        idEvento: evento.id,
        dia: dia!,
        idTurno: turno!.id,
        indiceTempo: tempo!,
      }));
      return blocosDe(projeto, [evento], aulas).map((bloco) => bloco.map(({ id }) => id));
    };
    const comDupla = [["aula_0"], ["aula_1"], ["aula_2", "aula_3"]];
    expect(blocos(intervalo + 1, false)).toEqual(comDupla);
    expect(blocos(intervalo, true)).toEqual(comDupla);
    expect(blocos(intervalo, false)).toEqual([["aula_0"], ["aula_1"], ["aula_2"], ["aula_3"]]);
  });

  it("faz toda troca que oferece, e cada aula fica com o horário da outra", () => {
    let trocas = 0;
    for (const numero of [1, 2, 4, 8]) {
      const { projeto, cenario, alocacoes } = abrir(numero, { travas: true });
      for (let i = 0; i < alocacoes.length; i += Math.ceil(alocacoes.length / 25)) {
        const aula = alocacoes[i]!;
        const troca = listarDestinos(projeto, cenario.id, aula.id).find(({ estado }) => estado === "troca");
        if (!troca) continue;
        trocas++;
        const outra = alocacoes.find(({ id }) => id === troca.idAlocacaoTroca)!;
        const { descricao, aulas } = aceita(moverBloco(projeto, cenario.id, aula.id, troca));
        expect(descricao).toBe("Aulas trocadas de horário.");
        expect(lugar(aulas.find(({ id }) => id === aula.id)!)).toEqual(lugar(outra));
        expect(lugar(aulas.find(({ id }) => id === outra.id)!)).toEqual(lugar(aula));
      }
    }
    expect(trocas).toBeGreaterThan(10);
  });

  it("à força, leva a aula, conta as que não podem ficar junto com ela e as põe na bancada", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const turmasDe = ({ idEvento }: { idEvento: string }) =>
      projeto.matrizCurricular.find(({ id }) => id === idEvento)!.idTurmas;
    const [aula] = alocacoes;
    const ocupante = alocacoes.find(
      (outra) => outra.idEvento !== aula!.idEvento && turmasDe(outra).some((id) => turmasDe(aula!).includes(id)),
    )!;
    const { descricao, aulas, projeto: novo } = aceita(forcarAlocacaoBloco(projeto, cenario.id, aula!.id, lugar(ocupante)));
    expect(lugar(aulas.find(({ id }) => id === aula!.id)!)).toEqual(lugar(ocupante));
    expect(aulas.some(({ id }) => id === ocupante.id)).toBe(false);
    const quantas = alocacoes.length - aulas.length;
    expect(descricao).toMatch(new RegExp(`^Aula movida à força\\. ${quantas} aulas? em conflito (foi|foram) para a bancada\\.$`));
    expect(pendentes(novo).map(({ idEvento }) => idEvento)).toContain(ocupante.idEvento);

    // Nem à força a aula passa do fim do turno ou sai do lugar em que está travada.
    const dupla = blocosDe(projeto, projeto.matrizCurricular, alocacoes).find(({ length }) => length === 2)!;
    const ultimo = projeto.calendario.turnos.find(({ id }) => id === dupla[0].idTurno)!.tempos.length - 1;
    expect(forcarAlocacaoBloco(projeto, cenario.id, dupla[0].id, { ...lugar(dupla[0]), indiceTempo: ultimo })).toEqual({
      ok: false,
      motivo: "O bloco passa do fim do turno.",
    });
    const travado = aceita(travarAulas(projeto, cenario.id, [aula!.id], true)).projeto;
    expect(forcarAlocacaoBloco(travado, cenario.id, aula!.id, lugar(ocupante)).ok).toBe(false);
    expect(retirarBlocoParaBancada(travado, cenario.id, aula!.id).ok).toBe(false);
  });

  it("à força, tira a dupla inteira, e não tira a que está travada", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const { calendario, matrizCurricular } = projeto;
    const [turma] = projeto.entidades.turmas;
    const daTurma = blocosDe({ calendario }, matrizCurricular.filter(({ idTurmas }) => idTurmas.includes(turma!.id)), alocacoes);
    const dupla = daTurma.find(({ length }) => length === 2)!;
    const [avulsa] = daTurma.find(([{ idEvento }, ...outras]) => outras.length === 0 && idEvento !== dupla[0].idEvento)!;
    const { aulas, projeto: novo } = aceita(forcarAlocacaoBloco(projeto, cenario.id, avulsa.id, lugar(dupla[0])));
    expect(aulas.filter(({ id }) => dupla.some((aula) => aula.id === id))).toEqual([]);
    expect(pendentes(novo)).toContainEqual(expect.objectContaining({ idEvento: dupla[0].idEvento, tamanho: 2 }));

    const travado = aceita(travarAulas(projeto, cenario.id, [dupla[1]!.id], true)).projeto;
    expect(forcarAlocacaoBloco(travado, cenario.id, avulsa.id, lugar(dupla[0]))).toEqual({
      ok: false,
      motivo: "Uma aula em conflito está travada. Destrave antes.",
    });
  });

  it("oferece às aulas da bancada só o que a auditoria aceita, com outras ainda fora da grade", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const idTurma = projeto.entidades.turmas[0]!.id;
    const eventos = projeto.matrizCurricular.filter((e) => e.idTurmas.includes(idTurma)).map((e) => e.id);
    cenario.resultado!.alocacoes = alocacoes.filter((a) => !eventos.includes(a.idEvento));
    sincronizarResultado(projeto, cenario.id);
    // O que falta por ainda haver aula na bancada não conta como problema do horário escolhido.
    const incompleto = /alocações para aulasSemanais|abaixo de cargaSemanalMinima|não formam os blocos rígidos/;
    const antes = new Set(auditGradeSeguro(projeto, cenario.id).erros);
    const problemas: string[] = [];
    const encaixados = new Set<string>();
    for (const pendente of pendentes(projeto)) {
      for (const destino of listarDestinosDoPendente(projeto, cenario.id, pendente)) {
        const res = recolocarBlocoDaBancada(projeto, cenario.id, pendente, destino);
        expect(res.ok).toBe(destino.estado !== "bloqueado");
        if (!res.ok) continue;
        encaixados.add(pendente.idEvento);
        const novos = auditGradeSeguro(res.projeto, cenario.id).erros.filter((e) => !incompleto.test(e) && !antes.has(e));
        problemas.push(...novos.map((erro) => `${pendente.id} ${destino.chave}: ${erro}`));
      }
    }
    expect(problemas).toEqual([]);
    expect([...encaixados].sort()).toEqual([...eventos].sort());
  });

  it("oferece à metade de uma dupla que não se separa só o lugar ao lado da outra metade", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const rigidos = projeto.matrizCurricular.filter(({ modoGeminacao }) => modoGeminacao === "rigido");
    const duplas = blocosDe(projeto, rigidos, alocacoes);
    expect(duplas.length).toBeGreaterThan(20);
    for (const [fica, sai] of duplas) {
      cenario.resultado!.alocacoes = alocacoes.filter((aula) => aula !== sai);
      const [pendente] = pendentes(projeto);
      expect(pendente).toMatchObject({ idEvento: fica.idEvento, tamanho: 1 });
      const possiveis = listarDestinosDoPendente(projeto, cenario.id, pendente!).filter(({ estado }) => estado !== "bloqueado");
      expect(possiveis.map(({ chave }) => chave)).toContain(chaveSlot(sai!));
      for (const { dia, idTurno, indiceTempo } of possiveis) {
        expect([dia, idTurno, Math.abs(indiceTempo - fica.indiceTempo)]).toEqual([fica.dia, fica.idTurno, 1]);
      }
    }
  });

  it("diz que a aula saiu da grade, e não que foi para a bancada, quando a matriz já não a pede", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const evento = projeto.matrizCurricular.find(({ padraoBlocos }) => String(padraoBlocos) === "1,1")!;
    Object.assign(evento, { aulasSemanais: 1, padraoBlocos: [1], maximoAulasPorDia: 1 });
    const sobrando = alocacoes.filter(({ idEvento }) => idEvento === evento.id);
    const { descricao, projeto: novo } = aceita(retirarBlocoParaBancada(projeto, cenario.id, sobrando[0]!.id));
    expect([descricao, pendentes(novo)]).toEqual(["1 aula saiu da grade.", []]);
    const ultima = aceita(retirarBlocoParaBancada(novo, cenario.id, sobrando[1]!.id));
    expect([ultima.descricao, pendentes(ultima.projeto).length]).toEqual(["1 aula foi para a bancada.", 1]);
  });

  it.each([1, 2, 3, 4, 5, 8])("devolve ao horário de origem uma aula retirada no Cenário 0%i", (numero) => {
    const { projeto, cenario, alocacoes } = abrir(numero);
    const eventos = projeto.matrizCurricular;
    for (let i = 0; i < eventos.length; i += Math.ceil(eventos.length / 12)) {
      const [bloco] = blocosDe(projeto, [eventos[i]!], alocacoes);
      const retirado = aceita(retirarBlocoParaBancada(projeto, cenario.id, bloco![0].id));
      expect(retirado.descricao).toMatch(/^\d (aula foi|aulas foram) para a bancada\.$/);
      const [pendente] = pendentes(retirado.projeto);
      expect(pendente).toMatchObject({ idEvento: eventos[i]!.id, tamanho: bloco!.length });
      const { aulas } = aceita(recolocarBlocoDaBancada(retirado.projeto, cenario.id, pendente!, lugar(bloco![0])));
      expect(aulas).toHaveLength(alocacoes.length);
    }
  });

  it("não encaixa aula que passe da carga semanal máxima, sem impedir de mover as que já estão na grade", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const evento = projeto.matrizCurricular.find((e) => e.modoGeminacao !== "rigido" && e.idProfessores.length === 1)!;
    const professor = projeto.entidades.professores.find((p) => p.id === evento.idProfessores[0])!;
    const doProfessor = new Set(
      projeto.matrizCurricular.filter((e) => e.idProfessores.includes(professor.id)).map((e) => e.id),
    );
    const carga = alocacoes.filter((a) => doProfessor.has(a.idEvento)).length;
    // Uma aula sai da turma para abrir vaga; o evento passa a pedir uma aula a mais do que o teto comporta.
    const outra = alocacoes.findIndex((a) => {
      const e = projeto.matrizCurricular.find((item) => item.id === a.idEvento)!;
      return !doProfessor.has(e.id) && e.idTurmas.some((id) => evento.idTurmas.includes(id));
    });
    alocacoes.splice(outra, 1);
    evento.aulasSemanais += 1;
    evento.padraoBlocos = [...evento.padraoBlocos, 1];
    evento.modoGeminacao = "livre";
    evento.maximoAulasPorDia = Math.min(5, evento.aulasSemanais);
    professor.disponibilidade = [];
    professor.maximoAulasDiarias = professor.maximoAulasConsecutivas = 6;
    projeto.restricoes.globais.janelasProfessores.ativa = false;

    const pendente = { idEvento: evento.id, tamanho: 1 };
    const destinos = (maxima: number) => {
      professor.cargaSemanalMaxima = maxima;
      return listarDestinosDoPendente(projeto, cenario.id, pendente);
    };
    const livre = destinos(carga + 1).find((item) => item.estado !== "bloqueado")!;
    const encaixar = () => recolocarBlocoDaBancada(projeto, cenario.id, pendente, livre);
    expect(aceita(encaixar()).descricao).toBe(
      `1 aula encaixada: ${descreverHorario(projeto.calendario.turnos, livre)}.`,
    );

    expect(destinos(carga).every((item) => item.estado === "bloqueado")).toBe(true);
    expect(encaixar()).toEqual({ ok: false, motivo: "Passa da carga semanal do professor" });

    professor.cargaSemanalMaxima = carga - 1;
    const naGrade = alocacoes.find((a) => a.idEvento === evento.id)!;
    expect(moverBloco(projeto, cenario.id, naGrade.id, livre).ok).toBe(true);
  });

  it("esvazia uma bancada de vários blocos, um de cada vez, e a grade volta a passar na auditoria", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const rigidos = projeto.matrizCurricular.filter((e) => e.modoGeminacao === "rigido").slice(0, 3);
    const blocos = blocosDe(projeto, rigidos, alocacoes);
    cenario.resultado!.alocacoes = alocacoes.filter((a) => !rigidos.some((e) => e.id === a.idEvento));
    let atual: ProjetoGrade = projeto;
    for (const bloco of blocos) {
      const pendente = { idEvento: bloco[0].idEvento, tamanho: bloco.length };
      atual = aceita(recolocarBlocoDaBancada(atual, cenario.id, pendente, lugar(bloco[0]))).projeto;
    }
    expect(auditGradeSeguro(atual, cenario.id).erros).toEqual([]);
    expect(blocos.length).toBeGreaterThan(3);
    expect(pendentes(atual)).toEqual([]);
  });

  it("trava e destrava uma aula ou várias, e a aula travada não sai do lugar", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const [aula, outra, terceira] = alocacoes;
    const uma = aceita(travarAulas(projeto, cenario.id, [aula!.id], true));
    expect(uma.descricao).toBe("Aula travada.");
    expect(uma.projeto.cenarios[0]!.travas).toHaveLength(1);
    const destinos = listarDestinos(uma.projeto, cenario.id, aula!.id);
    const [bloqueado] = destinos.filter(({ chave }) => chave !== chaveSlot(aula!));
    expect(bloqueado).toMatchObject({ estado: "bloqueado", motivo: "A aula está travada" });
    expect(moverBloco(uma.projeto, cenario.id, aula!.id, bloqueado!)).toEqual({ ok: false, motivo: "A aula está travada" });

    // A que já estava travada não ganha uma segunda trava.
    const ids = [aula!, outra!, terceira!].map(({ id }) => id);
    const varias = aceita(travarAulas(uma.projeto, cenario.id, ids, true));
    expect(varias.descricao).toBe("3 aulas travadas.");
    expect(varias.projeto.cenarios[0]!.travas.map(lugar)).toEqual([aula!, outra!, terceira!].map(lugar));
    const soltas = aceita(travarAulas(varias.projeto, cenario.id, ids, false));
    expect(soltas.descricao).toBe("3 aulas destravadas.");
    expect(soltas.projeto.cenarios[0]!.travas).toEqual([]);
  });

  it("dá um identificador a cada trava, mesmo quando os das aulas são longos e só diferem no fim", () => {
    const { projeto, cenario, alocacoes } = abrir(1);
    const ids = alocacoes.slice(0, 3).map((aula, i) => (aula.id = `${"a".repeat(95)}${i}`));
    const { travas } = aceita(travarAulas(projeto, cenario.id, ids, true)).projeto.cenarios[0]!;
    expect(new Set(travas.map(({ id }) => id)).size).toBe(3);
  });

  it("refaz a comparação do cenário que tem esta grade como referência", () => {
    const { projeto } = projetoComResultado(7, 1);
    const [base, dependente] = projeto.cenarios;
    const diferenca = (de: ProjetoGrade) => de.cenarios[1]!.resultado!.diferencaPerturbacao!;
    const jaMudaram = diferenca(projeto).alteracoes.map(({ idEvento }) => idEvento);
    const iguais = base!.resultado!.alocacoes.filter(({ idEvento }) => !jaMudaram.includes(idEvento));
    const { aula, destino } = acharDestino(projeto, base!.id, iguais);
    const { projeto: novo } = aceita(moverBloco(projeto, base!.id, aula.id, destino));
    expect(diferenca(novo).totaisAlterados).toBeGreaterThan(diferenca(projeto).totaisAlterados);
    expect(auditGradeSeguro(novo, dependente!.id).erros).toEqual([]);
  });

  it("faz de cada mudança um passo só de desfazer e refazer", async () => {
    const store = criarArmazenamentoProjeto(criarRepositorioLocal(bancoUnico("undo")), 5);
    await store.getState().carregarInicial();
    const { projeto, cenario, alocacoes } = abrir(1);
    await store.getState().criarProjeto(projeto);
    const aulasDoStore = () => store.getState().projetoAtivo!.cenarios[0]!.resultado!.alocacoes;
    const passos = () => store.temporal.getState().pastStates.length;
    const { aula, destino } = acharDestino(projeto, cenario.id, alocacoes);
    const { projeto: novo, aulas } = aceita(moverBloco(projeto, cenario.id, aula.id, destino));
    const antes = passos();
    store.getState().substituirProjeto(novo);
    expect(passos()).toBe(antes + 1);
    store.getState().desfazer();
    expect(aulasDoStore()).toEqual(alocacoes);
    store.getState().refazer();
    expect(aulasDoStore()).toEqual(aulas);
    await store.getState().salvarAgora();
  });
});

/** A regra nova com o que só a pessoa escolhe: os primeiros cadastros. */
function regraPreenchida<T extends TipoRegraPersonalizada>(tipo: T, projeto: ProjetoGrade, existentes: string[] = []) {
  const { calendario, entidades, matrizCurricular } = projeto;
  const ids = (itens: readonly { id: string }[], quantos = 1) => itens.slice(0, quantos).map(({ id }) => id);
  const [primeira, segunda] = ids(entidades.disciplinas, 2);
  const escolhas: Record<string, unknown> = {
    idsAlvos: ids(entidades.professores),
    idsProfessores: ids(entidades.professores),
    idsTurmas: ids(entidades.turmas),
    idsEventos: ids(matrizCurricular, 2),
    idDisciplina: primeira,
    idDisciplinaPrimeira: primeira,
    idDisciplinaSegunda: segunda,
    horarios: [{ dia: calendario.diasLetivos[0]!, idTurno: calendario.turnos[0]!.id, indiceTempo: 0 }],
  };
  const campos = Object.entries(criarRegraPadrao(tipo, projeto, existentes));
  return Object.fromEntries(campos.map(([campo, valor]) => [campo, escolhas[campo] ?? valor])) as Extract<
    RegraPersonalizada,
    { tipo: T }
  >;
}

describe("regras e diretrizes em frases naturais", () => {
  it("descreve e salva todos os 8 templates sem violar o schema v1", () => {
    const { projeto } = projetoComResultado(8);
    const existentes = projeto.restricoes.regrasPersonalizadas.map((r) => r.id);
    for (const meta of TIPOS_REGRA) {
      const regra = regraPreenchida(meta.tipo, projeto, existentes);
      const frase = descreverCondicaoRegra(regra, projeto);
      expect(frase.length).toBeGreaterThan(20);
      // Quem lê a frase é a escola: nada de identificadores, colchetes de lista vazia ou plural entre parênteses.
      expect(frase).not.toMatch(/undefined|…|\(s\)|\b(?:turma|prof|disc|ev|sala)_/);
      expect(nivelDaRegra(regra).rotulo).toBe("Prioridade média");
      guardarNaLista(projeto.restricoes.regrasPersonalizadas, { ...regra, rotulo: rotuloSugeridoRegra(regra, projeto) });
    }
    expect(projeto.restricoes.regrasPersonalizadas).toHaveLength(existentes.length + TIPOS_REGRA.length);
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
  });

  it("produz frase natural específica para evitar disciplina após outra", () => {
    const { projeto } = projetoComResultado(2);
    const matematica = projeto.entidades.disciplinas.find((d) => d.nome.toLowerCase().includes("matem"));
    const educacao = projeto.entidades.disciplinas.find((d) => d.nome.toLowerCase().includes("física") || d.nome.toLowerCase().includes("fisica"));
    expect(matematica).toBeDefined();
    expect(educacao).toBeDefined();
    const regra = {
      ...regraPreenchida("evitar_apos_disciplina", projeto),
      idDisciplinaPrimeira: educacao!.id,
      idDisciplinaSegunda: matematica!.id,
    };
    const turma = projeto.entidades.turmas[0]!.nome;
    expect(descreverCondicaoRegra(regra, projeto)).toBe(
      `Proibir ${matematica!.nome} logo após ${educacao!.nome} na turma ${turma}, exceto com intervalo entre elas`,
    );
    expect(descreverCondicaoRegra({ ...regra, ignorarSeSeparadasPorIntervalo: false }, projeto)).toBe(
      `Proibir ${matematica!.nome} logo após ${educacao!.nome} na turma ${turma}`,
    );
  });

  it("concorda com a quantidade, resume listas longas e só cita o turno quando há mais de um", () => {
    const { projeto } = projetoComResultado(5);
    const limite = regraPreenchida("maximo_consecutivas", projeto);
    const nomes = projeto.entidades.professores.map((p) => p.nome);
    expect(descreverCondicaoRegra({ ...limite, maximoTempos: 1 }, projeto)).toBe(`Limitar ${nomes[0]} a 1 aula por vez`);
    expect(descreverCondicaoRegra({ ...limite, maximoTempos: 3 }, projeto)).toBe(`Limitar ${nomes[0]} a 3 aulas seguidas`);

    const idsAlvos = projeto.entidades.professores.slice(0, 8).map((p) => p.id);
    expect(descreverCondicaoRegra({ ...limite, idsAlvos }, projeto)).toContain(`${nomes.slice(0, 5).join(", ")} e mais 3 a`);
    expect(descreverCondicaoRegra({ ...limite, idsAlvos }, projeto, Infinity)).toContain(`${nomes[6]} e ${nomes[7]} a`);

    const [turno] = projeto.calendario.turnos;
    const horario = regraPreenchida("preferencia_faixa_horaria", projeto);
    expect(descreverCondicaoRegra(horario, projeto)).toMatch(new RegExp(`^Proibir .+ em .+ \\(${turno!.nome}\\)$`));
    const naSemana = [1, 2, 3].map((dia) => ({ dia, idTurno: turno!.id, indiceTempo: 0 }));
    const tempo = turno!.tempos[0]!.rotulo;
    expect(descreverCondicaoRegra({ ...horario, horarios: naSemana }, projeto)).toContain(
      ` em Seg ${tempo}, Ter ${tempo} e Qua ${tempo} (${turno!.nome})`,
    );
    projeto.calendario.turnos = [turno!];
    expect(descreverCondicaoRegra(horario, projeto)).not.toContain(turno!.nome);
  });

  it("não escolhe por ninguém a quem a regra nova se aplica, e a frase mostra as lacunas", () => {
    const { projeto } = projetoComResultado(7, 1);
    const nova = (tipo: TipoRegraPersonalizada) => criarRegraPadrao(tipo, projeto, []);
    for (const { tipo } of TIPOS_REGRA) {
      expect(faltaNaRegra(nova(tipo)), tipo).toMatch(/^(Escolha|Marque) /);
      expect(faltaNaRegra(regraPreenchida(tipo, projeto)), tipo).toBeNull();
    }
    expect(descreverCondicaoRegra(nova("maximo_consecutivas"), projeto)).toBe("Limitar … a 3 aulas seguidas");
    expect(descreverCondicaoRegra(nova("evitar_apos_disciplina"), projeto)).toBe(
      "Proibir … logo após … na turma …, exceto com intervalo entre elas",
    );
    // O que tem um valor comum já vem pronto: um dia livre na semana, e da última aula da noite à primeira da manhã.
    expect(nova("maximo_dias_trabalho")).toMatchObject({ maximoDias: projeto.calendario.diasLetivos.length - 1 });
    const { turnos } = projeto.calendario;
    expect(nova("descanso_interjornada")).toMatchObject({
      idTurnoFinal: turnos.at(-1)!.id,
      indicesTemposFinais: [turnos.at(-1)!.tempos.length - 1],
      idTurnoInicial: turnos[0]!.id,
      indicesTemposIniciais: [0],
    });
  });

  it("aponta o que falta na regra", () => {
    const { projeto } = projetoComResultado(2);
    const regra = (tipo: TipoRegraPersonalizada, alteracoes: Partial<RegraPersonalizada>) =>
      faltaNaRegra({ ...regraPreenchida(tipo, projeto), ...alteracoes } as RegraPersonalizada);
    const repetida = projeto.entidades.disciplinas[0]!.id;
    expect(regra("maximo_consecutivas", { idsAlvos: [] })).toBe("Escolha a quem a regra se aplica.");
    expect(regra("maximo_dias_trabalho", { idsProfessores: [] })).toBe("Escolha ao menos um professor.");
    expect(regra("intervalo_minimo_dias", { idsTurmas: [] })).toBe("Escolha ao menos uma turma.");
    expect(regra("maximo_aulas_dia_disciplina", { idDisciplina: "" })).toBe("Escolha a disciplina.");
    expect(regra("evitar_apos_disciplina", { idDisciplinaPrimeira: repetida, idDisciplinaSegunda: repetida })).toBe(
      "Escolha duas disciplinas diferentes.",
    );
    expect(regra("descanso_interjornada", { indicesTemposFinais: [] })).toBe("Escolha os tempos dos dois dias.");
    expect(regra("eventos_sincronizados", { idsEventos: [projeto.matrizCurricular[0]!.id] })).toBe(
      "Escolha ao menos dois eventos.",
    );
    expect(regra("preferencia_faixa_horaria", { horarios: [] })).toBe("Marque ao menos um horário.");
  });

  it("resume ativa, rigor e peso numa escolha só e lê como o grau mais próximo o peso que veio do arquivo", () => {
    const nivel = (peso: number, rigor: RegraPersonalizada["rigor"] = "preferencial", ativa = true) =>
      nivelDaRegra({ ativa, rigor, peso }).nivel;
    for (const { nivel: escolhido, ajustes } of NIVEIS_REGRA) {
      expect(nivelDaRegra({ rigor: "preferencial", peso: 80, ...ajustes }).nivel).toBe(escolhido);
    }
    expect([1, 25, 50].map((peso) => nivel(peso))).toEqual(["baixa", "baixa", "baixa"]);
    expect([51, 100, 223].map((peso) => nivel(peso))).toEqual(["media", "media", "media"]);
    expect([224, 500, 1000].map((peso) => nivel(peso))).toEqual(["alta", "alta", "alta"]);
    expect([1001, 1_000_000].map((peso) => nivel(peso))).toEqual(["critica", "critica"]);
    expect(nivel(25, "obrigatoria")).toBe("obrigatoria");
    expect(nivel(2000, "obrigatoria", false)).toBe("desligada");
  });

  it("guarda a regra no lugar da anterior, exclui pelo identificador e busca pelo que a tela mostra", () => {
    const { projeto } = projetoComResultado(8);
    const [primeira, segunda] = projeto.restricoes.regrasPersonalizadas;
    const total = projeto.restricoes.regrasPersonalizadas.length;
    guardarNaLista(projeto.restricoes.regrasPersonalizadas, { ...segunda!, rigor: "obrigatoria" });
    expect(projeto.restricoes.regrasPersonalizadas).toHaveLength(total);
    expect(projeto.restricoes.regrasPersonalizadas[1]!.rigor).toBe("obrigatoria");
    excluirRegra(projeto, primeira!.id);
    expect(projeto.restricoes.regrasPersonalizadas.map(({ id }) => id)).not.toContain(primeira!.id);

    const descanso = projeto.restricoes.regrasPersonalizadas.find(({ tipo }) => tipo === "descanso_interjornada")!;
    for (const busca of ["descanso entre", "OBRIGATORIA", "do dia seguinte"]) {
      expect(regraCombinaBusca({ ...descanso, rigor: "obrigatoria", ativa: true }, projeto, busca), busca).toBe(true);
    }
    expect(regraCombinaBusca({ ...descanso, ativa: false }, projeto, "obrigatória")).toBe(false);

    // A frase da tela para nos primeiros nomes, a busca não.
    const professores = projeto.entidades.professores.slice(0, 8);
    const regra = { ...regraPreenchida("maximo_dias_trabalho", projeto), idsProfessores: professores.map(({ id }) => id) };
    const { nome: ultimo } = professores.at(-1)!;
    expect(descreverCondicaoRegra(regra, projeto)).not.toContain(ultimo);
    expect(regraCombinaBusca(regra, projeto, ultimo)).toBe(true);
  });
});

describe("regras em conflito, pelo IIS real do Cenário 06", () => {
  function carregar06() {
    const { projeto } = projetoComResultado(6);
    const cenario = projeto.cenarios[0]!;
    return { projeto, cenario, diagnostico: cenario.resultado!.diagnosticoInviabilidade! };
  }

  it("diz o conflito com as frases da tela de Regras e os nomes do cadastro", () => {
    const { projeto, cenario, diagnostico } = carregar06();
    const { regras, limites, umaBasta } = lerConflito(projeto, cenario)!;
    expect(regras.map(({ idRegra }) => idRegra)).toEqual([
      "iis_restricao_lab_1",
      "iis_restricao_lab_2",
      "iis_restricao_lab_3",
    ]);
    for (const { idRegra, titulo, nivel } of regras) {
      const regra = projeto.restricoes.regrasPersonalizadas.find(({ id }) => id === idRegra)!;
      expect(titulo).toBe(descreverCondicaoRegra(regra, projeto));
      expect(titulo).toContain("Ciências");
      expect(nivel.nivel).toBe("obrigatoria");
    }
    const laboratorio = projeto.entidades.salas.find(({ id }) => id === "lab_unico")!;
    expect(diagnostico.resumo).toContain(`capacidade_sala_${laboratorio.id}`);
    expect(limites).toEqual([expect.objectContaining({ texto: `${laboratorio.nome}: uma aula por vez`, pagina: "espacos" })]);
    expect(umaBasta).toBe(true);

    const { projeto: viavel } = projetoComResultado(5);
    expect(lerConflito(viavel, viavel.cenarios[0]!)).toBeNull();
  });

  it("relaxa a regra em um clique e esquece o diagnóstico, sem deixar o projeto inválido", () => {
    const { projeto, cenario } = carregar06();
    const [regra, outra] = lerConflito(projeto, cenario)!.regras;
    relaxarRegra(projeto, cenario.id, regra!);
    const [relaxada, intacta] = [regra!, outra!].map(({ idRegra }) =>
      projeto.restricoes.regrasPersonalizadas.find(({ id }) => id === idRegra),
    );
    expect(relaxada).toMatchObject({ ativa: true, rigor: "preferencial", peso: 100 });
    expect(intacta).toMatchObject({ rigor: "obrigatoria" });
    expect(projeto.cenarios[0]!.resultado).toBeUndefined();
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
  });

  it("a correção vale mesmo com outro cenário partindo deste", () => {
    const { projeto, cenario } = carregar06();
    projeto.cenarios.push(definirReferencia(novoCenario(projeto.cenarios, "Derivado"), cenario.id));
    expect(projetoGradeSchema.safeParse(projeto).success).toBe(true);
    const [regra] = lerConflito(projeto, cenario)!.regras;
    for (const corrigir of [
      (rascunho: ProjetoGrade) => relaxarRegra(rascunho, cenario.id, regra!),
      (rascunho: ProjetoGrade) => soltarTravas(rascunho, cenario.id, []),
    ]) {
      const corrigido = structuredClone(projeto);
      corrigir(corrigido);
      const conferido = conferirProjeto(corrigido);
      if (!conferido.ok) throw new Error(conferido.motivo);
      expect(conferido.projeto.cenarios[1]!.perturbacao.ativa).toBe(false);
      expect(conferido.avisos).toHaveLength(1);
    }
  });

  it("leva cada limite a quem o muda, e não aponta a regra que o motor cita só como referência", () => {
    const { projeto, cenario, diagnostico } = carregar06();
    const professor = projeto.entidades.professores[0]!;
    const homonimo = projeto.entidades.professores[1]!;
    homonimo.nome = professor.nome;
    const evento = projeto.matrizCurricular.find(({ id }) => id === "ev_06_010_turma_01_ciencias")!;
    cenario.travas = ["a", "b"].map((id, indiceTempo) => ({ id, idEvento: evento.id, dia: 1, idTurno: "manha", indiceTempo }));
    diagnostico.regrasConflitantes = diagnostico.regrasConflitantes
      .slice(0, 1)
      .map((regra) => ({ ...regra, descricao: "Regra registrada como referência." }));
    diagnostico.resumo =
      `Restrições estruturais envolvidas: carga_semanal_${professor.id}, limite_dias_${homonimo.id}, ` +
      `geminacao_proibida_${evento.id}, trava_a, limite_desconhecido. Reveja os cadastros.`;
    const { regras, limites } = lerConflito(projeto, cenario)!;
    expect(regras).toEqual([]);
    expect(limites).toMatchObject([
      { pagina: "professores", idProfessor: professor.id },
      { pagina: "professores", idProfessor: homonimo.id },
      { pagina: "matriz" },
      { travas: ["a"] },
    ]);
    expect(limites.at(-1)!.texto).toMatch(/^Ciências \(.+\), .+: aula travada$/);

    soltarTravas(projeto, cenario.id, ["a"]);
    expect(projeto.cenarios[0]!.travas.map(({ id }) => id)).toEqual(["b"]);
    expect(projeto.cenarios[0]!.resultado).toBeUndefined();
  });

  it("sem causa apontada, sugere rever salas, disponibilidade e travas", () => {
    const { projeto, cenario, diagnostico } = carregar06();
    diagnostico.regrasConflitantes = diagnostico.regrasConflitantes
      .slice(0, 1)
      .map((regra) => ({ ...regra, descricao: "Restrições estruturais de recursos e turnos impedem uma grade viável." }));
    diagnostico.resumo = "Não foi possível provar a inviabilidade com as suposições semânticas.";
    expect(lerConflito(projeto, cenario)!.limites.map(({ texto }) => texto)).toEqual([
      "Capacidade das salas",
      "Disponibilidade dos professores",
    ]);
  });
});

describe("cenários A/B, perturbação mínima e diff enriquecido", () => {
  function carregar07(): ProjetoGrade {
    return projetoComResultado(7, 1).projeto;
  }

  it("compara cenários com métricas objetivas e percentual preservado real", () => {
    const projeto = carregar07();
    const linhas = compararCenarios(projeto);
    expect(linhas).toHaveLength(2);
    const perturbado = linhas[1]!;
    expect(linhas[0]!.percentualPreservado).toBeNull();
    expect(perturbado.violacoesObrigatorias).toBe(0);
    expect(perturbado.violacoesPreferenciais).toBeGreaterThan(0);
    expect(perturbado.totalJanelas).toBeGreaterThan(0);
    expect(perturbado.percentualPreservado).toBeCloseTo(97.93, 1);
    expect(perturbado.aulasNaoAlocadas).toBe(0);

    // Uma aula a mais em um evento não compensa a que falta em outro.
    const { alocacoes } = projeto.cenarios[1]!.resultado!;
    const outra = alocacoes.find(({ idEvento }) => idEvento !== alocacoes[0]!.idEvento)!;
    alocacoes[0] = { ...outra, id: "a_mais" };
    expect(compararCenarios(projeto)[1]!.aulasNaoAlocadas).toBe(1);

    // Sem grade não há o que comparar.
    delete projeto.cenarios[1]!.resultado;
    expect(compararCenarios(projeto).map(({ id }) => id)).toEqual([projeto.cenarios[0]!.id]);
  });

  it("a posição de uma aula que mudou só cita o turno e a sala quando eles mudaram", () => {
    const projeto = carregar07();
    const [manha, tarde] = projeto.calendario.turnos;
    const [antiga, nova] = projeto.entidades.salas;
    const origem = { dia: 2, idTurno: manha!.id, indiceTempo: 2, idSala: antiga!.id };
    const ler = (outra: Partial<SlotGrade>) => descreverPosicao(projeto, origem, { ...origem, ...outra });
    const tempo = `Ter, ${manha!.tempos[2]!.rotulo}`;
    expect(ler({ dia: 4 })).toBe(tempo);
    expect(ler({ idTurno: tarde!.id })).toBe(`${tempo}, ${manha!.nome}`);
    expect(ler({ idSala: nova!.id })).toBe(`${tempo}, ${antiga!.nome}`);
  });

  it("o cenário novo nasce com as opções padrão ou como cópia independente de outro", () => {
    const { cenarios } = carregar07();
    const [origem] = cenarios;
    const vazio = novoCenario(cenarios, "Revisão de abril");
    expect(vazio).toMatchObject({ nome: "Revisão de abril", situacao: "rascunho", travas: [] });
    expect(vazio.opcoesOtimizador).toEqual({ limiteTempoSegundos: 120, limiteFolgaRelativa: 0.01, modo: "do_zero" });
    expect(vazio.resultado).toBeUndefined();

    const copia = novoCenario(cenarios, "Cópia", origem);
    expect(copia.resultado).toEqual(origem!.resultado);
    expect(copia.resultado).not.toBe(origem!.resultado);
    expect(copia.situacao).toBe("rascunho");
    expect(cenarios.map(({ id }) => id)).not.toContain(copia.id);
    // As opções padrão não podem ser compartilhadas entre cenários.
    vazio.perturbacao.pesos.novoDiaProfessor = 1;
    expect(novoCenario(cenarios, "Outro").perturbacao.pesos.novoDiaProfessor).toBe(1000);
  });

  it("salvar o editor não desfaz a grade que chegou com ele aberto", () => {
    const projeto = carregar07();
    const [base, perturbado] = projeto.cenarios;
    const aberto = structuredClone(base!);
    delete aberto.resultado;
    const editado = guardarEdicao(projeto, { ...aberto, nome: "Outro nome" }, base!.id).cenarios[0]!;
    expect(editado).toMatchObject({ id: base!.id, nome: "Outro nome", travas: base!.travas });
    expect(editado.resultado!.alocacoes).toEqual(base!.resultado!.alocacoes);

    // A cópia leva a grade de agora do cenário escolhido, ou nenhuma.
    const copia = novoCenario(projeto.cenarios, "Cópia", aberto);
    const copiarDe = (id: string) => guardarEdicao(projeto, copia, id).cenarios.at(-1)!;
    expect(copiarDe(perturbado!.id).resultado!.alocacoes).toEqual(perturbado!.resultado!.alocacoes);
    expect(copiarDe("")).toMatchObject({ id: copia.id, travas: [] });
    expect(copiarDe("").resultado).toBeUndefined();
  });

  it("trocar a referência refaz a medida da grade que o cenário já tem", () => {
    const projeto = carregar07();
    const [base, perturbado] = projeto.cenarios;
    const guardar = (cenario: Cenario) => {
      const novo = guardarCenario(projeto, cenario);
      expect(projetoGradeSchema.safeParse(novo).success).toBe(true);
      return novo.cenarios.at(-1)!;
    };

    const doZero = guardar(definirReferencia(perturbado!, ""));
    expect(doZero.opcoesOtimizador.modo).toBe("do_zero");
    expect(doZero.perturbacao).toEqual({ ativa: false, pesos: perturbado!.perturbacao.pesos });
    expect(doZero.resultado!.diferencaPerturbacao).toBeUndefined();
    expect(doZero.resultado!.alocacoes).toEqual(perturbado!.resultado!.alocacoes);

    const comBase = guardar(definirReferencia(novoCenario(projeto.cenarios, "Cópia", base), base!.id));
    expect(comBase.resultado!.diferencaPerturbacao).toMatchObject({ idCenarioBase: base!.id, percentualPreservado: 100 });

    // Peso novo, custo novo: a auditoria e as métricas acompanham.
    const { pesos } = perturbado!.perturbacao;
    const pesado = guardar({
      ...perturbado!,
      perturbacao: { ...perturbado!.perturbacao, pesos: { ...pesos, novoDiaProfessor: pesos.novoDiaProfessor * 10 } },
    });
    expect(pesado.resultado!.metricas.custoTotal).toBeGreaterThan(doZero.resultado!.metricas.custoTotal);
    expect(projeto.cenarios).toEqual(carregar07().cenarios);
  });

  it("mantém a fixture sintética sem alterar o contrato e permite carregar o resultado do cenário 07", () => {
    const semValidar = projetoComResultadoSemValidar(7, 1);
    expect(semValidar.resultado.diferencaPerturbacao?.percentualPreservado).toBe(97.93);
    expect(semValidar.projeto.cenarios).toHaveLength(2);
  });
});
