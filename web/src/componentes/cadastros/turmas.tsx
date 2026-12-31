"use client";

import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "../../contratos/zod";
import { Pencil, Plus, Split, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
import { useEdicao } from "../edicao";
import { Botao } from "../ui/botao";
import { BotaoDica } from "../ui/dica";
import { Dialogo } from "../ui/dialogo";
import { Campo, Entrada, descricaoCampo } from "../ui/entrada";
import { Seletor } from "../ui/seletor";
import { Etiqueta } from "../ui/etiqueta";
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
import type { Turma } from "../../contratos/entidades";
import { criarSubgrupos, criarTurmasEmLote } from "../../dominio/operacoes";
import { contar, normalizarTexto } from "../../dominio/utilidades";

const SEGMENTOS: { valor: Turma["segmento"]; rotulo: string }[] = [
  { valor: "fundamental_1", rotulo: "Fundamental I" },
  { valor: "fundamental_2", rotulo: "Fundamental II" },
  { valor: "medio", rotulo: "Ensino Médio" },
  { valor: "medio_integral", rotulo: "Médio Integral" },
  { valor: "eja", rotulo: "EJA" },
];

const nomeSegmento = (segmento: Turma["segmento"]) =>
  SEGMENTOS.find((s) => s.valor === segmento)?.rotulo ?? segmento;

const esquemaLote = z.object({
  serie: z.string().trim().min(1, "Informe a série").max(80, "Máximo de 80 caracteres"),
  idTurno: z.string().min(1, "Selecione o turno"),
  segmento: z.enum(["fundamental_1", "fundamental_2", "medio", "medio_integral", "eja"]),
  letras: z
    .string()
    .trim()
    .min(1, "Informe as letras, como A, B, C, D")
    .refine((valor) => valor.split(/[,;/]/).map((l) => l.trim()).filter(Boolean).length > 0, {
      message: "Informe ao menos uma letra",
    }),
  quantidadeAlunos: z.number().int().min(1, "Mínimo de 1 aluno").max(200, "Máximo de 200 alunos"),
});

type DadosLote = z.infer<typeof esquemaLote>;

function DialogoLote({
  aberto,
  aoMudarAberto,
  projeto,
  aoCriar,
}: {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  projeto: ProjetoGrade;
  aoCriar: (projeto: ProjetoGrade) => string | null;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<DadosLote>({
    resolver: zodResolver(esquemaLote),
    defaultValues: {
      serie: "",
      idTurno: projeto.calendario.turnos[0]?.id ?? "",
      segmento: "fundamental_2",
      letras: "A, B",
      quantidadeAlunos: 30,
    },
  });

  const enviar = (dados: DadosLote) => {
    try {
      const resultado = criarTurmasEmLote(projeto, {
        serie: dados.serie,
        idTurno: dados.idTurno,
        segmento: dados.segmento,
        letras: dados.letras,
        quantidadeAlunos: dados.quantidadeAlunos,
      });
      if (resultado.idsCriados.length === 0) {
        setErro("As turmas informadas já existem com os mesmos nomes.");
        return;
      }
      const motivo = aoCriar(resultado.projeto);
      if (motivo) return setErro(motivo);
      reset();
      setErro(null);
      aoMudarAberto(false);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao criar turmas.");
    }
  };

  return (
    <Dialogo
      aberto={aberto}
      aoMudarAberto={aoMudarAberto}
      titulo="Criar turmas em lote"
      largura="md"
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-turmas-lote" variante="primario">
            Criar turmas
          </Botao>
        </>
      }
    >
      <form id="form-turmas-lote" className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit(enviar)} noValidate>
        <Campo id="lote-serie" rotulo="Série" erro={errors.serie?.message}>
          <Entrada
            id="lote-serie"
            placeholder="Ex.: 6º Ano"
            aria-invalid={Boolean(errors.serie) || undefined}
            aria-describedby={descricaoCampo("lote-serie", errors.serie?.message)}
            {...register("serie")}
          />
        </Campo>
        <Campo id="lote-letras" rotulo="Letras" erro={errors.letras?.message}>
          <Entrada
            id="lote-letras"
            placeholder="A, B, C, D"
            aria-invalid={Boolean(errors.letras) || undefined}
            aria-describedby={descricaoCampo("lote-letras", errors.letras?.message)}
            {...register("letras")}
          />
        </Campo>
        <Campo id="lote-turno" rotulo="Turno" erro={errors.idTurno?.message}>
          <Controller
            control={control}
            name="idTurno"
            render={({ field }) => (
              <Seletor
                id="lote-turno"
                valor={field.value}
                aoMudarValor={field.onChange}
                opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
                ariaInvalid={Boolean(errors.idTurno)}
                ariaDescribedby={descricaoCampo("lote-turno", errors.idTurno?.message)}
              />
            )}
          />
        </Campo>
        <Campo id="lote-segmento" rotulo="Segmento" erro={errors.segmento?.message}>
          <Controller
            control={control}
            name="segmento"
            render={({ field }) => (
              <Seletor
                id="lote-segmento"
                valor={field.value}
                aoMudarValor={(valor) => field.onChange(valor)}
                opcoes={SEGMENTOS}
                ariaInvalid={Boolean(errors.segmento)}
                ariaDescribedby={descricaoCampo("lote-segmento", errors.segmento?.message)}
              />
            )}
          />
        </Campo>
        <Campo id="lote-alunos" rotulo="Alunos por turma" erro={errors.quantidadeAlunos?.message} className="sm:col-span-2">
          <Entrada
            id="lote-alunos"
            type="number"
            min={1}
            max={200}
            aria-invalid={Boolean(errors.quantidadeAlunos) || undefined}
            aria-describedby={descricaoCampo("lote-alunos", errors.quantidadeAlunos?.message)}
            {...register("quantidadeAlunos", { valueAsNumber: true })}
          />
        </Campo>
      </form>
    </Dialogo>
  );
}

