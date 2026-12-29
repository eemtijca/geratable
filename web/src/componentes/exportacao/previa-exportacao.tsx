"use client";

import type { CSSProperties } from "react";
import {
  DIAS_SEMANA_COMPLETOS,
  DIAS_SEMANA_CURTOS,
  ROTULOS_TIPO_SALA,
  type BlocoQuadroMestre,
  type CelulaBloco,
  type ConfiguracaoExportacao,
  type ExportacaoPreparada,
  type LinhaGrade,
  type PaginaMural,
  type PaginaProfessores,
  type PaginaQuadroMestre,
  type PaginaSala,
  type ResumoProfessorExportacao,
  type ResumoOcupacaoSala,
} from "../../dominio/exportacao/tipos";

interface PropsPrevia {
  preparada: ExportacaoPreparada;
  urlBrasao: string | null;
  pagina: number;
  aba: "pdf" | "excel" | "backup";
}

function disciplinaTexto(
  config: ConfiguracaoExportacao,
  bloco: { siglaDisciplina: string; nomeDisciplina: string },
): string {
  return config.detalhes.disciplina === "nome" ? bloco.nomeDisciplina : bloco.siglaDisciplina;
}

function estiloCelula(config: ConfiguracaoExportacao, bloco: {
  corFundo: string;
  corTexto: string;
}): CSSProperties {
  if (config.estilo === "monocromatico") {
    return { backgroundColor: "#FFFFFF", color: "#000000" };
  }
  return { backgroundColor: bloco.corFundo, color: bloco.corTexto };
}

