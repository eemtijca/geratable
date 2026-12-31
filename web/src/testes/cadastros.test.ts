// Operações puras de cadastro, da matriz curricular e da linha do tempo dos turnos.
import { describe, expect, it } from "vitest";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/indice";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import {
  CONJUNTOS_DE_DISCIPLINAS,
  criarSalasBase,
  excluirDoCadastro,
  marcarDisponibilidade,
  novasDisciplinasPadrao,
  novasTurmas,
  novosSubgrupos,
  porQueNaoExcluir,
  separarNomes,
  sugerirSigla,
} from "../dominio/cadastros";
import {
  acrescentarTempo,
  montarTempos,
  mudarHorario,
  proporTurno,
  retirarUltimoTempo,
  temposDoPeriodo,
} from "../dominio/calendario";
import { PALETA_DISCIPLINAS, proximaCorDisciplina } from "../dominio/identidade";
import {
  acertarEvento,
  agruparPorTurmas,
  arranjosDeBlocos,
  blocosComuns,
  descreverParticularidades,
  eventosCopiados,
  guardarEvento,
  proporEvento,
} from "../dominio/matriz";
import { criarModeloFundamental } from "../dominio/modelos";

const dataFixa = new Date("2026-02-02T10:00:00-03:00");
const modelo = () => criarModeloFundamental(dataFixa);
const TURMA_NOVA = {
  serie: "7º Ano",
  segmento: "fundamental_2" as const,
  idTurno: "manha",
  idUnidade: "unidade_principal",
  quantidadeAlunos: 28,
};

function esperarValido(projeto: ProjetoGrade) {
  expect(projetoGradeSchema.safeParse(projeto).error?.issues ?? []).toEqual([]);
}

