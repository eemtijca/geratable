// Backup .grade.json do projeto aberto, com o texto que conta o resultado em qualquer tela.
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { salvarProjetoGrade } from "./arquivo-grade";

/** Salva o backup e zera a contagem de alterações pendentes. Devolve `null` se a pessoa desiste de escolher o arquivo. */
export async function salvarBackup(
  opcoes?: { copia?: boolean },
): Promise<{ tipo: "sucesso" | "erro"; texto: string } | null> {
  const { projetoAtivo, marcarBackupRealizado } = useArmazenamentoProjeto.getState();
  if (!projetoAtivo) return null;
  try {
    const resultado = await salvarProjetoGrade(projetoAtivo, opcoes);
    if (resultado.modo === "cancelado") return null;
    await marcarBackupRealizado(resultado.nomeArquivo);
    const { modo, nomeArquivo } = resultado;
    return { tipo: "sucesso", texto: modo === "handle" ? `Salvo em ${nomeArquivo}` : `Backup baixado: ${nomeArquivo}` };
  } catch (erro) {
    return { tipo: "erro", texto: erro instanceof Error ? erro.message : "Não foi possível salvar o backup." };
  }
}
