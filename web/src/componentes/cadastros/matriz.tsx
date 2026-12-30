"use client";

import { useState } from "react";
import { Copy, Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao, useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Etiqueta } from "../ui/etiqueta";
import { Interruptor } from "../ui/interruptor";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { useTelaPequena } from "../ui/midia";
import { Recolhido } from "../ui/recolhido";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo } from "../ui/seletor-multiplo";
import {
  CabecalhoTabela,
  CelulaCabecalho,
  CelulaCabecalhoLinha,
  CelulaTabela,
  ContainerTabela,
  LinhaTabela,
} from "../ui/tabela";
import { cn } from "../ui/utilitarios";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { Disciplina } from "../../contratos/entidades";
import type { EventoMatriz } from "../../contratos/matrizCurricular";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import {
  acertarEvento,
  agruparPorTurmas,
  arranjosDeBlocos,
  blocosComuns,
  descreverParticularidades,
  eventosCopiados,
  guardarEvento,
  proporEvento,
  usaBlocos,
} from "../../dominio/matriz";
import { calcularProntidao, descreverCarga } from "../../dominio/prontidao";
import type { PreenchimentoTurma, SaldoProfessor } from "../../dominio/tipos";
import { contar, descreverBlocos, enumerar } from "../../dominio/utilidades";


const GEMINACOES: { valor: EventoMatriz["modoGeminacao"]; rotulo: string }[] = [
  { valor: "livre", rotulo: "Tanto faz" },
  { valor: "preferencial", rotulo: "Se possível" },
  { valor: "rigido", rotulo: "Sempre" },
  { valor: "proibido", rotulo: "Nunca" },
];

export function TelaMatriz() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const telaPequena = useTelaPequena();
  const { aviso, tentarGravar } = useEdicao();
  /** O evento em edição, com identificador vazio quando é novo, ou a cópia entre turmas. */
  const [aberto, setAberto] = useState<EventoMatriz | "copia" | null>(null);

  if (!projeto) return null;
  const prontidao = calcularProntidao(projeto);
  const sobrecarregados = prontidao.professores.filter((professor) => professor.estado === "vermelho");
  const editor: EditorProps = { projeto, tentarGravar, aoFechar: () => setAberto(null) };
  const vista: VistaProps = {
    projeto,
    cargas: new Map(prontidao.turmas.map((carga) => [carga.idTurma, carga])),
    aoAbrir: setAberto,
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Matriz curricular"
        acoes={
          <>
            <Botao onClick={() => setAberto("copia")}>
              <Copy aria-hidden="true" size={15} />
              Copiar entre turmas
            </Botao>
            <Botao
              variante="primario"
              onClick={() => setAberto(proporEvento(projeto, projeto.entidades.disciplinas[0]!.id))}
            >
              <Plus aria-hidden="true" size={16} />
              Novo evento
            </Botao>
          </>
        }
      />

      {aviso}

      {telaPequena ? <MatrizPorTurma {...vista} /> : <Planilha {...vista} />}

      {sobrecarregados.length > 0 ? (
        <p
          role="alert"
          className="sticky bottom-[var(--altura-nav)] z-20 -mx-3 border-t border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs font-medium text-erro-texto max-md:line-clamp-2 sm:-mx-4 sm:px-4 md:truncate tela-baixa:static"
        >
          {sobrecarregados.slice(0, 4).map((professor) => `${professor.nome}: ${descreverCarga(professor)}`).join("; ")}
          {sobrecarregados.length > 4 ? ` e mais ${sobrecarregados.length - 4}` : ""}
        </p>
      ) : null}

      {aberto === "copia" ? <DialogoCopia {...editor} /> : null}
      {aberto && aberto !== "copia" ? (
        <DialogoEvento {...editor} eventoInicial={aberto} professores={prontidao.professores} />
      ) : null}
    </div>
  );
}

interface VistaProps {
  projeto: ProjetoGrade;
  cargas: ReadonlyMap<string, PreenchimentoTurma>;
  aoAbrir: (evento: EventoMatriz) => void;
}