describe("cadastros", () => {
  it("cria as turmas de uma série sem repetir nomes, nem os já cadastrados", () => {
    const projeto = modelo();
    projeto.entidades.turmas.push(...novasTurmas(projeto, TURMA_NOVA, "a, B; b, C"));
    esperarValido(projeto);
    expect(projeto.entidades.turmas.slice(-3).map(({ nome }) => nome)).toEqual(["7º Ano A", "7º Ano B", "7º Ano C"]);
    expect(novasTurmas(projeto, TURMA_NOVA, "A/D/E").map(({ nome }) => nome)).toEqual(["7º Ano D", "7º Ano E"]);
  });

  it("divide a turma em subgrupos com o turno, a unidade e a sala dela", () => {
    const projeto = modelo();
    const turma = projeto.entidades.turmas[0]!;
    const subgrupos = novosSubgrupos(projeto, turma, "Eletiva A, Eletiva B");
    expect(subgrupos).toHaveLength(2);
    for (const { idTurmaPai, idTurno, idUnidade, idSalaBase } of subgrupos) {
      expect({ idTurmaPai, idTurno, idUnidade, idSalaBase }).toEqual({
        idTurmaPai: turma.id,
        idTurno: turma.idTurno,
        idUnidade: turma.idUnidade,
        idSalaBase: turma.idSalaBase,
      });
    }
    projeto.entidades.turmas.push(...subgrupos);
    esperarValido(projeto);
    // A barra é parte do nome, e quem já existe não se repete.
    const outros = novosSubgrupos(projeto, turma, "Inglês/Espanhol, Eletiva A");
    expect(outros.map(({ nome }) => nome)).toEqual([`${turma.nome} — Inglês/Espanhol`]);
  });

  it("cria sala base só para a turma que não tem uma que sirva", () => {
    const projeto = modelo();
    const [semSala, apertada, ...outras] = projeto.entidades.turmas;
    delete semSala!.idSalaBase;
    apertada!.quantidadeAlunos = 45;
    const anteriores = outras.map(({ idSalaBase }) => idSalaBase);
    const salas = projeto.entidades.salas.length;
    criarSalasBase(projeto);
    expect(projeto.entidades.salas).toHaveLength(salas + 2);
    expect(projeto.entidades.salas.at(-1)).toMatchObject({ id: apertada!.idSalaBase, capacidade: 45 });
    expect(outras.map(({ idSalaBase }) => idSalaBase)).toEqual(anteriores);
    esperarValido(projeto);
  });

  it("acrescenta as disciplinas do conjunto que ainda faltam, cada uma com sua cor", () => {
    const projeto = modelo();
    const { siglas } = CONJUNTOS_DE_DISCIPLINAS.medio;
    const novas = novasDisciplinasPadrao(projeto, siglas);
    expect(novas.length).toBeGreaterThan(0);
    projeto.entidades.disciplinas.push(...novas);
    const { disciplinas } = projeto.entidades;
    expect(new Set(disciplinas.map(({ sigla }) => sigla)).size).toBe(disciplinas.length);
    expect(new Set(novas.map(({ corHex }) => corHex)).size).toBe(novas.length);
    esperarValido(projeto);
    expect(novasDisciplinasPadrao(projeto, siglas)).toEqual([]);
  });

  it("com a paleta esgotada, repete a cor menos usada", () => {
    const todas = PALETA_DISCIPLINAS.map(({ corHex }) => corHex);
    expect(proximaCorDisciplina(todas.slice(1))).toBe(todas[0]);
    expect(proximaCorDisciplina([...todas, todas[0]!, todas[1]!.toLowerCase()])).toBe(todas[2]);
  });

  it.each([
    ["Matemática", "MAT"],
    ["Língua Portuguesa", "LP"],
    ["Educação Física", "EF"],
    ["Base Técnica e Profissional", "BTP"],
    ["Projeto de Vida", "PV"],
    ["  ", ""],
    ["数学", "数学"],
  ])("sugere a sigla de %s", (nome, sigla) => expect(sugerirSigla(nome)).toBe(sigla));

  it("a sigla sugerida não repete uma que já existe", () => {
    expect(sugerirSigla("Matemática Aplicada", ["MAT", "MA"])).toBe("MA2");
    expect(sugerirSigla("Matemática", ["MAT", "MAT2"])).toBe("MAT3");
  });

  it("separa os nomes digitados em um campo só", () => {
    expect(separarNomes(" A, B;C / D\n, a ")).toEqual(["a", "B", "C / D"]);
    expect(separarNomes(" , ")).toEqual([]);
  });

  it("diz onde o item ainda é usado e só deixa excluir o que não é", () => {
    const projeto = modelo();
    const [disciplina] = projeto.entidades.disciplinas;
    const [turma] = projeto.entidades.turmas;
    const professor = projeto.entidades.professores.find(({ id }) =>
      projeto.matrizCurricular.some(({ idProfessores }) => idProfessores.includes(id)),
    )!;
    expect(porQueNaoExcluir(projeto, "disciplinas", disciplina!.id)).toBe(
      `${disciplina!.nome} está em uso na matriz curricular e em professores.`,
    );
    expect(porQueNaoExcluir(projeto, "turmas", turma!.id)).toMatch(/está em uso na matriz curricular\.$/);
    expect(porQueNaoExcluir(projeto, "professores", professor.id)).toMatch(/está em uso na matriz curricular\.$/);
    expect(porQueNaoExcluir(projeto, "salas", turma!.idSalaBase!)).toMatch(/está em uso em turmas\.$/);

    projeto.entidades.disciplinas.push({ ...disciplina!, id: "nova", nome: "Nova", sigla: "NOV" });
    projeto.entidades.salas[0]!.disciplinasExclusivas = ["nova"];
    expect(porQueNaoExcluir(projeto, "disciplinas", "nova")).toBeNull();
    const restantes = projeto.entidades.disciplinas.filter(({ id }) => id !== "nova");
    // O segundo toque no mesmo botão não leva a disciplina seguinte.
    excluirDoCadastro(projeto, "disciplinas", "nova");
    excluirDoCadastro(projeto, "disciplinas", "nova");
    expect(projeto.entidades.disciplinas).toEqual(restantes);
    expect(projeto.entidades.salas[0]!.disciplinasExclusivas).toEqual([]);
    esperarValido(projeto);
  });

  it("não deixa o cadastro sem nenhuma sala", () => {
    const projeto = modelo();
    projeto.entidades.salas.splice(1);
    for (const turma of projeto.entidades.turmas) delete turma.idSalaBase;
    expect(porQueNaoExcluir(projeto, "salas", projeto.entidades.salas[0]!.id)).toBe(
      "O cadastro precisa manter ao menos uma sala.",
    );
  });

  it("guarda só a disponibilidade que foge do comum, em ordem de horário", () => {
    const projeto = modelo();
    const professor = projeto.entidades.professores[0]!;
    professor.disponibilidade = [];
    const horario = (dia: number, indiceTempo: number) => ({ dia, idTurno: "manha", indiceTempo });
    marcarDisponibilidade(professor, [horario(2, 0), horario(1, 1), horario(1, 0)], "indisponivel");
    marcarDisponibilidade(professor, [horario(1, 1)], "preferencial");
    marcarDisponibilidade(professor, [horario(2, 0), horario(3, 0)], "disponivel");
    expect(professor.disponibilidade).toEqual([
      { ...horario(1, 0), status: "indisponivel" },
      { ...horario(1, 1), status: "preferencial" },
    ]);
    esperarValido(projeto);
  });
});

