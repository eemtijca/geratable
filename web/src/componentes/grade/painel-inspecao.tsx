"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  ArrowLeft,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  DoorOpen,
  Inbox,
  Layers,
  Lock,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { ResultadoSlotViabilidade } from "../../dominio/viabilidade";
import { enriquecerDiferencaPerturbacao } from "../../dominio/cenarios";
import {
  alternarTravaAlocacao,
  aplicarTravaEmLote,
  calcularMapaViabilidadeDaAlocacao,
  forcarAlocacaoBloco,
  moverBloco,
  retirarBlocoParaBancada,
  type ResultadoOperacaoGrade,
} from "../../dominio/grade";
import { obterBlocoDaAlocacao } from "../../dominio/gradeBlocos";
import { detalharAlocacao, inspecionarAlocacao } from "../../dominio/gradeAnalise";
import { contar, formatarMinutos, nomeDiaSemanaCompleto } from "../../dominio/utilidades";
import { useInterfaceGrade } from "../../estado/interface-grade";
import { aplicarNaGrade, gravarOperacao } from "../edicao";
import { Botao } from "../ui/botao";
import { Interruptor } from "../ui/interruptor";
import { SeletorDestino } from "./seletor-destino";

export interface PainelInspecaoProps {
  projeto: ProjetoGrade;
  idCenario: string;
  idAlocacao: string;
  idSalaAlvo?: string;
  aoFechar?: () => void;
}

