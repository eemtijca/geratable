// Utilitários puros para identificadores, tempo e normalização textual.
/** Texto para comparar e buscar: sem acento, em minúsculas e com “6° ano”, do sinal de grau, igual a “6º ano”. */
export function normalizarTexto(texto: string): string {
  return texto
    .replace(/°/g, "º")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Nome de um cadastro para comparar com outro. Além do que `normalizarTexto` ignora, “6ºA”, “6o A” e “6 A” são a
 * mesma turma. Os outros sinais contam: “C” não é “C++”.
 */
export function chaveDeNome(nome: string): string {
  return normalizarTexto(
    normalizarTexto(nome)
      .replace(/(\d) ?(?:[ºª]|o\b|a(?= serie))/g, "$1 ")
      .replace(/\d(?=[a-z])|[a-z](?=\d)/g, "$& "),
  );
}

/** Começo de um nome de arquivo: minúsculas sem acento, separadas por hífen. */
export function nomeParaArquivo(texto: string): string {
  const nome = normalizarTexto(texto)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return nome.slice(0, 60) || "escola";
}

export function gerarId(preferido: string, existentes: Iterable<string>): string {
  const usados = new Set(existentes);
  const base =
    normalizarTexto(preferido)
      .replace(/[^a-z0-9_.:-]+/g, "_")
      .replace(/^[^a-z0-9]+/, "")
      .replace(/_+/g, "_")
      .slice(0, 80) || "item";
  if (!usados.has(base)) return base;
  let indice = 2;
  while (usados.has(`${base}_${indice}`)) indice++;
  return `${base}_${indice}`;
}

export function indexarPorId<T extends { id: string }>(itens: Iterable<T>): Map<string, T> {
  return new Map(Array.from(itens, (item) => [item.id, item]));
}

/** Os itens separados pela chave, cada grupo na ordem em que eles chegam. */
export function agruparPor<T, K>(itens: Iterable<T>, chaveDe: (item: T) => K): Map<K, T[]> {
  const grupos = new Map<K, T[]>();
  for (const item of itens) {
    const chave = chaveDe(item);
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(item);
    else grupos.set(chave, [item]);
  }
  return grupos;
}

export function somar<T>(itens: Iterable<T>, valorDe: (item: T) => number): number {
  let total = 0;
  for (const item of itens) total += valorDe(item);
  return total;
}

export function formatarMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function converterHoraParaMinutos(hora: string): number | null {
  const partes = hora.split(":");
  if (partes.length < 2) return null;
  const h = Number(partes[0]);
  const m = Number(partes[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function dataHoraIsoLocal(data = new Date()): string {
  const deslocamentoMin = -data.getTimezoneOffset();
  const sinal = deslocamentoMin >= 0 ? "+" : "-";
  const abs = Math.abs(deslocamentoMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  const base = new Date(data.getTime() + deslocamentoMin * 60000).toISOString().slice(0, 19);
  return `${base}${sinal}${hh}:${mm}`;
}

/** Quantidade com o texto já concordando: “1 aula voltou”, “3 aulas voltaram”. */
export function contar(quantidade: number, singular: string, plural: string): string {
  return `${quantidade} ${quantidade === 1 ? singular : plural}`;
}

export function nomeDiaSemana(dia: number): string {
  const nomes: Record<number, string> = {
    1: "Seg",
    2: "Ter",
    3: "Qua",
    4: "Qui",
    5: "Sex",
    6: "Sáb",
    7: "Dom",
  };
  return nomes[dia] ?? `Dia ${dia}`;
}

export function nomeDiaSemanaCompleto(dia: number): string {
  const nomes: Record<number, string> = {
    1: "Segunda-feira",
    2: "Terça-feira",
    3: "Quarta-feira",
    4: "Quinta-feira",
    5: "Sexta-feira",
    6: "Sábado",
    7: "Domingo",
  };
  return nomes[dia] ?? `Dia ${dia}`;
}

/** Horário como a escola o chama ("Terça-feira, 1º tempo"). O turno só entra quando há mais de um. */
export function descreverHorario(
  turnos: readonly { id: string; nome: string; tempos: readonly { indice: number; rotulo: string }[] }[],
  horario: { dia: number; idTurno: string; indiceTempo: number },
): string {
  const turno = turnos.find((item) => item.id === horario.idTurno);
  const tempo = turno?.tempos.find((item) => item.indice === horario.indiceTempo);
  const partes = [
    nomeDiaSemanaCompleto(horario.dia),
    tempo?.rotulo ?? `${horario.indiceTempo + 1}º tempo`,
    turnos.length > 1 && turno?.nome,
  ];
  return partes.filter(Boolean).join(", ");
}

const LISTA = new Intl.ListFormat("pt-BR");

/** “um, dois e três” ou, com mais que `maximo` itens, “um, dois e mais 4”. */
export function enumerar(itens: readonly string[], maximo = Infinity): string {
  if (itens.length <= maximo) return LISTA.format(itens);
  return `${itens.slice(0, maximo).join(", ")} e mais ${itens.length - maximo}`;
}

/** “2 duplas e 1 tripla”, ou nada quando todas as aulas são avulsas. Estas só entram na conta se pedido. */
export function descreverBlocos(blocos: readonly number[], comAvulsas = false): string {
  const quantos = (tamanho: number, singular: string, plural: string) => {
    const quantidade = blocos.filter((bloco) => bloco === tamanho).length;
    return quantidade > 0 ? [contar(quantidade, singular, plural)] : [];
  };
  return enumerar([
    ...quantos(2, "dupla", "duplas"),
    ...quantos(3, "tripla", "triplas"),
    ...(comAvulsas ? quantos(1, "avulsa", "avulsas") : []),
  ]);
}
