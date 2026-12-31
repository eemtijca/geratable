// Mudanças na grade: mover, trocar, forçar, tirar, encaixar e travar aulas. Cada uma devolve um projeto novo.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Alocacao } from "../contratos/resultado";
import { sincronizarResultado } from "./gradeAuditoria";
import {
  alocacaoTravada,
  chaveSlot,
  compararAlocacoes,
  levarBloco,
  obterBlocoDaAlocacao,
  travaCorrespondeAlocacao,
  type BlocoPendente,
} from "./gradeBlocos";
import type { SlotGrade } from "./tipos";
import { contar, descreverHorario, gerarId, indexarPorId } from "./utilidades";
import {
  avaliarDestinos,
  cabeNoTurno,
  listarChoques,
  prepararContextoViabilidade,
  salasDoEvento,
  salasPossiveis,
  type ResultadoSlotViabilidade,
} from "./viabilidade";

export type ResultadoOperacaoGrade =
  | { ok: true; projeto: ProjetoGrade; descricao: string }
  | { ok: false; motivo: string };

/** O que se encaixa de uma vez: as aulas de um evento que faltam na grade. */
type Pendente = Pick<BlocoPendente, "idEvento" | "tamanho">;

const falha = (motivo: string): ResultadoOperacaoGrade => ({ ok: false, motivo });

function obterCenario(projeto: ProjetoGrade, idCenario: string): Cenario {
  return projeto.cenarios.find(({ id }) => id === idCenario)!;
}

function obterBloco(projeto: ProjetoGrade, { resultado }: Cenario, idAlocacao: string) {
  return obterBlocoDaAlocacao(projeto, resultado?.alocacoes ?? [], idAlocacao);
}

/** Aulas novas do evento, na sala de costume. O dia e o tempo são os do horário em que forem encaixadas. */
function criarBloco(projeto: ProjetoGrade, { resultado }: Cenario, { idEvento, tamanho }: Pendente): Alocacao[] {
  const evento = projeto.matrizCurricular.find(({ id }) => id === idEvento)!;
  const [idSala] = salasDoEvento(projeto.entidades, evento);
  const usados = new Set(resultado?.alocacoes.map(({ id }) => id));
  return Array.from({ length: tamanho }, (_, indiceTempo) => {
    const id = gerarId(`aloc_${idEvento}`, usados);
    usados.add(id);
    return { id, idEvento, dia: 1, idTurno: "", indiceTempo, ...(idSala ? { idSala } : {}) };
  });
}

/** As aulas no lugar novo; as que ainda não estavam na grade entram. */
function comAulas(alocacoes: readonly Alocacao[], mudadas: readonly Alocacao[]): Alocacao[] {
  return [...alocacoes.filter(({ id }) => !mudadas.some((aula) => aula.id === id)), ...mudadas];
}

/** Aplica a mudança numa cópia do projeto: a trava que perdeu a aula sai, e a auditoria é refeita. */
function aplicarMudanca(
  projeto: ProjetoGrade,
  idCenario: string,
  descricao: string,
  mudar: (alocacoes: Alocacao[], cenario: Cenario) => Alocacao[],
): ResultadoOperacaoGrade {
  const novo = structuredClone(projeto);
  const cenario = obterCenario(novo, idCenario);
  const { resultado } = cenario;
  if (!resultado || resultado.status === "inviavel") return falha("Este cenário não tem uma grade para editar.");
  resultado.alocacoes = mudar(resultado.alocacoes, cenario).sort(
    (a, b) => a.idEvento.localeCompare(b.idEvento) || compararAlocacoes(a, b),
  );
  cenario.travas = cenario.travas.filter((trava) =>
    resultado.alocacoes.some((aula) => travaCorrespondeAlocacao(trava, aula)),
  );
  sincronizarResultado(novo, idCenario);
  return { ok: true, projeto: novo, descricao };
}

/** Os horários para onde a aula, com o bloco dela, pode ir. `idSala` é a sala em exibição, de que a aula não sai. */
export function listarDestinos(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  idSala?: string,
): ResultadoSlotViabilidade[] {
  const cenario = obterCenario(projeto, idCenario);
  const bloco = obterBloco(projeto, cenario, idAlocacao);
  return bloco ? avaliarDestinos(prepararContextoViabilidade(projeto, cenario), bloco, idSala) : [];
}

/** Os horários em que o bloco da bancada cabe. */
export function listarDestinosDoPendente(
  projeto: ProjetoGrade,
  idCenario: string,
  pendente: Pendente,
  idSala?: string,
): ResultadoSlotViabilidade[] {
  const cenario = obterCenario(projeto, idCenario);
  const bloco = criarBloco(projeto, cenario, pendente);
  return avaliarDestinos(prepararContextoViabilidade(projeto, cenario), bloco, idSala);
}

/** Leva o bloco ao destino, se ele for possível na grade de agora. */
function levarAoDestino(
  projeto: ProjetoGrade,
  cenario: Cenario,
  bloco: readonly Alocacao[],
  destino: SlotGrade,
  feito: string,
): ResultadoOperacaoGrade {
  const contexto = prepararContextoViabilidade(projeto, cenario);
  const alvo = avaliarDestinos(contexto, bloco, destino.idSala).find(({ chave }) => chave === chaveSlot(destino));
  if (!alvo?.aulas[0] || alvo.estado === "bloqueado") return falha(alvo?.motivo ?? "A aula não cabe neste horário");
  const mudouDeSala = bloco.some(({ idSala }, i) => idSala !== alvo.aulas[i]!.idSala);
  const salaNova = mudouDeSala && contexto.salas.get(alvo.aulas[0].idSala ?? "")?.nome;
  const onde = [descreverHorario(projeto.calendario.turnos, destino), salaNova].filter(Boolean).join(", ");
  return aplicarMudanca(
    projeto,
    cenario.id,
    alvo.estado === "troca" ? "Aulas trocadas de horário." : `${feito}: ${onde}.`,
    (alocacoes) => comAulas(alocacoes, alvo.aulas),
  );
}

