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
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { criarModeloFundamental, criarModeloMedioRegular, criarModeloTempoIntegralEeep } from "../dominio/modelos";
import { contar } from "../dominio/utilidades";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import {
  ErroArquivoGrade,
  abrirProjetoGradeComSeletor,
  lerProjetoGrade,
  registrarHandleSessao,
  salvarProjetoGrade,
  suportaFileSystemAccess,
  type HandleArquivoSessao,
} from "../servicos/arquivo-grade";
import { MarcaGeraTable } from "./marca";
import { IndicadorRede } from "./pwa";
import { useAviso } from "./ui/aviso";
import { Botao } from "./ui/botao";
import { Dialogo } from "./ui/dialogo";
import { LinhaQueAbre, Lista } from "./ui/lista";
import { EstadoVazio } from "./ui/tabela";

const DATA_E_HORA = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

const MODELOS = [
  { titulo: "Modelo de Ensino Fundamental", detalhe: "Manhã e tarde, 5 tempos por turno", criar: criarModeloFundamental },
  { titulo: "Modelo de Ensino Médio", detalhe: "Manhã e noite, 5 tempos por turno", criar: criarModeloMedioRegular },
  {
    titulo: "Modelo de Tempo Integral / EEEP",
    detalhe: "9 tempos com almoço e base técnica",
    criar: criarModeloTempoIntegralEeep,
  },
];

/** De onde vêm os dados do novo projeto. */
function Origem({
  Icone,
  titulo,
  detalhe,
  ...props
}: { Icone: LucideIcon; titulo: string; detalhe?: string } & ComponentProps<"button">) {
  return (
    <li>
      <button
        type="button"
        className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-60"
        {...props}
      >
        <Icone aria-hidden="true" size={18} className="shrink-0 text-marca-texto" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-tinta">{titulo}</span>
          {detalhe ? <span className="block text-xs text-tinta-secundaria">{detalhe}</span> : null}
        </span>
        <ArrowRight aria-hidden="true" size={16} className="shrink-0 text-tinta-auxiliar" />
      </button>
    </li>
  );
}

