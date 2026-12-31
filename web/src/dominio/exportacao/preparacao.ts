// Preparação pura dos modelos de exportação: blocos geminados, grades, resumos, auditoria e Base Plana.
import type { Alocacao } from "../../contratos/resultado";
import type { ProjetoGrade } from "../../contratos/projetoGrade";
import type { Cenario } from "../../contratos/cenarios";
import type { Disciplina, Sala, Turma } from "../../contratos/entidades";
import type { EventoMatriz } from "../../contratos/matrizCurricular";
import type { Turno } from "../../contratos/calendario";
import { escreverProblema, lerAuditoria, nomearViolado } from "../auditoriaLegivel";
import { ROTULOS_SITUACAO } from "../cenarios";
import { obterBlocosDaGrade } from "../gradeBlocos";
import { PALETA_DISCIPLINAS } from "../identidade";
import {
  DIAS_SEMANA_COMPLETOS,
  DIAS_SEMANA_CURTOS,
  type BlocoQuadroMestre,
  type CelulaBloco,
  type ColunaQuadroTurma,
  type ConfiguracaoExportacao,
  type DadosPlanilhaExportacao,
  type ExportacaoPreparada,
  type GradePlanilhaEntidade,
  type GradeTurnoExportacao,
  type LinhaBasePlana,
  type LinhaGrade,
  type LinhaResumoSala,
  type LinhaResumoDocente,
  type PaginaMural,
  type PaginaProfessores,
  type PaginaQuadroMestre,
  type PaginaSala,
  type QuadroPlanilhaTurno,
  type RelatorioAuditoriaExportacao,
  type ResumoProfessorExportacao,
  type ResumoOcupacaoSala,
  type SituacaoCarga,
  type TipoSalaExportacao,
} from "./tipos";
import { filtroInclui } from "./configuracao";

const NOME_TURMA_CURTO_MAX = 16;

interface AulaDetalhada {
  alocacao: Alocacao;
  evento: EventoMatriz;
  disciplina?: Disciplina;
  turmas: Turma[];
  professores: { id: string; nome: string }[];
  sala?: Sala;
  nomeSala: string;
  quantidadeAlunos: number;
  capacidadeSala?: number;
  excessoLotacao: boolean;
  travada: boolean;
  siglaDisciplina: string;
  nomeDisciplina: string;
  corFundo: string;
  corTexto: string;
  cargaCognitiva: Disciplina["cargaCognitiva"];
}

interface BlocoBase {
  id: string;
  idEvento: string;
  slots: AulaDetalhada[];
  idSala?: string;
}

/** Cada grade é de uma turma, de um professor ou de uma sala, e leva esse nome no título. */
interface DonoDaGrade {
  tipo: "turma" | "professor" | "sala";
  id: string;
  /** Sala da turma, que também vai no título: a aula só diz a sala que foge dela. */
  idSalaBase?: string | undefined;
}

interface PreparoInterno {
  aulaPorAlocacao: Map<string, AulaDetalhada>;
  blocosBase: BlocoBase[];
  alocacoesFiltradas: Alocacao[];
}

export function formatarMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function iniciaisNome(nome: string): string {
  const ignoradas = new Set(["de", "da", "do", "das", "dos", "e"]);
  const partes = nome
    .trim()
    .split(/\s+/)
    .filter((parte) => parte.length > 0 && !ignoradas.has(parte.toLowerCase()));
  if (partes.length === 0) return "—";
  return partes
    .slice(0, 3)
    .map((parte) => parte[0]!.toUpperCase())
    .join("");
}

function nomeCurtoTurma(nome: string): string {
  if (nome.length <= NOME_TURMA_CURTO_MAX) return nome;
  return `${nome.slice(0, NOME_TURMA_CURTO_MAX - 1)}…`;
}

function corAuditada(corHex: string | undefined): { fundo: string; texto: string } {
  const conhecida = PALETA_DISCIPLINAS.find(
    (par) => par.corHex.toLowerCase() === (corHex ?? "").toLowerCase(),
  );
  if (conhecida) return { fundo: conhecida.corHex, texto: conhecida.corTexto };
  return { fundo: "#EEF0ED", texto: "#18201B" };
}

