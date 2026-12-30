// Leva a planilha ao projeto em uma passada: cada linha vira um cadastro ou diz por que fica de fora.
import type { Disciplina, Sala, Turma } from "../../contratos/entidades";
import type { EventoMatriz, RequisitoSala } from "../../contratos/matrizCurricular";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import {
  ROTULOS_SEGMENTO,
  ROTULOS_TIPO_SALA,
  criarSalaBase,
  excluirDoCadastro,
  guardarNaLista,
  novaDisciplina,
  novaSala,
  novaTurma,
  novaUnidade,
  novoProfessor,
  novoTurno,
  porQueNaoExcluir,
} from "../cadastros";
import { MAXIMO_TEMPOS, acrescentarTempo, mesmoPeriodo } from "../calendario";
import { conferirProjeto } from "../coerencia";
import { ROTULOS_GEMINACAO, acertarEvento, blocosComuns, guardarEvento, proporEvento, usaBlocos } from "../matriz";
import { completarCadastros } from "../modelos";
import { calcularProntidao } from "../prontidao";
import { agruparPor, chaveDeNome, contar, enumerar } from "../utilidades";
import type { AbaPlanilha, LinhaPlanilha } from "./codificacao";
import { abrirLinha, type Citavel, type Linha } from "./linha";
import { CATEGORIAS, normalizarNome, type CategoriaImportacao, type MapeamentoAba } from "./sinonimos";

export type AbaMapeada = AbaPlanilha & MapeamentoAba;

/** O que se leu de uma aba. */
export interface LeituraDaAba {
  /** As que têm algo nas colunas reconhecidas. */
  linhas: LinhaPlanilha[];
  /** Quantas delas entram no projeto. */
  aceitas: number;
  /** O que falta nas linhas novas e entra com o valor mais comum: “Segmento: Fundamental II”. */
  preenchidos: string[];
  /** O que impede todas as linhas, em geral uma coluna que falta. */
  erros: string[];
  /** As que têm um erro só delas. */
  recusadas: { linha: LinhaPlanilha; erros: string[] }[];
}

const ROTULOS_CARGA: Record<Disciplina["cargaCognitiva"], string> = { alta: "alta", media: "média", baixa: "baixa" };
/** Como as planilhas dizem que a aula não pede um lugar próprio. */
const MODOS_DE_SALA = new Map<string, "sala_base" | "qualquer">([
  ...["sala base", "base", "sala da turma", "sala propria", "propria", "sala fixa", "sala de referencia"]
    .concat("sala de aula", "sala comum", "comum", "sala regular", "regular", "sala normal", "normal")
    .map((nome) => [nome, "sala_base"] as const),
  ...["qualquer sala", "qualquer", "qualquer uma"].map((nome) => [nome, "qualquer"] as const),
]);
const SIM_OU_NAO = new Map([
  ...["sim", "s", "x", "1", "true", "verdadeiro"].map((texto) => [texto, true] as const),
  ...["nao", "n", "0", "false", "falso"].map((texto) => [texto, false] as const),
]);

/** O que há em todas as listas. */
const comuns = (listas: readonly string[][]) =>
  (listas[0] ?? []).filter((item) => listas.every((lista) => lista.includes(item)));
const mesmosItens = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));
const ids = (itens: readonly { id: string }[]) => itens.map(({ id }) => id);

/** O que entrou por padrão em todas as linhas e, do que ficou em branco só em algumas, em quantas. */
function juntarPreenchidos(linhas: readonly Linha[]): string[] {
  const gerais = comuns(linhas.map(({ preenchidos }) => preenchidos));
  const avulsos = linhas.flatMap(({ emBranco }) => emBranco).filter((item) => !gerais.includes(item));
  const porItem = agruparPor(avulsos, (item) => item);
  return [...gerais, ...Array.from(porItem, ([item, { length }]) => `${item} (${contar(length, "linha", "linhas")})`)];
}