describe("eventos da matriz", () => {
  const evento = (alteracoes: Partial<EventoMatriz>): EventoMatriz => ({
    ...modelo().matrizCurricular[0]!,
    aulasSemanais: 4,
    padraoBlocos: [2, 2],
    modoGeminacao: "preferencial",
    maximoAulasPorDia: 2,
    ...alteracoes,
  });

  it("lista os arranjos de blocos que somam as aulas da semana, das duplas às triplas", () => {
    expect(arranjosDeBlocos(4)).toEqual([[2, 2], [2, 1, 1], [1, 1, 1, 1], [3, 1]]);
    for (const blocos of arranjosDeBlocos(11)) expect(blocos.reduce((soma, bloco) => soma + bloco)).toBe(11);
  });

  it("refaz os blocos e o limite diário quando a quantidade de aulas muda", () => {
    const acertar = (alteracoes: Partial<EventoMatriz>) => acertarEvento(evento(alteracoes), 5);
    expect(acertar({})).toEqual(evento({}));
    expect(acertar({ aulasSemanais: 5 }).padraoBlocos).toEqual([2, 2, 1]);
    expect(acertar({ aulasSemanais: 1 })).toMatchObject({ padraoBlocos: [1], maximoAulasPorDia: 1 });
    expect(acertar({ padraoBlocos: [3, 1] }).maximoAulasPorDia).toBe(3);
    // Onze aulas em cinco dias pedem três em algum deles.
    expect(acertar({ aulasSemanais: 11 }).maximoAulasPorDia).toBe(3);
    // Sem geminação, o limite pode ser menor que o bloco.
    const livre = { modoGeminacao: "livre", padraoBlocos: blocosComuns("livre", 4), maximoAulasPorDia: 1 } as const;
    expect(acertar({ ...livre, padraoBlocos: [...livre.padraoBlocos] })).toMatchObject(livre);
  });

  it("propõe a uma turma o que a disciplina já tem em outra da mesma série", () => {
    const projeto = modelo();
    const parecido = projeto.matrizCurricular[0]!;
    const original = projeto.entidades.turmas[0]!;
    const semSala = { ...original, id: "turma_6z", nome: "6º Ano Z" };
    delete semSala.idSalaBase;
    expect(proporEvento(projeto, parecido.idDisciplina, semSala)).toEqual({
      ...parecido,
      id: "",
      idTurmas: ["turma_6z"],
      requisitoSala: { modo: "qualquer" },
    });
    expect(proporEvento(projeto, parecido.idDisciplina, { ...semSala, serie: "Outra" }).aulasSemanais).toBe(2);
  });

  it("editar as aulas de um evento não mexe nos professores dele, e quem entra fica habilitado", () => {
    const projeto = modelo();
    const alvo = projeto.matrizCurricular[0]!;
    const semHabilitacao = projeto.entidades.professores.find(
      ({ disciplinasHabilitadas }) => !disciplinasHabilitadas.includes(alvo.idDisciplina),
    )!;
    const idProfessores = [alvo.idProfessores[0]!, semHabilitacao.id];
    guardarEvento(projeto, { ...alvo, idProfessores });
    expect(semHabilitacao.disciplinasHabilitadas).toContain(alvo.idDisciplina);
    const antes = projeto.matrizCurricular.length;
    guardarEvento(projeto, { ...projeto.matrizCurricular[0]!, aulasSemanais: 3 });
    expect(projeto.matrizCurricular).toHaveLength(antes);
    expect(projeto.matrizCurricular[0]).toMatchObject({ id: alvo.id, aulasSemanais: 3, idProfessores });
    esperarValido(projeto);
  });

  it("o docente a definir sai do cadastro com a última vaga dele", () => {
    const projeto = modelo();
    const { idDisciplina, idProfessores } = projeto.matrizCurricular[0]!;
    const eventos = projeto.matrizCurricular.filter((evento) => evento.idDisciplina === idDisciplina);
    const aDefinir = () => projeto.entidades.professores.filter(({ nome }) => nome === "Docente a definir").length;
    for (const evento of eventos) guardarEvento(projeto, { ...evento, idProfessores: [] });
    expect(aDefinir()).toBe(1);
    const restam = eventos.map((evento) => {
      guardarEvento(projeto, { ...evento, idProfessores });
      esperarValido(projeto);
      return aDefinir();
    });
    expect(restam).toEqual([1, 0]);
  });

  it("copia de uma turma para outra só as disciplinas que faltam no destino", () => {
    const projeto = modelo();
    const origem = projeto.entidades.turmas[0]!;
    projeto.entidades.turmas.push({ ...origem, id: "turma_7a", nome: "7º Ano A" });
    const daOrigem = projeto.matrizCurricular.filter(({ idTurmas }) => idTurmas.includes(origem.id));

    const { eventos, professores } = eventosCopiados(projeto, origem.id, ["turma_7a"], true);
    expect(professores).toEqual([]);
    expect(eventos).toEqual(daOrigem.map((evento, i) => ({ ...evento, id: eventos[i]!.id, idTurmas: ["turma_7a"] })));
    projeto.matrizCurricular.push(...eventos);
    esperarValido(projeto);
    expect(eventosCopiados(projeto, origem.id, ["turma_7a"], true).eventos).toEqual([]);
  });

  it("a aula em sala base fica em qualquer sala na turma que não tem a sua", () => {
    const projeto = modelo();
    const origem = projeto.entidades.turmas[0]!;
    const semSala = { ...origem, id: "turma_7a", nome: "7º Ano A" };
    delete semSala.idSalaBase;
    projeto.entidades.turmas.push(semSala);
    const { eventos } = eventosCopiados(projeto, origem.id, ["turma_7a"], true);
    projeto.matrizCurricular.push(...eventos);
    esperarValido(projeto);
    const modos = (idTurma: string) =>
      projeto.matrizCurricular.filter(({ idTurmas }) => idTurmas.includes(idTurma)).map(({ requisitoSala }) => requisitoSala.modo);
    expect(modos(origem.id)).toContain("sala_base");
    expect(modos("turma_7a")).toEqual(modos(origem.id).map((modo) => (modo === "sala_base" ? "qualquer" : modo)));
  });

  it("quem ganhou nome deixa de ser o docente a definir das outras turmas", () => {
    const projeto = modelo();
    const origem = projeto.entidades.turmas[0]!;
    projeto.entidades.turmas.push({ ...origem, id: "turma_7a", nome: "7º Ano A" }, { ...origem, id: "turma_7b", nome: "7º Ano B" });
    const copiar = (idTurma: string) => {
      const { eventos, professores } = eventosCopiados(projeto, origem.id, [idTurma], false);
      projeto.entidades.professores.push(...professores);
      projeto.matrizCurricular.push(...eventos);
      esperarValido(projeto);
      return { eventos, professores };
    };
    const [primeiro] = copiar("turma_7a").professores;
    primeiro!.nome = "Ana";
    const [idDisciplina] = primeiro!.disciplinasHabilitadas;
    const { eventos, professores } = copiar("turma_7b");
    expect(professores).toMatchObject([{ nome: "Docente a definir", disciplinasHabilitadas: [idDisciplina] }]);
    expect(eventos.flatMap(({ idProfessores }) => idProfessores)).not.toContain(primeiro!.id);
  });

  it("copia sem os professores deixando um docente a definir em cada disciplina", () => {
    const projeto = modelo();
    const origem = projeto.entidades.turmas[0]!;
    projeto.entidades.turmas.push({ ...origem, id: "turma_7a", nome: "7º Ano A" });
    const { eventos, professores } = eventosCopiados(projeto, origem.id, ["turma_7a"], false);
    expect(professores).toHaveLength(new Set(eventos.map(({ idDisciplina }) => idDisciplina)).size);
    projeto.entidades.professores.push(...professores);
    projeto.matrizCurricular.push(...eventos);
    esperarValido(projeto);
    projeto.entidades.turmas.push({ ...origem, id: "turma_7b", nome: "7º Ano B" });
    expect(eventosCopiados(projeto, origem.id, ["turma_7b"], false).professores).toEqual([]);
  });

  it("reúne os eventos por turma, com a que ainda não tem nenhum e as aulas conjuntas", () => {
    const projeto = modelo();
    const [primeira, segunda] = projeto.entidades.turmas;
    projeto.entidades.turmas.push({ ...primeira!, id: "vazia", nome: "Vazia" });
    projeto.matrizCurricular.push({ ...projeto.matrizCurricular[0]!, id: "conjunta", idTurmas: [segunda!.id, primeira!.id] });
    const grupos = agruparPorTurmas(projeto);
    expect(grupos.reduce((total, { eventos }) => total + eventos.length, 0)).toBe(projeto.matrizCurricular.length);
    expect(grupos.find(({ chave }) => chave === "vazia")).toMatchObject({ eventos: [] });
    expect(grupos[1]).toMatchObject({ turmas: [primeira, segunda], eventos: [{ id: "conjunta" }] });
  });

  it("descreve só o que foge do comum", () => {
    const projeto = modelo();
    const comum = evento({ modoGeminacao: "livre", padraoBlocos: [1, 1, 1, 1], requisitoSala: { modo: "sala_base" } });
    const [sala] = projeto.entidades.salas;
    expect(descreverParticularidades(projeto, comum)).toBe("");
    expect(
      descreverParticularidades(projeto, {
        ...comum,
        modoGeminacao: "preferencial",
        padraoBlocos: [2, 2],
        maximoAulasPorDia: 4,
        requisitoSala: { modo: "sala_especifica", idSala: sala!.id },
      }),
    ).toBe(`2 duplas se possível, até 4 por dia, ${sala!.nome}`);
  });
});

