// O que cada aba da planilha pode trazer e os nomes que as escolas dão às colunas.
import { normalizarTexto } from "../utilidades";

interface CampoDaPlanilha {
  campo: string;
  /** O mesmo nome que o campo tem na tela do cadastro. */
  rotulo: string;
  sinonimos: readonly string[];
  /** Só completa outro campo e, por isso, não ajuda a reconhecer o cabeçalho. */
  auxiliar?: true;
}

/** Na ordem em que são importadas: cada categoria só cita as anteriores. */
export const CAMPOS_POR_CATEGORIA = {
  Disciplinas: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["disciplina", "nome da disciplina", "matéria", "componente curricular", "componente"] },
    { campo: "sigla", rotulo: "Sigla", sinonimos: ["abreviação", "abreviatura", "código", "abrev"] },
    { campo: "cargaCognitiva", rotulo: "Carga cognitiva", sinonimos: ["carga", "complexidade", "esforço cognitivo"] },
    { campo: "corHex", rotulo: "Cor", sinonimos: ["cor hex", "hex", "cor da disciplina"] },
  ],
  Salas: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["sala", "nome da sala", "espaço", "ambiente"] },
    { campo: "tipo", rotulo: "Tipo", sinonimos: ["tipo de sala", "categoria da sala"] },
    { campo: "capacidade", rotulo: "Lugares", sinonimos: ["capacidade", "lotação", "vagas", "capacidade de alunos"] },
    { campo: "unidade", rotulo: "Unidade", sinonimos: ["campus", "prédio", "escola", "local"] },
  ],
  Turmas: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["turma", "nome da turma", "classe"] },
    { campo: "serie", rotulo: "Série", sinonimos: ["ano", "ano escolar", "série escolar", "nível"] },
    { campo: "segmento", rotulo: "Segmento", sinonimos: ["etapa", "etapa de ensino", "modalidade"] },
    { campo: "turno", rotulo: "Turno", sinonimos: ["período", "horário de funcionamento"] },
    { campo: "unidade", rotulo: "Unidade", sinonimos: ["campus", "prédio", "escola"] },
    { campo: "quantidadeAlunos", rotulo: "Alunos", sinonimos: ["quantidade de alunos", "qtd alunos", "número de alunos", "matrículas"] },
    { campo: "salaBase", rotulo: "Sala base", sinonimos: ["sala de referência", "sala fixa", "sala"] },
    { campo: "turmaPai", rotulo: "Subgrupo de", sinonimos: ["turma pai", "turma de origem", "pai", "turma principal"] },
  ],
  Professores: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["professor", "nome do professor", "docente", "professora"] },
    { campo: "disciplinasHabilitadas", rotulo: "Disciplinas", sinonimos: ["disciplina", "disciplinas habilitadas", "matéria", "matérias", "habilitações", "componentes habilitados"] },
    { campo: "cargaSemanalMinima", rotulo: "Mínimo de aulas por semana", sinonimos: ["mínima", "mínimo", "min"] },
    { campo: "cargaSemanalMaxima", rotulo: "Máximo de aulas por semana", sinonimos: ["carga semanal máxima", "carga máxima", "carga horária", "máximo semanal", "carga max", "ch"] },
    { campo: "maximoAulasDiarias", rotulo: "Aulas por dia", sinonimos: ["máximo de aulas diárias", "máximo aulas diárias", "limite diário"] },
    { campo: "maximoAulasConsecutivas", rotulo: "Aulas seguidas", sinonimos: ["máximo de aulas consecutivas", "aulas consecutivas", "máximo consecutivas", "consecutivas"] },
    { campo: "maximoDiasTrabalho", rotulo: "Dias por semana", sinonimos: ["máximo de dias de trabalho", "máximo dias de trabalho", "dias de trabalho"] },
  ],
  Matriz: [
    { campo: "disciplina", rotulo: "Disciplina", sinonimos: ["matéria", "componente curricular", "componente"] },
    { campo: "turmas", rotulo: "Turmas", sinonimos: ["turma", "classes", "classe"] },
    { campo: "professores", rotulo: "Professores", sinonimos: ["professor", "docentes", "docente"] },
    { campo: "aulasSemanais", rotulo: "Aulas por semana", sinonimos: ["aulas semanais", "carga horária", "carga semanal", "aulas", "ch"] },
    { campo: "sala", rotulo: "Sala", sinonimos: ["sala específica"] },
    { campo: "modoGeminacao", rotulo: "Aulas geminadas", sinonimos: ["modo de geminação", "geminação", "modo geminação", "agrupamento geminado"] },
    { campo: "padraoBlocos", rotulo: "Blocos", sinonimos: ["padrão de blocos", "agrupamento", "formato dos blocos"] },
    { campo: "permiteDividirNoIntervalo", rotulo: "Pode dividir bloco no intervalo", sinonimos: ["permite dividir no intervalo", "dividir no intervalo", "permite intervalo", "pode dividir"] },
    { campo: "maximoAulasPorDia", rotulo: "Máximo por dia", sinonimos: ["máximo de aulas por dia", "máximo aulas por dia", "limite diário"] },
    // A coluna Turmas basta. Estas duas a completam em planilhas que separam a série da letra.
    { campo: "serie", rotulo: "Série", sinonimos: ["ano", "ano escolar", "série escolar"], auxiliar: true },
    { campo: "turno", rotulo: "Turno", sinonimos: [], auxiliar: true },
    // A coluna Sala basta. Estas duas dizem o mesmo em planilhas que separam o requisito do lugar.
    { campo: "requisitoSala", rotulo: "Requisito de sala", sinonimos: ["requisito sala", "tipo de sala necessário", "modo de sala"] },
    { campo: "grupoRecursos", rotulo: "Grupo de salas", sinonimos: ["grupo de recursos", "grupo", "pool de salas", "laboratório grupo"] },
  ],
} as const satisfies Record<string, readonly CampoDaPlanilha[]>;

