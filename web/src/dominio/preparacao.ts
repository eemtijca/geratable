import { projetoGradeSchema, type ProjetoGrade } from "../contratos/projetoGrade";
import { conferirProjeto } from "./coerencia";
import { A_DEFINIR } from "./matriz";
import { calcularProntidao } from "./prontidao";
import { contar, enumerar } from "./utilidades";

export const TITULOS = {
  preparacao: "Preparação",
  escola: "Qual é a escola?",
  calendario: "Em quais dias e horários a escola funciona?",
  turmas: "Quais turmas a escola tem?",
  salas: "Salas e outros espaços",
  disciplinas: "Quais disciplinas a escola oferece?",
  professores: "Quem ensina e quais disciplinas assume?",
  aulas: "Aulas de cada turma",
  preferencias: "O que a escola prefere?",
  revisao: "Revisar preparação",
  geracao: "Gerando horários",
  avancado: "O que falta para abrir no Modo avançado?",
  resultado: "Resultado da geração",
  uso: "Horários da escola",
  horarios: "Horários por turma",
  exportar: "Exportar horários",
  ajustar: "Ajustar dados",
  versoes: "Comparar versões",
} as const;

export type TelaGuiada = keyof typeof TITULOS;
export type Passo =
  | "escola"
  | "calendario"
  | "turmas"
  | "salas"
  | "disciplinas"
  | "professores"
  | "aulas"
  | "preferencias"
  | "revisao"
  | "geracao";
export interface Pendencia {
  passo: Passo;
  motivo: string;
  idTurma?: string;
}

interface Fase {
  numero: number;
  titulo: string;
  passos: Passo[];
  estado: "Não iniciada" | "Em preparação" | "Completa" | "Precisa de atenção";
  destino: Passo;
  resumo: string;
  impedimento?: string;
}

/** A opção de usar salas próprias é reconhecível pelos próprios vínculos, inclusive depois de desfazer. */
export function precisaReverSalas({ entidades: { salas, turmas }, matrizCurricular }: ProjetoGrade) {
  return (
    salas.length !== turmas.length ||
    turmas.some(
      (t) =>
        !salas.some(
          (s) => s.id === t.idSalaBase && s.nome === `Sala ${t.nome}` && !s.disciplinasExclusivas.length,
        ),
    ) ||
    matrizCurricular.some((e) => e.requisitoSala.modo === "sala_especifica")
  );
}

const passoPorCampo: Record<string, Passo> = {
  projeto: "escola",
  calendario: "calendario",
  unidades: "escola",
  turmas: "turmas",
  salas: "salas",
  disciplinas: "disciplinas",
  professores: "professores",
  restricoes: "preferencias",
};

/** O mínimo para poder preservar um arquivo portátil, não a garantia de que haverá horários. */
export function requisitosMinimos(dados: ProjetoGrade): Pendencia[] {
  const { projeto, calendario, entidades, matrizCurricular } = dados;
  const faltas: Pendencia[] = [];
  if (!projeto.nomeEscola.trim()) faltas.push({ passo: "escola", motivo: "Informe o nome da escola." });
  if (!Number.isInteger(projeto.anoLetivo) || projeto.anoLetivo < 2000 || projeto.anoLetivo > 2100) {
    faltas.push({ passo: "escola", motivo: "Informe o ano letivo entre 2000 e 2100." });
  }
  if (!calendario.diasLetivos.length)
    faltas.push({ passo: "calendario", motivo: "Escolha ao menos um dia letivo." });
  if (!calendario.turnos.some((t) => t.tempos.length)) {
    faltas.push({ passo: "calendario", motivo: "Defina um turno com horários de aula." });
  }
  if (!entidades.turmas.length) faltas.push({ passo: "turmas", motivo: "Cadastre ao menos uma turma." });
  if (!entidades.salas.length)
    faltas.push({ passo: "salas", motivo: "Cadastre uma sala ou crie uma para cada turma." });
  if (!entidades.disciplinas.length)
    faltas.push({ passo: "disciplinas", motivo: "Adicione ao menos uma disciplina." });
  if (!entidades.professores.length)
    faltas.push({ passo: "professores", motivo: "Cadastre ao menos um professor." });
  if (!matrizCurricular.length)
    faltas.push({ passo: "aulas", motivo: "Atribua ao menos uma aula a um professor." });
  if (faltas.length) return faltas;
  const validado = projetoGradeSchema.safeParse(dados);
  if (!validado.success) {
    for (const erro of validado.error.issues) {
      const campo = String(erro.path[0] === "entidades" ? erro.path[1] : erro.path[0]);
      const passo = passoPorCampo[campo] ?? "aulas";
      if (!faltas.some((f) => f.passo === passo)) {
        faltas.push({ passo, motivo: "Revise os dados e vínculos desta seção antes de continuar." });
      }
    }
  }
  return faltas;
}

