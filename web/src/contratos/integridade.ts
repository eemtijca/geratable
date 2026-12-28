// Validação de integridade referencial e coerência do contrato .grade.json v1.
import type { z } from "zod";
import type { Calendario, TempoTurno, Turno } from "./calendario";
import type { Entidades, Professor, Turma } from "./entidades";
import type { EventoMatriz } from "./matrizCurricular";
import type { RegraPersonalizada, Restricoes, RestricoesGlobais } from "./restricoes";
import type { Cenario, ConfiguracaoPerturbacao, OpcoesOtimizador, Trava } from "./cenarios";
import type {
  Alocacao,
  DiferencaPerturbacao,
  DiagnosticoInviabilidade,
  ItemAuditoria,
  MetricasResultado,
  PosicaoAlocacao,
  ResultadoOtimizacao,
} from "./resultado";
import type { ProjetoGrade } from "./projetoGrade";
import type { RequisicaoOtimizacao } from "./requisicaoOtimizacao";

const CHAVES_GLOBAIS = new Set([
  "janelasProfessores",
  "compactacaoDiasProfessores",
  "evitarMesmaDisciplinaDiasConsecutivos",
  "priorizarCargaCognitivaAltaInicio",
  "proibirAulaIsoladaProfessor",
  "respeitarPreferenciasProfessores",
]);

const REGEX_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const REGEX_COR_HEX = /^#[0-9A-Fa-f]{6}$/;

interface Contexto {
  dias: Set<number>;
  turnos: Set<string>;
  temposPorTurno: Map<string, Set<number>>;
  unidades: Set<string>;
  disciplinas: Set<string>;
  grupos: Set<string>;
  salas: Set<string>;
  turmas: Set<string>;
  professores: Set<string>;
  eventos: Set<string>;
  regras: Set<string>;
  cenarios: Set<string>;
  turmasPorId: Map<string, Turma>;
  professoresPorId: Map<string, Professor>;
}

function criarContexto(): Contexto {
  return {
    dias: new Set(),
    turnos: new Set(),
    temposPorTurno: new Map(),
    unidades: new Set(),
    disciplinas: new Set(),
    grupos: new Set(),
    salas: new Set(),
    turmas: new Set(),
    professores: new Set(),
    eventos: new Set(),
    regras: new Set(),
    cenarios: new Set(),
    turmasPorId: new Map(),
    professoresPorId: new Map(),
  };
}

function idsDeEntidades(contexto: Contexto): Set<string> {
  return new Set([
    ...contexto.unidades,
    ...contexto.turnos,
    ...contexto.disciplinas,
    ...contexto.grupos,
    ...contexto.salas,
    ...contexto.turmas,
    ...contexto.professores,
    ...contexto.eventos,
  ]);
}

function exigir(condicao: boolean, mensagem: string, erros: string[]): void {
  if (!condicao) erros.push(mensagem);
}

function idValido(valor: string | undefined): boolean {
  return typeof valor === "string" && valor.length >= 1 && valor.length <= 100 && REGEX_ID.test(valor);
}

function exigirId(valor: string | undefined, campo: string, erros: string[]): void {
  if (!idValido(valor)) erros.push(`${campo}: identificador inválido`);
}

function textoValido(valor: string | undefined, minimo: number, maximo: number): boolean {
  return (
    typeof valor === "string" &&
    valor.length >= minimo &&
    valor.length <= maximo &&
    valor.trim().length > 0
  );
}

function exigirTexto(valor: string | undefined, minimo: number, maximo: number, campo: string, erros: string[]): void {
  if (!textoValido(valor, minimo, maximo)) {
    erros.push(`${campo}: texto obrigatório entre ${minimo} e ${maximo} caracteres`);
  }
}

function exigirIntervalo(valor: number, minimo: number, maximo: number, campo: string, erros: string[]): void {
  if (!Number.isInteger(valor) || valor < minimo || valor > maximo) {
    erros.push(`${campo}: deve estar entre ${minimo} e ${maximo}`);
  }
}

function exigirNumero(valor: number, minimo: number, maximo: number, campo: string, erros: string[]): void {
  if (!Number.isFinite(valor) || valor < minimo || valor > maximo) {
    erros.push(`${campo}: deve estar entre ${minimo} e ${maximo}`);
  }
}

function validarListaIds(
  ids: readonly string[],
  campo: string,
  permitidos: Set<string>,
  erros: string[],
  permitirVazia: boolean,
): void {
  if (!permitirVazia && ids.length === 0) erros.push(`${campo}: não pode ser vazia`);
  if (ids.length > 200) erros.push(`${campo}: excede o máximo de 200 itens`);
  const vistos = new Set<string>();
  for (const id of ids) {
    exigirId(id, `${campo}[]`, erros);
    if (vistos.has(id)) erros.push(`${campo}: id duplicado '${id}'`);
    vistos.add(id);
    if (!permitidos.has(id)) erros.push(`${campo}: referência inexistente '${id}'`);
  }
}

function validarCalendario(calendario: Calendario, contexto: Contexto, erros: string[]): void {
  if (calendario.diasLetivos.length < 1 || calendario.diasLetivos.length > 7) {
    erros.push("calendario.diasLetivos: deve conter entre 1 e 7 dias");
  }
  for (const dia of calendario.diasLetivos) {
    if (dia < 1 || dia > 7) erros.push(`calendario.diasLetivos: dia inválido ${dia}`);
    if (contexto.dias.has(dia)) erros.push(`calendario.diasLetivos: dia duplicado ${dia}`);
    contexto.dias.add(dia);
  }

  if (calendario.turnos.length < 1 || calendario.turnos.length > 6) {
    erros.push("calendario.turnos: deve conter entre 1 e 6 turnos");
  }
  for (const turno of calendario.turnos) {
    const idTurno = turno.id;
    exigirId(idTurno, "calendario.turnos[].id", erros);
    if (contexto.turnos.has(idTurno)) erros.push(`calendario.turnos: id duplicado '${idTurno}'`);
    contexto.turnos.add(idTurno);
    exigirTexto(turno.nome, 1, 80, `calendario.turnos[${idTurno}].nome`, erros);
    if (turno.tempos.length < 1 || turno.tempos.length > 15) {
      erros.push(`calendario.turnos[${idTurno}].tempos: deve conter entre 1 e 15 tempos`);
      continue;
    }
    const indices = new Set<number>();
    let anterior: TempoTurno | undefined;
    for (let posicao = 0; posicao < turno.tempos.length; posicao++) {
      const tempo = turno.tempos[posicao];
      if (!tempo) continue;
      const prefixo = `calendario.turnos[${idTurno}].tempos[${posicao}]`;
      if (tempo.indice !== posicao) erros.push(`${prefixo}.indice: deve ser sequencial iniciando em 0`);
      exigirTexto(tempo.rotulo, 1, 40, `${prefixo}.rotulo`, erros);
      exigirIntervalo(tempo.inicioMinutos, 0, 1439, `${prefixo}.inicioMinutos`, erros);
      exigirIntervalo(tempo.fimMinutos, 1, 1440, `${prefixo}.fimMinutos`, erros);
      if (tempo.fimMinutos <= tempo.inicioMinutos) {
        erros.push(`${prefixo}.fimMinutos: deve ser estritamente maior que inicioMinutos`);
      }
      exigirIntervalo(tempo.intervaloAposMinutos, 0, 240, `${prefixo}.intervaloAposMinutos`, erros);
      if (anterior && tempo.inicioMinutos < anterior.fimMinutos + anterior.intervaloAposMinutos) {
        erros.push(`${prefixo}.inicioMinutos: sobrepõe o tempo anterior ou seu intervalo`);
      }
      indices.add(posicao);
      anterior = tempo;
    }
    contexto.temposPorTurno.set(idTurno, indices);
  }
}