export type CategoriaImportacao = keyof typeof CAMPOS_POR_CATEGORIA;
export type CampoImportado = (typeof CAMPOS_POR_CATEGORIA)[CategoriaImportacao][number]["campo"];
export const CATEGORIAS = Object.keys(CAMPOS_POR_CATEGORIA) as CategoriaImportacao[];

/** Sem uma coluna reconhecida, o nome da aba ainda diz o que ela traz. */
const PISTAS_NO_NOME: Record<CategoriaImportacao, RegExp> = {
  Disciplinas: /disciplina|materia|componente/,
  Salas: /sala|espaco|recurso/,
  Turmas: /turma|classe/,
  Professores: /professor|docente/,
  Matriz: /matriz|evento|aula/,
};

export interface MapeamentoAba {
  /** O que a aba traz, ou `null` quando ela fica de fora. */
  categoria: CategoriaImportacao | null;
  /** O campo de cada coluna, na ordem do cabeçalho. */
  campos: (CampoImportado | null)[];
}

/** Só letras e números: “Nº de alunos” e “fundamental_2” viram “n de alunos” e “fundamental 2”. */
export function normalizarNome(texto: string): string {
  return normalizarTexto(normalizarTexto(texto).replace(/[^a-z0-9]+/g, " "));
}

const CAMPOS = new Map(
  CATEGORIAS.map((categoria) => [
    categoria,
    (CAMPOS_POR_CATEGORIA[categoria] as readonly CampoDaPlanilha[]).map(({ campo, rotulo, sinonimos, auxiliar }) => ({
      campo: campo as CampoImportado,
      nomes: [campo, rotulo, ...sinonimos].map(normalizarNome),
      auxiliar,
    })),
  ]),
);

/** Acompanhadas, estas palavras dizem outra coisa: “Carga horária” não é a cognitiva, nem “Ano letivo” a série. */
const SO_SOZINHAS = ["carga", "ano", "nivel", "pai"];

/** Um campo por coluna: primeiro quem tem o nome exato, depois quem o contém, como “Nome completo”. */
export function mapearColunas(cabecalhos: readonly string[], categoria: CategoriaImportacao | null): MapeamentoAba {
  const colunas = cabecalhos.map(normalizarNome);
  const campos: (CampoImportado | null)[] = colunas.map(() => null);
  const casar = (combina: (coluna: string, nome: string) => boolean) => {
    for (const { campo, nomes } of (categoria && CAMPOS.get(categoria)) ?? []) {
      if (campos.includes(campo)) continue;
      const posicao = colunas.findIndex((coluna, i) => !campos[i] && nomes.some((nome) => combina(coluna, nome)));
      if (posicao >= 0) campos[posicao] = campo;
    }
  };
  casar((coluna, nome) => coluna === nome);
  casar((coluna, nome) => !SO_SOZINHAS.includes(nome) && ` ${coluna} `.includes(` ${nome} `));
  return { categoria, campos };
}

/** A categoria com mais colunas reconhecidas. O nome da aba desempata e, sozinho, também basta. */
export function mapearAba<T extends { nome: string; cabecalhos: readonly string[] }>(aba: T): T & MapeamentoAba {
  const { nome, cabecalhos } = aba;
  // “Nome” serve a quatro categorias e, por isso, não diz qual é.
  const proprios = cabecalhos.map((cabecalho) => normalizarNome(cabecalho).replace(/\bnome\b/, ""));
  const candidatas = CATEGORIAS.map((categoria) => {
    // Sem turmas não há matriz, e sem nome não há cadastro: “Professor, Disciplina, Carga horária” são professores.
    const possivel = mapearColunas(cabecalhos, categoria).campos.includes(categoria === "Matriz" ? "turmas" : "nome");
    const reconhecidas = mapearColunas(proprios, categoria).campos.filter(Boolean).length;
    const pista = PISTAS_NO_NOME[categoria].test(normalizarNome(nome)) ? 0.5 : 0;
    return { categoria, pontos: possivel ? reconhecidas + pista : 0 };
  });
  const melhor = candidatas.reduce((a, b) => (b.pontos > a.pontos ? b : a));
  return { ...aba, ...mapearColunas(cabecalhos, melhor.pontos > 0 ? melhor.categoria : null) };
}

/** Quantas colunas têm exatamente um nome conhecido, na categoria em que mais delas têm. */
export function contarColunasReconhecidas(cabecalhos: readonly string[]): number {
  const colunas = cabecalhos.map(normalizarNome);
  const contagens = Array.from(
    CAMPOS.values(),
    (campos) =>
      campos.filter(({ nomes, auxiliar }) => !auxiliar && nomes.some((nome) => colunas.includes(nome))).length,
  );
  return Math.max(...contagens);
}
