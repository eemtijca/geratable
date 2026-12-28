// Descrições em português natural, prioridades humanas e modelos dos 8 templates de regras.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { RegraPersonalizada, RestricoesGlobais } from "../contratos/restricoes";
import { regraPersonalizadaSchema } from "../contratos/restricoes";
import { projetoGradeSchema } from "../contratos/indice";
import { gerarId, nomeDiaSemana, normalizarTexto } from "./utilidades";

export type ChaveDiretrizGlobal = keyof RestricoesGlobais;
export type TipoRegraPersonalizada = RegraPersonalizada["tipo"];

export interface NivelPrioridade {
  chave: "baixa" | "media" | "alta" | "critica" | "personalizada";
  rotulo: string;
  peso?: number;
  descricao: string;
}

export const NIVEIS_PRIORIDADE: readonly NivelPrioridade[] = [
  { chave: "baixa", rotulo: "Baixa", peso: 25, descricao: "Ajuste fino, cede facilmente." },
  { chave: "media", rotulo: "Média", peso: 100, descricao: "Preferência comum da escola." },
  { chave: "alta", rotulo: "Alta", peso: 500, descricao: "Evita incômodo relevante para turmas ou docentes." },
  { chave: "critica", rotulo: "Crítica", peso: 2000, descricao: "Só deve ceder quando não houver alternativa." },
  { chave: "personalizada", rotulo: "Personalizada", descricao: "Peso numérico informado manualmente." },
] as const;

export function nivelPorPeso(peso: number): NivelPrioridade {
  return NIVEIS_PRIORIDADE.find((nivel) => nivel.chave !== "personalizada" && nivel.peso === peso)
    ?? NIVEIS_PRIORIDADE[NIVEIS_PRIORIDADE.length - 1]!;
}

export const DIRETRIZES_GLOBAIS: readonly {
  chave: ChaveDiretrizGlobal;
  titulo: string;
  descricao: string;
  parametro?: "janelas" | "cognitiva";
}[] = [
  {
    chave: "janelasProfessores",
    titulo: "Janelas de professores",
    descricao: "Evita tempos vagos entre a primeira e a última aula do docente no mesmo turno.",
    parametro: "janelas",
  },
  {
    chave: "compactacaoDiasProfessores",
    titulo: "Compactar dias de trabalho",
    descricao: "Concentra as aulas do docente no menor número possível de dias.",
  },
  {
    chave: "evitarMesmaDisciplinaDiasConsecutivos",
    titulo: "Evitar disciplina em dias seguidos",
    descricao: "Distribui a mesma disciplina ao longo da semana, sem dias consecutivos.",
  },
  {
    chave: "priorizarCargaCognitivaAltaInicio",
    titulo: "Carga cognitiva alta no início",
    descricao: "Prefere disciplinas de alta carga cognitiva nos primeiros tempos do turno.",
    parametro: "cognitiva",
  },
  {
    chave: "proibirAulaIsoladaProfessor",
    titulo: "Evitar aula isolada",
    descricao: "Evita docentes com exatamente uma aula em um turno/dia.",
  },
  {
    chave: "respeitarPreferenciasProfessores",
    titulo: "Respeitar preferências docentes",
    descricao: "Penaliza aulas alocadas fora dos horários preferenciais informados.",
  },
];

export const TIPOS_REGRA: readonly { tipo: TipoRegraPersonalizada; rotulo: string; descricao: string }[] = [
  { tipo: "maximo_consecutivas", rotulo: "Máximo de aulas consecutivas", descricao: "Limita sequência de aulas seguidas de professor ou turma." },
  { tipo: "maximo_dias_trabalho", rotulo: "Máximo de dias de trabalho", descricao: "Limita quantos dias da semana um docente pode trabalhar." },
  { tipo: "evitar_apos_disciplina", rotulo: "Evitar disciplina após outra", descricao: "Impede ou penaliza uma disciplina logo depois de outra." },
  { tipo: "descanso_interjornada", rotulo: "Descanso interjornada", descricao: "Protege o intervalo entre o fim de um turno e o início do próximo." },
  { tipo: "eventos_sincronizados", rotulo: "Eventos sincronizados", descricao: "Mantém aulas de eventos diferentes no mesmo horário." },
  { tipo: "preferencia_faixa_horaria", rotulo: "Faixa horária preferida ou proibida", descricao: "Proíbe, evita ou prioriza horários específicos para um alvo." },
  { tipo: "intervalo_minimo_dias", rotulo: "Intervalo mínimo entre aulas", descricao: "Exige dias mínimos entre aulas da mesma disciplina na turma." },
  { tipo: "maximo_aulas_dia_disciplina", rotulo: "Máximo de aulas por dia", descricao: "Limita quantas aulas de uma disciplina cabem no mesmo dia." },
];

