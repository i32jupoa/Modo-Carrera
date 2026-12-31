/**
 * Almacén de las partidas guardadas (las ranuras `fcsim:save:v2:{id}`).
 *
 * Por qué existe: `localStorage` tiene un techo fijo de unos 5 MB por sitio
 * que no se puede ampliar. Una carrera real ocupa mucho más que eso (sólo las
 * estadísticas de jugador y la crónica de partidos de una temporada ya pasan
 * de 5 MB), así que a las pocas jornadas aparecía el aviso de
 * "almacenamiento lleno" y la partida dejaba de guardarse. IndexedDB no tiene
 * ese techo: su cuota va ligada al espacio libre en disco (cientos de MB o
 * más), igual que ya se hizo con el mercado de fichajes.
 *
 * El problema práctico es que IndexedDB es asíncrono y todo el juego lee la
 * partida de forma síncrona (`loadSave()` se llama dentro del render de
 * muchísimas pantallas). La solución aquí es un espejo en memoria:
 *
 *  1. Al arrancar, `initSaveStorage()` abre IndexedDB y se trae solo los
 *     metadatos (la lista de claves) más el valor de la ranura activa (y sus
 *     archivos de historial/journal de rollover). Antes se traía TODAS las
 *     carreras a RAM: con varias partidas largas eso era la memoria de la
 *     pestaña antes de jugar (fase I-A). El resto de ranuras se carga bajo
 *     demanda con `getSaveItemAsync()` al abrir/exportar esa partida, y se
 *     expulsa del espejo al cambiar de partida activa.
 *  2. A partir de ahí, leer la partida activa es síncrono (del espejo en
 *     memoria) y escribir actualiza el espejo al instante y manda la
 *     escritura a IndexedDB en segundo plano, sin bloquear la interfaz.
 *     La lectura síncrona de una ranura NO activa puede devolver `null` si
 *     aún no se cargó: para eso está la vía asíncrona.
 *
 * Si IndexedDB no estuviera disponible (modo privado muy restrictivo, un
 * navegador antiguo), se cae de vuelta a `localStorage` con el mismo
 * comportamiento tolerante de antes: nada de esto lanza excepciones nunca.
 */

import { safeSetItem, safeRemoveItem, readValidSaveIds, QUARANTINE_PREFIX } from "./safeStorage.ts";
import { isSaveWriteBlocked } from "./multiTabLock.ts";

const DB_NAME = "fcsim-saves";
const DB_VERSION = 1;
const STORE = "saves";

/** Prefijo de las ranuras de partida, idéntico al que usaba `localStorage`. */
export const SAVE_KEY_PREFIX = "fcsim:save:v2:";

/** Espejo en memoria: clave -> JSON serializado (solo activa + cargadas). */
const mirror = new Map<string, string>();

/**
 * Metadatos: todas las claves que existen en IndexedDB, sin sus valores.
 * Permite listar ranuras/archivos de historial sin traerlos a RAM.
 */
const knownKeys = new Set<string>();

/**
 * Fallo real de escritura (fase J, P1-4): ni IndexedDB ni el respaldo de
 * `localStorage` aceptaron el valor. Antes esto era un `true` optimista
 * silencioso y el jugador perdía la jornada sin enterarse. Ahora:
 *  - la escritura fallida QUEDA en la cola (`pendingWrites`) para poder
 *    reintentarla con `flushSaveStorage()` sin perder el valor (el espejo
 *    en memoria sigue siendo la copia buena mientras tanto);
 *  - se avisa por callback (`onSaveWriteFailure`) y por evento DOM
 *    `fcsim:save-write-failed`, que store.ts convierte en banner
 *    persistente con reintento y exportación;
 *  - cuando una escritura posterior de la misma clave por fin entra, se
 *    avisa con `fcsim:save-write-ok` para retirar el banner.
 */
export type SaveWriteFailure = { key: string; reason: string; at: number };

export const SAVE_WRITE_FAILED_EVENT = "fcsim:save-write-failed";
export const SAVE_WRITE_OK_EVENT = "fcsim:save-write-ok";