function validarEntidades(entidades: Entidades, contexto: Contexto, erros: string[]): void {
  if (entidades.unidades.length < 1 || entidades.unidades.length > 20) {
    erros.push("entidades.unidades: deve conter entre 1 e 20 unidades");
  }
  for (const unidade of entidades.unidades) {
    exigirId(unidade.id, "entidades.unidades[].id", erros);
    if (contexto.unidades.has(unidade.id)) erros.push(`entidades.unidades: id duplicado '${unidade.id}'`);
    contexto.unidades.add(unidade.id);
    exigirTexto(unidade.nome, 1, 120, `entidades.unidades[${unidade.id}].nome`, erros);
  }
  for (const unidade of entidades.unidades) {
    for (const [destino, minutos] of Object.entries(unidade.deslocamentosMinutos)) {
      if (destino === unidade.id) {
        erros.push(`entidades.unidades[${unidade.id}].deslocamentosMinutos: não pode referenciar a própria unidade`);
      }
      if (!contexto.unidades.has(destino)) {
        erros.push(`entidades.unidades[${unidade.id}].deslocamentosMinutos: unidade inexistente '${destino}'`);
      }
      exigirIntervalo(minutos, 0, 600, `entidades.unidades[${unidade.id}].deslocamentosMinutos[${destino}]`, erros);
    }
  }

  if (entidades.disciplinas.length < 1 || entidades.disciplinas.length > 200) {
    erros.push("entidades.disciplinas: deve conter entre 1 e 200 disciplinas");
  }
  for (const disciplina of entidades.disciplinas) {
    exigirId(disciplina.id, "entidades.disciplinas[].id", erros);
    if (contexto.disciplinas.has(disciplina.id)) erros.push(`entidades.disciplinas: id duplicado '${disciplina.id}'`);
    contexto.disciplinas.add(disciplina.id);
    exigirTexto(disciplina.sigla, 1, 12, `entidades.disciplinas[${disciplina.id}].sigla`, erros);
    exigirTexto(disciplina.nome, 1, 120, `entidades.disciplinas[${disciplina.id}].nome`, erros);
    if (!REGEX_COR_HEX.test(disciplina.corHex)) {
      erros.push(`entidades.disciplinas[${disciplina.id}].corHex: deve usar o formato #RRGGBB`);
    }
  }

  if (entidades.salas.length < 1 || entidades.salas.length > 200) {
    erros.push("entidades.salas: deve conter entre 1 e 200 salas");
  }
  for (const sala of entidades.salas) {
    exigirId(sala.id, "entidades.salas[].id", erros);
    if (contexto.salas.has(sala.id)) erros.push(`entidades.salas: id duplicado '${sala.id}'`);
    contexto.salas.add(sala.id);
    exigirTexto(sala.nome, 1, 120, `entidades.salas[${sala.id}].nome`, erros);
    exigirIntervalo(sala.capacidade, 1, 1000, `entidades.salas[${sala.id}].capacidade`, erros);
    if (!contexto.unidades.has(sala.idUnidade)) {
      erros.push(`entidades.salas[${sala.id}].idUnidade: unidade inexistente '${sala.idUnidade}'`);
    }
    validarListaIds(
      sala.disciplinasExclusivas,
      `entidades.salas[${sala.id}].disciplinasExclusivas`,
      contexto.disciplinas,
      erros,
      true,
    );
  }

  if (entidades.gruposRecursos.length > 100) erros.push("entidades.gruposRecursos: máximo de 100 grupos");
  for (const grupo of entidades.gruposRecursos) {
    exigirId(grupo.id, "entidades.gruposRecursos[].id", erros);
    if (contexto.grupos.has(grupo.id)) erros.push(`entidades.gruposRecursos: id duplicado '${grupo.id}'`);
    contexto.grupos.add(grupo.id);
    exigirTexto(grupo.nome, 1, 120, `entidades.gruposRecursos[${grupo.id}].nome`, erros);
    validarListaIds(grupo.idsSalas, `entidades.gruposRecursos[${grupo.id}].idsSalas`, contexto.salas, erros, false);
  }

  if (entidades.turmas.length < 1 || entidades.turmas.length > 60) {
    erros.push("entidades.turmas: deve conter entre 1 e 60 turmas");
  }
  const porTurma = new Map<string, Turma>();
  for (const turma of entidades.turmas) {
    exigirId(turma.id, "entidades.turmas[].id", erros);
    if (contexto.turmas.has(turma.id)) erros.push(`entidades.turmas: id duplicado '${turma.id}'`);
    contexto.turmas.add(turma.id);
    porTurma.set(turma.id, turma);
    contexto.turmasPorId.set(turma.id, turma);
    exigirTexto(turma.nome, 1, 120, `entidades.turmas[${turma.id}].nome`, erros);
    exigirTexto(turma.serie, 1, 80, `entidades.turmas[${turma.id}].serie`, erros);
    exigirIntervalo(turma.quantidadeAlunos, 1, 200, `entidades.turmas[${turma.id}].quantidadeAlunos`, erros);
    if (!contexto.turnos.has(turma.idTurno)) {
      erros.push(`entidades.turmas[${turma.id}].idTurno: turno inexistente '${turma.idTurno}'`);
    }
    if (!contexto.unidades.has(turma.idUnidade)) {
      erros.push(`entidades.turmas[${turma.id}].idUnidade: unidade inexistente '${turma.idUnidade}'`);
    }
    if (turma.idSalaBase !== undefined) {
      const salaBase = entidades.salas.find((sala) => sala.id === turma.idSalaBase);
      if (!salaBase) {
        erros.push(`entidades.turmas[${turma.id}].idSalaBase: sala inexistente '${turma.idSalaBase}'`);
      } else if (salaBase.capacidade < turma.quantidadeAlunos) {
        erros.push(`entidades.turmas[${turma.id}].idSalaBase: capacidade da sala menor que a quantidade de alunos`);
      } else if (salaBase.idUnidade !== turma.idUnidade) {
        erros.push(`entidades.turmas[${turma.id}].idSalaBase: sala base pertence a outra unidade`);
      }
    }
  }
  for (const turma of porTurma.values()) {
    if (turma.idTurmaPai === undefined) continue;
    if (!contexto.turmas.has(turma.idTurmaPai) || turma.idTurmaPai === turma.id) {
      erros.push(`entidades.turmas[${turma.id}].idTurmaPai: referência inválida '${turma.idTurmaPai}'`);
      continue;
    }
    const visitados = new Set<string>([turma.id]);
    let atual: Turma | undefined = turma;
    while (atual?.idTurmaPai) {
      const pai = porTurma.get(atual.idTurmaPai);
      if (!pai) break;
      if (visitados.has(pai.id)) {
        erros.push(`entidades.turmas[${turma.id}].idTurmaPai: ciclo na hierarquia de turmas`);
        break;
      }
      visitados.add(pai.id);
      atual = pai;
    }
  }

  if (entidades.professores.length > 150) erros.push("entidades.professores: máximo de 150 professores");
  for (const professor of entidades.professores) {
    exigirId(professor.id, "entidades.professores[].id", erros);
    if (contexto.professores.has(professor.id)) erros.push(`entidades.professores: id duplicado '${professor.id}'`);
    contexto.professores.add(professor.id);
    contexto.professoresPorId.set(professor.id, professor);
    exigirTexto(professor.nome, 1, 120, `entidades.professores[${professor.id}].nome`, erros);
    validarListaIds(
      professor.disciplinasHabilitadas,
      `entidades.professores[${professor.id}].disciplinasHabilitadas`,
      contexto.disciplinas,
      erros,
      false,
    );
    exigirIntervalo(professor.cargaSemanalMinima, 0, 150, `entidades.professores[${professor.id}].cargaSemanalMinima`, erros);
    exigirIntervalo(professor.cargaSemanalMaxima, 0, 150, `entidades.professores[${professor.id}].cargaSemanalMaxima`, erros);
    if (professor.cargaSemanalMaxima < professor.cargaSemanalMinima) {
      erros.push(`entidades.professores[${professor.id}].cargaSemanalMaxima: deve ser maior ou igual à carga mínima`);
    }
    exigirIntervalo(professor.maximoAulasDiarias, 1, 15, `entidades.professores[${professor.id}].maximoAulasDiarias`, erros);
    exigirIntervalo(professor.maximoAulasConsecutivas, 1, 15, `entidades.professores[${professor.id}].maximoAulasConsecutivas`, erros);
    if (professor.maximoAulasConsecutivas > professor.maximoAulasDiarias) {
      erros.push(`entidades.professores[${professor.id}].maximoAulasConsecutivas: não pode exceder maximoAulasDiarias`);
    }
    exigirIntervalo(professor.maximoDiasTrabalho, 1, 7, `entidades.professores[${professor.id}].maximoDiasTrabalho`, erros);
    const chaves = new Set<string>();
    for (const item of professor.disponibilidade) {
      if (!contexto.dias.has(item.dia)) {
        erros.push(`entidades.professores[${professor.id}].disponibilidade: dia não letivo ${item.dia}`);
      }
      const indices = contexto.temposPorTurno.get(item.idTurno);
      if (!indices) {
        erros.push(`entidades.professores[${professor.id}].disponibilidade: turno inexistente '${item.idTurno}'`);
      } else if (!indices.has(item.indiceTempo)) {
        erros.push(`entidades.professores[${professor.id}].disponibilidade: índice de tempo inválido ${item.indiceTempo}`);
      }
      const chave = `${item.dia}|${item.idTurno}|${item.indiceTempo}`;
      if (chaves.has(chave)) {
        erros.push(`entidades.professores[${professor.id}].disponibilidade: combinação dia/turno/índice duplicada`);
      }
      chaves.add(chave);
    }
  }
}