function DialogoEditarTurma({
  turma,
  projeto,
  aoMudarAberto,
  aoSalvar,
}: {
  turma: Turma | null;
  projeto: ProjetoGrade;
  aoMudarAberto: (aberto: boolean) => void;
  aoSalvar: (projetoNovo: ProjetoGrade) => string | null;
}) {
  const [nome, setNome] = useState(turma?.nome ?? "");
  const [serie, setSerie] = useState(turma?.serie ?? "");
  const [idTurno, setIdTurno] = useState(turma?.idTurno ?? projeto.calendario.turnos[0]?.id ?? "");
  const [segmento, setSegmento] = useState<Turma["segmento"]>(turma?.segmento ?? "fundamental_2");
  const [quantidade, setQuantidade] = useState(String(turma?.quantidadeAlunos ?? 30));
  const [idUnidade, setIdUnidade] = useState(turma?.idUnidade ?? projeto.entidades.unidades[0]?.id ?? "");
  const [idSalaBase, setIdSalaBase] = useState(turma?.idSalaBase ?? "");
  const [erro, setErro] = useState<string | null>(null);
  if (!turma) return null;

  const salvar = () => {
    const qtd = Number(quantidade);
    if (!nome.trim() || !serie.trim()) return setErro("Informe nome e série.");
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 200) return setErro("Quantidade de alunos inválida.");
    const copia = structuredClone(projeto);
    const alvo = copia.entidades.turmas.find((t) => t.id === turma.id);
    if (!alvo) return setErro("Turma inexistente.");
    if (idSalaBase) {
      const sala = copia.entidades.salas.find((s) => s.id === idSalaBase);
      if (!sala) return setErro("Sala base inexistente.");
      if (sala.idUnidade !== idUnidade) return setErro("A sala base deve pertencer à mesma unidade da turma.");
      if (sala.capacidade < qtd) return setErro("A sala base não comporta a quantidade de alunos.");
    }
    alvo.nome = nome.trim();
    alvo.serie = serie.trim();
    alvo.idTurno = idTurno;
    alvo.segmento = segmento;
    alvo.quantidadeAlunos = qtd;
    alvo.idUnidade = idUnidade;
    if (idSalaBase) alvo.idSalaBase = idSalaBase;
    else delete alvo.idSalaBase;
    const motivo = aoSalvar(copia);
    if (motivo) return setErro(motivo);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo={`Editar turma ${turma.nome}`}
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Salvar turma
          </Botao>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo id="edt-turma-nome" rotulo="Nome">
          <Entrada id="edt-turma-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo id="edt-turma-serie" rotulo="Série">
          <Entrada id="edt-turma-serie" value={serie} maxLength={80} onChange={(e) => setSerie(e.target.value)} />
        </Campo>
        <Campo id="edt-turma-turno" rotulo="Turno">
          <Seletor
            id="edt-turma-turno"
            valor={idTurno}
            aoMudarValor={setIdTurno}
            opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
          />
        </Campo>
        <Campo id="edt-turma-segmento" rotulo="Segmento">
          <Seletor
            id="edt-turma-segmento"
            valor={segmento}
            aoMudarValor={(v) => setSegmento(v as Turma["segmento"])}
            opcoes={SEGMENTOS}
          />
        </Campo>
        <Campo id="edt-turma-alunos" rotulo="Alunos">
          <Entrada
            id="edt-turma-alunos"
            type="number"
            min={1}
            max={200}
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value)}
          />
        </Campo>
        {projeto.entidades.unidades.length > 1 ? (
          <Campo id="edt-turma-unidade" rotulo="Unidade">
            <Seletor
              id="edt-turma-unidade"
              valor={idUnidade}
              aoMudarValor={(valor) => {
                setIdUnidade(valor);
                setIdSalaBase("");
              }}
              opcoes={projeto.entidades.unidades.map((u) => ({ valor: u.id, rotulo: u.nome }))}
            />
          </Campo>
        ) : null}
        <Campo id="edt-turma-sala" rotulo="Sala base (opcional)">
          <Seletor
            id="edt-turma-sala"
            valor={idSalaBase}
            aoMudarValor={setIdSalaBase}
            placeholder="Nenhuma"
            opcoes={[
              { valor: "", rotulo: "Nenhuma" },
              ...projeto.entidades.salas
                .filter((s) => s.idUnidade === idUnidade)
                .map((s) => ({ valor: s.id, rotulo: `${s.nome} (${s.capacidade} lugares)` })),
            ]}
          />
        </Campo>
      </div>
    </Dialogo>
  );
}

