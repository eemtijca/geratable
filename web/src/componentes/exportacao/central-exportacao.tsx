"use client";

import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Save,
  Share2,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useAviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Interruptor } from "../ui/interruptor";
import { useMidia } from "../ui/midia";
import { Recolhido } from "../ui/recolhido";
import { Segmentado } from "../ui/segmentado";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo, type OpcaoMultipla } from "../ui/seletor-multiplo";
import { CabecalhoPagina } from "../shell-projeto";
import { contar } from "../../dominio/utilidades";
import { LAYOUTS_PDF, TIPOS_SALA_EXPORTACAO, resolverConfiguracao } from "../../dominio/exportacao/configuracao";
import { prepararExportacao } from "../../dominio/exportacao/preparacao";
import {
  ROTULOS_LAYOUT,
  ROTULOS_TIPO_SALA,
  type BrasaoArmazenado,
  type ConfiguracaoExportacao,
  type EstiloExportacao,
  type ExportacaoPreparada,
  type FiltrosExportacao,
  type LayoutPdf,
} from "../../dominio/exportacao/tipos";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { criarRepositorioLocal } from "../../servicos/banco-local";
import { criarUrlBrasao, normalizarBrasao, brasaoParaRegistro } from "../../servicos/brasao-local";
import {
  suportaFileSystemAccess,
  salvarProjetoGradeInteligente,
  serializarProjetoGrade,
  nomeArquivoGrade,
} from "../../servicos/arquivo-grade";
import {
  baixarArquivoParaDispositivo,
  compartilharOuBaixar,
  podeCompartilharFormato,
  type ResultadoCompartilhamento,
} from "../../servicos/compartilhamento";
import { PreviaExportacao, totalPaginasPdf } from "./previa-exportacao";

type AbaExportacao = "pdf" | "excel" | "backup";
type TipoOcupado = "pdf" | "excel" | "backup" | "brasao" | "compartilhar-pdf" | "compartilhar-excel" | "compartilhar-backup" | null;

const ABAS: { valor: AbaExportacao; rotulo: string; Icone: LucideIcon }[] = [
  { valor: "pdf", rotulo: "PDF", Icone: FileText },
  { valor: "excel", rotulo: "Excel", Icone: FileSpreadsheet },
  { valor: "backup", rotulo: "Backup .grade.json", Icone: FileJson },
];

const ESTILOS: { valor: EstiloExportacao; rotulo: string }[] = [
  { valor: "colorido", rotulo: "Colorido Pastel" },
  { valor: "monocromatico", rotulo: "Econômico P&B" },
];

function slugArquivo(texto: string): string {
  return (
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48)
      .toLowerCase() || "escola"
  );
}

function nomeArquivoPdf(dados: ExportacaoPreparada): string {
  const base = slugArquivo(dados.config.cabecalho.nomeEscola);
  const layout = dados.config.pdf.layout.replace(/_/g, "-");
  return `${base}-${layout}-${dados.config.cabecalho.anoLetivo}.pdf`;
}

function nomeArquivoExcel(dados: ExportacaoPreparada): string {
  return `${slugArquivo(dados.config.cabecalho.nomeEscola)}-quadro-horarios-${dados.config.cabecalho.anoLetivo}.xlsx`;
}

const MIME_PDF = "application/pdf";
const MIME_EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MIME_BACKUP = "application/json";

/** Arquivo já gerado que depende de um novo toque para abrir o menu do dispositivo. */
interface CompartilhamentoPronto {
  aba: AbaExportacao;
  arquivo: File;
  titulo: string;
  texto: string;
}

const podeCompartilharPdf = () => podeCompartilharFormato("horario.pdf", MIME_PDF);
const podeCompartilharExcel = () => podeCompartilharFormato("horario.xlsx", MIME_EXCEL);
const podeCompartilharBackup = () => podeCompartilharFormato("escola.grade.json", MIME_BACKUP);

const semInscricaoExterna = () => () => {};
const ambienteServidor = () => false;

