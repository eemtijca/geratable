"use client";

import { useMemo, useState } from "react";
import { flexRender } from "@tanstack/react-table";
import {
  getCoreRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from "@tanstack/react-table/legacy";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada, descricaoCampo } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import { Aba, Abas, AbasLista, PainelAba } from "../ui/abas";
import {
  CabecalhoTabela,
  CelulaCabecalho,
  CelulaCabecalhoLinha,
  CelulaTabela,
  ContainerTabela,
  EstadoVazio,
  LinhaTabela,
} from "../ui/tabela";
import { Etiqueta } from "../ui/etiqueta";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { GrupoRecursos, Sala } from "../../contratos/entidades";
import { gerarId, normalizarTexto } from "../../dominio/utilidades";
import { gerarSalasBaseParaTurmasSemSala } from "../../dominio/operacoes";

const TIPOS: { valor: Sala["tipo"]; rotulo: string }[] = [
  { valor: "regular", rotulo: "Sala regular" },
  { valor: "laboratorio", rotulo: "Laboratório" },
  { valor: "quadra", rotulo: "Quadra" },
  { valor: "auditorio", rotulo: "Auditório" },
  { valor: "outro", rotulo: "Outro" },
];

interface FormSala {
  id?: string;
  nome: string;
  tipo: Sala["tipo"];
  capacidade: string;
  idUnidade: string;
  disciplinasExclusivas: string[];
}

function DialogoSala({
  aberto,
  aoMudarAberto,
  salaInicial,
  projeto,
  aoConcluir,
}: {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  salaInicial: Sala | null;
  projeto: ProjetoGrade;
  aoConcluir: (projetoNovo: ProjetoGrade) => void;
}) {
  const primeiro = projeto.entidades.unidades[0];
  const [form, setForm] = useState<FormSala>(() =>
    salaInicial
      ? {
          id: salaInicial.id,
          nome: salaInicial.nome,
          tipo: salaInicial.tipo,
          capacidade: String(salaInicial.capacidade),
          idUnidade: salaInicial.idUnidade,
          disciplinasExclusivas: [...salaInicial.disciplinasExclusivas],
        }
      : {
          nome: "",
          tipo: "regular",
          capacidade: "30",
          idUnidade: primeiro?.id ?? "",
          disciplinasExclusivas: [],
        },
  );
  const [erro, setErro] = useState<string | null>(null);

  const salvar = () => {
    const nome = form.nome.trim();
    const capacidade = Number(form.capacidade);
    if (!nome) return setErro("Informe o nome da sala.");
    if (!Number.isInteger(capacidade) || capacidade < 1 || capacidade > 1000) {
      return setErro("Capacidade deve ser um inteiro entre 1 e 1000.");
    }
    if (!projeto.entidades.unidades.some((u) => u.id === form.idUnidade)) {
      return setErro("Selecione uma unidade válida.");
    }
    const copia = structuredClone(projeto);
    if (form.id) {
      const alvo = copia.entidades.salas.find((s) => s.id === form.id);
      if (!alvo) return setErro("Sala inexistente.");
      Object.assign(alvo, {
        nome,
        tipo: form.tipo,
        capacidade,
        idUnidade: form.idUnidade,
        disciplinasExclusivas: form.disciplinasExclusivas,
      });
    } else {
      if (copia.entidades.salas.length >= 200) return setErro("Máximo de 200 salas atingido.");
      const id = gerarId(`sala_${nome}`, copia.entidades.salas.map((s) => s.id));
      copia.entidades.salas.push({
        id,
        nome,
        tipo: form.tipo,
        capacidade,
        idUnidade: form.idUnidade,
        disciplinasExclusivas: form.disciplinasExclusivas,
      });
    }
    setErro(null);
    aoConcluir(copia);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto={aberto}
      aoMudarAberto={aoMudarAberto}
      titulo={salaInicial ? "Editar sala" : "Nova sala"}
      descricao="Salas podem ser regulares, laboratórios, quadras, auditórios ou outros espaços."
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar sala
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
        <Campo id="sala-nome" rotulo="Nome" obrigatorio className="sm:col-span-2">
          <Entrada
            id="sala-nome"
            value={form.nome}
            maxLength={120}
            onChange={(e) => setForm({ ...form, nome: e.target.value })}
            aria-invalid={Boolean(erro && !form.nome.trim()) || undefined}
            aria-describedby={erro ? descricaoCampo("sala-nome", erro) : undefined}
          />
        </Campo>
        <Campo id="sala-tipo" rotulo="Tipo" obrigatorio>
          <Seletor
            id="sala-tipo"
            valor={form.tipo}
            aoMudarValor={(valor) => setForm({ ...form, tipo: valor as Sala["tipo"] })}
            opcoes={TIPOS.map((t) => ({ valor: t.valor, rotulo: t.rotulo }))}
          />
        </Campo>
        <Campo id="sala-capacidade" rotulo="Capacidade (alunos)" obrigatorio>
          <Entrada
            id="sala-capacidade"
            type="number"
            min={1}
            max={1000}
            value={form.capacidade}
            onChange={(e) => setForm({ ...form, capacidade: e.target.value })}
          />
        </Campo>
        <Campo id="sala-unidade" rotulo="Unidade" obrigatorio className="sm:col-span-2">
          <Seletor
            id="sala-unidade"
            valor={form.idUnidade}
            aoMudarValor={(valor) => setForm({ ...form, idUnidade: valor })}
            opcoes={projeto.entidades.unidades.map((u) => ({ valor: u.id, rotulo: u.nome }))}
          />
        </Campo>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">
            Disciplinas exclusivas (opcional)
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {projeto.entidades.disciplinas.map((disciplina) => (
              <label key={disciplina.id} className="inline-flex min-h-8 items-center gap-1.5 text-sm text-tinta">
                <input
                  type="checkbox"
                  className="size-4 accent-[#008241]"
                  checked={form.disciplinasExclusivas.includes(disciplina.id)}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      disciplinasExclusivas: e.target.checked
                        ? [...form.disciplinasExclusivas, disciplina.id]
                        : form.disciplinasExclusivas.filter((id) => id !== disciplina.id),
                    });
                  }}
                />
                {disciplina.nome}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </Dialogo>
  );
}

