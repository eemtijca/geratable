"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Ban,
  Check,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Gaveta } from "../ui/gaveta";
import { Campo, Entrada } from "../ui/entrada";
import { Etiqueta } from "../ui/etiqueta";
import { useMidia, useTelaEstreita } from "../ui/midia";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Professor } from "../../contratos/entidades";
import {
  bloquearDiaProfessor,
  definirDisponibilidade,
  inverterDisponibilidadeProfessor,
  liberarTurnoProfessor,
  type AlteracaoDisponibilidade,
} from "../../dominio/operacoes";
import { calcularProntidao } from "../../dominio/prontidao";
import { gerarId, nomeDiaSemana, normalizarTexto } from "../../dominio/utilidades";

type StatusDisponibilidade = "disponivel" | "indisponivel" | "preferencial";

const ROTULO_STATUS: Record<StatusDisponibilidade, string> = {
  disponivel: "Disponível",
  indisponivel: "Indisponível",
  preferencial: "Preferencial",
};

function chaveCelula(dia: number, idTurno: string, indice: number): string {
  return `${dia}|${idTurno}|${indice}`;
}

function montarMapa(professor: Professor, projeto: ProjetoGrade): Map<string, StatusDisponibilidade> {
  const mapa = new Map<string, StatusDisponibilidade>();
  for (const dia of projeto.calendario.diasLetivos) {
    for (const turno of projeto.calendario.turnos) {
      for (const tempo of turno.tempos) {
        mapa.set(chaveCelula(dia, turno.id, tempo.indice), "disponivel");
      }
    }
  }
  for (const item of professor.disponibilidade) {
    mapa.set(chaveCelula(item.dia, item.idTurno, item.indiceTempo), item.status);
  }
  return mapa;
}

const ICONE_STATUS = { indisponivel: Ban, preferencial: Star, disponivel: Check } as const;

/**
 * O ícone nunca é o alvo do toque: pintar troca o ícone, e um alvo removido do documento deixaria
 * de repassar à grade o resto do traço.
 */
function IconeStatus({ status, tamanho = 13 }: { status: StatusDisponibilidade; tamanho?: number }) {
  const Icone = ICONE_STATUS[status];
  return <Icone aria-hidden="true" size={tamanho} className="pointer-events-none" />;
}

function carregarAlteracoesDeMapa(mapa: Map<string, StatusDisponibilidade>): AlteracaoDisponibilidade[] {
  const alteracoes: AlteracaoDisponibilidade[] = [];
  for (const [chave, status] of mapa) {
    const [dia, idTurno, indice] = chave.split("|");
    alteracoes.push({
      dia: Number(dia),
      idTurno: idTurno!,
      indiceTempo: Number(indice),
      status,
    });
  }
  return alteracoes;
}

/** Tempo de dedo parado que separa pintar de rolar, e o quanto ele pode tremer nesse intervalo. */
const ESPERA_PINTURA_NO_TOQUE_MS = 250;
const TOLERANCIA_PINTURA_NO_TOQUE_PX = 8;

function chaveParametrosProfessor(professor: Professor): string {
  return [
    professor.id,
    professor.nome,
    professor.disciplinasHabilitadas.join(","),
    professor.cargaSemanalMinima,
    professor.cargaSemanalMaxima,
    professor.maximoAulasDiarias,
    professor.maximoAulasConsecutivas,
    professor.maximoDiasTrabalho,
  ].join("|");
}

/** Edição de um professor. Devolve o motivo quando ela é recusada. */
type AtualizarProfessor = (copia: ProjetoGrade, mensagem?: string) => string | null;

