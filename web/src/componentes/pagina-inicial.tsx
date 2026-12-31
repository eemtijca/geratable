"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  GraduationCap,
  Library,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { MarcaGeraTable } from "./marca";
import { useAviso } from "./ui/aviso";
import { Botao } from "./ui/botao";
import { Dialogo } from "./ui/dialogo";
import { EstadoVazio } from "./ui/tabela";
import {
  criarModeloFundamental,
  criarModeloMedioRegular,
  criarModeloTempoIntegralEeep,
} from "../dominio/modelos";
import { contar } from "../dominio/utilidades";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import {
  abrirProjetoGradeComSeletor,
  abrirProjetoGradeTexto,
  baixarProjetoGrade,
  registrarHandleSessao,
  suportaFileSystemAccess,
  type HandleArquivoSessao,
} from "../servicos/arquivo-grade";
import { IndicadorRede } from "./pwa";

function formatarDataHora(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

type TipoModelo = "fundamental" | "medio" | "integral";

const MODELOS: { tipo: TipoModelo; titulo: string; descricao: string }[] = [
  {
    tipo: "fundamental",
    titulo: "Ensino Fundamental",
    descricao: "Manhã e tarde, 5 tempos por turno",
  },
  {
    tipo: "medio",
    titulo: "Ensino Médio",
    descricao: "Manhã e noite, 5 tempos por turno",
  },
  {
    tipo: "integral",
    titulo: "Tempo Integral / EEEP",
    descricao: "9 tempos com almoço e base técnica",
  },
];

/** De onde vêm os dados do novo projeto. */
function Origem({ Icone, children, ...props }: { Icone: LucideIcon } & ComponentProps<"button">) {
  return (
    <li>
      <button
        type="button"
        className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-60"
        {...props}
      >
        <Icone aria-hidden="true" size={18} className="shrink-0 text-marca-texto" />
        <span className="min-w-0 flex-1 text-sm font-semibold text-tinta">{children}</span>
        <ArrowRight aria-hidden="true" size={16} className="shrink-0 text-tinta-auxiliar" />
      </button>
    </li>
  );
}

export function PaginaInicial() {
  const router = useRouter();
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projetos = useArmazenamentoProjeto((s) => s.projetos);
  const [dialogoModelos, setDialogoModelos] = useState(false);
  const [excluir, setExcluir] = useState<{ id: string; nome: string } | null>(null);
  const { aviso, avisar, limparAviso } = useAviso("mb-4 toque:mb-0");
  const [ocupado, setOcupado] = useState(false);
  const inputArquivo = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

  const irParaProjeto = () => router.push("/projeto");

  function avisarErro(mensagem: string, detalhes: string[] = []) {
    avisar(
      "erro",
      <>
        <p className="font-semibold">{mensagem}</p>
        {detalhes.length > 0 ? (
          <ul className="mt-1 list-inside list-disc text-xs">
            {detalhes.map((detalhe) => (
              <li key={detalhe}>{detalhe}</li>
            ))}
          </ul>
        ) : null}
      </>,
    );
  }

  async function criarDoModelo(tipo: TipoModelo) {
    setOcupado(true);
    try {
      const projeto =
        tipo === "fundamental"
          ? criarModeloFundamental()
          : tipo === "medio"
            ? criarModeloMedioRegular()
            : criarModeloTempoIntegralEeep();
      await useArmazenamentoProjeto.getState().criarProjeto(projeto);
      setDialogoModelos(false);
      irParaProjeto();
    } catch (erro) {
      setDialogoModelos(false);
      avisarErro(erro instanceof Error ? erro.message : "Não foi possível criar o projeto.");
    } finally {
      setOcupado(false);
    }
  }

  async function abrirArquivoSelecionado(arquivo: File, handle?: HandleArquivoSessao) {
    setOcupado(true);
    limparAviso();
    try {
      const texto = await arquivo.text();
      const lido = abrirProjetoGradeTexto(texto);
      if (!lido.sucesso || !lido.projeto) {
        avisarErro(lido.mensagem ?? "Não foi possível abrir o arquivo.", lido.detalhes);
        return;
      }
      const id = await useArmazenamentoProjeto.getState().criarProjeto(lido.projeto);
      if (handle) {
        registrarHandleSessao(id, handle);
        await useArmazenamentoProjeto.getState().marcarBackupRealizado(handle.name || arquivo.name);
      }
      irParaProjeto();
    } catch (erro) {
      avisarErro(erro instanceof Error ? erro.message : "Falha ao ler o arquivo.");
    } finally {
      setOcupado(false);
      if (inputArquivo.current) inputArquivo.current.value = "";
    }
  }

  async function solicitarAberturaArquivo() {
    if (!suportaFileSystemAccess()) {
      inputArquivo.current?.click();
      return;
    }
    setOcupado(true);
    limparAviso();
    try {
      const selecionado = await abrirProjetoGradeComSeletor();
      if (!selecionado) return;
      await abrirArquivoSelecionado(selecionado.arquivo, selecionado.handle);
    } catch (erro) {
      avisarErro(erro instanceof Error ? erro.message : "Falha ao abrir o seletor de arquivos.");
    } finally {
      setOcupado(false);
    }
  }

  async function explorarExemplo() {
    setOcupado(true);
    limparAviso();
    try {
      const resposta = await fetch("/escola-exemplo.grade.json", { cache: "no-store" });
      if (!resposta.ok) throw new Error("Não foi possível carregar a escola de exemplo.");
      const lido = abrirProjetoGradeTexto(await resposta.text());
      if (!lido.sucesso || !lido.projeto) {
        avisarErro(lido.mensagem ?? "Escola de exemplo inválida.", lido.detalhes);
        return;
      }
      await useArmazenamentoProjeto.getState().criarProjeto(lido.projeto);
      irParaProjeto();
    } catch (erro) {
      avisarErro(erro instanceof Error ? erro.message : "Falha ao carregar exemplo.");
    } finally {
      setOcupado(false);
    }
  }

  async function abrirProjeto(id: string) {
    setOcupado(true);
    try {
      const aberto = await useArmazenamentoProjeto.getState().abrirProjeto(id);
      if (aberto) irParaProjeto();
      else avisarErro("O projeto não pôde ser lido do armazenamento local.");
    } finally {
      setOcupado(false);
    }
  }

  async function duplicarProjeto(id: string) {
    setOcupado(true);
    try {
      const novo = await useArmazenamentoProjeto.getState().duplicarProjeto(id);
      if (novo) avisar("sucesso", "Projeto duplicado neste dispositivo.");
      else avisarErro("O projeto não pôde ser lido do armazenamento local.");
    } finally {
      setOcupado(false);
    }
  }

  async function exportarProjeto(id: string) {
    const projeto = await useArmazenamentoProjeto.getState().obterProjetoLocal(id);
    if (projeto) baixarProjetoGrade(projeto);
    else avisarErro("O projeto não pôde ser lido do armazenamento local.");
  }

  async function confirmarExclusao() {
    if (!excluir) return;
    setOcupado(true);
    try {
      await useArmazenamentoProjeto.getState().excluirProjeto(excluir.id);
      avisar("sucesso", "Projeto excluído deste dispositivo.");
      setExcluir(null);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="min-h-dvh bg-papel">
      <header className="border-b border-borda bg-painel">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-3 px-4">
          <MarcaGeraTable href={undefined} />
          <IndicadorRede />
        </div>
      </header>

      <main id="conteudo-principal" className="mx-auto max-w-[1320px] px-4 py-6">
        <div className="mb-5">
          <h1 id="titulo-projetos" className="text-xl font-semibold tracking-tight text-tinta sm:text-2xl">
            Projetos
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">
            Ficam só neste navegador. Para levar um projeto a outro computador, exporte o backup.
          </p>
        </div>

        {aviso}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section aria-labelledby="titulo-projetos" className="min-w-0">
            {!carregado ? (
              <div role="status" aria-live="polite" className="rounded-lg border border-borda bg-painel p-4">
                <div className="h-4 w-48 rounded-sm bg-secundaria" />
                <div className="mt-2 h-4 w-72 max-w-full rounded-sm bg-secundaria" />
                <span className="sr-only">Carregando projetos…</span>
              </div>
            ) : projetos.length === 0 ? (
              <EstadoVazio titulo="Nenhum projeto ainda" />
            ) : (
              <ul className="divide-y divide-borda rounded-lg border border-borda bg-painel">
                {projetos.map((projeto) => (
                  <li key={projeto.id} className="p-3 sm:p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-semibold text-tinta">
                          {projeto.nomeEscola}
                        </h2>
                        <p className="mt-1 text-xs tabular-nums text-tinta-secundaria">
                          {projeto.anoLetivo}, {contar(projeto.turmas, "turma", "turmas")} e{" "}
                          {contar(projeto.professores, "professor", "professores")}. Editado em{" "}
                          {formatarDataHora(projeto.atualizadoEm)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Botao
                          variante="primario"
                          tamanho="sm"
                          onClick={() => void abrirProjeto(projeto.id)}
                          disabled={ocupado}
                        >
                          Abrir
                        </Botao>
                        <Botao
                          tamanho="sm"
                          variante="secundario"
                          aria-label={`Duplicar projeto ${projeto.nomeEscola}`}
                          onClick={() => void duplicarProjeto(projeto.id)}
                          disabled={ocupado}
                        >
                          <Copy aria-hidden="true" size={14} />
                          Duplicar
                        </Botao>
                        <Botao
                          tamanho="sm"
                          variante="secundario"
                          aria-label={`Exportar .grade.json de ${projeto.nomeEscola}`}
                          onClick={() => void exportarProjeto(projeto.id)}
                        >
                          <Download aria-hidden="true" size={14} />
                          Exportar
                        </Botao>
                        <Botao
                          tamanho="sm"
                          variante="discreto"
                          aria-label={`Excluir projeto ${projeto.nomeEscola}`}
                          onClick={() => setExcluir({ id: projeto.id, nome: projeto.nomeEscola })}
                        >
                          <Trash2 aria-hidden="true" size={14} />
                          Excluir
                        </Botao>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="titulo-comecar" className="min-w-0">
            <div className="overflow-hidden rounded-lg border border-borda bg-painel">
              <h2 id="titulo-comecar" className="border-b border-borda px-4 py-3 text-sm font-semibold text-tinta">
                Começar um projeto
              </h2>
              <ul className="divide-y divide-borda">
                <Origem Icone={GraduationCap} disabled={ocupado} onClick={() => setDialogoModelos(true)}>
                  Modelo pronto da rede pública
                </Origem>
                <Origem Icone={FileSpreadsheet} disabled={ocupado} onClick={() => router.push("/importar")}>
                  Importar planilha CSV ou Excel
                </Origem>
                <Origem Icone={FileJson} disabled={ocupado} onClick={() => void solicitarAberturaArquivo()}>
                  Abrir backup .grade.json
                </Origem>
                <Origem Icone={Library} disabled={ocupado} onClick={() => void explorarExemplo()}>
                  Explorar escola de exemplo
                </Origem>
              </ul>
            </div>
            <input
              ref={inputArquivo}
              type="file"
              accept=".grade.json,.json,application/json"
              className="sr-only"
              aria-label="Selecionar arquivo .grade.json"
              onChange={(evento) => {
                const arquivo = evento.target.files?.[0];
                if (arquivo) void abrirArquivoSelecionado(arquivo);
              }}
            />
          </section>
        </div>
      </main>

      <Dialogo
        aberto={dialogoModelos}
        aoMudarAberto={setDialogoModelos}
        titulo="Modelo pronto da rede pública"
        largura="md"
      >
        <div className="flex flex-col gap-2">
          {MODELOS.map((modelo) => (
            <button
              key={modelo.tipo}
              type="button"
              disabled={ocupado}
              onClick={() => void criarDoModelo(modelo.tipo)}
              className="rounded-lg border border-borda bg-painel px-3 py-2.5 text-left hover:border-marca hover:bg-marca-tinta/40 focus-visible:outline-2 focus-visible:outline-foco disabled:opacity-60"
            >
              <span className="block text-sm font-semibold text-tinta">{modelo.titulo}</span>
              <span className="mt-0.5 block text-xs text-tinta-secundaria">{modelo.descricao}</span>
            </button>
          ))}
        </div>
      </Dialogo>

      <Dialogo
        aberto={excluir !== null}
        aoMudarAberto={(aberto) => {
          if (!aberto) setExcluir(null);
        }}
        titulo={`Excluir ${excluir?.nome ?? "projeto"}?`}
        largura="sm"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setExcluir(null)} disabled={ocupado}>
              Cancelar
            </Botao>
            <Botao variante="perigo" onClick={() => void confirmarExclusao()} disabled={ocupado}>
              Excluir projeto
            </Botao>
          </>
        }
      >
        <p className="text-sm text-tinta">Não dá para desfazer. Exporte o backup antes, se quiser guardar uma cópia.</p>
      </Dialogo>
    </div>
  );
}
