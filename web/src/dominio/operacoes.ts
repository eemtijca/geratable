// Operações puras de cadastro e disponibilidade, sempre atômicas para o Zundo.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Disciplina, Professor, Sala, Turma } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import { PALETA_DISCIPLINAS } from "./identidade";
import { gerarId, normalizarTexto } from "./utilidades";

function clonarProjeto(projeto: ProjetoGrade): ProjetoGrade {
  return structuredClone(projeto);
}

export interface OpcoesTurmasEmLote {
  serie: string;
  idTurno: string;
  segmento: Turma["segmento"];
  letras: string[] | string;
  quantidadeAlunos?: number;
  idUnidade?: string;
}

export function criarTurmasEmLote(
  projetoEntrada: ProjetoGrade,
  opcoes: OpcoesTurmasEmLote,
): { projeto: ProjetoGrade; idsCriados: string[] } {
  const projeto = clonarProjeto(projetoEntrada);
  const letras =
    typeof opcoes.letras === "string"
      ? opcoes.letras
          .split(/[,;/]/)
          .map((l) => l.trim().toUpperCase())
          .filter(Boolean)
      : opcoes.letras.map((l) => l.trim().toUpperCase()).filter(Boolean);
  const unicas = [...new Set(letras)];
  if (unicas.length === 0) return { projeto, idsCriados: [] };
  if (!projeto.calendario.turnos.some((t) => t.id === opcoes.idTurno)) {
    throw new Error("Turno inexistente para criação de turmas");
  }
  const idUnidade = opcoes.idUnidade ?? projeto.entidades.unidades[0]!.id;
  if (!projeto.entidades.unidades.some((u) => u.id === idUnidade)) {
    throw new Error("Unidade inexistente para criação de turmas");
  }
  const existentes = new Set(projeto.entidades.turmas.map((t) => t.id));
  const nomesExistentes = new Set(projeto.entidades.turmas.map((t) => normalizarTexto(t.nome)));
  const idsCriados: string[] = [];
  for (const letra of unicas) {
    const nome = `${opcoes.serie.trim()} ${letra}`.trim();
    if (nomesExistentes.has(normalizarTexto(nome))) continue;
    const id = gerarId(`turma_${opcoes.serie}_${letra}`, existentes);
    existentes.add(id);
    nomesExistentes.add(normalizarTexto(nome));
    projeto.entidades.turmas.push({
      id,
      nome,
      serie: opcoes.serie.trim() || "Série",
      segmento: opcoes.segmento,
      idTurno: opcoes.idTurno,
      idUnidade,
      quantidadeAlunos: opcoes.quantidadeAlunos ?? 30,
    });
    idsCriados.push(id);
  }
  return { projeto, idsCriados };
}

/** Turmas sem sala base, ou com uma que não serve: de outra unidade ou pequena demais. */
export function turmasSemSalaBaseValida(projeto: ProjetoGrade): Turma[] {
  const salas = new Map(projeto.entidades.salas.map((sala) => [sala.id, sala]));
  return projeto.entidades.turmas.filter((turma) => {
    const sala = turma.idSalaBase ? salas.get(turma.idSalaBase) : undefined;
    return !sala || sala.idUnidade !== turma.idUnidade || sala.capacidade < turma.quantidadeAlunos;
  });
}

export function gerarSalasBaseParaTurmasSemSala(
  projetoEntrada: ProjetoGrade,
): { projeto: ProjetoGrade; idsSalasCriadas: string[] } {
  const projeto = clonarProjeto(projetoEntrada);
  const idsSalas = new Set(projeto.entidades.salas.map((s) => s.id));
  const idsSalasCriadas: string[] = [];
  for (const turma of turmasSemSalaBaseValida(projeto)) {
    const id = gerarId(`sala_${turma.nome}`, idsSalas);
    idsSalas.add(id);
    projeto.entidades.salas.push({
      id,
      nome: `Sala ${turma.nome}`,
      idUnidade: turma.idUnidade,
      capacidade: Math.max(30, turma.quantidadeAlunos),
      tipo: "regular",
      disciplinasExclusivas: [],
    });
    turma.idSalaBase = id;
    idsSalasCriadas.push(id);
  }
  return { projeto, idsSalasCriadas };
}

