// Descrições em português natural, prioridades humanas e modelos dos 8 templates de regras.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { RegraPersonalizada, RestricoesGlobais } from "../contratos/restricoes";
import { regraPersonalizadaSchema } from "../contratos/restricoes";
import { projetoGradeSchema } from "../contratos/indice";
import { contar, gerarId, nomeDiaSemana, normalizarTexto } from "./utilidades";

export type ChaveDiretrizGlobal = keyof RestricoesGlobais;
export type TipoRegraPersonalizada = RegraPersonalizada["tipo"];

export interface NivelPrioridade {
  chave: "baixa" | "media" | "alta" | "critica" | "personalizada";
  rotulo: string;
  peso?: number;
}

export const NIVEIS_PRIORIDADE: readonly NivelPrioridade[] = [
  { chave: "baixa", rotulo: "Prioridade baixa", peso: 25 },
  { chave: "media", rotulo: "Prioridade média", peso: 100 },
  { chave: "alta", rotulo: "Prioridade alta", peso: 500 },
  { chave: "critica", rotulo: "Prioridade crítica", peso: 2000 },
  { chave: "personalizada", rotulo: "Outro peso" },
] as const;

export function nivelPorPeso(peso: number): NivelPrioridade {
  return NIVEIS_PRIORIDADE.find((nivel) => nivel.chave !== "personalizada" && nivel.peso === peso)
    ?? NIVEIS_PRIORIDADE[NIVEIS_PRIORIDADE.length - 1]!;
}

/** Títulos completos: quem lê a diretriz não precisa de uma segunda frase para saber o que ela faz. */
export const DIRETRIZES_GLOBAIS: readonly { chave: ChaveDiretrizGlobal; titulo: string }[] = [
  { chave: "janelasProfessores", titulo: "Evitar janelas de professores" },
  { chave: "compactacaoDiasProfessores", titulo: "Concentrar as aulas do professor em menos dias" },
  { chave: "evitarMesmaDisciplinaDiasConsecutivos", titulo: "Evitar a mesma disciplina em dias seguidos" },
  { chave: "priorizarCargaCognitivaAltaInicio", titulo: "Disciplinas de carga alta no início do turno" },
  { chave: "proibirAulaIsoladaProfessor", titulo: "Evitar professor com uma só aula no turno" },
  { chave: "respeitarPreferenciasProfessores", titulo: "Seguir os horários preferenciais dos professores" },
];

export const TIPOS_REGRA: readonly { tipo: TipoRegraPersonalizada; rotulo: string }[] = [
  { tipo: "maximo_consecutivas", rotulo: "Máximo de aulas seguidas" },
  { tipo: "maximo_dias_trabalho", rotulo: "Máximo de dias de trabalho" },
  { tipo: "evitar_apos_disciplina", rotulo: "Evitar disciplina após outra" },
  { tipo: "descanso_interjornada", rotulo: "Descanso entre um dia e o seguinte" },
  { tipo: "eventos_sincronizados", rotulo: "Eventos no mesmo horário" },
  { tipo: "preferencia_faixa_horaria", rotulo: "Horários proibidos ou preferidos" },
  { tipo: "intervalo_minimo_dias", rotulo: "Intervalo mínimo entre aulas" },
  { tipo: "maximo_aulas_dia_disciplina", rotulo: "Máximo de aulas por dia" },
];

export const ACOES_FAIXA = { proibir: "Proibir", evitar: "Evitar", priorizar: "Priorizar" } as const;

/** Acima disso a frase cita os primeiros nomes e conta os demais. */
const NOMES_NA_FRASE = 5;

function enumerar(nomes: readonly string[], maximo: number): string {
  if (nomes.length === 0) return "…";
  if (nomes.length > maximo) return `${nomes.slice(0, maximo).join(", ")} e mais ${nomes.length - maximo}`;
  return nomes.length === 1 ? nomes[0]! : `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`;
}

function nomeDisciplina(projeto: ProjetoGrade, id: string): string {
  return projeto.entidades.disciplinas.find((d) => d.id === id)?.nome ?? id;
}

function nomeTurma(projeto: ProjetoGrade, id: string): string {
  return projeto.entidades.turmas.find((t) => t.id === id)?.nome ?? id;
}

function nomeProfessor(projeto: ProjetoGrade, id: string): string {
  return projeto.entidades.professores.find((p) => p.id === id)?.nome ?? id;
}

