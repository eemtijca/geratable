"use client";

import { useRouter } from "next/navigation";
import { ListChecks } from "lucide-react";
import { useArmazenamentoProjeto } from "../../estado/armazenamento";
import { Botao } from "../ui/botao";
import { entradaGuiada, ROTA_GUIA } from "./navegacao";

export function EntradaGuia({ revisao = false }: { revisao?: boolean }) {
  const router = useRouter();
  const abrir = async () => {
    const estado = useArmazenamentoProjeto.getState();
    await estado.salvarAgora();
    await estado.navegar({ modo: "guiado", tela: revisao ? "preparacao" : entradaGuiada(true) });
    router.push(ROTA_GUIA);
  };
  return (
    <Botao className="h-auto min-h-11 max-w-full py-2" tamanho="sm" onClick={() => void abrir()}>
      <ListChecks aria-hidden="true" size={16} />
      {revisao ? "Revisar no Modo guiado" : "Modo guiado"}
    </Botao>
  );
}
