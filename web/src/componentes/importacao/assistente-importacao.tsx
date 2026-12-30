"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { conferirProjeto } from "../../dominio/coerencia";
import { lerCsv, type AbaPlanilha } from "../../dominio/importacao/codificacao";
import { importar, resumirMudancas, type AbaMapeada } from "../../dominio/importacao/importar";
import { mapearAba } from "../../dominio/importacao/sinonimos";
import { criarProjetoEmBranco } from "../../dominio/modelos";
import { contar, enumerar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { baixarArquivoParaDispositivo } from "../../servicos/compartilhamento";
import { aplicarOperacao } from "../edicao";
import { MarcaGeraTable } from "../marca";
import { useAviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Opcao } from "../ui/interruptor";
import { useMidia } from "../ui/midia";
import { Recolhido } from "../ui/recolhido";
import { Seletor } from "../ui/seletor";
import { cn } from "../ui/utilitarios";
import { ConferenciaDaAba } from "./conferencia-aba";

// O seletor de arquivos do Android filtra pelo tipo MIME e registra .csv como
// text/comma-separated-values; só com a extensão, a planilha aparece desabilitada na lista.
const TIPOS_ACEITOS = [
  ".csv",
  "text/csv",
  "text/comma-separated-values",
  ".xlsx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

const NOVO = "novo";

async function lerPlanilha(arquivo: File): Promise<AbaPlanilha[]> {
  const extensao = arquivo.name.toLowerCase().slice(arquivo.name.lastIndexOf("."));
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  if (extensao === ".csv") return [lerCsv(bytes, arquivo.name.slice(0, -extensao.length))];
  if (extensao !== ".xlsx") throw new Error("Formato não suportado. Envie arquivos .xlsx ou .csv.");
  const { lerXlsx } = await import("../../dominio/importacao/planilha");
  return lerXlsx(bytes).catch(() => {
    throw new Error(`${arquivo.name} não abriu como planilha do Excel. Salve-o de novo como .xlsx.`);
  });
}

async function baixarModelo(): Promise<void> {
  const { gerarPlanilhaModeloXlsx } = await import("../../dominio/importacao/planilha");
  baixarArquivoParaDispositivo(
    new File([await gerarPlanilhaModeloXlsx()], "planilha-modelo-geratable.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
}

export function AssistenteImportacao() {
  const router = useRouter();
  const carregado = useArmazenamentoProjeto((s) => s.carregado);
  const projetos = useArmazenamentoProjeto((s) => s.projetos);
  const [emBranco] = useState(() => criarProjetoEmBranco("Minha escola", new Date().getFullYear()));
  const [nome, setNome] = useState(emBranco.projeto.nomeEscola);
  const [ano, setAno] = useState(emBranco.projeto.anoLetivo);
  /** O projeto que recebe a planilha, ou `null` para criar um. */
  const [existente, setExistente] = useState<ProjetoGrade | null>(null);
  const [retirar, setRetirar] = useState(false);
  const [arquivos, setArquivos] = useState<string[]>([]);
  const [abas, setAbas] = useState<AbaMapeada[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const { aviso, avisar, limparAviso } = useAviso({ className: "mb-4 toque:mb-0" });

  useEffect(() => {
    if (!useArmazenamentoProjeto.getState().carregado) void useArmazenamentoProjeto.getState().carregarInicial();
  }, []);

  const importacao = useMemo(() => {
    if (abas.length === 0) return null;
    const { projeto, leituras, ficam } = importar(existente ?? emBranco, abas, existente !== null && retirar);
    const mudancas = resumirMudancas(existente, projeto);
    const conferencia = conferirProjeto(projeto);
    const impedimento = leituras.every(({ aceitas }) => aceitas === 0)
      ? "Nenhuma linha entra ainda. Confira o que cada aba traz."
      : mudancas.length === 0
        ? "O projeto já tem tudo o que a planilha traz."
        : conferencia.ok
          ? null
          : conferencia.motivo;
    return { projeto: conferencia.ok ? conferencia.projeto : projeto, leituras, ficam, mudancas, impedimento };
  }, [abas, emBranco, existente, retirar]);
  const comErro = importacao?.leituras.reduce((soma, { linhas, aceitas }) => soma + linhas.length - aceitas, 0) ?? 0;

  const executar = async (acao: () => Promise<void>) => {
    limparAviso();
    setOcupado(true);
    try {
      await acao();
    } catch (erro) {
      avisar("erro", erro instanceof Error ? erro.message : "Não foi possível concluir.");
    } finally {
      setOcupado(false);
    }
  };

  const abrirArquivos = (escolhidos: File[]) =>
    executar(async () => {
      const lidas = (await Promise.all(escolhidos.map(lerPlanilha))).flat().filter(({ linhas }) => linhas.length > 0);
      if (lidas.length === 0) throw new Error("Não há linhas abaixo do cabeçalho.");
      setArquivos(escolhidos.map(({ name }) => name));
      setAbas(lidas.map(mapearAba));
    });

  const escolherDestino = (id: string) =>
    executar(async () =>
      setExistente(id === NOVO ? null : await useArmazenamentoProjeto.getState().obterProjetoLocal(id)),
    );

  const concluir = () =>
    executar(async () => {
      const { projeto } = importacao!;
      const { abrirProjeto, criarProjeto } = useArmazenamentoProjeto.getState();
      if (existente) {
        if (!(await abrirProjeto(existente.projeto.id))) throw new Error("Não foi possível abrir o projeto.");
        const motivo = aplicarOperacao({ ok: true, projeto, descricao: "Planilha importada." });
        if (motivo) throw new Error(motivo);
      } else {
        await criarProjeto({ ...projeto, projeto: { ...projeto.projeto, nomeEscola: nome.trim(), anoLetivo: ano } });
      }
      router.push("/projeto");
    });

  if (!carregado) {
    return (
      <main id="conteudo-principal" className="min-h-dvh bg-papel px-4 py-8" role="status">
        Carregando…
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-papel">
      <header className="border-b border-borda bg-painel">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-4">
          <MarcaGeraTable href="/" compacta />
          <Link
            href="/"
            prefetch={false}
            className="text-sm font-medium text-marca-texto underline-offset-2 hover:underline toque:inline-flex toque:min-h-11 toque:items-center"
          >
            Voltar aos projetos
          </Link>
        </div>
      </header>
      <main id="conteudo-principal" className="mx-auto max-w-[1440px] px-3 py-4 pb-20 sm:px-4 md:pb-6">
        <h1 className="mb-3 text-xl font-semibold tracking-tight text-tinta sm:text-2xl">Importar planilha</h1>
        {aviso}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(340px,420px)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-borda bg-painel p-3 sm:p-4">
            <EscolhaDosArquivos nomes={arquivos} ocupado={ocupado} aoEscolher={abrirArquivos} />
            {importacao ? (
              <>
                <div className="flex flex-wrap items-end gap-3 *:min-w-0 *:flex-1 *:basis-64">
                  {projetos.length > 0 ? (
                    <Campo id="importar-destino" rotulo="Projeto de destino">
                      <Seletor
                        id="importar-destino"
                        valor={existente?.projeto.id ?? NOVO}
                        aoMudarValor={(id) => void escolherDestino(id)}
                        disabled={ocupado}
                        opcoes={[
                          { valor: NOVO, rotulo: "Novo projeto" },
                          ...projetos.map(({ id, nomeEscola }) => ({ valor: id, rotulo: nomeEscola })),
                        ]}
                      />
                    </Campo>
                  ) : null}
                  {existente ? (
                    <Opcao
                      rotulo="Retirar do projeto o que não está na planilha"
                      marcado={retirar}
                      aoMudarMarcado={setRetirar}
                    />
                  ) : (
                    <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
                      <Campo id="importar-nome" rotulo="Nome da escola">
                        <Entrada
                          id="importar-nome"
                          value={nome}
                          maxLength={160}
                          onChange={(evento) => setNome(evento.target.value)}
                        />
                      </Campo>
                      <Campo id="importar-ano" rotulo="Ano letivo">
                        <EntradaNumerica id="importar-ano" minimo={2000} maximo={2100} valor={ano} aoMudarValor={setAno} />
                      </Campo>
                    </div>
                  )}
                </div>
                <div role="status" className="flex flex-col gap-2 text-sm">
                  {importacao.impedimento ? (
                    <p className="text-atencao-texto">{importacao.impedimento}</p>
                  ) : (
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                      {importacao.mudancas.map(([verbo, itens]) => (
                        <Fragment key={verbo}>
                          <dt className="text-tinta-secundaria">{verbo}</dt>
                          <dd className="text-tinta">{itens}</dd>
                        </Fragment>
                      ))}
                    </dl>
                  )}
                  {comErro > 0 ? (
                    <p className="text-erro-texto">
                      {contar(comErro, "linha com erro fica", "linhas com erro ficam")} de fora.
                    </p>
                  ) : null}
                </div>
                {importacao.ficam.length > 0 ? (
                  <Recolhido titulo="O que não sai do projeto">
                    <ul className="flex flex-col gap-1 px-4 py-3 text-[13px] text-tinta-secundaria">
                      {importacao.ficam.map((motivo) => (
                        <li key={motivo}>{motivo}</li>
                      ))}
                    </ul>
                  </Recolhido>
                ) : null}
                <Botao
                  variante="primario"
                  disabled={ocupado || importacao.impedimento !== null || (!existente && !nome.trim())}
                  onClick={() => void concluir()}
                >
                  Importar
                </Botao>
              </>
            ) : null}
          </div>
          {importacao ? (
            <div className="flex min-w-0 flex-col gap-3">
              {abas.map((aba, i) => (
                <ConferenciaDaAba
                  key={i}
                  aba={aba}
                  leitura={importacao.leituras[i]!}
                  aoMudar={(nova) => setAbas(abas.map((atual) => (atual === aba ? nova : atual)))}
                />
              ))}
            </div>
          ) : (
            <section className="flex flex-col items-start gap-3 rounded-lg border border-borda bg-painel p-3 sm:p-4">
              <h2 className="text-sm font-semibold text-tinta">Ainda não tem a planilha?</h2>
              <p className="text-[13px] text-tinta-secundaria">
                O modelo traz uma aba para cada cadastro e exemplos de preenchimento.
              </p>
              <Botao onClick={() => void executar(baixarModelo)} disabled={ocupado}>
                <Download aria-hidden="true" size={16} />
                Baixar modelo (.xlsx)
              </Botao>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

/** Onde se escolhem ou soltam os arquivos; depois de lidos, o que se escolheu. */
function EscolhaDosArquivos({
  nomes,
  ocupado,
  aoEscolher,
}: {
  nomes: string[];
  ocupado: boolean;
  aoEscolher: (arquivos: File[]) => void;
}) {
  const [arrastando, setArrastando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const toque = useMidia("(pointer: coarse)");
  const lidos = nomes.length > 0;
  const Icone = lidos ? FileSpreadsheet : Upload;
  const receber = (arquivos: File[]) => {
    if (arquivos.length > 0) aoEscolher(arquivos);
  };
  return (
    <div
      onDragOver={(evento) => {
        evento.preventDefault();
        setArrastando(true);
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(evento) => {
        evento.preventDefault();
        setArrastando(false);
        receber(Array.from(evento.dataTransfer.files));
      }}
      className={cn(
        "flex items-center gap-3 rounded-md border-2 border-dashed p-3",
        !lidos && "flex-col py-6 text-center",
        arrastando ? "border-marca bg-marca-tinta" : "border-borda-controle bg-papel",
      )}
    >
      <Icone aria-hidden="true" size={22} className="shrink-0 text-marca-texto" />
      <div className="min-w-0 flex-1 text-sm text-tinta">
        {lidos ? (
          <p className="break-words font-semibold">{enumerar(nomes)}</p>
        ) : (
          <>
            <p className="font-medium">{toque ? "Planilhas .xlsx ou .csv" : "Arraste planilhas .xlsx ou .csv"}</p>
            <p className="mt-1 text-xs text-tinta-secundaria">Elas não saem deste dispositivo.</p>
          </>
        )}
      </div>
      <Botao
        variante={lidos ? "secundario" : "primario"}
        tamanho={lidos ? "sm" : "md"}
        disabled={ocupado}
        onClick={() => entrada.current?.click()}
      >
        {lidos ? "Trocar" : "Selecionar arquivo"}
      </Botao>
      <input
        ref={entrada}
        type="file"
        multiple
        accept={TIPOS_ACEITOS}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(evento) => {
          const escolhidos = Array.from(evento.target.files ?? []);
          evento.target.value = "";
          receber(escolhidos);
        }}
      />
    </div>
  );
}