const DISCIPLINAS_FUNDAMENTAL = [
  ["Língua Portuguesa", "LP", "alta"],
  ["Matemática", "MAT", "alta"],
  ["Ciências", "CIE", "media"],
  ["História", "HIS", "media"],
  ["Geografia", "GEO", "media"],
  ["Língua Inglesa", "ING", "media"],
  ["Arte", "ART", "baixa"],
  ["Educação Física", "EF", "baixa"],
] as const;

const DISCIPLINAS_MEDIO = [
  ["Língua Portuguesa", "LP", "alta"],
  ["Matemática", "MAT", "alta"],
  ["Biologia", "BIO", "media"],
  ["Física", "FIS", "alta"],
  ["Química", "QUI", "alta"],
  ["História", "HIS", "media"],
  ["Geografia", "GEO", "media"],
  ["Filosofia", "FIL", "media"],
  ["Sociologia", "SOC", "media"],
  ["Língua Inglesa", "ING", "media"],
  ["Arte", "ART", "baixa"],
  ["Educação Física", "EF", "baixa"],
] as const;

const DISCIPLINAS_TECNICAS = [
  ["Projeto de Vida", "PV", "media"],
  ["Mundo do Trabalho", "MT", "media"],
  ["Base Técnica e Profissional", "BTP", "alta"],
  ["Empreendedorismo", "EMP", "media"],
] as const;

export function adicionarDisciplinasPadrao(
  projetoEntrada: ProjetoGrade,
  conjunto: "fundamental" | "medio" | "tecnico",
): { projeto: ProjetoGrade; idsCriados: string[] } {
  const projeto = clonarProjeto(projetoEntrada);
  const catalogo =
    conjunto === "fundamental"
      ? DISCIPLINAS_FUNDAMENTAL
      : conjunto === "medio"
        ? DISCIPLINAS_MEDIO
        : DISCIPLINAS_TECNICAS;
  const idsExistentes = new Set(projeto.entidades.disciplinas.map((d) => d.id));
  const siglasExistentes = new Set(
    projeto.entidades.disciplinas.map((d) => normalizarTexto(d.sigla)),
  );
  const nomesExistentes = new Set(
    projeto.entidades.disciplinas.map((d) => normalizarTexto(d.nome)),
  );
  const coresExistentes = projeto.entidades.disciplinas.map((d) => d.corHex.toLowerCase());
  const idsCriados: string[] = [];
  for (const [nome, sigla, carga] of catalogo) {
    if (siglasExistentes.has(normalizarTexto(sigla)) || nomesExistentes.has(normalizarTexto(nome))) {
      continue;
    }
    const par =
      PALETA_DISCIPLINAS.find((p) => !coresExistentes.includes(p.corHex.toLowerCase())) ??
      PALETA_DISCIPLINAS[idsCriados.length % PALETA_DISCIPLINAS.length]!;
    const id = gerarId(sigla, idsExistentes);
    idsExistentes.add(id);
    siglasExistentes.add(normalizarTexto(sigla));
    nomesExistentes.add(normalizarTexto(nome));
    coresExistentes.push(par.corHex.toLowerCase());
    projeto.entidades.disciplinas.push({
      id,
      sigla,
      nome,
      corHex: par.corHex,
      cargaCognitiva: carga,
    });
    idsCriados.push(id);
  }
  return { projeto, idsCriados };
}