function nomesDe(
  projeto: ProjetoGrade,
  ids: readonly string[],
  buscar: (id: string) => string | undefined,
): string {
  const nomes = ids.map((id) => buscar(id) ?? id);
  if (nomes.length === 0) return "nenhuma entidade";
  if (nomes.length === 1) return nomes[0]!;
  if (nomes.length === 2) return `${nomes[0]} e ${nomes[1]}`;
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

function nomeDisciplina(projeto: ProjetoGrade, id: string): string | undefined {
  return projeto.entidades.disciplinas.find((d) => d.id === id)?.nome;
}

function nomeTurma(projeto: ProjetoGrade, id: string): string | undefined {
  return projeto.entidades.turmas.find((t) => t.id === id)?.nome;
}

function nomeProfessor(projeto: ProjetoGrade, id: string): string | undefined {
  return projeto.entidades.professores.find((p) => p.id === id)?.nome;
}

function nomeEvento(projeto: ProjetoGrade, id: string): string | undefined {
  const evento = projeto.matrizCurricular.find((e) => e.id === id);
  if (!evento) return id;
  const disciplina = nomeDisciplina(projeto, evento.idDisciplina) ?? evento.idDisciplina;
  const turmas = nomesDe(projeto, evento.idTurmas, (t) => nomeTurma(projeto, t));
  return `${disciplina} (${turmas})`;
}

function rotuloTempo(projeto: ProjetoGrade, idTurno: string, indice: number): string {
  const turno = projeto.calendario.turnos.find((t) => t.id === idTurno);
  const tempo = turno?.tempos.find((t) => t.indice === indice);
  return `${tempo?.rotulo ?? `${indice + 1}º tempo`} do turno ${turno?.nome ?? idTurno}`;
}

function resumirLista(itens: string[], maximo = 4): string {
  if (itens.length <= maximo) return itens.join("; ");
  return `${itens.slice(0, maximo).join("; ")}; e mais ${itens.length - maximo}`;
}

export function descreverCondicaoRegra(regra: RegraPersonalizada, projeto: ProjetoGrade): string {
  switch (regra.tipo) {
    case "maximo_consecutivas": {
      const alvos = nomesDe(projeto, regra.idsAlvos, (id) =>
        regra.tipoAlvo === "professor" ? nomeProfessor(projeto, id) : nomeTurma(projeto, id),
      );
      const sujeito = regra.tipoAlvo === "professor" ? "o professor" : "a turma";
      const plural = regra.idsAlvos.length > 1 ? (regra.tipoAlvo === "professor" ? "os professores" : "as turmas") : sujeito;
      return `Limitar ${plural} ${alvos} a no máximo ${regra.maximoTempos} aula(s) consecutiva(s)`;
    }
    case "maximo_dias_trabalho": {
      const professores = nomesDe(projeto, regra.idsProfessores, (id) => nomeProfessor(projeto, id));
      return `Limitar ${regra.idsProfessores.length > 1 ? "os professores" : "o professor"} ${professores} a no máximo ${regra.maximoDias} dia(s) de trabalho por semana`;
    }
    case "evitar_apos_disciplina": {
      const primeira = nomeDisciplina(projeto, regra.idDisciplinaPrimeira) ?? regra.idDisciplinaPrimeira;
      const segunda = nomeDisciplina(projeto, regra.idDisciplinaSegunda) ?? regra.idDisciplinaSegunda;
      const turmas = nomesDe(projeto, regra.idsTurmas, (id) => nomeTurma(projeto, id));
      const sufixo = regra.ignorarSeSeparadasPorIntervalo
        ? " (ignorando quando separadas por intervalo)"
        : " (inclusive através de intervalo)";
      return `Proibir ${segunda} logo após ${primeira} ${regra.idsTurmas.length > 1 ? "nas turmas" : "na turma"} ${turmas}${sufixo}`;
    }
    case "descanso_interjornada": {
      const professores = nomesDe(projeto, regra.idsProfessores, (id) => nomeProfessor(projeto, id));
      const finais = regra.indicesTemposFinais.map((i) => rotuloTempo(projeto, regra.idTurnoFinal, i)).join(", ");
      const iniciais = regra.indicesTemposIniciais.map((i) => rotuloTempo(projeto, regra.idTurnoInicial, i)).join(", ");
      return `Garantir descanso interjornada para ${professores}, sem aulas em ${finais} antes de ${iniciais}`;
    }
    case "eventos_sincronizados": {
      const eventos = nomesDe(projeto, regra.idsEventos, (id) => nomeEvento(projeto, id));
      return `Sincronizar no mesmo horário os eventos ${eventos}`;
    }
    case "preferencia_faixa_horaria": {
      const alvos = nomesDe(projeto, regra.idsAlvos, (id) => {
        switch (regra.tipoAlvo) {
          case "professor":
            return nomeProfessor(projeto, id);
          case "turma":
            return nomeTurma(projeto, id);
          case "disciplina":
            return nomeDisciplina(projeto, id);
          case "evento":
            return nomeEvento(projeto, id);
        }
      });
      const alvoRotulo =
        regra.tipoAlvo === "professor"
          ? `${regra.idsAlvos.length > 1 ? "professores" : "professor"} ${alvos}`
          : regra.tipoAlvo === "turma"
            ? `${regra.idsAlvos.length > 1 ? "turmas" : "turma"} ${alvos}`
            : regra.tipoAlvo === "disciplina"
              ? `${regra.idsAlvos.length > 1 ? "disciplinas" : "disciplina"} ${alvos}`
              : `${regra.idsAlvos.length > 1 ? "eventos" : "evento"} ${alvos}`;
      const acao =
        regra.acao === "proibir" ? "Proibir" : regra.acao === "priorizar" ? "Priorizar" : "Evitar";
      const horarios = resumirLista(
        regra.horarios.map(
          (h) =>
            `${nomeDiaSemana(h.dia)} ${rotuloTempo(projeto, h.idTurno, h.indiceTempo)}`,
        ),
      );
      return `${acao} ${alvoRotulo} nos horários: ${horarios}`;
    }
    case "intervalo_minimo_dias": {
      const turmas = nomesDe(projeto, regra.idsTurmas, (id) => nomeTurma(projeto, id));
      const disciplina = nomeDisciplina(projeto, regra.idDisciplina) ?? regra.idDisciplina;
      return `Manter pelo menos ${regra.minimoDias} dia(s) de intervalo entre aulas de ${disciplina} ${regra.idsTurmas.length > 1 ? "nas turmas" : "na turma"} ${turmas}`;
    }
    case "maximo_aulas_dia_disciplina": {
      const turmas = nomesDe(projeto, regra.idsTurmas, (id) => nomeTurma(projeto, id));
      const disciplina = nomeDisciplina(projeto, regra.idDisciplina) ?? regra.idDisciplina;
      return `Permitir no máximo ${regra.maximoAulasPorDia} aula(s) de ${disciplina} por dia ${regra.idsTurmas.length > 1 ? "nas turmas" : "na turma"} ${turmas}`;
    }
  }
}

export function descreverNaturezaRegra(regra: Pick<RegraPersonalizada, "rigor" | "peso" | "ativa">): string {
  const rigor = regra.rigor === "obrigatoria" ? "Obrigatória" : "Preferencial";
  const base = `${rigor}, peso ${regra.peso}`;
  return regra.ativa ? base : `Desativada — ${base}`;
}

export function gerarPreviewRegra(regra: RegraPersonalizada, projeto: ProjetoGrade): string {
  return `${descreverCondicaoRegra(regra, projeto)} — ${descreverNaturezaRegra(regra)}.`;
}

export function rotuloSugeridoRegra(regra: RegraPersonalizada, projeto: ProjetoGrade): string {
  const texto = descreverCondicaoRegra(regra, projeto);
  return texto.length > 160 ? `${texto.slice(0, 157)}...` : texto;
}

export function criarRegraPadrao(
  tipo: TipoRegraPersonalizada,
  projeto: ProjetoGrade,
  existentes: Iterable<string>,
): RegraPersonalizada {
  const id = gerarId(`regra_${tipo}`, existentes);
  const primeiraTurma = projeto.entidades.turmas[0]?.id ?? "turma_1";
  const primeiroProfessor = projeto.entidades.professores[0]?.id ?? "professor_1";
  const primeiraDisciplina = projeto.entidades.disciplinas[0]?.id ?? "disciplina_1";
  const segundaDisciplina = projeto.entidades.disciplinas[1]?.id ?? primeiraDisciplina;
  const primeiroEvento = projeto.matrizCurricular[0]?.id ?? "evento_1";
  const segundoEvento = projeto.matrizCurricular[1]?.id ?? primeiroEvento;
  const primeiroTurno = projeto.calendario.turnos[0];
  const idTurno = primeiroTurno?.id ?? "turno_1";
  const ultimoTempo = Math.max(0, (primeiroTurno?.tempos.length ?? 1) - 1);
  const base = {
    id,
    ativa: true,
    rigor: "preferencial" as const,
    peso: 100,
    rotulo: TIPOS_REGRA.find((t) => t.tipo === tipo)?.rotulo ?? "Nova regra",
  };
  let regra: RegraPersonalizada;
  switch (tipo) {
    case "maximo_consecutivas":
      regra = { ...base, tipo, tipoAlvo: "professor", idsAlvos: [primeiroProfessor], maximoTempos: 3 };
      break;
    case "maximo_dias_trabalho":
      regra = { ...base, tipo, idsProfessores: [primeiroProfessor], maximoDias: 5 };
      break;
    case "evitar_apos_disciplina":
      regra = {
        ...base,
        tipo,
        idsTurmas: [primeiraTurma],
        idDisciplinaPrimeira: primeiraDisciplina,
        idDisciplinaSegunda: segundaDisciplina,
        ignorarSeSeparadasPorIntervalo: true,
      };
      break;
    case "descanso_interjornada":
      regra = {
        ...base,
        tipo,
        idsProfessores: [primeiroProfessor],
        idTurnoFinal: idTurno,
        indicesTemposFinais: [ultimoTempo],
        idTurnoInicial: idTurno,
        indicesTemposIniciais: [0],
      };
      break;
    case "eventos_sincronizados":
      regra = { ...base, tipo, idsEventos: [primeiroEvento, segundoEvento] };
      break;
    case "preferencia_faixa_horaria":
      regra = {
        ...base,
        tipo,
        tipoAlvo: "professor",
        idsAlvos: [primeiroProfessor],
        acao: "proibir",
        horarios: [{ dia: projeto.calendario.diasLetivos[0] ?? 1, idTurno, indiceTempo: ultimoTempo }],
      };
      break;
    case "intervalo_minimo_dias":
      regra = { ...base, tipo, idsTurmas: [primeiraTurma], idDisciplina: primeiraDisciplina, minimoDias: 2 };
      break;
    case "maximo_aulas_dia_disciplina":
      regra = { ...base, tipo, idsTurmas: [primeiraTurma], idDisciplina: primeiraDisciplina, maximoAulasPorDia: 2 };
      break;
  }
  return regra;
}

export function normalizarRegraParaSalvar(
  regra: RegraPersonalizada,
  projeto: ProjetoGrade,
): { ok: true; regra: RegraPersonalizada } | { ok: false; motivos: string[] } {
  const comRotulo: RegraPersonalizada = {
    ...regra,
    rotulo: regra.rotulo.trim() || rotuloSugeridoRegra(regra, projeto),
  };
  const validada = regraPersonalizadaSchema.safeParse(comRotulo);
  if (!validada.success) {
    return {
      ok: false,
      motivos: validada.error.issues.map((i) => `${i.path.join(".") || "regra"}: ${i.message}`),
    };
  }
  return { ok: true, regra: validada.data };
}

export function idRegraNormalizado(projeto: ProjetoGrade, id: string): string {
  return gerarId(id || "regra", projeto.restricoes.regrasPersonalizadas.map((r) => r.id));
}

export function regraCombinaBusca(regra: RegraPersonalizada, projeto: ProjetoGrade, busca: string): boolean {
  const alvo = normalizarTexto(busca);
  if (!alvo) return true;
  return (
    normalizarTexto(regra.rotulo).includes(alvo) ||
    normalizarTexto(regra.tipo).includes(alvo) ||
    normalizarTexto(gerarPreviewRegra(regra, projeto)).includes(alvo)
  );
}

export interface AlteracaoDiretrizGlobal {
  ativa?: boolean;
  rigor?: "obrigatoria" | "preferencial";
  peso?: number;
  limiteJanelasPorDia?: number | null;
  indiceMaximoTempo?: number;
}

export function atualizarDiretrizGlobal(
  projetoEntrada: ProjetoGrade,
  chave: ChaveDiretrizGlobal,
  alteracoes: AlteracaoDiretrizGlobal,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivos: string[] } {
  const projeto = structuredClone(projetoEntrada);
  const diretriz = projeto.restricoes.globais[chave] as RestricoesGlobais[ChaveDiretrizGlobal] & {
    limiteJanelasPorDia?: number;
    indiceMaximoTempo?: number;
  };
  if (alteracoes.ativa !== undefined) diretriz.ativa = alteracoes.ativa;
  if (alteracoes.rigor !== undefined) diretriz.rigor = alteracoes.rigor;
  if (alteracoes.peso !== undefined) diretriz.peso = alteracoes.peso;
  if (chave === "janelasProfessores" && "limiteJanelasPorDia" in alteracoes) {
    if (alteracoes.limiteJanelasPorDia === null || alteracoes.limiteJanelasPorDia === undefined) {
      delete diretriz.limiteJanelasPorDia;
    } else {
      diretriz.limiteJanelasPorDia = alteracoes.limiteJanelasPorDia;
    }
  }
  if (chave === "priorizarCargaCognitivaAltaInicio" && alteracoes.indiceMaximoTempo !== undefined) {
    diretriz.indiceMaximoTempo = alteracoes.indiceMaximoTempo;
  }
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivos: validado.error.issues.slice(0, 4).map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, projeto };
}

