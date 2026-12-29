"use client";

import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "../../contratos/zod";
import { Clock, Copy, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada, descricaoCampo } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { TempoTurno, Turno } from "../../contratos/calendario";
import { alterarTempo } from "../../dominio/calendario";
import {
  converterHoraParaMinutos,
  formatarMinutos,
  gerarId,
  nomeDiaSemana,
  nomeDiaSemanaCompleto,
} from "../../dominio/utilidades";

const DIAS_BASE = [1, 2, 3, 4, 5, 6];

const esquemaGerador = z
  .object({
    nomeTurno: z.string().trim().min(1, "Informe o nome do turno").max(80, "Máximo de 80 caracteres"),
    horaInicio: z.string().regex(/^\d{2}:\d{2}$/, "Use o formato HH:MM"),
    quantidadeTempos: z.number().int("Use número inteiro").min(1, "Mínimo de 1 tempo").max(15, "Máximo de 15 tempos"),
    duracaoMinutos: z.number().int().refine((v) => [45, 50, 60].includes(v), "Use 45, 50 ou 60 minutos"),
    pausaAposTempo: z.number().int().min(0, "Use 0 para sem pausa").max(15, "Máximo de 15"),
    duracaoPausa: z.number().int().min(0, "Mínimo de 0").max(240, "Máximo de 240 minutos"),
  })
  .superRefine((valores, ctx) => {
    const inicio = converterHoraParaMinutos(valores.horaInicio);
    if (inicio === null) {
      ctx.addIssue({ code: "custom", path: ["horaInicio"], message: "Horário inválido" });
      return;
    }
    if (valores.pausaAposTempo > 0 && valores.pausaAposTempo >= valores.quantidadeTempos) {
      ctx.addIssue({
        code: "custom",
        path: ["pausaAposTempo"],
        message: "A pausa deve ocorrer antes do último tempo",
      });
    }
    if (valores.pausaAposTempo === 0 && valores.duracaoPausa !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["duracaoPausa"],
        message: "Use 0 quando não houver pausa",
      });
    }
    const fim =
      inicio +
      valores.quantidadeTempos * valores.duracaoMinutos +
      (valores.pausaAposTempo > 0 ? valores.duracaoPausa : 0);
    if (fim > 1440) {
      ctx.addIssue({ code: "custom", path: ["horaInicio"], message: "O turno ultrapassa 24:00" });
    }
  });

type DadosGerador = z.infer<typeof esquemaGerador>;

/** No mouse o cabeçalho da tabela nomeia as colunas; no toque a linha se dobra e cada campo leva o rótulo. */
const CLASSE_ROTULO_TEMPO =
  "sr-only text-[11px] text-tinta-auxiliar toque:not-sr-only toque:mb-0.5 toque:block";