export function criarSubgrupos(
  projetoEntrada: ProjetoGrade,
  idTurmaPai: string,
  nomes: string[],
): { projeto: ProjetoGrade; idsCriados: string[] } {
  const projeto = clonarProjeto(projetoEntrada);
  const pai = projeto.entidades.turmas.find((t) => t.id === idTurmaPai);
  if (!pai) throw new Error("Turma pai inexistente");
  if (pai.idTurmaPai) throw new Error("Subgrupo não pode receber novos subgrupos");
  const ids = new Set(projeto.entidades.turmas.map((t) => t.id));
  const idsCriados: string[] = [];
  for (const nome of nomes.map((n) => n.trim()).filter(Boolean)) {
    const id = gerarId(`subgrupo_${pai.id}_${nome}`, ids);
    ids.add(id);
    projeto.entidades.turmas.push({
      id,
      nome: `${pai.nome} — ${nome}`,
      serie: pai.serie,
      segmento: pai.segmento,
      idTurno: pai.idTurno,
      idUnidade: pai.idUnidade,
      quantidadeAlunos: pai.quantidadeAlunos,
      idTurmaPai: pai.id,
      ...(pai.idSalaBase !== undefined ? { idSalaBase: pai.idSalaBase } : {}),
    });
    idsCriados.push(id);
  }
  return { projeto, idsCriados };
}

export function clonarEstruturaMatriz(
  projetoEntrada: ProjetoGrade,
  idTurmaOrigem: string,
  idsTurmasDestino: string[],
  manterProfessores: boolean,
): { projeto: ProjetoGrade; idsEventosCriados: string[] } {
  const projeto = clonarProjeto(projetoEntrada);
  if (!projeto.entidades.turmas.some((t) => t.id === idTurmaOrigem)) {
    throw new Error("Turma de origem inexistente");
  }
  const destinosValidos = [...new Set(idsTurmasDestino)].filter(
    (id) => id !== idTurmaOrigem && projeto.entidades.turmas.some((t) => t.id === id),
  );
  const idsEventos = new Set(projeto.matrizCurricular.map((e) => e.id));
  const idsCriados: string[] = [];
  const origemEventos = projeto.matrizCurricular.filter((e) => e.idTurmas.includes(idTurmaOrigem));
  const idsProfessores = new Set(projeto.entidades.professores.map((p) => p.id));
  for (const idDestino of destinosValidos) {
    for (const evento of origemEventos) {
      const id = gerarId(`ev_clone_${idDestino}_${evento.id}`, idsEventos);
      idsEventos.add(id);
      let professores = [...evento.idProfessores];
      if (!manterProfessores) {
        professores = [];
        for (const idDisciplina of [evento.idDisciplina]) {
          const existente = projeto.entidades.professores.find((p) => p.id === `a_definir_${idDisciplina}`);
          if (existente) {
            professores = [existente.id];
          } else {
            const idPlaceholder = gerarId(`a_definir_${idDisciplina}`, idsProfessores);
            idsProfessores.add(idPlaceholder);
            projeto.entidades.professores.push({
              id: idPlaceholder,
              nome: "Docente a definir",
              disciplinasHabilitadas: [idDisciplina],
              cargaSemanalMinima: 0,
              cargaSemanalMaxima: 150,
              maximoAulasDiarias: 15,
              maximoAulasConsecutivas: 15,
              maximoDiasTrabalho: 7,
              disponibilidade: [],
            });
            professores = [idPlaceholder];
          }
        }
      }
      const novo: EventoMatriz = {
        ...structuredClone(evento),
        id,
        idTurmas: [idDestino],
        idProfessores: professores,
      };
      projeto.matrizCurricular.push(novo);
      idsCriados.push(id);
    }
  }
  return { projeto, idsEventosCriados: idsCriados };
}

export function atualizarDisciplinas(
  projetoEntrada: ProjetoGrade,
  atualizacoes: { id: string; alteracoes: Partial<Pick<Disciplina, "sigla" | "nome" | "corHex" | "cargaCognitiva">> }[],
): ProjetoGrade {
  const projeto = clonarProjeto(projetoEntrada);
  for (const item of atualizacoes) {
    const disciplina = projeto.entidades.disciplinas.find((d) => d.id === item.id);
    if (disciplina) Object.assign(disciplina, item.alteracoes);
  }
  return projeto;
}

