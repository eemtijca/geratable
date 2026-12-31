"use client";

import { useState } from "react";
import type { Turno } from "../../contratos/calendario";
import { guardarNaLista, novoTurno } from "../../dominio/cadastros";
import { montarTempos, terminaDepoisDaMeiaNoite } from "../../dominio/calendario";
import { impactoAlteracao } from "../../dominio/preparacao";
import {
  contar,
  converterHoraParaMinutos,
  enumerar,
  formatarMinutos,
  nomeDiaSemanaCompleto,
} from "../../dominio/utilidades";
import { gravar } from "../edicao";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import { Lista } from "../ui/lista";
import {
  ACAO,
  AJUDA,
  Alternativa,
  Formulario,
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

export function Escola() {
  const { dados, rascunho, ir, ajuste, irAposSalvar } = useGuia();
  const [nome, setNome] = useState(dados.projeto.nomeEscola);
  const [ano, setAno] = useState(String(dados.projeto.anoLetivo || ""));
  const { erros, resumo, validar } = useErros();

  const salvar = (escola: string, letivo: string) =>
    gravar((p) => {
      p.projeto.nomeEscola = escola;
      p.projeto.anoLetivo = Number(letivo);
      if (rascunho) p.entidades.unidades[0]!.nome = escola.trim().slice(0, 120);
    });
  const seguir = () => {
    if (
      !validar({
        escola: !nome.trim() ? "Informe o nome da escola." : undefined,
        ano: !inteiro(ano, 2000, 2100) ? "Informe um ano entre 2000 e 2100." : undefined,
      })
    )
      return;
    if (salvar(nome.trim(), ano)) irAposSalvar(ajuste ? "revisao" : "calendario");
  };

  return (
    <>
      <Formulario
        pendente={!rascunho && (nome !== dados.projeto.nomeEscola || ano !== String(dados.projeto.anoLetivo))}
        id="identificacao"
        className={PAINEL}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          seguir();
        }}
      >
        {resumo}
        <Campo id="escola" rotulo="Nome da escola" erro={erros.escola}>
          <Entrada
            id="escola"
            autoComplete="organization"
            maxLength={160}
            value={nome}
            onChange={(e) => {
              setNome(e.target.value);
              if (rascunho) salvar(e.target.value, ano);
            }}
          />
        </Campo>
        <Campo id="ano" rotulo="Ano letivo" erro={erros.ano}>
          <Entrada
            id="ano"
            inputMode="numeric"
            maxLength={4}
            value={ano}
            onChange={(e) => {
              const valor = e.target.value.replace(/\D/g, "");
              setAno(valor);
              if (rascunho) salvar(nome, valor);
            }}
          />
        </Campo>
        {rascunho && (
          <p className={AJUDA}>
            Você pode informar esses dados depois. Eles aparecem no cabeçalho dos horários da escola.
          </p>
        )}
        {rascunho && (
          <Botao className={ACAO} onClick={() => ir("calendario")}>
            Informar depois
          </Botao>
        )}
      </Formulario>
      <Prosseguir form="identificacao">
        {ajuste ? "Salvar identificação e revisar" : "Continuar para dias e horários"}
      </Prosseguir>
    </>
  );
}

const DIAS = [1, 2, 3, 4, 5, 6, 7];
const PERIODOS = ["Manhã", "Tarde", "Noite", "Integral"];

