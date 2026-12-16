import { afterEach, describe, expect, it, vi } from "vitest";
import { createTimeBudget } from "@/lib/timeBudget";

/**
 * FASE I-A: IndexedDB carga solo metadatos + ranura activa al arrancar;
 * el resto se trae bajo demanda y se expulsa de RAM al cambiar de partida.
 * Y el troceo de simulación cede por presupuesto de tiempo, no por lotes.
 */

function installFakeIndexedDb(seed: Map<string, string>) {
  const data = new Map(seed);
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
        getAllKeys: () => makeRequest([...data.keys()]),
        get: (key: string) => makeRequest(data.get(key)),
        put: (value: string, key: string) => {
          data.set(key, value);
          return makeRequest(key);
        },
        delete: (key: string) => {
          data.delete(key);
          return makeRequest(undefined);
        },
      });
      setTimeout(() => tx.oncomplete?.(), 0);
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
  return data;
}

afterEach(() => {
  delete (globalThis as any).indexedDB;
  localStorage.clear();
  vi.resetModules();
});

describe("fase I-A · IndexedDB perezoso", () => {
  it("al arrancar solo trae metadatos + ranura activa; el resto bajo demanda", async () => {
    localStorage.setItem("fcsim:save:current", "activa");
    localStorage.setItem("fcsim:saves:v2", JSON.stringify([{ id: "activa" }, { id: "otra" }]));
    const big = "x".repeat(50_000);
    installFakeIndexedDb(
      new Map([
        ["fcsim:save:v2:activa", `{"myTeamId":"rma","pad":"${big}"}`],
        ["fcsim:save:v2:otra", `{"myTeamId":"fcb","pad":"${big}"}`],
        ["fcsim:season-history:v1:activa:2025-26", `{"pad":"${big}"}`],
        ["fcsim:season-history:v1:otra:2025-26", `{"pad":"${big}"}`],
        ["fcsim:quarantine:fcsim:save:v2:vieja:1", `{"pad":"${big}"}`],
      ]),
    );

    vi.resetModules();
    const storage = await import("@/lib/saveStorage");
    await storage.initSaveStorage();

    // Activa + su historial en RAM; la otra carrera solo como metadato.
    expect(storage.getSaveItem("fcsim:save:v2:activa")).toContain("rma");
    expect(storage.getSaveItem("fcsim:season-history:v1:activa:2025-26")).not.toBeNull();
    expect(storage.getSaveItem("fcsim:save:v2:otra")).toBeNull();
    expect(storage.getSaveItem("fcsim:season-history:v1:otra:2025-26")).toBeNull();
    expect(storage.listSaveKeys()).toContain("fcsim:save:v2:otra");
    expect(storage.listSaveKeys()).toContain("fcsim:season-history:v1:otra:2025-26");
    // RAM espejada: ~2 claves grandes, no las 5.
    expect(storage.saveStorageUsageKB()).toBeLessThan(150);

    // Bajo demanda sí se carga, y al volver a la activa se expulsa.
    const otra = await storage.getSaveItemAsync("fcsim:save:v2:otra");
    expect(otra).toContain("fcb");
    expect(storage.getSaveItem("fcsim:save:v2:otra")).not.toBeNull();
    storage.evictInactiveSaveSlots("activa");
    expect(storage.getSaveItem("fcsim:save:v2:otra")).toBeNull();
    expect(storage.getSaveItem("fcsim:save:v2:activa")).not.toBeNull();
    expect(storage.listSaveKeys()).toContain("fcsim:save:v2:otra");
  });
});

describe("fase I-A · presupuesto de tiempo", () => {
  it("cede al agotar el presupuesto y no antes; el orden no cambia", async () => {
    let clock = 0;
    let yields = 0;
    const budget = createTimeBudget({
      budgetMs: 12,
      checkEvery: 1,
      now: () => clock,
      yieldControl: async () => {
        yields += 1;
      },
    });
    const order: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      order.push(i);
      clock += 5; // cada unidad cuesta 5 ms simulados
      await budget.yieldIfNeeded();
    }
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // 50 ms de trabajo con presupuesto de 12 ms: varias cesiones, no 10.
    expect(yields).toBeGreaterThanOrEqual(3);
    expect(yields).toBeLessThan(10);
  });
});
