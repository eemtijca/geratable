// Preferências de exportação guardadas no dispositivo: formato, padrões e leitura do que uma versão antiga salvou.
import { tipoSalaSchema } from "../../contratos/enums";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { z } from "../../contratos/zod";

/** Cada opção traz o seu padrão, usado quando falta valor salvo ou ele não serve mais. */
const grupo = <T extends z.ZodRawShape>(opcoes: T) => z.preprocess((salvo) => salvo ?? {}, z.object(opcoes));
const simOuNao = (padrao: boolean) => z.boolean().catch(padrao);
/** `null` é tudo; lista vazia é nada. */
const selecao = <T extends z.ZodType<string>>(item: T) => z.array(item).nullable().catch(null);

const configuracaoSchema = z.object({
  cabecalho: grupo({ subtituloVigencia: z.string().max(120).catch("") }),
  estilo: z.enum(["colorido", "monocromatico"]).catch("colorido"),
  detalhes: grupo({
    disciplina: z.enum(["sigla", "nome"]).catch("sigla"),
    incluirSala: simOuNao(true),
    ocultarProfessores: simOuNao(false),
    incluirRodape: simOuNao(true),
  }),
  pdf: grupo({
    layout: z.enum(["mural_turmas", "professores", "salas", "quadro_mestre", "auditoria"]).catch("mural_turmas"),
    professoresPorPagina: z.literal([1, 2]).catch(1),
    incluirLinhaAssinatura: simOuNao(false),
    formatoQuadroMestre: z.enum(["a3", "a4"]).catch("a3"),
  }),
  excel: grupo({ abasIndividuais: simOuNao(false) }),
  filtros: grupo({
    turmas: selecao(z.string()),
    professores: selecao(z.string()),
    salas: selecao(z.string()),
    turnos: selecao(z.string()),
    tiposSala: selecao(tipoSalaSchema),
  }),
});

export type ConfiguracaoExportacao = z.infer<typeof configuracaoSchema>;
export type FiltrosExportacao = ConfiguracaoExportacao["filtros"];
export type LayoutPdf = ConfiguracaoExportacao["pdf"]["layout"];

export const CONFIGURACAO_PADRAO: ConfiguracaoExportacao = configuracaoSchema.parse({});

/** Um filtro cujos itens deixaram de existir não filtra mais nada; o que a pessoa esvaziou continua vazio. */
function selecaoValida<T extends string>(salva: T[] | null, atuais: readonly T[]): T[] | null {
  if (salva === null || atuais.length === 0) return null;
  const validos = salva.filter((item) => atuais.includes(item));
  return validos.length === 0 && salva.length > 0 ? null : validos;
}

/** As preferências salvas, com os filtros conferidos com o que o projeto tem hoje. */
export function resolverConfiguracao({ calendario, entidades }: ProjetoGrade, salva?: unknown): ConfiguracaoExportacao {
  const config = configuracaoSchema.safeParse(salva).data ?? CONFIGURACAO_PADRAO;
  const ids = (itens: readonly { id: string }[]) => itens.map(({ id }) => id);
  const { turmas, professores, salas, turnos, tiposSala } = config.filtros;
  return {
    ...config,
    filtros: {
      turmas: selecaoValida(turmas, ids(entidades.turmas)),
      professores: selecaoValida(professores, ids(entidades.professores)),
      salas: selecaoValida(salas, ids(entidades.salas)),
      turnos: selecaoValida(turnos, ids(calendario.turnos)),
      tiposSala: selecaoValida(tiposSala, entidades.salas.map(({ tipo }) => tipo)),
    },
  };
}

export function filtroInclui<T extends string>(selecionados: T[] | null, item: T): boolean {
  return selecionados === null || selecionados.includes(item);
}
