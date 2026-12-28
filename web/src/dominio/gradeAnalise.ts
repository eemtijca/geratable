// Consultas puras para as quatro visões da grade, resumos e conflitos locais.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { Alocacao, ItemAuditoria } from "../contratos/resultado";
import type { EventoMatriz } from "../contratos/matrizCurricular";
import type { SlotGrade } from "./tipos";
import { auditGradeSeguro } from "./gradeAuditoria";
import { coresDisciplinaParaFundo } from "./identidade";

export interface DetalheAlocacao {
  id: string;
  idEvento: string;
  idDisciplina: string;
  nomeDisciplina: string;
  siglaDisciplina: string;
  corDisciplina: string;
  corTextoDisciplina: string;
  cargaCognitiva: "alta" | "media" | "baixa";
  nomesTurmas: string[];
  idTurmas: string[];
  nomesProfessores: string[];
  idProfessores: string[];
  nomeSala: string;
  idSala?: string;
  quantidadeAlunos: number;
  capacidadeSala?: number;
  taxaOcupacaoSala?: number;
  excessoLotacao: boolean;
  dia: number;
  idTurno: string;
  indiceTempo: number;
}

export interface ResumoDocente {
  idProfessor: string;
  nome: string;
  aulas: number;
  diasTrabalhados: number;
  janelas: { dia: number; idTurno: string; quantidade: number }[];
  totalJanelas: number;
  cargaMaxima: number;
}

export interface ConflitoLocal {
  tipo: "estrutural" | "disponibilidade" | "preferencia" | "lotacao" | "regra";
  descricao: string;
}

export interface InspecaoAlocacao {
  detalhe: DetalheAlocacao;
  conflitos: ConflitoLocal[];
  itensViolados: ItemAuditoria[];
  travada: boolean;
}

function eventoDaAlocacao(projeto: ProjetoGrade, aloc: Alocacao): EventoMatriz | undefined {
  return projeto.matrizCurricular.find((e) => e.id === aloc.idEvento);
}

export function detalharAlocacao(projeto: ProjetoGrade, aloc: Alocacao): DetalheAlocacao {
  const evento = eventoDaAlocacao(projeto, aloc);
  const disciplina = projeto.entidades.disciplinas.find((d) => d.id === evento?.idDisciplina);
  const turmas = (evento?.idTurmas ?? []).map((id) => projeto.entidades.turmas.find((t) => t.id === id));
  const professores = (evento?.idProfessores ?? []).map((id) =>
    projeto.entidades.professores.find((p) => p.id === id),
  );
  const sala = aloc.idSala ? projeto.entidades.salas.find((s) => s.id === aloc.idSala) : undefined;
  const quantidadeAlunos = turmas.reduce((soma, t) => soma + (t?.quantidadeAlunos ?? 0), 0);
  const capacidade = sala?.capacidade;
  const cores = coresDisciplinaParaFundo(disciplina?.corHex ?? "#EEF0ED");
  return {
    id: aloc.id,
    idEvento: aloc.idEvento,
    idDisciplina: evento?.idDisciplina ?? "",
    nomeDisciplina: disciplina?.nome ?? evento?.idDisciplina ?? "Disciplina",
    siglaDisciplina: disciplina?.sigla ?? "?",
    corDisciplina: cores.fundo,
    corTextoDisciplina: cores.texto,
    cargaCognitiva: disciplina?.cargaCognitiva ?? "media",
    nomesTurmas: turmas.map((t) => t?.nome ?? ""),
    idTurmas: evento?.idTurmas ?? [],
    nomesProfessores: professores.map((p) => p?.nome ?? ""),
    idProfessores: evento?.idProfessores ?? [],
    nomeSala: sala?.nome ?? "Sem sala",
    idSala: aloc.idSala,
    quantidadeAlunos,
    capacidadeSala: capacidade,
    taxaOcupacaoSala: capacidade ? quantidadeAlunos / capacidade : undefined,
    excessoLotacao: capacidade !== undefined && quantidadeAlunos > capacidade,
    dia: aloc.dia,
    idTurno: aloc.idTurno,
    indiceTempo: aloc.indiceTempo,
  };
}

function mesmoSlot(a: SlotGrade, b: SlotGrade): boolean {
  return a.dia === b.dia && a.idTurno === b.idTurno && a.indiceTempo === b.indiceTempo;
}

export function statusDisponibilidadeProfessor(
  projeto: ProjetoGrade,
  idProfessor: string,
  dia: number,
  idTurno: string,
  indiceTempo: number,
): "disponivel" | "indisponivel" | "preferencial" {
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor);
  const item = professor?.disponibilidade.find(
    (d) => d.dia === dia && d.idTurno === idTurno && d.indiceTempo === indiceTempo,
  );
  return item?.status ?? "disponivel";
}

