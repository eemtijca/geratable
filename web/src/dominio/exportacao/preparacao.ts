// Preparação pura dos modelos de exportação: blocos geminados, grades, resumos, auditoria e Base Plana.
import type { Turno } from "../../contratos/calendario";
import type { Professor, Sala, Turma } from "../../contratos/entidades";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { escreverProblema, lerAuditoria, nomearViolado } from "../auditoriaLegivel";
import { diasEmOrdem } from "../calendario";
import { ROTULOS_SITUACAO } from "../cenarios";
import { detalharGrade, juntarSeguidas, type AulaNaGrade } from "../gradeAnalise";
import { chaveSlot, listarJanelas, type Bloco } from "../gradeBlocos";
import { PALETA_DISCIPLINAS } from "../identidade";
import { formatarMinutos, nomeDiaSemanaCompleto, somar } from "../utilidades";
import { filtroInclui, type ConfiguracaoExportacao } from "./configuracao";
import type {
  BlocoQuadroMestre,
  CelulaBloco,
  ExportacaoPreparada,
  GradeTurnoExportacao,
  LinhaBasePlana,
  LinhaGrade,
  PaginaMural,
  PaginaProfessores,
  PaginaQuadroMestre,
  QuadroTurno,
  ResumoOcupacaoSala,
  ResumoProfessorExportacao,
  SituacaoCarga,
} from "./tipos";

const NOME_TURMA_CURTO_MAX = 16;

/** Cada grade é de uma turma, de um professor ou de uma sala, e leva esse nome no título. */
type Dono = { tipo: "turma"; turma: Turma } | { tipo: "professor"; professor: Professor } | { tipo: "sala"; sala: Sala };

interface Contexto {
  config: ConfiguracaoExportacao;
  dias: number[];
  /** Turnos que o filtro deixa passar, do mais cedo ao mais tarde. */
  turnos: Turno[];
  aulas: AulaNaGrade[];
  blocos: Bloco<AulaNaGrade>[];
}

function juntarNomes(itens: readonly { nome: string }[], separador = " / "): string {
  return itens.map(({ nome }) => nome).join(separador);
}

function iniciaisNome(nome: string): string {
  const ligacoes = new Set(["de", "da", "do", "das", "dos", "e"]);
  const partes = nome.split(/\s+/).filter((parte) => parte && !ligacoes.has(parte.toLowerCase()));
  return partes.slice(0, 3).map((parte) => parte[0]!.toUpperCase()).join("") || "—";
}

function encurtar(nome: string): string {
  return nome.length <= NOME_TURMA_CURTO_MAX ? nome : `${nome.slice(0, NOME_TURMA_CURTO_MAX - 1)}…`;
}

/** No papel só entram as cores com contraste conferido; as demais viram o cinza neutro. */
function corAuditada(corHex: string): { corFundo: string; corTexto: string } {
  const par = PALETA_DISCIPLINAS.find((item) => item.corHex.toLowerCase() === corHex.toLowerCase());
  return { corFundo: par?.corHex ?? "#EEF0ED", corTexto: par?.corTexto ?? "#18201B" };
}

function linhasDoTurno(turno: Turno): LinhaGrade[] {
  const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
  return tempos.flatMap((tempo, posicao): LinhaGrade[] => {
    const pausa = posicao < tempos.length - 1 ? tempo.intervaloAposMinutos : 0;
    return [
      {
        tipo: "tempo",
        indiceTempo: tempo.indice,
        rotulo: tempo.rotulo,
        horario: `${formatarMinutos(tempo.inicioMinutos)}–${formatarMinutos(tempo.fimMinutos)}`,
      },
      ...(pausa > 0
        ? [{ tipo: "intervalo" as const, rotulo: `${pausa >= 30 ? "Almoço" : "Intervalo"} · ${pausa} min` }]
        : []),
    ];
  });
}

function passaNosFiltros(
  { idTurno, turmas, professores, sala }: AulaNaGrade,
  filtros: ConfiguracaoExportacao["filtros"],
): boolean {
  return (
    filtroInclui(filtros.turnos, idTurno) &&
    (filtros.turmas === null || turmas.some(({ id }) => filtros.turmas!.includes(id))) &&
    (filtros.professores === null || professores.some(({ id }) => filtros.professores!.includes(id))) &&
    (filtros.salas === null || (sala !== undefined && filtros.salas.includes(sala.id))) &&
    (filtros.tiposSala === null || (sala !== undefined && filtros.tiposSala.includes(sala.tipo)))
  );
}

