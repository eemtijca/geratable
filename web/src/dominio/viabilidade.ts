// Avaliador rápido de viabilidade por slot para a grade interativa.
import type { RequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import type { Alocacao, ResultadoOtimizacao } from "../contratos/resultado";
import type { Professor, Sala, Turma } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { RegraPersonalizada } from "../contratos/restricoes";
import type { PesosPerturbacao, SlotGrade } from "./tipos";

export type EstadoSlotViabilidade = "livre" | "aviso" | "troca" | "bloqueado";

export interface ResultadoSlotViabilidade extends SlotGrade {
  chave: string;
  estado: EstadoSlotViabilidade;
  motivo?: string;
  deltaPontuacao?: number;
  idAlocacaoTroca?: string;
}

export interface ContextoViabilidade {
  requisicao: RequisicaoOtimizacao;
  alocacoes: Alocacao[];
  alocacoesPorId: Map<string, Alocacao>;
  eventos: Map<string, EventoMatriz>;
  turmas: Map<string, Turma>;
  professores: Map<string, Professor>;
  salas: Map<string, Sala>;
  grupos: Map<string, { id: string; nome: string; idsSalas: string[] }>;
  eventosPorTurma: Map<string, string[]>;
  eventosPorEventoDisciplina?: never;
  alocacoesPorEvento: Map<string, string[]>;
  alocacoesPorTurma: Map<string, string[]>;
  alocacoesPorProfessor: Map<string, string[]>;
  alocacoesPorSala: Map<string, string[]>;
  descendentes: Map<string, string[]>;
  ancestrais: Map<string, string[]>;
  tempos: Map<string, { indice: number; inicioMinutos: number; fimMinutos: number; intervaloAposMinutos: number }[]>;
  periodos: Map<string, [number, number]>;
  dias: number[];
  diasSet: Set<number>;
  turnosOrdenados: string[];
  disponibilidade: Map<string, string>;
  preferencias: Set<string>;
  professoresComPreferencia: Set<string>;
  deslocamentos: Map<string, number>;
  travas: { id: string; idEvento: string; dia: number; idTurno: string; indiceTempo: number; idSala?: string }[];
  basePorEvento: Map<string, Alocacao[]>;
  pesosPerturbacao: PesosPerturbacao;
  chaveVazia: Map<string, SlotGrade>;
  /** A grade sem a aula avaliada, quando ela ainda está fora: é o “antes” na comparação das regras. */
  semAulaNova?: ContextoViabilidade;
}

interface AlocVirtual extends SlotGrade {
  id: string;
  idEvento: string;
  idSala?: string;
}

function chaveSlot(slot: SlotGrade): string {
  return `${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`;
}

function chaveTempo(idTurno: string, indice: number): string {
  return `${idTurno}|${indice}`;
}

function mesmoSlot(a: SlotGrade, b: SlotGrade): boolean {
  return a.dia === b.dia && a.idTurno === b.idTurno && a.indiceTempo === b.indiceTempo;
}

function adicionarEmMapaDeLista(mapa: Map<string, string[]>, chave: string, id: string): void {
  const lista = mapa.get(chave);
  if (lista) lista.push(id);
  else mapa.set(chave, [id]);
}

export function prepararContextoViabilidade(
  requisicao: RequisicaoOtimizacao,
  resultado: ResultadoOtimizacao,
): ContextoViabilidade {
  const dias = [...requisicao.calendario.diasLetivos].sort((a, b) => a - b);
  const diasSet = new Set(dias);
  const turnosOrdenados = requisicao.calendario.turnos.map((t) => t.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tempos = new Map<string, { indice: number; inicioMinutos: number; fimMinutos: number; intervaloAposMinutos: number }[]>();
  const periodos = new Map<string, [number, number]>();
  for (const turno of requisicao.calendario.turnos) {
    tempos.set(turno.id, turno.tempos);
    for (const tempo of turno.tempos) {
      const base = 0;
      periodos.set(chaveTempo(turno.id, tempo.indice), [
        base + tempo.inicioMinutos,
        base + tempo.fimMinutos,
      ]);
    }
  }
  const eventos = new Map(requisicao.matrizCurricular.map((e) => [e.id, e]));
  const turmas = new Map(requisicao.entidades.turmas.map((t) => [t.id, t]));
  const professores = new Map(requisicao.entidades.professores.map((p) => [p.id, p]));
  const salas = new Map(requisicao.entidades.salas.map((s) => [s.id, s]));
  const grupos = new Map(requisicao.entidades.gruposRecursos.map((g) => [g.id, g]));

  const eventosPorTurma = new Map<string, string[]>();
  for (const evento of requisicao.matrizCurricular) {
    for (const idTurma of evento.idTurmas) adicionarEmMapaDeLista(eventosPorTurma, idTurma, evento.id);
  }
  const descendentes = new Map<string, string[]>();
  const ancestrais = new Map<string, string[]>();
  for (const [idTurma, turma] of turmas) {
    let atual: string | undefined = turma.idTurmaPai;
    const vistos = new Set<string>([idTurma]);
    while (atual !== undefined && turmas.has(atual) && !vistos.has(atual)) {
      vistos.add(atual);
      adicionarEmMapaDeLista(descendentes, atual, idTurma);
      adicionarEmMapaDeLista(ancestrais, idTurma, atual);
      atual = turmas.get(atual)?.idTurmaPai;
    }
  }

  const disponibilidade = new Map<string, string>();
  const preferencias = new Set<string>();
  const professoresComPreferencia = new Set<string>();
  for (const professor of requisicao.entidades.professores) {
    for (const item of professor.disponibilidade) {
      const chave = `${professor.id}|${item.dia}|${item.idTurno}|${item.indiceTempo}`;
      disponibilidade.set(chave, item.status);
      if (item.status === "preferencial") {
        preferencias.add(chave);
        professoresComPreferencia.add(professor.id);
      }
    }
  }
  const deslocamentos = new Map<string, number>();
  for (const unidade of requisicao.entidades.unidades) {
    for (const [destino, minutos] of Object.entries(unidade.deslocamentosMinutos)) {
      deslocamentos.set(`${unidade.id}|${destino}`, minutos);
    }
  }

  const alocacoes = resultado.alocacoes.map((a) => ({ ...a }));
  const alocacoesPorId = new Map(alocacoes.map((a) => [a.id, a]));
  const alocacoesPorEvento = new Map<string, string[]>();
  const alocacoesPorTurma = new Map<string, string[]>();
  const alocacoesPorProfessor = new Map<string, string[]>();
  const alocacoesPorSala = new Map<string, string[]>();
  for (const aloc of alocacoes) {
    adicionarEmMapaDeLista(alocacoesPorEvento, aloc.idEvento, aloc.id);
    const evento = eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const idTurma of evento.idTurmas) adicionarEmMapaDeLista(alocacoesPorTurma, idTurma, aloc.id);
    for (const idProfessor of evento.idProfessores) adicionarEmMapaDeLista(alocacoesPorProfessor, idProfessor, aloc.id);
    if (aloc.idSala !== undefined) adicionarEmMapaDeLista(alocacoesPorSala, aloc.idSala, aloc.id);
  }
  const basePorEvento = new Map<string, Alocacao[]>();
  if (requisicao.perturbacao.ativa) {
    for (const aloc of requisicao.alocacoesBase ?? []) {
      const lista = basePorEvento.get(aloc.idEvento);
      if (lista) lista.push(aloc);
      else basePorEvento.set(aloc.idEvento, [aloc]);
    }
  }

  return {
    requisicao,
    alocacoes,
    alocacoesPorId,
    eventos,
    turmas,
    professores,
    salas,
    grupos,
    eventosPorTurma,
    alocacoesPorEvento,
    alocacoesPorTurma,
    alocacoesPorProfessor,
    alocacoesPorSala,
    descendentes,
    ancestrais,
    tempos,
    periodos,
    dias,
    diasSet,
    turnosOrdenados,
    disponibilidade,
    preferencias,
    professoresComPreferencia,
    deslocamentos,
    travas: requisicao.travas ?? [],
    basePorEvento,
    pesosPerturbacao: requisicao.perturbacao.pesos,
    chaveVazia: new Map(),
  };
}

function slotOriginal(ctx: ContextoViabilidade, idAlocacao: string): SlotGrade {
  const aloc = ctx.alocacoesPorId.get(idAlocacao)!;
  return {
    dia: aloc.dia,
    idTurno: aloc.idTurno,
    indiceTempo: aloc.indiceTempo,
    ...(aloc.idSala !== undefined ? { idSala: aloc.idSala } : {}),
  };
}

function salaEfetiva(
  ctx: ContextoViabilidade,
  idAlocacao: string,
  overrides: Map<string, SlotGrade>,
): string | undefined {
  const override = overrides.get(idAlocacao);
  if (override?.idSala !== undefined) return override.idSala;
  return ctx.alocacoesPorId.get(idAlocacao)?.idSala;
}

function slotComOverride(
  ctx: ContextoViabilidade,
  idAlocacao: string,
  overrides: Map<string, SlotGrade>,
): SlotGrade {
  return overrides.get(idAlocacao) ?? slotOriginal(ctx, idAlocacao);
}

function alocacoesDoEvento(
  ctx: ContextoViabilidade,
  idEvento: string,
  overrides: Map<string, SlotGrade>,
): AlocVirtual[] {
  const ids = ctx.alocacoesPorEvento.get(idEvento) ?? [];
  const resultado: AlocVirtual[] = [];
  for (const id of ids) {
    const slot = slotComOverride(ctx, id, overrides);
    const idSala = salaEfetiva(ctx, id, overrides);
    resultado.push({
      id,
      idEvento,
      dia: slot.dia,
      idTurno: slot.idTurno,
      indiceTempo: slot.indiceTempo,
      ...(idSala !== undefined ? { idSala } : {}),
    });
  }
  return resultado;
}

function alocacoesDoProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  overrides: Map<string, SlotGrade>,
): AlocVirtual[] {
  const ids = ctx.alocacoesPorProfessor.get(idProfessor) ?? [];
  return ids.map((id) => {
    const base = ctx.alocacoesPorId.get(id)!;
    const slot = slotComOverride(ctx, id, overrides);
    const idSala = salaEfetiva(ctx, id, overrides);
    return {
      id,
      idEvento: base.idEvento,
      dia: slot.dia,
      idTurno: slot.idTurno,
      indiceTempo: slot.indiceTempo,
      ...(idSala !== undefined ? { idSala } : {}),
    };
  });
}

