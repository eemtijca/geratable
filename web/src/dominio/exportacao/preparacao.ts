// Preparação pura dos modelos de exportação: blocos geminados, grades, resumos, auditoria e Base Plana.
import type { Turno } from "../../contratos/calendario";
import type { Professor, Sala, Turma } from "../../contratos/entidades";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import { escreverProblema, lerAuditoria, nomearViolado } from "../auditoriaLegivel";
import { diasEmOrdem } from "../calendario";
import { ROTULOS_SITUACAO } from "../cenarios";
import { detalharGrade, juntarSeguidas, type AulaNaGrade } from "../gradeAnalise";
import { chaveSlot, listarJanelas, separarPorSala, type Bloco } from "../gradeBlocos";
import { PALETA_DISCIPLINAS } from "../identidade";
import { agruparPor, formatarMinutos, nomeDiaSemanaCompleto, somar } from "../utilidades";
import { filtroInclui, type ConfiguracaoExportacao, type FiltrosExportacao } from "./configuracao";
import type {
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

/** Cada grade é de uma turma, de um professor ou de uma sala, e leva esse nome no título. */
type Dono = { tipo: "turma"; turma: Turma } | { tipo: "professor"; professor: Professor } | { tipo: "sala"; sala: Sala };

interface Contexto {
  config: ConfiguracaoExportacao;
  dias: number[];
  /** Turnos que o filtro deixa passar, do mais cedo ao mais tarde. */
  turnos: Turno[];
  /** A grade inteira: a carga e a ocupação são as reais, seja qual for o filtro. */
  grade: AulaNaGrade[];
  /** O que o filtro deixa passar, com as aulas seguidas na mesma sala já juntas. */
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
  filtros: FiltrosExportacao,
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

/** As aulas nas linhas da folha. As que caem no mesmo horário dividem a célula, para uma não esconder a outra. */
function montarCelulas(
  { config }: Contexto,
  blocos: readonly Bloco<AulaNaGrade>[],
  linhas: readonly LinhaGrade[],
  coluna: (aula: AulaNaGrade) => CelulaBloco["coluna"],
  detalhar: (aula: AulaNaGrade) => string[],
): CelulaBloco[] {
  const noHorario = agruparPor(blocos.flat(), chaveSlot);
  const nomear = ({ disciplina }: AulaNaGrade) =>
    config.detalhes.disciplina === "nome" ? disciplina.nome : disciplina.sigla;
  const linhaDa = ({ indiceTempo }: AulaNaGrade) =>
    linhas.findIndex((linha) => linha.tipo === "tempo" && linha.indiceTempo === indiceTempo);
  const montar = (bloco: Bloco<AulaNaGrade>, noMesmoHorario: AulaNaGrade[] = []): CelulaBloco => ({
    coluna: coluna(bloco[0]),
    linhaInicio: linhaDa(bloco[0]),
    linhaFim: linhaDa(bloco.at(-1)!),
    disciplina: nomear(bloco[0]),
    detalhes: [
      ...detalhar(bloco[0]),
      ...noMesmoHorario.map((aula) => `+ ${[nomear(aula), ...detalhar(aula)].join(" · ")}`),
    ],
    idsAlocacoes: [...bloco, ...noMesmoHorario].map(({ id }) => id),
    ...corAuditada(bloco[0].disciplina.corHex),
  });
  return blocos.flatMap((bloco) => {
    if (bloco.every((aula) => noHorario.get(chaveSlot(aula))!.length === 1)) return [montar(bloco)];
    return bloco.flatMap((aula) => {
      const [primeira, ...outras] = noHorario.get(chaveSlot(aula))!;
      return aula === primeira ? [montar([aula], outras)] : [];
    });
  });
}

/** Um quadro por turno em que há aula. A turma sem nenhuma fica com o do turno dela, em branco. */
function montarGrades(contexto: Contexto, dono: Dono): GradeTurnoExportacao[] {
  const blocos = contexto.blocos.filter(([aula]) => pertenceAo(dono, aula));
  const usados = new Set(blocos.map(([{ idTurno }]) => idTurno));
  if (usados.size === 0 && dono.tipo === "turma") usados.add(dono.turma.idTurno);
  return contexto.turnos
    .filter(({ id }) => usados.has(id))
    .map((turno) => {
      const linhas = linhasDoTurno(turno);
      const doTurno = blocos.filter(([{ idTurno }]) => idTurno === turno.id);
      return {
        idTurno: turno.id,
        nomeTurno: turno.nome,
        linhas,
        blocos: montarCelulas(contexto, doTurno, linhas, ({ dia }) => dia, (aula) =>
          detalharCelula(aula, dono, contexto.config),
        ),
      };
    });
}

function classificarCarga(alocadas: number, minima: number, maxima: number): SituacaoCarga {
  if (maxima === 0 && alocadas === 0) return "sem_carga";
  if (alocadas < minima) return "abaixo";
  return alocadas > maxima ? "acima" : "adequada";
}

function resumirProfessor(contexto: Contexto, professor: Professor): ResumoProfessorExportacao {
  const aulas = contexto.grade.filter((aula) => aula.professores.includes(professor));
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

function resumirSala(contexto: Contexto, sala: Sala, temposNaSemana: number): ResumoOcupacaoSala {
  const aulas = contexto.grade.filter((aula) => aula.sala === sala);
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
  const detalhar = ({ professores }: AulaNaGrade) =>
    contexto.config.detalhes.ocultarProfessores ? [] : [professores.map(({ nome }) => iniciaisNome(nome)).join(" / ")];
  const doTurno = contexto.blocos.filter(([{ idTurno }]) => idTurno === turno.id);
  return {
    idTurno: turno.id,
    nomeTurno: turno.nome,
    colunas: turmas.map(({ id, nome }) => ({ idTurma: id, nome })),
    linhas,
    dias: contexto.dias.map((dia) => ({
      dia,
      blocos: turmas.flatMap((turma) => {
        const daColuna = doTurno.filter(([aula]) => aula.dia === dia && aula.turmas.includes(turma));
        return montarCelulas(contexto, daColuna, linhas, () => turma.id, detalhar);
      }),
    })),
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
        blocos: dia.blocos.filter(({ coluna }) => colunas.some(({ idTurma }) => idTurma === coluna)),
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
  const grade = detalharGrade(projeto, cenario);
  const aulas = grade.filter((aula) => passaNosFiltros(aula, filtros));
  const comeco = ({ tempos }: Turno) => Math.min(...tempos.map(({ inicioMinutos }) => inicioMinutos));
  const contexto: Contexto = {
    config,
    dias: diasEmOrdem(calendario),
    turnos: calendario.turnos
      .filter(({ id }) => filtroInclui(filtros.turnos, id))
      .sort((a, b) => comeco(a) - comeco(b) || a.id.localeCompare(b.id)),
    grade,
    blocos: juntarSeguidas(calendario.turnos, aulas).flatMap(separarPorSala),
  };

  // Quem a pessoa escolheu pelo nome aparece mesmo sem aula. Com um filtro de outro tipo, só quem tem aula no que sobra.
  const comAula = new Set(aulas.flatMap(({ turmas, professores, sala }) => [...turmas, ...professores, sala]));
  const { turmas: porTurma, professores: porProfessor, salas: porSala, turnos: porTurno, tiposSala: porTipo } = filtros;
  const semFiltro = (...selecoes: FiltrosExportacao[keyof FiltrosExportacao][]) =>
    selecoes.every((selecao) => selecao === null);
  const turmas = entidades.turmas.filter(
    (turma) =>
      filtroInclui(porTurma, turma.id) &&
      (comAula.has(turma) || (filtroInclui(porTurno, turma.idTurno) && semFiltro(porProfessor, porSala, porTipo))),
  );
  const professores = entidades.professores
    .filter(
      (professor) =>
        filtroInclui(porProfessor, professor.id) &&
        (comAula.has(professor) || semFiltro(porTurma, porSala, porTurno, porTipo)),
    )
    .map((professor) => resumirProfessor(contexto, professor));
  const temposNaSemana = contexto.dias.length * somar(calendario.turnos, ({ tempos }) => tempos.length);
  const salas = entidades.salas
    .filter(
      (sala) =>
        filtroInclui(porSala, sala.id) &&
        filtroInclui(porTipo, sala.tipo) &&
        (comAula.has(sala) || semFiltro(porTurma, porProfessor, porTurno)),
    )
    .map((sala) => resumirSala(contexto, sala, temposNaSemana));

  const quadros = contexto.turnos.flatMap((turno) => {
    // Quem mudou de turno depois da grade tem coluna também no turno em que as aulas ficaram.
    const doTurno = turmas.filter(
      (turma) =>
        turma.idTurno === turno.id || aulas.some((aula) => aula.idTurno === turno.id && aula.turmas.includes(turma)),
    );
    return doTurno.length > 0 ? [montarQuadro(contexto, turno, doTurno)] : [];
  });
  const { problemas, violados } = lerAuditoria(projeto, cenario.id);

  return {
    config,
    nomeEscola: projeto.projeto.nomeEscola,
    anoLetivo: projeto.projeto.anoLetivo,
    cenarioNome: cenario.nome,
    cenarioSituacao: ROTULOS_SITUACAO[cenario.situacao],
    temGrade: grade.length > 0,
    geradoEm: geradoEm.toISOString(),
    dias: contexto.dias,
    totalTurmas: turmas.length,
    mural: turmas.flatMap((turma) => {
      const salaBase = detalhes.incluirSala && entidades.salas.find(({ id }) => id === turma.idSalaBase)?.nome;
      return montarGrades(contexto, { tipo: "turma", turma }).map(
        (semana): PaginaMural => ({
          ...semana,
          idTurma: turma.id,
          nomeTurma: turma.nome,
          complemento: `Turno: ${semana.nomeTurno}${salaBase ? ` · Sala base: ${salaBase}` : ""}`,
        }),
      );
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
