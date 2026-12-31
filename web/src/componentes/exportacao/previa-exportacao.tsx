"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ROTULOS_TIPO_SALA } from "../../dominio/cadastros";
import type { ConfiguracaoExportacao } from "../../dominio/exportacao/configuracao";
import {
  ROTULOS_LAYOUT,
  ROTULOS_SITUACAO_CARGA,
  SEM_PAGINAS,
  destacarSituacaoCarga,
  type BrasaoArmazenado,
  type CelulaBloco,
  type ExportacaoPreparada,
  type GradeTurnoExportacao,
  type LinhaBasePlana,
  type LinhaGrade,
  type PaginaQuadroMestre,
  type ResumoOcupacaoSala,
  type ResumoProfessorExportacao,
  type SituacaoCarga,
} from "../../dominio/exportacao/tipos";
import { contar, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { Botao } from "../ui/botao";
import { Rolagem } from "../ui/rolagem";
import { cn } from "../ui/utilitarios";
import { ImagemDoBrasao } from "./brasao";

const CELULA_DE_CABECALHO = "border border-borda bg-secundaria px-1 py-1 text-center text-[9px] font-semibold";

type Coluna = CelulaBloco["coluna"];

/** Os tempos de um turno. A aula geminada ocupa mais de uma linha. */
function Tempos({
  linhas,
  colunas,
  aulas,
  config,
  comHorario = false,
  ehJanela = () => false,
}: {
  linhas: LinhaGrade[];
  colunas: Coluna[];
  aulas: CelulaBloco[];
  config: ConfiguracaoExportacao;
  comHorario?: boolean;
  ehJanela?: (coluna: Coluna, indiceTempo: number) => boolean;
}) {
  const colorido = config.estilo === "colorido";
  const pintar = ({ corFundo, corTexto }: CelulaBloco) =>
    colorido ? { backgroundColor: corFundo, color: corTexto } : { backgroundColor: "#FFFFFF", color: "#000000" };
  return linhas.map((linha, indice) => {
    if (linha.tipo === "intervalo") {
      return (
        <tr key={indice}>
          <td
            colSpan={colunas.length + 1}
            className="border border-borda bg-secundaria px-1 py-0.5 text-center text-[8px] font-semibold text-tinta"
          >
            {linha.rotulo}
          </td>
        </tr>
      );
    }
    return (
      <tr key={indice}>
        <th scope="row" className="border border-borda bg-secundaria px-1 py-0.5 text-center text-[8px] font-semibold">
          {linha.indiceTempo + 1}º
          {comHorario ? (
            <span className="block text-[7px] font-normal text-tinta-secundaria">{linha.horario}</span>
          ) : null}
        </th>
        {colunas.map((coluna) => {
          const aula = aulas.find(
            (outra) => outra.coluna === coluna && outra.linhaInicio <= indice && indice <= outra.linhaFim,
          );
          if (!aula) {
            const janela = ehJanela(coluna, linha.indiceTempo);
            return (
              <td
                key={coluna}
                className={cn(
                  "border border-borda",
                  janela && "px-0.5 text-center text-[8px] font-semibold",
                  janela && (colorido ? "bg-atencao-fundo text-atencao-texto" : "bg-secundaria text-tinta"),
                )}
              >
                {janela ? "Janela" : null}
              </td>
            );
          }
          if (aula.linhaInicio < indice) return null;
          return (
            <td
              key={coluna}
              rowSpan={aula.linhaFim - aula.linhaInicio + 1}
              className="break-words border border-tinta/60 p-1 align-top leading-tight"
              style={pintar(aula)}
            >
              <span className="block font-bold">{aula.disciplina}</span>
              {aula.detalhes.map((detalhe, posicao) => (
                <span key={posicao} className="block text-[8px]">
                  {detalhe}
                </span>
              ))}
            </td>
          );
        })}
      </tr>
    );
  });
}

function Quadro({ descricao, colunas, children }: { descricao: string; colunas: string[]; children: ReactNode }) {
  return (
    <div className="rolagem-fina max-w-full overflow-x-auto">
      <table className="w-full table-fixed border-collapse text-[10px] tabular-nums">
        <caption className="sr-only">{descricao}</caption>
        <thead>
          <tr>
            {colunas.map((coluna, indice) => (
              <th key={indice} scope="col" className={cn(CELULA_DE_CABECALHO, indice === 0 && "w-14")}>
                {coluna}
              </th>
            ))}
          </tr>
        </thead>
        {children}
      </table>
    </div>
  );
}

/** Semana de uma turma, de um professor ou de uma sala em um turno. */
function Semana({
  descricao,
  grade: { linhas, blocos },
  dados: { config, dias },
  ehJanela,
}: {
  descricao: string;
  grade: GradeTurnoExportacao;
  dados: ExportacaoPreparada;
  ehJanela?: (dia: Coluna, indiceTempo: number) => boolean;
}) {
  return (
    <Quadro descricao={descricao} colunas={["Horário", ...dias.map(nomeDiaSemana)]}>
      <tbody>
        <Tempos
          linhas={linhas}
          colunas={dias}
          aulas={blocos}
          config={config}
          comHorario
          ehJanela={ehJanela}
        />
      </tbody>
    </Quadro>
  );
}

function Resumo({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-sm border border-borda bg-secundaria/60 px-2 py-1 text-[9px] tabular-nums text-tinta-secundaria">
      {children}
    </p>
  );
}

/** As grades de um professor ou de uma sala, uma por turno em que há aula. */
function Turnos({
  dono,
  turnos,
  vazio,
  dados,
  chavesJanela = [],
}: {
  dono: string;
  turnos: GradeTurnoExportacao[];
  vazio: string;
  dados: ExportacaoPreparada;
  chavesJanela?: string[];
}) {
  if (turnos.length === 0) return <p className="text-[10px] text-tinta-secundaria">{vazio}</p>;
  return turnos.map((turno) => (
    <section key={turno.idTurno}>
      <h3 className="mb-1 text-[9px] font-semibold text-tinta-secundaria">{turno.nomeTurno}</h3>
      <Semana
        descricao={`${dono} · ${turno.nomeTurno}`}
        grade={turno}
        dados={dados}
        ehJanela={(dia, tempo) => chavesJanela.includes(`${dia}|${turno.idTurno}|${tempo}`)}
      />
    </section>
  ));
}

function Professor({
  professor,
  comNome,
  dados,
}: {
  professor: ResumoProfessorExportacao;
  comNome: boolean;
  dados: ExportacaoPreparada;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-borda pb-3 last:border-b-0 last:pb-0">
      {comNome ? <h3 className="text-[11px] font-semibold text-tinta">{professor.nome}</h3> : null}
      <Resumo>
        Aulas: {professor.aulasAlocadas} · Carga: {professor.cargaMinima}–{professor.cargaMaxima} · Dias:{" "}
        {professor.diasTrabalhados} · Janelas: {professor.totalJanelas}
      </Resumo>
      <Turnos
        dono={professor.nome}
        turnos={professor.turnos}
        vazio="Sem aulas alocadas neste filtro."
        dados={dados}
        chavesJanela={professor.chavesJanela}
      />
      {dados.config.pdf.incluirLinhaAssinatura ? (
        <p className="ml-auto mt-1 w-1/2 border-t border-tinta pt-0.5 text-right text-[8px] text-tinta-secundaria">
          Ciência / Assinatura do Docente
        </p>
      ) : null}
    </div>
  );
}

function Sala({ sala, dados }: { sala: ResumoOcupacaoSala; dados: ExportacaoPreparada }) {
  return (
    <>
      <Resumo>
        Aulas alocadas: {sala.totalAlocacoes} · Taxa de ocupação: {Math.round(sala.taxaOcupacao * 100)}% · Alunos
        atendidos: {sala.totalAlunosAtendidos}
        {sala.excessosLotacao > 0 ? ` · Acima da capacidade: ${contar(sala.excessosLotacao, "aula", "aulas")}` : null}
      </Resumo>
      <Turnos
        dono={sala.nomeSala}
        turnos={sala.turnos}
        vazio="Sem alocações para este espaço no filtro atual."
        dados={dados}
      />
    </>
  );
}

function QuadroMestre({ quadro, dados }: { quadro: PaginaQuadroMestre; dados: ExportacaoPreparada }) {
  return (
    <Quadro
      descricao={`Turmas do turno ${quadro.nomeTurno}`}
      colunas={["Dia / Tempo", ...quadro.colunas.map(({ nome }) => nome)]}
    >
      {quadro.dias.map(({ dia, blocos }) => (
        <tbody key={dia}>
          <tr>
            <th scope="colgroup" colSpan={quadro.colunas.length + 1} className={cn(CELULA_DE_CABECALHO, "text-left")}>
              {nomeDiaSemanaCompleto(dia)}
            </th>
          </tr>
          <Tempos
            linhas={quadro.linhas}
            colunas={quadro.colunas.map(({ idTurma }) => idTurma)}
            aulas={blocos}
            config={dados.config}
          />
        </tbody>
      ))}
    </Quadro>
  );
}

/** Começo de uma tabela longa: a prévia mostra as primeiras linhas, e o arquivo traz todas. */
function Tabela<T>({
  titulo,
  colunas,
  itens,
  maximo,
  vazio,
}: {
  titulo: string;
  colunas: { rotulo: string; valor: (item: T) => ReactNode }[];
  itens: readonly T[];
  maximo: number;
  vazio: string;
}) {
  return (
    <section>
      <h3 className="mb-1 text-[10px] font-semibold text-tinta">{titulo}</h3>
      <Rolagem aria-label={titulo} className="max-h-52 rounded-sm">
        <table className="w-full border-collapse text-left text-[9px] tabular-nums">
          <thead className="sticky top-0 bg-secundaria">
            <tr>
              {colunas.map(({ rotulo }) => (
                <th key={rotulo} scope="col" className="whitespace-nowrap border-b border-borda px-1.5 py-1 font-semibold">
                  {rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {itens.slice(0, maximo).map((item, indice) => (
              <tr key={indice}>
                {colunas.map(({ rotulo, valor }) => (
                  <td key={rotulo} className="px-1.5 py-0.5">
                    {valor(item)}
                  </td>
                ))}
              </tr>
            ))}
            {itens.length === 0 ? (
              <tr>
                <td colSpan={colunas.length} className="px-1.5 py-2 text-tinta-secundaria">
                  {vazio}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Rolagem>
      {itens.length > maximo ? (
        <p className="mt-0.5 text-[8px] text-tinta-secundaria">
          {maximo} de {itens.length} linhas. O arquivo traz todas.
        </p>
      ) : null}
    </section>
  );
}

function TabelaDeDocentes({
  titulo,
  dados,
  situar,
}: {
  titulo: string;
  dados: ExportacaoPreparada;
  situar: (situacao: SituacaoCarga) => string;
}) {
  return (
    <Tabela
      titulo={titulo}
      colunas={[
        { rotulo: "Docente", valor: ({ nome }) => nome },
        { rotulo: "Carga", valor: ({ cargaMinima, cargaMaxima }) => `${cargaMinima}–${cargaMaxima}` },
        { rotulo: "Alocadas", valor: ({ aulasAlocadas }) => aulasAlocadas },
        { rotulo: "Dias", valor: ({ diasTrabalhados }) => diasTrabalhados },
        { rotulo: "Janelas", valor: ({ totalJanelas }) => totalJanelas },
        { rotulo: "Situação", valor: ({ situacaoCarga }) => situar(situacaoCarga) },
      ]}
      itens={dados.professores}
      maximo={40}
      vazio="Nenhum docente no filtro atual."
    />
  );
}

function Auditoria({ dados }: { dados: ExportacaoPreparada }) {
  const { config, totalTurmas, professores, salas, basePlana, problemas, violados, temGrade } = dados;
  return (
    <>
      <Resumo>
        Turmas: {totalTurmas} · Docentes: {professores.length} · Salas: {salas.length} · Aulas alocadas:{" "}
        {basePlana.length} · Regras violadas: {violados.length}
      </Resumo>
      <TabelaDeDocentes titulo="1. Resumo de docentes" dados={dados} situar={destacarSituacaoCarga} />
      <Tabela
        titulo="2. Ocupação de salas e laboratórios"
        colunas={[
          { rotulo: "Espaço", valor: ({ nomeSala }) => nomeSala },
          { rotulo: "Tipo", valor: ({ tipo }) => ROTULOS_TIPO_SALA[tipo] },
          { rotulo: "Capac.", valor: ({ capacidade }) => capacidade },
          { rotulo: "Aulas", valor: ({ totalAlocacoes }) => totalAlocacoes },
          { rotulo: "Ocupação", valor: ({ taxaOcupacao }) => `${Math.round(taxaOcupacao * 100)}%` },
          { rotulo: "Excessos", valor: ({ excessosLotacao }) => excessosLotacao },
        ]}
        itens={salas}
        maximo={40}
        vazio="Nenhum espaço no filtro atual."
      />
      <section>
        <h3 className="mb-1 text-[10px] font-semibold text-tinta">3. Violações da auditoria</h3>
        <Rolagem aria-label="Violações da auditoria" className="max-h-40 rounded-sm">
          <ul className="divide-y divide-borda text-[9px]">
            {problemas.map((problema) => (
              <li
                key={problema}
                className={cn("px-2 py-1", config.estilo === "colorido" ? "bg-atencao-fundo" : "bg-secundaria")}
              >
                {problema}
              </li>
            ))}
            {violados.map(({ id, titulo, violacoes, penalidade }) => (
              <li key={id} className="px-2 py-1">
                <span className="font-semibold">{titulo}</span> · {contar(violacoes, "violação", "violações")} · custo{" "}
                {penalidade.toLocaleString("pt-BR")}
              </li>
            ))}
            {temGrade && problemas.length + violados.length > 0 ? null : (
              <li className="px-2 py-1">
                {temGrade ? "Nenhuma violação." : "Este cenário ainda não tem grade para auditar."}
              </li>
            )}
          </ul>
        </Rolagem>
      </section>
    </>
  );
}

interface Folha {
  titulo: string;
  complemento?: string;
  conteudo: ReactNode;
}

function listarFolhas(dados: ExportacaoPreparada): Folha[] {
  const { layout } = dados.config.pdf;
  return {
    mural_turmas: () =>
      dados.mural.map((pagina) => ({
        titulo: `Mural de Turmas — ${pagina.nomeTurma}`,
        complemento: pagina.complemento,
        conteudo: <Semana descricao={`Semana da turma ${pagina.nomeTurma}`} grade={pagina} dados={dados} />,
      })),
    professores: () =>
      dados.fichas.map(({ professores }) => ({
        titulo:
          professores.length === 1
            ? `Horário Individual — ${professores[0]!.nome}`
            : `Horários Individuais (${professores.length} docentes)`,
        conteudo: professores.map((professor) => (
          <Professor key={professor.idProfessor} professor={professor} comNome={professores.length > 1} dados={dados} />
        )),
      })),
    salas: () =>
      dados.salas.map((sala) => ({
        titulo: `Ocupação de Salas e Laboratórios — ${sala.nomeSala}`,
        complemento: `${ROTULOS_TIPO_SALA[sala.tipo]} · Capacidade ${sala.capacidade} alunos`,
        conteudo: <Sala sala={sala} dados={dados} />,
      })),
    quadro_mestre: () =>
      dados.quadroMestre.map((quadro) => ({
        titulo: `Quadro Mestre — ${quadro.nomeTurno}${
          quadro.totalPartes > 1 ? ` · Parte ${quadro.parte} de ${quadro.totalPartes}` : ""
        }`,
        conteudo: <QuadroMestre quadro={quadro} dados={dados} />,
      })),
    auditoria: () => [{ titulo: ROTULOS_LAYOUT.auditoria, conteudo: <Auditoria dados={dados} /> }],
  }[layout]();
}

function PreviaPdf({ dados, brasao }: { dados: ExportacaoPreparada; brasao: BrasaoArmazenado | null }) {
  const [pedida, setPedida] = useState(0);
  const folhas = listarFolhas(dados);
  const pagina = Math.min(pedida, folhas.length - 1);
  const folha = folhas[pagina];
  if (!folha) return <p className="p-1 text-sm text-tinta-secundaria">{SEM_PAGINAS}</p>;
  const { subtituloVigencia } = dados.config.cabecalho;
  return (
    <div className="flex flex-col gap-2">
      {folhas.length > 1 ? (
        <div className="flex items-center justify-center gap-1.5" role="group" aria-label="Páginas da prévia">
          <Botao tamanho="sm" onClick={() => setPedida(pagina - 1)} disabled={pagina === 0} aria-label="Página anterior">
            <ChevronLeft aria-hidden="true" size={16} />
          </Botao>
          <span className="min-w-28 text-center text-[13px] font-medium tabular-nums text-tinta-secundaria">
            Página {pagina + 1} de {folhas.length}
          </span>
          <Botao
            tamanho="sm"
            onClick={() => setPedida(pagina + 1)}
            disabled={pagina === folhas.length - 1}
            aria-label="Próxima página"
          >
            <ChevronRight aria-hidden="true" size={16} />
          </Botao>
        </div>
      ) : null}
      <header className="flex items-start gap-2 border-b border-borda pb-2">
        {brasao ? (
          <ImagemDoBrasao
            brasao={brasao}
            alt="Brasão da escola"
            className="h-10 w-auto max-w-16 shrink-0 object-contain"
          />
        ) : null}
        <div className="min-w-0 flex-1 text-[9px] text-tinta-secundaria">
          <p className="truncate text-[11px] font-bold text-tinta">{dados.nomeEscola}</p>
          <p className="truncate">
            {[`Ano letivo ${dados.anoLetivo}`, subtituloVigencia, `Cenário: ${dados.cenarioNome}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h2 className="mt-0.5 truncate text-[10px] font-semibold text-tinta">{folha.titulo}</h2>
          {folha.complemento ? <p className="truncate">{folha.complemento}</p> : null}
        </div>
      </header>
      {folha.conteudo}
    </div>
  );
}

const COLUNAS_DA_BASE: (keyof LinhaBasePlana)[] = [
  "Dia",
  "Turno",
  "Tempo",
  "Inicio",
  "Fim",
  "Turma",
  "Disciplina",
  "Professor",
  "Sala",
  "Travada",
];

function PreviaExcel({ dados }: { dados: ExportacaoPreparada }) {
  const { config, quadros, totalTurmas, professores, basePlana } = dados;
  const umaParaCada = (quantos: number) => config.excel.abasIndividuais && quantos > 0;
  const abas = [
    "Resumo e Lotação",
    ...quadros.map(({ nomeTurno }) => `Quadro Geral - ${nomeTurno}`),
    umaParaCada(totalTurmas) ? contar(totalTurmas, "aba de turma", "abas de turmas") : "Turmas",
    umaParaCada(professores.length) ? contar(professores.length, "aba de professor", "abas de professores") : "Professores",
    "Base Plana (Dados)",
  ];
  return (
    <div className="flex flex-col gap-2">
      <h2 className="sr-only">Abas da planilha</h2>
      <ul className="flex flex-wrap gap-1">
        {abas.map((aba) => (
          <li
            key={aba}
            className="rounded-sm border border-borda bg-secundaria px-1.5 py-0.5 text-[8px] font-medium text-tinta"
          >
            {aba}
          </li>
        ))}
      </ul>
      <TabelaDeDocentes titulo="Resumo e Lotação" dados={dados} situar={(situacao) => ROTULOS_SITUACAO_CARGA[situacao]} />
      <Tabela
        titulo="Base Plana (Dados)"
        colunas={COLUNAS_DA_BASE.map((coluna) => ({ rotulo: coluna, valor: (linha: LinhaBasePlana) => linha[coluna] }))}
        itens={basePlana}
        maximo={8}
        vazio="Nenhuma aula no filtro atual."
      />
    </div>
  );
}

export function PreviaExportacao({
  dados,
  brasao,
  formato,
}: {
  dados: ExportacaoPreparada;
  brasao: BrasaoArmazenado | null;
  formato: "pdf" | "excel";
}) {
  const { estilo, pdf } = dados.config;
  return (
    <div
      role="region"
      aria-label="Pré-visualização da exportação"
      data-estilo={estilo}
      data-layout={pdf.layout}
      className="mx-auto w-full min-w-0 max-w-4xl rounded-md border border-borda bg-painel p-3"
    >
      {formato === "excel" ? <PreviaExcel dados={dados} /> : <PreviaPdf key={pdf.layout} dados={dados} brasao={brasao} />}
    </div>
  );
}
