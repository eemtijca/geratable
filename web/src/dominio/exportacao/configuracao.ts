// Configuração local de exportação: padrões, normalização e rótulos de interface.
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type {
  ConfiguracaoExportacao,
  EstiloExportacao,
  FiltrosExportacao,
  FormatoQuadroMestre,
  LayoutPdf,
  ModoDisciplina,
  TipoSalaExportacao,
} from "./tipos";

export const TIPOS_SALA_EXPORTACAO: readonly TipoSalaExportacao[] = [
  "regular",
  "laboratorio",
  "quadra",
  "auditorio",
  "outro",
];

export const LAYOUTS_PDF: readonly LayoutPdf[] = [
  "mural_turmas",
  "professores",
  "salas",
  "quadro_mestre",
  "auditoria",
];

export function filtrosTodos(): FiltrosExportacao {
  return {
    turmas: null,
    professores: null,
    salas: null,
    turnos: null,
    tiposSala: null,
  };
}

export function criarConfiguracaoPadrao(projeto: ProjetoGrade): ConfiguracaoExportacao {
  return {
    cabecalho: {
      nomeEscola: projeto.projeto.nomeEscola,
      anoLetivo: projeto.projeto.anoLetivo,
      subtituloVigencia: "",
    },
    estilo: "colorido",
    detalhes: {
      disciplina: "sigla",
      incluirSala: true,
      ocultarProfessores: false,
      incluirRodape: true,
    },
    pdf: {
      layout: "mural_turmas",
      professoresPorPagina: 1,
      incluirLinhaAssinatura: false,
      formatoQuadroMestre: "a3",
    },
    excel: {
      abasIndividuais: false,
    },
    filtros: filtrosTodos(),
  };
}

function listaValida(
  valor: unknown,
  permitidos: Set<string>,
): string[] | null | undefined {
  if (valor === null) return null;
  if (!Array.isArray(valor)) return undefined;
  const ids = valor.filter((item): item is string => typeof item === "string" && permitidos.has(item));
  return [...new Set(ids)];
}

function tiposValidos(valor: unknown): TipoSalaExportacao[] | null | undefined {
  if (valor === null) return null;
  if (!Array.isArray(valor)) return undefined;
  const permitidos = new Set<string>(TIPOS_SALA_EXPORTACAO);
  return [...new Set(valor.filter((item): item is TipoSalaExportacao => typeof item === "string" && permitidos.has(item)))];
}

function booleano(valor: unknown, padrao: boolean): boolean {
  return typeof valor === "boolean" ? valor : padrao;
}

function texto(valor: unknown, padrao: string, max = 160): string {
  return typeof valor === "string" ? valor.slice(0, max) : padrao;
}

/** Mescla preferências locais possivelmente antigas com os padrões atuais, sem confiar em IDs inexistentes. */
export function resolverConfiguracao(
  projeto: ProjetoGrade,
  salva?: Partial<ConfiguracaoExportacao> | null,
): ConfiguracaoExportacao {
  const padrao = criarConfiguracaoPadrao(projeto);
  if (!salva) return padrao;
  const idsTurmas = new Set(projeto.entidades.turmas.map((t) => t.id));
  const idsProfessores = new Set(projeto.entidades.professores.map((p) => p.id));
  const idsSalas = new Set(projeto.entidades.salas.map((s) => s.id));
  const idsTurnos = new Set(projeto.calendario.turnos.map((t) => t.id));

  const estilo: EstiloExportacao =
    salva.estilo === "monocromatico" || salva.estilo === "colorido" ? salva.estilo : padrao.estilo;
  const disciplina: ModoDisciplina =
    salva.detalhes?.disciplina === "nome" || salva.detalhes?.disciplina === "sigla"
      ? salva.detalhes.disciplina
      : padrao.detalhes.disciplina;
  const layout =
    salva.pdf?.layout && LAYOUTS_PDF.includes(salva.pdf.layout)
      ? salva.pdf.layout
      : padrao.pdf.layout;
  const formato: FormatoQuadroMestre =
    salva.pdf?.formatoQuadroMestre === "a4" || salva.pdf?.formatoQuadroMestre === "a3"
      ? salva.pdf.formatoQuadroMestre
      : padrao.pdf.formatoQuadroMestre;
  const professoresPorPagina = salva.pdf?.professoresPorPagina === 2 ? 2 : 1;

  const filtros = salva.filtros;
  return {
    cabecalho: {
      nomeEscola: texto(salva.cabecalho?.nomeEscola, padrao.cabecalho.nomeEscola).trim() || padrao.cabecalho.nomeEscola,
      anoLetivo:
        typeof salva.cabecalho?.anoLetivo === "number" &&
        Number.isInteger(salva.cabecalho.anoLetivo) &&
        salva.cabecalho.anoLetivo >= 2000 &&
        salva.cabecalho.anoLetivo <= 2100
          ? salva.cabecalho.anoLetivo
          : padrao.cabecalho.anoLetivo,
      subtituloVigencia: texto(salva.cabecalho?.subtituloVigencia, "", 120),
    },
    estilo,
    detalhes: {
      disciplina,
      incluirSala: booleano(salva.detalhes?.incluirSala, padrao.detalhes.incluirSala),
      ocultarProfessores: booleano(salva.detalhes?.ocultarProfessores, padrao.detalhes.ocultarProfessores),
      incluirRodape: booleano(salva.detalhes?.incluirRodape, padrao.detalhes.incluirRodape),
    },
    pdf: {
      layout,
      professoresPorPagina,
      incluirLinhaAssinatura: booleano(
        salva.pdf?.incluirLinhaAssinatura,
        padrao.pdf.incluirLinhaAssinatura,
      ),
      formatoQuadroMestre: formato,
    },
    excel: {
      abasIndividuais: booleano(salva.excel?.abasIndividuais, padrao.excel.abasIndividuais),
    },
    filtros: {
      turmas: listaValida(filtros?.turmas, idsTurmas) ?? null,
      professores: listaValida(filtros?.professores, idsProfessores) ?? null,
      salas: listaValida(filtros?.salas, idsSalas) ?? null,
      turnos: listaValida(filtros?.turnos, idsTurnos) ?? null,
      tiposSala: tiposValidos(filtros?.tiposSala) ?? null,
    },
  };
}

export function filtroInclui(selecao: string[] | null, id: string): boolean {
  return selecao === null || selecao.includes(id);
}

export function filtroAtivo(filtros: FiltrosExportacao): boolean {
  return (
    filtros.turmas !== null ||
    filtros.professores !== null ||
    filtros.salas !== null ||
    filtros.turnos !== null ||
    filtros.tiposSala !== null
  );
}
