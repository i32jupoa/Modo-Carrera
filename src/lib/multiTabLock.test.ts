import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureTabLock,
  isSaveWriteBlocked,
  resetMultiTabLockForTests,
  TAB_LOCK_KEY,
  TAB_LOCK_STALE_MS,
} from "./multiTabLock";

/**
 * Fase M: multi-pestaña. La primera pestaña reclama el lock y escribe; la
 * segunda queda en solo-lectura con banner y su guardado se bloquea, para
 * que no pise la partida de la primera. Cada «pestaña» se simula
 * reseteando el módulo con otro tabId sobre el mismo localStorage.
 */
describe("multiTabLock (fase M)", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    resetMultiTabLockForTests("tab-a");
  });

  afterEach(() => {
    resetMultiTabLockForTests();
    vi.restoreAllMocks();
  });

  it("la primera pestaña reclama el lock y puede guardar", () => {
    expect(ensureTabLock()).toBe("owner");
    expect(isSaveWriteBlocked()).toBe(false);
    const record = JSON.parse(localStorage.getItem(TAB_LOCK_KEY) ?? "{}");
    expect(record.tabId).toBe("tab-a");
    expect(document.getElementById("fcsim-multi-tab-banner")).toBeNull();
  });

  it("la segunda pestaña queda en solo-lectura, con banner y guardado bloqueado", () => {
    ensureTabLock(); // pestaña A jugando
    resetMultiTabLockForTests("tab-b"); // se abre la pestaña B
    expect(ensureTabLock()).toBe("readonly");
    expect(isSaveWriteBlocked()).toBe(true);
    const banner = document.getElementById("fcsim-multi-tab-banner");
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("solo-lectura");
    // El lock sigue siendo de A: B no lo ha pisado.
    expect(JSON.parse(localStorage.getItem(TAB_LOCK_KEY) ?? "{}").tabId).toBe("tab-a");
  });

  it("la solo-lectura no reclama automáticamente aunque la propietaria cierre", () => {
    ensureTabLock();
    resetMultiTabLockForTests("tab-b");
    expect(ensureTabLock()).toBe("readonly");
    localStorage.removeItem(TAB_LOCK_KEY); // A se cierra y libera
    // B sigue bloqueada hasta recargar: su estado en memoria es viejo.
    expect(isSaveWriteBlocked()).toBe(true);
    // Tras recargar (nuevo estado de módulo) sí reclama el lock libre.
    resetMultiTabLockForTests("tab-b-reloaded");
    expect(ensureTabLock()).toBe("owner");
    expect(isSaveWriteBlocked()).toBe(false);
  });

  it("un lock caducado (crash sin pagehide) se puede reclamar", () => {
    localStorage.setItem(
      TAB_LOCK_KEY,
      JSON.stringify({
        tabId: "tab-crashed",
        heartbeat: Date.now() - TAB_LOCK_STALE_MS - 1_000,
        claimedAt: Date.now() - 60_000,
      }),
    );
    expect(ensureTabLock()).toBe("owner");
    expect(JSON.parse(localStorage.getItem(TAB_LOCK_KEY) ?? "{}").tabId).toBe("tab-a");
  });

  it("la misma pestaña tras recargar (mismo tabId de sessionStorage) sigue siendo propietaria", () => {
    sessionStorage.clear();
    resetMultiTabLockForTests(); // sin override: tabId de sessionStorage
    expect(ensureTabLock()).toBe("owner");
    const firstTabId = JSON.parse(localStorage.getItem(TAB_LOCK_KEY) ?? "{}").tabId;
    resetMultiTabLockForTests(); // recarga: nueva instancia, misma pestaña
    expect(ensureTabLock()).toBe("owner");
    expect(isSaveWriteBlocked()).toBe(false);
    expect(JSON.parse(localStorage.getItem(TAB_LOCK_KEY) ?? "{}").tabId).toBe(firstTabId);
  });

  it("si otra pestaña reclama el lock, la propietaria pasa a solo-lectura al guardar", () => {
    ensureTabLock();
    expect(isSaveWriteBlocked()).toBe(false);
    // Esta pestaña estuvo oculta, su heartbeat caducó y otra reclamó.
    localStorage.setItem(
      TAB_LOCK_KEY,
      JSON.stringify({ tabId: "tab-b", heartbeat: Date.now(), claimedAt: Date.now() }),
    );
    expect(isSaveWriteBlocked()).toBe(true);
    expect(document.getElementById("fcsim-multi-tab-banner")).not.toBeNull();
  });
});
