"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { useArmazenamentoProjeto } from "../estado/armazenamento";
import { avisar, limparAviso, useAviso, type Aviso } from "../estado/aviso";
import { salvarBackup } from "../servicos/backup-projeto";
import { registrarServiceWorker } from "../servicos/pwa";
import { useAcao } from "./acao";
import { cn } from "./ui/utilitarios";

const CORES: Record<Aviso["tipo"], string> = {
  sucesso: "border-valido-texto/40 bg-valido-fundo text-valido-texto",
  atencao: "border-atencao-texto/40 bg-atencao-fundo text-atencao-texto",
  erro: "border-erro-texto/40 bg-erro-fundo text-erro-texto",
};

const PERMANENCIA_MS = 6000;

/** Em qualquer página: prepara o aplicativo para abrir sem rede, oferece a versão nova e mostra o aviso da vez. */
export function Avisos() {
  useEffect(() => {
    void registrarServiceWorker((atualizar) =>
      avisar({
        tipo: "atencao",
        texto: "Nova versão do GeraTable disponível.",
        acao: { rotulo: "Atualizar", aoTocar: atualizar },
      }),
    );
  }, []);

  return <AvisoDoAplicativo />;
}

/** Enquanto o navegador não consegue salvar, isso fica à vista: fechar a página perderia as alterações. */
function useNaoSalvo(): Aviso | null {
  const falha = useArmazenamentoProjeto((s) => s.falhaAoSalvar);
  const rascunho = useArmazenamentoProjeto((s) => !!s.rascunhoAtivo);
  const { executar } = useAcao();
  if (falha === null) return null;
  if (rascunho) return {
    tipo: "erro",
    texto: `O navegador não salvou a preparação (${falha}). Mantenha esta página aberta.`,
    acao: { rotulo: "Tentar salvar de novo", aoTocar: () => void executar(useArmazenamentoProjeto.getState().salvarAgora) },
  };
  return {
    tipo: "erro",
    texto: `O navegador não está salvando as alterações (${falha}). Só o backup as guarda.`,
    acao: { rotulo: "Salvar backup", aoTocar: () => void executar(salvarBackup) },
  };
}

/**
 * O retorno das ações, fixo ao pé da tela: o botão que o disparou costuma estar várias telas abaixo do topo, e
 * uma faixa no fluxo deslocaria o conteúdo sob o dedo. O de sucesso sai sozinho; o de erro, ao trocar de página;
 * o de atenção conta uma consequência da edição e espera ser lido.
 */
export function AvisoDoAplicativo() {
  const { aviso, vez } = useAviso();
  const naoSalvo = useNaoSalvo();
  const pagina = usePathname();

  useEffect(() => {
    if (aviso?.tipo !== "sucesso") return;
    const temporizador = window.setTimeout(limparAviso, PERMANENCIA_MS);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  useEffect(
    () => () => {
      if (useAviso.getState().aviso?.tipo === "erro") limparAviso();
    },
    [pagina],
  );

  const exibido = aviso ?? naoSalvo;
  if (!exibido) return null;
  const { tipo, texto, detalhes, acao } = exibido;
  return (
    <div
      key={vez}
      data-aviso=""
      role={tipo === "erro" ? "alert" : "status"}
      className={cn(
        "fixed inset-x-3 bottom-2 z-30 flex items-start gap-2 rounded-md border px-3 py-2 text-[13px] md:left-auto md:w-96",
        pagina?.replace(/\/$/, "") === "/projeto/preparacao" && "bottom-[calc(5rem+env(safe-area-inset-bottom))] tela-baixa:bottom-2",
        CORES[tipo],
      )}
    >
      {/* O botão fica na linha de um texto curto e desce quando ele é longo. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-2 gap-y-1">
        <div className="rolagem-fina max-h-[40dvh] min-w-0 flex-auto overflow-y-auto break-words toque:py-1.5">
          {texto}
          {detalhes?.length ? (
            <ul className="mt-1 list-outside list-disc pl-4 text-xs">
              {detalhes.map((detalhe) => (
                <li key={detalhe}>{detalhe}</li>
              ))}
            </ul>
          ) : null}
        </div>
        {acao ? (
          <button
            type="button"
            onClick={acao.aoTocar}
            className="-my-1 inline-flex h-7 items-center rounded-full bg-painel px-3 font-semibold hover:bg-secundaria focus-visible:outline-2 focus-visible:outline-foco toque:h-10"
          >
            {acao.rotulo}
          </button>
        ) : null}
      </div>
      {aviso ? (
        <button
          type="button"
          aria-label="Fechar aviso"
          onClick={limparAviso}
          className="-my-1 -mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-painel/60 focus-visible:outline-2 focus-visible:outline-foco toque:size-10"
        >
          <X aria-hidden="true" size={14} />
        </button>
      ) : null}
    </div>
  );
}