export interface AlteracaoDisponibilidade {
  dia: number;
  idTurno: string;
  indiceTempo: number;
  status: "disponivel" | "indisponivel" | "preferencial";
}

export function definirDisponibilidade(
  projetoEntrada: ProjetoGrade,
  idProfessor: string,
  alteracoes: AlteracaoDisponibilidade[],
): ProjetoGrade {
  const projeto = clonarProjeto(projetoEntrada);
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor);
  if (!professor) throw new Error("Professor inexistente");
  const mapa = new Map<string, Professor["disponibilidade"][number]>();
  for (const item of professor.disponibilidade) {
    mapa.set(`${item.dia}|${item.idTurno}|${item.indiceTempo}`, { ...item });
  }
  for (const alt of alteracoes) {
    const chave = `${alt.dia}|${alt.idTurno}|${alt.indiceTempo}`;
    if (alt.status === "disponivel") mapa.delete(chave);
    else mapa.set(chave, { ...alt });
  }
  const lista = [...mapa.values()].sort(
    (a, b) =>
      a.dia - b.dia || a.idTurno.localeCompare(b.idTurno) || a.indiceTempo - b.indiceTempo,
  );
  if (lista.length > 500) {
    throw new Error("Limite de 500 exceções de disponibilidade excedido");
  }
  professor.disponibilidade = lista;
  return projeto;
}

function todosOsSlots(projeto: ProjetoGrade): { dia: number; idTurno: string; indiceTempo: number }[] {
  const slots: { dia: number; idTurno: string; indiceTempo: number }[] = [];
  for (const dia of projeto.calendario.diasLetivos) {
    for (const turno of projeto.calendario.turnos) {
      for (const tempo of turno.tempos) {
        slots.push({ dia, idTurno: turno.id, indiceTempo: tempo.indice });
      }
    }
  }
  return slots;
}

export function bloquearDiaProfessor(
  projeto: ProjetoGrade,
  idProfessor: string,
  dia: number,
): ProjetoGrade {
  const slots = todosOsSlots(projeto).filter((s) => s.dia === dia);
  return definirDisponibilidade(
    projeto,
    idProfessor,
    slots.map((s) => ({ ...s, status: "indisponivel" as const })),
  );
}

export function liberarTurnoProfessor(
  projeto: ProjetoGrade,
  idProfessor: string,
  idTurno: string,
): ProjetoGrade {
  const slots = todosOsSlots(projeto).filter((s) => s.idTurno === idTurno);
  return definirDisponibilidade(
    projeto,
    idProfessor,
    slots.map((s) => ({ ...s, status: "disponivel" as const })),
  );
}

export function inverterDisponibilidadeProfessor(
  projeto: ProjetoGrade,
  idProfessor: string,
): ProjetoGrade {
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor);
  if (!professor) throw new Error("Professor inexistente");
  const atuais = new Map(
    professor.disponibilidade.map((d) => [`${d.dia}|${d.idTurno}|${d.indiceTempo}`, d.status]),
  );
  const alteracoes: AlteracaoDisponibilidade[] = todosOsSlots(projeto).map((slot) => {
    const atual = atuais.get(`${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`) ?? "disponivel";
    return {
      ...slot,
      status: atual === "indisponivel" ? "disponivel" : "indisponivel",
    };
  });
  return definirDisponibilidade(projeto, idProfessor, alteracoes);
}

export function substituirTurmasMantendoSalas(
  projetoEntrada: ProjetoGrade,
  turmasNovas: Turma[],
  salasNovas: Sala[],
): ProjetoGrade {
  const projeto = clonarProjeto(projetoEntrada);
  projeto.entidades.turmas = structuredClone(turmasNovas);
  projeto.entidades.salas = structuredClone(salasNovas);
  return projeto;
}
