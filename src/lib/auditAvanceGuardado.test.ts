// @vitest-environment jsdom
// @vitest-environment-options {"storageQuota": 2147483648}
/**
 * Auditoría avance/guardado 29-12-2026 — reproducciones permanentes:
 *
 * G1: la segunda pestaña en solo-lectura escribía los sidecars de
 * IndexedDB (mercado/cantera) y podía avanzar/saltar/cambiar de
 * temporada, dejando SaveGame en T1 y mercado en T2. Renombrar fingía
 * éxito. Ahora todo gatea con isSaveWriteBlocked y el avance aborta.
 *
 * G2: garantía final/layered/puesta al día simulaban partidos de
 * fechas distintas con el reloj congelado: lesionados evaluados a
 * currentDate y energía sin recuperar entre partidos (Madrid 7/11 a
 * energía 0 en la garantía, Ceuta 5/11 en layered). Copa/continental
 * en advanceTime perdía un día de recuperación. Ahora el once y el
 * banquillo se evalúan a la fecha del fixture.
 *
 * Import basura: validateSaveShape aceptaba saves que loadSave luego
 * rechazaba (ranura nacida muerta) y el import no sellaba version: 2.
 * Ahora se rechaza la basura con mensaje y el heredado cargable se
 * normaliza (version 2, liga y contenedores completados).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  ensureTabLock,
  isTabReadonly,
  resetMultiTabLockForTests,
} from "./multiTabLock";
import { idbRemoveItem, idbSetItem, idbSetItems } from "./transfers/marketIdb";
import { saveTransferSystem } from "./transfers/Persistence";
import { saveAcademySave } from "./academy/academyPersistence";
import {
  duplicateSavedGame,
  importSaveFromText,
  renameSavedGame,
  validateSaveTransferText,
} from "./saveTransfer";
import { MARKET_STATE_VERSION } from "./transfers/constants";
import { ensurePoolSquadsForSave } from "./poolSquads";
import { newSave, loadSave, saveSave, advanceMatchdayLayered, completeCompetitionsThroughDate, getBenchForTeam, getStartersWithFormation, initializeUserSquadRoles, type SaveGame } from "./store";
import { addSaveToMultiple, setCurrentSaveId } from "./savedGames";
import { usePlayersStore } from "../store/playersStore";
import { advanceToNextSeason } from "./season/seasonRollover";

/* ------------------------------------------------------------------ */
/* Fake IndexedDB (mismo patrón que saveStorage.lazy.test.ts)          */
/* ------------------------------------------------------------------ */
function installFakeIndexedDb(seed: Map<string, string>) {
  const store = {
    get(key: string) {
      const req: any = {};
      queueMicrotask(() => {
        req.result = seed.get(key);
        req.onsuccess?.();
      });
      return req;
    },
    getAllKeys() {
      const req: any = {};
      queueMicrotask(() => {
        req.result = [...seed.keys()];
        req.onsuccess?.();
      });
      return req;
    },
    put(value: string, key: string) {
      seed.set(key, value);
      return {};
    },
    delete(key: string) {
      seed.delete(key);
      return {};
    },
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx: any = { objectStore: () => store };
      setTimeout(() => tx.oncomplete?.(), 0);
      return tx;
    },
    close: () => undefined,
  };
  (globalThis as any).indexedDB = {
    open: () => {
      const req: any = { result: db };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("G1 segunda pestaña en solo-lectura", () => {
  const idbData = new Map<string, string>();

  beforeEach(() => {
    localStorage.clear();
    installFakeIndexedDb(idbData);
    resetMultiTabLockForTests("tab-a");
    ensureTabLock();
    expect(isTabReadonly()).toBe(false);
  });

  afterAll(() => {
    resetMultiTabLockForTests();
    delete (globalThis as any).indexedDB;
  });

  it("readonly no escribe ni borra sidecars de mercado/cantera ni finge éxito", async () => {
    // Propietaria: escribe mercado y cantera.
    await expect(idbSetItem("fcsim:market:v1:s1", "mercado-T1")).resolves.toBe(true);
    await expect(
      saveAcademySave({ version: 1, clubs: {} } as any, "s1"),
    ).resolves.toBe(true);
    expect(idbData.get("fcsim:market:v1:s1")).toBe("mercado-T1");
    expect(idbData.has("fcsim:academy:v1:s1")).toBe(true);

    // Índice de partidas para renombrar.
    localStorage.setItem(
      "fcsim:saves:v2",
      JSON.stringify([{ id: "s1", teamId: "rma", teamName: "Real Madrid", name: "Partida 1" }]),
    );
    expect(renameSavedGame("s1", "Mi Madrid")?.name).toBe("Mi Madrid");

    // Segunda pestaña: solo-lectura.
    resetMultiTabLockForTests("tab-b");
    ensureTabLock();
    expect(isTabReadonly()).toBe(true);

    await expect(idbSetItem("fcsim:market:v1:s1", "mercado-T2")).resolves.toBe(false);
    await expect(idbSetItems({ "fcsim:academy:v1:s1": "cantera-T2" })).resolves.toBe(false);
    idbRemoveItem("fcsim:market:v1:s1");
    await tick();
    expect(idbData.get("fcsim:market:v1:s1")).toBe("mercado-T1");
    expect(idbData.get("fcsim:academy:v1:s1")).not.toBe("cantera-T2");

    await expect(saveTransferSystem()).resolves.toBe(false);
    await expect(saveAcademySave({ version: 1, clubs: {} } as any, "s1")).resolves.toBe(false);

    // Renombrar no finge éxito y el índice queda como estaba.
    expect(renameSavedGame("s1", "Robada")).toBeNull();
    const index = JSON.parse(localStorage.getItem("fcsim:saves:v2") ?? "[]");
    expect(index[0].name).toBe("Mi Madrid");

    // Importar/duplicar tampoco.
    const imported = await importSaveFromText(
      JSON.stringify({ myTeamId: "rma", season: "2027-28" }),
    );
    expect(imported.ok).toBe(false);
    if (!imported.ok) expect(imported.error).toMatch(/solo-lectura/);
    const duplicated = await duplicateSavedGame("s1");
    expect(duplicated.ok).toBe(false);
  });

  it("readonly aborta avance, layered, garantía final y cambio de temporada", async () => {
    resetMultiTabLockForTests("tab-b");
    ensureTabLock();
    expect(isTabReadonly()).toBe(true);

    const before = usePlayersStore.getState().currentDate;
    expect(usePlayersStore.getState().advanceTime(1)).toBe(0);
    expect(usePlayersStore.getState().currentDate).toBe(before);

    const save = { myTeamId: "rma", season: "2026-27" } as unknown as SaveGame;
    await expect(advanceMatchdayLayered(save)).resolves.toBe(save);
    expect(completeCompetitionsThroughDate(save, "2027-06-25")).toBe(save);
    await expect(advanceToNextSeason(save)).rejects.toThrow(/solo-lectura/);
  });
});

describe("import basura / heredado", () => {
  beforeEach(() => {
    localStorage.clear();
    resetMultiTabLockForTests("tab-a");
    ensureTabLock();
  });

  afterAll(() => resetMultiTabLockForTests());

  it("rechaza con mensaje lo que loadSave rechazaría después", () => {
    const cases: Array<[string, unknown, RegExp]> = [
      ["versión futura", { version: 99, myTeamId: "rma", season: "2027-28" }, /versión/],
      ["fixtures basura", { myTeamId: "rma", season: "2027-28", fixtures: { laliga: "basura" } }, /fixtures/],
      ["fixture no objeto", { myTeamId: "rma", season: "2027-28", fixtures: { laliga: ["basura"] } }, /fixtures/],
      ["fecha imposible", { myTeamId: "rma", season: "2027-28", currentDate: "2027-02-30" }, /currentDate/],
      ["temporada basura", { myTeamId: "rma", season: "ayer" }, /temporada/],
      ["equipo inexistente", { myTeamId: "no-existe", season: "2027-28" }, /equipo/],
      [
        "mercado de otra versión",
        {
          kind: "modo-carrera-save",
          version: 1,
          save: { myTeamId: "rma", season: "2027-28" },
          market: { "fcsim:market:v1:x": { version: MARKET_STATE_VERSION + 1 } },
        },
        /mercado/,
      ],
      [
        "cantera basura",
        {
          kind: "modo-carrera-save",
          version: 1,
          save: { myTeamId: "rma", season: "2027-28" },
          academy: { clubs: "basura" },
        },
        /cantera/,
      ],
    ];
    for (const [label, payload, pattern] of cases) {
      const result = validateSaveTransferText(JSON.stringify(payload));
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.error, label).toMatch(pattern);
    }
  });

  it("normaliza el heredado sin versión y la ranura importada carga de verdad", async () => {
    const legacy = { myTeamId: "rma", season: "2027-28" };
    const validated = validateSaveTransferText(JSON.stringify(legacy));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.envelope.save.version).toBe(2);
      expect(validated.envelope.save.myLeague).toBeTruthy();
      expect(validated.envelope.save.currentDate).toBe("2027-07-01");
    }

    const imported = await importSaveFromText(JSON.stringify(legacy));
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const stored = JSON.parse(localStorage.getItem(`fcsim:save:v2:${imported.meta.id}`) ?? "{}");
    expect(stored.version).toBe(2);

    // La reproducción exacta del fallo: antes loadSave devolvía null.
    setCurrentSaveId(imported.meta.id);
    const loaded = loadSave();
    expect(loaded).not.toBeNull();
    expect(loaded?.myTeamId).toBe("rma");
  });
});

