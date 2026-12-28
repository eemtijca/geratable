// Auditor independente puro em TypeScript, com paridade com o auditor independente em C#.
import type { Calendario, TempoTurno, Turno } from "../contratos/calendario";
import type {
  Alocacao,
  ItemAuditoria,
  ResultadoOtimizacao,
} from "../contratos/resultado";
import type { RequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import type {
  Professor,
  Sala,
  Turma,
  Unidade,
  Disciplina,
} from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type {
  RegraPersonalizada,
  RestricoesGlobais,
} from "../contratos/restricoes";
import type { Trava } from "../contratos/cenarios";
import { idSeguro } from "./hash";

export interface RelatorioAuditoria {
  valido: boolean;
  erros: string[];
  itens: ItemAuditoria[];
  penalidadeObrigatoria: number;
  penalidadePreferencial: number;
  custoTotal: number;
  contagens: Record<string, number>;
}

export interface Slot {
  dia: number;
  idTurno: string;
  indiceTempo: number;
}

const CHAVES_GLOBAIS = [
  "janelasProfessores",
  "compactacaoDiasProfessores",
  "evitarMesmaDisciplinaDiasConsecutivos",
  "priorizarCargaCognitivaAltaInicio",
  "proibirAulaIsoladaProfessor",
  "respeitarPreferenciasProfessores",
] as const;

function chaveSlot(slot: Slot): string {
  return `${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`;
}

function chaveDiaTurno(dia: number, idTurno: string): string {
  return `${dia}|${idTurno}`;
}

function mesmoSlot(a: Slot, b: Slot): boolean {
  return a.dia === b.dia && a.idTurno === b.idTurno && a.indiceTempo === b.indiceTempo;
}

function compararOrdinal(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function adicionarEmLista<T>(mapa: Map<string, T[]>, chave: string, valor: T): void {
  const lista = mapa.get(chave);
  if (lista) lista.push(valor);
  else mapa.set(chave, [valor]);
}

function adicionarSlot(mapa: Map<string, Set<string>>, chave: string, slot: Slot): void {
  let conjunto = mapa.get(chave);
  if (!conjunto) {
    conjunto = new Set();
    mapa.set(chave, conjunto);
  }
  conjunto.add(chaveSlot(slot));
}

interface Indice {
  dias: number[];
  diasSet: Set<number>;
  turnos: Map<string, Turno>;
  tempos: Map<string, TempoTurno[]>;
  tempoPorChave: Map<string, TempoTurno>;
  intervaloApos: Map<string, number>;
  unidades: Map<string, Unidade>;
  deslocamentos: Map<string, number>;
  disciplinas: Map<string, Disciplina>;
  grupos: Map<string, { id: string; nome: string; idsSalas: string[] }>;
  salas: Map<string, Sala>;
  turmas: Map<string, Turma>;
  professores: Map<string, Professor>;
  eventosLista: EventoMatriz[];
  eventos: Map<string, EventoMatriz>;
  eventosPorTurma: Map<string, string[]>;
  eventosPorProfessor: Map<string, string[]>;
  descendentes: Map<string, Set<string>>;
  disponibilidade: Map<string, string>;
  preferencias: Set<string>;
  professoresComPreferencia: Set<string>;
  globais: RestricoesGlobais;
  regrasLista: RegraPersonalizada[];
  travas: Trava[];
  perturbacao: RequisicaoOtimizacao["perturbacao"];
  alocacoesBase: Alocacao[];
  diasBaseProfessor: Map<string, Set<number>>;
}

function chaveTempo(idTurno: string, indice: number): string {
  return `${idTurno}|${indice}`;
}

function criarIndice(requisicao: RequisicaoOtimizacao): Indice {
  const calendario: Calendario = requisicao.calendario;
  const dias = [...calendario.diasLetivos].sort((a, b) => a - b);
  const diasSet = new Set(dias);
  const turnos = new Map<string, Turno>();
  const tempos = new Map<string, TempoTurno[]>();
  for (const turno of calendario.turnos) {
    turnos.set(turno.id, turno);
    tempos.set(turno.id, turno.tempos);
  }
  const tempoPorChave = new Map<string, TempoTurno>();
  const intervaloApos = new Map<string, number>();
  for (const [idTurno, lista] of tempos) {
    for (const tempo of lista) {
      tempoPorChave.set(chaveTempo(idTurno, tempo.indice), tempo);
      intervaloApos.set(chaveTempo(idTurno, tempo.indice), tempo.intervaloAposMinutos);
    }
  }
  const entidades = requisicao.entidades;
  const unidades = new Map<string, Unidade>();
  const deslocamentos = new Map<string, number>();
  for (const unidade of entidades.unidades) {
    unidades.set(unidade.id, unidade);
  }
  for (const unidade of entidades.unidades) {
    for (const [destino, minutos] of Object.entries(unidade.deslocamentosMinutos)) {
      deslocamentos.set(`${unidade.id}|${destino}`, minutos);
    }
  }
  const disciplinas = new Map<string, Disciplina>();
  for (const disciplina of entidades.disciplinas) disciplinas.set(disciplina.id, disciplina);
  const grupos = new Map<string, { id: string; nome: string; idsSalas: string[] }>();
  for (const grupo of entidades.gruposRecursos) grupos.set(grupo.id, grupo);
  const salas = new Map<string, Sala>();
  for (const sala of entidades.salas) salas.set(sala.id, sala);
  const turmas = new Map<string, Turma>();
  for (const turma of entidades.turmas) turmas.set(turma.id, turma);
  const professores = new Map<string, Professor>();
  for (const professor of entidades.professores) professores.set(professor.id, professor);

  const eventosLista = requisicao.matrizCurricular;
  const eventos = new Map<string, EventoMatriz>();
  for (const evento of eventosLista) eventos.set(evento.id, evento);
  const eventosPorTurma = new Map<string, string[]>();
  const eventosPorProfessor = new Map<string, string[]>();
  for (const evento of eventosLista) {
    for (const idTurma of evento.idTurmas) adicionarEmLista(eventosPorTurma, idTurma, evento.id);
    for (const idProfessor of evento.idProfessores) {
      adicionarEmLista(eventosPorProfessor, idProfessor, evento.id);
    }
  }
  const descendentes = new Map<string, Set<string>>();
  for (const [idTurma, turma] of turmas) {
    let atual: string | undefined = turma.idTurmaPai;
    const vistos = new Set<string>([idTurma]);
    while (atual !== undefined && turmas.has(atual) && !vistos.has(atual)) {
      vistos.add(atual);
      let conjunto = descendentes.get(atual);
      if (!conjunto) {
        conjunto = new Set();
        descendentes.set(atual, conjunto);
      }
      conjunto.add(idTurma);
      atual = turmas.get(atual)?.idTurmaPai;
    }
  }

  const disponibilidade = new Map<string, string>();
  const preferencias = new Set<string>();
  const professoresComPreferencia = new Set<string>();
  for (const professor of entidades.professores) {
    for (const item of professor.disponibilidade) {
      const chave = `${professor.id}|${item.dia}|${item.idTurno}|${item.indiceTempo}`;
      disponibilidade.set(chave, item.status);
      if (item.status === "preferencial") {
        preferencias.add(chave);
        professoresComPreferencia.add(professor.id);
      }
    }
  }

  const perturbacao = requisicao.perturbacao;
  const alocacoesBase = perturbacao.ativa ? (requisicao.alocacoesBase ?? []) : [];
  const diasBaseProfessor = new Map<string, Set<number>>();
  for (const alocacao of alocacoesBase) {
    const evento = eventos.get(alocacao.idEvento);
    if (!evento) continue;
    for (const idProfessor of evento.idProfessores) {
      let dias = diasBaseProfessor.get(idProfessor);
      if (!dias) {
        dias = new Set();
        diasBaseProfessor.set(idProfessor, dias);
      }
      dias.add(alocacao.dia);
    }
  }

  return {
    dias,
    diasSet,
    turnos,
    tempos,
    tempoPorChave,
    intervaloApos,
    unidades,
    deslocamentos,
    disciplinas,
    grupos,
    salas,
    turmas,
    professores,
    eventosLista,
    eventos,
    eventosPorTurma,
    eventosPorProfessor,
    descendentes,
    disponibilidade,
    preferencias,
    professoresComPreferencia,
    globais: requisicao.restricoes.globais,
    regrasLista: requisicao.restricoes.regrasPersonalizadas ?? [],
    travas: requisicao.travas ?? [],
    perturbacao,
    alocacoesBase,
    diasBaseProfessor,
  };
}

function periodo(indice: Indice, slot: Slot): [number, number] {
  const tempo = indice.tempoPorChave.get(chaveTempo(slot.idTurno, slot.indiceTempo));
  if (!tempo) throw new Error(`Tempo inexistente: ${slot.idTurno}/${slot.indiceTempo}`);
  const baseDia = (slot.dia - 1) * 2000;
  return [baseDia + tempo.inicioMinutos, baseDia + tempo.fimMinutos];
}

function sobrepoe(indice: Indice, a: Slot, b: Slot): boolean {
  if (a.dia !== b.dia) return false;
  const [inicioA, fimA] = periodo(indice, a);
  const [inicioB, fimB] = periodo(indice, b);
  return inicioA < fimB && inicioB < fimA;
}

function unidadeEvento(indice: Indice, evento: EventoMatriz): string {
  const requisito = evento.requisitoSala;
  if (requisito.modo === "sala_base") {
    for (const idTurma of evento.idTurmas) {
      const turma = indice.turmas.get(idTurma);
      if (!turma) continue;
      const idSala = turma.idSalaBase;
      if (idSala) {
        const sala = indice.salas.get(idSala);
        if (sala) return sala.idUnidade;
      }
    }
  }
  if (requisito.modo === "sala_especifica" && requisito.idSala) {
    const sala = indice.salas.get(requisito.idSala);
    if (sala) return sala.idUnidade;
  }
  if (requisito.modo === "grupo_recursos" && requisito.idGrupoRecursos) {
    const grupo = indice.grupos.get(requisito.idGrupoRecursos);
    if (grupo) {
      for (const idSala of grupo.idsSalas) {
        const sala = indice.salas.get(idSala);
        if (sala) return sala.idUnidade;
      }
    }
  }
  for (const idTurma of evento.idTurmas) {
    const turma = indice.turmas.get(idTurma);
    if (turma) return turma.idUnidade;
  }
  return "";
}

function particionaBlocosRigidos(
  indice: Indice,
  evento: EventoMatriz,
  slots: Slot[],
): boolean {
  if (slots.length === 0) return true;
  const contagem = new Map<number, number>();
  for (const bloco of evento.padraoBlocos) {
    contagem.set(bloco, (contagem.get(bloco) ?? 0) + 1);
  }
  const permite = evento.permiteDividirNoIntervalo;
  const restantes = [...slots].sort((a, b) => {
    if (a.dia !== b.dia) return a.dia - b.dia;
    const turno = compararOrdinal(a.idTurno, b.idTurno);
    if (turno !== 0) return turno;
    return a.indiceTempo - b.indiceTempo;
  });
  const memo = new Map<string, boolean>();

  function recursao(rest: Slot[], cnt: Map<number, number>): boolean {
    if (rest.length === 0) {
      for (const valor of cnt.values()) if (valor !== 0) return false;
      return true;
    }
    const chaveContagem = [...cnt.entries()]
      .filter(([, valor]) => valor > 0)
      .sort(([a], [b]) => a - b)
      .map(([chave, valor]) => `${chave}:${valor}`)
      .join(",");
    const chaveRest = rest
      .map((s) => `${s.dia},${s.idTurno},${s.indiceTempo}`)
      .join(";");
    const chave = `${chaveRest}|${chaveContagem}`;
    const memoizado = memo.get(chave);
    if (memoizado !== undefined) return memoizado;

    const restSet = new Set(rest.map(chaveSlot));
    const primeiro = rest[0]!;
    const tamanhos = [...cnt.entries()]
      .filter(([, valor]) => valor > 0)
      .map(([tamanho]) => tamanho)
      .sort((a, b) => a - b);
    for (const tamanho of tamanhos) {
      const temposTurno = indice.tempos.get(primeiro.idTurno);
      if (!temposTurno || primeiro.indiceTempo + tamanho > temposTurno.length) continue;
      const bloco: Slot[] = [];
      for (let k = 0; k < tamanho; k++) {
        bloco.push({
          dia: primeiro.dia,
          idTurno: primeiro.idTurno,
          indiceTempo: primeiro.indiceTempo + k,
        });
      }
      if (bloco.some((s) => !restSet.has(chaveSlot(s)))) continue;
      let valido = true;
      for (let k = 0; k < tamanho - 1; k++) {
        const intervalo =
          indice.intervaloApos.get(chaveTempo(primeiro.idTurno, primeiro.indiceTempo + k)) ?? 0;
        if (intervalo > 0 && !permite) {
          valido = false;
          break;
        }
      }
      if (!valido) continue;
      const novoCnt = new Map(cnt);
      novoCnt.set(tamanho, (novoCnt.get(tamanho) ?? 0) - 1);
      const blocoSet = new Set(bloco.map(chaveSlot));
      const restante = rest.filter((s) => !blocoSet.has(chaveSlot(s)));
      if (recursao(restante, novoCnt)) {
        memo.set(chave, true);
        return true;
      }
    }
    memo.set(chave, false);
    return false;
  }

  return recursao(restantes, contagem);
}

function ocupacaoPorProfessor(
  indice: Indice,
  alocacoes: Alocacao[],
): Map<string, Map<string, Set<number>>> {
  const ocupacao = new Map<string, Map<string, Set<number>>>();
  for (const aloc of alocacoes) {
    const evento = indice.eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const idProfessor of evento.idProfessores) {
      let mapa = ocupacao.get(idProfessor);
      if (!mapa) {
        mapa = new Map();
        ocupacao.set(idProfessor, mapa);
      }
      const chave = chaveDiaTurno(aloc.dia, aloc.idTurno);
      let slots = mapa.get(chave);
      if (!slots) {
        slots = new Set();
        mapa.set(chave, slots);
      }
      slots.add(aloc.indiceTempo);
    }
  }
  return ocupacao;
}

function ocupacaoPorTurma(
  indice: Indice,
  alocacoes: Alocacao[],
): Map<string, Map<string, Set<number>>> {
  const ocupacao = new Map<string, Map<string, Set<number>>>();
  for (const aloc of alocacoes) {
    const evento = indice.eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const idTurma of evento.idTurmas) {
      let mapa = ocupacao.get(idTurma);
      if (!mapa) {
        mapa = new Map();
        ocupacao.set(idTurma, mapa);
      }
      const chave = chaveDiaTurno(aloc.dia, aloc.idTurno);
      let slots = mapa.get(chave);
      if (!slots) {
        slots = new Set();
        mapa.set(chave, slots);
      }
      slots.add(aloc.indiceTempo);
    }
  }
  return ocupacao;
}

