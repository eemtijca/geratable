"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import { Aba, Abas, AbasLista, PainelAba } from "../ui/abas";
import { Etiqueta } from "../ui/etiqueta";
import { Popovero } from "../ui/popovero";
import { Interruptor } from "../ui/interruptor";
import { useTelaPequena } from "../ui/midia";
import { cn } from "../ui/utilitarios";
import {
  CabecalhoTabela,
  CelulaCabecalho,
  CelulaCabecalhoLinha,
  CelulaTabela,
  ContainerTabela,
  EstadoVazio,
  LinhaTabela,
} from "../ui/tabela";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { EventoMatriz } from "../../contratos/matrizCurricular";
import type { Turma } from "../../contratos/entidades";
import { coresDisciplinaParaFundo } from "../../dominio/identidade";
import { calcularProntidao, descreverCarga } from "../../dominio/prontidao";
import type { PreenchimentoTurma } from "../../dominio/tipos";
import { clonarEstruturaMatriz } from "../../dominio/operacoes";
import { contar, descreverBlocos, gerarId } from "../../dominio/utilidades";

const MODOS_GEMINACAO: { valor: EventoMatriz["modoGeminacao"]; rotulo: string }[] = [
  { valor: "livre", rotulo: "Livre" },
  { valor: "rigido", rotulo: "Rígida" },
  { valor: "preferencial", rotulo: "Preferencial" },
  { valor: "proibido", rotulo: "Proibida" },
];

const DICA_BLOCOS = "Ex.: 2;1 para uma dupla e uma avulsa";

const REQUISITOS: { valor: EventoMatriz["requisitoSala"]["modo"]; rotulo: string }[] = [
  { valor: "sala_base", rotulo: "Sala base da turma" },
  { valor: "sala_especifica", rotulo: "Sala específica" },
  { valor: "grupo_recursos", rotulo: "Grupo de recursos" },
  { valor: "qualquer", rotulo: "Qualquer sala" },
];

function parseBlocos(texto: string): number[] | null {
  const partes = texto.split(/[;,|\s]+/).filter(Boolean);
  if (partes.length === 0) return null;
  const numeros = partes.map((p) => Number(p));
  if (numeros.some((n) => !Number.isInteger(n) || n < 1 || n > 3)) return null;
  return numeros;
}

function formatarBlocos(blocos: readonly number[]): string {
  return blocos.join(";");
}

function nomesProfessores(projeto: ProjetoGrade, ids: string[]): string {
  if (ids.length === 0) return "Sem professor";
  return ids
    .map((id) => projeto.entidades.professores.find((p) => p.id === id)?.nome ?? id)
    .join(", ");
}

/**
 * Só o que foge do comum: aulas avulsas, duas ou três por dia e a sala base da turma. O padrão de blocos
 * vale na geminação rígida e na preferencial; nas outras o otimizador não o considera.
 */
function particularidades(projeto: ProjetoGrade, evento: EventoMatriz): string {
  const blocos = descreverBlocos(evento.padraoBlocos);
  const { modo, idSala, idGrupoRecursos } = evento.requisitoSala;
  return [
    evento.modoGeminacao === "rigido" && (blocos || "aulas avulsas"),
    evento.modoGeminacao === "preferencial" && blocos && `${blocos} se possível`,
    evento.modoGeminacao === "proibido" && "sem aulas seguidas",
    evento.modoGeminacao !== "livre" && evento.permiteDividirNoIntervalo && "pode dividir no intervalo",
    (evento.maximoAulasPorDia > 3 || (evento.maximoAulasPorDia === 1 && evento.aulasSemanais > 1)) &&
      `até ${evento.maximoAulasPorDia} por dia`,
    modo === "sala_especifica" && (projeto.entidades.salas.find((s) => s.id === idSala)?.nome ?? "sala inexistente"),
    modo === "grupo_recursos" &&
      (projeto.entidades.gruposRecursos.find((g) => g.id === idGrupoRecursos)?.nome ?? "grupo inexistente"),
    modo === "qualquer" && "qualquer sala",
  ]
    .filter(Boolean)
    .join(", ");
}

interface GrupoEventos {
  chave: string;
  titulo: string;
  eventos: EventoMatriz[];
  /** Ausente em aulas conjuntas, que pertencem à carga de mais de uma turma. */
  carga?: PreenchimentoTurma;
}

/** Eventos reunidos pelas turmas que atendem, na ordem do cadastro das turmas. */
function agruparPorTurmas(projeto: ProjetoGrade, cargas: PreenchimentoTurma[]): GrupoEventos[] {
  const posicao = new Map(projeto.entidades.turmas.map((t, indice) => [t.id, indice]));
  const nomes = new Map(projeto.entidades.turmas.map((t) => [t.id, t.nome]));
  const grupos = new Map<string, GrupoEventos & { ordem: number }>();
  for (const evento of projeto.matrizCurricular) {
    const ids = [...evento.idTurmas].sort((a, b) => (posicao.get(a) ?? 0) - (posicao.get(b) ?? 0));
    const chave = ids.join("|");
    const grupo = grupos.get(chave);
    if (grupo) {
      grupo.eventos.push(evento);
      continue;
    }
    const carga = ids.length === 1 ? cargas.find((c) => c.idTurma === ids[0]) : undefined;
    grupos.set(chave, {
      chave,
      titulo: new Intl.ListFormat("pt-BR").format(ids.map((id) => nomes.get(id) ?? id)),
      eventos: [evento],
      ordem: (posicao.get(ids[0]!) ?? 0) + ids.length / 1000,
      ...(carga ? { carga } : {}),
    });
  }
  return [...grupos.values()].sort((a, b) => a.ordem - b.ordem);
}

