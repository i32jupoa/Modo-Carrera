import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSave, type SaveGame } from "./store";
import {
  loadAllSaves,
  saveMultipleSaves,
  setCurrentSaveId,
  type SavedGameMeta,
} from "./savedGames";
import {
  getSaveItem,
  getSaveItemAsync,
  listQuarantineKeysFor,
  setSaveItem,
  SAVE_KEY_PREFIX,
} from "./saveStorage";
import {
  duplicateSavedGame,
  inspectAndQuarantineSaveSlot,
  loadQuarantinedRawSave,
  renameSavedGame,
  savedGameDisplayName,
  type SavedGameMetaWithName,
} from "./saveTransfer";

/**
 * FASE J (P1-4): guardado con red.
 *  - Save corrupto: aviso + cuarentena del crudo, original intacto.
 *  - Fallo de escritura: se refleja (flush false + evento), queda en cola
 *    y el reintento lo resuelve. Nada de true optimista silencioso.
 *  - Renombrar (nombre persistente) y duplicar (ranura nueva, id nuevo,
 *    copia profunda).
 *  - Save antiguo: fuera ajustes/dificultades, se conserva el mánager.
 */

function meta(id: string, overrides: Partial<SavedGameMetaWithName> = {}): SavedGameMetaWithName {
  return {
    id,
    teamId: "rma",
    teamName: "Real Madrid",
    teamColor: "#ffffff",
    league: "laliga",
    season: "2026/27",
    createdAt: "2026-07-01T00:00:00.000Z",
    lastPlayed: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

function minimalSave(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 2,
    myTeamId: "rma",
    myLeague: "laliga",
    season: "2026/27",
    currentDate: "2026-07-01",
    fixtures: {},
    standings: {},
    currentMatchday: {},
    lineups: {},
    formations: {},
    suspensions: {},
    cupFixtures: {},
    cupChampion: {},
    teamLeagueOverrides: {},
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  document.getElementById("fcsim-save-alert-banner")?.remove();
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as any).indexedDB;
});

describe("save corrupto al cargar", () => {
  it("loadSave avisa con banner, pone el crudo en cuarentena y no borra la ranura", async () => {
    const id = "corrupta-1";
    const raw = "{esto no es json de una partida";
    saveMultipleSaves([meta(id)]);
    setCurrentSaveId(id);
    setSaveItem(`${SAVE_KEY_PREFIX}${id}`, raw);

    expect(loadSave()).toBeNull();

    // Aviso visible y persistente con descarga del crudo.
    const banner = document.getElementById("fcsim-save-alert-banner");
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("dañada");
    expect(banner?.textContent).toContain("Descargar JSON crudo");

    // La ranura original sigue ahí, tal cual; y hay copia en cuarentena.
    expect(getSaveItem(`${SAVE_KEY_PREFIX}${id}`)).toBe(raw);
    expect(listQuarantineKeysFor(`${SAVE_KEY_PREFIX}${id}`).length).toBeGreaterThan(0);
    expect(await loadQuarantinedRawSave(id)).toBe(raw);

    // La partida no desaparece de la lista.
    expect(loadAllSaves().map((save) => save.id)).toContain(id);
  });

  it("inspectAndQuarantineSaveSlot detecta JSON roto y versión incompatible", async () => {
    setSaveItem(`${SAVE_KEY_PREFIX}corrupta-2`, "no-json{");
    const broken = await inspectAndQuarantineSaveSlot("corrupta-2");
    expect(broken.inspection.ok).toBe(false);
    expect(broken.quarantineKey).toBeTruthy();
    expect(await getSaveItemAsync(`${SAVE_KEY_PREFIX}corrupta-2`)).toBe("no-json{");

    setSaveItem(`${SAVE_KEY_PREFIX}corrupta-3`, JSON.stringify(minimalSave({ version: 99 })));
    const wrongVersion = await inspectAndQuarantineSaveSlot("corrupta-3");
    expect(wrongVersion.inspection.ok).toBe(false);
    if (!wrongVersion.inspection.ok) {
      expect(wrongVersion.inspection.error).toContain("Versión");
    }
  });
});

