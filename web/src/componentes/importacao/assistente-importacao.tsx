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
import { Recolhido } from "../ui/recolhido";
import { Segmentado } from "../ui/segmentado";
import {
  CabecalhoTabela,
  CelulaCabecalho,
  CelulaTabela,
  ContainerTabela,
  LinhaTabela,
} from "../ui/tabela";
import { cn } from "../ui/utilitarios";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { criarProjetoMinimo } from "../../dominio/modelos";
import { lerCsv } from "../../dominio/importacao/codificacao";
import { camposDisponiveis } from "../../dominio/importacao/sinonimos";
import {
  aplicarMesclagem,
  detectarMapeamentos,
  executarDryRun,
} from "../../dominio/importacao/analise";
import { agruparPorAba, valoresDaLinha, type LinhasDaAba } from "../../dominio/importacao/conferencia";
import { contar, enumerar, normalizarTexto } from "../../dominio/utilidades";
import type {
  ArquivoImportacao,
  LinhaAnalisada,
  MapeamentoAba,
  ModoMesclagem,
  ResultadoDryRun,
  ResumoMesclagem,
} from "../../dominio/importacao/tipos";
import { baixarArquivoParaDispositivo } from "../../servicos/compartilhamento";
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
  { numero: 1, titulo: "Arquivo" },
  { numero: 2, titulo: "Colunas" },
  { numero: 3, titulo: "Linhas" },
  { numero: 4, titulo: "Resumo" },
] as const;

/** O que cada modo faz com os cadastros que já existem; o que é novo entra sempre. */
const MODOS: { valor: ModoMesclagem; rotulo: string }[] = [
  { valor: "adicionar", rotulo: "Manter como estão" },
  { valor: "atualizar", rotulo: "Atualizar com os dados da planilha" },
  { valor: "substituir", rotulo: "Substituir pelos da planilha" },
];

/** O que a substituição apaga: só os cadastros das categorias que a planilha traz. */
const CADASTROS = [
  ["Disciplinas", "disciplinas"],
  ["Salas", "salas"],
  ["Turmas", "turmas"],
  ["Professores", "professores"],
  ["Matriz", "aulas da matriz"],
] as const;

function listarCadastros(linhas: readonly LinhaAnalisada[]): string {
  const importadas = new Set(linhas.filter(({ status }) => status !== "erro").map(({ categoria }) => categoria));
  return enumerar(CADASTROS.filter(([categoria]) => importadas.has(categoria)).map(([, nome]) => nome));
}

const SITUACOES = [
  { valor: "prontas", rotulo: "Prontas", Icone: CheckCircle2, cor: "text-valido-texto" },
  { valor: "ajustes", rotulo: "Ajustadas", Icone: AlertTriangle, cor: "text-atencao-texto" },
  { valor: "erros", rotulo: "Com erro", Icone: XCircle, cor: "text-erro-texto" },
] as const;

type Situacao = (typeof SITUACOES)[number]["valor"];

function ContagemDaSituacao({ situacao, linhas }: { situacao: (typeof SITUACOES)[number]; linhas: LinhaAnalisada[] }) {
  const { Icone, cor, rotulo } = situacao;
  return (
    <>
      <Icone aria-hidden="true" size={15} className={cn("mr-1.5", cor)} />
      {rotulo} ({linhas.length})
    </>
  );
}