function LinhaTempo({
  tempo,
  turnoId,
  aoAlterar,
  aoRemover,
  podeRemover,
}: {
  tempo: TempoTurno;
  turnoId: string;
  /** Devolve se a alteração foi aceita. */
  aoAlterar: (tempo: TempoTurno) => boolean;
  aoRemover: () => void;
  podeRemover: boolean;
}) {
  const [rotulo, setRotulo] = useState(tempo.rotulo);
  const [inicio, setInicio] = useState(formatarMinutos(tempo.inicioMinutos));
  const [fim, setFim] = useState(formatarMinutos(tempo.fimMinutos));
  const [intervalo, setIntervalo] = useState(String(tempo.intervaloAposMinutos));

  const mostrarSalvo = () => {
    setRotulo(tempo.rotulo);
    setInicio(formatarMinutos(tempo.inicioMinutos));
    setFim(formatarMinutos(tempo.fimMinutos));
    setIntervalo(String(tempo.intervaloAposMinutos));
  };

  // Acompanha desfazer/refazer sem recriar a linha: recriá-la ao salvar um campo derrubaria o foco
  // do campo seguinte e, no celular, fecharia o teclado.
  const salvo = `${tempo.rotulo}|${tempo.inicioMinutos}|${tempo.fimMinutos}|${tempo.intervaloAposMinutos}`;
  const [salvoAnterior, setSalvoAnterior] = useState(salvo);
  if (salvo !== salvoAnterior) {
    setSalvoAnterior(salvo);
    mostrarSalvo();
  }

  /** Campo apagado volta ao valor salvo; troca recusada também, com o motivo no aviso da página. */
  const confirmar = (campo: "rotulo" | "inicio" | "fim" | "intervalo") => {
    const novo = { ...tempo };
    if (campo === "rotulo") novo.rotulo = rotulo.trim() || tempo.rotulo;
    if (campo === "inicio") novo.inicioMinutos = converterHoraParaMinutos(inicio) ?? tempo.inicioMinutos;
    if (campo === "fim") novo.fimMinutos = converterHoraParaMinutos(fim) ?? tempo.fimMinutos;
    if (campo === "intervalo" && intervalo) novo.intervaloAposMinutos = Number(intervalo);
    const mudou = Object.entries(novo).some(([chave, valor]) => tempo[chave as keyof TempoTurno] !== valor);
    if (!mudou || !aoAlterar(novo)) mostrarSalvo();
  };

  const idBase = `tempo-${turnoId}-${tempo.indice}`;
  return (
    <div className="grid grid-cols-[2rem_minmax(0,1.4fr)_5.5rem_5.5rem_5.5rem_2.5rem] items-end gap-2 toque:grid-cols-6">
      <div className="flex h-9 items-center justify-center text-xs font-semibold tabular-nums text-tinta-auxiliar toque:hidden">
        {tempo.indice + 1}º
      </div>
      <div className="min-w-0 toque:col-span-5">
        <label htmlFor={`${idBase}-rotulo`} className={CLASSE_ROTULO_TEMPO}>
          Rótulo do tempo {tempo.indice + 1}
        </label>
        <Entrada
          id={`${idBase}-rotulo`}
          value={rotulo}
          maxLength={40}
          onChange={(e) => setRotulo(e.target.value)}
          onBlur={() => confirmar("rotulo")}
          className="h-9"
        />
      </div>
      <div className="min-w-0 toque:col-span-2">
        <label htmlFor={`${idBase}-inicio`} className={CLASSE_ROTULO_TEMPO}>
          Início
        </label>
        <Entrada
          id={`${idBase}-inicio`}
          type="time"
          value={inicio}
          onChange={(e) => setInicio(e.target.value)}
          onBlur={() => confirmar("inicio")}
          className="h-9"
        />
      </div>
      <div className="min-w-0 toque:col-span-2">
        <label htmlFor={`${idBase}-fim`} className={CLASSE_ROTULO_TEMPO}>
          Fim
        </label>
        <Entrada
          id={`${idBase}-fim`}
          type="time"
          value={fim}
          onChange={(e) => setFim(e.target.value)}
          onBlur={() => confirmar("fim")}
          className="h-9"
        />
      </div>
      <div className="min-w-0 toque:col-span-2">
        <label htmlFor={`${idBase}-intervalo`} className={CLASSE_ROTULO_TEMPO}>
          Intervalo (min)
        </label>
        <Entrada
          id={`${idBase}-intervalo`}
          type="number"
          inputMode="numeric"
          min={0}
          max={240}
          value={intervalo}
          onChange={(e) => setIntervalo(e.target.value)}
          onBlur={() => confirmar("intervalo")}
          className="h-9"
        />
      </div>
      <BotaoDica
        rotulo="Remover último tempo"
        tamanhoIcone="sm"
        disabled={!podeRemover}
        onClick={aoRemover}
        className="justify-self-center toque:col-start-6 toque:row-start-1 toque:justify-self-end"
      >
        <Trash2 aria-hidden="true" size={15} />
      </BotaoDica>
    </div>
  );
}

