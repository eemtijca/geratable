"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { ResumoDaProposta } from "../otimizador/resultado";
import { useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao, classeBotao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Etiqueta, type EtiquetaProps } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Recolhido } from "../ui/recolhido";
import { Rolagem } from "../ui/rolagem";
import { Seletor } from "../ui/seletor";
import { cn } from "../ui/utilitarios";
import type { Cenario } from "../../contratos/cenarios";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoOtimizacao } from "../../contratos/resultado";
import {
  compararCenarios,
  definirReferencia,
  guardarEdicao,
  novoCenario,
  ROTULOS_SITUACAO,
  type ComparacaoCenario,
} from "../../dominio/cenarios";
import { MUDANCAS } from "../../dominio/perturbacao";
import { contar, enumerar } from "../../dominio/utilidades";
import { useArmazenamentoProjeto, useCenarioAtivo, useVersaoEmUso } from "../../estado/armazenamento";
import { avisar } from "../../estado/aviso";

const RESULTADOS: Record<ResultadoOtimizacao["status"], string> = {
  otimo: "Horários encontrados",
  viavel: "Viável",
  inviavel: "Inviável",
  tempo_esgotado_sem_solucao: "Tempo esgotado",
  cancelado: "Cancelado",
};

const COR_SITUACAO: Record<Cenario["situacao"], EtiquetaProps["variante"]> = {
  rascunho: "neutra",
  em_revisao: "atencao",
  publicado: "valida",
  arquivado: "info",
};

export function TelaCenarios() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const ativo = useCenarioAtivo();
  const { emUso, adotado, historico } = useVersaoEmUso();
  const focarResumo = useRef(false);
  const definirCenarioAtivo = useArmazenamentoProjeto((s) => s.definirCenarioAtivo);
  /** O cenário em edição. Um novo só entra no projeto ao ser salvo. */
  const [aberto, setAberto] = useState<Cenario | null>(null);

  if (!projeto || !ativo || !emUso) return null;
  const { cenarios } = projeto;
  const preservado = historico.some((h) => h.cenario.id === emUso.id);
  const origem = preservado ? undefined : emUso;
  const consultar = ativo.id !== adotado?.id && !!ativo.resultado?.alocacoes.length &&
    !historico.some((h) => h.cenario.id === ativo.id);

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-3 py-2 sm:px-4">
      <CabecalhoPagina
        titulo="Cenários"
        acoes={
          <Botao
            variante="primario"
            onClick={() => setAberto(novoCenario(cenarios, `Cenário ${cenarios.length + 1}`, origem))}
          >
            <Plus aria-hidden="true" size={16} />
            Novo cenário
          </Botao>
        }
      />

      {consultar && (
        <section key={ativo.id} className="grid gap-3 rounded-lg border border-borda bg-painel p-4">
          <h2
            tabIndex={-1}
            ref={(titulo) => {
              if (titulo && focarResumo.current) {
                titulo.focus();
                focarResumo.current = false;
              }
            }}
            className="break-words text-base font-semibold"
          >
            Conferir {ativo.nome}
          </h2>
          {adotado && <p className="break-words text-sm">A escola continua usando {adotado.nome} até você confirmar a troca.</p>}
          <ResumoDaProposta
            projeto={projeto}
            cenario={ativo}
            aoAdotar={() => avisar({ tipo: "sucesso", texto: `“${ativo.nome}” agora está em uso.` })}
          />
        </section>
      )}

      {!!historico.length && (
        <p className="text-sm text-tinta-secundaria">
          A grade e a comparação usam os cadastros atuais. Para consultar os horários anteriores aos ajustes,
          escolha a versão na{" "}
          <Link
            href="/projeto/exportar"
            prefetch={false}
            className="font-semibold text-marca-texto underline underline-offset-2"
          >
            Central de Exportação
          </Link>
          .
        </p>
      )}

      <Lista rotulo="Cenários do projeto">
        {cenarios.map((cenario) => {
          const { id, nome, situacao, resultado, travas } = cenario;
          const temHistorico = historico.some((h) => h.cenario.id === id);
          return (
            <LinhaQueAbre
              key={id}
              acao="Editar cenário"
              atual={id === ativo.id}
              aoAbrir={() => setAberto(cenario)}
              extra={
                <>
                  {id !== ativo.id && id !== emUso.id && !!resultado?.alocacoes.length && !temHistorico && (
                    <Botao
                      tamanho="sm"
                      aria-label={`Conferir ${nome}`}
                      onClick={() => {
                        focarResumo.current = true;
                        definirCenarioAtivo(id);
                      }}
                    >
                      Conferir
                    </Botao>
                  )}
                  <Link
                    href="/projeto/grade"
                    prefetch={false}
                    aria-label={`Abrir na grade: ${nome}`}
                    onClick={() => definirCenarioAtivo(id)}
                    className={classeBotao("secundario", "sm")}
                  >
                    Abrir na grade
                  </Link>
                </>
              }
            >
              <span className="min-w-40 flex-1 break-words font-semibold">{nome}</span>
              <span className="flex flex-wrap gap-1.5">
                {id === adotado?.id && <Etiqueta variante="marca" className="bg-painel">Em uso</Etiqueta>}
                {id === ativo.id && id !== adotado?.id && <Etiqueta variante="info">Em consulta</Etiqueta>}
                {temHistorico && <Etiqueta>Horários anteriores aos ajustes</Etiqueta>}
                <Etiqueta variante={COR_SITUACAO[situacao]}>{ROTULOS_SITUACAO[situacao]}</Etiqueta>
                {resultado ? (
                  <Etiqueta variante={resultado.status === "inviavel" ? "erro" : "valida"}>
                    {RESULTADOS[resultado.status]}
                  </Etiqueta>
                ) : (
                  <Etiqueta>{temHistorico ? "Sem grade nos cadastros atuais" : "Sem grade"}</Etiqueta>
                )}
                {travas.length > 0 ? <Etiqueta>{contar(travas.length, "trava", "travas")}</Etiqueta> : null}
              </span>
            </LinhaQueAbre>
          );
        })}
      </Lista>

      <Comparacao projeto={projeto} />

      {aberto ? (
        <DialogoCenario
          projeto={projeto}
          aoFechar={() => setAberto(null)}
          inicial={aberto}
          idEmUso={adotado?.id}
          origem={origem}
        />
      ) : null}
    </div>
  );
}