export function nomeEvento(projeto: ProjetoGrade, id: string): string {
  const evento = projeto.matrizCurricular.find((e) => e.id === id);
  if (!evento) return id;
  const turmas = enumerar(evento.idTurmas.map((idTurma) => nomeTurma(projeto, idTurma)), Infinity);
  return `${nomeDisciplina(projeto, evento.idDisciplina)} (${turmas})`;
}

/** O turno só entra na frase quando há mais de um para confundir. */
function nomeTurno(projeto: ProjetoGrade, idTurno: string): string {
  if (projeto.calendario.turnos.length < 2) return "";
  return ` (${projeto.calendario.turnos.find((t) => t.id === idTurno)?.nome ?? idTurno})`;
}

function nomeTempo(projeto: ProjetoGrade, idTurno: string, indice: number): string {
  const turno = projeto.calendario.turnos.find((t) => t.id === idTurno);
  return turno?.tempos.find((t) => t.indice === indice)?.rotulo ?? `${indice + 1}º tempo`;
}

/** A regra em uma frase. `maximoNomes` limita quantas turmas, professores ou horários são citados. */
export function descreverCondicaoRegra(
  regra: RegraPersonalizada,
  projeto: ProjetoGrade,
  maximoNomes = NOMES_NA_FRASE,
): string {
  const professores = (ids: readonly string[]) =>
    enumerar(ids.map((id) => nomeProfessor(projeto, id)), maximoNomes);
  const asTurmas = (ids: readonly string[]) =>
    `${ids.length > 1 ? "as turmas" : "a turma"} ${enumerar(ids.map((id) => nomeTurma(projeto, id)), maximoNomes)}`;
  const nasTurmas = (ids: readonly string[]) => `n${asTurmas(ids)}`;
  const tempos = (idTurno: string, indices: readonly number[]) =>
    `${enumerar(indices.map((indice) => nomeTempo(projeto, idTurno, indice)), Infinity)}${nomeTurno(projeto, idTurno)}`;

  switch (regra.tipo) {
    case "maximo_consecutivas": {
      const alvos = regra.tipoAlvo === "professor" ? professores(regra.idsAlvos) : asTurmas(regra.idsAlvos);
      return `Limitar ${alvos} a ${contar(regra.maximoTempos, "aula por vez", "aulas seguidas")}`;
    }
    case "maximo_dias_trabalho":
      return `Limitar ${professores(regra.idsProfessores)} a ${contar(regra.maximoDias, "dia", "dias")} de trabalho por semana`;
    case "evitar_apos_disciplina": {
      const primeira = nomeDisciplina(projeto, regra.idDisciplinaPrimeira);
      const segunda = nomeDisciplina(projeto, regra.idDisciplinaSegunda);
      const excecao = regra.ignorarSeSeparadasPorIntervalo ? ", exceto com intervalo entre elas" : "";
      return `Proibir ${segunda} logo após ${primeira} ${nasTurmas(regra.idsTurmas)}${excecao}`;
    }
    case "descanso_interjornada":
      return (
        `Após ${tempos(regra.idTurnoFinal, regra.indicesTemposFinais)}, garantir descanso em ` +
        `${tempos(regra.idTurnoInicial, regra.indicesTemposIniciais)} do dia seguinte para ${professores(regra.idsProfessores)}`
      );
    case "eventos_sincronizados":
      return `Manter no mesmo horário ${enumerar(regra.idsEventos.map((id) => nomeEvento(projeto, id)), maximoNomes)}`;
    case "preferencia_faixa_horaria": {
      const alvos = {
        professor: () => professores(regra.idsAlvos),
        turma: () => asTurmas(regra.idsAlvos),
        disciplina: () => enumerar(regra.idsAlvos.map((id) => nomeDisciplina(projeto, id)), maximoNomes),
        evento: () => enumerar(regra.idsAlvos.map((id) => nomeEvento(projeto, id)), maximoNomes),
      }[regra.tipoAlvo]();
      const [primeiro, ...outros] = regra.horarios;
      const noMesmoTurno = primeiro !== undefined && outros.every((h) => h.idTurno === primeiro.idTurno);
      const horarios = regra.horarios.map(
        (h) =>
          `${nomeDiaSemana(h.dia)} ${nomeTempo(projeto, h.idTurno, h.indiceTempo)}${noMesmoTurno ? "" : nomeTurno(projeto, h.idTurno)}`,
      );
      const turno = noMesmoTurno ? nomeTurno(projeto, primeiro.idTurno) : "";
      return `${ACOES_FAIXA[regra.acao]} ${alvos} em ${enumerar(horarios, maximoNomes)}${turno}`;
    }
    case "intervalo_minimo_dias":
      return `Manter ao menos ${contar(regra.minimoDias, "dia", "dias")} de intervalo entre aulas de ${nomeDisciplina(projeto, regra.idDisciplina)} ${nasTurmas(regra.idsTurmas)}`;
    case "maximo_aulas_dia_disciplina":
      return `Limitar ${nomeDisciplina(projeto, regra.idDisciplina)} a ${contar(regra.maximoAulasPorDia, "aula", "aulas")} por dia ${nasTurmas(regra.idsTurmas)}`;
  }
}

