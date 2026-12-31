// Auxiliares das suítes de grade: projetos sintéticos com resultados reais do MotorCli.
import fs from "node:fs";
import path from "node:path";
import { ARQUIVOS_CENARIOS, RAIZ_REPOSITORIO, lerProjetoCenario } from "./auxiliares";
import { projetoGradeSchema, resultadoOtimizacaoSchema, type ProjetoGrade, type ResultadoOtimizacao } from "../contratos/indice";
import type { Alocacao } from "../contratos/resultado";
import { obterBlocosEvento } from "../dominio/gradeBlocos";
import { indexarPorId } from "../dominio/utilidades";

export function lerResultadoMotor(numero: number): ResultadoOtimizacao {
  const nome = `resultado_${String(numero).padStart(2, "0")}.json`;
  const texto = fs.readFileSync(
    path.join(RAIZ_REPOSITORIO, "web", "src", "testes", "fixtures", "saidas-motor", nome),
    "utf8",
  );
  return resultadoOtimizacaoSchema.parse(JSON.parse(texto));
}

export function projetoComResultado(
  numeroCenario: number,
  indiceCenario = 0,
): { projeto: ProjetoGrade; resultado: ResultadoOtimizacao } {
  const arquivo = ARQUIVOS_CENARIOS[numeroCenario - 1]!;
  const projeto = lerProjetoCenario(arquivo);
  const resultado = lerResultadoMotor(numeroCenario);
  const cenario = projeto.cenarios[indiceCenario];
  if (!cenario) throw new Error("Cenário de teste inexistente");
  cenario.resultado = structuredClone(resultado);
  return { projeto: projetoGradeSchema.parse(projeto), resultado };
}

export function projetoComResultadoSemValidar(
  numeroCenario: number,
  indiceCenario = 0,
): { projeto: ProjetoGrade; resultado: ResultadoOtimizacao } {
  const arquivo = ARQUIVOS_CENARIOS[numeroCenario - 1]!;
  const projeto = lerProjetoCenario(arquivo);
  const resultado = lerResultadoMotor(numeroCenario);
  const cenario = projeto.cenarios[indiceCenario];
  if (!cenario) throw new Error("Cenário de teste inexistente");
  cenario.resultado = structuredClone(resultado);
  return { projeto, resultado };
}

/**
 * Cada bloco de aulas seguidas, com a turma dele sem nenhuma outra aula: o bloco tem para onde ir, e as salas e os
 * professores continuam ocupados pelas outras turmas.
 */
export function* comATurmaVaga(
  { calendario, matrizCurricular, cenarios }: ProjetoGrade,
  escolher: (aula: Alocacao, outra: Alocacao) => boolean = () => true,
) {
  const [cenario] = cenarios;
  const resultado = cenario!.resultado!;
  const { alocacoes } = resultado;
  cenario!.travas = [];
  const eventos = indexarPorId(matrizCurricular);
  for (const evento of matrizCurricular) {
    const [bloco] = obterBlocosEvento(calendario.turnos, evento, alocacoes).filter(
      ([primeira, ...outras]) => outras.length > 0 && outras.some((outra) => escolher(primeira, outra)),
    );
    if (!bloco) continue;
    resultado.alocacoes = alocacoes.filter(
      (aula) => bloco.includes(aula) || !eventos.get(aula.idEvento)!.idTurmas.some((id) => evento.idTurmas.includes(id)),
    );
    yield { bloco, evento, resultado };
  }
  resultado.alocacoes = alocacoes;
}
