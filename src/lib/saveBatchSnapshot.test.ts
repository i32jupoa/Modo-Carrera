import { describe, expect, it } from "vitest";
import { createBatchCheckpointSnapshot } from "./saveBatchSnapshot";

/**
 * Fase M: el checkpoint de batch debe ser profundo. Con el snapshot
 * superficial anterior, mutar durante el batch los fixtures/standings/
 * continentales compartidos movía también el checkpoint y abortar no
 * revertía. Aquí se muta el snapshot en todas las colecciones que el batch
 * toca (ligas F1–F5 en fixtures/cupFixtures, continentales, fase L, ledgers,
 * buzón/noticias, tablas paralelas) y el original no se entera.
 */
function fakeSave() {
  return {
    version: 2,
    myTeamId: "real-madrid",
    season: "2026-27",
    fixtures: {
      esp: [{ id: "esp-1", result: { homeGoals: 2, scorers: [{ playerId: "p1" }] } }],
      // Fase de split/playoff F1–F5: vive dentro de fixtures de su liga.
      bel: [{ id: "bel-playoff-1", leaguePlayoff: { kind: "split", group: "champions" } }],
    },
    standings: { esp: [{ teamId: "real-madrid", points: 10, form: ["W"] }] },
    cupFixtures: {
      esp: [{ id: "cup-1", result: null }],
      esp_structure: { schedule: [{ round: "r16", matchday: 20 }] },
    },
    currentMatchday: { esp: 5 },
    lineups: { "real-madrid": ["p1", "p2"] },
    suspensions: { "real-madrid": [{ playerId: "p3", matchdaysRemaining: 1 }] },
    uclFixtures: [{ id: "ucl-1", result: { homeGoals: 1 } }],
    libertadoresFixtures: [{ id: "lib-1", result: null }],
    sudamericanaFixtures: [{ id: "sud-1", result: null }],
    afcFixtures: [{ id: "afc-1", result: null }],
    libertadores: { phase: "groups", groups: [{ id: "A", teams: ["boca"] }] },
    ucl: { phase: "league", table: [{ teamId: "real-madrid", points: 6 }], bracket: [] },
    faseL: {
      fixtures: [{ id: "supercopa-1", result: null }],
      competitions: { supercopa: { champion: null } },
      prizesAwarded: [] as string[],
    },
    financialIncomeLedger: ["2026:tv"],
    statsCommittedFixtureIds: ["2026-27::esp-1"],
    mailbox: { messages: [{ id: "m1", read: false }] },
    news: { headlines: [{ id: "n1", title: "Titular" }] },
    leagueParallelTables: { par: { averages: { olimpia: { points: 30, seasons: [1, 2] } } } },
    teamLeagueOverrides: { boca: "arg" },
  };
}

describe("createBatchCheckpointSnapshot (fase M)", () => {
  it("mutar el batch no toca el checkpoint en ninguna colección compartida", () => {
    const original = fakeSave();
    const checkpoint = createBatchCheckpointSnapshot(original);

    // Mutaciones en sitio típicas de la simulación durante el salto.
    checkpoint.fixtures.esp[0].result.homeGoals = 9;
    checkpoint.fixtures.esp[0].result.scorers.push({ playerId: "p9" });
    checkpoint.fixtures.bel[0].leaguePlayoff.group = "relegation";
    checkpoint.fixtures.esp.push({ id: "esp-2", result: { homeGoals: 0, scorers: [] } });
    checkpoint.standings.esp[0].points = 99;
    checkpoint.standings.esp[0].form.push("L");
    checkpoint.cupFixtures.esp[0].result = { homeGoals: 3 } as never;
    checkpoint.cupFixtures.esp_structure.schedule[0].matchday = 99;
    checkpoint.currentMatchday.esp = 38;
    checkpoint.lineups["real-madrid"][0] = "otro";
    checkpoint.suspensions["real-madrid"][0].matchdaysRemaining = 0;
    checkpoint.uclFixtures[0].result.homeGoals = 7;
    checkpoint.libertadoresFixtures[0].result = { homeGoals: 4 } as never;
    checkpoint.sudamericanaFixtures.push({ id: "sud-2", result: null });
    checkpoint.afcFixtures.length = 0;
    checkpoint.libertadores.groups[0].teams.push("river");
    checkpoint.ucl.table[0].points = 18;
    checkpoint.faseL.fixtures[0].result = { homeGoals: 1 } as never;
    checkpoint.faseL.competitions.supercopa.champion = "real-madrid";
    checkpoint.faseL.prizesAwarded.push("supercopa");
    checkpoint.financialIncomeLedger.push("2026:prize");
    checkpoint.statsCommittedFixtureIds.length = 0;
    checkpoint.mailbox.messages[0].read = true;
    checkpoint.news.headlines[0].title = "Otro titular";
    checkpoint.leagueParallelTables.par.averages.olimpia.seasons.push(3);
    checkpoint.teamLeagueOverrides.boca = "bra";

    expect(original).toEqual(fakeSave());
  });

  it("mutar el original tampoco toca el checkpoint (reversión limpia)", () => {
    const original = fakeSave();
    const checkpoint = createBatchCheckpointSnapshot(original);
    original.fixtures.esp[0].result.homeGoals = 5;
    original.standings.esp[0].points = 0;
    expect(checkpoint.fixtures.esp[0].result.homeGoals).toBe(2);
    expect(checkpoint.standings.esp[0].points).toBe(10);
  });

  it("conserva primitivos y claves ausentes/opcionales tal cual", () => {
    const save = { version: 2, season: "2026-27", faseL: null, extra: undefined };
    const checkpoint = createBatchCheckpointSnapshot(save);
    expect(checkpoint.version).toBe(2);
    expect(checkpoint.faseL).toBeNull();
    expect("extra" in checkpoint).toBe(true);
  });
});