const writeFailureListeners = new Set<(failure: SaveWriteFailure) => void>();
const unresolvedWriteFailures = new Map<string, SaveWriteFailure>();

export function onSaveWriteFailure(listener: (failure: SaveWriteFailure) => void): () => void {
  writeFailureListeners.add(listener);
  return () => writeFailureListeners.delete(listener);
}

/** Fallos de escritura aún sin resolver (para UI/tests). */
export function getUnresolvedSaveWriteFailures(): SaveWriteFailure[] {
  return [...unresolvedWriteFailures.values()];
}

function emitSaveWriteFailure(key: string, reason: string): void {
  const previous = unresolvedWriteFailures.get(key);
  const failure: SaveWriteFailure = { key, reason, at: Date.now() };
  unresolvedWriteFailures.set(key, failure);
  // Mismo fallo repetido en ráfaga (flush + reintento automático): un solo
  // aviso; el banner ya está puesto y no debe parpadear.
  if (previous && failure.at - previous.at < 2000) return;
  for (const listener of writeFailureListeners) {
    try {
      listener(failure);
    } catch {
      /* un listener roto no debe romper el guardado */
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SAVE_WRITE_FAILED_EVENT, { detail: failure }));
  }
}

function emitSaveWriteOk(key: string): void {
  if (!unresolvedWriteFailures.delete(key)) return;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SAVE_WRITE_OK_EVENT, { detail: { key } }));
  }
}

/** Clave de la partida activa en localStorage (la define savedGames.ts). */
const CURRENT_SAVE_ID_KEY = "fcsim:save:current";
const LEGACY_GLOBAL_SAVE_KEY = "fcsim:save:v2";
const SEASON_HISTORY_PREFIX = "fcsim:season-history:v1:";
const TRANSITION_PREFIXES = [
  "fcsim:season-transition-journal:v1:",
  "fcsim:season-transition-backup:v1:",
];

function activeSaveId(): string | null {
  try {
    return localStorage.getItem(CURRENT_SAVE_ID_KEY);
  } catch {
    return null;
  }
}

/**
 * Claves cuyo valor sí se carga al arrancar: la ranura activa, su historial
 * de temporadas y el journal/checkpoint de rollover de esa partida (la
 * recuperación al arrancar los lee de forma síncrona). Sin partida activa,
 * la clave global heredada. Todo lo demás queda solo como metadato.
 */
function isEagerKey(key: string, activeId: string | null): boolean {
  if (!activeId) return key === LEGACY_GLOBAL_SAVE_KEY;
  if (key === `${SAVE_KEY_PREFIX}${activeId}`) return true;
  if (key.startsWith(`${SEASON_HISTORY_PREFIX}${activeId}:`)) return true;
  return TRANSITION_PREFIXES.some((prefix) => key.startsWith(`${prefix}${activeId}`));
}

let ready = false;
let usingFallback = false;
let initPromise: Promise<void> | null = null;
let db: IDBDatabase | null = null;

function hasIdb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (!hasIdb()) {
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (value: IDBDatabase | null) => {
      if (settled) {
        // Si la apertura termina después de nuestro límite, no dejamos una
        // conexión abierta que pueda bloquear otras operaciones/actualizaciones.
        try {
          value?.close();
        } catch {
          /* noop */
        }
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };

    const timer = setTimeout(() => {
      console.warn(
        "[saveStorage] IndexedDB tardó demasiado en abrir; usando almacenamiento de respaldo.",
      );
      finish(null);
    }, 2500);

    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE)) {
          database.createObjectStore(STORE);
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => {
        console.warn("[saveStorage] IndexedDB no disponible:", req.error);
        finish(null);
      };
      req.onblocked = () => {
        console.warn(
          "[saveStorage] apertura de IndexedDB bloqueada; usando almacenamiento de respaldo temporal.",
        );
        finish(null);
      };
    } catch (e) {
      console.warn("[saveStorage] IndexedDB no disponible:", (e as Error)?.message);
      finish(null);
    }
  });
}

function idbPut(key: string, value: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!db) {
      resolve(false);
      return;
    }
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => {
        console.warn("[saveStorage] no se pudo escribir", key, tx.error);
        resolve(false);
      };
      tx.onabort = () => resolve(false);
    } catch (e) {
      console.warn("[saveStorage] error escribiendo", key, (e as Error)?.message);
      resolve(false);
    }
  });
}

