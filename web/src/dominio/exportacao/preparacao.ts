// Preparação pura dos modelos de exportação: blocos geminados, grades, resumos, auditoria e Base Plana.
import type { Turno } from "../../contratos/calendario";
import type { Cenario } from "../../contratos/cenarios";
import type { Professor, Sala, Turma } from "../../contratos/entidades";
import type { EventoMatriz } from "../../contratos/matrizCurricular";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Alocacao } from "../../contratos/resultado";
import { escreverProblema, lerAuditoria, nomearViolado } from "../auditoriaLegivel";
import { ROTULOS_SITUACAO } from "../cenarios";
import { alocacaoTravada, obterBlocosDaGrade } from "../gradeBlocos";
import { PALETA_DISCIPLINAS } from "../identidade";
import { formatarMinutos, nomeDiaSemanaCompleto } from "../utilidades";
import { filtroInclui, type ConfiguracaoExportacao, type FiltrosExportacao } from "./configuracao";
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

/** Uma alocação com o que o papel mostra dela. */
interface Aula {
  alocacao: Alocacao;
  turmas: Turma[];
  professores: Professor[];
  sala: Sala | undefined;
  quantidadeAlunos: number;
  excessoLotacao: boolean;
  travada: boolean;
  idDisciplina: string;
  siglaDisciplina: string;
  nomeDisciplina: string;
  corFundo: string;
  corTexto: string;
}

/** Aulas seguidas do mesmo evento, na mesma sala e sem intervalo no meio: uma célula só. */
type Bloco = [Aula, ...Aula[]];

/** Cada grade é de uma turma, de um professor ou de uma sala, e leva esse nome no título. */
type Dono = { tipo: "turma"; turma: Turma } | { tipo: "professor"; professor: Professor } | { tipo: "sala"; sala: Sala };

interface Contexto {
  config: ConfiguracaoExportacao;
  dias: number[];
  /** Turnos que o filtro deixa passar, do mais cedo ao mais tarde. */
  turnos: Turno[];
  aulas: Aula[];
  blocos: Bloco[];
}

