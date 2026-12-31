// Mutações puras da grade interativa: blocos, troca, trava, bancada e ressincronização da auditoria.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Cenario, Trava } from "../contratos/cenarios";
import type { Alocacao } from "../contratos/resultado";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import { projetarRequisicaoOtimizacao, type RequisicaoOtimizacao } from "../contratos/requisicaoOtimizacao";
import { auditarGrade } from "./auditor";
import { calcularDiferencaPerturbacao } from "./perturbacao";
import {
  chaveSlot,
  listarBlocosPendentes,
  obterBlocoDaAlocacao,
  obterBlocosEvento,
  type BlocoAlocacao,
  type BlocoPendente,
} from "./gradeBlocos";
import {
  avaliarMapaViabilidade,
  avaliarMapaViabilidadeBloco,
  prepararContextoViabilidade,
  type ContextoViabilidade,
  type ResultadoSlotViabilidade,
} from "./viabilidade";
import { contar, descreverHorario, gerarId } from "./utilidades";
import type { SlotGrade } from "./tipos";

export type ResultadoOperacaoGrade =
  | { ok: true; projeto: ProjetoGrade; descricao: string; avisos: string[] }
  | { ok: false; motivo: string };

export type EscopoTrava =
  | { tipo: "turma"; idTurma: string }
  | { tipo: "professor"; idProfessor: string }
  | { tipo: "dia"; dia: number }
  | { tipo: "evento"; idEvento: string }
  | { tipo: "alocacoes"; idsAlocacoes: string[] };

function clonarProjeto(projeto: ProjetoGrade): ProjetoGrade {
  return structuredClone(projeto);
}

function obterCenario(projeto: ProjetoGrade, idCenario: string): Cenario | undefined {
  return projeto.cenarios.find((c) => c.id === idCenario);
}

function falha(motivo: string): ResultadoOperacaoGrade {
  return { ok: false, motivo };
}

function ordenarAlocacoes(alocacoes: Alocacao[]): Alocacao[] {
  return [...alocacoes].sort(
    (a, b) =>
      a.idEvento.localeCompare(b.idEvento) ||
      a.dia - b.dia ||
      a.idTurno.localeCompare(b.idTurno) ||
      a.indiceTempo - b.indiceTempo ||
      a.id.localeCompare(b.id),
  );
}

function travaCorrespondeAlocacao(trava: Trava, aloc: Alocacao): boolean {
  return (
    trava.idEvento === aloc.idEvento &&
    trava.dia === aloc.dia &&
    trava.idTurno === aloc.idTurno &&
    trava.indiceTempo === aloc.indiceTempo &&
    (trava.idSala === undefined || trava.idSala === aloc.idSala)
  );
}

function filtrarTravasValidas(travas: Trava[], alocacoes: readonly Alocacao[]): Trava[] {
  return travas.filter((trava) => alocacoes.some((aloc) => travaCorrespondeAlocacao(trava, aloc)));
}

function alocacaoTravada(cenario: Cenario, aloc: Alocacao): boolean {
  return cenario.travas.some((trava) => travaCorrespondeAlocacao(trava, aloc));
}

function blocoTravado(cenario: Cenario, alocacoes: readonly Alocacao[], bloco: BlocoAlocacao): boolean {
  return bloco.idsAlocacoes.some((id) => {
    const aloc = alocacoes.find((a) => a.id === id);
    return aloc ? alocacaoTravada(cenario, aloc) : false;
  });
}

