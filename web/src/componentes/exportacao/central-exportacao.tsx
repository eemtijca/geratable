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
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Filter,
  Image as ImageIcon,
  Loader2,
  Save,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import { useAviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Interruptor } from "../ui/interruptor";
import { useMidia } from "../ui/midia";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo } from "../ui/seletor-multiplo";
import { CabecalhoPagina } from "../shell-projeto";
import { contar } from "../../dominio/utilidades";
import { Etiqueta } from "../ui/etiqueta";
import {
  LAYOUTS_PDF,
  TIPOS_SALA_EXPORTACAO,
  filtrosTodos,
  resolverConfiguracao,
} from "../../dominio/exportacao/configuracao";
import { prepararExportacao } from "../../dominio/exportacao/preparacao";
import {
  ROTULOS_LAYOUT,
  ROTULOS_TIPO_SALA,
  type ConfiguracaoExportacao,
  type ExportacaoPreparada,
  type LayoutPdf,
  type TipoSalaExportacao,
} from "../../dominio/exportacao/tipos";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { criarRepositorioLocal } from "../../servicos/banco-local";
import {
  criarUrlBrasao,
  normalizarBrasao,
  brasaoParaRegistro,
} from "../../servicos/brasao-local";
import type { BrasaoArmazenado } from "../../dominio/exportacao/tipos";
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