function DialogoGrupo({
  aberto,
  aoMudarAberto,
  grupoInicial,
  projeto,
  aoConcluir,
}: {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  grupoInicial: GrupoRecursos | null;
  projeto: ProjetoGrade;
  aoConcluir: (projetoNovo: ProjetoGrade) => void;
}) {
  const [nome, setNome] = useState(grupoInicial?.nome ?? "");
  const [idsSalas, setIdsSalas] = useState<string[]>(grupoInicial?.idsSalas ?? []);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = () => {
    if (!nome.trim()) return setErro("Informe o nome do grupo.");
    if (idsSalas.length === 0) return setErro("Selecione ao menos uma sala para o grupo.");
    const copia = structuredClone(projeto);
    if (grupoInicial) {
      const alvo = copia.entidades.gruposRecursos.find((g) => g.id === grupoInicial.id);
      if (alvo) {
        alvo.nome = nome.trim();
        alvo.idsSalas = idsSalas;
      }
    } else {
      if (copia.entidades.gruposRecursos.length >= 100) return setErro("Máximo de 100 grupos atingido.");
      const id = gerarId(`grupo_${nome}`, copia.entidades.gruposRecursos.map((g) => g.id));
      copia.entidades.gruposRecursos.push({ id, nome: nome.trim(), idsSalas });
    }
    setErro(null);
    aoConcluir(copia);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto={aberto}
      aoMudarAberto={aoMudarAberto}
      titulo={grupoInicial ? "Editar grupo de recursos" : "Novo grupo de recursos"}
      descricao="Agrupe salas intercambiáveis, como laboratórios ou quadras, para eventos que usam qualquer uma delas."
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar grupo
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
        <Campo id="grupo-nome" rotulo="Nome" obrigatorio>
          <Entrada
            id="grupo-nome"
            value={nome}
            maxLength={120}
            onChange={(e) => setNome(e.target.value)}
            aria-invalid={Boolean(erro && !nome.trim()) || undefined}
            aria-describedby={erro ? descricaoCampo("grupo-nome", erro) : undefined}
          />
        </Campo>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">
            Salas do grupo
          </legend>
          <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-borda p-2 sm:grid-cols-2">
            {projeto.entidades.salas.map((sala) => (
              <label key={sala.id} className="inline-flex min-h-8 items-center gap-2 text-sm text-tinta">
                <input
                  type="checkbox"
                  className="size-4 accent-[#008241]"
                  checked={idsSalas.includes(sala.id)}
                  onChange={(e) =>
                    setIdsSalas(
                      e.target.checked ? [...idsSalas, sala.id] : idsSalas.filter((id) => id !== sala.id),
                    )
                  }
                />
                <span className="truncate">
                  {sala.nome} <span className="text-xs text-tinta-auxiliar">({sala.capacidade})</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </Dialogo>
  );
}

export function TelaEspacos() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const [busca, setBusca] = useState("");
  const [dialogoSala, setDialogoSala] = useState(false);
  const [salaEditando, setSalaEditando] = useState<Sala | null>(null);
  const [dialogoGrupo, setDialogoGrupo] = useState(false);
  const [grupoEditando, setGrupoEditando] = useState<GrupoRecursos | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const salasFiltradas = useMemo(() => {
    if (!projeto) return [];
    const termo = normalizarTexto(busca);
    if (!termo) return projeto.entidades.salas;
    return projeto.entidades.salas.filter((sala) => {
      const unidade = projeto.entidades.unidades.find((u) => u.id === sala.idUnidade)?.nome ?? "";
      return normalizarTexto(`${sala.nome} ${sala.tipo} ${unidade}`).includes(termo);
    });
  }, [projeto, busca]);

  const colunas = useMemo<LegacyColumnDef<Sala, unknown>[]>(
    () => [
      {
        accessorKey: "nome",
        header: "Sala",
        cell: ({ row }) => <span className="font-medium text-tinta">{row.original.nome}</span>,
      },
      {
        id: "unidade",
        header: "Unidade",
        cell: ({ row }) => (
          <span className="text-tinta-secundaria">
            {projeto?.entidades.unidades.find((u) => u.id === row.original.idUnidade)?.nome ?? "—"}
          </span>
        ),
      },
      {
        accessorKey: "tipo",
        header: "Tipo",
        cell: ({ row }) => <Etiqueta>{TIPOS.find((t) => t.valor === row.original.tipo)?.rotulo ?? row.original.tipo}</Etiqueta>,
      },
      {
        accessorKey: "capacidade",
        header: () => <span className="block text-right">Capacidade</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">{row.original.capacidade}</span>
        ),
      },
      {
        id: "exclusivas",
        header: "Disciplinas exclusivas",
        cell: ({ row }) => {
          const nomes = row.original.disciplinasExclusivas
            .map((id) => projeto?.entidades.disciplinas.find((d) => d.id === id)?.sigla ?? id)
            .join(", ");
          return <span className="text-xs text-tinta-secundaria">{nomes || "—"}</span>;
        },
      },
      {
        id: "acoes",
        header: () => <span className="sr-only">Ações</span>,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <BotaoDica
              rotulo={`Editar sala ${row.original.nome}`}
              tamanhoIcone="sm"
              onClick={() => {
                setSalaEditando(row.original);
                setDialogoSala(true);
              }}
            >
              <Pencil aria-hidden="true" size={14} />
            </BotaoDica>
            <BotaoDica
              rotulo={`Excluir sala ${row.original.nome}`}
              tamanhoIcone="sm"
              onClick={() => {
                if (!projeto) return;
                const usos: string[] = [];
                if (projeto.entidades.turmas.some((t) => t.idSalaBase === row.original.id)) usos.push("turma(s)");
                if (projeto.entidades.gruposRecursos.some((g) => g.idsSalas.includes(row.original.id))) usos.push("grupo(s)");
                if (projeto.matrizCurricular.some((e) => e.requisitoSala.idSala === row.original.id)) usos.push("matriz curricular");
                if (usos.length > 0) {
                  setErro(`Não é possível excluir a sala: vinculada a ${usos.join(", ")}.`);
                  return;
                }
                const copia = structuredClone(projeto);
                copia.entidades.salas = copia.entidades.salas.filter((s) => s.id !== row.original.id);
                setErro(null);
                useArmazenamentoProjeto.getState().substituirProjeto(copia);
                setMensagem(`Sala "${row.original.nome}" excluída.`);
              }}
            >
              <Trash2 aria-hidden="true" size={14} />
            </BotaoDica>
          </div>
        ),
      },
    ],
    [projeto],
  );

  const tabela = useLegacyTable({
    data: salasFiltradas,
    columns: colunas,
    getCoreRowModel: getCoreRowModel(),
  });

  if (!projeto) return null;

  const gerarSalas = () => {
    try {
      const resultado = gerarSalasBaseParaTurmasSemSala(projeto);
      if (resultado.idsSalasCriadas.length === 0) {
        setMensagem("Todas as turmas já possuem sala base compatível.");
        return;
      }
      useArmazenamentoProjeto.getState().substituirProjeto(resultado.projeto);
      setMensagem(`${resultado.idsSalasCriadas.length} sala(s) base gerada(s) e vinculada(s) às turmas.`);
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar as salas base.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Espaços"
        descricao="Cadastre salas individuais e grupos de recursos intercambiáveis usados pelas aulas."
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

      <Abas defaultValue="salas">
        <AbasLista>
          <Aba value="salas">Salas individuais</Aba>
          <Aba value="grupos">Grupos de recursos ({projeto.entidades.gruposRecursos.length})</Aba>
        </AbasLista>
        <PainelAba value="salas" className="pt-4">
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[12rem] flex-1">
              <label htmlFor="busca-salas" className="mb-1 block text-xs font-semibold text-tinta-secundaria">
                Buscar salas
              </label>
              <Entrada
                id="busca-salas"
                type="search"
                placeholder="Nome, tipo ou unidade"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
            <Botao variante="secundario" onClick={gerarSalas}>
              Gerar salas base para turmas sem sala
            </Botao>
            <Botao
              variante="primario"
              onClick={() => {
                setSalaEditando(null);
                setDialogoSala(true);
              }}
            >
              <Plus aria-hidden="true" size={16} />
              Nova sala
            </Botao>
          </div>
          <p className="mb-2 text-xs tabular-nums text-tinta-auxiliar">
            {salasFiltradas.length} de {projeto.entidades.salas.length} sala(s)
          </p>
          {salasFiltradas.length === 0 ? (
            <EstadoVazio
              titulo={busca ? "Nenhuma sala encontrada" : "Nenhuma sala cadastrada"}
              descricao={busca ? "Limpe a busca para ver todas as salas." : "Cadastre a primeira sala ou gere salas base para as turmas."}
            />
          ) : (
            <ContainerTabela legenda="Salas cadastradas">
              <CabecalhoTabela>
                {tabela.getHeaderGroups().map((grupo) => (
                  <tr key={grupo.id}>
                    {grupo.headers.map((header) => (
                      <CelulaCabecalho key={header.id} className={header.column.id === "capacidade" ? "text-right" : undefined}>
                        {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                      </CelulaCabecalho>
                    ))}
                  </tr>
                ))}
              </CabecalhoTabela>
              <tbody>
                {tabela.getRowModel().rows.map((linha) => (
                  <LinhaTabela key={linha.id}>
                    {linha.getVisibleCells().map((celula) => (
                      <CelulaTabela key={celula.id}>
                        {flexRender(celula.column.columnDef.cell, celula.getContext())}
                      </CelulaTabela>
                    ))}
                  </LinhaTabela>
                ))}
              </tbody>
            </ContainerTabela>
          )}
        </PainelAba>

        <PainelAba value="grupos" className="pt-4">
          <div className="mb-3 flex justify-end">
            <Botao
              variante="primario"
              onClick={() => {
                setGrupoEditando(null);
                setDialogoGrupo(true);
              }}
            >
              <Plus aria-hidden="true" size={16} />
              Novo grupo
            </Botao>
          </div>
          {projeto.entidades.gruposRecursos.length === 0 ? (
            <EstadoVazio
              titulo="Nenhum grupo de recursos"
              descricao="Crie grupos como “Laboratórios” ou “Quadras” para permitir que eventos usem qualquer sala disponível do conjunto."
            />
          ) : (
            <ContainerTabela legenda="Grupos de recursos intercambiáveis">
              <CabecalhoTabela>
                <tr>
                  <CelulaCabecalho>Grupo</CelulaCabecalho>
                  <CelulaCabecalho>Salas</CelulaCabecalho>
                  <CelulaCabecalho className="text-right">Quantidade</CelulaCabecalho>
                  <CelulaCabecalho className="text-right">Ações</CelulaCabecalho>
                </tr>
              </CabecalhoTabela>
              <tbody>
                {projeto.entidades.gruposRecursos.map((grupo) => (
                  <LinhaTabela key={grupo.id}>
                    <CelulaCabecalhoLinha>{grupo.nome}</CelulaCabecalhoLinha>
                    <CelulaTabela>
                      <div className="flex flex-wrap gap-1">
                        {grupo.idsSalas.map((id) => (
                          <Etiqueta key={id}>
                            {projeto.entidades.salas.find((s) => s.id === id)?.nome ?? id}
                          </Etiqueta>
                        ))}
                      </div>
                    </CelulaTabela>
                    <CelulaTabela className="text-right tabular-nums">{grupo.idsSalas.length}</CelulaTabela>
                    <CelulaTabela>
                      <div className="flex justify-end gap-1">
                        <BotaoDica
                          rotulo={`Editar grupo ${grupo.nome}`}
                          tamanhoIcone="sm"
                          onClick={() => {
                            setGrupoEditando(grupo);
                            setDialogoGrupo(true);
                          }}
                        >
                          <Pencil aria-hidden="true" size={14} />
                        </BotaoDica>
                        <BotaoDica
                          rotulo={`Excluir grupo ${grupo.nome}`}
                          tamanhoIcone="sm"
                          onClick={() => {
                            const emUso = projeto.matrizCurricular.some(
                              (e) => e.requisitoSala.idGrupoRecursos === grupo.id,
                            );
                            if (emUso) {
                              setErro("Não é possível excluir o grupo: ele é usado na matriz curricular.");
                              return;
                            }
                            const copia = structuredClone(projeto);
                            copia.entidades.gruposRecursos = copia.entidades.gruposRecursos.filter(
                              (g) => g.id !== grupo.id,
                            );
                            setErro(null);
                            useArmazenamentoProjeto.getState().substituirProjeto(copia);
                            setMensagem(`Grupo "${grupo.nome}" excluído.`);
                          }}
                        >
                          <Trash2 aria-hidden="true" size={14} />
                        </BotaoDica>
                      </div>
                    </CelulaTabela>
                  </LinhaTabela>
                ))}
              </tbody>
            </ContainerTabela>
          )}
        </PainelAba>
      </Abas>

      {dialogoSala ? (
        <DialogoSala
          key={salaEditando?.id ?? "nova-sala"}
          aberto={dialogoSala}
          aoMudarAberto={setDialogoSala}
          salaInicial={salaEditando}
          projeto={projeto}
          aoConcluir={(novo) => {
            setErro(null);
            useArmazenamentoProjeto.getState().substituirProjeto(novo);
            setMensagem(salaEditando ? "Sala atualizada." : "Sala cadastrada.");
          }}
        />
      ) : null}
      {dialogoGrupo ? (
        <DialogoGrupo
          key={grupoEditando?.id ?? "novo-grupo"}
          aberto={dialogoGrupo}
          aoMudarAberto={setDialogoGrupo}
          grupoInicial={grupoEditando}
          projeto={projeto}
          aoConcluir={(novo) => {
            setErro(null);
            useArmazenamentoProjeto.getState().substituirProjeto(novo);
            setMensagem(grupoEditando ? "Grupo atualizado." : "Grupo cadastrado.");
          }}
        />
      ) : null}
    </div>
  );
}
