"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao, useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, CampoBusca, Entrada, useBusca } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Gaveta } from "../ui/gaveta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { useTelaEstreita } from "../ui/midia";
import { SeletorMultiplo } from "../ui/seletor-multiplo";
import { EstadoVazio } from "../ui/tabela";
import { cn } from "../ui/utilitarios";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import type { Professor } from "../../contratos/entidades";
import { guardarNaLista } from "../../dominio/cadastros";
import { calcularProntidao, descreverCarga } from "../../dominio/prontidao";
import { enumerar, gerarId, normalizarTexto } from "../../dominio/utilidades";
import { Disponibilidade } from "./disponibilidade";

const NOVO_PROFESSOR: Professor = {
  id: "",
  nome: "",
  disciplinasHabilitadas: [],
  cargaSemanalMinima: 0,
  cargaSemanalMaxima: 20,
  maximoAulasDiarias: 5,
  maximoAulasConsecutivas: 5,
  maximoDiasTrabalho: 5,
  disponibilidade: [],
};

export function TelaProfessores() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const idAberto = useInterfaceGrade((s) => s.idProfessorAberto);
  const abrir = useInterfaceGrade((s) => s.abrirProfessor);
  const { buscavel, busca, setBusca } = useBusca(projeto?.entidades.professores.length ?? 0);
  const { aviso, gravar, tentarGravar } = useEdicao();
  /** O que o diálogo está editando. Fica aqui para não se perder quando girar o tablet troca a gaveta pelo painel. */
  const [rascunho, setRascunho] = useState<Professor | null>(null);
  const telaEstreita = useTelaEstreita();

  if (!projeto) return null;
  const { professores, disciplinas } = projeto.entidades;
  const cargas = new Map(calcularProntidao(projeto).professores.map((carga) => [carga.idProfessor, carga]));
  const encontrados = professores.filter(({ nome }) => normalizarTexto(nome).includes(normalizarTexto(busca)));
  const selecionado = professores.find(({ id }) => id === idAberto) ?? (telaEstreita ? undefined : professores[0]);

  const dialogo = rascunho ? (
    <DialogoProfessor
      projeto={projeto}
      tentarGravar={tentarGravar}
      aoFechar={() => setRascunho(null)}
      dados={rascunho}
      aoMudar={setRascunho}
    />
  ) : null;
  const detalhe = selecionado ? (
    <div className="flex min-w-0 flex-col gap-4">
      <Lista>
        <LinhaQueAbre acao="Editar professor" aoAbrir={() => setRascunho(selecionado)}>
          <span className={cn("w-full font-semibold", telaEstreita && "sr-only")}>{selecionado.nome}</span>
          <span className="w-full">
            {enumerar(
              disciplinas.filter(({ id }) => selecionado.disciplinasHabilitadas.includes(id)).map(({ nome }) => nome),
            )}
          </span>
          <span className="w-full text-xs text-tinta-secundaria">{descreverLimites(selecionado)}</span>
        </LinhaQueAbre>
      </Lista>
      <Disponibilidade
        key={selecionado.id}
        professor={selecionado}
        projeto={projeto}
        aulasAtribuidas={cargas.get(selecionado.id)?.aulasAtribuidas ?? 0}
        gravar={gravar}
      />
    </div>
  ) : null;
  const naGaveta = telaEstreita && selecionado !== undefined;

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Professores e disponibilidade"
        acoes={
          <Botao variante="primario" onClick={() => setRascunho(NOVO_PROFESSOR)}>
            <Plus aria-hidden="true" size={16} />
            Novo professor
          </Botao>
        }
      />

      {naGaveta ? null : aviso}

      <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          {buscavel ? (
            <CampoBusca rotulo="Buscar professor" value={busca} onChange={(e) => setBusca(e.target.value)} />
          ) : null}
          {encontrados.length === 0 ? (
            <EstadoVazio titulo={busca ? "Nenhum professor encontrado" : "Nenhum professor cadastrado"} />
          ) : (
            <Lista rotulo="Professores cadastrados" className="rolagem-fina lg:max-h-[65dvh] lg:overflow-y-auto">
              {encontrados.map((professor) => {
                const carga = cargas.get(professor.id);
                return (
                  <LinhaQueAbre
                    key={professor.id}
                    acao="Abrir professor"
                    aoAbrir={() => abrir(professor.id)}
                    atual={!telaEstreita && professor === selecionado}
                  >
                    <span className="w-full truncate font-medium">{professor.nome}</span>
                    <span
                      className={cn(
                        "w-full text-xs tabular-nums text-tinta-secundaria",
                        carga?.estado === "vermelho" && "font-medium text-erro-texto",
                        carga?.estado === "ambar" && "font-medium text-atencao-texto",
                      )}
                    >
                      {carga ? descreverCarga(carga) : null}
                    </span>
                  </LinhaQueAbre>
                );
              })}
            </Lista>
          )}
        </div>

        {naGaveta ? (
          <Gaveta aberto aoMudarAberto={() => abrir(null)} titulo={selecionado.nome}>
            {detalhe}
            {aviso}
            {dialogo}
          </Gaveta>
        ) : (
          detalhe
        )}
      </div>

      {naGaveta ? null : dialogo}
    </div>
  );
}