const ABAS: { valor: AbaExportacao; rotulo: string; Icone: typeof FileText }[] = [
  { valor: "pdf", rotulo: "PDF", Icone: FileText },
  { valor: "excel", rotulo: "Excel", Icone: FileSpreadsheet },
  { valor: "backup", rotulo: "Backup .grade.json", Icone: FileJson },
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

function selecaoExibida(selecao: string[] | null, todos: string[]): string[] {
  return selecao ?? todos;
}

function normalizarSelecao(nova: string[], todos: string[]): string[] | null {
  if (nova.length === todos.length && todos.every((id) => nova.includes(id))) return null;
  return nova;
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

export function CentralExportacao() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idProjeto = projeto?.projeto.id ?? "";
  const idCenarioAtivo = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const edicoesSemBackup = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const ultimoBackupNome = useArmazenamentoProjeto((s) => s.ultimoBackupNome);
  const marcarBackupRealizado = useArmazenamentoProjeto((s) => s.marcarBackupRealizado);

  const repositorio = useMemo(() => criarRepositorioLocal(), []);
  const inputBrasaoId = useId();
  const idAjudaBrasao = useId();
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
          Abra um projeto para configurar a exportação local.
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
      avisar("erro", falha instanceof Error ? falha.message : "Não foi possível concluir a ação de exportação local.");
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
    if (resultado.modo === "compartilhado") return "Arquivo enviado ao menu de compartilhamento do dispositivo.";
    if (resultado.modo !== "download") return null;
    return resultado.motivo === "nao_suportado"
      ? "Compartilhamento indisponível neste dispositivo; o arquivo foi baixado localmente."
      : "Não foi possível compartilhar; o arquivo foi baixado localmente.";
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
          texto: "Horário escolar gerado localmente pelo GeraTable.",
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
          texto: "Pasta de trabalho gerada localmente pelo GeraTable.",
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
          texto: "Backup portátil do projeto GeraTable.",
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

  const idsTurmas = projeto.entidades.turmas.map((t) => t.id);
  const idsProfessores = projeto.entidades.professores.map((p) => p.id);
  const idsSalas = projeto.entidades.salas.map((s) => s.id);
  const idsTurnos = projeto.calendario.turnos.map((t) => t.id);
  const todosTipos = [...TIPOS_SALA_EXPORTACAO];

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

  const algumFiltroAtivo = Object.values(config.filtros).some((valor) => valor !== null);

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-2 sm:px-4">
      <div className="mb-4">
        <CabecalhoPagina
          titulo="Central de Exportação"
          descricao="PDFs vetoriais, planilha Excel com fórmulas e backup portátil gerados 100% neste dispositivo, sem enviar dados à VPS. Funciona também em modo avião após a primeira carga do aplicativo."
          acoes={
            <Etiqueta variante="marca" className="shrink-0">
              <CheckCircle2 aria-hidden="true" size={12} />
              Geração local, {contar(preparada.resumo.turmas, "turma", "turmas")} e{" "}
              {contar(preparada.resumo.alocacoes, "aula", "aulas")}
            </Etiqueta>
          }
        />
      </div>

      {aviso}
      {!preparada.temResultado ? (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-atencao-texto/40 bg-atencao-fundo px-3 py-2 text-xs text-atencao-texto">
          <AlertTriangle aria-hidden="true" size={15} className="mt-0.5 shrink-0" />
          <span>
            O cenário selecionado ainda não possui resultado de otimização. Os arquivos serão gerados com
            grades vazias e auditoria pendente; você pode editar a grade manualmente antes de exportar.
          </span>
        </div>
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

          <div className="flex flex-col gap-4 p-3 pt-1 sm:p-4 sm:pt-1">
            <div>
              <h2 className="text-xs font-semibold text-tinta-secundaria">
                Cabeçalho institucional
              </h2>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <Campo id="exportacao-nome-escola" rotulo="Nome da escola" className="sm:col-span-2">
                  <Entrada
                    id="exportacao-nome-escola"
                    value={config.cabecalho.nomeEscola}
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
                    valor={config.cabecalho.anoLetivo}
                    aoMudarValor={(valor) =>
                      atualizarConfig((rascunho) => {
                        rascunho.cabecalho.anoLetivo = valor;
                      })
                    }
                  />
                </Campo>
                <Campo id="exportacao-vigencia" rotulo="Subtítulo de vigência (opcional)">
                  <Entrada
                    id="exportacao-vigencia"
                    value={config.cabecalho.subtituloVigencia}
                    maxLength={120}
                    placeholder="Ex.: Válido a partir de 02/02/2027"
                    onChange={(evento) =>
                      atualizarConfig((rascunho) => {
                        rascunho.cabecalho.subtituloVigencia = evento.target.value;
                      })
                    }
                  />
                </Campo>
              </div>

              <div className="mt-3 rounded-md border border-borda bg-papel p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {urlBrasao ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={urlBrasao}
                      alt="Pré-visualização do brasão da escola"
                      className="h-12 w-auto max-w-24 rounded-sm border border-borda bg-painel object-contain p-1"
                    />
                  ) : (
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-sm border border-dashed border-borda-controle text-tinta-auxiliar">
                      <ImageIcon aria-hidden="true" size={18} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={inputBrasaoId}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-borda-controle bg-painel px-3.5 text-xs font-medium text-tinta hover:bg-secundaria focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foco sm:min-h-9"
                    >
                      <Upload aria-hidden="true" size={14} />
                      {brasao ? "Trocar brasão" : "Enviar brasão"}
                      <input
                        id={inputBrasaoId}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        aria-describedby={idAjudaBrasao}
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
                        className="ml-1"
                        onClick={removerBrasao}
                        disabled={ocupado !== null}
                        aria-label="Remover brasão da escola"
                      >
                        <Trash2 aria-hidden="true" size={14} />
                        Remover
                      </Botao>
                    ) : null}
                  </div>
                </div>
                <p id={idAjudaBrasao} className="mt-1.5 text-[11px] text-tinta-secundaria">
                  PNG, JPEG ou WebP até 2 MB. A imagem é normalizada para PNG de até 512 px e salva
                  exclusivamente no IndexedDB deste dispositivo; nunca entra no .grade.json nem é enviada à API.
                </p>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-tinta-secundaria">
                Estilo visual
              </h2>
              <div role="group" aria-label="Estilo de impressão" className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    { valor: "colorido" as const, rotulo: "Colorido Pastel", detalhe: "Disciplinas com pares auditados" },
                    { valor: "monocromatico" as const, rotulo: "Econômico P&B", detalhe: "Laser monocromático" },
                  ]
                ).map((opcao) => {
                  const ativo = config.estilo === opcao.valor;
                  return (
                    <button
                      key={opcao.valor}
                      type="button"
                      aria-pressed={ativo}
                      onClick={() =>
                        atualizarConfig((rascunho) => {
                          rascunho.estilo = opcao.valor;
                        })
                      }
                      className={
                        ativo
                          ? "flex min-h-14 flex-col items-start gap-0.5 rounded-md border border-marca bg-marca-tinta px-2.5 py-2 text-left text-xs text-marca-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                          : "flex min-h-14 flex-col items-start gap-0.5 rounded-md border border-borda-controle bg-painel px-2.5 py-2 text-left text-xs text-tinta hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                      }
                    >
                      <span className="font-semibold">{opcao.rotulo}</span>
                      <span className="text-[11px] opacity-80">{opcao.detalhe}</span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 grid gap-2.5">
                <label className="flex min-h-11 items-center justify-between gap-3 text-xs text-tinta">
                  <span>Usar nome completo da disciplina</span>
                  <Interruptor
                    marcado={config.detalhes.disciplina === "nome"}
                    aoMudarMarcado={(marcado) =>
                      atualizarConfig((rascunho) => {
                        rascunho.detalhes.disciplina = marcado ? "nome" : "sigla";
                      })
                    }
                    ariaLabel="Usar nome completo da disciplina"
                  />
                </label>
                <label className="flex min-h-11 items-center justify-between gap-3 text-xs text-tinta">
                  <span>Incluir nome da sala</span>
                  <Interruptor
                    marcado={config.detalhes.incluirSala}
                    aoMudarMarcado={(marcado) =>
                      atualizarConfig((rascunho) => {
                        rascunho.detalhes.incluirSala = marcado;
                      })
                    }
                    ariaLabel="Incluir nome da sala"
                  />
                </label>
                <div>
                  <label className="flex min-h-11 items-center justify-between gap-3 text-xs text-tinta">
                    <span>Ocultar nomes de professores</span>
                    <Interruptor
                      marcado={config.detalhes.ocultarProfessores}
                      aoMudarMarcado={(marcado) =>
                        atualizarConfig((rascunho) => {
                          rascunho.detalhes.ocultarProfessores = marcado;
                        })
                      }
                      ariaLabel="Ocultar nomes de professores nos PDFs e na pré-visualização"
                      ariaDescribedby="ajuda-ocultar-professores"
                    />
                  </label>
                  <p id="ajuda-ocultar-professores" className="text-[11px] leading-snug text-tinta-secundaria">
                    Aplica-se à pré-visualização e aos layouts PDF. As abas técnicas do Excel{" "}
                    <strong>Base Plana (Dados)</strong> e <strong>Resumo e Lotação</strong> preservam os docentes
                    completos para manter fórmulas e auditoria íntegras.
                  </p>
                </div>
                <label className="flex min-h-11 items-center justify-between gap-3 text-xs text-tinta">
                  <span>Incluir rodapé institucional</span>
                  <Interruptor
                    marcado={config.detalhes.incluirRodape}
                    aoMudarMarcado={(marcado) =>
                      atualizarConfig((rascunho) => {
                        rascunho.detalhes.incluirRodape = marcado;
                      })
                    }
                    ariaLabel="Incluir rodapé institucional"
                  />
                </label>
              </div>
            </div>

            <details className="rounded-md border border-borda bg-papel">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold text-tinta marker:content-none">
                <span className="inline-flex items-center gap-1.5">
                  <Filter aria-hidden="true" size={14} />
                  Filtros de entidades
                  {algumFiltroAtivo ? (
                    <Etiqueta variante="atencao" className="ml-1">
                      ativos
                    </Etiqueta>
                  ) : null}
                </span>
                <span className="text-[11px] font-normal text-tinta-secundaria">
                  {preparada.resumo.turmas} turma(s) · {preparada.resumo.professores} docente(s)
                </span>
              </summary>
              <div className="flex flex-col gap-3 border-t border-borda p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-tinta-secundaria">
                    Os filtros valem para pré-visualização, PDF e Excel.
                  </p>
                  <Botao
                    variante="discreto"
                    tamanho="sm"
                    onClick={() =>
                      atualizarConfig((rascunho) => {
                        rascunho.filtros = filtrosTodos();
                      })
                    }
                    disabled={!algumFiltroAtivo}
                  >
                    Limpar filtros
                  </Botao>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-tinta-secundaria">Turmas</p>
                    <button
                      type="button"
                      className="text-[11px] font-medium text-marca-texto underline underline-offset-2 toque:-mr-2 toque:min-h-10 toque:px-2 toque:text-xs"
                      onClick={() =>
                        atualizarConfig((rascunho) => {
                          rascunho.filtros.turmas = null;
                        })
                      }
                    >
                      Todas
                    </button>
                  </div>
                  <SeletorMultiplo
                    id="filtro-turmas"
                    ariaLabel="Filtrar turmas"
                    opcoes={projeto.entidades.turmas.map((turma) => ({
                      valor: turma.id,
                      rotulo: turma.nome,
                      detalhe: projeto.calendario.turnos.find((t) => t.id === turma.idTurno)?.nome ?? turma.idTurno,
                    }))}
                    selecionados={selecaoExibida(config.filtros.turmas, idsTurmas)}
                    aoMudarSelecionados={(nova) =>
                      atualizarConfig((rascunho) => {
                        rascunho.filtros.turmas = normalizarSelecao(nova, idsTurmas);
                      })
                    }
                    maxAltura="max-h-36"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-tinta-secundaria">Professores</p>
                    <button
                      type="button"
                      className="text-[11px] font-medium text-marca-texto underline underline-offset-2 toque:-mr-2 toque:min-h-10 toque:px-2 toque:text-xs"
                      onClick={() =>
                        atualizarConfig((rascunho) => {
                          rascunho.filtros.professores = null;
                        })
                      }
                    >
                      Todos
                    </button>
                  </div>
                  <SeletorMultiplo
                    id="filtro-professores"
                    ariaLabel="Filtrar professores"
                    opcoes={projeto.entidades.professores.map((professor) => ({
                      valor: professor.id,
                      rotulo: professor.nome,
                    }))}
                    selecionados={selecaoExibida(config.filtros.professores, idsProfessores)}
                    aoMudarSelecionados={(nova) =>
                      atualizarConfig((rascunho) => {
                        rascunho.filtros.professores = normalizarSelecao(nova, idsProfessores);
                      })
                    }
                    maxAltura="max-h-36"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-tinta-secundaria">Salas e espaços</p>
                    <button
                      type="button"
                      className="text-[11px] font-medium text-marca-texto underline underline-offset-2 toque:-mr-2 toque:min-h-10 toque:px-2 toque:text-xs"
                      onClick={() =>
                        atualizarConfig((rascunho) => {
                          rascunho.filtros.salas = null;
                        })
                      }
                    >
                      Todas
                    </button>
                  </div>
                  <SeletorMultiplo
                    id="filtro-salas"
                    ariaLabel="Filtrar salas"
                    opcoes={projeto.entidades.salas.map((sala) => ({
                      valor: sala.id,
                      rotulo: sala.nome,
                      detalhe: ROTULOS_TIPO_SALA[sala.tipo as TipoSalaExportacao] ?? sala.tipo,
                    }))}
                    selecionados={selecaoExibida(config.filtros.salas, idsSalas)}
                    aoMudarSelecionados={(nova) =>
                      atualizarConfig((rascunho) => {
                        rascunho.filtros.salas = normalizarSelecao(nova, idsSalas);
                      })
                    }
                    maxAltura="max-h-36"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-tinta-secundaria">Turnos</p>
                    <button
                      type="button"
                      className="text-[11px] font-medium text-marca-texto underline underline-offset-2 toque:-mr-2 toque:min-h-10 toque:px-2 toque:text-xs"
                      onClick={() =>
                        atualizarConfig((rascunho) => {
                          rascunho.filtros.turnos = null;
                        })
                      }
                    >
                      Todos
                    </button>
                  </div>
                  <ul className="divide-y divide-borda rounded-lg border border-borda bg-painel">
                    {projeto.calendario.turnos.map((turno) => {
                      const selecionados = selecaoExibida(config.filtros.turnos, idsTurnos);
                      const marcado = selecionados.includes(turno.id);
                      return (
                        <li key={turno.id}>
                          <label className="flex min-h-10 cursor-pointer items-center gap-2 px-2.5 text-xs text-tinta toque:min-h-11">
                            <input
                              type="checkbox"
                              checked={marcado}
                              onChange={() =>
                                atualizarConfig((rascunho) => {
                                  const atuais = selecaoExibida(rascunho.filtros.turnos, idsTurnos);
                                  const nova = marcado
                                    ? atuais.filter((id) => id !== turno.id)
                                    : [...atuais, turno.id];
                                  rascunho.filtros.turnos = normalizarSelecao(nova, idsTurnos);
                                })
                              }
                              className="size-4 accent-[#008241]"
                            />
                            {turno.nome}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <fieldset>
                  <legend className="mb-1 text-[11px] font-semibold text-tinta-secundaria">Tipos de espaço</legend>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {todosTipos.map((tipo) => {
                      const selecionados = config.filtros.tiposSala ?? todosTipos;
                      const marcado = selecionados.includes(tipo);
                      return (
                        <label key={tipo} className="flex min-h-10 cursor-pointer items-center gap-1.5 text-xs text-tinta toque:min-h-11">
                          <input
                            type="checkbox"
                            checked={marcado}
                            onChange={() =>
                              atualizarConfig((rascunho) => {
                                const atuais = rascunho.filtros.tiposSala ?? [...todosTipos];
                                const nova = marcado
                                  ? atuais.filter((item) => item !== tipo)
                                  : [...atuais, tipo];
                                rascunho.filtros.tiposSala =
                                  nova.length === todosTipos.length ? null : nova;
                              })
                            }
                            className="size-4 accent-[#008241]"
                          />
                          {ROTULOS_TIPO_SALA[tipo]}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            </details>

            <div
              id={`painel-exportacao-${aba}`}
              role="tabpanel"
              aria-labelledby={`aba-exportacao-${aba}`}
              className="flex flex-col gap-3 border-t border-borda pt-4"
            >
              {pronto?.aba === aba ? (
                <div role="status" className="flex flex-col gap-2 rounded-md border border-info-texto/40 bg-info-fundo p-2.5">
                  <p className="text-xs text-info-texto">
                    <strong>{pronto.arquivo.name}</strong> está pronto. Toque para escolher o aplicativo.
                  </p>
                  <Botao
                    variante="primario"
                    className="min-h-11"
                    onClick={() => void compartilharPronto(pronto)}
                    disabled={ocupado !== null}
                  >
                    <Share2 aria-hidden="true" size={15} />
                    Abrir menu de compartilhamento
                  </Botao>
                </div>
              ) : null}
              {aba === "pdf" ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Campo id="exportacao-layout-pdf" rotulo="Layout do PDF" className="sm:col-span-2">
                      <Seletor
                        id="exportacao-layout-pdf"
                        valor={config.pdf.layout}
                        aoMudarValor={(valor) => {
                          setPaginaPdf(0);
                          atualizarConfig((rascunho) => {
                            rascunho.pdf.layout = valor as LayoutPdf;
                          });
                        }}
                        opcoes={LAYOUTS_PDF.map((layout) => ({
                          valor: layout,
                          rotulo: ROTULOS_LAYOUT[layout],
                        }))}
                      />
                    </Campo>
                    {config.pdf.layout === "professores" ? (
                      <>
                        <Campo id="exportacao-professores-pagina" rotulo="Professores por página">
                          <Seletor
                            id="exportacao-professores-pagina"
                            valor={String(config.pdf.professoresPorPagina)}
                            aoMudarValor={(valor) =>
                              atualizarConfig((rascunho) => {
                                rascunho.pdf.professoresPorPagina = valor === "2" ? 2 : 1;
                              })
                            }
                            opcoes={[
                              { valor: "1", rotulo: "1 docente por página" },
                              { valor: "2", rotulo: "Até 2 docentes por página" },
                            ]}
                          />
                        </Campo>
                        <label className="flex min-h-11 items-center justify-between gap-3 self-end text-xs text-tinta">
                          <span>Incluir ciência / assinatura</span>
                          <Interruptor
                            marcado={config.pdf.incluirLinhaAssinatura}
                            aoMudarMarcado={(marcado) =>
                              atualizarConfig((rascunho) => {
                                rascunho.pdf.incluirLinhaAssinatura = marcado;
                              })
                            }
                            ariaLabel="Incluir linha de ciência e assinatura do docente"
                          />
                        </label>
                      </>
                    ) : null}
                    {config.pdf.layout === "quadro_mestre" ? (
                      <Campo id="exportacao-formato-quadro" rotulo="Formato do Quadro Mestre" className="sm:col-span-2">
                        <Seletor
                          id="exportacao-formato-quadro"
                          valor={config.pdf.formatoQuadroMestre}
                          aoMudarValor={(valor) => {
                            setPaginaPdf(0);
                            atualizarConfig((rascunho) => {
                              rascunho.pdf.formatoQuadroMestre = valor === "a4" ? "a4" : "a3";
                            });
                          }}
                          opcoes={[
                            { valor: "a3", rotulo: "A3 Paisagem (padrão para a coordenação)" },
                            { valor: "a4", rotulo: "A4 Paisagem por turno (continua se necessário)" },
                          ]}
                        />
                      </Campo>
                    ) : null}
                  </div>
                  <p className="rounded-md border border-borda bg-papel px-2.5 py-2 text-[11px] text-tinta-secundaria">
                    {ROTULOS_LAYOUT[config.pdf.layout]} · {preparada.resumo.turmas} turma(s) e{" "}
                    {preparada.resumo.professores} docente(s) no filtro · {totalPaginas} página(s) na
                    pré-visualização. PDFs vetoriais com Public Sans embutida e brasão opcional.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Botao
                      variante="primario"
                      className="min-h-11 flex-1 sm:min-h-10"
                      onClick={baixarPdf}
                      disabled={ocupado !== null}
                    >
                      {ocupado === "pdf" ? (
                        <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                      ) : (
                        <Download aria-hidden="true" size={15} />
                      )}
                      Baixar PDF
                    </Botao>
                    {compartilhaPdf ? (
                      <Botao
                        variante="secundario"
                        className="min-h-11 sm:min-h-10"
                        onClick={compartilharPdf}
                        disabled={ocupado !== null}
                      >
                        {ocupado === "compartilhar-pdf" ? (
                          <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                        ) : (
                          <Share2 aria-hidden="true" size={15} />
                        )}
                        Compartilhar
                      </Botao>
                    ) : null}
                  </div>
                </>
              ) : null}

              {aba === "excel" ? (
                <>
                  <label className="flex min-h-11 items-start justify-between gap-3 rounded-md border border-borda bg-papel px-2.5 py-2 text-xs text-tinta">
                    <span>
                      <span className="block font-semibold">Uma aba por turma e por professor</span>
                      <span className="mt-0.5 block text-[11px] text-tinta-secundaria">
                        Recomendado para escolas menores; desligado, as grades ficam empilhadas nas abas Turmas e
                        Professores com quebras de página entre cada entidade.
                      </span>
                    </span>
                    <Interruptor
                      marcado={config.excel.abasIndividuais}
                      aoMudarMarcado={(marcado) =>
                        atualizarConfig((rascunho) => {
                          rascunho.excel.abasIndividuais = marcado;
                        })
                      }
                      ariaLabel="Gerar uma aba individual por turma e por professor"
                    />
                  </label>
                  <p className="rounded-md border border-borda bg-papel px-2.5 py-2 text-[11px] text-tinta-secundaria">
                    Abas: Resumo e Lotação (fórmulas COUNTIF/SUM), Quadro Geral por turno, Turmas, Professores,
                    Salas e Recursos e Base Plana (Dados) sem células mescladas. A ocultação de professores não
                    altera as abas técnicas do Excel.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Botao
                      variante="primario"
                      className="min-h-11 flex-1 sm:min-h-10"
                      onClick={baixarExcel}
                      disabled={ocupado !== null}
                    >
                      {ocupado === "excel" ? (
                        <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                      ) : (
                        <Download aria-hidden="true" size={15} />
                      )}
                      Baixar Excel (.xlsx)
                    </Botao>
                    {compartilhaExcel ? (
                      <Botao
                        variante="secundario"
                        className="min-h-11 sm:min-h-10"
                        onClick={compartilharExcel}
                        disabled={ocupado !== null}
                      >
                        {ocupado === "compartilhar-excel" ? (
                          <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                        ) : (
                          <Share2 aria-hidden="true" size={15} />
                        )}
                        Compartilhar
                      </Botao>
                    ) : null}
                  </div>
                </>
              ) : null}

              {aba === "backup" ? (
                <>
                  <div className="rounded-md border border-borda bg-papel px-2.5 py-2 text-xs text-tinta-secundaria">
                    <p>
                      <strong className="text-tinta">Alterações desde o último backup:</strong>{" "}
                      <span className="tabular-nums">{edicoesSemBackup}</span>
                      {ultimoBackupNome ? (
                        <>
                          {" "}
                          · último arquivo: <span className="font-medium text-tinta">{ultimoBackupNome}</span>
                        </>
                      ) : null}
                    </p>
                    <p className="mt-1 text-[11px]">
                      {suportaFsa
                        ? "Neste navegador, Ctrl+S ou Cmd+S grava diretamente no arquivo .grade.json autorizado nesta sessão. Sem permissão de arquivo, o GeraTable baixa uma cópia."
                        : toque
                          ? "Neste navegador, o backup é baixado como arquivo .grade.json. Guarde uma cópia fora do aparelho."
                          : "Neste navegador, o backup é baixado como arquivo .grade.json; o atalho Ctrl+S ou Cmd+S também funciona."}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Botao
                      variante="primario"
                      className="min-h-11 flex-1 sm:min-h-10"
                      onClick={acaoSalvarBackup}
                      disabled={ocupado !== null}
                    >
                      {ocupado === "backup" ? (
                        <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                      ) : (
                        <Save aria-hidden="true" size={15} />
                      )}
                      Salvar Backup (.grade.json)
                    </Botao>
                    {compartilhaBackup ? (
                      <Botao
                        variante="secundario"
                        className="min-h-11 sm:min-h-10"
                        onClick={compartilharBackup}
                        disabled={ocupado !== null}
                      >
                        {ocupado === "compartilhar-backup" ? (
                          <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                        ) : (
                          <Share2 aria-hidden="true" size={15} />
                        )}
                        Compartilhar
                      </Botao>
                    ) : null}
                  </div>
                  <Botao
                    variante="secundario"
                    className="min-h-11 w-full sm:min-h-10"
                    onClick={acaoBaixarCopiaBackup}
                    disabled={ocupado !== null}
                  >
                    <Download aria-hidden="true" size={15} />
                    Baixar cópia (.grade.json)
                  </Botao>
                </>
              ) : null}
            </div>
          </div>
        </section>

        <aside
          className="min-w-0 lg:sticky lg:top-[calc(var(--altura-cabecalho)+0.75rem)]"
          aria-label="Pré-visualização e ações de exportação"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-borda bg-painel px-2.5 py-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-tinta">
                {aba === "pdf"
                  ? ROTULOS_LAYOUT[config.pdf.layout]
                  : aba === "excel"
                    ? "Pré-visualização da pasta de trabalho"
                    : "Pré-visualização do backup"}
              </p>
              <p className="text-[11px] text-tinta-secundaria">
                {config.estilo === "monocromatico" ? "Modo Econômico P&B" : "Colorido Pastel"} · atualização ao
                vivo
              </p>
            </div>
            {aba === "pdf" ? (
              <div className="flex items-center gap-1.5" role="group" aria-label="Navegação de páginas da prévia">
                <Botao
                  variante="secundario"
                  tamanho="sm"
                  className="min-h-10"
                  onClick={() => setPaginaPdf(Math.max(0, paginaSegura - 1))}
                  disabled={paginaSegura <= 0}
                  aria-label="Página anterior"
                >
                  Anterior
                </Botao>
                <span className="min-w-24 text-center text-[11px] font-medium tabular-nums text-tinta-secundaria">
                  Página {paginaSegura + 1} de {totalPaginas}
                </span>
                <Botao
                  variante="secundario"
                  tamanho="sm"
                  className="min-h-10"
                  onClick={() => setPaginaPdf(Math.min(totalPaginas - 1, paginaSegura + 1))}
                  disabled={paginaSegura >= totalPaginas - 1}
                  aria-label="Próxima página"
                >
                  Próxima
                </Botao>
              </div>
            ) : null}
          </div>
          <PreviaExportacao
            preparada={preparada}
            urlBrasao={urlBrasao}
            pagina={paginaSegura}
            aba={aba}
          />
        </aside>
      </div>
    </div>
  );
}