function Opcao({
  rotulo,
  ...estado
}: {
  rotulo: string;
  marcado: boolean;
  aoMudarMarcado: (marcado: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-tinta">
      {rotulo}
      <Interruptor ariaLabel={rotulo} {...estado} />
    </label>
  );
}

/** Seleção de um tipo de entidade: `null` é tudo. Com uma opção só, resta apenas desfazer um filtro que já valha. */
function Filtro<T extends string>({
  titulo,
  opcoes,
  selecao,
  aoMudar,
}: {
  titulo: string;
  opcoes: (OpcaoMultipla & { valor: T })[];
  selecao: T[] | null;
  aoMudar: (selecao: T[] | null) => void;
}) {
  const id = useId();
  if (opcoes.length < 2 && selecao === null) return null;
  const todas = opcoes.map(({ valor }) => valor);
  return (
    <div role="group" aria-labelledby={id}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 id={id} className="text-[13px] font-semibold text-tinta-secundaria">
          {titulo}
        </h3>
        <Botao variante="discreto" tamanho="sm" onClick={() => aoMudar(selecao === null ? [] : null)}>
          {selecao === null ? "Desmarcar tudo" : "Marcar tudo"}
        </Botao>
      </div>
      <SeletorMultiplo
        id={`${id}-lista`}
        ariaLabel={titulo}
        opcoes={opcoes}
        selecionados={selecao ?? todas}
        aoMudarSelecionados={(nova) => {
          const atuais = todas.filter((valor) => nova.includes(valor));
          aoMudar(atuais.length === todas.length ? null : atuais);
        }}
        maxAltura="max-h-36"
      />
    </div>
  );
}

function IconeDaAcao({ Icone, ocupada }: { Icone: LucideIcon; ocupada: boolean }) {
  return ocupada ? (
    <Loader2 aria-hidden="true" size={15} className="animate-spin" />
  ) : (
    <Icone aria-hidden="true" size={15} />
  );
}

export function CentralExportacao() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idProjeto = projeto?.projeto.id ?? "";
  const idCenarioAtivo = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const ultimoBackupNome = useArmazenamentoProjeto((s) => s.ultimoBackupNome);
  const marcarBackupRealizado = useArmazenamentoProjeto((s) => s.marcarBackupRealizado);

  const repositorio = useMemo(() => criarRepositorioLocal(), []);
  const inputBrasaoId = useId();
  const [config, setConfig] = useState<ConfiguracaoExportacao>(() =>
    projeto ? resolverConfiguracao(projeto) : ({} as ConfiguracaoExportacao),
  );
  const [aba, setAba] = useState<AbaExportacao>("pdf");
  const [prefsCarregadas, setPrefsCarregadas] = useState(false);
  const [brasao, setBrasao] = useState<BrasaoArmazenado | null>(null);
  const [urlBrasao, setUrlBrasao] = useState<string | null>(null);
  const [paginaPdf, setPaginaPdf] = useState(0);
  const [ocupado, setOcupado] = useState<TipoOcupado>(null);
  const { aviso, avisar, limparAviso } = useAviso("mb-3 toque:mb-0");
  const [pronto, setPronto] = useState<CompartilhamentoPronto | null>(null);
  const toque = useMidia("(pointer: coarse)");
  const compartilhaPdf = useSyncExternalStore(semInscricaoExterna, podeCompartilharPdf, ambienteServidor);
  const compartilhaExcel = useSyncExternalStore(semInscricaoExterna, podeCompartilharExcel, ambienteServidor);
  const compartilhaBackup = useSyncExternalStore(semInscricaoExterna, podeCompartilharBackup, ambienteServidor);
  const suportaFsa = useSyncExternalStore(
    semInscricaoExterna,
    suportaFileSystemAccess,
    ambienteServidor,
  );
  const abasRef = useRef<Record<AbaExportacao, HTMLButtonElement | null>>({
    pdf: null,
    excel: null,
    backup: null,
  });

  const botoesAbas: AbaExportacao[] = ["pdf", "excel", "backup"];

  useEffect(() => {
    return () => repositorio.fechar();
  }, [repositorio]);

  useEffect(() => {
    if (!idProjeto) return;
    let ativo = true;
    const carregar = async () => {
      const [salva, brasaoSalvo] = await Promise.all([
        repositorio.obterPreferenciasExportacao(idProjeto).catch(() => null),
        repositorio.obterBrasao(idProjeto).catch(() => null),
      ]);
      if (!ativo) return;
      const projetoAtual = useArmazenamentoProjeto.getState().projetoAtivo;
      if (projetoAtual && projetoAtual.projeto.id === idProjeto) {
        setConfig(resolverConfiguracao(projetoAtual, salva));
      }
      setBrasao(brasaoSalvo);
      setPrefsCarregadas(true);
    };
    void carregar();
    return () => {
      ativo = false;
    };
  }, [idProjeto, repositorio]);

  useEffect(() => {
    let url: string | null = null;
    if (brasao) url = criarUrlBrasao(brasao.bytes);
    const timer = window.setTimeout(() => setUrlBrasao(url), 0);
    return () => {
      window.clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [brasao]);

  useEffect(() => {
    if (!idProjeto || !prefsCarregadas) return;
    const timer = window.setTimeout(() => {
      void repositorio.salvarPreferenciasExportacao(idProjeto, config).catch(() => undefined);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [config, idProjeto, prefsCarregadas, repositorio]);

  const configAdiada = useDeferredValue(config);
  const preparada = useMemo(() => {
    if (!projeto) return null;
    const idCenario = idCenarioAtivo ?? projeto.cenarios[0]?.id ?? "";
    return prepararExportacao(projeto, idCenario, configAdiada);
  }, [projeto, idCenarioAtivo, configAdiada]);

  const totalPaginas = preparada ? totalPaginasPdf(preparada) : 1;
  const paginaSegura = Math.min(paginaPdf, Math.max(0, totalPaginas - 1));

  if (!projeto || !preparada) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <p className="rounded-lg border border-borda bg-painel px-4 py-3 text-sm text-tinta-secundaria">
          Abra um projeto para exportar.
        </p>
      </div>
    );
  }

  const atualizarConfig = (mutador: (rascunho: ConfiguracaoExportacao) => void) => {
    setPronto(null);
    setConfig((anterior) => {
      const copia = structuredClone(anterior);
      mutador(copia);
      return copia;
    });
  };

  const idCenario = idCenarioAtivo ?? projeto.cenarios[0]?.id ?? "";

  async function gerarArquivoPdf(): Promise<File> {
    const dadosAtuais = prepararExportacao(projeto!, idCenario, config);
    const modulo = await import("../../servicos/exportacao/pdf");
    const fontes = await modulo.carregarFontesPdfLocais();
    const bytes = await modulo.gerarPdfExportacao(dadosAtuais, fontes, {
      brasaoPng: brasao ? new Uint8Array(brasao.bytes) : null,
      geradoEm: new Date(),
    });
    return new File([bytes as BlobPart], nomeArquivoPdf(dadosAtuais), { type: MIME_PDF });
  }

  async function gerarArquivoExcel(): Promise<File> {
    const dadosAtuais = prepararExportacao(projeto!, idCenario, config);
    const modulo = await import("../../servicos/exportacao/planilha");
    const bytes = await modulo.gerarPlanilhaExportacao(dadosAtuais);
    return new File([bytes as BlobPart], nomeArquivoExcel(dadosAtuais), { type: MIME_EXCEL });
  }

  async function executar(
    tipo: TipoOcupado,
    acao: () => Promise<void>,
  ): Promise<void> {
    if (ocupado) return;
    setOcupado(tipo);
    setPronto(null);
    limparAviso();
    try {
      await acao();
    } catch (falha) {
      avisar("erro", falha instanceof Error ? falha.message : "Não foi possível gerar o arquivo.");
    } finally {
      setOcupado(null);
    }
  }

  const baixarPdf = () =>
    executar("pdf", async () => {
      const arquivo = await gerarArquivoPdf();
      baixarArquivoParaDispositivo(arquivo);
      avisar("sucesso", `PDF salvo como ${arquivo.name}.`);
    });

  const baixarExcel = () =>
    executar("excel", async () => {
      const arquivo = await gerarArquivoExcel();
      baixarArquivoParaDispositivo(arquivo);
      avisar("sucesso", `Planilha salva como ${arquivo.name}.`);
    });

  const descreverCompartilhamento = (resultado: ResultadoCompartilhamento): string | null => {
    if (resultado.modo === "compartilhado") return "Arquivo enviado ao menu de compartilhamento.";
    if (resultado.modo !== "download") return null;
    return resultado.motivo === "nao_suportado"
      ? "Este dispositivo não compartilha arquivos. O arquivo foi baixado."
      : "Não foi possível compartilhar. O arquivo foi baixado.";
  };

  async function compartilhar(item: CompartilhamentoPronto, permiteNovoToque: boolean) {
    const resultado = await compartilharOuBaixar(item.arquivo, {
      titulo: item.titulo,
      texto: item.texto,
      permiteNovoToque,
    });
    if (resultado.modo === "aguarda_toque") {
      setPronto(item);
      return;
    }
    if (item.aba === "backup" && resultado.modo === "download") {
      await marcarBackupRealizado(item.arquivo.name);
    }
    const mensagem = descreverCompartilhamento(resultado);
    if (mensagem) avisar("sucesso", mensagem);
  }

  const compartilharPdf = () =>
    executar("compartilhar-pdf", async () => {
      await compartilhar(
        {
          aba: "pdf",
          arquivo: await gerarArquivoPdf(),
          titulo: `${ROTULOS_LAYOUT[config.pdf.layout]} — ${config.cabecalho.nomeEscola}`,
          texto: "Horário escolar gerado pelo GeraTable.",
        },
        true,
      );
    });

  const compartilharExcel = () =>
    executar("compartilhar-excel", async () => {
      await compartilhar(
        {
          aba: "excel",
          arquivo: await gerarArquivoExcel(),
          titulo: `Planilha de horários — ${config.cabecalho.nomeEscola}`,
          texto: "Planilha de horários gerada pelo GeraTable.",
        },
        true,
      );
    });

  /** O arquivo já existe: o menu abre dentro da validade deste toque. */
  const compartilharPronto = (item: CompartilhamentoPronto) =>
    executar(`compartilhar-${item.aba}`, () => compartilhar(item, false));

  async function salvarBackup(sempreBaixar: boolean) {
    if (!projeto) return;
    const resultado = await salvarProjetoGradeInteligente(projeto, { sempreBaixar });
    if (resultado.modo === "cancelado") return;
    await marcarBackupRealizado(resultado.nomeArquivo);
    avisar(
      "sucesso",
      resultado.modo === "handle"
        ? `Salvo em ${resultado.nomeArquivo}.`
        : `Backup baixado como ${resultado.nomeArquivo}.`,
    );
  }

  const acaoSalvarBackup = () =>
    executar("backup", async () => {
      await salvarBackup(false);
    });

  const acaoBaixarCopiaBackup = () =>
    executar("backup", async () => {
      await salvarBackup(true);
    });

  const compartilharBackup = () =>
    executar("compartilhar-backup", async () => {
      await compartilhar(
        {
          aba: "backup",
          arquivo: new File([serializarProjetoGrade(projeto)], nomeArquivoGrade(projeto), { type: MIME_BACKUP }),
          titulo: `Backup .grade.json — ${projeto.projeto.nomeEscola}`,
          texto: "Backup do projeto no GeraTable.",
        },
        true,
      );
    });

  const aoSelecionarBrasao = async (arquivo: File) => {
    await executar("brasao", async () => {
      const normalizado = await normalizarBrasao(arquivo);
      const registro = brasaoParaRegistro(idProjeto, normalizado, new Date().toISOString());
      await repositorio.salvarBrasao(registro);
      setBrasao(registro);
      avisar("sucesso", `Brasão ${registro.nomeArquivo} salvo somente neste dispositivo.`);
    });
  };

  const removerBrasao = () =>
    executar("brasao", async () => {
      await repositorio.removerBrasao(idProjeto);
      setBrasao(null);
      avisar("sucesso", "Brasão removido deste dispositivo.");
    });

  const selecionarAbaTeclado = (evento: KeyboardEvent<HTMLButtonElement>, indice: number) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    let proximo = indice;
    if (evento.key === "ArrowRight") proximo = (indice + 1) % botoesAbas.length;
    else if (evento.key === "ArrowLeft") proximo = (indice - 1 + botoesAbas.length) % botoesAbas.length;
    else if (evento.key === "Home") proximo = 0;
    else if (evento.key === "End") proximo = botoesAbas.length - 1;
    const valor = botoesAbas[proximo]!;
    setAba(valor);
    abasRef.current[valor]?.focus();
  };

  const { cabecalho, detalhes, filtros, pdf } = config;
  const filtrosAtivos = Object.values(filtros).filter((selecao) => selecao !== null).length;
  const filtrar = <C extends keyof FiltrosExportacao>(campo: C) => ({
    selecao: filtros[campo],
    aoMudar: (selecao: FiltrosExportacao[C]) => {
      setPaginaPdf(0);
      atualizarConfig((rascunho) => {
        rascunho.filtros[campo] = selecao;
      });
    },
  });
  const nomear = (lista: readonly { id: string; nome: string }[]) =>
    lista.map(({ id, nome }) => ({ valor: id, rotulo: nome }));
  const nomeTurno = new Map(projeto.calendario.turnos.map(({ id, nome }) => [id, nome]));
  const tiposDeSala = new Set(projeto.entidades.salas.map(({ tipo }) => tipo));

  const acao = {
    pdf: {
      rotulo: "Baixar PDF",
      Icone: Download,
      executar: baixarPdf,
      compartilhar: compartilhaPdf ? compartilharPdf : null,
    },
    excel: {
      rotulo: "Baixar Excel (.xlsx)",
      Icone: Download,
      executar: baixarExcel,
      compartilhar: compartilhaExcel ? compartilharExcel : null,
    },
    backup: {
      rotulo: "Salvar Backup (.grade.json)",
      Icone: Save,
      executar: acaoSalvarBackup,
      compartilhar: compartilhaBackup ? compartilharBackup : null,
    },
  }[aba];

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-2 sm:px-4">
      <CabecalhoPagina titulo="Central de Exportação" />

      {aviso}
      {!preparada.temResultado && aba !== "backup" ? (
        <p className="mb-3 flex items-start gap-2 rounded-md border border-atencao-texto/40 bg-atencao-fundo px-3 py-2 text-sm text-atencao-texto">
          <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
          Este cenário ainda não tem grade, e o arquivo sairá vazio.
        </p>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(340px,420px)_minmax(0,1fr)]">
        <section
          aria-label="Configurações de exportação"
          className="min-w-0 rounded-lg border border-borda bg-painel"
        >
          <div
            role="tablist"
            aria-label="Tipo de exportação"
            className="rolagem-fina m-3 flex gap-0.5 overflow-x-auto rounded-full bg-secundaria p-0.5 sm:mx-4"
          >
            {ABAS.map(({ valor, rotulo, Icone }, indice) => {
              const ativa = aba === valor;
              return (
                <button
                  key={valor}
                  ref={(elemento) => {
                    abasRef.current[valor] = elemento;
                  }}
                  id={`aba-exportacao-${valor}`}
                  type="button"
                  role="tab"
                  aria-selected={ativa}
                  aria-controls={`painel-exportacao-${valor}`}
                  tabIndex={ativa ? 0 : -1}
                  onClick={() => setAba(valor)}
                  onKeyDown={(evento) => selecionarAbaTeclado(evento, indice)}
                  className={
                    ativa
                      ? "inline-flex h-9 flex-auto shrink-0 items-center justify-center gap-1.5 rounded-full border border-borda bg-painel px-3 text-[13px] font-semibold text-tinta focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco toque:h-11"
                      : "inline-flex h-9 flex-auto shrink-0 items-center justify-center gap-1.5 rounded-full border border-transparent px-3 text-[13px] font-semibold text-tinta-secundaria hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco toque:h-11"
                  }
                >
                  <Icone aria-hidden="true" size={14} />
                  {rotulo}
                </button>
              );
            })}
          </div>

          <div
            id={`painel-exportacao-${aba}`}
            role="tabpanel"
            aria-labelledby={`aba-exportacao-${aba}`}
            className="flex flex-col gap-4 p-3 pt-1 sm:p-4 sm:pt-1"
          >
            {aba === "pdf" ? (
              <>
                <Campo id="exportacao-layout-pdf" rotulo="Layout">
                  <Seletor
                    id="exportacao-layout-pdf"
                    valor={pdf.layout}
                    aoMudarValor={(valor) => {
                      setPaginaPdf(0);
                      atualizarConfig((rascunho) => {
                        rascunho.pdf.layout = valor as LayoutPdf;
                      });
                    }}
                    opcoes={LAYOUTS_PDF.map((layout) => ({ valor: layout, rotulo: ROTULOS_LAYOUT[layout] }))}
                  />
                </Campo>
                {pdf.layout === "professores" ? (
                  <>
                    <Campo id="exportacao-professores-pagina" rotulo="Professores por página">
                      <Seletor
                        id="exportacao-professores-pagina"
                        valor={String(pdf.professoresPorPagina)}
                        aoMudarValor={(valor) => {
                          setPaginaPdf(0);
                          atualizarConfig((rascunho) => {
                            rascunho.pdf.professoresPorPagina = valor === "2" ? 2 : 1;
                          });
                        }}
                        opcoes={[
                          { valor: "1", rotulo: "1" },
                          { valor: "2", rotulo: "2, quando couberem" },
                        ]}
                      />
                    </Campo>
                    <Opcao
                      rotulo="Linha para assinatura"
                      marcado={pdf.incluirLinhaAssinatura}
                      aoMudarMarcado={(marcado) =>
                        atualizarConfig((rascunho) => {
                          rascunho.pdf.incluirLinhaAssinatura = marcado;
                        })
                      }
                    />
                  </>
                ) : null}
                {pdf.layout === "quadro_mestre" ? (
                  <Campo id="exportacao-formato-quadro" rotulo="Papel">
                    <Seletor
                      id="exportacao-formato-quadro"
                      valor={pdf.formatoQuadroMestre}
                      aoMudarValor={(valor) => {
                        setPaginaPdf(0);
                        atualizarConfig((rascunho) => {
                          rascunho.pdf.formatoQuadroMestre = valor === "a4" ? "a4" : "a3";
                        });
                      }}
                      opcoes={[
                        { valor: "a3", rotulo: "A3" },
                        { valor: "a4", rotulo: "A4, em mais páginas" },
                      ]}
                    />
                  </Campo>
                ) : null}
              </>
            ) : null}

            {aba === "excel" ? (
              <Opcao
                rotulo="Uma aba para cada turma e professor"
                marcado={config.excel.abasIndividuais}
                aoMudarMarcado={(marcado) =>
                  atualizarConfig((rascunho) => {
                    rascunho.excel.abasIndividuais = marcado;
                  })
                }
              />
            ) : null}

            {aba === "backup" ? (
              <div className="flex flex-col gap-1.5 text-sm text-tinta-secundaria">
                <p>Leva cadastros, regras, cenários e grades. O brasão e as opções de impressão ficam neste dispositivo.</p>
                <p className="break-words tabular-nums">
                  {edicoesSemBackup > 0 ? contar(edicoesSemBackup, "alteração", "alterações") : "Nenhuma alteração"} desde{" "}
                  {ultimoBackupNome ? <span className="font-medium text-tinta">{ultimoBackupNome}</span> : "o último backup"}.
                </p>
              </div>
            ) : (
              <Segmentado
                rotulo="Estilo de impressão"
                opcoes={ESTILOS}
                valor={config.estilo}
                aoMudar={(estilo) =>
                  atualizarConfig((rascunho) => {
                    rascunho.estilo = estilo;
                  })
                }
              />
            )}

            {aba === "excel" && detalhes.ocultarProfessores ? (
              <p className="text-[13px] text-atencao-texto">
                Os nomes dos professores, ocultos nas aulas, continuam nas abas deles, em “Resumo e Lotação” e em “Base
                Plana (Dados)”.
              </p>
            ) : null}

            {pronto?.aba === aba ? (
              <div role="status" className="flex flex-col gap-2 rounded-md border border-info-texto/40 bg-info-fundo p-3">
                <p className="break-words text-sm text-info-texto">
                  <strong>{pronto.arquivo.name}</strong> está pronto.
                </p>
                <Botao
                  variante="primario"
                  className="min-h-11"
                  onClick={() => void compartilharPronto(pronto)}
                  disabled={ocupado !== null}
                >
                  <Share2 aria-hidden="true" size={15} />
                  Escolher onde compartilhar
                </Botao>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Botao
                variante="primario"
                className="min-h-11 flex-1 sm:min-h-10"
                onClick={acao.executar}
                disabled={ocupado !== null}
              >
                <IconeDaAcao Icone={acao.Icone} ocupada={ocupado === aba} />
                {acao.rotulo}
              </Botao>
              {acao.compartilhar ? (
                <Botao className="min-h-11 sm:min-h-10" onClick={acao.compartilhar} disabled={ocupado !== null}>
                  <IconeDaAcao Icone={Share2} ocupada={ocupado === `compartilhar-${aba}`} />
                  Compartilhar
                </Botao>
              ) : null}
              {aba === "backup" && suportaFsa ? (
                <Botao
                  className="min-h-11 w-full sm:min-h-10"
                  onClick={acaoBaixarCopiaBackup}
                  disabled={ocupado !== null}
                >
                  <Download aria-hidden="true" size={15} />
                  Baixar cópia (.grade.json)
                </Botao>
              ) : null}
            </div>
            {aba === "backup" && !toque ? (
              <p className="text-[13px] text-tinta-auxiliar">Ctrl+S também salva o backup.</p>
            ) : null}

            {aba !== "backup" ? (
              <>
                <Recolhido titulo="O que aparece nas aulas">
                  <div className="px-4 py-2">
                    <Opcao
                      rotulo="Nome completo da disciplina"
                      marcado={detalhes.disciplina === "nome"}
                      aoMudarMarcado={(marcado) =>
                        atualizarConfig((rascunho) => {
                          rascunho.detalhes.disciplina = marcado ? "nome" : "sigla";
                        })
                      }
                    />
                    <Opcao
                      rotulo="Professores"
                      marcado={!detalhes.ocultarProfessores}
                      aoMudarMarcado={(marcado) =>
                        atualizarConfig((rascunho) => {
                          rascunho.detalhes.ocultarProfessores = !marcado;
                        })
                      }
                    />
                    <Opcao
                      rotulo="Sala"
                      marcado={detalhes.incluirSala}
                      aoMudarMarcado={(marcado) =>
                        atualizarConfig((rascunho) => {
                          rascunho.detalhes.incluirSala = marcado;
                        })
                      }
                    />
                  </div>
                </Recolhido>

                {aba === "pdf" ? (
                  <Recolhido titulo="Cabeçalho, brasão e rodapé">
                    <div className="flex flex-col gap-3 px-4 py-3">
                      <Campo id="exportacao-nome-escola" rotulo="Nome da escola">
                        <Entrada
                          id="exportacao-nome-escola"
                          value={cabecalho.nomeEscola}
                          maxLength={160}
                          onChange={(evento) =>
                            atualizarConfig((rascunho) => {
                              rascunho.cabecalho.nomeEscola = evento.target.value;
                            })
                          }
                        />
                      </Campo>
                      <Campo id="exportacao-ano-letivo" rotulo="Ano letivo">
                        <EntradaNumerica
                          id="exportacao-ano-letivo"
                          minimo={2000}
                          maximo={2100}
                          valor={cabecalho.anoLetivo}
                          aoMudarValor={(valor) =>
                            atualizarConfig((rascunho) => {
                              rascunho.cabecalho.anoLetivo = valor;
                            })
                          }
                        />
                      </Campo>
                      <Campo id="exportacao-vigencia" rotulo="Vigência (opcional)">
                        <Entrada
                          id="exportacao-vigencia"
                          value={cabecalho.subtituloVigencia}
                          maxLength={120}
                          placeholder="Ex.: Válido a partir de 02/02/2027"
                          onChange={(evento) =>
                            atualizarConfig((rascunho) => {
                              rascunho.cabecalho.subtituloVigencia = evento.target.value;
                            })
                          }
                        />
                      </Campo>
                      <div className="flex flex-wrap items-center gap-2">
                        {urlBrasao ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={urlBrasao}
                            alt=""
                            className="h-12 w-auto max-w-24 rounded-sm border border-borda bg-painel object-contain p-1"
                          />
                        ) : (
                          <span className="inline-flex size-12 items-center justify-center rounded-sm border border-dashed border-borda-controle text-tinta-auxiliar">
                            <ImageIcon aria-hidden="true" size={18} />
                          </span>
                        )}
                        <label
                          htmlFor={inputBrasaoId}
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-borda-controle bg-painel px-3.5 text-[13px] font-semibold text-tinta hover:bg-secundaria focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foco sm:min-h-9"
                        >
                          <Upload aria-hidden="true" size={14} />
                          {brasao ? "Trocar brasão" : "Enviar brasão"}
                          <input
                            id={inputBrasaoId}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            aria-describedby={`${inputBrasaoId}-ajuda`}
                            className="sr-only"
                            onChange={(evento) => {
                              const arquivo = evento.target.files?.[0];
                              evento.target.value = "";
                              if (arquivo) void aoSelecionarBrasao(arquivo);
                            }}
                          />
                        </label>
                        {brasao ? (
                          <Botao
                            variante="discreto"
                            tamanho="sm"
                            onClick={removerBrasao}
                            disabled={ocupado !== null}
                            aria-label="Remover brasão"
                          >
                            <Trash2 aria-hidden="true" size={14} />
                            Remover
                          </Botao>
                        ) : null}
                        <p id={`${inputBrasaoId}-ajuda`} className="w-full text-[13px] text-tinta-auxiliar">
                          PNG, JPEG ou WebP de até 2 MB
                        </p>
                      </div>
                      <Opcao
                        rotulo="Rodapé com data e número da página"
                        marcado={detalhes.incluirRodape}
                        aoMudarMarcado={(marcado) =>
                          atualizarConfig((rascunho) => {
                            rascunho.detalhes.incluirRodape = marcado;
                          })
                        }
                      />
                    </div>
                  </Recolhido>
                ) : null}

                <Recolhido titulo={filtrosAtivos > 0 ? `Filtros (${filtrosAtivos})` : "Filtros"}>
                  <div className="flex flex-col gap-3 px-4 py-3">
                    <Filtro
                      titulo="Turmas"
                      opcoes={projeto.entidades.turmas.map(({ id, nome, idTurno }) => ({
                        valor: id,
                        rotulo: nome,
                        ...(nomeTurno.size > 1 ? { detalhe: nomeTurno.get(idTurno) ?? idTurno } : {}),
                      }))}
                      {...filtrar("turmas")}
                    />
                    <Filtro titulo="Professores" opcoes={nomear(projeto.entidades.professores)} {...filtrar("professores")} />
                    <Filtro titulo="Salas" opcoes={nomear(projeto.entidades.salas)} {...filtrar("salas")} />
                    <Filtro titulo="Turnos" opcoes={nomear(projeto.calendario.turnos)} {...filtrar("turnos")} />
                    <Filtro
                      titulo="Tipos de espaço"
                      opcoes={TIPOS_SALA_EXPORTACAO.filter((tipo) => tiposDeSala.has(tipo)).map((tipo) => ({
                        valor: tipo,
                        rotulo: ROTULOS_TIPO_SALA[tipo],
                      }))}
                      {...filtrar("tiposSala")}
                    />
                  </div>
                </Recolhido>
              </>
            ) : null}
          </div>
        </section>

        {aba !== "backup" ? (
          <div className="min-w-0 lg:sticky lg:top-[calc(var(--altura-cabecalho)+0.75rem)]">
            {aba === "pdf" && totalPaginas > 1 ? (
              <div className="mb-2 flex items-center justify-center gap-1.5" role="group" aria-label="Páginas da prévia">
                <Botao
                  tamanho="sm"
                  onClick={() => setPaginaPdf(paginaSegura - 1)}
                  disabled={paginaSegura <= 0}
                  aria-label="Página anterior"
                >
                  <ChevronLeft aria-hidden="true" size={16} />
                </Botao>
                <span className="min-w-28 text-center text-[13px] font-medium tabular-nums text-tinta-secundaria">
                  Página {paginaSegura + 1} de {totalPaginas}
                </span>
                <Botao
                  tamanho="sm"
                  onClick={() => setPaginaPdf(paginaSegura + 1)}
                  disabled={paginaSegura >= totalPaginas - 1}
                  aria-label="Próxima página"
                >
                  <ChevronRight aria-hidden="true" size={16} />
                </Botao>
              </div>
            ) : null}
            <PreviaExportacao preparada={preparada} urlBrasao={urlBrasao} pagina={paginaSegura} aba={aba} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
