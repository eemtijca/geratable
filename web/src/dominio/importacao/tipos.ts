// Tipos do motor puro de importação CSV/Excel.
export type CategoriaImportacao = "Disciplinas" | "Salas" | "Turmas" | "Professores" | "Matriz" | "Exemplos";

export interface AbaPlanilha {
  nome: string;
  cabecalhos: string[];
  linhas: string[][];
}

export interface ArquivoImportacao {
  nome: string;
  tipo: "csv" | "xlsx";
  codificacao?: string;
  separador?: string;
  abas: AbaPlanilha[];
}

export interface ColunaMapeada {
  indice: number;
  cabecalho: string;
  campo: string | null;
}

export interface MapeamentoAba {
  aba: string;
  categoria: CategoriaImportacao;
  colunas: ColunaMapeada[];
}

export interface AjusteImportacao {
  id: string;
  tipo: "nome_semelhante" | "valor_automatico";
  campo: string;
  mensagem: string;
  valorOriginal?: string;
  valorSugerido?: string;
  idExistente?: string;
  opcoes?: ("vincular" | "criar")[];
  sugestao?: "vincular" | "criar";
}

export interface LinhaAnalisada {
  id: string;
  aba: string;
  numeroLinha: number;
  categoria: CategoriaImportacao;
  valores: string[];
  dados: Record<string, string | string[]>;
  status: "pronta" | "ajuste" | "erro";
  ajustes: AjusteImportacao[];
  erros: string[];
  ignorada?: boolean;
  idExistente?: string;
  idSugerido?: string;
}

export interface ResultadoDryRun {
  linhas: LinhaAnalisada[];
  resumo: {
    prontas: number;
    ajustes: number;
    erros: number;
    ignoradas: number;
  };
  mapeamentos: MapeamentoAba[];
}

export type ModoMesclagem = "adicionar" | "atualizar" | "substituir";

export interface OpcoesMesclagem {
  modo: ModoMesclagem;
  ignorarLinhasComErro?: boolean;
  decisoesAjustes?: Record<string, "vincular" | "criar">;
}

export interface ResumoMesclagem {
  adicionados: number;
  atualizados: number;
  substituidos: number;
  ignorados: number;
  errosIgnorados: number;
}
