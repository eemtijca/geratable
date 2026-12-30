// Coerência do projeto: nenhuma edição deixa a grade, as travas ou as regras citando o que não existe mais.
import type { Cenario } from "../contratos/cenarios";
import { projetoGradeSchema, type ProjetoGrade } from "../contratos/projetoGrade";
import type { PosicaoAlocacao, ResultadoOtimizacao } from "../contratos/resultado";
import type { RegraPersonalizada } from "../contratos/restricoes";
import { encadearTempos, terminaDepoisDaMeiaNoite } from "./calendario";
import { sincronizarResultado } from "./grade";
import { chaveSlot } from "./gradeBlocos";
import { contar, gerarId } from "./utilidades";

export type ResultadoConferencia =
  | { ok: true; projeto: ProjetoGrade; avisos: string[] }
  | { ok: false; motivo: string };

interface Existentes {
  professor: Set<string>;
  turma: Set<string>;
  disciplina: Set<string>;
  evento: Set<string>;
  sala: Set<string>;
  regra: Set<string>;
  /** Qualquer identificador que o diagnóstico de inviabilidade pode citar. */
  entidade: Set<string>;
  slots: Set<string>;
  tempos: Set<string>;
}

function indexarExistentes(projeto: ProjetoGrade): Existentes {
  const ids = (itens: readonly { id: string }[]) => itens.map((item) => item.id);
  const { calendario, entidades } = projeto;
  const tempos = calendario.turnos.flatMap((turno) =>
    turno.tempos.map((tempo) => ({ idTurno: turno.id, indiceTempo: tempo.indice })),
  );
  return {
    professor: new Set(ids(entidades.professores)),
    turma: new Set(ids(entidades.turmas)),
    disciplina: new Set(ids(entidades.disciplinas)),
    evento: new Set(ids(projeto.matrizCurricular)),
    sala: new Set(ids(entidades.salas)),
    regra: new Set(ids(projeto.restricoes.regrasPersonalizadas)),
    entidade: new Set([
      ...ids(entidades.unidades),
      ...ids(calendario.turnos),
      ...ids(entidades.disciplinas),
      ...ids(entidades.gruposRecursos),
      ...ids(entidades.salas),
      ...ids(entidades.turmas),
      ...ids(entidades.professores),
      ...ids(projeto.matrizCurricular),
    ]),
    slots: new Set(calendario.diasLetivos.flatMap((dia) => tempos.map((tempo) => chaveSlot({ dia, ...tempo })))),
    tempos: new Set(tempos.map((tempo) => `${tempo.idTurno}|${tempo.indiceTempo}`)),
  };
}

/** Tira da disponibilidade dos professores os horários que saíram do calendário. */
function podarDisponibilidade(projeto: ProjetoGrade): { projeto: ProjetoGrade; avisos: string[] } {
  const { slots } = indexarExistentes(projeto);
  let ajustados = 0;
  const professores = projeto.entidades.professores.map((professor) => {
    const disponibilidade = professor.disponibilidade.filter((item) => slots.has(chaveSlot(item)));
    if (disponibilidade.length === professor.disponibilidade.length) return professor;
    ajustados++;
    return { ...professor, disponibilidade };
  });
  if (ajustados === 0) return { projeto, avisos: [] };
  return {
    projeto: { ...projeto, entidades: { ...projeto.entidades, professores } },
    avisos: [`A disponibilidade de ${contar(ajustados, "professor", "professores")} perdeu os horários retirados.`],
  };
}

/**
 * Regra sem as citações do que não existe mais, ou `null` quando ela perde o sentido (nenhum alvo,
 * nenhum horário, disciplina excluída). Devolve a própria regra quando não há o que tirar.
 */
