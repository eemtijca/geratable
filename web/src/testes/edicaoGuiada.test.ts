import { describe, expect, it } from "vitest";
import { projetoGradeSchema } from "../contratos/projetoGrade";
import {
  aulasParaCopiar,
  linhasDaSemana,
  planejarSemana,
  preencherComCopia,
  previaDaSemana,
} from "../dominio/aulasGuiadas";
import { marcarDisponibilidade } from "../dominio/cadastros";
import { travarAulas } from "../dominio/grade";
import { aulasDe, detalharGrade } from "../dominio/gradeAnalise";
import { bloqueiosInteiros, comBloqueios, gruposDeHorarios } from "../dominio/horariosDocentes";
import { criarModeloFundamental } from "../dominio/modelos";
import { escolherPreferencias, preferenciasDaEscola } from "../dominio/preferencias";
import { preverTrocaSimples } from "../dominio/trocaSimples";
import { projetoComResultado } from "./auxiliaresGrade";

describe("organização semanal no guiado", () => {
  it("permite revisar uma cópia sem gravar ou substituir o que a turma já tinha", () => {
    const projeto = criarModeloFundamental();
    const origem = projeto.entidades.turmas[0]!;
    const destino = projeto.entidades.turmas[1]!;
    const existente = projeto.matrizCurricular.find((a) => a.idTurmas.includes(destino.id))!;
    projeto.matrizCurricular = projeto.matrizCurricular.filter(
      (a) => a.idTurmas.includes(origem.id) || a === existente,
    );
    const anterior = structuredClone(projeto);
    const linhas = linhasDaSemana(projeto, destino);
    const copia = aulasParaCopiar(projeto, origem.id, destino, linhas);
    expect(copia).toHaveLength(linhas.length - 1);
    expect(copia.some((a) => a.idDisciplina === existente.idDisciplina)).toBe(false);
    const revisao = preencherComCopia(linhas, copia);
    const previa = previaDaSemana(projeto, destino, revisao);
    expect(previa).toMatchObject({ planejadas: 16, livres: 9 });
    expect([...previa.cargas.values()].reduce((s, n) => s + n, 0)).toBe(32);
    const plano = planejarSemana(projeto, destino, revisao);
    expect(plano.erros).toEqual({});
    expect(plano.projeto.matrizCurricular).toContainEqual(existente);
    expect(projetoGradeSchema.safeParse(plano.projeto).success).toBe(true);
    expect(projeto).toEqual(anterior);
  });

  it("preserva aulas agrupadas e não as simplifica ao copiar", () => {
    const projeto = criarModeloFundamental();
    const turma = projeto.entidades.turmas[0]!;
    const outra = projeto.entidades.turmas[1]!;
    const evento = projeto.matrizCurricular[0]!;
    evento.idTurmas = [turma.id, outra.id];
    const linhas = linhasDaSemana(projeto, turma);
    expect(linhas[0]?.avancada).toBe(true);
    linhas[0]!.fora = true;
    expect(planejarSemana(projeto, turma, linhas).projeto.matrizCurricular).toContainEqual(evento);
    const terceira = { ...outra, id: "terceira" };
    projeto.entidades.turmas.push(terceira);
    const copia = aulasParaCopiar(projeto, turma.id, terceira, linhasDaSemana(projeto, terceira));
    expect(copia.find((e) => e.idDisciplina === evento.idDisciplina)).toBeUndefined();
  });

  it("separa a retirada intencional de uma quantidade ou atribuição inválida", () => {
    const projeto = criarModeloFundamental();
    const turma = projeto.entidades.turmas[0]!;
    const linhas = linhasDaSemana(projeto, turma);
    const primeira = linhas[0]!;
    primeira.quantidade = "0";
    primeira.idProfessor = "";
    expect(Object.keys(planejarSemana(projeto, turma, linhas).erros)).toHaveLength(2);
    primeira.fora = true;
    const plano = planejarSemana(projeto, turma, linhas);
    expect(plano.erros).toEqual({});
    expect(plano.removidas).toBe(primeira.atuais[0]!.aulasSemanais);
    for (const l of linhas) l.fora = true;
    expect(planejarSemana(projeto, turma, linhas).erros.semana).toContain(turma.nome);
  });
});

describe("disponibilidade e regras compartilhadas", () => {
  it("combina um dia e um turno sem repetir os horários nem perder uma exceção avançada", () => {
    const { entidades, calendario } = criarModeloFundamental();
    const professor = entidades.professores[0]!;
    expect(bloqueiosInteiros(calendario, professor).descricao).toMatch(/todos os horários/);
    const opcoes = gruposDeHorarios(calendario);
    const dia = opcoes[0]!;
    const turno = opcoes.at(-1)!;
    marcarDisponibilidade(professor, [opcoes[1]!.horarios[0]!], "preferencial");
    const atualizado = comBloqueios(professor, professor.disponibilidade, [dia, turno]);
    expect(atualizado.disponibilidade).toHaveLength(31);
    const leitura = bloqueiosInteiros(calendario, atualizado);
    expect(leitura.grupos).toEqual([dia, turno]);
    expect(leitura.individuais).toEqual(professor.disponibilidade);
    expect(comBloqueios(atualizado, leitura.individuais, [])).toEqual(professor);
  });

  it("o perfil não muda regras obrigatórias, pesos ou condições personalizadas", () => {
    const { projeto } = projetoComResultado(1);
    const { globais, regrasPersonalizadas } = projeto.restricoes;
    globais.proibirAulaIsoladaProfessor.ativa = false;
    globais.janelasProfessores.ativa = true;
    globais.janelasProfessores.rigor = "obrigatoria";
    const antes = structuredClone(projeto.restricoes);
    const escolhas = preferenciasDaEscola(projeto);
    expect(escolhas).toHaveLength(4);
    expect(escolhas[0]).toMatchObject({ mista: true, obrigatoria: true });
    escolherPreferencias(
      projeto,
      escolhas.flatMap((e) => e.chaves),
      false,
    );
    expect(globais.janelasProfessores).toEqual(antes.globais.janelasProfessores);
    expect(regrasPersonalizadas).toEqual(antes.regrasPersonalizadas);
    expect(globais.priorizarCargaCognitivaAltaInicio.peso).toBe(
      antes.globais.priorizarCargaCognitivaAltaInicio.peso,
    );
  });
});

it("a troca simples recusa uma aula fixa com explicação e mantém todos os horários", () => {
  const { projeto } = projetoComResultado(1);
  const cenario = projeto.cenarios[0]!;
  const turma = projeto.entidades.turmas[0]!;
  const aulas = aulasDe(detalharGrade(projeto, cenario), "turma", turma.id);
  const primeira = aulas[0]!;
  const outra = aulas.find((a) => a.idEvento !== primeira.idEvento)!;
  const fixa = travarAulas(projeto, cenario.id, [primeira.id], true);
  if (!fixa.ok) throw new Error(fixa.motivo);
  const antes = structuredClone(fixa.projeto);
  const previa = preverTrocaSimples(fixa.projeto, fixa.projeto.cenarios[0]!, turma.id, primeira.id, outra.id);
  expect(previa).toMatchObject({ ok: false, motivo: expect.stringContaining("fixa") });
  expect(fixa.projeto).toEqual(antes);
});
