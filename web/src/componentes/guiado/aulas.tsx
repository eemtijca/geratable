"use client";

import { useState } from "react";
import type { Turma } from "../../contratos/entidades";
import {
  aulasParaCopiar,
  linhasDaSemana,
  planejarSemana,
  preencherComCopia,
  previaDaSemana,
  type LinhaSemana,
} from "../../dominio/aulasGuiadas";
import { A_DEFINIR } from "../../dominio/matriz";
import { contar, enumerar } from "../../dominio/utilidades";
import { gravar } from "../edicao";
import { Botao } from "../ui/botao";
import { Campo, Entrada } from "../ui/entrada";
import {
  ACAO,
  AJUDA,
  Alternativa,
  Formulario,
  Erro,
  Marcacao,
  Opcoes,
  PAINEL,
  Prosseguir,
  SUBTITULO,
  useErros,
  useGuia,
} from "./base";

export function Aulas() {
  const { dados, idTurma } = useGuia();
  const { turmas } = dados.entidades;
  const turma = turmas.find((t) => t.id === idTurma) ?? turmas[0];
  if (!turma) return null;
  // Ao desfazer ou refazer, a planilha desta turma volta a refletir os cadastros reais.
  const chave = JSON.stringify([turma, dados.matrizCurricular.filter((a) => a.idTurmas.includes(turma.id))]);
  return <Semana key={chave} turma={turma} />;
}