function podarRegra(regra: RegraPersonalizada, existentes: Existentes): RegraPersonalizada | null {
  const vivos = (tipo: "professor" | "turma" | "disciplina" | "evento", ids: readonly string[]) =>
    ids.filter((id) => existentes[tipo].has(id));
  const podar = <T extends RegraPersonalizada>(alvo: T, campos: Partial<T>, minimo = 1): T | null => {
    const listas = Object.entries(campos) as [keyof T, unknown[]][];
    if (listas.some(([, lista]) => lista.length < minimo)) return null;
    return listas.some(([campo, lista]) => lista.length !== (alvo[campo] as unknown[]).length)
      ? { ...alvo, ...campos }
      : alvo;
  };
  switch (regra.tipo) {
    case "maximo_consecutivas":
      return podar(regra, { idsAlvos: vivos(regra.tipoAlvo, regra.idsAlvos) });
    case "maximo_dias_trabalho":
      return podar(regra, { idsProfessores: vivos("professor", regra.idsProfessores) });
    case "evitar_apos_disciplina":
      return existentes.disciplina.has(regra.idDisciplinaPrimeira) &&
        existentes.disciplina.has(regra.idDisciplinaSegunda)
        ? podar(regra, { idsTurmas: vivos("turma", regra.idsTurmas) })
        : null;
    case "descanso_interjornada": {
      const indices = (idTurno: string, lista: readonly number[]) =>
        lista.filter((indice) => existentes.tempos.has(`${idTurno}|${indice}`));
      return podar(regra, {
        idsProfessores: vivos("professor", regra.idsProfessores),
        indicesTemposFinais: indices(regra.idTurnoFinal, regra.indicesTemposFinais),
        indicesTemposIniciais: indices(regra.idTurnoInicial, regra.indicesTemposIniciais),
      });
    }
    case "eventos_sincronizados":
      return podar(regra, { idsEventos: vivos("evento", regra.idsEventos) }, 2);
    case "preferencia_faixa_horaria":
      return podar(regra, {
        idsAlvos: vivos(regra.tipoAlvo, regra.idsAlvos),
        horarios: regra.horarios.filter((horario) => existentes.slots.has(chaveSlot(horario))),
      });
    case "intervalo_minimo_dias":
    case "maximo_aulas_dia_disciplina":
      return existentes.disciplina.has(regra.idDisciplina)
        ? podar(regra, { idsTurmas: vivos("turma", regra.idsTurmas) })
        : null;
  }
}

/** Frase sobre uma ou várias regras, com os nomes delas: “A regra X foi ajustada”. */
function sobreRegras(regras: readonly RegraPersonalizada[], singular: string, plural: string): string {
  const nomes = regras.slice(0, 3).map((regra) => `“${regra.rotulo}”`);
  if (regras.length > nomes.length) nomes.push(`mais ${regras.length - nomes.length}`);
  const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0];
  return regras.length === 1 ? `A regra ${lista} ${singular}` : `As regras ${lista} ${plural}`;
}

/** Tira das regras o que não existe mais. As que ficariam sem sentido voltam à parte, sem serem alteradas. */
function podarRegras(projeto: ProjetoGrade): {
  projeto: ProjetoGrade;
  ajustadas: RegraPersonalizada[];
  semSentido: RegraPersonalizada[];
} {
  const existentes = indexarExistentes(projeto);
  const ajustadas: RegraPersonalizada[] = [];
  const semSentido: RegraPersonalizada[] = [];
  const regras = projeto.restricoes.regrasPersonalizadas.map((regra) => {
    const podada = podarRegra(regra, existentes);
    if (!podada) semSentido.push(regra);
    else if (podada !== regra) ajustadas.push(regra);
    return podada ?? regra;
  });
  return {
    projeto:
      ajustadas.length > 0
        ? { ...projeto, restricoes: { ...projeto.restricoes, regrasPersonalizadas: regras } }
        : projeto,
    ajustadas,
    semSentido,
  };
}

function diagnosticoCitaAusente(resultado: ResultadoOtimizacao, existentes: Existentes): boolean {
  const diagnostico = resultado.diagnosticoInviabilidade;
  if (!diagnostico) return false;
  const globais = new Set(
    diagnostico.regrasConflitantes.filter((regra) => regra.origem === "global").map((regra) => regra.idRegra),
  );
  const ausente = (idRegra: string) => !globais.has(idRegra) && !existentes.regra.has(idRegra);
  return (
    diagnostico.regrasConflitantes.some(
      (regra) =>
        ausente(regra.idRegra) || regra.entidades.some((id) => !existentes.entidade.has(id)),
    ) || diagnostico.acoesSugeridas.some((acao) => acao.idsRegras.some(ausente))
  );
}

/**
 * Solta da grade o que perdeu o lugar: aula em dia ou tempo que deixou de existir volta para a bancada,
 * aula de evento excluído sai e aula em sala excluída fica sem sala. As travas acompanham.
 */
