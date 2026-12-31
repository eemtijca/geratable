// Organiza as linhas analisadas para a conferência: o que vale para a aba inteira aparece uma vez só.
import type { AjusteImportacao, LinhaAnalisada, MapeamentoAba } from "./tipos";

export interface LinhasDaAba {
  aba: string;
  /** O que foi preenchido do mesmo jeito em todas as linhas, por faltar na planilha. */
  preenchidoEmTodas: string[];
  errosEmTodas: string[];
  linhas: { linha: LinhaAnalisada; ajustes: AjusteImportacao[]; erros: string[] }[];
}

/** As mensagens que todas as listas trazem. Uma lista só não tem com quem repetir. */
function emComum([primeira, ...demais]: readonly string[][]): string[] {
  if (!primeira || demais.length === 0) return [];
  return primeira.filter((mensagem) => demais.every((lista) => lista.includes(mensagem)));
}

/** O que foi preenchido em uma linha com erro só interessa depois da correção. */
function ajustesQueValem({ status, ajustes }: LinhaAnalisada): AjusteImportacao[] {
  return status === "erro" ? [] : ajustes;
}

export function agruparPorAba(linhas: readonly LinhaAnalisada[]): LinhasDaAba[] {
  const porAba = new Map<string, LinhaAnalisada[]>();
  for (const linha of linhas) porAba.set(linha.aba, [...(porAba.get(linha.aba) ?? []), linha]);
  return [...porAba].map(([aba, daAba]) => {
    const preenchidoEmTodas = emComum(
      daAba
        .filter(({ status }) => status !== "erro")
        .map(({ ajustes }) =>
          ajustes.filter(({ tipo }) => tipo === "valor_automatico").map(({ mensagem }) => mensagem),
        ),
    );
    const errosEmTodas = emComum(daAba.map(({ erros }) => erros));
    return {
      aba,
      preenchidoEmTodas,
      errosEmTodas,
      linhas: daAba.map((linha) => ({
        linha,
        ajustes: ajustesQueValem(linha).filter(({ mensagem }) => !preenchidoEmTodas.includes(mensagem)),
        erros: linha.erros.filter((mensagem) => !errosEmTodas.includes(mensagem)),
      })),
    };
  });
}

/** A linha como está na planilha, só com as colunas que serão importadas. */
export function valoresDaLinha(linha: LinhaAnalisada, mapeamento: MapeamentoAba | undefined): string {
  return linha.valores.filter((valor, posicao) => valor !== "" && mapeamento?.colunas[posicao]?.campo).join(" · ");
}
