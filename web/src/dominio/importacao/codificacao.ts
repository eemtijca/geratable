// Leitura de CSV e a forma comum das abas, venham elas de CSV ou de Excel (sem ExcelJS).
import Papa from "papaparse";
import { contarColunasReconhecidas } from "./sinonimos";

export interface LinhaPlanilha {
  /** O número que a linha tem no arquivo. */
  numero: number;
  celulas: string[];
}

export interface AbaPlanilha {
  nome: string;
  cabecalhos: string[];
  linhas: LinhaPlanilha[];
}

/** Como as planilhas dizem que não há nada ali, ou que ainda não se sabe o quê. */
const VAZIA =
  /^([-–—]+|n\/a|não se aplica|nenhuma?|vag[oa]|sem (professor|docente|sala)|((docente|professora?|prof\.?|sala) )?a definir)$/i;
const limpar = (celula: string) => celula.trim().replace(VAZIA, "");

/**
 * Aba sem as linhas em branco. O cabeçalho é a primeira linha preenchida ou, com um título antes dele, a que
 * tem mais colunas conhecidas entre as dez primeiras.
 */
export function montarAba(nome: string, linhas: readonly LinhaPlanilha[]): AbaPlanilha {
  const preenchidas = linhas
    .map(({ numero, celulas }) => ({ numero, celulas: celulas.map(limpar) }))
    .filter(({ celulas }) => celulas.some(Boolean));
  const conhecidas = preenchidas.slice(0, 10).map(({ celulas }) => contarColunasReconhecidas(celulas));
  const maximo = Math.max(...conhecidas);
  // Uma só pode ser coincidência: “Sala” também é um valor comum.
  const posicao = maximo > 1 ? conhecidas.indexOf(maximo) : 0;
  return { nome, cabecalhos: preenchidas[posicao]?.celulas ?? [], linhas: preenchidas.slice(posicao + 1) };
}

/** Desfaz o UTF-8 lido como Windows-1252, em que “História” aparece como “HistÃ³ria”. */
function repararMojibake(texto: string): string {
  const suspeito = /Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]|â€|ðŸ/;
  const codigos = Array.from({ length: texto.length }, (_, i) => texto.charCodeAt(i));
  if (!suspeito.test(texto) || codigos.some((codigo) => codigo > 255)) return texto;
  try {
    const reparado = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(codigos));
    return suspeito.test(reparado) ? texto : reparado;
  } catch {
    return texto;
  }
}

function decodificarTexto(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return repararMojibake(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return repararMojibake(new TextDecoder("windows-1252").decode(bytes));
  }
}

/**
 * Fica o separador que mostra mais colunas conhecidas e, no empate, mais colunas. Só o cabeçalho conta: as
 * listas dentro das células usam os mesmos sinais.
 */
export function lerCsv(bytes: Uint8Array, nome: string): AbaPlanilha {
  const texto = decodificarTexto(bytes);
  const [aba] = [";", "\t", ","]
    .map((delimiter) =>
      montarAba(
        nome,
        Papa.parse<string[]>(texto, { delimiter }).data.map((celulas, i) => ({ numero: i + 1, celulas })),
      ),
    )
    .sort(
      ({ cabecalhos: a }, { cabecalhos: b }) =>
        contarColunasReconhecidas(b) - contarColunasReconhecidas(a) || b.length - a.length,
    );
  return aba!;
}