function validarMatriz(matriz: readonly EventoMatriz[], contexto: Contexto, erros: string[]): void {
  if (matriz.length < 1 || matriz.length > 1500) {
    erros.push("matrizCurricular: deve conter entre 1 e 1500 eventos");
  }
  for (const evento of matriz) {
    const prefixo = `matrizCurricular[${evento.id}]`;
    exigirId(evento.id, "matrizCurricular[].id", erros);
    if (contexto.eventos.has(evento.id)) erros.push(`matrizCurricular: id duplicado '${evento.id}'`);
    contexto.eventos.add(evento.id);
    if (!contexto.disciplinas.has(evento.idDisciplina)) {
      erros.push(`${prefixo}.idDisciplina: disciplina inexistente '${evento.idDisciplina}'`);
    }
    validarListaIds(evento.idTurmas, `${prefixo}.idTurmas`, contexto.turmas, erros, false);
    validarListaIds(evento.idProfessores, `${prefixo}.idProfessores`, contexto.professores, erros, false);
    for (const idProfessor of evento.idProfessores) {
      const professor = contexto.professoresPorId.get(idProfessor);
      if (professor && !professor.disciplinasHabilitadas.includes(evento.idDisciplina)) {
        erros.push(
          `${prefixo}.idProfessores: professor '${idProfessor}' não habilitado na disciplina '${evento.idDisciplina}'`,
        );
      }
    }
    exigirIntervalo(evento.aulasSemanais, 1, 100, `${prefixo}.aulasSemanais`, erros);
    if (evento.padraoBlocos.length < 1 || evento.padraoBlocos.length > 50) {
      erros.push(`${prefixo}.padraoBlocos: deve conter entre 1 e 50 blocos`);
    }
    for (const bloco of evento.padraoBlocos) {
      exigirIntervalo(bloco, 1, 3, `${prefixo}.padraoBlocos[]`, erros);
    }
    if (evento.padraoBlocos.reduce((soma, bloco) => soma + bloco, 0) !== evento.aulasSemanais) {
      erros.push(`${prefixo}.padraoBlocos: a soma deve ser igual a aulasSemanais`);
    }
    exigirIntervalo(evento.maximoAulasPorDia, 1, 15, `${prefixo}.maximoAulasPorDia`, erros);
    if (evento.maximoAulasPorDia > evento.aulasSemanais) {
      erros.push(`${prefixo}.maximoAulasPorDia: não pode exceder aulasSemanais`);
    }

    const requisito = evento.requisitoSala;
    switch (requisito.modo) {
      case "sala_base":
        if (requisito.idSala !== undefined || requisito.idGrupoRecursos !== undefined) {
          erros.push(`${prefixo}.requisitoSala: modo sala_base não admite idSala nem idGrupoRecursos`);
        }
        for (const idTurma of evento.idTurmas) {
          const turma = contexto.turmasPorId.get(idTurma);
          if (turma && turma.idSalaBase === undefined) {
            erros.push(`${prefixo}.requisitoSala: turma '${idTurma}' não possui sala base`);
          }
        }
        break;
      case "sala_especifica":
        if (requisito.idSala === undefined || requisito.idGrupoRecursos !== undefined) {
          erros.push(`${prefixo}.requisitoSala: modo sala_especifica exige apenas idSala`);
        } else if (!contexto.salas.has(requisito.idSala)) {
          erros.push(`${prefixo}.requisitoSala.idSala: sala inexistente '${requisito.idSala}'`);
        }
        break;
      case "grupo_recursos":
        if (requisito.idGrupoRecursos === undefined || requisito.idSala !== undefined) {
          erros.push(`${prefixo}.requisitoSala: modo grupo_recursos exige apenas idGrupoRecursos`);
        } else if (!contexto.grupos.has(requisito.idGrupoRecursos)) {
          erros.push(`${prefixo}.requisitoSala.idGrupoRecursos: grupo inexistente '${requisito.idGrupoRecursos}'`);
        }
        break;
      case "qualquer":
        if (requisito.idSala !== undefined || requisito.idGrupoRecursos !== undefined) {
          erros.push(`${prefixo}.requisitoSala: modo qualquer não admite idSala nem idGrupoRecursos`);
        }
        break;
    }
  }
}

