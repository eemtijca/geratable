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
  Plus,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { criarModeloFundamental, criarModeloMedioRegular, criarModeloTempoIntegralEeep } from "../dominio/modelos";
import { contar } from "../dominio/utilidades";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { avisar } from "../estado/aviso";
import {
  abrirProjetoGradeComSeletor,
  lerProjetoGrade,
  registrarHandleSessao,
  salvarProjetoGrade,
  suportaFileSystemAccess,
  type HandleArquivoSessao,
} from "../servicos/arquivo-grade";
import { useAcao } from "./acao";
import { entradaGuiada, ROTA_GUIA } from "./guiado/navegacao";
import { MarcaGeraTable } from "./marca";
import { IndicadorRede } from "./indicador-rede";
import { Botao } from "./ui/botao";
import { Dialogo } from "./ui/dialogo";
import { EstadoVazio, LinhaQueAbre, Lista } from "./ui/lista";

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

/** O que a ação devolve é lido do banco local, que pode não ter mais o projeto ou não conseguir lê-lo. */
function exigirLeitura<T>(lido: T | null | false): T {
  if (!lido) throw new Error("O projeto não pôde ser lido do armazenamento local.");
  return lido;
}

export function PaginaInicial() {
  const router = useRouter();
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projetos = useArmazenamentoProjeto((s) => s.projetos);
  const rascunhos = useArmazenamentoProjeto((s) => s.rascunhos);
  const [descartar, setDescartar] = useState<{ id: string; nome: string } | null>(null);
  const [excluir, setExcluir] = useState<{ id: string; nome: string } | null>(null);
  const { ocupado, executar } = useAcao();
  const inputArquivo = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) {
      void useArmazenamentoProjeto.getState().carregarInicial();
    }
  }, []);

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
    const { navegacao, navegar } = useArmazenamentoProjeto.getState();
    if (navegacao.modo === "guiado") {
      await navegar({ tela: entradaGuiada(), ajuste: undefined, idConsulta: undefined, idTurma: undefined, idProfessor: undefined });
      return router.push(ROTA_GUIA);
    }
    router.push("/projeto");
  };

  const preparar = async (id?: string) => {
    const { iniciarRascunho, abrirRascunho } = useArmazenamentoProjeto.getState();
    if (id) await abrirRascunho(id);
    else await iniciarRascunho();
    router.push(ROTA_GUIA);
  };

  const duplicar = async (id: string) => {
    exigirLeitura(await useArmazenamentoProjeto.getState().duplicarProjeto(id));
    avisar({ tipo: "sucesso", texto: "Projeto duplicado neste dispositivo." });
  };

  const baixarCopia = async (id: string) => {
    const projeto = exigirLeitura(await useArmazenamentoProjeto.getState().obterProjetoLocal(id));
    await salvarProjetoGrade(projeto, { copia: true });
  };

  const confirmarExclusao = async (id: string) => {
    setExcluir(null);
    await useArmazenamentoProjeto.getState().excluirProjeto(id);
    avisar({ tipo: "sucesso", texto: "Projeto excluído deste dispositivo." });
  };

  return (
    <div className="min-h-dvh bg-papel">
      <header className="border-b border-borda bg-painel">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-3 px-4">
          <MarcaGeraTable href={undefined} />
          <IndicadorRede />
        </div>
      </header>

      <main id="conteudo-principal" tabIndex={-1} className="mx-auto max-w-[1320px] px-4 py-6 outline-none">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
          <h1 className="text-xl font-semibold tracking-tight text-tinta sm:text-2xl">Projetos</h1>
          <p className="mt-1 max-w-3xl text-sm text-tinta-secundaria">
            Ficam só neste navegador. Para levar um projeto a outro computador, salve o backup dele.
          </p>
          </div>
          <Botao variante="primario" className="min-h-11 transition-none max-sm:w-full" disabled={!carregado || ocupado}
            onClick={() => void executar(() => preparar())}>
            <Plus size={18} aria-hidden="true" /> Começar em branco
          </Botao>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid min-w-0 gap-5">
          {rascunhos.length > 0 && <section aria-labelledby="em-preparacao" className="grid gap-2">
            <h2 id="em-preparacao" className="font-semibold text-tinta">Em preparação</h2>
            <Lista rotulo="Em preparação">
              {rascunhos.map(({ id, nome, atualizadoEm }) => (
                <li key={id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                  <div className="min-w-0 flex-auto">
                    <p className="break-words font-semibold">{nome || "Escola sem nome"}</p>
                    <p className="text-xs text-tinta-secundaria">Editado em {DATA_E_HORA.format(new Date(atualizadoEm))}</p>
                  </div>
                  <Botao className="min-h-11" disabled={ocupado} onClick={() => void executar(() => preparar(id))}>
                    Continuar preparação
                  </Botao>
                  <Botao className="min-h-11" variante="discreto" onClick={() => setDescartar({ id, nome })}>
                    <Trash2 size={15} aria-hidden="true" /> Excluir
                  </Botao>
                </li>
              ))}
            </Lista>
            <p className="text-xs text-tinta-secundaria">Rascunhos ficam neste navegador. O backup fica disponível depois de validar os dados mínimos.</p>
          </section>}
          {rascunhos.length > 0 && projetos.length > 0 && <h2 className="font-semibold text-tinta">Projetos salvos</h2>}
          {!carregado ? (
            <div role="status" className="rounded-lg border border-borda bg-painel p-4">
              <div className="h-4 w-48 rounded-sm bg-secundaria" />
              <div className="mt-2 h-4 w-72 max-w-full rounded-sm bg-secundaria" />
              <span className="sr-only">Carregando projetos…</span>
            </div>
          ) : projetos.length === 0 ? (
            rascunhos.length === 0 && <EstadoVazio titulo="Nenhum projeto ainda"
              descricao="Comece em branco para cadastrar a escola passo a passo no Modo guiado." />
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

          </div>
          <section aria-labelledby="titulo-comecar" className="overflow-hidden rounded-lg border border-borda bg-painel">
            <h2 id="titulo-comecar" className="border-b border-borda px-4 py-3 text-sm font-semibold text-tinta">
              Modelo pronto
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
            </ul>
            <h2 className="border-y border-borda px-4 py-3 text-sm font-semibold text-tinta">Outras formas de começar</h2>
            <ul className="divide-y divide-borda">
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

      {descartar && (
        <Dialogo titulo={`Excluir ${descartar.nome || "esta preparação"}?`} largura="sm" perigo confirmar="Excluir rascunho"
          bloqueado={ocupado} aoFechar={() => setDescartar(null)}
          aoConfirmar={() => void executar(async () => {
            await useArmazenamentoProjeto.getState().excluirRascunho(descartar.id);
            setDescartar(null);
          })}>
          <p className="text-sm">Um rascunho só existe neste navegador e ainda não tem backup portátil. A exclusão não pode ser desfeita.</p>
        </Dialogo>
      )}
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
