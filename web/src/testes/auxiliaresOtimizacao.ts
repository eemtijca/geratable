// Um servidor de mentira para os testes da otimização.
import type { ReferenciaOtimizacao } from "../servicos/cliente-otimizacao";

export const REFERENCIA: ReferenciaOtimizacao = {
  idOtimizacao: "0123456789abcdef0123456789abcdef",
  tokenAcesso: "token-secreto-128-bits",
  idProjeto: "projeto_1",
  nomeEscola: "Escola Modelo",
  idCenario: "cenario_1",
  nomeCenario: "Oficial",
  criadoEm: 0,
};

export function json(corpo: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers });
}

/** Resposta com os eventos, entregue em pedaços. */
export function sse(texto: string, tamanhoDoPedaco = 64): Response {
  const bytes = new TextEncoder().encode(texto);
  return new Response(
    new ReadableStream({
      start(controle) {
        for (let i = 0; i < bytes.length; i += tamanhoDoPedaco) controle.enqueue(bytes.slice(i, i + tamanhoDoPedaco));
        controle.close();
      },
    }),
  );
}

export function armazenamentoFalso(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const dados = new Map<string, string>();
  return {
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => void dados.set(chave, valor),
    removeItem: (chave) => void dados.delete(chave),
  };
}

/** O navegador que não deixa a página guardar nada na aba. */
export function armazenamentoNegado(): ReturnType<typeof armazenamentoFalso> {
  const negar = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  return { getItem: negar, setItem: negar, removeItem: negar };
}