function CabecalhoPrevia({
  preparada,
  urlBrasao,
  titulo,
  subtitulo,
}: {
  preparada: ExportacaoPreparada;
  urlBrasao: string | null;
  titulo: string;
  subtitulo?: string;
}) {
  const { cabecalho } = preparada.config;
  return (
    <header className="flex items-start gap-2 border-b border-borda pb-2">
      {urlBrasao ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={urlBrasao}
          alt="Brasão da escola"
          className="h-10 w-auto max-w-16 shrink-0 object-contain"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-bold text-tinta">{cabecalho.nomeEscola}</p>
        <p className="truncate text-[9px] text-tinta-secundaria">
          Ano letivo {cabecalho.anoLetivo}
          {cabecalho.subtituloVigencia ? ` · ${cabecalho.subtituloVigencia}` : ""} · Cenário:{" "}
          {preparada.cenarioNome}
        </p>
        <p className="mt-0.5 truncate text-[10px] font-semibold text-tinta">{titulo}</p>
        {subtitulo ? <p className="truncate text-[9px] text-tinta-secundaria">{subtitulo}</p> : null}
      </div>
    </header>
  );
}

interface PropsGrade {
  linhas: LinhaGrade[];
  dias: number[];
  blocos: CelulaBloco[];
  config: ConfiguracaoExportacao;
  compacta?: boolean;
  mostrarLotacao?: boolean;
  chavesJanela?: string[];
  idTurno?: string;
}

function TabelaGrade({
  linhas,
  dias,
  blocos,
  config,
  compacta = false,
  mostrarLotacao = false,
  chavesJanela = [],
  idTurno,
}: PropsGrade) {
  const monocromatico = config.estilo === "monocromatico";
  const inicios = new Map<string, CelulaBloco>();
  const cobertos = new Set<string>();
  for (const bloco of blocos) {
    inicios.set(`${bloco.dia}|${bloco.linhaInicio}`, bloco);
    for (let linha = bloco.linhaInicio + 1; linha <= bloco.linhaFim; linha++) {
      cobertos.add(`${bloco.dia}|${linha}`);
    }
  }
  const tamanhoTexto = compacta ? "text-[9px]" : "text-[10px] sm:text-xs";
  return (
    <div className="rolagem-fina max-w-full overflow-x-auto">
      <table className={`w-full table-fixed border-collapse ${tamanhoTexto} tabular-nums`}>
        <caption className="sr-only">Pré-visualização da grade</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="w-14 border border-borda bg-secundaria px-1 py-1 text-center text-[9px] font-semibold"
            >
              Horário
            </th>
            {dias.map((dia) => (
              <th
                key={dia}
                scope="col"
                className="border border-borda bg-secundaria px-1 py-1 text-center text-[9px] font-semibold"
              >
                {DIAS_SEMANA_CURTOS[dia] ?? `D${dia}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linhaAtual, indiceLinha) => {
            if (linhaAtual.tipo === "intervalo") {
              return (
                <tr key={`intervalo-${indiceLinha}`}>
                  <td
                    colSpan={dias.length + 1}
                    className="border border-borda bg-secundaria px-1 py-0.5 text-center text-[8px] font-semibold text-tinta"
                    style={monocromatico ? undefined : { backgroundColor: "#E5E7E4" }}
                  >
                    {linhaAtual.rotulo} · {linhaAtual.intervaloMinutos ?? 0} min
                  </td>
                </tr>
              );
            }
            return (
              <tr key={`tempo-${linhaAtual.indiceTempo}-${indiceLinha}`}>
                <th
                  scope="row"
                  className="border border-borda bg-secundaria px-1 py-0.5 text-center text-[8px] font-semibold"
                >
                  <span className="block">{linhaAtual.indiceTempo + 1}º</span>
                  <span className="block text-[7px] font-normal text-tinta-secundaria">
                    {linhaAtual.horario}
                  </span>
                </th>
                {dias.map((dia) => {
                  const bloco = inicios.get(`${dia}|${indiceLinha}`);
                  if (bloco) {
                    const detalhes: string[] = [];
                    if (!config.detalhes.ocultarProfessores && bloco.nomesProfessores.length > 0) {
                      detalhes.push(bloco.nomesProfessores.join(" / "));
                    }
                    if (mostrarLotacao) {
                      detalhes.push(
                        `${bloco.quantidadeAlunos}/${bloco.capacidadeSala ?? "—"} alunos${
                          bloco.excessoLotacao ? " · excesso" : ""
                        }`,
                      );
                    } else if (config.detalhes.incluirSala && bloco.nomeSala) {
                      detalhes.push(bloco.nomeSala);
                    }
                    return (
                      <td
                        key={dia}
                        rowSpan={bloco.linhaFim - bloco.linhaInicio + 1}
                        className="border border-tinta/60 p-0.5 align-top"
                        style={estiloCelula(config, bloco)}
                      >
                        <div className="flex h-full min-h-6 flex-col gap-0.5 overflow-hidden p-0.5">
                          <span className="block break-words font-bold leading-tight">
                            {disciplinaTexto(config, bloco)}
                          </span>
                          {detalhes.map((detalhe) => (
                            <span key={detalhe} className="block break-words text-[8px] leading-tight">
                              {detalhe}
                            </span>
                          ))}
                        </div>
                      </td>
                    );
                  }
                  if (cobertos.has(`${dia}|${indiceLinha}`)) return null;
                  const ehJanela =
                    idTurno !== undefined &&
                    chavesJanela.includes(`${dia}|${idTurno}|${linhaAtual.indiceTempo}`);
                  return (
                    <td
                      key={dia}
                      className={
                        ehJanela
                          ? "border border-borda bg-atencao-fundo px-0.5 text-center text-[8px] font-semibold text-atencao-texto"
                          : "border border-borda"
                      }
                    >
                      {ehJanela ? "Janela" : null}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PreviaMural({
  preparada,
  pagina,
  urlBrasao,
}: {
  preparada: ExportacaoPreparada;
  pagina: number;
  urlBrasao: string | null;
}) {
  const paginas = preparada.mural;
  const paginaAtual: PaginaMural | undefined = paginas[Math.min(pagina, Math.max(0, paginas.length - 1))];
  if (!paginaAtual) {
    return <p className="p-4 text-sm text-tinta-secundaria">Nenhuma turma selecionada nos filtros atuais.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <CabecalhoPrevia
        preparada={preparada}
        urlBrasao={urlBrasao}
        titulo={`Mural de Turmas — ${paginaAtual.nomeTurma}`}
        subtitulo={`Turno: ${paginaAtual.nomeTurno}`}
      />
      <TabelaGrade
        linhas={paginaAtual.linhas}
        dias={paginaAtual.dias}
        blocos={paginaAtual.blocos}
        config={preparada.config}
      />
    </div>
  );
}

function PreviaProfessor({
  preparada,
  professor,
  urlBrasao,
  professoresNaPagina,
}: {
  preparada: ExportacaoPreparada;
  professor: ResumoProfessorExportacao;
  urlBrasao: string | null;
  professoresNaPagina: number;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-borda pb-3 last:border-b-0 last:pb-0">
      {professoresNaPagina > 0 ? null : (
        <CabecalhoPrevia
          preparada={preparada}
          urlBrasao={urlBrasao}
          titulo={`Horário Individual — ${professor.nome}`}
          subtitulo="Janelas marcadas entre aulas no mesmo dia e turno"
        />
      )}
      <div className="rounded-sm border border-borda bg-secundaria/60 px-2 py-1">
        <p className="text-[11px] font-semibold text-tinta">{professor.nome}</p>
        <p className="text-[9px] tabular-nums text-tinta-secundaria">
          Aulas: {professor.aulasAlocadas} · Carga: {professor.cargaMinima}–{professor.cargaMaxima} · Dias:{" "}
          {professor.diasTrabalhados} · Janelas: {professor.totalJanelas}
        </p>
      </div>
      {professor.turnos.length === 0 ? (
        <p className="text-[10px] text-tinta-secundaria">Sem aulas alocadas neste filtro.</p>
      ) : (
        professor.turnos.map((turno) => (
          <section key={turno.idTurno} aria-label={`${professor.nome} · ${turno.nomeTurno}`}>
            <p className="mb-1 text-[9px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              {turno.nomeTurno}
            </p>
            <TabelaGrade
              linhas={turno.linhas}
              dias={preparada.dias}
              blocos={turno.blocos}
              config={preparada.config}
              compacta
              chavesJanela={turno.chavesJanela}
              idTurno={turno.idTurno}
            />
          </section>
        ))
      )}
      {preparada.config.pdf.incluirLinhaAssinatura ? (
        <div className="ml-auto mt-1 w-1/2 border-t border-tinta pt-0.5 text-right text-[8px] text-tinta-secundaria">
          Ciência / Assinatura do Docente
        </div>
      ) : null}
    </div>
  );
}

function PreviaProfessores({
  preparada,
  pagina,
  urlBrasao,
}: {
  preparada: ExportacaoPreparada;
  pagina: number;
  urlBrasao: string | null;
}) {
  const paginas = preparada.professores;
  const paginaAtual: PaginaProfessores | undefined = paginas[Math.min(pagina, Math.max(0, paginas.length - 1))];
  if (!paginaAtual || paginaAtual.professores.length === 0) {
    return <p className="p-4 text-sm text-tinta-secundaria">Nenhum docente selecionado nos filtros atuais.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <CabecalhoPrevia
        preparada={preparada}
        urlBrasao={urlBrasao}
        titulo={
          paginaAtual.professores.length === 1
            ? `Horário Individual — ${paginaAtual.professores[0]!.nome}`
            : `Horários Individuais (${paginaAtual.professores.length} docentes)`
        }
        subtitulo="Células vazias entre aulas são marcadas como janela"
      />
      {paginaAtual.professores.map((professor) => (
        <PreviaProfessor
          key={professor.idProfessor}
          preparada={preparada}
          professor={professor}
          urlBrasao={urlBrasao}
          professoresNaPagina={1}
        />
      ))}
    </div>
  );
}

function PreviaSala({
  preparada,
  sala,
  urlBrasao,
}: {
  preparada: ExportacaoPreparada;
  sala: ResumoOcupacaoSala;
  urlBrasao: string | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      <CabecalhoPrevia
        preparada={preparada}
        urlBrasao={urlBrasao}
        titulo={`Ocupação de Salas e Laboratórios — ${sala.nomeSala}`}
        subtitulo={`${ROTULOS_TIPO_SALA[sala.tipo]} · Capacidade ${sala.capacidade} alunos`}
      />
      <p className="rounded-sm border border-borda bg-secundaria/60 px-2 py-1 text-[9px] tabular-nums text-tinta-secundaria">
        Aulas alocadas: {sala.totalAlocacoes} · Taxa de ocupação: {Math.round(sala.taxaOcupacao * 100)}% · Alunos
        atendidos: {sala.totalAlunosAtendidos} · Excesso de lotação: {sala.excessosLotacao}
      </p>
      {sala.turnos.length === 0 ? (
        <p className="text-[10px] text-tinta-secundaria">Sem alocações para este espaço no filtro atual.</p>
      ) : (
        sala.turnos.map((turno) => (
          <section key={turno.idTurno} aria-label={`${sala.nomeSala} · ${turno.nomeTurno}`}>
            <p className="mb-1 text-[9px] font-semibold uppercase tracking-wide text-tinta-secundaria">
              {turno.nomeTurno}
            </p>
            <TabelaGrade
              linhas={turno.linhas}
              dias={preparada.dias}
              blocos={turno.blocos}
              config={preparada.config}
              compacta
              mostrarLotacao
              idTurno={turno.idTurno}
            />
          </section>
        ))
      )}
    </div>
  );
}

function PreviaSalas({
  preparada,
  pagina,
  urlBrasao,
}: {
  preparada: ExportacaoPreparada;
  pagina: number;
  urlBrasao: string | null;
}) {
  const paginas = preparada.salas;
  const paginaAtual: PaginaSala | undefined = paginas[Math.min(pagina, Math.max(0, paginas.length - 1))];
  if (!paginaAtual) {
    return <p className="p-4 text-sm text-tinta-secundaria">Nenhum espaço selecionado nos filtros atuais.</p>;
  }
  return <PreviaSala preparada={preparada} sala={paginaAtual.sala} urlBrasao={urlBrasao} />;
}

function PreviaQuadroMestre({
  preparada,
  pagina,
  urlBrasao,
}: {
  preparada: ExportacaoPreparada;
  pagina: number;
  urlBrasao: string | null;
}) {
  const paginas = preparada.quadroMestre;
  const paginaAtual: PaginaQuadroMestre | undefined = paginas[Math.min(pagina, Math.max(0, paginas.length - 1))];
  if (!paginaAtual) {
    return <p className="p-4 text-sm text-tinta-secundaria">Nenhum turno com turmas nos filtros atuais.</p>;
  }
  const monocromatico = preparada.config.estilo === "monocromatico";
  const a3 = paginaAtual.formato === "a3";
  const inicios = new Map<string, BlocoQuadroMestre>();
  const cobertos = new Set<string>();
  for (const dia of paginaAtual.dias) {
    for (const bloco of dia.blocos) {
      inicios.set(`${dia.dia}|${bloco.idTurma}|${bloco.linhaInicio}`, bloco);
      for (let linha = bloco.linhaInicio + 1; linha <= bloco.linhaFim; linha++) {
        cobertos.add(`${dia.dia}|${bloco.idTurma}|${linha}`);
      }
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <CabecalhoPrevia
        preparada={preparada}
        urlBrasao={urlBrasao}
        titulo={`Quadro Mestre — ${paginaAtual.nomeTurno}${
          paginaAtual.totalPartes > 1 ? ` · Parte ${paginaAtual.parte} de ${paginaAtual.totalPartes}` : ""
        }`}
        subtitulo={`${paginaAtual.colunas.length} turma(s) · formato ${a3 ? "A3" : "A4"} paisagem`}
      />
      <div className="rolagem-fina max-w-full overflow-x-auto">
        <table
          className={`w-full table-fixed border-collapse text-center ${
            a3 ? "text-[9px]" : "text-[8px]"
          } tabular-nums`}
        >
          <caption className="sr-only">Pré-visualização do quadro mestre</caption>
          <thead>
            <tr>
              <th className="w-16 border border-borda bg-secundaria px-1 py-1 text-[8px] font-semibold">
                Dia / Tempo
              </th>
              {paginaAtual.colunas.map((coluna) => (
                <th key={coluna.idTurma} className="border border-borda bg-secundaria px-0.5 py-1 text-[8px] font-semibold">
                  {coluna.nomeCurto}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginaAtual.dias.map((dia) => (
              <DiaQuadroPrevia
                key={dia.dia}
                dia={dia}
                pagina={paginaAtual}
                monocromatico={monocromatico}
                config={preparada.config}
                inicios={inicios}
                cobertos={cobertos}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DiaQuadroPrevia({
  dia,
  pagina,
  monocromatico,
  config,
  inicios,
  cobertos,
}: {
  dia: PaginaQuadroMestre["dias"][number];
  pagina: PaginaQuadroMestre;
  monocromatico: boolean;
  config: ConfiguracaoExportacao;
  inicios: Map<string, BlocoQuadroMestre>;
  cobertos: Set<string>;
}) {
  return (
    <>
      <tr>
        <th
          scope="colgroup"
          colSpan={pagina.colunas.length + 1}
          className="border border-borda bg-secundaria px-1 py-0.5 text-left text-[8px] font-semibold"
        >
          {DIAS_SEMANA_COMPLETOS[dia.dia] ?? `Dia ${dia.dia}`}
        </th>
      </tr>
      {dia.linhas.map((linhaAtual, indiceLinha) => {
        if (linhaAtual.tipo === "intervalo") {
          return (
            <tr key={`${dia.dia}-intervalo-${indiceLinha}`}>
              <th
                scope="row"
                className="border border-borda bg-secundaria px-1 py-1 text-[8px] font-semibold"
              >
                —
              </th>
              <td
                colSpan={pagina.colunas.length}
                className="border border-borda bg-secundaria/70 px-1 py-0.5 text-[8px] text-tinta-secundaria"
              >
                {linhaAtual.rotulo} · {linhaAtual.intervaloMinutos ?? 0} min
              </td>
            </tr>
          );
        }
        return (
          <tr key={`${dia.dia}-tempo-${indiceLinha}`}>
            <th scope="row" className="border border-borda bg-secundaria px-1 py-0.5 text-[8px] font-semibold">
              {linhaAtual.indiceTempo + 1}º
            </th>
            {pagina.colunas.map((coluna) => {
              const bloco = inicios.get(`${dia.dia}|${coluna.idTurma}|${indiceLinha}`);
              if (bloco) {
                return (
                  <td
                    key={coluna.idTurma}
                    rowSpan={bloco.linhaFim - bloco.linhaInicio + 1}
                    className="border border-tinta/60 px-0.5 py-0.5 align-middle"
                    style={
                      monocromatico
                        ? { backgroundColor: "#FFFFFF", color: "#000000" }
                        : { backgroundColor: bloco.corFundo, color: bloco.corTexto }
                    }
                  >
                    <span className="block font-bold leading-tight">
                      {config.detalhes.disciplina === "nome" ? bloco.nomeDisciplina : bloco.siglaDisciplina}
                    </span>
                    {bloco.textoProfessor ? (
                      <span className="block text-[7px] leading-tight">{bloco.textoProfessor}</span>
                    ) : null}
                  </td>
                );
              }
              if (cobertos.has(`${dia.dia}|${coluna.idTurma}|${indiceLinha}`)) return null;
              return <td key={coluna.idTurma} className="border border-borda" />;
            })}
          </tr>
        );
      })}
    </>
  );
}

function PreviaAuditoria({
  preparada,
  urlBrasao,
}: {
  preparada: ExportacaoPreparada;
  urlBrasao: string | null;
}) {
  const relatorio = preparada.auditoria;
  const rotuloSituacao: Record<string, string> = {
    abaixo: "Abaixo da carga",
    adequada: "Adequada",
    acima: "Acima da carga",
    sem_carga: "Sem carga",
  };
  return (
    <div className="flex flex-col gap-2">
      <CabecalhoPrevia
        preparada={preparada}
        urlBrasao={urlBrasao}
        titulo="Relatório de Auditoria e Lotação"
        subtitulo={`${preparada.cenarioNome} · ${
          preparada.temResultado ? "Auditoria do cenário" : "Cenário sem resultado de otimização"
        }`}
      />
      <p className="rounded-sm border border-borda bg-secundaria/60 px-2 py-1 text-[9px] tabular-nums text-tinta-secundaria">
        Turmas: {relatorio.totalTurmas} · Docentes: {relatorio.totalProfessores} · Salas: {relatorio.totalSalas} ·
        Aulas: {relatorio.totalAlocacoes} · Violações: {relatorio.violacoes.length}
      </p>
      <section aria-label="Resumo de docentes">
        <h3 className="mb-1 text-[10px] font-semibold text-tinta">1. Resumo de docentes</h3>
        <div className="rolagem-fina max-h-56 overflow-auto rounded-sm border border-borda">
          <table className="w-full border-collapse text-left text-[9px] tabular-nums">
            <thead className="sticky top-0 bg-secundaria">
              <tr>
                {["Docente", "Carga", "Alocadas", "Dias", "Janelas", "Situação"].map((coluna) => (
                  <th key={coluna} scope="col" className="border-b border-borda px-1.5 py-1 font-semibold">
                    {coluna}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {relatorio.professores.slice(0, 40).map((docente) => (
                <tr key={docente.idProfessor} className="border-b border-borda last:border-b-0">
                  <td className="px-1.5 py-0.5">{docente.nome}</td>
                  <td className="px-1.5 py-0.5 text-center">
                    {docente.cargaMinima}–{docente.cargaMaxima}
                  </td>
                  <td className="px-1.5 py-0.5 text-center">{docente.aulasAlocadas}</td>
                  <td className="px-1.5 py-0.5 text-center">{docente.diasTrabalhados}</td>
                  <td className="px-1.5 py-0.5 text-center">{docente.totalJanelas}</td>
                  <td className="px-1.5 py-0.5">{rotuloSituacao[docente.situacaoCarga] ?? docente.situacaoCarga}</td>
                </tr>
              ))}
              {relatorio.professores.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-1.5 py-2 text-center text-tinta-secundaria">
                    Nenhum docente no filtro atual.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {relatorio.professores.length > 40 ? (
          <p className="mt-0.5 text-[8px] text-tinta-secundaria">
            Exibindo 40 de {relatorio.professores.length} docentes na pré-visualização; o PDF inclui todos.
          </p>
        ) : null}
      </section>
      <section aria-label="Ocupação de salas">
        <h3 className="mb-1 text-[10px] font-semibold text-tinta">2. Ocupação de salas e laboratórios</h3>
        <div className="rolagem-fina max-h-40 overflow-auto rounded-sm border border-borda">
          <table className="w-full border-collapse text-left text-[9px] tabular-nums">
            <thead className="sticky top-0 bg-secundaria">
              <tr>
                {["Espaço", "Tipo", "Capac.", "Aulas", "Ocupação", "Excessos"].map((coluna) => (
                  <th key={coluna} scope="col" className="border-b border-borda px-1.5 py-1 font-semibold">
                    {coluna}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {relatorio.salas.slice(0, 30).map((sala) => (
                <tr key={sala.idSala} className="border-b border-borda last:border-b-0">
                  <td className="px-1.5 py-0.5">{sala.nomeSala}</td>
                  <td className="px-1.5 py-0.5">{ROTULOS_TIPO_SALA[sala.tipo]}</td>
                  <td className="px-1.5 py-0.5 text-center">{sala.capacidade}</td>
                  <td className="px-1.5 py-0.5 text-center">{sala.totalAlocacoes}</td>
                  <td className="px-1.5 py-0.5 text-center">{Math.round(sala.taxaOcupacao * 100)}%</td>
                  <td className="px-1.5 py-0.5 text-center">{sala.excessosLotacao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-label="Violações da auditoria">
        <h3 className="mb-1 text-[10px] font-semibold text-tinta">3. Violações da auditoria</h3>
        {relatorio.violacoes.length === 0 ? (
          <p className="rounded-sm border border-borda bg-valido-fundo px-2 py-1 text-[9px] text-valido-texto">
            Nenhuma violação registrada no cenário.
          </p>
        ) : (
          <ul className="rolagem-fina max-h-40 divide-y divide-borda overflow-auto rounded-sm border border-borda text-[9px]">
            {relatorio.violacoes.map((violacao) => (
              <li key={violacao.id} className="px-2 py-1">
                <span className="font-semibold">{violacao.idRegra}</span> · {violacao.rigor} ·{" "}
                {violacao.penalidade.toFixed(1)} — {violacao.descricao}
              </li>
            ))}
          </ul>
        )}
      </section>
      {!preparada.temResultado ? (
        <p className="rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-2 py-1 text-[9px] text-atencao-texto">
          Este cenário ainda não possui resultado de otimização; a auditoria será preenchida após a execução do motor.
        </p>
      ) : null}
    </div>
  );
}

function PreviaExcel({ preparada }: { preparada: ExportacaoPreparada }) {
  const planilha = preparada.planilha;
  const abas = [
    "Resumo e Lotação",
    ...(planilha.quadrosPorTurno.length > 0
      ? planilha.quadrosPorTurno.map((q) => `Quadro Geral - ${q.nomeTurno}`)
      : ["Quadro Geral"]),
    "Turmas",
    "Professores",
    "Salas e Recursos",
    "Base Plana (Dados)",
  ];
  return (
    <div className="flex flex-col gap-2">
      <CabecalhoPrevia
        preparada={preparada}
        urlBrasao={null}
        titulo="Pasta de Trabalho Excel (.xlsx)"
        subtitulo="Abas administrativas, fórmulas nativas e Base Plana normalizada"
      />
      <div className="flex flex-wrap gap-1">
        {abas.map((aba) => (
          <span key={aba} className="max-w-full rounded-sm border border-borda bg-secundaria px-1.5 py-0.5 text-[8px] font-medium text-tinta">
            {aba}
          </span>
        ))}
      </div>
      <section aria-label="Prévia do Resumo e Lotação">
        <h3 className="mb-1 text-[10px] font-semibold text-tinta">Resumo e Lotação</h3>
        <div className="rolagem-fina max-h-52 overflow-auto rounded-sm border border-borda">
          <table className="w-full border-collapse text-left text-[9px] tabular-nums">
            <thead className="sticky top-0 bg-secundaria">
              <tr>
                {["Docente", "Carga mín.–máx.", "Alocadas", "Dias", "Janelas", "Situação"].map((coluna) => (
                  <th key={coluna} scope="col" className="border-b border-borda px-1.5 py-1 font-semibold">
                    {coluna}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {planilha.docentes.slice(0, 25).map((docente) => (
                <tr key={docente.idProfessor} className="border-b border-borda last:border-b-0">
                  <td className="px-1.5 py-0.5">{docente.nome}</td>
                  <td className="px-1.5 py-0.5 text-center">
                    {docente.cargaMinima}–{docente.cargaMaxima}
                  </td>
                  <td className="px-1.5 py-0.5 text-center">{docente.aulasAlocadas}</td>
                  <td className="px-1.5 py-0.5 text-center">{docente.diasTrabalhados}</td>
                  <td className="px-1.5 py-0.5 text-center">{docente.totalJanelas}</td>
                  <td className="px-1.5 py-0.5">{docente.situacaoCarga}</td>
                </tr>
              ))}
              {planilha.docentes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-1.5 py-2 text-center text-tinta-secundaria">
                    Nenhum docente no filtro atual.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-label="Prévia da Base Plana">
        <h3 className="mb-1 text-[10px] font-semibold text-tinta">
          Base Plana (Dados) — {planilha.basePlana.length} linha(s), sem células mescladas
        </h3>
        <div className="rolagem-fina max-h-48 overflow-auto rounded-sm border border-borda">
          <table className="w-full border-collapse text-left text-[8px] tabular-nums">
            <thead className="sticky top-0 bg-secundaria">
              <tr>
                {["Dia", "Turno", "Tempo", "Inicio", "Fim", "Turma", "Disciplina", "Professor", "Sala", "Travada"].map(
                  (coluna) => (
                    <th key={coluna} scope="col" className="whitespace-nowrap border-b border-borda px-1 py-1 font-semibold">
                      {coluna}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {planilha.basePlana.slice(0, 8).map((linha, indice) => (
                <tr key={`${linha.Dia}-${linha.Turma}-${indice}`} className="border-b border-borda last:border-b-0">
                  <td className="whitespace-nowrap px-1 py-0.5">{linha.Dia}</td>
                  <td className="whitespace-nowrap px-1 py-0.5">{linha.Turno}</td>
                  <td className="whitespace-nowrap px-1 py-0.5">{linha.Tempo}</td>
                  <td className="whitespace-nowrap px-1 py-0.5">{linha.Inicio}</td>
                  <td className="whitespace-nowrap px-1 py-0.5">{linha.Fim}</td>
                  <td className="px-1 py-0.5">{linha.Turma}</td>
                  <td className="px-1 py-0.5">{linha.Disciplina}</td>
                  <td className="px-1 py-0.5">{linha.Professor}</td>
                  <td className="px-1 py-0.5">{linha.Sala}</td>
                  <td className="px-1 py-0.5">{linha.Travada}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {planilha.basePlana.length > 8 ? (
          <p className="mt-0.5 text-[8px] text-tinta-secundaria">
            Exibindo as 8 primeiras de {planilha.basePlana.length} linhas; a planilha contém todas.
          </p>
        ) : null}
      </section>
    </div>
  );
}

export function totalPaginasPdf(preparada: ExportacaoPreparada): number {
  switch (preparada.config.pdf.layout) {
    case "mural_turmas":
      return Math.max(1, preparada.mural.length);
    case "professores":
      return Math.max(1, preparada.professores.length);
    case "salas":
      return Math.max(1, preparada.salas.length);
    case "quadro_mestre":
      return Math.max(1, preparada.quadroMestre.length);
    case "auditoria":
      return 1;
  }
}

export function PreviaExportacao({ preparada, urlBrasao, pagina, aba }: PropsPrevia) {
  return (
    <div
      role="region"
      aria-label="Pré-visualização da exportação"
      data-estilo={preparada.config.estilo}
      data-layout={preparada.config.pdf.layout}
      className="rounded-md border border-borda bg-papel p-3"
    >
      <div className="mx-auto min-w-0 w-full max-w-4xl rounded-sm border border-borda bg-painel p-3">
        {aba === "excel" ? (
          <PreviaExcel preparada={preparada} />
        ) : aba === "backup" ? (
          <div className="flex flex-col gap-1.5">
            <CabecalhoPrevia
              preparada={preparada}
              urlBrasao={urlBrasao}
              titulo="Backup portátil .grade.json"
              subtitulo="Contrato v1 completo, com projetos, cenários, regras e resultados"
            />
            <p className="text-[10px] text-tinta-secundaria">
              O arquivo inclui {preparada.resumo.turmas} turma(s), {preparada.resumo.professores} docente(s),{" "}
              {preparada.resumo.salas} espaço(s) e {preparada.resumo.alocacoes} aula(s) alocadas no cenário ativo.
              Preferências de impressão e brasão ficam somente neste dispositivo.
            </p>
          </div>
        ) : preparada.config.pdf.layout === "mural_turmas" ? (
          <PreviaMural preparada={preparada} pagina={pagina} urlBrasao={urlBrasao} />
        ) : preparada.config.pdf.layout === "professores" ? (
          <PreviaProfessores preparada={preparada} pagina={pagina} urlBrasao={urlBrasao} />
        ) : preparada.config.pdf.layout === "salas" ? (
          <PreviaSalas preparada={preparada} pagina={pagina} urlBrasao={urlBrasao} />
        ) : preparada.config.pdf.layout === "quadro_mestre" ? (
          <PreviaQuadroMestre preparada={preparada} pagina={pagina} urlBrasao={urlBrasao} />
        ) : (
          <PreviaAuditoria preparada={preparada} urlBrasao={urlBrasao} />
        )}
      </div>
    </div>
  );
}
