// Operações puras de cadastro. As que criam devolvem só o que entra de novo, para a tela poder mostrar antes de
// gravar; as que mudam o que já existe alteram o rascunho recebido.
import type { Turno } from "../contratos/calendario";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Disciplina, Professor, Sala, Turma, Unidade } from "../contratos/entidades";
import { temposDoPeriodo } from "./calendario";
import { chaveSlot } from "./gradeBlocos";
import { proximaCorDisciplina } from "./identidade";
import type { SlotGrade } from "./tipos";
import { enumerar, gerarId, normalizarTexto } from "./utilidades";

export type Cadastro = "disciplinas" | "turmas" | "salas" | "gruposRecursos" | "professores";
export type StatusDisponibilidade = Professor["disponibilidade"][number]["status"];

export const ROTULOS_TIPO_SALA: Record<Sala["tipo"], string> = {
  regular: "Sala regular",
  laboratorio: "Laboratório",
  quadra: "Quadra",
  auditorio: "Auditório",
  outro: "Outro espaço",
};

export const ROTULOS_SEGMENTO: Record<Turma["segmento"], string> = {
  fundamental_1: "Fundamental I",
  fundamental_2: "Fundamental II",
  medio: "Ensino Médio",
  medio_integral: "Médio Integral",
  eja: "EJA",
};

const identificar = (prefixo: string, nome: string, lista: readonly { id: string }[]) => ({
  id: gerarId(`${prefixo}_${nome}`, lista.map(({ id }) => id)),
  nome,
});

// Cadastros novos, com os valores mais comuns no lugar do que ainda não se sabe.

export function novoTurno({ calendario: { turnos } }: ProjetoGrade, nome: string): Turno {
  return { ...identificar("turno", nome, turnos), tempos: temposDoPeriodo(nome, turnos) };
}

export function novaUnidade({ entidades }: ProjetoGrade, nome: string): Unidade {
  return { ...identificar("unidade", nome, entidades.unidades), deslocamentosMinutos: {} };
}

export function novaDisciplina({ entidades: { disciplinas } }: ProjetoGrade, nome: string): Disciplina {
  return {
    ...identificar("disc", nome, disciplinas),
    sigla: sugerirSigla(nome, disciplinas.map(({ sigla }) => sigla)),
    corHex: proximaCorDisciplina(disciplinas.map(({ corHex }) => corHex)),
    cargaCognitiva: "media",
  };
}

export function novaSala({ entidades: { salas, unidades } }: ProjetoGrade, nome: string): Sala {
  return {
    ...identificar("sala", nome, salas),
    idUnidade: unidades[0]!.id,
    capacidade: 30,
    tipo: "regular",
    disciplinasExclusivas: [],
  };
}

/** O que vem antes da letra: “6º Ano A” é do “6º Ano”. */
export const serieDaTurma = (nome: string): string | undefined => /^(.*[\sº°\d])\p{L}$/u.exec(nome)?.[1]?.trim();

/** Quem cadastra turmas costuma cadastrar várias parecidas: o segmento vem da última. */
export function novaTurma({ calendario, entidades: { turmas, unidades } }: ProjetoGrade, nome: string): Turma {
  return {
    ...identificar("turma", nome, turmas),
    serie: (serieDaTurma(nome) ?? nome.trim()).slice(0, 80),
    segmento: turmas.at(-1)?.segmento ?? "fundamental_2",
    idTurno: calendario.turnos[0]!.id,
    idUnidade: unidades[0]!.id,
    quantidadeAlunos: 30,
  };
}

export function novoProfessor({ entidades: { professores } }: ProjetoGrade, nome: string): Professor {
  return {
    ...identificar("prof", nome, professores),
    disciplinasHabilitadas: [],
    cargaSemanalMinima: 0,
    cargaSemanalMaxima: 20,
    maximoAulasDiarias: 5,
    maximoAulasConsecutivas: 5,
    maximoDiasTrabalho: 5,
    disponibilidade: [],
  };
}

/** Põe o item no lugar do que tem o mesmo identificador ou, se for novo, no fim da lista. */
export function guardarNaLista<T extends { id: string }>(lista: T[], item: T): void {
  const posicao = lista.findIndex(({ id }) => id === item.id);
  if (posicao < 0) lista.push(item);
  else lista[posicao] = item;
}