function descreverLimites(professor: Professor): string {
  const { cargaSemanalMinima, cargaSemanalMaxima, maximoAulasDiarias, maximoAulasConsecutivas, maximoDiasTrabalho } =
    professor;
  const semana = cargaSemanalMinima > 0 ? `De ${cargaSemanalMinima} a` : "Até";
  return `${semana} ${cargaSemanalMaxima} aulas por semana, ${maximoAulasDiarias} por dia, ${maximoAulasConsecutivas} seguidas e ${maximoDiasTrabalho} dias.`;
}

type LimiteDoProfessor = {
  [Campo in keyof Professor]: Professor[Campo] extends number ? Campo : never;
}[keyof Professor];

function DialogoProfessor({
  projeto,
  tentarGravar,
  aoFechar,
  dados,
  aoMudar,
}: EditorProps & { dados: Professor; aoMudar: (dados: Professor) => void }) {
  const { disciplinas, professores } = projeto.entidades;
  const { erro, setErro, concluir, excluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);

  const salvar = () => {
    const nome = dados.nome.trim();
    if (!nome || dados.disciplinasHabilitadas.length === 0) return setErro("Informe o nome e ao menos uma disciplina.");
    if (dados.cargaSemanalMinima > dados.cargaSemanalMaxima) {
      return setErro("O mínimo de aulas por semana passa do máximo.");
    }
    const id = dados.id || gerarId(`prof_${nome}`, professores.map((item) => item.id));
    const maximoAulasConsecutivas = Math.min(dados.maximoAulasConsecutivas, dados.maximoAulasDiarias);
    const gravou = concluir((rascunho) =>
      guardarNaLista(rascunho.entidades.professores, { ...dados, id, nome, maximoAulasConsecutivas }),
    );
    if (gravou) useInterfaceGrade.getState().abrirProfessor(id);
  };
  const limite = (campo: LimiteDoProfessor, rotulo: string, minimo: number, maximo: number) => (
    <Campo id={`professor-${campo}`} rotulo={rotulo}>
      <EntradaNumerica
        id={`professor-${campo}`}
        minimo={minimo}
        maximo={maximo}
        valor={dados[campo]}
        aoMudarValor={(valor) => aoMudar({ ...dados, [campo]: valor })}
      />
    </Campo>
  );

  return (
    <Dialogo
      titulo={dados.id ? "Editar professor" : "Novo professor"}
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={dados.id ? () => excluir("professores", dados) : undefined}
      erro={erro}
    >
      <div className="grid gap-3">
        <Campo id="professor-nome" rotulo="Nome">
          <Entrada
            id="professor-nome"
            value={dados.nome}
            maxLength={120}
            onChange={(e) => aoMudar({ ...dados, nome: e.target.value })}
          />
        </Campo>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Disciplinas</legend>
          <SeletorMultiplo
            id="professor-disciplinas"
            opcoes={disciplinas.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
            selecionados={dados.disciplinasHabilitadas}
            aoMudarSelecionados={(disciplinasHabilitadas) => aoMudar({ ...dados, disciplinasHabilitadas })}
            placeholderBusca="Buscar disciplina"
          />
        </fieldset>
        <div className="grid grid-cols-2 items-end gap-3">
          {limite("cargaSemanalMinima", "Mínimo de aulas por semana", 0, 150)}
          {limite("cargaSemanalMaxima", "Máximo de aulas por semana", 0, 150)}
        </div>
        <div className="grid grid-cols-3 items-end gap-3">
          {limite("maximoAulasDiarias", "Aulas por dia", 1, 15)}
          {limite("maximoAulasConsecutivas", "Aulas seguidas", 1, 15)}
          {limite("maximoDiasTrabalho", "Dias por semana", 1, 7)}
        </div>
      </div>
    </Dialogo>
  );
}
