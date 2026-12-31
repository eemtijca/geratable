"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, Play, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Etiqueta } from "../ui/etiqueta";
import { Seletor } from "../ui/seletor";
import { cn } from "../ui/utilitarios";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useOtimizacao } from "../../estado/otimizacao";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import {
  atualizarCenario,
  compararCenarios,
  criarCenario,
  duplicarCenario,
  excluirCenario,
  ROTULOS_SITUACAO,
  type LinhaComparacaoCenario,
} from "../../dominio/cenarios";
import { MUDANCAS } from "../../dominio/perturbacao";
import { contar } from "../../dominio/utilidades";

const ROTULO_MODO: Record<Cenario["opcoesOtimizador"]["modo"], string> = {
  do_zero: "Gerar do zero",
  completar_destravadas: "Completar aulas destravadas",
  perturbacao_minima: "Perturbação mínima",
};

const ROTULO_RESULTADO: Record<string, string> = {
  otimo: "Ótimo",
  viavel: "Viável",
  inviavel: "Inviável",
  tempo_esgotado_sem_solucao: "Tempo esgotado",
  cancelado: "Cancelado",
};

const COR_SITUACAO: Record<Cenario["situacao"], "neutra" | "atencao" | "valida" | "info"> = {
  rascunho: "neutra",
  em_revisao: "atencao",
  publicado: "valida",
  arquivado: "info",
};