function limparResultadosInvalidosPorRegraRemovida(projeto: ProjetoGrade, idRegra: string): void {
  for (const cenario of projeto.cenarios) {
    const diagnostico = cenario.resultado?.diagnosticoInviabilidade;
    if (!diagnostico) continue;
    const referencia =
      diagnostico.regrasConflitantes.some((r) => r.idRegra === idRegra) ||
      diagnostico.acoesSugeridas.some((a) => a.idsRegras.includes(idRegra));
    if (referencia) delete cenario.resultado;
  }
}

export function salvarRegraPersonalizada(
  projetoEntrada: ProjetoGrade,
  regraEntrada: RegraPersonalizada,
): { ok: true; projeto: ProjetoGrade; regra: RegraPersonalizada } | { ok: false; motivos: string[] } {
  const regraNormalizada = normalizarRegraParaSalvar(regraEntrada, projetoEntrada);
  if (!regraNormalizada.ok) return regraNormalizada;
  const regra = regraNormalizada.regra;
  const projeto = structuredClone(projetoEntrada);
  const indice = projeto.restricoes.regrasPersonalizadas.findIndex((r) => r.id === regra.id);
  if (indice >= 0) {
    projeto.restricoes.regrasPersonalizadas[indice] = regra;
  } else {
    if (projeto.restricoes.regrasPersonalizadas.length >= 100) {
      return { ok: false, motivos: ["O limite de 100 regras personalizadas foi atingido."] };
    }
    if (projeto.restricoes.regrasPersonalizadas.some((r) => r.id === regra.id)) {
      return { ok: false, motivos: ["Já existe uma regra com este identificador."] };
    }
    projeto.restricoes.regrasPersonalizadas.push(regra);
  }
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivos: validado.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, projeto, regra };
}

