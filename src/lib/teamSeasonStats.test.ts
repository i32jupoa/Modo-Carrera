import { describe, expect, it } from "vitest";
import type { Fixture } from "@/lib/season";
import {
  goalsBySpan,
  leaguePlaces,
  teamAverages,
  teamExtremes,
  teamMatches,
  teamRecord,
  teamStreaks,
} from "./teamSeasonStats";

let day = 10;
const match = (homeId: string, awayId: string, home: number, away: number, extra: object = {}) => ({
  competition: "Liga",
  fixture: {
    id: `${homeId}-${awayId}-${day}`,
    homeId,
    awayId,
    date: `2026-09-${day++}`,
    result: { homeGoals: home, awayGoals: away, events: [], ...extra },
  } as unknown as Fixture,
});

const played = [
  match("yo", "a", 3, 0, {
    events: [
      { minute: 10, team: "home", type: "goal" },
      { minute: 15, team: "home", type: "own_goal" },
      { minute: 92, team: "home", type: "goal" },
    ],
    stats: { home: { possession: 60 }, away: { possession: 40 } },
  }),
  match("b", "yo", 2, 0, { stats: { home: { possession: 50 }, away: { possession: 50 } } }),
  match("c", "yo", 1, 1, {
    extraTime: {
      homeGoals: 0,
      awayGoals: 0,
      events: [{ minute: 100, team: "away", type: "goal" }],
    },
    penalties: { homeGoals: 3, awayGoals: 4 },
  }),
  match("yo", "d", 0, 0),
];

describe("estadísticas de un equipo", () => {
  const matches = teamMatches([...played].reverse(), "yo");

  it("hace el balance en casa y fuera; una tanda ganada es victoria", () => {
    expect(matches.map((m) => m.outcome)).toEqual(["win", "loss", "win", "draw"]);
    expect(teamRecord(matches)).toEqual({
      played: 4,
      won: 2,
      drawn: 1,
      lost: 1,
      goalsFor: 4,
      goalsAgainst: 3,
      cleanSheets: 2,
    });
  });

  it("promedia desde el lado del equipo y solo con partidos que guardan datos", () => {
    expect(teamAverages(matches)).toEqual([
      { metric: "possession", label: "Posesión", unit: "%", own: 55, rival: 45 },
    ]);
  });

  it("reparte los goles por tramos, con el descuento en el último", () => {
    const spans = goalsBySpan(matches);
    expect(spans.map((span) => span.goalsFor)).toEqual([2, 0, 0, 0, 0, 1, 1]);
  });

  it("calcula rachas y extremos", () => {
    expect(teamStreaks(matches).unbeaten).toEqual({ best: 2, current: 2 });
    const { bestWin, worstLoss } = teamExtremes(matches);
    expect([bestWin?.rivalId, worstLoss?.rivalId]).toEqual(["a", "b"]);
  });

  it("sitúa al equipo en la liga, también solo en casa o fuera", () => {
    const fixtures = [
      match("yo", "a", 3, 0),
      match("a", "yo", 2, 0),
      match("b", "a", 1, 0),
      match("b", "yo", 1, 1),
    ].map((item) => item.fixture);
    expect(leaguePlaces(fixtures, "yo", null)?.points).toEqual({ value: 4, place: 1 });
    expect(leaguePlaces(fixtures, "yo", "home")?.points).toEqual({ value: 3, place: 2 });
    expect(leaguePlaces(fixtures, "yo", "away")?.goalsAgainst).toEqual({ value: 3, place: 2 });
  });
});
