"use client";

import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, Download, Pencil, Save } from "lucide-react";
import type { Cenario } from "../../contratos/cenarios";
import { apresentarResultado } from "../../dominio/apresentacaoOtimizacao";
import type { Passo } from "../../dominio/preparacao";
import { compararHorarios, dadosParaConsulta, podeUsar } from "../../dominio/versoes";
import { cenarioEmUso, useArmazenamentoProjeto } from "../../estado/armazenamento";
import { AVISO_HISTORICO, salvarBackup } from "../../servicos/backup-projeto";
import { useAcao } from "../acao";
import { gravar } from "../edicao";
import { PainelConflitoIis } from "../otimizador/painel-conflito-iis";
import { Conferencia, EscolherVersao } from "../otimizador/resultado";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import {
  ACAO,
  AJUDA,
  Alternativa,
  Formulario,
  Opcoes,
  PAINEL,
  Prosseguir,
  SUBTITULO,
  useErros,
  useGuia,
} from "./base";
import { Exportar, Horarios } from "./horarios";

const DATA = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short" });
type Leitura = ReturnType<typeof apresentarResultado>;

function identificacao(versoes: Cenario[], cenario: Cenario) {
  return `Versão ${versoes.findIndex((c) => c.id === cenario.id) + 1} · ${DATA.format(new Date(cenario.resultado!.resolvidoEm))}`;
}