export function linhasDoTurno(turno: Turno): {
  linhas: LinhaGrade[];
  linhaPorIndice: Map<number, number>;
} {
  const linhas: LinhaGrade[] = [];
  const linhaPorIndice = new Map<number, number>();
  const tempos = [...turno.tempos].sort((a, b) => a.indice - b.indice);
  tempos.forEach((tempo, posicao) => {
    linhaPorIndice.set(tempo.indice, linhas.length);
    linhas.push({
      tipo: "tempo",
      indiceTempo: tempo.indice,
      rotulo: tempo.rotulo,
      horario: `${formatarMinutos(tempo.inicioMinutos)}–${formatarMinutos(tempo.fimMinutos)}`,
    });
    if (tempo.intervaloAposMinutos > 0 && posicao < tempos.length - 1) {
      linhas.push({
        tipo: "intervalo",
        indiceTempo: tempo.indice,
        rotulo: tempo.intervaloAposMinutos >= 30 ? "Almoço" : "Intervalo",
        horario: `${tempo.intervaloAposMinutos} min`,
        intervaloMinutos: tempo.intervaloAposMinutos,
      });
    }
  });
  return { linhas, linhaPorIndice };
}

function intervalosEntreTempos(turno: Turno, indiceAnterior: number, proximoIndice: number): boolean {
  const mapa = new Map(turno.tempos.map((tempo) => [tempo.indice, tempo]));
  for (let indice = indiceAnterior; indice < proximoIndice; indice++) {
    if ((mapa.get(indice)?.intervaloAposMinutos ?? 0) > 0) return true;
  }
  return false;
}

function estaTravada(cenario: Cenario, alocacao: Alocacao): boolean {
  return cenario.travas.some(
    (trava) =>
      trava.idEvento === alocacao.idEvento &&
      trava.dia === alocacao.dia &&
      trava.idTurno === alocacao.idTurno &&
      trava.indiceTempo === alocacao.indiceTempo &&
      (trava.idSala === undefined || trava.idSala === alocacao.idSala),
  );
}

function pertenceFiltros(
  alocacao: Alocacao,
  evento: EventoMatriz,
  sala: Sala | undefined,
  config: ConfiguracaoExportacao,
): boolean {
  const { filtros } = config;
  if (!filtroInclui(filtros.turnos, alocacao.idTurno)) return false;
  if (filtros.turmas !== null && !evento.idTurmas.some((id) => filtros.turmas!.includes(id))) {
    return false;
  }
  if (
    filtros.professores !== null &&
    !evento.idProfessores.some((id) => filtros.professores!.includes(id))
  ) {
    return false;
  }
  if (filtros.salas !== null) {
    if (!alocacao.idSala || !filtros.salas.includes(alocacao.idSala)) return false;
  }
  if (filtros.tiposSala !== null) {
    if (!sala || !filtros.tiposSala.includes(sala.tipo as TipoSalaExportacao)) return false;
  }
  return true;
}