function alocacoesDaTurma(
  ctx: ContextoViabilidade,
  idTurma: string,
  overrides: Map<string, SlotGrade>,
): AlocVirtual[] {
  const ids = ctx.alocacoesPorTurma.get(idTurma) ?? [];
  return ids.map((id) => {
    const base = ctx.alocacoesPorId.get(id)!;
    const slot = slotComOverride(ctx, id, overrides);
    const idSala = salaEfetiva(ctx, id, overrides);
    return {
      id,
      idEvento: base.idEvento,
      dia: slot.dia,
      idTurno: slot.idTurno,
      indiceTempo: slot.indiceTempo,
      ...(idSala !== undefined ? { idSala } : {}),
    };
  });
}

function periodoDoSlot(ctx: ContextoViabilidade, slot: SlotGrade): [number, number] {
  const tempo = ctx.tempos.get(slot.idTurno)?.find((t) => t.indice === slot.indiceTempo);
  if (!tempo) return [0, 0];
  const baseDia = (slot.dia - 1) * 2000;
  return [baseDia + tempo.inicioMinutos, baseDia + tempo.fimMinutos];
}

function sobrepoe(ctx: ContextoViabilidade, a: SlotGrade, b: SlotGrade): boolean {
  if (a.dia !== b.dia) return false;
  const [inicioA, fimA] = periodoDoSlot(ctx, a);
  const [inicioB, fimB] = periodoDoSlot(ctx, b);
  return inicioA < fimB && inicioB < fimA;
}

function segmentosTurno(
  ctx: ContextoViabilidade,
  idTurno: string,
): number[][] {
  const lista = ctx.tempos.get(idTurno) ?? [];
  const segmentos: number[][] = [];
  let atual: number[] = [];
  for (let i = 0; i < lista.length; i++) {
    const tempo = lista[i]!;
    atual.push(tempo.indice);
    if (tempo.intervaloAposMinutos > 0 || i === lista.length - 1) {
      segmentos.push(atual);
      atual = [];
    }
  }
  return segmentos;
}

function unidadeEvento(ctx: ContextoViabilidade, evento: EventoMatriz): string {
  const req = evento.requisitoSala;
  if (req.modo === "sala_base") {
    for (const idTurma of evento.idTurmas) {
      const turma = ctx.turmas.get(idTurma);
      if (turma?.idSalaBase) {
        const sala = ctx.salas.get(turma.idSalaBase);
        if (sala) return sala.idUnidade;
      }
    }
  } else if (req.modo === "sala_especifica" && req.idSala) {
    const sala = ctx.salas.get(req.idSala);
    if (sala) return sala.idUnidade;
  } else if (req.modo === "grupo_recursos" && req.idGrupoRecursos) {
    const grupo = ctx.grupos.get(req.idGrupoRecursos);
    if (grupo) {
      for (const idSala of grupo.idsSalas) {
        const sala = ctx.salas.get(idSala);
        if (sala) return sala.idUnidade;
      }
    }
  }
  for (const idTurma of evento.idTurmas) {
    const turma = ctx.turmas.get(idTurma);
    if (turma) return turma.idUnidade;
  }
  return "";
}

function validarSlotNoEvento(
  ctx: ContextoViabilidade,
  evento: EventoMatriz,
  slot: SlotGrade,
): string | null {
  if (!ctx.diasSet.has(slot.dia)) return "Dia não letivo";
  const tempos = ctx.tempos.get(slot.idTurno);
  if (!tempos || !tempos.some((t) => t.indice === slot.indiceTempo)) {
    return "Turno ou tempo inválido";
  }
  const turnosEvento = new Set<string>();
  for (const idTurma of evento.idTurmas) {
    const turma = ctx.turmas.get(idTurma);
    if (turma) turnosEvento.add(turma.idTurno);
  }
  if (turnosEvento.size > 0 && !turnosEvento.has(slot.idTurno)) {
    return "Fora do turno das turmas";
  }
  for (const idProfessor of evento.idProfessores) {
    const status = ctx.disponibilidade.get(
      `${idProfessor}|${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`,
    );
    if (status === "indisponivel") return "Professor indisponível neste horário";
  }
  return null;
}

/** Com aulas do evento ainda fora da grade, sobram blocos do padrão: basta que os alocados estejam inteiros. */
function particionaBlocosRigidos(
  ctx: ContextoViabilidade,
  evento: EventoMatriz,
  slots: SlotGrade[],
): boolean {
  if (slots.length === 0) return true;
  const contagem = new Map<number, number>();
  for (const bloco of evento.padraoBlocos) contagem.set(bloco, (contagem.get(bloco) ?? 0) + 1);
  const ordenados = [...slots].sort((a, b) => a.dia - b.dia || a.idTurno.localeCompare(b.idTurno) || a.indiceTempo - b.indiceTempo);
  const memo = new Map<string, boolean>();
  function rec(rest: SlotGrade[], cnt: Map<number, number>): boolean {
    if (rest.length === 0) return true;
    const chaveCnt = [...cnt.entries()].filter(([, v]) => v > 0).sort(([a], [b]) => a - b).map(([k, v]) => `${k}:${v}`).join(",");
    const chaveRest = rest.map((s) => `${s.dia},${s.idTurno},${s.indiceTempo}`).join(";");
    const chave = `${chaveRest}|${chaveCnt}`;
    const visto = memo.get(chave);
    if (visto !== undefined) return visto;
    const primeiro = rest[0]!;
    const restSet = new Set(rest.map(chaveSlot));
    for (const tamanho of [...cnt.entries()].filter(([, v]) => v > 0).map(([k]) => k).sort((a, b) => a - b)) {
      const tempos = ctx.tempos.get(primeiro.idTurno);
      if (!tempos || primeiro.indiceTempo + tamanho > tempos.length) continue;
      const bloco: SlotGrade[] = [];
      for (let k = 0; k < tamanho; k++) {
        bloco.push({ dia: primeiro.dia, idTurno: primeiro.idTurno, indiceTempo: primeiro.indiceTempo + k });
      }
      if (bloco.some((s) => !restSet.has(chaveSlot(s)))) continue;
      let valido = true;
      for (let k = 0; k < tamanho - 1; k++) {
        const tempo = tempos.find((t) => t.indice === primeiro.indiceTempo + k);
        if ((tempo?.intervaloAposMinutos ?? 0) > 0 && !evento.permiteDividirNoIntervalo) {
          valido = false;
          break;
        }
      }
      if (!valido) continue;
      const novoCnt = new Map(cnt);
      novoCnt.set(tamanho, (novoCnt.get(tamanho) ?? 0) - 1);
      const blocoSet = new Set(bloco.map(chaveSlot));
      if (rec(rest.filter((s) => !blocoSet.has(chaveSlot(s))), novoCnt)) {
        memo.set(chave, true);
        return true;
      }
    }
    memo.set(chave, false);
    return false;
  }
  return rec(ordenados, contagem);
}

