"use client";

import { useMemo, useState } from "react";
import { Copy, Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { Botao } from "../ui/botao";
import { ControlePrioridade } from "../ui/controle-prioridade";
import { Campo, Entrada, SelecaoNativa } from "../ui/entrada";
import { Etiqueta } from "../ui/etiqueta";
import { Interruptor } from "../ui/interruptor";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo } from "../ui/seletor-multiplo";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { RegraPersonalizada, RestricoesGlobais } from "../../contratos/restricoes";
import {
  DIRETRIZES_GLOBAIS,
  TIPOS_REGRA,
  atualizarDiretrizGlobal,
  alternarAtivacaoRegraPersonalizada,
  criarRegraPadrao,
  descreverNaturezaRegra,
  duplicarRegraPersonalizada,
  excluirRegraPersonalizada,
  gerarPreviewRegra,
  regraCombinaBusca,
  rotuloSugeridoRegra,
  salvarRegraPersonalizada,
  type ChaveDiretrizGlobal,
  type TipoRegraPersonalizada,
} from "../../dominio/regras";
import { nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";

function clonarRegra(regra: RegraPersonalizada): RegraPersonalizada {
  return structuredClone(regra);
}

export function TelaRegras() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  if (!projeto) return null;
  return <EditorRegras key={projeto.projeto.id} projeto={projeto} />;
}