function validarDiretriz(
  diretriz: { peso: number } | undefined,
  campo: string,
  erros: string[],
  extra?: (diretriz: RestricoesGlobais[keyof RestricoesGlobais]) => void,
): void {
  if (!diretriz) {
    erros.push(`restricoes.globais.${campo}: obrigatória`);
    return;
  }
  exigirIntervalo(diretriz.peso, 0, 1_000_000, `restricoes.globais.${campo}.peso`, erros);
  extra?.(diretriz as RestricoesGlobais[keyof RestricoesGlobais]);
}

function validarIndicesTurno(
  idTurno: string,
  indices: readonly number[],
  contexto: Contexto,
  campoTurno: string,
  campoIndices: string,
  erros: string[],
): void {
  const validos = contexto.temposPorTurno.get(idTurno);
  if (!validos) {
    erros.push(`${campoTurno}: turno inexistente '${idTurno}'`);
    return;
  }
  if (indices.length < 1 || indices.length > 15) {
    erros.push(`${campoIndices}: deve conter entre 1 e 15 índices`);
    return;
  }
  const vistos = new Set<number>();
  for (const indice of indices) {
    if (!validos.has(indice)) erros.push(`${campoIndices}: índice inválido ${indice} para o turno '${idTurno}'`);
    if (vistos.has(indice)) erros.push(`${campoIndices}: índice duplicado ${indice}`);
    vistos.add(indice);
  }
}

function validarRegra(regra: RegraPersonalizada, contexto: Contexto, erros: string[]): void {
  const prefixo = `restricoes.regrasPersonalizadas[${regra.id}]`;
  exigirId(regra.id, "restricoes.regrasPersonalizadas[].id", erros);
  if (contexto.regras.has(regra.id)) erros.push(`restricoes.regrasPersonalizadas: id duplicado '${regra.id}'`);
  contexto.regras.add(regra.id);
  exigirIntervalo(regra.peso, 0, 1_000_000, `${prefixo}.peso`, erros);
  exigirTexto(regra.rotulo, 1, 160, `${prefixo}.rotulo`, erros);

  switch (regra.tipo) {
    case "maximo_consecutivas":
      validarListaIds(
        regra.idsAlvos,
        `${prefixo}.idsAlvos`,
        regra.tipoAlvo === "professor" ? contexto.professores : contexto.turmas,
        erros,
        false,
      );
      exigirIntervalo(regra.maximoTempos, 1, 15, `${prefixo}.maximoTempos`, erros);
      break;
    case "maximo_dias_trabalho":
      validarListaIds(regra.idsProfessores, `${prefixo}.idsProfessores`, contexto.professores, erros, false);
      exigirIntervalo(regra.maximoDias, 1, 7, `${prefixo}.maximoDias`, erros);
      break;
    case "evitar_apos_disciplina":
      validarListaIds(regra.idsTurmas, `${prefixo}.idsTurmas`, contexto.turmas, erros, false);
      if (!contexto.disciplinas.has(regra.idDisciplinaPrimeira)) {
        erros.push(`${prefixo}.idDisciplinaPrimeira: disciplina inexistente '${regra.idDisciplinaPrimeira}'`);
      }
      if (!contexto.disciplinas.has(regra.idDisciplinaSegunda)) {
        erros.push(`${prefixo}.idDisciplinaSegunda: disciplina inexistente '${regra.idDisciplinaSegunda}'`);
      }
      if (regra.idDisciplinaPrimeira === regra.idDisciplinaSegunda) {
        erros.push(`${prefixo}: as disciplinas primeira e segunda devem ser diferentes`);
      }
      break;
    case "descanso_interjornada":
      validarListaIds(regra.idsProfessores, `${prefixo}.idsProfessores`, contexto.professores, erros, false);
      validarIndicesTurno(
        regra.idTurnoFinal,
        regra.indicesTemposFinais,
        contexto,
        `${prefixo}.idTurnoFinal`,
        `${prefixo}.indicesTemposFinais`,
        erros,
      );
      validarIndicesTurno(
        regra.idTurnoInicial,
        regra.indicesTemposIniciais,
        contexto,
        `${prefixo}.idTurnoInicial`,
        `${prefixo}.indicesTemposIniciais`,
        erros,
      );
      break;
    case "eventos_sincronizados":
      if (regra.idsEventos.length < 2) erros.push(`${prefixo}.idsEventos: exige pelo menos 2 eventos`);
      validarListaIds(regra.idsEventos, `${prefixo}.idsEventos`, contexto.eventos, erros, false);
      break;
    case "preferencia_faixa_horaria": {
      const alvos =
        regra.tipoAlvo === "professor"
          ? contexto.professores
          : regra.tipoAlvo === "turma"
            ? contexto.turmas
            : regra.tipoAlvo === "disciplina"
              ? contexto.disciplinas
              : contexto.eventos;
      validarListaIds(regra.idsAlvos, `${prefixo}.idsAlvos`, alvos, erros, false);
      if (regra.horarios.length < 1 || regra.horarios.length > 105) {
        erros.push(`${prefixo}.horarios: deve conter entre 1 e 105 horários`);
      }
      const chaves = new Set<string>();
      for (const horario of regra.horarios) {
        if (!contexto.dias.has(horario.dia)) erros.push(`${prefixo}.horarios: dia não letivo ${horario.dia}`);
        const indices = contexto.temposPorTurno.get(horario.idTurno);
        if (!indices || !indices.has(horario.indiceTempo)) {
          erros.push(`${prefixo}.horarios: turno/índice inválido (${horario.idTurno}, ${horario.indiceTempo})`);
        }
        const chave = `${horario.dia}|${horario.idTurno}|${horario.indiceTempo}`;
        if (chaves.has(chave)) erros.push(`${prefixo}.horarios: horário duplicado`);
        chaves.add(chave);
      }
      break;
    }
    case "intervalo_minimo_dias":
      validarListaIds(regra.idsTurmas, `${prefixo}.idsTurmas`, contexto.turmas, erros, false);
      if (!contexto.disciplinas.has(regra.idDisciplina)) {
        erros.push(`${prefixo}.idDisciplina: disciplina inexistente '${regra.idDisciplina}'`);
      }
      exigirIntervalo(regra.minimoDias, 1, 7, `${prefixo}.minimoDias`, erros);
      break;
    case "maximo_aulas_dia_disciplina":
      validarListaIds(regra.idsTurmas, `${prefixo}.idsTurmas`, contexto.turmas, erros, false);
      if (!contexto.disciplinas.has(regra.idDisciplina)) {
        erros.push(`${prefixo}.idDisciplina: disciplina inexistente '${regra.idDisciplina}'`);
      }
      exigirIntervalo(regra.maximoAulasPorDia, 1, 15, `${prefixo}.maximoAulasPorDia`, erros);
      break;
  }
}