function bondesEvento(
  ctx: ContextoViabilidade,
  evento: EventoMatriz,
  slots: SlotGrade[],
): number {
  const pres = new Set(slots.map(chaveSlot));
  const turnos = [...new Set(evento.idTurmas.map((id) => ctx.turmas.get(id)?.idTurno).filter((v): v is string => Boolean(v)))];
  let bonds = 0;
  for (const dia of ctx.dias) {
    for (const idTurno of turnos) {
      const tempos = ctx.tempos.get(idTurno) ?? [];
      for (let i = 0; i < tempos.length - 1; i++) {
        const intervalo = tempos[i]?.intervaloAposMinutos ?? 0;
        if (intervalo > 0 && !evento.permiteDividirNoIntervalo) continue;
        if (pres.has(chaveSlot({ dia, idTurno, indiceTempo: i })) && pres.has(chaveSlot({ dia, idTurno, indiceTempo: i + 1 }))) {
          bonds++;
        }
      }
    }
  }
  return bonds;
}

function verificarEstrutura(
  ctx: ContextoViabilidade,
  overrides: Map<string, SlotGrade>,
): string | null {
  const alterados = [...overrides.keys()].map((id) => ctx.alocacoesPorId.get(id)!).filter(Boolean);
  const eventosAfetados = new Set(alterados.map((a) => a.idEvento));
  const idsAlocacoesAfetadas = new Set<string>();
  for (const idEvento of eventosAfetados) {
    for (const idAloc of ctx.alocacoesPorEvento.get(idEvento) ?? []) idsAlocacoesAfetadas.add(idAloc);
  }
  for (const idAloc of overrides.keys()) {
    const base = ctx.alocacoesPorId.get(idAloc);
    if (!base) return "Alocação inexistente";
    const evento = ctx.eventos.get(base.idEvento);
    if (!evento) return "Evento inexistente";
    const slot = overrides.get(idAloc)!;
    const erroSlot = validarSlotNoEvento(ctx, evento, slot);
    if (erroSlot) return erroSlot;
    // trava: não permite mover alocação travada
    for (const trava of ctx.travas) {
      if (trava.idEvento === base.idEvento) {
        const slotsEvento = alocacoesDoEvento(ctx, base.idEvento, ctx.chaveVazia);
        const travaSlot: SlotGrade = {
          dia: trava.dia,
          idTurno: trava.idTurno,
          indiceTempo: trava.indiceTempo,
          ...(trava.idSala !== undefined ? { idSala: trava.idSala } : {}),
        };
        const original = slotOriginal(ctx, idAloc);
        if (mesmoSlot(original, travaSlot) && !mesmoSlot(slot, travaSlot)) {
          return "Alocação fixada por trava";
        }
        if (
          mesmoSlot(original, travaSlot) &&
          trava.idSala !== undefined &&
          salaEfetiva(ctx, idAloc, overrides) !== trava.idSala
        ) {
          return "Alocação fixada por trava";
        }
        if (!slotsEvento.some((a) => mesmoSlot(a, travaSlot))) return "Trava seria quebrada";
      }
    }
  }

  for (const idEvento of eventosAfetados) {
    const evento = ctx.eventos.get(idEvento);
    if (!evento) continue;
    const allocs = alocacoesDoEvento(ctx, idEvento, overrides);
    const slots = allocs.map((a) => ({ dia: a.dia, idTurno: a.idTurno, indiceTempo: a.indiceTempo }));
    if (evento.modoGeminacao === "rigido" && !particionaBlocosRigidos(ctx, evento, slots)) {
      return "Bloco geminado rígido seria quebrado";
    }
    if (evento.modoGeminacao === "proibido" && bondesEvento(ctx, evento, slots) > 0) {
      return "Geminação proibida neste evento";
    }
    const porDia = new Map<number, number>();
    for (const slot of slots) porDia.set(slot.dia, (porDia.get(slot.dia) ?? 0) + 1);
    for (const qtd of porDia.values()) {
      if (qtd > evento.maximoAulasPorDia) return "Limite diário do evento excedido";
    }
    // Choques de turma, hierarquia, sala, grupo e professores
    const alunos = evento.idTurmas.reduce((soma, id) => soma + (ctx.turmas.get(id)?.quantidadeAlunos ?? 0), 0);
    const req = evento.requisitoSala;
    for (const aloc of allocs) {
      const slot: SlotGrade = { dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo };
      const movida = overrides.has(aloc.id) || [...overrides.keys()].some((id) => ctx.alocacoesPorId.get(id)?.idEvento === idEvento);
      if (!movida) continue;
      for (const idTurma of evento.idTurmas) {
        for (const outroId of ctx.alocacoesPorTurma.get(idTurma) ?? []) {
          if (outroId === aloc.id) continue;
          const outroSlot = slotComOverride(ctx, outroId, overrides);
          const outroEvento = ctx.eventos.get(ctx.alocacoesPorId.get(outroId)!.idEvento);
          const outroPertence = outroEvento?.idTurmas.includes(idTurma);
          if (!outroPertence) continue;
          // alocações do próprio evento compartilham turma: checar choque (não o mesmo slot)
          if (sobrepoe(ctx, slot, outroSlot) || mesmoSlot(slot, outroSlot)) {
            return `Choque na turma ${ctx.turmas.get(idTurma)?.nome ?? idTurma}`;
          }
        }
        for (const idHierarquia of [...(ctx.ancestrais.get(idTurma) ?? []), ...(ctx.descendentes.get(idTurma) ?? [])]) {
          for (const outroId of ctx.alocacoesPorTurma.get(idHierarquia) ?? []) {
            if (outroId === aloc.id) continue;
            const outroSlot = slotComOverride(ctx, outroId, overrides);
            if (sobrepoe(ctx, slot, outroSlot) || mesmoSlot(slot, outroSlot)) {
              return `Conflito de hierarquia com ${ctx.turmas.get(idHierarquia)?.nome ?? idHierarquia}`;
            }
          }
        }
      }
      for (const idProfessor of evento.idProfessores) {
        const prof = ctx.professores.get(idProfessor);
        const allocsProf = alocacoesDoProfessor(ctx, idProfessor, overrides);
        for (const outro of allocsProf) {
          if (outro.id === aloc.id) continue;
          const outroSlot: SlotGrade = { dia: outro.dia, idTurno: outro.idTurno, indiceTempo: outro.indiceTempo };
          if (mesmoSlot(slot, outroSlot)) return "Professor em duas aulas no mesmo horário";
          if (slot.dia !== outroSlot.dia) continue;
          const [inicioA, fimA] = periodoDoSlot(ctx, slot);
          const [inicioB, fimB] = periodoDoSlot(ctx, outroSlot);
          if (inicioA < fimB && inicioB < fimA) return "Choque de professor em minutos absolutos";
          const eventoOutro = ctx.eventos.get(outro.idEvento);
          const unidadeA = unidadeEvento(ctx, evento);
          const unidadeB = eventoOutro ? unidadeEvento(ctx, eventoOutro) : "";
          if (unidadeA !== unidadeB) {
            if (fimA <= inicioB) {
              const necessario = ctx.deslocamentos.get(`${unidadeA}|${unidadeB}`) ?? 0;
              if (inicioB - fimA < necessario) return "Deslocamento insuficiente entre unidades";
            } else if (fimB <= inicioA) {
              const necessario = ctx.deslocamentos.get(`${unidadeB}|${unidadeA}`) ?? 0;
              if (inicioA - fimB < necessario) return "Deslocamento insuficiente entre unidades";
            }
          }
        }
        if (prof) {
          // Só uma aula que entra na grade aumenta a carga; mover não pode travar quem já está acima do teto.
          if (ctx.semAulaNova && allocsProf.length > prof.cargaSemanalMaxima) {
            return "Carga semanal máxima do professor excedida";
          }
          const diasTrabalho = new Set(allocsProf.map((a) => a.dia));
          if (diasTrabalho.size > prof.maximoDiasTrabalho) return "Limite de dias de trabalho excedido";
          const porDiaProf = new Map<number, number>();
          for (const a of allocsProf) porDiaProf.set(a.dia, (porDiaProf.get(a.dia) ?? 0) + 1);
          for (const q of porDiaProf.values()) if (q > prof.maximoAulasDiarias) return "Limite diário do professor excedido";
          for (const segmento of segmentosTurno(ctx, slot.idTurno)) {
            const ocupados = new Set(allocsProf.filter((a) => a.dia === slot.dia && a.idTurno === slot.idTurno).map((a) => a.indiceTempo));
            let atual = 0;
            let max = 0;
            for (const indice of segmento) {
              if (ocupados.has(indice)) {
                atual++;
                if (atual > max) max = atual;
              } else atual = 0;
            }
            if (max > prof.maximoAulasConsecutivas) return "Limite de aulas consecutivas excedido";
          }
        }
      }
      const idSalaEfetiva = salaEfetiva(ctx, aloc.id, overrides);
      if (idSalaEfetiva !== undefined) {
        const sala = ctx.salas.get(idSalaEfetiva);
        if (!sala) return "Sala inexistente";
        if (sala.capacidade < alunos) return "Sala sem capacidade para os alunos";
        if (req.modo === "sala_especifica" && req.idSala !== idSalaEfetiva) return "Sala diferente da exigida";
        if (req.modo === "grupo_recursos") {
          const grupo = req.idGrupoRecursos ? ctx.grupos.get(req.idGrupoRecursos) : undefined;
          if (!grupo || !grupo.idsSalas.includes(idSalaEfetiva)) return "Sala fora do grupo de recursos";
        }
        if (req.modo === "sala_base") {
          for (const idTurma of evento.idTurmas) {
            const base = ctx.turmas.get(idTurma)?.idSalaBase;
            if (base && base !== idSalaEfetiva) return "Sala diferente da sala base";
          }
        }
        const candidatosSala = new Set<string>([
          ...(ctx.alocacoesPorSala.get(idSalaEfetiva) ?? []),
          ...idsAlocacoesAfetadas,
        ]);
        for (const outroId of candidatosSala) {
          if (outroId === aloc.id) continue;
          if (salaEfetiva(ctx, outroId, overrides) !== idSalaEfetiva) continue;
          const outroSlot = slotComOverride(ctx, outroId, overrides);
          if (sobrepoe(ctx, slot, outroSlot) || mesmoSlot(slot, outroSlot)) return "Sala ocupada neste horário";
        }
      } else if (req.modo !== "qualquer") {
        return "Evento exige sala";
      }
      if (req.modo === "grupo_recursos" && req.idGrupoRecursos) {
        const grupo = ctx.grupos.get(req.idGrupoRecursos);
        if (grupo) {
          const idsGrupo = ctx.alocacoesPorEvento;
          const concorrentes: string[] = [];
          for (const alocId of ctx.alocacoes.map((a) => a.id)) {
            const al = ctx.alocacoesPorId.get(alocId)!;
            const ev = ctx.eventos.get(al.idEvento);
            if (ev?.requisitoSala.modo === "grupo_recursos" && ev.requisitoSala.idGrupoRecursos === grupo.id) {
              concorrentes.push(alocId);
            }
          }
          const ocupadosNoSlot = concorrentes.filter((id) => {
            const s = slotComOverride(ctx, id, overrides);
            return s.dia === slot.dia && s.idTurno === slot.idTurno && Math.abs(s.indiceTempo - slot.indiceTempo) === 0;
          });
          // verificação exata de sobreposição no mesmo grupo
          let maxConc = 0;
          for (const idA of concorrentes) {
            const sA = slotComOverride(ctx, idA, overrides);
            let cont = 0;
            for (const idB of concorrentes) {
              const sB = slotComOverride(ctx, idB, overrides);
              if (mesmoSlot(sA, sB) || sobrepoe(ctx, sA, sB)) cont++;
            }
            if (cont > maxConc) maxConc = cont;
          }
          void idsGrupo;
          void ocupadosNoSlot;
          if (maxConc > grupo.idsSalas.length) return "Capacidade do grupo de recursos excedida";
        }
      }
    }
  }

  // Travas gerais (inclusive de outros eventos)
  for (const trava of ctx.travas) {
    const alvo: SlotGrade = { dia: trava.dia, idTurno: trava.idTurno, indiceTempo: trava.indiceTempo };
    const allocsEvento = alocacoesDoEvento(ctx, trava.idEvento, overrides);
    const encontrada = allocsEvento.find((a) => mesmoSlot(a, alvo));
    if (!encontrada) return `Trava ${trava.id} seria quebrada`;
    if (trava.idSala !== undefined && encontrada.idSala !== trava.idSala) return `Trava ${trava.id} de sala seria quebrada`;
  }

  if (ctx.requisicao.restricoes.globais.priorizarCargaCognitivaAltaInicio.ativa) {
    const diretriz = ctx.requisicao.restricoes.globais.priorizarCargaCognitivaAltaInicio;
    if (diretriz.rigor === "obrigatoria") {
      for (const idAloc of overrides.keys()) {
        const base = ctx.alocacoesPorId.get(idAloc)!;
        const evento = ctx.eventos.get(base.idEvento)!;
        const disciplina = ctx.requisicao.entidades.disciplinas.find((d) => d.id === evento.idDisciplina);
        const novo = overrides.get(idAloc)!;
        if (disciplina?.cargaCognitiva === "alta" && novo.indiceTempo > diretriz.indiceMaximoTempo) {
          return "Carga cognitiva alta fora da faixa inicial";
        }
      }
    }
  }
  return null;
}

function janelasDoProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  overrides: Map<string, SlotGrade>,
): { total: number; grupos: Map<string, number> } {
  const allocs = alocacoesDoProfessor(ctx, idProfessor, overrides);
  const ocupacao = new Map<string, Set<number>>();
  for (const a of allocs) {
    const chave = `${a.dia}|${a.idTurno}`;
    let set = ocupacao.get(chave);
    if (!set) {
      set = new Set();
      ocupacao.set(chave, set);
    }
    set.add(a.indiceTempo);
  }
  let total = 0;
  const grupos = new Map<string, number>();
  for (const dia of ctx.dias) {
    for (const idTurno of ctx.turnosOrdenados) {
      const set = ocupacao.get(`${dia}|${idTurno}`);
      if (!set || set.size === 0) continue;
      let min = Infinity;
      let max = -Infinity;
      for (const v of set) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const q = Math.max(0, max - min + 1 - set.size);
      if (q > 0) {
        grupos.set(`${idProfessor}|${dia}|${idTurno}`, q);
        total += q;
      }
    }
  }
  return { total, grupos };
}

function compactacaoProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  overrides: Map<string, SlotGrade>,
): number {
  const professor = ctx.professores.get(idProfessor);
  if (!professor) return 0;
  let carga = 0;
  for (const evento of ctx.requisicao.matrizCurricular) {
    if (evento.idProfessores.includes(idProfessor)) carga += evento.aulasSemanais;
  }
  const minimo = carga > 0 && professor.maximoAulasDiarias > 0 ? Math.ceil(carga / professor.maximoAulasDiarias) : 0;
  const diasAtivos = new Set(alocacoesDoProfessor(ctx, idProfessor, overrides).map((a) => a.dia));
  return Math.max(0, diasAtivos.size - minimo);
}

