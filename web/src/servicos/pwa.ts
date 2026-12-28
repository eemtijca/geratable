// Registro do Service Worker e atualização controlada sem recarregar enquanto o coordenador edita.
export interface EstadoPwa {
  suportado: boolean;
  controlado: boolean;
  atualizacaoDisponivel: boolean;
}

type OuvintePwa = (estado: EstadoPwa) => void;

let registroAtual: ServiceWorkerRegistration | null = null;
let recarregandoAposAtualizacao = false;
let registroIniciado = false;
let estadoAtual: EstadoPwa = {
  suportado: false,
  controlado: false,
  atualizacaoDisponivel: false,
};
const ouvintes = new Set<OuvintePwa>();

function notificar(parcial: Partial<EstadoPwa>): void {
  estadoAtual = { ...estadoAtual, ...parcial };
  for (const ouvinte of ouvintes) ouvinte(estadoAtual);
}

export function estadoPwa(): EstadoPwa {
  return estadoAtual;
}

export function assinarEstadoPwa(ouvinte: OuvintePwa): () => void {
  ouvintes.add(ouvinte);
  ouvinte(estadoAtual);
  return () => ouvintes.delete(ouvinte);
}

function observarInstalacao(registro: ServiceWorkerRegistration): void {
  registro.addEventListener("updatefound", () => {
    const novo = registro.installing;
    if (!novo) return;
    novo.addEventListener("statechange", () => {
      if (novo.state === "installed" && navigator.serviceWorker.controller) {
        notificar({ atualizacaoDisponivel: true });
      }
    });
  });
  if (registro.waiting && navigator.serviceWorker.controller) {
    notificar({ atualizacaoDisponivel: true });
  }
}

/** Registra o SW apenas em produção e em contexto seguro, sem forçar recarga. */
export async function registrarServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || typeof navigator === "undefined") return null;
  if (!("serviceWorker" in navigator)) {
    notificar({ suportado: false, controlado: false });
    return null;
  }
  notificar({ suportado: true, controlado: Boolean(navigator.serviceWorker.controller) });
  if (process.env.NODE_ENV !== "production") return null;
  if (registroIniciado && registroAtual) return registroAtual;
  registroIniciado = true;
  if (!navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (recarregandoAposAtualizacao) {
        recarregandoAposAtualizacao = false;
        window.location.reload();
        return;
      }
      notificar({ controlado: true });
    });
  }
  try {
    const registro = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
    registroAtual = registro;
    observarInstalacao(registro);
    notificar({ suportado: true, controlado: Boolean(navigator.serviceWorker.controller) });
    void registro.update().catch(() => undefined);
    return registro;
  } catch {
    return null;
  }
}

/** Aplica a atualização somente após ação explícita do usuário. */
export function ativarAtualizacaoPwa(): void {
  if (!registroAtual || !registroAtual.waiting) {
    notificar({ atualizacaoDisponivel: false });
    return;
  }
  recarregandoAposAtualizacao = true;
  registroAtual.waiting.postMessage({ tipo: "ATIVAR_ATUALIZACAO" });
}

/** Para testes unitários: reinicia o coordenador de registro. */
export function reiniciarEstadoPwaParaTestes(): void {
  registroAtual = null;
  registroIniciado = false;
  recarregandoAposAtualizacao = false;
  estadoAtual = { suportado: false, controlado: false, atualizacaoDisponivel: false };
  ouvintes.clear();
}
