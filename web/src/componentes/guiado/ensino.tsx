"use client";

import { useState } from "react";
import type { Disciplina, Professor } from "../../contratos/entidades";
import {
  CATALOGO,
  guardarNaLista,
  novaDisciplina,
  novasDisciplinasPadrao,
  novoProfessor,
  separarNomes,
  type SiglaPadrao,
} from "../../dominio/cadastros";
import { bloqueiosInteiros, comBloqueios, gruposDeHorarios } from "../../dominio/horariosDocentes";
import { A_DEFINIR } from "../../dominio/matriz";
import { contar, enumerar, normalizarTexto } from "../../dominio/utilidades";
import { gravar } from "../edicao";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import { Lista } from "../ui/lista";
import {
  ACAO,
  AJUDA,
  Alternativa,
  Formulario,
  Erro,
  Item,
  Marcacao,
  Opcoes,
  PAINEL,
  Prosseguir,
  SUBTITULO,
  alternar,
  inteiro,
  useErros,
  useGuia,
} from "./base";
import { useExclusao } from "./exclusao";

const CONCENTRACAO = { baixa: "Baixa", media: "Média", alta: "Alta" };
const SIGLAS = Object.keys(CATALOGO) as SiglaPadrao[];

export function DescricaoDisciplina({ disciplina: d }: { disciplina: Disciplina }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className="size-3.5 rounded-sm border border-borda"
        aria-hidden="true"
        style={{ backgroundColor: d.corHex }}
      />
      {d.sigla} · {d.corHex} · Concentração {CONCENTRACAO[d.cargaCognitiva].toLocaleLowerCase("pt-BR")}
    </span>
  );
}

export function Disciplinas() {
  const { dados } = useGuia();
  const { disciplinas } = dados.entidades;
  const [escolhas, escolher] = useState<SiglaPadrao[]>([]);
  const [id, editar] = useState("");
  const [vez, renovar] = useState(0);
  const editada = disciplinas.find((d) => d.id === id);
  const excluir = useExclusao();
  const catalogo = novasDisciplinasPadrao(dados, SIGLAS);
  const novas = novasDisciplinasPadrao(dados, escolhas);
  const adicionar = () => {
    if (
      gravar((p) => {
        p.entidades.disciplinas.push(...novas);
      })
    )
      escolher([]);
  };
  return (
    <>
      {!!disciplinas.length && (
        <Lista rotulo="Disciplinas cadastradas">
          {disciplinas.map((d) => (
            <Item
              key={d.id}
              nome={d.nome}
              detalhe={<DescricaoDisciplina disciplina={d} />}
              editar={() => editar(d.id)}
              excluir={() => excluir("disciplinas", d)}
            />
          ))}
        </Lista>
      )}
      {!editada && !!catalogo.length && (
        <details
          data-edicao-pendente={!!escolhas.length || undefined}
          className="rounded-lg border border-borda bg-painel p-4"
        >
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">
            Escolher no catálogo de disciplinas
          </summary>
          <p className={`mt-2 ${AJUDA}`}>
            Marque só as disciplinas da escola. Você pode editar a sigla, a cor e a concentração depois.
          </p>
          <div className="my-3 grid sm:grid-cols-2 sm:gap-x-4">
            {catalogo.map((d) => (
              <Marcacao
                key={d.id}
                checked={escolhas.includes(d.sigla as SiglaPadrao)}
                onChange={() => escolher(alternar(escolhas, d.sigla as SiglaPadrao))}
              >
                {d.nome} ({d.sigla})
              </Marcacao>
            ))}
          </div>
          {!!novas.length && (
            <ul className="mb-4 grid gap-2">
              {novas.map((d) => (
                <li key={d.id}>
                  {d.nome} · <DescricaoDisciplina disciplina={d} />
                </li>
              ))}
            </ul>
          )}
          <Botao className={ACAO} variante="primario" disabled={!novas.length} onClick={adicionar}>
            Adicionar disciplinas selecionadas
          </Botao>
        </details>
      )}
      <EditorDisciplina
        editada={editada}
        key={`${id}-${vez}`}
        fechar={() => {
          editar("");
          renovar(vez + 1);
        }}
      />
      {!editada && (
        <Prosseguir bloqueado={!disciplinas.length} destino="professores">
          Continuar para professores
        </Prosseguir>
      )}
    </>
  );
}