/** O que a célula diz abaixo da disciplina: só o que nem o título da grade nem a linha de cima disseram. */
function detalharCelula(aula: AulaNaGrade, dono: Dono, { detalhes }: ConfiguracaoExportacao): string[] {
  const colegas = dono.tipo === "professor" ? aula.professores.filter((pessoa) => pessoa !== dono.professor) : aula.professores;
  const professores = detalhes.ocultarProfessores ? "" : juntarNomes(colegas);
  // A sala da turma já está no título: a aula só diz a sala que foge dela.
  const naSalaBase = dono.tipo === "turma" && aula.sala !== undefined && aula.sala.id === dono.turma.idSalaBase;
  const sala = detalhes.incluirSala && !naSalaBase ? (aula.sala?.nome ?? "Sem sala") : "";
  const lotacao = `${aula.alunos}/${aula.sala?.capacidade ?? "—"}${aula.excesso ? " (excesso)" : ""}`;
  const linhas = {
    turma: [professores, sala],
    professor: [juntarNomes(aula.turmas), professores, sala],
    sala: [`${juntarNomes(aula.turmas)} · ${lotacao}`, professores],
  }[dono.tipo];
  return [...new Set(linhas)].filter(Boolean);
}

function pertenceAo(dono: Dono, aula: AulaNaGrade): boolean {
  if (dono.tipo === "turma") return aula.turmas.includes(dono.turma);
  if (dono.tipo === "professor") return aula.professores.includes(dono.professor);
  return aula.sala === dono.sala;
}

/** Onde o bloco cai na folha e como se mostra a disciplina dele. */
function posicionar(bloco: Bloco<AulaNaGrade>, linhas: readonly LinhaGrade[]) {
  const [{ id, dia, disciplina }] = bloco;
  const linhaDa = ({ indiceTempo }: AulaNaGrade) =>
    linhas.findIndex((linha) => linha.tipo === "tempo" && linha.indiceTempo === indiceTempo);
  return {
    id: `bloco:${id}`,
    dia,
    linhaInicio: linhaDa(bloco[0]),
    linhaFim: linhaDa(bloco.at(-1)!),
    siglaDisciplina: disciplina.sigla,
    nomeDisciplina: disciplina.nome,
    ...corAuditada(disciplina.corHex),
  };
}

function montarCelulas({ blocos, config }: Contexto, turno: Turno, dono: Dono): CelulaBloco[] {
  const linhas = linhasDoTurno(turno);
  return blocos
    .filter(([aula]) => aula.idTurno === turno.id && pertenceAo(dono, aula))
    .sort(([a], [b]) => a.disciplina.id.localeCompare(b.disciplina.id) || a.id.localeCompare(b.id))
    .map((bloco) => ({
      ...posicionar(bloco, linhas),
      idEvento: bloco[0].idEvento,
      idsAlocacoes: bloco.map(({ id }) => id),
      detalhes: detalharCelula(bloco[0], dono, config),
    }))
    .sort((a, b) => a.dia - b.dia || a.linhaInicio - b.linhaInicio);
}

/** Um quadro por turno em que o professor ou a sala tem aula. */
function montarGrades(contexto: Contexto, dono: Dono): GradeTurnoExportacao[] {
  return contexto.turnos
    .map((turno) => ({
      idTurno: turno.id,
      nomeTurno: turno.nome,
      linhas: linhasDoTurno(turno),
      blocos: montarCelulas(contexto, turno, dono),
    }))
    .filter(({ blocos }) => blocos.length > 0);
}

function classificarCarga(alocadas: number, minima: number, maxima: number): SituacaoCarga {
  if (maxima === 0 && alocadas === 0) return "sem_carga";
  if (alocadas < minima) return "abaixo";
  return alocadas > maxima ? "acima" : "adequada";
}

function resumirProfessor(contexto: Contexto, professor: Professor): ResumoProfessorExportacao {
  const aulas = contexto.aulas.filter((aula) => aula.professores.includes(professor));
  const chavesJanela = listarJanelas(aulas).map(chaveSlot);
  const { cargaSemanalMinima, cargaSemanalMaxima } = professor;
  return {
    idProfessor: professor.id,
    nome: professor.nome,
    cargaMinima: cargaSemanalMinima,
    cargaMaxima: cargaSemanalMaxima,
    aulasAlocadas: aulas.length,
    diasTrabalhados: new Set(aulas.map(({ dia }) => dia)).size,
    totalJanelas: chavesJanela.length,
    situacaoCarga: classificarCarga(aulas.length, cargaSemanalMinima, cargaSemanalMaxima),
    chavesJanela,
    turnos: montarGrades(contexto, { tipo: "professor", professor }),
  };
}