/** Recalcula a diferença de perturbação, a auditoria e as métricas do cenário depois de mexer nas alocações. */
export function sincronizarResultado(
  projeto: ProjetoGrade,
  cenario: Cenario,
): { relatorio: ReturnType<typeof auditarGrade>; requisicao: RequisicaoOtimizacao } | null {
  const resultado = cenario.resultado;
  if (!resultado) return null;
  if (cenario.perturbacao.ativa) {
    const base = projeto.cenarios.find((c) => c.id === cenario.perturbacao.idCenarioBase);
    if (base?.resultado) {
      const { diferenca } = calcularDiferencaPerturbacao({
        idCenarioBase: base.id,
        pesos: cenario.perturbacao.pesos,
        eventos: projeto.matrizCurricular,
        alocacoesBase: base.resultado.alocacoes,
        alocacoesFinais: resultado.alocacoes,
      });
      resultado.diferencaPerturbacao = diferenca;
    }
  } else {
    delete resultado.diferencaPerturbacao;
  }
  const requisicao = projetarRequisicaoOtimizacao(projeto, cenario.id);
  const preliminar = auditarGrade(requisicao, resultado);
  resultado.auditoria = preliminar.itens;
  resultado.metricas = {
    ...resultado.metricas,
    penalidadeObrigatoria: preliminar.penalidadeObrigatoria,
    penalidadePreferencial: preliminar.penalidadePreferencial,
    custoTotal: preliminar.custoTotal,
  };
  const relatorio = auditarGrade(requisicao, resultado);
  return { relatorio, requisicao };
}

export function obterContextoGrade(
  projeto: ProjetoGrade,
  idCenario: string,
): { requisicao: RequisicaoOtimizacao; contexto: ContextoViabilidade; bloco?: undefined } | { erro: string } {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return { erro: "O cenário ainda não possui grade otimizada." };
  try {
    const requisicao = projetarRequisicaoOtimizacao(projeto, idCenario);
    return { requisicao, contexto: prepararContextoViabilidade(requisicao, cenario.resultado) };
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : "Falha ao preparar o cenário." };
  }
}

export function calcularMapaViabilidadeDaAlocacao(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  idSalaAlvo?: string,
): { ok: true; bloco: BlocoAlocacao; mapa: ResultadoSlotViabilidade[] } | { ok: false; motivo: string } {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return { ok: false, motivo: "Cenário sem grade." };
  const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado.alocacoes, idAlocacao);
  if (!bloco) return { ok: false, motivo: "Alocação inexistente." };
  const contexto = obterContextoGrade(projeto, idCenario);
  if ("erro" in contexto) return { ok: false, motivo: contexto.erro };
  const mapa =
    idSalaAlvo === undefined && bloco.idsAlocacoes.length === 1
      ? avaliarMapaViabilidade(contexto.contexto, idAlocacao)
      : avaliarMapaViabilidadeBloco(contexto.contexto, bloco.idsAlocacoes, {
          ...(idSalaAlvo !== undefined ? { idSalaAlvo } : {}),
        });
  return { ok: true, bloco, mapa };
}

function resolverSalaPadrao(projeto: ProjetoGrade, evento: EventoMatriz): string | undefined {
  const req = evento.requisitoSala;
  if (req.modo === "sala_especifica") return req.idSala;
  if (req.modo === "grupo_recursos") {
    const grupo = projeto.entidades.gruposRecursos.find((g) => g.id === req.idGrupoRecursos);
    return grupo?.idsSalas[0];
  }
  if (req.modo === "sala_base") {
    for (const idTurma of evento.idTurmas) {
      const turma = projeto.entidades.turmas.find((t) => t.id === idTurma);
      if (turma?.idSalaBase) return turma.idSalaBase;
    }
  }
  return undefined;
}

function aplicarMudanca(
  projetoEntrada: ProjetoGrade,
  idCenario: string,
  alterar: (cenario: Cenario, alocacoes: Alocacao[]) => void,
  descricao: string,
  opcoes?: { ignorarTravas?: boolean },
): ResultadoOperacaoGrade {
  const projeto = clonarProjeto(projetoEntrada);
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  if (cenario.resultado.status === "inviavel") return falha("Não há grade viável para editar neste cenário.");
  const alocacoes = cenario.resultado.alocacoes.map((a) => ({ ...a }));
  alterar(cenario, alocacoes);
  cenario.resultado.alocacoes = ordenarAlocacoes(alocacoes);
  cenario.travas = opcoes?.ignorarTravas
    ? filtrarTravasValidas(cenario.travas, cenario.resultado.alocacoes)
    : filtrarTravasValidas(cenario.travas, cenario.resultado.alocacoes);
  const sincronizado = sincronizarResultado(projeto, cenario);
  if (!sincronizado) return falha("Não foi possível auditar a grade.");
  return { ok: true, projeto, descricao, avisos: sincronizado.relatorio.erros };
}