describe("save antiguo y retirada de ajustes", () => {
  it("carga sin settings y con managerName vacío", () => {
    const id = "antigua-sin-ajustes";
    saveMultipleSaves([meta(id)]);
    setCurrentSaveId(id);
    setSaveItem(`${SAVE_KEY_PREFIX}${id}`, JSON.stringify(minimalSave()));

    const save = loadSave() as (SaveGame & { settings?: unknown }) | null;
    expect(save).not.toBeNull();
    expect(save?.managerName).toBe("");
    expect(save?.settings).toBeUndefined();
  });

  it("conserva el mánager y descarta dificultades/tutorial guardados", () => {
    const id = "con-ajustes";
    saveMultipleSaves([meta(id)]);
    setCurrentSaveId(id);
    setSaveItem(
      `${SAVE_KEY_PREFIX}${id}`,
      JSON.stringify(
        minimalSave({
          settings: {
            managerName: "Álvaro",
            simDifficulty: "dificil",
            marketDifficulty: "facil",
            matchSpeed: 4,
            textSize: "grande",
            tutorialDone: true,
          },
        }),
      ),
    );

    const save = loadSave() as (SaveGame & { settings?: unknown }) | null;
    expect(save?.managerName).toBe("Álvaro");
    expect(save?.settings).toBeUndefined();
  });
});

describe("renombrar y duplicar partida", () => {
  it("renombrar persiste el nombre por ranura y vacío vuelve al equipo", () => {
    saveMultipleSaves([meta("renombrar-1") as SavedGameMeta]);

    const renamed = renameSavedGame("renombrar-1", "  La era Vini  ");
    expect(renamed && savedGameDisplayName(renamed)).toBe("La era Vini");
    const stored = loadAllSaves() as SavedGameMetaWithName[];
    expect(stored[0].name).toBe("La era Vini");
    expect(savedGameDisplayName(stored[0])).toBe("La era Vini");

    const cleared = renameSavedGame("renombrar-1", "   ");
    expect(cleared && savedGameDisplayName(cleared)).toBe("Real Madrid");
    expect((loadAllSaves() as SavedGameMetaWithName[])[0].name).toBeUndefined();
    expect(renameSavedGame("no-existe", "X")).toBeNull();
  });

  it("duplicar crea ranura nueva con id nuevo y copia profunda", async () => {
    const id = "duplicar-1";
    saveMultipleSaves([meta(id, { name: "Mi carrera" }) as SavedGameMeta]);
    setCurrentSaveId("otra-activa");
    const payload = minimalSave({
      settings: { managerName: "Álvaro", simDifficulty: "leyenda", tutorialDone: false },
      nested: { value: 1 },
    });
    setSaveItem(`${SAVE_KEY_PREFIX}${id}`, JSON.stringify(payload));

    const result = await duplicateSavedGame(id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.meta.id).not.toBe(id);
    expect(savedGameDisplayName(result.meta)).toBe("Mi carrera (copia)");
    expect(getCurrentSaveIdSafe()).toBe("otra-activa");

    const copyRaw = await getSaveItemAsync(`${SAVE_KEY_PREFIX}${result.meta.id}`);
    const copy = JSON.parse(copyRaw ?? "{}");
    expect(copy.saveId).toBe(result.meta.id);
    expect(copy.managerName).toBe("Álvaro");
    expect(copy.settings).toBeUndefined();
    expect(copy.nested).toEqual({ value: 1 });

    // Copia profunda: tocar la copia no toca la original.
    copy.nested.value = 99;
    setSaveItem(`${SAVE_KEY_PREFIX}${result.meta.id}`, JSON.stringify(copy));
    const original = JSON.parse((await getSaveItemAsync(`${SAVE_KEY_PREFIX}${id}`)) ?? "{}");
    expect(original.nested.value).toBe(1);

    expect(loadAllSaves().map((save) => save.id)).toEqual(
      expect.arrayContaining([id, result.meta.id]),
    );
  });

  it("duplicar una corrupta no crea ranura y deja el crudo en cuarentena", async () => {
    const id = "duplicar-corrupta";
    saveMultipleSaves([meta(id) as SavedGameMeta]);
    setSaveItem(`${SAVE_KEY_PREFIX}${id}`, "{roto");

    const result = await duplicateSavedGame(id);
    expect(result.ok).toBe(false);
    expect(loadAllSaves()).toHaveLength(1);
    expect(await loadQuarantinedRawSave(id)).toBe("{roto");
    expect(getSaveItem(`${SAVE_KEY_PREFIX}${id}`)).toBe("{roto");
  });
});