function segmentosTurno(indice: Indice, idTurno: string): number[][] {
  const segmentos: number[][] = [];
  let atual: number[] = [];
  const tempos = indice.tempos.get(idTurno);
  if (!tempos) return segmentos;
  for (let i = 0; i < tempos.length; i++) {
    const tempo = tempos[i]!;
    atual.push(tempo.indice);
    if (tempo.intervaloAposMinutos > 0 || i === tempos.length - 1) {
      segmentos.push(atual);
      atual = [];
    }
  }
  return segmentos;
}

function janelasFaixa(slots: Set<number> | undefined): number {
  if (!slots || slots.size === 0) return 0;
  let min = Infinity;
  let max = -Infinity;
  for (const valor of slots) {
    if (valor < min) min = valor;
    if (valor > max) max = valor;
  }
  return Math.max(0, max - min + 1 - slots.size);
}

function descricaoGlobal(chave: string): string {
  switch (chave) {
    case "janelasProfessores":
      return "Janelas reais de professores por turno/dia.";
    case "compactacaoDiasProfessores":
      return "Dias ativos de professores além do mínimo teórico de compactação.";
    case "evitarMesmaDisciplinaDiasConsecutivos":
      return "Ocorrências de mesma disciplina em dias consecutivos para a mesma turma.";
    case "priorizarCargaCognitivaAltaInicio":
      return "Aulas de disciplina de carga cognitiva alta após o índice máximo.";
    case "proibirAulaIsoladaProfessor":
      return "Ocorrências de professor em turno/dia com exatamente uma aula.";
    case "respeitarPreferenciasProfessores":
      return "Aulas alocadas fora dos horários preferenciais explícitos dos professores.";
    default:
      return "";
  }
}

