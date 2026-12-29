"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Check, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { ControleRigor } from "../ui/controle-rigor";
import { Dialogo } from "../ui/dialogo";
import { Campo, CampoBusca, ITENS_PARA_BUSCAR, SelecaoNativa } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Interruptor } from "../ui/interruptor";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo, type SeletorMultiploProps } from "../ui/seletor-multiplo";
import { EstadoVazio } from "../ui/tabela";
import { cn } from "../ui/utilitarios";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { RegraPersonalizada, RestricoesGlobais } from "../../contratos/restricoes";
import {
  ACOES_FAIXA,
  DIRETRIZES_GLOBAIS,
  TIPOS_REGRA,
  atualizarDiretrizGlobal,
  alternarAtivacaoRegraPersonalizada,
  criarRegraPadrao,
  descreverCondicaoRegra,
  descreverNaturezaRegra,
  duplicarRegraPersonalizada,
  excluirRegraPersonalizada,
  faltaNaRegra,
  pesoTemEfeito,
  regraCombinaBusca,
  rotuloSugeridoRegra,
  salvarRegraPersonalizada,
  type AlteracaoDiretrizGlobal,
  type ChaveDiretrizGlobal,
  type TipoRegraPersonalizada,
} from "../../dominio/regras";
import { contar, nomeDiaSemana, nomeDiaSemanaCompleto } from "../../dominio/utilidades";

const MAXIMO_REGRAS = 100;

type Diretriz = RestricoesGlobais[ChaveDiretrizGlobal] & {
  limiteJanelasPorDia?: number;
  indiceMaximoTempo?: number;
};

export function TelaRegras() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  if (!projeto) return null;
  return <PainelRegras key={projeto.projeto.id} projeto={projeto} />;
}

