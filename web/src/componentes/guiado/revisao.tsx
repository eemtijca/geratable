"use client";

import { useEffect, useEffectEvent } from "react";
import { Pencil } from "lucide-react";
import { apresentarGeracao, otimizacaoEmAndamento, tempoPorExtenso } from "../../dominio/apresentacaoOtimizacao";
import { ROTULOS_SEGMENTO, ROTULOS_TIPO_SALA } from "../../dominio/cadastros";
import { bloqueiosInteiros } from "../../dominio/horariosDocentes";
import { escolherPreferencias, preferenciasDaEscola } from "../../dominio/preferencias";
import type { Passo, Pendencia } from "../../dominio/preparacao";
import { descreverCondicaoRegra } from "../../dominio/regras";
import { contar, enumerar, formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { cenarioEmUso, useArmazenamentoProjeto, useCenarioAtivo } from "../../estado/armazenamento";
import { iniciarOtimizacao, useOtimizacao } from "../../estado/otimizacao";
import { gravar } from "../edicao";
import { useOnline } from "../indicador-rede";
import { Acompanhamento, useEsperaGeracao } from "../otimizador/acompanhamento";
import { Botao } from "../ui/botao";
import { cn } from "../ui/utilitarios";
import { ACAO, AJUDA, Alternativa, Marcacao, PAINEL, Prosseguir, SUBTITULO, useGuia } from "./base";
import { DescricaoDisciplina } from "./ensino";

export function Preferencias() {
  const { dados, avancado } = useGuia();
  const preferencias = preferenciasDaEscola(dados);
  const recomendadas = preferencias.filter((p) => !p.obrigatoria);
  return (
    <>
      <section className={PAINEL}>
        <p className={AJUDA}>
          O perfil recomendado procura atender às quatro escolhas abaixo. Desmarque o que não se aplica à escola.
        </p>
        <ul className="divide-y divide-borda">
          {preferencias.map((item) => (
            <li key={item.titulo} className="py-2">
              <Marcacao
                checked={item.ativa}
                aria-checked={item.mista ? "mixed" : item.ativa}
                disabled={item.obrigatoria}
                onChange={() => gravar((p) => escolherPreferencias(p, item.chaves, !item.ativa))}
              >
                {item.titulo}
              </Marcacao>
              {item.mista && <p className={AJUDA}>{item.descricao} · Definido no Modo avançado.</p>}
              {item.obrigatoria && (
                <p className={AJUDA}>
                  Há uma condição obrigatória neste grupo. Para alterá-la, use o Modo avançado.
                </p>
              )}
            </li>
          ))}
        </ul>
        <Botao
          className={ACAO}
          disabled={recomendadas.every((p) => p.ativa)}
          onClick={() =>
            gravar(
              (p) =>
                escolherPreferencias(
                  p,
                  recomendadas.flatMap((item) => item.chaves),
                  true,
                ),
              "Preferências recomendadas aplicadas.",
            )
          }
        >
          Aplicar perfil recomendado
        </Botao>
      </section>
      <section className={PAINEL}>
        <h2 className={SUBTITULO}>Outras condições da escola</h2>
        <Condicoes />
        <Botao className={ACAO} onClick={() => avancado()}>
          Rever regras no Modo avançado
        </Botao>
      </section>
      <Prosseguir destino="revisao">Revisar preparação</Prosseguir>
    </>
  );
}

function Condicoes() {
  const { dados } = useGuia();
  const { globais, regrasPersonalizadas } = dados.restricoes;
  return (
    <>
      {globais.janelasProfessores.ativa && globais.janelasProfessores.limiteJanelasPorDia !== undefined && (
        <p>
          Máximo de horários livres entre aulas por dia · {globais.janelasProfessores.limiteJanelasPorDia}{" "}
          (definido no Modo avançado)
        </p>
      )}
      <p>
        Concentrar as aulas dos professores em menos dias ·{" "}
        {globais.compactacaoDiasProfessores.ativa ? "Sim" : "Não"}
      </p>
      {regrasPersonalizadas.length > 0 && (
        <>
          <p className="font-semibold">Regras personalizadas do Modo avançado</p>
          <ul className="grid gap-2">
            {regrasPersonalizadas.map((r) => (
              <li key={r.id}>
                {r.rotulo} · {!r.ativa ? "Desligada" : r.rigor === "obrigatoria" ? "Obrigatória" : "Preferência"}
                <p className={AJUDA}>{descreverCondicaoRegra(r, dados)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Pendencias({ itens, bloqueia = false }: { itens: Pendencia[]; bloqueia?: boolean }) {
  const { ir, mapa } = useGuia();
  if (!itens.length) return null;
  return (
    <section
      className={cn(
        PAINEL,
        bloqueia ? "border-erro-texto/40 bg-erro-fundo" : "border-atencao-texto/40 bg-atencao-fundo",
      )}
    >
      <h2 className={SUBTITULO}>{bloqueia ? "O que impede a geração" : "Avisos que não impedem a geração"}</h2>
      <ul className="grid gap-3">
        {itens.map(({ passo, motivo, idTurma }, i) => {
          const destino = mapa.impedimentos[passo] ? mapa.proxima.destino : passo;
          return (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1 basis-64">{motivo}</span>
              <Botao
                className={ACAO}
                tamanho="sm"
                aria-label={`Rever · ${motivo}`}
                onClick={() => ir(destino, { idTurma })}
              >
                Rever
              </Botao>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ResumoFase({ passo }: { passo: Passo }) {
  const { dados, mapa } = useGuia();
  const { turmas, salas, disciplinas, professores, unidades } = dados.entidades;
  const { calendario, projeto } = dados;
  switch (passo) {
    case "escola":
      return (
        <>
          <p>
            {projeto.nomeEscola || "Nome pendente"} · {projeto.anoLetivo || "Ano pendente"}
          </p>
          <p>{enumerar(calendario.diasLetivos.map(nomeDiaSemanaCompleto))}</p>
          {calendario.turnos.map((t) => (
            <p key={t.id}>
              {t.nome} · {formatarMinutos(t.tempos[0]!.inicioMinutos)} às{" "}
              {formatarMinutos(t.tempos.at(-1)!.fimMinutos)} · {contar(t.tempos.length, "aula", "aulas")}
            </p>
          ))}
          {unidades.length > 1 && <p>Unidades · {enumerar(unidades.map((u) => u.nome))}</p>}
        </>
      );
    case "turmas":
      return (
        <>
          <ul className="grid gap-1.5">
            {turmas.map((t) => (
              <li key={t.id}>
                {t.nome} · {ROTULOS_SEGMENTO[t.segmento]} ·{" "}
                {calendario.turnos.find((turno) => turno.id === t.idTurno)?.nome} ·{" "}
                {contar(t.quantidadeAlunos, "aluno", "alunos")} ·{" "}
                {salas.find((s) => s.id === t.idSalaBase)?.nome ?? "Sem sala própria"}
              </li>
            ))}
          </ul>
          {!!salas.length && (
            <details>
              <summary className="min-h-11 cursor-pointer py-3 font-medium">
                {contar(salas.length, "espaço cadastrado", "espaços cadastrados")}
              </summary>
              <ul className="grid gap-1.5">
                {salas.map((s) => (
                  <li key={s.id}>
                    {s.nome} · {ROTULOS_TIPO_SALA[s.tipo]} · {contar(s.capacidade, "lugar", "lugares")}
                    {!!s.disciplinasExclusivas.length &&
                      ` · Somente ${enumerar(disciplinas.filter((d) => s.disciplinasExclusivas.includes(d.id)).map((d) => d.nome))}`}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      );
    case "disciplinas":
      return (
        <>
          <ul className="grid gap-2">
            {disciplinas.map((d) => (
              <li key={d.id}>
                {d.nome} · <DescricaoDisciplina disciplina={d} />
              </li>
            ))}
          </ul>
          <ul className="grid gap-2 border-t border-borda pt-3">
            {professores.map((p) => (
              <li key={p.id}>
                {p.nome} ·{" "}
                {enumerar(disciplinas.filter((d) => p.disciplinasHabilitadas.includes(d.id)).map((d) => d.nome))}
                <p className={AJUDA}>
                  {bloqueiosInteiros(calendario, p).descricao} Até {p.cargaSemanalMaxima} aulas por semana,{" "}
                  {p.maximoAulasDiarias} por dia e {p.maximoAulasConsecutivas} seguidas.
                </p>
              </li>
            ))}
          </ul>
        </>
      );
    case "aulas":
      return (
        <ul className="divide-y divide-borda">
          {mapa.relatorio.turmas.map((t) => (
            <li key={t.idTurma}>
              <details>
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  {t.nome} · {contar(t.aulasPlanejadas, "aula", "aulas")} para{" "}
                  {contar(t.capacidadeSemanal, "horário", "horários")}
                </summary>
                <ul className="grid gap-2 pb-3">
                  {dados.matrizCurricular
                    .filter((a) => a.idTurmas.includes(t.idTurma))
                    .map((a) => (
                      <li key={a.id}>
                        {disciplinas.find((d) => d.id === a.idDisciplina)?.nome} ·{" "}
                        {contar(a.aulasSemanais, "aula", "aulas")} ·{" "}
                        {enumerar(professores.filter((p) => a.idProfessores.includes(p.id)).map((p) => p.nome))}
                      </li>
                    ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      );
    case "preferencias":
      return (
        <>
          <ul className="grid gap-2">
            {preferenciasDaEscola(dados).map((p) => (
              <li key={p.titulo}>
                {p.titulo} · {p.descricao}
              </li>
            ))}
          </ul>
          <Condicoes />
        </>
      );
    default:
      return null;
  }
}

export function Revisao() {
  const { dados, mapa, ir, rascunho, ajuste } = useGuia();
  const cenario = useCenarioAtivo();
  const online = useOnline();
  const execucao = useOtimizacao();
  const gerando = otimizacaoEmAndamento(execucao.estado);
  const outro = gerando && execucao.origem?.idProjeto !== dados.projeto.id;
  const emUso = useArmazenamentoProjeto(cenarioEmUso);
  const anterior = !!emUso?.resultado?.alocacoes.length;
  const limite = (cenario ?? dados.cenarios[0]!).opcoesOtimizador.limiteTempoSegundos;
  const semEspaco =
    dados.cenarios.length >= 50 &&
    (!!cenario?.resultado?.alocacoes.length || (anterior && emUso?.id === cenario?.id));
  const gerar = () => {
    if (!gerando) void iniciarOtimizacao();
    ir("geracao");
  };
  return (
    <>
      <Pendencias itens={mapa.bloqueios} bloqueia />
      <Pendencias itens={mapa.avisos} />
      {!mapa.bloqueios.length && (
        <p className={AJUDA}>
          Os dados necessários estão preenchidos. Confira as escolhas e os valores sugeridos antes de gerar os
          horários.
        </p>
      )}
      {mapa.fases.slice(0, 5).map((fase) => {
        const primeiro = fase.passos[0]!;
        const passos: Passo[] = primeiro === "turmas" ? ["turmas", "salas"] : fase.passos;
        return (
          <section key={primeiro} className={PAINEL}>
            <h2 className={SUBTITULO}>{fase.titulo}</h2>
            <ResumoFase passo={primeiro} />
            <div className="flex flex-wrap gap-2">
              {passos.map((passo) => (
                <Botao
                  key={passo}
                  className={ACAO}
                  tamanho="sm"
                  disabled={!!mapa.impedimentos[passo]}
                  onClick={() => ir(passo, { ajuste: ajuste ? passo : undefined })}
                >
                  <Pencil size={14} aria-hidden="true" />
                  Editar {passo === "calendario" ? "horários" : passo === "preferencias" ? "preferências" : passo}
                </Botao>
              ))}
            </div>
          </section>
        );
      })}
      <section className={PAINEL}>
        <h2 className={SUBTITULO}>{anterior ? "Preparar outra versão" : "Gerar horários"}</h2>
        {anterior && (
          <p>A versão em uso será mantida. Você poderá comparar os horários antes de escolher a nova versão.</p>
        )}
        <p>A busca pode levar até {tempoPorExtenso(limite)} depois da espera na fila.</p>
        <p className={AJUDA}>
          Para gerar horários, os dados necessários da escola são enviados ao servidor. A preparação e a consulta
          continuam disponíveis neste aparelho.
        </p>
        {!online && (
          <p role="status" className="text-atencao-texto">
            Gerar horários precisa de conexão. Reconecte-se e tente de novo.
          </p>
        )}
        {outro && <p role="status">Outro projeto está gerando horários neste aparelho. Aguarde a conclusão.</p>}
        {semEspaco && <p role="alert">Há 50 versões. Remova uma versão que não usa mais no Modo avançado.</p>}
        <Alternativa area="versoes">Quer alterar o tempo de busca ou as condições da versão?</Alternativa>
      </section>
      {rascunho && !mapa.minimos.length ? (
        <Prosseguir destino="revisao">Validar projeto para gerar horários</Prosseguir>
      ) : (
        <Prosseguir
          aoTocar={gerar}
          bloqueado={rascunho || !!mapa.bloqueios.length || !online || outro || semEspaco}
        >
          {gerando ? "Acompanhar geração" : anterior ? "Gerar outra versão" : "Gerar horários"}
        </Prosseguir>
      )}
    </>
  );
}

export function Geracao() {
  const { ir, dados, ocupado } = useGuia();
  const espera = useEsperaGeracao();
  const execucao = useOtimizacao();
  const { origem, estado, idDestino } = execucao;
  const online = useOnline();
  const ultimo = useArmazenamentoProjeto((s) => s.navegacao.ultimaGeracao);
  const relato = apresentarGeracao(execucao, origem?.limiteSegundos ?? 180);
  const doProjeto = origem?.idProjeto === dados.projeto.id;
  const pronto = doProjeto && !relato.emCurso && !!idDestino && estado !== "erro";
  const abrirResultado = useEffectEvent(() => ir("resultado", { ajuste: undefined }));
  useEffect(() => {
    if (pronto && !ocupado) abrirResultado();
  }, [pronto, ocupado]);
  return (
    <>
      <section className={PAINEL} data-estado-otimizacao={estado}>
        {estado === "ocioso" || (origem && !doProjeto) ? (
          <p role="status">
            Não há geração em andamento para este projeto. Confira os dados salvos antes de tentar de novo.
          </p>
        ) : (
          <Acompanhamento espera={espera} />
        )}
        {!relato.emCurso && !pronto && (
          <>
            {ultimo && (
              <Botao className={ACAO} onClick={() => ir("resultado")}>
                Ver último resultado salvo
              </Botao>
            )}
            <Botao className={ACAO} onClick={() => ir("revisao")}>
              Revisar preparação
            </Botao>
          </>
        )}
      </section>
      {!relato.emCurso && !pronto && (
        <Prosseguir bloqueado={!online || !!espera} aoTocar={() => void iniciarOtimizacao()}>
          Tentar de novo
        </Prosseguir>
      )}
    </>
  );
}
