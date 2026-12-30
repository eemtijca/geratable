// Operações puras de cadastro. As que criam devolvem só o que entra de novo, para a tela poder mostrar antes de
// gravar; as que mudam o que já existe alteram o rascunho recebido.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Disciplina, Professor, Sala, Turma } from "../contratos/entidades";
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
  lista.splice(lista.findIndex((item) => item.id === id), 1);
  if (cadastro !== "disciplinas") return;
  // O contrato guarda na sala as disciplinas exclusivas dela e exige que todas existam.
  for (const sala of entidades.salas) {
    sala.disciplinasExclusivas = sala.disciplinasExclusivas.filter((exclusiva) => exclusiva !== id);
  }
}

/** Nomes digitados em um campo só (“A, B, C”), sem vazios nem repetidos. */
export function separarNomes(texto: string): string[] {
  const porChave = new Map(
    texto.split(/[,;/\n]/).map((nome) => [normalizarTexto(nome), nome.trim()] as const),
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
  const nomes = separarNomes(letras).map((letra) => `${modelo.serie} ${letra.toLocaleUpperCase("pt-BR")}`);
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

export function criarSalasBase(rascunho: ProjetoGrade): void {
  const { salas } = rascunho.entidades;
  for (const turma of turmasSemSalaBaseValida(rascunho)) {
    const id = gerarId(`sala_${turma.nome}`, salas.map((sala) => sala.id));
    salas.push({
      id,
      nome: `Sala ${turma.nome}`,
      idUnidade: turma.idUnidade,
      capacidade: Math.max(30, turma.quantidadeAlunos),
      tipo: "regular",
      disciplinasExclusivas: [],
    });
    turma.idSalaBase = id;
  }
}

const PALAVRAS_DE_LIGACAO = new Set(["a", "as", "o", "os", "e", "em", "de", "da", "das", "do", "dos", "para"]);

/** Sigla como a escola costuma abreviar: Matemática vira MAT, e Língua Portuguesa vira LP. */
export function sugerirSigla(nome: string): string {
  const palavras = normalizarTexto(nome)
    .split(/[^a-z0-9]+/)
    .filter((palavra) => palavra !== "" && !PALAVRAS_DE_LIGACAO.has(palavra));
  const sigla = palavras.length > 1 ? palavras.map((palavra) => palavra[0]).join("") : (palavras[0] ?? "").slice(0, 3);
  return sigla.slice(0, 12).toUpperCase();
}

type DisciplinaPadrao = readonly [nome: string, sigla: string, carga: Disciplina["cargaCognitiva"]];

const HUMANAS_E_LINGUAGENS: readonly DisciplinaPadrao[] = [
  ["História", "HIS", "media"],
  ["Geografia", "GEO", "media"],
  ["Língua Inglesa", "ING", "media"],
  ["Arte", "ART", "baixa"],
  ["Educação Física", "EF", "baixa"],
];

export const CONJUNTOS_DE_DISCIPLINAS = {
  fundamental: {
    rotulo: "Ensino Fundamental (BNCC)",
    disciplinas: [
      ["Língua Portuguesa", "LP", "alta"],
      ["Matemática", "MAT", "alta"],
      ["Ciências", "CIE", "media"],
      ...HUMANAS_E_LINGUAGENS,
    ],
  },
  medio: {
    rotulo: "Ensino Médio (BNCC)",
    disciplinas: [
      ["Língua Portuguesa", "LP", "alta"],
      ["Matemática", "MAT", "alta"],
      ["Biologia", "BIO", "media"],
      ["Física", "FIS", "alta"],
      ["Química", "QUI", "alta"],
      ["Filosofia", "FIL", "media"],
      ["Sociologia", "SOC", "media"],
      ...HUMANAS_E_LINGUAGENS,
    ],
  },
  tecnico: {
    rotulo: "Base técnica e eletivas",
    disciplinas: [
      ["Projeto de Vida", "PV", "media"],
      ["Mundo do Trabalho", "MT", "media"],
      ["Base Técnica e Profissional", "BTP", "alta"],
      ["Empreendedorismo", "EMP", "media"],
    ],
  },
} satisfies Record<string, { rotulo: string; disciplinas: readonly DisciplinaPadrao[] }>;

export type ConjuntoDeDisciplinas = keyof typeof CONJUNTOS_DE_DISCIPLINAS;

export function novasDisciplinasPadrao({ entidades }: ProjetoGrade, conjunto: ConjuntoDeDisciplinas): Disciplina[] {
  const siglas = new Set(entidades.disciplinas.map((disciplina) => normalizarTexto(disciplina.sigla)));
  const cores = entidades.disciplinas.map((disciplina) => disciplina.corHex);
  const catalogo: readonly DisciplinaPadrao[] = CONJUNTOS_DE_DISCIPLINAS[conjunto].disciplinas;
  const candidatas = catalogo
    .filter(([, sigla]) => !siglas.has(normalizarTexto(sigla)))
    .map(([nome, sigla, cargaCognitiva]) => ({ nome, sigla, cargaCognitiva }));
  return comIdentificador("disc", entidades.disciplinas, candidatas).map((disciplina) => {
    const { corHex } = proximaCorDisciplina(cores);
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