function resumirSala(contexto: Contexto, sala: Sala): ResumoOcupacaoSala {
  const aulas = contexto.aulas.filter((aula) => aula.sala === sala);
  const temposNaSemana = contexto.dias.length * somar(contexto.turnos, ({ tempos }) => tempos.length);
  return {
    idSala: sala.id,
    nomeSala: sala.nome,
    tipo: sala.tipo,
    capacidade: sala.capacidade,
    totalAlocacoes: aulas.length,
    taxaOcupacao: Math.min(1, aulas.length / Math.max(1, temposNaSemana)),
    totalAlunosAtendidos: somar(aulas, ({ alunos }) => alunos),
    excessosLotacao: aulas.filter(({ excesso }) => excesso).length,
    turnos: montarGrades(contexto, { tipo: "sala", sala }),
  };
}

/** Dois professores dividem a folha quando a pessoa pede e os dois quadros cabem. */
function paginarProfessores(professores: ResumoProfessorExportacao[], porPagina: 1 | 2): PaginaProfessores[] {
  const linhas = ({ turnos }: ResumoProfessorExportacao) => somar(turnos, (turno) => turno.linhas.length);
  const cabeEmMeiaPagina = (professor: ResumoProfessorExportacao) =>
    professor.turnos.length <= 2 && linhas(professor) <= 10;
  const paginas: PaginaProfessores[] = [];
  for (const professor of professores) {
    const [vizinho, ...outros] = paginas.at(-1)?.professores ?? [];
    const cabem =
      porPagina === 2 &&
      vizinho !== undefined &&
      outros.length === 0 &&
      cabeEmMeiaPagina(vizinho) &&
      cabeEmMeiaPagina(professor) &&
      linhas(vizinho) + linhas(professor) <= 16;
    if (cabem) paginas.at(-1)!.professores.push(professor);
    else paginas.push({ professores: [professor] });
  }
  return paginas;
}

function montarQuadro(contexto: Contexto, turno: Turno, turmas: Turma[]): QuadroTurno {
  const linhas = linhasDoTurno(turno);
  const { ocultarProfessores } = contexto.config.detalhes;
  const blocos = contexto.blocos
    .filter(([aula]) => aula.idTurno === turno.id)
    .flatMap((bloco): BlocoQuadroMestre[] => {
      const base = posicionar(bloco, linhas);
      const [{ professores, turmas: daAula }] = bloco;
      const textoProfessor = ocultarProfessores ? "" : professores.map(({ nome }) => iniciaisNome(nome)).join(" / ");
      return daAula
        .filter((turma) => turmas.includes(turma))
        .map(({ id }) => ({ ...base, id: `${base.id}:${id}`, idTurma: id, textoProfessor }));
    })
    .sort((a, b) => a.linhaInicio - b.linhaInicio || a.idTurma.localeCompare(b.idTurma));
  return {
    idTurno: turno.id,
    nomeTurno: turno.nome,
    colunas: turmas.map(({ id, nome }) => ({ idTurma: id, nomeCurto: encurtar(nome) })),
    dias: contexto.dias.map((dia) => ({ dia, linhas, blocos: blocos.filter((bloco) => bloco.dia === dia) })),
  };
}

function paginarQuadro(quadro: QuadroTurno, formato: PaginaQuadroMestre["formato"]): PaginaQuadroMestre[] {
  const porPagina = formato === "a3" ? 18 : 10;
  const totalPartes = Math.ceil(quadro.colunas.length / porPagina);
  return Array.from({ length: totalPartes }, (_, indice) => {
    const colunas = quadro.colunas.slice(indice * porPagina, (indice + 1) * porPagina);
    return {
      ...quadro,
      formato,
      parte: indice + 1,
      totalPartes,
      colunas,
      dias: quadro.dias.map((dia) => ({
        ...dia,
        blocos: dia.blocos.filter((bloco) => colunas.some(({ idTurma }) => idTurma === bloco.idTurma)),
      })),
    };
  });
}