/** Cria e edita. Um cenário novo parte do que está em uso, que é com quem ele será comparado. */
function DialogoCenario({
  projeto,
  aoFechar,
  inicial,
  idEmUso,
  origem,
}: EditorProps & { inicial: Cenario; idEmUso?: string; origem?: Cenario }) {
  const [cenario, setCenario] = useState(inicial);
  const [idCopiado, setIdCopiado] = useState(origem?.id ?? "");
  const { erro, setErro, concluir } = useEdicaoNoDialogo(aoFechar);
  const outros = projeto.cenarios.filter(({ id }) => id !== inicial.id);
  const novo = outros.length === projeto.cenarios.length;
  const { opcoesOtimizador, perturbacao } = cenario;
  const { pesos } = perturbacao;
  const folga = Number((opcoesOtimizador.limiteFolgaRelativa * 100).toFixed(2));
  const referencias = outros.filter(
    ({ id, resultado }) => resultado?.alocacoes.length || id === perturbacao.idCenarioBase,
  );
  const mudar = (mudancas: Partial<Cenario>) => setCenario({ ...cenario, ...mudancas });
  const mudarOpcoes = (mudancas: Partial<Cenario["opcoesOtimizador"]>) =>
    mudar({ opcoesOtimizador: { ...opcoesOtimizador, ...mudancas } });

  const salvar = () => {
    const nome = cenario.nome.trim();
    if (!nome) return setErro("Informe o nome do cenário.");
    if (pesos.novoDiaProfessor <= pesos.mudancaDiaTurma || pesos.mudancaDiaTurma <= pesos.trocaHorarioMesmoDia) {
      return setErro("Os pesos das mudanças precisam ir do maior para o menor.");
    }
    const gravou = concluir(
      guardarEdicao(projeto, { ...cenario, nome }, novo ? idCopiado : inicial.id),
      novo ? `“${nome}” criado.` : undefined,
    );
    if (gravou && novo) useArmazenamentoProjeto.getState().definirCenarioAtivo(cenario.id);
  };

  const excluir = () => {
    if (inicial.id === idEmUso) {
      return setErro("Adote outra versão antes de excluir os horários em uso.");
    }
    const dependentes = outros.filter((outro) => outro.perturbacao.idCenarioBase === inicial.id);
    if (dependentes.length > 0) {
      const nomes = enumerar(dependentes.map(({ nome }) => `“${nome}”`));
      return setErro(`A grade deste cenário é a referência de ${nomes}. Mude antes o “Ao otimizar” de lá.`);
    }
    concluir((rascunho) => {
      rascunho.cenarios = rascunho.cenarios.filter(({ id }) => id !== inicial.id);
    }, `“${inicial.nome}” saiu do projeto.`);
  };

  return (
    <Dialogo
      titulo={novo ? "Novo cenário" : "Editar cenário"}
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={novo || outros.length === 0 ? undefined : excluir}
      erro={erro}
    >
      <div className="grid gap-3">
        <Campo id="cenario-nome" rotulo="Nome">
          <Entrada
            id="cenario-nome"
            value={cenario.nome}
            maxLength={160}
            onChange={(evento) => mudar({ nome: evento.target.value })}
          />
        </Campo>
        {novo && !origem && (
          <p className="text-sm text-tinta-secundaria">
            Os horários em uso são anteriores aos ajustes. O novo cenário começa sem grade, com os cadastros atuais.
          </p>
        )}
        {!novo ? (
          <Campo id="cenario-situacao" rotulo="Situação">
            <Seletor
              id="cenario-situacao"
              valor={cenario.situacao}
              aoMudarValor={(situacao) => mudar({ situacao: situacao as Cenario["situacao"] })}
              opcoes={Object.entries(ROTULOS_SITUACAO).map(([valor, rotulo]) => ({ valor, rotulo }))}
            />
          </Campo>
        ) : outros.some(({ resultado, travas }) => resultado || travas.length > 0) ? (
          <Campo id="cenario-copia" rotulo="Copiar grade e travas de">
            <Seletor
              id="cenario-copia"
              valor={idCopiado}
              aoMudarValor={setIdCopiado}
              opcoes={[
                ...outros.map(({ id, nome }) => ({ valor: id, rotulo: nome })),
                { valor: "", rotulo: "Nenhum: começar sem grade" },
              ]}
            />
          </Campo>
        ) : null}
        {referencias.length > 0 ? (
          <Campo id="cenario-referencia" rotulo="Ao otimizar">
            <Seletor
              id="cenario-referencia"
              valor={perturbacao.idCenarioBase ?? ""}
              aoMudarValor={(id) => setCenario(definirReferencia(cenario, id))}
              opcoes={[
                { valor: "", rotulo: "Gerar do zero" },
                ...referencias.map(({ id, nome }) => ({ valor: id, rotulo: `Mudar o mínimo em relação a ${nome}` })),
              ]}
            />
          </Campo>
        ) : null}
        <Recolhido
          titulo={perturbacao.ativa ? "Tempo, precisão e pesos" : "Tempo e precisão"}
          resumo={`Até ${opcoesOtimizador.limiteTempoSegundos} s`}
        >
          <div className="grid gap-3 p-3">
            <Campo id="cenario-limite-tempo" rotulo="Tempo máximo (1 a 180 s)">
              <EntradaNumerica
                id="cenario-limite-tempo"
                minimo={1}
                maximo={180}
                valor={opcoesOtimizador.limiteTempoSegundos}
                aoMudarValor={(limiteTempoSegundos) => mudarOpcoes({ limiteTempoSegundos })}
              />
            </Campo>
            <Campo id="cenario-folga" rotulo="Parar a esta distância do ótimo (%)">
              <EntradaNumerica
                id="cenario-folga"
                decimal
                minimo={0}
                maximo={100}
                valor={folga}
                aoMudarValor={(percentual) => mudarOpcoes({ limiteFolgaRelativa: percentual / 100 })}
              />
            </Campo>
            {perturbacao.ativa ? (
              <fieldset className="grid gap-3">
                <legend className="mb-2 text-xs font-semibold tracking-wide text-tinta-secundaria">
                  Peso de cada mudança, do maior para o menor
                </legend>
                {MUDANCAS.map(({ peso, rotulo }) => (
                  <Campo key={peso} id={`peso-${peso}`} rotulo={rotulo}>
                    <EntradaNumerica
                      id={`peso-${peso}`}
                      minimo={0}
                      maximo={1_000_000}
                      valor={pesos[peso]}
                      aoMudarValor={(valor) => mudar({ perturbacao: { ...perturbacao, pesos: { ...pesos, [peso]: valor } } })}
                    />
                  </Campo>
                ))}
              </fieldset>
            ) : null}
          </div>
        </Recolhido>
      </div>
    </Dialogo>
  );
}