export function PainelInspecao({
  projeto,
  idCenario,
  idAlocacao,
  idSalaAlvo,
  aoFechar,
}: PainelInspecaoProps) {
  const inspecao = inspecionarAlocacao(projeto, idCenario, idAlocacao);
  const [modoMover, setModoMover] = useState(false);
  const [mapa, setMapa] = useState<ResultadoSlotViabilidade[] | null>(null);
  const [erroLocal, setErroLocal] = useState<{ texto: string } | null>(null);
  const [retornoLote, setRetornoLote] = useState<ReturnType<typeof gravarOperacao> | null>(null);
  const [aguardando, setAguardando] = useState(false);
  const [voltouDoMapa, setVoltouDoMapa] = useState(false);
  const alerta = useRef<HTMLParagraphElement>(null);

  // O botão que falhou pode estar no fim de uma lista longa: a gaveta rola até a explicação.
  useEffect(() => {
    if (erroLocal) alerta.current?.scrollIntoView({ block: "nearest" });
  }, [erroLocal]);

  if (!inspecao) {
    return (
      <p className="rounded-md border border-dashed border-borda bg-papel p-3 text-sm text-tinta-secundaria">
        Esta aula não está mais alocada na grade atual.
      </p>
    );
  }
  const { detalhe, conflitos, itensViolados, travada } = inspecao;
  const bloco = obterBlocoDaAlocacao(projeto.matrizCurricular, projeto.cenarios.find((c) => c.id === idCenario)?.resultado?.alocacoes ?? [], idAlocacao);
  const turno = projeto.calendario.turnos.find((t) => t.id === detalhe.idTurno);
  const tempo = turno?.tempos.find((t) => t.indice === detalhe.indiceTempo);
  const alteracoes = enriquecerDiferencaPerturbacao(projeto, idCenario).alteracoes;
  const alteracao = alteracoes.find(
    (alt) =>
      alt.idEvento === detalhe.idEvento &&
      alt.destino.dia === detalhe.dia &&
      alt.destino.idTurno === detalhe.idTurno &&
      alt.destino.indiceTempo === detalhe.indiceTempo,
  );

  const aplicarResultado = (resultado: ResultadoOperacaoGrade): boolean => {
    const motivo = aplicarNaGrade(resultado);
    setRetornoLote(null);
    setErroLocal(motivo === null ? null : { texto: motivo });
    return motivo === null;
  };

  const alternarTrava = () => {
    aplicarResultado(alternarTravaAlocacao(projeto, idCenario, idAlocacao));
  };

  const enviarParaBancada = () => {
    if (aplicarResultado(retirarBlocoParaBancada(projeto, idCenario, idAlocacao))) aoFechar?.();
  };

  const entrarModoMover = () => {
    if (mapa === null) {
      const calculado = calcularMapaViabilidadeDaAlocacao(projeto, idCenario, idAlocacao, idSalaAlvo);
      if (!calculado.ok) {
        setErroLocal({ texto: calculado.motivo });
        return;
      }
      setMapa(calculado.mapa);
    }
    setErroLocal(null);
    setModoMover(true);
  };

  const concluirMovimento = (resultado: ResultadoOperacaoGrade) => {
    if (!aplicarResultado(resultado)) return;
    setModoMover(false);
    aoFechar?.();
  };

  const escolherDestino = (destino: { dia: number; idTurno: string; indiceTempo: number; idSala?: string }) => {
    setAguardando(true);
    const resultado = moverBloco(projeto, idCenario, idAlocacao, destino);
    setAguardando(false);
    concluirMovimento(resultado);
  };

  const forcarDestino = (destino: { dia: number; idTurno: string; indiceTempo: number; idSala?: string }) => {
    setAguardando(true);
    const resultado = forcarAlocacaoBloco(projeto, idCenario, idAlocacao, destino);
    setAguardando(false);
    concluirMovimento(resultado);
  };

  const aplicarLote = (escopo: Parameters<typeof aplicarTravaEmLote>[2], travar: boolean) => {
    setRetornoLote(gravarOperacao(aplicarTravaEmLote(projeto, idCenario, escopo, travar)));
  };

  const irPara = (visao: "turma" | "professor" | "sala", id: string) => {
    useInterfaceGrade.getState().irPara({
      visao,
      ...(visao === "turma" ? { idTurma: id } : {}),
      ...(visao === "professor" ? { idProfessor: id } : {}),
      ...(visao === "sala" ? { idSala: id } : {}),
      destaque: {
        dia: detalhe.dia,
        idTurno: detalhe.idTurno,
        indiceTempo: detalhe.indiceTempo,
        idAlocacao,
        origem: "jump",
      },
    });
    aoFechar?.();
  };

  const nomeTempo = tempo?.rotulo ?? `${detalhe.indiceTempo + 1}º tempo`;
  const alocacoesDoCenario = projeto.cenarios.find((c) => c.id === idCenario)?.resultado?.alocacoes ?? [];

  if (modoMover && mapa) {
    return (
      <div className="flex flex-col gap-3">
        <Botao
          tamanho="sm"
          autoFocus
          className="w-fit"
          onClick={() => {
            setErroLocal(null);
            setVoltouDoMapa(true);
            setModoMover(false);
          }}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Voltar aos detalhes
        </Botao>
        {erroLocal ? <Alerta ref={alerta} texto={erroLocal.texto} /> : null}
        <SeletorDestino
          projeto={projeto}
          mapa={mapa}
          slotAtual={{ dia: detalhe.dia, idTurno: detalhe.idTurno, indiceTempo: detalhe.indiceTempo }}
          {...(idSalaAlvo ? { idSalaAlvo } : {})}
          aoEscolher={escolherDestino}
          aoForcar={forcarDestino}
          descreverAlocacao={(id) => {
            const outra = alocacoesDoCenario.find((a) => a.id === id);
            if (!outra) return null;
            const { nomeDisciplina, nomesTurmas } = detalharAlocacao(projeto, outra);
            return `${nomeDisciplina}, ${nomesTurmas.join(", ")}`;
          }}
        />
        {aguardando ? <p className="text-xs text-tinta-secundaria">Aplicando…</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {erroLocal ? <Alerta ref={alerta} texto={erroLocal.texto} /> : null}

      <div className="overflow-hidden rounded-lg border border-borda bg-painel">
        <dl className="divide-y divide-borda">
          <Fato
            Icone={Clock3}
            rotulo="Horário"
            valor={`${nomeDiaSemanaCompleto(detalhe.dia)}, ${nomeTempo}`}
            complemento={[
              tempo ? `${formatarMinutos(tempo.inicioMinutos)} a ${formatarMinutos(tempo.fimMinutos)}` : null,
              turno?.nome ?? detalhe.idTurno,
              bloco && bloco.tamanho > 1 ? `bloco de ${bloco.tamanho} tempos` : null,
            ]
              .filter(Boolean)
              .join(", ")}
          />
          {detalhe.idTurmas.map((id, indice) => (
            <Fato
              key={id}
              Icone={Layers}
              rotulo="Turma"
              valor={detalhe.nomesTurmas[indice] ?? id}
              aoAbrir={() => irPara("turma", id)}
            />
          ))}
          {detalhe.idProfessores.length === 0 ? <Fato Icone={Users} rotulo="Professor" valor="Sem docente" /> : null}
          {detalhe.idProfessores.map((id, indice) => (
            <Fato
              key={id}
              Icone={Users}
              rotulo="Professor"
              valor={detalhe.nomesProfessores[indice] ?? id}
              aoAbrir={() => irPara("professor", id)}
            />
          ))}
          <Fato
            Icone={DoorOpen}
            rotulo="Sala"
            valor={detalhe.nomeSala}
            complemento={`${contar(detalhe.quantidadeAlunos, "aluno", "alunos")}${
              detalhe.capacidadeSala !== undefined ? ` para ${contar(detalhe.capacidadeSala, "lugar", "lugares")}` : ""
            }`}
            {...(detalhe.idSala ? { aoAbrir: () => irPara("sala", detalhe.idSala!) } : {})}
          />
          {alteracao ? (
            <Fato Icone={ArrowRightLeft} rotulo="Movida nesta versão" valor={`De ${alteracao.origemResumo}`} />
          ) : null}
        </dl>
        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 border-t border-borda px-4 py-2">
          <span className="flex min-w-0 items-center gap-3">
            <Lock aria-hidden="true" size={18} className="text-tinta-auxiliar" />
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-tinta">Travar neste horário</span>
              <span className="block text-[13px] text-tinta-auxiliar">O otimizador não tira a aula daqui</span>
            </span>
          </span>
          <Interruptor marcado={travada} aoMudarMarcado={alternarTrava} ariaLabel="Travar neste horário" />
        </label>
      </div>

      {conflitos.length > 0 ? (
        <div className="rounded-md bg-erro-fundo px-4 py-3 text-[13px] text-erro-texto">
          <p className="font-semibold">Conflitos e alertas desta aula</p>
          <ul className="mt-1 list-outside list-disc pl-4">
            {conflitos.map((conflito) => (
              <li key={`${conflito.tipo}:${conflito.descricao}`}>{conflito.descricao}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="flex items-center gap-2 px-1 text-[13px] font-medium text-valido-texto">
          <CircleCheck aria-hidden="true" size={15} />
          Nenhum conflito nesta aula
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Botao
          variante="primario"
          autoFocus={voltouDoMapa}
          className="h-12 flex-[2] basis-56 toque:h-12"
          onClick={entrarModoMover}
        >
          <ArrowRightLeft aria-hidden="true" size={16} />
          Mover ou trocar de horário
        </Botao>
        <Botao className="h-12 flex-1 basis-36 toque:h-12" onClick={enviarParaBancada}>
          <Inbox aria-hidden="true" size={16} />
          Tirar da grade
        </Botao>
      </div>

      {itensViolados.length > 0 ? (
        <Recolhido titulo="Penalidades do cenário" resumo={contar(itensViolados.length, "regra", "regras")}>
          <ul className="flex flex-col gap-1.5 px-4 py-3 text-[13px] text-tinta-secundaria">
            {itensViolados.map((item) => (
              <li key={item.id} className="flex justify-between gap-2">
                <span>{item.descricao}</span>
                <span className="shrink-0 font-semibold tabular-nums text-tinta">{item.penalidade}</span>
              </li>
            ))}
          </ul>
        </Recolhido>
      ) : null}

      <Recolhido titulo="Travas em lote" resumo="Turma, professor ou dia inteiro">
        <div className="flex flex-col gap-3 px-4 py-3">
          {detalhe.idTurmas[0] ? (
            <LinhaDeLote
              nome={detalhe.nomesTurmas[0] ?? "Turma"}
              alvo="turma"
              aoAplicar={(travar) => aplicarLote({ tipo: "turma", idTurma: detalhe.idTurmas[0]! }, travar)}
            />
          ) : null}
          {detalhe.idProfessores[0] ? (
            <LinhaDeLote
              nome={detalhe.nomesProfessores[0] ?? "Professor"}
              alvo="professor"
              aoAplicar={(travar) => aplicarLote({ tipo: "professor", idProfessor: detalhe.idProfessores[0]! }, travar)}
            />
          ) : null}
          <LinhaDeLote
            nome={nomeDiaSemanaCompleto(detalhe.dia)}
            alvo="dia"
            aoAplicar={(travar) => aplicarLote({ tipo: "dia", dia: detalhe.dia }, travar)}
          />
          {retornoLote ? (
            <p
              role={retornoLote.tipo === "erro" ? "alert" : "status"}
              className={
                retornoLote.tipo === "erro"
                  ? "text-[13px] font-medium text-erro-texto"
                  : "text-[13px] font-medium text-valido-texto"
              }
            >
              {retornoLote.texto}
            </p>
          ) : null}
        </div>
      </Recolhido>
    </div>
  );
}

function Alerta({ ref, texto }: { ref: Ref<HTMLParagraphElement>; texto: string }) {
  return (
    <p ref={ref} role="alert" className="rounded-md bg-erro-fundo px-4 py-3 text-[13px] text-erro-texto">
      {texto}
    </p>
  );
}

/** Um dado da aula. Quando há uma grade própria para ele, a linha leva até ela. */
function Fato({
  Icone,
  rotulo,
  valor,
  complemento,
  aoAbrir,
}: {
  Icone: LucideIcon;
  rotulo: string;
  valor: string;
  complemento?: string;
  aoAbrir?: () => void;
}) {
  const texto = (
    <>
      <span className="block break-words text-[15px] font-semibold leading-snug text-tinta">{valor}</span>
      {complemento ? <span className="block text-[13px] leading-snug text-tinta-auxiliar">{complemento}</span> : null}
    </>
  );
  return (
    <div className="relative flex min-h-12 items-center gap-3 px-4 py-2 has-[button:hover]:bg-papel">
      <dt className="shrink-0 text-tinta-auxiliar">
        <Icone aria-hidden="true" size={18} />
        <span className="sr-only">{rotulo}</span>
      </dt>
      <dd className="min-w-0 flex-1">
        {aoAbrir ? (
          <button
            type="button"
            onClick={aoAbrir}
            title={`Ver a grade de ${valor}`}
            className="flex w-full items-center gap-2 text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-foco"
          >
            <span className="min-w-0 flex-1">{texto}</span>
            <span className="sr-only">, ver a grade</span>
            <ChevronRight aria-hidden="true" size={16} className="text-tinta-auxiliar" />
          </button>
        ) : (
          texto
        )}
      </dd>
    </div>
  );
}

function Recolhido({ titulo, resumo, children }: { titulo: string; resumo: string; children: ReactNode }) {
  return (
    <details className="group overflow-hidden rounded-lg border border-borda bg-painel">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 hover:bg-papel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold text-tinta">{titulo}</span>
          <span className="block text-[13px] text-tinta-auxiliar">{resumo}</span>
        </span>
        <ChevronDown aria-hidden="true" size={18} className="text-tinta-auxiliar group-open:rotate-180" />
      </summary>
      <div className="border-t border-borda">{children}</div>
    </details>
  );
}

function LinhaDeLote({
  nome,
  alvo,
  aoAplicar,
}: {
  nome: string;
  alvo: string;
  aoAplicar: (travar: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 break-words text-sm font-medium text-tinta">{nome}</span>
      <span className="flex gap-2">
        <Botao tamanho="sm" onClick={() => aoAplicar(true)}>
          Travar {alvo}
        </Botao>
        <Botao tamanho="sm" onClick={() => aoAplicar(false)}>
          Destravar {alvo}
        </Botao>
      </span>
    </div>
  );
}