function idbDelete(key: string): Promise<void> {
  return new Promise((resolve) => {
    if (!db) {
      resolve();
      return;
    }
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbLoadKeys(): Promise<string[]> {
  return new Promise((resolve) => {
    if (!db) {
      resolve([]);
      return;
    }
    let settled = false;
    const finish = (value: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      console.warn(
        "[saveStorage] La lectura de claves tardó demasiado; continuando con el espejo disponible.",
      );
      finish([]);
    }, 4000);
    try {
      const tx = db.transaction(STORE, "readonly");
      const keysReq = tx.objectStore(STORE).getAllKeys();
      tx.oncomplete = () => {
        finish(
          ((keysReq.result ?? []) as IDBValidKey[]).filter(
            (key): key is string => typeof key === "string",
          ),
        );
      };
      tx.onerror = () => finish([]);
      tx.onabort = () => finish([]);
    } catch {
      finish([]);
    }
  });
}

function idbLoadValues(keys: string[]): Promise<Array<[string, string]>> {
  return new Promise((resolve) => {
    if (!db || keys.length === 0) {
      resolve([]);
      return;
    }
    let settled = false;
    const finish = (value: Array<[string, string]>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      console.warn(
        "[saveStorage] La carga de la partida activa tardó demasiado; se podrá recuperar bajo demanda.",
      );
      finish([]);
    }, 4000);
    try {
      const tx = db.transaction(STORE, "readonly");
      const store = tx.objectStore(STORE);
      const requests = keys.map((key) => ({ key, request: store.get(key) }));
      tx.oncomplete = () => {
        const out: Array<[string, string]> = [];
        for (const { key, request } of requests) {
          if (typeof request.result === "string") out.push([key, request.result]);
        }
        finish(out);
      };
      tx.onerror = () => finish([]);
      tx.onabort = () => finish([]);
    } catch {
      finish([]);
    }
  });
}

/** Cola de escrituras: sólo se manda a disco el último valor de cada clave. */
const pendingWrites = new Map<string, string | null>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let flushPromise: Promise<boolean> | null = null;

/**
 * Vuelca la cola a disco. Devuelve `false` si alguna escritura no entró
 * ni en IndexedDB ni en el respaldo de `localStorage`: esas claves se
 * quedan en la cola para reintentarlas y se avisa del fallo (ver
 * `emitSaveWriteFailure`). Nunca se descarta en silencio una escritura.
 */
async function flushPending(): Promise<boolean> {
  if (flushing) {
    // Ya hay un volcado en marcha: esperar a que acabe y reintentar lo
    // que haya quedado, en vez de prometer un éxito que aún no existe.
    await flushPromise;
    if (pendingWrites.size === 0) return unresolvedWriteFailures.size === 0;
    return flushPending();
  }
  flushing = true;
  const run = (async (): Promise<boolean> => {
    let allOk = true;
    try {
      while (pendingWrites.size > 0) {
        const entries = [...pendingWrites.entries()];
        pendingWrites.clear();
        const failed: Array<[string, string]> = [];
        const writeBlocked = isSaveWriteBlocked();
        for (const [key, value] of entries) {
          // Multi-pestaña: si esta pestaña perdió el lock con escrituras
          // en cola, el flush no las saca (divergiría de la propietaria);
          // quedan en cola y el resultado es honesto: false. La
          // cuarentena sigue permitida, como en setSaveItem.
          if (writeBlocked && !key.startsWith(QUARANTINE_PREFIX)) {
            allOk = false;
            if (value !== null) failed.push([key, value]);
            else if (!pendingWrites.has(key)) pendingWrites.set(key, null);
            continue;
          }
          if (value === null) {
            if (usingFallback) safeRemoveItem(key);
            else await idbDelete(key);
            emitSaveWriteOk(key);
            continue;
          }
          let ok: boolean;
          if (usingFallback) {
            ok = safeSetItem(key, value);
          } else {
            ok = await idbPut(key, value);
            if (!ok) {
              // Último recurso: intentar `localStorage` para no perder la jornada.
              ok = safeSetItem(key, value);
            }
          }
          if (ok) {
            emitSaveWriteOk(key);
          } else {
            allOk = false;
            failed.push([key, value]);
            emitSaveWriteFailure(
              key,
              usingFallback
                ? "localStorage rechazó la escritura (sin espacio o bloqueado)"
                : "IndexedDB y localStorage rechazaron la escritura",
            );
          }
        }
        // Las fallidas vuelven a la cola para el reintento manual/automático
        // posterior, pero no se reintentan en bucle dentro de este volcado.
        // Si mientras tanto llegó un valor más nuevo de la misma clave, gana
        // el nuevo y el fallo viejo queda sustituido por su propio resultado.
        for (const [key, value] of failed) {
          if (!pendingWrites.has(key)) pendingWrites.set(key, value);
        }
        if (failed.length > 0) break;
      }
    } finally {
      flushing = false;
    }
    return allOk && unresolvedWriteFailures.size === 0;
  })();
  flushPromise = run;
  try {
    return await run;
  } finally {
    if (flushPromise === run) flushPromise = null;
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  // Microtask en vez de timer: la transacción de IndexedDB arranca en el
  // mismo turno, así un cierre inmediato tras guardar no depende de que
  // el navegador llegue a ejecutar un setTimeout.
  flushTimer = 1 as unknown as ReturnType<typeof setTimeout>;
  queueMicrotask(() => {
    flushTimer = null;
    void flushPending();
  });
}

/**
 * Prepara el almacén: abre IndexedDB, carga las ranuras en memoria y migra
 * las que aún estuvieran en `localStorage`. Es idempotente y nunca lanza.
 */
export function initSaveStorage(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (typeof window === "undefined") {
      ready = true;
      return;
    }

    try {
      db = await openDb();
      usingFallback = !db;

      // La carga nunca debe bloquear el arranque. Solo metadatos (claves) +
      // ranura activa en RAM; el resto se trae bajo demanda (fase I-A). Si
      // IndexedDB tarda más del límite, continuamos y `getSaveItemAsync()`
      // podrá recuperar la ranura directamente de disco.
      if (db) {
        const keys = await idbLoadKeys();
        for (const key of keys) knownKeys.add(key);
        const activeId = activeSaveId();
        const eagerKeys = keys.filter((key) => isEagerKey(key, activeId));
        for (const [key, value] of await idbLoadValues(eagerKeys)) mirror.set(key, value);
      } else {
        // Fallback localStorage: registrar solo las claves (metadatos); los
        // valores se leen de localStorage en cada acceso síncrono.
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key) knownKeys.add(key);
          }
        } catch {
          /* noop */
        }
      }
    } catch (e) {
      console.warn("[saveStorage] inicialización incompleta:", (e as Error)?.message);
      usingFallback = !db;
    } finally {
      ready = true;
    }

    // La migración de partidas antiguas puede implicar varios megabytes y
    // muchas transacciones. Se ejecuta después de marcar el almacén como listo
    // para que nunca sea responsable de dejar la pantalla de inicio congelada.
    void migrateLegacySaveSlotsInBackground();
  })();
  return initPromise;
}

