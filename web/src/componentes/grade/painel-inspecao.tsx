"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRightLeft, Clock3, DoorOpen, Inbox, Layers, Lock, Users, type LucideIcon } from "lucide-react";
import {
  forcarAlocacaoBloco,
  listarDestinos,
  moverBloco,
  retirarBlocoParaBancada,
  travarAulas,
} from "../../dominio/grade";
import {
  aulasDe,
  descreverPosicao,
  listarConflitos,
  marcarHorarios,
  type AulaNaGrade,
  type VisaoEntidade,
} from "../../dominio/gradeAnalise";
import { chaveSlot, obterBlocoDaAlocacao, separarPorSala } from "../../dominio/gradeBlocos";
import { contar, descreverHorario, formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { useEdicaoNoDialogo } from "../edicao";
import { Botao } from "../ui/botao";
import { Gaveta } from "../ui/gaveta";
import { Interruptor } from "../ui/interruptor";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Recolhido } from "../ui/recolhido";
import { rotuloDeBloco, type ContextoDaGrade } from "./grade-utils";
import { SeletorDestino } from "./seletor-destino";

type PropsInspecao = ContextoDaGrade & { aula: AulaNaGrade };

/** Uma aula da grade: o que ela é, o que está errado nela e o que se pode fazer. */
export function PainelInspecao(props: PropsInspecao) {
  // Nulo até a primeira vez: só quem volta dos destinos encontra o foco no botão que os abriu.
  const [movendo, setMovendo] = useState<boolean | null>(null);
  return (
    <Gaveta folha aoFechar={props.aoFechar} titulo={props.aula.disciplina.nome}>
      <div className="flex flex-col gap-3">
        {movendo ? (
          <Destinos {...props} aoVoltar={() => setMovendo(false)} />
        ) : (
          <Detalhes {...props} aoMover={() => setMovendo(true)} voltou={movendo === false} />
        )}
      </div>
    </Gaveta>
  );
}

function Destinos({ aula, projeto, cenario, grade, idSala, aoFechar, aoVoltar }: PropsInspecao & { aoVoltar: () => void }) {
  const { erro, concluir } = useEdicaoNoDialogo(aoFechar);
  const bloco = obterBlocoDaAlocacao(projeto, grade, aula.id) ?? [aula];
  const destinos = useMemo(
    () => listarDestinos(projeto, cenario.id, aula.id, idSala),
    [projeto, cenario.id, aula.id, idSala],
  );
  return (
    <>
      <Botao tamanho="sm" autoFocus className="w-fit" onClick={aoVoltar}>
        <ArrowLeft aria-hidden="true" size={14} />
        Voltar aos detalhes
      </Botao>
      <Erro texto={erro} />
      <SeletorDestino
        projeto={projeto}
        grade={grade}
        destinos={destinos}
        atual={bloco}
        aoEscolher={(destino) => concluir(moverBloco(projeto, cenario.id, aula.id, destino))}
        aoForcar={(destino) => concluir(forcarAlocacaoBloco(projeto, cenario.id, aula.id, destino))}
      />
    </>
  );
}

