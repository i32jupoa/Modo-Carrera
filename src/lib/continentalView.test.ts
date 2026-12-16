/**
 * Agrupación de la pantalla continental: jornadas, llaves, forma y
 * goleadores desde fixtures guardados (sin lista infinita).
 *   npx vitest run src/lib/continentalView.test.ts
 */
import { describe, expect, it } from "vitest";
import type { Fixture } from "@/lib/season";
import {
  continentalScorers,
  defaultMatchday,
  fixturesOfGroup,
  groupMatchdays,
  knockoutTies,
  matchScorers,
  parseGroupRound,
  teamForm,
} from "@/lib/continentalView";

function fixture(partial: Partial<Fixture> & { id: string }): Fixture {
  return {
    competition: "ucl",
    league: "libertadores" as never,
    matchday: 1,
    homeId: "a",
    awayId: "b",
    ...partial,
  } as Fixture;
}

function result(homeGoals: number, awayGoals: number, extra: Record<string, unknown> = {}) {
  return {
    homeGoals,
    awayGoals,
    events: [],
    cards: [],
    injuries: [],
    xgHome: 1,
    xgAway: 1,
    ...extra,
  } as Fixture["result"];
}

const groupFixtures: Fixture[] = [
  fixture({
    id: "libertadores-g1-md1-1",
    round: "Grupo A · J1",
    date: "2026-09-15",
    homeId: "a",
    awayId: "b",
    result: result(2, 0),
  }),
  fixture({
    id: "libertadores-g1-md1-2",
    round: "Grupo A · J1",
    date: "2026-09-15",
    homeId: "c",
    awayId: "d",
    result: result(1, 1),
  }),
  fixture({
    id: "libertadores-g2-md1-1",
    round: "Grupo B · J1",
    date: "2026-09-15",
    homeId: "e",
    awayId: "f",
    result: result(0, 1),
  }),
  fixture({
    id: "libertadores-g1-md2-1",
    round: "Grupo A · J2",
    date: "2026-10-06",
    homeId: "d",
    awayId: "a",
  }),
  fixture({
    id: "libertadores-g1-md2-2",
    round: "Grupo A · J2",
    date: "2026-10-06",
    homeId: "b",
    awayId: "c",
  }),
  fixture({
    id: "libertadores-g2-md2-1",
    round: "Grupo B · J2",
    date: "2026-10-06",
    homeId: "f",
    awayId: "e",
  }),
];

