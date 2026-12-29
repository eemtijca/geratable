// Decodificação segura de CSV e detecção automática de separador (sem ExcelJS).
import Papa from "papaparse";
import type { AbaPlanilha, ArquivoImportacao } from "./tipos";

export interface TextoDecodificado {
  texto: string;
  codificacao: "utf-8" | "windows-1252" | "utf-16le" | "utf-16be";
}

function possuiMojibake(texto: string): boolean {
  return /Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]|â€|ðŸ/.test(texto);
}

function repararMojibake(texto: string): string | null {
  try {
    const bytes = new Uint8Array(texto.length);
    for (let i = 0; i < texto.length; i++) {
      const codigo = texto.charCodeAt(i);
      if (codigo > 255) return null;
      bytes[i] = codigo;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function decodificarTexto(bytes: Uint8Array): TextoDecodificado {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      texto: new TextDecoder("utf-8").decode(bytes.subarray(3)),
      codificacao: "utf-8",
    };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { texto: new TextDecoder("utf-16le").decode(bytes.subarray(2)), codificacao: "utf-16le" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { texto: new TextDecoder("utf-16be").decode(bytes.subarray(2)), codificacao: "utf-16be" };
  }
  try {
    const texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (possuiMojibake(texto)) {
      const reparado = repararMojibake(texto);
      if (reparado && !possuiMojibake(reparado)) {
        return { texto: reparado, codificacao: "utf-8" };
      }
    }
    return { texto, codificacao: "utf-8" };
  } catch {
    const texto = new TextDecoder("windows-1252").decode(bytes);
    if (possuiMojibake(texto)) {
      const reparado = repararMojibake(texto);
      if (reparado && !possuiMojibake(reparado)) {
        return { texto: reparado, codificacao: "windows-1252" };
      }
    }
    return { texto, codificacao: "windows-1252" };
  }
}

const SEPARADORES = [";", "\t", ","] as const;

/** Quem decide é o cabeçalho: as listas dentro das células usam os mesmos sinais que separam as colunas. */
export function detectarSeparador(texto: string): (typeof SEPARADORES)[number] {
  const cabecalho = texto.split(/\r?\n/).find((linha) => linha.trim() !== "") ?? "";
  const foraDeAspas = cabecalho.replace(/"[^"]*"/g, "");
  const partes = (separador: string) => foraDeAspas.split(separador).length;
  return SEPARADORES.reduce((melhor, atual) => (partes(atual) > partes(melhor) ? atual : melhor));
}

function limparCelula(valor: unknown): string {
  return String(valor ?? "")
    .replace(/^\uFEFF/, "")
    .trim();
}

export function lerCsv(bytes: Uint8Array, nomeArquivo: string): ArquivoImportacao {
  const { texto, codificacao } = decodificarTexto(bytes);
  const separador = detectarSeparador(texto);
  const resultado = Papa.parse<string[]>(texto, {
    delimiter: separador,
    header: false,
    skipEmptyLines: "greedy",
  });
  const linhasBrutas = (resultado.data ?? [])
    .map((linha) => linha.map(limparCelula))
    .filter((linha) => linha.some((c) => c.length > 0));
  const cabecalhos = linhasBrutas[0] ?? [];
  const linhas = linhasBrutas.slice(1);
  const aba: AbaPlanilha = {
    nome: nomeArquivo.replace(/\.[^.]+$/, ""),
    cabecalhos,
    linhas,
  };
  return {
    nome: nomeArquivo,
    tipo: "csv",
    codificacao,
    separador,
    abas: [aba],
  };
}

export function planilhaDeMatriz(
  nome: string,
  linhasBrutas: string[][],
): AbaPlanilha {
  const limpas = linhasBrutas
    .map((linha) => linha.map((c) => String(c ?? "").trim()))
    .filter((linha) => linha.some((c) => c.length > 0));
  return {
    nome,
    cabecalhos: limpas[0] ?? [],
    linhas: limpas.slice(1),
  };
}