async function migrateLegacySaveSlotsInBackground(): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    const legacyKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(SAVE_KEY_PREFIX)) legacyKeys.push(key);
    }

    // Sólo migramos ranuras que no estén ya en memoria. Conservar el dato en
    // localStorage hasta confirmar la copia evita perder una carrera antigua
    // si se interrumpe el navegador durante la migración.
    for (const key of legacyKeys) {
      let value: string | null = null;
      try {
        value = localStorage.getItem(key);
      } catch {
        value = null;
      }
      if (!value) continue;

      knownKeys.add(key);
      if (!mirror.has(key)) {
        // Solo la ranura activa queda en RAM; las demás se migran a disco
        // y se cargarán bajo demanda (fase I-A).
        if (isEagerKey(key, activeSaveId())) mirror.set(key, value);
        if (db) {
          const ok = await idbPut(key, value);
          if (ok) safeRemoveItem(key);
          else mirror.set(key, value);
        } else {
          mirror.set(key, value);
        }
      } else if (db) {
        safeRemoveItem(key);
      }
    }
  } catch (e) {
    console.warn("[saveStorage] migración de partidas heredadas aplazada:", (e as Error)?.message);
  }
}

export function isSaveStorageReady(): boolean {
  return ready;
}

/** ¿Estamos limitados a `localStorage` porque IndexedDB no está disponible? */
export function isSaveStorageFallback(): boolean {
  return usingFallback;
}

