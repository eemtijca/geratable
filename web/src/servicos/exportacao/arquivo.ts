// Arquivos da Central de Exportação. O código de PDF e de planilha só é baixado quando se pede um deles.
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ConfiguracaoExportacao } from "../../dominio/exportacao/configuracao";
import { prepararExportacao } from "../../dominio/exportacao/preparacao";
import type { BrasaoArmazenado } from "../../dominio/exportacao/tipos";
import { nomeParaArquivo } from "../../dominio/utilidades";
import { arquivoDoProjeto } from "../arquivo-grade";
import { podeCompartilharFormato } from "../compartilhamento";

export type FormatoArquivo = "pdf" | "excel" | "backup";

const MIME = {
  pdf: "application/pdf",
  excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  backup: "application/json",
} as const;

const EXTENSAO = { pdf: "pdf", excel: "xlsx", backup: "grade.json" } as const;

/** Se o menu do dispositivo aceita aquele formato. */
export function compartilhaFormato(formato: FormatoArquivo): boolean {
  return podeCompartilharFormato(`horario.${EXTENSAO[formato]}`, MIME[formato]);
}

export interface PedidoDeArquivo {
  projeto: ProjetoGrade;
  idCenario: string;
  config: ConfiguracaoExportacao;
  brasao: BrasaoArmazenado | null;
}

export async function gerarArquivo(
  formato: FormatoArquivo,
  { projeto, idCenario, config, brasao }: PedidoDeArquivo,
): Promise<File> {
  if (formato === "backup") return arquivoDoProjeto(projeto);
  const dados = prepararExportacao(projeto, idCenario, config);
  const montar = (conteudo: Uint8Array, assunto: string) => {
    const nome = `${nomeParaArquivo(dados.nomeEscola)}-${assunto}-${dados.anoLetivo}.${EXTENSAO[formato]}`;
    return new File([conteudo as BlobPart], nome, { type: MIME[formato] });
  };
  if (formato === "excel") {
    const { gerarPlanilhaExportacao } = await import("./planilha");
    return montar(await gerarPlanilhaExportacao(dados), "quadro-horarios");
  }
  const { carregarFontesPdfLocais, gerarPdfExportacao } = await import("./pdf");
  const brasaoPng = brasao && new Uint8Array(brasao.bytes);
  const conteudo = await gerarPdfExportacao(dados, await carregarFontesPdfLocais(), { brasaoPng });
  return montar(conteudo, config.pdf.layout.replaceAll("_", "-"));
}
