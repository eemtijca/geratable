"use client";

import { useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import { AlertTriangle, Download, Loader2, Save, Share2, type LucideIcon } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { tipoSalaSchema } from "../../contratos/enums";
import { ROTULOS_TIPO_SALA } from "../../dominio/cadastros";
import {
  resolverConfiguracao,
  type ConfiguracaoExportacao,
  type FiltrosExportacao,
  type LayoutPdf,
} from "../../dominio/exportacao/configuracao";
import { prepararExportacao } from "../../dominio/exportacao/preparacao";
import { ROTULOS_LAYOUT, type BrasaoArmazenado } from "../../dominio/exportacao/tipos";
import { contar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto, useCenarioAtivo } from "../../estado/armazenamento";
import { suportaFileSystemAccess } from "../../servicos/arquivo-grade";
import { salvarBackup } from "../../servicos/backup-projeto";
import { repositorioLocal } from "../../servicos/banco-local";
import { normalizarBrasao } from "../../servicos/brasao-local";
import { baixarArquivoParaDispositivo, compartilharOuBaixar } from "../../servicos/compartilhamento";
import { compartilhaFormato, gerarArquivo, type FormatoArquivo } from "../../servicos/exportacao/arquivo";
import { CabecalhoPagina } from "../shell-projeto";
import { Aba, Abas, AbasLista, PainelAba } from "../ui/abas";
import { useAviso } from "../ui/aviso";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import { Opcao } from "../ui/interruptor";
import { Recolhido } from "../ui/recolhido";
import { Segmentado } from "../ui/segmentado";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo, type OpcaoMultipla } from "../ui/seletor-multiplo";
import { CampoBrasao } from "./brasao";
import { PreviaExportacao } from "./previa-exportacao";

const FORMATOS: { valor: FormatoArquivo; aba: string; acao: string }[] = [
  { valor: "pdf", aba: "PDF", acao: "Baixar PDF" },
  { valor: "excel", aba: "Excel", acao: "Baixar Excel (.xlsx)" },
  { valor: "backup", aba: "Backup .grade.json", acao: "Salvar Backup (.grade.json)" },
];

const LAYOUTS = Object.entries(ROTULOS_LAYOUT).map(([valor, rotulo]) => ({ valor, rotulo }));

const ESTILOS = [
  { valor: "colorido", rotulo: "Colorido Pastel" },
  { valor: "monocromatico", rotulo: "Econômico P&B" },
] as const;

function IconeDaAcao({ Icone, ocupada }: { Icone: LucideIcon; ocupada: boolean }) {
  const Atual = ocupada ? Loader2 : Icone;
  return <Atual aria-hidden="true" size={15} className={ocupada ? "animate-spin" : undefined} />;
}

/** O que a exportação guarda neste dispositivo, fora do projeto. */
interface Guardado {
  idProjeto: string;
  preferencias: unknown;
  brasao: BrasaoArmazenado | null;
}

export function CentralExportacao() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idProjeto = projeto?.projeto.id;
  const [guardado, setGuardado] = useState<Guardado | null>(null);

  useEffect(() => {
    if (!idProjeto) return;
    let ativo = true;
    void Promise.all([
      repositorioLocal.obterPreferenciasExportacao(idProjeto).catch(() => null),
      repositorioLocal.obterBrasao(idProjeto).catch(() => null),
    ]).then(([preferencias, brasao]) => {
      if (ativo) setGuardado({ idProjeto, preferencias, brasao });
    });
    return () => {
      ativo = false;
    };
  }, [idProjeto]);

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-2 sm:px-4">
      <CabecalhoPagina titulo="Central de Exportação" />
      {projeto && guardado && guardado.idProjeto === idProjeto ? (
        <Central key={idProjeto} projeto={projeto} guardado={guardado} />
      ) : null}
    </div>
  );
}