function validarRestricoes(restricoes: Restricoes, contexto: Contexto, erros: string[]): void {
  const globais = restricoes.globais;
  validarDiretriz(globais.janelasProfessores, "janelasProfessores", erros, (diretriz) => {
    const janelas = diretriz as RestricoesGlobais["janelasProfessores"];
    if (janelas.limiteJanelasPorDia !== undefined) {
      exigirIntervalo(
        janelas.limiteJanelasPorDia,
        0,
        15,
        "restricoes.globais.janelasProfessores.limiteJanelasPorDia",
        erros,
      );
    }
  });
  validarDiretriz(globais.compactacaoDiasProfessores, "compactacaoDiasProfessores", erros);
  validarDiretriz(globais.evitarMesmaDisciplinaDiasConsecutivos, "evitarMesmaDisciplinaDiasConsecutivos", erros);
  validarDiretriz(
    globais.priorizarCargaCognitivaAltaInicio,
    "priorizarCargaCognitivaAltaInicio",
    erros,
    (diretriz) => {
      const carga = diretriz as RestricoesGlobais["priorizarCargaCognitivaAltaInicio"];
      exigirIntervalo(
        carga.indiceMaximoTempo,
        0,
        14,
        "restricoes.globais.priorizarCargaCognitivaAltaInicio.indiceMaximoTempo",
        erros,
      );
    },
  );
  validarDiretriz(globais.proibirAulaIsoladaProfessor, "proibirAulaIsoladaProfessor", erros);
  validarDiretriz(globais.respeitarPreferenciasProfessores, "respeitarPreferenciasProfessores", erros);
  if (restricoes.regrasPersonalizadas.length > 100) {
    erros.push("restricoes.regrasPersonalizadas: máximo de 100 regras");
  }
  for (const regra of restricoes.regrasPersonalizadas) {
    validarRegra(regra, contexto, erros);
  }
}

function validarOpcoes(opcoes: OpcoesOtimizador, prefixo: string, erros: string[]): void {
  exigirIntervalo(opcoes.limiteTempoSegundos, 1, 180, `${prefixo}.limiteTempoSegundos`, erros);
  if (!Number.isFinite(opcoes.limiteFolgaRelativa) || opcoes.limiteFolgaRelativa < 0 || opcoes.limiteFolgaRelativa > 1) {
    erros.push(`${prefixo}.limiteFolgaRelativa: deve estar entre 0 e 1`);
  }
}

function validarTravas(travas: readonly Trava[], contexto: Contexto, prefixo: string, erros: string[]): void {
  const ids = new Set<string>();
  const posicoes = new Set<string>();
  for (const trava of travas) {
    exigirId(trava.id, `${prefixo}[].id`, erros);
    if (ids.has(trava.id)) erros.push(`${prefixo}: id duplicado '${trava.id}'`);
    ids.add(trava.id);
    if (!contexto.eventos.has(trava.idEvento)) {
      erros.push(`${prefixo}[${trava.id}].idEvento: evento inexistente '${trava.idEvento}'`);
    }
    if (!contexto.dias.has(trava.dia)) erros.push(`${prefixo}[${trava.id}].dia: dia não letivo ${trava.dia}`);
    const indices = contexto.temposPorTurno.get(trava.idTurno);
    if (!indices || !indices.has(trava.indiceTempo)) {
      erros.push(`${prefixo}[${trava.id}]: turno/índice inválido (${trava.idTurno}, ${trava.indiceTempo})`);
    }
    if (trava.idSala !== undefined && !contexto.salas.has(trava.idSala)) {
      erros.push(`${prefixo}[${trava.id}].idSala: sala inexistente '${trava.idSala}'`);
    }
    const chave = `${trava.idEvento}|${trava.dia}|${trava.idTurno}|${trava.indiceTempo}`;
    if (posicoes.has(chave)) erros.push(`${prefixo}: trava duplicada para o mesmo evento e horário`);
    posicoes.add(chave);
  }
}