function dadosDiretriz(
  globais: RestricoesGlobais,
  chave: string,
): { ativa: boolean; rigor: "obrigatoria" | "preferencial"; peso: number } {
  switch (chave) {
    case "janelasProfessores":
      return globais.janelasProfessores;
    case "compactacaoDiasProfessores":
      return globais.compactacaoDiasProfessores;
    case "evitarMesmaDisciplinaDiasConsecutivos":
      return globais.evitarMesmaDisciplinaDiasConsecutivos;
    case "priorizarCargaCognitivaAltaInicio":
      return globais.priorizarCargaCognitivaAltaInicio;
    case "proibirAulaIsoladaProfessor":
      return globais.proibirAulaIsoladaProfessor;
    case "respeitarPreferenciasProfessores":
      return globais.respeitarPreferenciasProfessores;
    default:
      return { ativa: false, rigor: "preferencial", peso: 0 };
  }
}

export function auditarGrade(
  requisicao: RequisicaoOtimizacao,
  resultado: ResultadoOtimizacao,
): RelatorioAuditoria {
  const indice = criarIndice(requisicao);
  const erros: string[] = [];
  const erro = (mensagem: string) => {
    erros.push(mensagem);
  };

  if (resultado.status === "inviavel") {
    if (resultado.alocacoes.length > 0) erro("resultado inviavel deve possuir alocacoes vazias");
    if (resultado.auditoria.length > 0) erro("resultado inviavel deve possuir auditoria vazia");
    if (resultado.metricas.custoTotal !== 0) erro("resultado inviavel deve ter metricas.custoTotal = 0");
    if (resultado.metricas.penalidadeObrigatoria !== 0) {
      erro("resultado inviavel deve ter metricas.penalidadeObrigatoria = 0");
    }
    if (resultado.metricas.penalidadePreferencial !== 0) {
      erro("resultado inviavel deve ter metricas.penalidadePreferencial = 0");
    }
    return {
      valido: erros.length === 0,
      erros,
      itens: [],
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      custoTotal: 0,
      contagens: {},
    };
  }

  const alocacoes = resultado.alocacoes ?? [];
  const porEvento = new Map<string, Alocacao[]>();
  const porChaveEventoSlot = new Map<string, Alocacao>();
  const idsVistos = new Set<string>();
  for (const aloc of alocacoes) {
    if (idsVistos.has(aloc.id)) erro(`alocação duplicada id=${aloc.id}`);
    idsVistos.add(aloc.id);
    if (!indice.eventos.has(aloc.idEvento)) {
      erro(`alocação com evento inexistente ${aloc.idEvento}`);
      continue;
    }
    const chave = `${aloc.idEvento}|${chaveSlot(aloc)}`;
    if (porChaveEventoSlot.has(chave)) {
      erro(`alocação duplicada para evento ${aloc.idEvento} no slot (${aloc.dia}, '${aloc.idTurno}', ${aloc.indiceTempo})`);
    }
    porChaveEventoSlot.set(chave, aloc);
    adicionarEmLista(porEvento, aloc.idEvento, aloc);
  }

  for (const aloc of alocacoes) {
    const evento = indice.eventos.get(aloc.idEvento);
    if (!evento) continue;
    const slot: Slot = { dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo };
    if (!indice.diasSet.has(slot.dia)) {
      erro(`alocação de ${aloc.idEvento} em dia não letivo ${slot.dia}`);
      continue;
    }
    const temposTurno = indice.tempos.get(slot.idTurno);
    if (!temposTurno || !temposTurno.some((t) => t.indice === slot.indiceTempo)) {
      erro(`alocação de ${aloc.idEvento} com turno/índice inválido (${slot.dia}, '${slot.idTurno}', ${slot.indiceTempo})`);
      continue;
    }
    const turnosEvento = new Set<string>();
    for (const idTurma of evento.idTurmas) {
      const turma = indice.turmas.get(idTurma);
      if (turma) turnosEvento.add(turma.idTurno);
    }
    if (turnosEvento.size > 0 && !turnosEvento.has(slot.idTurno)) {
      erro(`alocação de ${aloc.idEvento} fora do turno das turmas: (${slot.dia}, '${slot.idTurno}', ${slot.indiceTempo})`);
    }
    for (const idProfessor of evento.idProfessores) {
      const status = indice.disponibilidade.get(`${idProfessor}|${slot.dia}|${slot.idTurno}|${slot.indiceTempo}`);
      if (status === "indisponivel") {
        erro(`professor ${idProfessor} indisponível no slot (${slot.dia}, '${slot.idTurno}', ${slot.indiceTempo}) (evento ${aloc.idEvento})`);
      }
    }
    if (aloc.idSala !== undefined && !indice.salas.has(aloc.idSala)) {
      erro(`alocação de ${aloc.idEvento} referencia sala inexistente ${aloc.idSala}`);
    }
  }

  let omissosGem = 0;
  let temGemPref = false;
  for (const evento of indice.eventosLista) {
    const idEvento = evento.id;
    const allocs = porEvento.get(idEvento) ?? [];
    if (allocs.length !== evento.aulasSemanais) {
      erro(`evento ${idEvento}: ${allocs.length} alocações para aulasSemanais=${evento.aulasSemanais}`);
    }
    const slots = allocs.map((a) => ({ dia: a.dia, idTurno: a.idTurno, indiceTempo: a.indiceTempo }));
    const modo = evento.modoGeminacao;
    if (modo === "rigido") {
      if (!particionaBlocosRigidos(indice, evento, slots)) {
        erro(`evento ${idEvento}: alocações não formam os blocos rígidos [${evento.padraoBlocos.join(", ")}]`);
      }
    } else if (modo === "preferencial" || modo === "proibido") {
      const pres = new Set(slots.map(chaveSlot));
      const turnosEvento = [...new Set(evento.idTurmas
        .filter((tid) => indice.turmas.has(tid))
        .map((tid) => indice.turmas.get(tid)!.idTurno))].sort(compararOrdinal);
      let bonds = 0;
      for (const dia of indice.dias) {
        for (const idTurno of turnosEvento) {
          const tempos = indice.tempos.get(idTurno) ?? [];
          for (let i = 0; i < tempos.length - 1; i++) {
            const intervalo = indice.intervaloApos.get(chaveTempo(idTurno, i)) ?? 0;
            if (intervalo > 0 && !evento.permiteDividirNoIntervalo) continue;
            if (
              pres.has(chaveSlot({ dia, idTurno, indiceTempo: i })) &&
              pres.has(chaveSlot({ dia, idTurno, indiceTempo: i + 1 }))
            ) {
              bonds++;
            }
          }
        }
      }
      const desejados = evento.padraoBlocos.reduce((soma, b) => soma + Math.max(0, b - 1), 0);
      if (modo === "preferencial" && desejados > 0) {
        temGemPref = true;
        omissosGem += Math.max(0, desejados - bonds);
      } else if (modo === "proibido" && bonds > 0) {
        erro(`evento ${idEvento}: geminação proibida formou ${bonds} par(es) adjacente(s)`);
      }
    }
    const contagemDia = new Map<number, number>();
    const ordemDias: number[] = [];
    for (const aloc of allocs) {
      if (!contagemDia.has(aloc.dia)) {
        contagemDia.set(aloc.dia, 0);
        ordemDias.push(aloc.dia);
      }
      contagemDia.set(aloc.dia, (contagemDia.get(aloc.dia) ?? 0) + 1);
    }
    for (const dia of ordemDias) {
      const quantidade = contagemDia.get(dia) ?? 0;
      if (quantidade > evento.maximoAulasPorDia) {
        erro(`evento ${idEvento}: ${quantidade} aulas no dia ${dia} excedem maximoAulasPorDia=${evento.maximoAulasPorDia}`);
      }
    }
  }

  const ocupacaoSala = new Map<string, { slot: Slot; id: string; idEvento: string }[]>();
  const alocPorGrupo = new Map<string, Alocacao[]>();
  for (const aloc of alocacoes) {
    const evento = indice.eventos.get(aloc.idEvento);
    if (!evento) continue;
    const requisito = evento.requisitoSala;
    const idSala = aloc.idSala;
    let alunos = 0;
    for (const idTurma of evento.idTurmas) {
      const turma = indice.turmas.get(idTurma);
      if (turma) alunos += turma.quantidadeAlunos;
    }
    if (requisito.modo === "sala_base") {
      const bases = new Set<string | undefined>();
      for (const idTurma of evento.idTurmas) {
        const turma = indice.turmas.get(idTurma);
        if (turma) bases.add(turma.idSalaBase);
      }
      if (idSala === undefined) {
        erro(`evento ${aloc.idEvento}: alocação sem idSala para requisito sala_base`);
      } else if (bases.size > 0 && !bases.has(idSala)) {
        const basesOrdenadas = [...bases].filter((b): b is string => b !== undefined).sort(compararOrdinal);
        erro(`evento ${aloc.idEvento}: sala ${idSala} não é a sala base [${basesOrdenadas.map((b) => `'${b}'`).join(", ")}]`);
      }
    } else if (requisito.modo === "sala_especifica") {
      if (idSala !== requisito.idSala) {
        erro(`evento ${aloc.idEvento}: sala ${idSala ?? "None"} difere da sala específica ${requisito.idSala ?? "None"}`);
      }
    } else if (requisito.modo === "grupo_recursos") {
      const idGrupo = requisito.idGrupoRecursos;
      if (idGrupo && indice.grupos.has(idGrupo)) {
        const grupo = indice.grupos.get(idGrupo)!;
        if (idSala === undefined) {
          erro(`evento ${aloc.idEvento}: alocação sem sala concreta para grupo ${idGrupo}`);
        } else if (!grupo.idsSalas.includes(idSala)) {
          erro(`evento ${aloc.idEvento}: sala ${idSala} não pertence ao grupo ${idGrupo}`);
        }
        adicionarEmLista(alocPorGrupo, idGrupo, aloc);
      } else {
        erro(`evento ${aloc.idEvento}: grupo de recursos inexistente ${idGrupo ?? "None"}`);
      }
    }
    if (idSala !== undefined) {
      const sala = indice.salas.get(idSala);
      if (sala) {
        if (sala.capacidade < alunos) {
          erro(`evento ${aloc.idEvento}: sala ${idSala} não comporta ${alunos} alunos`);
        }
        const slot: Slot = { dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo };
        let listaSala = ocupacaoSala.get(idSala);
        if (!listaSala) {
          listaSala = [];
          ocupacaoSala.set(idSala, listaSala);
        }
        listaSala.push({ slot, id: aloc.id, idEvento: aloc.idEvento });
      }
    }
  }

  for (const [idSala, lista] of ocupacaoSala) {
    for (let i = 0; i < lista.length; i++) {
      for (let j = i + 1; j < lista.length; j++) {
        if (sobrepoe(indice, lista[i]!.slot, lista[j]!.slot)) {
          const a = lista[i]!;
          const b = lista[j]!;
          erro(`conflito de sala ${idSala}: ${a.idEvento} em (${a.slot.dia}, '${a.slot.idTurno}', ${a.slot.indiceTempo}) e ${b.idEvento} em (${b.slot.dia}, '${b.slot.idTurno}', ${b.slot.indiceTempo})`);
        }
      }
    }
  }

  for (const [idGrupo, lista] of alocPorGrupo) {
    const capacidade = indice.grupos.get(idGrupo)!.idsSalas.length;
    for (const alocA of lista) {
      const slotA: Slot = { dia: alocA.dia, idTurno: alocA.idTurno, indiceTempo: alocA.indiceTempo };
      let concorrentes = 0;
      for (const alocB of lista) {
        const slotB: Slot = { dia: alocB.dia, idTurno: alocB.idTurno, indiceTempo: alocB.indiceTempo };
        if (sobrepoe(indice, slotA, slotB) || mesmoSlot(slotA, slotB)) concorrentes++;
      }
      if (concorrentes > capacidade) {
        erro(`grupo ${idGrupo}: ${concorrentes} aulas simultâneas excedem ${capacidade} salas`);
        break;
      }
    }
  }

  const ocupacaoTurmaSlots = ocupacaoPorTurma(indice, alocacoes);
  for (const [idTurma, mapa] of ocupacaoTurmaSlots) {
    for (const [chaveDt, slots] of mapa) {
      const [diaTexto, idTurno] = chaveDt.split("|");
      const dia = Number(diaTexto);
      const ordenados = [...slots].sort((a, b) => a - b);
      for (let i = 0; i < ordenados.length; i++) {
        for (let j = i + 1; j < ordenados.length; j++) {
          const slotI: Slot = { dia, idTurno: idTurno!, indiceTempo: ordenados[i]! };
          const slotJ: Slot = { dia, idTurno: idTurno!, indiceTempo: ordenados[j]! };
          if (sobrepoe(indice, slotI, slotJ)) {
            erro(`turma ${idTurma}: choque de horários em (${slotI.dia}, '${slotI.idTurno}', ${slotI.indiceTempo}) e (${slotJ.dia}, '${slotJ.idTurno}', ${slotJ.indiceTempo})`);
          }
        }
      }
    }
  }

  const allocsPorTurma = new Map<string, Alocacao[]>();
  for (const aloc of alocacoes) {
    const evento = indice.eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const idTurma of evento.idTurmas) adicionarEmLista(allocsPorTurma, idTurma, aloc);
  }
  for (const [pai, filhos] of indice.descendentes) {
    for (const filho of filhos) {
      const allocsPai = allocsPorTurma.get(pai) ?? [];
      const allocsFilho = allocsPorTurma.get(filho) ?? [];
      for (const a of allocsPai) {
        const slotA: Slot = { dia: a.dia, idTurno: a.idTurno, indiceTempo: a.indiceTempo };
        for (const b of allocsFilho) {
          if (a.id === b.id) continue;
          const slotB: Slot = { dia: b.dia, idTurno: b.idTurno, indiceTempo: b.indiceTempo };
          if (sobrepoe(indice, slotA, slotB) || mesmoSlot(slotA, slotB)) {
            erro(`hierarquia: turma pai ${pai} e subgrupo ${filho} simultâneos em (${slotA.dia}, '${slotA.idTurno}', ${slotA.indiceTempo})`);
          }
        }
      }
    }
  }

  const allocsPorProf = new Map<string, Alocacao[]>();
  for (const aloc of alocacoes) {
    const evento = indice.eventos.get(aloc.idEvento);
    if (!evento) continue;
    for (const idProfessor of evento.idProfessores) adicionarEmLista(allocsPorProf, idProfessor, aloc);
  }
  for (const [idProfessor, lista] of allocsPorProf) {
    const professor = indice.professores.get(idProfessor);
    const cargaMaxima = professor?.cargaSemanalMaxima ?? 150;
    const cargaMinima = professor?.cargaSemanalMinima ?? 0;
    const maximoDiarias = professor?.maximoAulasDiarias ?? 15;
    const maximoDias = professor?.maximoDiasTrabalho ?? 7;
    const maximoConsecutivas = professor?.maximoAulasConsecutivas ?? 15;
    if (lista.length > cargaMaxima) {
      erro(`professor ${idProfessor}: carga ${lista.length} acima de cargaSemanalMaxima`);
    }
    if (lista.length < cargaMinima) {
      erro(`professor ${idProfessor}: carga ${lista.length} abaixo de cargaSemanalMinima`);
    }
    const porDia = new Map<number, number>();
    for (const aloc of lista) porDia.set(aloc.dia, (porDia.get(aloc.dia) ?? 0) + 1);
    for (const [dia, quantidade] of porDia) {
      if (quantidade > maximoDiarias) {
        erro(`professor ${idProfessor}: ${quantidade} aulas no dia ${dia} excedem maximoAulasDiarias`);
      }
    }
    if (porDia.size > maximoDias) {
      erro(`professor ${idProfessor}: ${porDia.size} dias de trabalho excedem maximoDiasTrabalho`);
    }
    for (let i = 0; i < lista.length; i++) {
      const alocA = lista[i]!;
      const slotA: Slot = { dia: alocA.dia, idTurno: alocA.idTurno, indiceTempo: alocA.indiceTempo };
      const eventoA = indice.eventos.get(alocA.idEvento);
      const unidadeA = eventoA ? unidadeEvento(indice, eventoA) : "";
      for (let j = i + 1; j < lista.length; j++) {
        const alocB = lista[j]!;
        const slotB: Slot = { dia: alocB.dia, idTurno: alocB.idTurno, indiceTempo: alocB.indiceTempo };
        if (mesmoSlot(slotA, slotB)) {
          erro(`professor ${idProfessor}: duas aulas no mesmo slot (${slotA.dia}, '${slotA.idTurno}', ${slotA.indiceTempo})`);
          continue;
        }
        if (slotA.dia !== slotB.dia) continue;
        const [inicioA, fimA] = periodo(indice, slotA);
        const [inicioB, fimB] = periodo(indice, slotB);
        if (inicioA < fimB && inicioB < fimA) {
          erro(`professor ${idProfessor}: choque em minutos absolutos entre (${slotA.dia}, '${slotA.idTurno}', ${slotA.indiceTempo}) e (${slotB.dia}, '${slotB.idTurno}', ${slotB.indiceTempo})`);
          continue;
        }
        const eventoB = indice.eventos.get(alocB.idEvento);
        const unidadeB = eventoB ? unidadeEvento(indice, eventoB) : "";
        if (unidadeA !== unidadeB) {
          if (fimA <= inicioB) {
            const necessario = indice.deslocamentos.get(`${unidadeA}|${unidadeB}`) ?? 0;
            if (inicioB - fimA < necessario) {
              erro(`professor ${idProfessor}: deslocamento insuficiente entre ${unidadeA} e ${unidadeB} (${inicioB - fimA} < ${necessario} min)`);
            }
          } else if (fimB <= inicioA) {
            const necessario = indice.deslocamentos.get(`${unidadeB}|${unidadeA}`) ?? 0;
            if (inicioA - fimB < necessario) {
              erro(`professor ${idProfessor}: deslocamento insuficiente entre ${unidadeB} e ${unidadeA} (${inicioA - fimB} < ${necessario} min)`);
            }
          }
        }
      }
    }
    const ocSlots = new Map<string, Set<number>>();
    for (const aloc of lista) {
      const chave = chaveDiaTurno(aloc.dia, aloc.idTurno);
      let conjunto = ocSlots.get(chave);
      if (!conjunto) {
        conjunto = new Set();
        ocSlots.set(chave, conjunto);
      }
      conjunto.add(aloc.indiceTempo);
    }
    for (const [chave, slots] of ocSlots) {
      const [diaTexto, idTurno] = chave.split("|");
      const dia = Number(diaTexto);
      if (!indice.tempos.has(idTurno!)) continue;
      for (const segmento of segmentosTurno(indice, idTurno!)) {
        const ordenados = segmento.filter((s) => slots.has(s));
        if (ordenados.length === 0) continue;
        let atual = 1;
        let maximoVisto = 1;
        for (let k = 1; k < ordenados.length; k++) {
          if (ordenados[k] === ordenados[k - 1]! + 1) atual++;
          else atual = 1;
          if (atual > maximoVisto) maximoVisto = atual;
        }
        if (maximoVisto > maximoConsecutivas) {
          erro(`professor ${idProfessor}: ${maximoVisto} aulas consecutivas excedem ${maximoConsecutivas} em (${dia}, '${idTurno}')`);
        }
      }
    }
  }

  for (const trava of indice.travas) {
    const slot: Slot = { dia: trava.dia, idTurno: trava.idTurno, indiceTempo: trava.indiceTempo };
    const aloc = porChaveEventoSlot.get(`${trava.idEvento}|${chaveSlot(slot)}`);
    if (!aloc) {
      erro(`trava ${trava.id}: evento ${trava.idEvento} não está alocado em (${slot.dia}, '${slot.idTurno}', ${slot.indiceTempo})`);
    } else if (trava.idSala !== undefined && aloc.idSala !== trava.idSala) {
      erro(`trava ${trava.id}: sala ${aloc.idSala ?? "None"} difere de ${trava.idSala}`);
    }
  }

  const itens: ItemAuditoria[] = [];
  const contagens: Record<string, number> = {};
  function adicionarItem(
    idItem: string,
    idRegra: string,
    origem: ItemAuditoria["origem"],
    rigor: ItemAuditoria["rigor"],
    violacoes: number,
    peso: number,
    descricao: string,
    penalidadeOverride?: number,
  ): ItemAuditoria {
    const violacoesNormalizadas = Math.max(0, violacoes);
    const penalidadeBruta = penalidadeOverride ?? peso * violacoesNormalizadas;
    const penalidade = Math.max(0, Math.min(1_000_000_000, penalidadeBruta));
    const item: ItemAuditoria = {
      id: idItem,
      idRegra,
      origem,
      rigor,
      satisfeita: violacoesNormalizadas === 0,
      violacoes: Math.min(violacoesNormalizadas, 1_000_000),
      penalidade,
      descricao: descricao.slice(0, 500),
    };
    itens.push(item);
    return item;
  }

  if (temGemPref) {
    adicionarItem(
      "aud_estrutural_geminacao",
      "geminacao_preferencial",
      "estrutural",
      "preferencial",
      omissosGem,
      1,
      "Preferência estrutural de geminação: pares consecutivos desejados não formados.",
    );
  }

  const ocupacaoProf = ocupacaoPorProfessor(indice, alocacoes);
  const janelasPorGrupo = new Map<string, number>();
  let janelasTotal = 0;
  for (const idProfessor of indice.professores.keys()) {
    const mapa = ocupacaoProf.get(idProfessor);
    for (const dia of indice.dias) {
      for (const idTurno of [...indice.turnos.keys()].sort(compararOrdinal)) {
        const slots = mapa?.get(chaveDiaTurno(dia, idTurno));
        const quantidade = janelasFaixa(slots);
        if (quantidade > 0) {
          janelasPorGrupo.set(`${idProfessor}|${dia}|${idTurno}`, quantidade);
          janelasTotal += quantidade;
        }
      }
    }
  }
  contagens.janelasTotais = janelasTotal;

  const violJanelas = () => janelasTotal;
  const violCompactacao = () => {
    let total = 0;
    for (const [idProfessor, professor] of indice.professores) {
      let carga = 0;
      const eventosProfessor = indice.eventosPorProfessor.get(idProfessor);
      if (eventosProfessor) {
        for (const idEvento of eventosProfessor) {
          const evento = indice.eventos.get(idEvento);
          if (evento) carga += evento.aulasSemanais;
        }
      }
      const maximoDiaria = professor.maximoAulasDiarias;
      const minimo = carga > 0 && maximoDiaria > 0 ? Math.ceil(carga / maximoDiaria) : 0;
      const diasAtivos = new Set<number>();
      const allocsProfessor = allocsPorProf.get(idProfessor);
      if (allocsProfessor) for (const aloc of allocsProfessor) diasAtivos.add(aloc.dia);
      total += Math.max(0, diasAtivos.size - minimo);
    }
    return total;
  };
  const violEvitarConsecutivas = () => {
    let total = 0;
    for (const idTurma of indice.turmas.keys()) {
      const discDias = new Map<string, Set<number>>();
      const eventosTurma = indice.eventosPorTurma.get(idTurma);
      if (eventosTurma) {
        for (const idEvento of eventosTurma) {
          const evento = indice.eventos.get(idEvento);
          if (!evento) continue;
          const allocsEvento = porEvento.get(idEvento);
          if (!allocsEvento) continue;
          for (const aloc of allocsEvento) {
            let diasDisciplina = discDias.get(evento.idDisciplina);
            if (!diasDisciplina) {
              diasDisciplina = new Set();
              discDias.set(evento.idDisciplina, diasDisciplina);
            }
            diasDisciplina.add(aloc.dia);
          }
        }
      }
      for (const dias of discDias.values()) {
        for (const dia of indice.dias) {
          if (indice.diasSet.has(dia + 1) && dias.has(dia) && dias.has(dia + 1)) total++;
        }
      }
    }
    return total;
  };
  const violCognitiva = () => {
    const limite = indice.globais.priorizarCargaCognitivaAltaInicio.indiceMaximoTempo;
    let total = 0;
    for (const aloc of alocacoes) {
      const evento = indice.eventos.get(aloc.idEvento);
      if (!evento) continue;
      const disciplina = indice.disciplinas.get(evento.idDisciplina);
      if (disciplina?.cargaCognitiva === "alta" && aloc.indiceTempo > limite) total++;
    }
    return total;
  };
  const violIsolada = () => {
    let total = 0;
    for (const idProfessor of indice.professores.keys()) {
      const contagem = new Map<string, number>();
      const allocsProfessor = allocsPorProf.get(idProfessor);
      if (allocsProfessor) {
        for (const aloc of allocsProfessor) {
          const chave = chaveDiaTurno(aloc.dia, aloc.idTurno);
          contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
        }
      }
      for (const quantidade of contagem.values()) if (quantidade === 1) total++;
    }
    return total;
  };
  const violPreferencias = () => {
    let total = 0;
    for (const idProfessor of indice.professoresComPreferencia) {
      const allocsProfessor = allocsPorProf.get(idProfessor);
      if (!allocsProfessor) continue;
      for (const aloc of allocsProfessor) {
        const chave = `${idProfessor}|${aloc.dia}|${aloc.idTurno}|${aloc.indiceTempo}`;
        if (!indice.preferencias.has(chave)) total++;
      }
    }
    return total;
  };

  for (const chave of CHAVES_GLOBAIS) {
    const diretriz = dadosDiretriz(indice.globais, chave);
    if (!diretriz.ativa) continue;
    let violacoes = 0;
    switch (chave) {
      case "janelasProfessores":
        violacoes = violJanelas();
        break;
      case "compactacaoDiasProfessores":
        violacoes = violCompactacao();
        break;
      case "evitarMesmaDisciplinaDiasConsecutivos":
        violacoes = violEvitarConsecutivas();
        break;
      case "priorizarCargaCognitivaAltaInicio":
        violacoes = violCognitiva();
        break;
      case "proibirAulaIsoladaProfessor":
        violacoes = violIsolada();
        break;
      case "respeitarPreferenciasProfessores":
        violacoes = violPreferencias();
        break;
    }
    contagens[chave] = violacoes;
    const rigor = diretriz.rigor;
    const peso = diretriz.peso;
    if (chave === "janelasProfessores") {
      const limite = indice.globais.janelasProfessores.limiteJanelasPorDia;
      if (limite !== undefined) {
        for (const [chaveGrupo, quantidade] of janelasPorGrupo) {
          if (quantidade > limite) {
            const [idProfessor, dia, idTurno] = chaveGrupo.split("|");
            erro(`janelasProfessores: ${idProfessor} tem ${quantidade} janelas em (${dia}, '${idTurno}') acima do teto ${limite}`);
          }
        }
      } else if (rigor === "obrigatoria" && violacoes > 0) {
        erro(`janelasProfessores: diretriz obrigatória com ${violacoes} janela(s)`);
      }
    } else if (rigor === "obrigatoria" && violacoes > 0) {
      erro(`diretriz global ${chave}: ${violacoes} violação(ões) em rigor obrigatório`);
    }
    adicionarItem(
      idSeguro("aud_global_", chave),
      chave,
      "global",
      rigor,
      violacoes,
      peso,
      descricaoGlobal(chave),
    );
  }

  for (const regra of indice.regrasLista) {
    if (!regra.ativa) continue;
    let violacoes = 0;
    switch (regra.tipo) {
      case "maximo_consecutivas": {
        const maximo = regra.maximoTempos;
        if (regra.tipoAlvo === "professor") {
          for (const idProfessor of regra.idsAlvos) {
            const mapa = ocupacaoProf.get(idProfessor);
            for (const dia of indice.dias) {
              for (const idTurno of [...indice.turnos.keys()].sort(compararOrdinal)) {
                for (const segmento of segmentosTurno(indice, idTurno)) {
                  const seq = segmento.map((indiceTempo) => {
                    const slots = mapa?.get(chaveDiaTurno(dia, idTurno));
                    return slots?.has(indiceTempo) ? 1 : 0;
                  });
                  for (let inicio = 0; inicio < seq.length - maximo; inicio++) {
                    let todos = true;
                    for (let deslocamento = 0; deslocamento <= maximo; deslocamento++) {
                      if (seq[inicio + deslocamento] !== 1) {
                        todos = false;
                        break;
                      }
                    }
                    if (todos) violacoes++;
                  }
                }
              }
            }
          }
        } else {
          for (const idTurmaAlvo of regra.idsAlvos) {
            const turmaAlvo = indice.turmas.get(idTurmaAlvo);
            if (!turmaAlvo) continue;
            const mapa = ocupacaoTurmaSlots.get(idTurmaAlvo);
            const idTurno = turmaAlvo.idTurno;
            for (const dia of indice.dias) {
              for (const segmento of segmentosTurno(indice, idTurno)) {
                const seq = segmento.map((indiceTempo) => {
                  const slots = mapa?.get(chaveDiaTurno(dia, idTurno));
                  return slots?.has(indiceTempo) ? 1 : 0;
                });
                for (let inicio = 0; inicio < seq.length - maximo; inicio++) {
                  let todos = true;
                  for (let deslocamento = 0; deslocamento <= maximo; deslocamento++) {
                    if (seq[inicio + deslocamento] !== 1) {
                      todos = false;
                      break;
                    }
                  }
                  if (todos) violacoes++;
                }
              }
            }
          }
        }
        break;
      }
      case "maximo_dias_trabalho": {
        for (const idProfessor of regra.idsProfessores) {
          const dias = new Set<number>();
          const allocsProfessor = allocsPorProf.get(idProfessor);
          if (allocsProfessor) for (const aloc of allocsProfessor) dias.add(aloc.dia);
          violacoes += Math.max(0, dias.size - regra.maximoDias);
        }
        break;
      }
      case "evitar_apos_disciplina": {
        for (const idTurma of regra.idsTurmas) {
          const turma = indice.turmas.get(idTurma);
          if (!turma) continue;
          const idTurno = turma.idTurno;
          const slotDisciplina = new Map<string, string>();
          const eventosTurma = indice.eventosPorTurma.get(idTurma);
          if (eventosTurma) {
            for (const idEvento of eventosTurma) {
              const evento = indice.eventos.get(idEvento);
              if (!evento) continue;
              if (
                evento.idDisciplina !== regra.idDisciplinaPrimeira &&
                evento.idDisciplina !== regra.idDisciplinaSegunda
              ) {
                continue;
              }
              const allocsEvento = porEvento.get(idEvento);
              if (!allocsEvento) continue;
              for (const aloc of allocsEvento) {
                if (evento.idTurmas.includes(idTurma)) {
                  slotDisciplina.set(
                    chaveSlot({ dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo }),
                    evento.idDisciplina,
                  );
                }
              }
            }
          }
          const temposTurno = indice.tempos.get(idTurno);
          if (!temposTurno) continue;
          for (const dia of indice.dias) {
            for (let i = 0; i < temposTurno.length - 1; i++) {
              const intervalo = indice.intervaloApos.get(chaveTempo(idTurno, i)) ?? 0;
              if (regra.ignorarSeSeparadasPorIntervalo && intervalo > 0) continue;
              const slotI: Slot = { dia, idTurno, indiceTempo: i };
              const slotJ: Slot = { dia, idTurno, indiceTempo: i + 1 };
              if (
                slotDisciplina.get(chaveSlot(slotI)) === regra.idDisciplinaPrimeira &&
                slotDisciplina.get(chaveSlot(slotJ)) === regra.idDisciplinaSegunda
              ) {
                violacoes++;
              }
            }
          }
        }
        break;
      }
      case "descanso_interjornada": {
        const indicesFinais = new Set(regra.indicesTemposFinais);
        const indicesIniciais = new Set(regra.indicesTemposIniciais);
        for (const idProfessor of regra.idsProfessores) {
          const allocsProfessor = allocsPorProf.get(idProfessor) ?? [];
          for (const dia of indice.dias) {
            if (!indice.diasSet.has(dia + 1)) continue;
            const temFinal = allocsProfessor.some(
              (a) => a.dia === dia && a.idTurno === regra.idTurnoFinal && indicesFinais.has(a.indiceTempo),
            );
            const temInicial = allocsProfessor.some(
              (a) => a.dia === dia + 1 && a.idTurno === regra.idTurnoInicial && indicesIniciais.has(a.indiceTempo),
            );
            if (temFinal && temInicial) violacoes++;
          }
        }
        break;
      }
      case "eventos_sincronizados": {
        const idsEventos = regra.idsEventos;
        if (idsEventos.length === 0) break;
        const primeiro = idsEventos[0]!;
        const presenca = new Map<string, Set<string>>();
        for (const idEvento of idsEventos) {
          const conjunto = new Set<string>();
          const allocsEvento = porEvento.get(idEvento);
          if (allocsEvento) {
            for (const aloc of allocsEvento) {
              conjunto.add(chaveSlot({ dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo }));
            }
          }
          presenca.set(idEvento, conjunto);
        }
        const turnosUniao = new Set<string>();
        for (const idEvento of idsEventos) {
          const evento = indice.eventos.get(idEvento);
          if (!evento) continue;
          for (const idTurma of evento.idTurmas) {
            const turma = indice.turmas.get(idTurma);
            if (turma) turnosUniao.add(turma.idTurno);
          }
        }
        const turnosOrdenados = [...turnosUniao].sort(compararOrdinal);
        const presencaPrimeiro = presenca.get(primeiro)!;
        for (const outro of idsEventos.slice(1)) {
          const presencaOutro = presenca.get(outro)!;
          for (const dia of indice.dias) {
            for (const idTurno of turnosOrdenados) {
              const temposTurno = indice.tempos.get(idTurno);
              if (!temposTurno) continue;
              for (const tempo of temposTurno) {
                const slot = chaveSlot({ dia, idTurno, indiceTempo: tempo.indice });
                if (presencaPrimeiro.has(slot) !== presencaOutro.has(slot)) violacoes++;
              }
            }
          }
        }
        break;
      }
      case "preferencia_faixa_horaria": {
        const horarios = new Set(
          regra.horarios.map((h) => chaveSlot({ dia: h.dia, idTurno: h.idTurno, indiceTempo: h.indiceTempo })),
        );
        const idsAlvos = new Set(regra.idsAlvos);
        for (const evento of indice.eventosLista) {
          let alvo = false;
          switch (regra.tipoAlvo) {
            case "evento":
              alvo = idsAlvos.has(evento.id);
              break;
            case "professor":
              alvo = evento.idProfessores.some((id) => idsAlvos.has(id));
              break;
            case "turma":
              alvo = evento.idTurmas.some((id) => idsAlvos.has(id));
              break;
            case "disciplina":
              alvo = idsAlvos.has(evento.idDisciplina);
              break;
          }
          if (!alvo) continue;
          const allocsEvento = porEvento.get(evento.id);
          if (!allocsEvento) continue;
          for (const aloc of allocsEvento) {
            const slot = chaveSlot({ dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo });
            if (regra.acao === "proibir" || regra.acao === "evitar") {
              if (horarios.has(slot)) violacoes++;
            } else if (!horarios.has(slot)) {
              violacoes++;
            }
          }
        }
        break;
      }
      case "intervalo_minimo_dias": {
        const minimo = regra.minimoDias;
        for (const idTurma of regra.idsTurmas) {
          const entradas: Slot[] = [];
          const eventosTurma = indice.eventosPorTurma.get(idTurma);
          if (eventosTurma) {
            for (const idEvento of eventosTurma) {
              const evento = indice.eventos.get(idEvento);
              if (!evento || evento.idDisciplina !== regra.idDisciplina) continue;
              const allocsEvento = porEvento.get(idEvento);
              if (!allocsEvento) continue;
              for (const aloc of allocsEvento) {
                if (evento.idTurmas.includes(idTurma)) {
                  entradas.push({ dia: aloc.dia, idTurno: aloc.idTurno, indiceTempo: aloc.indiceTempo });
                }
              }
            }
          }
          for (let i = 0; i < entradas.length; i++) {
            for (let j = i + 1; j < entradas.length; j++) {
              if (mesmoSlot(entradas[i]!, entradas[j]!)) continue;
              if (Math.abs(entradas[i]!.dia - entradas[j]!.dia) < minimo) violacoes++;
            }
          }
        }
        break;
      }
      case "maximo_aulas_dia_disciplina": {
        const maximo = regra.maximoAulasPorDia;
        for (const idTurma of regra.idsTurmas) {
          for (const dia of indice.dias) {
            let quantidade = 0;
            const eventosTurma = indice.eventosPorTurma.get(idTurma);
            if (eventosTurma) {
              for (const idEvento of eventosTurma) {
                const evento = indice.eventos.get(idEvento);
                if (!evento || evento.idDisciplina !== regra.idDisciplina || !evento.idTurmas.includes(idTurma)) {
                  continue;
                }
                const allocsEvento = porEvento.get(idEvento);
                if (allocsEvento) quantidade += allocsEvento.filter((a) => a.dia === dia).length;
              }
            }
            violacoes += Math.max(0, quantidade - maximo);
          }
        }
        break;
      }
    }
    contagens[`regra:${regra.id}`] = violacoes;
    if (regra.rigor === "obrigatoria" && violacoes > 0) {
      erro(`regra personalizada obrigatória ${regra.id} (${regra.tipo}): ${violacoes} violação(ões)`);
    }
    adicionarItem(
      idSeguro("aud_regra_", regra.id),
      regra.id,
      "personalizada",
      regra.rigor,
      violacoes,
      regra.peso,
      `Regra personalizada ${regra.tipo}: ${regra.rotulo}.`,
    );
  }

  if (indice.perturbacao.ativa) {
    const diferenca = resultado.diferencaPerturbacao;
    const pesos = indice.perturbacao.pesos;
    const mapaPesos = {
      novo_dia_professor: pesos.novoDiaProfessor,
      mudanca_dia_turma: pesos.mudancaDiaTurma,
      troca_horario_mesmo_dia: pesos.trocaHorarioMesmoDia,
    } as const;
    if (!diferenca) {
      erro("perturbação ativa sem diferencaPerturbacao");
      adicionarItem(
        "aud_estrutural_perturbacao",
        "perturbacao_minima",
        "estrutural",
        "preferencial",
        0,
        1,
        "Distância ponderada hierárquica em relação à grade base publicada.",
        0,
      );
    } else {
      const alteracoes = diferenca.alteracoes ?? [];
      let custoPerturbacao = 0;
      const contagemSeveridade = {
        novo_dia_professor: 0,
        mudanca_dia_turma: 0,
        troca_horario_mesmo_dia: 0,
      };
      const basePorEvento = new Map<string, Set<string>>();
      for (const aloc of indice.alocacoesBase) {
        adicionarSlot(basePorEvento, aloc.idEvento, {
          dia: aloc.dia,
          idTurno: aloc.idTurno,
          indiceTempo: aloc.indiceTempo,
        });
      }
      const finalPorEvento = new Map<string, Set<string>>();
      for (const aloc of alocacoes) {
        adicionarSlot(finalPorEvento, aloc.idEvento, {
          dia: aloc.dia,
          idTurno: aloc.idTurno,
          indiceTempo: aloc.indiceTempo,
        });
      }
      const origensUsadas = new Set<string>();
      const destinosUsados = new Set<string>();
      for (const alteracao of alteracoes) {
        const severidade = alteracao.severidade;
        contagemSeveridade[severidade]++;
        custoPerturbacao += mapaPesos[severidade];
        const idEvento = alteracao.idEvento;
        const slotOrigem: Slot = {
          dia: alteracao.origem.dia,
          idTurno: alteracao.origem.idTurno,
          indiceTempo: alteracao.origem.indiceTempo,
        };
        const slotDestino: Slot = {
          dia: alteracao.destino.dia,
          idTurno: alteracao.destino.idTurno,
          indiceTempo: alteracao.destino.indiceTempo,
        };
        if (!basePorEvento.get(idEvento)?.has(chaveSlot(slotOrigem))) {
          erro(`alteração ${alteracao.id}: origem (${slotOrigem.dia}, '${slotOrigem.idTurno}', ${slotOrigem.indiceTempo}) não pertence à grade base do evento ${idEvento}`);
        }
        if (!finalPorEvento.get(idEvento)?.has(chaveSlot(slotDestino))) {
          erro(`alteração ${alteracao.id}: destino (${slotDestino.dia}, '${slotDestino.idTurno}', ${slotDestino.indiceTempo}) não pertence à grade final do evento ${idEvento}`);
        }
        const chaveOrigem = `${idEvento}|${chaveSlot(slotOrigem)}`;
        const chaveDestino = `${idEvento}|${chaveSlot(slotDestino)}`;
        if (!origensUsadas.add(chaveOrigem)) {
          erro(`alteração ${alteracao.id}: origem repetida (${idEvento}, ${slotOrigem.dia}, '${slotOrigem.idTurno}', ${slotOrigem.indiceTempo})`);
        }
        if (!destinosUsados.add(chaveDestino)) {
          erro(`alteração ${alteracao.id}: destino repetido (${idEvento}, ${slotDestino.dia}, '${slotDestino.idTurno}', ${slotDestino.indiceTempo})`);
        }
        const eventoAlterado = indice.eventos.get(idEvento);
        if (eventoAlterado) {
          let esperada: keyof typeof contagemSeveridade;
          if (slotOrigem.dia === slotDestino.dia) {
            esperada = "troca_horario_mesmo_dia";
          } else {
            const novoDia = eventoAlterado.idProfessores.some(
              (idProfessor) => !indice.diasBaseProfessor.get(idProfessor)?.has(slotDestino.dia),
            );
            esperada = novoDia ? "novo_dia_professor" : "mudanca_dia_turma";
          }
          if (severidade !== esperada) {
            erro(`alteração ${alteracao.id}: severidade ${severidade} difere da esperada ${esperada}`);
          }
        }
      }
      const contagem = diferenca.contagemPorSeveridade;
      if (
        !contagem ||
        contagem.novoDiaProfessor !== contagemSeveridade.novo_dia_professor ||
        contagem.mudancaDiaTurma !== contagemSeveridade.mudanca_dia_turma ||
        contagem.trocaHorarioMesmoDia !== contagemSeveridade.troca_horario_mesmo_dia
      ) {
        erro("diferencaPerturbacao.contagemPorSeveridade inconsistente com alterações");
      }
      const totalBase = indice.alocacoesBase.length;
      const totalFinal = alocacoes.length;
      let preservadosCalculado = 0;
      const chavesEventos = new Set<string>([...basePorEvento.keys(), ...finalPorEvento.keys()]);
      for (const idEvento of chavesEventos) {
        const baseSlots = basePorEvento.get(idEvento);
        const finalSlots = finalPorEvento.get(idEvento);
        if (baseSlots && finalSlots) {
          for (const slot of baseSlots) if (finalSlots.has(slot)) preservadosCalculado++;
        }
      }
      const alteradosCalculado = totalFinal - preservadosCalculado;
      if (diferenca.totaisAlterados !== alteracoes.length || diferenca.totaisAlterados !== alteradosCalculado) {
        erro("diferencaPerturbacao.totaisAlterados inconsistente com a grade final");
      }
      if (diferenca.totaisPreservados !== preservadosCalculado || totalBase !== totalFinal) {
        erro("diferencaPerturbacao.totaisPreservados inconsistente com a grade base");
      }
      const total = preservadosCalculado + alteradosCalculado;
      if (total > 0) {
        const percentual = (preservadosCalculado * 100) / total;
        if (Math.abs(percentual - diferenca.percentualPreservado) > 0.01) {
          erro("diferencaPerturbacao.percentualPreservado inconsistente");
        }
      }
      adicionarItem(
        "aud_estrutural_perturbacao",
        "perturbacao_minima",
        "estrutural",
        "preferencial",
        alteracoes.length,
        1,
        "Distância ponderada hierárquica em relação à grade base publicada.",
        custoPerturbacao,
      );
      contagens.perturbacaoCusto = custoPerturbacao;
      contagens.perturbacaoAlteracoes = alteracoes.length;
    }
  }

  let penalidadeObrigatoria = 0;
  let penalidadePreferencial = 0;
  for (const item of itens) {
    if (item.rigor === "obrigatoria") penalidadeObrigatoria += item.penalidade;
    else if (item.rigor === "preferencial") penalidadePreferencial += item.penalidade;
  }
  const custoTotal = penalidadeObrigatoria + penalidadePreferencial;
  const metricas = resultado.metricas;
  const camposMetricas: [string, number, number | undefined][] = [
    ["penalidadeObrigatoria", penalidadeObrigatoria, metricas?.penalidadeObrigatoria],
    ["penalidadePreferencial", penalidadePreferencial, metricas?.penalidadePreferencial],
    ["custoTotal", custoTotal, metricas?.custoTotal],
  ];
  for (const [campo, esperado, declarado] of camposMetricas) {
    if (declarado === undefined || !Number.isFinite(declarado) || Math.abs(declarado - esperado) > 1e-6) {
      erro(`metricas.${campo} declarado ${declarado ?? "None"} difere do recalculado ${esperado}`);
    }
  }

  const emitidos = resultado.auditoria ?? [];
  if (emitidos.length !== itens.length) {
    erro(`auditoria emitida tem ${emitidos.length} itens; recalculado tem ${itens.length}`);
  }
  const mapaEmitidos = new Map<string, ItemAuditoria>();
  for (const emitido of emitidos) {
    mapaEmitidos.set(`${emitido.origem}|${emitido.idRegra}`, emitido);
  }
  for (const item of itens) {
    const chave = `${item.origem}|${item.idRegra}`;
    const emitido = mapaEmitidos.get(chave);
    if (!emitido) {
      erro(`item de auditoria ausente na saída: ('${item.origem}', '${item.idRegra}')`);
      continue;
    }
    if (emitido.satisfeita !== item.satisfeita) {
      erro(`auditoria.item[${item.idRegra}].satisfeita declarado ${emitido.satisfeita} difere do recalculado ${item.satisfeita}`);
    }
    if (emitido.violacoes !== item.violacoes) {
      erro(`auditoria.item[${item.idRegra}].violacoes declarado ${emitido.violacoes} difere do recalculado ${item.violacoes}`);
    }
    if (Math.abs(emitido.penalidade - item.penalidade) > 1e-9) {
      erro(`auditoria.item[${item.idRegra}].penalidade declarado ${emitido.penalidade} difere do recalculado ${item.penalidade}`);
    }
    if (emitido.rigor !== item.rigor) {
      erro(`auditoria.item[${item.idRegra}].rigor declarado ${emitido.rigor} difere do recalculado ${item.rigor}`);
    }
  }
  const chavesItens = new Set(itens.map((item) => `${item.origem}|${item.idRegra}`));
  const extras = [...mapaEmitidos.keys()].filter((chave) => !chavesItens.has(chave));
  if (extras.length > 0) {
    erro(`itens de auditoria extras na saída: [${extras.map((c) => `('${c.split("|")[0]}', '${c.split("|")[1]}')`).join(", ")}]`);
  }

  return {
    valido: erros.length === 0,
    erros,
    itens,
    penalidadeObrigatoria,
    penalidadePreferencial,
    custoTotal,
    contagens,
  };
}

export function auditarProjeto(
  requisicao: RequisicaoOtimizacao,
  resultado: ResultadoOtimizacao,
): RelatorioAuditoria {
  return auditarGrade(requisicao, resultado);
}

export function idAuditoriaSeguro(prefixo: string, valor: string): string {
  return idSeguro(prefixo, valor);
}