/** Onde o item ainda é usado, em uma frase, ou `null` quando ele pode sair do cadastro. */
export function porQueNaoExcluir(projeto: ProjetoGrade, cadastro: Cadastro, id: string): string | null {
  const { matrizCurricular, entidades } = projeto;
  const { turmas, salas, professores, gruposRecursos } = entidades;
  const item = entidades[cadastro].find((candidato) => candidato.id === id);
  if (!item) return null;
  const usos = [
    matrizCurricular.some(
      ({ idDisciplina, idTurmas, idProfessores, requisitoSala: { idSala, idGrupoRecursos } }) =>
        ({
          disciplinas: idDisciplina === id,
          turmas: idTurmas.includes(id),
          professores: idProfessores.includes(id),
          salas: idSala === id,
          gruposRecursos: idGrupoRecursos === id,
        })[cadastro],
    ) && "na matriz curricular",
    cadastro === "disciplinas" &&
      professores.some((professor) => professor.disciplinasHabilitadas.includes(id)) &&
      "em professores",
    cadastro === "turmas" && turmas.some((turma) => turma.idTurmaPai === id) && "em subgrupos",
    cadastro === "salas" && turmas.some((turma) => turma.idSalaBase === id) && "em turmas",
    cadastro === "salas" && gruposRecursos.some((grupo) => grupo.idsSalas.includes(id)) && "em grupos de salas",
  ].filter((uso) => uso !== false);
  if (usos.length > 0) return `${item.nome} está em uso ${enumerar(usos)}.`;
  return cadastro === "salas" && salas.length === 1 ? "O cadastro precisa manter ao menos uma sala." : null;
}

export function excluirDoCadastro({ entidades }: ProjetoGrade, cadastro: Cadastro, id: string): void {
  const lista: { id: string }[] = entidades[cadastro];
  const posicao = lista.findIndex((item) => item.id === id);
  if (posicao < 0) return;
  lista.splice(posicao, 1);
  if (cadastro !== "disciplinas") return;
  // O contrato guarda na sala as disciplinas exclusivas dela e exige que todas existam.
  for (const sala of entidades.salas) {
    sala.disciplinasExclusivas = sala.disciplinasExclusivas.filter((exclusiva) => exclusiva !== id);
  }
}

/** Nomes digitados em um campo só (“A, B, C”), sem vazios nem repetidos. */
export function separarNomes(texto: string): string[] {
  const porChave = new Map(
    texto.split(/[,;\n]/).map((nome) => [normalizarTexto(nome), nome.trim()] as const),
  );
  porChave.delete("");
  return [...porChave.values()];
}

/** Itens com identificador próprio, sem os que repetem um nome já cadastrado. */
function comIdentificador<T extends { nome: string }>(
  prefixo: string,
  cadastrados: readonly { id: string; nome: string }[],
  candidatos: readonly T[],
): (T & { id: string })[] {
  const ids = new Set(cadastrados.map((item) => item.id));
  const nomes = new Set(cadastrados.map((item) => normalizarTexto(item.nome)));
  return candidatos
    .filter((item) => !nomes.has(normalizarTexto(item.nome)))
    .map((item) => {
      const id = gerarId(`${prefixo}_${item.nome}`, ids);
      ids.add(id);
      return { ...item, id };
    });
}

export function novasTurmas(
  { entidades }: ProjetoGrade,
  modelo: Omit<Turma, "id" | "nome">,
  letras: string,
): Turma[] {
  // “A/B/C” também é uma lista de letras. Já num nome a barra é parte dele: “Inglês/Espanhol”.
  const nomes = separarNomes(letras.replaceAll("/", ",")).map((letra) => `${modelo.serie} ${letra.toLocaleUpperCase("pt-BR")}`);
  return comIdentificador("turma", entidades.turmas, nomes.map((nome) => ({ ...modelo, nome })));
}

/** Subgrupos da turma, com o turno, a unidade e a sala base dela. */
export function novosSubgrupos({ entidades }: ProjetoGrade, turma: Turma, nomes: string): Turma[] {
  return comIdentificador(
    "subgrupo",
    entidades.turmas,
    separarNomes(nomes).map((nome) => ({ ...turma, nome: `${turma.nome} — ${nome}`, idTurmaPai: turma.id })),
  );
}

/** Turmas sem sala base, ou com uma que não serve: de outra unidade ou pequena demais. */
export function turmasSemSalaBaseValida({ entidades }: ProjetoGrade): Turma[] {
  const salas = new Map(entidades.salas.map((sala) => [sala.id, sala]));
  return entidades.turmas.filter((turma) => {
    const sala = turma.idSalaBase ? salas.get(turma.idSalaBase) : undefined;
    return !sala || sala.idUnidade !== turma.idUnidade || sala.capacidade < turma.quantidadeAlunos;
  });
}

/** Cadastra uma sala só da turma. */
export function criarSalaBase(rascunho: ProjetoGrade, turma: Turma): void {
  const sala = novaSala(rascunho, `Sala ${turma.nome}`);
  sala.idUnidade = turma.idUnidade;
  sala.capacidade = Math.max(sala.capacidade, turma.quantidadeAlunos);
  rascunho.entidades.salas.push(sala);
  turma.idSalaBase = sala.id;
}

export function criarSalasBase(rascunho: ProjetoGrade): void {
  for (const turma of turmasSemSalaBaseValida(rascunho)) criarSalaBase(rascunho, turma);
}