function EditorDisciplina({ editada, fechar }: { editada?: Disciplina; fechar: () => void }) {
  const { dados } = useGuia();
  const { disciplinas } = dados.entidades;
  const [nome, setNome] = useState(editada?.nome ?? "");
  const [sigla, setSigla] = useState(editada?.sigla);
  const [cor, setCor] = useState(editada?.corHex);
  const [carga, setCarga] = useState<Disciplina["cargaCognitiva"]>(editada?.cargaCognitiva ?? "media");
  const base = editada ?? novaDisciplina(dados, nome.trim());
  const proposta = {
    ...base,
    nome: nome.trim(),
    sigla: sigla ?? (nome.trim() ? base.sigla : ""),
    corHex: cor ?? base.corHex,
    cargaCognitiva: carga,
  };
  const { validar, erros, resumo } = useErros();
  const salvar = () => {
    const repetida = disciplinas.some(
      (d) => d.id !== editada?.id && normalizarTexto(d.nome) === normalizarTexto(nome),
    );
    if (
      !validar({
        disciplina: !nome.trim()
          ? "Informe o nome da disciplina."
          : repetida
            ? "Esta disciplina já está cadastrada."
            : undefined,
        sigla: !proposta.sigla.trim() ? "Informe uma sigla." : undefined,
      })
    )
      return;
    if (gravar((p) => guardarNaLista(p.entidades.disciplinas, { ...proposta, sigla: proposta.sigla.trim() })))
      fechar();
  };
  return (
    <Formulario
      className={PAINEL}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <h2 className={SUBTITULO}>{editada ? "Editar disciplina" : "Nova disciplina"}</h2>
      {resumo}
      <Campo id="disciplina" rotulo="Nome da disciplina" erro={erros.disciplina}>
        <Entrada id="disciplina" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <Campo id="sigla" rotulo="Sigla" erro={erros.sigla}>
        <Entrada id="sigla" maxLength={12} value={proposta.sigla} onChange={(e) => setSigla(e.target.value)} />
      </Campo>
      <Campo id="cor" rotulo="Cor nos horários" dica={`Cor escolhida · ${proposta.corHex}`}>
        <Entrada
          id="cor"
          type="color"
          value={proposta.corHex}
          className="w-24"
          onChange={(e) => setCor(e.target.value.toUpperCase())}
        />
      </Campo>
      <Campo
        id="concentracao"
        rotulo="Concentração exigida"
        dica="A escola pode dar preferência ao início do turno para as disciplinas que exigem mais concentração."
      >
        <Opcoes
          id="concentracao"
          value={carga}
          onChange={(e) => setCarga(e.target.value as Disciplina["cargaCognitiva"])}
        >
          {Object.entries(CONCENTRACAO).map(([valor, texto]) => (
            <option key={valor} value={valor}>
              {texto}
            </option>
          ))}
        </Opcoes>
      </Campo>
      <div className="flex flex-wrap justify-end gap-2">
        {editada && (
          <Botao className={ACAO} variante="discreto" onClick={fechar}>
            Cancelar
          </Botao>
        )}
        <Botao
          className={ACAO}
          type="submit"
          variante={editada || !disciplinas.length ? "primario" : "secundario"}
        >
          {editada ? "Salvar disciplina" : "Adicionar disciplina"}
        </Botao>
      </div>
    </Formulario>
  );
}

