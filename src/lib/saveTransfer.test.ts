import { beforeEach, describe, expect, it } from "vitest";
import {
  buildSaveTransferEnvelope,
  importSaveFromText,
  validateSaveTransferText,
} from "./saveTransfer";
import { getCurrentSaveId, loadAllSaves, loadSaveById, setCurrentSaveId } from "./savedGames";
import { flushPendingSaveNow, installSaveFlushOnHide, saveSave, type SaveGame } from "./store";

/**
 * FASE H/J: exportar/importar con validación y flush al cerrar/ocultar.
 */

function minimalSave(overrides: Record<string, unknown> = {}): SaveGame {
  return {
    myTeamId: "rma",
    season: "2027-28",
    currentDate: "2027-09-01",
    fixtures: {},
    standings: {},
    teamLeagueOverrides: {},
    ...overrides,
  } as unknown as SaveGame;
}

describe("validación de importación", () => {
  it("acepta un sobre v1 y un SaveGame desnudo heredado", () => {
    const envelope = buildSaveTransferEnvelope({ save: minimalSave(), teamName: "Real Madrid" });
    const result = validateSaveTransferText(JSON.stringify(envelope));
    expect(result.ok).toBe(true);

    const legacy = validateSaveTransferText(JSON.stringify(minimalSave()));
    expect(legacy.ok).toBe(true);
    if (legacy.ok) expect(legacy.legacy).toBe(true);
  });

  it("rechaza con errores claros sin aceptar nada a medias", () => {
    const cases: Array<[string, string]> = [
      ["", "vacío"],
      ["no es json {", "JSON"],
      [JSON.stringify({ kind: "otro-juego", version: 1, save: minimalSave() }), "Modo Carrera"],
      [
        JSON.stringify({ kind: "modo-carrera-save", version: 99, save: minimalSave() }),
        "versión más nueva",
      ],
      [
        JSON.stringify(
          buildSaveTransferEnvelope({ save: minimalSave({ myTeamId: "equipo-inventado" }) }),
        ),
        "no existe",
      ],
      [
        JSON.stringify(buildSaveTransferEnvelope({ save: minimalSave({ fixtures: [1, 2, 3] }) })),
        "fixtures",
      ],
      [
        JSON.stringify({
          ...buildSaveTransferEnvelope({ save: minimalSave() }),
          market: { "": 42 },
        }),
        "mercado",
      ],
    ];
    for (const [text, fragment] of cases) {
      const result = validateSaveTransferText(text);
      expect(result.ok, text.slice(0, 60)).toBe(false);
      if (!result.ok) expect(result.error).toContain(fragment);
    }
  });
});

describe("importación como ranura nueva", () => {
  beforeEach(() => {
    localStorage.clear();
    setCurrentSaveId("partida-actual");
  });

  it("crea una ranura nueva y no toca la partida activa", async () => {
    const envelope = buildSaveTransferEnvelope({ save: minimalSave(), teamName: "Real Madrid" });
    const result = await importSaveFromText(JSON.stringify(envelope));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.meta.id).not.toBe("partida-actual");
    expect(getCurrentSaveId()).toBe("partida-actual");
    expect(loadAllSaves().map((save) => save.id)).toContain(result.meta.id);
    const stored = loadSaveById(result.meta.id) as (SaveGame & { saveId?: string }) | null;
    expect(stored?.myTeamId).toBe("rma");
    expect(stored?.saveId).toBe(result.meta.id);
  });

  it("un archivo erróneo no crea ranura ni rompe la actual", async () => {
    const before = loadAllSaves().length;
    const result = await importSaveFromText("{roto");
    expect(result.ok).toBe(false);
    expect(loadAllSaves()).toHaveLength(before);
    expect(getCurrentSaveId()).toBe("partida-actual");
  });
});

describe("flush al cerrar/ocultar la pestaña", () => {
  beforeEach(() => {
    localStorage.clear();
    setCurrentSaveId("flush-test");
  });

  it("la última acción diferida se escribe ya con flushPendingSaveNow", () => {
    // saveSave difiere la escritura (timer + idle): sin flush, cerrar la
    // pestaña en ese instante perdía la acción.
    saveSave(minimalSave({ currentDate: "2027-09-15" }));
    expect(loadSaveById("flush-test")?.currentDate).not.toBe("2027-09-15");
    expect(flushPendingSaveNow()).toBe(true);
    expect(loadSaveById("flush-test")?.currentDate).toBe("2027-09-15");
  });

  it("pagehide y visibilitychange a oculto disparan el flush completo", () => {
    const uninstall = installSaveFlushOnHide();
    try {
      saveSave(minimalSave({ currentDate: "2027-10-01" }));
      window.dispatchEvent(new Event("pagehide"));
      expect(loadSaveById("flush-test")?.currentDate).toBe("2027-10-01");

      saveSave(minimalSave({ currentDate: "2027-11-01" }));
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      expect(loadSaveById("flush-test")?.currentDate).toBe("2027-11-01");
    } finally {
      uninstall();
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
  });
});