function aplicarTroca(
  cenario: Cenario,
  alocacoes: Alocacao[],
  idA: string,
  idB: string,
): void {
  const a = alocacoes.find((aloc) => aloc.id === idA);
  const b = alocacoes.find((aloc) => aloc.id === idB);
  if (!a || !b) return;
  const slotA = { dia: a.dia, idTurno: a.idTurno, indiceTempo: a.indiceTempo };
  a.dia = b.dia;
  a.idTurno = b.idTurno;
  a.indiceTempo = b.indiceTempo;
  b.dia = slotA.dia;
  b.idTurno = slotA.idTurno;
  b.indiceTempo = slotA.indiceTempo;
  void cenario;
}

export function moverBloco(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  destino: SlotGrade,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado.alocacoes, idAlocacao);
  if (!bloco) return falha("Alocação inexistente.");
  if (blocoTravado(cenario, cenario.resultado.alocacoes, bloco)) {
    return falha("A aula está travada. Destrave antes de mover.");
  }
  const avaliacao = calcularMapaViabilidadeDaAlocacao(projeto, idCenario, idAlocacao, destino.idSala);
  if (!avaliacao.ok) return falha(avaliacao.motivo);
  const alvo = avaliacao.mapa.find((item) => item.chave === chaveSlot(destino));
  if (!alvo) return falha("Destino fora dos horários possíveis do evento.");
  if (alvo.estado === "bloqueado") {
    return falha(alvo.motivo ?? "Movimento inviável.");
  }
  if (alvo.estado === "troca") {
    if (!alvo.idAlocacaoTroca) return falha("Troca inviável.");
    const b = cenario.resultado.alocacoes.find((a) => a.id === alvo.idAlocacaoTroca);
    if (!b || bloco.idsAlocacoes.length !== 1) return falha("Trava ou bloco impedem a troca direta.");
    return trocarAlocacoes(projeto, idCenario, idAlocacao, b.id);
  }
  const offsets = bloco.idsAlocacoes.map((id) => {
    const aloc = cenario.resultado!.alocacoes.find((a) => a.id === id)!;
    const ancora = cenario.resultado!.alocacoes.find((a) => a.id === bloco.idsAlocacoes[0])!;
    return { id, offset: aloc.indiceTempo - ancora.indiceTempo, salaAtual: aloc.idSala };
  });
  return aplicarMudanca(
    projeto,
    idCenario,
    (_cenario, alocacoes) => {
      for (const item of offsets) {
        const aloc = alocacoes.find((a) => a.id === item.id);
        if (!aloc) continue;
        aloc.dia = destino.dia;
        aloc.idTurno = destino.idTurno;
        aloc.indiceTempo = destino.indiceTempo + item.offset;
        const sala = destino.idSala ?? item.salaAtual;
        if (sala !== undefined) aloc.idSala = sala;
        else delete aloc.idSala;
      }
    },
    `Aula movida: ${descreverHorario(projeto.calendario.turnos, destino)}.`,
  );
}

export function trocarAlocacoes(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacaoA: string,
  idAlocacaoB: string,
): ResultadoOperacaoGrade {
  if (idAlocacaoA === idAlocacaoB) return falha("Escolha duas aulas diferentes para trocar.");
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const a = cenario.resultado.alocacoes.find((aloc) => aloc.id === idAlocacaoA);
  const b = cenario.resultado.alocacoes.find((aloc) => aloc.id === idAlocacaoB);
  if (!a || !b) return falha("Alocação inexistente.");
  if (alocacaoTravada(cenario, a) || alocacaoTravada(cenario, b)) {
    return falha("Uma das aulas está travada.");
  }
  const blocoA = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado.alocacoes, idAlocacaoA);
  const blocoB = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado.alocacoes, idAlocacaoB);
  if (!blocoA || !blocoB) return falha("Bloco inválido.");
  if (blocoA.idsAlocacoes.length !== 1 || blocoB.idsAlocacoes.length !== 1) {
    return falha("A troca direta é permitida entre aulas de bloco unitário; mova o bloco para um destino livre.");
  }
  const contexto = obterContextoGrade(projeto, idCenario);
  if ("erro" in contexto) return falha(contexto.erro);
  const mapa = avaliarMapaViabilidade(contexto.contexto, idAlocacaoA);
  const alvo = mapa.find((item) => item.chave === chaveSlot(b));
  if (alvo?.estado !== "troca" || alvo.idAlocacaoTroca !== idAlocacaoB) {
    return falha(alvo?.motivo ?? "A troca direta não é compatível com as restrições.");
  }
  return aplicarMudanca(
    projeto,
    idCenario,
    (_cen, alocacoes) => aplicarTroca(_cen, alocacoes, idAlocacaoA, idAlocacaoB),
    "Aulas trocadas de horário.",
  );
}

