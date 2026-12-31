import type { Cenario } from "../contratos/cenarios";
import type { ProjetoGrade } from "../contratos/projetoGrade";
import { intervalosDeProfessores } from "./apresentacaoOtimizacao";
import { lerAuditoria } from "./auditoriaLegivel";
import { listarDestinos, moverBloco } from "./grade";
import { aulasDe, detalharGrade, type AulaNaGrade } from "./gradeAnalise";
import { chaveSlot, obterBlocoDaAlocacao } from "./gradeBlocos";
import { nomeDiaSemanaCompleto } from "./utilidades";

function repeticoes(aulas: AulaNaGrade[]) {
  const quantidades = new Map<string, number>();
  for (const aula of aulas) {
    const texto = `${aula.disciplina.nome} se repete no mesmo dia, ${nomeDiaSemanaCompleto(aula.dia)}.`;
    quantidades.set(texto, (quantidades.get(texto) ?? 0) + 1);
  }
  return quantidades;
}

/** Prévia da operação comum de troca. A confirmação pode gravar a mudança inteira em um único passo. */
export function preverTrocaSimples(
  projeto: ProjetoGrade,
  cenario: Cenario,
  idTurma: string,
  de: string,
  para: string,
) {
  const recusar = (motivo: string) => ({ ok: false as const, motivo });
  const aulas = aulasDe(detalharGrade(projeto, cenario), "turma", idTurma);
  const primeira = aulas.find((a) => a.id === de);
  const segunda = aulas.find((a) => a.id === para);
  if (!primeira || !segunda || de === para) return recusar("Escolha duas aulas diferentes da mesma turma.");
  if (primeira.idEvento === segunda.idEvento)
    return recusar("As duas aulas já têm a mesma disciplina e o mesmo professor. Escolha outra combinação.");
  if (primeira.travada || segunda.travada)
    return recusar("Uma das aulas está fixa. Destrave no Modo avançado antes de trocar.");
  if (
    [primeira, segunda].some(
      (a) =>
        a.turmas.length !== 1 ||
        a.professores.length !== 1 ||
        obterBlocoDaAlocacao(projeto, cenario.resultado!.alocacoes, a.id)?.length !== 1,
    )
  ) {
    return recusar("Uma das aulas faz parte de um conjunto. Use o Modo avançado para mover o conjunto.");
  }
  const destino = listarDestinos(projeto, cenario.id, de).find((d) => d.chave === chaveSlot(segunda));
  if (!destino || destino.estado !== "troca" || destino.idAlocacaoTroca !== para || destino.aulas.length !== 2) {
    return recusar(
      destino?.motivo
        ? `${destino.motivo}. Escolha outra aula.`
        : "A troca afetaria outras aulas. Revise no Modo avançado.",
    );
  }
  const operacao = moverBloco(projeto, cenario.id, de, destino);
  if (!operacao.ok) return operacao;
  const depois = operacao.projeto.cenarios.find((c) => c.id === cenario.id)!;
  const antes = lerAuditoria(projeto, cenario.id);
  const agora = lerAuditoria(operacao.projeto, cenario.id);
  const consequencias: string[] = [];
  const vagas = intervalosDeProfessores(projeto, cenario);
  for (const v of intervalosDeProfessores(operacao.projeto, depois)) {
    if ((vagas.find((a) => a.id === v.id && a.dia === v.dia)?.quantidade ?? 0) < v.quantidade)
      consequencias.push(v.texto);
  }
  const repetidas = repeticoes(aulas);
  const novas = aulasDe(detalharGrade(operacao.projeto, depois), "turma", idTurma);
  for (const [texto, n] of repeticoes(novas)) {
    if (n > 1 && n > (repetidas.get(texto) ?? 0)) consequencias.push(texto);
  }
  for (const item of agora.violados) {
    const anterior = antes.violados.find((a) => a.titulo === item.titulo);
    if (item.violacoes <= (anterior?.violacoes ?? 0)) continue;
    if (item.obrigatorio) return recusar(`Esta troca desrespeita uma condição obrigatória. ${item.titulo}.`);
    consequencias.push(`Uma preferência será menos atendida. ${item.titulo}.`);
  }
  if (!consequencias.length)
    consequencias.push("A conferência não encontrou novas dificuldades para as aulas ou as preferências.");
  return { ...operacao, consequencias };
}