function Central({ projeto, guardado }: { projeto: ProjetoGrade; guardado: Guardado }) {
  const idCenario = useCenarioAtivo()?.id ?? projeto.cenarios[0]!.id;
  const [config, setConfig] = useState(() => resolverConfiguracao(projeto, guardado.preferencias));
  const [brasao, setBrasao] = useState(guardado.brasao);
  const [formato, setFormato] = useState<FormatoArquivo>("pdf");
  const [ocupado, setOcupado] = useState<"baixar" | "compartilhar" | "brasao" | null>(null);
  /** Arquivo gerado que espera um novo toque para o navegador abrir o menu do dispositivo. */
  const [pronto, setPronto] = useState<File | null>(null);
  const { aviso, avisar, limparAviso } = useAviso({ className: "mb-3 toque:mb-0" });

  const configAdiada = useDeferredValue(config);
  const dados = useMemo(
    () => prepararExportacao(projeto, idCenario, configAdiada),
    [projeto, idCenario, configAdiada],
  );

  const mudar = (parte: Partial<ConfiguracaoExportacao>) => {
    const nova = { ...config, ...parte };
    setConfig(nova);
    setPronto(null);
    // Sem onde gravar, a escolha vale até a tela fechar.
    void repositorioLocal.salvarPreferenciasExportacao(guardado.idProjeto, nova).catch(() => undefined);
  };

  const executar = async (tipo: NonNullable<typeof ocupado>, acao: () => Promise<void>) => {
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
  };

  const gerar = () => gerarArquivo(formato, { projeto, idCenario, config, brasao });

  const guardarBackup = async (copia: boolean) => {
    const retorno = await salvarBackup({ copia });
    if (retorno) avisar(retorno.tipo, retorno.texto);
  };

  const baixar = () =>
    executar("baixar", async () => {
      if (formato === "backup") return guardarBackup(false);
      const arquivo = await gerar();
      baixarArquivoParaDispositivo(arquivo);
      avisar("sucesso", `Arquivo baixado: ${arquivo.name}`);
    });

  const compartilhar = (gerado: File | null) =>
    executar("compartilhar", async () => {
      const arquivo = gerado ?? (await gerar());
      const { modo } = await compartilharOuBaixar(arquivo, {
        titulo: arquivo.name,
        permiteNovoToque: gerado === null,
      });
      if (modo === "aguarda_toque") setPronto(arquivo);
      if (modo === "compartilhado") avisar("sucesso", "Arquivo enviado ao menu de compartilhamento.");
      if (modo !== "download") return;
      if (formato === "backup") await useArmazenamentoProjeto.getState().marcarBackupRealizado(arquivo.name);
      avisar("sucesso", `Não foi possível compartilhar. Arquivo baixado: ${arquivo.name}`);
    });

  const trocarBrasao = (arquivo: File) =>
    executar("brasao", async () => {
      const novo = await normalizarBrasao(guardado.idProjeto, arquivo);
      await repositorioLocal.salvarBrasao(novo);
      setBrasao(novo);
      avisar("sucesso", `Brasão ${novo.nomeArquivo} salvo somente neste dispositivo.`);
    });

  const removerBrasao = () =>
    executar("brasao", async () => {
      await repositorioLocal.removerBrasao(guardado.idProjeto);
      setBrasao(null);
      avisar("sucesso", "Brasão removido deste dispositivo.");
    });

  const { cabecalho, detalhes, pdf } = config;
  const filtrosAtivos = Object.values(config.filtros).filter((selecao) => selecao !== null).length;

  return (
    <>
      {aviso}
      {dados.temResultado || formato === "backup" ? null : (
        <p className="mb-3 flex items-start gap-2 rounded-md border border-atencao-texto/40 bg-atencao-fundo px-3 py-2 text-sm text-atencao-texto">
          <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
          Este cenário ainda não tem grade, e o arquivo sairá vazio.
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(340px,420px)_minmax(0,1fr)]">
        <Abas
          value={formato}
          onValueChange={(valor) => {
            setFormato(valor as FormatoArquivo);
            setPronto(null);
          }}
          className="min-w-0 rounded-lg border border-borda bg-painel p-3 sm:p-4"
        >
          <AbasLista aria-label="Tipo de exportação" className="w-full">
            {FORMATOS.map(({ valor, aba }) => (
              <Aba key={valor} value={valor} className="flex-auto justify-center px-3 text-[13px]">
                {aba}
              </Aba>
            ))}
          </AbasLista>

          <PainelAba value={formato} className="mt-4 flex flex-col gap-4">
            {formato === "pdf" ? (
              <Campo id="exportacao-layout-pdf" rotulo="Layout">
                <Seletor
                  id="exportacao-layout-pdf"
                  valor={pdf.layout}
                  aoMudarValor={(layout) => mudar({ pdf: { ...pdf, layout: layout as LayoutPdf } })}
                  opcoes={LAYOUTS}
                />
              </Campo>
            ) : null}
            {formato === "pdf" && pdf.layout === "professores" ? (
              <div>
                <Opcao
                  rotulo="Dois professores por página, quando couberem"
                  marcado={pdf.professoresPorPagina === 2}
                  aoMudarMarcado={(dois) => mudar({ pdf: { ...pdf, professoresPorPagina: dois ? 2 : 1 } })}
                />
                <Opcao
                  rotulo="Linha para assinatura"
                  marcado={pdf.incluirLinhaAssinatura}
                  aoMudarMarcado={(incluirLinhaAssinatura) => mudar({ pdf: { ...pdf, incluirLinhaAssinatura } })}
                />
              </div>
            ) : null}
            {formato === "pdf" && pdf.layout === "quadro_mestre" ? (
              <Opcao
                rotulo="Folha A4 no lugar da A3, em mais páginas"
                marcado={pdf.formatoQuadroMestre === "a4"}
                aoMudarMarcado={(a4) => mudar({ pdf: { ...pdf, formatoQuadroMestre: a4 ? "a4" : "a3" } })}
              />
            ) : null}
            {formato === "excel" ? (
              <Opcao
                rotulo="Uma aba para cada turma e professor"
                marcado={config.excel.abasIndividuais}
                aoMudarMarcado={(abasIndividuais) => mudar({ excel: { abasIndividuais } })}
              />
            ) : null}
            {formato === "excel" && detalhes.ocultarProfessores ? (
              <p className="text-[13px] text-atencao-texto">
                Os nomes dos professores, ocultos nas aulas, continuam nas abas deles, em “Resumo e Lotação” e em “Base
                Plana (Dados)”.
              </p>
            ) : null}
            {formato === "backup" ? (
              <SituacaoDoBackup />
            ) : (
              <Segmentado
                rotulo="Estilo de impressão"
                opcoes={ESTILOS}
                valor={config.estilo}
                aoMudar={(estilo) => mudar({ estilo })}
              />
            )}

            {pronto ? (
              <div role="status" className="flex flex-col gap-2 rounded-md border border-info-texto/40 bg-info-fundo p-3">
                <p className="break-words text-sm text-info-texto">
                  <strong>{pronto.name}</strong> está pronto.
                </p>
                <Botao variante="primario" onClick={() => compartilhar(pronto)}>
                  <Share2 aria-hidden="true" size={15} />
                  Escolher onde compartilhar
                </Botao>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Botao variante="primario" className="flex-1" onClick={baixar} disabled={ocupado !== null}>
                <IconeDaAcao Icone={formato === "backup" ? Save : Download} ocupada={ocupado === "baixar"} />
                {FORMATOS.find(({ valor }) => valor === formato)!.acao}
              </Botao>
              {compartilhaFormato(formato) ? (
                <Botao onClick={() => compartilhar(null)} disabled={ocupado !== null}>
                  <IconeDaAcao Icone={Share2} ocupada={ocupado === "compartilhar"} />
                  Compartilhar
                </Botao>
              ) : null}
              {formato === "backup" && suportaFileSystemAccess() ? (
                <Botao
                  className="w-full"
                  onClick={() => executar("baixar", () => guardarBackup(true))}
                  disabled={ocupado !== null}
                >
                  <Download aria-hidden="true" size={15} />
                  Baixar cópia (.grade.json)
                </Botao>
              ) : null}
            </div>

            {formato === "backup" ? null : (
              <Recolhido titulo="O que aparece nas aulas">
                <div className="px-4 py-2">
                  <Opcao
                    rotulo="Nome completo da disciplina"
                    marcado={detalhes.disciplina === "nome"}
                    aoMudarMarcado={(sim) => mudar({ detalhes: { ...detalhes, disciplina: sim ? "nome" : "sigla" } })}
                  />
                  <Opcao
                    rotulo="Professores"
                    marcado={!detalhes.ocultarProfessores}
                    aoMudarMarcado={(sim) => mudar({ detalhes: { ...detalhes, ocultarProfessores: !sim } })}
                  />
                  <Opcao
                    rotulo="Sala"
                    marcado={detalhes.incluirSala}
                    aoMudarMarcado={(incluirSala) => mudar({ detalhes: { ...detalhes, incluirSala } })}
                  />
                </div>
              </Recolhido>
            )}
            {formato === "pdf" ? (
              <Recolhido titulo="Cabeçalho, brasão e rodapé">
                <div className="flex flex-col gap-3 px-4 py-3">
                  <Campo id="exportacao-vigencia" rotulo="Vigência (opcional)">
                    <Entrada
                      id="exportacao-vigencia"
                      value={cabecalho.subtituloVigencia}
                      maxLength={120}
                      placeholder="Ex.: Válido a partir de 02/02/2027"
                      onChange={(evento) => mudar({ cabecalho: { subtituloVigencia: evento.target.value } })}
                    />
                  </Campo>
                  <CampoBrasao
                    brasao={brasao}
                    ocupado={ocupado !== null}
                    aoEscolher={trocarBrasao}
                    aoRemover={removerBrasao}
                  />
                  <Opcao
                    rotulo="Rodapé com data e número da página"
                    marcado={detalhes.incluirRodape}
                    aoMudarMarcado={(incluirRodape) => mudar({ detalhes: { ...detalhes, incluirRodape } })}
                  />
                </div>
              </Recolhido>
            ) : null}
            {formato === "backup" ? null : (
              <Recolhido titulo={filtrosAtivos > 0 ? `Filtros (${filtrosAtivos})` : "Filtros"}>
                <Filtros
                  projeto={projeto}
                  filtros={config.filtros}
                  aoMudar={(parte) => mudar({ filtros: { ...config.filtros, ...parte } })}
                />
              </Recolhido>
            )}
          </PainelAba>
        </Abas>

        {formato === "backup" ? null : (
          <div className="min-w-0 lg:sticky lg:top-[calc(var(--altura-cabecalho)+0.75rem)]">
            <PreviaExportacao dados={dados} brasao={brasao} formato={formato} />
          </div>
        )}
      </div>
    </>
  );
}

function SituacaoDoBackup() {
  const edicoes = useArmazenamentoProjeto((s) => s.edicoesSemBackup);
  const ultimo = useArmazenamentoProjeto((s) => s.ultimoBackupNome);
  return (
    <div className="flex flex-col gap-1.5 text-sm text-tinta-secundaria">
      <p>Leva cadastros, regras, cenários e grades. O brasão e as opções de impressão ficam neste dispositivo.</p>
      <p className="break-words tabular-nums">
        {edicoes > 0 ? contar(edicoes, "alteração", "alterações") : "Nenhuma alteração"} desde{" "}
        {ultimo ? <span className="font-medium text-tinta">{ultimo}</span> : "o último backup"}.
        <span className="toque:hidden"> Ctrl+S também salva o backup.</span>
      </p>
    </div>
  );
}

function Filtros({
  projeto: { calendario, entidades },
  filtros,
  aoMudar,
}: {
  projeto: ProjetoGrade;
  filtros: FiltrosExportacao;
  aoMudar: (parte: Partial<FiltrosExportacao>) => void;
}) {
  const { turnos } = calendario;
  const nomear = (lista: readonly { id: string; nome: string }[]) =>
    lista.map(({ id, nome }) => ({ valor: id, rotulo: nome }));
  const filtrar = <C extends keyof FiltrosExportacao>(campo: C) => ({
    selecao: filtros[campo],
    aoMudar: (selecao: FiltrosExportacao[C]) => aoMudar({ [campo]: selecao }),
  });
  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      <Filtro
        titulo="Turmas"
        opcoes={entidades.turmas.map(({ id, nome, idTurno }) => ({
          valor: id,
          rotulo: nome,
          ...(turnos.length > 1 ? { detalhe: turnos.find((turno) => turno.id === idTurno)!.nome } : {}),
        }))}
        {...filtrar("turmas")}
      />
      <Filtro titulo="Professores" opcoes={nomear(entidades.professores)} {...filtrar("professores")} />
      <Filtro titulo="Salas" opcoes={nomear(entidades.salas)} {...filtrar("salas")} />
      <Filtro titulo="Turnos" opcoes={nomear(turnos)} {...filtrar("turnos")} />
      <Filtro
        titulo="Tipos de espaço"
        opcoes={tipoSalaSchema.options
          .filter((tipo) => entidades.salas.some((sala) => sala.tipo === tipo))
          .map((tipo) => ({ valor: tipo, rotulo: ROTULOS_TIPO_SALA[tipo] }))}
        {...filtrar("tiposSala")}
      />
    </div>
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
