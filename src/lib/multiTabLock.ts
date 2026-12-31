/**
 * Protección multi-pestaña (fase M): la partida solo se escribe desde UNA
 * pestaña. Si Modo Carrera se abre en una segunda pestaña, esta queda en
 * solo-lectura (banner visible + guardado bloqueado) hasta que se recargue,
 * para que su estado en memoria —ya desfasado— nunca pise el guardado de la
 * pestaña que está jugando.
 *
 * Mecanismo: lock en `localStorage` (`fcsim:tab-lock:v1`) con heartbeat de la
 * pestaña propietaria cada 2 s e identidad de pestaña en `sessionStorage`
 * (sobrevive a recargas/HMR de la misma pestaña; duplicar pestaña copia
 * sessionStorage, así que un nonce por instancia vía BroadcastChannel hace
 * ceder a la copia). Una pestaña nueva reclama el lock solo si no
 * hay registro o el heartbeat lleva >10 s parado (pestaña cerrada sin
 * `pagehide`, crash). `BroadcastChannel` y el evento `storage` avisan de
 * reclamos/liberaciones al instante; el heartbeat es la red de seguridad.
 *
 * Decisiones:
 * - La pestaña en solo-lectura NUNCA reclama el lock automáticamente aunque
 *   la propietaria se cierre: su estado en memoria es viejo y escribirlo
 *   pisaría la partida buena. Debe recargar (el banner lo dice y ofrece el
 *   botón). Al recargar reclama el lock ya libre.
 * - La propietaria revalida el lock antes de cada escritura y en cada
 *   heartbeat: si otra pestaña lo reclamó (p. ej. esta estuvo oculta y el
 *   navegador estranguló sus timers más de 10 s), pasa a solo-lectura y la
 *   escritura se bloquea. Así nunca hay dos escritoras aunque el lock cambie
 *   de manos.
 * - Sin `localStorage` (SSR, modo muy restrictivo) no hay lock posible: se
 *   permite escribir como hasta ahora, sin banner.
 * - El alcance del bloqueo es la persistencia de la partida: ranuras e
 *   índice (`saveStorage.setSaveItem/removeSaveItem` y su flush), partida
 *   activa e índice de partidas (`savedGames`), `saveSave/
 *   flushPendingSaveNow` (`store`) y los sidecars en IndexedDB de
 *   mercado/cantera/cantera IA (`transfers/marketIdb`, con gate explícito
 *   también en `saveTransferSystem`/`saveAcademySave`). Sin los sidecars,
 *   un salto/rollover en la segunda pestaña dejaba el SaveGame en la
 *   temporada vieja y el mercado en la nueva. Además el avance/salto
 *   (`advanceTime`, layered, garantía de cierre) y el rollover se abortan
 *   en solo-lectura en vez de simular en memoria. Cachés reconstruibles y
 *   ajustes menores de otras pantallas pueden seguir escribiendo sus
 *   claves; no tocan la carrera. La cuarentena de saves corruptos también
 *   se permite: es una copia protectora con clave única, nunca sobrescribe
 *   la ranura original.
 */

export const TAB_LOCK_KEY = "fcsim:tab-lock:v1";
export const TAB_LOCK_CHANNEL = "fcsim:tab-lock";
export const TAB_ID_SESSION_KEY = "fcsim:tab-id:v1";
export const TAB_LOCK_HEARTBEAT_MS = 2_000;
export const TAB_LOCK_STALE_MS = 10_000;

const BANNER_ID = "fcsim-multi-tab-banner";

export type TabLockState = "owner" | "readonly" | "unavailable";

type TabLockRecord = { tabId: string; heartbeat: number; claimedAt: number };

let tabId: string | null = null;
let tabIdOverriddenForTests = false;
/** Nonce por carga de módulo: distingue dos instancias con el mismo tabId. */
const instanceNonce = newTabId();
const instanceStartedAt = Date.now();
let state: TabLockState | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let channel: BroadcastChannel | null = null;
let listenersInstalled = false;
let lastHeartbeatWrittenAt = 0;
let ownerReleased = false;
let releasedByMe = false;

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function newTabId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function readRecord(): TabLockRecord | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(TAB_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TabLockRecord>;
    if (typeof parsed.tabId !== "string" || typeof parsed.heartbeat !== "number") return null;
    return {
      tabId: parsed.tabId,
      heartbeat: parsed.heartbeat,
      claimedAt: typeof parsed.claimedAt === "number" ? parsed.claimedAt : parsed.heartbeat,
    };
  } catch {
    return null;
  }
}

