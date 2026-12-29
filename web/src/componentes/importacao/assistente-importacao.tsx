"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Upload,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import { MarcaGeraTable } from "../marca";
import { useAviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Etiqueta } from "../ui/etiqueta";
import { Aba, Abas, AbasLista, PainelAba } from "../ui/abas";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Seletor } from "../ui/seletor";
import { Interruptor } from "../ui/interruptor";
import { useMidia } from "../ui/midia";
import {
  CabecalhoTabela,
  CelulaCabecalho,
  CelulaTabela,
  ContainerTabela,
  LinhaTabela,
} from "../ui/tabela";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { criarProjetoMinimo } from "../../dominio/modelos";
import { lerCsv } from "../../dominio/importacao/codificacao";
import { camposDisponiveis } from "../../dominio/importacao/sinonimos";
import {
  aplicarMesclagem,
  detectarMapeamentos,
  executarDryRun,
} from "../../dominio/importacao/analise";
import type {
  ArquivoImportacao,
  LinhaAnalisada,
  MapeamentoAba,
  ModoMesclagem,
  ResultadoDryRun,
  ResumoMesclagem,
} from "../../dominio/importacao/tipos";
import { baixarPlanilhaXlsx } from "../../servicos/arquivo-grade";
import type { ProjetoGrade } from "../../contratos/projetoGrade";

// O seletor de arquivos do Android filtra pelo tipo MIME e registra .csv como
// text/comma-separated-values; só com a extensão, a planilha aparece desabilitada na lista.
const TIPOS_ACEITOS = [
  ".csv",
  "text/csv",
  "text/comma-separated-values",
  ".xlsx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

const PASSOS = [
  { numero: 1, titulo: "Origem e modelo" },
  { numero: 2, titulo: "Mapeamento de colunas" },
  { numero: 3, titulo: "Pré-validação e correção" },
  { numero: 4, titulo: "Mesclagem e segurança" },
] as const;

const MODOS: { valor: ModoMesclagem; rotulo: string; descricao: string }[] = [
  {
    valor: "adicionar",
    rotulo: "Adicionar apenas novos",
    descricao: "Insere entidades e eventos que ainda não existem; registros já presentes no projeto são preservados.",
  },
  {
    valor: "atualizar",
    rotulo: "Atualizar existentes",
    descricao: "Atualiza registros correspondentes e adiciona os novos, mantendo identificadores e referências existentes.",
  },
  {
    valor: "substituir",
    rotulo: "Substituir categoria",
    descricao: "Substitui as coleções das categorias presentes no arquivo. A integridade final é validada antes de gravar.",
  },
];

function valoresLegiveis(dados: Record<string, string | string[]>): string {
  return Object.entries(dados)
    .filter(([chave]) => !chave.startsWith("id"))
    .map(([chave, valor]) => `${chave}: ${Array.isArray(valor) ? valor.join("; ") : valor}`)
    .join(" · ");
}

function EditorLinhaErro({
  linha,
  mapeamento,
  aoAplicar,
}: {
  linha: LinhaAnalisada;
  mapeamento: MapeamentoAba;
  aoAplicar: (valoresPorIndiceColuna: Record<number, string>) => void;
}) {
  const colunasMapeadas = mapeamento.colunas;
  const [valores, setValores] = useState<Record<number, string>>(() => {
    const inicial: Record<number, string> = {};
    colunasMapeadas.forEach((col, posicao) => {
      inicial[col.indice] = linha.valores[posicao] ?? "";
    });
    return inicial;
  });
  const rotulos = new Map(camposDisponiveis(mapeamento.categoria).map((c) => [c.campo, c.rotulo]));
  return (
    <div className="mt-2 grid gap-2 rounded-md border border-borda bg-papel p-2 sm:grid-cols-2 lg:grid-cols-3">
      {colunasMapeadas.map((col) => {
        if (!col.campo) return null;
        const id = `corrigir-${linha.id}-${col.indice}`.replace(/[^a-zA-Z0-9-]/g, "-");
        return (
          <div key={col.indice} className="min-w-0">
            <label htmlFor={id} className="mb-0.5 block text-[11px] font-semibold text-tinta-secundaria">
              {rotulos.get(col.campo) ?? col.cabecalho}
            </label>
            <Entrada
              id={id}
              value={valores[col.indice] ?? ""}
              onChange={(e) => setValores({ ...valores, [col.indice]: e.target.value })}
              className="h-8 px-2 text-xs"
            />
          </div>
        );
      })}
      <div className="flex items-end sm:col-span-2 lg:col-span-3">
        <Botao variante="primario" tamanho="sm" onClick={() => aoAplicar(valores)}>
          Aplicar correção
        </Botao>
      </div>
    </div>
  );
}

/**
 * Ações da etapa, presas à base da tela no toque. A altura muda com o motivo do bloqueio, e o convite de
 * atualização e os avisos se apoiam em `--altura-nav` para não cobrir nenhum dos dois.
 */
function BarraDaEtapa({ children }: { children: ReactNode }) {
  const barraRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const barra = barraRef.current;
    if (!barra) return;
    const raiz = document.documentElement;
    const observador = new ResizeObserver(() => {
      const fixa = getComputedStyle(barra).position === "sticky";
      raiz.style.setProperty("--altura-nav", `${fixa ? barra.offsetHeight : 0}px`);
    });
    observador.observe(barra);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty("--altura-nav");
    };
  }, []);
  return (
    <div
      ref={barraRef}
      className="flex flex-wrap justify-between gap-2 toque:sticky toque:bottom-0 toque:z-20 toque:-mx-4 toque:border-t toque:border-borda toque:bg-painel toque:px-4 toque:py-2.5"
    >
      {children}
    </div>
  );
}