function formatarNumero(valor: number | null, sufixo = ""): string {
  if (valor === null) return "—";
  return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(valor)}${sufixo}`;
}

function ConfiguracaoCenarioAtivo({
  projeto,
  cenario,
  aoAtualizar,
  aoErro,
}: {
  projeto: ProjetoGrade;
  cenario: Cenario;
  aoAtualizar: (projeto: ProjetoGrade, mensagem: string) => void;
  aoErro: (mensagem: string) => void;
}) {
  const [nome, setNome] = useState(cenario.nome);
  const [situacao, setSituacao] = useState<Cenario["situacao"]>(cenario.situacao);
  const [modo, setModo] = useState(cenario.opcoesOtimizador.modo);
  const [limiteTempo, setLimiteTempo] = useState(cenario.opcoesOtimizador.limiteTempoSegundos);
  const [folgaPercentual, setFolgaPercentual] = useState(
    Number((cenario.opcoesOtimizador.limiteFolgaRelativa * 100).toFixed(2)),
  );
  const [baseId, setBaseId] = useState(cenario.perturbacao.idCenarioBase ?? "");
  const [pesos, setPesos] = useState({ ...cenario.perturbacao.pesos });

  const basesPublicadas = useMemo(
    () =>
      projeto.cenarios.filter(
        (c) =>
          c.id !== cenario.id &&
          c.resultado !== undefined &&
          (c.situacao === "publicado" || c.id === cenario.perturbacao.idCenarioBase),
      ),
    [projeto.cenarios, cenario.id, cenario.perturbacao.idCenarioBase],
  );

  const salvar = () => {
    const modoEfetivo = modo;
    let perturboConfig = {
      ativa: modoEfetivo === "perturbacao_minima",
      pesos: {
        novoDiaProfessor: Number(pesos.novoDiaProfessor),
        mudancaDiaTurma: Number(pesos.mudancaDiaTurma),
        trocaHorarioMesmoDia: Number(pesos.trocaHorarioMesmoDia),
      },
      ...(modoEfetivo === "perturbacao_minima" && baseId ? { idCenarioBase: baseId } : {}),
    };
    if (modoEfetivo !== "perturbacao_minima") {
      perturboConfig = { ...perturboConfig, ativa: false } as typeof perturboConfig;
      delete (perturboConfig as { idCenarioBase?: string }).idCenarioBase;
    }
    const resultado = atualizarCenario(projeto, cenario.id, {
      nome,
      situacao,
      opcoesOtimizador: {
        limiteTempoSegundos: Math.max(1, Math.min(180, Math.round(Number(limiteTempo) || 120))),
        limiteFolgaRelativa: Math.max(0, Math.min(1, Number(folgaPercentual) / 100 || 0)),
        modo: modoEfetivo,
      },
      perturbacao: perturboConfig,
    });
    if (!resultado.ok) {
      aoErro(resultado.motivos.slice(0, 3).join(" • "));
      return;
    }
    aoAtualizar(resultado.projeto, "Configurações salvas.");
  };

  const mudarModo = (novoModo: string) => {
    const modoNovo = novoModo === "completar_destravadas" || novoModo === "perturbacao_minima" ? novoModo : "do_zero";
    setModo(modoNovo);
    if (modoNovo === "perturbacao_minima" && !baseId) {
      const base = basesPublicadas[0];
      if (base) setBaseId(base.id);
    }
  };

  return (
    <section aria-labelledby="titulo-config-cenario" className="rounded-lg border border-borda bg-painel p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda pb-3">
        <h2 id="titulo-config-cenario" className="text-base font-semibold text-tinta">
          Cenário ativo
        </h2>
        <div className="flex flex-wrap gap-2">
          <Botao
            variante="secundario"
            tamanho="sm"
            onClick={() => {
              useArmazenamentoProjeto.getState().definirCenarioAtivo(cenario.id);
              void useOtimizacao.getState().iniciar();
            }}
          >
            <Play aria-hidden="true" size={14} />
            Otimizar
          </Botao>
          <Link
            href="/projeto/grade"
            prefetch={false}
            className="inline-flex h-9 items-center rounded-full border border-marca bg-marca px-3.5 text-[13px] font-semibold text-white toque:h-10 hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
          >
            Abrir na grade
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <div className="grid content-start gap-3">
          <Campo id="cenario-nome" rotulo="Nome">
            <Entrada
              id="cenario-nome"
              value={nome}
              maxLength={160}
              onChange={(e) => setNome(e.target.value)}
            />
          </Campo>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="cenario-situacao" rotulo="Situação">
              <Seletor
                id="cenario-situacao"
                valor={situacao}
                aoMudarValor={(valor) =>
                  setSituacao(
                    valor === "em_revisao" || valor === "publicado" || valor === "arquivado" || valor === "rascunho"
                      ? valor
                      : "rascunho",
                  )
                }
                opcoes={Object.entries(ROTULOS_SITUACAO).map(([valor, rotulo]) => ({ valor, rotulo }))}
              />
            </Campo>
            <Campo id="cenario-modo" rotulo="Ao otimizar">
              <Seletor
                id="cenario-modo"
                valor={modo}
                aoMudarValor={mudarModo}
                opcoes={Object.entries(ROTULO_MODO).map(([valor, rotulo]) => ({ valor, rotulo }))}
              />
            </Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="cenario-limite-tempo" rotulo="Tempo máximo (1 a 180 s)">
              <EntradaNumerica
                id="cenario-limite-tempo"
                minimo={1}
                maximo={180}
                className="h-9 w-32 tabular-nums"
                valor={limiteTempo}
                aoMudarValor={setLimiteTempo}
              />
            </Campo>
            <Campo id="cenario-folga" rotulo="Folga relativa (%)" dica="Para ao chegar a esta distância do ótimo">
              <EntradaNumerica
                id="cenario-folga"
                decimal
                minimo={0}
                maximo={100}
                className="h-9 w-32 tabular-nums"
                valor={folgaPercentual}
                aoMudarValor={setFolgaPercentual}
              />
            </Campo>
          </div>
        </div>

        {modo === "perturbacao_minima" ? (
          <div className="grid content-start gap-3">
            <Campo id="cenario-base-perturbacao" rotulo="Mudar o mínimo em relação a">
              {basesPublicadas.length > 0 ? (
                <Seletor
                  id="cenario-base-perturbacao"
                  valor={baseId}
                  aoMudarValor={setBaseId}
                  opcoes={basesPublicadas.map((base) => ({
                    valor: base.id,
                    rotulo: `${base.nome}${base.situacao === "publicado" ? "" : " (não publicado)"}`,
                  }))}
                  placeholder="Escolha um cenário"
                />
              ) : (
                <p className="rounded-md border border-dashed border-borda p-2.5 text-xs text-tinta-secundaria">
                  Publique outro cenário com grade para usá-lo como base.
                </p>
              )}
            </Campo>
            <fieldset>
              <legend className="mb-2 text-xs font-semibold tracking-wide text-tinta-secundaria">
                Peso de cada mudança, do maior para o menor
              </legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {MUDANCAS.map(({ peso: chave, rotulo }) => (
                  <Campo key={chave} id={`peso-${chave}`} rotulo={rotulo}>
                    <EntradaNumerica
                      id={`peso-${chave}`}
                      minimo={0}
                      maximo={1_000_000}
                      className="h-9 tabular-nums"
                      valor={pesos[chave]}
                      aoMudarValor={(valor) => setPesos((atuais) => ({ ...atuais, [chave]: valor }))}
                    />
                  </Campo>
                ))}
              </div>
            </fieldset>
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex justify-end">
        <Botao variante="primario" onClick={salvar}>
          Salvar configurações
        </Botao>
      </div>
    </section>
  );
}

interface Metrica {
  chave: keyof LinhaComparacaoCenario;
  rotulo: string;
  melhor: "menor" | "maior";
  sufixo?: string;
}

/** Situação, resultado e travas ficam no cartão de cada cenário; aqui entra só o que se compara. */
const METRICAS: Metrica[] = [
  { chave: "violacoesObrigatorias", rotulo: "Violações obrigatórias", melhor: "menor" },
  { chave: "violacoesPreferenciais", rotulo: "Violações preferenciais", melhor: "menor" },
  { chave: "aulasNaoAlocadas", rotulo: "Aulas sem horário", melhor: "menor" },
  { chave: "totalJanelas", rotulo: "Janelas de professores", melhor: "menor" },
  { chave: "diasTrabalhoDocente", rotulo: "Dias de trabalho dos professores", melhor: "menor" },
  { chave: "percentualPreservado", rotulo: "Grade preservada", melhor: "maior", sufixo: "%" },
  { chave: "custoTotal", rotulo: "Custo total", melhor: "menor" },
];

function numeroDaMetrica(linha: LinhaComparacaoCenario, metrica: Metrica): number | null {
  const valor = linha[metrica.chave];
  return typeof valor === "number" && Number.isFinite(valor) ? valor : null;
}

function ComparacaoCenarios({ projeto }: { projeto: ProjetoGrade }) {
  const linhas = useMemo(() => compararCenarios(projeto), [projeto]);
  const metricas = METRICAS.map((metrica) => ({
    ...metrica,
    valores: linhas.map((linha) => numeroDaMetrica(linha, metrica)),
  })).filter(({ valores }) => valores.some((valor) => valor !== null));

  return (
    <section aria-labelledby="titulo-comparacao-cenarios" className="flex flex-col gap-3">
      <h2 id="titulo-comparacao-cenarios" className="text-base font-semibold text-tinta">
        Comparação
      </h2>
      <div
        className="rolagem-fina max-w-full overflow-x-auto rounded-lg border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco"
        tabIndex={0}
        role="region"
        aria-labelledby="titulo-comparacao-cenarios"
      >
        <table aria-labelledby="titulo-comparacao-cenarios" className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-papel text-left text-xs text-tinta-secundaria">
              <th
                scope="col"
                className="sticky left-0 z-10 border-b border-r border-borda bg-papel px-3 py-2 font-normal"
              >
                <span className="sr-only">Medida</span>
                {/* Legenda do sinal: quem usa leitor de tela ouve “melhor valor” na própria célula. */}
                <span aria-hidden="true" className="inline-flex items-center gap-1 text-marca-texto">
                  <Check aria-hidden="true" size={14} strokeWidth={3} />
                  melhor valor
                </span>
              </th>
              {linhas.map((linha) => (
                <th key={linha.id} scope="col" className="min-w-36 border-b border-borda px-3 py-2 font-semibold">
                  {linha.nome}
                  {linha.erro ? <span className="mt-1 block font-normal text-erro-texto">{linha.erro}</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metricas.map(({ chave, rotulo, melhor, sufixo, valores }) => {
              const numeros = valores.filter((valor) => valor !== null);
              const alvo = melhor === "menor" ? Math.min(...numeros) : Math.max(...numeros);
              const distingue = numeros.some((valor) => valor !== alvo);
              return (
                <tr key={chave} className="border-b border-borda last:border-b-0">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-borda bg-painel px-3 py-2 text-left text-xs font-semibold text-tinta-secundaria"
                  >
                    {rotulo}
                  </th>
                  {valores.map((valor, indice) => {
                    const ehMelhor = distingue && valor === alvo;
                    return (
                      <td
                        key={linhas[indice]!.id}
                        className={cn(
                          "border-l border-borda/60 px-3 py-2 tabular-nums",
                          ehMelhor ? "font-semibold text-marca-texto" : "text-tinta",
                        )}
                      >
                        <span className="inline-flex items-center gap-1">
                          {formatarNumero(valor, sufixo)}
                          {ehMelhor ? (
                            <>
                              <Check aria-hidden="true" size={14} strokeWidth={3} />
                              <span className="sr-only">, melhor valor</span>
                            </>
                          ) : null}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TelaCenarios() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idCenarioAtivo = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const definirCenarioAtivo = useArmazenamentoProjeto((s) => s.definirCenarioAtivo);
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();
  const [dialogoNovo, setDialogoNovo] = useState(false);
  const [nomeNovo, setNomeNovo] = useState("");
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const [duplicarOrigem, setDuplicarOrigem] = useState<Cenario | null>(null);
  const [manterAlocacoes, setManterAlocacoes] = useState(true);
  const [manterTravas, setManterTravas] = useState(true);

  const cenarioAtivo = useMemo(
    () => projeto?.cenarios.find((c) => c.id === idCenarioAtivo) ?? projeto?.cenarios[0] ?? null,
    [projeto, idCenarioAtivo],
  );

  if (!projeto || !cenarioAtivo) return null;

  const criar = () => {
    const resultado = criarCenario(projeto, nomeNovo);
    if (!resultado.ok) return setErroNovo(resultado.motivo);
    const motivo = tentarGravar(resultado.projeto, `Cenário “${nomeNovo.trim()}” criado.`);
    setErroNovo(motivo);
    if (motivo) return;
    definirCenarioAtivo(resultado.id);
    setNomeNovo("");
    setDialogoNovo(false);
  };

  const duplicar = (origem: Cenario, opcoes: { manterAlocacoes: boolean; manterTravas: boolean }) => {
    const resultado = duplicarCenario(projeto, origem.id, opcoes);
    if (!resultado.ok) avisar("erro", resultado.motivo);
    else if (gravar(resultado.projeto, `Cenário “${origem.nome}” duplicado.`)) {
      definirCenarioAtivo(resultado.id);
    }
    setDuplicarOrigem(null);
  };

  /** Sem grade nem travas não há o que escolher: a cópia sai direto. */
  const pedirDuplicacao = (origem: Cenario) => {
    if (!origem.resultado && origem.travas.length === 0) {
      return duplicar(origem, { manterAlocacoes: false, manterTravas: false });
    }
    setManterAlocacoes(true);
    setManterTravas(true);
    setDuplicarOrigem(origem);
  };

  const excluir = (cenario: Cenario) => {
    const resultado = excluirCenario(projeto, cenario.id);
    if (!resultado.ok) return avisar("erro", resultado.motivo);
    if (!gravar(resultado.projeto, `Cenário “${cenario.nome}” excluído.`)) return;
    if (idCenarioAtivo === cenario.id) {
      definirCenarioAtivo(resultado.projeto.cenarios[0]?.id ?? null);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-3 py-2 sm:px-4">
      <CabecalhoPagina
        titulo="Cenários"
        acoes={
          <Botao
            variante="primario"
            onClick={() => {
              setErroNovo(null);
              setDialogoNovo(true);
            }}
          >
            <Plus aria-hidden="true" size={16} />
            Novo cenário
          </Botao>
        }
      />

      {aviso}

      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {projeto.cenarios.map((cenario) => {
          const ativo = cenario.id === cenarioAtivo.id;
          const { modo } = cenario.opcoesOtimizador;
          return (
            <li
              key={cenario.id}
              className={cn(
                "flex flex-col gap-2.5 rounded-lg border p-3",
                ativo ? "border-marca bg-marca-tinta" : "border-borda bg-painel",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="min-w-0 truncate text-sm font-semibold text-tinta">{cenario.nome}</h2>
                {ativo ? (
                  <Etiqueta variante="marca" className="shrink-0">
                    Ativo
                  </Etiqueta>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Etiqueta variante={COR_SITUACAO[cenario.situacao]}>{ROTULOS_SITUACAO[cenario.situacao]}</Etiqueta>
                {cenario.resultado ? (
                  <Etiqueta variante={cenario.resultado.status === "inviavel" ? "erro" : "valida"}>
                    {ROTULO_RESULTADO[cenario.resultado.status]}
                  </Etiqueta>
                ) : (
                  <Etiqueta>Sem grade</Etiqueta>
                )}
                {cenario.travas.length > 0 ? (
                  <Etiqueta className="tabular-nums">{contar(cenario.travas.length, "trava", "travas")}</Etiqueta>
                ) : null}
                {modo !== "do_zero" ? <Etiqueta>{ROTULO_MODO[modo]}</Etiqueta> : null}
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                {!ativo ? (
                  <Botao
                    variante="primario"
                    tamanho="sm"
                    onClick={() => {
                      definirCenarioAtivo(cenario.id);
                      avisar("sucesso", `“${cenario.nome}” agora está ativo.`);
                    }}
                  >
                    Usar cenário
                  </Botao>
                ) : null}
                <Botao variante="secundario" tamanho="sm" onClick={() => pedirDuplicacao(cenario)}>
                  <Copy aria-hidden="true" size={14} />
                  Duplicar
                </Botao>
                {projeto.cenarios.length > 1 ? (
                  <Botao variante="discreto" tamanho="sm" onClick={() => excluir(cenario)}>
                    <Trash2 aria-hidden="true" size={14} />
                    Excluir
                  </Botao>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <ConfiguracaoCenarioAtivo
        key={`${projeto.projeto.id}:${cenarioAtivo.id}:${cenarioAtivo.opcoesOtimizador.modo}:${cenarioAtivo.situacao}:${cenarioAtivo.perturbacao.idCenarioBase ?? ""}`}
        projeto={projeto}
        cenario={cenarioAtivo}
        aoAtualizar={gravar}
        aoErro={(texto) => avisar("erro", texto)}
      />

      {projeto.cenarios.filter((cenario) => cenario.resultado).length > 1 ? <ComparacaoCenarios projeto={projeto} /> : null}

      <Dialogo
        aberto={dialogoNovo}
        aoMudarAberto={setDialogoNovo}
        titulo="Novo cenário"
        largura="sm"
        erro={erroNovo}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDialogoNovo(false)}>
              Cancelar
            </Botao>
            <Botao variante="primario" onClick={criar}>
              Criar
            </Botao>
          </>
        }
      >
        <Campo id="novo-cenario-nome" rotulo="Nome">
          <Entrada
            id="novo-cenario-nome"
            value={nomeNovo}
            maxLength={160}
            onChange={(e) => setNomeNovo(e.target.value)}
            placeholder="Ex.: Revisão de abril"
          />
        </Campo>
      </Dialogo>

      {duplicarOrigem ? (
        <Dialogo
          aberto
          aoMudarAberto={(aberto) => (aberto ? undefined : setDuplicarOrigem(null))}
          titulo={`Duplicar “${duplicarOrigem.nome}”`}
          largura="sm"
          rodape={
            <>
              <Botao variante="secundario" onClick={() => setDuplicarOrigem(null)}>
                Cancelar
              </Botao>
              <Botao variante="primario" onClick={() => duplicar(duplicarOrigem, { manterAlocacoes, manterTravas })}>
                Duplicar
              </Botao>
            </>
          }
        >
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Levar para a cópia</legend>
            {duplicarOrigem.resultado ? (
              <OpcaoDuplicacao rotulo="Grade" marcada={manterAlocacoes} aoMudar={setManterAlocacoes} />
            ) : null}
            {duplicarOrigem.travas.length > 0 ? (
              <OpcaoDuplicacao rotulo="Travas" marcada={manterTravas} aoMudar={setManterTravas} />
            ) : null}
          </fieldset>
        </Dialogo>
      ) : null}
    </div>
  );
}

function OpcaoDuplicacao({
  rotulo,
  marcada,
  aoMudar,
}: {
  rotulo: string;
  marcada: boolean;
  aoMudar: (marcada: boolean) => void;
}) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm text-tinta toque:min-h-11">
      <input
        type="checkbox"
        checked={marcada}
        onChange={(e) => aoMudar(e.target.checked)}
        className="size-4 accent-[#008241]"
      />
      {rotulo}
    </label>
  );
}