/** A regra citada fora da tela de Regras, com a mesma frase de lá. */
export function nomearRegra(
  projeto: ProjetoGrade,
  { origem, idRegra }: { origem: string; idRegra: string },
): string | undefined {
  if (origem !== "personalizada") return DIRETRIZES_GLOBAIS.find(({ chave }) => chave === idRegra)?.titulo;
  const regra = projeto.restricoes.regrasPersonalizadas.find(({ id }) => id === idRegra);
  return regra && descreverCondicaoRegra(regra, projeto);
}

/** O peso só aparece onde conta: a regra obrigatória é cumprida sempre, seja ele qual for. */
export function descreverNaturezaRegra(regra: Pick<RegraPersonalizada, "rigor" | "peso">): string {
  if (regra.rigor === "obrigatoria") return "Obrigatória";
  const nivel = nivelPorPeso(regra.peso);
  return `Preferencial, ${nivel.chave === "personalizada" ? `peso ${regra.peso}` : nivel.rotulo.toLowerCase()}`;
}

/** O que ainda falta escolher na regra; `null` quando ela está completa. */
export function faltaNaRegra(regra: RegraPersonalizada): string | null {
  if ("idsAlvos" in regra && regra.idsAlvos.length === 0) return "Escolha a quem a regra se aplica.";
  if ("idsProfessores" in regra && regra.idsProfessores.length === 0) return "Escolha ao menos um professor.";
  if ("idsTurmas" in regra && regra.idsTurmas.length === 0) return "Escolha ao menos uma turma.";
  switch (regra.tipo) {
    case "evitar_apos_disciplina":
      return regra.idDisciplinaPrimeira === regra.idDisciplinaSegunda ? "Escolha duas disciplinas diferentes." : null;
    case "descanso_interjornada":
      return regra.indicesTemposFinais.length === 0 || regra.indicesTemposIniciais.length === 0
        ? "Escolha os tempos dos dois dias."
        : null;
    case "eventos_sincronizados":
      return regra.idsEventos.length < 2 ? "Escolha ao menos dois eventos." : null;
    case "preferencia_faixa_horaria":
      return regra.horarios.length === 0 ? "Marque ao menos um horário." : null;
    default:
      return null;
  }
}

/**
 * Na diretriz obrigatória o peso não tem efeito, salvo nas janelas com teto diário: o teto é o que obriga,
 * e as janelas dentro dele continuam sendo reduzidas pelo peso.
 */
export function pesoTemEfeito(diretriz: { rigor: RegraPersonalizada["rigor"]; limiteJanelasPorDia?: number }): boolean {
  return diretriz.rigor === "preferencial" || diretriz.limiteJanelasPorDia !== undefined;
}

export function rotuloSugeridoRegra(regra: RegraPersonalizada, projeto: ProjetoGrade): string {
  const texto = descreverCondicaoRegra(regra, projeto);
  return texto.length > 160 ? `${texto.slice(0, 159)}…` : texto;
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
    normalizarTexto(`${descreverCondicaoRegra(regra, projeto, Infinity)} ${descreverNaturezaRegra(regra)}`).includes(alvo)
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

/** A grade acompanha a exclusão quando ela é gravada: conferir aqui esconderia os avisos do que mudou. */
export function excluirRegraPersonalizada(
  projetoEntrada: ProjetoGrade,
  idRegra: string,
): { ok: true; projeto: ProjetoGrade } | { ok: false; motivos: string[] } {
  if (!projetoEntrada.restricoes.regrasPersonalizadas.some((r) => r.id === idRegra)) {
    return { ok: false, motivos: ["Regra não encontrada."] };
  }
  const projeto = structuredClone(projetoEntrada);
  projeto.restricoes.regrasPersonalizadas = projeto.restricoes.regrasPersonalizadas.filter((r) => r.id !== idRegra);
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