function getCurrentSaveIdSafe(): string | null {
  return localStorage.getItem("fcsim:save:current");
}

// --- Fallo de escritura con IndexedDB + localStorage rechazando -----------

function installFailingIndexedDb(state: { failWrites: boolean; data: Map<string, string> }) {
  const makeRequest = (result: unknown) => {
    const request: any = { result, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  };
  const db: any = {
    objectStoreNames: { contains: () => true },
    close: () => {},
    transaction: () => {
      const tx: any = { oncomplete: null, onerror: null, onabort: null, error: null };
      tx.objectStore = () => ({
        getAllKeys: () => makeRequest([...state.data.keys()]),
        get: (key: string) => makeRequest(state.data.get(key)),
        put: (value: string, key: string) => {
          if (state.failWrites) {
            tx.error = new Error("QuotaExceededError simulado");
            queueMicrotask(() => tx.onerror?.());
          } else {
            state.data.set(key, value);
            setTimeout(() => tx.oncomplete?.(), 0);
          }
          return makeRequest(key);
        },
        delete: (key: string) => {
          state.data.delete(key);
          setTimeout(() => tx.oncomplete?.(), 0);
          return makeRequest(undefined);
        },
      });
      // getAllKeys/get completan por oncomplete; put/delete lo disparan ellos.
      setTimeout(() => {
        if (!state.failWrites) tx.oncomplete?.();
      }, 0);
      return tx;
    },
  };
  (globalThis as any).indexedDB = {
    open: () => {
      const request: any = {
        result: db,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      setTimeout(() => request.onsuccess?.(), 0);
      return request;
    },
  };
}

describe("fallo de guardado (mock IndexedDB + localStorage)", () => {
  it("flush devuelve false, avisa por evento, conserva la escritura y el reintento la resuelve", async () => {
    const state = { failWrites: true, data: new Map<string, string>() };
    installFailingIndexedDb(state);
    // localStorage también rechaza la ranura (cuota): no hay respaldo.
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key.startsWith(SAVE_KEY_PREFIX)) {
        const error = new Error("quota");
        error.name = "QuotaExceededError";
        throw error;
      }
      return realSetItem.call(this, key, value);
    });

    vi.resetModules();
    const storage = await import("./saveStorage");
    await storage.initSaveStorage();

    const failures: unknown[] = [];
    const off = storage.onSaveWriteFailure((failure) => failures.push(failure));
    const domEvents: string[] = [];
    const onFailed = () => domEvents.push("failed");
    const onOk = () => domEvents.push("ok");
    window.addEventListener(storage.SAVE_WRITE_FAILED_EVENT, onFailed);
    window.addEventListener(storage.SAVE_WRITE_OK_EVENT, onOk);

    try {
      const key = `${SAVE_KEY_PREFIX}fallo-1`;
      storage.setSaveItem(key, JSON.stringify(minimalSave()));
      // El flush espera de verdad: false, no un true optimista silencioso.
      await expect(storage.flushSaveStorage()).resolves.toBe(false);
      expect(failures).toHaveLength(1);
      expect(domEvents).toContain("failed");
      expect(storage.getUnresolvedSaveWriteFailures().map((f) => f.key)).toContain(key);
      // La escritura no se perdió: sigue en el espejo para reintentar.
      expect(storage.getSaveItem(key)).toContain("rma");
      expect(state.data.has(key)).toBe(false);

      // Reintento cuando el almacenamiento vuelve: entra y se avisa del OK.
      state.failWrites = false;
      await expect(storage.flushSaveStorage()).resolves.toBe(true);
      expect(state.data.get(key)).toContain("rma");
      expect(storage.getUnresolvedSaveWriteFailures()).toHaveLength(0);
      expect(domEvents).toContain("ok");
    } finally {
      off();
      window.removeEventListener(storage.SAVE_WRITE_FAILED_EVENT, onFailed);
      window.removeEventListener(storage.SAVE_WRITE_OK_EVENT, onOk);
      vi.resetModules();
    }
  });
});