function Semana({ turma }: { turma: Turma }) {
  const { dados, ir, irAposSalvar, avancado, confirmar, mapa, ajuste } = useGuia();
  const { professores, turmas, disciplinas, salas } = dados.entidades;
  const [linhas, atualizar] = useState(() => linhasDaSemana(dados, turma));
  const [origem, escolher] = useState("");
  const { validar, erros, resumo } = useErros();
  const previa = previaDaSemana(dados, turma, linhas);
  const outras = turmas.filter(
    (t) => t.id !== turma.id && dados.matrizCurricular.some((a) => a.idTurmas.includes(t.id)),
  );
  const copia = origem ? aulasParaCopiar(dados, origem, turma, linhas) : [];
  const indice = turmas.indexOf(turma);
  const proxima = ajuste ? undefined : turmas[indice + 1];
  const mudar = (id: string, campos: Partial<LinhaSemana>) =>
    atualizar(linhas.map((l) => (l.idDisciplina === id ? { ...l, ...campos } : l)));

  const salvar = (destino?: Turma) => {
    const plano = planejarSemana(dados, turma, linhas);
    if (!validar(plano.erros)) return;
    const realizar = () => {
      if (!gravar(plano.projeto)) return;
      if (destino) irAposSalvar("aulas", { idTurma: destino.id });
      else irAposSalvar(ajuste ? "revisao" : "preferencias");
    };
    if (plano.removidas) {
      confirmar({
        titulo: `Retirar aulas de ${turma.nome}?`,
        acao: "Retirar e salvar",
        perigo: true,
        realizar,
        explicacao: `Serão retiradas ${contar(plano.removidas, "aula", "aulas")} da semana. Reveja a carga dos professores e os horários desta turma.`,
      });
    } else realizar();
  };
  return (
    <>
      <p className={AJUDA}>
        Turma {indice + 1} de {turmas.length} · {dados.calendario.turnos.find((t) => t.id === turma.idTurno)?.nome}
        . Informe as aulas por semana ou marque as disciplinas que não fazem parte da turma.
      </p>
      {turmas.length > 1 && (
        <Campo id="outra-turma" rotulo="Turma em edição">
          <Opcoes
            id="outra-turma"
            value={turma.id}
            onChange={(e) => {
              const id = e.target.value;
              if (JSON.stringify(linhas) === JSON.stringify(linhasDaSemana(dados, turma)))
                ir("aulas", { idTurma: id });
              else salvar(turmas.find((t) => t.id === id));
            }}
          >
            {turmas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </Opcoes>
        </Campo>
      )}
      {outras.length > 0 && (
        <details className="rounded-lg border border-borda bg-painel p-4">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">Copiar de outra turma</summary>
          <div className="mt-3 grid gap-3">
            <Campo id="copiar" rotulo="Copiar a organização de">
              <Opcoes id="copiar" value={origem} onChange={(e) => escolher(e.target.value)}>
                <option value="">Escolha a turma</option>
                {outras.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </Opcoes>
            </Campo>
            {origem && (
              <>
                <p className={AJUDA}>
                  Só entram as disciplinas simples que faltam. As aulas já preenchidas ficam como estão.
                </p>
                <ul className="grid gap-2">
                  {copia.map((a) => (
                    <li key={a.id}>
                      <strong>{disciplinas.find((d) => d.id === a.idDisciplina)?.nome}</strong> ·{" "}
                      {contar(a.aulasSemanais, "aula", "aulas")} ·{" "}
                      {professores.find((p) => p.id === a.idProfessores[0])?.nome} ·{" "}
                      {salas.find((s) => s.id === a.requisitoSala.idSala)?.nome ??
                        (a.requisitoSala.modo === "qualquer" ? "Qualquer sala" : "Sala da turma")}
                    </li>
                  ))}
                </ul>
                {copia.length ? (
                  <Botao
                    className={ACAO}
                    onClick={() => {
                      atualizar(preencherComCopia(linhas, copia));
                      escolher("");
                    }}
                  >
                    Aplicar cópia para revisão
                  </Botao>
                ) : (
                  <p>Não há aulas novas para copiar.</p>
                )}
              </>
            )}
          </div>
        </details>
      )}
      <Formulario
        pendente={JSON.stringify(linhas) !== JSON.stringify(linhasDaSemana(dados, turma))}
        className="grid min-w-0 gap-4"
        id="semana"
        tabIndex={-1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          salvar(proxima);
        }}
      >
        {resumo}
        <Erro id="semana" texto={erros.semana} />
        {linhas.map((l) => {
          const id = l.idDisciplina;
          const disciplina = disciplinas.find((d) => d.id === id)!;
          const habilitados = professores.filter(
            (p) => p.nome !== A_DEFINIR && p.disciplinasHabilitadas.includes(id),
          );
          if (l.avancada)
            return (
              <section key={id} className={PAINEL}>
                <h2 className={SUBTITULO}>{disciplina.nome}</h2>
                {l.atuais.map((a) => (
                  <p key={a.id}>
                    {contar(a.aulasSemanais, "aula", "aulas")} ·{" "}
                    {enumerar(professores.filter((p) => a.idProfessores.includes(p.id)).map((p) => p.nome))}
                  </p>
                ))}
                <p className={AJUDA}>Esta organização tem condições específicas. As aulas serão mantidas.</p>
                <Botao className={ACAO} onClick={() => avancado()}>
                  Editar no Modo avançado
                </Botao>
              </section>
            );
          return (
            <section className={PAINEL} key={id} aria-labelledby={`nome-${id}`}>
              <h2 className={SUBTITULO} id={`nome-${id}`}>
                {disciplina.nome}
              </h2>
              <Marcacao checked={l.fora} onChange={() => mudar(id, { fora: !l.fora })}>
                Não é desta turma
              </Marcacao>
              {!l.fora && (
                <>
                  <Campo id={`aulas-${id}`} rotulo="Aulas por semana" erro={erros[`aulas-${id}`]}>
                    <Entrada
                      id={`aulas-${id}`}
                      inputMode="numeric"
                      maxLength={2}
                      value={l.quantidade}
                      onChange={(e) => mudar(id, { quantidade: e.target.value })}
                    />
                  </Campo>
                  <Campo id={`prof-${id}`} rotulo="Professor" erro={erros[`prof-${id}`]}>
                    <Opcoes
                      id={`prof-${id}`}
                      value={l.idProfessor}
                      onChange={(e) => mudar(id, { idProfessor: e.target.value })}
                    >
                      <option value="">Escolha o professor</option>
                      {habilitados.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                    </Opcoes>
                  </Campo>
                  {!habilitados.length && (
                    <Botao className={ACAO} onClick={() => ir("professores")}>
                      Cadastrar quem ensina {disciplina.nome}
                    </Botao>
                  )}
                  <Campo id={`espaco-${id}`} rotulo="Onde acontece?">
                    <Opcoes
                      id={`espaco-${id}`}
                      value={l.sala}
                      onChange={(e) => mudar(id, { sala: e.target.value })}
                    >
                      {turma.idSalaBase && <option value="sala_base">Na sala da turma</option>}
                      <option value="qualquer">Em qualquer sala adequada</option>
                      {salas.map((s) => (
                        <option key={s.id} value={`sala:${s.id}`} disabled={s.capacidade < turma.quantidadeAlunos}>
                          {s.nome}
                        </option>
                      ))}
                    </Opcoes>
                  </Campo>
                </>
              )}
            </section>
          );
        })}
      </Formulario>
      <section className={PAINEL}>
        <h2 className={SUBTITULO}>Semana de {turma.nome}</h2>
        <p role="status">
          {contar(previa.planejadas, "aula planejada", "aulas planejadas")} ·{" "}
          {previa.livres < 0
            ? contar(-previa.livres, "aula acima da capacidade", "aulas acima da capacidade")
            : contar(previa.livres, "horário livre", "horários livres")}
        </p>
        <h3 className="font-semibold">Carga semanal dos professores em todas as turmas</h3>
        <ul className="grid gap-1">
          {mapa.relatorio.professores.map((p) => {
            const n = previa.cargas.get(p.idProfessor) ?? 0;
            return (
              <li key={p.idProfessor}>
                {p.nome} · {n} de {p.cargaSemanalMaxima} aulas
                {n > p.cargaSemanalMaxima && " · Acima do máximo"}
                {n > p.horariosDisponiveis && " · Faltam horários disponíveis"}
              </li>
            );
          })}
        </ul>
      </section>
      <Alternativa>Há aulas com mais de uma turma ou mais de um professor?</Alternativa>
      <Prosseguir form="semana">
        {proxima
          ? "Salvar e ir para a próxima turma"
          : ajuste
            ? "Salvar e revisar preparação"
            : "Revisar preferências"}
      </Prosseguir>
    </>
  );
}
