// Auxiliares dos testes de contrato em Vitest.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  projetoGradeSchema,
  type ProjetoGrade,
  type ResultadoOtimizacao,
} from "../contratos/indice";

export const RAIZ_REPOSITORIO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

export const ARQUIVOS_CENARIOS = [
  "01_escola_pequena_referencia.grade.json",
  "02_escola_media_multiturno.grade.json",
  "03_tempo_integral_tecnico.grade.json",
  "04_turnos_duracoes_diferentes.grade.json",
  "05_escola_grande_estresse_vps.grade.json",
  "06_inviavel_iis_combinatorio.grade.json",
  "07_perturbacao_minima_meio_semestre.grade.json",
  "08_catalogo_completo_regras.grade.json",
] as const;

export function caminhoCenario(arquivo: string): string {
  return path.join(RAIZ_REPOSITORIO, "benchmarks", "cenarios", arquivo);
}

export function lerTextoCenario(arquivo: string): string {
  return fs.readFileSync(caminhoCenario(arquivo), "utf8");
}

export function lerProjetoCenario(arquivo: string): ProjetoGrade {
  return projetoGradeSchema.parse(JSON.parse(lerTextoCenario(arquivo)));
}

export function criarResultadoIis(projeto06: ProjetoGrade): ResultadoOtimizacao {
  const regras = projeto06.restricoes.regrasPersonalizadas;
  const eventoLab = projeto06.matrizCurricular.find(
    (evento) =>
      evento.requisitoSala.modo === "sala_especifica" &&
      evento.requisitoSala.idSala === "lab_unico",
  );
  if (!eventoLab || !regras[0] || !regras[1]) {
    throw new Error("Cenário 06 sem eventos ou regras esperados");
  }
  return {
    status: "inviavel",
    versaoMotor: "1.0.0-fase-1",
    resolvidoEm: "2026-03-01T10:00:00-03:00",
    metricas: {
      tempoMontagemMs: 320,
      tempoBuscaMs: 1850,
      picoMemoriaMb: 148.5,
      custoTotal: 0,
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 0,
      otimoComprovado: false,
    },
    alocacoes: [],
    auditoria: [
      {
        id: "aud_iis_01",
        idRegra: regras[0].id,
        origem: "personalizada",
        rigor: "obrigatoria",
        satisfeita: false,
        violacoes: 1,
        penalidade: 1,
        descricao: "A restrição de faixa horária do laboratório integra o núcleo mínimo.",
      },
      {
        id: "aud_iis_02",
        idRegra: "janelasProfessores",
        origem: "global",
        rigor: "preferencial",
        satisfeita: true,
        violacoes: 0,
        penalidade: 0,
        descricao: "A diretriz global foi verificada fora do núcleo.",
      },
    ],
    diagnosticoInviabilidade: {
      tempoCalculoMs: 610,
      minimalidadeVerificada: true,
      resumo:
        "O laboratório único não comporta os dez blocos rígidos com três eventos restritos aos mesmos dois blocos.",
      regrasConflitantes: [
        {
          origem: "personalizada",
          idRegra: regras[0].id,
          entidades: [eventoLab.id],
          descricao: "Evento restrito a dois blocos de laboratório.",
        },
        {
          origem: "personalizada",
          idRegra: regras[1].id,
          entidades: [eventoLab.id],
          descricao: "Segundo evento restrito aos mesmos blocos.",
        },
      ],
      acoesSugeridas: [
        {
          id: "acao_iis_01",
          descricao: "Remover a restrição de faixa horária de um dos eventos.",
          idsRegras: [regras[0].id],
        },
      ],
    },
  };
}

export function criarResultadoPerturbacao(projeto07: ProjetoGrade): ResultadoOtimizacao {
  const base = projeto07.cenarios[0];
  const perturbacao = projeto07.cenarios[1];
  const alocacao = base?.resultado?.alocacoes[0];
  if (!base || !perturbacao || !alocacao || !perturbacao.perturbacao.idCenarioBase) {
    throw new Error("Cenário 07 sem base ou alocação");
  }
  const turno = projeto07.calendario.turnos.find((t) => t.id === alocacao.idTurno);
  if (!turno) throw new Error("Turno da alocação inexistente");
  let outroIndice = alocacao.indiceTempo === 0 ? 1 : 0;
  if (outroIndice >= turno.tempos.length) outroIndice = 0;
  const posicaoBase = {
    dia: alocacao.dia,
    idTurno: alocacao.idTurno,
    indiceTempo: alocacao.indiceTempo,
    ...(alocacao.idSala ? { idSala: alocacao.idSala } : {}),
  };
  const posicaoDestino = {
    dia: alocacao.dia,
    idTurno: alocacao.idTurno,
    indiceTempo: outroIndice,
    ...(alocacao.idSala ? { idSala: alocacao.idSala } : {}),
  };
  return {
    status: "viavel",
    versaoMotor: "1.0.0-fase-1",
    resolvidoEm: "2026-04-10T12:00:00-03:00",
    metricas: {
      tempoMontagemMs: 700,
      tempoBuscaMs: 12000,
      picoMemoriaMb: 500.25,
      custoTotal: 100,
      penalidadeObrigatoria: 0,
      penalidadePreferencial: 100,
      folgaRelativa: 0.01,
      otimoComprovado: false,
    },
    alocacoes: [{ ...alocacao, id: "aloc_pert_01", indiceTempo: outroIndice }],
    auditoria: [
      {
        id: "aud_pert_01",
        idRegra: "choques_estruturais",
        origem: "estrutural",
        rigor: "obrigatoria",
        satisfeita: true,
        violacoes: 0,
        penalidade: 0,
        descricao: "Verificação estrutural de choques concluída.",
      },
    ],
    diferencaPerturbacao: {
      idCenarioBase: perturbacao.perturbacao.idCenarioBase,
      totaisPreservados: 579,
      totaisAlterados: 1,
      percentualPreservado: 99.83,
      contagemPorSeveridade: {
        novoDiaProfessor: 0,
        mudancaDiaTurma: 0,
        trocaHorarioMesmoDia: 1,
      },
      alteracoes: [
        {
          id: "alt_01",
          idEvento: alocacao.idEvento,
          severidade: "troca_horario_mesmo_dia",
          origem: posicaoBase,
          destino: posicaoDestino,
        },
      ],
    },
  };
}

export function encontrarNulos(valor: unknown, caminho = "(raiz)"): string[] {
  if (valor === null) return [caminho];
  if (Array.isArray(valor)) {
    return valor.flatMap((item, indice) => encontrarNulos(item, `${caminho}[${indice}]`));
  }
  if (typeof valor === "object") {
    return Object.entries(valor as Record<string, unknown>).flatMap(([chave, item]) =>
      encontrarNulos(item, caminho === "(raiz)" ? chave : `${caminho}.${chave}`),
    );
  }
  return [];
}
