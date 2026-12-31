// Por que nenhuma grade é possível: o diagnóstico do motor (IIS) nas palavras da escola, e o que mexer.
import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { DiagnosticoInviabilidade } from "../contratos/resultado";
import { acharRegra, ajustesDoNivel, nivelDaRegra, nomearRegra, nomeEvento } from "./regras";
import { contar, descreverHorario } from "./utilidades";

type RegraConflitante = DiagnosticoInviabilidade["regrasConflitantes"][number];

export interface RegraEmConflito extends Pick<RegraConflitante, "origem" | "idRegra"> {
  titulo: string;
  nivel: ReturnType<typeof nivelDaRegra>;
}

/** Limite do cadastro que entra no conflito sem ser regra. Muda na página dele ou, se é trava, ali mesmo. */
export type LimiteEmConflito = { id: string; texto: string } & Ajuste;

type Ajuste = { pagina: "espacos" | "professores" | "matriz"; idProfessor?: string } | { travas: readonly string[] };

export interface Conflito {
  regras: RegraEmConflito[];
  limites: LimiteEmConflito[];
  /** O motor comprovou que mexer em uma só das regras já basta. */
  umaBasta: boolean;
}

type Achar = (projeto: ProjetoGrade, id: string) => { nome: string | undefined; ajuste: Ajuste };

const nomeDe = (itens: readonly { id: string; nome: string }[], id: string) => itens.find((item) => item.id === id)?.nome;

const sala: Achar = ({ entidades: { salas, gruposRecursos } }, id) => ({
  nome: nomeDe([...salas, ...gruposRecursos], id),
  ajuste: { pagina: "espacos" },
});
const professor: Achar = ({ entidades }, id) => ({
  nome: nomeDe(entidades.professores, id),
  ajuste: { pagina: "professores", idProfessor: id },
});
const evento: Achar = (projeto, id) => ({
  nome: projeto.matrizCurricular.some((item) => item.id === id) ? nomeEvento(projeto, id) : undefined,
  ajuste: { pagina: "matriz" },
});
const trava: Achar = (projeto, id) => {
  const presa = projeto.cenarios.flatMap(({ travas }) => travas).find((item) => item.id === id);
  return {
    nome: presa && `${nomeEvento(projeto, presa.idEvento)}, ${descreverHorario(projeto.calendario.turnos, presa)}`,
    ajuste: { travas: [id] },
  };
};

/** O motor cita cada limite por um nome interno: o prefixo diz qual é, e o resto, de quem. */
const LIMITES: readonly (readonly [prefixo: string, achar: Achar, limite: string])[] = [
  ["capacidade_sala_", sala, "uma aula por vez"],
  ["capacidade_grupo_", sala, "salas do grupo"],
  ["carga_semanal_", professor, "carga semanal"],
  ["limite_diario_", professor, "aulas por dia"],
  ["limite_dias_", professor, "dias de trabalho"],
  ["limite_consecutivas_", professor, "aulas seguidas"],
  ["deslocamento_", professor, "deslocamento entre unidades"],
  ["geminacao_proibida_", evento, "aulas seguidas proibidas"],
  ["maximo_aulas_dia_evento_", evento, "aulas por dia"],
  ["trava_", trava, "aula travada"],
];

function lerLimites(projeto: ProjetoGrade, resumo: string): LimiteEmConflito[] {
  const citados = /Restrições estruturais envolvidas: (.+?)\.(?= |$)/.exec(resumo)?.[1]?.split(", ") ?? [];
  return citados.flatMap((citado) => {
    const [prefixo, achar, limite] = LIMITES.find(([inicio]) => citado.startsWith(inicio)) ?? [];
    if (!achar) return [];
    const { nome, ajuste } = achar(projeto, citado.slice(prefixo!.length));
    return nome ? [{ id: citado, texto: `${nome}: ${limite}`, ...ajuste }] : [];
  });
}

/** O que rever quando o motor não consegue apontar a causa. */
function limitesComuns({ travas }: Cenario): LimiteEmConflito[] {
  return [
    { id: "salas", texto: "Capacidade das salas", pagina: "espacos" },
    { id: "professores", texto: "Disponibilidade dos professores", pagina: "professores" },
    ...(travas.length > 0
      ? [{ id: "travas", texto: contar(travas.length, "aula travada", "aulas travadas"), travas: travas.map(({ id }) => id) }]
      : []),
  ];
}

/** Sem regra no conflito, o motor preenche a lista com uma qualquer, "como referência": ela não é a causa. */
const APENAS_REFERENCIA = /registrada como referência|^Restrições estruturais de recursos/;

export function lerConflito(projeto: ProjetoGrade, cenario: Cenario): Conflito | null {
  const diagnostico = cenario.resultado?.diagnosticoInviabilidade;
  if (!diagnostico) return null;
  const regras = diagnostico.regrasConflitantes.flatMap(({ origem, idRegra, descricao }) => {
    const regra = acharRegra(projeto, { origem, idRegra });
    if (!regra || APENAS_REFERENCIA.test(descricao)) return [];
    return [{ origem, idRegra, titulo: nomearRegra(projeto, { origem, idRegra })!, nivel: nivelDaRegra(regra) }];
  });
  const limites = lerLimites(projeto, diagnostico.resumo);
  return {
    regras,
    limites: regras.length + limites.length > 0 ? limites : limitesComuns(cenario),
    umaBasta: diagnostico.minimalidadeVerificada,
  };
}

/** O diagnóstico sai com a correção: ele valia para o projeto de antes. */
function reabrir(projeto: ProjetoGrade, idCenario: string): Cenario {
  const cenario = projeto.cenarios.find(({ id }) => id === idCenario)!;
  delete cenario.resultado;
  return cenario;
}

/** Deixa a regra ceder quando for preciso, em vez de impedir a grade. */
export function relaxarRegra(
  projeto: ProjetoGrade,
  idCenario: string,
  regra: Pick<RegraConflitante, "origem" | "idRegra">,
): void {
  Object.assign(acharRegra(projeto, regra)!, ajustesDoNivel("media"));
  reabrir(projeto, idCenario);
}

export function soltarTravas(projeto: ProjetoGrade, idCenario: string, travas: readonly string[]): void {
  const cenario = reabrir(projeto, idCenario);
  cenario.travas = cenario.travas.filter(({ id }) => !travas.includes(id));
}