export function Calendario() {
  const { dados, confirmar, ir, mapa, rascunho } = useGuia();
  const { diasLetivos, turnos } = dados.calendario;
  const [editor, setEditor] = useState<Turno | null>(null);
  const valido = !mapa.minimos.some((m) => m.passo === "calendario");
  const mudarDia = (dia: number) => {
    const dias = alternar(diasLetivos, dia).sort((a, b) => a - b);
    const realizar = () => {
      gravar((p) => {
        p.calendario.diasLetivos = dias;
      });
    };
    const impacto = impactoAlteracao(dados, "dia", dia);
    if (!dias.includes(dia) && (impacto.turmas || impacto.professores)) {
      confirmar({
        titulo: `Retirar ${nomeDiaSemanaCompleto(dia).toLocaleLowerCase("pt-BR")}?`,
        explicacao: `Isso afeta ${impacto.resumo}. Horários e bloqueios desse dia serão retirados. Revise ${enumerar(impacto.fases)}.`,
        acao: "Retirar dia",
        perigo: true,
        realizar,
      });
    } else realizar();
  };
  const excluir = (turno: Turno) => {
    const impacto = impactoAlteracao(dados, "turno", turno.id);
    if (impacto.turmas) {
      confirmar({
        titulo: `${turno.nome} ainda tem turmas`,
        explicacao: `A remoção afetaria ${impacto.resumo}. Mude as turmas de turno antes de excluir. Revise ${enumerar(impacto.fases)}.`,
        acao: "Rever turmas",
        realizar: () => ir("turmas"),
      });
      return;
    }
    confirmar({
      titulo: `Excluir o turno ${turno.nome}?`,
      explicacao: `Isso afeta ${impacto.resumo}. Os bloqueios deste turno serão retirados de Disciplinas e professores.`,
      acao: "Excluir turno",
      perigo: true,
      realizar: () => {
        gravar((p) => {
          p.calendario.turnos = p.calendario.turnos.filter((t) => t.id !== turno.id);
        });
      },
    });
  };
  const iniciar = (nome: string) => {
    const turno = novoTurno(dados, nome);
    if (nome === "Integral") turno.tempos = montarTempos(420, 9, 50, { 1: 15, 4: 60, 6: 15 });
    setEditor(turno);
  };
  return (
    <>
      <fieldset className={PAINEL}>
        <legend className="sr-only">Dias letivos</legend>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={SUBTITULO}>Dias letivos</h2>
          <Botao
            className={ACAO}
            tamanho="sm"
            onClick={() =>
              gravar((p) => {
                p.calendario.diasLetivos = Array.from(new Set([...diasLetivos, 1, 2, 3, 4, 5])).sort();
              })
            }
          >
            Marcar de segunda a sexta
          </Botao>
        </div>
        <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3">
          {DIAS.map((dia) => (
            <Marcacao
              key={dia}
              checked={diasLetivos.includes(dia)}
              onChange={() => mudarDia(dia)}
              disabled={!rascunho && diasLetivos.length === 1 && diasLetivos.includes(dia)}
            >
              {nomeDiaSemanaCompleto(dia)}
            </Marcacao>
          ))}
        </div>
      </fieldset>
      <h2 className={SUBTITULO}>Turnos</h2>
      {!!turnos.length && (
        <Lista rotulo="Turnos cadastrados">
          {turnos.map((t) => (
            <Item
              key={t.id}
              nome={t.nome}
              editar={() => setEditor(t)}
              excluir={() => excluir(t)}
              detalhe={`${formatarMinutos(t.tempos[0]!.inicioMinutos)} às ${formatarMinutos(t.tempos.at(-1)!.fimMinutos)} · ${contar(t.tempos.length, "aula", "aulas")}`}
            />
          ))}
        </Lista>
      )}
      {editor ? (
        <EditorTurno key={editor.id} turno={editor} fechar={() => setEditor(null)} />
      ) : (
        turnos.length < 6 && (
          <div className={PAINEL}>
            <p className={AJUDA}>
              Escolha um ponto de partida e confira a sequência de aulas antes de adicionar o turno.
            </p>
            <div className="flex flex-wrap gap-2">
              {PERIODOS.map((nome) => (
                <Botao key={nome} className={ACAO} onClick={() => iniciar(nome)}>
                  {nome}
                </Botao>
              ))}
            </div>
          </div>
        )
      )}
      <Alternativa>Precisa de aulas com durações diferentes?</Alternativa>
      {!valido && (
        <p className={AJUDA}>Escolha pelo menos um dia letivo e adicione um turno com horários válidos.</p>
      )}
      {!editor && (
        <Prosseguir destino="turmas" bloqueado={!valido}>
          Continuar para turmas
        </Prosseguir>
      )}
    </>
  );
}