function soltarDaGrade(projetoEntrada: ProjetoGrade): {
  projeto: ProjetoGrade;
  idsAjustados: string[];
  avisos: string[];
} {
  const existentes = indexarExistentes(projetoEntrada);
  const semLugar = (item: { idEvento: string } & PosicaoAlocacao) =>
    !existentes.evento.has(item.idEvento) || !existentes.slots.has(chaveSlot(item));
  const semSala = (posicao: PosicaoAlocacao) =>
    posicao.idSala !== undefined && !existentes.sala.has(posicao.idSala);
  const itemDeRegraAusente = (item: ResultadoOtimizacao["auditoria"][number]) =>
    item.origem === "personalizada" && !existentes.regra.has(item.idRegra);
  const precisaDeAjuste = ({ travas, resultado }: Cenario) =>
    travas.some((trava) => semLugar(trava) || semSala(trava)) ||
    (resultado !== undefined &&
      (resultado.alocacoes.some((aula) => semLugar(aula) || semSala(aula)) ||
        resultado.auditoria.some(itemDeRegraAusente) ||
        diagnosticoCitaAusente(resultado, existentes) ||
        (resultado.diferencaPerturbacao?.alteracoes ?? []).some(({ idEvento, origem, destino }) =>
          [origem, destino].some((posicao) => semLugar({ ...posicao, idEvento }) || semSala(posicao)),
        )));

  if (!projetoEntrada.cenarios.some(precisaDeAjuste)) {
    return { projeto: projetoEntrada, idsAjustados: [], avisos: [] };
  }

  const projeto = structuredClone(projetoEntrada);
  const contagem = { bancada: 0, excluidas: 0, semSala: 0, diagnosticos: 0 };
  const idsAjustados: string[] = [];
  for (const cenario of projeto.cenarios) {
    if (!precisaDeAjuste(cenario)) continue;
    idsAjustados.push(cenario.id);
    cenario.travas = cenario.travas.filter((trava) => !semLugar(trava));
    for (const trava of cenario.travas) if (semSala(trava)) delete trava.idSala;
    const resultado = cenario.resultado;
    if (!resultado) continue;
    if (diagnosticoCitaAusente(resultado, existentes)) {
      delete cenario.resultado;
      contagem.diagnosticos++;
      continue;
    }
    resultado.alocacoes = resultado.alocacoes.filter((aula) => {
      if (!semLugar(aula)) return true;
      if (existentes.evento.has(aula.idEvento)) contagem.bancada++;
      else contagem.excluidas++;
      return false;
    });
    for (const aula of resultado.alocacoes) {
      if (!semSala(aula)) continue;
      delete aula.idSala;
      contagem.semSala++;
    }
    resultado.auditoria = resultado.auditoria.filter((item) => !itemDeRegraAusente(item));
    delete resultado.diferencaPerturbacao;
  }
  // Sem diagnóstico não há resultado, e perturbação mínima exige uma base com resultado.
  for (const cenario of projeto.cenarios) {
    const { ativa, idCenarioBase, pesos } = cenario.perturbacao;
    if (!ativa || projeto.cenarios.some((item) => item.id === idCenarioBase && item.resultado)) continue;
    cenario.perturbacao = { ativa: false, pesos };
    cenario.opcoesOtimizador.modo = "do_zero";
    delete cenario.resultado?.diferencaPerturbacao;
  }

  const onde = idsAjustados.length > 1 ? ` em ${idsAjustados.length} cenários` : "";
  const avisos = [
    contagem.bancada > 0
      ? `${contar(contagem.bancada, "aula voltou", "aulas voltaram")} para a bancada${onde}.`
      : null,
    contagem.excluidas > 0
      ? `${contar(contagem.excluidas, "aula saiu", "aulas saíram")} da grade${onde}.`
      : null,
    contagem.semSala > 0
      ? `${contar(contagem.semSala, "aula ficou", "aulas ficaram")} sem sala definida${onde}.`
      : null,
    contagem.diagnosticos > 0 ? "O diagnóstico de inviabilidade anterior foi descartado." : null,
  ].filter((aviso) => aviso !== null);
  return { projeto, idsAjustados, avisos };
}

