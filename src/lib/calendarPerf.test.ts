import { describe, expect, it } from "vitest";
import { getAllTeams } from "@/data/teams";
import { newSave, saveSave, getStartersWithFormation } from "@/lib/store";
import { compactPlayerStats, expandPlayerStats } from "@/lib/statsCompact";
import { applyMonthlyProgression, normalizeDynamicStats } from "@/lib/playerProgression";
import {
  defaultStats,
  playerAgeAtDate,
  setPlayerClub,
  squadForTeam,
  usePlayersStore,
  withPlayerStatsBatch,
} from "@/store/playersStore";

/**
 * Regresión de rendimiento del avance de calendario (2026-12-17).
 *
 * Antes: saltar septiembre de la 1ª temporada tardaba ~185 s en el harness
 * (cantera IA con yields cada 8 clubes, XI probando 24 formaciones con un
 * hash por celda, payload de guardado de ~58 MB por los contadores a cero
 * de ~25.000 jugadores). Estos tests fijan la equivalencia de resultados
 * de las optimizaciones y un presupuesto de tiempo holgado anti-regresión.
 */
describe("rendimiento avance calendario: equivalencia", () => {
  it("compactar/expandir stats reproduce la entrada original", () => {
    const base = defaultStats() as unknown as Record<string, unknown>;
    const withDynamic = {
      ...base,
      goals: 7,
      energy: 63,
      dynamicStats: {
        seasonGoals: 7,
        seasonAssists: 0,
        seasonAppearances: 12,
        seasonMinutes: 900,
        seasonMVPs: 1,
        seasonCleanSheets: 0,
        seasonAverageRating: 7.2,
        seasonRatingTotal: 86.4,
        seasonRatingCount: 12,
        seasonTrophies: 0,
        monthlyStats: [
          {
            month: 9,
            year: 2026,
            goals: 3,
            assists: 0,
            appearances: 4,
            averageRating: 7.5,
            mvpCount: 1,
            cleanSheets: 0,
            ratingTotal: 30,
            ratingCount: 4,
            ovr: 81.4,
          },
        ],
        currentOVR: 81.4,
        baseOVR: 80,
        potentialOVR: 88,
        attributes: { PAC: 90, SHO: 85, PAS: 80, DRI: 88, DEF: 40, PHY: 70 },
        formHistory: [7.1, 8.0],
        careerSeasons: [],
        lastProgressionMonth: 9,
        lastProgressionYear: 2026,
        lastProgressionDelta: 0,
        lastSeasonEndSeason: 0,
      },
    };
    const stats = { "1": withDynamic, "2": base };
    const compact = compactPlayerStats(stats as Record<string, Record<string, unknown>>);
    // La entrada por defecto se compacta a casi nada y el tamaño total cae
    // muy por debajo de la mitad.
    expect(Object.keys(compact["2"]).length).toBeLessThan(3);
    expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(stats).length * 0.5);
    const expanded = expandPlayerStats(compact);
    expect(expanded["1"].goals).toBe(7);
    expect(expanded["1"].energy).toBe(63);
    expect(expanded["1"].morale).toBe(base.morale);
    const dyn = expanded["1"].dynamicStats as Record<string, unknown>;
    expect(dyn.currentOVR).toBe(81.4);
    expect(dyn.seasonAssists).toBe(0);
    // lastProgressionDelta debe sobrevivir (marca el esquema nuevo).
    expect(dyn.lastProgressionDelta).toBe(0);
    const monthly = dyn.monthlyStats as Array<Record<string, unknown>>;
    expect(monthly[0].ovr).toBe(81.4);
    expect(monthly[0].assists).toBe(0);
    expect(expanded["2"]).toMatchObject({ goals: 0, morale: 70, energy: 100 });
  });

  it("playerAgeAtDate mantiene la semántica (incl. 29 de febrero)", () => {
    expect(playerAgeAtDate("2000-06-15", "2026-06-14", 99)).toBe(25);
    expect(playerAgeAtDate("2000-06-15", "2026-06-15", 99)).toBe(26);
    expect(playerAgeAtDate("2004-02-29", "2027-02-27", 99)).toBe(22);
    expect(playerAgeAtDate("2004-02-29", "2027-02-28", 99)).toBe(23);
    expect(playerAgeAtDate("2004-02-29", "2028-02-29", 99)).toBe(24);
    expect(playerAgeAtDate(undefined, "2026-06-15", 31)).toBe(31);
    expect(playerAgeAtDate("basura", "2026-06-15", 31)).toBe(31);
    expect(playerAgeAtDate("2000-6-5", "2026-06-15", 31)).toBe(26);
  });

  it("applyMonthlyProgression con preNormalized da el mismo resultado", () => {
    const normalized = normalizeDynamicStats(
      {
        currentOVR: 78.3,
        baseOVR: 76,
        potentialOVR: 85,
        seasonAppearances: 20,
        seasonMinutes: 1500,
        seasonAverageRating: 7.1,
        monthlyStats: [
          {
            month: 9,
            year: 2026,
            goals: 2,
            assists: 1,
            appearances: 4,
            averageRating: 7.0,
            mvpCount: 0,
            cleanSheets: 0,
            ovr: 78.1,
          },
        ],
        lastProgressionMonth: 9,
        lastProgressionYear: 2026,
        lastProgressionDelta: 0.2,
      } as never,
      76,
      85,
      { PAC: 80, SHO: 75, PAS: 78, DRI: 79, DEF: 60, PHY: 72 },
    );
    const context = { injuryDaysRemaining: 0, dateIso: "2026-10-01", teamAverageOVR: 79 };
    const plain = applyMonthlyProgression(normalized, 24, ["MC"], 10, 2026, context);
    const fast = applyMonthlyProgression(normalized, 24, ["MC"], 10, 2026, {
      ...context,
      preNormalized: true,
    });
    expect(fast).toEqual(plain);
  });

  it("el índice de overrides refleja traspasos sin reconstruir todo", () => {
    localStorage.clear();
    localStorage.setItem("fcsim:save:current", "perf-test");
    const save = newSave("rma");
    saveSave(save);
    const barcaSquad = squadForTeam("bar");
    expect(barcaSquad.length).toBeGreaterThan(11);
    const moved = barcaSquad[0];
    const movedId = String(moved.ID);
    setPlayerClub(movedId, "rma");
    expect(squadForTeam("rma").some((p) => String(p.ID) === movedId)).toBe(true);
    expect(squadForTeam("bar").some((p) => String(p.ID) === movedId)).toBe(false);
    setPlayerClub(movedId, "bar");
    expect(squadForTeam("bar").some((p) => String(p.ID) === movedId)).toBe(true);
    expect(squadForTeam("rma").some((p) => String(p.ID) === movedId)).toBe(false);
  });

  it("recoverPlayerEnergyToDate no toca stats si la plantilla está a 100", () => {
    const state = usePlayersStore.getState();
    const squad = state.getFcSquadByTeamId(state.myTeamId!);
    const stats: Record<string, unknown> = {};
    for (const fc of squad) {
      stats[String(fc.ID)] = {
        ...defaultStats(),
        energy: 100,
        energyLastUpdatedDate: "2026-08-01",
      };
    }
    // Relleno tipo temporada avanzada: 25.000 entradas ajenas.
    for (let i = 0; i < 25000; i++) stats[`dummy-${i}`] = { ...defaultStats() };
    usePlayersStore.setState({ stats: stats as never });
    const before = usePlayersStore.getState().stats;
    usePlayersStore.getState().recoverPlayerEnergyToDate("2026-09-01");
    // Sin cambios: misma referencia (no invalida vistas de plantilla).
    expect(usePlayersStore.getState().stats).toBe(before);

    const tiredId = String(squad[0].ID);
    usePlayersStore.setState({
      stats: {
        ...before,
        [tiredId]: { ...defaultStats(), energy: 40, energyLastUpdatedDate: "2026-08-30" },
      } as never,
    });
    usePlayersStore.getState().recoverPlayerEnergyToDate("2026-09-01");
    const recovered = usePlayersStore.getState().stats[tiredId];
    expect(recovered.energy).toBeGreaterThan(40);
    expect(recovered.energyLastUpdatedDate).toBe("2026-09-01");
  });
});

