// Registro do Service Worker. A versão nova só entra quando a pessoa pede: nada recarrega a página durante a edição.
let registro: ServiceWorkerRegistration | null = null;
let recarregandoAposAtualizacao = false;

/** Registra o Service Worker em produção e chama `aoHaverVersaoNova` quando há outra versão instalada, à espera. */
export async function registrarServiceWorker(aoHaverVersaoNova: () => void): Promise<void> {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (recarregandoAposAtualizacao) window.location.reload();
  });
  try {
    registro = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch {
    // Sem o Service Worker o aplicativo funciona, só não abre sem rede.
    return;
  }
  const conferir = () => {
    // Na primeira visita não há versão anterior no comando, e a que se instala não é novidade.
    if (registro?.waiting && navigator.serviceWorker.controller) aoHaverVersaoNova();
  };
  registro.addEventListener("updatefound", () => registro?.installing?.addEventListener("statechange", conferir));
  conferir();
  void registro.update().catch(() => undefined);
}

export function ativarAtualizacaoPwa(): void {
  recarregandoAposAtualizacao = true;
  registro?.waiting?.postMessage({ tipo: "ATIVAR_ATUALIZACAO" });
}
