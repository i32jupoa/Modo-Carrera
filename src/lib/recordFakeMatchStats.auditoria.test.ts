/**
 * Auditoría de demarcaciones (2026-12-18): las notas de partido solo se
 * registraban en la liga del usuario y en vivo; en ligas de fondo, copa
 * CPU y Europa de fondo (recordFakeMatchStats) el resultado traía las
 * notas pero nadie las registraba, así que todo ese mundo progresaba con
 * nota neutra silenciosa y el mejor central/MCD de su liga subía +0,1 en
 * su temporadón. Este test fija el registro: notas de cada participante
 * y portería defensiva también para el MCD titular.
 */
import { describe, expect, it } from "vitest";
import { recordFakeMatchStats } from "./store";

function player(id: string, positions: string[]) {
  return { id, name: id, positions, rating: 80, teamId: "x" } as never;
}

describe("recordFakeMatchStats registra notas y portería defensiva (auditoría 2026-12-18)", () => {
  it("registra la nota de cada participante y la portería a cero de defensa y MCD", () => {
    const calls: Array<[string, ...unknown[]]> = [];
    const store = new Proxy(
      {},
      {
        get: (_t, prop) => (...args: unknown[]) => calls.push([String(prop), ...args]),
      },
    ) as never;
    const home = [
      player("gk1", ["GK"]),
      player("dfc1", ["DFC"]),
      player("ld1", ["LD"]),
      player("mcd1", ["MCD"]),
      player("dc1", ["DC"]),
    ];
    const away = [player("gk2", ["GK"]), player("dc2", ["DC"])];
    const result = {
      homeGoals: 2,
      awayGoals: 0,
      events: [{ type: "goal", team: "home", scorerId: "dc1", assistId: "mcd1" }],
      cards: [],
      ratings: [
        { playerId: "gk1", rating: 7.4, minutes: 90, team: "home" },
        { playerId: "dfc1", rating: 7.2, minutes: 90, team: "home" },
        { playerId: "mcd1", rating: 7.1, minutes: 90, team: "home" },
        { playerId: "dc1", rating: 7.8, minutes: 88, team: "home" },
        { playerId: "gk2", rating: 6.1, minutes: 90, team: "away" },
        { playerId: "dc2", rating: 5.9, minutes: 90, team: "away" },
      ],
      mvp: { playerId: "dc1" },
      homeLineup: home,
      awayLineup: away,
    } as never;

    recordFakeMatchStats(store, home as never, away as never, result, 1, "league", "2026-09-01", "fx-auditoria");

    const ratings = calls.filter(([fn]) => fn === "recordMatchRating");
    expect(ratings).toHaveLength(6);
    expect(ratings).toContainEqual(["recordMatchRating", "dfc1", 7.2]);
    expect(ratings).toContainEqual(["recordMatchRating", "mcd1", 7.1]);
    const defensiveClean = calls
      .filter(([fn]) => fn === "recordDefensiveCleanSheet")
      .map(([, id]) => id);
    expect(defensiveClean).toContain("dfc1");
    expect(defensiveClean).toContain("ld1");
    expect(defensiveClean).toContain("mcd1");
    expect(defensiveClean).not.toContain("dc1");
  });
});