function conflitaComEvento(
  projeto: ProjetoGrade,
  eventoMovido: EventoMatriz,
  outroEvento: EventoMatriz,
  salasMovidas: Set<string>,
  salaOutro: string | undefined,
): boolean {
  const turmasMovidas = new Set(eventoMovido.idTurmas);
  for (const idTurma of eventoMovido.idTurmas) {
    let atual = projeto.entidades.turmas.find((t) => t.id === idTurma)?.idTurmaPai;
    while (atual) {
      turmasMovidas.add(atual);
      atual = projeto.entidades.turmas.find((t) => t.id === atual)?.idTurmaPai;
    }
    for (const turma of projeto.entidades.turmas) {
      if (turma.idTurmaPai === idTurma) turmasMovidas.add(turma.id);
    }
  }
  if (outroEvento.idTurmas.some((t) => turmasMovidas.has(t))) return true;
  if (outroEvento.idProfessores.some((p) => eventoMovido.idProfessores.includes(p))) return true;
  if (salaOutro !== undefined && salasMovidas.has(salaOutro)) return true;
  return false;
}

export function forcarAlocacaoBloco(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  destino: SlotGrade,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado.alocacoes, idAlocacao);
  if (!bloco) return falha("Alocação inexistente.");
  if (blocoTravado(cenario, cenario.resultado.alocacoes, bloco)) {
    return falha("Destrave as aulas do bloco antes de forçar a alocação.");
  }
  const evento = projeto.matrizCurricular.find((e) => e.id === bloco.idEvento);
  if (!evento) return falha("Evento inexistente.");
  const ancora = cenario.resultado.alocacoes.find((a) => a.id === bloco.idsAlocacoes[0]);
  if (!ancora) return falha("Bloco inválido.");
  const turno = projeto.calendario.turnos.find((t) => t.id === destino.idTurno);
  if (!turno || !projeto.calendario.diasLetivos.includes(destino.dia)) {
    return falha("Destino fora do calendário letivo.");
  }
  const alvos = bloco.idsAlocacoes.map((id) => {
    const aloc = cenario.resultado!.alocacoes.find((a) => a.id === id)!;
    return {
      id,
      slot: {
        dia: destino.dia,
        idTurno: destino.idTurno,
        indiceTempo: destino.indiceTempo + (aloc.indiceTempo - ancora.indiceTempo),
        idSala: destino.idSala ?? aloc.idSala,
      } satisfies SlotGrade,
    };
  });
  if (alvos.some((a) => !turno.tempos.some((t) => t.indice === a.slot.indiceTempo))) {
    return falha("O bloco ultrapassa o fim do turno.");
  }
  const idsMovidos = new Set(bloco.idsAlocacoes);
  const salasMovidas = new Set<string>();
  for (const item of alvos) if (item.slot.idSala) salasMovidas.add(item.slot.idSala);
  const deslocados: string[] = [];
  return aplicarMudanca(
    projeto,
    idCenario,
    (_cen, alocacoes) => {
      for (let i = alocacoes.length - 1; i >= 0; i--) {
        const outra = alocacoes[i]!;
        if (idsMovidos.has(outra.id)) continue;
        const alvoCombina = alvos.some(
          (item) =>
            item.slot.dia === outra.dia &&
            item.slot.idTurno === outra.idTurno &&
            item.slot.indiceTempo === outra.indiceTempo,
        );
        if (!alvoCombina) continue;
        const outroEvento = projeto.matrizCurricular.find((e) => e.id === outra.idEvento);
        if (!outroEvento) continue;
        if (conflitaComEvento(projeto, evento, outroEvento, salasMovidas, outra.idSala)) {
          deslocados.push(outra.idEvento);
          alocacoes.splice(i, 1);
        }
      }
      for (const item of alvos) {
        const aloc = alocacoes.find((a) => a.id === item.id);
        if (!aloc) continue;
        aloc.dia = item.slot.dia;
        aloc.idTurno = item.slot.idTurno;
        aloc.indiceTempo = item.slot.indiceTempo;
        if (item.slot.idSala !== undefined) aloc.idSala = item.slot.idSala;
        else delete aloc.idSala;
      }
    },
    deslocados.length > 0
      ? `Aula movida à força. ${contar(deslocados.length, "aula em conflito foi", "aulas em conflito foram")} para a bancada.`
      : "Aula movida à força.",
  );
}