export function excluirRegraPersonalizada(
  projetoEntrada: ProjetoGrade,
  idRegra: string,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivos: string[] } {
  if (!projetoEntrada.restricoes.regrasPersonalizadas.some((r) => r.id === idRegra)) {
    return { ok: false, motivos: ["Regra não encontrada."] };
  }
  const projeto = structuredClone(projetoEntrada);
  projeto.restricoes.regrasPersonalizadas = projeto.restricoes.regrasPersonalizadas.filter((r) => r.id !== idRegra);
  limparResultadosInvalidosPorRegraRemovida(projeto, idRegra);
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivos: validado.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, projeto };
}

export function alternarAtivacaoRegraPersonalizada(
  projetoEntrada: ProjetoGrade,
  idRegra: string,
  ativa: boolean,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivos: string[] } {
  const projeto = structuredClone(projetoEntrada);
  const regra = projeto.restricoes.regrasPersonalizadas.find((r) => r.id === idRegra);
  if (!regra) return { ok: false, motivos: ["Regra não encontrada."] };
  regra.ativa = ativa;
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    return {
      ok: false,
      motivos: validado.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, projeto };
}

export function duplicarRegraPersonalizada(
  projetoEntrada: ProjetoGrade,
  idRegra: string,
): { ok: true; projeto: ProjetoGrade; regra: RegraPersonalizada } | { ok: false; motivos: string[] } {
  const original = projetoEntrada.restricoes.regrasPersonalizadas.find((r) => r.id === idRegra);
  if (!original) return { ok: false, motivos: ["Regra não encontrada."] };
  if (projetoEntrada.restricoes.regrasPersonalizadas.length >= 100) {
    return { ok: false, motivos: ["O limite de 100 regras personalizadas foi atingido."] };
  }
  const copia = structuredClone(original);
  copia.id = idRegraNormalizado(projetoEntrada, `${idRegra}_copia`);
  copia.rotulo = `${original.rotulo} (cópia)`.slice(0, 160);
  return salvarRegraPersonalizada(projetoEntrada, copia);
}