/** Motivos que a interface alcança, ditos com os nomes da escola em vez dos caminhos do contrato. */
function motivoDeRecusa(projeto: ProjetoGrade): string | null {
  const { calendario, entidades, matrizCurricular } = projeto;
  if (matrizCurricular.length === 0) return "A matriz curricular precisa manter ao menos um evento.";
  const limites: [lista: readonly unknown[], maximo: number, itens: string][] = [
    [calendario.turnos, 6, "turnos"],
    [entidades.disciplinas, 200, "disciplinas"],
    [entidades.turmas, 60, "turmas"],
    [entidades.salas, 200, "salas"],
    [entidades.gruposRecursos, 100, "grupos de salas"],
    [entidades.professores, 150, "professores"],
    [matrizCurricular, 1500, "eventos na matriz"],
    [projeto.cenarios, 50, "cenários"],
  ];
  const excedido = limites.find(([lista, maximo]) => lista.length > maximo);
  if (excedido) return `O projeto aceita até ${excedido[1].toLocaleString("pt-BR")} ${excedido[2]}.`;

  const salas = new Map(entidades.salas.map((sala) => [sala.id, sala]));
  for (const turma of entidades.turmas) {
    const sala = turma.idSalaBase === undefined ? undefined : salas.get(turma.idSalaBase);
    if (!sala) continue;
    if (sala.capacidade < turma.quantidadeAlunos) {
      return `${sala.nome} é a sala base de ${turma.nome} e não comporta os ${turma.quantidadeAlunos} alunos da turma.`;
    }
    if (sala.idUnidade !== turma.idUnidade) {
      return `${sala.nome} é a sala base de ${turma.nome}, que fica em outra unidade.`;
    }
  }
  const turmas = new Map(entidades.turmas.map((turma) => [turma.id, turma]));
  const professores = new Map(entidades.professores.map((professor) => [professor.id, professor]));
  for (const evento of matrizCurricular) {
    const disciplina = entidades.disciplinas.find((item) => item.id === evento.idDisciplina)?.nome ?? "O evento";
    const semBase =
      evento.requisitoSala.modo === "sala_base"
        ? evento.idTurmas.map((id) => turmas.get(id)).find((turma) => turma && turma.idSalaBase === undefined)
        : undefined;
    if (semBase) {
      return `${disciplina} pede a sala base na matriz, e ${semBase.nome} está sem sala base definida.`;
    }
    const semHabilitacao = evento.idProfessores
      .map((id) => professores.get(id))
      .find((professor) => professor && !professor.disciplinasHabilitadas.includes(evento.idDisciplina));
    if (semHabilitacao) {
      return `${semHabilitacao.nome} dá ${disciplina} na matriz e precisa continuar com essa habilitação.`;
    }
  }
  return null;
}

/**
 * Última conferência antes de gravar uma edição. O que é gravado precisa poder ser lido de volta: um
 * projeto incoerente não reabre, e no celular a aba descartada em segundo plano recarrega sozinha.
 */
export function conferirProjeto(candidato: ProjetoGrade): ResultadoConferencia {
  const disponibilidade = podarDisponibilidade(candidato);
  const regras = podarRegras(disponibilidade.projeto);
  if (regras.semSentido.length > 0) {
    return {
      ok: false,
      motivo: sobreRegras(
        regras.semSentido,
        "depende do que seria retirado. Ajuste ou exclua a regra antes.",
        "dependem do que seria retirado. Ajuste ou exclua essas regras antes.",
      ),
    };
  }
  const { projeto: solto, idsAjustados, avisos } = soltarDaGrade(regras.projeto);
  avisos.push(...disponibilidade.avisos);
  const regraMudou = regras.ajustadas.length > 0;
  // Uma regra ajustada muda a auditoria de todos os cenários; a cópia preserva o projeto recebido.
  const projeto = regraMudou ? { ...solto, cenarios: structuredClone(solto.cenarios) } : solto;
  const motivo = motivoDeRecusa(projeto);
  if (motivo) return { ok: false, motivo };
  const validado = projetoGradeSchema.safeParse(projeto);
  if (!validado.success) {
    const problema = validado.error.issues[0];
    const detalhe = problema ? [problema.path.join("."), problema.message].filter(Boolean).join(": ") : "contrato v1";
    return { ok: false, motivo: `A alteração não foi aplicada porque deixaria o projeto inválido (${detalhe}).` };
  }
  for (const cenario of projeto.cenarios) {
    if ((regraMudou || idsAjustados.includes(cenario.id)) && cenario.resultado?.status !== "inviavel") {
      sincronizarResultado(projeto, cenario);
    }
  }
  if (regraMudou) {
    avisos.push(sobreRegras(regras.ajustadas, "foi ajustada.", "foram ajustadas."));
  }
  return { ok: true, projeto, avisos };
}

/**
 * Projeto gravado com citações quebradas, ajustado para voltar a abrir. Cada ajuste desfaz a edição que o
 * quebrou ou solta o que ficou sem lugar. Devolve `null` quando o registro não tem conserto automático.
 */
