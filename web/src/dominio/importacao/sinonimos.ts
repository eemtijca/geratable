// Dicionário de sinonimos escolares brasileiros para mapeamento automático de colunas.
import { normalizarTexto } from "../utilidades";
import type { CategoriaImportacao, ColunaMapeada, MapeamentoAba } from "./tipos";

export const CAMPOS_POR_CATEGORIA: Record<Exclude<CategoriaImportacao, "Exemplos">, { campo: string; rotulo: string; sinonimos: string[] }[]> = {
  Disciplinas: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["disciplina", "nome da disciplina", "nome", "componente curricular", "componente"] },
    { campo: "sigla", rotulo: "Sigla", sinonimos: ["sigla", "abreviacao", "abreviatura", "codigo", "abrev"] },
    { campo: "cargaCognitiva", rotulo: "Carga cognitiva", sinonimos: ["carga cognitiva", "carga", "complexidade", "esforco cognitivo"] },
    { campo: "corHex", rotulo: "Cor", sinonimos: ["cor", "cor hex", "hex", "cor da disciplina"] },
  ],
  Salas: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["sala", "nome da sala", "nome", "espaco", "ambiente"] },
    { campo: "tipo", rotulo: "Tipo", sinonimos: ["tipo", "tipo de sala", "categoria da sala"] },
    { campo: "capacidade", rotulo: "Capacidade", sinonimos: ["capacidade", "lotacao", "vagas", "lugares", "capacidade de alunos"] },
    { campo: "unidade", rotulo: "Unidade", sinonimos: ["unidade", "campus", "predio", "escola", "local"] },
    { campo: "disciplinasExclusivas", rotulo: "Disciplinas exclusivas", sinonimos: ["disciplinas exclusivas", "exclusiva", "disciplinas", "uso exclusivo"] },
  ],
  Turmas: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["turma", "nome da turma", "nome", "classe"] },
    { campo: "serie", rotulo: "Série", sinonimos: ["serie", "ano", "ano escolar", "serie escolar", "nivel"] },
    { campo: "segmento", rotulo: "Segmento", sinonimos: ["segmento", "etapa", "etapa de ensino", "modalidade"] },
    { campo: "turno", rotulo: "Turno", sinonimos: ["turno", "periodo", "horario de funcionamento"] },
    { campo: "unidade", rotulo: "Unidade", sinonimos: ["unidade", "campus", "predio", "escola"] },
    { campo: "quantidadeAlunos", rotulo: "Alunos", sinonimos: ["quantidade de alunos", "qtd alunos", "numero de alunos", "alunos", "matriculas"] },
    { campo: "salaBase", rotulo: "Sala base", sinonimos: ["sala base", "sala de referencia", "sala fixa", "sala"] },
    { campo: "turmaPai", rotulo: "Turma pai", sinonimos: ["turma pai", "turma de origem", "pai", "turma principal"] },
  ],
  Professores: [
    { campo: "nome", rotulo: "Nome", sinonimos: ["professor", "nome do professor", "nome", "docente", "professora"] },
    { campo: "disciplinasHabilitadas", rotulo: "Disciplinas habilitadas", sinonimos: ["disciplinas habilitadas", "habilitacoes", "disciplinas", "componentes habilitados"] },
    { campo: "cargaSemanalMinima", rotulo: "Carga mínima", sinonimos: ["carga semanal minima", "carga minima", "minimo semanal", "carga min"] },
    { campo: "cargaSemanalMaxima", rotulo: "Carga máxima", sinonimos: ["carga semanal maxima", "carga maxima", "maximo semanal", "carga max"] },
    { campo: "maximoAulasDiarias", rotulo: "Máximo diário", sinonimos: ["maximo de aulas diarias", "maximo aulas diarias", "limite diario", "aulas por dia"] },
    { campo: "maximoAulasConsecutivas", rotulo: "Consecutivas", sinonimos: ["maximo de aulas consecutivas", "aulas consecutivas", "maximo consecutivas", "consecutivas"] },
    { campo: "maximoDiasTrabalho", rotulo: "Dias de trabalho", sinonimos: ["maximo de dias de trabalho", "maximo dias de trabalho", "dias de trabalho", "dias por semana"] },
  ],
  Matriz: [
    { campo: "disciplina", rotulo: "Disciplina", sinonimos: ["disciplina", "componente curricular", "componente"] },
    { campo: "turmas", rotulo: "Turmas", sinonimos: ["turmas", "turma", "classes", "classe"] },
    { campo: "professores", rotulo: "Professores", sinonimos: ["professores", "professor", "docentes", "docente"] },
    { campo: "aulasSemanais", rotulo: "Aulas semanais", sinonimos: ["aulas semanais", "carga horaria", "carga semanal", "aulas por semana", "aulas"] },
    { campo: "padraoBlocos", rotulo: "Padrão de blocos", sinonimos: ["padrao de blocos", "blocos", "agrupamento", "formato dos blocos"] },
    { campo: "modoGeminacao", rotulo: "Geminação", sinonimos: ["modo de geminacao", "geminacao", "modo geminacao", "agrupamento geminado"] },
    { campo: "permiteDividirNoIntervalo", rotulo: "Divide no intervalo", sinonimos: ["permite dividir no intervalo", "dividir no intervalo", "permite intervalo", "pode dividir"] },
    { campo: "maximoAulasPorDia", rotulo: "Máximo por dia", sinonimos: ["maximo de aulas por dia", "maximo aulas por dia", "maximo por dia", "limite diario"] },
    { campo: "requisitoSala", rotulo: "Requisito de sala", sinonimos: ["requisito de sala", "requisito sala", "tipo de sala necessario", "modo de sala"] },
    { campo: "sala", rotulo: "Sala", sinonimos: ["sala", "sala especifica"] },
    { campo: "grupoRecursos", rotulo: "Grupo de recursos", sinonimos: ["grupo de recursos", "grupo", "pool de salas", "laboratorio grupo"] },
  ],
};

