import { excluirDoCadastro, porQueNaoExcluir, type Cadastro } from "../../dominio/cadastros";
import { impactoAlteracao } from "../../dominio/preparacao";
import { contar, enumerar } from "../../dominio/utilidades";
import { gravar } from "../edicao";
import { useGuia } from "./base";

/** Nunca remove em cascata o planejamento ou professores que ainda usam um cadastro. */
export function useExclusao() {
  const { dados, ir, confirmar, rascunho } = useGuia();
  return (tipo: Exclude<Cadastro, "gruposRecursos">, item: { id: string; nome: string }) => {
    const motivo = porQueNaoExcluir(dados, tipo, item.id);
    const impacto = tipo === "turmas" && impactoAlteracao(dados, "turma", item.id);
    const usadas = dados.matrizCurricular.filter((a) =>
      tipo === "turmas"
        ? a.idTurmas.includes(item.id)
        : tipo === "disciplinas"
          ? a.idDisciplina === item.id
          : tipo === "professores"
            ? a.idProfessores.includes(item.id)
            : a.requisitoSala.idSala === item.id,
    );
    const aulas = usadas.reduce((s, a) => s + a.aulasSemanais, 0);
    const vinculos =
      tipo === "disciplinas"
        ? dados.entidades.professores.filter((p) => p.disciplinasHabilitadas.includes(item.id)).length
        : tipo === "salas"
          ? dados.entidades.turmas.filter((t) => t.idSalaBase === item.id).length
          : 0;
    if (motivo && !(rascunho && motivo.startsWith("O cadastro precisa manter"))) {
      const detalhe = impacto
        ? `Isso afeta ${impacto.resumo}. Revise ${enumerar(impacto.fases)}.`
        : `Revise ${contar(aulas, "aula", "aulas")} em Aulas de cada turma e ${contar(vinculos, "vínculo", "vínculos")} nos cadastros.`;
      confirmar({
        titulo: `${item.nome} ainda está em uso`,
        explicacao: `${motivo.replace("na matriz curricular", "nas aulas das turmas")} ${detalhe} Nada foi removido.`,
        acao: aulas ? "Rever aulas" : "Rever cadastros",
        realizar: () =>
          ir(aulas ? "aulas" : tipo === "disciplinas" ? "professores" : tipo, { idTurma: usadas[0]?.idTurmas[0] }),
      });
      return;
    }
    const salas =
      tipo === "disciplinas"
        ? dados.entidades.salas.filter((s) => s.disciplinasExclusivas.includes(item.id)).length
        : 0;
    confirmar({
      titulo: `Excluir ${item.nome}?`,
      perigo: true,
      acao: "Excluir",
      explicacao: salas
        ? `Em Turmas e salas, ${contar(salas, "sala perderá", "salas perderão")} o vínculo com esta disciplina.`
        : "O cadastro será removido. Nenhuma aula ou outro cadastro será excluído junto.",
      realizar: () => {
        gravar((p) => excluirDoCadastro(p, tipo, item.id), `${item.nome} saiu do cadastro.`);
      },
    });
  };
}