export function recuperarProjeto(gravado: ProjetoGrade): { projeto: ProjetoGrade; ajustes: string[] } | null {
  const ajustes: string[] = [];
  try {
    const projeto = structuredClone(gravado);
    const { calendario, entidades, matrizCurricular, restricoes } = projeto;

    if (Date.parse(projeto.projeto.atualizadoEm) < Date.parse(projeto.projeto.criadoEm)) {
      projeto.projeto.atualizadoEm = projeto.projeto.criadoEm;
      ajustes.push("A data da última edição era anterior à da criação e foi corrigida.");
    }
    const turnosUsados = new Set(entidades.turmas.map((turma) => turma.idTurno));
    if (calendario.turnos.length > 6) {
      const retirados = calendario.turnos
        .filter((turno) => !turnosUsados.has(turno.id))
        .slice(6 - calendario.turnos.length);
      calendario.turnos = calendario.turnos.filter((turno) => !retirados.includes(turno));
      ajustes.push(...retirados.map((turno) => `O turno ${turno.nome}, sem turmas, foi retirado: o limite é de 6.`));
    }
    for (const turno of calendario.turnos) {
      const renumerados = turno.tempos.filter((tempo, posicao) => tempo.indice !== posicao).length;
      turno.tempos.forEach((tempo, posicao) => (tempo.indice = posicao));
      const adiados = encadearTempos(turno.tempos);
      if (terminaDepoisDaMeiaNoite(turno.tempos)) return null;
      if (adiados > 0) ajustes.push(`Os horários do turno ${turno.nome} se sobrepunham e foram adiados. Confira-os.`);
      else if (renumerados > 0) ajustes.push(`Os tempos do turno ${turno.nome} foram renumerados.`);
    }

    for (const turma of entidades.turmas) {
      if (turma.idSalaBase === undefined) continue;
      const sala = entidades.salas.find((item) => item.id === turma.idSalaBase);
      if (!sala) {
        delete turma.idSalaBase;
        ajustes.push(`${turma.nome} ficou sem sala base, porque a sala não existe mais.`);
      } else if (sala.capacidade < turma.quantidadeAlunos || sala.idUnidade !== turma.idUnidade) {
        sala.capacidade = Math.max(sala.capacidade, turma.quantidadeAlunos);
        sala.idUnidade = turma.idUnidade;
        ajustes.push(`${sala.nome} voltou a comportar ${turma.nome}, que a usa como sala base.`);
      }
    }

    const comSalaBase = new Set(entidades.turmas.filter((turma) => turma.idSalaBase).map((turma) => turma.id));
    let semSalaBase = 0;
    for (const evento of matrizCurricular) {
      if (evento.requisitoSala.modo === "sala_base" && !evento.idTurmas.every((id) => comSalaBase.has(id))) {
        evento.requisitoSala = { modo: "qualquer" };
        semSalaBase++;
      }
      for (const professor of entidades.professores) {
        if (!evento.idProfessores.includes(professor.id)) continue;
        if (professor.disciplinasHabilitadas.includes(evento.idDisciplina)) continue;
        professor.disciplinasHabilitadas.push(evento.idDisciplina);
        ajustes.push(`${professor.nome} voltou a ter a habilitação que usa na matriz.`);
      }
    }
    if (semSalaBase > 0) {
      ajustes.push(
        `${contar(semSalaBase, "evento passou", "eventos passaram")} a aceitar qualquer sala, porque a turma está sem sala base.`,
      );
    }
    if (matrizCurricular.length === 0) {
      const professor = entidades.professores[0];
      const idDisciplina = professor?.disciplinasHabilitadas[0];
      const turma = entidades.turmas[0];
      if (!professor || !idDisciplina || !turma) return null;
      matrizCurricular.push({
        id: gerarId(`ev_${turma.id}_${idDisciplina}`, []),
        idDisciplina,
        idTurmas: [turma.id],
        idProfessores: [professor.id],
        aulasSemanais: 1,
        padraoBlocos: [1],
        modoGeminacao: "livre",
        permiteDividirNoIntervalo: false,
        maximoAulasPorDia: 1,
        requisitoSala: { modo: "qualquer" },
      });
      ajustes.push("A matriz curricular estava vazia e recebeu um evento provisório.");
    }

    const { semSentido } = podarRegras(projeto);
    const perdidas = new Set(semSentido.map((regra) => regra.id));
    restricoes.regrasPersonalizadas = restricoes.regrasPersonalizadas.filter((regra) => !perdidas.has(regra.id));
    for (const regra of semSentido) {
      ajustes.push(`A regra “${regra.rotulo}” foi retirada: dependia de cadastros que não existem mais.`);
    }

    const conferido = conferirProjeto(projeto);
    if (!conferido.ok) return null;
    return { projeto: conferido.projeto, ajustes: [...new Set([...ajustes, ...conferido.avisos])] };
  } catch {
    // Registro fora do formato esperado: quem chama informa que o projeto não abre.
    return null;
  }
}