/** Turmas nas linhas e disciplinas nas colunas. Cada evento é um botão, e a célula vazia propõe um novo. */
function Planilha({ projeto, cargas, aoAbrir }: VistaProps) {
  const { turmas, disciplinas } = projeto.entidades;
  return (
    <ContainerTabela legenda="Matriz curricular por turma e disciplina" containerClassName="max-h-[70dvh]">
      <CabecalhoTabela>
        <tr>
          <CelulaCabecalho className="left-0 z-20 min-w-36">Turma</CelulaCabecalho>
          {disciplinas.map((disciplina) => (
            <CelulaCabecalho key={disciplina.id} className="min-w-28 align-bottom">
              <EtiquetaDisciplina disciplina={disciplina} />
            </CelulaCabecalho>
          ))}
        </tr>
      </CabecalhoTabela>
      <tbody>
        {turmas.map((turma) => (
          <LinhaTabela key={turma.id}>
            <CelulaCabecalhoLinha className="sticky left-0 z-10 bg-painel">
              <span className="block max-w-36 truncate">{turma.nome}</span>
              <CargaTurma carga={cargas.get(turma.id)!} />
            </CelulaCabecalhoLinha>
            {disciplinas.map((disciplina) => {
              const eventos = projeto.matrizCurricular.filter(
                (evento) => evento.idDisciplina === disciplina.id && evento.idTurmas.includes(turma.id),
              );
              return (
                <CelulaTabela key={disciplina.id} className="p-1 align-top">
                  {eventos.map((evento) => (
                    <button
                      key={evento.id}
                      type="button"
                      onClick={() => aoAbrir(evento)}
                      className="flex min-h-12 w-full gap-1.5 rounded-sm border border-borda bg-painel px-1.5 py-1 text-left text-xs leading-tight text-tinta-secundaria not-first:mt-1 hover:border-marca hover:bg-marca-tinta/30 focus-visible:outline-2 focus-visible:outline-foco"
                    >
                      <span className="sr-only">
                        Editar {disciplina.nome} de {turma.nome}:
                      </span>
                      <span className="text-sm font-semibold leading-tight tabular-nums text-tinta">
                        {evento.aulasSemanais}
                        <span className="sr-only">{evento.aulasSemanais === 1 ? " aula" : " aulas"}</span>
                      </span>
                      <span className="min-w-0 pt-px">
                        <span className="line-clamp-2">{nomesProfessores(projeto, evento)}</span>
                        <span className="line-clamp-2 text-[11px] text-tinta-auxiliar">
                          {descreverParticularidades(projeto, evento)}
                        </span>
                      </span>
                    </button>
                  ))}
                  {eventos.length === 0 ? (
                    <button
                      type="button"
                      aria-label={`Adicionar ${disciplina.nome} a ${turma.nome}`}
                      onClick={() => aoAbrir(proporEvento(projeto, disciplina.id, turma))}
                      className="flex min-h-12 w-full items-center justify-center rounded-sm border border-dashed border-borda bg-painel text-tinta-auxiliar hover:border-marca hover:text-marca-texto focus-visible:outline-2 focus-visible:outline-foco"
                    >
                      <Plus aria-hidden="true" size={14} />
                    </button>
                  ) : null}
                </CelulaTabela>
              );
            })}
          </LinhaTabela>
        ))}
      </tbody>
    </ContainerTabela>
  );
}

/** Uma linha por turma, que se abre nos eventos dela: em tela estreita não cabem as colunas da planilha. */
function MatrizPorTurma({ projeto, cargas, aoAbrir }: VistaProps) {
  const { disciplinas } = projeto.entidades;
  return (
    <div className="overflow-hidden rounded-lg border border-borda">
      {agruparPorTurmas(projeto).map(({ chave, turmas, eventos }) => {
        const [turma, ...outras] = turmas;
        const carga = outras.length === 0 && turma ? cargas.get(turma.id) : undefined;
        const semEvento = disciplinas.find(({ id }) => !eventos.some((evento) => evento.idDisciplina === id));
        return (
          <Recolhido
            key={chave}
            className="rounded-none border-0 border-b last:border-b-0"
            titulo={
              <>
                <span className="min-w-0 flex-1">{enumerar(turmas.map(({ nome }) => nome))}</span>
                {carga ? <CargaTurma carga={carga} /> : null}
              </>
            }
          >
            <Lista className="rounded-none border-0">
              {eventos.map((evento) => (
                <LinhaQueAbre key={evento.id} acao="Editar" aoAbrir={() => aoAbrir(evento)}>
                  <EtiquetaDisciplina disciplina={disciplinas.find(({ id }) => id === evento.idDisciplina)!} />
                  <span className="tabular-nums">{contar(evento.aulasSemanais, "aula", "aulas")}</span>
                  <span className="w-full text-tinta-secundaria">{nomesProfessores(projeto, evento)}</span>
                  <span className="w-full text-xs text-tinta-auxiliar empty:hidden">
                    {descreverParticularidades(projeto, evento)}
                  </span>
                </LinhaQueAbre>
              ))}
            </Lista>
            {carga && semEvento ? (
              <div className="border-t border-borda p-2">
                <Botao variante="discreto" onClick={() => aoAbrir(proporEvento(projeto, semEvento.id, turma))}>
                  <Plus aria-hidden="true" size={16} />
                  Adicionar disciplina
                </Botao>
              </div>
            ) : null}
          </Recolhido>
        );
      })}
    </div>
  );
}