function DialogoSubgrupos({
  pai,
  aoMudarAberto,
  aoCriar,
}: {
  pai: Turma | null;
  aoMudarAberto: (aberto: boolean) => void;
  aoCriar: (nomes: string[]) => string | null;
}) {
  const [texto, setTexto] = useState("Eletiva A, Eletiva B");
  const [erro, setErro] = useState<string | null>(null);
  if (!pai) return null;
  const salvar = () => {
    const nomes = texto.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean);
    if (nomes.length === 0) return setErro("Informe ao menos um nome de subgrupo.");
    const motivo = aoCriar(nomes);
    if (motivo) return setErro(motivo);
    aoMudarAberto(false);
  };
  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo={`Dividir ${pai.nome} em subgrupos`}
      largura="md"
      erro={erro}
      rodape={
        <>
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao variante="primario" onClick={salvar}>
            Criar subgrupos
          </Botao>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Campo
          id="subgrupos-nomes"
          rotulo="Nomes, separados por vírgula"
        >
          <Entrada
            id="subgrupos-nomes"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={erro ? descricaoCampo("subgrupos-nomes", erro) : undefined}
          />
        </Campo>
      </div>
    </Dialogo>
  );
}

export function TelaTurmas() {
  const projeto = useArmazenamentoProjeto((s) => s.projetoAtivo);
  const [dialogoLote, setDialogoLote] = useState(false);
  const [turmaEditando, setTurmaEditando] = useState<Turma | null>(null);
  const [paiSubgrupo, setPaiSubgrupo] = useState<Turma | null>(null);
  const { aviso, avisar, gravar, tentarGravar } = useEdicao();

  const ordenadas = useMemo(() => {
    if (!projeto) return [];
    const grupo = (t: Turma) => (t.idTurmaPai ? 1 : 0);
    return [...projeto.entidades.turmas].sort((a, b) => {
      const turnoA = projeto.calendario.turnos.findIndex((t) => t.id === a.idTurno);
      const turnoB = projeto.calendario.turnos.findIndex((t) => t.id === b.idTurno);
      if (turnoA !== turnoB) return turnoA - turnoB;
      if (grupo(a) !== grupo(b)) return grupo(a) - grupo(b);
      if (a.idTurmaPai && b.idTurmaPai && a.idTurmaPai !== b.idTurmaPai) {
        return a.idTurmaPai.localeCompare(b.idTurmaPai);
      }
      return a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
    });
  }, [projeto]);

  if (!projeto) return null;

  const excluir = (turma: Turma) => {
    const usos: string[] = [];
    if (projeto.matrizCurricular.some((e) => e.idTurmas.includes(turma.id))) usos.push("matriz curricular");
    if (projeto.entidades.turmas.some((t) => t.idTurmaPai === turma.id)) usos.push("subgrupos");
    if (usos.length > 0) {
      avisar("erro", `Não é possível excluir "${turma.nome}": vinculada a ${usos.join(", ")}.`);
      return;
    }
    const copia = structuredClone(projeto);
    copia.entidades.turmas = copia.entidades.turmas.filter((t) => t.id !== turma.id);
    if (copia.entidades.turmas.length === 0) {
      avisar("erro", "O projeto precisa manter ao menos uma turma.");
      return;
    }
    gravar(copia, `Turma "${turma.nome}" excluída.`);
  };

  const turnosComTurmas = projeto.calendario.turnos.filter((turno) =>
    ordenadas.some((t) => t.idTurno === turno.id),
  );

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Turmas e subgrupos"
        acoes={
          <Botao variante="primario" onClick={() => setDialogoLote(true)}>
            <Plus aria-hidden="true" size={16} />
            Criar turmas em lote
          </Botao>
        }
      />

      {aviso}

      {ordenadas.length === 0 ? (
        <EstadoVazio titulo="Nenhuma turma cadastrada" />
      ) : (
        turnosComTurmas.map((turno) => {
          const turmasTurno = ordenadas.filter((t) => t.idTurno === turno.id);
          // O que é igual em todas as turmas do turno vai para o título; a coluna só aparece quando distingue.
          const segmentos = new Set(turmasTurno.map((t) => t.segmento));
          const mostrarSegmento = segmentos.size > 1;
          const mostrarSerie = turmasTurno.some(
            (t) => !normalizarTexto(t.nome).includes(normalizarTexto(t.serie)),
          );
          return (
            <section key={turno.id} aria-labelledby={`turno-turmas-${turno.id}`} className="flex flex-col gap-2">
              <h2 id={`turno-turmas-${turno.id}`} className="text-sm font-semibold text-tinta">
                {turno.nome}
                {mostrarSegmento ? null : (
                  <span className="font-normal text-tinta-secundaria">, {nomeSegmento(turmasTurno[0]!.segmento)}</span>
                )}
              </h2>
              <ContainerTabela legenda={`Turmas do turno ${turno.nome}`} emCartoes className="[--largura-acoes:9rem]">
                <CabecalhoTabela>
                  <tr role="row">
                    <CelulaCabecalho>Turma</CelulaCabecalho>
                    {mostrarSerie ? <CelulaCabecalho>Série</CelulaCabecalho> : null}
                    {mostrarSegmento ? <CelulaCabecalho>Segmento</CelulaCabecalho> : null}
                    <CelulaCabecalho className="text-right">Alunos</CelulaCabecalho>
                    <CelulaCabecalho>Sala base</CelulaCabecalho>
                    <CelulaCabecalho>
                      <span className="sr-only">Ações</span>
                    </CelulaCabecalho>
                  </tr>
                </CabecalhoTabela>
                <tbody role="rowgroup">
                  {turmasTurno.map((turma) => (
                    <LinhaTabela key={turma.id}>
                      <CelulaCabecalhoLinha data-celula="titulo" className={turma.idTurmaPai ? "pl-7" : undefined}>
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <span>{turma.nome}</span>
                          {turma.idTurmaPai ? <Etiqueta>Subgrupo</Etiqueta> : null}
                        </span>
                      </CelulaCabecalhoLinha>
                      {mostrarSerie ? <CelulaTabela>{turma.serie}</CelulaTabela> : null}
                      {mostrarSegmento ? <CelulaTabela>{nomeSegmento(turma.segmento)}</CelulaTabela> : null}
                      <CelulaTabela className="text-right tabular-nums">
                        {turma.quantidadeAlunos}
                        <span className="hidden cartao:inline"> alunos</span>
                      </CelulaTabela>
                      <CelulaTabela>
                        {projeto.entidades.salas.find((s) => s.id === turma.idSalaBase)?.nome ?? (
                          <span className="text-atencao-texto">Sem sala base</span>
                        )}
                      </CelulaTabela>
                      <CelulaTabela data-celula="acoes">
                        <div className="flex justify-end gap-1">
                          {!turma.idTurmaPai ? (
                            <BotaoDica
                              rotulo={`Dividir ${turma.nome} em subgrupos`}
                              tamanhoIcone="sm"
                              onClick={() => setPaiSubgrupo(turma)}
                            >
                              <Split aria-hidden="true" size={14} />
                            </BotaoDica>
                          ) : null}
                          <BotaoDica
                            rotulo={`Editar turma ${turma.nome}`}
                            tamanhoIcone="sm"
                            onClick={() => setTurmaEditando(turma)}
                          >
                            <Pencil aria-hidden="true" size={14} />
                          </BotaoDica>
                          <BotaoDica
                            rotulo={`Excluir turma ${turma.nome}`}
                            tamanhoIcone="sm"
                            onClick={() => excluir(turma)}
                          >
                            <Trash2 aria-hidden="true" size={14} />
                          </BotaoDica>
                        </div>
                      </CelulaTabela>
                    </LinhaTabela>
                  ))}
                </tbody>
              </ContainerTabela>
            </section>
          );
        })
      )}

      {dialogoLote ? (
        <DialogoLote
          aberto
          aoMudarAberto={setDialogoLote}
          projeto={projeto}
          aoCriar={(novo) => tentarGravar(novo, "Turmas criadas em lote.")}
        />
      ) : null}
      {turmaEditando ? (
        <DialogoEditarTurma
          turma={turmaEditando}
          projeto={projeto}
          aoMudarAberto={(aberto) => {
            if (!aberto) setTurmaEditando(null);
          }}
          aoSalvar={(novo) => tentarGravar(novo, "Turma atualizada.")}
        />
      ) : null}
      {paiSubgrupo ? (
        <DialogoSubgrupos
          pai={paiSubgrupo}
          aoMudarAberto={(aberto) => {
            if (!aberto) setPaiSubgrupo(null);
          }}
          aoCriar={(nomes) => {
            try {
              const resultado = criarSubgrupos(projeto, paiSubgrupo.id, nomes);
              return tentarGravar(resultado.projeto, `${contar(resultado.idsCriados.length, "subgrupo criado", "subgrupos criados")}.`);
            } catch (e) {
              return e instanceof Error ? e.message : "Falha ao criar subgrupos.";
            }
          }}
        />
      ) : null}
    </div>
  );
}