export function retirarBlocoParaBancada(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, cenario.resultado.alocacoes, idAlocacao);
  if (!bloco) return falha("Alocação inexistente.");
  if (blocoTravado(cenario, cenario.resultado.alocacoes, bloco)) {
    return falha("A aula está travada. Destrave antes de enviar para a bancada.");
  }
  const ids = new Set(bloco.idsAlocacoes);
  return aplicarMudanca(
    projeto,
    idCenario,
    (_cen, alocacoes) => {
      const restantes = alocacoes.filter((a) => !ids.has(a.id));
      alocacoes.splice(0, alocacoes.length, ...restantes);
    },
    `${contar(bloco.idsAlocacoes.length, "aula foi", "aulas foram")} para a bancada.`,
  );
}

export function recolocarBlocoDaBancada(
  projeto: ProjetoGrade,
  idCenario: string,
  idEvento: string,
  tamanho: number,
  destino: SlotGrade,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  if (cenario.resultado.status === "inviavel") return falha("Não há grade viável para editar neste cenário.");
  const evento = projeto.matrizCurricular.find((e) => e.id === idEvento);
  if (!evento) return falha("Evento inexistente.");
  const turno = projeto.calendario.turnos.find((t) => t.id === destino.idTurno);
  if (!turno || !projeto.calendario.diasLetivos.includes(destino.dia)) {
    return falha("Destino fora do calendário letivo.");
  }
  const tamanhoValido = Math.max(1, tamanho);
  if (destino.indiceTempo + tamanhoValido > turno.tempos.length) {
    return falha("O bloco ultrapassa o fim do turno.");
  }
  const sala = destino.idSala ?? resolverSalaPadrao(projeto, evento);
  if (sala === undefined && evento.requisitoSala.modo !== "qualquer") {
    return falha("O evento exige uma sala; selecione uma sala compatível.");
  }
  // O critério é o mesmo de mover uma aula: outras aulas ainda na bancada não impedem encaixar esta.
  const avaliacao = calcularMapaViabilidadePendente(projeto, idCenario, idEvento, tamanhoValido, destino.idSala);
  if (!avaliacao.ok) return falha(avaliacao.motivo);
  const alvo = avaliacao.mapa.find((item) => item.chave === chaveSlot(destino));
  if (!alvo) return falha("Destino fora dos horários possíveis do evento.");
  if (alvo.estado === "bloqueado") return falha(alvo.motivo ?? "Recolocação inviável.");
  const existentes = new Set(cenario.resultado.alocacoes.map((a) => a.id));
  const novas: Alocacao[] = [];
  for (let k = 0; k < tamanhoValido; k++) {
    const id = gerarId(`aloc_${evento.id}_${destino.dia}_${destino.indiceTempo + k}`, existentes);
    existentes.add(id);
    novas.push({
      id,
      idEvento: evento.id,
      dia: destino.dia,
      idTurno: destino.idTurno,
      indiceTempo: destino.indiceTempo + k,
      ...(sala !== undefined ? { idSala: sala } : {}),
    });
  }
  const candidato = clonarProjeto(projeto);
  const cenCandidato = candidato.cenarios.find((c) => c.id === idCenario)!;
  cenCandidato.resultado!.alocacoes = ordenarAlocacoes([...cenCandidato.resultado!.alocacoes, ...novas]);
  cenCandidato.travas = filtrarTravasValidas(cenCandidato.travas, cenCandidato.resultado!.alocacoes);
  const auditado = sincronizarResultado(candidato, cenCandidato);
  if (!auditado) return falha("Não foi possível auditar a recolocação.");
  return {
    ok: true,
    projeto: candidato,
    descricao: `${contar(tamanhoValido, "aula encaixada", "aulas encaixadas")}: ${descreverHorario(projeto.calendario.turnos, destino)}.`,
    avisos: auditado.relatorio.erros,
  };
}