describe("rendimiento avance calendario: presupuesto XI", () => {
  it("getStartersWithFormation x100 equipos es rápido y determinista", () => {
    localStorage.clear();
    localStorage.setItem("fcsim:save:current", "perf-test");
    const save = newSave("rma");
    saveSave(save);
    const teams = getAllTeams().slice(0, 100);
    const run = () =>
      teams.map((team) =>
        getStartersWithFormation(save, team.id, {
          fixture: {
            fixtureId: `perf-${team.id}`,
            opponentId: "rma",
            isHome: true,
            competition: "league",
            matchday: 5,
            date: "2026-09-12",
          } as never,
        }),
      );
    const first = run();
    const started = performance.now();
    const second = run();
    const elapsed = performance.now() - started;
    // Mismo XI y formación en cada llamada (semilla por fixture).
    expect(second.map((r) => r.players.map((p) => p.id).join(","))).toEqual(
      first.map((r) => r.players.map((p) => p.id).join(",")),
    );
    expect(second.every((r) => r.players.length === 11)).toBe(true);
    // Antes ~1.270 ms en esta máquina; después ~80 ms. Presupuesto holgado.
    expect(elapsed).toBeLessThan(1000);
  }, 120_000);

  it("el batch de stats por overlay acumula y fusiona sin perder entradas", () => {
    const state = usePlayersStore.getState();
    const id = String(squadForTeam("rma")[0]?.ID);
    expect(id).toBeTruthy();
    const before = state.stats[id]?.goals ?? 0;
    const untouchedId = String(squadForTeam("bar")[0]?.ID);
    const untouchedBefore = state.stats[untouchedId];
    withPlayerStatsBatch(() => {
      usePlayersStore.getState().recordGoal(id, "league");
      // Anidado: la profundidad no debe publicar a mitad.
      withPlayerStatsBatch(() => usePlayersStore.getState().recordGoal(id, "league"));
      expect(usePlayersStore.getState().stats[id]?.goals ?? 0).toBe(before);
    });
    expect(usePlayersStore.getState().stats[id]?.goals).toBe(before + 2);
    expect(usePlayersStore.getState().stats[untouchedId]).toBe(untouchedBefore);
  });
});