/** Move a aula, com o bloco dela, ou troca de lugar com a que ocupa o destino. */
export function moverBloco(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  destino: SlotGrade,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  return levarAoDestino(projeto, cenario, obterBloco(projeto, cenario, idAlocacao) ?? [], destino, "Aula movida");
}

export function recolocarBlocoDaBancada(
  projeto: ProjetoGrade,
  idCenario: string,
  pendente: Pendente,
  destino: SlotGrade,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  const feito = contar(pendente.tamanho, "aula encaixada", "aulas encaixadas");
  return levarAoDestino(projeto, cenario, criarBloco(projeto, cenario, pendente), destino, feito);
}

const temTrava = ({ travas }: Cenario, aulas: Iterable<Alocacao>) =>
  [...aulas].some((aula) => alocacaoTravada(travas, aula));

/** O bloco da aula, ou por que não se pode mexer nele. */
function obterBlocoSolto(projeto: ProjetoGrade, cenario: Cenario, idAlocacao: string) {
  const bloco = obterBloco(projeto, cenario, idAlocacao);
  if (!bloco) return "A aula não está mais na grade.";
  return temTrava(cenario, bloco) ? "A aula está travada. Destrave antes." : bloco;
}

/**
 * Põe a aula no horário mesmo contra as regras. As que não podem acontecer junto com ela vão para a bancada, cada
 * uma com o bloco dela.
 */
export function forcarAlocacaoBloco(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
  destino: SlotGrade,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  const bloco = obterBlocoSolto(projeto, cenario, idAlocacao);
  if (typeof bloco === "string") return falha(bloco);
  const contexto = prepararContextoViabilidade(projeto, cenario);
  const [idSala] = salasPossiveis(contexto, bloco, destino.idSala);
  const aulas = levarBloco(bloco, { ...destino, idSala });
  if (!cabeNoTurno(contexto, aulas)) return falha("O bloco passa do fim do turno.");
  const emConflito = indexarPorId(
    aulas
      .flatMap((aula) => listarChoques(contexto, aula).flatMap((choque) => choque.aulas))
      .filter(({ id }) => !bloco.some((aula) => aula.id === id))
      .flatMap(({ id }) => obterBloco(projeto, cenario, id) ?? []),
  );
  if (temTrava(cenario, emConflito.values())) return falha("Uma aula em conflito está travada. Destrave antes.");
  const deslocadas = contar(emConflito.size, "aula em conflito foi", "aulas em conflito foram");
  return aplicarMudanca(
    projeto,
    idCenario,
    `Aula movida à força.${emConflito.size > 0 ? ` ${deslocadas} para a bancada.` : ""}`,
    (alocacoes) => comAulas(alocacoes, aulas).filter(({ id }) => !emConflito.has(id)),
  );
}

export function retirarBlocoParaBancada(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
): ResultadoOperacaoGrade {
  const cenario = obterCenario(projeto, idCenario);
  const bloco = obterBlocoSolto(projeto, cenario, idAlocacao);
  if (typeof bloco === "string") return falha(bloco);
  const [{ idEvento }] = bloco;
  const naGrade = cenario.resultado!.alocacoes.filter((aula) => aula.idEvento === idEvento).length;
  // A aula que passa das que a matriz pede não falta: sai da grade e não tem o que fazer na bancada.
  const sobra = naGrade > projeto.matrizCurricular.find(({ id }) => id === idEvento)!.aulasSemanais;
  return aplicarMudanca(
    projeto,
    idCenario,
    sobra
      ? `${contar(bloco.length, "aula saiu", "aulas saíram")} da grade.`
      : `${contar(bloco.length, "aula foi", "aulas foram")} para a bancada.`,
    (alocacoes) => alocacoes.filter(({ id }) => !bloco.some((aula) => aula.id === id)),
  );
}

/** Prende as aulas no horário e na sala em que estão, para o otimizador não mexer nelas, ou solta. */
export function travarAulas(
  projeto: ProjetoGrade,
  idCenario: string,
  idsAlocacoes: readonly string[],
  travar: boolean,
): ResultadoOperacaoGrade {
  const feito = travar ? "travada" : "destravada";
  const quantas = idsAlocacoes.length;
  return aplicarMudanca(
    projeto,
    idCenario,
    quantas === 1 ? `Aula ${feito}.` : `${contar(quantas, `aula ${feito}`, `aulas ${feito}s`)}.`,
    (alocacoes, cenario) => {
      const alvos = alocacoes.filter(({ id }) => idsAlocacoes.includes(id));
      if (travar) {
        const usados = new Set(cenario.travas.map(({ id }) => id));
        for (const aula of alvos.filter((alvo) => !alocacaoTravada(cenario.travas, alvo))) {
          const id = gerarId(`trava_${aula.id}`, usados);
          usados.add(id);
          cenario.travas.push({ ...aula, id });
        }
      } else {
        cenario.travas = cenario.travas.filter((trava) => !alvos.some((aula) => travaCorrespondeAlocacao(trava, aula)));
      }
      return alocacoes;
    },
  );
}
