import type { Turma } from "../contratos/entidades";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { A_DEFINIR, eventosCopiados, guardarEvento, proporEvento } from "./matriz";

export interface LinhaSemana {
  idDisciplina: string;
  atuais: EventoMatriz[];
  avancada: boolean;
  fora: boolean;
  quantidade: string;
  idProfessor: string;
  sala: string;
}

function simples(aula: EventoMatriz) {
  return (
    aula.idTurmas.length === 1 &&
    aula.idProfessores.length === 1 &&
    aula.requisitoSala.modo !== "grupo_recursos" &&
    aula.modoGeminacao === "livre" &&
    aula.aulasSemanais <= 50
  );
}

export function linhasDaSemana(projeto: ProjetoGrade, turma: Turma): LinhaSemana[] {
  const aulas = projeto.matrizCurricular.filter((a) => a.idTurmas.includes(turma.id));
  return projeto.entidades.disciplinas.map(({ id }) => {
    const atuais = aulas.filter((a) => a.idDisciplina === id);
    const original = atuais[0];
    const habilitados = projeto.entidades.professores.filter(
      (p) => p.nome !== A_DEFINIR && p.disciplinasHabilitadas.includes(id),
    );
    const escolhido = habilitados.find((p) => p.id === original?.idProfessores[0]);
    return {
      idDisciplina: id,
      atuais,
      avancada: atuais.length > 1 || atuais.some((a) => !simples(a)),
      fora: !original && !!aulas.length,
      quantidade: original ? String(original.aulasSemanais) : "",
      idProfessor: escolhido?.id ?? (habilitados.length === 1 ? habilitados[0]!.id : ""),
      sala: original?.requisitoSala.idSala
        ? `sala:${original.requisitoSala.idSala}`
        : (original?.requisitoSala.modo ?? (turma.idSalaBase ? "sala_base" : "qualquer")),
    };
  });
}

export function aulasParaCopiar(dados: ProjetoGrade, origem: string, turma: Turma, linhas: LinhaSemana[]) {
  // A cópia da matriz comum muda a lista de turmas. Confira agrupamentos antes de projetá-la.
  const fonte = dados.entidades.turmas.find((t) => t.id === origem);
  if (!fonte) return [];
  const permitidas = new Set(
    linhasDaSemana(dados, fonte)
      .filter((l) => !l.avancada)
      .map((l) => l.idDisciplina),
  );
  const livres = linhas.filter(
    (l) => permitidas.has(l.idDisciplina) && !l.avancada && !l.atuais.length && (!l.quantidade || l.fora),
  );
  const { eventos } = eventosCopiados(dados, origem, [turma.id], true);
  return eventos.filter(
    (a) =>
      simples(a) &&
      livres.some((l) => l.idDisciplina === a.idDisciplina) &&
      eventos.filter((b) => b.idDisciplina === a.idDisciplina).length === 1 &&
      dados.entidades.professores.some((p) => p.id === a.idProfessores[0] && p.nome !== A_DEFINIR),
  );
}

export function preencherComCopia(linhas: LinhaSemana[], copia: EventoMatriz[]) {
  return linhas.map((l) => {
    const aula = copia.find((a) => a.idDisciplina === l.idDisciplina);
    if (!aula) return l;
    return {
      ...l,
      fora: false,
      quantidade: String(aula.aulasSemanais),
      idProfessor: aula.idProfessores[0]!,
      sala: aula.requisitoSala.idSala ? `sala:${aula.requisitoSala.idSala}` : aula.requisitoSala.modo,
    };
  });
}

/** As aulas complexas ficam intocadas. As demais passam pela mesma operação da matriz avançada. */
export function planejarSemana(projeto: ProjetoGrade, turma: Turma, linhas: LinhaSemana[]) {
  const novo = structuredClone(projeto);
  const retiradas = new Set<string>();
  const erros: Record<string, string> = {};
  for (const linha of linhas) {
    const { idDisciplina, avancada, fora, atuais, quantidade, idProfessor, sala } = linha;
    if (avancada) continue;
    const original = atuais[0];
    if (fora) {
      if (original) retiradas.add(original.id);
      continue;
    }
    const disciplina = projeto.entidades.disciplinas.find((d) => d.id === idDisciplina)!;
    const aulasSemanais = Number(quantidade);
    if (!/^\d+$/.test(quantidade) || aulasSemanais < 1 || aulasSemanais > 50) {
      erros[`aulas-${idDisciplina}`] =
        `Informe de 1 a 50 aulas de ${disciplina.nome} ou marque que não é desta turma.`;
    }
    const professor = projeto.entidades.professores.find((p) => p.id === idProfessor && p.nome !== A_DEFINIR);
    if (!professor?.disciplinasHabilitadas.includes(idDisciplina)) {
      erros[`prof-${idDisciplina}`] = `Escolha quem ensina ${disciplina.nome}.`;
    }
    if (Object.keys(erros).length) continue;
    const requisitoSala: EventoMatriz["requisitoSala"] = sala.startsWith("sala:")
      ? { modo: "sala_especifica", idSala: sala.slice(5) }
      : { modo: sala === "sala_base" ? "sala_base" : "qualquer" };
    if (
      original &&
      original.aulasSemanais === aulasSemanais &&
      original.idProfessores[0] === idProfessor &&
      original.requisitoSala.modo === requisitoSala.modo &&
      original.requisitoSala.idSala === requisitoSala.idSala
    )
      continue;
    const base = original ?? {
      ...proporEvento(projeto, idDisciplina, turma),
      modoGeminacao: "livre" as const,
      permiteDividirNoIntervalo: false,
      maximoAulasPorDia: 2,
      padraoBlocos: [],
    };
    guardarEvento(novo, { ...base, aulasSemanais, idProfessores: [idProfessor], requisitoSala });
  }
  novo.matrizCurricular = novo.matrizCurricular.filter((a) => !retiradas.has(a.id));
  if (!novo.matrizCurricular.some((a) => a.idTurmas.includes(turma.id)) && !Object.keys(erros).length) {
    erros.semana = `Defina ao menos uma aula para ${turma.nome}.`;
  }
  const removidas = projeto.matrizCurricular.reduce((s, a) => (retiradas.has(a.id) ? s + a.aulasSemanais : s), 0);
  return { projeto: novo, erros, removidas };
}

export function previaDaSemana(projeto: ProjetoGrade, turma: Turma, linhas: LinhaSemana[]) {
  const turno = projeto.calendario.turnos.find((t) => t.id === turma.idTurno)!;
  const cargas = new Map(projeto.entidades.professores.map((p) => [p.id, 0]));
  let planejadas = 0;
  const somar = (id: string, quantidade: number) => cargas.set(id, (cargas.get(id) ?? 0) + quantidade);
  for (const a of projeto.matrizCurricular) {
    if (!a.idTurmas.includes(turma.id)) a.idProfessores.forEach((id) => somar(id, a.aulasSemanais));
  }
  for (const l of linhas) {
    if (l.avancada) {
      for (const a of l.atuais) {
        planejadas += a.aulasSemanais;
        a.idProfessores.forEach((id) => somar(id, a.aulasSemanais));
      }
    } else if (!l.fora && /^\d+$/.test(l.quantidade)) {
      planejadas += Number(l.quantidade);
      if (l.idProfessor) somar(l.idProfessor, Number(l.quantidade));
    }
  }
  const livres = turno.tempos.length * projeto.calendario.diasLetivos.length - planejadas;
  return { planejadas, livres, cargas };
}