function writeRecord(record: TabLockRecord): boolean {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(TAB_LOCK_KEY, JSON.stringify(record));
    lastHeartbeatWrittenAt = record.heartbeat;
    return true;
  } catch {
    return false;
  }
}

function broadcast(type: "claimed" | "released" | "alive"): void {
  try {
    channel?.postMessage({ type, tabId, nonce: instanceNonce, startedAt: instanceStartedAt });
  } catch {
    /* BroadcastChannel es solo un aviso; el lock vive en localStorage */
  }
}

function removeBanner(): void {
  if (typeof document === "undefined") return;
  document.getElementById(BANNER_ID)?.remove();
}

function showReadonlyBanner(): void {
  if (typeof document === "undefined" || !document.body) return;
  removeBanner();
  const banner = document.createElement("div");
  banner.id = BANNER_ID;
  banner.setAttribute("role", "alert");
  banner.style.cssText =
    "position:fixed;left:50%;transform:translateX(-50%);top:16px;z-index:99999;" +
    "max-width:min(560px,calc(100vw - 24px));background:#451a03;color:#ffedd5;" +
    "border:1px solid #f59e0b;border-radius:12px;padding:12px 14px;" +
    "box-shadow:0 12px 40px rgba(0,0,0,.55);font-family:inherit;font-size:13px;line-height:1.45";
  const title = document.createElement("div");
  title.textContent = "⚠️ Partida abierta en otra pestaña";
  title.style.cssText = "font-weight:800;margin-bottom:4px";
  const message = document.createElement("div");
  message.textContent = ownerReleased
    ? "La otra pestaña ya se cerró, pero esta sigue en solo-lectura para no pisar tu " +
      "guardado con un estado viejo. Recarga esta pestaña para jugar aquí."
    : "Esta pestaña está en solo-lectura: lo que hagas aquí no se guardará, para no " +
      "pisar la partida de la otra pestaña. Sigue jugando allí, o ciérrala y recarga esta.";
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Recargar esta pestaña";
  reload.style.cssText =
    "background:#92400e;color:#fff;border:1px solid #f59e0b;border-radius:8px;" +
    "padding:6px 12px;font-weight:700;cursor:pointer;font-size:13px";
  reload.addEventListener("click", () => window.location.reload());
  row.appendChild(reload);
  banner.append(title, message, row);
  document.body.appendChild(banner);
}

function becomeReadonly(): void {
  if (state === "readonly") return;
  state = "readonly";
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  showReadonlyBanner();
}

/** Heartbeat de la propietaria; si el lock ya es de otra, pasa a solo-lectura. */
function heartbeatTick(): void {
  if (state !== "owner" || !tabId) return;
  const record = readRecord();
  const now = Date.now();
  if (record && record.tabId !== tabId && now - record.heartbeat <= TAB_LOCK_STALE_MS) {
    becomeReadonly();
    return;
  }
  writeRecord({ tabId, heartbeat: now, claimedAt: record?.claimedAt ?? now });
}

function releaseLock(): void {
  if (state !== "owner" || !tabId) return;
  releasedByMe = true;
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  const record = readRecord();
  if (record?.tabId === tabId) {
    try {
      storage()?.removeItem(TAB_LOCK_KEY);
    } catch {
      /* el heartbeat caducará solo */
    }
    broadcast("released");
  }
}

function installListeners(): void {
  if (
    listenersInstalled ||
    typeof window === "undefined" ||
    typeof window.addEventListener !== "function"
  )
    return;
  listenersInstalled = true;
  window.addEventListener("pagehide", releaseLock);
  window.addEventListener("storage", (event) => {
    if (event.key !== TAB_LOCK_KEY || state !== "readonly") return;
    // La propietaria liberó el lock: avisar de que ya puede recargar, pero
    // nunca reclamar automáticamente con el estado viejo en memoria.
    if (event.newValue === null && !ownerReleased) {
      ownerReleased = true;
      showReadonlyBanner();
    }
  });
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(TAB_LOCK_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        const data = event.data as {
          type?: string;
          tabId?: string;
          nonce?: string;
          startedAt?: number;
        } | null;
        if (!data || data.nonce === instanceNonce) return;
        // Duplicar pestaña copia sessionStorage (mismo tabId): la instancia
        // que ya era propietaria anuncia que sigue viva y la recién llegada
        // cede a solo-lectura. En una recarga/HMR no hay nadie que responda.
        if (data.tabId === tabId) {
          if (data.type === "claimed" && state === "owner") broadcast("alive");
          else if (
            data.type === "alive" &&
            state === "owner" &&
            (data.startedAt ?? 0) < instanceStartedAt
          ) {
            becomeReadonly();
          }
          return;
        }
        if (data.type === "released" && state === "readonly" && !ownerReleased) {
          ownerReleased = true;
          showReadonlyBanner();
        } else if (data.type === "claimed" && state === "owner") {
          heartbeatTick();
        }
      };
    }
  } catch {
    channel = null;
  }
}