function PainelRegras({ projeto }: { projeto: ProjetoGrade }) {
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();
  const [editor, setEditor] = useState<{ regra: RegraPersonalizada; nova: boolean } | null>(null);
  const [busca, setBusca] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroRigor, setFiltroRigor] = useState("todos");

  const regras = projeto.restricoes.regrasPersonalizadas;
  const filtravel = regras.length >= ITENS_PARA_BUSCAR;
  const regrasVisiveis = filtravel
    ? regras.filter(
        (regra) =>
          (filtroTipo === "todos" || regra.tipo === filtroTipo) &&
          (filtroRigor === "todos" || regra.rigor === filtroRigor) &&
          regraCombinaBusca(regra, projeto, busca),
      )
    : regras;

  const recusar = (motivos: string[]) => avisar("erro", motivos.join(" "));

  const excluirRegra = (regra: RegraPersonalizada) => {
    const resultado = excluirRegraPersonalizada(projeto, regra.id);
    if (!resultado.ok) return recusar(resultado.motivos);
    gravar(resultado.projeto, "Regra excluída. Use Desfazer para recuperar.");
  };

  const alternarRegra = (regra: RegraPersonalizada) => {
    const resultado = alternarAtivacaoRegraPersonalizada(projeto, regra.id, !regra.ativa);
    if (!resultado.ok) return recusar(resultado.motivos);
    gravar(resultado.projeto);
  };

  const duplicarRegra = (regra: RegraPersonalizada) => {
    const resultado = duplicarRegraPersonalizada(projeto, regra.id);
    if (!resultado.ok) return recusar(resultado.motivos);
    if (gravar(resultado.projeto, "Regra duplicada.")) setEditor({ regra: resultado.regra, nova: false });
  };

  const atualizarDiretriz = (chave: ChaveDiretrizGlobal, alteracoes: AlteracaoDiretrizGlobal) => {
    const resultado = atualizarDiretrizGlobal(projeto, chave, alteracoes);
    if (!resultado.ok) return recusar(resultado.motivos);
    gravar(resultado.projeto);
  };

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-3 py-2 sm:px-4">
      <CabecalhoPagina titulo="Regras e diretrizes" />

      {aviso}

      <section aria-labelledby="titulo-diretrizes-globais" className="flex flex-col gap-3">
        <div>
          <h2 id="titulo-diretrizes-globais" className="text-base font-semibold text-tinta">
            Diretrizes globais
          </h2>
          <p className="mt-0.5 text-xs text-tinta-secundaria">
            Obrigatória sempre vale. Preferencial pode ceder, conforme a prioridade.
          </p>
        </div>
        <ul className="divide-y divide-borda rounded-lg border border-borda bg-painel">
          {DIRETRIZES_GLOBAIS.map(({ chave, titulo }) => (
            <LinhaDiretriz
              key={chave}
              chave={chave}
              titulo={titulo}
              diretriz={projeto.restricoes.globais[chave] as Diretriz}
              aoMudar={(alteracoes) => atualizarDiretriz(chave, alteracoes)}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="titulo-regras-personalizadas" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="titulo-regras-personalizadas" className="text-base font-semibold text-tinta">
            Regras personalizadas
          </h2>
          {regras.length < MAXIMO_REGRAS ? (
            <Botao
              variante="primario"
              tamanho="sm"
              onClick={() =>
                setEditor({
                  regra: criarRegraPadrao("maximo_consecutivas", projeto, regras.map((r) => r.id)),
                  nova: true,
                })
              }
            >
              <Plus aria-hidden="true" size={15} />
              Nova regra
            </Botao>
          ) : (
            <p className="text-xs text-tinta-secundaria">Limite de {MAXIMO_REGRAS} regras atingido</p>
          )}
        </div>

        {filtravel ? (
          <div className="flex flex-wrap items-center gap-2">
            <CampoBusca
              rotulo="Buscar regra"
              className="min-w-48 flex-1"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <SelecaoNativa
              aria-label="Tipo de regra"
              value={filtroTipo}
              onChange={(e) => setFiltroTipo(e.target.value)}
              className="w-auto max-w-full"
            >
              <option value="todos">Todos os tipos</option>
              {TIPOS_REGRA.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.rotulo}
                </option>
              ))}
            </SelecaoNativa>
            <SelecaoNativa
              aria-label="Rigor"
              value={filtroRigor}
              onChange={(e) => setFiltroRigor(e.target.value)}
              className="w-auto max-w-full"
            >
              <option value="todos">Todos os rigores</option>
              <option value="obrigatoria">Obrigatórias</option>
              <option value="preferencial">Preferenciais</option>
            </SelecaoNativa>
            {regrasVisiveis.length < regras.length ? (
              <p role="status" className="text-xs tabular-nums text-tinta-secundaria">
                {regrasVisiveis.length} de {contar(regras.length, "regra", "regras")}
              </p>
            ) : null}
          </div>
        ) : null}

        {regras.length === 0 ? (
          <EstadoVazio
            titulo="Nenhuma regra personalizada"
            descricao="Ex.: limitar aulas seguidas, sincronizar eventos ou reservar um horário."
          />
        ) : (
          <ul className="divide-y divide-borda rounded-lg border border-borda bg-painel">
            {regrasVisiveis.map((regra) => {
              const frase = descreverCondicaoRegra(regra, projeto);
              return (
                <li
                  key={regra.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 break-words px-3 py-2.5 sm:gap-x-4"
                >
                  <p
                    className={cn(
                      "col-span-2 text-sm sm:col-span-1",
                      regra.ativa ? "text-tinta" : "text-tinta-auxiliar",
                    )}
                  >
                    {frase}
                  </p>
                  <p className="text-xs text-tinta-secundaria sm:row-start-2">{descreverNaturezaRegra(regra)}</p>
                  <div className="flex items-center gap-1 sm:col-start-2 sm:row-span-2 sm:row-start-1">
                    <Interruptor
                      marcado={regra.ativa}
                      aoMudarMarcado={() => alternarRegra(regra)}
                      ariaLabel={`Usar regra: ${frase}`}
                    />
                    <BotaoDaRegra rotulo={`Editar regra: ${frase}`} aoClicar={() => setEditor({ regra, nova: false })}>
                      <Pencil aria-hidden="true" size={15} />
                    </BotaoDaRegra>
                    <BotaoDaRegra rotulo={`Duplicar regra: ${frase}`} aoClicar={() => duplicarRegra(regra)}>
                      <Copy aria-hidden="true" size={15} />
                    </BotaoDaRegra>
                    <BotaoDaRegra
                      rotulo={`Excluir regra: ${frase}`}
                      aoClicar={() => excluirRegra(regra)}
                      className="text-erro-texto hover:bg-erro-fundo hover:text-erro-texto"
                    >
                      <Trash2 aria-hidden="true" size={15} />
                    </BotaoDaRegra>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editor ? (
        <DialogoRegra
          projeto={projeto}
          regraInicial={editor.regra}
          nova={editor.nova}
          aoFechar={() => setEditor(null)}
          aoGravar={tentarGravar}
        />
      ) : null}
    </div>
  );
}

function BotaoDaRegra({
  rotulo,
  aoClicar,
  className,
  children,
}: {
  rotulo: string;
  aoClicar: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      onClick={aoClicar}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-full text-tinta-secundaria hover:bg-secundaria hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:size-11",
        className,
      )}
    >
      {children}
    </button>
  );
}

function LinhaDiretriz({
  chave,
  titulo,
  diretriz,
  aoMudar,
}: {
  chave: ChaveDiretrizGlobal;
  titulo: string;
  diretriz: Diretriz;
  aoMudar: (alteracoes: AlteracaoDiretrizGlobal) => void;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-2.5 lg:min-h-15 lg:grid-cols-[minmax(0,1fr)_auto_30rem]">
      <h3 className="text-sm font-medium text-tinta">{titulo}</h3>
      <Interruptor marcado={diretriz.ativa} aoMudarMarcado={(ativa) => aoMudar({ ativa })} ariaLabel={titulo} />
      {diretriz.ativa ? (
        <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 lg:col-span-1">
          <ControleRigor
            alvo={titulo}
            rigor={diretriz.rigor}
            peso={diretriz.peso}
            comPrioridade={pesoTemEfeito(diretriz)}
            aoMudar={aoMudar}
          />
          {chave === "janelasProfessores" ? (
            <label className="flex items-center gap-2 text-xs text-tinta-secundaria">
              Máximo por dia (opcional)
              <EntradaNumerica
                minimo={0}
                maximo={15}
                className="w-16 tabular-nums"
                valor={diretriz.limiteJanelasPorDia}
                aoLimpar={() => aoMudar({ limiteJanelasPorDia: null })}
                aoMudarValor={(limiteJanelasPorDia) => aoMudar({ limiteJanelasPorDia })}
              />
            </label>
          ) : null}
          {chave === "priorizarCargaCognitivaAltaInicio" ? (
            <label className="flex items-center gap-2 text-xs text-tinta-secundaria">
              Tempos que contam como início
              <EntradaNumerica
                minimo={1}
                maximo={15}
                className="w-16 tabular-nums"
                valor={(diretriz.indiceMaximoTempo ?? 0) + 1}
                aoMudarValor={(tempos) => aoMudar({ indiceMaximoTempo: tempos - 1 })}
              />
            </label>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

const ALVOS = [
  { valor: "professor", rotulo: "Professores" },
  { valor: "turma", rotulo: "Turmas" },
  { valor: "disciplina", rotulo: "Disciplinas" },
  { valor: "evento", rotulo: "Eventos" },
] as const;

type TipoAlvo = (typeof ALVOS)[number]["valor"];

function opcoesDeAlvo(projeto: ProjetoGrade): Record<TipoAlvo, SeletorMultiploProps["opcoes"]> {
  const { professores, turmas, disciplinas } = projeto.entidades;
  const simples = (lista: readonly { id: string; nome: string }[]) =>
    lista.map(({ id, nome }) => ({ valor: id, rotulo: nome }));
  const nomes = new Map([...turmas, ...disciplinas].map(({ id, nome }) => [id, nome]));
  return {
    professor: simples(professores),
    turma: simples(turmas),
    disciplina: simples(disciplinas),
    evento: projeto.matrizCurricular.map((evento) => ({
      valor: evento.id,
      rotulo: `${nomes.get(evento.idDisciplina)}, ${evento.idTurmas.map((id) => nomes.get(id)).join(" e ")}`,
      detalhe: contar(evento.aulasSemanais, "aula", "aulas"),
    })),
  };
}

function DialogoRegra({
  projeto,
  regraInicial,
  nova,
  aoFechar,
  aoGravar,
}: {
  projeto: ProjetoGrade;
  regraInicial: RegraPersonalizada;
  nova: boolean;
  aoFechar: () => void;
  aoGravar: (projeto: ProjetoGrade, mensagem: string) => string | null;
}) {
  const [regra, setRegra] = useState(regraInicial);
  const [erro, setErro] = useState<string | null>(null);
  const opcoes = useMemo(() => opcoesDeAlvo(projeto), [projeto]);
  const turnos = projeto.calendario.turnos.map(({ id, nome }) => ({ valor: id, rotulo: nome }));

  const mudar = <R extends RegraPersonalizada>(atual: R, alteracoes: Partial<R>) => {
    const mudada: RegraPersonalizada = { ...atual, ...alteracoes };
    setErro(null);
    setRegra({ ...mudada, rotulo: rotuloSugeridoRegra(mudada, projeto) });
  };

  const trocarTipo = (tipo: TipoRegraPersonalizada) => {
    const { id, ativa, rigor, peso } = regra;
    mudar(criarRegraPadrao(tipo, projeto, []), { id, ativa, rigor, peso });
  };

  const salvar = () => {
    const falta = faltaNaRegra(regra);
    if (falta) return setErro(falta);
    const resultado = salvarRegraPersonalizada(projeto, regra);
    if (!resultado.ok) return setErro(resultado.motivos.join(" "));
    const motivo = aoGravar(resultado.projeto, nova ? "Regra criada." : "Regra atualizada.");
    if (motivo) return setErro(motivo);
    aoFechar();
  };

  const lista = (tipo: TipoAlvo, selecionados: string[], aoMudarSelecionados: (ids: string[]) => void) => (
    <SeletorMultiplo
      id="regra-alvos"
      ariaLabel={ALVOS.find((alvo) => alvo.valor === tipo)?.rotulo}
      opcoes={opcoes[tipo]}
      selecionados={selecionados}
      aoMudarSelecionados={aoMudarSelecionados}
    />
  );
  const grupo = (titulo: string, conteudo: ReactNode) => (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">{titulo}</legend>
      {conteudo}
    </fieldset>
  );
  const numero = (rotulo: string, maximo: number, valor: number, aoMudarValor: (valor: number) => void) => (
    <Campo id="regra-numero" rotulo={rotulo}>
      <EntradaNumerica id="regra-numero" minimo={1} maximo={maximo} valor={valor} aoMudarValor={aoMudarValor} />
    </Campo>
  );
  const disciplina = (id: string, rotulo: string, valor: string, aoMudarValor: (valor: string) => void) => (
    <Campo id={id} rotulo={rotulo}>
      <Seletor
        id={id}
        valor={valor}
        aoMudarValor={aoMudarValor}
        opcoes={opcoes.disciplina.map(({ valor: idDisciplina, rotulo: nome }) => ({ valor: idDisciplina, rotulo: nome }))}
      />
    </Campo>
  );

  return (
    <Dialogo
      aberto
      aoMudarAberto={(aberto) => (aberto ? undefined : aoFechar())}
      titulo={nova ? "Nova regra" : "Editar regra"}
      largura="lg"
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar regra
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="regra-tipo" rotulo="Modelo da regra" className="sm:col-span-2">
          <SelecaoNativa
            id="regra-tipo"
            value={regra.tipo}
            onChange={(evento) => trocarTipo(evento.target.value as TipoRegraPersonalizada)}
          >
            {TIPOS_REGRA.map(({ tipo, rotulo }) => (
              <option key={tipo} value={tipo}>
                {rotulo}
              </option>
            ))}
          </SelecaoNativa>
        </Campo>

        {regra.tipo === "maximo_consecutivas" || regra.tipo === "preferencia_faixa_horaria" ? (
          <>
            <Campo id="regra-tipo-alvo" rotulo="Aplicar a">
              <Seletor
                id="regra-tipo-alvo"
                valor={regra.tipoAlvo}
                aoMudarValor={(valor) => mudar(regra, { tipoAlvo: valor as TipoAlvo, idsAlvos: [] } as Partial<typeof regra>)}
                opcoes={regra.tipo === "maximo_consecutivas" ? ALVOS.slice(0, 2) : [...ALVOS]}
              />
            </Campo>
            {regra.tipo === "maximo_consecutivas" ? (
              numero("Máximo de aulas", 15, regra.maximoTempos, (maximoTempos) => mudar(regra, { maximoTempos }))
            ) : (
              <Campo id="regra-faixa-acao" rotulo="Ação">
                <Seletor
                  id="regra-faixa-acao"
                  valor={regra.acao}
                  aoMudarValor={(valor) => mudar(regra, { acao: valor as typeof regra.acao })}
                  opcoes={Object.entries(ACOES_FAIXA).map(([valor, rotulo]) => ({ valor, rotulo }))}
                />
              </Campo>
            )}
            <div className="sm:col-span-2">
              {lista(regra.tipoAlvo, regra.idsAlvos, (idsAlvos) => mudar(regra, { idsAlvos }))}
            </div>
          </>
        ) : null}

        {regra.tipo === "maximo_dias_trabalho" || regra.tipo === "descanso_interjornada"
          ? grupo(
              "Professores",
              lista("professor", regra.idsProfessores, (idsProfessores) => mudar(regra, { idsProfessores })),
            )
          : null}
        {regra.tipo === "evitar_apos_disciplina" ||
        regra.tipo === "intervalo_minimo_dias" ||
        regra.tipo === "maximo_aulas_dia_disciplina"
          ? grupo("Turmas", lista("turma", regra.idsTurmas, (idsTurmas) => mudar(regra, { idsTurmas })))
          : null}

        {regra.tipo === "maximo_dias_trabalho"
          ? numero("Máximo de dias", 7, regra.maximoDias, (maximoDias) => mudar(regra, { maximoDias }))
          : null}

        {regra.tipo === "evitar_apos_disciplina" ? (
          <>
            {disciplina("regra-disciplina-segunda", "Evitar", regra.idDisciplinaSegunda, (idDisciplinaSegunda) =>
              mudar(regra, { idDisciplinaSegunda }),
            )}
            {disciplina("regra-disciplina-primeira", "Logo após", regra.idDisciplinaPrimeira, (idDisciplinaPrimeira) =>
              mudar(regra, { idDisciplinaPrimeira }),
            )}
            <label className="flex items-center gap-2 text-sm text-tinta sm:col-span-2 toque:min-h-11">
              <input
                type="checkbox"
                checked={regra.ignorarSeSeparadasPorIntervalo}
                onChange={(evento) => mudar(regra, { ignorarSeSeparadasPorIntervalo: evento.target.checked })}
                className="size-4 accent-[#008241]"
              />
              Permitir com intervalo entre elas
            </label>
          </>
        ) : null}

        {regra.tipo === "descanso_interjornada" ? (
          <>
            <TemposDoTurno
              id="regra-descanso-final"
              titulo="Depois de aula em"
              projeto={projeto}
              turnos={turnos}
              idTurno={regra.idTurnoFinal}
              indices={regra.indicesTemposFinais}
              aoMudar={(idTurnoFinal, indicesTemposFinais) => mudar(regra, { idTurnoFinal, indicesTemposFinais })}
            />
            <TemposDoTurno
              id="regra-descanso-inicial"
              titulo="Deixar livre no dia seguinte"
              projeto={projeto}
              turnos={turnos}
              idTurno={regra.idTurnoInicial}
              indices={regra.indicesTemposIniciais}
              aoMudar={(idTurnoInicial, indicesTemposIniciais) => mudar(regra, { idTurnoInicial, indicesTemposIniciais })}
            />
          </>
        ) : null}

        {regra.tipo === "eventos_sincronizados"
          ? grupo(
              "Eventos (dois ou mais)",
              lista("evento", regra.idsEventos, (idsEventos) => mudar(regra, { idsEventos })),
            )
          : null}

        {regra.tipo === "preferencia_faixa_horaria" ? (
          <GradeDeHorarios
            projeto={projeto}
            turnos={turnos}
            horarios={regra.horarios}
            aoMudar={(horarios) => mudar(regra, { horarios })}
          />
        ) : null}

        {regra.tipo === "intervalo_minimo_dias" ? (
          <>
            {disciplina("regra-disciplina", "Disciplina", regra.idDisciplina, (idDisciplina) => mudar(regra, { idDisciplina }))}
            {numero("Mínimo de dias entre aulas", 7, regra.minimoDias, (minimoDias) => mudar(regra, { minimoDias }))}
          </>
        ) : null}
        {regra.tipo === "maximo_aulas_dia_disciplina" ? (
          <>
            {disciplina("regra-disciplina", "Disciplina", regra.idDisciplina, (idDisciplina) => mudar(regra, { idDisciplina }))}
            {numero("Máximo por dia", 15, regra.maximoAulasPorDia, (maximoAulasPorDia) => mudar(regra, { maximoAulasPorDia }))}
          </>
        ) : null}

        <div className="sm:col-span-2">
          <ControleRigor
            alvo="regra"
            rigor={regra.rigor}
            peso={regra.peso}
            comPrioridade={pesoTemEfeito(regra)}
            aoMudar={(alteracoes) => mudar(regra, alteracoes)}
          />
        </div>
        <p aria-live="polite" className="rounded-md bg-marca-tinta p-3 text-sm text-marca-texto sm:col-span-2">
          {descreverCondicaoRegra(regra, projeto)}.
        </p>
      </div>
    </Dialogo>
  );
}

type OpcaoTurno = { valor: string; rotulo: string };

function TemposDoTurno({
  id,
  titulo,
  projeto,
  turnos,
  idTurno,
  indices,
  aoMudar,
}: {
  id: string;
  titulo: string;
  projeto: ProjetoGrade;
  turnos: OpcaoTurno[];
  idTurno: string;
  indices: number[];
  aoMudar: (idTurno: string, indices: number[]) => void;
}) {
  const tempos = projeto.calendario.turnos.find((turno) => turno.id === idTurno)?.tempos ?? [];
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">{titulo}</legend>
      {turnos.length > 1 ? (
        <Seletor
          aria-label={`Turno: ${titulo}`}
          valor={idTurno}
          aoMudarValor={(valor) => aoMudar(valor, [])}
          opcoes={turnos}
        />
      ) : null}
      <SeletorMultiplo
        id={id}
        ariaLabel={`Tempos: ${titulo}`}
        opcoes={tempos.map((tempo) => ({ valor: String(tempo.indice), rotulo: tempo.rotulo }))}
        selecionados={indices.map(String)}
        aoMudarSelecionados={(ids) => aoMudar(idTurno, ids.map(Number).sort((a, b) => a - b))}
      />
    </fieldset>
  );
}

type Horario = { dia: number; idTurno: string; indiceTempo: number };

function GradeDeHorarios({
  projeto,
  turnos,
  horarios,
  aoMudar,
}: {
  projeto: ProjetoGrade;
  turnos: OpcaoTurno[];
  horarios: Horario[];
  aoMudar: (horarios: Horario[]) => void;
}) {
  const [idTurno, setIdTurno] = useState(horarios[0]?.idTurno ?? turnos[0]?.valor ?? "");
  const dias = projeto.calendario.diasLetivos;
  const tempos = projeto.calendario.turnos.find((turno) => turno.id === idTurno)?.tempos ?? [];

  return (
    <fieldset className="flex min-w-0 flex-col gap-2 sm:col-span-2">
      <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Horários</legend>
      {turnos.length > 1 ? (
        <Seletor aria-label="Turno" valor={idTurno} aoMudarValor={setIdTurno} opcoes={turnos} />
      ) : null}
      <div className="rolagem-fina overflow-x-auto rounded-lg border border-borda">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <td className="border-b border-borda bg-papel" />
              {dias.map((dia) => (
                <th
                  key={dia}
                  scope="col"
                  className="border-b border-l border-borda bg-papel px-2 py-1.5 font-semibold text-tinta-secundaria"
                >
                  {nomeDiaSemana(dia)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tempos.map((tempo) => (
              <tr key={tempo.indice}>
                <th
                  scope="row"
                  className="sticky left-0 border-b border-borda bg-painel px-2 py-1 text-left font-medium text-tinta"
                >
                  {tempo.rotulo}
                </th>
                {dias.map((dia) => {
                  const ehEste = (horario: Horario) =>
                    horario.dia === dia && horario.idTurno === idTurno && horario.indiceTempo === tempo.indice;
                  const marcado = horarios.some(ehEste);
                  return (
                    <td key={dia} className="border-b border-l border-borda p-0.5">
                      <button
                        type="button"
                        aria-pressed={marcado}
                        aria-label={`${nomeDiaSemanaCompleto(dia)}, ${tempo.rotulo}`}
                        onClick={() =>
                          aoMudar(
                            marcado
                              ? horarios.filter((horario) => !ehEste(horario))
                              : [...horarios, { dia, idTurno, indiceTempo: tempo.indice }],
                          )
                        }
                        className={cn(
                          "flex h-8 w-full touch-manipulation items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-foco toque:h-10",
                          marcado ? "bg-marca-tinta text-marca-texto" : "bg-painel hover:bg-secundaria",
                        )}
                      >
                        {marcado ? <Check aria-hidden="true" size={16} strokeWidth={3} /> : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}
