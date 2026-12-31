"use client";

import { useState } from "react";
import type { Sala, Turma } from "../../contratos/entidades";
import {
  criarSalaBase,
  guardarNaLista,
  novaSala,
  novaTurma,
  novasTurmas,
  ROTULOS_SEGMENTO,
  ROTULOS_TIPO_SALA,
} from "../../dominio/cadastros";
import { impactoAlteracao } from "../../dominio/preparacao";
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

export function Turmas() {
  const { dados, mapa, ir, avancado } = useGuia();
  const { turmas, salas } = dados.entidades;
  const [id, editar] = useState("");
  const [vez, renovar] = useState(0);
  const excluir = useExclusao();
  const editada = turmas.find((t) => t.id === id);
  const fechar = () => {
    editar("");
    renovar(vez + 1);
  };
  return (
    <>
      {!!turmas.length && (
        <Lista rotulo="Turmas cadastradas">
          {turmas.map((t) => (
            <Item
              key={t.id}
              nome={t.nome}
              detalhe={[
                dados.calendario.turnos.find((turno) => turno.id === t.idTurno)?.nome,
                contar(t.quantidadeAlunos, "aluno", "alunos"),
                salas.find((s) => s.id === t.idSalaBase)?.nome ?? "Sem sala própria",
              ].join(" · ")}
              editar={() => (t.idTurmaPai ? avancado() : editar(t.id))}
              excluir={() => excluir("turmas", t)}
            />
          ))}
        </Lista>
      )}
      <EditorTurma key={`${id}-${vez}`} editada={editada} fechar={fechar} />
      <div>
        <Botao className={ACAO} onClick={() => ir("salas")}>
          Rever salas e outros espaços
        </Botao>
        <Alternativa>Precisa separar uma turma em subgrupos?</Alternativa>
      </div>
      {!editada && (
        <Prosseguir bloqueado={!turmas.length} destino={mapa.comSalas ? "salas" : "disciplinas"}>
          {mapa.comSalas ? "Continuar para salas" : "Continuar para disciplinas"}
        </Prosseguir>
      )}
    </>
  );
}

