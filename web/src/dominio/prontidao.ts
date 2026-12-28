// Pré-validador de prontidão dos cadastros, saldo docente e preenchimento da matriz.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import type { EtapaProntidao, EstadoProntidao, PreenchimentoTurma, RelatorioProntidao, SaldoProfessor } from "./tipos";

function estadoPorSeveridade(pendencias: number, bloqueios: number): EstadoProntidao {
  if (bloqueios > 0) return "vermelho";
  if (pendencias > 0) return "ambar";
  return "verde";
}

export function calcularProntidao(projeto: ProjetoGrade): RelatorioProntidao {
  const { calendario, entidades, matrizCurricular, restricoes } = projeto;
  const dias = new Set(calendario.diasLetivos);
  const totalSlotsCalendario = calendario.turnos.reduce((soma, t) => soma + t.tempos.length, 0);

  const turmaPorId = new Map(entidades.turmas.map((t) => [t.id, t]));
  for (const turma of entidades.turmas) void turmaPorId.get(turma.id);

  const professores: SaldoProfessor[] = entidades.professores.map((professor) => {
    let aulasAtribuidas = 0;
    for (const evento of matrizCurricular) {
      if (evento.idProfessores.includes(professor.id)) aulasAtribuidas += evento.aulasSemanais;
    }
    let horariosDisponiveis = 0;
    for (const dia of dias) {
      for (const turno of calendario.turnos) {
        const indisp = new Set(
          professor.disponibilidade
            .filter((d) => d.dia === dia && d.idTurno === turno.id && d.status === "indisponivel")
            .map((d) => d.indiceTempo),
        );
        for (const tempo of turno.tempos) {
          if (!indisp.has(tempo.indice)) horariosDisponiveis++;
        }
      }
    }
    const saldoFolga = horariosDisponiveis - aulasAtribuidas;
    const estado: EstadoProntidao =
      aulasAtribuidas > professor.cargaSemanalMaxima || saldoFolga < 0
        ? "vermelho"
        : aulasAtribuidas < professor.cargaSemanalMinima || saldoFolga === 0
          ? "ambar"
          : "verde";
    return {
      idProfessor: professor.id,
      nome: professor.nome,
      aulasAtribuidas,
      cargaSemanalMaxima: professor.cargaSemanalMaxima,
      cargaSemanalMinima: professor.cargaSemanalMinima,
      horariosDisponiveis,
      saldoFolga,
      estado,
    };
  });

  const turmas: PreenchimentoTurma[] = entidades.turmas.map((turma) => {
    const turno = calendario.turnos.find((t) => t.id === turma.idTurno);
    const capacidadeSemanal = dias.size * (turno?.tempos.length ?? 0);
    let aulasPlanejadas = 0;
    for (const evento of matrizCurricular) {
      if (evento.idTurmas.includes(turma.id)) aulasPlanejadas += evento.aulasSemanais;
    }
    const taxaPreenchimento =
      capacidadeSemanal > 0 ? (aulasPlanejadas / capacidadeSemanal) * 100 : 0;
    const estado: EstadoProntidao =
      capacidadeSemanal === 0 || aulasPlanejadas > capacidadeSemanal
        ? "vermelho"
        : aulasPlanejadas === 0
          ? "ambar"
          : "verde";
    return {
      idTurma: turma.id,
      nome: turma.nome,
      aulasPlanejadas,
      capacidadeSemanal,
      taxaPreenchimento,
      estado,
    };
  });

  const etapas: EtapaProntidao[] = [];
  {
    let bloqueios = 0;
    let pendencias = 0;
    if (calendario.turnos.length === 0 || totalSlotsCalendario === 0) bloqueios++;
    if (dias.size < 5) pendencias++;
    const estado = estadoPorSeveridade(pendencias, bloqueios);
    etapas.push({
      chave: "calendario",
      titulo: "Calendário e turnos",
      estado,
      contagem: calendario.turnos.length,
      resumo: `${dias.size} dia(s) letivo(s) · ${calendario.turnos.length} turno(s) · ${totalSlotsCalendario} tempo(s)`,
    });
  }
  {
    let bloqueios = 0;
    let pendencias = 0;
    if (entidades.salas.length === 0) bloqueios++;
    for (const turma of entidades.turmas) {
      const sala = entidades.salas.find((s) => s.id === turma.idSalaBase);
      if (!sala || sala.capacidade < turma.quantidadeAlunos) pendencias++;
    }
    const salasPorUnidade = new Set(entidades.salas.map((s) => s.idUnidade));
    for (const unidade of entidades.unidades) if (!salasPorUnidade.has(unidade.id)) pendencias++;
    const estado = estadoPorSeveridade(pendencias, bloqueios);
    etapas.push({
      chave: "espacos",
      titulo: "Espaços",
      estado,
      contagem: entidades.salas.length,
      resumo: `${entidades.salas.length} sala(s) · ${entidades.gruposRecursos.length} grupo(s) de recursos`,
    });
  }
  {
    let bloqueios = 0;
    let pendencias = 0;
    if (entidades.disciplinas.length === 0) bloqueios++;
    const cores = new Set(entidades.disciplinas.map((d) => d.corHex.toLowerCase()));
    const siglas = new Set(entidades.disciplinas.map((d) => d.sigla.toLowerCase()));
    if (cores.size !== entidades.disciplinas.length) pendencias++;
    if (siglas.size !== entidades.disciplinas.length) pendencias++;
    const estado = estadoPorSeveridade(pendencias, bloqueios);
    etapas.push({
      chave: "disciplinas",
      titulo: "Disciplinas",
      estado,
      contagem: entidades.disciplinas.length,
      resumo: `${entidades.disciplinas.length} disciplina(s) · ${cores.size} cor(es) distinta(s)`,
    });
  }
  {
    let bloqueios = 0;
    let pendencias = 0;
    if (entidades.turmas.length === 0) bloqueios++;
    for (const turma of entidades.turmas) {
      if (!turma.idSalaBase) pendencias++;
      if (!calendario.turnos.some((t) => t.id === turma.idTurno)) bloqueios++;
    }
    const estado = estadoPorSeveridade(pendencias, bloqueios);
    const subgrupos = entidades.turmas.filter((t) => t.idTurmaPai).length;
    etapas.push({
      chave: "turmas",
      titulo: "Turmas e subgrupos",
      estado,
      contagem: entidades.turmas.length,
      resumo: `${entidades.turmas.length} turma(s) · ${subgrupos} subgrupo(s)`,
    });
  }
  {
    let bloqueios = 0;
    let pendencias = 0;
    if (entidades.professores.length === 0) pendencias++;
    for (const saldo of professores) {
      if (saldo.estado === "vermelho") bloqueios++;
      else if (saldo.estado === "ambar") pendencias++;
    }
    if (matrizCurricular.some((e) => e.idProfessores.length === 0)) pendencias++;
    const estado = estadoPorSeveridade(pendencias, bloqueios);
    etapas.push({
      chave: "professores",
      titulo: "Professores e disponibilidade",
      estado,
      contagem: entidades.professores.length,
      resumo: `${entidades.professores.length} professor(es) · ${professores.filter((p) => p.estado === "vermelho").length} sem folga`,
    });
  }
  {
    let bloqueios = 0;
    let pendencias = 0;
    if (matrizCurricular.length === 0) bloqueios++;
    if (turmas.some((t) => t.estado === "vermelho")) bloqueios++;
    if (turmas.some((t) => t.aulasPlanejadas === 0)) pendencias++;
    if (professores.some((p) => p.estado === "vermelho")) bloqueios++;
    if (matrizCurricular.some((e) => e.idProfessores.length === 0)) pendencias++;
    if (restricoes.regrasPersonalizadas.some((r) => r.ativa && r.rigor === "obrigatoria")) pendencias++;
    const estado = estadoPorSeveridade(pendencias, bloqueios);
    etapas.push({
      chave: "matriz",
      titulo: "Matriz curricular",
      estado,
      contagem: matrizCurricular.length,
      resumo: `${matrizCurricular.length} evento(s) · ${turmas.filter((t) => t.aulasPlanejadas === 0).length} turma(s) sem aulas`,
    });
  }

  return { etapas, professores, turmas };
}

export function calcularPenalidadePeso(valor: number, peso: number): number {
  return Math.max(0, Math.min(1_000_000_000, valor * peso));
}
