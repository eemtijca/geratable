"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { diasEmOrdem } from "../../dominio/calendario";
import {
  CONFIGURACAO_PADRAO,
  resolverConfiguracao,
  type ConfiguracaoExportacao,
} from "../../dominio/exportacao/configuracao";
import { aulasDe, detalharGrade, type AulaNaGrade } from "../../dominio/gradeAnalise";
import { compararAlocacoes } from "../../dominio/gradeBlocos";
import { preverTrocaSimples } from "../../dominio/trocaSimples";
import { enumerar, formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { avisar } from "../../estado/aviso";
import { repositorioLocal } from "../../servicos/banco-local";
import { baixarArquivoParaDispositivo } from "../../servicos/compartilhamento";
import { gerarArquivo } from "../../servicos/exportacao/arquivo";
import { useAcao } from "../acao";
import { gravar } from "../edicao";
import { Botao } from "../ui/botao";
import { Campo } from "../ui/entrada";
import { Rolagem } from "../ui/rolagem";
import { ACAO, AJUDA, Alternativa, Marcacao, Opcoes, PAINEL, Prosseguir, SUBTITULO, useGuia } from "./base";

function ConteudoAula({ aula }: { aula: AulaNaGrade }) {
  return (
    <div className="grid gap-1 py-1">
      <strong className="text-tinta">{aula.disciplina.nome}</strong>
      <span>{enumerar(aula.professores.map((p) => p.nome))}</span>
      {aula.sala && <span>{aula.sala.nome}</span>}
      {aula.travada && <span className="font-semibold text-tinta">Aula fixa</span>}
    </div>
  );
}

function Troca({ cenario, turma, aulas }: { cenario: Cenario; turma: string; aulas: AulaNaGrade[] }) {
  const { dados } = useGuia();
  const [de, primeira] = useState("");
  const [para, segunda] = useState("");
  const previa = useMemo(
    () => (de && para ? preverTrocaSimples(dados, cenario, turma, de, para) : null),
    [dados, cenario, turma, de, para],
  );
  const rotulo = (a: AulaNaGrade) => {
    const tempo = dados.calendario.turnos
      .find((t) => t.id === a.idTurno)
      ?.tempos.find((t) => t.indice === a.indiceTempo);
    return `${a.disciplina.nome} · ${nomeDiaSemanaCompleto(a.dia)} às ${tempo ? formatarMinutos(tempo.inicioMinutos) : a.indiceTempo + 1}`;
  };
  const aplicar = () => {
    if (!previa?.ok || !gravar(previa)) return;
    primeira("");
    segunda("");
  };
  return (
    <details className="rounded-lg border border-borda bg-painel p-4">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Trocar duas aulas</summary>
      <div className="mt-4 grid gap-3">
        <p className={AJUDA}>
          Confira o que muda antes de confirmar. Você pode desfazer a troca pela barra superior.
        </p>
        <Campo id="primeira" rotulo="Primeira aula">
          <Opcoes
            id="primeira"
            value={de}
            onChange={(e) => {
              primeira(e.target.value);
              segunda("");
            }}
          >
            <option value="">Escolha uma aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {rotulo(a)}
              </option>
            ))}
          </Opcoes>
        </Campo>
        <Campo id="segunda" rotulo="Trocar com" erro={previa && !previa.ok ? previa.motivo : undefined}>
          <Opcoes id="segunda" disabled={!de} value={para} onChange={(e) => segunda(e.target.value)}>
            <option value="">Escolha outra aula</option>
            {aulas
              .filter((a) => a.id !== de)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {rotulo(a)}
                </option>
              ))}
          </Opcoes>
        </Campo>
        {previa?.ok && (
          <>
            <ul className="list-disc space-y-1 pl-4" role="status">
              {previa.consequencias.map((texto) => (
                <li key={texto}>{texto}</li>
              ))}
            </ul>
            <Botao className={ACAO} variante="primario" onClick={aplicar}>
              Confirmar troca
            </Botao>
          </>
        )}
      </div>
    </details>
  );
}

type Consulta = { dados: ProjetoGrade; cenario: Cenario };