function Detalhes({
  aula,
  projeto,
  cenario,
  grade,
  aoFechar,
  aoMover,
  voltou,
}: PropsInspecao & { aoMover: () => void; voltou: boolean }) {
  const { erro, tentar, concluir } = useEdicaoNoDialogo(aoFechar);
  const { turnos } = projeto.calendario;
  const { tempos } = turnos.find(({ id }) => id === aula.idTurno)!;
  const bloco = obterBlocoDaAlocacao(projeto, grade, aula.id) ?? [aula];
  const partes = separarPorSala(bloco);
  const periodo = (aulas: readonly AulaNaGrade[]) =>
    `${formatarMinutos(tempos[aulas[0]!.indiceTempo]!.inicioMinutos)} a ${formatarMinutos(tempos[aulas.at(-1)!.indiceTempo]!.fimMinutos)}`;
  const travada = bloco.some((item) => item.travada);
  const conflitos = listarConflitos(projeto, cenario, bloco);
  const travar = (aulas: readonly AulaNaGrade[], valor: boolean) =>
    travarAulas(projeto, cenario.id, aulas.map(({ id }) => id), valor);
  const irPara = (visao: VisaoEntidade, id: string, destacada = aula) => {
    useInterfaceGrade.getState().irPara(visao, id, destacada);
    aoFechar();
  };
  const lotes = [
    ...aula.turmas.map(({ id, nome }) => ({ nome, aulas: aulasDe(grade, "turma", id) })),
    ...aula.professores.map(({ id, nome }) => ({ nome, aulas: aulasDe(grade, "professor", id) })),
    { nome: nomeDiaSemanaCompleto(aula.dia), aulas: grade.filter(({ dia }) => dia === aula.dia) },
  ];

  return (
    <>
      <Erro texto={erro} />
      <Lista>
        <Fato
          Icone={Clock3}
          valor={descreverHorario(turnos, bloco[0])}
          complemento={[periodo(bloco), ...(bloco.length > 1 ? [rotuloDeBloco(bloco.length)] : [])].join(", ")}
        />
        {aula.turmas.map(({ id, nome }) => (
          <Fato key={id} Icone={Layers} valor={nome} acao="Ver a grade da turma" aoAbrir={() => irPara("turma", id)} />
        ))}
        {aula.professores.map((professor) => (
          <Fato
            key={professor.id}
            Icone={Users}
            valor={professor.nome}
            complemento={
              marcarHorarios(professor, []).get(chaveSlot(aula)) === "preferencial" ? "Horário preferencial" : undefined
            }
            acao="Ver a grade do professor"
            aoAbrir={() => irPara("professor", professor.id)}
          />
        ))}
        {partes.map((parte) => {
          const [{ id, sala, alunos }] = parte;
          const lotacao = [contar(alunos, "aluno", "alunos"), ...(sala ? [contar(sala.capacidade, "lugar", "lugares")] : [])];
          return (
            <Fato
              key={id}
              Icone={DoorOpen}
              valor={sala?.nome ?? "Sem sala"}
              complemento={[...(partes.length > 1 ? [periodo(parte)] : []), lotacao.join(" para ")].join(", ")}
              acao="Ver a grade da sala"
              aoAbrir={sala && (() => irPara("sala", sala.id, parte[0]))}
            />
          );
        })}
        {aula.mudanca ? (
          <Fato Icone={ArrowRightLeft} valor={`Era ${descreverPosicao(projeto, aula.mudanca.origem, aula)}`} />
        ) : null}
        <li>
          <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-3 py-2">
            <span className="flex min-w-0 items-center gap-3">
              <Lock aria-hidden="true" size={18} className="shrink-0 text-tinta-auxiliar" />
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-tinta">Travar neste horário</span>
                <span className="block text-[13px] text-tinta-auxiliar">
                  {travada ? "Destrave para mover ou tirar da grade" : "O otimizador não tira a aula daqui"}
                </span>
              </span>
            </span>
            <Interruptor
              marcado={travada}
              aoMudarMarcado={(valor) => tentar(travar(bloco, valor))}
              ariaLabel="Travar neste horário"
            />
          </label>
        </li>
      </Lista>

      {conflitos.length > 0 ? (
        <div className="rounded-md bg-erro-fundo px-4 py-3 text-[13px] text-erro-texto">
          <p className="font-semibold">Conflitos</p>
          <ul className="mt-1 list-outside list-disc pl-4">
            {conflitos.map((conflito) => (
              <li key={conflito}>{conflito}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Botao
          variante="primario"
          autoFocus={voltou}
          disabled={travada}
          className="h-12 flex-[2] basis-56 toque:h-12"
          onClick={aoMover}
        >
          <ArrowRightLeft aria-hidden="true" size={16} />
          Mover ou trocar de horário
        </Botao>
        <Botao
          disabled={travada}
          className="h-12 flex-1 basis-36 toque:h-12"
          onClick={() => concluir(retirarBlocoParaBancada(projeto, cenario.id, aula.id))}
        >
          <Inbox aria-hidden="true" size={16} />
          Tirar da grade
        </Botao>
      </div>

      <Recolhido titulo="Travas em lote">
        <ul className="flex flex-col gap-3 px-4 py-3">
          {lotes.map(({ nome, aulas }) => {
            const presas = aulas.filter((item) => item.travada);
            const soltas = aulas.filter((item) => !item.travada);
            return (
              <li key={nome} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words text-sm font-medium text-tinta">{nome}</span>
                <span className="flex gap-2">
                  {soltas.length > 0 ? (
                    <Botao tamanho="sm" aria-label={`Travar ${nome}`} onClick={() => concluir(travar(soltas, true))}>
                      Travar
                    </Botao>
                  ) : null}
                  {presas.length > 0 ? (
                    <Botao tamanho="sm" aria-label={`Destravar ${nome}`} onClick={() => concluir(travar(presas, false))}>
                      Destravar
                    </Botao>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </Recolhido>
    </>
  );
}

/** Fica à vista mesmo que o botão que falhou esteja no fim de uma lista longa. */
function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return (
    <p role="alert" className="sticky top-0 z-10 rounded-md bg-erro-fundo px-4 py-3 text-[13px] text-erro-texto">
      {texto}
    </p>
  );
}

/** Um dado da aula. Quando há uma grade própria para ele, a linha leva até ela. */
function Fato({
  Icone,
  valor,
  complemento,
  acao = "",
  aoAbrir,
}: {
  Icone: LucideIcon;
  valor: string;
  complemento?: string;
  acao?: string;
  aoAbrir?: () => void;
}) {
  const conteudo: ReactNode = (
    <>
      <Icone aria-hidden="true" size={18} className="shrink-0 text-tinta-auxiliar" />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] font-semibold leading-snug text-tinta">{valor}</span>
        {complemento ? <span className="block text-[13px] leading-snug text-tinta-auxiliar">{complemento}</span> : null}
      </span>
    </>
  );
  return aoAbrir ? (
    <LinhaQueAbre acao={acao} aoAbrir={aoAbrir}>
      {conteudo}
    </LinhaQueAbre>
  ) : (
    <li className="flex min-h-12 items-center gap-3 px-3 py-2">{conteudo}</li>
  );
}
