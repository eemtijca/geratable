// Backup .grade.json do projeto aberto, a pedido de qualquer tela.
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { avisar } from "../estado/aviso";
import { salvarProjetoGrade } from "./arquivo-grade";

/** Salva o backup e zera a contagem de alterações pendentes. Desistir de escolher o arquivo não muda nada. */
export async function salvarBackup(opcoes?: { copia?: boolean }): Promise<void> {
  const { projetoAtivo, marcarBackupRealizado } = useArmazenamentoProjeto.getState();
  if (!projetoAtivo) return;
  const resultado = await salvarProjetoGrade(projetoAtivo, opcoes);
  if (resultado.modo === "cancelado") return;
  const { modo, nomeArquivo } = resultado;
  await marcarBackupRealizado(nomeArquivo);
  avisar({ tipo: "sucesso", texto: modo === "handle" ? `Salvo em ${nomeArquivo}` : `Backup baixado: ${nomeArquivo}` });
}