const PALAVRAS_DE_LIGACAO = new Set(["a", "as", "o", "os", "e", "em", "de", "da", "das", "do", "dos", "para"]);

/** Sigla como a escola costuma abreviar: Matemática vira MAT, e Língua Portuguesa vira LP. Repetida, ganha número. */
export function sugerirSigla(nome: string, usadas: readonly string[] = []): string {
  const palavras = normalizarTexto(nome)
    .split(/[^a-z0-9]+/)
    .filter((palavra) => palavra !== "" && !PALAVRAS_DE_LIGACAO.has(palavra));
  const iniciais = palavras.length > 1 ? palavras.map((palavra) => palavra[0]).join("") : (palavras[0] ?? nome.trim()).slice(0, 3);
  const base = iniciais.slice(0, 10).toUpperCase();
  let sigla = base;
  for (let numero = 2; sigla !== "" && usadas.includes(sigla); numero++) sigla = `${base}${numero}`;
  return sigla;
}

/** As disciplinas mais comuns, pela sigla. */
export const CATALOGO = {
  LP: { nome: "Língua Portuguesa", cargaCognitiva: "alta" },
  MAT: { nome: "Matemática", cargaCognitiva: "alta" },
  CIE: { nome: "Ciências", cargaCognitiva: "media" },
  BIO: { nome: "Biologia", cargaCognitiva: "media" },
  FIS: { nome: "Física", cargaCognitiva: "alta" },
  QUI: { nome: "Química", cargaCognitiva: "alta" },
  HIS: { nome: "História", cargaCognitiva: "media" },
  GEO: { nome: "Geografia", cargaCognitiva: "media" },
  FIL: { nome: "Filosofia", cargaCognitiva: "media" },
  SOC: { nome: "Sociologia", cargaCognitiva: "media" },
  ING: { nome: "Língua Inglesa", cargaCognitiva: "media" },
  ART: { nome: "Arte", cargaCognitiva: "baixa" },
  EF: { nome: "Educação Física", cargaCognitiva: "baixa" },
  PV: { nome: "Projeto de Vida", cargaCognitiva: "media" },
  MT: { nome: "Mundo do Trabalho", cargaCognitiva: "media" },
  BTP: { nome: "Base Técnica e Profissional", cargaCognitiva: "alta" },
  EMP: { nome: "Empreendedorismo", cargaCognitiva: "media" },
} as const satisfies Record<string, Pick<Disciplina, "nome" | "cargaCognitiva">>;

export type SiglaPadrao = keyof typeof CATALOGO;

export const CONJUNTOS_DE_DISCIPLINAS: Record<
  "fundamental" | "medio" | "tecnico",
  { rotulo: string; siglas: readonly SiglaPadrao[] }
> = {
  fundamental: {
    rotulo: "Ensino Fundamental (BNCC)",
    siglas: ["LP", "MAT", "CIE", "HIS", "GEO", "ING", "ART", "EF"],
  },
  medio: {
    rotulo: "Ensino Médio (BNCC)",
    siglas: ["LP", "MAT", "BIO", "FIS", "QUI", "HIS", "GEO", "FIL", "SOC", "ING", "ART", "EF"],
  },
  tecnico: { rotulo: "Base técnica e eletivas", siglas: ["PV", "MT", "BTP", "EMP"] },
};

/** As disciplinas do catálogo que ainda não estão no projeto, cada uma com a sua cor. */
export function novasDisciplinasPadrao({ entidades }: ProjetoGrade, siglas: readonly SiglaPadrao[]): Disciplina[] {
  const cadastradas = new Set(entidades.disciplinas.map((disciplina) => normalizarTexto(disciplina.sigla)));
  const cores = entidades.disciplinas.map((disciplina) => disciplina.corHex);
  const candidatas = siglas
    .filter((sigla) => !cadastradas.has(normalizarTexto(sigla)))
    .map((sigla) => ({ ...CATALOGO[sigla], sigla }));
  return comIdentificador("disc", entidades.disciplinas, candidatas).map((disciplina) => {
    const corHex = proximaCorDisciplina(cores);
    cores.push(corHex);
    return { ...disciplina, corHex };
  });
}

/** Marca os horários do professor. “Disponível” é o comum, e por isso não ocupa lugar no cadastro. */
export function marcarDisponibilidade(
  professor: Professor,
  horarios: readonly Omit<SlotGrade, "idSala">[],
  status: StatusDisponibilidade,
): void {
  const marcados = new Set(horarios.map(chaveSlot));
  professor.disponibilidade = [
    ...professor.disponibilidade.filter((item) => !marcados.has(chaveSlot(item))),
    ...(status === "disponivel" ? [] : horarios.map((horario) => ({ ...horario, status }))),
  ].sort((a, b) => a.dia - b.dia || a.idTurno.localeCompare(b.idTurno) || a.indiceTempo - b.indiceTempo);
}