function EditorRegras({ projeto }: { projeto: ProjetoGrade }) {
  const substituirProjeto = useArmazenamentoProjeto((s) => s.substituirProjeto);
  const [rascunho, setRascunho] = useState<RegraPersonalizada | null>(() =>
    criarRegraPadrao("maximo_consecutivas", projeto, projeto.restricoes.regrasPersonalizadas.map((r) => r.id)),
  );
  const [idEditando, setIdEditando] = useState<string | null>(null);
  const [errosFormulario, setErrosFormulario] = useState<string[]>([]);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroRigor, setFiltroRigor] = useState("todos");
  const [turnoFaixa, setTurnoFaixa] = useState<string>(() => projeto.calendario.turnos[0]?.id ?? "");

  const opcoesProfessores = useMemo(
    () =>
      (projeto?.entidades.professores ?? []).map((p) => ({
        valor: p.id,
        rotulo: p.nome,
        detalhe: `${p.cargaSemanalMinima}–${p.cargaSemanalMaxima} aulas/semana`,
      })),
    [projeto],
  );
  const opcoesTurmas = useMemo(
    () =>
      (projeto?.entidades.turmas ?? []).map((t) => ({
        valor: t.id,
        rotulo: t.nome,
        detalhe: `${projeto?.calendario.turnos.find((tr) => tr.id === t.idTurno)?.nome ?? t.idTurno} · ${t.quantidadeAlunos} alunos`,
      })),
    [projeto],
  );
  const opcoesDisciplinas = useMemo(
    () =>
      (projeto?.entidades.disciplinas ?? []).map((d) => ({
        valor: d.id,
        rotulo: d.nome,
        detalhe: `${d.sigla} · carga ${d.cargaCognitiva}`,
      })),
    [projeto],
  );
  const opcoesEventos = useMemo(
    () =>
      (projeto?.matrizCurricular ?? []).map((e) => {
        const disciplina = projeto?.entidades.disciplinas.find((d) => d.id === e.idDisciplina);
        const turmas = e.idTurmas
          .map((id) => projeto?.entidades.turmas.find((t) => t.id === id)?.nome ?? id)
          .join(", ");
        return {
          valor: e.id,
          rotulo: `${disciplina?.nome ?? e.idDisciplina} — ${turmas}`,
          detalhe: `${e.aulasSemanais} aula(s)/semana · ${e.id}`,
        };
      }),
    [projeto],
  );

  const regrasFiltradas = useMemo(() => {
    if (!projeto) return [];
    return projeto.restricoes.regrasPersonalizadas.filter((regra) => {
      if (filtroTipo !== "todos" && regra.tipo !== filtroTipo) return false;
      if (filtroRigor !== "todos" && regra.rigor !== filtroRigor) return false;
      return regraCombinaBusca(regra, projeto, busca);
    });
  }, [projeto, busca, filtroTipo, filtroRigor]);

  const atualizar = (copia: ProjetoGrade, texto: string) => {
    substituirProjeto(copia);
    setMensagem(texto);
  };

  const mudarRascunho = (mutador: (regra: RegraPersonalizada) => RegraPersonalizada) => {
    setErrosFormulario([]);
    setMensagem(null);
    setRascunho((atual) => {
      if (!atual) return atual;
      const mutada = mutador(clonarRegra(atual));
      return { ...mutada, rotulo: rotuloSugeridoRegra(mutada, projeto) };
    });
  };

  const iniciarNovaRegra = (tipo: TipoRegraPersonalizada = "maximo_consecutivas") => {
    setIdEditando(null);
    setErrosFormulario([]);
    setMensagem(null);
    setRascunho(
      criarRegraPadrao(tipo, projeto, projeto.restricoes.regrasPersonalizadas.map((r) => r.id)),
    );
  };

  const editarRegra = (regra: RegraPersonalizada) => {
    setIdEditando(regra.id);
    setErrosFormulario([]);
    setMensagem(null);
    setRascunho(clonarRegra(regra));
  };

  const salvarRascunho = () => {
    if (!rascunho) return;
    const resultado = salvarRegraPersonalizada(projeto, rascunho);
    if (!resultado.ok) {
      setErrosFormulario(resultado.motivos);
      return;
    }
    atualizar(
      resultado.projeto,
      idEditando
        ? `Regra “${resultado.regra.rotulo}” atualizada.`
        : `Regra “${resultado.regra.rotulo}” criada.`,
    );
    setRascunho(clonarRegra(resultado.regra));
    setIdEditando(resultado.regra.id);
    setErrosFormulario([]);
  };

  const excluirRegra = (regra: RegraPersonalizada) => {
    const resultado = excluirRegraPersonalizada(projeto, regra.id);
    if (!resultado.ok) {
      setErrosFormulario(resultado.motivos);
      return;
    }
    atualizar(resultado.projeto, `Regra “${regra.rotulo}” excluída. Use Ctrl+Z para desfazer.`);
    if (idEditando === regra.id) iniciarNovaRegra();
  };

  const alternarRegra = (regra: RegraPersonalizada) => {
    const resultado = alternarAtivacaoRegraPersonalizada(projeto, regra.id, !regra.ativa);
    if (!resultado.ok) {
      setErrosFormulario(resultado.motivos);
      return;
    }
    atualizar(resultado.projeto, regra.ativa ? "Regra desativada." : "Regra ativada.");
    if (rascunho?.id === regra.id) {
      setRascunho((atual) => (atual ? { ...atual, ativa: !regra.ativa } : atual));
    }
  };

  const duplicarRegra = (regra: RegraPersonalizada) => {
    const resultado = duplicarRegraPersonalizada(projeto, regra.id);
    if (!resultado.ok) {
      setErrosFormulario(resultado.motivos);
      return;
    }
    atualizar(resultado.projeto, `Cópia da regra criada.`);
    setIdEditando(resultado.regra.id);
    setRascunho(clonarRegra(resultado.regra));
  };

  const atualizarGlobal = (
    chave: ChaveDiretrizGlobal,
    alteracoes: Parameters<typeof atualizarDiretrizGlobal>[2],
    texto: string,
  ) => {
    const resultado = atualizarDiretrizGlobal(projeto, chave, alteracoes);
    if (!resultado.ok) {
      setErrosFormulario(resultado.motivos);
      return;
    }
    atualizar(resultado.projeto, texto);
  };

  const preview = rascunho ? gerarPreviewRegra(rascunho, projeto) : "";
  const turnoFaixaAtual =
    projeto.calendario.turnos.find((t) => t.id === turnoFaixa) ??
    projeto.calendario.turnos[0];
  const regrasNoLimite = projeto.restricoes.regrasPersonalizadas.length >= 100;

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-3 py-4 sm:px-4">
      <CabecalhoPagina
        titulo="Regras e diretrizes"
        descricao="Ajuste as seis diretrizes globais e monte regras personalizadas em quatro blocos, com prévia em português antes de salvar."
        acoes={
          <Etiqueta variante="neutra" className="tabular-nums">
            {projeto.restricoes.regrasPersonalizadas.length}/100 regras
          </Etiqueta>
        }
      />

      {errosFormulario.length > 0 ? (
        <div role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto">
          <p className="font-semibold">Não foi possível salvar:</p>
          <ul className="mt-1 list-inside list-disc">
            {errosFormulario.slice(0, 5).map((erro) => (
              <li key={erro}>{erro}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {mensagem ? (
        <p role="status" className="rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-xs text-valido-texto">
          {mensagem}
        </p>
      ) : null}

      <section aria-labelledby="titulo-diretrizes-globais" className="flex flex-col gap-3">
        <div>
          <h2 id="titulo-diretrizes-globais" className="flex items-center gap-2 text-base font-semibold text-tinta">
            <SlidersHorizontal aria-hidden="true" size={18} />
            Diretrizes globais
          </h2>
          <p className="mt-1 text-xs text-tinta-secundaria">
            Valem para todos os cenários deste projeto. Obrigatórias não podem ser violadas; preferenciais entram na pontuação.
          </p>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {DIRETRIZES_GLOBAIS.map((info) => {
            const diretriz = projeto.restricoes.globais[info.chave] as RestricoesGlobais[ChaveDiretrizGlobal] & {
              limiteJanelasPorDia?: number;
              indiceMaximoTempo?: number;
            };
            return (
              <article key={info.chave} className="rounded-md border border-borda bg-painel p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-tinta">{info.titulo}</h3>
                    <p className="mt-0.5 text-xs text-tinta-secundaria">{info.descricao}</p>
                  </div>
                  <Interruptor
                    marcado={diretriz.ativa}
                    aoMudarMarcado={(marcado) =>
                      atualizarGlobal(
                        info.chave,
                        { ativa: marcado },
                        `Diretriz “${info.titulo}” ${marcado ? "ativada" : "desativada"}.`,
                      )
                    }
                    ariaLabel={`Ativar ${info.titulo}`}
                  />
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-tinta-secundaria">Rigor</span>
                    <div className="flex gap-1.5" role="group" aria-label={`Rigor de ${info.titulo}`}>
                      {(["obrigatoria", "preferencial"] as const).map((rigor) => (
                        <button
                          key={rigor}
                          type="button"
                          aria-pressed={diretriz.rigor === rigor}
                          disabled={!diretriz.ativa}
                          onClick={() =>
                            atualizarGlobal(
                              info.chave,
                              { rigor },
                              `Rigor de “${info.titulo}” alterado para ${rigor === "obrigatoria" ? "obrigatório" : "preferencial"}.`,
                            )
                          }
                          className={
                            diretriz.rigor === rigor
                              ? "h-9 rounded-md border border-marca bg-marca-tinta px-2.5 text-xs font-medium text-marca-texto disabled:opacity-60"
                              : "h-9 rounded-md border border-borda-controle bg-painel px-2.5 text-xs font-medium text-tinta-secundaria hover:bg-secundaria disabled:opacity-60"
                          }
                        >
                          {rigor === "obrigatoria" ? "Obrigatória" : "Preferencial"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <ControlePrioridade
                      idBase={`global-${info.chave}`}
                      peso={diretriz.peso}
                      disabled={!diretriz.ativa}
                      aoMudarPeso={(peso) =>
                        atualizarGlobal(info.chave, { peso }, `Peso de “${info.titulo}” atualizado para ${peso}.`)
                      }
                    />
                  </div>
                </div>
                {info.chave === "janelasProfessores" ? (
                  <div className="mt-3">
                    <Campo
                      id="limite-janelas-dia"
                      rotulo="Limite de janelas por dia (opcional)"
                      dica="Deixe vazio para apenas penalizar janelas sem teto diário rígido."
                    >
                      <Entrada
                        id="limite-janelas-dia"
                        type="number"
                        min={0}
                        max={15}
                        className="h-9 w-36 tabular-nums"
                        value={diretriz.limiteJanelasPorDia ?? ""}
                        onChange={(evento) => {
                          const texto = evento.target.value.trim();
                          if (!texto) {
                            atualizarGlobal(info.chave, { limiteJanelasPorDia: null }, "Limite diário de janelas removido.");
                            return;
                          }
                          const valor = Number(texto);
                          if (Number.isInteger(valor) && valor >= 0 && valor <= 15) {
                            atualizarGlobal(
                              info.chave,
                              { limiteJanelasPorDia: valor },
                              `Limite diário de janelas definido em ${valor}.`,
                            );
                          }
                        }}
                      />
                    </Campo>
                  </div>
                ) : null}
                {info.chave === "priorizarCargaCognitivaAltaInicio" ? (
                  <div className="mt-3">
                    <Campo
                      id="indice-maximo-carga"
                      rotulo="Índice máximo do tempo (0 = primeiro tempo)"
                      dica="Aulas de alta carga cognitiva após este índice passam a penalizar."
                    >
                      <Entrada
                        id="indice-maximo-carga"
                        type="number"
                        min={0}
                        max={14}
                        className="h-9 w-36 tabular-nums"
                        value={diretriz.indiceMaximoTempo ?? 0}
                        onChange={(evento) => {
                          const valor = Number(evento.target.value);
                          if (Number.isInteger(valor) && valor >= 0 && valor <= 14) {
                            atualizarGlobal(
                              info.chave,
                              { indiceMaximoTempo: valor },
                              `Índice máximo de carga cognitiva definido em ${valor}.`,
                            );
                          }
                        }}
                      />
                    </Campo>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="titulo-construtor-regras" className="grid gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="flex min-w-0 flex-col gap-3 rounded-md border border-borda bg-painel p-3 sm:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-borda pb-3">
            <div>
              <h2 id="titulo-construtor-regras" className="text-base font-semibold text-tinta">
                {idEditando ? "Editar regra personalizada" : "Nova regra personalizada"}
              </h2>
              <p className="mt-0.5 text-xs text-tinta-secundaria">
                Monte a frase em quatro blocos. A prévia é atualizada a cada ajuste.
              </p>
            </div>
            <Botao variante="secundario" tamanho="sm" onClick={() => iniciarNovaRegra()} disabled={regrasNoLimite}>
              <Plus aria-hidden="true" size={15} />
              Nova regra
            </Botao>
          </div>

          {rascunho ? (
            <>
              <div className="grid gap-3">
                <section aria-labelledby="bloco-1-escopo" className="rounded-md border border-borda bg-papel p-3">
                  <h3 id="bloco-1-escopo" className="text-sm font-semibold text-tinta">
                    1. Escopo
                  </h3>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">Quem ou quais entidades a regra acompanha.</p>
                  <div className="mt-3">
                    {rascunho.tipo === "maximo_consecutivas" ? (
                      <div className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
                        <Campo id="regra-tipo-alvo" rotulo="Alvo">
                          <Seletor
                            id="regra-tipo-alvo"
                            valor={rascunho.tipoAlvo}
                            aoMudarValor={(valor) =>
                              mudarRascunho((regra) => {
                                if (regra.tipo !== "maximo_consecutivas") return regra;
                                return {
                                  ...regra,
                                  tipoAlvo: valor === "turma" ? "turma" : "professor",
                                  idsAlvos: [],
                                };
                              })
                            }
                            opcoes={[
                              { valor: "professor", rotulo: "Professor" },
                              { valor: "turma", rotulo: "Turma" },
                            ]}
                          />
                        </Campo>
                        <div>
                          <span className="mb-1 block text-xs font-semibold text-tinta-secundaria">
                            {rascunho.tipoAlvo === "professor" ? "Professores" : "Turmas"}
                          </span>
                          <SeletorMultiplo
                            id="regra-escopo-alvos"
                            opcoes={rascunho.tipoAlvo === "professor" ? opcoesProfessores : opcoesTurmas}
                            selecionados={rascunho.idsAlvos}
                            aoMudarSelecionados={(ids) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "maximo_consecutivas" ? { ...regra, idsAlvos: ids } : regra,
                              )
                            }
                          />
                        </div>
                      </div>
                    ) : null}
                    {rascunho.tipo === "maximo_dias_trabalho" || rascunho.tipo === "descanso_interjornada" ? (
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-tinta-secundaria">Professores</span>
                        <SeletorMultiplo
                          id="regra-escopo-professores"
                          opcoes={opcoesProfessores}
                          selecionados={rascunho.idsProfessores}
                          aoMudarSelecionados={(ids) =>
                            mudarRascunho((regra) =>
                              regra.tipo === "maximo_dias_trabalho" || regra.tipo === "descanso_interjornada"
                                ? { ...regra, idsProfessores: ids }
                                : regra,
                            )
                          }
                        />
                      </div>
                    ) : null}
                    {rascunho.tipo === "evitar_apos_disciplina" ||
                    rascunho.tipo === "intervalo_minimo_dias" ||
                    rascunho.tipo === "maximo_aulas_dia_disciplina" ? (
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-tinta-secundaria">Turmas</span>
                        <SeletorMultiplo
                          id="regra-escopo-turmas"
                          opcoes={opcoesTurmas}
                          selecionados={rascunho.idsTurmas}
                          aoMudarSelecionados={(ids) =>
                            mudarRascunho((regra) =>
                              regra.tipo === "evitar_apos_disciplina" ||
                              regra.tipo === "intervalo_minimo_dias" ||
                              regra.tipo === "maximo_aulas_dia_disciplina"
                                ? { ...regra, idsTurmas: ids }
                                : regra,
                            )
                          }
                        />
                      </div>
                    ) : null}
                    {rascunho.tipo === "preferencia_faixa_horaria" ? (
                      <div className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
                        <Campo id="regra-faixa-alvo" rotulo="Alvo">
                          <Seletor
                            id="regra-faixa-alvo"
                            valor={rascunho.tipoAlvo}
                            aoMudarValor={(valor) =>
                              mudarRascunho((regra) => {
                                if (regra.tipo !== "preferencia_faixa_horaria") return regra;
                                return {
                                  ...regra,
                                  tipoAlvo:
                                    valor === "turma" || valor === "disciplina" || valor === "evento"
                                      ? valor
                                      : "professor",
                                  idsAlvos: [],
                                };
                              })
                            }
                            opcoes={[
                              { valor: "professor", rotulo: "Professor" },
                              { valor: "turma", rotulo: "Turma" },
                              { valor: "disciplina", rotulo: "Disciplina" },
                              { valor: "evento", rotulo: "Evento" },
                            ]}
                          />
                        </Campo>
                        <div>
                          <span className="mb-1 block text-xs font-semibold text-tinta-secundaria">Entidades alvo</span>
                          <SeletorMultiplo
                            id="regra-faixa-alvos"
                            opcoes={
                              rascunho.tipoAlvo === "professor"
                                ? opcoesProfessores
                                : rascunho.tipoAlvo === "turma"
                                  ? opcoesTurmas
                                  : rascunho.tipoAlvo === "disciplina"
                                    ? opcoesDisciplinas
                                    : opcoesEventos
                            }
                            selecionados={rascunho.idsAlvos}
                            aoMudarSelecionados={(ids) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "preferencia_faixa_horaria" ? { ...regra, idsAlvos: ids } : regra,
                              )
                            }
                          />
                        </div>
                      </div>
                    ) : null}
                    {rascunho.tipo === "eventos_sincronizados" ? (
                      <p className="text-xs text-tinta-secundaria">
                        Escopo: eventos da matriz curricular selecionados nos parâmetros abaixo (mínimo de dois).
                      </p>
                    ) : null}
                  </div>
                </section>

                <section aria-labelledby="bloco-2-condicao" className="rounded-md border border-borda bg-papel p-3">
                  <h3 id="bloco-2-condicao" className="text-sm font-semibold text-tinta">
                    2. Condição
                  </h3>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">Escolha um dos oito modelos de regra.</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <Campo id="regra-tipo" rotulo="Modelo da regra" obrigatorio>
                      <SelecaoNativa
                        id="regra-tipo"
                        value={rascunho.tipo}
                        onChange={(evento) => {
                          const tipo = evento.target.value as TipoRegraPersonalizada;
                          setIdEditando(null);
                          const nova = criarRegraPadrao(tipo, projeto, [rascunho.id]);
                          setRascunho({
                            ...nova,
                            id: rascunho.id,
                            ativa: rascunho.ativa,
                            rigor: rascunho.rigor,
                            peso: rascunho.peso,
                            rotulo: rotuloSugeridoRegra(nova, projeto),
                          });
                        }}
                      >
                        {TIPOS_REGRA.map((tipo) => (
                          <option key={tipo.tipo} value={tipo.tipo}>
                            {tipo.rotulo}
                          </option>
                        ))}
                      </SelecaoNativa>
                    </Campo>
                    <div className="flex items-end">
                      <p className="text-xs text-tinta-secundaria">
                        {TIPOS_REGRA.find((t) => t.tipo === rascunho.tipo)?.descricao}
                      </p>
                    </div>
                  </div>
                </section>

                <section aria-labelledby="bloco-3-parametros" className="rounded-md border border-borda bg-papel p-3">
                  <h3 id="bloco-3-parametros" className="text-sm font-semibold text-tinta">
                    3. Parâmetros
                  </h3>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">Valores, disciplinas, turnos e horários específicos.</p>
                  <div className="mt-3 grid gap-3">
                    {rascunho.tipo === "maximo_consecutivas" ? (
                      <Campo id="regra-max-consecutivas" rotulo="Máximo de aulas consecutivas" obrigatorio>
                        <Entrada
                          id="regra-max-consecutivas"
                          type="number"
                          min={1}
                          max={15}
                          className="h-9 w-36 tabular-nums"
                          value={rascunho.maximoTempos}
                          onChange={(evento) => {
                            const valor = Number(evento.target.value);
                            if (Number.isInteger(valor) && valor >= 1 && valor <= 15) {
                              mudarRascunho((regra) =>
                                regra.tipo === "maximo_consecutivas" ? { ...regra, maximoTempos: valor } : regra,
                              );
                            }
                          }}
                        />
                      </Campo>
                    ) : null}
                    {rascunho.tipo === "maximo_dias_trabalho" ? (
                      <Campo id="regra-max-dias" rotulo="Máximo de dias por semana" obrigatorio>
                        <Entrada
                          id="regra-max-dias"
                          type="number"
                          min={1}
                          max={7}
                          className="h-9 w-36 tabular-nums"
                          value={rascunho.maximoDias}
                          onChange={(evento) => {
                            const valor = Number(evento.target.value);
                            if (Number.isInteger(valor) && valor >= 1 && valor <= 7) {
                              mudarRascunho((regra) =>
                                regra.tipo === "maximo_dias_trabalho" ? { ...regra, maximoDias: valor } : regra,
                              );
                            }
                          }}
                        />
                      </Campo>
                    ) : null}
                    {rascunho.tipo === "evitar_apos_disciplina" ? (
                      <>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Campo id="regra-disciplina-primeira" rotulo="Disciplina anterior" obrigatorio>
                            <Seletor
                              id="regra-disciplina-primeira"
                              valor={rascunho.idDisciplinaPrimeira}
                              aoMudarValor={(valor) =>
                                mudarRascunho((regra) =>
                                  regra.tipo === "evitar_apos_disciplina"
                                    ? { ...regra, idDisciplinaPrimeira: valor }
                                    : regra,
                                )
                              }
                              opcoes={opcoesDisciplinas.map((d) => ({ valor: d.valor, rotulo: d.rotulo }))}
                            />
                          </Campo>
                          <Campo id="regra-disciplina-segunda" rotulo="Disciplina seguinte" obrigatorio>
                            <Seletor
                              id="regra-disciplina-segunda"
                              valor={rascunho.idDisciplinaSegunda}
                              aoMudarValor={(valor) =>
                                mudarRascunho((regra) =>
                                  regra.tipo === "evitar_apos_disciplina"
                                    ? { ...regra, idDisciplinaSegunda: valor }
                                    : regra,
                                )
                              }
                              opcoes={opcoesDisciplinas.map((d) => ({ valor: d.valor, rotulo: d.rotulo }))}
                            />
                          </Campo>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-tinta">
                          <input
                            type="checkbox"
                            checked={rascunho.ignorarSeSeparadasPorIntervalo}
                            onChange={(evento) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "evitar_apos_disciplina"
                                  ? { ...regra, ignorarSeSeparadasPorIntervalo: evento.target.checked }
                                  : regra,
                              )
                            }
                            className="size-4 accent-[#008241]"
                          />
                          Ignorar a proibição quando houver intervalo entre as aulas
                        </label>
                      </>
                    ) : null}
                    {rascunho.tipo === "descanso_interjornada" ? (
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="flex flex-col gap-2">
                          <Campo id="regra-descanso-final-turno" rotulo="Turno final da jornada">
                            <Seletor
                              id="regra-descanso-final-turno"
                              valor={rascunho.idTurnoFinal}
                              aoMudarValor={(valor) =>
                                mudarRascunho((regra) =>
                                  regra.tipo === "descanso_interjornada"
                                    ? { ...regra, idTurnoFinal: valor, indicesTemposFinais: [] }
                                    : regra,
                                )
                              }
                              opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
                            />
                          </Campo>
                          <span className="text-xs font-semibold text-tinta-secundaria">Tempos finais protegidos</span>
                          <SeletorMultiplo
                            id="regra-descanso-finais"
                            opcoes={
                              projeto.calendario.turnos
                                .find((t) => t.id === rascunho.idTurnoFinal)
                                ?.tempos.map((t) => ({ valor: String(t.indice), rotulo: t.rotulo })) ?? []
                            }
                            selecionados={rascunho.indicesTemposFinais.map(String)}
                            aoMudarSelecionados={(ids) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "descanso_interjornada"
                                  ? { ...regra, indicesTemposFinais: ids.map(Number).sort((a, b) => a - b) }
                                  : regra,
                              )
                            }
                            maxAltura="max-h-28"
                          />
                        </div>
                        <div className="flex flex-col gap-2">
                          <Campo id="regra-descanso-inicial-turno" rotulo="Turno inicial seguinte">
                            <Seletor
                              id="regra-descanso-inicial-turno"
                              valor={rascunho.idTurnoInicial}
                              aoMudarValor={(valor) =>
                                mudarRascunho((regra) =>
                                  regra.tipo === "descanso_interjornada"
                                    ? { ...regra, idTurnoInicial: valor, indicesTemposIniciais: [] }
                                    : regra,
                                )
                              }
                              opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
                            />
                          </Campo>
                          <span className="text-xs font-semibold text-tinta-secundaria">Tempos iniciais protegidos</span>
                          <SeletorMultiplo
                            id="regra-descanso-iniciais"
                            opcoes={
                              projeto.calendario.turnos
                                .find((t) => t.id === rascunho.idTurnoInicial)
                                ?.tempos.map((t) => ({ valor: String(t.indice), rotulo: t.rotulo })) ?? []
                            }
                            selecionados={rascunho.indicesTemposIniciais.map(String)}
                            aoMudarSelecionados={(ids) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "descanso_interjornada"
                                  ? { ...regra, indicesTemposIniciais: ids.map(Number).sort((a, b) => a - b) }
                                  : regra,
                              )
                            }
                            maxAltura="max-h-28"
                          />
                        </div>
                      </div>
                    ) : null}
                    {rascunho.tipo === "eventos_sincronizados" ? (
                      <div>
                        <span className="mb-1 block text-xs font-semibold text-tinta-secundaria">
                          Eventos a sincronizar (mínimo 2)
                        </span>
                        <SeletorMultiplo
                          id="regra-eventos-sincronizados"
                          opcoes={opcoesEventos}
                          selecionados={rascunho.idsEventos}
                          aoMudarSelecionados={(ids) =>
                            mudarRascunho((regra) =>
                              regra.tipo === "eventos_sincronizados" ? { ...regra, idsEventos: ids } : regra,
                            )
                          }
                          placeholderBusca="Filtrar eventos"
                        />
                      </div>
                    ) : null}
                    {rascunho.tipo === "preferencia_faixa_horaria" ? (
                      <>
                        <Campo id="regra-faixa-acao" rotulo="Ação nos horários" obrigatorio>
                          <Seletor
                            id="regra-faixa-acao"
                            valor={rascunho.acao}
                            aoMudarValor={(valor) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "preferencia_faixa_horaria"
                                  ? {
                                      ...regra,
                                      acao: valor === "priorizar" || valor === "evitar" ? valor : "proibir",
                                    }
                                  : regra,
                              )
                            }
                            opcoes={[
                              { valor: "proibir", rotulo: "Proibir nestes horários" },
                              { valor: "evitar", rotulo: "Evitar estes horários" },
                              { valor: "priorizar", rotulo: "Priorizar estes horários" },
                            ]}
                          />
                        </Campo>
                        <div>
                          <Campo id="regra-faixa-turno" rotulo="Turno da faixa">
                            <Seletor
                              id="regra-faixa-turno"
                              valor={turnoFaixaAtual?.id ?? ""}
                              aoMudarValor={setTurnoFaixa}
                              opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
                            />
                          </Campo>
                          <p className="mt-2 text-xs text-tinta-secundaria">
                            Clique nas células para incluir ou remover horários. Selecionados: {rascunho.horarios.length}
                          </p>
                          <div className="rolagem-fina mt-2 max-h-64 overflow-auto rounded-md border border-borda bg-painel">
                            <table className="w-full border-collapse text-xs">
                              <caption className="sr-only">Seleção de horários da faixa</caption>
                              <thead>
                                <tr>
                                  <th scope="col" className="sticky left-0 top-0 border-b border-borda bg-papel px-2 py-1.5 text-left font-semibold text-tinta-secundaria">
                                    Tempo
                                  </th>
                                  {projeto.calendario.diasLetivos.map((dia) => (
                                    <th key={dia} scope="col" className="border-b border-l border-borda bg-papel px-2 py-1.5 text-center font-semibold text-tinta-secundaria">
                                      {nomeDiaSemana(dia)}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {turnoFaixaAtual?.tempos.map((tempo) => (
                                  <tr key={tempo.indice}>
                                    <th scope="row" className="sticky left-0 border-b border-borda bg-painel px-2 py-1 text-left font-medium text-tinta">
                                      {tempo.rotulo}
                                    </th>
                                    {projeto.calendario.diasLetivos.map((dia) => {
                                      const marcado = rascunho.horarios.some(
                                        (h) =>
                                          h.dia === dia &&
                                          h.idTurno === turnoFaixaAtual.id &&
                                          h.indiceTempo === tempo.indice,
                                      );
                                      return (
                                        <td key={`${dia}-${tempo.indice}`} className="border-b border-l border-borda p-0.5 text-center">
                                          <button
                                            type="button"
                                            aria-pressed={marcado}
                                            aria-label={`${nomeDiaSemanaCompleto(dia)}, ${tempo.rotulo}`}
                                            onClick={() =>
                                              mudarRascunho((regra) => {
                                                if (regra.tipo !== "preferencia_faixa_horaria") return regra;
                                                const chave = `${dia}|${turnoFaixaAtual.id}|${tempo.indice}`;
                                                const existe = regra.horarios.some(
                                                  (h) => `${h.dia}|${h.idTurno}|${h.indiceTempo}` === chave,
                                                );
                                                const horarios = existe
                                                  ? regra.horarios.filter(
                                                      (h) => `${h.dia}|${h.idTurno}|${h.indiceTempo}` !== chave,
                                                    )
                                                  : [
                                                      ...regra.horarios,
                                                      { dia, idTurno: turnoFaixaAtual.id, indiceTempo: tempo.indice },
                                                    ];
                                                return { ...regra, horarios };
                                              })
                                            }
                                            className={
                                              marcado
                                                ? "h-8 w-full rounded-sm border border-marca bg-marca-tinta text-xs font-semibold text-marca-texto focus-visible:outline-2 focus-visible:outline-foco"
                                                : "h-8 w-full rounded-sm border border-transparent bg-painel text-xs text-tinta-secundaria hover:border-borda-controle hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-foco"
                                            }
                                          >
                                            {marcado ? "Sim" : "—"}
                                          </button>
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </>
                    ) : null}
                    {rascunho.tipo === "intervalo_minimo_dias" ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Campo id="regra-intervalo-disciplina" rotulo="Disciplina" obrigatorio>
                          <Seletor
                            id="regra-intervalo-disciplina"
                            valor={rascunho.idDisciplina}
                            aoMudarValor={(valor) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "intervalo_minimo_dias" ? { ...regra, idDisciplina: valor } : regra,
                              )
                            }
                            opcoes={opcoesDisciplinas.map((d) => ({ valor: d.valor, rotulo: d.rotulo }))}
                          />
                        </Campo>
                        <Campo id="regra-minimo-dias" rotulo="Intervalo mínimo em dias" obrigatorio>
                          <Entrada
                            id="regra-minimo-dias"
                            type="number"
                            min={1}
                            max={7}
                            className="h-9 w-36 tabular-nums"
                            value={rascunho.minimoDias}
                            onChange={(evento) => {
                              const valor = Number(evento.target.value);
                              if (Number.isInteger(valor) && valor >= 1 && valor <= 7) {
                                mudarRascunho((regra) =>
                                  regra.tipo === "intervalo_minimo_dias" ? { ...regra, minimoDias: valor } : regra,
                                );
                              }
                            }}
                          />
                        </Campo>
                      </div>
                    ) : null}
                    {rascunho.tipo === "maximo_aulas_dia_disciplina" ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Campo id="regra-max-disciplina" rotulo="Disciplina" obrigatorio>
                          <Seletor
                            id="regra-max-disciplina"
                            valor={rascunho.idDisciplina}
                            aoMudarValor={(valor) =>
                              mudarRascunho((regra) =>
                                regra.tipo === "maximo_aulas_dia_disciplina"
                                  ? { ...regra, idDisciplina: valor }
                                  : regra,
                              )
                            }
                            opcoes={opcoesDisciplinas.map((d) => ({ valor: d.valor, rotulo: d.rotulo }))}
                          />
                        </Campo>
                        <Campo id="regra-max-aulas-dia" rotulo="Máximo de aulas por dia" obrigatorio>
                          <Entrada
                            id="regra-max-aulas-dia"
                            type="number"
                            min={1}
                            max={15}
                            className="h-9 w-36 tabular-nums"
                            value={rascunho.maximoAulasPorDia}
                            onChange={(evento) => {
                              const valor = Number(evento.target.value);
                              if (Number.isInteger(valor) && valor >= 1 && valor <= 15) {
                                mudarRascunho((regra) =>
                                  regra.tipo === "maximo_aulas_dia_disciplina"
                                    ? { ...regra, maximoAulasPorDia: valor }
                                    : regra,
                                );
                              }
                            }}
                          />
                        </Campo>
                      </div>
                    ) : null}
                  </div>
                </section>

                <section aria-labelledby="bloco-4-natureza" className="rounded-md border border-borda bg-papel p-3">
                  <h3 id="bloco-4-natureza" className="text-sm font-semibold text-tinta">
                    4. Natureza e prioridade
                  </h3>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">
                    Obrigatória impede violações; preferencial entra na pontuação com o peso escolhido.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-tinta-secundaria">Natureza</span>
                      <div className="flex gap-1.5" role="group" aria-label="Natureza da regra">
                        {(["obrigatoria", "preferencial"] as const).map((rigor) => (
                          <button
                            key={rigor}
                            type="button"
                            aria-pressed={rascunho.rigor === rigor}
                            onClick={() => mudarRascunho((regra) => ({ ...regra, rigor }))}
                            className={
                              rascunho.rigor === rigor
                                ? "h-9 rounded-md border border-marca bg-marca-tinta px-2.5 text-xs font-medium text-marca-texto"
                                : "h-9 rounded-md border border-borda-controle bg-painel px-2.5 text-xs font-medium text-tinta-secundaria hover:bg-secundaria"
                            }
                          >
                            {rigor === "obrigatoria" ? "Obrigatória" : "Preferencial"}
                          </button>
                        ))}
                      </div>
                    </div>
                    <ControlePrioridade
                      idBase="regra-prioridade"
                      peso={rascunho.peso}
                      aoMudarPeso={(peso) => mudarRascunho((regra) => ({ ...regra, peso }))}
                    />
                  </div>
                  <label className="mt-3 flex items-center gap-2 text-sm text-tinta">
                    <Interruptor
                      marcado={rascunho.ativa}
                      aoMudarMarcado={(ativa) => mudarRascunho((regra) => ({ ...regra, ativa }))}
                      ariaLabel="Regra ativa"
                    />
                    Regra ativa neste projeto
                  </label>
                </section>
              </div>

              <div className="rounded-md border border-marca bg-marca-tinta p-3" aria-live="polite">
                <p className="text-xs font-semibold uppercase tracking-wide text-marca-texto">Prévia da regra</p>
                <p className="mt-1 text-sm font-medium text-marca-texto">{preview}</p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Botao variante="secundario" onClick={() => iniciarNovaRegra()}>
                  Limpar formulário
                </Botao>
                <Botao variante="primario" onClick={salvarRascunho}>
                  <Pencil aria-hidden="true" size={15} />
                  {idEditando ? "Atualizar regra" : "Salvar regra"}
                </Botao>
              </div>
            </>
          ) : (
            <p className="text-sm text-tinta-secundaria">Carregando editor de regras…</p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3 rounded-md border border-borda bg-painel p-3 sm:p-4">
          <div className="flex flex-wrap items-end gap-2 border-b border-borda pb-3">
            <div className="min-w-[10rem] flex-1">
              <Campo id="filtro-regras-busca" rotulo="Buscar regra">
                <Entrada
                  id="filtro-regras-busca"
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Rótulo, tipo ou texto da prévia"
                  className="h-9"
                />
              </Campo>
            </div>
            <div className="w-36">
              <Campo id="filtro-regras-tipo" rotulo="Tipo">
                <SelecaoNativa
                  id="filtro-regras-tipo"
                  value={filtroTipo}
                  onChange={(e) => setFiltroTipo(e.target.value)}
                  className="h-9"
                >
                  <option value="todos">Todos</option>
                  {TIPOS_REGRA.map((t) => (
                    <option key={t.tipo} value={t.tipo}>
                      {t.rotulo}
                    </option>
                  ))}
                </SelecaoNativa>
              </Campo>
            </div>
            <div className="w-32">
              <Campo id="filtro-regras-rigor" rotulo="Rigor">
                <SelecaoNativa
                  id="filtro-regras-rigor"
                  value={filtroRigor}
                  onChange={(e) => setFiltroRigor(e.target.value)}
                  className="h-9"
                >
                  <option value="todos">Todos</option>
                  <option value="obrigatoria">Obrigatória</option>
                  <option value="preferencial">Preferencial</option>
                </SelecaoNativa>
              </Campo>
            </div>
          </div>
          <p className="text-xs text-tinta-auxiliar tabular-nums">
            {regrasFiltradas.length} de {projeto.restricoes.regrasPersonalizadas.length} regra(s) personalizada(s)
          </p>
          {regrasFiltradas.length === 0 ? (
            <div className="rounded-md border border-dashed border-borda bg-papel px-4 py-6 text-center">
              <p className="text-sm font-medium text-tinta">
                {projeto.restricoes.regrasPersonalizadas.length === 0
                  ? "Nenhuma regra personalizada ainda."
                  : "Nenhuma regra corresponde ao filtro."}
              </p>
              <p className="mt-1 text-xs text-tinta-secundaria">
                Use o editor ao lado para montar uma frase estruturada e salvar.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {regrasFiltradas.map((regra) => {
                const editando = idEditando === regra.id;
                return (
                  <li
                    key={regra.id}
                    className={
                      editando
                        ? "rounded-md border border-marca bg-marca-tinta p-3"
                        : "rounded-md border border-borda bg-painel p-3"
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Etiqueta variante={regra.rigor === "obrigatoria" ? "erro" : "atencao"}>
                            {regra.rigor === "obrigatoria" ? "Obrigatória" : "Preferencial"}
                          </Etiqueta>
                          <Etiqueta variante="neutra" className="tabular-nums">
                            peso {regra.peso}
                          </Etiqueta>
                          <Etiqueta variante={regra.ativa ? "valida" : "neutra"}>
                            {regra.ativa ? "Ativa" : "Desativada"}
                          </Etiqueta>
                        </div>
                        <p className="mt-2 text-sm text-tinta">{gerarPreviewRegra(regra, projeto)}</p>
                        <p className="mt-1 text-[11px] text-tinta-auxiliar">{regra.id}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        <Interruptor
                          marcado={regra.ativa}
                          aoMudarMarcado={() => alternarRegra(regra)}
                          ariaLabel={`Ativar ou desativar regra ${regra.rotulo}`}
                        />
                        <button
                          type="button"
                          aria-label={`Editar regra ${regra.rotulo}`}
                          onClick={() => editarRegra(regra)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-tinta-secundaria hover:bg-secundaria hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                        >
                          <Pencil aria-hidden="true" size={15} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Duplicar regra ${regra.rotulo}`}
                          onClick={() => duplicarRegra(regra)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-tinta-secundaria hover:bg-secundaria hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                        >
                          <Copy aria-hidden="true" size={15} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Excluir regra ${regra.rotulo}`}
                          onClick={() => excluirRegra(regra)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-erro-texto hover:bg-erro-fundo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                        >
                          <Trash2 aria-hidden="true" size={15} />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-tinta-auxiliar">
                      {descreverNaturezaRegra(regra)}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