function validarPerturbacao(
  perturbacao: ConfiguracaoPerturbacao,
  opcoes: OpcoesOtimizador | undefined,
  erros: string[],
): void {
  exigirIntervalo(perturbacao.pesos.novoDiaProfessor, 0, 1_000_000, "perturbacao.pesos.novoDiaProfessor", erros);
  exigirIntervalo(perturbacao.pesos.mudancaDiaTurma, 0, 1_000_000, "perturbacao.pesos.mudancaDiaTurma", erros);
  exigirIntervalo(perturbacao.pesos.trocaHorarioMesmoDia, 0, 1_000_000, "perturbacao.pesos.trocaHorarioMesmoDia", erros);
  if (
    !(
      perturbacao.pesos.novoDiaProfessor > perturbacao.pesos.mudancaDiaTurma &&
      perturbacao.pesos.mudancaDiaTurma > perturbacao.pesos.trocaHorarioMesmoDia
    )
  ) {
    erros.push("perturbacao.pesos: exigem hierarquia estrita novoDiaProfessor > mudancaDiaTurma > trocaHorarioMesmoDia");
  }
  if (perturbacao.ativa) {
    exigirId(perturbacao.idCenarioBase, "perturbacao.idCenarioBase", erros);
  } else if (perturbacao.idCenarioBase !== undefined) {
    erros.push("perturbacao.idCenarioBase: deve ser omitido quando perturbacao.ativa é falsa");
  }
  if (opcoes && (opcoes.modo === "perturbacao_minima") !== perturbacao.ativa) {
    erros.push("perturbacao.ativa: deve ser verdadeira exatamente no modo perturbacao_minima");
  }
}

function validarMetricas(metricas: MetricasResultado, prefixo: string, erros: string[]): void {
  exigirIntervalo(metricas.tempoMontagemMs, 0, 86_400_000, `${prefixo}.tempoMontagemMs`, erros);
  exigirIntervalo(metricas.tempoBuscaMs, 0, 86_400_000, `${prefixo}.tempoBuscaMs`, erros);
  exigirNumero(metricas.picoMemoriaMb, 0, 65_536, `${prefixo}.picoMemoriaMb`, erros);
  exigirNumero(metricas.custoTotal, 0, 1_000_000_000, `${prefixo}.custoTotal`, erros);
  exigirNumero(metricas.penalidadeObrigatoria, 0, 1_000_000_000, `${prefixo}.penalidadeObrigatoria`, erros);
  exigirNumero(metricas.penalidadePreferencial, 0, 1_000_000_000, `${prefixo}.penalidadePreferencial`, erros);
  if (metricas.folgaRelativa !== undefined) {
    if (!Number.isFinite(metricas.folgaRelativa) || metricas.folgaRelativa < 0 || metricas.folgaRelativa > 1) {
      erros.push(`${prefixo}.folgaRelativa: deve estar entre 0 e 1`);
    }
  }
}

function validarAlocacoes(
  alocacoes: readonly Alocacao[],
  contexto: Contexto,
  prefixo: string,
  erros: string[],
): void {
  const ids = new Set<string>();
  const posicoes = new Set<string>();
  for (const alocacao of alocacoes) {
    exigirId(alocacao.id, `${prefixo}[].id`, erros);
    if (ids.has(alocacao.id)) erros.push(`${prefixo}: id duplicado '${alocacao.id}'`);
    ids.add(alocacao.id);
    if (!contexto.eventos.has(alocacao.idEvento)) {
      erros.push(`${prefixo}[${alocacao.id}].idEvento: evento inexistente '${alocacao.idEvento}'`);
    }
    if (!contexto.dias.has(alocacao.dia)) erros.push(`${prefixo}[${alocacao.id}].dia: dia não letivo ${alocacao.dia}`);
    const indices = contexto.temposPorTurno.get(alocacao.idTurno);
    if (!indices || !indices.has(alocacao.indiceTempo)) {
      erros.push(`${prefixo}[${alocacao.id}]: turno/índice inválido (${alocacao.idTurno}, ${alocacao.indiceTempo})`);
    }
    if (alocacao.idSala !== undefined && !contexto.salas.has(alocacao.idSala)) {
      erros.push(`${prefixo}[${alocacao.id}].idSala: sala inexistente '${alocacao.idSala}'`);
    }
    const chave = `${alocacao.idEvento}|${alocacao.dia}|${alocacao.idTurno}|${alocacao.indiceTempo}`;
    if (posicoes.has(chave)) erros.push(`${prefixo}: alocação duplicada para o mesmo evento e horário`);
    posicoes.add(chave);
  }
}

function referenciaRegraValida(
  idRegra: string,
  origem: ItemAuditoria["origem"],
  contexto: Contexto,
  permitirEstrutural: boolean,
): boolean {
  if (origem === "global") return CHAVES_GLOBAIS.has(idRegra);
  if (origem === "personalizada") return contexto.regras.has(idRegra);
  if (origem === "estrutural") return permitirEstrutural && idRegra.length >= 1 && idRegra.length <= 100;
  return false;
}

function validarAuditoria(
  auditoria: readonly ItemAuditoria[],
  contexto: Contexto,
  prefixo: string,
  erros: string[],
): void {
  const ids = new Set<string>();
  for (const item of auditoria) {
    exigirId(item.id, `${prefixo}[].id`, erros);
    if (ids.has(item.id)) erros.push(`${prefixo}: id duplicado '${item.id}'`);
    ids.add(item.id);
    exigirId(item.idRegra, `${prefixo}[${item.id}].idRegra`, erros);
    if (!referenciaRegraValida(item.idRegra, item.origem, contexto, true)) {
      erros.push(`${prefixo}[${item.id}].idRegra: regra inexistente ou incompatível com a origem`);
    }
    exigirIntervalo(item.violacoes, 0, 1_000_000, `${prefixo}[${item.id}].violacoes`, erros);
    exigirNumero(item.penalidade, 0, 1_000_000_000, `${prefixo}[${item.id}].penalidade`, erros);
    exigirTexto(item.descricao, 1, 500, `${prefixo}[${item.id}].descricao`, erros);
  }
}