export function calcularMapaViabilidadePendente(
  projeto: ProjetoGrade,
  idCenario: string,
  idEvento: string,
  tamanho: number,
  idSalaAlvo?: string,
): { ok: true; mapa: ResultadoSlotViabilidade[] } | { ok: false; motivo: string } {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return { ok: false, motivo: "Cenário sem grade otimizada." };
  const evento = projeto.matrizCurricular.find((e) => e.id === idEvento);
  if (!evento) return { ok: false, motivo: "Evento inexistente." };
  const turno = projeto.calendario.turnos.find((t) =>
    evento.idTurmas.some((idTurma) => projeto.entidades.turmas.find((t) => t.id === idTurma)?.idTurno === t.id),
  ) ?? projeto.calendario.turnos[0];
  const dia = projeto.calendario.diasLetivos[0];
  if (!turno || dia === undefined) return { ok: false, motivo: "Calendário sem turno ou dia letivo." };
  if (turno.tempos.length < tamanho) return { ok: false, motivo: "Turno sem tempos suficientes para o bloco." };
  const sala = idSalaAlvo ?? resolverSalaPadrao(projeto, evento);
  const idsFake: string[] = [];
  const fakes: Alocacao[] = [];
  const existentes = new Set(cenario.resultado.alocacoes.map((a) => a.id));
  for (let k = 0; k < tamanho; k++) {
    const id = gerarId(`__pendente_${idEvento}_${k}`, existentes);
    existentes.add(id);
    idsFake.push(id);
    fakes.push({
      id,
      idEvento,
      dia,
      idTurno: turno.id,
      indiceTempo: turno.tempos[k]!.indice,
      ...(sala !== undefined ? { idSala: sala } : {}),
    });
  }
  try {
    const requisicao = projetarRequisicaoOtimizacao(projeto, idCenario);
    const resultadoVirtual = { ...cenario.resultado, alocacoes: [...cenario.resultado.alocacoes, ...fakes] };
    // A posição provisória serve só para descrever o bloco: ela não é horário atual nem entra no “antes” das regras.
    const contexto = {
      ...prepararContextoViabilidade(requisicao, resultadoVirtual),
      semAulaNova: prepararContextoViabilidade(requisicao, cenario.resultado),
    };
    return {
      ok: true,
      mapa: avaliarMapaViabilidadeBloco(contexto, idsFake, {
        ...(sala !== undefined ? { idSalaAlvo: sala } : {}),
      }),
    };
  } catch (erro) {
    return { ok: false, motivo: erro instanceof Error ? erro.message : "Falha ao avaliar destinos." };
  }
}

export function listarPendentesDoCenario(projeto: ProjetoGrade, idCenario: string): BlocoPendente[] {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return [];
  return listarBlocosPendentes(projeto.matrizCurricular, cenario.resultado.alocacoes);
}

function criarIdTrava(cenario: Cenario, aloc: Alocacao): string {
  const usados = new Set(cenario.travas.map((t) => t.id));
  return gerarId(`trava_${aloc.id}`, usados);
}

