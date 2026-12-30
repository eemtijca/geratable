// Tokens canônicos da identidade visual ancorada no verde institucional #008241.
import { atendeContraste } from "./contraste";

export const TOKENS_IDENTIDADE = {
  marca: {
    principal: "#008241",
    hover: "#006A35",
    texto: "#005F30",
    foco: "#004F2A",
    tinta: "#EEF7F1",
  },
  superficies: {
    papel: "#F7F8F6",
    painel: "#FFFFFF",
    secundaria: "#EEF0ED",
    borda: "#D5DAD4",
    bordaControle: "#6F7A71",
  },
  texto: {
    principal: "#18201B",
    secundaria: "#4A544D",
    auxiliar: "#5A665E",
    sobreMarca: "#FFFFFF",
  },
  semantico: {
    valido: { texto: "#0B6E4F", fundo: "#E6F4EE" },
    atencao: { texto: "#8A5A00", fundo: "#FBF1DD" },
    erro: { texto: "#A12A34", fundo: "#FBEAEC" },
    informativo: { texto: "#2C5875", fundo: "#E9F0F5" },
  },
} as const;

export interface ParDisciplina {
  id: string;
  nome: string;
  sigla: string;
  corHex: string;
  corTexto: string;
  cargaCognitiva: "alta" | "media" | "baixa";
}

// Doze pares pastel de alto contraste, todos acima de 6:1 para texto sobre fundo.
export const PALETA_DISCIPLINAS: readonly ParDisciplina[] = [
  { id: "lingua_portuguesa", nome: "Língua Portuguesa", sigla: "LP", corHex: "#FDE8E4", corTexto: "#8A2C1B", cargaCognitiva: "alta" },
  { id: "matematica", nome: "Matemática", sigla: "MAT", corHex: "#E6EEFB", corTexto: "#1E437A", cargaCognitiva: "alta" },
  { id: "ciencias", nome: "Ciências", sigla: "CIE", corHex: "#E3F3E8", corTexto: "#1F5B3A", cargaCognitiva: "media" },
  { id: "historia", nome: "História", sigla: "HIS", corHex: "#F4E8D8", corTexto: "#6B4423", cargaCognitiva: "media" },
  { id: "geografia", nome: "Geografia", sigla: "GEO", corHex: "#E7F1E2", corTexto: "#365B2D", cargaCognitiva: "media" },
  { id: "biologia", nome: "Biologia", sigla: "BIO", corHex: "#E4F4EF", corTexto: "#165C4C", cargaCognitiva: "media" },
  { id: "fisica", nome: "Física", sigla: "FIS", corHex: "#ECEBFA", corTexto: "#3B3A7A", cargaCognitiva: "alta" },
  { id: "quimica", nome: "Química", sigla: "QUI", corHex: "#FCE9F0", corTexto: "#7A2E4A", cargaCognitiva: "alta" },
  { id: "ingles", nome: "Inglês", sigla: "ING", corHex: "#E5F3F7", corTexto: "#1D5A6B", cargaCognitiva: "media" },
  { id: "arte", nome: "Arte", sigla: "ART", corHex: "#F9EDE1", corTexto: "#794B1E", cargaCognitiva: "baixa" },
  { id: "educacao_fisica", nome: "Educação Física", sigla: "EF", corHex: "#EAF2DC", corTexto: "#455E1C", cargaCognitiva: "baixa" },
  { id: "filosofia", nome: "Filosofia", sigla: "FIL", corHex: "#EFEAF4", corTexto: "#4A3B63", cargaCognitiva: "media" },
] as const;

/** A tinta da interface quando ela se lê; em cores escuras, branco; no meio-termo, preto. */
function textoLegivelSobre(corHex: string): string {
  return ["#18201B", "#FFFFFF"].find((texto) => atendeContraste(corHex, texto)) ?? "#000000";
}

export function coresDisciplinaParaFundo(corHex: string): { fundo: string; texto: string } {
  const conhecido = PALETA_DISCIPLINAS.find(
    (item) => item.corHex.toLowerCase() === corHex.toLowerCase(),
  );
  if (conhecido) {
    return { fundo: conhecido.corHex, texto: conhecido.corTexto };
  }
  return { fundo: corHex, texto: textoLegivelSobre(corHex) };
}

/** A primeira cor da paleta ainda livre ou, com todas em uso, a menos repetida. */
export function proximaCorDisciplina(coresUsadas: readonly string[]): ParDisciplina {
  const usadas = coresUsadas.map((cor) => cor.toLowerCase());
  const usos = ({ corHex }: ParDisciplina) => usadas.filter((cor) => cor === corHex.toLowerCase()).length;
  return PALETA_DISCIPLINAS.reduce((menosUsada, par) => (usos(par) < usos(menosUsada) ? par : menosUsada));
}
