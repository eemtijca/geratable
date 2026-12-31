"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AvisoDoAplicativo } from "../avisos";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, CampoBusca, Entrada, useBusca } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Gaveta } from "../ui/gaveta";
import { EstadoVazio, LinhaQueAbre, Lista } from "../ui/lista";
import { useTelaEstreita } from "../ui/midia";
import { Recolhido } from "../ui/recolhido";
import { SeletorDeVarios } from "../ui/seletor-de-varios";
import { cn } from "../ui/utilitarios";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { useInterfaceGrade } from "../../estado/interface-grade";
import type { Professor } from "../../contratos/entidades";
import { guardarNaLista, novoProfessor } from "../../dominio/cadastros";
import { calcularProntidao, descreverCarga } from "../../dominio/prontidao";
import { contar, enumerar, gerarId, normalizarTexto } from "../../dominio/utilidades";
import { Disponibilidade } from "./disponibilidade";

export function TelaProfessores() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  // Um atalho pode ter pedido um professor. Lido o pedido, a escolha é só desta visita.
  const [idAberto, abrir] = useState(() => useInterfaceGrade.getState().idProfessorPedido);
  useEffect(() => useInterfaceGrade.setState({ idProfessorPedido: null }), []);
  const { buscavel, busca, setBusca } = useBusca(projeto?.entidades.professores.length ?? 0);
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
      aoFechar={() => setRascunho(null)}
      dados={rascunho}
      aoMudar={setRascunho}
      aoGuardar={abrir}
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
          <span className="w-full text-xs text-tinta-secundaria">
            Até {contar(selecionado.cargaSemanalMaxima, "aula", "aulas")} por semana, {descreverOutrosLimites(selecionado)}.
          </span>
        </LinhaQueAbre>
      </Lista>
      <Disponibilidade
        key={selecionado.id}
        professor={selecionado}
        projeto={projeto}
        aulasAtribuidas={cargas.get(selecionado.id)?.aulasAtribuidas ?? 0}
      />
    </div>
  ) : null;
  const naGaveta = telaEstreita && selecionado !== undefined;

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Professores e disponibilidade"
        acoes={
          <Botao variante="primario" onClick={() => setRascunho({ ...novoProfessor(projeto, ""), id: "" })}>
            <Plus aria-hidden="true" size={16} />
            Novo professor
          </Botao>
        }
      />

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
          <Gaveta aoFechar={() => abrir(null)} titulo={selecionado.nome}>
            {detalhe}
            <AvisoDoAplicativo />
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

/** Os limites além do máximo por semana. */
function descreverOutrosLimites(professor: Professor): string {
  const { cargaSemanalMinima, maximoAulasDiarias, maximoAulasConsecutivas, maximoDiasTrabalho } = professor;
  return enumerar([
    `${maximoAulasDiarias} por dia`,
    `${maximoAulasConsecutivas} seguidas`,
    contar(maximoDiasTrabalho, "dia", "dias"),
    ...(cargaSemanalMinima > 0 ? [`mínimo de ${cargaSemanalMinima} por semana`] : []),
  ]);
}

type LimiteDoProfessor = {
  [Campo in keyof Professor]: Professor[Campo] extends number ? Campo : never;
}[keyof Professor];

function DialogoProfessor({
  projeto,
  aoFechar,
  dados,
  aoMudar,
  aoGuardar,
}: EditorProps & { dados: Professor; aoMudar: (dados: Professor) => void; aoGuardar: (id: string) => void }) {
  const { disciplinas, professores } = projeto.entidades;
  const { erro, setErro, concluir, excluir } = useEdicaoNoDialogo(aoFechar);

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
    if (gravou) aoGuardar(id);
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
        <SeletorDeVarios
          id="professor-disciplina"
          rotulo="Disciplina"
          acrescentar="Acrescentar disciplina"
          opcoes={disciplinas.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
          escolhidos={dados.disciplinasHabilitadas}
          aoMudar={(disciplinasHabilitadas) => aoMudar({ ...dados, disciplinasHabilitadas })}
        />
        {limite("cargaSemanalMaxima", "Máximo de aulas por semana", 0, 150)}
        <Recolhido titulo="Outros limites" resumo={descreverOutrosLimites(dados)}>
          <div className="grid grid-cols-2 items-end gap-3 p-3">
            {limite("maximoAulasDiarias", "Aulas por dia", 1, 15)}
            {limite("maximoAulasConsecutivas", "Aulas seguidas", 1, 15)}
            {limite("maximoDiasTrabalho", "Dias por semana", 1, 7)}
            {limite("cargaSemanalMinima", "Mínimo por semana", 0, 150)}
          </div>
        </Recolhido>
      </div>
    </Dialogo>
  );
}
