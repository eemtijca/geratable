// Salva o backup .grade.json do projeto ativo e atualiza o indicador local de backup pendente.
import { ErroSalvamentoArquivo, salvarProjetoGradeInteligente } from "./arquivo-grade";
import { useArmazenamentoProjeto } from "../estado/armazenamento";

export type ResultadoBackupProjeto =
  | { tipo: "salvo"; modo: "handle" | "download"; nomeArquivo: string }
  | { tipo: "cancelado" }
  | { tipo: "erro"; mensagem: string };

export async function salvarBackupProjetoAtivo(
  projetoId?: string,
): Promise<ResultadoBackupProjeto> {
  const estado = useArmazenamentoProjeto.getState();
  const projeto = estado.projetoAtivo;
  if (!projeto) return { tipo: "erro", mensagem: "Nenhum projeto ativo para salvar." };
  if (projetoId && projeto.projeto.id !== projetoId) {
    return { tipo: "erro", mensagem: "O projeto ativo mudou durante o salvamento." };
  }
  try {
    const resultado = await salvarProjetoGradeInteligente(projeto);
    if (resultado.modo === "cancelado") return { tipo: "cancelado" };
    await estado.marcarBackupRealizado(resultado.nomeArquivo);
    return { tipo: "salvo", modo: resultado.modo, nomeArquivo: resultado.nomeArquivo };
  } catch (erro) {
    return {
      tipo: "erro",
      mensagem:
        erro instanceof ErroSalvamentoArquivo || erro instanceof Error
          ? erro.message
          : "Não foi possível salvar o backup .grade.json.",
    };
  }
}