export function Professores() {
  const { dados, idProfessor } = useGuia();
  const { disciplinas, professores } = dados.entidades;
  const [id, editar] = useState(idProfessor ?? "");
  const [vez, renovar] = useState(0);
  const editado = professores.find((p) => p.id === id);
  const excluir = useExclusao();
  return (
    <>
      {!!professores.length && (
        <Lista rotulo="Professores cadastrados">
          {professores.map((p) => (
            <Item
              key={p.id}
              nome={p.nome}
              editar={() => editar(p.id)}
              excluir={() => excluir("professores", p)}
              detalhe={
                <>
                  {enumerar(disciplinas.filter((d) => p.disciplinasHabilitadas.includes(d.id)).map((d) => d.nome))}{" "}
                  · {bloqueiosInteiros(dados.calendario, p).descricao}
                </>
              }
            />
          ))}
        </Lista>
      )}
      <EditorProfessor
        key={`${id}-${vez}`}
        editado={editado}
        fechar={() => {
          editar("");
          renovar(vez + 1);
        }}
      />
      <Alternativa>Precisa marcar horários individuais ou preferidos de um professor?</Alternativa>
      {!editado && (
        <Prosseguir bloqueado={!professores.some((p) => p.nome !== A_DEFINIR)} destino="aulas">
          Continuar para as aulas de cada turma
        </Prosseguir>
      )}
    </>
  );
}

const LIMITES = [
  ["cargaSemanalMinima", "Mínimo de aulas por semana", 0, 150],
  ["cargaSemanalMaxima", "Máximo de aulas por semana", 1, 150],
  ["maximoAulasDiarias", "Máximo de aulas por dia", 1, 15],
  ["maximoAulasConsecutivas", "Máximo de aulas seguidas", 1, 15],
  ["maximoDiasTrabalho", "Máximo de dias por semana", 1, 7],
] as const;

