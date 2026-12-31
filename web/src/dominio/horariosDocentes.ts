import type { Calendario } from "../contratos/calendario";
import type { Professor } from "../contratos/entidades";
import { marcarDisponibilidade } from "./cadastros";
import { chaveSlot } from "./gradeBlocos";
import { contar, enumerar, nomeDiaSemanaCompleto } from "./utilidades";

/** Um bloqueio cobre um dia em todos os turnos ou um turno em todos os dias. */
export function gruposDeHorarios({ diasLetivos, turnos }: Calendario) {
  const todos = diasLetivos.flatMap((dia) =>
    turnos.flatMap((t) => t.tempos.map((tempo) => ({ dia, idTurno: t.id, indiceTempo: tempo.indice }))),
  );
  return [
    ...diasLetivos.map((dia) => ({
      id: `dia-${dia}`,
      nome: nomeDiaSemanaCompleto(dia),
      horarios: todos.filter((h) => h.dia === dia),
    })),
    ...turnos.map((t) => ({
      id: `turno-${t.id}`,
      nome: t.nome,
      horarios: todos.filter((h) => h.idTurno === t.id),
    })),
  ].filter((g) => g.horarios.length);
}

type Grupo = ReturnType<typeof gruposDeHorarios>[number];

export function bloqueiosInteiros(calendario: Calendario, professor: Professor) {
  const bloqueados = new Set(professor.disponibilidade.filter((d) => d.status === "indisponivel").map(chaveSlot));
  const usados = new Set<string>();
  const grupos = gruposDeHorarios(calendario).filter((g) => {
    const chaves = g.horarios.map(chaveSlot);
    if (!chaves.every((chave) => bloqueados.has(chave)) || chaves.every((chave) => usados.has(chave)))
      return false;
    chaves.forEach((chave) => usados.add(chave));
    return true;
  });
  const individuais = professor.disponibilidade.filter((d) => !usados.has(chaveSlot(d)));
  const descricao =
    [
      grupos.length ? `Não pode dar aula em ${enumerar(grupos.map((g) => g.nome))}.` : "",
      individuais.length
        ? `${contar(individuais.length, "horário individual definido", "horários individuais definidos")} no Modo avançado.`
        : "",
    ]
      .filter(Boolean)
      .join(" ") || "Pode dar aula em todos os horários.";
  return { grupos, individuais, descricao };
}

/** Reaplica só os grupos selecionados. As exceções individuais continuam valendo fora dos horários alterados. */
export function comBloqueios(professor: Professor, individuais: Professor["disponibilidade"], grupos: Grupo[]) {
  const marcados = new Map(grupos.flatMap((g) => g.horarios).map((h) => [chaveSlot(h), h]));
  const novo = { ...professor, disponibilidade: individuais };
  marcarDisponibilidade(novo, [...marcados.values()], "indisponivel");
  return novo;
}
