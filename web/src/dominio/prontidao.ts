// Pré-validador de prontidão dos cadastros, saldo docente e preenchimento da matriz.
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { PALETA_DISCIPLINAS } from "./identidade";
import type { EtapaProntidao, EstadoProntidao, PreenchimentoTurma, RelatorioProntidao, SaldoProfessor } from "./tipos";
import { contar } from "./utilidades";

/** Um problema por item; `false` quando ele não existe. */
type Faltas = (string | false)[];

function montarEtapa(
  chave: EtapaProntidao["chave"],
  titulo: string,
  bloqueios: Faltas,
  pendencias: Faltas,
): EtapaProntidao {
  const impedem = bloqueios.filter((falta) => falta !== false);
  const faltas = [...impedem, ...pendencias.filter((falta) => falta !== false)];
  const estado: EstadoProntidao = impedem.length > 0 ? "vermelho" : faltas.length > 0 ? "ambar" : "verde";
  const resumo = new Intl.ListFormat("pt-BR").format(faltas);
  return { chave, titulo, estado, resumo: resumo.charAt(0).toLocaleUpperCase("pt-BR") + resumo.slice(1) };
}

/** Aulas atribuídas sobre a carga máxima e, quando há problema, qual é ele. */
export function descreverCarga(saldo: SaldoProfessor): string {
  const { aulasAtribuidas, cargaSemanalMinima, cargaSemanalMaxima, saldoFolga } = saldo;
  const carga = `${aulasAtribuidas} de ${contar(cargaSemanalMaxima, "aula", "aulas")}`;
  if (aulasAtribuidas > cargaSemanalMaxima) return `${carga}, acima do máximo`;
  if (saldoFolga < 0) return `${carga}, ${contar(-saldoFolga, "horário livre a menos", "horários livres a menos")}`;
  if (aulasAtribuidas < cargaSemanalMinima) return `${carga}, abaixo do mínimo de ${cargaSemanalMinima}`;
  if (saldoFolga === 0) return `${carga}, sem folga`;
  return carga;
}

export function calcularProntidao(projeto: ProjetoGrade): RelatorioProntidao {
  const { calendario, entidades, matrizCurricular } = projeto;
  const dias = new Set(calendario.diasLetivos);
  const totalSlotsCalendario = calendario.turnos.reduce((soma, t) => soma + t.tempos.length, 0);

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

  const salaPorId = new Map(entidades.salas.map((sala) => [sala.id, sala]));
  const idsTurnos = new Set(calendario.turnos.map((turno) => turno.id));
  const unidadesComSala = new Set(entidades.salas.map((sala) => sala.idUnidade));
  const repete = (valores: string[]) => new Set(valores.map((v) => v.toLowerCase())).size !== valores.length;
  const quantos = (itens: unknown[], singular: string, plural: string) =>
    itens.length > 0 && contar(itens.length, singular, plural);

  // Cada causa aparece em uma etapa só: aquela em que se corrige.
  const etapas: EtapaProntidao[] = [
    montarEtapa(
      "calendario",
      "Calendário e turnos",
      [totalSlotsCalendario === 0 && "nenhum turno com tempos de aula"],
      [dias.size < 5 && `só ${contar(dias.size, "dia letivo", "dias letivos")} na semana`],
    ),
    montarEtapa(
      "espacos",
      "Espaços",
      [entidades.salas.length === 0 && "nenhuma sala cadastrada"],
      [
        quantos(
          entidades.turmas.filter((turma) => {
            const sala = turma.idSalaBase ? salaPorId.get(turma.idSalaBase) : undefined;
            return sala !== undefined && sala.capacidade < turma.quantidadeAlunos;
          }),
          "turma não cabe na sala base",
          "turmas não cabem na sala base",
        ),
        entidades.salas.length > 0 &&
          quantos(
            entidades.unidades.filter((unidade) => !unidadesComSala.has(unidade.id)),
            "unidade sem sala",
            "unidades sem sala",
          ),
      ],
    ),
    montarEtapa(
      "disciplinas",
      "Disciplinas",
      [entidades.disciplinas.length === 0 && "nenhuma disciplina cadastrada"],
      [
        // Com mais disciplinas que cores na paleta, a repetição não tem conserto.
        entidades.disciplinas.length <= PALETA_DISCIPLINAS.length &&
          repete(entidades.disciplinas.map((d) => d.corHex)) &&
          "cores repetidas",
        repete(entidades.disciplinas.map((d) => d.sigla)) && "siglas repetidas",
      ],
    ),
    montarEtapa(
      "turmas",
      "Turmas e subgrupos",
      [
        entidades.turmas.length === 0 && "nenhuma turma cadastrada",
        quantos(entidades.turmas.filter((t) => !idsTurnos.has(t.idTurno)), "turma sem turno", "turmas sem turno"),
      ],
      [quantos(entidades.turmas.filter((t) => !t.idSalaBase), "turma sem sala base", "turmas sem sala base")],
    ),
    montarEtapa(
      "professores",
      "Professores e disponibilidade",
      [
        quantos(
          professores.filter((p) => p.aulasAtribuidas > p.cargaSemanalMaxima),
          "professor acima da carga máxima",
          "professores acima da carga máxima",
        ),
        quantos(
          professores.filter((p) => p.saldoFolga < 0),
          "professor com mais aulas que horários livres",
          "professores com mais aulas que horários livres",
        ),
      ],
      [
        entidades.professores.length === 0 && "nenhum professor cadastrado",
        quantos(
          professores.filter((p) => p.aulasAtribuidas < p.cargaSemanalMinima),
          "professor abaixo da carga mínima",
          "professores abaixo da carga mínima",
        ),
        quantos(
          professores.filter((p) => p.saldoFolga === 0),
          "professor sem folga",
          "professores sem folga",
        ),
      ],
    ),
    montarEtapa(
      "matriz",
      "Matriz curricular",
      [
        matrizCurricular.length === 0 && "nenhuma aula cadastrada",
        quantos(
          turmas.filter((t) => t.capacidadeSemanal === 0),
          "turma sem tempos no turno",
          "turmas sem tempos no turno",
        ),
        quantos(
          turmas.filter((t) => t.capacidadeSemanal > 0 && t.aulasPlanejadas > t.capacidadeSemanal),
          "turma com mais aulas que tempos",
          "turmas com mais aulas que tempos",
        ),
      ],
      matrizCurricular.length === 0
        ? []
        : [
            quantos(turmas.filter((t) => t.aulasPlanejadas === 0), "turma sem aulas", "turmas sem aulas"),
            quantos(
              matrizCurricular.filter((evento) => evento.idProfessores.length === 0),
              "evento sem professor",
              "eventos sem professor",
            ),
          ],
    ),
  ];

  return { etapas, professores, turmas };
}

export function calcularPenalidadePeso(valor: number, peso: number): number {
  return Math.max(0, Math.min(1_000_000_000, valor * peso));
}
