// Uma linha da planilha aberta para leitura: o valor de cada campo, quem ela cita e o que há de errado.
import {
  CAMPOS_POR_CATEGORIA,
  normalizarNome,
  type CampoImportado,
  type CategoriaImportacao,
  type MapeamentoAba,
} from "./sinonimos";

/** Um cadastro que a planilha cita pelo nome. */
export interface Citavel<T> {
  tipo: string;
  lista: T[];
  /** Se a citação já cadastra quem falta. */
  cadastra: boolean;
  citar: (nome: string) => T | undefined;
}

/** Outros nomes que as escolas dão às opções dos campos. */
const OUTROS_NOMES: Record<string, readonly string[]> = {
  regular: ["comum", "sala de aula"],
  laboratorio: ["lab"],
  outro: ["outra"],
  fundamental_1: ["fundamental 1", "ensino fundamental i", "anos iniciais"],
  fundamental_2: ["fundamental 2", "ensino fundamental ii", "anos finais"],
  medio: ["medio regular"],
  medio_integral: ["integral", "tempo integral", "eeep"],
  rigido: ["rigida"],
  proibido: ["proibida"],
};

const ALTERNATIVAS = new Intl.ListFormat("pt-BR", { type: "disjunction" });

/** “1.000” e “30,0” são números inteiros, e “2,5” não é. */
function lerNumero(escrito: string): number {
  return Number(escrito.replace(/\.(?=\d{3}\b)/g, "").replace(/[.,]0+$/, ""));
}

export function abrirLinha(
  categoria: CategoriaImportacao,
  campos: MapeamentoAba["campos"],
  celulas: readonly string[],
) {
  const erros: string[] = [];
  /** Deles, os que não são da linha, e sim da coluna que a aba não tem. */
  const semColuna: string[] = [];
  /** O que faltou e entrou com o valor mais comum: “Segmento: Fundamental II”. */
  const preenchidos: string[] = [];
  /** Deles, os que não faltam por falta da coluna, e sim nesta linha. */
  const emBranco: string[] = [];
  const definicoes: readonly { campo: CampoImportado; rotulo: string }[] = CAMPOS_POR_CATEGORIA[categoria];
  const rotuloDe = (campo: CampoImportado) => definicoes.find((definicao) => definicao.campo === campo)!.rotulo;
  const texto = (campo: CampoImportado) => celulas[campos.indexOf(campo)] ?? "";
  const numero = (campo: CampoImportado) => lerNumero(texto(campo)) || 0;
  const exigir = (campo: CampoImportado, exigencia: string) => {
    if (texto(campo)) return;
    erros.push(exigencia);
    if (!campos.includes(campo)) semColuna.push(exigencia);
  };
  const preencher = (campo: CampoImportado, valor: string, soNestaLinha = campos.includes(campo)) => {
    const preenchido = `${rotuloDe(campo)}: ${valor}`;
    preenchidos.push(preenchido);
    if (soNestaLinha) emBranco.push(preenchido);
  };

  /** O que a célula diz ou, em branco, o que já valia. */
  const ler = <T>(
    campo: CampoImportado,
    valor: T,
    interpretar: (escrito: string) => T | undefined,
    exigencia: string,
    valorPorExtenso?: string,
  ): T => {
    const escrito = texto(campo);
    if (escrito === "") {
      if (valorPorExtenso) preencher(campo, valorPorExtenso);
      return valor;
    }
    const lido = interpretar(escrito);
    if (lido === undefined) erros.push(`${rotuloDe(campo)} ${exigencia}`);
    return lido ?? valor;
  };
  const curto = (campo: CampoImportado, valor: string, maximo: number) =>
    ler(campo, valor, (escrito) => (escrito.length <= maximo ? escrito : undefined), `pode ter até ${maximo} caracteres`);
  const inteiro = (campo: CampoImportado, valor: number, minimo: number, maximo: number) => {
    const interpretar = (escrito: string) => {
      const lido = lerNumero(escrito);
      return Number.isInteger(lido) && lido >= minimo && lido <= maximo ? lido : undefined;
    };
    return ler(campo, valor, interpretar, `deve ser um número inteiro de ${minimo} a ${maximo}`, String(valor));
  };
  const opcao = <T extends string>(campo: CampoImportado, valor: T, rotulos: Record<T, string>) => {
    const interpretar = (escrito: string) =>
      (Object.keys(rotulos) as T[]).find((opcoes) =>
        [opcoes, rotulos[opcoes], ...(OUTROS_NOMES[opcoes] ?? [])].map(normalizarNome).includes(normalizarNome(escrito)),
      );
    return ler(campo, valor, interpretar, `deve ser ${ALTERNATIVAS.format(Object.values(rotulos))}`, rotulos[valor]);
  };

  const citar = <T>(cadastro: Citavel<T>, nome: string): T | undefined => {
    const item = cadastro.citar(nome);
    if (!item) erros.push(`${cadastro.tipo} inexistente: ${nome}`);
    return item;
  };
  const citarUm = <T>(campo: CampoImportado, cadastro: Citavel<T>) =>
    texto(campo) ? citar(cadastro, texto(campo)) : undefined;
  const citarVarios = <T>(campo: CampoImportado, cadastro: Citavel<T>) => {
    const nomes = texto(campo).split(/[;,|\n]/).map((nome) => nome.trim());
    return [...new Set(nomes.filter(Boolean).flatMap((nome) => citar(cadastro, nome) ?? []))];
  };
  return {
    celulas,
    erros,
    semColuna,
    preenchidos,
    emBranco,
    texto,
    numero,
    exigir,
    preencher,
    ler,
    curto,
    inteiro,
    opcao,
    citar,
    citarUm,
    citarVarios,
  };
}

export type Linha = ReturnType<typeof abrirLinha>;
