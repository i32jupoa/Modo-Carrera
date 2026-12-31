import { afterEach, describe, expect, it } from "vitest";
import { teamById } from "@/data/teams";
import {
  buildDynamicRivalries,
  dynamicRivalryFor,
  rivalryPairKey,
  setDynamicRivalries,
} from "@/lib/dynamicRivalries";
import { effectiveDerbyFor, matchContextForFixture } from "@/lib/matchContext";
import type { SeasonArchive } from "@/lib/season/seasonHistory";

/**
 * Rivalidades que crecen con los años (2026-12-29).
 * Se derivan de los archivos de temporada: duelos por la liga, finales,
 * eliminatorias y fronteras de ascenso/descenso, con decaimiento anual.
 * Sin doble conteo con el derbi fijo: manda la intensidad mayor.
 */

afterEach(() => setDynamicRivalries(new Map()));

function archive(partial: Partial<SeasonArchive> & { season: string }): SeasonArchive {
  return {
    version: 1,
    saveId: "test",
    archivedAt: "",
    leagues: [],
    domesticCupChampions: [],
    europeanChampions: { ucl: null, uel: null, uecl: null },
    awards: {},
    topScorers: [],
    retirements: [],
    promotions: [],
    relegations: [],
    ...partial,
  } as SeasonArchive;
}

function titleRaceArchive(season: string, champion: string, runnerUp: string, gap = 1) {
  const row = (teamId: string, position: number, points: number) => ({
    teamId,
    position,
    played: 38,
    won: 25,
    drawn: 8,
    lost: 5,
    gf: 80,
    ga: 30,
    gd: 50,
    points,
  });
  return archive({
    season,
    leagues: [
      {
        leagueId: "laliga",
        championId: champion,
        table: [row(champion, 1, 88), row(runnerUp, 2, 88 - gap), row("bet", 3, 70)],
      },
    ],
  });
}

