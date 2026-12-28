// Entrada versionada de leitura/migração de projetos .grade.json.
import { VERSAO_ESQUEMA } from "./comum";
import { projetoGradeSchema, type ProjetoGrade } from "./projetoGrade";

export interface ProblemaContrato {
  caminho: string;
  mensagem: string;
}

export interface ErroContrato {
  codigo: "json_invalido" | "versao_nao_suportada" | "validacao";
  mensagem: string;
  caminho?: string;
  versaoRecebida?: unknown;
  problemas?: ProblemaContrato[];
}

export type ResultadoLeituraProjeto =
  | { sucesso: true; projeto: ProjetoGrade }
  | { sucesso: false; erro: ErroContrato };

export function carregarProjetoGrade(entrada: string | unknown): ResultadoLeituraProjeto {
  let valor: unknown = entrada;

  if (typeof entrada === "string") {
    try {
      valor = JSON.parse(entrada) as unknown;
    } catch {
      return {
        sucesso: false,
        erro: {
          codigo: "json_invalido",
          mensagem: "O conteúdo informado não é um JSON válido.",
        },
      };
    }
  }

  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    return {
      sucesso: false,
      erro: {
        codigo: "json_invalido",
        mensagem: "A raiz do projeto deve ser um objeto JSON.",
      },
    };
  }

  const versaoRecebida = (valor as Record<string, unknown>).versaoEsquema;
  if (versaoRecebida !== VERSAO_ESQUEMA) {
    return {
      sucesso: false,
      erro: {
        codigo: "versao_nao_suportada",
        mensagem: `Versão de esquema não suportada. Esta versão aceita somente versaoEsquema=${VERSAO_ESQUEMA}.`,
        caminho: "versaoEsquema",
        versaoRecebida,
      },
    };
  }

  const resultado = projetoGradeSchema.safeParse(valor);
  if (!resultado.success) {
    const problemas = resultado.error.issues.map((issue) => ({
      caminho: issue.path.length > 0 ? issue.path.join(".") : "(raiz)",
      mensagem: issue.message,
    }));
    return {
      sucesso: false,
      erro: {
        codigo: "validacao",
        mensagem: "O projeto não atende ao contrato .grade.json v1.",
        problemas,
      },
    };
  }

  return { sucesso: true, projeto: resultado.data };
}