export function validarConversao(dados: ProjetoGrade) {
  const pendencias = requisitosMinimos(dados);
  if (pendencias.length) return { ok: false as const, motivo: pendencias[0]!.motivo };
  const conferido = conferirProjeto(dados);
  if (!conferido.ok) return conferido;
  // Não converter se a conferência tiver de descartar parte do preenchimento.
  if (conferido.avisos.length) return { ok: false as const, motivo: conferido.avisos.join(" ") };
  return conferido;
}

export function mapaPreparacao(dados: ProjetoGrade, salasImportadas = false) {
  const { entidades, calendario, matrizCurricular: aulas, projeto } = dados;
  const { turmas, salas, disciplinas, professores } = entidades;
  const relatorio = calcularProntidao(dados);
  const minimos = requisitosMinimos(dados);
  const bloqueios = [...minimos];
  const avisos: Pendencia[] = [];
  const aulasSemProfessor = new Set(professores.filter((p) => p.nome === A_DEFINIR).map((p) => p.id));
  for (const turma of relatorio.turmas) {
    const { idTurma, nome, aulasPlanejadas, capacidadeSemanal } = turma;
    if (aulasPlanejadas === 0) {
      bloqueios.push({ passo: "aulas", idTurma, motivo: `Defina as aulas de ${nome}.` });
    } else if (aulasPlanejadas > capacidadeSemanal) {
      bloqueios.push({
        passo: "aulas",
        idTurma,
        motivo: `${nome} tem ${aulasPlanejadas} aulas para ${capacidadeSemanal} horários.`,
      });
    } else if (
      aulas.some((a) => a.idTurmas.includes(idTurma) && a.idProfessores.some((id) => aulasSemProfessor.has(id)))
    ) {
      bloqueios.push({
        passo: "aulas",
        idTurma,
        motivo: `Escolha quem dará as aulas de ${nome} que ainda estão sem professor.`,
      });
    }
  }
  for (const p of relatorio.professores) {
    const limite = Math.min(p.horariosDisponiveis, p.cargaSemanalMaxima);
    if (p.aulasAtribuidas > limite || p.aulasAtribuidas < p.cargaSemanalMinima) {
      const condicao =
        p.aulasAtribuidas > limite
          ? `pode assumir até ${limite}`
          : `precisa assumir pelo menos ${p.cargaSemanalMinima}`;
      bloqueios.push({
        passo: "professores",
        motivo: `${p.nome} tem ${contar(p.aulasAtribuidas, "aula", "aulas")} e ${condicao} na semana.`,
      });
    } else if (p.horariosDisponiveis === p.aulasAtribuidas && p.aulasAtribuidas) {
      avisos.push({ passo: "professores", motivo: `Todas as horas disponíveis de ${p.nome} serão necessárias.` });
    }
  }
  for (const etapa of relatorio.etapas) {
    if (etapa.estado !== "ambar" || ["professores", "matriz"].includes(etapa.chave)) continue;
    avisos.push({
      passo: etapa.chave === "espacos" || etapa.chave === "turmas" ? "salas" : passoPorCampo[etapa.chave]!,
      motivo: etapa.resumo + ".",
    });
  }
  const falta = (passo: Passo) => bloqueios.find((p) => p.passo === passo);
  const impedimentos: Partial<Record<Passo, string>> = {
    turmas: falta("calendario") ? "Escolha dias e horários antes de cadastrar turmas." : undefined,
    professores: !disciplinas.length ? "Adicione uma disciplina antes de cadastrar professores." : undefined,
    aulas: !turmas.length
      ? "Cadastre ao menos uma turma para definir as aulas."
      : !disciplinas.length
        ? "Cadastre uma disciplina para definir as aulas."
        : !professores.length
          ? "Cadastre quem dará as aulas."
          : undefined,
    geracao: bloqueios.length ? "Resolva as pendências da revisão antes de gerar horários." : undefined,
  };
  const fases: Fase[] = [];
  function incluir(titulo: string, passos: Passo[], iniciou: boolean, resumo: string, atencao = false) {
    const pendencia = passos.map(falta).find(Boolean);
    const destino = pendencia?.passo ?? passos[0]!;
    const impedimento = impedimentos[passos[0]!];
    fases.push({
      numero: fases.length + 1,
      titulo,
      passos,
      destino,
      impedimento,
      resumo: impedimento ?? pendencia?.motivo ?? resumo,
      estado: atencao
        ? "Precisa de atenção"
        : !pendencia
          ? "Completa"
          : iniciou
            ? "Em preparação"
            : "Não iniciada",
    });
  }
  const comSalas = salasImportadas || precisaReverSalas(dados);
  incluir(
    "Escola e horários",
    ["escola", "calendario"],
    !!(projeto.nomeEscola || projeto.anoLetivo || calendario.turnos.length || calendario.diasLetivos.length),
    `${contar(calendario.diasLetivos.length, "dia letivo", "dias letivos")} e ${contar(calendario.turnos.length, "turno", "turnos")}`,
  );
  incluir(
    "Turmas e salas",
    comSalas || falta("salas") ? ["turmas", "salas"] : ["turmas"],
    !!(turmas.length || salas.length),
    `${contar(turmas.length, "turma", "turmas")} e ${contar(salas.length, "sala", "salas")}`,
  );
  incluir(
    "Disciplinas e professores",
    ["disciplinas", "professores"],
    !!(disciplinas.length || professores.length),
    `${contar(disciplinas.length, "disciplina", "disciplinas")} e ${contar(professores.length, "professor", "professores")}`,
    !!(professores.length && falta("professores")),
  );
  incluir(
    "Aulas de cada turma",
    ["aulas"],
    !!aulas.length,
    contar(
      aulas.reduce((s, a) => s + a.aulasSemanais, 0),
      "aula por semana",
      "aulas por semana",
    ),
    !!(aulas.length && falta("aulas")),
  );
  incluir("Preferências", ["preferencias"], true, "Confira as escolhas da escola.");
  incluir(
    "Revisão e geração",
    ["revisao", "geracao"],
    false,
    bloqueios.length
      ? contar(bloqueios.length, "pendência para resolver", "pendências para resolver")
      : "Tudo pronto para a revisão.",
  );
  if (bloqueios.length) fases[5]!.estado = aulas.length ? "Precisa de atenção" : "Não iniciada";
  const proxima = fases.find((fase) => fase.estado !== "Completa" && !fase.impedimento) ?? fases[5]!;
  return { fases, proxima, impedimentos, minimos, bloqueios, avisos, relatorio, comSalas };
}