function somar<T>(itens: readonly T[], valor: (item: T) => number): number {
  return itens.reduce((soma, item) => soma + valor(item), 0);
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
function corAuditada(corHex = ""): { corFundo: string; corTexto: string } {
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
  alocacao: Alocacao,
  evento: EventoMatriz,
  sala: Sala | undefined,
  { turnos, turmas, professores, salas, tiposSala }: FiltrosExportacao,
): boolean {
  return (
    filtroInclui(turnos, alocacao.idTurno) &&
    (turmas === null || evento.idTurmas.some((id) => turmas.includes(id))) &&
    (professores === null || evento.idProfessores.some((id) => professores.includes(id))) &&
    (salas === null || (sala !== undefined && salas.includes(sala.id))) &&
    (tiposSala === null || (sala !== undefined && tiposSala.includes(sala.tipo)))
  );
}

function prepararAulas({ entidades, matrizCurricular }: ProjetoGrade, cenario: Cenario, filtros: FiltrosExportacao): Aula[] {
  const porId = <T extends { id: string }>(itens: readonly T[]) => new Map(itens.map((item) => [item.id, item]));
  const eventos = porId(matrizCurricular);
  const disciplinas = porId(entidades.disciplinas);
  const salas = porId(entidades.salas);
  const turmas = porId(entidades.turmas);
  const professores = porId(entidades.professores);

  return (cenario.resultado?.alocacoes ?? []).flatMap((alocacao): Aula[] => {
    const evento = eventos.get(alocacao.idEvento);
    const sala = salas.get(alocacao.idSala ?? "");
    if (!evento || !passaNosFiltros(alocacao, evento, sala, filtros)) return [];
    const disciplina = disciplinas.get(evento.idDisciplina);
    const turmasDaAula = evento.idTurmas.flatMap((id) => turmas.get(id) ?? []);
    const quantidadeAlunos = somar(turmasDaAula, (turma) => turma.quantidadeAlunos);
    return [
      {
        alocacao,
        turmas: turmasDaAula,
        professores: evento.idProfessores.flatMap((id) => professores.get(id) ?? []),
        sala,
        quantidadeAlunos,
        excessoLotacao: sala !== undefined && quantidadeAlunos > sala.capacidade,
        travada: alocacaoTravada(cenario.travas, alocacao),
        idDisciplina: evento.idDisciplina,
        siglaDisciplina: disciplina?.sigla ?? "?",
        nomeDisciplina: disciplina?.nome ?? "Disciplina",
        ...corAuditada(disciplina?.corHex),
      },
    ];
  });
}

function prepararBlocos({ calendario, matrizCurricular }: ProjetoGrade, aulas: readonly Aula[]): Bloco[] {
  const aulaPorId = new Map(aulas.map((aula) => [aula.alocacao.id, aula]));
  const temPausaDepois = ({ idTurno, indiceTempo }: Alocacao) =>
    calendario.turnos.some(
      ({ id, tempos }) =>
        id === idTurno && tempos.some((tempo) => tempo.indice === indiceTempo && tempo.intervaloAposMinutos > 0),
    );
  return obterBlocosDaGrade(matrizCurricular, aulas.map(({ alocacao }) => alocacao)).flatMap(({ idsAlocacoes }) => {
    const partes: Bloco[] = [];
    for (const aula of idsAlocacoes.flatMap((id) => aulaPorId.get(id) ?? [])) {
      const parte = partes.at(-1);
      const anterior = parte?.at(-1)?.alocacao;
      if (parte && anterior && anterior.idSala === aula.alocacao.idSala && !temPausaDepois(anterior)) parte.push(aula);
      else partes.push([aula]);
    }
    return partes;
  });
}

/** O que a célula diz abaixo da disciplina: só o que nem o título da grade nem a linha de cima disseram. */
function detalharCelula(aula: Aula, dono: Dono, { detalhes }: ConfiguracaoExportacao): string[] {
  const colegas = dono.tipo === "professor" ? aula.professores.filter((pessoa) => pessoa !== dono.professor) : aula.professores;
  const professores = detalhes.ocultarProfessores ? "" : juntarNomes(colegas);
  // A sala da turma já está no título: a aula só diz a sala que foge dela.
  const naSalaBase = dono.tipo === "turma" && aula.sala !== undefined && aula.sala.id === dono.turma.idSalaBase;
  const sala = detalhes.incluirSala && !naSalaBase ? (aula.sala?.nome ?? "Sem sala") : "";
  const lotacao = `${aula.quantidadeAlunos}/${aula.sala?.capacidade ?? "—"}${aula.excessoLotacao ? " (excesso)" : ""}`;
  const linhas = {
    turma: [professores, sala],
    professor: [juntarNomes(aula.turmas), professores, sala],
    sala: [`${juntarNomes(aula.turmas)} · ${lotacao}`, professores],
  }[dono.tipo];
  return [...new Set(linhas)].filter(Boolean);
}

function pertenceAo(dono: Dono, aula: Aula): boolean {
  if (dono.tipo === "turma") return aula.turmas.includes(dono.turma);
  if (dono.tipo === "professor") return aula.professores.includes(dono.professor);
  return aula.sala === dono.sala;
}

/** Onde o bloco cai na folha e como se mostra a disciplina dele. */
function posicionar(bloco: Bloco, linhas: readonly LinhaGrade[]) {
  const [primeira] = bloco;
  const linhaDa = ({ alocacao }: Aula) =>
    linhas.findIndex((linha) => linha.tipo === "tempo" && linha.indiceTempo === alocacao.indiceTempo);
  return {
    id: `bloco:${primeira.alocacao.id}`,
    dia: primeira.alocacao.dia,
    linhaInicio: linhaDa(primeira),
    linhaFim: linhaDa(bloco.at(-1)!),
    siglaDisciplina: primeira.siglaDisciplina,
    nomeDisciplina: primeira.nomeDisciplina,
    corFundo: primeira.corFundo,
    corTexto: primeira.corTexto,
  };
}

function montarCelulas({ blocos, config }: Contexto, turno: Turno, dono: Dono): CelulaBloco[] {
  const linhas = linhasDoTurno(turno);
  return blocos
    .filter(([aula]) => aula.alocacao.idTurno === turno.id && pertenceAo(dono, aula))
    .sort(([a], [b]) => a.idDisciplina.localeCompare(b.idDisciplina) || a.alocacao.id.localeCompare(b.alocacao.id))
    .map((bloco) => ({
      ...posicionar(bloco, linhas),
      idEvento: bloco[0].alocacao.idEvento,
      idsAlocacoes: bloco.map(({ alocacao }) => alocacao.id),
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

/** Tempos vagos entre a primeira e a última aula de cada dia, como `dia|turno|tempo`. */
function listarJanelas(aulas: readonly Aula[]): string[] {
  const diaTurno = ({ alocacao }: Aula) => `${alocacao.dia}|${alocacao.idTurno}`;
  return [...new Set(aulas.map(diaTurno))].flatMap((chave) => {
    const indices = aulas.filter((aula) => diaTurno(aula) === chave).map(({ alocacao }) => alocacao.indiceTempo);
    const primeiro = Math.min(...indices);
    return Array.from({ length: Math.max(...indices) - primeiro }, (_, passo) => primeiro + passo)
      .filter((indice) => !indices.includes(indice))
      .map((indice) => `${chave}|${indice}`);
  });
}

function classificarCarga(alocadas: number, minima: number, maxima: number): SituacaoCarga {
  if (maxima === 0 && alocadas === 0) return "sem_carga";
  if (alocadas < minima) return "abaixo";
  return alocadas > maxima ? "acima" : "adequada";
}

function resumirProfessor(contexto: Contexto, professor: Professor): ResumoProfessorExportacao {
  const aulas = contexto.aulas.filter((aula) => aula.professores.includes(professor));
  const chavesJanela = listarJanelas(aulas);
  const { cargaSemanalMinima, cargaSemanalMaxima } = professor;
  return {
    idProfessor: professor.id,
    nome: professor.nome,
    cargaMinima: cargaSemanalMinima,
    cargaMaxima: cargaSemanalMaxima,
    aulasAlocadas: aulas.length,
    diasTrabalhados: new Set(aulas.map(({ alocacao }) => alocacao.dia)).size,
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
    totalAlunosAtendidos: somar(aulas, ({ quantidadeAlunos }) => quantidadeAlunos),
    excessosLotacao: aulas.filter(({ excessoLotacao }) => excessoLotacao).length,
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
    .filter(([aula]) => aula.alocacao.idTurno === turno.id)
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
function montarBasePlana({ calendario, entidades }: ProjetoGrade, aulas: readonly Aula[]): LinhaBasePlana[] {
  const linhas = aulas.map((aula) => {
    const { dia, idTurno, indiceTempo, idEvento, id } = aula.alocacao;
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
        Disciplina: aula.nomeDisciplina,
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
  const aulas = prepararAulas(projeto, cenario, filtros);
  const comeco = ({ tempos }: Turno) => Math.min(...tempos.map(({ inicioMinutos }) => inicioMinutos));
  const contexto: Contexto = {
    config,
    dias: [...calendario.diasLetivos].sort((a, b) => a - b),
    turnos: calendario.turnos
      .filter(({ id }) => filtroInclui(filtros.turnos, id))
      .sort((a, b) => comeco(a) - comeco(b) || a.id.localeCompare(b.id)),
    aulas,
    blocos: prepararBlocos(projeto, aulas),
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