/** Todas as aulas em linhas, na ordem de dia, turno, turma e tempo. */
function montarBasePlana({ calendario, entidades }: ProjetoGrade, aulas: readonly AulaNaGrade[]): LinhaBasePlana[] {
  const linhas = aulas.map((aula) => {
    const { dia, idTurno, indiceTempo, idEvento, id } = aula;
    const ordemTurno = calendario.turnos.findIndex((turno) => turno.id === idTurno);
    const turno = calendario.turnos[ordemTurno];
    const tempo = turno?.tempos.find(({ indice }) => indice === indiceTempo);
    return {
      ordem: [dia, ordemTurno, Math.min(...aula.turmas.map((turma) => entidades.turmas.indexOf(turma))), indiceTempo],
      desempate: `${idEvento} ${id}`,
      linha: {
        Dia: nomeDiaSemanaCompleto(dia),
        Turno: turno?.nome ?? idTurno,
        Tempo: tempo?.rotulo ?? `${indiceTempo + 1}º tempo`,
        Inicio: formatarMinutos(tempo?.inicioMinutos ?? 0),
        Fim: formatarMinutos(tempo?.fimMinutos ?? 0),
        Turma: juntarNomes(aula.turmas) || "—",
        Disciplina: aula.disciplina.nome,
        Professor: juntarNomes(aula.professores, "; ") || "—",
        Sala: aula.sala?.nome ?? "Sem sala",
        Travada: aula.travada ? ("Sim" as const) : ("Não" as const),
      },
    };
  });
  return linhas
    .sort((a, b) => {
      const posicao = a.ordem.findIndex((valor, indice) => valor !== b.ordem[indice]);
      return posicao < 0 ? a.desempate.localeCompare(b.desempate) : a.ordem[posicao]! - b.ordem[posicao]!;
    })
    .map(({ linha }) => linha);
}

/** Gera todos os modelos puros usados pela pré-visualização, pelos PDFs e pela pasta Excel. */
export function prepararExportacao(
  projeto: ProjetoGrade,
  idCenario: string,
  config: ConfiguracaoExportacao,
  geradoEm = new Date(),
): ExportacaoPreparada {
  const { calendario, entidades } = projeto;
  const { filtros, detalhes, pdf } = config;
  const cenario = projeto.cenarios.find(({ id }) => id === idCenario) ?? projeto.cenarios[0]!;
  const aulas = detalharGrade(projeto, cenario).filter((aula) => passaNosFiltros(aula, filtros));
  const comeco = ({ tempos }: Turno) => Math.min(...tempos.map(({ inicioMinutos }) => inicioMinutos));
  const contexto: Contexto = {
    config,
    dias: diasEmOrdem(calendario),
    turnos: calendario.turnos
      .filter(({ id }) => filtroInclui(filtros.turnos, id))
      .sort((a, b) => comeco(a) - comeco(b) || a.id.localeCompare(b.id)),
    aulas,
    blocos: juntarSeguidas(calendario.turnos, aulas),
  };
  const turmas = entidades.turmas.filter(
    ({ id, idTurno }) => filtroInclui(filtros.turmas, id) && filtroInclui(filtros.turnos, idTurno),
  );
  const professores = entidades.professores
    .filter(({ id }) => filtroInclui(filtros.professores, id))
    .map((professor) => resumirProfessor(contexto, professor));
  const salas = entidades.salas
    .filter(({ id, tipo }) => filtroInclui(filtros.salas, id) && filtroInclui(filtros.tiposSala, tipo))
    .map((sala) => resumirSala(contexto, sala));
  const quadros = contexto.turnos.flatMap((turno) => {
    const doTurno = turmas.filter(({ idTurno }) => idTurno === turno.id);
    return doTurno.length > 0 ? [montarQuadro(contexto, turno, doTurno)] : [];
  });
  const { problemas, violados } = lerAuditoria(projeto, cenario.id);

  return {
    config,
    nomeEscola: projeto.projeto.nomeEscola,
    anoLetivo: projeto.projeto.anoLetivo,
    cenarioNome: cenario.nome,
    cenarioSituacao: ROTULOS_SITUACAO[cenario.situacao],
    temResultado: cenario.resultado !== undefined,
    geradoEm: geradoEm.toISOString(),
    dias: contexto.dias,
    mural: turmas.map((turma): PaginaMural => {
      const turno = contexto.turnos.find(({ id }) => id === turma.idTurno)!;
      const salaBase = detalhes.incluirSala && entidades.salas.find(({ id }) => id === turma.idSalaBase)?.nome;
      return {
        idTurma: turma.id,
        nomeTurma: turma.nome,
        complemento: `Turno: ${turno.nome}${salaBase ? ` · Sala base: ${salaBase}` : ""}`,
        linhas: linhasDoTurno(turno),
        blocos: montarCelulas(contexto, turno, { tipo: "turma", turma }),
      };
    }),
    professores,
    fichas: paginarProfessores(professores, pdf.professoresPorPagina),
    salas,
    quadros,
    quadroMestre: quadros.flatMap((quadro) => paginarQuadro(quadro, pdf.formatoQuadroMestre)),
    basePlana: montarBasePlana(projeto, aulas),
    problemas: problemas.map(escreverProblema),
    violados: violados.map((item) => ({ ...item, titulo: nomearViolado(item) })),
  };
}
