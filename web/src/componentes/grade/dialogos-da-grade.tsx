"use client";

import { useMemo } from "react";
import { forcarAlocacaoBloco, listarDestinosDoPendente, recolocarBlocoDaBancada } from "../../dominio/grade";
import type { AulaNaBancada } from "../../dominio/gradeAnalise";
import type { SlotGrade } from "../../dominio/tipos";
import { formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { useEdicaoNoDialogo } from "../edicao";
import { Dialogo } from "../ui/dialogo";
import { EncaixeNaVaga } from "./encaixe-na-vaga";
import type { ContextoDaGrade } from "./grade-utils";
import { PainelInspecao } from "./painel-inspecao";
import { SeletorDestino } from "./seletor-destino";

/** O que está aberto por cima da grade. */
export type Aberto =
  | { tipo: "aula" | "pendente"; id: string }
  | { tipo: "vaga"; slot: SlotGrade }
  | { tipo: "forcar"; idAlocacao: string; destino: ResultadoSlotViabilidade };

/** Uma aula ou um pendente que saiu da grade, por desfazer ou por outra edição, não tem o que mostrar. */
export function DialogosDaGrade({
  aberto,
  bancada,
  bancadaDaVisao,
  ...contexto
}: ContextoDaGrade & {
  aberto: Aberto;
  bancada: readonly AulaNaBancada[];
  /** As aulas da bancada que são da turma, do professor ou da sala em exibição. */
  bancadaDaVisao: readonly AulaNaBancada[];
}) {
  switch (aberto.tipo) {
    case "aula": {
      const aula = contexto.grade.find(({ id }) => id === aberto.id);
      return aula ? <PainelInspecao aula={aula} {...contexto} /> : null;
    }
    case "pendente": {
      const pendente = bancada.find(({ id }) => id === aberto.id);
      return pendente ? <DialogoEncaixar pendente={pendente} {...contexto} /> : null;
    }
    case "vaga":
      return <DialogoVaga slot={aberto.slot} bancada={bancadaDaVisao} {...contexto} />;
    case "forcar":
      return <DialogoForcar {...aberto} {...contexto} />;
  }
}

function DialogoEncaixar({
  pendente,
  projeto,
  cenario,
  grade,
  idSala,
  aoFechar,
}: ContextoDaGrade & { pendente: AulaNaBancada }) {
  const { erro, concluir } = useEdicaoNoDialogo(aoFechar);
  const destinos = useMemo(
    () => listarDestinosDoPendente(projeto, cenario.id, pendente, idSala),
    [projeto, cenario.id, pendente, idSala],
  );
  return (
    <Dialogo
      aoFechar={aoFechar}
      titulo={`Encaixar ${pendente.disciplina.nome}`}
      descricao={[...pendente.turmas, ...pendente.professores].map(({ nome }) => nome).join(", ")}
      largura="lg"
      erro={erro}
    >
      <SeletorDestino
        projeto={projeto}
        grade={grade}
        destinos={destinos}
        aoEscolher={(destino) => concluir(recolocarBlocoDaBancada(projeto, cenario.id, pendente, destino))}
      />
    </Dialogo>
  );
}

function DialogoVaga({
  slot,
  bancada,
  projeto,
  cenario,
  idSala,
  aoFechar,
}: ContextoDaGrade & { slot: SlotGrade; bancada: readonly AulaNaBancada[] }) {
  const { erro, concluir } = useEdicaoNoDialogo(aoFechar);
  const tempo = projeto.calendario.turnos.find(({ id }) => id === slot.idTurno)!.tempos[slot.indiceTempo]!;
  return (
    <Dialogo
      aoFechar={aoFechar}
      titulo={`${nomeDiaSemanaCompleto(slot.dia)}, ${formatarMinutos(tempo.inicioMinutos)}`}
      largura="lg"
      erro={erro}
    >
      <EncaixeNaVaga
        projeto={projeto}
        idCenario={cenario.id}
        slot={slot}
        bancada={bancada}
        idSala={idSala}
        aoEscolher={(pendente, destino) =>
          concluir(recolocarBlocoDaBancada(projeto, cenario.id, pendente, destino))
        }
      />
    </Dialogo>
  );
}

function DialogoForcar({
  idAlocacao,
  destino,
  projeto,
  cenario,
  aoFechar,
}: ContextoDaGrade & { idAlocacao: string; destino: ResultadoSlotViabilidade }) {
  const { erro, concluir } = useEdicaoNoDialogo(aoFechar);
  return (
    <Dialogo
      aoFechar={aoFechar}
      titulo="Forçar alocação"
      largura="sm"
      aoConfirmar={() => concluir(forcarAlocacaoBloco(projeto, cenario.id, idAlocacao, destino))}
      confirmar="Forçar"
      perigo
      erro={erro}
    >
      <p className="text-sm font-semibold text-erro-texto">{destino.motivo}</p>
      <p className="mt-1.5 text-sm text-tinta">
        As aulas em conflito vão para a bancada, e a violação aparece na auditoria.
      </p>
    </Dialogo>
  );
}
