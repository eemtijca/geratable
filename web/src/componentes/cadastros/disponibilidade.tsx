"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Ban, Check, Star } from "lucide-react";
import { gravar } from "../edicao";
import { useMidia } from "../ui/midia";
import { cn } from "../ui/utilitarios";
import type { Professor } from "../../contratos/entidades";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { marcarDisponibilidade, type StatusDisponibilidade } from "../../dominio/cadastros";
import { diasEmOrdem } from "../../dominio/calendario";
import { chaveSlot } from "../../dominio/gradeBlocos";
import type { SlotGrade } from "../../dominio/tipos";
import { contar, nomeDiaSemana } from "../../dominio/utilidades";

const STATUS = {
  disponivel: { rotulo: "Disponível", Icone: Check, cores: "border-borda bg-painel text-valido-texto" },
  indisponivel: { rotulo: "Indisponível", Icone: Ban, cores: "border-erro-texto/40 bg-erro-fundo text-erro-texto" },
  preferencial: {
    rotulo: "Preferencial",
    Icone: Star,
    cores: "border-atencao-texto/40 bg-atencao-fundo text-atencao-texto",
  },
} as const satisfies Record<StatusDisponibilidade, unknown>;

/**
 * O ícone nunca é o alvo do toque: pintar troca o ícone, e um alvo removido do documento deixaria
 * de repassar à grade o resto do traço.
 */
function IconeStatus({ status }: { status: StatusDisponibilidade }) {
  const { Icone } = STATUS[status];
  return <Icone aria-hidden="true" size={13} className="pointer-events-none" />;
}

/** Tempo de dedo parado que separa pintar de rolar, e o quanto ele pode tremer nesse intervalo. */
const ESPERA_PINTURA_NO_TOQUE_MS = 250;
const TOLERANCIA_PINTURA_NO_TOQUE_PX = 8;

type Horarios = ReadonlyMap<string, SlotGrade>;