/** Um nome se repete por centenas de linhas. */
function lembrar(funcao: (texto: string) => string): (texto: string) => string {
  const prontos = new Map<string, string>();
  return (texto) => {
    const pronto = prontos.get(texto) ?? funcao(texto);
    prontos.set(texto, pronto);
    return pronto;
  };
}

interface Nomeado {
  id: string;
  nome: string;
}

/** Uma cópia do projeto pronta para receber as linhas das categorias que a planilha traz. */
function abrirProjeto(
  partida: ProjetoGrade,
  trazidas: readonly CategoriaImportacao[],
  turnosDasTurmas: readonly string[],
) {
  const projeto = structuredClone(partida);
  const { calendario, entidades, matrizCurricular } = projeto;
  const chave = lembrar(chaveDeNome);
  /** Em um projeto ainda sem turmas, citar um nome já o cadastra, a menos que a planilha traga a lista deles. */
  const novo = entidades.turmas.length === 0;
  const citavel = <T extends Nomeado>(
    tipo: string,
    lista: T[],
    criar: (projeto: ProjetoGrade, nome: string) => T,
    categoria?: CategoriaImportacao,
    porOutroNome: (item: T, nome: string) => boolean = () => false,
  ): Citavel<T> => {
    const cadastra = novo && !(categoria && trazidas.includes(categoria));
    return {
      tipo,
      lista,
      cadastra,
      citar: (nome) => {
        const achado =
          lista.find((item) => chave(item.nome) === chave(nome)) ?? lista.find((item) => porOutroNome(item, nome));
        if (achado || !cadastra || nome.length > 120) return achado;
        const item = criar(projeto, nome);
        lista.push(item);
        return item;
      },
    };
  };

  const turno = citavel("Turno", calendario.turnos, novoTurno, undefined, ({ nome }, outro) => mesmoPeriodo(nome, outro));
  const trazTurnos = novo && turnosDasTurmas.length > 0;
  if (trazTurnos) {
    // Os turnos da planilha entram antes das turmas, no lugar do que o projeto em branco traz.
    calendario.turnos.length = 0;
    turnosDasTurmas.forEach(turno.citar);
  }
  const sala = citavel("Sala", entidades.salas, novaSala, "Salas");
  /** Sem uma lista de salas, cada turma tem a sua. */
  const comSala = (turma: Turma) => {
    if (sala.cadastra && !turma.idSalaBase) criarSalaBase(projeto, turma);
    return turma;
  };
  return {
    projeto,
    novo,
    turno,
    unidade: citavel("Unidade", entidades.unidades, novaUnidade),
    disciplina: citavel(
      "Disciplina",
      entidades.disciplinas,
      novaDisciplina,
      "Disciplinas",
      ({ sigla }, nome) => chave(sigla) === chave(nome),
    ),
    sala,
    comSala,
    turma: citavel("Turma", entidades.turmas, (_, nome) => comSala(novaTurma(projeto, nome)), "Turmas"),
    professor: citavel("Professor", entidades.professores, novoProfessor, "Professores"),
    exigeTurno: trazTurnos || calendario.turnos.length > 1,
    chave,
    /** De cada cadastro que a planilha traz, a linha dele. */
    trazidos: new Map<object, Linha>(),
    /** Os cadastros como estavam antes de a matriz escalar alguém. */
    cadastros: { ...projeto, matrizCurricular: [] },
    /** A aula do projeto que cada linha da matriz atualiza, pelas células dela. */
    aulasDasLinhas: new Map<readonly string[], EventoMatriz>(),
    /** As aulas do projeto que a planilha não traz. */
    aulasSemLinha: new Set(matrizCurricular),
  };
}
type Destino = ReturnType<typeof abrirProjeto>;