export function definirTravaAlocacao(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  travada: boolean,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const aloc = cenario.resultado.alocacoes.find((a) => a.id === idAlocacao);
  if (!aloc) return falha("Alocação inexistente.");
  const projetoNovo = clonarProjeto(projeto);
  const cen = obterCenario(projetoNovo, idCenario)!;
  const indiceExistente = cen.travas.findIndex((t) => travaCorrespondeAlocacao(t, aloc));
  if (travada && indiceExistente < 0) {
    cen.travas.push({
      id: criarIdTrava(cen, aloc),
      idEvento: aloc.idEvento,
      dia: aloc.dia,
      idTurno: aloc.idTurno,
      indiceTempo: aloc.indiceTempo,
      ...(aloc.idSala !== undefined ? { idSala: aloc.idSala } : {}),
    });
  } else if (!travada && indiceExistente >= 0) {
    cen.travas.splice(indiceExistente, 1);
  }
  const sincronizado = sincronizarResultado(projetoNovo, cen);
  if (!sincronizado) return falha("Não foi possível auditar a trava.");
  return {
    ok: true,
    projeto: projetoNovo,
    descricao: travada ? "Aula travada." : "Aula destravada.",
    avisos: sincronizado.relatorio.erros,
  };
}

export function alternarTravaAlocacao(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const aloc = cenario.resultado.alocacoes.find((a) => a.id === idAlocacao);
  if (!aloc) return falha("Alocação inexistente.");
  return definirTravaAlocacao(projeto, idCenario, idAlocacao, !alocacaoTravada(cenario, aloc));
}

export function aplicarTravaEmLote(
  projeto: ProjetoGrade,
  idCenario: string,
  escopo: EscopoTrava,
  travada: boolean,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  if (!cenario?.resultado) return falha("Cenário sem grade otimizada.");
  const eventosPorId = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  const alocacoesAlvo = cenario.resultado.alocacoes.filter((aloc) => {
    const evento = eventosPorId.get(aloc.idEvento);
    if (!evento) return false;
    switch (escopo.tipo) {
      case "turma":
        return evento.idTurmas.includes(escopo.idTurma);
      case "professor":
        return evento.idProfessores.includes(escopo.idProfessor);
      case "dia":
        return aloc.dia === escopo.dia;
      case "evento":
        return aloc.idEvento === escopo.idEvento;
      case "alocacoes":
        return escopo.idsAlocacoes.includes(aloc.id);
    }
  });
  if (alocacoesAlvo.length === 0) return falha("Nenhuma aula encontrada para este escopo.");
  const projetoNovo = clonarProjeto(projeto);
  const cen = obterCenario(projetoNovo, idCenario)!;
  const idsAlvo = new Set(alocacoesAlvo.map((a) => a.id));
  const alocacoesAtuais = new Map(cen.resultado!.alocacoes.map((a) => [a.id, a]));
  if (travada) {
    for (const aloc of alocacoesAlvo) {
      if (cen.travas.some((t) => travaCorrespondeAlocacao(t, aloc))) continue;
      cen.travas.push({
        id: criarIdTrava(cen, aloc),
        idEvento: aloc.idEvento,
        dia: aloc.dia,
        idTurno: aloc.idTurno,
        indiceTempo: aloc.indiceTempo,
        ...(aloc.idSala !== undefined ? { idSala: aloc.idSala } : {}),
      });
    }
  } else {
    cen.travas = cen.travas.filter((trava) => {
      const aloc = alocacoesAtuais.get(
        [...idsAlvo].find((id) => {
          const a = alocacoesAtuais.get(id);
          return a ? travaCorrespondeAlocacao(trava, a) : false;
        }) ?? "",
      );
      return !aloc;
    });
  }
  const sincronizado = sincronizarResultado(projetoNovo, cen);
  if (!sincronizado) return falha("Não foi possível auditar as travas.");
  return {
    ok: true,
    projeto: projetoNovo,
    descricao: travada
      ? `${contar(alocacoesAlvo.length, "aula travada", "aulas travadas")}.`
      : `${contar(alocacoesAlvo.length, "aula destravada", "aulas destravadas")}.`,
    avisos: sincronizado.relatorio.erros,
  };
}

export function obterMapaDeSlotsDoCenario(projeto: ProjetoGrade, idCenario: string): Map<string, Alocacao[]> {
  const cenario = obterCenario(projeto, idCenario);
  const mapa = new Map<string, Alocacao[]>();
  if (!cenario?.resultado) return mapa;
  for (const aloc of cenario.resultado.alocacoes) {
    const chave = chaveSlot(aloc);
    const lista = mapa.get(chave);
    if (lista) lista.push(aloc);
    else mapa.set(chave, [aloc]);
  }
  return mapa;
}

export { obterBlocosEvento };