describe("continentalView", () => {
  it("parseGroupRound reconoce rondas de grupos y rechaza eliminatorias", () => {
    expect(parseGroupRound("Grupo H · J6")).toEqual({ group: "H", matchday: 6 });
    expect(parseGroupRound("Octavos · Ida")).toBeNull();
    expect(parseGroupRound(undefined)).toBeNull();
  });

  it("groupMatchdays agrupa por jornada con jugados y fecha", () => {
    const buckets = groupMatchdays(groupFixtures);
    expect(buckets.map((b) => b.matchday)).toEqual([1, 2]);
    expect(buckets[0].fixtures).toHaveLength(3);
    expect(buckets[0].played).toBe(3);
    expect(buckets[1].played).toBe(0);
    expect(buckets[0].date).toBe("2026-09-15");
  });

  it("defaultMatchday es la primera jornada sin completar", () => {
    expect(defaultMatchday(groupFixtures)).toBe(2);
    const allPlayed = groupFixtures.map((f) => ({ ...f, result: f.result ?? result(0, 0) }));
    expect(defaultMatchday(allPlayed)).toBe(2);
    expect(defaultMatchday([])).toBe(1);
  });

  it("fixturesOfGroup solo trae los partidos de ese grupo", () => {
    const buckets = fixturesOfGroup(groupFixtures, 0);
    expect(buckets.flatMap((b) => b.fixtures).every((f) => f.round?.startsWith("Grupo A"))).toBe(
      true,
    );
    expect(buckets.flatMap((b) => b.fixtures)).toHaveLength(4);
  });

  it("knockoutTies empareja ida/vuelta, calcula global y clasificado", () => {
    const ties = knockoutTies([
      fixture({
        id: "libertadores-r16-1-l1",
        round: "Octavos · Ida",
        homeId: "b",
        awayId: "a",
        result: result(1, 2),
      }),
      fixture({
        id: "libertadores-r16-1-l2",
        round: "Octavos · Vuelta",
        homeId: "a",
        awayId: "b",
        result: result(0, 0),
      }),
      fixture({
        id: "libertadores-r16-2-l1",
        round: "Octavos · Ida",
        homeId: "d",
        awayId: "c",
        result: result(2, 0),
      }),
      fixture({
        id: "libertadores-r16-2-l2",
        round: "Octavos · Vuelta",
        homeId: "c",
        awayId: "d",
        result: result(2, 0, { penalties: { homeGoals: 4, awayGoals: 2, shootout: [] } }),
      }),
      fixture({ id: "afc-qf-1", round: "Cuartos", homeId: "e", awayId: "f", result: result(3, 1) }),
      fixture({ id: "libertadores-final", round: "Final", homeId: "a", awayId: "c" }),
    ]);
    expect(ties.r16).toHaveLength(2);
    expect(ties.r16[0]).toMatchObject({
      teamA: "b",
      teamB: "a",
      aggregateA: 1,
      aggregateB: 2,
      complete: true,
      winnerId: "a",
    });
    // Global empatado: deciden los penaltis de la vuelta (local = c).
    expect(ties.r16[1].winnerId).toBe("c");
    expect(ties.r16[1].penalties).toEqual({ homeGoals: 4, awayGoals: 2, shootout: [] });
    // Partido único AFC.
    expect(ties.qf[0]).toMatchObject({ complete: true, winnerId: "e" });
    expect(ties.qf[0].legs).toHaveLength(1);
    // Final sin jugar: sin clasificado inventado.
    expect(ties.final[0]).toMatchObject({ complete: false, winnerId: null });
  });

  it("teamForm devuelve V/E/D recientes en orden cronológico", () => {
    expect(teamForm(groupFixtures, "a")).toEqual(["W"]);
    expect(teamForm(groupFixtures, "c")).toEqual(["D"]);
    expect(teamForm(groupFixtures, "f")).toEqual(["W"]);
    expect(teamForm(groupFixtures, "zzz")).toEqual([]);
  });

  it("continentalScorers suma goles/asistencias e ignora propia puerta y sin goleador", () => {
    const fixtures = [
      fixture({
        id: "x1",
        round: "Grupo A · J1",
        homeId: "a",
        awayId: "b",
        result: result(2, 1, {
          events: [
            {
              minute: 10,
              type: "goal",
              team: "home",
              scorerId: "p1",
              scorerName: "Uno",
              assistId: "p2",
              assistName: "Dos",
            },
            { minute: 40, type: "own_goal", team: "home", scorerId: "p9", scorerName: "Nueve" },
            { minute: 70, type: "goal", team: "away", scorerId: "", scorerName: "" },
          ],
        }),
      }),
      fixture({
        id: "x2",
        round: "Grupo A · J2",
        homeId: "b",
        awayId: "a",
        result: result(0, 1, {
          events: [
            { minute: 80, type: "penalty_goal", team: "away", scorerId: "p1", scorerName: "Uno" },
          ],
        }),
      }),
    ];
    const rows = continentalScorers(fixtures);
    expect(rows[0]).toMatchObject({ playerId: "p1", teamId: "a", goals: 2, assists: 0 });
    expect(rows.find((r) => r.playerId === "p2")).toMatchObject({ assists: 1, goals: 0 });
    expect(rows.find((r) => r.playerId === "p9")).toBeUndefined();
  });

  it("matchScorers lista goleadores por equipo con minuto", () => {
    const f = fixture({
      id: "x3",
      homeId: "a",
      awayId: "b",
      result: result(1, 1, {
        events: [
          { minute: 55, type: "goal", team: "away", scorerId: "p2", scorerName: "Dos" },
          { minute: 12, type: "goal", team: "home", scorerId: "p1", scorerName: "Uno" },
        ],
      }),
    });
    expect(matchScorers(f)).toEqual({ home: ["Uno 12'"], away: ["Dos 55'"] });
  });
});
