"use client";

import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "../../contratos/zod";
import { Pencil, Plus, Split, Trash2 } from "lucide-react";
import { CabecalhoPagina } from "../shell-projeto";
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

const SEGMENTOS: { valor: Turma["segmento"]; rotulo: string }[] = [
  { valor: "fundamental_1", rotulo: "Fundamental I" },
  { valor: "fundamental_2", rotulo: "Fundamental II" },
  { valor: "medio", rotulo: "Ensino Médio" },
  { valor: "medio_integral", rotulo: "Médio Integral" },
  { valor: "eja", rotulo: "EJA" },
];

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
  aoCriar: (projeto: ProjetoGrade) => void;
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
      aoCriar(resultado.projeto);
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
      descricao="Informe a série, o turno, o segmento e as letras. Todas as turmas são criadas em uma única ação de desfazer."
      largura="md"
    >
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit(enviar)} noValidate>
        {erro ? (
          <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto sm:col-span-2">
            {erro}
          </p>
        ) : null}
        <Campo id="lote-serie" rotulo="Série" erro={errors.serie?.message} obrigatorio>
          <Entrada
            id="lote-serie"
            placeholder="Ex.: 6º Ano"
            aria-invalid={Boolean(errors.serie) || undefined}
            aria-describedby={descricaoCampo("lote-serie", errors.serie?.message)}
            {...register("serie")}
          />
        </Campo>
        <Campo id="lote-letras" rotulo="Letras das turmas" erro={errors.letras?.message} obrigatorio>
          <Entrada
            id="lote-letras"
            placeholder="A, B, C, D"
            aria-invalid={Boolean(errors.letras) || undefined}
            aria-describedby={descricaoCampo("lote-letras", errors.letras?.message)}
            {...register("letras")}
          />
        </Campo>
        <Campo id="lote-turno" rotulo="Turno" erro={errors.idTurno?.message} obrigatorio>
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
        <Campo id="lote-segmento" rotulo="Segmento" erro={errors.segmento?.message} obrigatorio>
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
        <Campo id="lote-alunos" rotulo="Quantidade de alunos" erro={errors.quantidadeAlunos?.message} obrigatorio className="sm:col-span-2">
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
        <div className="flex justify-end gap-2 border-t border-borda pt-3 sm:col-span-2">
          <Botao variante="secundario" onClick={() => aoMudarAberto(false)}>
            Cancelar
          </Botao>
          <Botao type="submit" variante="primario">
            Criar turmas
          </Botao>
        </div>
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
  aoSalvar: (projetoNovo: ProjetoGrade) => void;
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
    setErro(null);
    aoSalvar(copia);
    aoMudarAberto(false);
  };

  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo={`Editar turma ${turma.nome}`}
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
        {erro ? (
          <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto sm:col-span-2">
            {erro}
          </p>
        ) : null}
        <Campo id="edt-turma-nome" rotulo="Nome" obrigatorio>
          <Entrada id="edt-turma-nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo id="edt-turma-serie" rotulo="Série" obrigatorio>
          <Entrada id="edt-turma-serie" value={serie} maxLength={80} onChange={(e) => setSerie(e.target.value)} />
        </Campo>
        <Campo id="edt-turma-turno" rotulo="Turno" obrigatorio>
          <Seletor
            id="edt-turma-turno"
            valor={idTurno}
            aoMudarValor={setIdTurno}
            opcoes={projeto.calendario.turnos.map((t) => ({ valor: t.id, rotulo: t.nome }))}
          />
        </Campo>
        <Campo id="edt-turma-segmento" rotulo="Segmento" obrigatorio>
          <Seletor
            id="edt-turma-segmento"
            valor={segmento}
            aoMudarValor={(v) => setSegmento(v as Turma["segmento"])}
            opcoes={SEGMENTOS}
          />
        </Campo>
        <Campo id="edt-turma-alunos" rotulo="Quantidade de alunos" obrigatorio>
          <Entrada
            id="edt-turma-alunos"
            type="number"
            min={1}
            max={200}
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value)}
          />
        </Campo>
        <Campo id="edt-turma-unidade" rotulo="Unidade" obrigatorio>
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
        <Campo id="edt-turma-sala" rotulo="Sala base" dica="Opcional. A sala deve ser da mesma unidade e comportar a turma." className="sm:col-span-2">
          <Seletor
            id="edt-turma-sala"
            valor={idSalaBase}
            aoMudarValor={setIdSalaBase}
            placeholder="Sem sala base definida"
            opcoes={[
              { valor: "", rotulo: "Sem sala base definida" },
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
  aoCriar: (nomes: string[]) => void;
}) {
  const [texto, setTexto] = useState("Eletiva A, Eletiva B");
  const [erro, setErro] = useState<string | null>(null);
  if (!pai) return null;
  const salvar = () => {
    const nomes = texto.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean);
    if (nomes.length === 0) return setErro("Informe ao menos um nome de subgrupo.");
    aoCriar(nomes);
    aoMudarAberto(false);
  };
  return (
    <Dialogo
      aberto
      aoMudarAberto={aoMudarAberto}
      titulo={`Dividir ${pai.nome} em subgrupos`}
      descricao="Os subgrupos ficam vinculados à turma pai por idTurmaPai e aparecem indentados na listagem."
      largura="md"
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
        {erro ? (
          <p role="alert" className="rounded-md border border-erro-texto/40 bg-erro-fundo px-3 py-2 text-xs text-erro-texto">
            {erro}
          </p>
        ) : null}
        <Campo
          id="subgrupos-nomes"
          rotulo="Nomes dos subgrupos"
          dica="Separe por vírgula, ponto e vírgula ou uma linha por subgrupo."
          obrigatorio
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
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);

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
      return a.nome.localeCompare(b.nome, "pt-BR");
    });
  }, [projeto]);

  if (!projeto) return null;

  const excluir = (turma: Turma) => {
    const usos: string[] = [];
    if (projeto.matrizCurricular.some((e) => e.idTurmas.includes(turma.id))) usos.push("matriz curricular");
    if (projeto.entidades.turmas.some((t) => t.idTurmaPai === turma.id)) usos.push("subgrupos");
    if (usos.length > 0) {
      setErro(`Não é possível excluir "${turma.nome}": vinculada a ${usos.join(", ")}.`);
      return;
    }
    const copia = structuredClone(projeto);
    copia.entidades.turmas = copia.entidades.turmas.filter((t) => t.id !== turma.id);
    if (copia.entidades.turmas.length === 0) {
      setErro("O projeto precisa manter ao menos uma turma.");
      return;
    }
    setErro(null);
    useArmazenamentoProjeto.getState().substituirProjeto(copia);
    setMensagem(`Turma "${turma.nome}" excluída.`);
  };

  const turnosComTurmas = projeto.calendario.turnos.filter((turno) =>
    ordenadas.some((t) => t.idTurno === turno.id),
  );

  return (
    <div className="flex flex-col gap-4">
      <CabecalhoPagina
        titulo="Turmas e subgrupos"
        descricao="Organize as turmas por turno, vincule salas base e divida turmas regulares em subgrupos paralelos."
        acoes={
          <Botao variante="primario" onClick={() => setDialogoLote(true)}>
            <Plus aria-hidden="true" size={16} />
            Criar turmas em lote
          </Botao>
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

      {ordenadas.length === 0 ? (
        <EstadoVazio
          titulo="Nenhuma turma cadastrada"
          descricao="Use “Criar turmas em lote” para adicionar séries e letras de uma vez."
        />
      ) : (
        turnosComTurmas.map((turno) => {
          const turmasTurno = ordenadas.filter((t) => t.idTurno === turno.id);
          return (
            <section key={turno.id} aria-labelledby={`turno-turmas-${turno.id}`} className="flex flex-col gap-2">
              <h2 id={`turno-turmas-${turno.id}`} className="text-sm font-semibold text-tinta">
                {turno.nome}
                <span className="ml-2 text-xs font-normal tabular-nums text-tinta-auxiliar">
                  {turmasTurno.length} turma(s)
                </span>
              </h2>
              <ContainerTabela legenda={`Turmas do turno ${turno.nome}`}>
                <CabecalhoTabela>
                  <tr>
                    <CelulaCabecalho>Turma</CelulaCabecalho>
                    <CelulaCabecalho>Série</CelulaCabecalho>
                    <CelulaCabecalho>Segmento</CelulaCabecalho>
                    <CelulaCabecalho className="text-right">Alunos</CelulaCabecalho>
                    <CelulaCabecalho>Sala base</CelulaCabecalho>
                    <CelulaCabecalho>
                      <span className="sr-only">Ações</span>
                    </CelulaCabecalho>
                  </tr>
                </CabecalhoTabela>
                <tbody>
                  {turmasTurno.map((turma) => (
                    <LinhaTabela key={turma.id}>
                      <CelulaCabecalhoLinha className={turma.idTurmaPai ? "pl-7" : undefined}>
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          {turma.idTurmaPai ? <span aria-hidden="true">↳</span> : null}
                          <span>{turma.nome}</span>
                          {turma.idTurmaPai ? <Etiqueta>Subgrupo</Etiqueta> : null}
                        </span>
                      </CelulaCabecalhoLinha>
                      <CelulaTabela>{turma.serie}</CelulaTabela>
                      <CelulaTabela>
                        {SEGMENTOS.find((s) => s.valor === turma.segmento)?.rotulo ?? turma.segmento}
                      </CelulaTabela>
                      <CelulaTabela className="text-right tabular-nums">{turma.quantidadeAlunos}</CelulaTabela>
                      <CelulaTabela>
                        {projeto.entidades.salas.find((s) => s.id === turma.idSalaBase)?.nome ?? (
                          <span className="text-tinta-auxiliar">Sem sala base</span>
                        )}
                      </CelulaTabela>
                      <CelulaTabela>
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
          aoCriar={(novo) => {
            setErro(null);
            useArmazenamentoProjeto.getState().substituirProjeto(novo);
            setMensagem("Turmas criadas em lote.");
          }}
        />
      ) : null}
      {turmaEditando ? (
        <DialogoEditarTurma
          turma={turmaEditando}
          projeto={projeto}
          aoMudarAberto={(aberto) => {
            if (!aberto) setTurmaEditando(null);
          }}
          aoSalvar={(novo) => {
            setErro(null);
            useArmazenamentoProjeto.getState().substituirProjeto(novo);
            setMensagem("Turma atualizada.");
          }}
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
              setErro(null);
              useArmazenamentoProjeto.getState().substituirProjeto(resultado.projeto);
              setMensagem(`${resultado.idsCriados.length} subgrupo(s) criado(s).`);
            } catch (e) {
              setErro(e instanceof Error ? e.message : "Falha ao criar subgrupos.");
            }
          }}
        />
      ) : null}
    </div>
  );
}