function evitarConsecutivasTurma(
  ctx: ContextoViabilidade,
  idTurma: string,
  overrides: Map<string, SlotGrade>,
): number {
  const discDias = new Map<string, Set<number>>();
  for (const idEvento of ctx.eventosPorTurma.get(idTurma) ?? []) {
    const evento = ctx.eventos.get(idEvento);
    if (!evento) continue;
    for (const alloc of alocacoesDoEvento(ctx, evento.id, overrides)) {
      let dias = discDias.get(evento.idDisciplina);
      if (!dias) {
        dias = new Set();
        discDias.set(evento.idDisciplina, dias);
      }
      dias.add(alloc.dia);
    }
  }
  let total = 0;
  for (const dias of discDias.values()) {
    for (const dia of ctx.dias) {
      if (ctx.diasSet.has(dia + 1) && dias.has(dia) && dias.has(dia + 1)) total++;
    }
  }
  return total;
}

function isoladaProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  overrides: Map<string, SlotGrade>,
): number {
  const contagem = new Map<string, number>();
  for (const a of alocacoesDoProfessor(ctx, idProfessor, overrides)) {
    const chave = `${a.dia}|${a.idTurno}`;
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
  }
  let total = 0;
  for (const q of contagem.values()) if (q === 1) total++;
  return total;
}

function preferenciasProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  overrides: Map<string, SlotGrade>,
): number {
  if (!ctx.professoresComPreferencia.has(idProfessor)) return 0;
  let total = 0;
  for (const a of alocacoesDoProfessor(ctx, idProfessor, overrides)) {
    if (!ctx.preferencias.has(`${idProfessor}|${a.dia}|${a.idTurno}|${a.indiceTempo}`)) total++;
  }
  return total;
}

function maxConsecutivasProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  maximo: number,
  overrides: Map<string, SlotGrade>,
): number {
  const allocs = alocacoesDoProfessor(ctx, idProfessor, overrides);
  const ocupados = new Set(allocs.map((a) => `${a.dia}|${a.idTurno}|${a.indiceTempo}`));
  let violacoes = 0;
  for (const dia of ctx.dias) {
    for (const idTurno of ctx.turnosOrdenados) {
      for (const segmento of segmentosTurno(ctx, idTurno)) {
        const seq = segmento.map((indice) => (ocupados.has(`${dia}|${idTurno}|${indice}`) ? 1 : 0));
        for (let inicio = 0; inicio < seq.length - maximo; inicio++) {
          let todos = true;
          for (let d = 0; d <= maximo; d++) if (seq[inicio + d] !== 1) todos = false;
          if (todos) violacoes++;
        }
      }
    }
  }
  return violacoes;
}

function maxConsecutivasTurma(
  ctx: ContextoViabilidade,
  idTurma: string,
  maximo: number,
  overrides: Map<string, SlotGrade>,
): number {
  const turma = ctx.turmas.get(idTurma);
  if (!turma) return 0;
  const allocs = alocacoesDaTurma(ctx, idTurma, overrides);
  const ocupados = new Set(allocs.map((a) => `${a.dia}|${a.idTurno}|${a.indiceTempo}`));
  let violacoes = 0;
  for (const dia of ctx.dias) {
    for (const segmento of segmentosTurno(ctx, turma.idTurno)) {
      const seq = segmento.map((indice) => (ocupados.has(`${dia}|${turma.idTurno}|${indice}`) ? 1 : 0));
      for (let inicio = 0; inicio < seq.length - maximo; inicio++) {
        let todos = true;
        for (let d = 0; d <= maximo; d++) if (seq[inicio + d] !== 1) todos = false;
        if (todos) violacoes++;
      }
    }
  }
  return violacoes;
}

function maxDiasProfessor(
  ctx: ContextoViabilidade,
  idProfessor: string,
  maximoDias: number,
  overrides: Map<string, SlotGrade>,
): number {
  const dias = new Set(alocacoesDoProfessor(ctx, idProfessor, overrides).map((a) => a.dia));
  return Math.max(0, dias.size - maximoDias);
}

function evitarAposTurma(
  ctx: ContextoViabilidade,
  regra: Extract<RegraPersonalizada, { tipo: "evitar_apos_disciplina" }>,
  idTurma: string,
  overrides: Map<string, SlotGrade>,
): number {
  const turma = ctx.turmas.get(idTurma);
  if (!turma) return 0;
  const slotDisciplina = new Map<string, string>();
  for (const idEvento of ctx.eventosPorTurma.get(idTurma) ?? []) {
    const evento = ctx.eventos.get(idEvento);
    if (!evento) continue;
    if (evento.idDisciplina !== regra.idDisciplinaPrimeira && evento.idDisciplina !== regra.idDisciplinaSegunda) continue;
    for (const a of alocacoesDoEvento(ctx, evento.id, overrides)) {
      slotDisciplina.set(chaveSlot(a), evento.idDisciplina);
    }
  }
  const tempos = ctx.tempos.get(turma.idTurno) ?? [];
  let viol = 0;
  for (const dia of ctx.dias) {
    for (let i = 0; i < tempos.length - 1; i++) {
      if (regra.ignorarSeSeparadasPorIntervalo && (tempos[i]?.intervaloAposMinutos ?? 0) > 0) continue;
      const a = slotDisciplina.get(chaveSlot({ dia, idTurno: turma.idTurno, indiceTempo: i }));
      const b = slotDisciplina.get(chaveSlot({ dia, idTurno: turma.idTurno, indiceTempo: i + 1 }));
      if (a === regra.idDisciplinaPrimeira && b === regra.idDisciplinaSegunda) viol++;
    }
  }
  return viol;
}

function descansoProfessor(
  ctx: ContextoViabilidade,
  regra: Extract<RegraPersonalizada, { tipo: "descanso_interjornada" }>,
  idProfessor: string,
  overrides: Map<string, SlotGrade>,
): number {
  const allocs = alocacoesDoProfessor(ctx, idProfessor, overrides);
  const finais = new Set(regra.indicesTemposFinais);
  const iniciais = new Set(regra.indicesTemposIniciais);
  let viol = 0;
  for (const dia of ctx.dias) {
    if (!ctx.diasSet.has(dia + 1)) continue;
    const temFinal = allocs.some((a) => a.dia === dia && a.idTurno === regra.idTurnoFinal && finais.has(a.indiceTempo));
    const temInicial = allocs.some((a) => a.dia === dia + 1 && a.idTurno === regra.idTurnoInicial && iniciais.has(a.indiceTempo));
    if (temFinal && temInicial) viol++;
  }
  return viol;
}

function eventosSincronizadosTotal(
  ctx: ContextoViabilidade,
  regra: Extract<RegraPersonalizada, { tipo: "eventos_sincronizados" }>,
  overrides: Map<string, SlotGrade>,
): number {
  const ids = regra.idsEventos;
  if (ids.length === 0) return 0;
  const presencas = new Map<string, Set<string>>();
  for (const id of ids) {
    const set = new Set<string>();
    for (const a of alocacoesDoEvento(ctx, id, overrides)) set.add(chaveSlot(a));
    presencas.set(id, set);
  }
  const turnosUniao = new Set<string>();
  for (const id of ids) {
    const evento = ctx.eventos.get(id);
    if (!evento) continue;
    for (const idTurma of evento.idTurmas) {
      const t = ctx.turmas.get(idTurma);
      if (t) turnosUniao.add(t.idTurno);
    }
  }
  const turnos = [...turnosUniao].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const primeiro = presencas.get(ids[0]!)!;
  let viol = 0;
  for (const id of ids.slice(1)) {
    const outro = presencas.get(id)!;
    for (const dia of ctx.dias) {
      for (const idTurno of turnos) {
        for (const tempo of ctx.tempos.get(idTurno) ?? []) {
          const chave = chaveSlot({ dia, idTurno, indiceTempo: tempo.indice });
          if (primeiro.has(chave) !== outro.has(chave)) viol++;
        }
      }
    }
  }
  return viol;
}

