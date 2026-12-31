// Cores das disciplinas. As da interface ficam em `app/globals.css`.
import { atendeContraste } from "./contraste";

/** Doze pares pastel de alto contraste, todos acima de 6:1 para o texto sobre o fundo. */
export const PALETA_DISCIPLINAS: readonly { corHex: string; corTexto: string }[] = [
  { corHex: "#FDE8E4", corTexto: "#8A2C1B" },
  { corHex: "#E6EEFB", corTexto: "#1E437A" },
  { corHex: "#E3F3E8", corTexto: "#1F5B3A" },
  { corHex: "#F4E8D8", corTexto: "#6B4423" },
  { corHex: "#E7F1E2", corTexto: "#365B2D" },
  { corHex: "#E4F4EF", corTexto: "#165C4C" },
  { corHex: "#ECEBFA", corTexto: "#3B3A7A" },
  { corHex: "#FCE9F0", corTexto: "#7A2E4A" },
  { corHex: "#E5F3F7", corTexto: "#1D5A6B" },
  { corHex: "#F9EDE1", corTexto: "#794B1E" },
  { corHex: "#EAF2DC", corTexto: "#455E1C" },
  { corHex: "#EFEAF4", corTexto: "#4A3B63" },
];

const naPaleta = (corHex: string) =>
  PALETA_DISCIPLINAS.find((par) => par.corHex.toLowerCase() === corHex.toLowerCase());

/** O fundo e o texto da disciplina. Fora da paleta: a tinta da interface quando se lê; em cor escura, branco; no meio-termo, preto. */
export function coresDisciplinaParaFundo(corHex: string): { fundo: string; texto: string } {
  const texto =
    naPaleta(corHex)?.corTexto ?? ["#18201B", "#FFFFFF"].find((cor) => atendeContraste(corHex, cor)) ?? "#000000";
  return { fundo: corHex, texto };
}

/** A primeira cor da paleta ainda livre ou, com todas em uso, a menos repetida. */
export function proximaCorDisciplina(coresUsadas: readonly string[]): string {
  const usadas = coresUsadas.map((cor) => cor.toLowerCase());
  const usos = (cor: string) => usadas.filter((usada) => usada === cor.toLowerCase()).length;
  return PALETA_DISCIPLINAS.map(({ corHex }) => corHex).reduce((menosUsada, cor) =>
    usos(cor) < usos(menosUsada) ? cor : menosUsada,
  );
}