function EditorProfessor({ editado, fechar }: { editado?: Professor; fechar: () => void }) {
  const { dados, confirmar } = useGuia();
  const { professores, disciplinas } = dados.entidades;
  const base = editado ?? novoProfessor(dados, "");
  const [nome, setNome] = useState(editado?.nome === A_DEFINIR ? "" : base.nome);
  const [habilitadas, habilitar] = useState(base.disciplinasHabilitadas);
  const [limites, mudar] = useState<Record<string, string>>(() =>
    Object.fromEntries(LIMITES.map(([chave]) => [chave, String(base[chave])])),
  );
  const { validar, erros, resumo } = useErros();
  const { grupos, individuais } = bloqueiosInteiros(dados.calendario, base);
  const [bloqueios, bloquear] = useState(grupos.map((g) => g.id));
  const opcoes = gruposDeHorarios(dados.calendario);
  const comHorarios = comBloqueios(
    base,
    individuais,
    opcoes.filter((g) => bloqueios.includes(g.id)),
  );
  const [limitesAbertos, abrir] = useState(false);
  const nomes = editado ? [nome.trim()].filter(Boolean) : separarNomes(nome);
  const salvar = () => {
    const problemas: Record<string, string | undefined> = {};
    if (!nomes.length || nomes.some((n) => n.length > 120 || n === A_DEFINIR))
      problemas.professor = "Informe um nome de até 120 letras por professor.";
    else if (
      nomes.some((n) =>
        professores.some((p) => p.id !== editado?.id && normalizarTexto(p.nome) === normalizarTexto(n)),
      )
    )
      problemas.professor = "Um dos nomes já está cadastrado. Use um nome que permita distinguir cada professor.";
    if (!habilitadas.length) problemas.habilitadas = "Escolha ao menos uma disciplina.";
    else if (
      editado &&
      dados.matrizCurricular.some(
        (a) => a.idProfessores.includes(editado.id) && !habilitadas.includes(a.idDisciplina),
      )
    ) {
      problemas.habilitadas = "Reatribua as aulas antes de retirar a disciplina deste professor.";
    }
    const numeros = { ...comHorarios };
    for (const [chave, rotulo, min, max] of LIMITES) {
      if (!inteiro(limites[chave]!, min, max)) problemas[chave] = `${rotulo} deve ficar entre ${min} e ${max}.`;
      numeros[chave] = Number(limites[chave]);
    }
    if (numeros.cargaSemanalMaxima < numeros.cargaSemanalMinima)
      problemas.cargaSemanalMaxima = "O máximo semanal precisa comportar o mínimo.";
    if (numeros.maximoAulasConsecutivas > numeros.maximoAulasDiarias)
      problemas.maximoAulasConsecutivas = "O limite de aulas seguidas não pode superar o limite diário.";
    if (LIMITES.some(([chave]) => problemas[chave])) abrir(true);
    if (!validar(problemas)) return;
    const realizar = () => {
      if (
        gravar((p) => {
          for (const n of nomes) {
            const id = editado?.id ?? novoProfessor(p, n).id;
            guardarNaLista(p.entidades.professores, {
              ...numeros,
              id,
              nome: n,
              disciplinasHabilitadas: [...habilitadas],
            });
          }
        })
      )
        fechar();
    };
    const afetados = individuais.filter((i) =>
      comHorarios.disponibilidade.some(
        (d) =>
          d.dia === i.dia && d.idTurno === i.idTurno && d.indiceTempo === i.indiceTempo && d.status !== i.status,
      ),
    );
    if (afetados.length)
      confirmar({
        titulo: "Substituir horários individuais?",
        explicacao: `O bloqueio altera ${contar(afetados.length, "horário definido", "horários definidos")} no Modo avançado. Reveja as aulas do professor.`,
        acao: "Confirmar bloqueio",
        realizar,
      });
    else realizar();
  };
  return (
    <Formulario
      className={PAINEL}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <h2 className={SUBTITULO}>{editado ? "Editar professor" : "Adicionar professores"}</h2>
      {resumo}
      <Campo
        id="professor"
        rotulo="Nome do professor"
        erro={erros.professor}
        dica={
          editado
            ? undefined
            : "Para incluir vários com as mesmas disciplinas e horários, separe os nomes por vírgulas."
        }
      >
        <Entrada id="professor" value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <fieldset
        className="min-w-0"
        id="habilitadas"
        tabIndex={-1}
        aria-describedby={erros.habilitadas ? "habilitadas-erro" : undefined}
      >
        <legend className="font-semibold">Quais disciplinas ensina?</legend>
        {disciplinas.map((d) => (
          <Marcacao
            key={d.id}
            checked={habilitadas.includes(d.id)}
            onChange={() => habilitar(alternar(habilitadas, d.id))}
          >
            {d.nome}
          </Marcacao>
        ))}
        <Erro id="habilitadas" texto={erros.habilitadas} />
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="mb-2 font-semibold">Horários em que pode dar aula</legend>
        <p className={AJUDA}>{bloqueiosInteiros(dados.calendario, comHorarios).descricao}</p>
        <details className="mt-2" open={bloqueios.length > 0 || undefined}>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">
            Bloquear um dia ou turno inteiro
          </summary>
          {opcoes.map((g) => (
            <Marcacao
              key={g.id}
              checked={bloqueios.includes(g.id)}
              onChange={() => bloquear(alternar(bloqueios, g.id))}
            >
              Bloquear {g.nome}
            </Marcacao>
          ))}
        </details>
      </fieldset>
      <details open={limitesAbertos} onToggle={(e) => abrir(e.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold">Limites de trabalho</summary>
        <div className="grid gap-3">
          {LIMITES.map(([chave, rotulo]) => (
            <Campo id={chave} key={chave} rotulo={rotulo} erro={erros[chave]}>
              <Entrada
                id={chave}
                inputMode="numeric"
                value={limites[chave]}
                onChange={(e) => mudar({ ...limites, [chave]: e.target.value })}
              />
            </Campo>
          ))}
        </div>
      </details>
      <p className={AJUDA}>
        Até {limites.cargaSemanalMaxima} aulas na semana, {limites.maximoAulasDiarias} por dia e{" "}
        {limites.maximoAulasConsecutivas} seguidas, em até {limites.maximoDiasTrabalho} dias.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {editado && (
          <Botao className={ACAO} variante="discreto" onClick={fechar}>
            Cancelar
          </Botao>
        )}
        <Botao
          className={ACAO}
          type="submit"
          variante={editado || !professores.length ? "primario" : "secundario"}
        >
          {editado ? "Salvar professor" : nomes.length > 1 ? "Adicionar professores" : "Adicionar professor"}
        </Botao>
      </div>
    </Formulario>
  );
}
