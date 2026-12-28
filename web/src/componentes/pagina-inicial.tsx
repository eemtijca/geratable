"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  GraduationCap,
  Library,
  LockKeyhole,
  Plus,
  Trash2,
} from "lucide-react";
import { MarcaGeraTable } from "./marca";
import { Botao } from "./ui/botao";
import { Dialogo } from "./ui/dialogo";
import { EstadoVazio } from "./ui/tabela";
import {
  criarModeloFundamental,
  criarModeloMedioRegular,
  criarModeloTempoIntegralEeep,
} from "../dominio/modelos";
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
    titulo: "Ensino Fundamental — Manhã/Tarde",
    descricao: "Turnos de 5 tempos de 50 min, disciplinas da BNCC e turmas iniciais.",
  },
  {
    tipo: "medio",
    titulo: "Ensino Médio Regular",
    descricao: "Turnos manhã e noite, componentes da BNCC e professores habilitados.",
  },
  {
    tipo: "integral",
    titulo: "Tempo Integral / EEEP",
    descricao: "9 tempos com almoço, Projeto de Vida e base técnica profissional.",
  },
];

export function PaginaInicial() {
  const router = useRouter();
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projetos = useArmazenamentoProjeto((s) => s.projetos);
  const [dialogoModelos, setDialogoModelos] = useState(false);
  const [excluir, setExcluir] = useState<{ id: string; nome: string } | null>(null);
  const [erroArquivo, setErroArquivo] = useState<string | null>(null);
  const [detalhesErro, setDetalhesErro] = useState<string[]>([]);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const inputArquivo = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

  const irParaProjeto = () => router.push("/projeto/cadastros");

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
      setErroArquivo(erro instanceof Error ? erro.message : "Não foi possível criar o projeto.");
    } finally {
      setOcupado(false);
    }
  }

  async function abrirArquivoSelecionado(arquivo: File, handle?: HandleArquivoSessao) {
    setOcupado(true);
    setErroArquivo(null);
    setDetalhesErro([]);
    try {
      const texto = await arquivo.text();
      const lido = abrirProjetoGradeTexto(texto);
      if (!lido.sucesso || !lido.projeto) {
        setErroArquivo(lido.mensagem ?? "Não foi possível abrir o arquivo.");
        setDetalhesErro(lido.detalhes ?? []);
        return;
      }
      const id = await useArmazenamentoProjeto.getState().criarProjeto(lido.projeto);
      if (handle) {
        registrarHandleSessao(id, handle);
        await useArmazenamentoProjeto.getState().marcarBackupRealizado(handle.name || arquivo.name);
      }
      irParaProjeto();
    } catch (erro) {
      setErroArquivo(erro instanceof Error ? erro.message : "Falha ao ler o arquivo.");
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
    setErroArquivo(null);
    setDetalhesErro([]);
    try {
      const selecionado = await abrirProjetoGradeComSeletor();
      if (!selecionado) return;
      await abrirArquivoSelecionado(selecionado.arquivo, selecionado.handle);
    } catch (erro) {
      setErroArquivo(erro instanceof Error ? erro.message : "Falha ao abrir o seletor de arquivos.");
    } finally {
      setOcupado(false);
    }
  }

  async function explorarExemplo() {
    setOcupado(true);
    setErroArquivo(null);
    setDetalhesErro([]);
    try {
      const resposta = await fetch("/escola-exemplo.grade.json", { cache: "no-store" });
      if (!resposta.ok) throw new Error("Não foi possível carregar a escola de exemplo.");
      const lido = abrirProjetoGradeTexto(await resposta.text());
      if (!lido.sucesso || !lido.projeto) {
        setErroArquivo(lido.mensagem ?? "Escola de exemplo inválida.");
        setDetalhesErro(lido.detalhes ?? []);
        return;
      }
      await useArmazenamentoProjeto.getState().criarProjeto(lido.projeto);
      irParaProjeto();
    } catch (erro) {
      setErroArquivo(erro instanceof Error ? erro.message : "Falha ao carregar exemplo.");
    } finally {
      setOcupado(false);
    }
  }

  async function abrirProjeto(id: string) {
    setOcupado(true);
    try {
      const aberto = await useArmazenamentoProjeto.getState().abrirProjeto(id);
      if (aberto) irParaProjeto();
      else {
        setErroArquivo("O projeto não pôde ser lido do armazenamento local.");
      }
    } finally {
      setOcupado(false);
    }
  }

  async function duplicarProjeto(id: string) {
    setOcupado(true);
    try {
      const novo = await useArmazenamentoProjeto.getState().duplicarProjeto(id);
      if (novo) setMensagem("Projeto duplicado neste dispositivo.");
    } finally {
      setOcupado(false);
    }
  }

  async function exportarProjeto(id: string) {
    const projeto = await useArmazenamentoProjeto.getState().obterProjetoLocal(id);
    if (projeto) baixarProjetoGrade(projeto);
    else setErroArquivo("Não foi possível localizar o projeto para exportar.");
  }

  async function confirmarExclusao() {
    if (!excluir) return;
    setOcupado(true);
    try {
      await useArmazenamentoProjeto.getState().excluirProjeto(excluir.id);
      setMensagem("Projeto excluído deste dispositivo.");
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
          <div className="flex items-center gap-2">
            <IndicadorRede />
            <p className="hidden items-center gap-1.5 text-xs font-medium text-tinta-secundaria sm:inline-flex">
              <LockKeyhole aria-hidden="true" size={14} />
              Dados salvos apenas neste dispositivo
            </p>
          </div>
        </div>
      </header>

      <main id="conteudo-principal" className="mx-auto max-w-[1320px] px-4 py-6">
        <div className="mb-5">
          <h1 className="text-xl font-semibold tracking-tight text-tinta sm:text-2xl">
            Projetos escolares
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">
            Organize calendário, espaços, disciplinas, turmas, professores e matriz curricular com
            armazenamento local no navegador. Sem login e sem banco na nuvem.
          </p>
        </div>

        {erroArquivo ? (
          <div
            role="alert"
            className="mb-4 rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-sm text-erro-texto"
          >
            <p className="font-semibold">{erroArquivo}</p>
            {detalhesErro.length > 0 ? (
              <ul className="mt-1 list-inside list-disc text-xs">
                {detalhesErro.map((detalhe) => (
                  <li key={detalhe}>{detalhe}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {mensagem ? (
          <div
            role="status"
            className="mb-4 rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-sm text-valido-texto"
          >
            {mensagem}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-labelledby="titulo-projetos" className="min-w-0">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 id="titulo-projetos" className="text-sm font-semibold uppercase tracking-wide text-tinta-secundaria">
                Seus projetos
              </h2>
              <span className="text-xs tabular-nums text-tinta-auxiliar">
                {carregado ? `${projetos.length} projeto(s)` : "Carregando…"}
              </span>
            </div>

            {!carregado ? (
              <div role="status" aria-live="polite" className="rounded-md border border-borda bg-painel p-4">
                <div className="h-4 w-48 rounded-sm bg-secundaria" />
                <div className="mt-2 h-4 w-72 max-w-full rounded-sm bg-secundaria" />
                <span className="sr-only">Carregando projetos locais…</span>
              </div>
            ) : projetos.length === 0 ? (
              <EstadoVazio
                titulo="Nenhum projeto salvo ainda"
                descricao="Crie a partir de um modelo pronto, importe uma planilha CSV/Excel ou abra um arquivo .grade.json existente."
                acao={
                  <Botao variante="primario" onClick={() => setDialogoModelos(true)} disabled={ocupado}>
                    <Plus aria-hidden="true" size={16} />
                    Criar primeiro projeto
                  </Botao>
                }
              />
            ) : (
              <ul className="divide-y divide-borda rounded-md border border-borda bg-painel">
                {projetos.map((projeto) => (
                  <li key={projeto.id} className="p-3 sm:p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-tinta">
                          {projeto.nomeEscola}
                        </h3>
                        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-tinta-secundaria">
                          <span className="tabular-nums">Ano letivo {projeto.anoLetivo}</span>
                          <span className="tabular-nums">{projeto.turmas} turma(s)</span>
                          <span className="tabular-nums">{projeto.professores} professor(es)</span>
                          <span>Editado em {formatarDataHora(projeto.atualizadoEm)}</span>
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

          <aside aria-labelledby="titulo-comecar" className="min-w-0">
            <div className="rounded-md border border-borda bg-painel">
              <div className="border-b border-borda px-4 py-3">
                <h2 id="titulo-comecar" className="text-sm font-semibold text-tinta">
                  Começar um projeto
                </h2>
                <p className="mt-1 text-xs text-tinta-secundaria">
                  Escolha a origem dos dados escolares. Tudo permanece neste dispositivo.
                </p>
              </div>
              <div className="divide-y divide-borda">
                <button
                  type="button"
                  onClick={() => setDialogoModelos(true)}
                  disabled={ocupado}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-60"
                >
                  <GraduationCap aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-marca-texto" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-tinta">
                      Modelo pronto da rede pública
                    </span>
                    <span className="mt-0.5 block text-xs text-tinta-secundaria">
                      Fundamental, Médio Regular ou Tempo Integral / EEEP já estruturados.
                    </span>
                  </span>
                  <ArrowRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-tinta-auxiliar" />
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/importar")}
                  disabled={ocupado}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-60"
                >
                  <FileSpreadsheet aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-marca-texto" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-tinta">
                      Importar planilha (CSV/Excel)
                    </span>
                    <span className="mt-0.5 block text-xs text-tinta-secundaria">
                      Assistente em 4 etapas com modelo .xlsx, mapeamento e pré-validação.
                    </span>
                  </span>
                  <ArrowRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-tinta-auxiliar" />
                </button>
                <button
                  type="button"
                  onClick={() => void solicitarAberturaArquivo()}
                  disabled={ocupado}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-60"
                >
                  <FileJson aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-marca-texto" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-tinta">
                      Abrir arquivo local (.grade.json)
                    </span>
                    <span className="mt-0.5 block text-xs text-tinta-secundaria">
                      Leia um backup portátil validado pelo contrato v1.
                    </span>
                  </span>
                  <ArrowRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-tinta-auxiliar" />
                </button>
                <button
                  type="button"
                  onClick={() => void explorarExemplo()}
                  disabled={ocupado}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-60"
                >
                  <Library aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-marca-texto" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-tinta">
                      Explorar escola de exemplo
                    </span>
                    <span className="mt-0.5 block text-xs text-tinta-secundaria">
                      Abra uma escola sintética completa para conhecer os cadastros.
                    </span>
                  </span>
                  <ArrowRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-tinta-auxiliar" />
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-tinta-auxiliar">
              O GeraTable salva os projetos no IndexedDB deste navegador. Exporte o backup{" "}
              <span className="font-medium text-tinta-secundaria">.grade.json</span> para levar os
              dados a outro computador.
            </p>
            <input
              ref={inputArquivo}
              type="file"
              accept=".grade.json,application/json"
              className="sr-only"
              aria-label="Selecionar arquivo .grade.json"
              onChange={(evento) => {
                const arquivo = evento.target.files?.[0];
                if (arquivo) void abrirArquivoSelecionado(arquivo);
              }}
            />
          </aside>
        </div>
      </main>

      <Dialogo
        aberto={dialogoModelos}
        aoMudarAberto={setDialogoModelos}
        titulo="Modelo pronto da rede pública"
        descricao="Escolha um ponto de partida válido pelo contrato .grade.json v1. Você poderá editar todos os cadastros depois."
        largura="md"
      >
        <div className="flex flex-col gap-2">
          {MODELOS.map((modelo) => (
            <button
              key={modelo.tipo}
              type="button"
              disabled={ocupado}
              onClick={() => void criarDoModelo(modelo.tipo)}
              className="rounded-md border border-borda bg-painel px-3 py-2.5 text-left hover:border-marca hover:bg-marca-tinta/40 focus-visible:outline-2 focus-visible:outline-foco disabled:opacity-60"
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
        titulo="Excluir projeto local"
        descricao="Esta ação remove o projeto do IndexedDB deste dispositivo e não pode ser desfeita."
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
        <p className="text-sm text-tinta">
          Confirmar a exclusão de <strong>{excluir?.nome}</strong>? Exporte um backup antes se
          precisar guardar uma cópia.
        </p>
      </Dialogo>
    </div>
  );
}
