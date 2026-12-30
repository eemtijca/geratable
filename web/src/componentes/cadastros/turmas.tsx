"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao, useEdicaoNoDialogo, type EditorProps } from "../edicao";
import { Botao } from "../ui/botao";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada } from "../ui/entrada";
import { EntradaNumerica } from "../ui/entrada-numerica";
import { Etiqueta } from "../ui/etiqueta";
import { LinhaQueAbre, Lista } from "../ui/lista";
import { Seletor } from "../ui/seletor";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import type { Turma } from "../../contratos/entidades";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { guardarNaLista, novasTurmas, novosSubgrupos } from "../../dominio/cadastros";
import { contar, enumerar } from "../../dominio/utilidades";

const SEGMENTOS: { valor: Turma["segmento"]; rotulo: string }[] = [
  { valor: "fundamental_1", rotulo: "Fundamental I" },
  { valor: "fundamental_2", rotulo: "Fundamental II" },
  { valor: "medio", rotulo: "Ensino Médio" },
  { valor: "medio_integral", rotulo: "Médio Integral" },
  { valor: "eja", rotulo: "EJA" },
];

const { compare: compararNomes } = new Intl.Collator("pt-BR", { numeric: true });

/** Por nome, com os subgrupos logo abaixo da turma de que saíram. */
function ordenarTurmas(turmas: readonly Turma[]): Turma[] {
  const origem = (turma: Turma) => turmas.find(({ id }) => id === turma.idTurmaPai)?.nome ?? turma.nome;
  return [...turmas].sort(
    (a, b) =>
      compararNomes(origem(a), origem(b)) ||
      Number(Boolean(a.idTurmaPai)) - Number(Boolean(b.idTurmaPai)) ||
      compararNomes(a.nome, b.nome),
  );
}

export function TelaTurmas() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const { aviso, tentarGravar } = useEdicao();
  const [aberta, setAberta] = useState<Turma | "novas" | null>(null);

  if (!projeto) return null;
  const { turmas, salas } = projeto.entidades;
  const editor: EditorProps = { projeto, tentarGravar, aoFechar: () => setAberta(null) };
  const ordenadas = ordenarTurmas(turmas);

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Turmas e subgrupos"
        acoes={
          <Botao variante="primario" onClick={() => setAberta("novas")}>
            <Plus aria-hidden="true" size={16} />
            Novas turmas
          </Botao>
        }
      />

      {aviso}

      {projeto.calendario.turnos.map((turno) => {
        const doTurno = ordenadas.filter((turma) => turma.idTurno === turno.id);
        if (doTurno.length === 0) return null;
        return (
          <section key={turno.id} aria-labelledby={`turmas-${turno.id}`} className="flex flex-col gap-2">
            <h2 id={`turmas-${turno.id}`} className="text-sm font-semibold text-tinta">
              {turno.nome}
            </h2>
            <Lista>
              {doTurno.map((turma) => (
                <LinhaQueAbre key={turma.id} acao="Editar turma" aoAbrir={() => setAberta(turma)}>
                  <span className="flex min-w-36 flex-1 flex-wrap items-center gap-1.5 font-medium">
                    {turma.nome}
                    {turma.idTurmaPai ? <Etiqueta>Subgrupo</Etiqueta> : null}
                  </span>
                  <span className="w-20 tabular-nums text-tinta-secundaria">
                    {contar(turma.quantidadeAlunos, "aluno", "alunos")}
                  </span>
                  <span className="w-36 truncate text-tinta-secundaria">
                    {salas.find((sala) => sala.id === turma.idSalaBase)?.nome ?? "Sem sala base"}
                  </span>
                </LinhaQueAbre>
              ))}
            </Lista>
          </section>
        );
      })}

      {aberta === "novas" ? <DialogoNovasTurmas {...editor} /> : null}
      {aberta && aberta !== "novas" ? <DialogoTurma {...editor} turma={aberta} /> : null}
    </div>
  );
}

