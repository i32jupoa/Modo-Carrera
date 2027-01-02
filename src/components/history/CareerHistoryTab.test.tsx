/** Entrada a «Tu carrera» con archivo sembrado: pinta palmarés, récords,
 *  once de tu era y partidos memorables sin explotar. */
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { CareerHistoryTab } from "./CareerPanel";
import type { SeasonArchive } from "@/lib/season/seasonHistory";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const archive: SeasonArchive = {
  version: 1,
  saveId: "save-1",
  season: "2026/27",
  archivedAt: "2027-06-01T00:00:00.000Z",
  myTeamId: "rma",
  myLeague: "laliga",
  myFinalPosition: 1,
  leagues: [
    {
      leagueId: "laliga",
      championId: "rma",
      table: [
        {
          teamId: "rma",
          position: 1,
          played: 38,
          won: 28,
          drawn: 6,
          lost: 4,
          gf: 90,
          ga: 30,
          gd: 60,
          points: 90,
        },
      ],
    },
  ],
  domesticCupChampions: [],
  europeanChampions: { ucl: "rma", uel: null, uecl: null },
  awards: {},
  topScorers: [],
  retirements: [],
  promotions: [],
  relegations: [],
  playerSeasonRecords: [
    {
      playerId: "9",
      playerName: "Delantero Estrella",
      clubId: "rma",
      goals: 30,
      assists: 8,
      appearances: 36,
      positions: ["DC"],
      ovr: 91,
      averageRating: 7.8,
      nationality: "France",
    },
    {
      playerId: "1",
      playerName: "Portero Fijo",
      clubId: "rma",
      goals: 0,
      assists: 0,
      appearances: 38,
      positions: ["GK"],
      ovr: 89,
    },
  ],
  myClubMatches: [
    {
      id: "m1",
      leagueId: "laliga",
      matchday: 10,
      round: null,
      date: "2026-11-01",
      homeId: "rma",
      awayId: "bar",
      homeGoals: 3,
      awayGoals: 1,
      competitionLabel: "Liga",
      derbyTitle: "El Clásico",
    },
    {
      id: "m4",
      leagueId: "ucl",
      matchday: 7,
      round: "Final",
      date: "2027-05-29",
      homeId: "rma",
      awayId: "mci",
      homeGoals: 2,
      awayGoals: 1,
      competitionLabel: "Champions League",
    },
  ],
};

describe("pestaña Tu carrera", () => {
  it("renderiza palmarés, récords, once y memorables", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(CareerHistoryTab, { archives: [archive] }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Tu carrera");
    expect(text).toContain("Champions League");
    expect(text).toContain("Récords de tu era");
    expect(text).toContain("Delantero Estrella");
    expect(text).toContain("Once de tu era");
    expect(text).toContain("Partidos que marcaron tu carrera");
    expect(text).toContain("El Clásico");
    await act(async () => root.unmount());
    container.remove();
  });
});