/** Os horários da semana de um professor, que se pintam com um dos três estados. */
export function Disponibilidade({
  professor,
  projeto,
  aulasAtribuidas,
}: {
  professor: Professor;
  projeto: ProjetoGrade;
  aulasAtribuidas: number;
}) {
  const { turnos } = projeto.calendario;
  const dias = diasEmOrdem(projeto.calendario);
  const toque = useMidia("(pointer: coarse)");
  const tambemToque = useMidia("(any-pointer: coarse)");
  const gradeRef = useRef<HTMLDivElement>(null);
  const [pincel, setPincel] = useState<StatusDisponibilidade>("indisponivel");
  /** O que o traço em curso já pintou; `null` fora de um traço. A cópia no estado é a que aparece na tela. */
  const tracoRef = useRef<Horarios | null>(null);
  const [traco, setTraco] = useState<Horarios | null>(null);
  /** Onde o mouse ou a caneta desceu. O traço só começa no primeiro movimento; o clique pinta uma célula. */
  const origemRef = useRef<{ x: number; y: number } | null>(null);

  const colunas = turnos.flatMap((turno) => turno.tempos.map((tempo) => ({ turno, tempo })));
  const horarios: Horarios = new Map(
    dias
      .flatMap((dia) => colunas.map(({ turno, tempo }) => ({ dia, idTurno: turno.id, indiceTempo: tempo.indice })))
      .map((horario) => [chaveSlot(horario), horario]),
  );
  const salvos = new Map(professor.disponibilidade.map((item) => [chaveSlot(item), item.status]));
  const statusDe = (chave: string) => (traco?.has(chave) ? pincel : (salvos.get(chave) ?? "disponivel"));
  const livres = [...horarios.keys()].filter((chave) => statusDe(chave) !== "indisponivel").length;
  const saldo = livres - aulasAtribuidas;

  const pintar = (alvos: Iterable<SlotGrade>) => {
    const mudam = [...alvos].filter((horario) => (salvos.get(chaveSlot(horario)) ?? "disponivel") !== pincel);
    if (mudam.length === 0) return;
    gravar(({ entidades }) =>
      marcarDisponibilidade(entidades.professores.find(({ id }) => id === professor.id)!, mudam, pincel),
    );
  };
  const pintarOnde = (condicao: (horario: SlotGrade) => boolean) => pintar([...horarios.values()].filter(condicao));

  const continuarTraco = (x: number, y: number) => {
    const chave = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-celula-disponibilidade]")?.dataset.celulaDisponibilidade;
    const horario = chave && horarios.get(chave);
    if (!horario || !tracoRef.current || statusDe(chave) === pincel) return;
    tracoRef.current = new Map(tracoRef.current).set(chave, horario);
    setTraco(tracoRef.current);
  };
  const iniciarTraco = (x: number, y: number) => {
    tracoRef.current = new Map();
    continuarTraco(x, y);
  };
  /** Encerra o traço e devolve o que ele pintou. A grade volta a mostrar o que está salvo. */
  const encerrarTraco = (): SlotGrade[] => {
    const pintados = [...(tracoRef.current?.values() ?? [])];
    tracoRef.current = null;
    setTraco(null);
    return pintados;
  };

  const aoSegurarNaGrade = useEffectEvent(iniciarTraco);
  const aoArrastarNaGrade = useEffectEvent(continuarTraco);
  const aoSoltarNaGrade = useEffectEvent(() => pintar(encerrarTraco()));

  // No toque, arrastar rola a grade e a gaveta; segurar por um instante e arrastar pinta. Os eventos
  // são nativos porque só um `touchmove` não passivo consegue conter a rolagem durante o traço.
  useEffect(() => {
    const grade = gradeRef.current;
    if (!grade) return;
    let espera: number | undefined;
    let origem = { x: 0, y: 0 };

    const cancelarEspera = () => {
      window.clearTimeout(espera);
      espera = undefined;
    };
    const aoTocar = (evento: TouchEvent) => {
      cancelarEspera();
      aoSoltarNaGrade();
      // Em tablets a caneta também gera toques, e então segue este caminho, não o do mouse.
      origemRef.current = null;
      const toqueInicial = evento.touches[0];
      const naCelula = (evento.target as Element).closest("[data-celula-disponibilidade]");
      if (evento.touches.length !== 1 || !toqueInicial || !naCelula) return;
      origem = { x: toqueInicial.clientX, y: toqueInicial.clientY };
      espera = window.setTimeout(() => {
        espera = undefined;
        aoSegurarNaGrade(origem.x, origem.y);
      }, ESPERA_PINTURA_NO_TOQUE_MS);
    };
    const aoMover = (evento: TouchEvent) => {
      const dedo = evento.touches[0];
      if (!dedo) return;
      if (tracoRef.current) {
        evento.preventDefault();
        aoArrastarNaGrade(dedo.clientX, dedo.clientY);
      } else if (
        Math.hypot(dedo.clientX - origem.x, dedo.clientY - origem.y) > TOLERANCIA_PINTURA_NO_TOQUE_PX
      ) {
        cancelarEspera();
      }
    };
    const aoSoltar = (evento: TouchEvent) => {
      cancelarEspera();
      if (!tracoRef.current) return;
      evento.preventDefault();
      aoSoltarNaGrade();
    };
    const aoCancelar = () => {
      cancelarEspera();
      aoSoltarNaGrade();
    };
    // Segurar o dedo abre o menu de contexto em alguns navegadores e interromperia o traço.
    const aoAbrirMenu = (evento: Event) => {
      if (tracoRef.current) evento.preventDefault();
    };

    grade.addEventListener("touchstart", aoTocar, { passive: true });
    grade.addEventListener("touchmove", aoMover, { passive: false });
    grade.addEventListener("touchend", aoSoltar);
    grade.addEventListener("touchcancel", aoCancelar);
    grade.addEventListener("contextmenu", aoAbrirMenu);
    return () => {
      cancelarEspera();
      grade.removeEventListener("touchstart", aoTocar);
      grade.removeEventListener("touchmove", aoMover);
      grade.removeEventListener("touchend", aoSoltar);
      grade.removeEventListener("touchcancel", aoCancelar);
      grade.removeEventListener("contextmenu", aoAbrirMenu);
    };
  }, []);

  const cabecalho = (rotulo: string, aoPintar: () => void) => (
    <button
      type="button"
      onClick={aoPintar}
      aria-label={`Marcar ${rotulo} como ${STATUS[pincel].rotulo}`}
      className="min-h-8 w-full px-2 font-semibold hover:bg-secundaria focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco toque:min-h-10"
    >
      {rotulo}
    </button>
  );

  return (
    <section aria-labelledby="titulo-disponibilidade" className="rounded-lg border border-borda bg-painel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-3 py-2.5">
        <h2 id="titulo-disponibilidade" className="text-sm font-semibold text-tinta">
          Disponibilidade
        </h2>
        <div className="grid w-full grid-cols-3 gap-1.5 sm:w-auto" role="group" aria-label="Pincel de disponibilidade">
          {(Object.keys(STATUS) as StatusDisponibilidade[]).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={pincel === status}
              onClick={() => setPincel(status)}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-borda-controle bg-painel px-1.5 text-xs text-tinta-secundaria hover:bg-secundaria aria-pressed:border-marca aria-pressed:bg-marca-tinta aria-pressed:font-semibold aria-pressed:text-marca-texto focus-visible:outline-2 focus-visible:outline-foco toque:min-h-11 max-sm:flex-col max-sm:gap-0.5 max-sm:py-1 sm:px-3.5"
            >
              <IconeStatus status={status} />
              {STATUS[status].rotulo}
            </button>
          ))}
        </div>
        <p className="w-full text-xs text-tinta-secundaria">
          {toque ? "Toque para pintar, ou segure e arraste." : "Clique ou arraste para pintar."}
          {!toque && tambemToque ? " Com o dedo, segure antes de arrastar." : null} O nome do dia ou do turno pinta todos
          os horários dele.
        </p>
      </div>

      <div
        ref={gradeRef}
        data-base-ui-swipe-ignore=""
        className="rolagem-fina max-w-full select-none overflow-x-auto p-2 [-webkit-touch-callout:none]"
      >
        <table className="w-max border-collapse text-xs" aria-label={`Disponibilidade de ${professor.nome}`}>
          <thead className="text-tinta-secundaria">
            <tr>
              <th rowSpan={2} scope="col" className="sticky left-0 z-10 border border-borda bg-papel px-2 text-left font-semibold">
                Dia
              </th>
              {turnos.map((turno) => (
                <th key={turno.id} scope="colgroup" colSpan={turno.tempos.length} className="border border-borda bg-papel">
                  {cabecalho(turno.nome, () => pintarOnde((horario) => horario.idTurno === turno.id))}
                </th>
              ))}
            </tr>
            <tr>
              {colunas.map(({ turno, tempo }) => (
                <th
                  key={`${turno.id}-${tempo.indice}`}
                  scope="col"
                  className="min-w-9 border border-borda bg-papel px-1 py-1 text-center font-medium tabular-nums text-tinta-auxiliar"
                  title={`${turno.nome} · ${tempo.rotulo}`}
                >
                  {tempo.indice + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dias.map((dia) => (
              <tr key={dia}>
                <th scope="row" className="sticky left-0 z-10 border border-borda bg-painel text-tinta">
                  {cabecalho(nomeDiaSemana(dia), () => pintarOnde((horario) => horario.dia === dia))}
                </th>
                {colunas.map(({ turno, tempo }) => {
                  const horario = { dia, idTurno: turno.id, indiceTempo: tempo.indice };
                  const chave = chaveSlot(horario);
                  const status = statusDe(chave);
                  return (
                    <td key={chave} className="border border-borda p-0.5">
                      <button
                        type="button"
                        data-celula-disponibilidade={chave}
                        aria-label={`${nomeDiaSemana(dia)}, ${turno.nome}, ${tempo.rotulo}: ${STATUS[status].rotulo}. Pincel atual: ${STATUS[pincel].rotulo}.`}
                        className={cn(
                          "flex size-8 touch-manipulation items-center justify-center rounded-sm border focus-visible:outline-2 focus-visible:outline-foco toque:size-10",
                          STATUS[status].cores,
                        )}
                        onPointerDown={(evento) => {
                          if (evento.pointerType === "touch" || evento.button !== 0) return;
                          evento.preventDefault();
                          evento.currentTarget.setPointerCapture?.(evento.pointerId);
                          origemRef.current = { x: evento.clientX, y: evento.clientY };
                        }}
                        onPointerMove={(evento) => {
                          const origem = origemRef.current;
                          if (!origem) return;
                          if (!tracoRef.current) iniciarTraco(origem.x, origem.y);
                          continuarTraco(evento.clientX, evento.clientY);
                        }}
                        onPointerUp={() => {
                          if (!origemRef.current) return;
                          origemRef.current = null;
                          pintar(encerrarTraco());
                        }}
                        onPointerCancel={() => {
                          // O navegador tomou o gesto da caneta para rolar: nada do que passou é traço.
                          if (!origemRef.current) return;
                          origemRef.current = null;
                          encerrarTraco();
                        }}
                        onClick={() => pintar([horario])}
                      >
                        <IconeStatus status={status} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p
        role="status"
        className={cn(
          "border-t border-borda px-3 py-2.5 text-xs tabular-nums text-tinta-secundaria",
          saldo < 0 && "font-medium text-erro-texto",
          saldo === 0 && aulasAtribuidas > 0 && "font-medium text-atencao-texto",
        )}
      >
        {contar(aulasAtribuidas, "aula", "aulas")} para {contar(livres, "horário livre", "horários livres")}
        {saldo < 0 ? `. Libere ${-saldo} ou reduza a carga na matriz.` : null}
      </p>
    </section>
  );
}