function EditorTurma({ editada, fechar }: { editada?: Turma; fechar: () => void }) {
  const { dados, confirmar, irAposSalvar } = useGuia();
  const { turmas, unidades, salas } = dados.entidades;
  const [nome, setNome] = useState(editada?.nome ?? "");
  const [lote, setLote] = useState(false);
  const [letras, setLetras] = useState("");
  const [turno, setTurno] = useState(editada?.idTurno ?? dados.calendario.turnos[0]!.id);
  const [alunos, setAlunos] = useState(String(editada?.quantidadeAlunos ?? ""));
  const [segmento, setSegmento] = useState(editada?.segmento ?? turmas.at(-1)?.segmento ?? "fundamental_2");
  const [unidade, setUnidade] = useState(editada?.idUnidade ?? unidades[0]!.id);
  const [criar, setCriar] = useState(false);
  const { erros, validar, resumo } = useErros();
  const modelo = {
    ...(editada ?? novaTurma(dados, nome.trim())),
    nome: nome.trim(),
    idTurno: turno,
    quantidadeAlunos: Number(alunos),
    segmento,
    idUnidade: unidade,
  };
  const itens = lote ? novasTurmas(dados, { ...modelo, serie: nome.trim() }, letras) : [modelo];
  const base = salas.find((s) => s.id === editada?.idSalaBase);
  const salvar = () => {
    const repetida =
      !lote && turmas.some((t) => t.id !== editada?.id && normalizarTexto(t.nome) === normalizarTexto(nome));
    if (
      !validar({
        turma: !nome.trim()
          ? "Informe o nome ou a série da turma."
          : repetida
            ? "Já existe uma turma com esse nome."
            : undefined,
        letras: !itens.length
          ? "Informe ao menos uma letra de turma nova."
          : itens.some((t) => t.nome.length > (criar ? 115 : 120))
            ? "Abrevie os nomes das turmas."
            : undefined,
        alunos: !inteiro(alunos, 1, 200)
          ? "Informe de 1 a 200 alunos."
          : base && base.capacidade < Number(alunos)
            ? `${base.nome} comporta só ${base.capacidade} alunos. Ajuste a sala antes.`
            : undefined,
      })
    )
      return;
    const mudou = editada && editada.idTurno !== turno;
    const realizar = () => {
      const gravou = gravar((p) => {
        for (const item of itens) {
          const turma = { ...item };
          if (criar && !turma.idSalaBase) criarSalaBase(p, turma);
          guardarNaLista(p.entidades.turmas, turma);
        }
      });
      if (!gravou) return;
      fechar();
      if (mudou && dados.matrizCurricular.some((a) => a.idTurmas.includes(editada.id)))
        irAposSalvar("aulas", { idTurma: editada.id });
    };
    if (mudou) {
      const impacto = impactoAlteracao(dados, "turma", editada.id);
      confirmar({
        titulo: "Mudar a turma de turno?",
        acao: "Mudar turno",
        realizar,
        explicacao: `Isso afeta ${impacto.resumo}. Confira os horários dos professores e reveja as aulas desta turma antes de gerar outra versão.`,
      });
    } else realizar();
  };
  return (
    <Formulario
      noValidate
      className={PAINEL}
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <h2 className={SUBTITULO}>{editada ? `Editar ${editada.nome}` : "Adicionar turmas"}</h2>
      {resumo}
      {!editada && (
        <Marcacao checked={lote} onChange={() => setLote(!lote)}>
          Adicionar várias turmas da mesma série
        </Marcacao>
      )}
      <Campo
        id="turma"
        rotulo={lote ? "Série" : "Nome da turma"}
        erro={erros.turma}
        dica={lote ? "Por exemplo, 6º ano." : "Por exemplo, 6º ano A."}
      >
        <Entrada id="turma" maxLength={lote ? 80 : 115} value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      {lote && (
        <Campo
          id="letras"
          rotulo="Letras das turmas"
          dica="Separe por vírgulas, como A, B, C."
          erro={erros.letras}
        >
          <Entrada id="letras" value={letras} onChange={(e) => setLetras(e.target.value)} />
        </Campo>
      )}
      <Campo id="segmento" rotulo="Etapa de ensino">
        <Opcoes id="segmento" value={segmento} onChange={(e) => setSegmento(e.target.value as Turma["segmento"])}>
          {Object.entries(ROTULOS_SEGMENTO).map(([valor, titulo]) => (
            <option key={valor} value={valor}>
              {titulo}
            </option>
          ))}
        </Opcoes>
      </Campo>
      <Campo id="turno-turma" rotulo="Turno">
        <Opcoes id="turno-turma" value={turno} onChange={(e) => setTurno(e.target.value)}>
          {dados.calendario.turnos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </Opcoes>
      </Campo>
      {unidades.length > 1 && (
        <Campo id="unidade" rotulo="Unidade">
          <Opcoes id="unidade" value={unidade} onChange={(e) => setUnidade(e.target.value)}>
            {unidades.map((u) => (
              <option value={u.id} key={u.id}>
                {u.nome}
              </option>
            ))}
          </Opcoes>
        </Campo>
      )}
      <Campo id="alunos" rotulo="Quantidade de alunos por turma" erro={erros.alunos}>
        <Entrada id="alunos" inputMode="numeric" value={alunos} onChange={(e) => setAlunos(e.target.value)} />
      </Campo>
      {!editada?.idSalaBase && (
        <Marcacao checked={criar} onChange={() => setCriar(!criar)}>
          Criar uma sala própria para cada turma
        </Marcacao>
      )}
      {(lote || criar) && nome.trim() && itens.length > 0 && (
        <p className={AJUDA}>
          {criar ? "Salas que serão criadas" : "Novas turmas"} ·{" "}
          {enumerar(itens.map((t) => (criar ? `Sala ${t.nome}` : t.nome)))}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {editada && (
          <Botao variante="discreto" className={ACAO} onClick={fechar}>
            Cancelar
          </Botao>
        )}
        <Botao className={ACAO} type="submit" variante={editada || !turmas.length ? "primario" : "secundario"}>
          {editada ? "Salvar turma" : lote ? "Adicionar turmas" : "Adicionar turma"}
        </Botao>
      </div>
    </Formulario>
  );
}

export function Salas() {
  const { dados, ir, ajuste } = useGuia();
  const { turmas, salas } = dados.entidades;
  const [id, editar] = useState("");
  const [vez, renovar] = useState(0);
  const excluir = useExclusao();
  const editada = salas.find((s) => s.id === id);
  const vincular = (turma: Turma, idSala: string) =>
    gravar((p) => {
      const alterar = p.entidades.turmas.find((t) => t.id === turma.id)!;
      if (idSala) alterar.idSalaBase = idSala;
      else delete alterar.idSalaBase;
    });
  return (
    <>
      <p className={AJUDA}>
        Cadastre os espaços e indique onde cada turma costuma estudar. Aulas em salas específicas podem ser
        definidas ao organizar a semana.
      </p>
      {!!salas.length && (
        <Lista rotulo="Espaços">
          {salas.map((s) => (
            <Item
              key={s.id}
              nome={s.nome}
              detalhe={`${ROTULOS_TIPO_SALA[s.tipo]} · ${contar(s.capacidade, "lugar", "lugares")}`}
              editar={() => editar(s.id)}
              excluir={() => excluir("salas", s)}
            />
          ))}
        </Lista>
      )}
      <EditorSala
        key={`${id}-${vez}`}
        editada={editada}
        fechar={() => {
          editar("");
          renovar(vez + 1);
        }}
      />
      {salas.length > 0 && turmas.length > 0 && (
        <section className={PAINEL}>
          <h2 className={SUBTITULO}>Sala de cada turma</h2>
          {turmas.map((t) => (
            <Campo key={t.id} id={`sala-${t.id}`} rotulo={t.nome}>
              <Opcoes id={`sala-${t.id}`} value={t.idSalaBase ?? ""} onChange={(e) => vincular(t, e.target.value)}>
                <option value="">Sem sala própria</option>
                {salas
                  .filter((s) => s.idUnidade === t.idUnidade)
                  .map((s) => (
                    <option key={s.id} value={s.id} disabled={s.capacidade < t.quantidadeAlunos}>
                      {s.nome} · {s.capacidade} lugares
                    </option>
                  ))}
              </Opcoes>
            </Campo>
          ))}
        </section>
      )}
      <Alternativa>Precisa de grupos de salas ou de outras unidades?</Alternativa>
      {!editada && (
        <Prosseguir bloqueado={!salas.length} aoTocar={() => ir(ajuste ? "revisao" : "preparacao")}>
          {ajuste ? "Voltar à revisão" : "Voltar à preparação"}
        </Prosseguir>
      )}
    </>
  );
}

function EditorSala({ editada, fechar }: { editada?: Sala; fechar: () => void }) {
  const { dados } = useGuia();
  const { unidades, disciplinas, salas } = dados.entidades;
  const [nome, setNome] = useState(editada?.nome ?? "");
  const [capacidade, setCapacidade] = useState(String(editada?.capacidade ?? ""));
  const [unidade, setUnidade] = useState(editada?.idUnidade ?? unidades[0]!.id);
  const [tipo, setTipo] = useState<Sala["tipo"]>(editada?.tipo ?? "regular");
  const [exclusivas, setExclusivas] = useState(editada?.disciplinasExclusivas ?? []);
  const { resumo, validar, erros } = useErros();
  const salvar = () => {
    const repetida = salas.some(
      (s) => s.id !== editada?.id && s.idUnidade === unidade && normalizarTexto(s.nome) === normalizarTexto(nome),
    );
    if (
      !validar({
        sala: !nome.trim() ? "Dê um nome ao espaço." : repetida ? "Já existe uma sala com esse nome." : undefined,
        capacidade: !inteiro(capacidade, 1, 1000) ? "Informe de 1 a 1.000 lugares." : undefined,
      })
    )
      return;
    const sala = {
      ...(editada ?? novaSala(dados, nome.trim())),
      nome: nome.trim(),
      idUnidade: unidade,
      tipo,
      capacidade: Number(capacidade),
      disciplinasExclusivas: exclusivas,
    };
    if (gravar((p) => guardarNaLista(p.entidades.salas, sala))) fechar();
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
      <h2 className={SUBTITULO}>{editada ? "Editar espaço" : "Novo espaço"}</h2>
      {resumo}
      <Campo id="sala" rotulo="Nome do espaço" erro={erros.sala}>
        <Entrada id="sala" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <Campo id="capacidade" rotulo="Quantidade de lugares" erro={erros.capacidade}>
        <Entrada
          id="capacidade"
          inputMode="numeric"
          value={capacidade}
          onChange={(e) => setCapacidade(e.target.value)}
        />
      </Campo>
      <Campo id="tipo-sala" rotulo="Tipo de espaço">
        <Opcoes id="tipo-sala" value={tipo} onChange={(e) => setTipo(e.target.value as Sala["tipo"])}>
          {Object.entries(ROTULOS_TIPO_SALA).map(([valor, texto]) => (
            <option key={valor} value={valor}>
              {texto}
            </option>
          ))}
        </Opcoes>
      </Campo>
      {unidades.length > 1 && (
        <Campo id="unidade-sala" rotulo="Unidade">
          <Opcoes id="unidade-sala" value={unidade} onChange={(e) => setUnidade(e.target.value)}>
            {unidades.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </Opcoes>
        </Campo>
      )}
      {!!disciplinas.length && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3">
            Reservar para disciplinas específicas (opcional)
          </summary>
          {disciplinas.map((d) => (
            <Marcacao
              key={d.id}
              checked={exclusivas.includes(d.id)}
              onChange={() => setExclusivas(alternar(exclusivas, d.id))}
            >
              {d.nome}
            </Marcacao>
          ))}
        </details>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {editada && (
          <Botao variante="discreto" onClick={fechar}>
            Cancelar
          </Botao>
        )}
        <Botao type="submit" className={ACAO} variante={salas.length && !editada ? "secundario" : "primario"}>
          {editada ? "Salvar espaço" : "Adicionar espaço"}
        </Botao>
      </div>
    </Formulario>
  );
}