/** Situação, resultado e travas ficam na linha de cada cenário; aqui entra só o que se compara. */
const MEDIDAS: readonly {
  chave: Exclude<keyof ComparacaoCenario, "id" | "nome">;
  rotulo: string;
  melhor?: "maior";
  sufixo?: string;
}[] = [
  { chave: "violacoesObrigatorias", rotulo: "Violações de regras obrigatórias" },
  { chave: "violacoesPreferenciais", rotulo: "Violações das demais regras" },
  { chave: "aulasNaoAlocadas", rotulo: "Aulas sem horário" },
  { chave: "totalJanelas", rotulo: "Janelas de professores" },
  { chave: "diasTrabalhoDocente", rotulo: "Dias de trabalho dos professores" },
  { chave: "percentualPreservado", rotulo: "Grade preservada", melhor: "maior", sufixo: "%" },
];

const NUMERO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

/** Medidas lado a lado. Só há o que comparar a partir de dois cenários com grade. */
function Comparacao({ projeto }: { projeto: ProjetoGrade }) {
  const cenarios = useMemo(() => compararCenarios(projeto), [projeto]);
  if (cenarios.length < 2) return null;
  const medidas = MEDIDAS.map((medida) => ({
    ...medida,
    valores: cenarios.map((cenario) => cenario[medida.chave]),
  })).filter(({ valores }) => valores.some((valor) => valor !== null));

  return (
    <section className="flex flex-col gap-3">
      <h2 id="titulo-comparacao-cenarios" className="text-base font-semibold text-tinta">
        Comparação
      </h2>
      <Rolagem aria-labelledby="titulo-comparacao-cenarios">
        <table aria-labelledby="titulo-comparacao-cenarios" className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-papel text-left text-xs text-tinta-secundaria">
              <th scope="col" className="sticky left-0 z-10 border-b border-r border-borda bg-papel px-3 py-2 font-normal">
                <span className="sr-only">Medida</span>
                {/* Legenda do sinal: quem usa leitor de tela ouve “melhor valor” na própria célula. */}
                <span aria-hidden="true" className="inline-flex items-center gap-1 text-marca-texto">
                  <Check size={14} strokeWidth={3} />
                  melhor valor
                </span>
              </th>
              {cenarios.map(({ id, nome }) => (
                <th key={id} scope="col" className="min-w-36 border-b border-borda px-3 py-2 font-semibold">
                  {nome}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {medidas.map(({ chave, rotulo, melhor, sufixo = "", valores }) => {
              const numeros = valores.filter((valor) => valor !== null);
              const alvo = melhor === "maior" ? Math.max(...numeros) : Math.min(...numeros);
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
                        key={cenarios[indice]!.id}
                        className={cn(
                          "border-l border-borda/60 px-3 py-2 tabular-nums",
                          ehMelhor ? "font-semibold text-marca-texto" : "text-tinta",
                        )}
                      >
                        <span className="inline-flex items-center gap-1">
                          {valor === null ? "—" : `${NUMERO.format(valor)}${sufixo}`}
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
      </Rolagem>
      <Recolhido titulo="Detalhes do cálculo">
        <ul className="p-3 text-sm">
          {cenarios.map((c) => <li key={c.id}>{c.nome} · custo total {NUMERO.format(c.custoTotal)}</li>)}
        </ul>
      </Recolhido>
    </section>
  );
}