function EditorTurno({ turno, fechar }: { turno: Turno; fechar: () => void }) {
  const { dados, confirmar } = useGuia();
  const { turnos } = dados.calendario;
  const editando = turnos.some((t) => t.id === turno.id);
  const inicio = turno.tempos[0]!;
  const [nome, setNome] = useState(turno.nome);
  const [hora, setHora] = useState(formatarMinutos(inicio.inicioMinutos));
  const [quantidade, setQuantidade] = useState(turno.tempos.length);
  const [duracao, setDuracao] = useState(inicio.fimMinutos - inicio.inicioMinutos);
  const [pausas, setPausas] = useState(() =>
    turno.tempos
      .filter((t) => t.intervaloAposMinutos > 0)
      .map((t) => ({ apos: t.indice, tempo: t.intervaloAposMinutos })),
  );
  const { erros, resumo, validar } = useErros();
  const comeco = converterHoraParaMinutos(hora);
  const tempos = montarTempos(
    comeco ?? 0,
    quantidade,
    duracao,
    Object.fromEntries(pausas.map((p) => [p.apos, p.tempo])),
  );
  const terminaTarde = terminaDepoisDaMeiaNoite(tempos);
  const duracoes = Array.from(new Set([30, 35, 40, 45, 50, 55, 60, 70, 75, 80, 90, 100, 120, duracao])).sort(
    (a, b) => a - b,
  );
  const livre = tempos.slice(0, -1).find((t) => !t.intervaloAposMinutos);
  const salvar = () => {
    if (
      !validar({
        turno: !nome.trim()
          ? "Dê um nome ao turno."
          : turnos.some((t) => t.nome === nome.trim() && t.id !== turno.id)
            ? "Use outro nome para distinguir os turnos."
            : undefined,
        inicio:
          comeco === null
            ? "Informe a hora de início."
            : terminaTarde
              ? "O turno termina depois da meia-noite. Ajuste o início ou a duração."
              : undefined,
      })
    )
      return;
    const realizar = () => {
      if (gravar((p) => guardarNaLista(p.calendario.turnos, { ...turno, nome: nome.trim(), tempos }))) fechar();
    };
    const impacto = impactoAlteracao(dados, "turno", turno.id);
    if (editando && (impacto.turmas || impacto.professores)) {
      confirmar({
        titulo: "Alterar os horários do turno?",
        acao: "Alterar turno",
        realizar,
        explicacao: `Isso afeta ${impacto.resumo}. Todos os tempos terão a duração indicada. Revise ${enumerar(impacto.fases)}. Bloqueios dos horários retirados sairão do cadastro.`,
      });
    } else realizar();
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
      <h3 className={SUBTITULO}>{editando ? "Editar turno" : "Novo turno"}</h3>
      {resumo}
      <Campo id="turno" rotulo="Nome do turno" erro={erros.turno}>
        <Entrada id="turno" maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <Campo id="inicio" rotulo="Início das aulas" erro={erros.inicio}>
        <Entrada id="inicio" type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
      </Campo>
      <Campo id="quantidade" rotulo="Aulas por dia">
        <Opcoes
          id="quantidade"
          value={quantidade}
          onChange={(e) => {
            const n = Number(e.target.value);
            setQuantidade(n);
            setPausas(pausas.filter((p) => p.apos < n - 1));
          }}
        >
          {Array.from({ length: 15 }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </Opcoes>
      </Campo>
      <Campo id="duracao" rotulo="Duração de cada aula">
        <Opcoes id="duracao" value={duracao} onChange={(e) => setDuracao(Number(e.target.value))}>
          {duracoes.map((n) => (
            <option value={n} key={n}>
              {n} min
            </option>
          ))}
        </Opcoes>
      </Campo>
      {pausas.map(({ apos, tempo }, i) => (
        <fieldset className="grid min-w-0 gap-2 rounded-md border border-borda p-3" key={i}>
          <legend className="font-semibold">Intervalo {i + 1}</legend>
          <Campo id={`intervalo${i}`} rotulo="Quando começa?">
            <Opcoes
              id={`intervalo${i}`}
              value={apos}
              onChange={(e) =>
                setPausas(pausas.map((p, j) => (j === i ? { ...p, apos: Number(e.target.value) } : p)))
              }
            >
              {tempos.slice(0, -1).map((t) => (
                <option key={t.indice} value={t.indice} disabled={!!t.intervaloAposMinutos && apos !== t.indice}>
                  Depois da {t.indice + 1}ª aula
                </option>
              ))}
            </Opcoes>
          </Campo>
          <Campo id={`pausa${i}`} rotulo="Duração do intervalo">
            <Opcoes
              id={`pausa${i}`}
              value={tempo}
              onChange={(e) =>
                setPausas(pausas.map((p, j) => (j === i ? { ...p, tempo: Number(e.target.value) } : p)))
              }
            >
              {Array.from(new Set([5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 90, 120, tempo])).map((n) => (
                <option key={n} value={n}>
                  {n} min
                </option>
              ))}
            </Opcoes>
          </Campo>
          <Botao variante="discreto" className={ACAO} onClick={() => setPausas(pausas.filter((_, j) => j !== i))}>
            Remover intervalo
          </Botao>
        </fieldset>
      ))}
      {livre && (
        <Botao className={ACAO} onClick={() => setPausas([...pausas, { apos: livre.indice, tempo: 15 }])}>
          Adicionar intervalo
        </Botao>
      )}
      <section aria-label="Sequência de aulas" className="min-w-0">
        <h3 className="mb-2 font-semibold">Como fica o turno</h3>
        {terminaTarde || comeco === null ? (
          <p className="text-erro-texto">Ajuste os horários para terminar até meia-noite.</p>
        ) : (
          <ol
            className="rolagem-fina flex gap-2 overflow-x-auto pb-2 tabular-nums"
            tabIndex={0}
            aria-label="Linha do tempo do turno"
          >
            {tempos.map((t) => (
              <li key={t.indice} className="shrink-0 rounded-md bg-marca-tinta p-2 text-xs text-marca-texto">
                <p className="font-semibold">{t.indice + 1}ª aula</p>
                {formatarMinutos(t.inicioMinutos)} às {formatarMinutos(t.fimMinutos)}
                {t.intervaloAposMinutos > 0 && <p>+ {t.intervaloAposMinutos} min de intervalo</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
      <div className="flex flex-wrap justify-end gap-2">
        <Botao variante="discreto" className={ACAO} onClick={fechar}>
          Cancelar
        </Botao>
        <Botao variante="primario" className={ACAO} type="submit">
          {editando ? "Salvar turno" : "Adicionar turno"}
        </Botao>
      </div>
    </Formulario>
  );
}
