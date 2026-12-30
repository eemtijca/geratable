"use client";

import { Fragment, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { gravar, useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { avisar } from "../../estado/aviso";
import type { TempoTurno, Turno } from "../../contratos/calendario";
import {
  MAXIMO_TEMPOS,
  acrescentarTempo,
  montarTempos,
  mudarHorario,
  proporTurno,
  retirarUltimoTempo,
  terminaDepoisDaMeiaNoite,
} from "../../dominio/calendario";
import {
  contar,
  converterHoraParaMinutos,
  formatarMinutos,
  gerarId,
  nomeDiaSemana,
} from "../../dominio/utilidades";

const DIAS_BASE = [1, 2, 3, 4, 5, 6];
const COLUNAS = "grid grid-cols-[minmax(4rem,1fr)_repeat(2,minmax(5.5rem,7.5rem))] items-center gap-2";

export function TelaCalendario() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  /** Turno em edição, ou `null` para um novo. */
  const [editor, setEditor] = useState<{ turno: Turno | null } | null>(null);

  if (!projeto) return null;
  const { diasLetivos, turnos } = projeto.calendario;

  const alternarDia = (dia: number) => {
    const restantes = diasLetivos.filter((letivo) => letivo !== dia);
    if (restantes.length === 0) return avisar({ tipo: "erro", texto: "O calendário precisa de ao menos um dia letivo." });
    gravar((rascunho) => {
      rascunho.calendario.diasLetivos = diasLetivos.includes(dia)
        ? restantes
        : [...diasLetivos, dia].sort((a, b) => a - b);
    });
  };

  const trocarTempos = (turno: Turno, tempos: TempoTurno[]) =>
    gravar((rascunho) => {
      rascunho.calendario.turnos.find((item) => item.id === turno.id)!.tempos = tempos;
    });
  const tentarTempos = (turno: Turno, resultado: ReturnType<typeof acrescentarTempo>) => {
    if (resultado.ok) trocarTempos(turno, resultado.tempos);
    else avisar({ tipo: "erro", texto: resultado.motivo });
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Calendário e turnos"
        acoes={
          <Botao variante="primario" onClick={() => setEditor({ turno: null })}>
            <Plus aria-hidden="true" size={16} />
            Novo turno
          </Botao>
        }
      />

      <section aria-labelledby="titulo-dias" className="rounded-lg border border-borda bg-painel p-3">
        <h2 id="titulo-dias" className="text-sm font-semibold text-tinta">
          Dias letivos
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {[...new Set([...DIAS_BASE, ...diasLetivos])].map((dia) => (
            <label
              key={dia}
              className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-borda-controle px-3.5 py-1.5 text-sm has-[:checked]:border-marca has-[:checked]:bg-marca-tinta has-[:checked]:text-marca-texto"
            >
              <input
                type="checkbox"
                checked={diasLetivos.includes(dia)}
                onChange={() => alternarDia(dia)}
                className="size-4 accent-[#008241]"
              />
              <span className="font-medium">{nomeDiaSemana(dia)}</span>
            </label>
          ))}
        </div>
      </section>

      <section aria-labelledby="titulo-turnos" className="flex flex-col gap-3">
        <div>
          <h2 id="titulo-turnos" className="text-base font-semibold text-tinta">
            Turnos
          </h2>
          <p className="mt-0.5 text-xs text-tinta-secundaria">Mudar um horário leva junto os tempos seguintes.</p>
        </div>
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {turnos.map((turno) => (
            <section
              key={turno.id}
              aria-labelledby={`turno-${turno.id}`}
              className="overflow-hidden rounded-lg border border-borda bg-painel"
            >
              <h3 id={`turno-${turno.id}`} className="border-b border-borda text-sm font-semibold text-tinta">
                <button
                  type="button"
                  aria-label={`Editar turno ${turno.nome}`}
                  onClick={() => setEditor({ turno })}
                  className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left hover:bg-papel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                >
                  <span className="min-w-0 flex-1 truncate">{turno.nome}</span>
                  <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-tinta-auxiliar" />
                </button>
              </h3>
              <div className="flex flex-col gap-2 p-3">
                <div aria-hidden="true" className={`${COLUNAS} text-[11px] font-semibold text-tinta-auxiliar`}>
                  <span />
                  <span>Início</span>
                  <span>Fim</span>
                </div>
                {turno.tempos.map((tempo) => {
                  const campo = (nome: "inicioMinutos" | "fimMinutos", rotulo: string) => (
                    <CampoHora
                      rotulo={`${rotulo} do ${tempo.rotulo}`}
                      minutos={tempo[nome]}
                      aoMudar={(minutos) =>
                        tentarTempos(turno, mudarHorario(turno.tempos, tempo.indice, nome, minutos))
                      }
                    />
                  );
                  return (
                    <Fragment key={tempo.indice}>
                      <div className={COLUNAS}>
                        <span className="truncate text-sm text-tinta">{tempo.rotulo}</span>
                        {campo("inicioMinutos", "Início")}
                        {campo("fimMinutos", "Fim")}
                      </div>
                      {tempo.intervaloAposMinutos > 0 ? (
                        <p className="border-y border-dashed border-borda py-1 text-center text-xs text-tinta-secundaria">
                          Intervalo de {tempo.intervaloAposMinutos} min
                        </p>
                      ) : null}
                    </Fragment>
                  );
                })}
                <div className="flex flex-wrap gap-2 pt-1">
                  {turno.tempos.length < MAXIMO_TEMPOS ? (
                    <Botao tamanho="sm" onClick={() => tentarTempos(turno, acrescentarTempo(turno.tempos))}>
                      Adicionar tempo
                    </Botao>
                  ) : null}
                  {turno.tempos.length > 1 ? (
                    <Botao tamanho="sm" variante="discreto" onClick={() => trocarTempos(turno, retirarUltimoTempo(turno.tempos))}>
                      Remover o último
                    </Botao>
                  ) : null}
                </div>
              </div>
            </section>
          ))}
        </div>
      </section>

      {editor?.turno ? (
        <DialogoTurno
          projeto={projeto}
          turno={editor.turno}
          aoFechar={() => setEditor(null)}
        />
      ) : editor ? (
        <DialogoNovoTurno turnos={turnos} aoFechar={() => setEditor(null)} />
      ) : null}
    </div>
  );
}

/**
 * Hora que se grava ao sair do campo. Apagada ou recusada, volta ao valor que vale. Acompanha desfazer e
 * refazer sem ser recriada, porque recriá-la derrubaria o foco e, no celular, fecharia o teclado.
 */
function CampoHora({
  rotulo,
  minutos,
  aoMudar,
}: {
  rotulo: string;
  minutos: number;
  aoMudar: (minutos: number) => void;
}) {
  const [digitado, setDigitado] = useState<string | null>(null);
  return (
    <Entrada
      type="time"
      aria-label={rotulo}
      value={digitado ?? formatarMinutos(minutos % 1440)}
      onChange={(evento) => setDigitado(evento.target.value)}
      onBlur={() => {
        const novo = digitado === null ? null : converterHoraParaMinutos(digitado);
        if (novo !== null && novo !== minutos) aoMudar(novo);
        setDigitado(null);
      }}
      // No toque o campo inteiro já abre o relógio, e o ícone dele cortaria a hora em telas pequenas.
      className="px-2 tabular-nums toque:[&::-webkit-calendar-picker-indicator]:hidden"
    />
  );
}

/** Nomes do turno e dos tempos, e a exclusão. Os horários se mudam na própria página. */
function DialogoTurno({
  projeto,
  turno,
  aoFechar,
}: EditorProps & { turno: Turno }) {
  const [nome, setNome] = useState(turno.nome);
  const [rotulos, setRotulos] = useState(turno.tempos.map((tempo) => tempo.rotulo));
  const { erro, setErro, concluir } = useEdicaoNoDialogo(aoFechar);
  const turmas = projeto.entidades.turmas.filter((turma) => turma.idTurno === turno.id).length;

  const salvar = () => {
    if ([nome, ...rotulos].some((texto) => !texto.trim())) return setErro("Nenhum nome pode ficar vazio.");
    concluir((rascunho) => {
      const alvo = rascunho.calendario.turnos.find((item) => item.id === turno.id)!;
      alvo.nome = nome.trim();
      for (const tempo of alvo.tempos) tempo.rotulo = rotulos[tempo.indice]!.trim();
    });
  };
  const excluir = () => {
    if (turmas > 0) {
      return setErro(`${contar(turmas, "turma estuda", "turmas estudam")} neste turno. Mude o turno delas antes.`);
    }
    if (projeto.calendario.turnos.length === 1) return setErro("O calendário precisa de ao menos um turno.");
    concluir((rascunho) => {
      rascunho.calendario.turnos = rascunho.calendario.turnos.filter((item) => item.id !== turno.id);
    }, `${turno.nome} saiu do calendário.`);
  };

  return (
    <Dialogo
      titulo="Editar turno"
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={excluir}
      erro={erro}
    >
      <div className="grid gap-3">
        <Campo id="turno-nome" rotulo="Nome">
          <Entrada id="turno-nome" value={nome} maxLength={80} onChange={(evento) => setNome(evento.target.value)} />
        </Campo>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Nomes dos tempos</legend>
          <div className="grid gap-2">
            {rotulos.map((rotulo, indice) => (
              <Entrada
                key={indice}
                aria-label={`Nome do tempo ${indice + 1}`}
                value={rotulo}
                maxLength={40}
                onChange={(evento) =>
                  setRotulos(rotulos.map((atual, i) => (i === indice ? evento.target.value : atual)))
                }
              />
            ))}
          </div>
        </fieldset>
      </div>
    </Dialogo>
  );
}

function DialogoNovoTurno({
  turnos,
  aoFechar,
}: {
  turnos: readonly Turno[];
  aoFechar: () => void;
}) {
  const [escolhas, setEscolhas] = useState(() => proporTurno(turnos));
  const mudar = (mudanca: Partial<typeof escolhas>) => setEscolhas({ ...escolhas, ...mudanca });
  // Com menos tempos o intervalo recua junto: depois do último não há aula a esperar.
  const intervaloDepoisDe = Math.max(1, Math.min(escolhas.intervaloDepoisDe, escolhas.quantidade - 1));
  const turno = { ...escolhas, intervaloDepoisDe };
  const { erro, setErro, concluir } = useEdicaoNoDialogo(aoFechar);
  const tempos = montarTempos(turno.inicio, turno.quantidade, turno.duracao, {
    [turno.intervaloDepoisDe - 1]: turno.intervalo,
  });

  const salvar = () => {
    const nome = turno.nome.trim();
    if (!nome) return setErro("Informe o nome do turno.");
    if (terminaDepoisDaMeiaNoite(tempos)) return setErro("O turno passaria de 24:00.");
    const id = gerarId(nome, turnos.map((item) => item.id));
    concluir((rascunho) => void rascunho.calendario.turnos.push({ id, nome, tempos }), `${nome} entrou no calendário.`);
  };
  const numero = (
    campo: "quantidade" | "duracao" | "intervaloDepoisDe" | "intervalo",
    rotulo: string,
    minimo: number,
    maximo: number,
  ) => (
    <Campo id={`turno-${campo}`} rotulo={rotulo}>
      <EntradaNumerica
        id={`turno-${campo}`}
        minimo={minimo}
        maximo={maximo}
        valor={turno[campo]}
        aoMudarValor={(valor) => mudar({ [campo]: valor })}
      />
    </Campo>
  );

  return (
    <Dialogo titulo="Novo turno" aoFechar={aoFechar} aoConfirmar={salvar} confirmar="Criar turno" erro={erro}>
      <div className="grid grid-cols-2 gap-3">
        <Campo id="turno-nome" rotulo="Nome">
          <Entrada
            id="turno-nome"
            value={turno.nome}
            maxLength={80}
            onChange={(evento) => mudar({ nome: evento.target.value })}
          />
        </Campo>
        <Campo id="turno-inicio" rotulo="Início">
          <Entrada
            id="turno-inicio"
            type="time"
            defaultValue={formatarMinutos(turno.inicio)}
            onChange={(evento) => mudar({ inicio: converterHoraParaMinutos(evento.target.value) ?? turno.inicio })}
          />
        </Campo>
        {numero("quantidade", "Tempos", 1, MAXIMO_TEMPOS)}
        {numero("duracao", "Minutos por tempo", 10, 240)}
        {numero("intervalo", "Minutos de intervalo", 0, 240)}
        {turno.intervalo > 0 ? numero("intervaloDepoisDe", "Depois do tempo", 1, Math.max(1, turno.quantidade - 1)) : null}
      </div>
      <p role="status" className="mt-3 text-sm text-tinta-secundaria">
        Das {formatarMinutos(turno.inicio)} às {formatarMinutos(tempos.at(-1)!.fimMinutos)}.
      </p>
    </Dialogo>
  );
}