/** Só o que aconteceu: contagem zerada não aparece. */
function descreverResumo({ adicionados, atualizados, ignorados, errosIgnorados }: ResumoMesclagem): string {
  return [
    adicionados && contar(adicionados, "adicionado", "adicionados"),
    atualizados && contar(atualizados, "atualizado", "atualizados"),
    ignorados && contar(ignorados, "mantido como estava", "mantidos como estavam"),
    errosIgnorados && contar(errosIgnorados, "linha com erro de fora", "linhas com erro de fora"),
  ]
    .filter(Boolean)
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

/** Linhas de uma mesma situação, por aba da planilha: o nome da aba e o que vale para todas aparecem uma vez. */
function LinhasPorAba({
  linhas,
  mapeamentos,
  children,
}: {
  linhas: LinhaAnalisada[];
  mapeamentos: MapeamentoAba[];
  children: (item: LinhasDaAba["linhas"][number], mapeamento: MapeamentoAba | undefined) => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {agruparPorAba(linhas).map(({ aba, preenchidoEmTodas, errosEmTodas, linhas: daAba }) => {
        const mapeamento = mapeamentos.find((m) => m.aba === aba);
        return (
          <section key={aba} aria-label={aba}>
            <h3 className="mb-1 text-sm font-semibold text-tinta">{aba}</h3>
            {preenchidoEmTodas.length > 0 ? (
              <dl className="mb-2 text-[13px]">
                <dt className="text-tinta-secundaria">Fora da planilha, igual em todas</dt>
                <dd className="text-tinta">{preenchidoEmTodas.join(" · ")}</dd>
              </dl>
            ) : null}
            {errosEmTodas.length > 0 ? (
              <dl className="mb-2 text-[13px]">
                <dt className="text-tinta-secundaria">Erro igual em todas</dt>
                <dd className="text-erro-texto">{errosEmTodas.join(" · ")}</dd>
              </dl>
            ) : null}
            <ul className="divide-y divide-borda rounded-lg border border-borda bg-painel">
              {daAba.map((item) => {
                const { linha } = item;
                return (
                  <li key={linha.id} className="p-3 text-sm">
                    <p className="break-words text-tinta">
                      <span className="mr-2 text-xs tabular-nums text-tinta-auxiliar">Linha {linha.numeroLinha}</span>
                      {linha.status === "erro" && mapeamento ? null : valoresDaLinha(linha, mapeamento)}
                    </p>
                    {children(item, mapeamento)}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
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
  const [abaResumo, setAbaResumo] = useState<Situacao>("prontas");
  const [modo, setModo] = useState<ModoMesclagem>("substituir");
  const { aviso, avisar, limparAviso } = useAviso({ className: "mb-4 toque:mb-0" });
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
          Carregando…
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
        throw new Error("O arquivo não tem uma linha de cabeçalho.");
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
      baixarArquivoParaDispositivo(
        new File([bytes as BlobPart], "planilha-modelo-geratable.xlsx", {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      avisar("sucesso", "Planilha modelo baixada.");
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
    const anteriorId = useArmazenamentoProjeto.getState().projetoAtivo?.projeto.id;
    try {
      if (dryRun.linhas.some((l) => l.status === "erro") && !ignorarErros) {
        throw new Error("Corrija ou ignore as linhas com erro.");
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
  };

  const escolhidos = mapeamentos.filter((m) => abasSelecionadas.includes(m.aba));
  const importaveis = escolhidos.filter((m) => m.categoria !== "Exemplos");
  const semCadastro = escolhidos.filter((m) => m.categoria === "Exemplos");
  const nomeDestino = alvo === "novo" ? nomeNovo : (projetos.find((p) => p.id === alvo)?.nomeEscola ?? alvo);
  const linhasPorStatus: Record<Situacao, LinhaAnalisada[]> = {
    prontas: dryRun?.linhas.filter((l) => l.status === "pronta") ?? [],
    ajustes: dryRun?.linhas.filter((l) => l.status === "ajuste") ?? [],
    erros: dryRun?.linhas.filter((l) => l.status === "erro") ?? [],
  };

  const situacoes = SITUACOES.filter(({ valor }) => linhasPorStatus[valor].length > 0);
  const comErro = linhasPorStatus.erros.length > 0;
  const temLinhaBoa = linhasPorStatus.prontas.length + linhasPorStatus.ajustes.length > 0;
  const faltaCorrigir = comErro && !(temLinhaBoa && ignorarErros);

  const conferirLinhas = (linhas: LinhaAnalisada[], mapeamentosDaAnalise: MapeamentoAba[]) => (
    <LinhasPorAba linhas={linhas} mapeamentos={mapeamentosDaAnalise}>
      {({ linha, ajustes, erros }, mapeamento) =>
        linha.status === "erro" ? (
          <>
            {erros.length > 0 ? (
              <ul className="mt-1 list-inside list-disc text-[13px] text-erro-texto">
                {erros.map((mensagem) => (
                  <li key={mensagem}>{mensagem}</li>
                ))}
              </ul>
            ) : null}
            {mapeamento ? (
              <EditorLinhaErro
                key={`${linha.id}-${linha.valores.join("|")}`}
                linha={linha}
                mapeamento={mapeamento}
                aoAplicar={(valores) => atualizarCelulaArquivo(linha, valores)}
              />
            ) : null}
          </>
        ) : ajustes.length > 0 ? (
          <ul className="mt-1.5 flex flex-col gap-1.5 text-[13px] text-atencao-texto">
            {ajustes.map((ajuste) => {
              const chave = `${linha.id}:${ajuste.id}`;
              return (
                <li key={ajuste.id}>
                  {ajuste.mensagem}
                  {ajuste.tipo === "nome_semelhante" && ajuste.opcoes ? (
                    <Segmentado
                      className="mt-1 w-fit max-w-full flex-wrap"
                      rotulo={`Linha ${linha.numeroLinha}: ${ajuste.mensagem}`}
                      opcoes={ajuste.opcoes.map((valor) => ({
                        valor,
                        rotulo:
                          valor === "vincular"
                            ? `Usar “${ajuste.valorSugerido ?? ajuste.idExistente}”`
                            : `Criar “${ajuste.valorOriginal ?? ""}”`,
                      }))}
                      valor={decisoes[chave] ?? ajuste.sugestao ?? "vincular"}
                      aoMudar={(opcao) => setDecisoes({ ...decisoes, [chave]: opcao })}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null
      }
    </LinhasPorAba>
  );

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
        <h1 className="mb-4 text-xl font-semibold tracking-tight text-tinta sm:text-2xl">Importar planilha</h1>

        <ol
          ref={etapas}
          tabIndex={-1}
          className="mb-5 grid scroll-mt-4 grid-cols-4 gap-1.5 outline-none sm:gap-2"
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
                    ? "rounded-md border border-marca bg-marca-tinta px-2 py-2 text-xs font-semibold text-marca-texto sm:px-3"
                    : concluido
                      ? "rounded-md border border-borda bg-painel px-2 py-2 text-xs font-medium text-tinta-secundaria sm:px-3"
                      : "rounded-md border border-borda bg-painel px-2 py-2 text-xs text-tinta-auxiliar sm:px-3"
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
            <div className="flex flex-col gap-4 rounded-lg border border-borda bg-painel p-4">
              <h2 id="titulo-etapa1" className="sr-only">
                Projeto de destino e arquivo
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="importar-alvo" rotulo="Projeto de destino">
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
                    <Campo id="importar-nome" rotulo="Nome da escola">
                      <Entrada
                        id="importar-nome"
                        value={nomeNovo}
                        maxLength={160}
                        onChange={(e) => setNomeNovo(e.target.value)}
                      />
                    </Campo>
                    <Campo id="importar-ano" rotulo="Ano letivo">
                      <EntradaNumerica
                        id="importar-ano"
                        minimo={2000}
                        maximo={2100}
                        valor={anoNovo}
                        aoMudarValor={setAnoNovo}
                      />
                    </Campo>
                  </>
                ) : null}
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
                {arquivo ? (
                  <>
                    <FileSpreadsheet aria-hidden="true" size={22} className="mx-auto text-marca-texto" />
                    <p className="mt-2 text-sm font-semibold break-all text-tinta">{arquivo.nome}</p>
                  </>
                ) : (
                  <>
                    <Upload aria-hidden="true" size={22} className="mx-auto text-marca-texto" />
                    <p className="mt-2 text-sm font-medium text-tinta">
                      {toque ? "Planilha .xlsx ou .csv" : "Arraste uma planilha .xlsx ou .csv"}
                    </p>
                    <p className="mt-1 text-xs text-tinta-secundaria">Ela não sai deste dispositivo.</p>
                  </>
                )}
                <div className="mt-3 flex justify-center">
                  <Botao
                    variante={arquivo ? "secundario" : "primario"}
                    onClick={() => inputArquivo.current?.click()}
                    disabled={ocupado}
                  >
                    {arquivo ? "Trocar arquivo" : "Selecionar arquivo"}
                  </Botao>
                </div>
                <input
                  ref={inputArquivo}
                  type="file"
                  accept={TIPOS_ACEITOS}
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void lerArquivo(file);
                  }}
                />
              </div>

              {arquivo && arquivo.abas.length > 1 ? (
                <fieldset>
                  <legend className="mb-1 text-[13px] font-semibold text-tinta-secundaria">Abas a importar</legend>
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
                            ({contar(aba.linhas.length, "linha", "linhas")})
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}

              <div className="flex justify-end border-t border-borda pt-3">
                <Botao variante="primario" onClick={avancarPasso1} disabled={!arquivo || ocupado}>
                  Próxima etapa
                  <ArrowRight aria-hidden="true" size={16} />
                </Botao>
              </div>
            </div>

            <aside className="flex flex-col items-start gap-3 self-start rounded-lg border border-borda bg-painel p-4">
              <h2 className="text-sm font-semibold text-tinta">Ainda não tem a planilha?</h2>
              <p className="text-[13px] text-tinta-secundaria">
                O modelo traz uma aba para cada cadastro e exemplos de preenchimento.
              </p>
              <Botao onClick={() => void baixarModelo()} disabled={ocupado}>
                <Download aria-hidden="true" size={16} />
                Baixar modelo (.xlsx)
              </Botao>
            </aside>
          </section>
        ) : null}

        {passo === 2 ? (
          <section aria-labelledby="titulo-etapa2" className="flex flex-col gap-4">
            <h2 id="titulo-etapa2" className="text-sm font-semibold text-tinta">
              Confira o campo de cada coluna
            </h2>

            {importaveis.map((mapeamento) => {
              const aba = arquivo?.abas.find((a) => a.nome === mapeamento.aba);
              if (!aba) return null;
              const opcoes = camposDisponiveis(mapeamento.categoria).map((c) => ({
                valor: c.campo,
                rotulo: c.rotulo,
              }));
              return (
                <div key={mapeamento.aba} className="rounded-lg border border-borda bg-painel p-4">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-tinta">{mapeamento.aba}</h3>
                    {normalizarTexto(mapeamento.aba) === normalizarTexto(mapeamento.categoria) ? null : (
                      <Etiqueta>{mapeamento.categoria}</Etiqueta>
                    )}
                  </div>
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
                          opcoes={[{ valor: "", rotulo: "Ignorar coluna" }, ...opcoes]}
                        />
                      </Campo>
                    ))}
                  </div>
                  {aba.linhas.length > 0 ? (
                    <Recolhido titulo="Primeiras linhas">
                      <ContainerTabela legenda={`Primeiras linhas da aba ${mapeamento.aba}`}>
                        <CabecalhoTabela>
                          <tr>
                            {aba.cabecalhos.map((cabecalho, indice) => (
                              <CelulaCabecalho key={indice}>{cabecalho || `Coluna ${indice + 1}`}</CelulaCabecalho>
                            ))}
                          </tr>
                        </CabecalhoTabela>
                        <tbody>
                          {aba.linhas.slice(0, 5).map((linha, i) => (
                            <LinhaTabela key={i}>
                              {aba.cabecalhos.map((_, indice) => (
                                <CelulaTabela key={indice} className="text-xs">
                                  {linha[indice] ?? ""}
                                </CelulaTabela>
                              ))}
                            </LinhaTabela>
                          ))}
                        </tbody>
                      </ContainerTabela>
                    </Recolhido>
                  ) : (
                    <p className="text-[13px] text-tinta-secundaria">Aba sem linhas preenchidas.</p>
                  )}
                </div>
              );
            })}
            {semCadastro.length > 0 ? (
              <p className="text-[13px] text-tinta-secundaria">
                {semCadastro.length === 1 ? "Não será importada" : "Não serão importadas"}:{" "}
                {semCadastro.map((m) => m.aba).join(", ")}.
              </p>
            ) : null}

            <div className="flex flex-wrap justify-between gap-2">
              <Botao variante="secundario" onClick={() => setPasso(1)}>
                <ArrowLeft aria-hidden="true" size={16} />
                Voltar
              </Botao>
              <Botao variante="primario" onClick={avancarPasso2}>
                Próxima etapa
                <ArrowRight aria-hidden="true" size={16} />
              </Botao>
            </div>
          </section>
        ) : null}

        {passo === 3 && dryRun ? (
          <section aria-labelledby="titulo-etapa3" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h2 id="titulo-etapa3" className="text-sm font-semibold text-tinta">
                {dryRun.linhas.length > 0 ? "Confira antes de gravar" : "A planilha não tem linhas preenchidas"}
              </h2>
              {comErro && temLinhaBoa ? (
                <label className="flex min-h-11 items-center gap-2 text-[13px] text-tinta">
                  Ignorar linhas com erro
                  <Interruptor
                    marcado={ignorarErros}
                    aoMudarMarcado={setIgnorarErros}
                    ariaLabel="Ignorar linhas com erro"
                  />
                </label>
              ) : null}
            </div>

            {situacoes.length > 1 ? (
              <Abas value={abaResumo} onValueChange={(valor) => setAbaResumo(valor as Situacao)}>
                <AbasLista>
                  {situacoes.map((situacao) => (
                    <Aba key={situacao.valor} value={situacao.valor}>
                      <ContagemDaSituacao situacao={situacao} linhas={linhasPorStatus[situacao.valor]} />
                    </Aba>
                  ))}
                </AbasLista>
                {situacoes.map(({ valor }) => (
                  <PainelAba key={valor} value={valor} className="pt-3">
                    {conferirLinhas(linhasPorStatus[valor], dryRun.mapeamentos)}
                  </PainelAba>
                ))}
              </Abas>
            ) : (
              situacoes.map((situacao) => (
                <div key={situacao.valor} className="flex flex-col gap-3">
                  <p className="flex items-center text-sm font-semibold text-tinta">
                    <ContagemDaSituacao situacao={situacao} linhas={linhasPorStatus[situacao.valor]} />
                  </p>
                  {conferirLinhas(linhasPorStatus[situacao.valor], dryRun.mapeamentos)}
                </div>
              ))
            )}

            {/* A lista pode ter centenas de linhas: no toque as ações ficam à mão, e não só no fim dela. */}
            <BarraDaEtapa>
              <Botao variante="secundario" onClick={() => setPasso(2)}>
                <ArrowLeft aria-hidden="true" size={16} />
                Voltar
              </Botao>
              <div className="flex flex-wrap items-center gap-2 toque:contents">
                {faltaCorrigir ? (
                  <span role="status" className="text-xs font-medium text-erro-texto toque:order-first toque:basis-full">
                    Corrija {temLinhaBoa ? "ou ignore " : ""}as linhas com erro para continuar.
                  </span>
                ) : null}
                <Botao
                  variante="primario"
                  disabled={faltaCorrigir || !temLinhaBoa}
                  onClick={() => {
                    setModo(alvo === "novo" ? "substituir" : "atualizar");
                    limparAviso();
                    setPasso(4);
                  }}
                >
                  Próxima etapa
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
                <div className="flex flex-col gap-3 rounded-lg border border-borda bg-painel p-4">
                  <div>
                    <h2 id="titulo-etapa4" className="break-words text-sm font-semibold text-tinta">
                      {contar(dryRun.resumo.prontas + dryRun.resumo.ajustes, "linha vai", "linhas vão")} para{" "}
                      {alvo === "novo" ? "o novo projeto " : ""}“{nomeDestino}”
                    </h2>
                    {dryRun.resumo.erros > 0 ? (
                      <p className="mt-0.5 text-[13px] text-atencao-texto">
                        {contar(dryRun.resumo.erros, "linha com erro fica", "linhas com erro ficam")} de fora.
                      </p>
                    ) : null}
                  </div>
                  {alvo === "novo" ? null : (
                    <>
                      <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1.5 text-[13px] font-semibold text-tinta-secundaria">
                          Cadastros que o projeto já tem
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
                            <span className="text-sm text-tinta">
                              {item.rotulo}
                              {item.valor === "substituir" ? (
                                <span className="mt-0.5 block text-[13px] text-tinta-secundaria">
                                  Apaga {listarCadastros(dryRun.linhas)} que não estão na planilha
                                </span>
                              ) : null}
                            </span>
                          </label>
                        ))}
                      </fieldset>
                      <p className="text-[13px] text-tinta-secundaria">Dá para desfazer em seguida.</p>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <Botao variante="secundario" onClick={() => setPasso(3)} disabled={ocupado}>
                    <ArrowLeft aria-hidden="true" size={16} />
                    Voltar
                  </Botao>
                  <Botao variante="primario" onClick={() => void aplicar()} disabled={ocupado}>
                    {ocupado ? "Importando…" : "Importar"}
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
                <h2 id="titulo-etapa4" className="text-base font-semibold">
                  {resumoAplicado.desfeito ? "Importação desfeita" : "Importação concluída"}
                </h2>
                {resumoAplicado.desfeito ? null : (
                  <p className="mt-1 text-[13px] tabular-nums">{descreverResumo(resumoAplicado.resumo)}</p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {!resumoAplicado.desfeito ? (
                    <Botao variante="secundario" onClick={desfazerImportacao}>
                      <RotateCcw aria-hidden="true" size={15} />
                      Desfazer importação
                    </Botao>
                  ) : null}
                  <Botao variante="primario" onClick={() => router.push("/projeto")}>
                    Abrir o projeto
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
