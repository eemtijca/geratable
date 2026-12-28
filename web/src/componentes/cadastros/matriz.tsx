"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import { Aba, Abas, AbasLista, PainelAba } from "../ui/abas";
import { Etiqueta } from "../ui/etiqueta";
import { Popovero } from "../ui/popovero";
import { Interruptor } from "../ui/interruptor";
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
import { calcularProntidao } from "../../dominio/prontidao";
import { clonarEstruturaMatriz } from "../../dominio/operacoes";
import { gerarId } from "../../dominio/utilidades";

const MODOS_GEMINACAO: { valor: EventoMatriz["modoGeminacao"]; rotulo: string }[] = [
  { valor: "livre", rotulo: "Livre" },
  { valor: "rigido", rotulo: "Rígido (blocos fixos)" },
  { valor: "preferencial", rotulo: "Preferencial" },
  { valor: "proibido", rotulo: "Proibido" },
];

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

function nomesTurmas(projeto: ProjetoGrade, ids: string[]): string {
  return ids
    .map((id) => projeto.entidades.turmas.find((t) => t.id === id)?.nome ?? id)
    .join(", ");
}

function FormularioCelula({
  projeto,
  turma,
  disciplinaId,
  evento,
  saldos,
  eventosCount,
  aoSalvar,
  aoRemover,
  fechar,
}: {
  projeto: ProjetoGrade;
  turma: Turma;
  disciplinaId: string;
  evento: EventoMatriz | null;
  saldos: Map<string, { saldoFolga: number }>;
  eventosCount: number;
  aoSalvar: (copia: ProjetoGrade, mensagem: string) => void;
  aoRemover: (copia: ProjetoGrade, mensagem: string) => void;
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
    setErro(null);
    aoSalvar(copia, evento ? "Evento atualizado." : "Evento adicionado à matriz.");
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
    setErro(null);
    aoRemover(copia, "Evento removido da matriz.");
    fechar();
  };

  return (
    <div className="flex flex-col gap-3">
      {erro ? (
        <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-2.5 py-2 text-xs text-erro-texto">
          {erro}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <Etiqueta variante="disciplina" fundo={coresDisciplinaParaFundo(disciplina?.corHex ?? "#EEF0ED").fundo} texto={coresDisciplinaParaFundo(disciplina?.corHex ?? "#EEF0ED").texto}>
          {disciplina?.nome ?? disciplinaId}
        </Etiqueta>
        <Etiqueta>{turma.nome}</Etiqueta>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Campo id={`cel-prof-${turma.id}-${disciplinaId}`} rotulo="Professor habilitado" obrigatorio className="sm:col-span-2">
          {habilitados.length === 0 ? (
            <p className="rounded-md border border-atencao-texto/40 bg-atencao-fundo px-2.5 py-1.5 text-xs text-atencao-texto">
              Nenhum professor habilitado em {disciplina?.nome ?? disciplinaId}. Ajuste as habilitações em Professores.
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
        <Campo id={`cel-aulas-${turma.id}-${disciplinaId}`} rotulo="Aulas semanais" obrigatorio>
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
          dica="Ex.: 2;1 — inteiros de 1 a 3 cuja soma é igual às aulas."
          obrigatorio
        >
          <Entrada
            id={`cel-blocos-${turma.id}-${disciplinaId}`}
            value={blocos}
            onChange={(e) => setBlocos(e.target.value)}
          />
        </Campo>
        <Campo id={`cel-modo-${turma.id}-${disciplinaId}`} rotulo="Geminação" obrigatorio>
          <Seletor
            id={`cel-modo-${turma.id}-${disciplinaId}`}
            valor={modo}
            aoMudarValor={(valor) => setModo(valor as EventoMatriz["modoGeminacao"])}
            opcoes={MODOS_GEMINACAO}
          />
        </Campo>
        <Campo id={`cel-max-${turma.id}-${disciplinaId}`} rotulo="Máximo por dia" obrigatorio>
          <Entrada
            id={`cel-max-${turma.id}-${disciplinaId}`}
            type="number"
            min={1}
            max={15}
            value={maxDia}
            onChange={(e) => setMaxDia(e.target.value)}
          />
        </Campo>
        <Campo id={`cel-req-${turma.id}-${disciplinaId}`} rotulo="Requisito de sala" obrigatorio className="sm:col-span-2">
          <Seletor
            id={`cel-req-${turma.id}-${disciplinaId}`}
            valor={requisito}
            aoMudarValor={(valor) => setRequisito(valor as EventoMatriz["requisitoSala"]["modo"])}
            opcoes={REQUISITOS}
          />
        </Campo>
        {requisito === "sala_especifica" ? (
          <Campo id={`cel-sala-${turma.id}-${disciplinaId}`} rotulo="Sala específica" obrigatorio className="sm:col-span-2">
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
          <Campo id={`cel-grupo-${turma.id}-${disciplinaId}`} rotulo="Grupo de recursos" obrigatorio className="sm:col-span-2">
            <Seletor
              id={`cel-grupo-${turma.id}-${disciplinaId}`}
              valor={idGrupo}
              aoMudarValor={setIdGrupo}
              placeholder="Selecione o grupo"
              opcoes={projeto.entidades.gruposRecursos.map((g) => ({ valor: g.id, rotulo: g.nome }))}
            />
          </Campo>
        ) : null}
        <div className="flex items-center gap-2 sm:col-span-2">
          <Interruptor
            id={`cel-dividir-${turma.id}-${disciplinaId}`}
            marcado={permiteDividir}
            aoMudarMarcado={setPermiteDividir}
          />
          <label htmlFor={`cel-dividir-${turma.id}-${disciplinaId}`} className="text-xs text-tinta-secundaria">
            Permite dividir bloco no intervalo
          </label>
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2 border-t border-borda pt-2">
        {evento ? (
          <Botao variante="discreto" tamanho="sm" onClick={remover} disabled={eventosCount <= 0}>
            <Trash2 aria-hidden="true" size={14} />
            Remover evento
          </Botao>
        ) : (
          <span className="text-[11px] text-tinta-auxiliar">Novo evento para esta célula</span>
        )}
        <Botao variante="primario" tamanho="sm" onClick={salvar}>
          {evento ? "Salvar alterações" : "Adicionar evento"}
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
  aoMensagem,
}: {
  projeto: ProjetoGrade;
  turma: Turma;
  disciplinaId: string;
  eventos: EventoMatriz[];
  saldos: Map<string, { saldoFolga: number }>;
  fechar: () => void;
  aoMensagem: (texto: string) => void;
}) {
  const [editandoId, setEditandoId] = useState<string | null>(eventos[0]?.id ?? null);
  const evento = editandoId ? eventos.find((e) => e.id === editandoId) ?? null : null;
  return (
    <div className="flex flex-col gap-2">
      {eventos.length > 1 || (eventos.length >= 1 && editandoId === null) ? (
        <div>
          <label htmlFor={`cel-escolha-${turma.id}-${disciplinaId}`} className="mb-1 block text-xs font-semibold text-tinta-secundaria">
            Evento desta célula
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
              { valor: "__novo__", rotulo: "Adicionar novo evento nesta célula" },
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
        aoSalvar={(copia, mensagem) => {
          useArmazenamentoProjeto.getState().substituirProjeto(copia);
          aoMensagem(mensagem);
        }}
        aoRemover={(copia, mensagem) => {
          useArmazenamentoProjeto.getState().substituirProjeto(copia);
          aoMensagem(mensagem);
        }}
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
  aoConcluir: (copia: ProjetoGrade, mensagem: string) => void;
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
    setErro(null);
    aoConcluir(copia, eventoInicial ? "Evento atualizado." : "Evento criado.");
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo={eventoInicial ? "Editar evento da matriz" : "Novo evento da matriz"}
      descricao="Eventos podem reunir várias turmas e professores, inclusive aulas conjuntas e subgrupos."
      largura="lg"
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
        {erro ? (
          <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto sm:col-span-2">
            {erro}
          </p>
        ) : null}
        <Campo id="ev-disciplina" rotulo="Disciplina" obrigatorio className="sm:col-span-2">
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
            opcoes={projeto.entidades.disciplinas.map((d) => ({ valor: d.id, rotulo: `${d.sigla} · ${d.nome}` }))}
          />
        </Campo>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Turmas</legend>
          <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {projeto.entidades.turmas.map((turma) => (
              <label key={turma.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta">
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
            Professores habilitados em {projeto.entidades.disciplinas.find((d) => d.id === idDisciplina)?.nome ?? "—"}
          </legend>
          <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {habilitados.length === 0 ? (
              <p className="text-xs text-atencao-texto">Nenhum professor habilitado nesta disciplina.</p>
            ) : (
              habilitados.map((professor) => (
                <label key={professor.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta">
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
        <Campo id="ev-aulas" rotulo="Aulas semanais" obrigatorio>
          <Entrada id="ev-aulas" type="number" min={1} max={100} value={aulas} onChange={(e) => setAulas(e.target.value)} />
        </Campo>
        <Campo id="ev-blocos" rotulo="Padrão de blocos" dica="Ex.: 2;2;1" obrigatorio>
          <Entrada id="ev-blocos" value={blocos} onChange={(e) => setBlocos(e.target.value)} />
        </Campo>
        <Campo id="ev-modo" rotulo="Geminação" obrigatorio>
          <Seletor
            id="ev-modo"
            valor={modo}
            aoMudarValor={(valor) => setModo(valor as EventoMatriz["modoGeminacao"])}
            opcoes={MODOS_GEMINACAO}
          />
        </Campo>
        <Campo id="ev-max" rotulo="Máximo de aulas por dia" obrigatorio>
          <Entrada id="ev-max" type="number" min={1} max={15} value={maxDia} onChange={(e) => setMaxDia(e.target.value)} />
        </Campo>
        <Campo id="ev-req" rotulo="Requisito de sala" obrigatorio>
          <Seletor
            id="ev-req"
            valor={requisito}
            aoMudarValor={(valor) => setRequisito(valor as EventoMatriz["requisitoSala"]["modo"])}
            opcoes={REQUISITOS}
          />
        </Campo>
        {requisito === "sala_especifica" ? (
          <Campo id="ev-sala" rotulo="Sala específica" obrigatorio>
            <Seletor
              id="ev-sala"
              valor={idSala}
              aoMudarValor={setIdSala}
              opcoes={projeto.entidades.salas.map((s) => ({ valor: s.id, rotulo: s.nome }))}
            />
          </Campo>
        ) : null}
        {requisito === "grupo_recursos" ? (
          <Campo id="ev-grupo" rotulo="Grupo de recursos" obrigatorio>
            <Seletor
              id="ev-grupo"
              valor={idGrupo}
              aoMudarValor={setIdGrupo}
              opcoes={projeto.entidades.gruposRecursos.map((g) => ({ valor: g.id, rotulo: g.nome }))}
            />
          </Campo>
        ) : null}
        <div className="flex items-center gap-2 sm:col-span-2">
          <Interruptor id="ev-permite" marcado={permite} aoMudarMarcado={setPermite} />
          <label htmlFor="ev-permite" className="text-sm text-tinta">
            Permite dividir bloco em intervalo/almoço
          </label>
        </div>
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
  aoConcluir: (copia: ProjetoGrade, mensagem: string) => void;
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
      aoConcluir(
        resultado.projeto,
        `${resultado.idsEventosCriados.length} evento(s) copiado(s)${manterProfessores ? " mantendo professores." : " com docentes a definir."}`,
      );
      aoMudarAberto(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao copiar estrutura.");
    }
  };

  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo="Copiar estrutura para..."
      descricao="Duplica os eventos de uma turma nas disciplinas, cargas e blocos para turmas paralelas. A cópia inteira é uma única ação."
      largura="md"
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={clonar}>
            Copiar estrutura
          </Botao>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {erro ? (
          <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto">
            {erro}
          </p>
        ) : null}
        <Campo id="clonar-origem" rotulo="Turma de origem" obrigatorio>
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
            Turmas de destino
          </legend>
          <div className="grid max-h-44 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {projeto.entidades.turmas
              .filter((t) => t.id !== origem)
              .map((turma) => (
                <label key={turma.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta">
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
            Professores nos eventos copiados
          </legend>
          <div className="flex flex-col gap-1.5">
            <label className="inline-flex min-h-8 items-center gap-2 text-sm text-tinta">
              <input
                type="radio"
                name="clonar-professores"
                className="size-4 accent-[#008241]"
                checked={manterProfessores}
                onChange={() => setManterProfessores(true)}
              />
              Manter os mesmos professores da turma de origem
            </label>
            <label className="inline-flex min-h-8 items-center gap-2 text-sm text-tinta">
              <input
                type="radio"
                name="clonar-professores"
                className="size-4 accent-[#008241]"
                checked={!manterProfessores}
                onChange={() => setManterProfessores(false)}
              />
              Limpar professores (eventos ficam com docente a definir para atribuir depois)
            </label>
          </div>
        </fieldset>
      </div>
    </Dialogo>
  );
}

function assinarTelaPequena(callback: () => void): () => void {
  const midia = window.matchMedia("(max-width: 767px)");
  midia.addEventListener("change", callback);
  return () => midia.removeEventListener("change", callback);
}

function useTelaPequena(): boolean {
  return useSyncExternalStore(
    assinarTelaPequena,
    () => window.matchMedia("(max-width: 767px)").matches,
    () => false,
  );
}

export function TelaMatriz() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const telaPequena = useTelaPequena();
  const [vistaEscolhida, setVistaEscolhida] = useState<"planilha" | "eventos" | null>(null);
  const vista = vistaEscolhida ?? (telaPequena ? "eventos" : "planilha");
  const [dialogoEvento, setDialogoEvento] = useState(false);
  const [eventoEditando, setEventoEditando] = useState<EventoMatriz | null>(null);
  const [dialogoClonar, setDialogoClonar] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const prontidao = useMemo(() => (projeto ? calcularProntidao(projeto) : null), [projeto]);
  const saldosProfessores = useMemo(() => {
    const mapa = new Map<string, { saldoFolga: number }>();
    if (prontidao) for (const p of prontidao.professores) mapa.set(p.idProfessor, { saldoFolga: p.saldoFolga });
    return mapa;
  }, [prontidao]);

  if (!projeto || !prontidao) return null;

  const mensagemSucesso = (texto: string) => {
    setErro(null);
    setMensagem(texto);
  };

  const removerEvento = (id: string) => {
    if (projeto.matrizCurricular.length <= 1) {
      setErro("A matriz curricular precisa manter ao menos um evento.");
      return;
    }
    const copia = structuredClone(projeto);
    copia.matrizCurricular = copia.matrizCurricular.filter((e) => e.id !== id);
    useArmazenamentoProjeto.getState().substituirProjeto(copia);
    mensagemSucesso("Evento removido da matriz.");
  };

  const professoresSobrecarregados = prontidao.professores.filter((p) => p.estado === "vermelho");

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Matriz curricular"
        descricao="Planeje disciplinas, professores, cargas, blocos geminados e requisitos de sala. As duas visões editam a mesma matriz."
        acoes={
          <>
            <Botao variante="secundario" onClick={() => setDialogoClonar(true)}>
              <Copy aria-hidden="true" size={15} />
              Copiar estrutura para...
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

      {erro ? (
        <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto">
          {erro}
        </p>
      ) : null}
      {mensagem ? (
        <p role="status" className="rounded-md border border-valido-texto/40 bg-valido-fundo px-3 py-2 text-xs text-valido-texto">
          {mensagem}
        </p>
      ) : null}

      <Abas value={vista} onValueChange={(valor) => setVistaEscolhida(valor as "planilha" | "eventos")}>
        <AbasLista>
          <Aba value="planilha">Planilha cruzada</Aba>
          <Aba value="eventos">Lista de eventos ({projeto.matrizCurricular.length})</Aba>
        </AbasLista>

        <PainelAba value="planilha" className="pt-4">
          <p className="mb-2 text-xs text-tinta-secundaria">
            Clique em uma célula para editar rapidamente professor, aulas, blocos e sala. Células com
            eventos mostram carga, docente e padrão de blocos.
          </p>
          <ContainerTabela
            legenda="Matriz curricular cruzada entre turmas e disciplinas"
            containerClassName="max-h-[62dvh]"
          >
            <CabecalhoTabela>
              <tr>
                <CelulaCabecalho className="sticky left-0 z-20 min-w-[9rem] bg-papel">
                  Turma
                </CelulaCabecalho>
                {projeto.entidades.disciplinas.map((disciplina) => {
                  const cores = coresDisciplinaParaFundo(disciplina.corHex);
                  return (
                    <CelulaCabecalho key={disciplina.id} className="min-w-[7rem]">
                      <Etiqueta variante="disciplina" fundo={cores.fundo} texto={cores.texto}>
                        {disciplina.sigla}
                      </Etiqueta>
                      <span className="mt-1 block max-w-[8rem] truncate text-[10px] font-medium normal-case tracking-normal text-tinta-secundaria">
                        {disciplina.nome}
                      </span>
                    </CelulaCabecalho>
                  );
                })}
              </tr>
            </CabecalhoTabela>
            <tbody>
              {projeto.entidades.turmas.map((turma) => (
                <LinhaTabela key={turma.id}>
                  <CelulaCabecalhoLinha className="sticky left-0 z-10 bg-painel">
                    <span className="block max-w-[9rem] truncate">{turma.nome}</span>
                    <span className="text-[10px] font-normal text-tinta-auxiliar">
                      {projeto.calendario.turnos.find((t) => t.id === turma.idTurno)?.nome ?? turnoNome(projeto, turma)}
                    </span>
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
                          descricao="Edição rápida do evento desta célula"
                          gatilho={
                            eventosCelula.length === 0 ? (
                              <span className="flex min-h-[3.75rem] w-full min-w-[6rem] flex-col items-center justify-center rounded-sm border border-dashed border-borda bg-painel px-1.5 py-1 text-xs text-tinta-auxiliar hover:border-marca hover:text-marca-texto">
                                <Plus aria-hidden="true" size={14} />
                                Adicionar
                              </span>
                            ) : (
                              <span className="flex min-h-[3.75rem] w-full min-w-[6rem] flex-col rounded-sm border border-borda bg-painel px-1.5 py-1.5 text-left hover:border-marca hover:bg-marca-tinta/30">
                                <span className="text-xs font-semibold tabular-nums text-tinta">
                                  {totalAulas} aula{totalAulas === 1 ? "" : "s"}
                                </span>
                                <span className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-tinta-secundaria">
                                  {nomesProfessores(projeto, professores)}
                                </span>
                                <span className="mt-0.5 text-[10px] tabular-nums text-tinta-auxiliar">
                                  {eventosCelula.map((e) => formatarBlocos(e.padraoBlocos)).join(" + ")}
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
                              aoMensagem={mensagemSucesso}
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
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-tinta-secundaria">
              Lista ideal para criar aulas conjuntas, eventos de subgrupos e conferir todos os campos.
            </p>
          </div>
          {projeto.matrizCurricular.length === 0 ? (
            <EstadoVazio
              titulo="Nenhum evento na matriz"
              descricao="Crie um evento para vincular disciplina, turmas, professores e requisitos de sala."
            />
          ) : (
            <ContainerTabela legenda="Lista de eventos da matriz curricular">
              <CabecalhoTabela>
                <tr>
                  <CelulaCabecalho>Disciplina</CelulaCabecalho>
                  <CelulaCabecalho>Turmas</CelulaCabecalho>
                  <CelulaCabecalho>Professores</CelulaCabecalho>
                  <CelulaCabecalho className="text-right">Aulas</CelulaCabecalho>
                  <CelulaCabecalho>Blocos / geminação</CelulaCabecalho>
                  <CelulaCabecalho>Requisito de sala</CelulaCabecalho>
                  <CelulaCabecalho className="text-right">Ações</CelulaCabecalho>
                </tr>
              </CabecalhoTabela>
              <tbody>
                {projeto.matrizCurricular.map((evento) => {
                  const disciplina = projeto.entidades.disciplinas.find((d) => d.id === evento.idDisciplina);
                  const cores = coresDisciplinaParaFundo(disciplina?.corHex ?? "#EEF0ED");
                  const requisitoTexto =
                    evento.requisitoSala.modo === "sala_especifica"
                      ? `Sala: ${projeto.entidades.salas.find((s) => s.id === evento.requisitoSala.idSala)?.nome ?? "—"}`
                      : evento.requisitoSala.modo === "grupo_recursos"
                        ? `Grupo: ${projeto.entidades.gruposRecursos.find((g) => g.id === evento.requisitoSala.idGrupoRecursos)?.nome ?? "—"}`
                        : REQUISITOS.find((r) => r.valor === evento.requisitoSala.modo)?.rotulo ?? evento.requisitoSala.modo;
                  return (
                    <LinhaTabela key={evento.id}>
                      <CelulaTabela>
                        <Etiqueta variante="disciplina" fundo={cores.fundo} texto={cores.texto}>
                          {disciplina?.sigla ?? evento.idDisciplina}
                        </Etiqueta>
                        <span className="mt-1 block text-xs text-tinta-secundaria">{disciplina?.nome}</span>
                      </CelulaTabela>
                      <CelulaTabela className="text-xs">{nomesTurmas(projeto, evento.idTurmas)}</CelulaTabela>
                      <CelulaTabela className="text-xs">{nomesProfessores(projeto, evento.idProfessores)}</CelulaTabela>
                      <CelulaTabela className="text-right tabular-nums">{evento.aulasSemanais}</CelulaTabela>
                      <CelulaTabela className="text-xs text-tinta-secundaria">
                        {formatarBlocos(evento.padraoBlocos)} ·{" "}
                        {MODOS_GEMINACAO.find((m) => m.valor === evento.modoGeminacao)?.rotulo ?? evento.modoGeminacao}
                        <span className="block text-[10px] text-tinta-auxiliar">
                          máx. {evento.maximoAulasPorDia}/dia · {evento.permiteDividirNoIntervalo ? "divide no intervalo" : "não divide no intervalo"}
                        </span>
                      </CelulaTabela>
                      <CelulaTabela className="text-xs">{requisitoTexto}</CelulaTabela>
                      <CelulaTabela>
                        <div className="flex justify-end gap-1">
                          <BotaoDica
                            rotulo="Editar evento"
                            tamanhoIcone="sm"
                            onClick={() => {
                              setEventoEditando(evento);
                              setDialogoEvento(true);
                            }}
                          >
                            <Pencil aria-hidden="true" size={14} />
                          </BotaoDica>
                          <BotaoDica rotulo="Remover evento" tamanhoIcone="sm" onClick={() => removerEvento(evento.id)}>
                            <Trash2 aria-hidden="true" size={14} />
                          </BotaoDica>
                        </div>
                      </CelulaTabela>
                    </LinhaTabela>
                  );
                })}
              </tbody>
            </ContainerTabela>
          )}
        </PainelAba>
      </Abas>

      <div className="sticky bottom-16 z-20 -mx-3 border-t border-borda bg-painel px-3 py-2 sm:-mx-4 sm:px-4 md:bottom-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-tinta-secundaria">
            Saldo de carga
          </span>
          <div className="rolagem-fina flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5">
            {prontidao.turmas.map((turma) => (
              <span
                key={turma.idTurma}
                title={`${turma.nome}: ${turma.aulasPlanejadas} de ${turma.capacidadeSemanal} aulas planejadas (${turma.taxaPreenchimento.toFixed(1)}%)`}
                className={
                  turma.estado === "vermelho"
                    ? "inline-flex shrink-0 items-center gap-1 rounded-sm border border-erro-texto/40 bg-erro-fundo px-1.5 py-0.5 text-[11px] tabular-nums text-erro-texto"
                    : turma.estado === "ambar"
                      ? "inline-flex shrink-0 items-center gap-1 rounded-sm border border-atencao-texto/40 bg-atencao-fundo px-1.5 py-0.5 text-[11px] tabular-nums text-atencao-texto"
                      : "inline-flex shrink-0 items-center gap-1 rounded-sm border border-borda bg-papel px-1.5 py-0.5 text-[11px] tabular-nums text-tinta-secundaria"
                }
              >
                <span className="max-w-[8rem] truncate font-medium">{turma.nome}</span>
                <span>
                  {turma.aulasPlanejadas}/{turma.capacidadeSemanal}
                </span>
              </span>
            ))}
          </div>
        </div>
        {professoresSobrecarregados.length > 0 ? (
          <p role="alert" className="mt-1 truncate text-[11px] font-medium text-erro-texto">
            Sobrecarga docente: {professoresSobrecarregados.slice(0, 4).map((p) => `${p.nome} (${p.aulasAtribuidas}/${p.cargaSemanalMaxima})`).join("; ")}
            {professoresSobrecarregados.length > 4 ? ` e mais ${professoresSobrecarregados.length - 4}` : ""}
          </p>
        ) : (
          <p className="mt-1 text-[11px] text-tinta-auxiliar">Nenhuma sobrecarga docente detectada.</p>
        )}
      </div>

      {dialogoEvento ? (
        <DialogoEvento
          key={eventoEditando?.id ?? "novo-evento"}
          projeto={projeto}
          eventoInicial={eventoEditando}
          aoMudarAberto={(aberto) => {
            setDialogoEvento(aberto);
            if (!aberto) setEventoEditando(null);
          }}
          aoConcluir={(copia, texto) => {
            useArmazenamentoProjeto.getState().substituirProjeto(copia);
            mensagemSucesso(texto);
          }}
        />
      ) : null}
      {dialogoClonar ? (
        <DialogoClonar
          projeto={projeto}
          aoMudarAberto={setDialogoClonar}
          aoConcluir={(copia, texto) => {
            useArmazenamentoProjeto.getState().substituirProjeto(copia);
            mensagemSucesso(texto);
          }}
        />
      ) : null}
    </div>
  );
}

function turnoNome(projeto: ProjetoGrade, turma: Turma): string {
  return projeto.calendario.turnos.find((t) => t.id === turma.idTurno)?.nome ?? turma.idTurno;
}
