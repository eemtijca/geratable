// Conta a auditoria com os nomes e horários da escola. Os textos de `auditor.ts` são os mesmos do Python e
// do C#: citam identificadores, campos do contrato e posições internas.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { DiferencaPerturbacao, ItemAuditoria } from "../contratos/resultado";
import { auditGradeSeguro, compararComBase } from "./gradeAuditoria";
import { nomearRegra, nomeEvento } from "./regras";
import { contar, descreverBlocos, descreverHorario, nomeDiaSemanaCompleto } from "./utilidades";

export interface ItemAuditoriaLegivel {
  id: string;
  titulo: string;
  obrigatorio: boolean;
  violacoes: number;
  penalidade: number;
}

/** Uma causa e os lugares da grade em que ela acontece: cinco aulas no mesmo impedimento são um problema só. */
interface ProblemaAuditoria {
  causa: string;
  onde: string[];
}

interface AuditoriaLegivel {
  valida: boolean;
  penalidadeObrigatoria: number;
  custoTotal: number;
  /** O que torna a grade inválida, sem repetir o que já aparece em `violados`. */
  problemas: ProblemaAuditoria[];
  violados: ItemAuditoriaLegivel[];
  atendidos: string[];
}

type Leitor = readonly [padrao: string, ler: (projeto: ProjetoGrade, ...partes: string[]) => string];

const ID = "([\\w.:-]+)";

/** O nome no cadastro ou, quando a grade cita o que não existe mais, uma frase no lugar do identificador. */
function nomeEm(lista: (projeto: ProjetoGrade) => readonly { id: string; nome: string }[], ausente: string): Leitor {
  return [ID, (projeto, id) => lista(projeto).find((item) => item.id === id)?.nome ?? ausente];
}

const LISTA = "([^\\]]*)";

const LEITORES = {
  id: [ID, (_projeto, id) => id!],
  n: ["(\\d+)", (_projeto, numero) => numero!],
  lista: [LISTA, (_projeto, lista) => lista!],
  blocos: [LISTA, (_projeto, lista) => descreverBlocos(lista!.split(",").map(Number)) || "aulas avulsas"],
  dia: ["(\\d)", (_projeto, dia) => nomeDiaSemanaCompleto(Number(dia))],
  diaTurno: ["\\((\\d), '[^']+'\\)", (_projeto, dia) => nomeDiaSemanaCompleto(Number(dia))],
  horario: [
    "\\((\\d), '([^']+)', (\\d+)\\)",
    (projeto, dia, idTurno, indice) =>
      descreverHorario(projeto.calendario.turnos, {
        dia: Number(dia),
        idTurno: idTurno!,
        indiceTempo: Number(indice),
      }),
  ],
  evento: [
    ID,
    (projeto, id) =>
      projeto.matrizCurricular.some((evento) => evento.id === id) ? nomeEvento(projeto, id!) : "aula fora da matriz",
  ],
  professor: nomeEm((projeto) => projeto.entidades.professores, "professor não cadastrado"),
  turma: nomeEm((projeto) => projeto.entidades.turmas, "turma não cadastrada"),
  sala: nomeEm((projeto) => projeto.entidades.salas, "sala não cadastrada"),
  grupo: nomeEm((projeto) => projeto.entidades.gruposRecursos, "grupo não cadastrado"),
  unidade: nomeEm((projeto) => projeto.entidades.unidades, "unidade não cadastrada"),
} satisfies Record<string, Leitor>;

