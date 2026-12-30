"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao, useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, CampoBusca, Entrada, useBusca } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Etiqueta } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Seletor } from "../ui/seletor";
import { SeletorMultiplo } from "../ui/seletor-multiplo";
import { EstadoVazio } from "../ui/tabela";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { GrupoRecursos, Sala } from "../../contratos/entidades";
import { criarSalasBase, guardarNaLista, turmasSemSalaBaseValida } from "../../dominio/cadastros";
import { contar, gerarId, normalizarTexto } from "../../dominio/utilidades";

const TIPOS: { valor: Sala["tipo"]; rotulo: string }[] = [
  { valor: "regular", rotulo: "Sala regular" },
  { valor: "laboratorio", rotulo: "Laboratório" },
  { valor: "quadra", rotulo: "Quadra" },
  { valor: "auditorio", rotulo: "Auditório" },
  { valor: "outro", rotulo: "Outro" },
];

type Aberto = { sala: Sala | null } | { grupo: GrupoRecursos | null } | null;

export function TelaEspacos() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const { buscavel, busca, setBusca } = useBusca(projeto?.entidades.salas.length ?? 0);
  const { aviso, gravar, tentarGravar } = useEdicao();
  /** O que está em edição; `null` por dentro é um item novo. */
  const [aberto, setAberto] = useState<Aberto>(null);

  if (!projeto) return null;
  const { salas, gruposRecursos, unidades } = projeto.entidades;
  const editor: EditorProps = { projeto, tentarGravar, aoFechar: () => setAberto(null) };
  const semSalaBase = turmasSemSalaBaseValida(projeto).length;
  const nomeDaUnidade = (sala: Sala) => unidades.find((unidade) => unidade.id === sala.idUnidade)?.nome ?? "";
  const nomeDoTipo = (sala: Sala) => TIPOS.find((tipo) => tipo.valor === sala.tipo)!.rotulo;
  const encontradas = salas.filter((sala) =>
    normalizarTexto(`${sala.nome} ${nomeDoTipo(sala)} ${nomeDaUnidade(sala)}`).includes(normalizarTexto(busca)),
  );

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Espaços"
        acoes={
          <>
            {semSalaBase > 0 ? (
              <Botao
                onClick={() => gravar(criarSalasBase, `${contar(semSalaBase, "sala base criada", "salas base criadas")}.`)}
              >
                Criar sala base para {contar(semSalaBase, "turma", "turmas")}
              </Botao>
            ) : null}
            <Botao onClick={() => setAberto({ grupo: null })}>Novo grupo de salas</Botao>
            <Botao variante="primario" onClick={() => setAberto({ sala: null })}>
              <Plus aria-hidden="true" size={16} />
              Nova sala
            </Botao>
          </>
        }
      />

      {aviso}

      {gruposRecursos.length > 0 ? (
        <section aria-labelledby="titulo-grupos" className="flex flex-col gap-2">
          <h2 id="titulo-grupos" className="text-sm font-semibold text-tinta">
            Grupos de salas
          </h2>
          <Lista>
            {gruposRecursos.map((grupo) => (
              <LinhaQueAbre key={grupo.id} acao="Editar grupo" aoAbrir={() => setAberto({ grupo })}>
                <span className="min-w-36 font-medium">{grupo.nome}</span>
                <span className="min-w-0 break-words text-tinta-secundaria">
                  {grupo.idsSalas.map((id) => salas.find((sala) => sala.id === id)?.nome).join(", ")}
                </span>
              </LinhaQueAbre>
            ))}
          </Lista>
        </section>
      ) : null}

      <section aria-labelledby="titulo-salas" className="flex flex-col gap-2">
        <h2 id="titulo-salas" className="text-sm font-semibold text-tinta">
          Salas
        </h2>
        {buscavel ? <CampoBusca rotulo="Buscar sala" value={busca} onChange={(e) => setBusca(e.target.value)} /> : null}
        {encontradas.length === 0 ? (
          <EstadoVazio titulo="Nenhuma sala encontrada" />
        ) : (
          <Lista>
            {encontradas.map((sala) => (
              <LinhaQueAbre key={sala.id} acao="Editar sala" aoAbrir={() => setAberto({ sala })}>
                <span className="flex min-w-36 flex-1 flex-wrap items-center gap-1.5 font-medium">
                  {sala.nome}
                  {sala.tipo === "regular" ? null : <Etiqueta>{nomeDoTipo(sala)}</Etiqueta>}
                </span>
                {unidades.length > 1 ? (
                  <span className="w-36 truncate text-tinta-secundaria">{nomeDaUnidade(sala)}</span>
                ) : null}
                <span className="w-24 tabular-nums text-tinta-secundaria">
                  {contar(sala.capacidade, "lugar", "lugares")}
                </span>
              </LinhaQueAbre>
            ))}
          </Lista>
        )}
      </section>

      {aberto && "sala" in aberto ? <DialogoSala {...editor} sala={aberto.sala} /> : null}
      {aberto && "grupo" in aberto ? <DialogoGrupo {...editor} grupo={aberto.grupo} /> : null}
    </div>
  );
}