function validarDiagnostico(
  diagnostico: DiagnosticoInviabilidade,
  contexto: Contexto,
  prefixo: string,
  erros: string[],
): void {
  exigirIntervalo(diagnostico.tempoCalculoMs, 0, 86_400_000, `${prefixo}.tempoCalculoMs`, erros);
  exigirTexto(diagnostico.resumo, 1, 1000, `${prefixo}.resumo`, erros);
  const entidadesValidas = idsDeEntidades(contexto);
  if (diagnostico.regrasConflitantes.length < 1 || diagnostico.regrasConflitantes.length > 100) {
    erros.push(`${prefixo}.regrasConflitantes: deve conter entre 1 e 100 regras`);
  }
  for (const regra of diagnostico.regrasConflitantes) {
    if (regra.origem === "estrutural") {
      erros.push(`${prefixo}.regrasConflitantes: origem estrutural não é permitida`);
    }
    if (!referenciaRegraValida(regra.idRegra, regra.origem, contexto, false)) {
      erros.push(`${prefixo}.regrasConflitantes[${regra.idRegra}]: regra inexistente ou origem incompatível`);
    }
    if (regra.entidades.length < 1 || regra.entidades.length > 50) {
      erros.push(`${prefixo}.regrasConflitantes[${regra.idRegra}].entidades: deve conter entre 1 e 50 identificadores`);
    }
    for (const entidade of regra.entidades) {
      if (!entidadesValidas.has(entidade)) {
        erros.push(`${prefixo}.regrasConflitantes[${regra.idRegra}].entidades: entidade inexistente '${entidade}'`);
      }
    }
    exigirTexto(regra.descricao, 1, 500, `${prefixo}.regrasConflitantes[${regra.idRegra}].descricao`, erros);
  }
  if (diagnostico.acoesSugeridas.length < 1 || diagnostico.acoesSugeridas.length > 50) {
    erros.push(`${prefixo}.acoesSugeridas: deve conter entre 1 e 50 ações`);
  }
  const idsAcoes = new Set<string>();
  for (const acao of diagnostico.acoesSugeridas) {
    exigirId(acao.id, `${prefixo}.acoesSugeridas[].id`, erros);
    if (idsAcoes.has(acao.id)) erros.push(`${prefixo}.acoesSugeridas: id duplicado '${acao.id}'`);
    idsAcoes.add(acao.id);
    exigirTexto(acao.descricao, 1, 300, `${prefixo}.acoesSugeridas[${acao.id}].descricao`, erros);
    if (acao.idsRegras.length < 1 || acao.idsRegras.length > 20) {
      erros.push(`${prefixo}.acoesSugeridas[${acao.id}].idsRegras: deve conter entre 1 e 20 regras`);
    }
    for (const idRegra of acao.idsRegras) {
      if (!CHAVES_GLOBAIS.has(idRegra) && !contexto.regras.has(idRegra)) {
        erros.push(`${prefixo}.acoesSugeridas[${acao.id}].idsRegras: regra inexistente '${idRegra}'`);
      }
    }
  }
}

function validarPosicao(posicao: PosicaoAlocacao, contexto: Contexto, prefixo: string, erros: string[]): void {
  if (!contexto.dias.has(posicao.dia)) erros.push(`${prefixo}.dia: dia não letivo ${posicao.dia}`);
  const indices = contexto.temposPorTurno.get(posicao.idTurno);
  if (!indices || !indices.has(posicao.indiceTempo)) {
    erros.push(`${prefixo}: turno/índice inválido (${posicao.idTurno}, ${posicao.indiceTempo})`);
  }
  if (posicao.idSala !== undefined && !contexto.salas.has(posicao.idSala)) {
    erros.push(`${prefixo}.idSala: sala inexistente '${posicao.idSala}'`);
  }
}

function validarDiferenca(
  diferenca: DiferencaPerturbacao,
  contexto: Contexto,
  cenario: Cenario,
  prefixo: string,
  erros: string[],
): void {
  if (!cenario.perturbacao.ativa) {
    erros.push(`${prefixo}: permitida somente em cenário com perturbação ativa`);
  }
  if (cenario.perturbacao.idCenarioBase !== undefined && diferenca.idCenarioBase !== cenario.perturbacao.idCenarioBase) {
    erros.push(`${prefixo}.idCenarioBase: deve coincidir com perturbacao.idCenarioBase`);
  }
  if (!contexto.cenarios.has(diferenca.idCenarioBase) || diferenca.idCenarioBase === cenario.id) {
    erros.push(`${prefixo}.idCenarioBase: cenário base inexistente ou igual ao atual`);
  }
  exigirIntervalo(diferenca.totaisPreservados, 0, 1_000_000, `${prefixo}.totaisPreservados`, erros);
  exigirIntervalo(diferenca.totaisAlterados, 0, 1_000_000, `${prefixo}.totaisAlterados`, erros);
  exigirNumero(diferenca.percentualPreservado, 0, 100, `${prefixo}.percentualPreservado`, erros);
  if (diferenca.totaisPreservados + diferenca.totaisAlterados > 0) {
    const esperado =
      (diferenca.totaisPreservados * 100) / (diferenca.totaisPreservados + diferenca.totaisAlterados);
    if (Math.abs(esperado - diferenca.percentualPreservado) > 0.01) {
      erros.push(`${prefixo}.percentualPreservado: não corresponde à proporção preservada`);
    }
  }
  const contagem = diferenca.contagemPorSeveridade;
  exigirIntervalo(contagem.novoDiaProfessor, 0, 1_000_000, `${prefixo}.contagemPorSeveridade.novoDiaProfessor`, erros);
  exigirIntervalo(contagem.mudancaDiaTurma, 0, 1_000_000, `${prefixo}.contagemPorSeveridade.mudancaDiaTurma`, erros);
  exigirIntervalo(contagem.trocaHorarioMesmoDia, 0, 1_000_000, `${prefixo}.contagemPorSeveridade.trocaHorarioMesmoDia`, erros);
  if (diferenca.totaisAlterados !== diferenca.alteracoes.length) {
    erros.push(`${prefixo}.totaisAlterados: deve ser igual à quantidade de alterações`);
  }
  const ids = new Set<string>();
  const contado = {
    novo_dia_professor: 0,
    mudanca_dia_turma: 0,
    troca_horario_mesmo_dia: 0,
  };
  for (const alteracao of diferenca.alteracoes) {
    exigirId(alteracao.id, `${prefixo}.alteracoes[].id`, erros);
    if (ids.has(alteracao.id)) erros.push(`${prefixo}.alteracoes: id duplicado '${alteracao.id}'`);
    ids.add(alteracao.id);
    if (!contexto.eventos.has(alteracao.idEvento)) {
      erros.push(`${prefixo}.alteracoes[${alteracao.id}].idEvento: evento inexistente '${alteracao.idEvento}'`);
    }
    contado[alteracao.severidade] += 1;
    validarPosicao(alteracao.origem, contexto, `${prefixo}.alteracoes[${alteracao.id}].origem`, erros);
    validarPosicao(alteracao.destino, contexto, `${prefixo}.alteracoes[${alteracao.id}].destino`, erros);
  }
  if (
    contado.novo_dia_professor !== contagem.novoDiaProfessor ||
    contado.mudanca_dia_turma !== contagem.mudancaDiaTurma ||
    contado.troca_horario_mesmo_dia !== contagem.trocaHorarioMesmoDia
  ) {
    erros.push(`${prefixo}.contagemPorSeveridade: não corresponde às alterações informadas`);
  }
}