export function AssistenteImportacao() {
  const router = useRouter();
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projetos = useArmazenamentoProjeto((s) => s.projetos);
  const [passo, setPasso] = useState<1 | 2 | 3 | 4>(1);
  const [alvo, setAlvo] = useState("novo");
  const [nomeNovo, setNomeNovo] = useState("Minha escola");
  const [anoNovo, setAnoNovo] = useState(() => new Date().getFullYear());
  const [projetoExistente, setProjetoExistente] = useState<ProjetoGrade | null>(null);
  const [arquivo, setArquivo] = useState<ArquivoImportacao | null>(null);
  const [abasSelecionadas, setAbasSelecionadas] = useState<string[]>([]);
  const [mapeamentos, setMapeamentos] = useState<MapeamentoAba[]>([]);
  const [dryRun, setDryRun] = useState<ResultadoDryRun | null>(null);
  const [decisoes, setDecisoes] = useState<Record<string, "vincular" | "criar">>({});
  const [ignorarErros, setIgnorarErros] = useState(false);
  const [abaResumo, setAbaResumo] = useState<"prontas" | "ajustes" | "erros">("prontas");
  const [modo, setModo] = useState<ModoMesclagem>("substituir");
  const { aviso, avisar, limparAviso } = useAviso("mb-4 toque:mb-0");
  const [ocupado, setOcupado] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [resumoAplicado, setResumoAplicado] = useState<{
    resumo: ResumoMesclagem;
    projetoId: string;
    novo: boolean;
    desfeito: boolean;
  } | null>(null);
  const inputArquivo = useRef<HTMLInputElement | null>(null);
  const etapas = useRef<HTMLOListElement | null>(null);
  const passoVisto = useRef(passo);
  const toque = useMidia("(pointer: coarse)");

  // O botão de avançar fica no fim da etapa: a seguinte precisa abrir do começo, não do rodapé.
  useEffect(() => {
    if (passoVisto.current === passo) return;
    passoVisto.current = passo;
    etapas.current?.scrollIntoView({ block: "start" });
    etapas.current?.focus({ preventScroll: true });
  }, [passo]);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

  useEffect(() => {
    if (alvo === "novo") return;
    let cancelado = false;
    void useArmazenamentoProjeto
      .getState()
      .obterProjetoLocal(alvo)
      .then((projeto) => {
        if (!cancelado) setProjetoExistente(projeto);
      });
    return () => {
      cancelado = true;
    };
  }, [alvo]);

  const projetoDestino = useMemo<ProjetoGrade | null>(() => {
    if (alvo === "novo") return criarProjetoMinimo(nomeNovo || "Minha escola", anoNovo);
    return projetoExistente;
  }, [alvo, nomeNovo, anoNovo, projetoExistente]);

  const arquivoFiltrado = useMemo<ArquivoImportacao | null>(() => {
    if (!arquivo) return null;
    return { ...arquivo, abas: arquivo.abas.filter((aba) => abasSelecionadas.includes(aba.nome)) };
  }, [arquivo, abasSelecionadas]);

  if (!carregado) {
    return (
      <div className="min-h-dvh bg-papel">
        <main id="conteudo-principal" className="mx-auto max-w-4xl px-4 py-8" role="status">
          Carregando projetos locais…
        </main>
      </div>
    );
  }

  const lerArquivo = async (file: File) => {
    limparAviso();
    setResumoAplicado(null);
    setOcupado(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const nome = file.name.toLowerCase();
      let lido: ArquivoImportacao;
      if (nome.endsWith(".xlsx")) {
        const moduloPlanilha = await import("../../dominio/importacao/planilha");
        lido = await moduloPlanilha.lerXlsx(bytes, file.name);
      } else if (nome.endsWith(".csv")) {
        lido = lerCsv(bytes, file.name);
      } else {
        throw new Error("Formato não suportado. Envie um arquivo .csv ou .xlsx.");
      }
      if (lido.abas.length === 0 || lido.abas.every((a) => a.cabecalhos.length === 0)) {
        throw new Error("O arquivo não contém abas com cabeçalhos reconhecíveis.");
      }
      setArquivo(lido);
      setAbasSelecionadas(lido.abas.map((a) => a.nome));
      setMapeamentos(detectarMapeamentos(lido));
      setDryRun(null);
      setDecisoes({});
      setIgnorarErros(false);
    } catch (e) {
      setArquivo(null);
      avisar("erro", e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    } finally {
      setOcupado(false);
      if (inputArquivo.current) inputArquivo.current.value = "";
    }
  };

  const baixarModelo = async () => {
    limparAviso();
    setOcupado(true);
    try {
      const moduloPlanilha = await import("../../dominio/importacao/planilha");
      const bytes = await moduloPlanilha.gerarPlanilhaModeloXlsx();
      baixarPlanilhaXlsx(bytes);
      avisar(
        "sucesso",
        "Planilha modelo (.xlsx) gerada com as abas Disciplinas, Salas, Turmas, Professores, Matriz e Exemplos.",
      );
    } catch (e) {
      avisar("erro", e instanceof Error ? e.message : "Falha ao gerar a planilha modelo.");
    } finally {
      setOcupado(false);
    }
  };

  const recalcularDryRun = (
    arquivoAtual: ArquivoImportacao,
    mapeamentosAtuais: MapeamentoAba[],
    projetoBase: ProjetoGrade,
  ) => {
    const selecionadas = arquivoAtual.abas.filter((a) => abasSelecionadas.includes(a.nome));
    const resultado = executarDryRun(projetoBase, { ...arquivoAtual, abas: selecionadas }, mapeamentosAtuais);
    setDryRun(resultado);
    if (resultado.resumo.erros > 0) setAbaResumo("erros");
    else if (resultado.resumo.ajustes > 0) setAbaResumo("ajustes");
    else setAbaResumo("prontas");
    return resultado;
  };

  const avancarPasso1 = () => {
    if (!arquivo || !arquivoFiltrado) return;
    if (abasSelecionadas.length === 0) {
      avisar("erro", "Selecione ao menos uma aba para importar.");
      return;
    }
    if (!projetoDestino) {
      avisar("erro", "Selecione um projeto de destino válido.");
      return;
    }
    if (alvo === "novo" && !nomeNovo.trim()) {
      avisar("erro", "Informe o nome da escola para o novo projeto.");
      return;
    }
    const mapa = detectarMapeamentos(arquivoFiltrado);
    setMapeamentos(mapa);
    limparAviso();
    setPasso(2);
  };

  const avancarPasso2 = () => {
    if (!arquivo || !arquivoFiltrado || !projetoDestino) return;
    if (mapeamentos.every((m) => m.categoria === "Exemplos" || m.colunas.every((c) => c.campo === null))) {
      avisar("erro", "Mapeie ao menos uma coluna para continuar.");
      return;
    }
    const resultado = recalcularDryRun(arquivo, mapeamentos, projetoDestino);
    void resultado;
    setDecisoes({});
    limparAviso();
    setPasso(3);
  };

  const atualizarCelulaArquivo = (
    linha: LinhaAnalisada,
    valoresPorIndiceColuna: Record<number, string>,
  ) => {
    if (!arquivo || !projetoDestino) return;
    const copia = structuredClone(arquivo);
    const aba = copia.abas.find((a) => a.nome === linha.aba);
    const indiceLinha = linha.numeroLinha - 2;
    if (!aba || indiceLinha < 0 || indiceLinha >= aba.linhas.length) return;
    const novaLinha = [...(aba.linhas[indiceLinha] ?? [])];
    for (const [indice, valor] of Object.entries(valoresPorIndiceColuna)) {
      novaLinha[Number(indice)] = valor;
    }
    aba.linhas[indiceLinha] = novaLinha;
    setArquivo(copia);
    recalcularDryRun(copia, mapeamentos, projetoDestino);
  };

  const aplicar = async () => {
    if (!dryRun) return;
    setOcupado(true);
    limparAviso();
    let projetoCriadoId: string | null = null;
    const anteriorId = useArmazenamentoProjeto.getState().idProjetoAtivo;
    try {
      if (dryRun.linhas.some((l) => l.status === "erro") && !ignorarErros) {
        throw new Error("Resolva os erros bloqueantes ou marque a opção de ignorar linhas com erro.");
      }
      let projetoBase: ProjetoGrade;
      if (alvo === "novo") {
        projetoCriadoId = await useArmazenamentoProjeto.getState().criarProjeto(
          criarProjetoMinimo(nomeNovo || "Minha escola", anoNovo),
        );
        projetoBase = useArmazenamentoProjeto.getState().projetoAtivo!;
      } else {
        const aberto = await useArmazenamentoProjeto.getState().abrirProjeto(alvo);
        if (!aberto) throw new Error("Não foi possível abrir o projeto de destino.");
        projetoBase = useArmazenamentoProjeto.getState().projetoAtivo!;
      }
      const resultado = aplicarMesclagem(projetoBase, dryRun, {
        modo,
        ignorarLinhasComErro: ignorarErros,
        decisoesAjustes: decisoes,
      });
      const gravado = useArmazenamentoProjeto.getState().substituirProjeto(resultado.projeto);
      if (!gravado.ok) throw new Error(gravado.motivo);
      if (gravado.aviso) avisar("atencao", gravado.aviso);
      setResumoAplicado({
        resumo: resultado.resumo,
        projetoId: resultado.projeto.projeto.id,
        novo: alvo === "novo",
        desfeito: false,
      });
    } catch (e) {
      if (projetoCriadoId) {
        try {
          await useArmazenamentoProjeto.getState().excluirProjeto(projetoCriadoId);
          if (anteriorId) await useArmazenamentoProjeto.getState().abrirProjeto(anteriorId);
        } catch {
          // mantém erro original
        }
      }
      avisar("erro", e instanceof Error ? e.message : "Falha ao aplicar importação.");
    } finally {
      setOcupado(false);
    }
  };

  const desfazerImportacao = () => {
    useArmazenamentoProjeto.getState().desfazer();
    setResumoAplicado((atual) => (atual ? { ...atual, desfeito: true } : atual));
    avisar("sucesso", "Importação desfeita. O projeto foi restaurado ao estado anterior.");
  };

  const linhasPorStatus = {
    prontas: dryRun?.linhas.filter((l) => l.status === "pronta") ?? [],
    ajustes: dryRun?.linhas.filter((l) => l.status === "ajuste") ?? [],
    erros: dryRun?.linhas.filter((l) => l.status === "erro") ?? [],
  };

  return (
    <div className="min-h-dvh bg-papel">
      <header className="border-b border-borda bg-painel">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-3 px-4">
          <MarcaGeraTable href="/" compacta />
          <Link href="/" prefetch={false} className="text-sm font-medium text-marca-texto underline-offset-2 hover:underline toque:inline-flex toque:min-h-11 toque:items-center">
            Voltar aos projetos
          </Link>
        </div>
      </header>
      <main id="conteudo-principal" className="mx-auto max-w-[1200px] px-4 py-6">
        <div className="mb-5">
          <h1 className="text-xl font-semibold tracking-tight text-tinta sm:text-2xl">
            Importar planilha CSV ou Excel
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">
            Assistente em quatro etapas, 100% no navegador. Nenhum dado sai deste dispositivo.
          </p>
        </div>

        <ol
          ref={etapas}
          tabIndex={-1}
          className="mb-5 grid scroll-mt-4 grid-cols-2 gap-2 outline-none sm:grid-cols-4"
          aria-label="Etapas da importação"
        >
          {PASSOS.map((item) => {
            const atual = passo === item.numero;
            const concluido = passo > item.numero;
            return (
              <li
                key={item.numero}
                aria-current={atual ? "step" : undefined}
                className={
                  atual
                    ? "rounded-md border border-marca bg-marca-tinta px-3 py-2 text-xs font-semibold text-marca-texto"
                    : concluido
                      ? "rounded-md border border-borda bg-painel px-3 py-2 text-xs font-medium text-tinta-secundaria"
                      : "rounded-md border border-borda bg-painel px-3 py-2 text-xs text-tinta-auxiliar"
                }
              >
                <span className="tabular-nums">{item.numero}. </span>
                {item.titulo}
              </li>
            );
          })}
        </ol>

        {aviso}

        {passo === 1 ? (
          <section aria-labelledby="titulo-etapa1" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex flex-col gap-4 rounded-md border border-borda bg-painel p-4">
              <h2 id="titulo-etapa1" className="text-sm font-semibold text-tinta">
                Projeto de destino e arquivo
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="importar-alvo" rotulo="Projeto de destino" obrigatorio>
                  <Seletor
                    id="importar-alvo"
                    valor={alvo}
                    aoMudarValor={setAlvo}
                    opcoes={[
                      { valor: "novo", rotulo: "Criar novo projeto" },
                      ...projetos.map((p) => ({ valor: p.id, rotulo: p.nomeEscola })),
                    ]}
                  />
                </Campo>
                {alvo === "novo" ? (
                  <>
                    <Campo id="importar-nome" rotulo="Nome da escola" obrigatorio>
                      <Entrada
                        id="importar-nome"
                        value={nomeNovo}
                        maxLength={160}
                        onChange={(e) => setNomeNovo(e.target.value)}
                      />
                    </Campo>
                    <Campo id="importar-ano" rotulo="Ano letivo" obrigatorio>
                      <EntradaNumerica
                        id="importar-ano"
                        minimo={2000}
                        maximo={2100}
                        valor={anoNovo}
                        aoMudarValor={setAnoNovo}
                      />
                    </Campo>
                  </>
                ) : (
                  <p className="text-xs text-tinta-secundaria sm:col-span-2">
                    O arquivo será mesclado ao projeto selecionado; você poderá desfazer a importação inteira.
                  </p>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setArrastando(true);
                }}
                onDragLeave={() => setArrastando(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setArrastando(false);
                  const arquivoSolto = e.dataTransfer.files[0];
                  if (arquivoSolto) void lerArquivo(arquivoSolto);
                }}
                className={
                  arrastando
                    ? "rounded-md border-2 border-dashed border-marca bg-marca-tinta p-5 text-center"
                    : "rounded-md border-2 border-dashed border-borda-controle bg-papel p-5 text-center"
                }
              >
                <Upload aria-hidden="true" size={22} className="mx-auto text-marca-texto" />
                <p className="mt-2 text-sm font-medium text-tinta">
                  {toque ? "Escolha um arquivo .xlsx ou .csv" : "Arraste um arquivo .xlsx ou .csv aqui"}
                </p>
                <p className="mt-1 text-xs text-tinta-secundaria">
                  {toque ? "" : "Ou selecione o arquivo no dispositivo. "}
                  Detectamos separador e codificação automaticamente.
                </p>
                <div className="mt-3 flex justify-center">
                  <Botao variante="primario" onClick={() => inputArquivo.current?.click()} disabled={ocupado}>
                    Selecionar arquivo
                  </Botao>
                </div>
                <input
                  ref={inputArquivo}
                  type="file"
                  accept={TIPOS_ACEITOS}
                  className="sr-only"
                  aria-label="Selecionar arquivo CSV ou XLSX"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void lerArquivo(file);
                  }}
                />
              </div>

              {arquivo ? (
                <div className="rounded-md border border-borda bg-papel p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileSpreadsheet aria-hidden="true" size={16} className="text-marca-texto" />
                    <span className="min-w-0 text-sm font-semibold break-all text-tinta">{arquivo.nome}</span>
                    <Etiqueta variante="marca">{arquivo.tipo.toUpperCase()}</Etiqueta>
                    {arquivo.codificacao ? <Etiqueta>Codificação: {arquivo.codificacao}</Etiqueta> : null}
                    {arquivo.separador ? (
                      <Etiqueta>Separador: {arquivo.separador === "\t" ? "tabulação" : arquivo.separador}</Etiqueta>
                    ) : null}
                  </div>
                  <fieldset className="mt-3">
                    <legend className="mb-1 text-xs font-semibold text-tinta-secundaria">
                      Abas incluídas na importação
                    </legend>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {arquivo.abas.map((aba) => (
                        <label key={aba.nome} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta toque:min-h-11">
                          <input
                            type="checkbox"
                            className="size-4 accent-[#008241]"
                            checked={abasSelecionadas.includes(aba.nome)}
                            onChange={(e) =>
                              setAbasSelecionadas(
                                e.target.checked
                                  ? [...abasSelecionadas, aba.nome]
                                  : abasSelecionadas.filter((nome) => nome !== aba.nome),
                              )
                            }
                          />
                          <span>
                            {aba.nome}{" "}
                            <span className="text-xs tabular-nums text-tinta-auxiliar">
                              ({aba.linhas.length} linha(s))
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
              ) : null}

              <div className="flex justify-end border-t border-borda pt-3">
                <Botao variante="primario" onClick={avancarPasso1} disabled={!arquivo || ocupado}>
                  Próxima etapa
                  <ArrowRight aria-hidden="true" size={16} />
                </Botao>
              </div>
            </div>

            <aside className="flex flex-col gap-3 rounded-md border border-borda bg-painel p-4">
              <h2 className="text-sm font-semibold text-tinta">Modelo de planilha</h2>
              <p className="text-xs leading-relaxed text-tinta-secundaria">
                Baixe a planilha modelo com as abas Disciplinas, Salas, Turmas, Professores, Matriz e
                Exemplos. Preencha e envie novamente em CSV ou XLSX.
              </p>
              <Botao variante="primario" onClick={() => void baixarModelo()} disabled={ocupado}>
                <Download aria-hidden="true" size={16} />
                Baixar Planilha Modelo (.xlsx)
              </Botao>
              <p className="text-xs text-tinta-secundaria">
                Para um projeto novo, a importação parte de uma estrutura mínima válida e substitui as
                categorias presentes no arquivo no modo “Substituir categoria”.
              </p>
            </aside>
          </section>
        ) : null}

        {passo === 2 ? (
          <section aria-labelledby="titulo-etapa2" className="flex flex-col gap-4">
            <div className="rounded-md border border-borda bg-painel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id="titulo-etapa2" className="text-sm font-semibold text-tinta">
                    Mapeamento de colunas
                  </h2>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">
                    O dicionário de sinônimos escolares já sugere o campo de cada coluna. Revise ou ajuste manualmente.
                  </p>
                </div>
                <Etiqueta variante="info">{abasSelecionadas.length} aba(s)</Etiqueta>
              </div>
            </div>

            {mapeamentos
              .filter((m) => abasSelecionadas.includes(m.aba))
              .map((mapeamento) => {
                const aba = arquivo?.abas.find((a) => a.nome === mapeamento.aba);
                if (!aba) return null;
                const opcoes = camposDisponiveis(mapeamento.categoria).map((c) => ({
                  valor: c.campo,
                  rotulo: c.rotulo,
                }));
                const preview = aba.linhas.slice(0, 5);
                return (
                  <div key={mapeamento.aba} className="rounded-md border border-borda bg-painel p-4">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-tinta">{mapeamento.aba}</h3>
                      <Etiqueta variante="marca">{mapeamento.categoria}</Etiqueta>
                      {mapeamento.categoria === "Exemplos" ? (
                        <span className="text-xs text-tinta-auxiliar">Aba ignorada na importação</span>
                      ) : null}
                    </div>
                    {mapeamento.categoria !== "Exemplos" ? (
                      <>
                        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {mapeamento.colunas.map((coluna) => (
                            <Campo
                              key={`${mapeamento.aba}-${coluna.indice}`}
                              id={`map-${mapeamento.aba}-${coluna.indice}`.replace(/[^a-zA-Z0-9-]/g, "-")}
                              rotulo={coluna.cabecalho || `Coluna ${coluna.indice + 1}`}
                            >
                              <Seletor
                                id={`map-${mapeamento.aba}-${coluna.indice}`.replace(/[^a-zA-Z0-9-]/g, "-")}
                                valor={coluna.campo ?? ""}
                                aoMudarValor={(valor) => {
                                  setMapeamentos((atuais) =>
                                    atuais.map((m) =>
                                      m.aba !== mapeamento.aba
                                        ? m
                                        : {
                                            ...m,
                                            colunas: m.colunas.map((c) =>
                                              c.indice === coluna.indice ? { ...c, campo: valor || null } : c,
                                            ),
                                          },
                                    ),
                                  );
                                }}
                                placeholder="Ignorar coluna"
                                opcoes={[{ valor: "", rotulo: "Ignorar coluna" }, ...opcoes]}
                              />
                            </Campo>
                          ))}
                        </div>
                        <h4 className="mb-1 text-xs font-semibold text-tinta-secundaria">
                          Prévia das 5 primeiras linhas reais
                        </h4>
                        <ContainerTabela legenda={`Prévia da aba ${mapeamento.aba}`}>
                          <CabecalhoTabela>
                            <tr>
                              {aba.cabecalhos.map((cabecalho, indice) => (
                                <CelulaCabecalho key={indice}>{cabecalho || `Coluna ${indice + 1}`}</CelulaCabecalho>
                              ))}
                            </tr>
                          </CabecalhoTabela>
                          <tbody>
                            {preview.length === 0 ? (
                              <LinhaTabela>
                                <CelulaTabela colSpan={Math.max(1, aba.cabecalhos.length)} className="text-tinta-auxiliar">
                                  Nenhuma linha de dados nesta aba.
                                </CelulaTabela>
                              </LinhaTabela>
                            ) : (
                              preview.map((linha, i) => (
                                <LinhaTabela key={i}>
                                  {aba.cabecalhos.map((_, indice) => (
                                    <CelulaTabela key={indice} className="text-xs">
                                      {linha[indice] ?? ""}
                                    </CelulaTabela>
                                  ))}
                                </LinhaTabela>
                              ))
                            )}
                          </tbody>
                        </ContainerTabela>
                      </>
                    ) : (
                      <p className="text-xs text-tinta-secundaria">
                        Esta aba contém orientações e exemplos e não será importada.
                      </p>
                    )}
                  </div>
                );
              })}

            <div className="flex flex-wrap justify-between gap-2">
              <Botao variante="secundario" onClick={() => setPasso(1)}>
                <ArrowLeft aria-hidden="true" size={16} />
                Voltar
              </Botao>
              <Botao variante="primario" onClick={avancarPasso2}>
                Analisar linhas (dry-run)
                <ArrowRight aria-hidden="true" size={16} />
              </Botao>
            </div>
          </section>
        ) : null}

        {passo === 3 && dryRun ? (
          <section aria-labelledby="titulo-etapa3" className="flex flex-col gap-4">
            <div className="rounded-md border border-borda bg-painel p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="titulo-etapa3" className="text-sm font-semibold text-tinta">
                    Pré-validação dry-run e correção inline
                  </h2>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">
                    Nada foi gravado ainda. Corrija erros, escolha como tratar nomes semelhantes e avance quando estiver pronto.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="ignorar-erros" className="text-xs font-medium text-tinta-secundaria">
                    Ignorar linhas com erro ({linhasPorStatus.erros.length})
                  </label>
                  <Interruptor
                    id="ignorar-erros"
                    marcado={ignorarErros}
                    aoMudarMarcado={setIgnorarErros}
                    ariaLabel="Ignorar linhas com erro bloqueante"
                  />
                </div>
              </div>
            </div>

            <Abas value={abaResumo} onValueChange={(valor) => setAbaResumo(valor as typeof abaResumo)}>
              <AbasLista>
                <Aba value="prontas">
                  <CheckCircle2 aria-hidden="true" size={15} className="mr-1.5 text-valido-texto" />
                  Prontas ({dryRun.resumo.prontas})
                </Aba>
                <Aba value="ajustes">
                  <AlertTriangle aria-hidden="true" size={15} className="mr-1.5 text-atencao-texto" />
                  Ajustes automáticos ({dryRun.resumo.ajustes})
                </Aba>
                <Aba value="erros">
                  <XCircle aria-hidden="true" size={15} className="mr-1.5 text-erro-texto" />
                  Erros bloqueantes ({dryRun.resumo.erros})
                </Aba>
              </AbasLista>

              <PainelAba value="prontas" className="pt-3">
                {linhasPorStatus.prontas.length === 0 ? (
                  <p className="rounded-md border border-borda bg-painel p-4 text-sm text-tinta-secundaria">
                    Nenhuma linha pronta sem ajustes.
                  </p>
                ) : (
                  <ul className="divide-y divide-borda rounded-md border border-borda bg-painel">
                    {linhasPorStatus.prontas.map((linha) => (
                      <li key={linha.id} className="p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Etiqueta variante="valida">{linha.status}</Etiqueta>
                          <span className="font-medium text-tinta">{linha.aba}</span>
                          <span className="text-xs tabular-nums text-tinta-auxiliar">linha {linha.numeroLinha}</span>
                        </div>
                        <p className="mt-1 break-words text-xs text-tinta-secundaria">{valoresLegiveis(linha.dados)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </PainelAba>

              <PainelAba value="ajustes" className="pt-3">
                {linhasPorStatus.ajustes.length === 0 ? (
                  <p className="rounded-md border border-borda bg-painel p-4 text-sm text-tinta-secundaria">
                    Nenhum ajuste automático necessário.
                  </p>
                ) : (
                  <ul className="divide-y divide-borda rounded-md border border-borda bg-painel">
                    {linhasPorStatus.ajustes.map((linha) => (
                      <li key={linha.id} className="p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Etiqueta variante="atencao">Ajuste</Etiqueta>
                          <span className="font-medium text-tinta">{linha.aba}</span>
                          <span className="text-xs tabular-nums text-tinta-auxiliar">linha {linha.numeroLinha}</span>
                        </div>
                        <p className="mt-1 break-words text-xs text-tinta-secundaria">{valoresLegiveis(linha.dados)}</p>
                        <ul className="mt-2 flex flex-col gap-1.5">
                          {linha.ajustes.map((ajuste) => {
                            const chave = `${linha.id}:${ajuste.id}`;
                            const decisao = decisoes[chave] ?? ajuste.sugestao ?? "vincular";
                            return (
                              <li key={ajuste.id} className="rounded-sm border border-atencao-texto/30 bg-atencao-fundo/60 px-2.5 py-2 text-xs text-tinta">
                                <p>{ajuste.mensagem}</p>
                                {ajuste.tipo === "nome_semelhante" && ajuste.opcoes ? (
                                  <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Resolução do nome semelhante">
                                    {ajuste.opcoes.map((opcao) => (
                                      <button
                                        key={opcao}
                                        type="button"
                                        aria-pressed={decisao === opcao}
                                        onClick={() => setDecisoes({ ...decisoes, [chave]: opcao })}
                                        className={
                                          decisao === opcao
                                            ? "min-h-8 rounded-sm border border-marca bg-marca-tinta px-2 py-1 font-semibold text-marca-texto focus-visible:outline-2 focus-visible:outline-foco toque:min-h-11"
                                            : "min-h-8 rounded-sm border border-borda-controle bg-painel px-2 py-1 text-tinta-secundaria focus-visible:outline-2 focus-visible:outline-foco toque:min-h-11"
                                        }
                                      >
                                        {opcao === "vincular"
                                          ? `Vincular a "${ajuste.valorSugerido ?? ajuste.idExistente}"`
                                          : `Criar novo "${ajuste.valorOriginal ?? ""}"`}
                                      </button>
                                    ))}
                                  </div>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
              </PainelAba>

              <PainelAba value="erros" className="pt-3">
                {linhasPorStatus.erros.length === 0 ? (
                  <p className="rounded-md border border-borda bg-painel p-4 text-sm text-tinta-secundaria">
                    Nenhum erro bloqueante encontrado.
                  </p>
                ) : (
                  <ul className="divide-y divide-borda rounded-md border border-borda bg-painel">
                    {linhasPorStatus.erros.map((linha) => {
                      const mapeamento = dryRun.mapeamentos.find((m) => m.aba === linha.aba);
                      return (
                        <li key={linha.id} className="p-3 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            <Etiqueta variante="erro">Erro</Etiqueta>
                            <span className="font-medium text-tinta">{linha.aba}</span>
                            <span className="text-xs tabular-nums text-tinta-auxiliar">linha {linha.numeroLinha}</span>
                            {ignorarErros ? <Etiqueta variante="neutra">Será ignorada</Etiqueta> : null}
                          </div>
                          <ul className="mt-1 list-inside list-disc text-xs text-erro-texto">
                            {linha.erros.map((mensagem) => (
                              <li key={mensagem}>{mensagem}</li>
                            ))}
                          </ul>
                          {mapeamento ? (
                            <EditorLinhaErro
                              key={`${linha.id}-${linha.valores.join("|")}`}
                              linha={linha}
                              mapeamento={mapeamento}
                              aoAplicar={(valores) => atualizarCelulaArquivo(linha, valores)}
                            />
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </PainelAba>
            </Abas>

            {/* A lista pode ter centenas de linhas: no toque as ações ficam à mão, e não só no fim dela. */}
            <BarraDaEtapa>
              <Botao variante="secundario" onClick={() => setPasso(2)}>
                <ArrowLeft aria-hidden="true" size={16} />
                <span>
                  Voltar<span className="max-sm:sr-only"> ao mapeamento</span>
                </span>
              </Botao>
              <div className="flex flex-wrap items-center gap-2 toque:contents">
                {linhasPorStatus.erros.length > 0 && !ignorarErros ? (
                  <span role="status" className="text-xs font-medium text-erro-texto toque:order-first toque:basis-full">
                    Corrija os erros ou ative “Ignorar linhas com erro” para continuar.
                  </span>
                ) : null}
                <Botao
                  variante="primario"
                  disabled={linhasPorStatus.erros.length > 0 && !ignorarErros}
                  onClick={() => {
                    setModo(alvo === "novo" ? "substituir" : "atualizar");
                    limparAviso();
                    setPasso(4);
                  }}
                >
                  Ir para mesclagem
                  <ArrowRight aria-hidden="true" size={16} />
                </Botao>
              </div>
            </BarraDaEtapa>
          </section>
        ) : null}

        {passo === 4 && dryRun ? (
          <section aria-labelledby="titulo-etapa4" className="flex flex-col gap-4">
            {!resumoAplicado ? (
              <>
                <div className="rounded-md border border-borda bg-painel p-4">
                  <h2 id="titulo-etapa4" className="text-sm font-semibold text-tinta">
                    Mesclagem e rede de segurança
                  </h2>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">
                    A importação será gravada como uma única ação no histórico. O botão Desfazer restaura o projeto imediatamente.
                  </p>
                  <fieldset className="mt-4 flex flex-col gap-2">
                    <legend className="mb-1 text-xs font-semibold text-tinta-secundaria">
                      Política de mesclagem
                    </legend>
                    {MODOS.map((item) => (
                      <label
                        key={item.valor}
                        className={
                          modo === item.valor
                            ? "flex cursor-pointer items-start gap-2 rounded-md border border-marca bg-marca-tinta/60 p-3"
                            : "flex cursor-pointer items-start gap-2 rounded-md border border-borda bg-painel p-3 hover:bg-papel"
                        }
                      >
                        <input
                          type="radio"
                          name="modo-mesclagem"
                          className="mt-0.5 size-4 accent-[#008241]"
                          checked={modo === item.valor}
                          onChange={() => setModo(item.valor)}
                        />
                        <span>
                          <span className="block text-sm font-semibold text-tinta">{item.rotulo}</span>
                          <span className="mt-0.5 block text-xs text-tinta-secundaria">{item.descricao}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>

                  <dl className="mt-4 grid gap-2 border-t border-borda pt-3 text-xs sm:grid-cols-4">
                    <div>
                      <dt className="text-tinta-auxiliar">Linhas prontas</dt>
                      <dd className="font-semibold tabular-nums text-valido-texto">{dryRun.resumo.prontas}</dd>
                    </div>
                    <div>
                      <dt className="text-tinta-auxiliar">Ajustes revisados</dt>
                      <dd className="font-semibold tabular-nums text-atencao-texto">{dryRun.resumo.ajustes}</dd>
                    </div>
                    <div>
                      <dt className="text-tinta-auxiliar">Erros</dt>
                      <dd className="font-semibold tabular-nums text-erro-texto">
                        {dryRun.resumo.erros} {ignorarErros && dryRun.resumo.erros > 0 ? "(serão ignorados)" : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-tinta-auxiliar">Destino</dt>
                      <dd className="font-semibold text-tinta">
                        {alvo === "novo" ? `Novo projeto: ${nomeNovo}` : projetos.find((p) => p.id === alvo)?.nomeEscola ?? alvo}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <Botao variante="secundario" onClick={() => setPasso(3)} disabled={ocupado}>
                    <ArrowLeft aria-hidden="true" size={16} />
                    Voltar à pré-validação
                  </Botao>
                  <Botao variante="primario" onClick={() => void aplicar()} disabled={ocupado}>
                    {ocupado ? "Aplicando…" : "Aplicar importação"}
                  </Botao>
                </div>
              </>
            ) : (
              <div
                role="status"
                className={
                  resumoAplicado.desfeito
                    ? "rounded-md border border-info-texto/40 bg-info-fundo p-4 text-sm text-info-texto"
                    : "rounded-md border border-valido-texto/40 bg-valido-fundo p-4 text-sm text-valido-texto"
                }
              >
                <h2 className="text-base font-semibold">
                  {resumoAplicado.desfeito ? "Importação desfeita" : "Importação aplicada com sucesso"}
                </h2>
                {!resumoAplicado.desfeito ? (
                  <p className="mt-1 text-xs">
                    <span className="tabular-nums">{resumoAplicado.resumo.adicionados}</span> adicionado(s) ·{" "}
                    <span className="tabular-nums">{resumoAplicado.resumo.atualizados}</span> atualizado(s) ·{" "}
                    <span className="tabular-nums">{resumoAplicado.resumo.substituidos}</span> categoria(s) substituída(s) ·{" "}
                    <span className="tabular-nums">{resumoAplicado.resumo.ignorados}</span> ignorado(s) ·{" "}
                    <span className="tabular-nums">{resumoAplicado.resumo.errosIgnorados}</span> erro(s) ignorado(s)
                  </p>
                ) : (
                  <p className="mt-1 text-xs">O projeto voltou ao estado anterior à importação.</p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {!resumoAplicado.desfeito ? (
                    <Botao variante="secundario" onClick={desfazerImportacao}>
                      <RotateCcw aria-hidden="true" size={15} />
                      Desfazer importação
                    </Botao>
                  ) : null}
                  <Botao variante="primario" onClick={() => router.push("/projeto/cadastros")}>
                    Ir para os cadastros
                    <ArrowRight aria-hidden="true" size={16} />
                  </Botao>
                </div>
              </div>
            )}
          </section>
        ) : null}
      </main>
    </div>
  );
}