export function Uso() {
  const { tela, dados, ir, idTurma } = useGuia();
  const atual = useArmazenamentoProjeto(cenarioEmUso);
  const historico = useArmazenamentoProjeto((s) => s.historico);
  const { idProposta, parcialAceito, ultimaGeracao, idConsulta } = useArmazenamentoProjeto((s) => s.navegacao);
  const proposta = dados.cenarios.find((c) => c.id !== atual?.id && c.id === idProposta && !!c.resultado);
  const ver = tela === "horarios" || tela === "exportar";
  const outraConsulta = ver && idConsulta ? historico.find((h) => h.cenario.id === idConsulta) : undefined;
  const cenario = outraConsulta?.cenario ?? (tela === "resultado" && proposta ? proposta : atual);
  const guardada = historico.find((h) => h.cenario.id === cenario?.id);
  const consulta = useMemo(() => dadosParaConsulta(dados, guardada), [dados, guardada]);
  const fim =
    cenario && ultimaGeracao?.id === cenario.id && ultimaGeracao.resolvidoEm === cenario.resultado?.resolvidoEm
      ? ultimaGeracao.fim
      : undefined;
  const leitura = useMemo(
    () => (cenario?.resultado ? apresentarResultado(consulta, cenario, fim) : undefined),
    [consulta, cenario, fim],
  );
  if (!atual) return null;
  if (tela === "ajustar") return <Ajustar somenteLeitura={!!guardada} />;
  if (tela === "versoes") return <Versoes atual={atual} sugestao={proposta} />;
  if (!leitura || !cenario?.resultado)
    return (
      <>
        <p className={AJUDA}>
          A escola ainda não tem horários nesta versão. Confira os dados para tentar uma nova geração.
        </p>
        <Prosseguir destino="revisao">Revisar preparação</Prosseguir>
      </>
    );
  const parcial = leitura.situacao === "incompleta";
  const utilizavel = podeUsar(leitura, parcialAceito);
  const outra = cenario.id !== atual.id;
  const versao = identificacao(dados.cenarios, cenario);
  if (ver && (utilizavel || outraConsulta))
    return (
      <>
        <p className={AJUDA}>{versao}</p>
        {guardada && (
          <p role="status">
            Consulta dos horários anteriores aos ajustes. As trocas ficam disponíveis na nova versão depois de
            adotá-la.
          </p>
        )}
        {parcial && <p className="font-semibold text-atencao-texto">Horários incompletos · {leitura.cobertura}</p>}
        {tela === "horarios" ? (
          <Horarios dados={consulta} cenario={cenario} somenteLeitura={!!guardada} />
        ) : (
          <Exportar dados={consulta} cenario={cenario} key={idTurma} />
        )}
      </>
    );
  if (!utilizavel || outra) return <Decidir leitura={leitura} cenario={cenario} outra={outra} />;
  const imediato = tela === "resultado";
  return (
    <>
      <section className={PAINEL}>
        <div>
          <h2 className="text-xl font-semibold">
            {parcial ? "Horários incompletos" : imediato ? leitura.titulo : "Horários prontos"}
          </h2>
          <p className={AJUDA}>Última geração desta versão · {versao}</p>
        </div>
        {imediato ? (
          <Conferencia leitura={leitura} />
        ) : (
          <>
            <p>{leitura.cobertura}</p>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 font-semibold">
                Conferir condições e preferências
              </summary>
              <Conferencia leitura={leitura} />
            </details>
          </>
        )}
        {!!historico.length && <p className={AJUDA}>O backup guarda o projeto atual. {AVISO_HISTORICO}</p>}
        <div className="flex flex-wrap gap-2">
          <Botao className={ACAO} onClick={() => ir("exportar")}>
            <Download aria-hidden="true" size={16} />
            Exportar
          </Botao>
          <Botao className={ACAO} onClick={() => ir("ajustar")}>
            <Pencil aria-hidden="true" size={16} />
            Ajustar
          </Botao>
          <Backup semHistorico={!!historico.length} />
        </div>
      </section>
      {proposta && (
        <section className={PAINEL}>
          <h2 className={SUBTITULO}>Há uma nova proposta para conferir</h2>
          <p>A versão em uso foi mantida.</p>
          <Botao className={ACAO} onClick={() => ir("resultado")}>
            Conferir nova proposta
          </Botao>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <Botao className={ACAO} onClick={() => ir("revisao", { ajuste: "revisao" })}>
          Preparar outra versão
        </Botao>
        {dados.cenarios.some(
          (c) =>
            c.id !== atual.id && (c.resultado?.alocacoes.length || historico.some((h) => h.cenario.id === c.id)),
        ) && (
          <Botao className={ACAO} onClick={() => ir("versoes")}>
            Comparar versões
          </Botao>
        )}
      </div>
      <Prosseguir destino="horarios">
        <CalendarDays aria-hidden="true" size={18} />
        {imediato ? "Ver horários" : "Abrir horários"}
      </Prosseguir>
    </>
  );
}

function Backup({ semHistorico }: { semHistorico: boolean }) {
  const { executar, ocupado } = useAcao();
  return (
    <Botao className={ACAO} variante="discreto" disabled={ocupado} onClick={() => void executar(salvarBackup)}>
      <Save aria-hidden="true" size={16} />
      {semHistorico ? "Salvar backup sem histórico" : "Salvar backup"}
    </Botao>
  );
}

function Decidir({ leitura, cenario, outra }: { leitura: Leitura; cenario: Cenario; outra: boolean }) {
  const { dados, ir } = useGuia();
  const conflito = leitura.situacao === "conflito";
  const revisar = () => ir("revisao", { ajuste: outra ? "revisao" : undefined });
  return (
    <>
      <section className={PAINEL}>
        <h2 className="text-xl font-semibold">{leitura.titulo}</h2>
        {outra && <p>Esta proposta está separada. Seus horários em uso foram mantidos.</p>}
        {conflito ? (
          <PainelConflitoIis
            projeto={dados}
            cenario={cenario}
            rever={(passo, idProfessor) => ir(passo, { idProfessor, ajuste: passo })}
            aoCorrigir={revisar}
          />
        ) : (
          <>
            <p className={AJUDA}>{identificacao(dados.cenarios, cenario)}</p>
            <Conferencia leitura={leitura} />
            <EscolherVersao leitura={leitura} proposta={cenario} aoAdotar={() => ir("uso")} />
          </>
        )}
      </section>
      <div className="flex flex-wrap gap-2">
        {outra && (
          <Botao className={ACAO} onClick={() => ir("uso")}>
            Manter a versão atual
          </Botao>
        )}
        <Botao className={ACAO} onClick={() => ir("ajustar")}>
          Ajustar dados
        </Botao>
        <Botao className={ACAO} onClick={() => ir("aulas", { ajuste: "aulas" })}>
          Rever aulas
        </Botao>
      </div>
      <Prosseguir aoTocar={revisar}>
        {conflito ? "Revisar condições e tentar de novo" : "Revisar e gerar outra versão"}
      </Prosseguir>
    </>
  );
}

function Versoes({ atual, sugestao }: { atual: Cenario; sugestao?: Cenario }) {
  const { dados, ir } = useGuia();
  const historico = useArmazenamentoProjeto((s) => s.historico);
  const opcoes = dados.cenarios
    .map((c) => historico.find((h) => h.cenario.id === c.id)?.cenario ?? c)
    .filter((c) => c.id !== atual.id && c.resultado?.alocacoes.length);
  const [id, selecionar] = useState(sugestao?.id ?? "");
  const proposta = opcoes.find((c) => c.id === id) ?? opcoes[0];
  if (!proposta) return <Prosseguir destino="uso">Voltar aos horários</Prosseguir>;
  const guardada = historico.find((h) => h.cenario.id === proposta.id);
  const leitura = apresentarResultado(dadosParaConsulta(dados, guardada), proposta);
  return (
    <>
      <section className={PAINEL}>
        {atual.resultado && <p>Em uso · {identificacao(dados.cenarios, atual)}</p>}
        <Campo id="versao" rotulo="Comparar com">
          <Opcoes id="versao" value={proposta.id} onChange={(e) => selecionar(e.target.value)}>
            {opcoes.map((c) => (
              <option key={c.id} value={c.id}>
                {identificacao(dados.cenarios, c)}
              </option>
            ))}
          </Opcoes>
        </Campo>
        <Conferencia leitura={leitura} />
        {guardada ? (
          <>
            <p>{compararHorarios(atual, proposta).resumo}</p>
            <p>
              Esta versão usa os cadastros anteriores. Você pode consultar e exportar os horários que estavam em
              uso.
            </p>
            <Botao className={ACAO} onClick={() => ir("horarios", { idConsulta: proposta.id })}>
              Consultar versão anterior
            </Botao>
          </>
        ) : (
          <EscolherVersao leitura={leitura} proposta={proposta} aoAdotar={() => ir("uso")} />
        )}
      </section>
      <Prosseguir destino="uso">Manter a versão atual</Prosseguir>
    </>
  );
}

const AJUSTES: [Passo, string][] = [
  ["calendario", "Dias e turnos"],
  ["turmas", "Turmas"],
  ["salas", "Salas"],
  ["disciplinas", "Disciplinas"],
  ["professores", "Professores e seus horários"],
  ["aulas", "Aulas de cada turma"],
  ["preferencias", "Preferências"],
];

function Ajustar({ somenteLeitura }: { somenteLeitura: boolean }) {
  const { dados, ir, irAposSalvar } = useGuia();
  const ativo = useArmazenamentoProjeto(cenarioEmUso);
  const { validar, erros, resumo } = useErros();
  const [escola, nomear] = useState(dados.projeto.nomeEscola);
  const [professor, selecionar] = useState("");
  const [nome, renomear] = useState("");
  const { professores } = dados.entidades;
  const salvar = () => {
    if (
      !validar({
        escola: !escola.trim() ? "Informe o nome da escola." : undefined,
        nome: professor && !nome.trim() ? "Informe o nome do professor." : undefined,
      })
    )
      return;
    if (
      gravar((p) => {
        p.projeto.nomeEscola = escola.trim();
        const docente = p.entidades.professores.find((item) => item.id === professor);
        if (docente) docente.nome = nome.trim();
      }, "Nomes atualizados. Os horários foram mantidos.")
    )
      irAposSalvar("uso");
  };
  return (
    <>
      <section className={PAINEL}>
        <h2 className={SUBTITULO}>Sem gerar horários de novo</h2>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">
            Corrigir nomes da escola ou dos professores
          </summary>
          <Formulario
            noValidate
            className="mt-2 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              salvar();
            }}
          >
            {resumo}
            <Campo id="escola" rotulo="Nome da escola" erro={erros.escola}>
              <Entrada id="escola" maxLength={160} value={escola} onChange={(e) => nomear(e.target.value)} />
            </Campo>
            <Campo id="pessoa" rotulo="Professor (opcional)">
              <Opcoes
                id="pessoa"
                value={professor}
                onChange={(e) => {
                  selecionar(e.target.value);
                  renomear(professores.find((p) => p.id === e.target.value)?.nome ?? "");
                }}
              >
                <option value="">Manter os nomes dos professores</option>
                {professores.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </Opcoes>
            </Campo>
            {professor && (
              <Campo id="nome" rotulo="Nome do professor" erro={erros.nome}>
                <Entrada id="nome" maxLength={120} value={nome} onChange={(e) => renomear(e.target.value)} />
              </Campo>
            )}
            <Botao className={ACAO} type="submit">
              Salvar nomes
            </Botao>
          </Formulario>
        </details>
        {!!ativo?.resultado?.alocacoes.length && (
          <>
            {somenteLeitura ? (
              <p className={AJUDA}>
                Os horários anteriores aos ajustes estão disponíveis apenas para consulta. Para trocar aulas, gere
                e adote uma nova versão.
              </p>
            ) : (
              <Botao className={ACAO} onClick={() => ir("horarios")}>
                Trocar duas aulas nos horários
              </Botao>
            )}
            <Botao className={ACAO} onClick={() => ir("exportar")}>
              Ajustar opções de exportação
            </Botao>
          </>
        )}
      </section>
      <section className={PAINEL}>
        <h2 className={SUBTITULO}>Preparar outra versão</h2>
        <p className={AJUDA}>
          Escolha o que precisa mudar. Revise as aulas afetadas e compare os horários antes de adotar a nova
          versão.
        </p>
        <ul className="divide-y divide-borda">
          {AJUSTES.map(([passo, texto]) => (
            <li key={passo}>
              <button
                className="flex min-h-11 w-full items-center justify-between gap-2 text-left font-semibold text-marca-texto"
                type="button"
                onClick={() => ir(passo, { ajuste: passo })}
              >
                {texto}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <Botao className={ACAO} onClick={() => ir("revisao", { ajuste: "revisao" })}>
          Preparar outra versão
        </Botao>
      </section>
      <Alternativa area="horarios">Precisa editar várias aulas de uma vez?</Alternativa>
    </>
  );
}