function EtiquetaDisciplina({ disciplina }: { disciplina: Disciplina }) {
  return (
    <Etiqueta
      variante="disciplina"
      {...coresDisciplinaParaFundo(disciplina.corHex)}
      className="whitespace-normal break-words"
    >
      {disciplina.nome}
    </Etiqueta>
  );
}

function nomesProfessores({ entidades }: ProjetoGrade, { idProfessores }: EventoMatriz): string {
  return idProfessores.map((id) => entidades.professores.find((professor) => professor.id === id)?.nome).join(", ");
}

/** Carga da turma na matriz. O total de tempos só aparece quando a carga é diferente dele. */
function CargaTurma({ carga: { aulasPlanejadas, capacidadeSemanal, estado } }: { carga: PreenchimentoTurma }) {
  return (
    <span
      className={cn(
        "text-xs font-normal tabular-nums text-tinta-secundaria",
        estado === "vermelho" && "font-medium text-erro-texto",
      )}
    >
      {aulasPlanejadas === capacidadeSemanal
        ? contar(aulasPlanejadas, "aula", "aulas")
        : `${aulasPlanejadas} de ${contar(capacidadeSemanal, "aula", "aulas")}`}
    </span>
  );
}

function DialogoEvento({
  projeto,
  tentarGravar,
  aoFechar,
  eventoInicial,
  professores,
}: EditorProps & { eventoInicial: EventoMatriz; professores: SaldoProfessor[] }) {
  const { disciplinas, turmas, professores: cadastro } = projeto.entidades;
  const [escolhido, setEscolhido] = useState(eventoInicial);
  const { erro, setErro, concluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);
  const evento = acertarEvento(escolhido);
  const mudar = (mudanca: Partial<EventoMatriz>) => setEscolhido({ ...escolhido, ...mudanca });

  const disciplina = disciplinas.find(({ id }) => id === evento.idDisciplina)!;
  const habilitados = new Set(
    cadastro.filter((item) => item.disciplinasHabilitadas.includes(disciplina.id)).map(({ id }) => id),
  );
  const opcoesProfessores = professores
    .map((carga) => ({
      valor: carga.idProfessor,
      rotulo: carga.nome,
      detalhe: habilitados.has(carga.idProfessor) ? descreverCarga(carga) : "Ainda não dá esta disciplina",
    }))
    .sort((a, b) => Number(habilitados.has(b.valor)) - Number(habilitados.has(a.valor)));

  const mudarDisciplina = (idDisciplina: string) => {
    if (!evento.id) {
      const turma = turmas.find(({ id }) => id === evento.idTurmas[0]);
      setEscolhido({ ...proporEvento(projeto, idDisciplina, turma), idTurmas: evento.idTurmas });
      return;
    }
    const daNova = new Set(
      cadastro.filter((item) => item.disciplinasHabilitadas.includes(idDisciplina)).map(({ id }) => id),
    );
    mudar({ idDisciplina, idProfessores: evento.idProfessores.filter((id) => daNova.has(id)) });
  };
  const mudarGeminacao = (modoGeminacao: EventoMatriz["modoGeminacao"]) =>
    mudar({ modoGeminacao, padraoBlocos: blocosComuns(modoGeminacao, evento.aulasSemanais) });

  const salvar = () => {
    if (evento.idTurmas.length === 0) return setErro("Escolha ao menos uma turma.");
    if (evento.idProfessores.length === 0) return setErro("Escolha ao menos um professor.");
    const passamADar = cadastro.filter(({ id }) => evento.idProfessores.includes(id) && !habilitados.has(id));
    concluir(
      (rascunho) => guardarEvento(rascunho, evento),
      passamADar.length > 0
        ? `${enumerar(passamADar.map(({ nome }) => nome))} ${passamADar.length > 1 ? "passam" : "passa"} a dar ${disciplina.nome}.`
        : undefined,
    );
  };
  const excluir = () =>
    concluir((rascunho) => {
      rascunho.matrizCurricular = rascunho.matrizCurricular.filter(({ id }) => id !== evento.id);
    }, `${disciplina.nome} de ${nomesTurmas(projeto, evento)} saiu da matriz.`);

  return (
    <Dialogo
      titulo={evento.id ? "Editar evento" : "Novo evento"}
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={evento.id ? excluir : undefined}
      erro={erro}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="evento-disciplina" rotulo="Disciplina">
          <Seletor
            id="evento-disciplina"
            valor={disciplina.id}
            aoMudarValor={mudarDisciplina}
            opcoes={disciplinas.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
          />
        </Campo>
        <Campo id="evento-aulas" rotulo="Aulas por semana">
          <EntradaNumerica
            id="evento-aulas"
            minimo={1}
            maximo={50}
            valor={evento.aulasSemanais}
            aoMudarValor={(aulasSemanais) => mudar({ aulasSemanais })}
          />
        </Campo>
        <fieldset className="min-w-0">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Turmas</legend>
          <SeletorMultiplo
            id="evento-turmas"
            opcoes={turmas.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
            selecionados={evento.idTurmas}
            aoMudarSelecionados={(idTurmas) => mudar({ idTurmas })}
            placeholderBusca="Buscar turma"
          />
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Professores</legend>
          <SeletorMultiplo
            id="evento-professores"
            opcoes={opcoesProfessores}
            selecionados={evento.idProfessores}
            aoMudarSelecionados={(idProfessores) => mudar({ idProfessores })}
            placeholderBusca="Buscar professor"
          />
        </fieldset>
        <Campo id="evento-sala" rotulo="Sala" className="sm:col-span-2">
          <SelecaoDeSala
            projeto={projeto}
            requisito={evento.requisitoSala}
            aoMudar={(requisitoSala) => mudar({ requisitoSala })}
          />
        </Campo>
        <Recolhido titulo="Geminação e limite por dia" aberto={eventoInicial.modoGeminacao !== "livre"} className="sm:col-span-2">
          <div className="grid gap-3 p-3 sm:grid-cols-2">
            <Campo id="evento-geminacao" rotulo="Aulas geminadas">
              <Seletor
                id="evento-geminacao"
                valor={evento.modoGeminacao}
                aoMudarValor={(modo) => mudarGeminacao(modo as EventoMatriz["modoGeminacao"])}
                opcoes={GEMINACOES}
              />
            </Campo>
            {usaBlocos(evento.modoGeminacao) ? (
              <Campo id="evento-blocos" rotulo="Blocos">
                <Seletor
                  id="evento-blocos"
                  valor={[...evento.padraoBlocos].sort((a, b) => b - a).join(";")}
                  aoMudarValor={(valor) => mudar({ padraoBlocos: valor.split(";").map(Number) })}
                  opcoes={arranjosDeBlocos(evento.aulasSemanais).map((blocos) => ({
                    valor: blocos.join(";"),
                    rotulo: descreverBlocos(blocos, true),
                  }))}
                />
              </Campo>
            ) : null}
            <Campo id="evento-maximo" rotulo="Máximo por dia">
              <EntradaNumerica
                id="evento-maximo"
                minimo={1}
                maximo={Math.min(15, evento.aulasSemanais)}
                valor={evento.maximoAulasPorDia}
                aoMudarValor={(maximoAulasPorDia) => mudar({ maximoAulasPorDia })}
              />
            </Campo>
            {evento.modoGeminacao === "livre" ? null : (
              <label htmlFor="evento-divide" className="flex min-h-11 items-center justify-between gap-3 text-sm sm:col-span-2">
                Pode dividir bloco no intervalo
                <Interruptor
                  id="evento-divide"
                  marcado={evento.permiteDividirNoIntervalo}
                  aoMudarMarcado={(permiteDividirNoIntervalo) => mudar({ permiteDividirNoIntervalo })}
                />
              </label>
            )}
          </div>
        </Recolhido>
      </div>
    </Dialogo>
  );
}

function nomesTurmas({ entidades }: ProjetoGrade, { idTurmas }: EventoMatriz): string {
  return enumerar(entidades.turmas.filter(({ id }) => idTurmas.includes(id)).map(({ nome }) => nome));
}

/** A sala do evento em uma lista só, com o identificador depois dos dois-pontos quando ela é uma sala ou um grupo. */
function SelecaoDeSala({
  projeto,
  requisito,
  aoMudar,
  ...props
}: {
  projeto: ProjetoGrade;
  requisito: EventoMatriz["requisitoSala"];
  aoMudar: (requisito: EventoMatriz["requisitoSala"]) => void;
}) {
  const { salas, gruposRecursos } = projeto.entidades;
  const { modo, idSala, idGrupoRecursos } = requisito;
  return (
    <Seletor
      {...props}
      id="evento-sala"
      valor={[modo, idSala ?? idGrupoRecursos].filter(Boolean).join(":")}
      aoMudarValor={(valor) => {
        const [novoModo, ...resto] = valor.split(":");
        const id = resto.join(":");
        if (novoModo === "sala_especifica") aoMudar({ modo: novoModo, idSala: id });
        else if (novoModo === "grupo_recursos") aoMudar({ modo: novoModo, idGrupoRecursos: id });
        else aoMudar({ modo: novoModo as "sala_base" | "qualquer" });
      }}
      opcoes={[
        { valor: "sala_base", rotulo: "Sala base da turma" },
        { valor: "qualquer", rotulo: "Qualquer sala" },
        ...(gruposRecursos.length > 0
          ? [
              {
                grupo: "Uma livre do grupo",
                opcoes: gruposRecursos.map(({ id, nome }) => ({ valor: `grupo_recursos:${id}`, rotulo: nome })),
              },
            ]
          : []),
        {
          grupo: "Sempre a mesma sala",
          opcoes: salas.map(({ id, nome }) => ({ valor: `sala_especifica:${id}`, rotulo: nome })),
        },
      ]}
    />
  );
}

function DialogoCopia({ projeto, tentarGravar, aoFechar }: EditorProps) {
  const { turmas } = projeto.entidades;
  const [origem, setOrigem] = useState(turmas[0]!.id);
  const [destinos, setDestinos] = useState<string[]>([]);
  const [manterProfessores, setManterProfessores] = useState(true);
  const { erro, setErro, concluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);

  const copiar = () => {
    if (destinos.length === 0) return setErro("Escolha ao menos uma turma de destino.");
    const { eventos, professores } = eventosCopiados(projeto, origem, destinos, manterProfessores);
    if (eventos.length === 0) return setErro("Não há o que copiar: os destinos já têm todas as disciplinas da origem.");
    concluir((rascunho) => {
      rascunho.entidades.professores.push(...professores);
      rascunho.matrizCurricular.push(...eventos);
    }, `${contar(eventos.length, "evento copiado", "eventos copiados")}.`);
  };

  return (
    <Dialogo
      titulo="Copiar entre turmas"
      descricao="Disciplinas que o destino já tem não são copiadas."
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={copiar}
      confirmar="Copiar"
      erro={erro}
    >
      <div className="grid gap-3">
        <Campo id="copia-origem" rotulo="De">
          <Seletor
            id="copia-origem"
            valor={origem}
            aoMudarValor={(id) => {
              setOrigem(id);
              setDestinos(destinos.filter((destino) => destino !== id));
            }}
            opcoes={turmas.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
          />
        </Campo>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Para</legend>
          <SeletorMultiplo
            id="copia-destinos"
            opcoes={turmas.filter(({ id }) => id !== origem).map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
            selecionados={destinos}
            aoMudarSelecionados={setDestinos}
            placeholderBusca="Buscar turma"
          />
        </fieldset>
        <label htmlFor="copia-professores" className="flex min-h-11 items-center justify-between gap-3 text-sm">
          Manter os professores
          <Interruptor id="copia-professores" marcado={manterProfessores} aoMudarMarcado={setManterProfessores} />
        </label>
      </div>
    </Dialogo>
  );
}
