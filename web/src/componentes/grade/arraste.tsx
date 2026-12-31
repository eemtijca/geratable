"use client";

import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { AlertTriangle, ArrowRightLeft, Check, Lock } from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import {
  listarDestinos,
  listarDestinosDoPendente,
  moverBloco,
  recolocarBlocoDaBancada,
  retirarBlocoParaBancada,
} from "../../dominio/grade";
import type { AulaNaBancada, AulaNaGrade } from "../../dominio/gradeAnalise";
import { chaveSlot, obterBlocoDaAlocacao } from "../../dominio/gradeBlocos";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import type { SlotGrade } from "../../dominio/tipos";
import { podeForcar, type ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { gravar } from "../edicao";
import { cn } from "../ui/utilitarios";
import { anunciosDoArraste, INSTRUCOES_DO_ARRASTE } from "./anuncios-arraste";
import type { Aberto } from "./dialogos-da-grade";

/** O que se arrasta: uma aula da grade ou um bloco da bancada. */
export type Arrastavel = { aula: AulaNaGrade } | { pendente: AulaNaBancada };

/** Soltar a menos disto do ponto inicial é um toque demorado, não um movimento. */
const DESLOCAMENTO_DE_TOQUE_PX = 8;

interface Arrasto {
  item: Arrastavel;
  /** As aulas da grade que saem do lugar juntas. */
  levadas: readonly string[];
  /** O que acontece em cada horário. */
  destinos: ReadonlyMap<string, ResultadoSlotViabilidade>;
}

const ArrastoEmCurso = createContext<Arrasto | null>(null);

/** Se a aula está saindo do lugar, sozinha ou com a que se arrasta. */
export function useLevada(idAlocacao: string): boolean {
  return useContext(ArrastoEmCurso)?.levadas.includes(idAlocacao) ?? false;
}

/** Mover, trocar, encaixar e tirar aulas com o mouse ou o dedo. Tudo isso também se faz pelos painéis. */
export function ArrasteDaGrade({
  projeto,
  grade,
  idCenario,
  idSala,
  aoAbrir,
  children,
}: {
  projeto: ProjetoGrade;
  grade: readonly AulaNaGrade[];
  idCenario: string;
  /** Na visão de uma sala, a aula solta fica nela. */
  idSala: string | undefined;
  aoAbrir: (aberto: Aberto) => void;
  children: ReactNode;
}) {
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  // No toque, arrastar o dedo rola a grade; segurar por um instante é o que levanta a aula. Um sensor
  // de ponteiro único não serve: o navegador cancela o ponteiro assim que a rolagem começa.
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const levantar = ({ active }: DragStartEvent) => {
    const item = active.data.current as Arrastavel;
    const destinos =
      "aula" in item
        ? listarDestinos(projeto, idCenario, item.aula.id, idSala)
        : listarDestinosDoPendente(projeto, idCenario, item.pendente, idSala);
    const bloco = "aula" in item ? obterBlocoDaAlocacao(projeto, grade, item.aula.id) : null;
    setArrasto({
      item,
      levadas: bloco?.map(({ id }) => id) ?? [],
      destinos: new Map(destinos.map((destino) => [destino.chave, destino])),
    });
  };

  const soltar = ({ delta, over }: DragEndEvent) => {
    setArrasto(null);
    if (!arrasto) return;
    const { item, destinos } = arrasto;
    const aula = "aula" in item ? item.aula : null;
    if (Math.hypot(delta.x, delta.y) < DESLOCAMENTO_DE_TOQUE_PX) {
      return aoAbrir("aula" in item ? { tipo: "aula", id: item.aula.id } : { tipo: "pendente", id: item.pendente.id });
    }
    if (aula && over?.id === "bancada") gravar(retirarBlocoParaBancada(projeto, idCenario, aula.id));
    const slot = over?.data.current?.slot as SlotGrade | undefined;
    const destino = slot && destinos.get(chaveSlot(slot));
    if (!destino || (aula && chaveSlot(aula) === destino.chave)) return;
    if ("pendente" in item) gravar(recolocarBlocoDaBancada(projeto, idCenario, item.pendente, destino));
    else if (podeForcar(destino)) aoAbrir({ tipo: "forcar", idAlocacao: item.aula.id, destino });
    else gravar(moverBloco(projeto, idCenario, item.aula.id, destino));
  };

  const disciplina = arrasto && ("aula" in arrasto.item ? arrasto.item.aula : arrasto.item.pendente).disciplina;
  const cores = disciplina && coresDisciplinaParaFundo(disciplina.corHex);
  return (
    <DndContext
      sensors={sensores}
      collisionDetection={pointerWithin}
      accessibility={{
        announcements: anunciosDoArraste(projeto),
        screenReaderInstructions: INSTRUCOES_DO_ARRASTE,
      }}
      onDragStart={levantar}
      onDragEnd={soltar}
      onDragCancel={() => setArrasto(null)}
    >
      <ArrastoEmCurso value={arrasto}>{children}</ArrastoEmCurso>
      <DragOverlay dropAnimation={null}>
        {cores ? (
          <div
            className="w-fit rounded-bloco px-2.5 py-2 text-xs font-bold shadow-overlay"
            style={{ backgroundColor: cores.fundo, color: cores.texto }}
          >
            {disciplina.nome}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

const ESTADOS = {
  livre: { rotulo: "Livre", Icone: Check, marca: "bg-valido-fundo text-valido-texto", celula: "bg-valido-fundo/70" },
  aviso: { rotulo: "Aviso", Icone: AlertTriangle, marca: "bg-atencao-fundo text-atencao-texto", celula: "bg-atencao-fundo/70" },
  troca: { rotulo: "Troca", Icone: ArrowRightLeft, marca: "bg-info-fundo text-info-texto", celula: "bg-info-fundo/70" },
  bloqueado: { rotulo: "Bloqueado", Icone: Lock, marca: "bg-erro-fundo text-erro-texto", celula: "bg-erro-fundo/60" },
} as const;

/** Um horário da semana. Durante o arraste, diz o que acontece se a aula for solta nele. */
export function CelulaSlot({
  slot,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "slot"> & { slot: SlotGrade }) {
  const chave = chaveSlot(slot);
  const { setNodeRef, isOver } = useDroppable({ id: chave, data: { slot } });
  const destinos = useContext(ArrastoEmCurso)?.destinos;
  const destino = destinos?.get(chave);
  const visual = destino && ESTADOS[destino.estado];
  return (
    <div
      ref={setNodeRef}
      data-slot-chave={chave}
      data-viabilidade-estado={destino?.estado}
      className={cn(
        "relative flex h-full min-w-0 flex-col gap-0.5 p-0.5",
        className,
        destinos && (visual?.celula ?? "bg-secundaria/40"),
        isOver && "ring-2 ring-inset ring-foco",
      )}
      {...props}
    >
      {children}
      {visual ? (
        <span
          title={destino.motivo}
          className={cn(
            "pointer-events-none absolute right-1 top-1 z-10 inline-flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded-sm px-1 py-0.5 text-[10px] font-semibold leading-none",
            visual.marca,
          )}
        >
          <visual.Icone aria-hidden="true" size={11} />
          <span className="truncate">{visual.rotulo}</span>
          {destino.deltaPontuacao !== 0 ? (
            <span className="tabular-nums">{`${destino.deltaPontuacao > 0 ? "+" : ""}${destino.deltaPontuacao}`}</span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