/** Lectura síncrona de una ranura. */
export function getSaveItem(key: string): string | null {
  const cached = mirror.get(key);
  if (cached !== undefined) return cached;
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Lee una ranura directamente de IndexedDB si la carga inicial no la incluyó en el espejo. */
export async function getSaveItemAsync(key: string): Promise<string | null> {
  const cached = getSaveItem(key);
  if (cached !== null) return cached;
  await initSaveStorage();
  if (mirror.has(key)) return mirror.get(key) ?? null;
  if (typeof window === "undefined") return null;
  if (db) {
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        const tx = db!.transaction(STORE, "readonly");
        const request = tx.objectStore(STORE).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        tx.onabort = () => reject(tx.error);
      });
      if (typeof value === "string") {
        mirror.set(key, value);
        knownKeys.add(key);
        return value;
      }
    } catch (error) {
      console.warn(
        "[saveStorage] No se pudo recuperar directamente la ranura desde IndexedDB:",
        error,
      );
    }
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Escritura de una ranura. En modo fallback (`localStorage`) el resultado
 * es síncrono y real. Con IndexedDB la escritura es asíncrona por
 * naturaleza: `true` significa «espejo + cola», y si la transacción falla
 * de verdad (y también el respaldo) se avisa por evento/banner y la
 * escritura queda en cola para reintentar — nunca un fallo silencioso.
 * `flushSaveStorage()` sí espera y devuelve el resultado real.
 */
export function setSaveItem(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  // Multi-pestaña (fase M): la pestaña en solo-lectura no escribe ranuras.
  // Excepción: la cuarentena es una copia protectora con clave única que
  // nunca sobrescribe la ranura original.
  if (!key.startsWith(QUARANTINE_PREFIX) && isSaveWriteBlocked()) return false;
  mirror.set(key, value);
  knownKeys.add(key);
  pendingWrites.set(key, value);
  scheduleFlush();
  if (usingFallback) {
    // Sin IndexedDB no podemos prometer más de lo que dé `localStorage`.
    return safeSetItem(key, value);
  }
  return true;
}

export function removeSaveItem(key: string): void {
  if (isSaveWriteBlocked()) return;
  mirror.delete(key);
  knownKeys.delete(key);
  pendingWrites.set(key, null);
  scheduleFlush();
  safeRemoveItem(key);
}

/** Todas las claves conocidas (metadatos), estén o no cargadas en RAM. */
export function listSaveKeys(): string[] {
  return [...new Set([...knownKeys, ...mirror.keys()])];
}

/**
 * Expulsa una clave del espejo en memoria (sigue en IndexedDB y se puede
 * recargar con `getSaveItemAsync`). No toca claves con escritura pendiente:
 * su valor aún no está confirmado en disco.
 */
export function evictSaveItem(key: string): void {
  if (pendingWrites.has(key)) return;
  mirror.delete(key);
}

/**
 * Al cambiar de partida activa, las demás ranuras (y su historial) salen de
 * RAM: solo la activa merece estar espejada de forma permanente.
 */
export function evictInactiveSaveSlots(activeId: string | null): void {
  for (const key of [...mirror.keys()]) {
    if (isEagerKey(key, activeId)) continue;
    if (
      key.startsWith(SAVE_KEY_PREFIX) ||
      key.startsWith(SEASON_HISTORY_PREFIX) ||
      TRANSITION_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      evictSaveItem(key);
    }
  }
}

/**
 * Fuerza el volcado a disco de lo que quede en la cola (al cerrar, etc.) y
 * devuelve si TODO quedó escrito de verdad. Es también el reintento del
 * banner de fallo: las escrituras fallidas siguen en la cola.
 */
