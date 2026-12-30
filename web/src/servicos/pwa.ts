/**
 * Registra o Service Worker em produção e, quando outra versão está instalada à espera, chama `oferecer` com a função
 * que a coloca no comando. Só ela recarrega a página: nada interrompe a edição sem a pessoa pedir.
 */
export async function registrarServiceWorker(oferecer: (atualizar: () => void) => void): Promise<void> {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  const { serviceWorker } = navigator;
  let pedida = false;
  serviceWorker.addEventListener("controllerchange", () => {
    if (pedida) window.location.reload();
  });
  // Sem o Service Worker o aplicativo funciona, só não abre sem rede.
  const registro = await serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => null);
  if (!registro) return;
  const conferir = () => {
    const { waiting } = registro;
    // Na primeira visita não há versão anterior no comando, e a que se instala não é novidade.
    if (!waiting || !serviceWorker.controller) return;
    oferecer(() => {
      pedida = true;
      waiting.postMessage({ tipo: "ATIVAR_ATUALIZACAO" });
    });
  };
  registro.addEventListener("updatefound", () => registro.installing?.addEventListener("statechange", conferir));
  conferir();
  void registro.update().catch(() => undefined);
}