function intervaloMinimoTurma(
  ctx: ContextoViabilidade,
  regra: Extract<RegraPersonalizada, { tipo: "intervalo_minimo_dias" }>,
  idTurma: string,
  overrides: Map<string, SlotGrade>,
): number {
  const entradas: SlotGrade[] = [];
  for (const idEvento of ctx.eventosPorTurma.get(idTurma) ?? []) {
    const evento = ctx.eventos.get(idEvento);
    if (!evento || evento.idDisciplina !== regra.idDisciplina) continue;
    if (!evento.idTurmas.includes(idTurma)) continue;
    for (const a of alocacoesDoEvento(ctx, evento.id, overrides)) entradas.push(a);
  }
  let viol = 0;
  for (let i = 0; i < entradas.length; i++) {
    for (let j = i + 1; j < entradas.length; j++) {
      if (mesmoSlot(entradas[i]!, entradas[j]!)) continue;
      if (Math.abs(entradas[i]!.dia - entradas[j]!.dia) < regra.minimoDias) viol++;
    }
  }
  return viol;
}

function maxAulasDiaTurma(
  ctx: ContextoViabilidade,
  regra: Extract<RegraPersonalizada, { tipo: "maximo_aulas_dia_disciplina" }>,
  idTurma: string,
  overrides: Map<string, SlotGrade>,
): number {
  let viol = 0;
  for (const dia of ctx.dias) {
    let q = 0;
    for (const idEvento of ctx.eventosPorTurma.get(idTurma) ?? []) {
      const evento = ctx.eventos.get(idEvento);
      if (!evento || evento.idDisciplina !== regra.idDisciplina || !evento.idTurmas.includes(idTurma)) continue;
      for (const a of alocacoesDoEvento(ctx, evento.id, overrides)) if (a.dia === dia) q++;
    }
    viol += Math.max(0, q - regra.maximoAulasPorDia);
  }
  return viol;
}

function eventoCorrespondeAlvo(regra: Extract<RegraPersonalizada, { tipo: "preferencia_faixa_horaria" }>, evento: EventoMatriz): boolean {
  const alvos = new Set(regra.idsAlvos);
  switch (regra.tipoAlvo) {
    case "evento":
      return alvos.has(evento.id);
    case "professor":
      return evento.idProfessores.some((id) => alvos.has(id));
    case "turma":
      return evento.idTurmas.some((id) => alvos.has(id));
    case "disciplina":
      return alvos.has(evento.idDisciplina);
  }
}

function custoPerturbacaoEvento(
  ctx: ContextoViabilidade,
  idEvento: string,
  overrides: Map<string, SlotGrade>,
): number {
  if (!ctx.requisicao.perturbacao.ativa) return 0;
  const base = ctx.basePorEvento.get(idEvento) ?? [];
  const finais = alocacoesDoEvento(ctx, idEvento, overrides);
  const usados = new Set<number>();
  const restBase: Alocacao[] = [];
  for (const b of base) {
    const idx = finais.findIndex((f, i) => !usados.has(i) && f.dia === b.dia && f.idTurno === b.idTurno && f.indiceTempo === b.indiceTempo);
    if (idx >= 0) usados.add(idx);
    else restBase.push(b);
  }
  const restFinal = finais.filter((_, i) => !usados.has(i));
  if (restBase.length === 0 || restFinal.length === 0) return 0;
  const diasBaseProf = new Map<string, Set<number>>();
  for (const b of base) {
    const evento = ctx.eventos.get(idEvento);
    if (!evento) continue;
    for (const idProfessor of evento.idProfessores) {
      const set = diasBaseProf.get(idProfessor) ?? new Set<number>();
      set.add(b.dia);
      diasBaseProf.set(idProfessor, set);
    }
  }
  const evento = ctx.eventos.get(idEvento);
  let custo = 0;
  const n = Math.min(restBase.length, restFinal.length);
  for (let i = 0; i < n; i++) {
    const b = restBase[i]!;
    const f = restFinal[i]!;
    if (b.dia === f.dia) custo += ctx.pesosPerturbacao.trocaHorarioMesmoDia;
    else {
      const novoDia = !evento || evento.idProfessores.some((idP) => !diasBaseProf.get(idP)?.has(f.dia));
      custo += novoDia ? ctx.pesosPerturbacao.novoDiaProfessor : ctx.pesosPerturbacao.mudancaDiaTurma;
    }
  }
  return custo;
}

interface DeltaRegras {
  deltaPenalidade: number;
  bloqueioObrigatorio?: string;
  motivoJanelaLimite?: string;
}