export function flushSaveStorage(): Promise<boolean> {
  return flushPending();
}

/**
 * Cuarentena de un save corrupto (fase J): copia el JSON crudo tal cual a
 * una clave `fcsim:quarantine:…` SIN tocar ni borrar la ranura original,
 * para que la partida no desaparezca en silencio y el crudo se pueda
 * descargar desde el modal de partidas. Dedupe por sesión: cargar en
 * bucle la misma ranura corrupta no genera copias infinitas.
 * Devuelve la clave de cuarentena o null si no se pudo copiar.
 */
const quarantinedThisSession = new Map<string, string>();

export function quarantineSaveRaw(key: string, raw: string): string | null {
  if (typeof window === "undefined" || !raw) return null;
  const fingerprint = `${key}:${raw.length}:${raw.slice(0, 64)}:${raw.slice(-64)}`;
  const existing = quarantinedThisSession.get(fingerprint);
  if (existing) return existing;
  let quarantineKey = `${QUARANTINE_PREFIX}${key}:corrupt:${Date.now()}`;
  let suffix = 0;
  while (knownKeys.has(quarantineKey) || mirror.has(quarantineKey)) {
    suffix += 1;
    quarantineKey = `${QUARANTINE_PREFIX}${key}:corrupt:${Date.now()}-${suffix}`;
  }
  if (!setSaveItem(quarantineKey, raw)) return null;
  quarantinedThisSession.set(fingerprint, quarantineKey);
  console.warn(
    "[saveStorage] save corrupto puesto en cuarentena (original intacto):",
    quarantineKey,
  );
  return quarantineKey;
}

/** Claves de cuarentena conocidas para una ranura (descarga del crudo). */
export function listQuarantineKeysFor(key: string): string[] {
  const prefix = `${QUARANTINE_PREFIX}${key}:`;
  return listSaveKeys().filter((candidate) => candidate.startsWith(prefix));
}

/** Espacio aproximado de las partidas cargadas en RAM, en KB (diagnóstico). */
export function saveStorageUsageKB(): number {
  let bytes = 0;
  for (const v of mirror.values()) bytes += v.length;
  return Math.round(bytes / 1024);
}

/**
 * Borra ranuras de partidas que ya no existen en la lista de partidas
 * guardadas (restos de un borrado interrumpido). Es basura pura: liberarla
 * siempre es seguro.
 */
let orphanCleanupRunning = false;

export function cleanupOrphanedSaveSlots(): void {
  if (typeof window === "undefined" || orphanCleanupRunning) return;
  orphanCleanupRunning = true;
  void (async () => {
    try {
      // Índice ausente/corrupto/vacío: no tocar ninguna carrera, ni siquiera
      // aunque exista una activa (antes eso borraba todas las demás).
      const valid = readValidSaveIds();
      if (!valid) {
        console.warn(
          "[saveStorage] índice de partidas no fiable; se omite la limpieza de ranuras.",
        );
        return;
      }
      for (const key of listSaveKeys()) {
        if (!key.startsWith(SAVE_KEY_PREFIX)) continue;
        const id = key.slice(SAVE_KEY_PREFIX.length);
        if (valid.has(id)) continue;
        // La ranura huérfana puede no estar en RAM (fase I-A): se carga una
        // a una bajo demanda, se pone en cuarentena y se expulsa del espejo.
        const value = await getSaveItemAsync(key);
        if (value === null) continue;
        let quarantineKey = `${QUARANTINE_PREFIX}${key}:${Date.now()}`;
        let suffix = 0;
        while (knownKeys.has(quarantineKey) || mirror.has(quarantineKey)) {
          suffix += 1;
          quarantineKey = `${QUARANTINE_PREFIX}${key}:${Date.now()}-${suffix}`;
        }
        if (setSaveItem(quarantineKey, value)) {
          removeSaveItem(key);
          await flushSaveStorage();
          evictSaveItem(quarantineKey);
          console.warn("[saveStorage] ranura huérfana puesta en cuarentena:", quarantineKey);
        }
      }
    } catch {
      /* el saneado no es crítico */
    } finally {
      orphanCleanupRunning = false;
    }
  })();
}
