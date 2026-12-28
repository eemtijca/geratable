"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Copy, GitCompareArrows, Play, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { Etiqueta } from "../ui/etiqueta";
import { Seletor } from "../ui/seletor";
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
  type LinhaComparacaoCenario,
} from "../../dominio/cenarios";

const ROTULO_SITUACAO: Record<Cenario["situacao"], string> = {
  rascunho: "Rascunho",
  em_revisao: "Em revisão",
  publicado: "Publicado",
  arquivado: "Arquivado",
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
    aoAtualizar(resultado.projeto, `Configurações de “${nome}” salvas.`);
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
    <section aria-labelledby="titulo-config-cenario" className="rounded-md border border-borda bg-painel p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-borda pb-3">
        <div>
          <h2 id="titulo-config-cenario" className="text-base font-semibold text-tinta">
            Configuração do cenário ativo
          </h2>
          <p className="mt-0.5 text-xs text-tinta-secundaria">
            Cenário “{cenario.nome}”. Alterações entram como um único passo no histórico.
          </p>
        </div>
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
            Otimizar cenário
          </Botao>
          <Link
            href="/projeto/grade"
            prefetch={false}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-marca bg-marca px-2.5 text-xs font-medium text-white hover:bg-marca-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
          >
            Abrir na grade
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="grid gap-3">
          <Campo id="cenario-nome" rotulo="Nome do cenário" obrigatorio>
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
                opcoes={[
                  { valor: "rascunho", rotulo: "Rascunho" },
                  { valor: "em_revisao", rotulo: "Em revisão" },
                  { valor: "publicado", rotulo: "Publicado" },
                  { valor: "arquivado", rotulo: "Arquivado" },
                ]}
              />
            </Campo>
            <Campo id="cenario-modo" rotulo="Modo do otimizador">
              <Seletor
                id="cenario-modo"
                valor={modo}
                aoMudarValor={mudarModo}
                opcoes={[
                  { valor: "do_zero", rotulo: "Gerar do zero" },
                  { valor: "completar_destravadas", rotulo: "Completar aulas destravadas" },
                  { valor: "perturbacao_minima", rotulo: "Perturbação mínima" },
                ]}
              />
            </Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="cenario-limite-tempo" rotulo="Limite de tempo (1–180 s)" dica="O servidor também aplica seu teto máximo de 180 s.">
              <Entrada
                id="cenario-limite-tempo"
                type="number"
                min={1}
                max={180}
                className="h-9 w-32 tabular-nums"
                value={limiteTempo}
                onChange={(e) => setLimiteTempo(Number(e.target.value))}
              />
            </Campo>
            <Campo id="cenario-folga" rotulo="Folga relativa (%)" dica="Parada automática quando a folga fica dentro deste percentual; padrão 1%.">
              <Entrada
                id="cenario-folga"
                type="number"
                min={0}
                max={100}
                step={0.1}
                className="h-9 w-32 tabular-nums"
                value={folgaPercentual}
                onChange={(e) => setFolgaPercentual(Number(e.target.value))}
              />
            </Campo>
          </div>
        </div>

        <div className="rounded-md border border-borda bg-papel p-3">
          <h3 className="text-sm font-semibold text-tinta">Perturbação mínima</h3>
          <p className="mt-0.5 text-xs text-tinta-secundaria">
            Preserva a grade publicada como base e minimiza a distância das alterações, em camadas de custo.
          </p>
          {modo === "perturbacao_minima" ? (
            <div className="mt-3 grid gap-3">
              <Campo id="cenario-base-perturbacao" rotulo="Cenário base publicado" obrigatorio>
                {basesPublicadas.length > 0 ? (
                  <Seletor
                    id="cenario-base-perturbacao"
                    valor={baseId}
                    aoMudarValor={setBaseId}
                    opcoes={basesPublicadas.map((base) => ({
                      valor: base.id,
                      rotulo: `${base.nome}${base.situacao === "publicado" ? "" : " (não publicado)"}`,
                    }))}
                    placeholder="Escolha um cenário base"
                  />
                ) : (
                  <p className="rounded-md border border-dashed border-borda bg-painel p-2.5 text-xs text-tinta-secundaria">
                    Nenhum cenário publicado com grade disponível. Publique um cenário com resultado para usá-lo como base.
                  </p>
                )}
              </Campo>
              <div className="grid gap-3 sm:grid-cols-3">
                <Campo
                  id="peso-novo-dia"
                  rotulo="Novo dia do docente"
                  dica="Maior custo: evita criar um dia inteiro de trabalho."
                >
                  <Entrada
                    id="peso-novo-dia"
                    type="number"
                    min={0}
                    max={1_000_000}
                    className="h-9 tabular-nums"
                    value={pesos.novoDiaProfessor}
                    onChange={(e) => setPesos((p) => ({ ...p, novoDiaProfessor: Number(e.target.value) }))}
                  />
                </Campo>
                <Campo
                  id="peso-mudanca-dia"
                  rotulo="Mudança de dia da turma"
                  dica="Custo intermediário: preserva o horário e muda o dia."
                >
                  <Entrada
                    id="peso-mudanca-dia"
                    type="number"
                    min={0}
                    max={1_000_000}
                    className="h-9 tabular-nums"
                    value={pesos.mudancaDiaTurma}
                    onChange={(e) => setPesos((p) => ({ ...p, mudancaDiaTurma: Number(e.target.value) }))}
                  />
                </Campo>
                <Campo
                  id="peso-troca-horario"
                  rotulo="Troca no mesmo dia"
                  dica="Menor custo: mantém o dia e troca apenas o horário."
                >
                  <Entrada
                    id="peso-troca-horario"
                    type="number"
                    min={0}
                    max={1_000_000}
                    className="h-9 tabular-nums"
                    value={pesos.trocaHorarioMesmoDia}
                    onChange={(e) => setPesos((p) => ({ ...p, trocaHorarioMesmoDia: Number(e.target.value) }))}
                  />
                </Campo>
              </div>
              <p className="text-[11px] text-tinta-auxiliar">
                A hierarquia precisa ser estrita: novo dia do docente &gt; mudança de dia da turma &gt; troca de horário no mesmo dia.
              </p>
            </div>
          ) : (
            <p className="mt-3 rounded-md border border-dashed border-borda bg-painel p-2.5 text-xs text-tinta-secundaria">
              Selecione o modo “Perturbação mínima” para escolher um cenário base e ajustar os pesos hierárquicos.
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex justify-end">
        <Botao variante="primario" onClick={salvar}>
          Salvar configurações
        </Botao>
      </div>
    </section>
  );
}

interface MetricasMelhor {
  chave: keyof LinhaComparacaoCenario;
  rotulo: string;
  direcao: "menor" | "maior" | null;
  formato: (linha: LinhaComparacaoCenario) => string;
}

const METRICAS_COMPARACAO: MetricasMelhor[] = [
  {
    chave: "situacao",
    rotulo: "Situação",
    direcao: null,
    formato: (l) => ROTULO_SITUACAO[l.situacao],
  },
  {
    chave: "statusResultado",
    rotulo: "Resultado da otimização",
    direcao: null,
    formato: (l) => (l.statusResultado ? ROTULO_RESULTADO[l.statusResultado] ?? l.statusResultado : "Sem resultado"),
  },
  {
    chave: "violacoesObrigatorias",
    rotulo: "Violações obrigatórias",
    direcao: "menor",
    formato: (l) => formatarNumero(l.violacoesObrigatorias),
  },
  {
    chave: "violacoesPreferenciais",
    rotulo: "Violações preferenciais",
    direcao: "menor",
    formato: (l) => formatarNumero(l.violacoesPreferenciais),
  },
  {
    chave: "totalJanelas",
    rotulo: "Total de janelas",
    direcao: "menor",
    formato: (l) => formatarNumero(l.totalJanelas),
  },
  {
    chave: "diasTrabalhoDocente",
    rotulo: "Dias de trabalho docente",
    direcao: "menor",
    formato: (l) => formatarNumero(l.diasTrabalhoDocente),
  },
  {
    chave: "aulasAlocadas",
    rotulo: "Aulas alocadas",
    direcao: "maior",
    formato: (l) => formatarNumero(l.aulasAlocadas),
  },
  {
    chave: "aulasNaoAlocadas",
    rotulo: "Aulas não alocadas",
    direcao: "menor",
    formato: (l) => formatarNumero(l.aulasNaoAlocadas),
  },
  {
    chave: "totalTravas",
    rotulo: "Total de travas",
    direcao: null,
    formato: (l) => formatarNumero(l.totalTravas),
  },
  {
    chave: "custoTotal",
    rotulo: "Pontuação (custo total)",
    direcao: "menor",
    formato: (l) => formatarNumero(l.custoTotal),
  },
  {
    chave: "percentualPreservado",
    rotulo: "Percentual preservado",
    direcao: "maior",
    formato: (l) => formatarNumero(l.percentualPreservado, "%"),
  },
];

function melhorValor(linhas: LinhaComparacaoCenario[], metrica: MetricasMelhor): unknown {
  if (!metrica.direcao) return null;
  const valores = linhas
    .map((l) => l[metrica.chave])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (valores.length < 2) return null;
  return metrica.direcao === "menor" ? Math.min(...valores) : Math.max(...valores);
}

export function TelaCenarios() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idCenarioAtivo = useArmazenamentoProjeto((s) => s.idCenarioAtivo);
  const substituirProjeto = useArmazenamentoProjeto((s) => s.substituirProjeto);
  const definirCenarioAtivo = useArmazenamentoProjeto((s) => s.definirCenarioAtivo);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [dialogoNovo, setDialogoNovo] = useState(false);
  const [nomeNovo, setNomeNovo] = useState("");
  const [duplicarOrigem, setDuplicarOrigem] = useState<Cenario | null>(null);
  const [manterAlocacoes, setManterAlocacoes] = useState(true);
  const [manterTravas, setManterTravas] = useState(true);

  const cenarioAtivo = useMemo(
    () => projeto?.cenarios.find((c) => c.id === idCenarioAtivo) ?? projeto?.cenarios[0] ?? null,
    [projeto, idCenarioAtivo],
  );
  const linhas = useMemo(() => (projeto ? compararCenarios(projeto) : []), [projeto]);

  if (!projeto || !cenarioAtivo) return null;

  const atualizar = (novo: ProjetoGrade, texto: string) => {
    setErro(null);
    substituirProjeto(novo);
    setMensagem(texto);
  };

  const criar = () => {
    const resultado = criarCenario(projeto, nomeNovo);
    if (!resultado.ok) {
      setErro(resultado.motivo);
      return;
    }
    atualizar(resultado.projeto, `Cenário “${nomeNovo.trim()}” criado.`);
    definirCenarioAtivo(resultado.id);
    setNomeNovo("");
    setDialogoNovo(false);
  };

  const duplicar = () => {
    if (!duplicarOrigem) return;
    const resultado = duplicarCenario(projeto, duplicarOrigem.id, { manterAlocacoes, manterTravas });
    if (!resultado.ok) {
      setErro(resultado.motivo);
      setDuplicarOrigem(null);
      return;
    }
    atualizar(resultado.projeto, `Cenário “${duplicarOrigem.nome}” duplicado.`);
    definirCenarioAtivo(resultado.id);
    setDuplicarOrigem(null);
  };

  const excluir = (cenario: Cenario) => {
    const resultado = excluirCenario(projeto, cenario.id);
    if (!resultado.ok) {
      setErro(resultado.motivo);
      return;
    }
    atualizar(resultado.projeto, `Cenário “${cenario.nome}” excluído.`);
    if (idCenarioAtivo === cenario.id) {
      definirCenarioAtivo(resultado.projeto.cenarios[0]?.id ?? null);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-3 py-4 sm:px-4">
      <CabecalhoPagina
        titulo="Cenários A/B e perturbação mínima"
        descricao="Compare grades, alterne o cenário ativo, publique versões e configure a reotimização que preserva a grade vigente."
        acoes={
          <Botao variante="primario" onClick={() => setDialogoNovo(true)}>
            <Plus aria-hidden="true" size={16} />
            Novo cenário
          </Botao>
        }
      />

      {erro ? (
        <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto">
          {erro}
        </p>
      ) : null}
      {mensagem ? (
        <p role="status" className="rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-xs text-valido-texto">
          {mensagem}
        </p>
      ) : null}

      <section aria-labelledby="titulo-lista-cenarios" className="flex flex-col gap-3">
        <h2 id="titulo-lista-cenarios" className="text-base font-semibold text-tinta">
          Cenários do projeto
        </h2>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {projeto.cenarios.map((cenario) => {
            const ativo = cenario.id === cenarioAtivo.id;
            return (
              <li
                key={cenario.id}
                className={
                  ativo
                    ? "flex flex-col gap-3 rounded-md border border-marca bg-marca-tinta p-3"
                    : "flex flex-col gap-3 rounded-md border border-borda bg-painel p-3"
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-tinta">{cenario.nome}</h3>
                    <p className="mt-0.5 font-mono text-[11px] text-tinta-auxiliar">{cenario.id}</p>
                  </div>
                  {ativo ? <Etiqueta variante="marca">Ativo</Etiqueta> : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Etiqueta variante={COR_SITUACAO[cenario.situacao]}>{ROTULO_SITUACAO[cenario.situacao]}</Etiqueta>
                  <Etiqueta variante={cenario.resultado?.status === "inviavel" ? "erro" : cenario.resultado ? "valida" : "neutra"}>
                    {cenario.resultado ? ROTULO_RESULTADO[cenario.resultado.status] ?? cenario.resultado.status : "Sem resultado"}
                  </Etiqueta>
                  <Etiqueta variante="neutra" className="tabular-nums">
                    {cenario.travas.length} trava(s)
                  </Etiqueta>
                  <Etiqueta variante="neutra">
                    {cenario.opcoesOtimizador.modo === "perturbacao_minima"
                      ? "Perturbação mínima"
                      : cenario.opcoesOtimizador.modo === "completar_destravadas"
                        ? "Completar destravadas"
                        : "Do zero"}
                  </Etiqueta>
                </div>
                <p className="text-xs text-tinta-secundaria">
                  Limite {cenario.opcoesOtimizador.limiteTempoSegundos} s · folga{" "}
                  {(cenario.opcoesOtimizador.limiteFolgaRelativa * 100).toFixed(1)}%
                </p>
                <div className="mt-auto flex flex-wrap gap-2">
                  {!ativo ? (
                    <Botao
                      variante="primario"
                      tamanho="sm"
                      onClick={() => {
                        definirCenarioAtivo(cenario.id);
                        setMensagem(`Cenário “${cenario.nome}” agora está ativo.`);
                      }}
                    >
                      Usar cenário
                    </Botao>
                  ) : null}
                  <Botao
                    variante="secundario"
                    tamanho="sm"
                    onClick={() => {
                      setDuplicarOrigem(cenario);
                      setManterAlocacoes(Boolean(cenario.resultado));
                      setManterTravas(true);
                    }}
                  >
                    <Copy aria-hidden="true" size={14} />
                    Duplicar
                  </Botao>
                  <Botao
                    variante="discreto"
                    tamanho="sm"
                    onClick={() => excluir(cenario)}
                    disabled={projeto.cenarios.length <= 1}
                  >
                    <Trash2 aria-hidden="true" size={14} />
                    Excluir
                  </Botao>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <ConfiguracaoCenarioAtivo
        key={`${projeto.projeto.id}:${cenarioAtivo.id}:${cenarioAtivo.opcoesOtimizador.modo}:${cenarioAtivo.situacao}:${cenarioAtivo.perturbacao.idCenarioBase ?? ""}`}
        projeto={projeto}
        cenario={cenarioAtivo}
        aoAtualizar={atualizar}
        aoErro={(texto) => {
          setMensagem(null);
          setErro(texto);
        }}
      />

      <section aria-labelledby="titulo-comparacao-cenarios" className="flex flex-col gap-3">
        <div>
          <h2 id="titulo-comparacao-cenarios" className="flex items-center gap-2 text-base font-semibold text-tinta">
            <GitCompareArrows aria-hidden="true" size={18} />
            Comparação lado a lado (A/B)
          </h2>
          <p className="mt-1 text-xs text-tinta-secundaria">
            Valores objetivos calculados pelo auditor independente local. A melhor marca de cada métrica é destacada com o selo “Melhor”.
          </p>
        </div>
        <div
          className="rolagem-fina max-w-full overflow-x-auto rounded-md border border-borda bg-painel focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco"
          tabIndex={0}
          role="region"
          aria-label="Tabela comparativa de cenários A/B"
        >
          <table className="w-full min-w-[42rem] border-collapse text-sm">
            <caption className="sr-only">Comparação objetiva entre cenários</caption>
            <thead>
              <tr className="bg-papel text-left text-xs uppercase tracking-wide text-tinta-secundaria">
                <th scope="col" className="sticky left-0 z-10 border-b border-r border-borda bg-papel px-3 py-2 font-semibold">
                  Métrica
                </th>
                {linhas.map((linha) => (
                  <th key={linha.id} scope="col" className="border-b border-borda px-3 py-2 font-semibold">
                    <span className="block normal-case">{linha.nome}</span>
                    {linha.id === cenarioAtivo.id ? (
                      <span className="text-[11px] font-medium normal-case text-marca-texto">cenário ativo</span>
                    ) : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {METRICAS_COMPARACAO.map((metrica) => {
                const melhor = melhorValor(linhas, metrica);
                return (
                  <tr key={metrica.chave} className="border-b border-borda last:border-b-0">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-r border-borda bg-painel px-3 py-2 text-left align-top text-xs font-semibold text-tinta-secundaria"
                    >
                      {metrica.rotulo}
                    </th>
                    {linhas.map((linha) => {
                      const valor = linha[metrica.chave];
                      const ehMelhor =
                        melhor !== null && typeof valor === "number" && valor === melhor;
                      return (
                        <td key={linha.id} className="border-l border-borda/60 px-3 py-2 align-top tabular-nums text-tinta">
                          <span className={ehMelhor ? "font-semibold text-marca-texto" : undefined}>
                            {metrica.formato(linha)}
                          </span>
                          {ehMelhor ? (
                            <Etiqueta variante="marca" className="ml-1.5 align-middle">
                              Melhor
                            </Etiqueta>
                          ) : null}
                          {linha.erro && metrica.chave === "statusResultado" ? (
                            <span className="mt-1 block text-[11px] text-erro-texto">{linha.erro}</span>
                          ) : null}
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

      <Dialogo
        aberto={dialogoNovo}
        aoMudarAberto={setDialogoNovo}
        titulo="Novo cenário"
        descricao="O cenário nasce como rascunho, sem resultado, com opções padrão do otimizador."
        largura="sm"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDialogoNovo(false)}>
              Cancelar
            </Botao>
            <Botao variante="primario" onClick={criar}>
              Criar cenário
            </Botao>
          </>
        }
      >
        <Campo id="novo-cenario-nome" rotulo="Nome do cenário" obrigatorio>
          <Entrada
            id="novo-cenario-nome"
            value={nomeNovo}
            maxLength={160}
            onChange={(e) => setNomeNovo(e.target.value)}
            placeholder="Ex.: Semestre 2027 — revisão de abril"
          />
        </Campo>
      </Dialogo>

      <Dialogo
        aberto={duplicarOrigem !== null}
        aoMudarAberto={(aberto) => {
          if (!aberto) setDuplicarOrigem(null);
        }}
        titulo={`Duplicar “${duplicarOrigem?.nome ?? ""}”`}
        descricao="Escolha o que a cópia leva. A duplicação é um único passo desfazível."
        largura="sm"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDuplicarOrigem(null)}>
              Cancelar
            </Botao>
            <Botao variante="primario" onClick={duplicar}>
              Duplicar cenário
            </Botao>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-tinta">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={manterAlocacoes}
              onChange={(e) => setManterAlocacoes(e.target.checked)}
              className="mt-1 size-4 accent-[#008241]"
            />
            <span>
              <span className="block font-medium">Manter alocações e resultado</span>
              <span className="block text-xs text-tinta-secundaria">
                Sem marcar, a cópia começa sem grade otimizada.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={manterTravas}
              onChange={(e) => setManterTravas(e.target.checked)}
              className="mt-1 size-4 accent-[#008241]"
            />
            <span>
              <span className="block font-medium">Manter travas</span>
              <span className="block text-xs text-tinta-secundaria">
                Sem marcar, todas as travas da cópia são limpas.
              </span>
            </span>
          </label>
        </div>
      </Dialogo>
    </div>
  );
}