function calcularDeltaRegras(
  ctx: ContextoViabilidade,
  overrides: Map<string, SlotGrade>,
): DeltaRegras {
  const original = ctx.chaveVazia;
  const anterior = ctx.semAulaNova ?? ctx;
  const eventosAfetados = new Set<string>();
  const professoresAfetados = new Set<string>();
  const turmasAfetadas = new Set<string>();
  for (const id of overrides.keys()) {
    const aloc = ctx.alocacoesPorId.get(id)!;
    eventosAfetados.add(aloc.idEvento);
    const evento = ctx.eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const p of evento.idProfessores) professoresAfetados.add(p);
    for (const t of evento.idTurmas) turmasAfetadas.add(t);
  }
  const globais = ctx.requisicao.restricoes.globais;
  let delta = 0;
  let bloqueio: string | undefined;
  let motivoJanelaLimite: string | undefined;
  const registrar = (variacaoValidada: number, peso: number, rigor: "obrigatoria" | "preferencial", nome: string) => {
    delta += variacaoValidada * peso;
    if (variacaoValidada > 0 && rigor === "obrigatoria" && !bloqueio) {
      bloqueio = `Regra obrigatória violada: ${nome}`;
    }
  };

  if (globais.janelasProfessores.ativa) {
    let deltaJanelas = 0;
    for (const idProf of professoresAfetados) {
      const antes = janelasDoProfessor(anterior, idProf, original);
      const depois = janelasDoProfessor(ctx, idProf, overrides);
      deltaJanelas += depois.total - antes.total;
      const limite = globais.janelasProfessores.limiteJanelasPorDia;
      if (limite !== undefined) {
        for (const [chave, q] of depois.grupos) {
          if (q > limite && q > (antes.grupos.get(chave) ?? 0)) {
            motivoJanelaLimite = `Limite de janelas por dia excedido`;
          }
        }
      }
    }
    if (globais.janelasProfessores.limiteJanelasPorDia === undefined) {
      registrar(deltaJanelas, globais.janelasProfessores.peso, globais.janelasProfessores.rigor, "janelas de professores");
    } else {
      delta += deltaJanelas * globais.janelasProfessores.peso;
      if (motivoJanelaLimite && !bloqueio) bloqueio = motivoJanelaLimite;
    }
  }
  if (globais.compactacaoDiasProfessores.ativa) {
    let d = 0;
    for (const idProf of professoresAfetados) d += compactacaoProfessor(ctx, idProf, overrides) - compactacaoProfessor(anterior, idProf, original);
    registrar(d, globais.compactacaoDiasProfessores.peso, globais.compactacaoDiasProfessores.rigor, "compactação de dias");
  }
  if (globais.evitarMesmaDisciplinaDiasConsecutivos.ativa) {
    let d = 0;
    for (const idTurma of turmasAfetadas) d += evitarConsecutivasTurma(ctx, idTurma, overrides) - evitarConsecutivasTurma(anterior, idTurma, original);
    registrar(d, globais.evitarMesmaDisciplinaDiasConsecutivos.peso, globais.evitarMesmaDisciplinaDiasConsecutivos.rigor, "disciplina em dias consecutivos");
  }
  if (globais.priorizarCargaCognitivaAltaInicio.ativa) {
    const limite = globais.priorizarCargaCognitivaAltaInicio.indiceMaximoTempo;
    let d = 0;
    for (const id of overrides.keys()) {
      const aloc = ctx.alocacoesPorId.get(id)!;
      const evento = ctx.eventos.get(aloc.idEvento);
      const disciplina = ctx.requisicao.entidades.disciplinas.find((disc) => disc.id === evento?.idDisciplina);
      if (disciplina?.cargaCognitiva !== "alta") continue;
      const antes = !ctx.semAulaNova && aloc.indiceTempo > limite ? 1 : 0;
      const depois = overrides.get(id)!.indiceTempo > limite ? 1 : 0;
      d += depois - antes;
    }
    registrar(d, globais.priorizarCargaCognitivaAltaInicio.peso, globais.priorizarCargaCognitivaAltaInicio.rigor, "carga cognitiva alta no início");
  }
  if (globais.proibirAulaIsoladaProfessor.ativa) {
    let d = 0;
    for (const idProf of professoresAfetados) d += isoladaProfessor(ctx, idProf, overrides) - isoladaProfessor(anterior, idProf, original);
    registrar(d, globais.proibirAulaIsoladaProfessor.peso, globais.proibirAulaIsoladaProfessor.rigor, "aula isolada");
  }
  if (globais.respeitarPreferenciasProfessores.ativa) {
    let d = 0;
    for (const idProf of professoresAfetados) d += preferenciasProfessor(ctx, idProf, overrides) - preferenciasProfessor(anterior, idProf, original);
    registrar(d, globais.respeitarPreferenciasProfessores.peso, globais.respeitarPreferenciasProfessores.rigor, "preferências de professores");
  }

  for (const regra of ctx.requisicao.restricoes.regrasPersonalizadas) {
    if (!regra.ativa) continue;
    let deltaRegra = 0;
    switch (regra.tipo) {
      case "maximo_consecutivas": {
        const alvos = regra.tipoAlvo === "professor"
          ? [...professoresAfetados].filter((id) => regra.idsAlvos.includes(id))
          : [...turmasAfetadas].filter((id) => regra.idsAlvos.includes(id));
        for (const id of alvos) {
          const antes = regra.tipoAlvo === "professor"
            ? maxConsecutivasProfessor(anterior, id, regra.maximoTempos, original)
            : maxConsecutivasTurma(anterior, id, regra.maximoTempos, original);
          const depois = regra.tipoAlvo === "professor"
            ? maxConsecutivasProfessor(ctx, id, regra.maximoTempos, overrides)
            : maxConsecutivasTurma(ctx, id, regra.maximoTempos, overrides);
          deltaRegra += depois - antes;
        }
        break;
      }
      case "maximo_dias_trabalho": {
        for (const id of [...professoresAfetados].filter((p) => regra.idsProfessores.includes(p))) {
          deltaRegra += maxDiasProfessor(ctx, id, regra.maximoDias, overrides) - maxDiasProfessor(anterior, id, regra.maximoDias, original);
        }
        break;
      }
      case "evitar_apos_disciplina": {
        const disciplinasAfetadas = new Set(
          [...eventosAfetados].map((id) => ctx.eventos.get(id)?.idDisciplina).filter(Boolean),
        );
        if (disciplinasAfetadas.has(regra.idDisciplinaPrimeira) || disciplinasAfetadas.has(regra.idDisciplinaSegunda)) {
          for (const id of [...turmasAfetadas].filter((t) => regra.idsTurmas.includes(t))) {
            deltaRegra += evitarAposTurma(ctx, regra, id, overrides) - evitarAposTurma(anterior, regra, id, original);
          }
        }
        break;
      }
      case "descanso_interjornada": {
        for (const id of [...professoresAfetados].filter((p) => regra.idsProfessores.includes(p))) {
          deltaRegra += descansoProfessor(ctx, regra, id, overrides) - descansoProfessor(anterior, regra, id, original);
        }
        break;
      }
      case "eventos_sincronizados": {
        if ([...eventosAfetados].some((id) => regra.idsEventos.includes(id))) {
          deltaRegra += eventosSincronizadosTotal(ctx, regra, overrides) - eventosSincronizadosTotal(anterior, regra, original);
        }
        break;
      }
      case "preferencia_faixa_horaria": {
        const horarios = new Set(regra.horarios.map((h) => chaveSlot({ dia: h.dia, idTurno: h.idTurno, indiceTempo: h.indiceTempo })));
        for (const id of overrides.keys()) {
          const aloc = ctx.alocacoesPorId.get(id)!;
          const evento = ctx.eventos.get(aloc.idEvento);
          if (!evento || !eventoCorrespondeAlvo(regra, evento)) continue;
          const antigo = { dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo };
          const novo = overrides.get(id)!;
          const viola = (slot: SlotGrade) => {
            const contem = horarios.has(chaveSlot(slot));
            if (regra.acao === "proibir" || regra.acao === "evitar") return contem ? 1 : 0;
            return contem ? 0 : 1;
          };
          deltaRegra += viola(novo) - (ctx.semAulaNova ? 0 : viola(antigo));
        }
        break;
      }
      case "intervalo_minimo_dias": {
        const disciplinasAfetadas = new Set([...eventosAfetados].map((id) => ctx.eventos.get(id)?.idDisciplina));
        if (disciplinasAfetadas.has(regra.idDisciplina)) {
          for (const id of [...turmasAfetadas].filter((t) => regra.idsTurmas.includes(t))) {
            deltaRegra += intervaloMinimoTurma(ctx, regra, id, overrides) - intervaloMinimoTurma(anterior, regra, id, original);
          }
        }
        break;
      }
      case "maximo_aulas_dia_disciplina": {
        const disciplinasAfetadas = new Set([...eventosAfetados].map((id) => ctx.eventos.get(id)?.idDisciplina));
        if (disciplinasAfetadas.has(regra.idDisciplina)) {
          for (const id of [...turmasAfetadas].filter((t) => regra.idsTurmas.includes(t))) {
            deltaRegra += maxAulasDiaTurma(ctx, regra, id, overrides) - maxAulasDiaTurma(anterior, regra, id, original);
          }
        }
        break;
      }
    }
    registrar(deltaRegra, regra.peso, regra.rigor, `regra ${regra.rotulo}`);
  }

  for (const idEvento of eventosAfetados) {
    const evento = ctx.eventos.get(idEvento);
    if (!evento || evento.modoGeminacao !== "preferencial") continue;
    const desejados = evento.padraoBlocos.reduce((s, b) => s + Math.max(0, b - 1), 0);
    if (desejados <= 0) continue;
    const slotsAntes = alocacoesDoEvento(anterior, idEvento, original);
    const slotsDepois = alocacoesDoEvento(ctx, idEvento, overrides);
    const omissosAntes = Math.max(0, desejados - bondesEvento(ctx, evento, slotsAntes));
    const omissosDepois = Math.max(0, desejados - bondesEvento(ctx, evento, slotsDepois));
    delta += omissosDepois - omissosAntes;
  }

  if (ctx.requisicao.perturbacao.ativa) {
    for (const idEvento of eventosAfetados) {
      delta += custoPerturbacaoEvento(ctx, idEvento, overrides) - custoPerturbacaoEvento(anterior, idEvento, original);
    }
  }

  return { deltaPenalidade: delta, bloqueioObrigatorio: bloqueio, motivoJanelaLimite };
}

function avaliarOverrides(
  ctx: ContextoViabilidade,
  overrides: Map<string, SlotGrade>,
): { estado: EstadoSlotViabilidade; motivo?: string; delta?: number } {
  const erroEstrutural = verificarEstrutura(ctx, overrides);
  if (erroEstrutural) return { estado: "bloqueado", motivo: erroEstrutural };
  const regras = calcularDeltaRegras(ctx, overrides);
  if (regras.bloqueioObrigatorio) return { estado: "bloqueado", motivo: regras.bloqueioObrigatorio };
  const delta = regras.deltaPenalidade;
  if (delta > 0) return { estado: "aviso", delta };
  return { estado: "livre", delta };
}

function avaliarCandidato(
  ctx: ContextoViabilidade,
  idAlocacao: string,
  alvo: SlotGrade,
): { estado: EstadoSlotViabilidade; motivo?: string; delta?: number } {
  const overrides = new Map<string, SlotGrade>([[idAlocacao, alvo]]);
  return avaliarOverrides(ctx, overrides);
}