export function inspecionarAlocacao(
  projeto: ProjetoGrade,
  idCenario: string,
  idAlocacao: string,
): InspecaoAlocacao | null {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  if (!cenario?.resultado) return null;
  const aloc = cenario.resultado.alocacoes.find((a) => a.id === idAlocacao);
  if (!aloc) return null;
  const detalhe = detalharAlocacao(projeto, aloc);
  const evento = eventoDaAlocacao(projeto, aloc);
  const conflitos: ConflitoLocal[] = [];
  if (evento) {
    for (const idProfessor of evento.idProfessores) {
      const status = statusDisponibilidadeProfessor(projeto, idProfessor, aloc.dia, aloc.idTurno, aloc.indiceTempo);
      if (status === "indisponivel") {
        conflitos.push({
          tipo: "disponibilidade",
          descricao: `Professor em horário marcado como indisponível (${projeto.entidades.professores.find((p) => p.id === idProfessor)?.nome ?? idProfessor}).`,
        });
      } else if (status === "preferencial") {
        conflitos.push({
          tipo: "preferencia",
          descricao: `Horário preferencial de ${projeto.entidades.professores.find((p) => p.id === idProfessor)?.nome ?? idProfessor}.`,
        });
      }
    }
    for (const outro of cenario.resultado.alocacoes) {
      if (outro.id === aloc.id) continue;
      if (!mesmoSlot(aloc, outro)) continue;
      const outroEvento = eventoDaAlocacao(projeto, outro);
      if (!outroEvento) continue;
      if (outroEvento.idTurmas.some((t) => evento.idTurmas.includes(t))) {
        conflitos.push({ tipo: "estrutural", descricao: "Choque de turma no mesmo horário." });
        break;
      }
      if (outroEvento.idProfessores.some((p) => evento.idProfessores.includes(p))) {
        conflitos.push({ tipo: "estrutural", descricao: "Choque de professor no mesmo horário." });
        break;
      }
      if (aloc.idSala && outro.idSala === aloc.idSala) {
        conflitos.push({ tipo: "estrutural", descricao: "Sala ocupada por outra aula no mesmo horário." });
        break;
      }
    }
  }
  if (detalhe.excessoLotacao) {
    conflitos.push({
      tipo: "lotacao",
      descricao: `Lotação excede a capacidade: ${detalhe.quantidadeAlunos} alunos para ${detalhe.capacidadeSala} lugares.`,
    });
  }
  const travada = cenario.travas.some(
    (t) =>
      t.idEvento === aloc.idEvento &&
      t.dia === aloc.dia &&
      t.idTurno === aloc.idTurno &&
      t.indiceTempo === aloc.indiceTempo &&
      (t.idSala === undefined || t.idSala === aloc.idSala),
  );
  const itensViolados = (cenario.resultado.auditoria ?? []).filter((item) => !item.satisfeita).slice(0, 6);
  return { detalhe, conflitos, itensViolados, travada };
}

export function resumirDocente(
  projeto: ProjetoGrade,
  idCenario: string,
  idProfessor: string,
): ResumoDocente {
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor);
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  const alocacoes = (cenario?.resultado?.alocacoes ?? []).filter((aloc) =>
    eventos.get(aloc.idEvento)?.idProfessores.includes(idProfessor),
  );
  const ocupacao = new Map<string, Set<number>>();
  for (const aloc of alocacoes) {
    const chave = `${aloc.dia}|${aloc.idTurno}`;
    const set = ocupacao.get(chave);
    if (set) set.add(aloc.indiceTempo);
    else ocupacao.set(chave, new Set([aloc.indiceTempo]));
  }
  const janelas: ResumoDocente["janelas"] = [];
  for (const [chave, indices] of ocupacao) {
    const [dia, idTurno] = chave.split("|");
    const ordenados = [...indices].sort((a, b) => a - b);
    if (ordenados.length < 2) continue;
    const primeiro = ordenados[0]!;
    const ultimo = ordenados[ordenados.length - 1]!;
    const quantidade = ultimo - primeiro + 1 - ordenados.length;
    if (quantidade > 0) janelas.push({ dia: Number(dia), idTurno: idTurno!, quantidade });
  }
  janelas.sort((a, b) => a.dia - b.dia || a.idTurno.localeCompare(b.idTurno));
  return {
    idProfessor,
    nome: professor?.nome ?? idProfessor,
    aulas: alocacoes.length,
    diasTrabalhados: new Set(alocacoes.map((a) => a.dia)).size,
    janelas,
    totalJanelas: janelas.reduce((s, j) => s + j.quantidade, 0),
    cargaMaxima: professor?.cargaSemanalMaxima ?? 0,
  };
}

export function obterAlocacoesDoProfessor(
  projeto: ProjetoGrade,
  idCenario: string,
  idProfessor: string,
): Alocacao[] {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  return (cenario?.resultado?.alocacoes ?? []).filter((aloc) =>
    eventos.get(aloc.idEvento)?.idProfessores.includes(idProfessor),
  );
}

export function obterAlocacoesDaTurma(
  projeto: ProjetoGrade,
  idCenario: string,
  idTurma: string,
): Alocacao[] {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  const eventos = new Map(projeto.matrizCurricular.map((e) => [e.id, e]));
  return (cenario?.resultado?.alocacoes ?? []).filter((aloc) =>
    eventos.get(aloc.idEvento)?.idTurmas.includes(idTurma),
  );
}

export function obterAlocacoesDaSala(
  projeto: ProjetoGrade,
  idCenario: string,
  idSala: string,
): Alocacao[] {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario);
  return (cenario?.resultado?.alocacoes ?? []).filter((aloc) => aloc.idSala === idSala);
}

export function resumoAuditoriaCenario(projeto: ProjetoGrade, idCenario: string): {
  valido: boolean;
  erros: string[];
  penalidadeObrigatoria: number;
  penalidadePreferencial: number;
  custoTotal: number;
  itens: ItemAuditoria[];
} {
  return auditGradeSeguro(projeto, idCenario);
}

export function turmasComSubgrupos(projeto: ProjetoGrade, idTurma: string): {
  idTurmaPai?: string;
  idsSubgrupos: string[];
} {
  const turma = projeto.entidades.turmas.find((t) => t.id === idTurma);
  return {
    ...(turma?.idTurmaPai ? { idTurmaPai: turma.idTurmaPai } : {}),
    idsSubgrupos: projeto.entidades.turmas.filter((t) => t.idTurmaPai === idTurma).map((t) => t.id),
  };
}
