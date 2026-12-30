"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao, useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { Etiqueta } from "../ui/etiqueta";
import { Interruptor } from "../ui/interruptor";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Seletor } from "../ui/seletor";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { Disciplina } from "../../contratos/entidades";
import {
  CONJUNTOS_DE_DISCIPLINAS,
  guardarNaLista,
  novasDisciplinasPadrao,
  sugerirSigla,
  type ConjuntoDeDisciplinas,
} from "../../dominio/cadastros";
import { PALETA_DISCIPLINAS, coresDisciplinaParaFundo, proximaCorDisciplina } from "../../dominio/identidade";
import { contar, enumerar, gerarId, normalizarTexto } from "../../dominio/utilidades";

export function TelaDisciplinas() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const { aviso, tentarGravar } = useEdicao();
  const [aberto, setAberto] = useState<Disciplina | "nova" | "padrao" | null>(null);

  if (!projeto) return null;
  const editor: EditorProps = { projeto, tentarGravar, aoFechar: () => setAberto(null) };

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Disciplinas"
        acoes={
          <>
            <Botao onClick={() => setAberto("padrao")}>Adicionar disciplinas padrão</Botao>
            <Botao variante="primario" onClick={() => setAberto("nova")}>
              <Plus aria-hidden="true" size={16} />
              Nova disciplina
            </Botao>
          </>
        }
      />

      {aviso}

      <Lista rotulo="Disciplinas cadastradas">
        {projeto.entidades.disciplinas.map((disciplina) => (
          <LinhaQueAbre key={disciplina.id} acao="Editar disciplina" aoAbrir={() => setAberto(disciplina)}>
            <span className="w-20">
              <Etiqueta variante="disciplina" {...coresDisciplinaParaFundo(disciplina.corHex)}>
                {disciplina.sigla}
              </Etiqueta>
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 font-medium">
              {disciplina.nome}
              {disciplina.cargaCognitiva === "alta" ? <Etiqueta>Carga alta</Etiqueta> : null}
            </span>
          </LinhaQueAbre>
        ))}
      </Lista>

      {aberto === "padrao" ? <DialogoPadrao {...editor} /> : null}
      {aberto === "nova" ? <DialogoDisciplina {...editor} /> : null}
      {aberto && typeof aberto === "object" ? <DialogoDisciplina {...editor} disciplina={aberto} /> : null}
    </div>
  );
}

function DialogoDisciplina({ projeto, tentarGravar, aoFechar, disciplina }: EditorProps & { disciplina?: Disciplina }) {
  const { disciplinas } = projeto.entidades;
  const [nome, setNome] = useState(disciplina?.nome ?? "");
  /** Enquanto ninguém a escreve, a sigla acompanha o nome. */
  const [siglaEscrita, setSiglaEscrita] = useState(disciplina?.sigla);
  const [corHex, setCorHex] = useState(
    () => disciplina?.corHex ?? proximaCorDisciplina(disciplinas.map((item) => item.corHex)).corHex,
  );
  const [cargaCognitiva, setCargaCognitiva] = useState(disciplina?.cargaCognitiva ?? "media");
  const { erro, setErro, concluir, excluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);
  const sigla = siglaEscrita ?? sugerirSigla(nome);

  const salvar = () => {
    const nova = { nome: nome.trim(), sigla: sigla.trim(), corHex, cargaCognitiva };
    if (!nova.nome || !nova.sigla) return setErro("Informe o nome e a sigla.");
    for (const campo of ["nome", "sigla"] as const) {
      if (nova[campo] === disciplina?.[campo]) continue;
      const repetida = disciplinas.some(
        (item) => item.id !== disciplina?.id && normalizarTexto(item[campo]) === normalizarTexto(nova[campo]),
      );
      if (repetida) return setErro(`Já existe uma disciplina com ${campo === "nome" ? "o nome" : "a sigla"} ${nova[campo]}.`);
    }
    const id = disciplina?.id ?? gerarId(`disc_${nova.sigla}`, disciplinas.map((item) => item.id));
    concluir((rascunho) => guardarNaLista(rascunho.entidades.disciplinas, { ...nova, id }));
  };

  return (
    <Dialogo
      titulo={disciplina ? "Editar disciplina" : "Nova disciplina"}
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={disciplina && (() => excluir("disciplinas", disciplina))}
      erro={erro}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
        <Campo id="disciplina-nome" rotulo="Nome">
          <Entrada id="disciplina-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo id="disciplina-sigla" rotulo="Sigla">
          <Entrada
            id="disciplina-sigla"
            value={sigla}
            maxLength={12}
            onChange={(e) => setSiglaEscrita(e.target.value.toUpperCase())}
          />
        </Campo>
        <fieldset className="col-span-2">
          <legend className="mb-1 text-xs font-semibold tracking-wide text-tinta-secundaria">Cor</legend>
          <div className="flex flex-wrap gap-2">
            {PALETA_DISCIPLINAS.map((par, indice) => (
              <button
                key={par.corHex}
                type="button"
                aria-label={`Cor ${indice + 1}`}
                aria-pressed={par.corHex.toLowerCase() === corHex.toLowerCase()}
                onClick={() => setCorHex(par.corHex)}
                style={{ backgroundColor: par.corHex, color: par.corTexto }}
                className="size-9 rounded-full border border-borda-controle font-semibold aria-pressed:ring-2 aria-pressed:ring-marca aria-pressed:ring-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:size-11"
              />
            ))}
            <input
              type="color"
              aria-label="Outra cor"
              value={corHex}
              onChange={(e) => setCorHex(e.target.value)}
              className="h-9 w-14 cursor-pointer rounded-full border border-borda-controle bg-painel px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco toque:h-11"
            />
          </div>
        </fieldset>
        <label htmlFor="disciplina-carga" className="col-span-2 flex min-h-11 items-center justify-between gap-3 text-sm">
          Carga cognitiva alta
          <Interruptor
            id="disciplina-carga"
            marcado={cargaCognitiva === "alta"}
            aoMudarMarcado={(alta) => setCargaCognitiva(alta ? "alta" : "media")}
          />
        </label>
      </div>
    </Dialogo>
  );
}

function DialogoPadrao({ projeto, tentarGravar, aoFechar }: EditorProps) {
  const [conjunto, setConjunto] = useState<ConjuntoDeDisciplinas>("fundamental");
  const { erro, concluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);
  const novas = novasDisciplinasPadrao(projeto, conjunto);

  return (
    <Dialogo
      titulo="Adicionar disciplinas padrão"
      largura="sm"
      aoFechar={aoFechar}
      aoConfirmar={() =>
        concluir(
          (rascunho) => void rascunho.entidades.disciplinas.push(...novas),
          `${contar(novas.length, "disciplina adicionada", "disciplinas adicionadas")}.`,
        )
      }
      confirmar="Adicionar"
      bloqueado={novas.length === 0}
      erro={erro}
    >
      <Campo
        id="disciplinas-conjunto"
        rotulo="Conjunto"
        dica={
          novas.length > 0
            ? `Entram ${enumerar(novas.map((item) => item.nome))}`
            : "Todas já estão cadastradas"
        }
      >
        <Seletor
          id="disciplinas-conjunto"
          valor={conjunto}
          aoMudarValor={(valor) => setConjunto(valor as ConjuntoDeDisciplinas)}
          opcoes={Object.entries(CONJUNTOS_DE_DISCIPLINAS).map(([valor, { rotulo }]) => ({ valor, rotulo }))}
        />
      </Campo>
    </Dialogo>
  );
}