export function Horarios({ dados, cenario, somenteLeitura }: Consulta & { somenteLeitura: boolean }) {
  const { ir, idTurma } = useGuia();
  const { turmas } = dados.entidades;
  const turma = turmas.find((t) => t.id === idTurma) ?? turmas[0]!;
  const turno = dados.calendario.turnos.find((t) => t.id === turma.idTurno)!;
  const dias = diasEmOrdem(dados.calendario);
  const aulas = aulasDe(detalharGrade(dados, cenario), "turma", turma.id).sort(compararAlocacoes);
  const porHorario = (dia: number, indice: number) =>
    aulas.filter((a) => a.dia === dia && a.indiceTempo === indice);
  return (
    <>
      <Campo id="turma-horario" rotulo="Turma">
        <Opcoes id="turma-horario" value={turma.id} onChange={(e) => ir("horarios", { idTurma: e.target.value })}>
          {turmas.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </Opcoes>
      </Campo>
      <div className="grid gap-3 sm:hidden">
        {dias.map((dia) => (
          <section key={dia} className={PAINEL}>
            <h2 className={SUBTITULO}>
              {nomeDiaSemanaCompleto(dia)} · {turno.nome}
            </h2>
            <ul className="divide-y divide-borda">
              {turno.tempos.map((t) => {
                const noHorario = porHorario(dia, t.indice);
                return (
                  <li
                    key={t.indice}
                    className="grid grid-cols-[4rem_1fr] items-baseline gap-2 py-2 text-tinta-secundaria"
                  >
                    <span className="text-xs tabular-nums">
                      {formatarMinutos(t.inicioMinutos)} às {formatarMinutos(t.fimMinutos)}
                    </span>
                    <div>
                      {noHorario.length ? noHorario.map((a) => <ConteudoAula key={a.id} aula={a} />) : "Livre"}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <Rolagem className="hidden w-full sm:block" aria-label={`Horários de ${turma.nome}`}>
        <table className="w-full border-collapse text-left text-[13px] text-tinta-secundaria">
          <caption className="sr-only">
            {turma.nome} · {turno.nome}
          </caption>
          <thead className="bg-secundaria text-tinta">
            <tr>
              <th className="p-3" scope="col">
                {turno.nome}
              </th>
              {dias.map((dia) => (
                <th key={dia} className="min-w-28 p-2" scope="col">
                  {nomeDiaSemanaCompleto(dia)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {turno.tempos.map((t) => (
              <tr key={t.indice} className="border-t border-borda">
                <th
                  scope="row"
                  className="sticky left-0 w-20 min-w-16 bg-painel p-2 align-top text-xs tabular-nums"
                >
                  {formatarMinutos(t.inicioMinutos)} às {formatarMinutos(t.fimMinutos)}
                </th>
                {dias.map((dia) => {
                  const noHorario = porHorario(dia, t.indice);
                  return (
                    <td key={dia} className="border-l border-borda p-2 align-top">
                      {noHorario.length ? noHorario.map((a) => <ConteudoAula key={a.id} aula={a} />) : "Livre"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Rolagem>
      {!somenteLeitura && aulas.length > 1 && (
        <Troca key={turma.id} turma={turma.id} aulas={aulas} cenario={cenario} />
      )}
      {!somenteLeitura && (
        <Alternativa>Quer mover várias aulas, fixar horários ou ver outros quadros?</Alternativa>
      )}
      <Prosseguir aoTocar={() => ir("exportar", { idTurma: turma.id })}>Exportar horários</Prosseguir>
    </>
  );
}

export function Exportar({ dados, cenario }: Consulta) {
  const { idTurma } = useGuia();
  const id = dados.projeto.id;
  const [formato, escolher] = useState<"pdf" | "excel">("pdf");
  const [turma, filtrar] = useState(dados.entidades.turmas.find((t) => t.id === idTurma)?.id ?? "");
  const [salva, carregar] = useState<ConfiguracaoExportacao>();
  const { executar, ocupado } = useAcao();
  useEffect(() => {
    let ativo = true;
    void repositorioLocal
      .obterPreferenciasExportacao(id)
      .catch(() => null)
      .then((config) => {
        if (ativo) carregar(resolverConfiguracao(dados, config));
      });
    return () => {
      ativo = false;
    };
  }, [dados, id]);
  if (!salva) return <p role="status">Carregando opções de exportação…</p>;
  const mudar = (config: ConfiguracaoExportacao) => {
    carregar(config);
    void repositorioLocal
      .salvarPreferenciasExportacao(id, config)
      .catch(() =>
        avisar({
          tipo: "atencao",
          texto: "As opções valem para esta exportação. O navegador não guardou a preferência.",
        }),
      );
  };
  const baixar = async () => {
    const config: ConfiguracaoExportacao = {
      ...salva,
      pdf: { ...salva.pdf, layout: "mural_turmas" },
      filtros: { ...CONFIGURACAO_PADRAO.filtros, turmas: turma ? [turma] : null },
    };
    const brasao = await repositorioLocal.obterBrasao(id);
    const arquivo = await gerarArquivo(formato, { projeto: dados, idCenario: cenario.id, config, brasao });
    baixarArquivoParaDispositivo(arquivo);
    avisar({ tipo: "sucesso", texto: "Arquivo preparado para download." });
  };
  return (
    <>
      <section className={PAINEL}>
        <Campo id="formato" rotulo="Formato do arquivo">
          <Opcoes id="formato" value={formato} onChange={(e) => escolher(e.target.value as "pdf" | "excel")}>
            <option value="pdf">PDF por turma para imprimir</option>
            <option value="excel">Planilha Excel (.xlsx)</option>
          </Opcoes>
        </Campo>
        <Campo id="filtro" rotulo="Turmas no arquivo">
          <Opcoes id="filtro" value={turma} onChange={(e) => filtrar(e.target.value)}>
            <option value="">Todas as turmas</option>
            {dados.entidades.turmas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </Opcoes>
        </Campo>
        {formato === "pdf" && (
          <Marcacao
            checked={salva.estilo === "monocromatico"}
            onChange={(e) => mudar({ ...salva, estilo: e.target.checked ? "monocromatico" : "colorido" })}
          >
            Imprimir em preto e branco
          </Marcacao>
        )}
        <Marcacao
          checked={salva.detalhes.incluirSala}
          onChange={(e) => mudar({ ...salva, detalhes: { ...salva.detalhes, incluirSala: e.target.checked } })}
        >
          Mostrar as salas
        </Marcacao>
        <Marcacao
          checked={!salva.detalhes.ocultarProfessores}
          onChange={(e) =>
            mudar({ ...salva, detalhes: { ...salva.detalhes, ocultarProfessores: !e.target.checked } })
          }
        >
          Mostrar os nomes dos professores
        </Marcacao>
        <p className={AJUDA}>O arquivo é montado neste aparelho. Estas opções não alteram os horários.</p>
      </section>
      <Alternativa>
        Precisa de horários por professor, por sala, de um quadro geral ou de outras opções?
      </Alternativa>
      <Prosseguir bloqueado={ocupado} aoTocar={() => void executar(baixar)}>
        <Download aria-hidden="true" size={16} />
        {ocupado ? "Preparando arquivo…" : formato === "pdf" ? "Baixar PDF" : "Baixar Excel"}
      </Prosseguir>
    </>
  );
}
