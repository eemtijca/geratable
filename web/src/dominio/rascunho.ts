// Formato privado do navegador. As listas podem estar vazias e os vínculos, por terminar.
import { calendarioSchema } from "../contratos/calendario";
import { entidadesSchema } from "../contratos/entidades";
import { projetoGradeBaseSchema, projetoSchema, type ProjetoGrade } from "../contratos/projetoGrade";
import { z } from "../contratos/zod";
import { criarProjetoEmBranco } from "./modelos";

const dadosLocais = projetoGradeBaseSchema.extend({
  projeto: projetoSchema.extend({ nomeEscola: z.string().max(160), anoLetivo: z.number().int() }),
  calendario: calendarioSchema.extend({
    diasLetivos: z.array(calendarioSchema.shape.diasLetivos.element).max(7),
    turnos: z.array(calendarioSchema.shape.turnos.element).max(6),
  }),
  entidades: entidadesSchema.extend({
    unidades: z
      .array(entidadesSchema.shape.unidades.element.extend({ nome: z.string().max(120) }))
      .min(1)
      .max(20),
    disciplinas: z.array(entidadesSchema.shape.disciplinas.element).max(200),
    salas: z.array(entidadesSchema.shape.salas.element).max(200),
    turmas: z.array(entidadesSchema.shape.turmas.element).max(60),
  }),
  matrizCurricular: z.array(projetoGradeBaseSchema.shape.matrizCurricular.element).max(1500),
});

const formato = z
  .strictObject({
    versao: z.literal(1),
    id: z.string().min(1),
    revisao: z.number().int().nonnegative(),
    dados: dadosLocais,
  })
  .refine((r) => r.id === r.dados.projeto.id);

export type RascunhoLocal = z.infer<typeof formato>;

export function criarRascunho(id: string, agora = new Date()): RascunhoLocal {
  const dados: ProjetoGrade = criarProjetoEmBranco("", 0, agora);
  dados.projeto.id = id;
  dados.entidades.unidades[0]!.nome = "";
  dados.calendario = { diasLetivos: [], turnos: [] };
  dados.cenarios[0]!.nome = "Versão 1";
  return { versao: 1, id, revisao: 0, dados };
}

/** Um formato mais novo nunca é regravado por uma aba com a aplicação antiga. */
export function migrarRascunho(registro: unknown): RascunhoLocal {
  if (registro && typeof registro === "object" && "versao" in registro && registro.versao === 0) {
    return formato.parse({ ...registro, versao: 1, revisao: 0 });
  }
  const lido = formato.safeParse(registro);
  if (!lido.success)
    throw new Error("Não foi possível ler esta preparação. O original foi mantido neste aparelho.");
  return lido.data;
}