function validarResultado(resultado: ResultadoOtimizacao, contexto: Contexto, cenario: Cenario, erros: string[]): void {
  const prefixo = `cenarios[${cenario.id}].resultado`;
  if (resultado.status === "inviavel" && resultado.diagnosticoInviabilidade === undefined) {
    erros.push(`${prefixo}.diagnosticoInviabilidade: obrigatório quando o status é inviavel`);
  }
  if (resultado.status !== "inviavel" && resultado.diagnosticoInviabilidade !== undefined) {
    erros.push(`${prefixo}.diagnosticoInviabilidade: permitido somente quando o status é inviavel`);
  }
  exigirTexto(resultado.versaoMotor, 1, 80, `${prefixo}.versaoMotor`, erros);
  validarMetricas(resultado.metricas, `${prefixo}.metricas`, erros);
  validarAlocacoes(resultado.alocacoes, contexto, `${prefixo}.alocacoes`, erros);
  validarAuditoria(resultado.auditoria, contexto, `${prefixo}.auditoria`, erros);
  if (resultado.diagnosticoInviabilidade) {
    validarDiagnostico(resultado.diagnosticoInviabilidade, contexto, `${prefixo}.diagnosticoInviabilidade`, erros);
  }
  if (resultado.diferencaPerturbacao) {
    validarDiferenca(resultado.diferencaPerturbacao, contexto, cenario, `${prefixo}.diferencaPerturbacao`, erros);
  }
}

function validarCenarios(cenarios: readonly Cenario[], contexto: Contexto, erros: string[]): void {
  if (cenarios.length < 1 || cenarios.length > 50) {
    erros.push("cenarios: deve conter entre 1 e 50 cenários");
  }
  const ids = new Set<string>();
  for (const cenario of cenarios) {
    exigirId(cenario.id, "cenarios[].id", erros);
    if (ids.has(cenario.id)) erros.push(`cenarios: id duplicado '${cenario.id}'`);
    ids.add(cenario.id);
  }
  contexto.cenarios = ids;
  const porId = new Map(cenarios.map((cenario) => [cenario.id, cenario]));
  for (const cenario of cenarios) {
    const prefixo = `cenarios[${cenario.id}]`;
    exigirTexto(cenario.nome, 1, 160, `${prefixo}.nome`, erros);
    validarOpcoes(cenario.opcoesOtimizador, `${prefixo}.opcoesOtimizador`, erros);
    validarTravas(cenario.travas, contexto, `${prefixo}.travas`, erros);
    validarPerturbacao(cenario.perturbacao, cenario.opcoesOtimizador, erros);
    if (cenario.perturbacao.idCenarioBase !== undefined) {
      if (cenario.perturbacao.idCenarioBase === cenario.id) {
        erros.push(`${prefixo}.perturbacao.idCenarioBase: não pode referenciar o próprio cenário`);
      } else {
        const base = porId.get(cenario.perturbacao.idCenarioBase);
        if (!base) {
          erros.push(`${prefixo}.perturbacao.idCenarioBase: cenário inexistente '${cenario.perturbacao.idCenarioBase}'`);
        } else if (cenario.perturbacao.ativa && !base.resultado) {
          erros.push(`${prefixo}.perturbacao.idCenarioBase: cenário base deve possuir resultado`);
        }
      }
    }
    if (cenario.resultado) validarResultado(cenario.resultado, contexto, cenario, erros);
  }
}

function validarEstruturaComum(
  calendario: Calendario,
  entidades: Entidades,
  matrizCurricular: readonly EventoMatriz[],
  restricoes: Restricoes,
  erros: string[],
): Contexto {
  const contexto = criarContexto();
  validarCalendario(calendario, contexto, erros);
  validarEntidades(entidades, contexto, erros);
  validarMatriz(matrizCurricular, contexto, erros);
  validarRestricoes(restricoes, contexto, erros);
  return contexto;
}

export function validarIntegridadeProjeto(projeto: ProjetoGrade): string[] {
  const erros: string[] = [];
  exigirId(projeto.projeto.id, "projeto.id", erros);
  exigirTexto(projeto.projeto.nomeEscola, 1, 160, "projeto.nomeEscola", erros);
  exigirIntervalo(projeto.projeto.anoLetivo, 2000, 2100, "projeto.anoLetivo", erros);
  if (Date.parse(projeto.projeto.atualizadoEm) < Date.parse(projeto.projeto.criadoEm)) {
    erros.push("projeto.atualizadoEm: deve ser maior ou igual a criadoEm");
  }
  const contexto = validarEstruturaComum(
    projeto.calendario,
    projeto.entidades,
    projeto.matrizCurricular,
    projeto.restricoes,
    erros,
  );
  validarCenarios(projeto.cenarios, contexto, erros);
  return erros;
}

export function validarIntegridadeRequisicao(requisicao: RequisicaoOtimizacao): string[] {
  const erros: string[] = [];
  const contexto = validarEstruturaComum(
    requisicao.calendario,
    requisicao.entidades,
    requisicao.matrizCurricular,
    requisicao.restricoes,
    erros,
  );
  validarOpcoes(requisicao.opcoesOtimizador, "opcoesOtimizador", erros);
  validarTravas(requisicao.travas, contexto, "travas", erros);
  validarPerturbacao(requisicao.perturbacao, requisicao.opcoesOtimizador, erros);
  if (requisicao.alocacoesBase) {
    validarAlocacoes(requisicao.alocacoesBase, contexto, "alocacoesBase", erros);
  }
  if (requisicao.perturbacao.ativa && !requisicao.alocacoesBase) {
    erros.push("alocacoesBase: obrigatória quando perturbacao.ativa é verdadeira");
  }
  return erros;
}

export function adicionarProblemasIntegridade(ctx: z.RefinementCtx, erros: readonly string[]): void {
  for (const mensagem of erros) {
    ctx.addIssue({ code: "custom", message: mensagem });
  }
}