export type MapaPreparacao = ReturnType<typeof mapaPreparacao>;

export function impactoAlteracao(dados: ProjetoGrade, tipo: "turno" | "turma" | "dia", chave: string | number) {
  const turmas = dados.entidades.turmas.filter(
    (t) => tipo === "dia" || (tipo === "turno" ? t.idTurno : t.id) === chave,
  );
  const ids = new Set(turmas.map((t) => t.id));
  const eventos = dados.matrizCurricular.filter((a) => a.idTurmas.some((id) => ids.has(id)));
  const professores = dados.entidades.professores.filter(
    (p) =>
      eventos.some((e) => e.idProfessores.includes(p.id)) ||
      p.disponibilidade.some((d) => (tipo === "turno" ? d.idTurno === chave : tipo === "dia" && d.dia === chave)),
  );
  const aulas = eventos.reduce((s, e) => s + e.aulasSemanais, 0);
  const fases = [
    turmas.length && "Turmas e salas",
    professores.length && "Disciplinas e professores",
    aulas && "Aulas de cada turma",
  ].filter((t): t is string => !!t);
  const resumo = enumerar([
    contar(turmas.length, "turma", "turmas"),
    contar(aulas, "aula", "aulas"),
    contar(professores.length, "professor", "professores"),
  ]);
  return { turmas: turmas.length, aulas, professores: professores.length, fases, resumo };
}