/** Carga da turma na matriz. O total de tempos só aparece quando a carga é diferente dele. */
function CargaTurma({ carga }: { carga: PreenchimentoTurma }) {
  const { aulasPlanejadas, capacidadeSemanal, estado } = carga;
  return (
    <span
      className={cn(
        "text-xs font-normal tabular-nums",
        estado === "vermelho" ? "font-medium text-erro-texto" : "text-tinta-secundaria",
      )}
    >
      {aulasPlanejadas === capacidadeSemanal
        ? contar(aulasPlanejadas, "aula", "aulas")
        : `${aulasPlanejadas} de ${contar(capacidadeSemanal, "aula", "aulas")}`}
    </span>
  );
}

function FormularioCelula({
  projeto,
  turma,
  disciplinaId,
  evento,
  saldos,
  eventosCount,
  aoGravar,
  fechar,
}: {
  projeto: ProjetoGrade;
  turma: Turma;
  disciplinaId: string;
  evento: EventoMatriz | null;
  saldos: Map<string, { saldoFolga: number }>;
  eventosCount: number;
  aoGravar: (copia: ProjetoGrade, mensagem: string) => string | null;
  fechar: () => void;
}) {
  const disciplina = projeto.entidades.disciplinas.find((d) => d.id === disciplinaId);
  const habilitados = projeto.entidades.professores.filter((p) =>
    p.disciplinasHabilitadas.includes(disciplinaId),
  );
  const [professorId, setProfessorId] = useState(evento?.idProfessores[0] ?? habilitados[0]?.id ?? "");
  const [aulas, setAulas] = useState(String(evento?.aulasSemanais ?? 2));
  const [blocos, setBlocos] = useState(formatarBlocos(evento?.padraoBlocos ?? [1, 1]));
  const [modo, setModo] = useState<EventoMatriz["modoGeminacao"]>(evento?.modoGeminacao ?? "livre");
  const [permiteDividir, setPermiteDividir] = useState(evento?.permiteDividirNoIntervalo ?? false);
  const [maxDia, setMaxDia] = useState(String(evento?.maximoAulasPorDia ?? 2));
  const [requisito, setRequisito] = useState<EventoMatriz["requisitoSala"]["modo"]>(
    evento?.requisitoSala.modo ?? (turma.idSalaBase ? "sala_base" : "qualquer"),
  );
  const [idSala, setIdSala] = useState(evento?.requisitoSala.idSala ?? "");
  const [idGrupo, setIdGrupo] = useState(evento?.requisitoSala.idGrupoRecursos ?? "");
  const [erro, setErro] = useState<string | null>(null);

  const salvar = () => {
    if (!disciplina) return setErro("Disciplina inexistente.");
    if (projeto.entidades.professores.length > 0 && !professorId) {
      return setErro("Selecione um professor habilitado. O contrato v1 exige ao menos um docente por evento.");
    }
    if (projeto.entidades.professores.length === 0) {
      return setErro("Cadastre um professor habilitado antes de criar eventos.");
    }
    if (!habilitados.some((p) => p.id === professorId)) {
      return setErro("O professor selecionado não é habilitado nesta disciplina.");
    }
    const nAulas = Number(aulas);
    if (!Number.isInteger(nAulas) || nAulas < 1 || nAulas > 100) {
      return setErro("Aulas semanais deve ser um inteiro entre 1 e 100.");
    }
    const listaBlocos = parseBlocos(blocos);
    if (!listaBlocos || listaBlocos.reduce((s, b) => s + b, 0) !== nAulas) {
      return setErro("Padrão de blocos inválido: use inteiros de 1 a 3 cuja soma seja igual às aulas semanais.");
    }
    const nMaxDia = Number(maxDia);
    if (!Number.isInteger(nMaxDia) || nMaxDia < 1 || nMaxDia > 15 || nMaxDia > nAulas) {
      return setErro("Máximo de aulas por dia deve ser um inteiro entre 1 e o total de aulas.");
    }
    const requisitoSala: EventoMatriz["requisitoSala"] = { modo: requisito };
    if (requisito === "sala_especifica") {
      if (!idSala || !projeto.entidades.salas.some((s) => s.id === idSala)) {
        return setErro("Selecione a sala específica.");
      }
      requisitoSala.idSala = idSala;
    }
    if (requisito === "grupo_recursos") {
      if (!idGrupo || !projeto.entidades.gruposRecursos.some((g) => g.id === idGrupo)) {
        return setErro("Selecione o grupo de recursos.");
      }
      requisitoSala.idGrupoRecursos = idGrupo;
    }
    if (requisito === "sala_base") {
      const turmasEvento = evento?.idTurmas ?? [turma.id];
      const semBase = turmasEvento.some(
        (id) => !projeto.entidades.turmas.find((t) => t.id === id)?.idSalaBase,
      );
      if (semBase) return setErro("Todas as turmas do evento precisam de sala base.");
    }
    const copia = structuredClone(projeto);
    if (evento) {
      const alvo = copia.matrizCurricular.find((e) => e.id === evento.id);
      if (!alvo) return setErro("Evento não encontrado.");
      alvo.idProfessores = [professorId];
      alvo.aulasSemanais = nAulas;
      alvo.padraoBlocos = listaBlocos;
      alvo.modoGeminacao = modo;
      alvo.permiteDividirNoIntervalo = permiteDividir;
      alvo.maximoAulasPorDia = nMaxDia;
      alvo.requisitoSala = requisitoSala;
    } else {
      if (copia.matrizCurricular.length >= 1500) return setErro("Máximo de 1.500 eventos atingido.");
      const id = gerarId(`ev_${turma.id}_${disciplinaId}`, copia.matrizCurricular.map((e) => e.id));
      copia.matrizCurricular.push({
        id,
        idDisciplina: disciplinaId,
        idTurmas: [turma.id],
        idProfessores: [professorId],
        aulasSemanais: nAulas,
        padraoBlocos: listaBlocos,
        modoGeminacao: modo,
        permiteDividirNoIntervalo: permiteDividir,
        maximoAulasPorDia: nMaxDia,
        requisitoSala,
      });
    }
    const motivo = aoGravar(copia, evento ? "Evento atualizado." : "Evento adicionado à matriz.");
    if (motivo) return setErro(motivo);
    fechar();
  };

  const remover = () => {
    if (!evento) return;
    if (projeto.matrizCurricular.length <= 1) {
      setErro("A matriz curricular precisa manter ao menos um evento.");
      return;
    }
    const copia = structuredClone(projeto);
    copia.matrizCurricular = copia.matrizCurricular.filter((e) => e.id !== evento.id);
    const motivo = aoGravar(copia, "Evento removido da matriz.");
    if (motivo) return setErro(motivo);
    fechar();
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Campo id={`cel-prof-${turma.id}-${disciplinaId}`} rotulo="Professor habilitado" className="sm:col-span-2">
          {habilitados.length === 0 ? (
            <p className="rounded-md border border-atencao-texto/40 bg-atencao-fundo px-2.5 py-1.5 text-xs text-atencao-texto">
              Nenhum professor habilitado em {disciplina?.nome ?? disciplinaId}. Ajuste em Professores.
            </p>
          ) : (
            <Seletor
              id={`cel-prof-${turma.id}-${disciplinaId}`}
              valor={professorId}
              aoMudarValor={setProfessorId}
              opcoes={habilitados.map((p) => ({
                valor: p.id,
                rotulo: `${p.nome} · folga ${saldos.get(p.id)?.saldoFolga ?? 0}`,
              }))}
            />
          )}
        </Campo>
        <Campo id={`cel-aulas-${turma.id}-${disciplinaId}`} rotulo="Aulas semanais">
          <Entrada
            id={`cel-aulas-${turma.id}-${disciplinaId}`}
            type="number"
            min={1}
            max={100}
            value={aulas}
            onChange={(e) => setAulas(e.target.value)}
          />
        </Campo>
        <Campo
          id={`cel-blocos-${turma.id}-${disciplinaId}`}
          rotulo="Padrão de blocos"
          dica={DICA_BLOCOS}
        >
          <Entrada
            id={`cel-blocos-${turma.id}-${disciplinaId}`}
            value={blocos}
            onChange={(e) => setBlocos(e.target.value)}
          />
        </Campo>
        <Campo id={`cel-modo-${turma.id}-${disciplinaId}`} rotulo="Geminação">
          <Seletor
            id={`cel-modo-${turma.id}-${disciplinaId}`}
            valor={modo}
            aoMudarValor={(valor) => setModo(valor as EventoMatriz["modoGeminacao"])}
            opcoes={MODOS_GEMINACAO}
          />
        </Campo>
        <Campo id={`cel-max-${turma.id}-${disciplinaId}`} rotulo="Máximo por dia">
          <Entrada
            id={`cel-max-${turma.id}-${disciplinaId}`}
            type="number"
            min={1}
            max={15}
            value={maxDia}
            onChange={(e) => setMaxDia(e.target.value)}
          />
        </Campo>
        <Campo id={`cel-req-${turma.id}-${disciplinaId}`} rotulo="Sala" className="sm:col-span-2">
          <Seletor
            id={`cel-req-${turma.id}-${disciplinaId}`}
            valor={requisito}
            aoMudarValor={(valor) => setRequisito(valor as EventoMatriz["requisitoSala"]["modo"])}
            opcoes={REQUISITOS}
          />
        </Campo>
        {requisito === "sala_especifica" ? (
          <Campo id={`cel-sala-${turma.id}-${disciplinaId}`} rotulo="Qual sala" className="sm:col-span-2">
            <Seletor
              id={`cel-sala-${turma.id}-${disciplinaId}`}
              valor={idSala}
              aoMudarValor={setIdSala}
              placeholder="Selecione a sala"
              opcoes={projeto.entidades.salas.map((s) => ({ valor: s.id, rotulo: `${s.nome} (${s.capacidade} lugares)` }))}
            />
          </Campo>
        ) : null}
        {requisito === "grupo_recursos" ? (
          <Campo id={`cel-grupo-${turma.id}-${disciplinaId}`} rotulo="Qual grupo" className="sm:col-span-2">
            <Seletor
              id={`cel-grupo-${turma.id}-${disciplinaId}`}
              valor={idGrupo}
              aoMudarValor={setIdGrupo}
              placeholder="Selecione o grupo"
              opcoes={projeto.entidades.gruposRecursos.map((g) => ({ valor: g.id, rotulo: g.nome }))}
            />
          </Campo>
        ) : null}
        {modo !== "livre" ? (
          <div className="flex items-center gap-2 sm:col-span-2">
            <Interruptor
              id={`cel-dividir-${turma.id}-${disciplinaId}`}
              marcado={permiteDividir}
              aoMudarMarcado={setPermiteDividir}
            />
            <label htmlFor={`cel-dividir-${turma.id}-${disciplinaId}`} className="text-xs text-tinta-secundaria">
              Pode dividir bloco no intervalo
            </label>
          </div>
        ) : null}
      </div>
      {erro ? (
        <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-2.5 py-2 text-xs text-erro-texto">
          {erro}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2 border-t border-borda pt-2">
        {evento ? (
          <Botao className="mr-auto" variante="discreto" tamanho="sm" onClick={remover} disabled={eventosCount <= 0}>
            <Trash2 aria-hidden="true" size={14} />
            Remover
          </Botao>
        ) : null}
        <Botao variante="primario" tamanho="sm" onClick={salvar}>
          {evento ? "Salvar" : "Adicionar"}
        </Botao>
      </div>
    </div>
  );
}

function EditorCelula({
  projeto,
  turma,
  disciplinaId,
  eventos,
  saldos,
  fechar,
  aoGravar,
}: {
  projeto: ProjetoGrade;
  turma: Turma;
  disciplinaId: string;
  eventos: EventoMatriz[];
  saldos: Map<string, { saldoFolga: number }>;
  fechar: () => void;
  aoGravar: (copia: ProjetoGrade, mensagem: string) => string | null;
}) {
  const [editandoId, setEditandoId] = useState<string | null>(eventos[0]?.id ?? null);
  const evento = editandoId ? eventos.find((e) => e.id === editandoId) ?? null : null;
  return (
    <div className="flex flex-col gap-2">
      {eventos.length > 1 || (eventos.length >= 1 && editandoId === null) ? (
        <div>
          <label htmlFor={`cel-escolha-${turma.id}-${disciplinaId}`} className="mb-1 block text-xs font-semibold text-tinta-secundaria">
            Evento
          </label>
          <Seletor
            id={`cel-escolha-${turma.id}-${disciplinaId}`}
            valor={editandoId ?? "__novo__"}
            aoMudarValor={(valor) => setEditandoId(valor === "__novo__" ? null : valor)}
            opcoes={[
              ...eventos.map((e) => ({
                valor: e.id,
                rotulo: `${e.aulasSemanais} aulas · ${nomesProfessores(projeto, e.idProfessores)}`,
              })),
              { valor: "__novo__", rotulo: "Novo evento" },
            ]}
          />
        </div>
      ) : null}
      <FormularioCelula
        key={editandoId ?? "novo"}
        projeto={projeto}
        turma={turma}
        disciplinaId={disciplinaId}
        evento={evento}
        saldos={saldos}
        eventosCount={eventos.length}
        fechar={fechar}
        aoGravar={aoGravar}
      />
    </div>
  );
}

function DialogoEvento({
  projeto,
  eventoInicial,
  aoMudarAberto,
  aoConcluir,
}: {
  projeto: ProjetoGrade;
  eventoInicial: EventoMatriz | null;
  aoMudarAberto: (aberto: boolean) => void;
  aoConcluir: (copia: ProjetoGrade, mensagem: string) => string | null;
}) {
  const [idDisciplina, setIdDisciplina] = useState(
    eventoInicial?.idDisciplina ?? projeto.entidades.disciplinas[0]?.id ?? "",
  );
  const [idTurmas, setIdTurmas] = useState<string[]>(eventoInicial?.idTurmas ?? []);
  const [idProfessores, setIdProfessores] = useState<string[]>(eventoInicial?.idProfessores ?? []);
  const [aulas, setAulas] = useState(String(eventoInicial?.aulasSemanais ?? 2));
  const [blocos, setBlocos] = useState(formatarBlocos(eventoInicial?.padraoBlocos ?? [1, 1]));
  const [modo, setModo] = useState<EventoMatriz["modoGeminacao"]>(eventoInicial?.modoGeminacao ?? "livre");
  const [permite, setPermite] = useState(eventoInicial?.permiteDividirNoIntervalo ?? false);
  const [maxDia, setMaxDia] = useState(String(eventoInicial?.maximoAulasPorDia ?? 2));
  const [requisito, setRequisito] = useState<EventoMatriz["requisitoSala"]["modo"]>(
    eventoInicial?.requisitoSala.modo ?? "sala_base",
  );
  const [idSala, setIdSala] = useState(eventoInicial?.requisitoSala.idSala ?? "");
  const [idGrupo, setIdGrupo] = useState(eventoInicial?.requisitoSala.idGrupoRecursos ?? "");
  const [erro, setErro] = useState<string | null>(null);

  const habilitados = projeto.entidades.professores.filter((p) =>
    p.disciplinasHabilitadas.includes(idDisciplina),
  );

  const salvar = () => {
    const nAulas = Number(aulas);
    if (!projeto.entidades.disciplinas.some((d) => d.id === idDisciplina)) return setErro("Selecione a disciplina.");
    if (idTurmas.length === 0) return setErro("Selecione ao menos uma turma.");
    if (idProfessores.length === 0) return setErro("Selecione ao menos um professor habilitado.");
    if (idProfessores.some((id) => !habilitados.some((p) => p.id === id))) {
      return setErro("Todos os professores devem ser habilitados na disciplina.");
    }
    if (!Number.isInteger(nAulas) || nAulas < 1 || nAulas > 100) return setErro("Aulas semanais inválidas.");
    const listaBlocos = parseBlocos(blocos);
    if (!listaBlocos || listaBlocos.reduce((s, b) => s + b, 0) !== nAulas) {
      return setErro("Padrão de blocos inválido ou soma diferente de aulas semanais.");
    }
    const nMaxDia = Number(maxDia);
    if (!Number.isInteger(nMaxDia) || nMaxDia < 1 || nMaxDia > 15 || nMaxDia > nAulas) {
      return setErro("Máximo de aulas por dia inválido.");
    }
    const requisitoSala: EventoMatriz["requisitoSala"] = { modo: requisito };
    if (requisito === "sala_especifica") {
      if (!idSala || !projeto.entidades.salas.some((s) => s.id === idSala)) return setErro("Selecione a sala específica.");
      requisitoSala.idSala = idSala;
    }
    if (requisito === "grupo_recursos") {
      if (!idGrupo || !projeto.entidades.gruposRecursos.some((g) => g.id === idGrupo)) {
        return setErro("Selecione o grupo de recursos.");
      }
      requisitoSala.idGrupoRecursos = idGrupo;
    }
    if (requisito === "sala_base") {
      for (const idTurma of idTurmas) {
        if (!projeto.entidades.turmas.find((t) => t.id === idTurma)?.idSalaBase) {
          return setErro("Todas as turmas do evento precisam possuir sala base.");
        }
      }
    }
    const copia = structuredClone(projeto);
    if (eventoInicial) {
      const alvo = copia.matrizCurricular.find((e) => e.id === eventoInicial.id);
      if (!alvo) return setErro("Evento inexistente.");
      Object.assign(alvo, {
        idDisciplina,
        idTurmas,
        idProfessores,
        aulasSemanais: nAulas,
        padraoBlocos: listaBlocos,
        modoGeminacao: modo,
        permiteDividirNoIntervalo: permite,
        maximoAulasPorDia: nMaxDia,
        requisitoSala,
      });
    } else {
      if (copia.matrizCurricular.length >= 1500) return setErro("Máximo de 1.500 eventos atingido.");
      const id = gerarId(`ev_${idDisciplina}_${idTurmas.join("_")}`, copia.matrizCurricular.map((e) => e.id));
      copia.matrizCurricular.push({
        id,
        idDisciplina,
        idTurmas,
        idProfessores,
        aulasSemanais: nAulas,
        padraoBlocos: listaBlocos,
        modoGeminacao: modo,
        permiteDividirNoIntervalo: permite,
        maximoAulasPorDia: nMaxDia,
        requisitoSala,
      });
    }
    const motivo = aoConcluir(copia, eventoInicial ? "Evento atualizado." : "Evento criado.");
    if (motivo) return setErro(motivo);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo={eventoInicial ? "Editar evento" : "Novo evento"}
      largura="lg"
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar evento
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="ev-disciplina" rotulo="Disciplina" className="sm:col-span-2">
          <Seletor
            id="ev-disciplina"
            valor={idDisciplina}
            aoMudarValor={(valor) => {
              setIdDisciplina(valor);
              const permitidos = new Set(
                projeto.entidades.professores
                  .filter((p) => p.disciplinasHabilitadas.includes(valor))
                  .map((p) => p.id),
              );
              setIdProfessores((atual) => atual.filter((id) => permitidos.has(id)));
            }}
            opcoes={projeto.entidades.disciplinas.map((d) => ({ valor: d.id, rotulo: d.nome }))}
          />
        </Campo>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Turmas</legend>
          <div className="rolagem-fina grid max-h-40 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {projeto.entidades.turmas.map((turma) => (
              <label key={turma.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta toque:min-h-11">
                <input
                  type="checkbox"
                  className="size-4 accent-[#008241]"
                  checked={idTurmas.includes(turma.id)}
                  onChange={(e) =>
                    setIdTurmas(e.target.checked ? [...idTurmas, turma.id] : idTurmas.filter((id) => id !== turma.id))
                  }
                />
                {turma.nome}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">
            Professores habilitados
          </legend>
          <div className="rolagem-fina grid max-h-40 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {habilitados.length === 0 ? (
              <p className="text-xs text-atencao-texto">Nenhum professor habilitado nesta disciplina.</p>
            ) : (
              habilitados.map((professor) => (
                <label key={professor.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta toque:min-h-11">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#008241]"
                    checked={idProfessores.includes(professor.id)}
                    onChange={(e) =>
                      setIdProfessores(
                        e.target.checked
                          ? [...idProfessores, professor.id]
                          : idProfessores.filter((id) => id !== professor.id),
                      )
                    }
                  />
                  {professor.nome}
                </label>
              ))
            )}
          </div>
        </fieldset>
        <Campo id="ev-aulas" rotulo="Aulas semanais">
          <Entrada id="ev-aulas" type="number" min={1} max={100} value={aulas} onChange={(e) => setAulas(e.target.value)} />
        </Campo>
        <Campo id="ev-blocos" rotulo="Padrão de blocos" dica={DICA_BLOCOS}>
          <Entrada id="ev-blocos" value={blocos} onChange={(e) => setBlocos(e.target.value)} />
        </Campo>
        <Campo id="ev-modo" rotulo="Geminação">
          <Seletor
            id="ev-modo"
            valor={modo}
            aoMudarValor={(valor) => setModo(valor as EventoMatriz["modoGeminacao"])}
            opcoes={MODOS_GEMINACAO}
          />
        </Campo>
        <Campo id="ev-max" rotulo="Máximo por dia">
          <Entrada id="ev-max" type="number" min={1} max={15} value={maxDia} onChange={(e) => setMaxDia(e.target.value)} />
        </Campo>
        <Campo id="ev-req" rotulo="Sala">
          <Seletor
            id="ev-req"
            valor={requisito}
            aoMudarValor={(valor) => setRequisito(valor as EventoMatriz["requisitoSala"]["modo"])}
            opcoes={REQUISITOS}
          />
        </Campo>
        {requisito === "sala_especifica" ? (
          <Campo id="ev-sala" rotulo="Qual sala">
            <Seletor
              id="ev-sala"
              valor={idSala}
              aoMudarValor={setIdSala}
              opcoes={projeto.entidades.salas.map((s) => ({ valor: s.id, rotulo: s.nome }))}
            />
          </Campo>
        ) : null}
        {requisito === "grupo_recursos" ? (
          <Campo id="ev-grupo" rotulo="Qual grupo">
            <Seletor
              id="ev-grupo"
              valor={idGrupo}
              aoMudarValor={setIdGrupo}
              opcoes={projeto.entidades.gruposRecursos.map((g) => ({ valor: g.id, rotulo: g.nome }))}
            />
          </Campo>
        ) : null}
        {modo !== "livre" ? (
          <div className="flex items-center gap-2 sm:col-span-2">
            <Interruptor id="ev-permite" marcado={permite} aoMudarMarcado={setPermite} />
            <label htmlFor="ev-permite" className="text-sm text-tinta">
              Pode dividir bloco no intervalo
            </label>
          </div>
        ) : null}
      </div>
    </Dialogo>
  );
}

function DialogoClonar({
  projeto,
  aoMudarAberto,
  aoConcluir,
}: {
  projeto: ProjetoGrade;
  aoMudarAberto: (aberto: boolean) => void;
  aoConcluir: (copia: ProjetoGrade, mensagem: string) => string | null;
}) {
  const [origem, setOrigem] = useState(projeto.entidades.turmas[0]?.id ?? "");
  const [destinos, setDestinos] = useState<string[]>([]);
  const [manterProfessores, setManterProfessores] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const clonar = () => {
    if (!origem) return setErro("Selecione a turma de origem.");
    if (destinos.length === 0) return setErro("Selecione ao menos uma turma de destino.");
    try {
      const resultado = clonarEstruturaMatriz(projeto, origem, destinos, manterProfessores);
      if (resultado.idsEventosCriados.length === 0) {
        return setErro("A turma de origem não possui eventos para copiar ou os destinos são inválidos.");
      }
      const motivo = aoConcluir(
        resultado.projeto,
        `${contar(resultado.idsEventosCriados.length, "evento copiado", "eventos copiados")}${manterProfessores ? "" : ", sem professor"}.`,
      );
      if (motivo) return setErro(motivo);
      aoMudarAberto(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao copiar estrutura.");
    }
  };

  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo="Copiar entre turmas"
      largura="md"
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={clonar}>
            Copiar
          </Botao>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Campo id="clonar-origem" rotulo="De">
          <Seletor
            id="clonar-origem"
            valor={origem}
            aoMudarValor={(valor) => {
              setOrigem(valor);
              setDestinos((atual) => atual.filter((id) => id !== valor));
            }}
            opcoes={projeto.entidades.turmas.map((t) => ({ valor: t.id, rotulo: t.nome }))}
          />
        </Campo>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">
            Para
          </legend>
          <div className="rolagem-fina grid max-h-44 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {projeto.entidades.turmas
              .filter((t) => t.id !== origem)
              .map((turma) => (
                <label key={turma.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta toque:min-h-11">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#008241]"
                    checked={destinos.includes(turma.id)}
                    onChange={(e) =>
                      setDestinos(e.target.checked ? [...destinos, turma.id] : destinos.filter((id) => id !== turma.id))
                    }
                  />
                  {turma.nome}
                </label>
              ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">
            Professores
          </legend>
          <div className="flex flex-col gap-1.5">
            <label className="inline-flex min-h-8 items-center gap-2 text-sm text-tinta toque:min-h-11">
              <input
                type="radio"
                name="clonar-professores"
                className="size-4 accent-[#008241]"
                checked={manterProfessores}
                onChange={() => setManterProfessores(true)}
              />
              Manter os mesmos
            </label>
            <label className="inline-flex min-h-8 items-center gap-2 text-sm text-tinta toque:min-h-11">
              <input
                type="radio"
                name="clonar-professores"
                className="size-4 accent-[#008241]"
                checked={!manterProfessores}
                onChange={() => setManterProfessores(false)}
              />
              Deixar a definir
            </label>
          </div>
        </fieldset>
      </div>
    </Dialogo>
  );
}

export function TelaMatriz() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  // A vista inicial depende da tela, mas não muda com ela: girar o celular fecharia a célula em edição.
  const telaPequena = useTelaPequena();
  const [vista, setVista] = useState<"planilha" | "eventos">(telaPequena ? "eventos" : "planilha");
  // No celular a lista começa recolhida, uma linha por turma: são centenas de eventos.
  const [gruposAbertosDeInicio] = useState(!telaPequena);
  const [gruposAlternados, setGruposAlternados] = useState<ReadonlySet<string>>(new Set());
  const [dialogoEvento, setDialogoEvento] = useState(false);
  const [eventoEditando, setEventoEditando] = useState<EventoMatriz | null>(null);
  const [dialogoClonar, setDialogoClonar] = useState(false);
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();

  const prontidao = useMemo(() => (projeto ? calcularProntidao(projeto) : null), [projeto]);
  const saldosProfessores = useMemo(() => {
    const mapa = new Map<string, { saldoFolga: number }>();
    if (prontidao) for (const p of prontidao.professores) mapa.set(p.idProfessor, { saldoFolga: p.saldoFolga });
    return mapa;
  }, [prontidao]);

  if (!projeto || !prontidao) return null;

  const cargaPorTurma = new Map(prontidao.turmas.map((t) => [t.idTurma, t]));
  const alternarGrupo = (chave: string) =>
    setGruposAlternados((atual) => {
      const novo = new Set(atual);
      if (!novo.delete(chave)) novo.add(chave);
      return novo;
    });

  const removerEvento = (id: string) => {
    if (projeto.matrizCurricular.length <= 1) {
      avisar("erro", "A matriz curricular precisa manter ao menos um evento.");
      return;
    }
    const copia = structuredClone(projeto);
    copia.matrizCurricular = copia.matrizCurricular.filter((e) => e.id !== id);
    gravar(copia, "Evento removido da matriz.");
  };

  const professoresSobrecarregados = prontidao.professores.filter((p) => p.estado === "vermelho");

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Matriz curricular"
        acoes={
          <>
            <Botao variante="secundario" onClick={() => setDialogoClonar(true)}>
              <Copy aria-hidden="true" size={15} />
              Copiar entre turmas
            </Botao>
            <Botao
              variante="primario"
              onClick={() => {
                setEventoEditando(null);
                setDialogoEvento(true);
              }}
            >
              <Plus aria-hidden="true" size={16} />
              Novo evento
            </Botao>
          </>
        }
      />

      {aviso}

      <Abas value={vista} onValueChange={(valor) => setVista(valor as "planilha" | "eventos")}>
        <AbasLista>
          <Aba value="planilha">Planilha</Aba>
          <Aba value="eventos">Lista</Aba>
        </AbasLista>

        <PainelAba value="planilha" className="pt-4">
          <ContainerTabela
            legenda="Matriz curricular cruzada entre turmas e disciplinas"
            containerClassName="max-h-[62dvh]"
          >
            <CabecalhoTabela>
              <tr role="row">
                <CelulaCabecalho className="sticky left-0 z-20 min-w-[7rem] bg-papel sm:min-w-[9rem]">
                  Turma
                </CelulaCabecalho>
                {projeto.entidades.disciplinas.map((disciplina) => {
                  const cores = coresDisciplinaParaFundo(disciplina.corHex);
                  return (
                    <CelulaCabecalho key={disciplina.id} className="min-w-[7rem] align-bottom">
                      <Etiqueta
                        variante="disciplina"
                        fundo={cores.fundo}
                        texto={cores.texto}
                        className="whitespace-normal"
                      >
                        {disciplina.nome}
                      </Etiqueta>
                    </CelulaCabecalho>
                  );
                })}
              </tr>
            </CabecalhoTabela>
            <tbody role="rowgroup">
              {projeto.entidades.turmas.map((turma) => (
                <LinhaTabela key={turma.id}>
                  <CelulaCabecalhoLinha className="sticky left-0 z-10 bg-painel">
                    <span className="block max-w-[6rem] truncate sm:max-w-[9rem]">{turma.nome}</span>
                    <CargaTurma carga={cargaPorTurma.get(turma.id)!} />
                  </CelulaCabecalhoLinha>
                  {projeto.entidades.disciplinas.map((disciplina) => {
                    const eventosCelula = projeto.matrizCurricular.filter(
                      (e) => e.idDisciplina === disciplina.id && e.idTurmas.includes(turma.id),
                    );
                    const totalAulas = eventosCelula.reduce((s, e) => s + e.aulasSemanais, 0);
                    const professores = [...new Set(eventosCelula.flatMap((e) => e.idProfessores))];
                    return (
                      <CelulaTabela key={disciplina.id} className="p-1">
                        <Popovero
                          titulo={`${turma.nome} · ${disciplina.nome}`}
                          gatilho={
                            eventosCelula.length === 0 ? (
                              <span className="flex min-h-12 w-full min-w-[6rem] items-center justify-center rounded-sm border border-dashed border-borda bg-painel text-tinta-auxiliar hover:border-marca hover:text-marca-texto">
                                <Plus aria-hidden="true" size={14} />
                                <span className="sr-only">Adicionar</span>
                              </span>
                            ) : (
                              <span className="flex min-h-12 w-full min-w-[6rem] gap-1.5 rounded-sm border border-borda bg-painel px-1.5 py-1 text-left hover:border-marca hover:bg-marca-tinta/30">
                                <span className="text-sm font-semibold leading-tight tabular-nums text-tinta">
                                  {totalAulas}
                                  <span className="sr-only">{totalAulas === 1 ? " aula" : " aulas"}</span>
                                </span>
                                <span className="line-clamp-2 self-start pt-px text-xs leading-tight text-tinta-secundaria">
                                  {nomesProfessores(projeto, professores)}
                                </span>
                              </span>
                            )
                          }
                          classNameGatilho="w-full"
                        >
                          {(fechar) => (
                            <EditorCelula
                              projeto={projeto}
                              turma={turma}
                              disciplinaId={disciplina.id}
                              eventos={eventosCelula}
                              saldos={saldosProfessores}
                              fechar={fechar}
                              aoGravar={tentarGravar}
                            />
                          )}
                        </Popovero>
                      </CelulaTabela>
                    );
                  })}
                </LinhaTabela>
              ))}
            </tbody>
          </ContainerTabela>
        </PainelAba>

        <PainelAba value="eventos" className="pt-4">
          {projeto.matrizCurricular.length === 0 ? (
            <EstadoVazio
              titulo="Nenhum evento na matriz"
              descricao="Cada evento junta disciplina, turmas, professores e número de aulas por semana."
            />
          ) : (
            <ContainerTabela legenda="Eventos da matriz, por turma" emCartoes>
              <CabecalhoTabela>
                <tr role="row">
                  <CelulaCabecalho>Disciplina</CelulaCabecalho>
                  <CelulaCabecalho className="text-right">Aulas</CelulaCabecalho>
                  <CelulaCabecalho>Professores</CelulaCabecalho>
                  <CelulaCabecalho>Blocos e sala</CelulaCabecalho>
                  <CelulaCabecalho>
                    <span className="sr-only">Ações</span>
                  </CelulaCabecalho>
                </tr>
              </CabecalhoTabela>
              {agruparPorTurmas(projeto, prontidao.turmas).map((grupo) => {
                const aberto = gruposAbertosDeInicio !== gruposAlternados.has(grupo.chave);
                return (
                  <tbody key={grupo.chave} role="rowgroup">
                    <LinhaTabela className="border-b bg-papel">
                      <th
                        scope="rowgroup"
                        role="rowheader"
                        colSpan={5}
                        data-celula="grupo"
                        className="p-0 text-left font-semibold text-tinta"
                      >
                        <button
                          type="button"
                          aria-expanded={aberto}
                          onClick={() => alternarGrupo(grupo.chave)}
                          className="flex min-h-10 w-full items-center gap-2 px-2.5 text-left text-sm toque:min-h-12 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
                        >
                          <ChevronRight
                            aria-hidden="true"
                            size={16}
                            className={cn("text-tinta-auxiliar transition-transform", aberto && "rotate-90")}
                          />
                          <span className="min-w-0 flex-1">{grupo.titulo}</span>
                          {grupo.carga ? <CargaTurma carga={grupo.carga} /> : null}
                        </button>
                      </th>
                    </LinhaTabela>
                    {aberto
                      ? grupo.eventos.map((evento) => {
                          const disciplina = projeto.entidades.disciplinas.find((d) => d.id === evento.idDisciplina);
                          const cores = coresDisciplinaParaFundo(disciplina?.corHex ?? "#EEF0ED");
                          const nome = disciplina?.nome ?? evento.idDisciplina;
                          const detalhes = particularidades(projeto, evento);
                          return (
                            <LinhaTabela key={evento.id}>
                              <CelulaTabela data-celula="titulo">
                                <Etiqueta variante="disciplina" fundo={cores.fundo} texto={cores.texto}>
                                  {nome}
                                </Etiqueta>
                              </CelulaTabela>
                              <CelulaTabela className="text-right tabular-nums">
                                {evento.aulasSemanais}
                                <span className="hidden cartao:inline">
                                  {evento.aulasSemanais === 1 ? " aula" : " aulas"}
                                </span>
                              </CelulaTabela>
                              <CelulaTabela className={evento.idProfessores.length === 0 ? "text-atencao-texto" : undefined}>
                                {nomesProfessores(projeto, evento.idProfessores)}
                              </CelulaTabela>
                              <CelulaTabela
                                data-celula={detalhes ? undefined : "so-tabela"}
                                className="text-tinta-secundaria"
                              >
                                {detalhes}
                              </CelulaTabela>
                              <CelulaTabela data-celula="acoes">
                                <div className="flex justify-end gap-1">
                                  <BotaoDica
                                    rotulo={`Editar ${nome}`}
                                    tamanhoIcone="sm"
                                    onClick={() => {
                                      setEventoEditando(evento);
                                      setDialogoEvento(true);
                                    }}
                                  >
                                    <Pencil aria-hidden="true" size={14} />
                                  </BotaoDica>
                                  <BotaoDica
                                    rotulo={`Remover ${nome}`}
                                    tamanhoIcone="sm"
                                    onClick={() => removerEvento(evento.id)}
                                  >
                                    <Trash2 aria-hidden="true" size={14} />
                                  </BotaoDica>
                                </div>
                              </CelulaTabela>
                            </LinhaTabela>
                          );
                        })
                      : null}
                  </tbody>
                );
              })}
            </ContainerTabela>
          )}
        </PainelAba>
      </Abas>

      {professoresSobrecarregados.length > 0 ? (
        <p
          role="alert"
          className="sticky bottom-[var(--altura-nav)] z-20 -mx-3 border-t border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs font-medium text-erro-texto max-md:line-clamp-2 sm:-mx-4 sm:px-4 md:truncate tela-baixa:static"
        >
          {professoresSobrecarregados.slice(0, 4).map((p) => `${p.nome}: ${descreverCarga(p)}`).join("; ")}
          {professoresSobrecarregados.length > 4 ? ` e mais ${professoresSobrecarregados.length - 4}` : ""}
        </p>
      ) : null}

      {dialogoEvento ? (
        <DialogoEvento
          key={eventoEditando?.id ?? "novo-evento"}
          projeto={projeto}
          eventoInicial={eventoEditando}
          aoMudarAberto={(aberto) => {
            setDialogoEvento(aberto);
            if (!aberto) setEventoEditando(null);
          }}
          aoConcluir={tentarGravar}
        />
      ) : null}
      {dialogoClonar ? (
        <DialogoClonar
          projeto={projeto}
          aoMudarAberto={setDialogoClonar}
          aoConcluir={tentarGravar}
        />
      ) : null}
    </div>
  );
}