/** O que o auditor escreve, a causa e o lugar que a tela mostra. O número no fim distingue trechos do mesmo tipo. */
const FRASES: readonly (readonly [auditor: string, causa: string, onde?: string])[] = [
  ["alocação de {evento} fora do turno das turmas: {horario}", "{evento}: fora do turno da turma", "{horario}"],
  ["professor {professor} indisponível no slot {horario} (evento {evento})", "{professor}: horário indisponível", "{horario}, {evento}"],
  ["evento {evento}: {n} alocações para aulasSemanais={n2}", "{evento}: {n} aulas na grade, {n2} na matriz"],
  ["evento {evento}: alocações não formam os blocos rígidos [{blocos}]", "{evento}: fora do padrão de {blocos}"],
  ["evento {evento}: geminação proibida formou {n} par(es) adjacente(s)", "{evento}: aulas seguidas, que a matriz proíbe"],
  ["evento {evento}: {n} aulas no dia {dia} excedem maximoAulasPorDia={n2}", "{evento}: {n} aulas no mesmo dia, acima do máximo de {n2}", "{dia}"],
  ["evento {evento}: alocação sem idSala para requisito sala_base", "{evento}: aula sem sala"],
  ["evento {evento}: sala {sala} não é a sala base [{lista}]", "{evento}: {sala} não é a sala base da turma"],
  ["evento {evento}: sala None difere da sala específica {sala}", "{evento}: aula sem sala"],
  ["evento {evento}: sala {sala} difere da sala específica {sala2}", "{evento}: em {sala}, mas a matriz pede {sala2}"],
  ["evento {evento}: alocação sem sala concreta para grupo {grupo}", "{evento}: aula sem sala de {grupo}"],
  ["evento {evento}: sala {sala} não pertence ao grupo {grupo}", "{evento}: {sala} não faz parte de {grupo}"],
  ["evento {evento}: sala {sala} não comporta {n} alunos", "{evento}: {sala} não comporta {n} alunos"],
  ["conflito de sala {sala}: {evento} em {horario} e {evento2} em {horario2}", "{sala}: duas aulas ao mesmo tempo", "{horario}, {evento} e {evento2}"],
  ["grupo {grupo}: {n} aulas simultâneas excedem {n2} salas", "{grupo}: {n} aulas ao mesmo tempo, mais do que as salas do grupo"],
  ["turma {turma}: duas aulas no mesmo slot {horario}", "{turma}: duas aulas ao mesmo tempo", "{horario}"],
  ["turma {turma}: choque de horários em {horario} e {horario2}", "{turma}: duas aulas ao mesmo tempo", "{horario}"],
  ["hierarquia: turma pai {turma} e subgrupo {turma2} simultâneos em {horario}", "{turma} e o subgrupo {turma2}: aulas ao mesmo tempo", "{horario}"],
  ["professor {professor}: carga {n} acima de cargaSemanalMaxima", "{professor}: carga semanal de {n}, acima da máxima"],
  ["professor {professor}: carga {n} abaixo de cargaSemanalMinima", "{professor}: carga semanal de {n}, abaixo da mínima"],
  ["professor {professor}: {n} aulas no dia {dia} excedem maximoAulasDiarias", "{professor}: {n} aulas no mesmo dia, acima do máximo", "{dia}"],
  ["professor {professor}: {n} dias de trabalho excedem maximoDiasTrabalho", "{professor}: {n} dias de trabalho, acima do máximo"],
  ["professor {professor}: duas aulas no mesmo slot {horario}", "{professor}: duas aulas ao mesmo tempo", "{horario}"],
  ["professor {professor}: choque em minutos absolutos entre {horario} e {horario2}", "{professor}: duas aulas ao mesmo tempo", "{horario}"],
  ["professor {professor}: deslocamento insuficiente entre {unidade} e {unidade2} ({n} < {n2} min)", "{professor}: {n} min entre {unidade} e {unidade2}, abaixo dos {n2} min de deslocamento"],
  ["professor {professor}: {n} aulas consecutivas excedem {n2} em {diaTurno}", "{professor}: {n} aulas seguidas, acima do máximo de {n2}", "{diaTurno}"],
  ["trava {id}: evento {evento} não está alocado em {horario}", "{evento}: trava em um horário sem a aula", "{horario}"],
  ["trava {id}: sala None difere de {sala}", "{sala}: trava em uma aula sem sala"],
  ["trava {id}: sala {sala} difere de {sala2}", "{sala2}: trava em uma aula que está em {sala}"],
  // Citação quebrada: só acontece em arquivo alterado por fora do aplicativo.
  ["alocação duplicada id={id}", "Aula registrada mais de uma vez"],
  ["alocação com evento inexistente {id}", "Aula fora da matriz"],
  ["alocação duplicada para evento {evento} no slot {horario}", "{evento}: registrada mais de uma vez no mesmo horário", "{horario}"],
  ["alocação de {evento} em dia não letivo {dia}", "{evento}: aula em dia não letivo", "{dia}"],
  ["alocação de {evento} com turno/índice inválido {horario}", "{evento}: aula em um tempo que não existe", "{horario}"],
  ["alocação de {evento} referencia sala inexistente {id}", "{evento}: aula em sala não cadastrada"],
  ["evento {evento}: grupo de recursos inexistente {id}", "{evento}: grupo de espaços não cadastrado"],
  ["O cenário ainda não possui resultado de otimização.", "Ainda não há grade para conferir"],
  ["janelasProfessores: {professor} tem {n} janelas em {diaTurno} acima do teto {n2}", "{professor}: {n} janelas no mesmo dia, acima do teto de {n2}", "{diaTurno}"],
];