describe("rivalidades dinámicas", () => {
  it("tres duelos por la liga seguidos crean una rivalidad caliente con motivo", () => {
    const archives = [
      titleRaceArchive("2026/27", "rma", "vil"),
      titleRaceArchive("2027/28", "vil", "rma"),
      titleRaceArchive("2028/29", "rma", "vil", 2),
    ];
    const rivalries = buildDynamicRivalries(archives, "2029/30");
    const rivalry = rivalries.get(rivalryPairKey("rma", "vil"));
    expect(rivalry).toBeTruthy();
    expect(rivalry!.counts.titleRaces).toBe(3);
    expect(rivalry!.score).toBeGreaterThan(4);
    expect(rivalry!.intensity).toBeGreaterThan(0.7);
    expect(rivalry!.intensity).toBeLessThanOrEqual(0.85);
    expect(rivalry!.reason).toContain("3 años seguidos");
    // Pareja sin duelos grandes: nada.
    expect(rivalries.get(rivalryPairKey("rma", "bet"))).toBeUndefined();
  });

  it("un solo duelo suelto no crea rivalidad", () => {
    const rivalries = buildDynamicRivalries(
      [titleRaceArchive("2028/29", "rma", "vil", 4)],
      "2029/30",
    );
    expect(rivalries.size).toBe(0);
    // Ni siquiera el duelo más pesado: liga por un punto o una final
    // suelta superaban el umbral con decaimiento (3,2·0,7 y 3,4·0,7).
    expect(
      buildDynamicRivalries([titleRaceArchive("2028/29", "rma", "vil", 1)], "2029/30").size,
    ).toBe(0);
    const oneFinal = archive({
      season: "2028/29",
      domesticCupDetails: [
        {
          leagueId: "laliga",
          championId: "sev",
          fixtures: [
            {
              id: "f-1",
              leagueId: "laliga",
              matchday: 266,
              round: "Final",
              date: null,
              homeId: "sev",
              awayId: "vil",
              homeGoals: 2,
              awayGoals: 1,
            },
          ],
        },
      ],
    });
    expect(buildDynamicRivalries([oneFinal], "2029/30").size).toBe(0);
    // Dos duelos grandes sí la crean.
    const two = buildDynamicRivalries(
      [titleRaceArchive("2027/28", "rma", "vil", 1), titleRaceArchive("2028/29", "vil", "rma", 1)],
      "2029/30",
    );
    expect(two.get(rivalryPairKey("rma", "vil"))).toBeTruthy();
  });

  it("se enfría si dejan de cruzarse en partidos grandes", () => {
    const archives = [
      titleRaceArchive("2026/27", "rma", "vil"),
      titleRaceArchive("2027/28", "vil", "rma"),
      titleRaceArchive("2028/29", "rma", "vil", 2),
    ];
    const hot = buildDynamicRivalries(archives, "2029/30").get(rivalryPairKey("rma", "vil"));
    const cold = buildDynamicRivalries(archives, "2034/35").get(rivalryPairKey("rma", "vil"));
    expect(hot!.intensity).toBeGreaterThan(0.7);
    expect(cold).toBeUndefined();
  });

  it("finales y eliminatorias entre CPU también cuentan, ida y vuelta una vez", () => {
    const cupFinal = (season: string) =>
      archive({
        season,
        domesticCupDetails: [
          {
            leagueId: "laliga",
            championId: "sev",
            fixtures: [
              {
                id: `f-${season}`,
                leagueId: "laliga",
                matchday: 266,
                round: "Final",
                date: null,
                homeId: "sev",
                awayId: "vil",
                homeGoals: 2,
                awayGoals: 1,
              },
            ],
          },
        ],
        europeanCompetitionDetails: [
          {
            competition: "ucl",
            championId: null,
            fixtures: [
              {
                id: `u1-${season}`,
                leagueId: "ucl",
                matchday: 1,
                round: "SF",
                date: null,
                homeId: "sev",
                awayId: "vil",
                homeGoals: 1,
                awayGoals: 0,
              },
              {
                id: `u2-${season}`,
                leagueId: "ucl",
                matchday: 2,
                round: "SF",
                date: null,
                homeId: "vil",
                awayId: "sev",
                homeGoals: 0,
                awayGoals: 0,
              },
            ],
          },
        ],
      });
    const rivalries = buildDynamicRivalries(
      [cupFinal("2027/28"), cupFinal("2028/29")],
      "2029/30",
    );
    const rivalry = rivalries.get(rivalryPairKey("sev", "vil"));
    expect(rivalry).toBeTruthy();
    expect(rivalry!.counts.finals).toBe(2);
    expect(rivalry!.counts.knockouts).toBe(2); // no 4: la vuelta no duplica
    expect(rivalry!.reason).toContain("finales");
  });

  it("frontera de descenso pegada suma", () => {
    const row = (teamId: string, position: number, points: number) => ({
      teamId,
      position,
      played: 38,
      won: 10,
      drawn: 8,
      lost: 20,
      gf: 40,
      ga: 60,
      gd: -20,
      points,
    });
    const season = (s: string) =>
      archive({
        season: s,
        leagues: [
          {
            leagueId: "laliga",
            championId: "rma",
            table: [row("rma", 1, 90), row("get", 17, 38), row("mal", 18, 37)],
          },
        ],
        relegations: [{ teamId: "mal", fromLeague: "laliga", toLeague: "laliga2" }],
      });
    const rivalries = buildDynamicRivalries(
      [season("2026/27"), season("2027/28"), season("2028/29")],
      "2029/30",
    );
    const rivalry = rivalries.get(rivalryPairKey("get", "mal"));
    expect(rivalry).toBeTruthy();
    expect(rivalry!.counts.boundary).toBe(3);
    expect(rivalry!.reason).toContain("descenso");
  });

  it("sin doble conteo: el clásico manda y la dinámica no suma encima", () => {
    const archives = [
      titleRaceArchive("2026/27", "rma", "bar"),
      titleRaceArchive("2027/28", "bar", "rma"),
      titleRaceArchive("2028/29", "rma", "bar"),
    ];
    setDynamicRivalries(buildDynamicRivalries(archives, "2029/30"));
    expect(dynamicRivalryFor("rma", "bar")!.intensity).toBeGreaterThan(0.7);
    const derby = effectiveDerbyFor(teamById("rma"), teamById("bar"));
    expect(derby!.title).toBe("El Clásico");
    expect(derby!.intensity).toBe(1); // máximo, no 1 + dinámica
    expect(derby!.dynamic).toBeTruthy();
  });

  it("la rivalidad nueva entra en el contexto y mueve los efectos como un derbi", () => {
    const archives = [
      titleRaceArchive("2026/27", "rma", "vil"),
      titleRaceArchive("2027/28", "vil", "rma"),
      titleRaceArchive("2028/29", "rma", "vil", 2),
    ];
    setDynamicRivalries(buildDynamicRivalries(archives, "2029/30"));
    const fixture = { id: "test-rivalry-1", date: "2029-10-20", league: "laliga" };
    const withRivalry = matchContextForFixture(fixture, teamById("rma"), teamById("vil"));
    expect(withRivalry.derby?.dynamic).toBeTruthy();
    expect(withRivalry.effects.qualityCompression).toBeGreaterThan(0.09);
    setDynamicRivalries(new Map());
    const without = matchContextForFixture(fixture, teamById("rma"), teamById("vil"));
    expect(without.derby).toBeNull();
    expect(without.effects.qualityCompression).toBe(0);
    expect(withRivalry.effects.yellow).toBeGreaterThan(without.effects.yellow);
  });

  it("distribución: en una liga, solo las parejas con duelos grandes tienen rivalidad", () => {
    // 10 temporadas sembradas: rma-vil se juegan la liga siempre; el resto, no.
    const archives = Array.from({ length: 10 }, (_, i) =>
      titleRaceArchive(`${2020 + i}/${21 + i}`, i % 2 ? "vil" : "rma", i % 2 ? "rma" : "vil"),
    );
    const rivalries = buildDynamicRivalries(archives, "2030/31");
    expect(rivalries.size).toBe(1);
    const only = [...rivalries.values()][0];
    expect(only.intensity).toBeLessThanOrEqual(0.85);
    expect(only.level).toBe("Nueva rivalidad");
  });
});
