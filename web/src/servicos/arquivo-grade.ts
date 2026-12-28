// Abertura e salvamento do arquivo portátil .grade.json com mensagens estruturadas.
import { carregarProjetoGrade, type ErroContrato, type ResultadoLeituraProjeto } from "../contratos/migracao";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { normalizarTexto } from "../dominio/utilidades";

export interface ResultadoAberturaGrade {
  sucesso: boolean;
  projeto?: ProjetoGrade;
  codigo?: ErroContrato["codigo"];
  mensagem?: string;
  detalhes?: string[];
}

export function mensagemErroContrato(erro: ErroContrato): { mensagem: string; detalhes: string[] } {
  if (erro.codigo === "json_invalido") {
    return {
      mensagem: "O arquivo selecionado não contém um JSON válido.",
      detalhes: [erro.mensagem],
    };
  }
  if (erro.codigo === "versao_nao_suportada") {
    return {
      mensagem: `Versão de esquema não suportada (${String(erro.versaoRecebida ?? "desconhecida")}). Esta versão do GeraTable aceita somente versaoEsquema=1.`,
      detalhes: erro.caminho ? [`Campo: ${erro.caminho}`] : [],
    };
  }
  return {
    mensagem: "O projeto não atende ao contrato .grade.json v1.",
    detalhes: (erro.problemas ?? []).slice(0, 8).map((p) => `${p.caminho}: ${p.mensagem}`),
  };
}

export function abrirProjetoGradeTexto(texto: string): ResultadoAberturaGrade {
  const resultado: ResultadoLeituraProjeto = carregarProjetoGrade(texto);
  if (resultado.sucesso) return { sucesso: true, projeto: resultado.projeto };
  const { mensagem, detalhes } = mensagemErroContrato(resultado.erro);
  return { sucesso: false, codigo: resultado.erro.codigo, mensagem, detalhes };
}

export function serializarProjetoGrade(projeto: ProjetoGrade): string {
  return JSON.stringify(projeto, null, 2);
}

export function nomeArquivoGrade(projeto: ProjetoGrade): string {
  const base = normalizarTexto(projeto.projeto.nomeEscola)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "projeto";
  return `${base}.grade.json`;
}

export function baixarArquivoTexto(nomeArquivo: string, conteudo: string, tipoMime: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([conteudo], { type: tipoMime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function baixarProjetoGrade(projeto: ProjetoGrade): void {
  baixarArquivoTexto(
    nomeArquivoGrade(projeto),
    serializarProjetoGrade(projeto),
    "application/json;charset=utf-8",
  );
}

export async function lerArquivoComoTexto(arquivo: File): Promise<string> {
  return arquivo.text();
}

export function baixarPlanilhaXlsx(bytes: Uint8Array, nome = "planilha-modelo-geratable.xlsx"): void {
  if (typeof document === "undefined") return;
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  const blob = new Blob([copia], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