function DialogoSala({ projeto, tentarGravar, aoFechar, sala }: EditorProps & { sala: Sala | null }) {
  const { salas, turmas, unidades } = projeto.entidades;
  const [dados, setDados] = useState<Sala>(
    () =>
      sala ?? {
        id: "",
        nome: "",
        tipo: "regular",
        idUnidade: unidades[0]!.id,
        // Uma sala em que qualquer turma cabe.
        capacidade: Math.max(...turmas.map((turma) => turma.quantidadeAlunos)),
        disciplinasExclusivas: [],
      },
  );
  const { erro, setErro, concluir, excluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);
  const mudar = (mudanca: Partial<Sala>) => setDados({ ...dados, ...mudanca });

  const salvar = () => {
    const nome = dados.nome.trim();
    if (!nome) return setErro("Informe o nome da sala.");
    const id = dados.id || gerarId(`sala_${nome}`, salas.map((item) => item.id));
    concluir((rascunho) => guardarNaLista(rascunho.entidades.salas, { ...dados, id, nome }));
  };

  return (
    <Dialogo
      titulo={sala ? "Editar sala" : "Nova sala"}
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={sala ? () => excluir("salas", sala) : undefined}
      erro={erro}
    >
      <div className="grid grid-cols-2 gap-3">
        <Campo id="sala-nome" rotulo="Nome" className="col-span-2">
          <Entrada id="sala-nome" value={dados.nome} maxLength={120} onChange={(e) => mudar({ nome: e.target.value })} />
        </Campo>
        <Campo id="sala-tipo" rotulo="Tipo">
          <Seletor
            id="sala-tipo"
            valor={dados.tipo}
            aoMudarValor={(tipo) => mudar({ tipo: tipo as Sala["tipo"] })}
            opcoes={TIPOS}
          />
        </Campo>
        <Campo id="sala-capacidade" rotulo="Lugares">
          <EntradaNumerica
            id="sala-capacidade"
            minimo={1}
            maximo={1000}
            valor={dados.capacidade}
            aoMudarValor={(capacidade) => mudar({ capacidade })}
          />
        </Campo>
        {unidades.length > 1 ? (
          <Campo id="sala-unidade" rotulo="Unidade" className="col-span-2">
            <Seletor
              id="sala-unidade"
              valor={dados.idUnidade}
              aoMudarValor={(idUnidade) => mudar({ idUnidade })}
              opcoes={unidades.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
            />
          </Campo>
        ) : null}
      </div>
    </Dialogo>
  );
}

function DialogoGrupo({ projeto, tentarGravar, aoFechar, grupo }: EditorProps & { grupo: GrupoRecursos | null }) {
  const { salas, gruposRecursos } = projeto.entidades;
  const [nome, setNome] = useState(grupo?.nome ?? "");
  const [idsSalas, setIdsSalas] = useState(grupo?.idsSalas ?? []);
  const { erro, setErro, concluir, excluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);

  const salvar = () => {
    const novo = nome.trim();
    if (!novo || idsSalas.length === 0) return setErro("Informe o nome do grupo e ao menos uma sala.");
    const id = grupo?.id ?? gerarId(`grupo_${novo}`, gruposRecursos.map((item) => item.id));
    concluir((rascunho) => guardarNaLista(rascunho.entidades.gruposRecursos, { id, nome: novo, idsSalas }));
  };

  return (
    <Dialogo
      titulo={grupo ? "Editar grupo de salas" : "Novo grupo de salas"}
      descricao="Reúne salas equivalentes, como “Laboratórios” ou “Quadras”: a aula usa a que estiver livre."
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={grupo ? () => excluir("gruposRecursos", grupo) : undefined}
      erro={erro}
    >
      <div className="grid gap-3">
        <Campo id="grupo-nome" rotulo="Nome">
          <Entrada id="grupo-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Salas</legend>
          <SeletorMultiplo
            id="grupo-salas"
            opcoes={salas.map(({ id, nome: rotulo }) => ({ valor: id, rotulo }))}
            selecionados={idsSalas}
            aoMudarSelecionados={setIdsSalas}
            placeholderBusca="Buscar sala"
          />
        </fieldset>
      </div>
    </Dialogo>
  );
}