/* ------------------------------------------------------------------ */
/* G2 reloj por fecha de fixture                                       */
/* ------------------------------------------------------------------ */
function seedCareer(teamId: string): SaveGame {
  localStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const save = initializeUserSquadRoles(newSave(teamId));
  try {
    ensurePoolSquadsForSave(save);
  } catch {
    /* pools opcionales en el harness */
  }
  addSaveToMultiple(save);
  saveSave(save);
  usePlayersStore.getState().init();
  return loadSave()!;
}

function setPlayerStats(
  playerId: string,
  patch: Record<string, unknown>,
) {
  const state = usePlayersStore.getState();
  usePlayersStore.setState({
    stats: {
      ...state.stats,
      [playerId]: { ...(state.stats[playerId] ?? ({} as any)), ...patch },
    },
  } as any);
}

describe("G2 energía/lesiones a fecha del fixture", () => {
  beforeEach(() => {
    resetMultiTabLockForTests("tab-a");
    ensureTabLock();
  });

  afterAll(() => resetMultiTabLockForTests());

  it(
    "Madrid garantía: once recuperado entre partidos y baja del día fuera aunque el reloj esté al final",
    () => {
      const save = seedCareer("rma");
      const first = getStartersWithFormation(save, "rma", {
        fixture: { fixtureId: "g2-a", opponentId: "bar", isHome: true, competition: "league", matchday: 3, date: "2026-09-01" },
      });
      const xiIds = first.players.map((p) => p.id);
      expect(xiIds).toHaveLength(11);
      save.lineups = { ...(save.lineups ?? {}), rma: xiIds };
      save.formations = { ...(save.formations ?? {}), rma: first.formation };

      // Reloj congelado al final del salto (garantía), energía drenada a
      // 0 el 1-sep y un titular de baja hasta el 20-sep: para el
      // partido del 15-sep está lesionado, aunque a 25-jun ya volvió.
      usePlayersStore.setState({ currentDate: "2027-06-25" } as any);
      for (const id of xiIds) {
        setPlayerStats(id, { energy: 0, energyLastUpdatedDate: "2026-09-01", injuredUntilDate: undefined, injuredUntil: 0 });
      }
      setPlayerStats(xiIds[5], { injuredUntilDate: "2026-09-20", injuryDurationDays: 30 });

      const data = getStartersWithFormation(save, "rma", {
        fixture: { fixtureId: "g2-b", opponentId: "bar", isHome: true, competition: "cup", matchday: 1, date: "2026-09-15" },
      });
      expect(data.players).toHaveLength(11);
      expect(data.players.map((p) => p.id)).not.toContain(xiIds[5]);
      // 14 días × +5 = 70 antes del partido; antes del arreglo: 0.
      const energies = data.players.map((p) => p.energy ?? 100);
      expect(Math.min(...energies)).toBeGreaterThanOrEqual(65);
      expect(energies.filter((e) => e <= 0)).toHaveLength(0);

      // Banquillo con el mismo reloj: el lesionado del 15-sep no entra.
      const bench = getBenchForTeam(save, "rma", data.players, "cup", "2026-09-15");
      expect(bench.map((p) => p.id)).not.toContain(xiIds[5]);
    },
    180_000,
  );

  it(
    "quien ya volvió para el fixture entra aunque a currentDate siga de baja",
    () => {
      const save = seedCareer("rma");
      const first = getStartersWithFormation(save, "rma", {
        fixture: { fixtureId: "g2-c", opponentId: "bar", isHome: true, competition: "league", matchday: 3, date: "2026-09-01" },
      });
      const xiIds = first.players.map((p) => p.id);
      save.lineups = { ...(save.lineups ?? {}), rma: xiIds };
      save.formations = { ...(save.formations ?? {}), rma: first.formation };

      // Reloj al principio (layered/puesta al día): baja hasta el 10-sep,
      // partido el 15-sep. Antes quedaba fuera por evaluar a 1-sep.
      usePlayersStore.setState({ currentDate: "2026-09-01" } as any);
      for (const id of xiIds) {
        setPlayerStats(id, { energy: 50, energyLastUpdatedDate: "2026-09-01", injuredUntilDate: undefined, injuredUntil: 0 });
      }
      setPlayerStats(xiIds[5], { injuredUntilDate: "2026-09-10", injuryDurationDays: 20 });

      const data = getStartersWithFormation(save, "rma", {
        fixture: { fixtureId: "g2-d", opponentId: "bar", isHome: true, competition: "league", matchday: 5, date: "2026-09-15" },
      });
      expect(data.players.map((p) => p.id)).toContain(xiIds[5]);
      // Y con la energía de 14 días de recuperación (50 → 100).
      const returned = data.players.find((p) => p.id === xiIds[5]);
      expect(returned?.energy ?? 0).toBeGreaterThanOrEqual(95);
    },
    180_000,
  );

  it(
    "Ceuta layered: el once no sale a energía 0 tras dos semanas sin jugar",
    async () => {
      const save = seedCareer("ceuta");
      const league = save.myLeague;
      const first = getStartersWithFormation(save, "ceuta", {
        fixture: { fixtureId: "g2-e", opponentId: "rma", isHome: true, competition: "league", matchday: 1, date: "2026-08-15" },
      });
      const xiIds = first.players.map((p) => p.id);
      expect(xiIds).toHaveLength(11);
      save.lineups = { ...(save.lineups ?? {}), ceuta: xiIds };
      save.formations = { ...(save.formations ?? {}), ceuta: first.formation };

      // Energía a 0 sellada el 15-ago, reloj congelado ese día y partido
      // layered el 29-ago: 14 días de recuperación antes de jugar.
      usePlayersStore.setState({ currentDate: "2026-08-15" } as any);
      for (const id of xiIds) {
        setPlayerStats(id, { energy: 0, energyLastUpdatedDate: "2026-08-15", injuredUntilDate: undefined, injuredUntil: 0 });
      }
      const matchday = save.currentMatchday[league] ?? 1;
      save.fixtures = {
        [league]: [
          {
            id: "g2-layered-ceuta",
            league,
            competition: "league",
            matchday,
            homeId: "ceuta",
            awayId: "rma",
            date: "2026-08-29",
            result: null,
          } as any,
        ],
      };
      save.standings = { [league]: save.standings[league] ?? [] } as any;
      save.cupFixtures = {} as any;

      const next = await advanceMatchdayLayered(save);
      const fixture = (next.fixtures[league] ?? []).find((f: any) => f.id === "g2-layered-ceuta");
      expect(fixture?.result).toBeTruthy();

      const stats = usePlayersStore.getState().stats;
      const endEnergies = xiIds.map((id) => Number(stats[id]?.energy ?? 100));
      // Antes del arreglo: 5/11 (o más) acababan a 0. Ahora salen a 70
      // y nadie acaba el partido a 0.
      expect(endEnergies.filter((e) => e <= 0)).toHaveLength(0);
      expect(Math.min(...endEnergies)).toBeGreaterThan(10);
    },
    180_000,
  );

  it(
    "copa al día siguiente en advanceTime: +5 de recuperación antes de jugar",
    () => {
      const save = seedCareer("rma");
      const first = getStartersWithFormation(save, "rma", {
        fixture: { fixtureId: "g2-f", opponentId: "bar", isHome: true, competition: "league", matchday: 3, date: "2026-09-01" },
      });
      const xiIds = first.players.map((p) => p.id);
      save.lineups = { ...(save.lineups ?? {}), rma: xiIds };
      save.formations = { ...(save.formations ?? {}), rma: first.formation };

      // Energía 50 sellada hoy; el partido de copa es mañana. El once de
      // copa debe salir a 55, no a 50 (el día que se perdía).
      usePlayersStore.setState({ currentDate: "2026-09-01" } as any);
      for (const id of xiIds) {
        setPlayerStats(id, { energy: 50, energyLastUpdatedDate: "2026-09-01", injuredUntilDate: undefined, injuredUntil: 0 });
      }
      const data = getStartersWithFormation(save, "rma", {
        fixture: { fixtureId: "g2-g", opponentId: "bar", isHome: true, competition: "cup", matchday: 1, date: "2026-09-02" },
      });
      const energies = data.players.map((p) => p.energy ?? 100);
      expect(Math.min(...energies)).toBeGreaterThanOrEqual(55);
    },
    180_000,
  );
});