export function TelaCalendario() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const [erroTurno, setErroTurno] = useState<string | null>(null);
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<DadosGerador>({
    resolver: zodResolver(esquemaGerador),
    defaultValues: {
      nomeTurno: "",
      horaInicio: "07:00",
      quantidadeTempos: 5,
      duracaoMinutos: 50,
      pausaAposTempo: 2,
      duracaoPausa: 15,
    },
  });

  if (!projeto) return null;

  const toggleDia = (dia: number) => {
    const existe = projeto.calendario.diasLetivos.includes(dia);
    if (existe && projeto.calendario.diasLetivos.length === 1) {
      avisar("atencao", "O calendário deve manter ao menos um dia letivo.");
      return;
    }
    gravar((rascunho) => {
      if (existe) {
        rascunho.calendario.diasLetivos = rascunho.calendario.diasLetivos.filter((d) => d !== dia);
        for (const professor of rascunho.entidades.professores) {
          professor.disponibilidade = professor.disponibilidade.filter((d) => d.dia !== dia);
        }
      } else {
        rascunho.calendario.diasLetivos = [...rascunho.calendario.diasLetivos, dia].sort((a, b) => a - b);
      }
    });
  };

  const adicionarTurno = (dados: DadosGerador) => {
    const inicio = converterHoraParaMinutos(dados.horaInicio)!;
    const tempos: TempoTurno[] = [];
    let cursor = inicio;
    for (let i = 0; i < dados.quantidadeTempos; i++) {
      const intervalo = dados.pausaAposTempo > 0 && i + 1 === dados.pausaAposTempo ? dados.duracaoPausa : 0;
      tempos.push({
        indice: i,
        rotulo: `${i + 1}º tempo`,
        inicioMinutos: cursor,
        fimMinutos: cursor + dados.duracaoMinutos,
        intervaloAposMinutos: intervalo,
      });
      cursor += dados.duracaoMinutos + intervalo;
    }
    const ids = projeto.calendario.turnos.map((t) => t.id);
    const id = gerarId(dados.nomeTurno, ids);
    const nome = dados.nomeTurno.trim();
    const motivo = tentarGravar((rascunho) => {
      rascunho.calendario.turnos.push({ id, nome, tempos });
    }, `Turno “${nome}” criado.`);
    setErroTurno(motivo);
    if (motivo) return;
    setDialogoAberto(false);
    reset();
  };

  const duplicarTurno = (idTurno: string) => {
    const original = projeto.calendario.turnos.find((t) => t.id === idTurno);
    if (!original) return;
    const id = gerarId(`${original.id}_copia`, projeto.calendario.turnos.map((t) => t.id));
    gravar((rascunho) => {
      rascunho.calendario.turnos.push({
        id,
        nome: `${original.nome} (cópia)`.slice(0, 80),
        tempos: structuredClone(original.tempos),
      });
    }, `Turno “${original.nome}” duplicado no fim da lista.`);
  };

  const removerTurno = (idTurno: string) => {
    if (projeto.calendario.turnos.length <= 1) {
      avisar("atencao", "Mantenha ao menos um turno no calendário.");
      return;
    }
    if (projeto.entidades.turmas.some((t) => t.idTurno === idTurno)) {
      avisar("atencao", "Não é possível remover um turno que possui turmas vinculadas.");
      return;
    }
    if (projeto.entidades.professores.some((p) => p.disponibilidade.some((d) => d.idTurno === idTurno))) {
      avisar("atencao", "Remova antes as exceções de disponibilidade vinculadas a este turno.");
      return;
    }
    gravar((rascunho) => {
      rascunho.calendario.turnos = rascunho.calendario.turnos.filter((t) => t.id !== idTurno);
    });
  };

  const trocarTempo = (turno: Turno, alterado: TempoTurno): boolean => {
    const resultado = alterarTempo(turno.tempos, alterado);
    if (!resultado.ok) {
      avisar("erro", resultado.motivo);
      return false;
    }
    return gravar((rascunho) => {
      const alvo = rascunho.calendario.turnos.find((t) => t.id === turno.id);
      if (alvo) alvo.tempos = resultado.tempos;
    }, resultado.aviso ?? undefined);
  };

  const adicionarTempo = (idTurno: string) => {
    const turno = projeto.calendario.turnos.find((t) => t.id === idTurno);
    if (!turno) return;
    if (turno.tempos.length >= 15) {
      avisar("atencao", "Cada turno pode ter no máximo 15 tempos.");
      return;
    }
    const ultimo = turno.tempos[turno.tempos.length - 1];
    const duracao = ultimo ? ultimo.fimMinutos - ultimo.inicioMinutos : 50;
    const inicio = ultimo ? ultimo.fimMinutos + ultimo.intervaloAposMinutos : 420;
    if (inicio + duracao > 1440) {
      avisar("atencao", "Novo tempo ultrapassaria 24:00.");
      return;
    }
    gravar((rascunho) => {
      const t = rascunho.calendario.turnos.find((x) => x.id === idTurno);
      if (!t) return;
      t.tempos.push({
        indice: t.tempos.length,
        rotulo: `${t.tempos.length + 1}º tempo`,
        inicioMinutos: inicio,
        fimMinutos: inicio + duracao,
        intervaloAposMinutos: 0,
      });
    });
  };

  const removerUltimoTempo = (idTurno: string) => {
    const turno = projeto.calendario.turnos.find((t) => t.id === idTurno);
    if (!turno || turno.tempos.length <= 1) {
      avisar("atencao", "Cada turno precisa de ao menos um tempo.");
      return;
    }
    const indiceRemovido = turno.tempos.length - 1;
    gravar((rascunho) => {
      const t = rascunho.calendario.turnos.find((x) => x.id === idTurno);
      if (!t) return;
      t.tempos.pop();
      for (const professor of rascunho.entidades.professores) {
        professor.disponibilidade = professor.disponibilidade.filter(
          (d) => d.idTurno !== idTurno || d.indiceTempo < indiceRemovido,
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Calendário e turnos"
        descricao="Defina os dias letivos e a linha do tempo de cada turno. Intervalos e almoços quebram blocos geminados por padrão."
        acoes={
          <Botao
            variante="primario"
            onClick={() => {
              setErroTurno(null);
              setDialogoAberto(true);
            }}
          >
            <Plus aria-hidden="true" size={16} />
            Novo turno
          </Botao>
        }
      />

      {aviso}

      <section aria-labelledby="titulo-dias" className="rounded-md border border-borda bg-painel p-3">
        <h2 id="titulo-dias" className="text-sm font-semibold text-tinta">
          Dias letivos
        </h2>
        <p className="mt-0.5 text-xs text-tinta-secundaria">
          Selecione os dias de aula da semana. Ao remover um dia, as aulas dele voltam para a bancada e as
          exceções de disponibilidade desse dia são limpas.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(projeto.calendario.diasLetivos.includes(7) ? [...DIAS_BASE, 7] : DIAS_BASE).map((dia) => {
            const ativo = projeto.calendario.diasLetivos.includes(dia);
            return (
              <label
                key={dia}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-borda-controle px-2.5 py-1.5 text-sm has-[:checked]:border-marca has-[:checked]:bg-marca-tinta has-[:checked]:text-marca-texto"
                title={nomeDiaSemanaCompleto(dia)}
              >
                <input
                  type="checkbox"
                  checked={ativo}
                  onChange={() => toggleDia(dia)}
                  className="size-4 accent-[#008241]"
                />
                <span className="font-medium">{nomeDiaSemana(dia)}</span>
              </label>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        {projeto.calendario.turnos.map((turno) => (
          <section key={turno.id} aria-labelledby={`turno-${turno.id}`} className="rounded-md border border-borda bg-painel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda px-3 py-2.5">
              <div className="min-w-0">
                <h2 id={`turno-${turno.id}`} className="truncate text-sm font-semibold text-tinta">
                  {turno.nome}
                </h2>
                <p className="text-xs tabular-nums text-tinta-auxiliar">
                  {turno.tempos.length} tempo(s) · {formatarMinutos(turno.tempos[0]?.inicioMinutos ?? 0)}–
                  {formatarMinutos(turno.tempos[turno.tempos.length - 1]?.fimMinutos ?? 0)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <BotaoDica rotulo="Duplicar turno" tamanhoIcone="sm" onClick={() => duplicarTurno(turno.id)}>
                  <Copy aria-hidden="true" size={15} />
                </BotaoDica>
                <BotaoDica rotulo="Remover turno" tamanhoIcone="sm" onClick={() => removerTurno(turno.id)}>
                  <Trash2 aria-hidden="true" size={15} />
                </BotaoDica>
              </div>
            </div>
            <div className="flex flex-col gap-2 p-3">
              <div className="grid grid-cols-[2rem_minmax(0,1.4fr)_5.5rem_5.5rem_5.5rem_2.5rem] gap-2 px-0 text-[11px] font-semibold uppercase tracking-wide text-tinta-auxiliar toque:hidden">
                <span className="text-center">#</span>
                <span>Rótulo</span>
                <span>Início</span>
                <span>Fim</span>
                <span>Intervalo (min)</span>
                <span className="sr-only">Ações</span>
              </div>
              {turno.tempos.map((tempo) => (
                <div key={`${turno.id}-${tempo.indice}`} className="flex flex-col gap-1 toque:border-b toque:border-borda toque:pb-2">
                  <LinhaTempo
                    tempo={tempo}
                    turnoId={turno.id}
                    podeRemover={tempo.indice === turno.tempos.length - 1 && turno.tempos.length > 1}
                    aoAlterar={(novo) => trocarTempo(turno, novo)}
                    aoRemover={() => removerUltimoTempo(turno.id)}
                  />
                  {tempo.intervaloAposMinutos > 0 ? (
                    <div className="ml-10 flex flex-wrap items-center gap-x-1.5 rounded-sm border border-dashed border-borda-controle bg-papel px-2 py-1 text-xs text-tinta-secundaria toque:ml-0">
                      <Clock aria-hidden="true" size={13} />
                      <span className="font-medium">
                        {tempo.intervaloAposMinutos >= 45 ? "Almoço" : "Intervalo"} ·{" "}
                        {tempo.intervaloAposMinutos} min
                      </span>
                      <span className="text-tinta-auxiliar">— bloqueia blocos geminados por padrão</span>
                    </div>
                  ) : null}
                </div>
              ))}
              <div className="pt-1">
                <Botao variante="secundario" tamanho="sm" onClick={() => adicionarTempo(turno.id)}>
                  <Plus aria-hidden="true" size={14} />
                  Adicionar tempo
                </Botao>
              </div>
            </div>
          </section>
        ))}
      </div>

      <Dialogo
        aberto={dialogoAberto}
        aoMudarAberto={setDialogoAberto}
        titulo="Novo turno"
        descricao="Gere a linha do tempo inicial e ajuste cada tempo depois, se necessário."
        largura="md"
        erro={erroTurno}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setDialogoAberto(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" form="form-turno" variante="primario">
              Criar turno
            </Botao>
          </>
        }
      >
        <form
          id="form-turno"
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={handleSubmit((dados) => adicionarTurno(dados))}
          noValidate
        >
          <Campo id="turno-nome" rotulo="Nome do turno" erro={errors.nomeTurno?.message} obrigatorio className="sm:col-span-2">
            <Entrada
              id="turno-nome"
              maxLength={80}
              placeholder="Ex.: Manhã, Tarde, Integral"
              aria-invalid={Boolean(errors.nomeTurno) || undefined}
              aria-describedby={descricaoCampo("turno-nome", errors.nomeTurno?.message)}
              {...register("nomeTurno")}
            />
          </Campo>
          <Campo id="turno-inicio" rotulo="Hora de início" erro={errors.horaInicio?.message} obrigatorio>
            <Entrada
              id="turno-inicio"
              type="time"
              aria-invalid={Boolean(errors.horaInicio) || undefined}
              aria-describedby={descricaoCampo("turno-inicio", errors.horaInicio?.message)}
              {...register("horaInicio")}
            />
          </Campo>
          <Campo id="turno-quantidade" rotulo="Quantidade de tempos" erro={errors.quantidadeTempos?.message} obrigatorio>
            <Entrada
              id="turno-quantidade"
              type="number"
              min={1}
              max={15}
              aria-invalid={Boolean(errors.quantidadeTempos) || undefined}
              aria-describedby={descricaoCampo("turno-quantidade", errors.quantidadeTempos?.message)}
              {...register("quantidadeTempos", { valueAsNumber: true })}
            />
          </Campo>
          <Campo id="turno-duracao" rotulo="Duração de cada tempo" erro={errors.duracaoMinutos?.message} obrigatorio>
            <Controller
              control={control}
              name="duracaoMinutos"
              render={({ field }) => (
                <Seletor
                  id="turno-duracao"
                  valor={String(field.value)}
                  aoMudarValor={(valor) => field.onChange(Number(valor))}
                  opcoes={[
                    { valor: "45", rotulo: "45 minutos" },
                    { valor: "50", rotulo: "50 minutos" },
                    { valor: "60", rotulo: "60 minutos" },
                  ]}
                  ariaInvalid={Boolean(errors.duracaoMinutos)}
                  ariaDescribedby={descricaoCampo("turno-duracao", errors.duracaoMinutos?.message)}
                />
              )}
            />
          </Campo>
          <Campo
            id="turno-pausa-apos"
            rotulo="Pausa após qual tempo"
            dica="Use 0 para não inserir pausa."
            erro={errors.pausaAposTempo?.message}
          >
            <Entrada
              id="turno-pausa-apos"
              type="number"
              min={0}
              max={15}
              aria-invalid={Boolean(errors.pausaAposTempo) || undefined}
              aria-describedby={descricaoCampo("turno-pausa-apos", errors.pausaAposTempo?.message, "Use 0 para não inserir pausa.")}
              {...register("pausaAposTempo", { valueAsNumber: true })}
            />
          </Campo>
          <Campo
            id="turno-duracao-pausa"
            rotulo="Duração da pausa (min)"
            dica="Ex.: 15 para intervalo ou 60 para almoço."
            erro={errors.duracaoPausa?.message}
          >
            <Entrada
              id="turno-duracao-pausa"
              type="number"
              min={0}
              max={240}
              aria-invalid={Boolean(errors.duracaoPausa) || undefined}
              aria-describedby={descricaoCampo("turno-duracao-pausa", errors.duracaoPausa?.message, "Ex.: 15 para intervalo ou 60 para almoço.")}
              {...register("duracaoPausa", { valueAsNumber: true })}
            />
          </Campo>
        </form>
      </Dialogo>
    </div>
  );
}