/** Quem já está no projeto muda só no que a linha diz. Devolve se o cadastro é novo. */
function lerCadastro<T extends Nomeado>(
  { projeto, chave, trazidos }: Destino,
  linha: Linha,
  lista: T[],
  criar: (projeto: ProjetoGrade, nome: string) => T,
  completar: (base: T, existe: boolean) => T,
): boolean {
  const { texto, erros } = linha;
  const nome = texto("nome");
  const atual = lista.find((item) => chave(item.nome) === chave(nome));
  if (nome === "") erros.push("Informe o nome");
  if (nome.length > 120) erros.push("Nome pode ter até 120 caracteres");
  if (atual && trazidos.has(atual)) erros.push("Nome repetido na planilha");
  const item = completar(atual ?? criar(projeto, nome), atual !== undefined);
  if (erros.length === 0) {
    guardarNaLista(lista, item);
    trazidos.set(item, linha);
  }
  return !atual;
}

function lerDisciplina(destino: Destino, linha: Linha): boolean {
  return lerCadastro(destino, linha, destino.disciplina.lista, novaDisciplina, (base) => ({
    ...base,
    sigla: linha.curto("sigla", base.sigla, 12),
    cargaCognitiva: linha.opcao("cargaCognitiva", base.cargaCognitiva, ROTULOS_CARGA),
    corHex: linha.ler("corHex", base.corHex, (cor) => /^#[0-9a-f]{6}$/i.exec(cor)?.[0], "deve ser como #E6EEFB"),
  }));
}

function lerSala(destino: Destino, linha: Linha): boolean {
  return lerCadastro(destino, linha, destino.sala.lista, novaSala, (base) => ({
    ...base,
    tipo: linha.opcao("tipo", base.tipo, ROTULOS_TIPO_SALA),
    capacidade: linha.inteiro("capacidade", base.capacidade, 1, 1000),
    idUnidade: linha.citarUm("unidade", destino.unidade)?.id ?? base.idUnidade,
  }));
}

/** A sala que só existe por ter sido citada fica na unidade e com os lugares de quem a usa. */
function citarSala({ sala }: Destino, linha: Linha, nome: string, idUnidade: string, alunos: number): Sala | undefined {
  const cadastradas = sala.lista.length;
  const citada = linha.citar(sala, nome);
  if (citada && sala.cadastra) {
    if (sala.lista.length > cadastradas) citada.idUnidade = idUnidade;
    citada.capacidade = Math.min(1000, Math.max(citada.capacidade, alunos));
  }
  return citada;
}

function lerTurma(destino: Destino, linha: Linha): boolean {
  const { texto, erros } = linha;
  return lerCadastro(destino, linha, destino.turma.lista, novaTurma, (propria, existe) => {
    const origem = linha.citarUm("turmaPai", destino.turma);
    // O subgrupo começa igual à turma de que sai.
    const base = origem && !existe ? { ...origem, id: propria.id, nome: propria.nome } : propria;
    const turno = linha.citarUm("turno", destino.turno);
    if (!existe && !origem && texto("turno") === "") {
      if (destino.exigeTurno) erros.push("Informe o turno");
      else linha.preencher("turno", destino.turno.lista[0]!.nome);
    }
    const idUnidade = linha.citarUm("unidade", destino.unidade)?.id ?? base.idUnidade;
    const sala = texto("salaBase")
      ? citarSala(destino, linha, texto("salaBase"), idUnidade, linha.numero("quantidadeAlunos"))
      : destino.sala.lista.find(({ id }) => id === base.idSalaBase);
    const alunos = existe || !sala ? base.quantidadeAlunos : Math.min(base.quantidadeAlunos, sala.capacidade);
    const quantidadeAlunos = linha.inteiro("quantidadeAlunos", alunos, 1, 200);
    if (sala && sala.capacidade < quantidadeAlunos) {
      erros.push(`${sala.nome} tem ${contar(sala.capacidade, "lugar", "lugares")} para ${quantidadeAlunos} alunos`);
    }
    if (sala && sala.idUnidade !== idUnidade) erros.push(`${sala.nome} fica em outra unidade`);
    return destino.comSala({
      ...base,
      serie: linha.curto("serie", base.serie, 80),
      segmento: linha.opcao("segmento", base.segmento, ROTULOS_SEGMENTO),
      idTurno: turno?.id ?? base.idTurno,
      idUnidade,
      quantidadeAlunos,
      ...(sala && { idSalaBase: sala.id }),
      ...(origem && { idTurmaPai: origem.id }),
    });
  });
}

function lerProfessor(destino: Destino, linha: Linha): boolean {
  const { texto, erros, inteiro } = linha;
  return lerCadastro(destino, linha, destino.professor.lista, novoProfessor, (base, existe) => {
    const citadas = ids(linha.citarVarios("disciplinasHabilitadas", destino.disciplina));
    if (!existe && texto("disciplinasHabilitadas") === "") erros.push("Informe ao menos uma disciplina");
    // As que já dá na matriz continuam com ele.
    const naMatriz = destino.projeto.matrizCurricular
      .filter(({ idProfessores }) => idProfessores.includes(base.id))
      .map(({ idDisciplina }) => idDisciplina);
    // Um limite que a planilha não traz acompanha o que ela traz.
    const diarias = Math.max(base.maximoAulasDiarias, linha.numero("maximoAulasConsecutivas"));
    const maximoAulasDiarias = inteiro("maximoAulasDiarias", diarias, 1, 15);
    const maximoSeguidas = Math.min(base.maximoAulasConsecutivas, maximoAulasDiarias);
    const maximoAulasConsecutivas = inteiro("maximoAulasConsecutivas", maximoSeguidas, 1, 15);
    const cargaSemanalMinima = inteiro("cargaSemanalMinima", base.cargaSemanalMinima, 0, 150);
    const maximoSemanal = Math.max(base.cargaSemanalMaxima, cargaSemanalMinima);
    const cargaSemanalMaxima = inteiro("cargaSemanalMaxima", maximoSemanal, 0, 150);
    if (cargaSemanalMinima > cargaSemanalMaxima) erros.push("O mínimo de aulas por semana passa do máximo");
    if (maximoAulasConsecutivas > maximoAulasDiarias) erros.push("As aulas seguidas passam das aulas por dia");
    return {
      ...base,
      disciplinasHabilitadas: citadas.length > 0 ? [...new Set([...citadas, ...naMatriz])] : base.disciplinasHabilitadas,
      cargaSemanalMinima,
      cargaSemanalMaxima,
      maximoAulasDiarias,
      maximoAulasConsecutivas,
      maximoDiasTrabalho: inteiro("maximoDiasTrabalho", base.maximoDiasTrabalho, 1, 7),
    };
  });
}

/** Sala base, qualquer sala, um grupo ou uma sala pelo nome, ou `undefined` quando a linha não diz. */
function lerRequisito(destino: Destino, linha: Linha, turmas: readonly Turma[]): RequisitoSala | undefined {
  const { texto, erros } = linha;
  const { chave, projeto } = destino;
  // Quando a planilha separa o requisito do lugar, “Sala base” vale mesmo com uma sala ao lado.
  const requisito = texto("requisitoSala");
  const escrito = MODOS_DE_SALA.has(normalizarNome(requisito))
    ? requisito
    : texto("sala") || texto("grupoRecursos") || requisito;
  if (escrito === "") return undefined;
  const { gruposRecursos, salas } = projeto.entidades;
  const grupo = gruposRecursos.find(({ nome }) => chave(nome) === chave(escrito));
  if (grupo) return { modo: "grupo_recursos", idGrupoRecursos: grupo.id };
  // O nome comum só vale quando nenhuma sala se chama assim.
  const modo = salas.some(({ nome }) => chave(nome) === chave(escrito))
    ? undefined
    : MODOS_DE_SALA.get(normalizarNome(escrito));
  if (modo) {
    const semBase = turmas.find(({ idSalaBase }) => !idSalaBase);
    if (modo === "sala_base" && semBase) erros.push(`${semBase.nome} não tem sala base`);
    return { modo };
  }
  const alunos = turmas.reduce((total, { quantidadeAlunos }) => total + quantidadeAlunos, 0);
  const sala = citarSala(destino, linha, escrito, turmas[0]!.idUnidade, alunos);
  if (!sala || turmas.every(({ idSalaBase }) => idSalaBase === sala.id)) return { modo: "sala_base" };
  return { modo: "sala_especifica", idSala: sala.id };
}

const lerCitados = (destino: Destino, linha: Linha) => ({
  disciplina: linha.citarUm("disciplina", destino.disciplina),
  turmas: linha.citarVarios("turmas", destino.turma),
  docentes: ids(linha.citarVarios("professores", destino.professor)),
});

/**
 * Guarda os cadastros como estão e dá a cada linha da matriz a aula do projeto que mais se parece com ela. Se
 * a primeira linha levasse a primeira aula, a ordem da planilha trocaria os professores do que já está na grade.
 */
function prepararMatriz(destino: Destino, linhas: readonly Linha[]): void {
  const { projeto, aulasDasLinhas, aulasSemLinha } = destino;
  destino.cadastros = { ...structuredClone(projeto), matrizCurricular: [] };
  if (aulasSemLinha.size === 0) return;
  const pares = linhas.flatMap((linha) => {
    const { disciplina, turmas, docentes } = lerCitados(destino, linha);
    if (!disciplina || turmas.length === 0) return [];
    const sala = lerRequisito(destino, linha, turmas);
    const aulas = linha.inteiro("aulasSemanais", 0, 1, 50);
    return [...aulasSemLinha]
      .filter(({ idDisciplina, idTurmas }) => idDisciplina === disciplina.id && mesmosItens(idTurmas, ids(turmas)))
      .map((evento) => {
        const { modo, idSala, idGrupoRecursos } = evento.requisitoSala;
        const mesmaSala = sala?.modo === modo && sala.idSala === idSala && sala.idGrupoRecursos === idGrupoRecursos;
        // Quem dá a aula pesa mais que a sala, e a sala, mais que a quantidade.
        const semelhanca =
          (mesmosItens(evento.idProfessores, docentes) ? 4 : 0) +
          (mesmaSala ? 2 : 0) +
          (evento.aulasSemanais === aulas ? 1 : 0);
        return { celulas: linha.celulas, evento, semelhanca };
      });
  });
  for (const { celulas, evento } of pares.sort((a, b) => b.semelhanca - a.semelhanca)) {
    if (aulasDasLinhas.has(celulas) || !aulasSemLinha.delete(evento)) continue;
    aulasDasLinhas.set(celulas, evento);
  }
}

function lerEvento(destino: Destino, linha: Linha): boolean {
  const { projeto } = destino;
  const { texto, erros, preencher, inteiro } = linha;
  const { disciplina, turmas, docentes } = lerCitados(destino, linha);
  if (texto("disciplina") === "") erros.push("Informe a disciplina");
  if (texto("turmas") === "") erros.push("Informe ao menos uma turma");
  if (!disciplina || turmas.length === 0) return false;

  const atual = destino.aulasDasLinhas.get(linha.celulas);
  if (!atual && texto("aulasSemanais") === "") erros.push("Informe as aulas por semana");
  const semBase = turmas.find(({ idSalaBase }) => !idSalaBase);
  const inicial = atual ?? proporEvento(destino.cadastros, disciplina.id, semBase ?? turmas[0]);
  const aulasSemanais = inteiro("aulasSemanais", inicial.aulasSemanais, 1, 50);
  const base = acertarEvento(
    { ...inicial, idTurmas: ids(turmas), aulasSemanais },
    projeto.calendario.diasLetivos.length,
  );

  const blocos = texto("padraoBlocos") && (texto("padraoBlocos").match(/\d+/g) ?? []).map(Number);
  if (blocos && (blocos.reduce((soma, b) => soma + b, 0) !== aulasSemanais || blocos.some((b) => b < 1 || b > 3))) {
    erros.push("Blocos deve somar as aulas por semana, com até 3 em cada um");
  }
  // Pedir uma dupla já é pedir que as aulas fiquem juntas.
  const juntas = blocos && blocos.some((bloco) => bloco > 1) && !usaBlocos(base.modoGeminacao);
  const modoGeminacao = linha.opcao("modoGeminacao", juntas ? "preferencial" : base.modoGeminacao, ROTULOS_GEMINACAO);
  const blocosDoModo =
    modoGeminacao === base.modoGeminacao ? base.padraoBlocos : blocosComuns(modoGeminacao, aulasSemanais);
  const requisitoSala = lerRequisito(destino, linha, turmas);
  if (!requisitoSala) preencher("sala", base.requisitoSala.modo === "sala_base" ? "sala base" : "qualquer sala");
  const evento = {
    ...base,
    idProfessores: docentes.length > 0 ? docentes : base.idProfessores,
    modoGeminacao,
    padraoBlocos: blocos || blocosDoModo,
    permiteDividirNoIntervalo: linha.ler(
      "permiteDividirNoIntervalo",
      base.permiteDividirNoIntervalo,
      (escrito) => SIM_OU_NAO.get(normalizarNome(escrito)),
      "deve ser sim ou não",
    ),
    maximoAulasPorDia: inteiro("maximoAulasPorDia", base.maximoAulasPorDia, 1, 15),
    requisitoSala: requisitoSala ?? base.requisitoSala,
  };
  if (docentes.length === 0) {
    preencher("professores", evento.idProfessores.length > 0 ? "o único habilitado" : "a definir", true);
  }
  if (erros.length === 0) guardarEvento(projeto, evento);
  return !atual;
}

const LEITURAS: Record<CategoriaImportacao, (destino: Destino, linha: Linha) => boolean> = {
  Disciplinas: lerDisciplina,
  Salas: lerSala,
  Turmas: lerTurma,
  Professores: lerProfessor,
  Matriz: lerEvento,
};

/** O que ninguém informou não barra o que a planilha pede: limites e turnos crescem até caber a matriz. */
function acomodarAulas({ projeto, novo, trazidos }: Destino, partida: ProjetoGrade): void {
  const { calendario, entidades } = projeto;
  const prontidao = calcularProntidao(projeto);
  const porDia = (aulas: number, dias: number) =>
    Math.min(MAXIMO_TEMPOS, Math.ceil(aulas / Math.min(dias, calendario.diasLetivos.length)));
  const antigos = ids(partida.entidades.professores);
  entidades.professores.forEach((professor, i) => {
    if (antigos.includes(professor.id)) return;
    const { aulasAtribuidas } = prontidao.professores[i]!;
    const linha = trazidos.get(professor);
    if (!linha?.texto("cargaSemanalMaxima")) {
      professor.cargaSemanalMaxima = Math.min(150, Math.max(professor.cargaSemanalMaxima, aulasAtribuidas));
    }
    if (!linha?.texto("maximoAulasDiarias")) {
      const necessarias = porDia(aulasAtribuidas, professor.maximoDiasTrabalho);
      professor.maximoAulasDiarias = Math.max(professor.maximoAulasDiarias, necessarias);
    }
  });
  if (!novo) return;
  entidades.turmas.forEach(({ idTurno }, i) => {
    const turno = calendario.turnos.find(({ id }) => id === idTurno)!;
    while (turno.tempos.length < porDia(prontidao.turmas[i]!.aulasPlanejadas, 7)) {
      const maior = acrescentarTempo(turno.tempos);
      if (!maior.ok) break;
      turno.tempos = maior.tempos;
    }
  });
}

/** Tira do projeto o que não tem linha na planilha. Devolve por que o resto fica. */
function retirarAusentes(
  { projeto, trazidos, aulasSemLinha }: Destino,
  trazidas: readonly CategoriaImportacao[],
  comErro: ReadonlySet<CategoriaImportacao>,
): string[] {
  const ficam: string[] = [];
  // De quem cita para quem é citado, e o subgrupo antes da turma de que sai.
  for (const categoria of [...trazidas].reverse()) {
    if (comErro.has(categoria)) {
      ficam.push(`${categoria}: nada sai enquanto houver linha com erro.`);
    } else if (categoria === "Matriz") {
      projeto.matrizCurricular = projeto.matrizCurricular.filter((evento) => !aulasSemLinha.has(evento));
    } else {
      const cadastro = categoria.toLowerCase() as Lowercase<typeof categoria>;
      for (const item of [...projeto.entidades[cadastro]].reverse()) {
        if (trazidos.has(item)) continue;
        const motivo = porQueNaoExcluir(projeto, cadastro, item.id);
        if (motivo) ficam.push(motivo);
        else excluirDoCadastro(projeto, cadastro, item.id);
      }
    }
  }
  return ficam.reverse();
}

/**
 * O projeto com o que a planilha traz. Quem já está nele muda só no que a linha diz, e a linha com erro fica de
 * fora inteira. Com `soOQueTraz`, sai do projeto o que não tem linha, em cada categoria que a planilha traz.
 */
export function importar(
  partida: ProjetoGrade,
  abas: readonly AbaMapeada[],
  soOQueTraz = false,
): { projeto: ProjetoGrade; leituras: LeituraDaAba[]; ficam: string[] } {
  const leituras = abas.map(({ campos, linhas }): LeituraDaAba => ({
    linhas: linhas.filter(({ celulas }) => campos.some((campo, coluna) => campo && celulas[coluna])),
    aceitas: 0,
    preenchidos: [],
    erros: [],
    recusadas: [],
  }));
  const trazidas = CATEGORIAS.filter((categoria) =>
    abas.some((aba, i) => aba.categoria === categoria && leituras[i]!.linhas.length > 0),
  );
  const turnosDasTurmas = abas.flatMap(({ categoria, campos, linhas }) =>
    categoria === "Turmas" ? linhas.flatMap(({ celulas }) => celulas[campos.indexOf("turno")] || []) : [],
  );
  const destino = abrirProjeto(partida, trazidas, turnosDasTurmas);
  const { projeto, novo } = destino;
  const { calendario, entidades } = projeto;
  const listas: unknown[][] = [calendario.turnos, ...Object.values(entidades)];

  const comErro = new Set<CategoriaImportacao>();
  for (const categoria of trazidas) {
    const abrir = ({ campos }: AbaMapeada, { celulas }: LinhaPlanilha) => abrirLinha(categoria, campos, celulas);
    if (categoria === "Matriz") {
      const daMatriz = (aba: AbaMapeada, i: number) =>
        aba.categoria === categoria ? leituras[i]!.linhas.map((linha) => abrir(aba, linha)) : [];
      prepararMatriz(destino, abas.flatMap(daMatriz));
    }
    abas.forEach((aba, i) => {
      if (aba.categoria !== categoria) return;
      const leitura = leituras[i]!;
      /** A linha com erro fica de fora com tudo o que cadastraria só por citar. */
      const receber = (daPlanilha: LinhaPlanilha) => {
        const tamanhos = listas.map(({ length }) => length);
        const linha = abrir(aba, daPlanilha);
        const entra = LEITURAS[categoria](destino, linha);
        if (linha.erros.length > 0) listas.forEach((lista, l) => (lista.length = tamanhos[l]!));
        return { ...linha, erros: [...new Set(linha.erros)], entra };
      };
      const primeira = leitura.linhas.map(receber);
      // Um subgrupo pode vir antes da turma de que sai.
      const lidas = primeira.map((lida, l) => (lida.erros.length > 0 ? receber(leitura.linhas[l]!) : lida));
      const aceitas = lidas.filter(({ erros }) => erros.length === 0);
      leitura.aceitas = aceitas.length;
      leitura.preenchidos = juntarPreenchidos(aceitas.filter(({ entra }) => entra));
      leitura.erros = lidas.length > 1 ? comuns(lidas.map(({ erros }) => erros)) : [];
      leitura.recusadas = lidas
        .map(({ erros }, l) => ({
          linha: leitura.linhas[l]!,
          erros: erros.filter((erro) => !leitura.erros.includes(erro)),
        }))
        .filter(({ erros }) => erros.length > 0);
      if (leitura.aceitas < lidas.length) comErro.add(categoria);
    });
  }

  if (novo) completarCadastros(projeto);
  acomodarAulas(destino, partida);
  if (novo) {
    calendario.turnos = calendario.turnos.filter(({ id }) => entidades.turmas.some(({ idTurno }) => idTurno === id));
    entidades.unidades = entidades.unidades.filter(({ id }) =>
      [...entidades.salas, ...entidades.turmas].some(({ idUnidade }) => idUnidade === id),
    );
  }
  return { projeto, leituras, ficam: soOQueTraz ? retirarAusentes(destino, trazidas, comErro) : [] };
}

const LISTAS: readonly [singular: string, plural: string, lista: (projeto: ProjetoGrade) => readonly { id: string }[]][] = [
  ["turno", "turnos", ({ calendario }) => calendario.turnos],
  ["unidade", "unidades", ({ entidades }) => entidades.unidades],
  ["disciplina", "disciplinas", ({ entidades }) => entidades.disciplinas],
  ["sala", "salas", ({ entidades }) => entidades.salas],
  ["turma", "turmas", ({ entidades }) => entidades.turmas],
  ["professor", "professores", ({ entidades }) => entidades.professores],
  ["evento na matriz", "eventos na matriz", ({ matrizCurricular }) => matrizCurricular],
];

/** O que entra, muda e sai de um projeto para o outro, sem o que não acontece: `["Entram", "3 turmas e 1 sala"]`. */
export function resumirMudancas(antes: ProjetoGrade | null, depois: ProjetoGrade): [verbo: string, itens: string][] {
  type Projeto = ProjetoGrade | null;
  const descrever = (de: Projeto, para: Projeto, conta: (item: object, outro?: object) => boolean) =>
    enumerar(
      LISTAS.flatMap(([singular, plural, lista]) => {
        const outros = new Map(para && lista(para).map((item) => [item.id, item]));
        const quantidade = (de ? lista(de) : []).filter((item) => conta(item, outros.get(item.id))).length;
        return quantidade > 0 ? [contar(quantidade, singular, plural)] : [];
      }),
    );
  const mudou = (item: object, antigo?: object) => !!antigo && JSON.stringify(item) !== JSON.stringify(antigo);
  const efeitos: [verbo: string, itens: string][] = [
    ["Entram", descrever(depois, antes, (_, antigo) => !antigo)],
    ["Mudam", descrever(depois, antes, mudou)],
    ["Saem", descrever(antes, depois, (_, novo) => !novo)],
  ];
  return efeitos.filter(([, itens]) => itens !== "");
}

/**
 * O que a importação fará, para se conferir antes: o que entra, muda e sai, o que isso solta da grade e o que
 * ainda a impede. O projeto vai como saiu da planilha, e quem o grava o confere de novo.
 */
export function preverImportacao(
  existente: ProjetoGrade | null,
  emBranco: ProjetoGrade,
  abas: readonly AbaMapeada[],
  soOQueTraz: boolean,
) {
  const { projeto, leituras, ficam } = importar(existente ?? emBranco, abas, existente !== null && soOQueTraz);
  const mudancas = resumirMudancas(existente, projeto);
  const conferencia = conferirProjeto(projeto);
  let impedimento = conferencia.ok ? null : conferencia.motivo;
  if (mudancas.length === 0) impedimento = "O projeto já tem tudo o que a planilha traz.";
  if (leituras.every(({ aceitas }) => aceitas === 0)) {
    impedimento = "Nenhuma linha entra ainda. Confira o que cada aba traz.";
  }
  return { projeto, leituras, ficam, mudancas, avisos: conferencia.ok ? conferencia.avisos : [], impedimento };
}