/** O que se diz tanto de uma turma quanto de várias criadas de uma vez. */
function CamposComuns({
  projeto,
  turma,
  rotuloAlunos,
  aoMudar,
}: {
  projeto: ProjetoGrade;
  turma: Omit<Turma, "id" | "nome">;
  rotuloAlunos: string;
  aoMudar: (mudanca: Partial<Turma>) => void;
}) {
  const { unidades } = projeto.entidades;
  return (
    <>
      <Campo id="turma-turno" rotulo="Turno">
        <Seletor
          id="turma-turno"
          valor={turma.idTurno}
          aoMudarValor={(idTurno) => aoMudar({ idTurno })}
          opcoes={projeto.calendario.turnos.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
        />
      </Campo>
      <Campo id="turma-segmento" rotulo="Segmento">
        <Seletor
          id="turma-segmento"
          valor={turma.segmento}
          aoMudarValor={(segmento) => aoMudar({ segmento: segmento as Turma["segmento"] })}
          opcoes={SEGMENTOS}
        />
      </Campo>
      <Campo id="turma-alunos" rotulo={rotuloAlunos}>
        <EntradaNumerica
          id="turma-alunos"
          minimo={1}
          maximo={200}
          valor={turma.quantidadeAlunos}
          aoMudarValor={(quantidadeAlunos) => aoMudar({ quantidadeAlunos })}
        />
      </Campo>
      {unidades.length > 1 ? (
        <Campo id="turma-unidade" rotulo="Unidade">
          <Seletor
            id="turma-unidade"
            valor={turma.idUnidade}
            aoMudarValor={(idUnidade) => aoMudar({ idUnidade, idSalaBase: undefined })}
            opcoes={unidades.map(({ id, nome }) => ({ valor: id, rotulo: nome }))}
          />
        </Campo>
      ) : null}
    </>
  );
}

function DialogoNovasTurmas({ projeto, tentarGravar, aoFechar }: EditorProps) {
  // Quem cadastra turmas costuma cadastrar várias parecidas: o resto vem da última.
  const [modelo, setModelo] = useState(() => {
    const { idTurno, segmento, quantidadeAlunos, idUnidade } = projeto.entidades.turmas.at(-1)!;
    return { serie: "", idTurno, segmento, quantidadeAlunos, idUnidade };
  });
  const [letras, setLetras] = useState("A, B");
  const { erro, setErro, concluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);
  const serie = modelo.serie.trim();
  const novas = serie ? novasTurmas(projeto, { ...modelo, serie }, letras) : [];
  const nomes = enumerar(novas.map((turma) => turma.nome));

  const criar = () => {
    if (!serie) return setErro("Informe a série.");
    if (novas.length === 0) return setErro("Informe uma letra que ainda não esteja cadastrada nessa série.");
    concluir((rascunho) => void rascunho.entidades.turmas.push(...novas));
  };

  return (
    <Dialogo
      titulo="Novas turmas"
      aoFechar={aoFechar}
      aoConfirmar={criar}
      confirmar="Criar turmas"
      erro={erro}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="turma-serie" rotulo="Série">
          <Entrada
            id="turma-serie"
            value={modelo.serie}
            maxLength={80}
            placeholder="Ex.: 6º Ano"
            onChange={(e) => setModelo({ ...modelo, serie: e.target.value })}
          />
        </Campo>
        <Campo id="turma-letras" rotulo="Letras" {...(nomes ? { dica: `Entram ${nomes}` } : {})}>
          <Entrada id="turma-letras" value={letras} onChange={(e) => setLetras(e.target.value)} />
        </Campo>
        <CamposComuns
          projeto={projeto}
          turma={modelo}
          rotuloAlunos="Alunos por turma"
          aoMudar={(mudanca) => setModelo({ ...modelo, ...mudanca })}
        />
      </div>
    </Dialogo>
  );
}

function DialogoTurma({ projeto, tentarGravar, aoFechar, turma }: EditorProps & { turma: Turma }) {
  const [dados, setDados] = useState(turma);
  const [subgrupos, setSubgrupos] = useState("");
  const { erro, setErro, concluir, excluir } = useEdicaoNoDialogo(tentarGravar, aoFechar);
  const mudar = (mudanca: Partial<Turma>) => setDados({ ...dados, ...mudanca });
  const salas = projeto.entidades.salas.filter((sala) => sala.idUnidade === dados.idUnidade);

  const salvar = () => {
    const nova = { ...dados, nome: dados.nome.trim(), serie: dados.serie.trim() };
    if (!nova.nome || !nova.serie) return setErro("Informe o nome e a série.");
    const criados = novosSubgrupos(projeto, nova, subgrupos);
    concluir(
      (rascunho) => {
        guardarNaLista(rascunho.entidades.turmas, nova);
        rascunho.entidades.turmas.push(...criados);
      },
      criados.length > 0 ? `${contar(criados.length, "subgrupo criado", "subgrupos criados")}.` : undefined,
    );
  };

  return (
    <Dialogo
      titulo="Editar turma"
      aoFechar={aoFechar}
      aoConfirmar={salvar}
      aoExcluir={() => excluir("turmas", turma)}
      erro={erro}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="turma-nome" rotulo="Nome">
          <Entrada id="turma-nome" value={dados.nome} maxLength={120} onChange={(e) => mudar({ nome: e.target.value })} />
        </Campo>
        <Campo id="turma-serie" rotulo="Série">
          <Entrada id="turma-serie" value={dados.serie} maxLength={80} onChange={(e) => mudar({ serie: e.target.value })} />
        </Campo>
        <CamposComuns projeto={projeto} turma={dados} rotuloAlunos="Alunos" aoMudar={mudar} />
        <Campo id="turma-sala" rotulo="Sala base (opcional)">
          <Seletor
            id="turma-sala"
            valor={dados.idSalaBase ?? ""}
            aoMudarValor={(id) => mudar({ idSalaBase: id || undefined })}
            opcoes={[
              { valor: "", rotulo: "Nenhuma" },
              ...salas.map(({ id, nome, capacidade }) => ({
                valor: id,
                rotulo: `${nome} (${capacidade} lugares)`,
                desabilitado: capacidade < dados.quantidadeAlunos,
              })),
            ]}
          />
        </Campo>
        {turma.idTurmaPai ? null : (
          <Campo id="turma-subgrupos" rotulo="Novos subgrupos, separados por vírgula (opcional)" className="sm:col-span-2">
            <Entrada
              id="turma-subgrupos"
              value={subgrupos}
              placeholder="Ex.: Eletiva A, Eletiva B"
              onChange={(e) => setSubgrupos(e.target.value)}
            />
          </Campo>
        )}
      </div>
    </Dialogo>
  );
}