/**
 * Reclama el lock si está libre (idempotente por carga de pestaña). Se llama
 * al arrancar la app y, por seguridad, antes de cualquier escritura de la
 * partida: la segunda pestaña queda en solo-lectura con banner aunque el
 * arranque no lo hubiera instalado.
 */
export function ensureTabLock(): TabLockState {
  if (state !== null) return state;
  if (typeof window === "undefined" || !storage()) {
    state = "unavailable";
    return state;
  }
  if (!tabId && !tabIdOverriddenForTests) {
    // El tabId vive en sessionStorage: sobrevive a recargas y a HMR/reset de
    // módulos dentro de la misma pestaña (si no, la pestaña se vería a sí
    // misma como «segunda pestaña»), pero cada pestaña nueva tiene el suyo.
    try {
      tabId = window.sessionStorage.getItem(TAB_ID_SESSION_KEY);
      if (!tabId) {
        tabId = newTabId();
        window.sessionStorage.setItem(TAB_ID_SESSION_KEY, tabId);
      }
    } catch {
      tabId = newTabId();
    }
  }
  installListeners();
  const now = Date.now();
  const record = readRecord();
  if (record && record.tabId !== tabId && now - record.heartbeat <= TAB_LOCK_STALE_MS) {
    becomeReadonly();
    return state ?? "readonly";
  }
  const myTabId = tabId ?? newTabId();
  tabId = myTabId;
  if (!writeRecord({ tabId: myTabId, heartbeat: now, claimedAt: now })) {
    state = "unavailable";
    return state;
  }
  state = "owner";
  broadcast("claimed");
  heartbeatTimer = setInterval(heartbeatTick, TAB_LOCK_HEARTBEAT_MS);
  const timer = heartbeatTimer as unknown as { unref?: () => void };
  timer.unref?.();
  return state;
}

/** Instala la protección al arrancar (banner inmediato en la 2ª pestaña). */
export function installMultiTabLock(): TabLockState {
  return ensureTabLock();
}

export function getTabLockState(): TabLockState | null {
  return state;
}

export function isTabReadonly(): boolean {
  return ensureTabLock() === "readonly";
}

/**
 * ¿Debe bloquearse esta escritura de la partida? La propietaria revalida el
 * lock en cada escritura (y refresca su heartbeat si tocaba): si otra
 * pestaña lo reclamó mientras esta estaba oculta/estrangulada, esta pasa a
 * solo-lectura y la escritura no sale.
 */
export function isSaveWriteBlocked(): boolean {
  const current = ensureTabLock();
  if (current === "readonly") return true;
  if (current !== "owner" || !tabId) return false;
  // Ya liberamos en pagehide: el flush de cierre aún puede escribir, pero
  // no debe re-reclamar el lock que acabamos de soltar.
  if (releasedByMe) return false;
  const now = Date.now();
  const record = readRecord();
  if (record && record.tabId !== tabId && now - record.heartbeat <= TAB_LOCK_STALE_MS) {
    becomeReadonly();
    return true;
  }
  if (!record || record.tabId !== tabId || now - lastHeartbeatWrittenAt >= TAB_LOCK_HEARTBEAT_MS) {
    writeRecord({ tabId, heartbeat: now, claimedAt: record?.claimedAt ?? now });
  }
  return false;
}

/** Solo tests: olvida el estado de esta «pestaña» y permite fijar su id. */
export function resetMultiTabLockForTests(nextTabId?: string): void {
  if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  try {
    channel?.close();
  } catch {
    /* noop */
  }
  channel = null;
  listenersInstalled = false;
  state = null;
  tabId = nextTabId ?? null;
  tabIdOverriddenForTests = nextTabId !== undefined;
  lastHeartbeatWrittenAt = 0;
  ownerReleased = false;
  releasedByMe = false;
  removeBanner();
}

// HMR: la instancia vieja suelta canal/heartbeat para no responder «alive»
// a la nueva instancia de la misma pestaña ni seguir escribiendo el lock.
const hot = (import.meta as { hot?: { dispose: (cb: () => void) => void } }).hot;
hot?.dispose(() => {
  if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
  try {
    channel?.close();
  } catch {
    /* noop */
  }
});
