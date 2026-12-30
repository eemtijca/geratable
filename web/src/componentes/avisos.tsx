"use client";

import { useEffect } from "react";
import { avisar } from "../estado/aviso";
import { registrarServiceWorker } from "../servicos/pwa";
import { AvisoDoAplicativo } from "./ui/aviso";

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