function prepararAulas(
  projeto: ProjetoGrade,
  cenario: Cenario,
  config: ConfiguracaoExportacao,
): PreparoInterno {
  const eventos = new Map(projeto.matrizCurricular.map((evento) => [evento.id, evento]));
  const disciplinas = new Map(projeto.entidades.disciplinas.map((d) => [d.id, d]));
  const salas = new Map(projeto.entidades.salas.map((s) => [s.id, s]));
  const turmas = new Map(projeto.entidades.turmas.map((t) => [t.id, t]));
  const professores = new Map(projeto.entidades.professores.map((p) => [p.id, p]));

  const alocacoesFiltradas: Alocacao[] = [];
  const aulaPorAlocacao = new Map<string, AulaDetalhada>();
  for (const alocacao of cenario.resultado?.alocacoes ?? []) {
    const evento = eventos.get(alocacao.idEvento);
    if (!evento) continue;
    const sala = alocacao.idSala ? salas.get(alocacao.idSala) : undefined;
    if (!pertenceFiltros(alocacao, evento, sala, config)) continue;
    const disciplina = disciplinas.get(evento.idDisciplina);
    const turmasDoEvento = evento.idTurmas
      .map((id) => turmas.get(id))
      .filter((t): t is Turma => t !== undefined);
    const professoresDoEvento = evento.idProfessores
      .map((id) => professores.get(id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined)
      .map((p) => ({ id: p.id, nome: p.nome }));
    const quantidadeAlunos = turmasDoEvento.reduce((soma, t) => soma + t.quantidadeAlunos, 0);
    const capacidadeSala = sala?.capacidade;
    const cor = corAuditada(disciplina?.corHex);
    const detalhada: AulaDetalhada = {
      alocacao,
      evento,
      ...(disciplina ? { disciplina } : {}),
      turmas: turmasDoEvento,
      professores: professoresDoEvento,
      ...(sala ? { sala } : {}),
      nomeSala: sala?.nome ?? "Sem sala",
      quantidadeAlunos,
      ...(capacidadeSala !== undefined ? { capacidadeSala } : {}),
      excessoLotacao: capacidadeSala !== undefined && quantidadeAlunos > capacidadeSala,
      travada: estaTravada(cenario, alocacao),
      siglaDisciplina: disciplina?.sigla ?? "?",
      nomeDisciplina: disciplina?.nome ?? "Disciplina",
      corFundo: cor.fundo,
      corTexto: cor.texto,
      cargaCognitiva: disciplina?.cargaCognitiva ?? "media",
    };
    alocacoesFiltradas.push(alocacao);
    aulaPorAlocacao.set(alocacao.id, detalhada);
  }

  const turnos = new Map(projeto.calendario.turnos.map((t) => [t.id, t]));
  const blocosBase: BlocoBase[] = [];
  for (const bloco of obterBlocosDaGrade(projeto.matrizCurricular, alocacoesFiltradas)) {
    const aulas = bloco.idsAlocacoes
      .map((id) => aulaPorAlocacao.get(id))
      .filter((a): a is AulaDetalhada => a !== undefined);
    if (aulas.length === 0) continue;
    const corridas: AulaDetalhada[][] = [];
    let atual: AulaDetalhada[] = [];
    for (const aula of aulas) {
      const anterior = atual[atual.length - 1];
      const turno = turnos.get(aula.alocacao.idTurno);
      const continua =
        anterior !== undefined &&
        turno !== undefined &&
        anterior.alocacao.dia === aula.alocacao.dia &&
        anterior.alocacao.idTurno === aula.alocacao.idTurno &&
        anterior.alocacao.idSala === aula.alocacao.idSala &&
        aula.alocacao.indiceTempo === anterior.alocacao.indiceTempo + 1 &&
        !intervalosEntreTempos(turno, anterior.alocacao.indiceTempo, aula.alocacao.indiceTempo);
      if (!continua && atual.length > 0) {
        corridas.push(atual);
        atual = [];
      }
      atual.push(aula);
    }
    if (atual.length > 0) corridas.push(atual);
    corridas.forEach((corrida, indice) => {
      const primeiro = corrida[0]!;
      blocosBase.push({
        id: `bloco:${primeiro.alocacao.id}:${indice}`,
        idEvento: bloco.idEvento,
        slots: corrida,
        ...(primeiro.alocacao.idSala !== undefined ? { idSala: primeiro.alocacao.idSala } : {}),
      });
    });
  }
  return { aulaPorAlocacao, blocosBase, alocacoesFiltradas };
}

/** O que a célula diz abaixo da disciplina: só o que nem o título da grade nem a linha de cima disseram. */
function detalharCelula(aula: AulaDetalhada, dono: DonoDaGrade, config: ConfiguracaoExportacao): string[] {
  const nomes = (lista: readonly { nome: string }[]) => lista.map((item) => item.nome).join(" / ");
  const turmas = nomes(aula.turmas);
  const professores = config.detalhes.ocultarProfessores
    ? ""
    : nomes(aula.professores.filter(({ id }) => dono.tipo !== "professor" || id !== dono.id));
  const naSalaBase = dono.idSalaBase !== undefined && aula.alocacao.idSala === dono.idSalaBase;
  const sala = config.detalhes.incluirSala && !naSalaBase ? aula.nomeSala : "";
  const lotacao = `${aula.quantidadeAlunos}/${aula.capacidadeSala ?? "—"}${aula.excessoLotacao ? " (excesso)" : ""}`;
  const linhas = {
    turma: [professores, sala],
    professor: [turmas, professores, sala],
    sala: [`${turmas} · ${lotacao}`, professores],
  }[dono.tipo];
  return linhas.filter((linha, posicao) => linha !== "" && linhas.indexOf(linha) === posicao);
}

function blocoParaCelula(
  bloco: BlocoBase,
  linhaPorIndice: Map<number, number>,
  dono: DonoDaGrade,
  config: ConfiguracaoExportacao,
  indiceTurnoLiberado?: string,
): CelulaBloco | null {
  const primeiro = bloco.slots[0]!;
  const ultimo = bloco.slots[bloco.slots.length - 1]!;
  if (primeiro.alocacao.idTurno !== ultimo.alocacao.idTurno) return null;
  if (indiceTurnoLiberado && primeiro.alocacao.idTurno !== indiceTurnoLiberado) return null;
  const linhaInicio = linhaPorIndice.get(primeiro.alocacao.indiceTempo);
  const linhaFim = linhaPorIndice.get(ultimo.alocacao.indiceTempo);
  if (linhaInicio === undefined || linhaFim === undefined || linhaFim < linhaInicio) return null;
  return {
    id: bloco.id,
    dia: primeiro.alocacao.dia,
    linhaInicio,
    linhaFim,
    idEvento: bloco.idEvento,
    idsAlocacoes: bloco.slots.map((slot) => slot.alocacao.id),
    idDisciplina: primeiro.disciplina?.id ?? primeiro.evento.idDisciplina,
    siglaDisciplina: primeiro.siglaDisciplina,
    nomeDisciplina: primeiro.nomeDisciplina,
    detalhes: detalharCelula(primeiro, dono, config),
    iniciaisProfessores: primeiro.professores.map((p) => iniciaisNome(p.nome)).join(" / "),
    corFundo: primeiro.corFundo,
    corTexto: primeiro.corTexto,
    cargaCognitiva: primeiro.cargaCognitiva,
    travada: bloco.slots.some((slot) => slot.travada),
    tamanho: bloco.slots.length,
  };
}

function blocosDaEntidade(
  preparo: PreparoInterno,
  turno: Turno,
  linhaPorIndice: Map<number, number>,
  dono: DonoDaGrade,
  config: ConfiguracaoExportacao,
): CelulaBloco[] {
  const doDono = ({ slots: [aula], idSala }: BlocoBase) =>
    dono.tipo === "sala"
      ? idSala === dono.id
      : (dono.tipo === "turma" ? aula?.turmas : aula?.professores)?.some(({ id }) => id === dono.id);
  return preparo.blocosBase
    .filter(doDono)
    .map((bloco) => blocoParaCelula(bloco, linhaPorIndice, dono, config, turno.id))
    .filter((bloco): bloco is CelulaBloco => bloco !== null)
    .sort(
      (a, b) =>
        a.dia - b.dia ||
        a.linhaInicio - b.linhaInicio ||
        a.idDisciplina.localeCompare(b.idDisciplina) ||
        a.id.localeCompare(b.id),
    );
}

function chaveJanela(dia: number, idTurno: string, indiceTempo: number): string {
  return `${dia}|${idTurno}|${indiceTempo}`;
}

function resumirProfessor(
  projeto: ProjetoGrade,
  idProfessor: string,
  preparo: PreparoInterno,
  turnosSelecionados: Turno[],
  config: ConfiguracaoExportacao,
): ResumoProfessorExportacao {
  const professor = projeto.entidades.professores.find((p) => p.id === idProfessor);
  const aulas = preparo.alocacoesFiltradas
    .map((alocacao) => preparo.aulaPorAlocacao.get(alocacao.id))
    .filter((a): a is AulaDetalhada => a !== undefined && a.professores.some((p) => p.id === idProfessor));
  const ocupacao = new Map<string, Set<number>>();
  for (const aula of aulas) {
    const chave = `${aula.alocacao.dia}|${aula.alocacao.idTurno}`;
    const conjunto = ocupacao.get(chave);
    if (conjunto) conjunto.add(aula.alocacao.indiceTempo);
    else ocupacao.set(chave, new Set([aula.alocacao.indiceTempo]));
  }
  const chavesJanela: string[] = [];
  let totalJanelas = 0;
  for (const [chave, indices] of ocupacao) {
    const [dia, idTurno] = chave.split("|");
    const ordenados = [...indices].sort((a, b) => a - b);
    if (ordenados.length < 2) continue;
    const primeiro = ordenados[0]!;
    const ultimo = ordenados[ordenados.length - 1]!;
    for (let indice = primeiro + 1; indice < ultimo; indice++) {
      if (!indices.has(indice)) {
        chavesJanela.push(chaveJanela(Number(dia), idTurno!, indice));
        totalJanelas += 1;
      }
    }
  }
  const turnosUsados = turnosSelecionados.filter((turno) =>
    preparo.blocosBase.some(
      (bloco) =>
        bloco.slots[0]?.alocacao.idTurno === turno.id &&
        bloco.slots[0]?.professores.some((p) => p.id === idProfessor),
    ),
  );
  const turnos: GradeTurnoExportacao[] = turnosUsados.map((turno) => {
    const { linhas, linhaPorIndice } = linhasDoTurno(turno);
    return {
      idTurno: turno.id,
      nomeTurno: turno.nome,
      linhas,
      blocos: blocosDaEntidade(preparo, turno, linhaPorIndice, { tipo: "professor", id: idProfessor }, config),
      chavesJanela: chavesJanela.filter((chave) => chave.split("|")[1] === turno.id),
    };
  });
  return {
    idProfessor,
    nome: professor?.nome ?? idProfessor,
    cargaMinima: professor?.cargaSemanalMinima ?? 0,
    cargaMaxima: professor?.cargaSemanalMaxima ?? 0,
    aulasAlocadas: aulas.length,
    diasTrabalhados: new Set(aulas.map((aula) => aula.alocacao.dia)).size,
    totalJanelas,
    turnos,
  };
}

function paginarProfessores(
  professores: ResumoProfessorExportacao[],
  config: ConfiguracaoExportacao,
): PaginaProfessores[] {
  const paginas: PaginaProfessores[] = [];
  const linhasTotais = (professor: ResumoProfessorExportacao) =>
    professor.turnos.reduce((soma, turno) => soma + turno.linhas.length, 0);
  const cabeEmMeiaPagina = (professor: ResumoProfessorExportacao) =>
    professor.turnos.length <= 2 && linhasTotais(professor) <= 10;
  for (const professor of professores) {
    const ultima = paginas[paginas.length - 1];
    const podeDividir =
      config.pdf.professoresPorPagina === 2 &&
      ultima !== undefined &&
      ultima.professores.length === 1 &&
      cabeEmMeiaPagina(ultima.professores[0]!) &&
      cabeEmMeiaPagina(professor) &&
      linhasTotais(ultima.professores[0]!) + linhasTotais(professor) <= 16;
    if (podeDividir) ultima.professores.push(professor);
    else paginas.push({ tipo: "professores", professores: [professor] });
  }
  return paginas;
}

function resumirSala(
  projeto: ProjetoGrade,
  sala: Sala,
  preparo: PreparoInterno,
  turnosSelecionados: Turno[],
  dias: number[],
  config: ConfiguracaoExportacao,
): ResumoOcupacaoSala {
  const aulas = preparo.alocacoesFiltradas
    .map((alocacao) => preparo.aulaPorAlocacao.get(alocacao.id))
    .filter((a): a is AulaDetalhada => a !== undefined && a.alocacao.idSala === sala.id);
  const turnosUsados = turnosSelecionados.filter((turno) =>
    preparo.blocosBase.some(
      (bloco) =>
        bloco.idSala === sala.id && bloco.slots[0]?.alocacao.idTurno === turno.id,
    ),
  );
  const turnos: GradeTurnoExportacao[] = turnosUsados.map((turno) => {
    const { linhas, linhaPorIndice } = linhasDoTurno(turno);
    return {
      idTurno: turno.id,
      nomeTurno: turno.nome,
      linhas,
      blocos: blocosDaEntidade(preparo, turno, linhaPorIndice, { tipo: "sala", id: sala.id }, config),
      chavesJanela: [],
    };
  });
  const temposDisponiveis = Math.max(
    1,
    dias.length * turnosSelecionados.reduce((soma, turno) => soma + turno.tempos.length, 0),
  );
  const totalAlocacoes = aulas.length;
  return {
    idSala: sala.id,
    nomeSala: sala.nome,
    tipo: sala.tipo as TipoSalaExportacao,
    capacidade: sala.capacidade,
    totalAlocacoes,
    taxaOcupacao: Math.min(1, totalAlocacoes / temposDisponiveis),
    totalAlunosAtendidos: aulas.reduce((soma, aula) => soma + aula.quantidadeAlunos, 0),
    excessosLotacao: aulas.filter((aula) => aula.excessoLotacao).length,
    turnos,
  };
}

function montarQuadroCompleto(
  turno: Turno,
  turmasDoTurno: Turma[],
  preparo: PreparoInterno,
  config: ConfiguracaoExportacao,
  dias: number[],
): Omit<QuadroPlanilhaTurno, "nomeAba"> {
  const { linhas, linhaPorIndice } = linhasDoTurno(turno);
  const colunas: ColunaQuadroTurma[] = turmasDoTurno.map((turma) => ({
    idTurma: turma.id,
    nomeTurma: turma.nome,
    nomeCurto: nomeCurtoTurma(turma.nome),
  }));
  const turmasPorId = new Map(turmasDoTurno.map((turma) => [turma.id, turma]));
  const blocosDaTurma = new Map<string, CelulaBloco[]>();
  for (const turma of turmasDoTurno) {
    blocosDaTurma.set(
      turma.id,
      blocosDaEntidade(preparo, turno, linhaPorIndice, { tipo: "turma", id: turma.id }, config),
    );
  }
  const diasQuadro = dias.map((dia) => {
    const blocos: BlocoQuadroMestre[] = [];
    for (const coluna of colunas) {
      if (!turmasPorId.has(coluna.idTurma)) continue;
      for (const bloco of blocosDaTurma.get(coluna.idTurma) ?? []) {
        if (bloco.dia !== dia) continue;
        blocos.push({
          id: `${bloco.id}:${coluna.idTurma}`,
          dia,
          idTurma: coluna.idTurma,
          linhaInicio: bloco.linhaInicio,
          linhaFim: bloco.linhaFim,
          siglaDisciplina: bloco.siglaDisciplina,
          nomeDisciplina: bloco.nomeDisciplina,
          textoProfessor: config.detalhes.ocultarProfessores ? "" : bloco.iniciaisProfessores,
          corFundo: bloco.corFundo,
          corTexto: bloco.corTexto,
        });
      }
    }
    blocos.sort((a, b) => a.linhaInicio - b.linhaInicio || a.idTurma.localeCompare(b.idTurma));
    return { dia, linhas, blocos };
  });
  return {
    idTurno: turno.id,
    nomeTurno: turno.nome,
    colunas,
    dias: diasQuadro,
  };
}

function paginarQuadroMestre(
  quadro: Omit<QuadroPlanilhaTurno, "nomeAba">,
  config: ConfiguracaoExportacao,
): PaginaQuadroMestre[] {
  const formato = config.pdf.formatoQuadroMestre;
  const limite = formato === "a3" ? 18 : 10;
  const totalPartes = Math.max(1, Math.ceil(quadro.colunas.length / limite));
  const paginas: PaginaQuadroMestre[] = [];
  for (let parte = 0; parte < totalPartes; parte++) {
    const colunas = quadro.colunas.slice(parte * limite, (parte + 1) * limite);
    const ids = new Set(colunas.map((coluna) => coluna.idTurma));
    paginas.push({
      tipo: "quadro_mestre",
      idTurno: quadro.idTurno,
      nomeTurno: quadro.nomeTurno,
      formato,
      parte: parte + 1,
      totalPartes,
      colunas,
      dias: quadro.dias.map((dia) => ({
        dia: dia.dia,
        linhas: dia.linhas,
        blocos: dia.blocos.filter((bloco) => ids.has(bloco.idTurma)),
      })),
    });
  }
  return paginas;
}

function situacaoCarga(
  alocadas: number,
  minima: number,
  maxima: number,
): SituacaoCarga {
  if (maxima === 0 && alocadas === 0) return "sem_carga";
  if (alocadas < minima) return "abaixo";
  if (alocadas > maxima) return "acima";
  return "adequada";
}

function ordenarAlocacoes(projeto: ProjetoGrade, alocacoes: readonly Alocacao[]): Alocacao[] {
  const ordemTurno = new Map(projeto.calendario.turnos.map((turno, indice) => [turno.id, indice]));
  const ordemTurma = new Map(projeto.entidades.turmas.map((turma, indice) => [turma.id, indice]));
  const eventos = new Map(projeto.matrizCurricular.map((evento) => [evento.id, evento]));
  return [...alocacoes].sort((a, b) => {
    const ea = eventos.get(a.idEvento);
    const eb = eventos.get(b.idEvento);
    const turmaA = Math.min(...(ea?.idTurmas.map((id) => ordemTurma.get(id) ?? 999) ?? [999]));
    const turmaB = Math.min(...(eb?.idTurmas.map((id) => ordemTurma.get(id) ?? 999) ?? [999]));
    return (
      a.dia - b.dia ||
      (ordemTurno.get(a.idTurno) ?? 999) - (ordemTurno.get(b.idTurno) ?? 999) ||
      turmaA - turmaB ||
      a.indiceTempo - b.indiceTempo ||
      a.idEvento.localeCompare(b.idEvento) ||
      a.id.localeCompare(b.id)
    );
  });
}

/** Gera todos os modelos puros usados pela pré-visualização, pelos PDFs e pela pasta Excel. */
export function prepararExportacao(
  projeto: ProjetoGrade,
  idCenario: string,
  config: ConfiguracaoExportacao,
  geradoEm = new Date(),
): ExportacaoPreparada {
  const cenario = projeto.cenarios.find((c) => c.id === idCenario) ?? projeto.cenarios[0]!;
  const dias = [...projeto.calendario.diasLetivos].sort((a, b) => a - b);
  const turnosOrdenados = [...projeto.calendario.turnos].sort((a, b) => {
    const primeiraA = Math.min(...a.tempos.map((t) => t.inicioMinutos));
    const primeiraB = Math.min(...b.tempos.map((t) => t.inicioMinutos));
    return primeiraA - primeiraB || a.id.localeCompare(b.id);
  });
  const turnosSelecionados = turnosOrdenados.filter((turno) =>
    filtroInclui(config.filtros.turnos, turno.id),
  );
  const preparo = prepararAulas(projeto, cenario, config);
  const turmasSelecionadas = projeto.entidades.turmas.filter(
    (turma) =>
      filtroInclui(config.filtros.turmas, turma.id) &&
      turnosSelecionados.some((turno) => turno.id === turma.idTurno),
  );
  const professoresSelecionados = projeto.entidades.professores.filter((professor) =>
    filtroInclui(config.filtros.professores, professor.id),
  );
  const salasSelecionadas = projeto.entidades.salas.filter(
    (sala) =>
      filtroInclui(config.filtros.salas, sala.id) &&
      (config.filtros.tiposSala === null || config.filtros.tiposSala.includes(sala.tipo as TipoSalaExportacao)),
  );

  const mural: PaginaMural[] = turmasSelecionadas.map((turma) => {
    const turno = turnosSelecionados.find((t) => t.id === turma.idTurno)!;
    const { linhas, linhaPorIndice } = linhasDoTurno(turno);
    const dono: DonoDaGrade = { tipo: "turma", id: turma.id, idSalaBase: turma.idSalaBase };
    const salaBase = config.detalhes.incluirSala
      ? projeto.entidades.salas.find(({ id }) => id === turma.idSalaBase)?.nome
      : undefined;
    return {
      tipo: "mural",
      idTurma: turma.id,
      nomeTurma: turma.nome,
      complemento: `Turno: ${turno.nome}${salaBase ? ` · Sala base: ${salaBase}` : ""}`,
      dias,
      linhas,
      blocos: blocosDaEntidade(preparo, turno, linhaPorIndice, dono, config),
    };
  });

  const resumosProfessores = professoresSelecionados.map((professor) =>
    resumirProfessor(projeto, professor.id, preparo, turnosSelecionados, config),
  );
  const paginasProfessores = paginarProfessores(resumosProfessores, config);

  const resumosSalas = salasSelecionadas.map((sala) =>
    resumirSala(projeto, sala, preparo, turnosSelecionados, dias, config),
  );
  const paginasSalas: PaginaSala[] = resumosSalas.map((sala) => ({ tipo: "sala", sala }));

  const quadrosCompletos: QuadroPlanilhaTurno[] = turnosSelecionados
    .map((turno) => {
      const turmasDoTurno = turmasSelecionadas.filter((turma) => turma.idTurno === turno.id);
      if (turmasDoTurno.length === 0) return null;
      const completo = montarQuadroCompleto(turno, turmasDoTurno, preparo, config, dias);
      return { ...completo, nomeAba: `Quadro Geral - ${turno.nome}` };
    })
    .filter((quadro): quadro is QuadroPlanilhaTurno => quadro !== null);
  const paginasQuadro = quadrosCompletos.flatMap((quadro) =>
    paginarQuadroMestre(quadro, config),
  );

  const docentesResumo: LinhaResumoDocente[] = resumosProfessores.map((professor) => ({
    idProfessor: professor.idProfessor,
    nome: professor.nome,
    cargaMinima: professor.cargaMinima,
    cargaMaxima: professor.cargaMaxima,
    aulasAlocadas: professor.aulasAlocadas,
    diasTrabalhados: professor.diasTrabalhados,
    totalJanelas: professor.totalJanelas,
    situacaoCarga: situacaoCarga(professor.aulasAlocadas, professor.cargaMinima, professor.cargaMaxima),
  }));
  const salasResumo: LinhaResumoSala[] = resumosSalas.map((sala) => ({
    idSala: sala.idSala,
    nomeSala: sala.nomeSala,
    tipo: sala.tipo,
    capacidade: sala.capacidade,
    totalAlocacoes: sala.totalAlocacoes,
    taxaOcupacao: sala.taxaOcupacao,
    totalAlunosAtendidos: sala.totalAlunosAtendidos,
    excessosLotacao: sala.excessosLotacao,
  }));
  const { problemas, violados } = lerAuditoria(projeto, cenario.id);

  const auditoria: RelatorioAuditoriaExportacao = {
    professores: docentesResumo,
    salas: salasResumo,
    problemas: problemas.map(escreverProblema),
    violados: violados.map((item) => ({ ...item, titulo: nomearViolado(item) })),
    totalAlocacoes: preparo.alocacoesFiltradas.length,
    totalTurmas: turmasSelecionadas.length,
    totalProfessores: professoresSelecionados.length,
    totalSalas: salasSelecionadas.length,
    temResultado: cenario.resultado !== undefined,
  };

  const basePlana: LinhaBasePlana[] = [];
  const turnosPorId = new Map(projeto.calendario.turnos.map((t) => [t.id, t]));
  for (const alocacao of ordenarAlocacoes(projeto, preparo.alocacoesFiltradas)) {
    const aula = preparo.aulaPorAlocacao.get(alocacao.id);
    if (!aula) continue;
    const turno = turnosPorId.get(alocacao.idTurno);
    const tempo = turno?.tempos.find((t) => t.indice === alocacao.indiceTempo);
    basePlana.push({
      Dia: DIAS_SEMANA_COMPLETOS[alocacao.dia] ?? `Dia ${alocacao.dia}`,
      Turno: turno?.nome ?? alocacao.idTurno,
      Tempo: tempo?.rotulo ?? `${alocacao.indiceTempo + 1}º tempo`,
      Inicio: formatarMinutos(tempo?.inicioMinutos ?? 0),
      Fim: formatarMinutos(tempo?.fimMinutos ?? 0),
      Turma: aula.turmas.map((t) => t.nome).join(" / ") || "—",
      Disciplina: aula.nomeDisciplina,
      Professor: aula.professores.map((p) => p.nome).join("; ") || "—",
      Sala: aula.nomeSala,
      Travada: aula.travada ? "Sim" : "Não",
    });
  }

  const gradesTurmas: GradePlanilhaEntidade[] = mural.map((pagina) => ({
    id: pagina.idTurma,
    titulo: pagina.nomeTurma,
    complemento: pagina.complemento,
    linhas: pagina.linhas,
    dias: pagina.dias,
    blocos: pagina.blocos,
  }));
  const gradesProfessores: GradePlanilhaEntidade[] = [];
  for (const professor of resumosProfessores) {
    for (const turno of professor.turnos) {
      gradesProfessores.push({
        id: professor.idProfessor,
        titulo: `${professor.nome} — ${turno.nomeTurno}`,
        linhas: turno.linhas,
        dias,
        blocos: turno.blocos,
      });
    }
  }

  const planilha: DadosPlanilhaExportacao = {
    docentes: docentesResumo.map((docente) => ({
      idProfessor: docente.idProfessor,
      nome: docente.nome,
      cargaMinima: docente.cargaMinima,
      cargaMaxima: docente.cargaMaxima,
      aulasAlocadas: docente.aulasAlocadas,
      diasTrabalhados: docente.diasTrabalhados,
      totalJanelas: docente.totalJanelas,
      situacaoCarga: docente.situacaoCarga,
    })),
    salas: salasResumo,
    quadrosPorTurno: quadrosCompletos,
    gradesTurmas,
    gradesProfessores,
    basePlana,
  };

  return {
    config,
    cenarioId: cenario.id,
    cenarioNome: cenario.nome,
    cenarioSituacao: ROTULOS_SITUACAO[cenario.situacao],
    temResultado: cenario.resultado !== undefined,
    geradoEm: geradoEm.toISOString(),
    dias,
    turnosSelecionados: turnosSelecionados.map((t) => ({ id: t.id, nome: t.nome })),
    mural,
    professores: paginasProfessores,
    salas: paginasSalas,
    quadroMestre: paginasQuadro,
    auditoria,
    planilha,
    resumo: {
      turmas: turmasSelecionadas.length,
      professores: professoresSelecionados.length,
      salas: salasSelecionadas.length,
      turnos: turnosSelecionados.length,
      alocacoes: preparo.alocacoesFiltradas.length,
    },
  };
}

export function rotuloDiaCurto(dia: number): string {
  return DIAS_SEMANA_CURTOS[dia] ?? `D${dia}`;
}

export function rotuloDiaCompleto(dia: number): string {
  return DIAS_SEMANA_COMPLETOS[dia] ?? `Dia ${dia}`;
}