/** Violações de regra obrigatória: a regra já aparece entre os itens violados, com a contagem. */
const REPETE_ITEM = /^(?:janelasProfessores: diretriz obrigatória|diretriz global |regra personalizada obrigatória )/;

/**
 * Os números gravados com a grade envelhecem quando uma regra muda. A tela mostra os recalculados, e a
 * diferença entre os dois não é problema da grade.
 */
const NUMEROS_GRAVADOS = /^(?:metricas\.|auditoria emitida |auditoria\.item\[|item de auditoria ausente |itens de auditoria extras )/;

/** A grade é anterior à escolha da base: não há o que comparar, nem o que apontar. */
const SEM_COMPARACAO = "perturbação ativa sem diferencaPerturbacao";

/** A grade base mudou depois da comparação, e cada alteração que ficou para trás rende um erro. */
const COMPARACAO_ANTIGA = /^(?:alteração |diferencaPerturbacao\.)/;

/** Para o auditor, estes só fecham quando as duas grades têm as mesmas aulas. */
const TOTAIS_DA_COMPARACAO = /^diferencaPerturbacao\.(?:totais|percentual)/;

/** Resultado sem grade possível que mesmo assim traz aulas ou números. */
const INVIAVEL_COM_DADOS = /^resultado inviavel /;

/** Aulas da bancada: contadas juntas, porque a bancada já lista uma por uma. */
const FALTA_NA_GRADE = /^evento \S+: (\d+) alocações para aulasSemanais=(\d+)$/;

function escapar(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TRADUCOES = FRASES.map(([auditor, causa, onde]) => {
  const trechos: { nome: string; grupos: number; ler: Leitor[1] }[] = [];
  const padrao = auditor
    .split(/(\{\w+\})/)
    .map((parte) => {
      const nome = /^\{(\w+)\}$/.exec(parte)?.[1];
      if (!nome) return escapar(parte);
      const [captura, ler] = LEITORES[nome.replace(/\d$/, "") as keyof typeof LEITORES];
      trechos.push({ nome, ler, grupos: new RegExp(`${captura}|`).exec("")!.length - 1 });
      return captura;
    })
    .join("");
  return { padrao: new RegExp(`^${padrao}$`), trechos, causa, onde };
});

export const PROBLEMA_DESCONHECIDO = "A grade tem um problema que não foi possível descrever";

function iniciarComMaiuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** O texto do auditor nunca chega à tela: a frase que o quadro não conhece rende um aviso genérico. */
function lerErro(projeto: ProjetoGrade, erro: string): { causa: string; onde?: string } {
  if (COMPARACAO_ANTIGA.test(erro)) return { causa: "A comparação com a grade base está desatualizada" };
  if (INVIAVEL_COM_DADOS.test(erro)) return { causa: "O resultado diz que não há grade possível, mas traz dados de uma" };
  for (const { padrao, trechos, causa, onde } of TRADUCOES) {
    const achado = padrao.exec(erro);
    if (!achado) continue;
    const valores = new Map<string, string>();
    let posicao = 1;
    for (const { nome, grupos, ler } of trechos) {
      valores.set(nome, ler(projeto, ...achado.slice(posicao, posicao + grupos)));
      posicao += grupos;
    }
    const preencher = (frase: string) =>
      frase.replace(/\{(\w+)\}/g, (_trecho, nome: string) => valores.get(nome) ?? "");
    return { causa: iniciarComMaiuscula(preencher(causa)), ...(onde ? { onde: preencher(onde) } : {}) };
  }
  return { causa: PROBLEMA_DESCONHECIDO };
}

/** Quase toda regra violada é preferencial, então só a obrigatória se identifica. */
export function nomearViolado({ titulo, obrigatorio }: ItemAuditoriaLegivel): string {
  return obrigatorio ? `${titulo} (obrigatória)` : titulo;
}

/** O problema em uma linha, para o papel. */
export function escreverProblema({ causa, onde }: ProblemaAuditoria): string {
  return onde.length > 0 ? `${causa} (${onde.join("; ")})` : causa;
}

const PERTURBACAO_MINIMA = "perturbacao_minima";

/** Itens que o auditor acrescenta por conta própria, fora das regras do projeto. */
const ITENS_DO_AUDITOR: Readonly<Record<string, string>> = {
  geminacao_preferencial: "Formar as aulas geminadas pedidas na matriz",
  [PERTURBACAO_MINIMA]: "Mudar pouco em relação à grade base",
};

function tituloItemAuditoria(
  projeto: ProjetoGrade,
  item: Pick<ItemAuditoria, "origem" | "idRegra" | "descricao">,
): string {
  return nomearRegra(projeto, item) ?? ITENS_DO_AUDITOR[item.idRegra] ?? item.descricao;
}

/** Com aula na bancada, de um lado ou do outro, a comparação não cobre a grade toda, e isso não a torna antiga. */
function totaisEmDia(projeto: ProjetoGrade, idCenario: string): boolean {
  const cenario = projeto.cenarios.find(({ id }) => id === idCenario)!;
  const totais = (comparacao?: DiferencaPerturbacao) =>
    [comparacao?.totaisPreservados, comparacao?.totaisAlterados].join();
  return totais(cenario.resultado?.diferencaPerturbacao) === totais(compararComBase(projeto, cenario));
}

export function lerAuditoria(projeto: ProjetoGrade, idCenario: string): AuditoriaLegivel {
  const auditoria = auditGradeSeguro(projeto, idCenario);
  const semComparacao = auditoria.erros.includes(SEM_COMPARACAO);
  const erros = auditoria.erros.filter(
    (erro) =>
      erro !== SEM_COMPARACAO &&
      !NUMEROS_GRAVADOS.test(erro) &&
      !(TOTAIS_DA_COMPARACAO.test(erro) && totaisEmDia(projeto, idCenario)),
  );
  let foraDaGrade = 0;
  const problemas = new Map<string, Set<string>>();
  for (const erro of erros) {
    const [, naGrade, previstas] = (FALTA_NA_GRADE.exec(erro) ?? []).map(Number);
    if (naGrade !== undefined && previstas !== undefined && naGrade < previstas) foraDaGrade += previstas - naGrade;
    else if (!REPETE_ITEM.test(erro)) {
      const { causa, onde } = lerErro(projeto, erro);
      const lugares = problemas.get(causa) ?? new Set();
      if (onde) lugares.add(onde);
      problemas.set(causa, lugares);
    }
  }
  const itens = auditoria.itens
    .filter(({ idRegra }) => !(semComparacao && idRegra === PERTURBACAO_MINIMA))
    .map((item) => ({
      id: item.id,
      titulo: tituloItemAuditoria(projeto, item),
      obrigatorio: item.rigor === "obrigatoria",
      violacoes: item.violacoes,
      penalidade: item.penalidade,
    }));
  return {
    valida: erros.length === 0,
    penalidadeObrigatoria: auditoria.penalidadeObrigatoria,
    custoTotal: auditoria.custoTotal,
    problemas: [
      ...(foraDaGrade > 0 ? [{ causa: `${contar(foraDaGrade, "aula", "aulas")} fora da grade`, onde: [] }] : []),
      ...[...problemas].map(([causa, lugares]) => ({ causa, onde: [...lugares] })),
    ],
    violados: itens.filter((item) => item.violacoes > 0),
    atendidos: itens.filter((item) => item.violacoes === 0).map((item) => item.titulo),
  };
}