function candidatosEvento(ctx: ContextoViabilidade, evento: EventoMatriz): SlotGrade[] {
  const turnos = [...new Set(evento.idTurmas.map((id) => ctx.turmas.get(id)?.idTurno).filter((v): v is string => Boolean(v)))];
  const ordenados = turnos.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const slots: SlotGrade[] = [];
  for (const dia of ctx.dias) {
    for (const idTurno of ordenados) {
      const tempos = ctx.tempos.get(idTurno) ?? [];
      for (const tempo of tempos) {
        slots.push({ dia, idTurno, indiceTempo: tempo.indice });
      }
    }
  }
  return slots;
}

function ocupanteNoSlot(
  ctx: ContextoViabilidade,
  idMovida: string,
  alvo: SlotGrade,
): string | undefined {
  const movida = ctx.alocacoesPorId.get(idMovida)!;
  const eventoMovido = ctx.eventos.get(movida.idEvento);
  for (const outra of ctx.alocacoes) {
    if (outra.id === idMovida) continue;
    if (outra.dia !== alvo.dia || outra.idTurno !== alvo.idTurno || outra.indiceTempo !== alvo.indiceTempo) continue;
    if (outra.idEvento === movida.idEvento) continue;
    const eventoOutro = ctx.eventos.get(outra.idEvento);
    if (!eventoOutro || !eventoMovido) continue;
    const compartilhaTurma = eventoOutro.idTurmas.some((t) => eventoMovido.idTurmas.includes(t));
    const compartilhaProf = eventoOutro.idProfessores.some((p) => eventoMovido.idProfessores.includes(p));
    const compartilhaSala = movida.idSala !== undefined && movida.idSala === outra.idSala;
    if (compartilhaTurma || compartilhaProf || compartilhaSala) return outra.id;
  }
  return undefined;
}

export function avaliarMapaViabilidade(
  ctx: ContextoViabilidade,
  idAlocacao: string,
): ResultadoSlotViabilidade[] {
  const aloc = ctx.alocacoesPorId.get(idAlocacao);
  if (!aloc) return [];
  const evento = ctx.eventos.get(aloc.idEvento);
  if (!evento) return [];
  const origem = slotOriginal(ctx, idAlocacao);
  const resultado: ResultadoSlotViabilidade[] = [];
  for (const alvo of candidatosEvento(ctx, evento)) {
    const chave = chaveSlot(alvo);
    if (mesmoSlot(alvo, origem)) {
      resultado.push({ ...alvo, chave, estado: "livre", deltaPontuacao: 0 });
      continue;
    }
    const avaliacao = avaliarCandidato(ctx, idAlocacao, alvo);
    if (avaliacao.estado !== "bloqueado") {
      resultado.push({
        ...alvo,
        chave,
        estado: avaliacao.estado,
        ...(avaliacao.motivo ? { motivo: avaliacao.motivo } : {}),
        deltaPontuacao: avaliacao.delta ?? 0,
      });
      continue;
    }
    const ocupante = ocupanteNoSlot(ctx, idAlocacao, alvo);
    if (ocupante) {
      const overrideSwap = new Map<string, SlotGrade>([
        [idAlocacao, alvo],
        [ocupante, origem],
      ]);
      const erroSwap = verificarEstrutura(ctx, overrideSwap);
      const regrasSwap = erroSwap ? null : calcularDeltaRegras(ctx, overrideSwap);
      if (!erroSwap && regrasSwap && !regrasSwap.bloqueioObrigatorio) {
        resultado.push({
          ...alvo,
          chave,
          estado: "troca",
          deltaPontuacao: regrasSwap.deltaPenalidade,
          idAlocacaoTroca: ocupante,
        });
        continue;
      }
    }
    resultado.push({
      ...alvo,
      chave,
      estado: "bloqueado",
      motivo: avaliacao.motivo ?? "Movimento inviável",
    });
  }
  return resultado;
}

export function avaliarMapaViabilidadeEvento(
  ctx: ContextoViabilidade,
  idEvento: string,
  idAlocacaoReferencia?: string,
): ResultadoSlotViabilidade[] {
  const ids = ctx.alocacoesPorEvento.get(idEvento) ?? [];
  const idAloc = idAlocacaoReferencia ?? ids[0];
  if (!idAloc) return [];
  return avaliarMapaViabilidade(ctx, idAloc);
}

export function calcularMapaViabilidade(
  requisicao: RequisicaoOtimizacao,
  resultado: ResultadoOtimizacao,
  idAlocacao: string,
): ResultadoSlotViabilidade[] {
  return avaliarMapaViabilidade(prepararContextoViabilidade(requisicao, resultado), idAlocacao);
}

/** Avalia a movimentação conjunta de um bloco (ou troca de sala de uma alocação). */
export function avaliarMapaViabilidadeBloco(
  ctx: ContextoViabilidade,
  idsAlocacoes: string[],
  opcoes?: { idSalaAlvo?: string },
): ResultadoSlotViabilidade[] {
  if (idsAlocacoes.length === 0) return [];
  if (idsAlocacoes.length === 1 && opcoes?.idSalaAlvo === undefined && !ctx.semAulaNova) {
    return avaliarMapaViabilidade(ctx, idsAlocacoes[0]!);
  }
  const idAncora = idsAlocacoes[0]!;
  const ancora = ctx.alocacoesPorId.get(idAncora);
  if (!ancora) return [];
  const evento = ctx.eventos.get(ancora.idEvento);
  if (!evento) return [];
  const relativos: { id: string; offset: number; salaOriginal?: string }[] = [];
  for (const id of idsAlocacoes) {
    const aloc = ctx.alocacoesPorId.get(id);
    if (!aloc) return [];
    relativos.push({
      id,
      offset: aloc.indiceTempo - ancora.indiceTempo,
      ...(aloc.idSala !== undefined ? { salaOriginal: aloc.idSala } : {}),
    });
  }
  const resultado: ResultadoSlotViabilidade[] = [];
  for (const alvo of candidatosEvento(ctx, evento)) {
    const chave = chaveSlot(alvo);
    const overrides = new Map<string, SlotGrade>();
    let invalido: string | null = null;
    const temposOcupados = new Set<number>();
    for (const rel of relativos) {
      const indice = alvo.indiceTempo + rel.offset;
      const temposTurno = ctx.tempos.get(alvo.idTurno) ?? [];
      if (!temposTurno.some((t) => t.indice === indice)) {
        invalido = "Bloco ultrapassa o fim do turno";
        break;
      }
      if (temposOcupados.has(indice)) {
        invalido = "Bloco com tempos sobrepostos";
        break;
      }
      temposOcupados.add(indice);
      const idSala = opcoes?.idSalaAlvo ?? rel.salaOriginal;
      overrides.set(rel.id, {
        dia: alvo.dia,
        idTurno: alvo.idTurno,
        indiceTempo: indice,
        ...(idSala !== undefined ? { idSala } : {}),
      });
    }
    if (invalido) {
      resultado.push({ ...alvo, chave, estado: "bloqueado", motivo: invalido, deltaPontuacao: 0 });
      continue;
    }
    const igualAoAtual = relativos.every((rel) => {
      const original = ctx.alocacoesPorId.get(rel.id)!;
      const novo = overrides.get(rel.id)!;
      return (
        original.dia === novo.dia &&
        original.idTurno === novo.idTurno &&
        original.indiceTempo === novo.indiceTempo &&
        (opcoes?.idSalaAlvo === undefined || original.idSala === opcoes.idSalaAlvo)
      );
    });
    if (igualAoAtual && !ctx.semAulaNova) {
      resultado.push({ ...alvo, chave, estado: "livre", deltaPontuacao: 0 });
      continue;
    }
    const avaliacao = avaliarOverrides(ctx, overrides);
    resultado.push({
      ...alvo,
      chave,
      estado: avaliacao.estado,
      ...(avaliacao.motivo ? { motivo: avaliacao.motivo } : {}),
      deltaPontuacao: avaliacao.delta ?? 0,
    });
  }
  return resultado;
}