export function normalizarCabecalho(texto: string): string {
  return normalizarTexto(texto)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectarCategoria(nomeAba: string): CategoriaImportacao {
  const n = normalizarCabecalho(nomeAba);
  if (n.includes("exemplo") || n.includes("modelo")) return "Exemplos";
  if (n.includes("disciplina")) return "Disciplinas";
  if (n.includes("sala") || n.includes("espaco") || n.includes("recurso")) return "Salas";
  if (n.includes("turma") || n.includes("classe")) return "Turmas";
  if (n.includes("professor") || n.includes("docente")) return "Professores";
  if (n.includes("matriz") || n.includes("evento") || n.includes("aula")) return "Matriz";
  return "Exemplos";
}

export function mapearAba(nomeAba: string, cabecalhos: string[]): MapeamentoAba {
  let categoria = detectarCategoria(nomeAba);
  if (categoria === "Exemplos") {
    const normalizados = cabecalhos.map(normalizarCabecalho);
    let melhor: CategoriaImportacao = "Exemplos";
    let melhorPontos = 0;
    for (const candidata of ["Disciplinas", "Salas", "Turmas", "Professores", "Matriz"] as const) {
      let pontos = 0;
      for (const definicao of CAMPOS_POR_CATEGORIA[candidata]) {
        const aliases = [definicao.campo, definicao.rotulo, ...definicao.sinonimos].map(normalizarCabecalho);
        if (normalizados.some((n) => aliases.includes(n))) pontos++;
      }
      if (pontos > melhorPontos) {
        melhorPontos = pontos;
        melhor = candidata;
      }
    }
    if (normalizarCabecalho(nomeAba).includes("exemplo") || normalizarCabecalho(nomeAba).includes("modelo")) {
      categoria = "Exemplos";
    } else if (melhorPontos > 0) {
      categoria = melhor;
    }
  }
  if (categoria === "Exemplos") {
    return {
      aba: nomeAba,
      categoria,
      colunas: cabecalhos.map((cabecalho, indice) => ({ indice, cabecalho, campo: null })),
    };
  }
  const definicoes = CAMPOS_POR_CATEGORIA[categoria];
  const usados = new Set<string>();
  const colunas: ColunaMapeada[] = cabecalhos.map((cabecalho, indice) => {
    const normalizado = normalizarCabecalho(cabecalho);
    let melhor: string | null = null;
    for (const definicao of definicoes) {
      if (usados.has(definicao.campo)) continue;
      const candidatos = [definicao.campo, definicao.rotulo, ...definicao.sinonimos].map(normalizarCabecalho);
      if (candidatos.includes(normalizado)) {
        melhor = definicao.campo;
        break;
      }
    }
    if (!melhor) {
      for (const definicao of definicoes) {
        if (usados.has(definicao.campo)) continue;
        const candidatos = [definicao.campo, definicao.rotulo, ...definicao.sinonimos].map(normalizarCabecalho);
        if (candidatos.some((c) => normalizado.includes(c) || c.includes(normalizado))) {
          melhor = definicao.campo;
          break;
        }
      }
    }
    if (melhor) usados.add(melhor);
    return { indice, cabecalho, campo: melhor };
  });
  return { aba: nomeAba, categoria, colunas };
}

export function camposDisponiveis(categoria: CategoriaImportacao): { campo: string; rotulo: string }[] {
  if (categoria === "Exemplos") return [];
  return CAMPOS_POR_CATEGORIA[categoria].map(({ campo, rotulo }) => ({ campo, rotulo }));
}