describe("linha do tempo de um turno", () => {
  const tempos = montarTempos(420, 3, 50, { 1: 15 });
  const linha = (resultado: ReturnType<typeof mudarHorario>) =>
    resultado.ok
      ? resultado.tempos.map(({ inicioMinutos, fimMinutos, intervaloAposMinutos }) => [
          inicioMinutos,
          fimMinutos,
          intervaloAposMinutos,
        ])
      : resultado.motivo;

  it("leva junto os tempos seguintes, com a duração e os intervalos deles", () => {
    expect(linha(mudarHorario(tempos, 0, "fimMinutos", 480))).toEqual([[420, 480, 0], [480, 530, 15], [545, 595, 0]]);
    expect(linha(mudarHorario(tempos, 0, "inicioMinutos", 430))).toEqual([[430, 480, 0], [480, 530, 15], [545, 595, 0]]);
  });

  it("abre ou fecha o intervalo quando muda o começo de um tempo que não é o primeiro", () => {
    expect(linha(mudarHorario(tempos, 2, "inicioMinutos", 550))).toEqual([[420, 470, 0], [470, 520, 30], [550, 600, 0]]);
    expect(linha(mudarHorario(tempos, 2, "inicioMinutos", 520))).toEqual([[420, 470, 0], [470, 520, 0], [520, 570, 0]]);
  });

  it("recusa com o motivo o que não caberia no turno ou no dia", () => {
    expect(linha(mudarHorario(tempos, 2, "inicioMinutos", 500))).toBe(
      "3º tempo não pode começar às 08:20: 2º tempo termina às 08:40.",
    );
    expect(linha(mudarHorario(tempos, 0, "fimMinutos", 400))).toBe("1º tempo precisa terminar depois das 07:00.");
    expect(linha(mudarHorario(tempos, 0, "fimMinutos", 1400))).toMatch(/passaria de 24:00/);
    expect(linha(mudarHorario(tempos, 2, "inicioMinutos", 800))).toMatch(/até 4 horas/);
    expect(tempos).toEqual(montarTempos(420, 3, 50, { 1: 15 }));
  });

  it("aceita um turno que termina à meia-noite", () => {
    const noite = montarTempos(1320, 2, 50);
    expect(linha(mudarHorario(noite, 1, "fimMinutos", 0))).toEqual([[1320, 1370, 0], [1370, 1440, 0]]);
    const cheio = mudarHorario(noite, 1, "fimMinutos", 0);
    expect(cheio.ok && acrescentarTempo(cheio.tempos).ok).toBe(false);
  });

  it("acrescenta no fim um tempo igual ao último", () => {
    const resultado = acrescentarTempo(tempos);
    expect(resultado.ok && resultado.tempos.at(-1)).toEqual({
      indice: 3,
      rotulo: "4º tempo",
      inicioMinutos: 585,
      fimMinutos: 635,
      intervaloAposMinutos: 0,
    });
  });

  it("propõe o próximo período do dia com o formato do último turno", () => {
    const manha = { id: "manha", nome: "Manhã", tempos: montarTempos(420, 5, 50, { 1: 15 }) };
    expect(proporTurno([manha])).toEqual({
      nome: "Tarde",
      inicio: 780,
      quantidade: 5,
      duracao: 50,
      intervaloDepoisDe: 2,
      intervalo: 15,
    });
    const tarde = { id: "tarde", nome: "Tarde", tempos: montarTempos(780, 5, 45) };
    expect(proporTurno([manha, tarde])).toMatchObject({ nome: "Noite", inicio: 1140, duracao: 45, intervalo: 0 });
  });

  it("propõe só o que cabe entre os turnos que já existem", () => {
    const turno = (nome: string, inicio: number, quantidade: number, intervalos = {}) => ({
      id: nome,
      nome,
      tempos: montarTempos(inicio, quantidade, 50, intervalos),
    });
    // O integral vai das 7:00 às 15:25, e à noite só cabem cinco tempos depois da pausa.
    const integral = turno("Integral", 420, 9, { 2: 15, 5: 40 });
    expect(proporTurno([integral])).toMatchObject({ nome: "Noite", inicio: 1140, quantidade: 5, intervaloDepoisDe: 3 });
    // A manhã que passa das 13:00 empurra o começo da tarde, e a tarde que começa às 12:30 encurta a manhã.
    expect(proporTurno([turno("Matutino", 420, 8)])).toMatchObject({ nome: "Tarde", inicio: 820, quantidade: 8 });
    expect(proporTurno([turno("Vespertino", 750, 7)])).toMatchObject({ nome: "Manhã", inicio: 420, quantidade: 6 });
    // Com outro nome, quem está em aula às 9:00 já tomou a manhã.
    expect(proporTurno([turno("Turno A", 450, 5)])).toMatchObject({ nome: "Tarde", inicio: 780, quantidade: 5 });
    const cheios = [turno("Manhã", 420, 5), turno("Tarde", 780, 5), turno("Noite", 1140, 4)];
    expect(proporTurno(cheios)).toMatchObject({ nome: "", inicio: 420 });
  });

  it("retirar o último tempo leva o intervalo que vinha antes dele", () => {
    const tempos = retirarUltimoTempo(montarTempos(420, 3, 50, { 1: 15 }));
    expect(tempos).toEqual(montarTempos(420, 2, 50));
    expect(proporTurno([{ id: "manha", nome: "Manhã", tempos }])).toMatchObject({ quantidade: 2, intervalo: 0 });
  });

  it("começa o turno na hora que o nome indica", () => {
    const comeco = (nome: string, ...turnos: string[]) =>
      temposDoPeriodo(nome, turnos.map((outro) => ({ id: outro, nome: outro, tempos: temposDoPeriodo(outro) })))[0]!
        .inicioMinutos / 60;
    for (const nome of ["Manhã", "MATUTINO", "M", "1º turno", "Fundamental II — Manhã"]) expect(comeco(nome)).toBe(7);
    for (const nome of ["Tarde", "Vesp.", "T", "2o turno", "Tarde 1"]) expect(comeco(nome)).toBe(13);
    for (const nome of ["Noite (EJA)", "Noturno", "N", "3° Turno"]) expect(comeco(nome)).toBe(19);
    // Um nome que não diz a hora fica com o primeiro período livre, e o integral começa com a manhã.
    expect(comeco("Turno B", "Manhã")).toBe(13);
    expect(comeco("Tempo integral", "Manhã")).toBe(7);
  });
});