function MensagemDeErro({ erro }: { erro: unknown }) {
  const detalhes = erro instanceof ErroArquivoGrade ? erro.detalhes : [];
  return (
    <>
      <p className="font-semibold">{erro instanceof Error ? erro.message : "Não foi possível concluir a ação."}</p>
      {detalhes.length > 0 ? (
        <ul className="mt-1 list-inside list-disc text-xs">
          {detalhes.map((detalhe) => (
            <li key={detalhe}>{detalhe}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** O que a ação devolve é lido do banco local, que pode não ter mais o projeto ou não conseguir lê-lo. */
function exigirLeitura<T>(lido: T | null | false): T {
  if (!lido) throw new Error("O projeto não pôde ser lido do armazenamento local.");
  return lido;
}

export function PaginaInicial() {
  const router = useRouter();
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projetos = useArmazenamentoProjeto((s) => s.projetos);
  const [excluir, setExcluir] = useState<{ id: string; nome: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { aviso, avisar, limparAviso } = useAviso({ className: "mb-4 toque:mb-0" });
  const inputArquivo = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

  /** Uma ação por vez, com o que der errado contado no alto da página. */
  const executar = async (acao: () => Promise<void>) => {
    setOcupado(true);
    limparAviso();
    try {
      await acao();
    } catch (erro) {
      avisar("erro", <MensagemDeErro erro={erro} />);
    } finally {
      setOcupado(false);
    }
  };

  const comecar = async (projeto: ProjetoGrade): Promise<string> => {
    const id = await useArmazenamentoProjeto.getState().criarProjeto(projeto);
    router.push("/projeto");
    return id;
  };

  const abrirArquivo = async (arquivo: File, handle?: HandleArquivoSessao) => {
    const id = await comecar(lerProjetoGrade(await arquivo.text()));
    if (!handle) return;
    registrarHandleSessao(id, handle);
    await useArmazenamentoProjeto.getState().marcarBackupRealizado(handle.name || arquivo.name);
  };

  const pedirArquivo = async () => {
    if (!suportaFileSystemAccess()) {
      inputArquivo.current?.click();
      return;
    }
    const escolhido = await abrirProjetoGradeComSeletor();
    if (escolhido) await abrirArquivo(escolhido.arquivo, escolhido.handle);
  };

  const abrirExemplo = async () => {
    const resposta = await fetch("/escola-exemplo.grade.json", { cache: "no-store" });
    if (!resposta.ok) throw new Error("Não foi possível carregar a escola de exemplo.");
    await comecar(lerProjetoGrade(await resposta.text()));
  };

  const abrirProjeto = async (id: string) => {
    exigirLeitura(await useArmazenamentoProjeto.getState().abrirProjeto(id));
    router.push("/projeto");
  };

  const duplicar = async (id: string) => {
    exigirLeitura(await useArmazenamentoProjeto.getState().duplicarProjeto(id));
    avisar("sucesso", "Projeto duplicado neste dispositivo.");
  };

  const baixarCopia = async (id: string) => {
    const projeto = exigirLeitura(await useArmazenamentoProjeto.getState().obterProjetoLocal(id));
    await salvarProjetoGrade(projeto, { copia: true });
  };

  const confirmarExclusao = async (id: string) => {
    setExcluir(null);
    await useArmazenamentoProjeto.getState().excluirProjeto(id);
    avisar("sucesso", "Projeto excluído deste dispositivo.");
  };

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
          <h1 className="text-xl font-semibold tracking-tight text-tinta sm:text-2xl">Projetos</h1>
          <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">
            Ficam só neste navegador. Para levar um projeto a outro computador, salve o backup dele.
          </p>
        </div>

        {aviso}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          {!carregado ? (
            <div role="status" className="rounded-lg border border-borda bg-painel p-4">
              <div className="h-4 w-48 rounded-sm bg-secundaria" />
              <div className="mt-2 h-4 w-72 max-w-full rounded-sm bg-secundaria" />
              <span className="sr-only">Carregando projetos…</span>
            </div>
          ) : projetos.length === 0 ? (
            <EstadoVazio titulo="Nenhum projeto ainda" />
          ) : (
            <Lista rotulo="Projetos">
              {projetos.map(({ id, nomeEscola, anoLetivo, turmas, professores, atualizadoEm }) => (
                <LinhaQueAbre
                  key={id}
                  acao="Abrir"
                  aoAbrir={() => void executar(() => abrirProjeto(id))}
                  extra={
                    <>
                      <Botao
                        tamanho="sm"
                        aria-label={`Duplicar ${nomeEscola}`}
                        onClick={() => void executar(() => duplicar(id))}
                        disabled={ocupado}
                      >
                        <Copy aria-hidden="true" size={14} />
                        Duplicar
                      </Botao>
                      <Botao
                        tamanho="sm"
                        variante="discreto"
                        aria-label={`Excluir ${nomeEscola}`}
                        onClick={() => setExcluir({ id, nome: nomeEscola })}
                      >
                        <Trash2 aria-hidden="true" size={14} />
                        Excluir
                      </Botao>
                    </>
                  }
                >
                  <span className="min-w-0 basis-full break-words font-semibold">{nomeEscola}</span>
                  <span className="min-w-0 text-xs tabular-nums text-tinta-secundaria">
                    {anoLetivo}, {contar(turmas, "turma", "turmas")} e{" "}
                    {contar(professores, "professor", "professores")}. Editado em{" "}
                    {DATA_E_HORA.format(new Date(atualizadoEm))}
                  </span>
                </LinhaQueAbre>
              ))}
            </Lista>
          )}

          <section aria-labelledby="titulo-comecar" className="overflow-hidden rounded-lg border border-borda bg-painel">
            <h2 id="titulo-comecar" className="border-b border-borda px-4 py-3 text-sm font-semibold text-tinta">
              Começar um projeto
            </h2>
            <ul className="divide-y divide-borda">
              {MODELOS.map(({ titulo, detalhe, criar }) => (
                <Origem
                  key={titulo}
                  Icone={GraduationCap}
                  titulo={titulo}
                  detalhe={detalhe}
                  disabled={ocupado}
                  onClick={() => void executar(async () => void (await comecar(criar())))}
                />
              ))}
              <Origem
                Icone={FileSpreadsheet}
                titulo="Importar planilha CSV ou Excel"
                disabled={ocupado}
                onClick={() => router.push("/importar")}
              />
              <Origem
                Icone={FileJson}
                titulo="Abrir backup .grade.json"
                disabled={ocupado}
                onClick={() => void executar(pedirArquivo)}
              />
              <Origem
                Icone={Library}
                titulo="Explorar escola de exemplo"
                disabled={ocupado}
                onClick={() => void executar(abrirExemplo)}
              />
            </ul>
            <input
              ref={inputArquivo}
              type="file"
              accept=".grade.json,.json,application/json"
              className="sr-only"
              aria-label="Selecionar arquivo .grade.json"
              onChange={(evento) => {
                const arquivo = evento.target.files?.[0];
                evento.target.value = "";
                if (arquivo) void executar(() => abrirArquivo(arquivo));
              }}
            />
          </section>
        </div>
      </main>

      {excluir ? (
        <Dialogo
          aoFechar={() => setExcluir(null)}
          titulo={`Excluir ${excluir.nome}?`}
          largura="sm"
          aoConfirmar={() => void executar(() => confirmarExclusao(excluir.id))}
          confirmar="Excluir projeto"
          bloqueado={ocupado}
          perigo
        >
          <p className="mb-3 text-sm text-tinta">Não dá para desfazer.</p>
          <Botao onClick={() => void executar(() => baixarCopia(excluir.id))} disabled={ocupado}>
            <Download aria-hidden="true" size={15} />
            Baixar backup antes
          </Botao>
        </Dialogo>
      ) : null}
    </div>
  );
}