function GradeDisponibilidade({
  professor,
  projeto,
  aulasAtribuidas,
  pincel,
  aoMudarPincel,
  aoAtualizar,
}: {
  professor: Professor;
  projeto: ProjetoGrade;
  aulasAtribuidas: number;
  pincel: StatusDisponibilidade;
  aoMudarPincel: (pincel: StatusDisponibilidade) => void;
  aoAtualizar: AtualizarProfessor;
}) {
  const [erroDisponibilidade, setErroDisponibilidade] = useState<string | null>(null);
  const toque = useMidia("(pointer: coarse)");
  const tambemToque = useMidia("(any-pointer: coarse)");
  const gradeRef = useRef<HTMLDivElement>(null);
  const mapaDerivado = useMemo(() => montarMapa(professor, projeto), [professor, projeto]);
  const [mapaLocal, setMapaLocal] = useState<Map<string, StatusDisponibilidade> | null>(null);
  const mapaStatus = mapaLocal ?? mapaDerivado;
  const mapaRef = useRef(mapaStatus);
  const pintandoRef = useRef(false);
  const alterouRef = useRef(false);
  /** Onde o mouse ou a caneta desceu. O traço só começa no primeiro movimento; o clique pinta uma célula. */
  const origemRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    mapaRef.current = mapaStatus;
  }, [mapaStatus]);

  const colunas = useMemo(
    () =>
      projeto.calendario.turnos.flatMap((turno) =>
        turno.tempos.map((tempo) => ({
          idTurno: turno.id,
          nomeTurno: turno.nome,
          indice: tempo.indice,
          rotulo: tempo.rotulo,
        })),
      ),
    [projeto.calendario.turnos],
  );

  const disponiveis = useMemo(() => {
    let total = 0;
    for (const status of mapaStatus.values()) if (status !== "indisponivel") total++;
    return total;
  }, [mapaStatus]);
  const saldo = disponiveis - aulasAtribuidas;
  const estadoSaldo = saldo < 0 ? "vermelho" : saldo === 0 ? "ambar" : "verde";
  const percentualBarra =
    disponiveis > 0 ? Math.min(100, Math.max(0, (Math.max(0, saldo) / disponiveis) * 100)) : 0;

  const aplicarCelulas = (alteracoes: AlteracaoDisponibilidade[]) => {
    if (alteracoes.length === 0) return;
    const novo = new Map(mapaRef.current);
    for (const alt of alteracoes) {
      novo.set(chaveCelula(alt.dia, alt.idTurno, alt.indiceTempo), alt.status);
    }
    mapaRef.current = novo;
    alterouRef.current = true;
    setMapaLocal(novo);
  };

  /** Encerra o traço, e a grade volta a mostrar o que está salvo. Devolve se alguma célula foi pintada. */
  const encerrarTraco = (): boolean => {
    const pintou = alterouRef.current;
    pintandoRef.current = false;
    alterouRef.current = false;
    setMapaLocal(null);
    return pintou;
  };

  const gravarDisponibilidade = (montarCopia: () => ProjetoGrade) => {
    try {
      setErroDisponibilidade(aoAtualizar(montarCopia()));
    } catch (e) {
      setErroDisponibilidade(e instanceof Error ? e.message : "Falha ao salvar disponibilidade.");
    }
  };

  const finalizarPintura = () => {
    if (!pintandoRef.current || !encerrarTraco()) return;
    gravarDisponibilidade(() =>
      definirDisponibilidade(projeto, professor.id, carregarAlteracoesDeMapa(mapaRef.current)),
    );
  };

  const pintarPorElemento = (clientX: number, clientY: number) => {
    if (typeof document === "undefined") return;
    const elemento = document.elementFromPoint(clientX, clientY);
    const alvo = elemento?.closest<HTMLElement>("[data-celula-disponibilidade]");
    if (!alvo) return;
    const dia = Number(alvo.dataset.dia);
    const idTurno = alvo.dataset.turno ?? "";
    const indice = Number(alvo.dataset.indice);
    if (!Number.isFinite(dia) || !idTurno || !Number.isFinite(indice)) return;
    if (mapaRef.current.get(chaveCelula(dia, idTurno, indice)) !== pincel) {
      aplicarCelulas([{ dia, idTurno, indiceTempo: indice, status: pincel }]);
    }
  };

  const iniciarPintura = (clientX: number, clientY: number) => {
    pintandoRef.current = true;
    alterouRef.current = false;
    pintarPorElemento(clientX, clientY);
  };

  /** Toque curto, clique ou teclado: pinta uma célula. Depois de um traço ela já está pintada. */
  const pintarCelula = (dia: number, idTurno: string, indiceTempo: number) => {
    if (mapaRef.current.get(chaveCelula(dia, idTurno, indiceTempo)) === pincel) return;
    pintandoRef.current = true;
    aplicarCelulas([{ dia, idTurno, indiceTempo, status: pincel }]);
    finalizarPintura();
  };

  const aoSegurarNaGrade = useEffectEvent(iniciarPintura);
  const aoArrastarNaGrade = useEffectEvent(pintarPorElemento);
  const aoSoltarNaGrade = useEffectEvent(finalizarPintura);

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
      if (pintandoRef.current) {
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
      if (!pintandoRef.current) return;
      evento.preventDefault();
      aoSoltarNaGrade();
    };
    const aoCancelar = () => {
      cancelarEspera();
      aoSoltarNaGrade();
    };
    // Segurar o dedo abre o menu de contexto em alguns navegadores e interromperia o traço.
    const aoAbrirMenu = (evento: Event) => {
      if (pintandoRef.current) evento.preventDefault();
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

  const acaoAtalho = (tipo: "bloquear-dia" | "liberar-turno" | "inverter", valor = "") => {
    encerrarTraco();
    gravarDisponibilidade(() => {
      if (tipo === "bloquear-dia") return bloquearDiaProfessor(projeto, professor.id, Number(valor));
      if (tipo === "liberar-turno") return liberarTurnoProfessor(projeto, professor.id, valor);
      return inverterDisponibilidadeProfessor(projeto, professor.id);
    });
  };

  const turnosComTempos = projeto.calendario.turnos;

  return (
    <section aria-labelledby="titulo-disponibilidade" className="rounded-lg border border-borda bg-painel">
      <div className="border-b border-borda px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="titulo-disponibilidade" className="text-sm font-semibold text-tinta">
            Grade pintável de disponibilidade
          </h3>
          <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center" role="group" aria-label="Pincel de disponibilidade">
            {(Object.keys(ROTULO_STATUS) as StatusDisponibilidade[]).map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={pincel === status}
                onClick={() => aoMudarPincel(status)}
                className={
                  pincel === status
                    ? "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-marca bg-marca-tinta px-1.5 text-xs font-semibold text-marca-texto focus-visible:outline-2 focus-visible:outline-foco toque:min-h-11 max-sm:flex-col max-sm:gap-0.5 max-sm:py-1 sm:px-3.5"
                    : "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-borda-controle bg-painel px-1.5 text-xs text-tinta-secundaria hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-foco toque:min-h-11 max-sm:flex-col max-sm:gap-0.5 max-sm:py-1 sm:px-3.5"
                }
              >
                <IconeStatus status={status} />
                {ROTULO_STATUS[status]}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1.5 text-xs text-tinta-secundaria">
          {toque
            ? "Toque em uma célula para pintar ou segure por um instante e arraste para pintar várias. Arrastar sem segurar rola a grade."
            : `Clique em uma célula ou arraste para pintar várias.${tambemToque ? " Com o dedo, segure por um instante antes de arrastar." : ""}`}{" "}
          O traço inteiro é desfeito em uma única ação.
        </p>
        {erroDisponibilidade ? (
          <p role="alert" className="mt-1.5 text-xs font-medium text-erro-texto">
            {erroDisponibilidade}
          </p>
        ) : null}
      </div>

      <div className="rolagem-fina flex items-center gap-2 overflow-x-auto border-b border-borda bg-papel px-3 py-2 *:shrink-0 sm:flex-wrap">
        <span className="text-xs font-semibold text-tinta-secundaria">Atalhos:</span>
        {projeto.calendario.diasLetivos.map((dia) => (
          <Botao
            key={dia}
            tamanho="sm"
            variante="secundario"
            onClick={() => acaoAtalho("bloquear-dia", String(dia))}
            title={`Bloquear todo o dia de ${nomeDiaSemana(dia)}`}
          >
            <Ban aria-hidden="true" size={13} />
            Bloquear {nomeDiaSemana(dia)}
          </Botao>
        ))}
        {turnosComTempos.map((turno) => (
          <Botao
            key={turno.id}
            tamanho="sm"
            variante="secundario"
            onClick={() => acaoAtalho("liberar-turno", turno.id)}
            title={`Liberar todas as células do turno ${turno.nome}`}
          >
            <RotateCcw aria-hidden="true" size={13} />
            Liberar {turno.nome}
          </Botao>
        ))}
        <Botao tamanho="sm" variante="secundario" onClick={() => acaoAtalho("inverter")}>
          <Undo2 aria-hidden="true" size={13} />
          Inverter
        </Botao>
      </div>

      <div
        ref={gradeRef}
        data-base-ui-swipe-ignore=""
        className="rolagem-fina max-w-full select-none overflow-x-auto p-2 [-webkit-touch-callout:none]"
      >
        <table className="w-max border-collapse text-xs" aria-label={`Disponibilidade de ${professor.nome}`}>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 border border-borda bg-papel px-2 py-1.5 text-left font-semibold text-tinta-secundaria">
                Dia
              </th>
              {turnosComTempos.map((turno) => (
                <th
                  key={turno.id}
                  scope="colgroup"
                  colSpan={turno.tempos.length}
                  className="border border-borda bg-papel px-2 py-1 text-center font-semibold text-tinta-secundaria"
                >
                  {turno.nome}
                </th>
              ))}
            </tr>
            <tr>
              <th scope="col" className="sticky left-0 z-10 border border-borda bg-papel px-2 py-1">
                <span className="sr-only">Dia letivo</span>
              </th>
              {colunas.map((col) => (
                <th
                  key={`${col.idTurno}-${col.indice}`}
                  scope="col"
                  className="min-w-9 border border-borda bg-papel px-1 py-1 text-center font-medium tabular-nums text-tinta-auxiliar"
                  title={`${col.nomeTurno} · ${col.rotulo}`}
                >
                  {col.indice + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {projeto.calendario.diasLetivos.map((dia) => (
              <tr key={dia}>
                <th scope="row" className="sticky left-0 z-10 border border-borda bg-painel px-2 py-1 text-left font-semibold text-tinta">
                  {nomeDiaSemana(dia)}
                </th>
                {colunas.map((col) => {
                  const chave = chaveCelula(dia, col.idTurno, col.indice);
                  const status = mapaStatus.get(chave) ?? "disponivel";
                  return (
                    <td key={chave} className="border border-borda p-0.5 text-center">
                      <button
                        type="button"
                        data-celula-disponibilidade=""
                        data-dia={dia}
                        data-turno={col.idTurno}
                        data-indice={col.indice}
                        aria-label={`${nomeDiaSemana(dia)}, ${col.nomeTurno}, ${col.rotulo}: ${ROTULO_STATUS[status]}. Pincel atual: ${ROTULO_STATUS[pincel]}.`}
                        className={
                          status === "indisponivel"
                            ? "flex h-8 w-8 touch-manipulation items-center justify-center rounded-sm border border-erro-texto/40 bg-erro-fundo text-erro-texto toque:h-10 toque:w-10 focus-visible:outline-2 focus-visible:outline-foco"
                            : status === "preferencial"
                              ? "flex h-8 w-8 touch-manipulation items-center justify-center rounded-sm border border-atencao-texto/40 bg-atencao-fundo text-atencao-texto toque:h-10 toque:w-10 focus-visible:outline-2 focus-visible:outline-foco"
                              : "flex h-8 w-8 touch-manipulation items-center justify-center rounded-sm border border-borda bg-painel text-valido-texto toque:h-10 toque:w-10 focus-visible:outline-2 focus-visible:outline-foco"
                        }
                        onPointerDown={(evento) => {
                          if (evento.pointerType === "touch" || evento.button !== 0) return;
                          evento.preventDefault();
                          evento.currentTarget.setPointerCapture?.(evento.pointerId);
                          origemRef.current = { x: evento.clientX, y: evento.clientY };
                        }}
                        onPointerMove={(evento) => {
                          const origem = origemRef.current;
                          if (!origem) return;
                          if (!pintandoRef.current) iniciarPintura(origem.x, origem.y);
                          pintarPorElemento(evento.clientX, evento.clientY);
                        }}
                        onPointerUp={() => {
                          if (!origemRef.current) return;
                          origemRef.current = null;
                          finalizarPintura();
                        }}
                        onPointerCancel={() => {
                          // O navegador tomou o gesto da caneta para rolar: nada do que passou é traço.
                          if (!origemRef.current) return;
                          origemRef.current = null;
                          encerrarTraco();
                        }}
                        onClick={() => pintarCelula(dia, col.idTurno, col.indice)}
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

      <div className="border-t border-borda px-3 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-tinta-secundaria">
            Saldo de folga:{" "}
            <span
              className={
                estadoSaldo === "vermelho"
                  ? "text-erro-texto"
                  : estadoSaldo === "ambar"
                    ? "text-atencao-texto"
                    : "text-valido-texto"
              }
            >
              {saldo} horário(s)
            </span>
          </span>
          <span aria-live="polite" className="tabular-nums text-tinta-secundaria">
            {disponiveis} disponíveis − {aulasAtribuidas} aulas atribuídas
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Saldo de folga de horários do professor"
          aria-valuemin={0}
          aria-valuemax={disponiveis}
          aria-valuenow={Math.max(0, saldo)}
          className="mt-1.5 h-2 overflow-hidden rounded-sm bg-secundaria"
        >
          <div
            className={
              estadoSaldo === "vermelho"
                ? "h-full bg-erro-texto"
                : estadoSaldo === "ambar"
                  ? "h-full bg-atencao-texto"
                  : "h-full bg-valido-texto"
            }
            style={{ width: `${percentualBarra}%` }}
          />
        </div>
        {saldo < 0 ? (
          <p role="alert" className="mt-1 text-xs font-medium text-erro-texto">
            Os horários livres estão abaixo das aulas atribuídas. Ajuste a disponibilidade ou reduza
            a carga na matriz curricular.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function DetalheProfessor({
  professor,
  projeto,
  aulasAtribuidas,
  aoAtualizar,
  gaveta,
}: {
  professor: Professor;
  projeto: ProjetoGrade;
  aulasAtribuidas: number;
  aoAtualizar: AtualizarProfessor;
  /** Presente em telas onde não cabem lista e detalhe lado a lado. */
  gaveta: { aberta: boolean; aoFechar: () => void; aviso: ReactNode } | null;
}) {
  const [pincel, setPincel] = useState<StatusDisponibilidade>("indisponivel");
  const [nome, setNome] = useState(professor.nome);
  const [habilitadas, setHabilitadas] = useState<string[]>([...professor.disciplinasHabilitadas]);
  const [minima, setMinima] = useState(String(professor.cargaSemanalMinima));
  const [maxima, setMaxima] = useState(String(professor.cargaSemanalMaxima));
  const [maxDiarias, setMaxDiarias] = useState(String(professor.maximoAulasDiarias));
  const [maxConsec, setMaxConsec] = useState(String(professor.maximoAulasConsecutivas));
  const [maxDias, setMaxDias] = useState(String(professor.maximoDiasTrabalho));
  const [erroForm, setErroForm] = useState<string | null>(null);

  const mostrarSalvo = () => {
    setErroForm(null);
    setNome(professor.nome);
    setHabilitadas([...professor.disciplinasHabilitadas]);
    setMinima(String(professor.cargaSemanalMinima));
    setMaxima(String(professor.cargaSemanalMaxima));
    setMaxDiarias(String(professor.maximoAulasDiarias));
    setMaxConsec(String(professor.maximoAulasConsecutivas));
    setMaxDias(String(professor.maximoDiasTrabalho));
  };

  // Acompanha desfazer/refazer sem recriar o painel, o que derrubaria o foco e a rolagem.
  const salvo = chaveParametrosProfessor(professor);
  const [salvoAnterior, setSalvoAnterior] = useState(salvo);
  if (salvo !== salvoAnterior) {
    setSalvoAnterior(salvo);
    mostrarSalvo();
  }

  const salvarParametros = () => {
    const nMin = Number(minima);
    const nMax = Number(maxima);
    const nDia = Number(maxDiarias);
    const nConsec = Number(maxConsec);
    const nDias = Number(maxDias);
    if (!nome.trim()) return setErroForm("Informe o nome do professor.");
    if (habilitadas.length === 0) return setErroForm("Selecione ao menos uma disciplina habilitada.");
    if (![nMin, nMax, nDia, nConsec, nDias].every(Number.isInteger)) {
      return setErroForm("Use números inteiros nos parâmetros contratuais.");
    }
    if (nMin < 0 || nMax > 150 || nMax < nMin) return setErroForm("Carga semanal inválida.");
    if (nDia < 1 || nDia > 15) return setErroForm("Máximo de aulas diárias deve ficar entre 1 e 15.");
    if (nConsec < 1 || nConsec > 15 || nConsec > nDia) {
      return setErroForm("Máximo de aulas consecutivas inválido.");
    }
    if (nDias < 1 || nDias > 7) return setErroForm("Máximo de dias de trabalho deve ficar entre 1 e 7.");
    const copia = structuredClone(projeto);
    const alvo = copia.entidades.professores.find((p) => p.id === professor.id);
    if (!alvo) return;
    alvo.nome = nome.trim();
    alvo.disciplinasHabilitadas = habilitadas;
    alvo.cargaSemanalMinima = nMin;
    alvo.cargaSemanalMaxima = nMax;
    alvo.maximoAulasDiarias = nDia;
    alvo.maximoAulasConsecutivas = nConsec;
    alvo.maximoDiasTrabalho = nDias;
    setErroForm(aoAtualizar(copia, "Parâmetros do professor atualizados."));
  };

  const conteudo = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-tinta">{professor.nome}</h2>
          <p className="text-xs text-tinta-secundaria">
            Matriz de disponibilidade e parâmetros contratuais
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Etiqueta variante="marca" className="tabular-nums">
            {aulasAtribuidas} / {professor.cargaSemanalMaxima} aulas
          </Etiqueta>
          <Etiqueta variante={professor.disponibilidade.length > 0 ? "info" : "valida"}>
            {professor.disponibilidade.length} exceção(ões)
          </Etiqueta>
        </div>
      </div>

      <GradeDisponibilidade
        professor={professor}
        projeto={projeto}
        aulasAtribuidas={aulasAtribuidas}
        pincel={pincel}
        aoMudarPincel={setPincel}
        aoAtualizar={aoAtualizar}
      />

      <section aria-labelledby="titulo-parametros" className="rounded-lg border border-borda bg-painel p-3">
        <h3 id="titulo-parametros" className="text-sm font-semibold text-tinta">
          Parâmetros contratuais
        </h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Campo id="prof-nome" rotulo="Nome" obrigatorio className="sm:col-span-2">
            <Entrada id="prof-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
          </Campo>
          <fieldset className="sm:col-span-2 xl:col-span-3">
            <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">
              Disciplinas habilitadas
            </legend>
            <div className="rolagem-fina flex max-h-40 flex-wrap gap-x-4 gap-y-1.5 overflow-y-auto rounded-md border border-borda p-2">
              {projeto.entidades.disciplinas.map((disciplina) => (
                <label key={disciplina.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta toque:min-h-11">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#008241]"
                    checked={habilitadas.includes(disciplina.id)}
                    onChange={(e) =>
                      setHabilitadas(
                        e.target.checked
                          ? [...habilitadas, disciplina.id]
                          : habilitadas.filter((id) => id !== disciplina.id),
                      )
                    }
                  />
                  {disciplina.nome}
                </label>
              ))}
            </div>
          </fieldset>
          <Campo id="prof-minima" rotulo="Carga semanal mínima" obrigatorio>
            <Entrada id="prof-minima" type="number" min={0} max={150} value={minima} onChange={(e) => setMinima(e.target.value)} />
          </Campo>
          <Campo id="prof-maxima" rotulo="Carga semanal máxima" obrigatorio>
            <Entrada id="prof-maxima" type="number" min={0} max={150} value={maxima} onChange={(e) => setMaxima(e.target.value)} />
          </Campo>
          <Campo id="prof-diarias" rotulo="Máximo de aulas diárias" obrigatorio>
            <Entrada id="prof-diarias" type="number" min={1} max={15} value={maxDiarias} onChange={(e) => setMaxDiarias(e.target.value)} />
          </Campo>
          <Campo id="prof-consec" rotulo="Máximo de aulas consecutivas" obrigatorio>
            <Entrada id="prof-consec" type="number" min={1} max={15} value={maxConsec} onChange={(e) => setMaxConsec(e.target.value)} />
          </Campo>
          <Campo id="prof-dias" rotulo="Máximo de dias de trabalho" obrigatorio>
            <Entrada id="prof-dias" type="number" min={1} max={7} value={maxDias} onChange={(e) => setMaxDias(e.target.value)} />
          </Campo>
          {erroForm ? (
            <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto sm:col-span-2 xl:col-span-3">
              {erroForm}
            </p>
          ) : null}
          <div className="flex items-end">
            <Botao variante="primario" onClick={salvarParametros}>
              Salvar parâmetros
            </Botao>
          </div>
        </div>
      </section>
    </div>
  );

  // A gaveta fica dentro do detalhe, e não em volta dele: ao girar o tablet só ela some, e o que ainda
  // não foi salvo continua na tela.
  if (!gaveta) return <div className="min-w-0">{conteudo}</div>;
  return (
    <Gaveta
      aberto={gaveta.aberta}
      aoMudarAberto={(aberto) => {
        if (aberto) return;
        mostrarSalvo();
        gaveta.aoFechar();
      }}
      titulo={professor.nome}
      descricao="Disponibilidade e parâmetros contratuais"
    >
      {conteudo}
      {gaveta.aviso}
    </Gaveta>
  );
}

export function TelaProfessores() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const [busca, setBusca] = useState("");
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [dialogoNovo, setDialogoNovo] = useState(false);
  const [novoNome, setNovoNome] = useState("");
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();
  const telaEstreita = useTelaEstreita();

  const prontidao = useMemo(() => (projeto ? calcularProntidao(projeto) : null), [projeto]);
  const professores = useMemo(() => {
    if (!projeto) return [];
    const termo = normalizarTexto(busca);
    return projeto.entidades.professores.filter((p) => !termo || normalizarTexto(p.nome).includes(termo));
  }, [projeto, busca]);

  const professorDestaque = useInterfaceGrade((s) => s.professorDestaqueDisponibilidade);
  const professorDestaqueValido =
    professorDestaque && projeto?.entidades.professores.some((p) => p.id === professorDestaque)
      ? professorDestaque
      : null;

  const selecionado = useMemo(() => {
    if (!projeto) return null;
    const idAlvo = professorDestaqueValido ?? selecionadoId;
    return (
      projeto.entidades.professores.find((p) => p.id === idAlvo) ??
      projeto.entidades.professores[0] ??
      null
    );
  }, [projeto, selecionadoId, professorDestaqueValido]);

  if (!projeto || !prontidao) return null;
  const gavetaAbertaEfetiva = telaEstreita && (gavetaAberta || professorDestaqueValido !== null);

  const saldoPorId = new Map(prontidao.professores.map((p) => [p.idProfessor, p]));

  const selecionar = (id: string) => {
    useInterfaceGrade.getState().definirProfessorDestaqueDisponibilidade(null);
    setSelecionadoId(id);
    if (telaEstreita) setGavetaAberta(true);
  };

  const criarProfessor = () => {
    const nomeLimpo = novoNome.trim();
    if (!nomeLimpo) return setErroNovo("Informe o nome do professor.");
    const primeiraDisciplina = projeto.entidades.disciplinas[0];
    if (!primeiraDisciplina) return setErroNovo("Cadastre uma disciplina antes de criar professores.");
    if (projeto.entidades.professores.length >= 150) return setErroNovo("Máximo de 150 professores atingido.");
    const copia = structuredClone(projeto);
    const id = gerarId(`prof_${nomeLimpo}`, copia.entidades.professores.map((p) => p.id));
    copia.entidades.professores.push({
      id,
      nome: nomeLimpo,
      disciplinasHabilitadas: [primeiraDisciplina.id],
      cargaSemanalMinima: 0,
      cargaSemanalMaxima: 20,
      maximoAulasDiarias: 5,
      maximoAulasConsecutivas: 5,
      maximoDiasTrabalho: 5,
      disponibilidade: [],
    });
    const motivo = tentarGravar(
      copia,
      "Professor cadastrado. Confira disciplinas habilitadas, disponibilidade e limites.",
    );
    setErroNovo(motivo);
    if (motivo) return;
    setNovoNome("");
    setDialogoNovo(false);
    selecionar(id);
  };

  const excluirProfessor = (professor: Professor) => {
    if (projeto.matrizCurricular.some((e) => e.idProfessores.includes(professor.id))) {
      avisar("erro", "Não é possível excluir o professor: ele está atribuído a eventos da matriz curricular.");
      return;
    }
    const copia = structuredClone(projeto);
    copia.entidades.professores = copia.entidades.professores.filter((p) => p.id !== professor.id);
    if (!gravar(copia, `Professor "${professor.nome}" excluído.`)) return;
    if (selecionadoId === professor.id || professorDestaqueValido === professor.id) {
      useInterfaceGrade.getState().definirProfessorDestaqueDisponibilidade(null);
      setSelecionadoId(copia.entidades.professores[0]?.id ?? null);
    }
  };

  const fecharGaveta = () => {
    setGavetaAberta(false);
    useInterfaceGrade.getState().definirProfessorDestaqueDisponibilidade(null);
  };

  const detalhe = selecionado ? (
    <DetalheProfessor
      key={selecionado.id}
      professor={selecionado}
      projeto={projeto}
      aulasAtribuidas={saldoPorId.get(selecionado.id)?.aulasAtribuidas ?? 0}
      aoAtualizar={tentarGravar}
      gaveta={telaEstreita ? { aberta: gavetaAbertaEfetiva, aoFechar: fecharGaveta, aviso } : null}
    />
  ) : telaEstreita ? null : (
    <div className="rounded-lg border border-dashed border-borda bg-painel p-6 text-center text-sm text-tinta-secundaria">
      Cadastre um professor para editar disponibilidade e parâmetros contratuais.
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Professores e disponibilidade"
        descricao="Cadastre docentes, habilitações e parâmetros contratuais. O saldo de folga considera os horários disponíveis e as aulas já atribuídas na matriz."
        acoes={
          <Botao
            variante="primario"
            onClick={() => {
              setErroNovo(null);
              setDialogoNovo(true);
            }}
          >
            <Plus aria-hidden="true" size={16} />
            Novo professor
          </Botao>
        }
      />

      {!gavetaAbertaEfetiva ? aviso : null}

      <div className="grid gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
        <section aria-labelledby="titulo-lista-professores" className="min-w-0 rounded-lg border border-borda bg-painel">
          <div className="border-b border-borda p-2.5">
            <label htmlFor="busca-professores" className="mb-1 block text-xs font-semibold text-tinta-secundaria">
              Buscar professor
            </label>
            <div className="relative">
              <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-tinta-auxiliar" />
              <Entrada
                id="busca-professores"
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Nome do docente"
                className="pl-8"
              />
            </div>
            <p className="mt-1 text-[11px] tabular-nums text-tinta-auxiliar">
              {professores.length} de {projeto.entidades.professores.length} professor(es)
            </p>
          </div>
          <h2 id="titulo-lista-professores" className="sr-only">
            Professores cadastrados
          </h2>
          {professores.length === 0 ? (
            <p className="p-4 text-xs text-tinta-secundaria">
              {busca ? "Nenhum professor encontrado." : "Nenhum professor cadastrado."}
            </p>
          ) : (
            <ul className="rolagem-fina divide-y divide-borda lg:max-h-[65dvh] lg:overflow-y-auto">
              {professores.map((professor) => {
                const saldo = saldoPorId.get(professor.id);
                const ativo = selecionado?.id === professor.id;
                return (
                  <li key={professor.id} className="flex items-stretch">
                    <button
                      type="button"
                      onClick={() => selecionar(professor.id)}
                      aria-current={ativo ? "true" : undefined}
                      className={
                        ativo
                          ? "min-w-0 flex-1 bg-marca-tinta px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
                          : "min-w-0 flex-1 px-3 py-2.5 text-left hover:bg-papel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
                      }
                    >
                      <span className="block truncate text-sm font-medium text-tinta">{professor.nome}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Etiqueta variante={saldo?.estado === "vermelho" ? "erro" : saldo?.estado === "ambar" ? "atencao" : "valida"} className="tabular-nums">
                          {saldo?.aulasAtribuidas ?? 0} / {professor.cargaSemanalMaxima} aulas
                        </Etiqueta>
                        <span
                          className={
                            saldo?.estado === "vermelho"
                              ? "text-[11px] font-medium tabular-nums text-erro-texto"
                              : saldo?.estado === "ambar"
                                ? "text-[11px] font-medium tabular-nums text-atencao-texto"
                                : "text-[11px] font-medium tabular-nums text-valido-texto"
                          }
                        >
                          folga {saldo?.saldoFolga ?? 0}
                        </span>
                      </span>
                    </button>
                    <BotaoDica
                      rotulo={`Excluir professor ${professor.nome}`}
                      tamanhoIcone="sm"
                      className="my-auto mr-1"
                      onClick={() => excluirProfessor(professor)}
                    >
                      <Trash2 aria-hidden="true" size={14} />
                    </BotaoDica>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {detalhe}
      </div>

      <Dialogo
        aberto={dialogoNovo}
        aoMudarAberto={setDialogoNovo}
        titulo="Novo professor"
        descricao="Depois de criar, edite as disciplinas habilitadas, a disponibilidade e os limites contratuais."
        largura="sm"
        erro={erroNovo}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDialogoNovo(false)}>
              Cancelar
            </Botao>
            <Botao variante="primario" onClick={criarProfessor}>
              Cadastrar professor
            </Botao>
          </>
        }
      >
        <Campo id="novo-prof-nome" rotulo="Nome do professor" obrigatorio>
          <Entrada
            id="novo-prof-nome"
            value={novoNome}
            maxLength={120}
            onChange={(e) => setNovoNome(e.target.value)}
            placeholder="Ex.: Maria Clara Almeida"
          />
        </Campo>
      </Dialogo>
    </div>
  );
}
