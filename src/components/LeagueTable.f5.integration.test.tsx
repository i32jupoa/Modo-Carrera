/**
 * Revisión visual F5 con datos reales (sin mocks): temporada MLS completa
 * simulada renderizada en jsdom. Verifica pestañas Este/Oeste/General,
 * Supporters' Shield y cuadro de playoffs (Wild Card, mejor de 3, MLS Cup).
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LeagueTable } from "@/components/LeagueTable";
import { generateLeagueFixtures } from "@/lib/season";
import { getNextMlsPhaseFixtures } from "@/lib/leagueFormats/mlsFormat";
import type { PhaseFixtureLike } from "@/lib/leagueFormats/splitFormats";
import type { ScheduleFixture } from "@/lib/leagueSchedule";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

function seededGoals(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 4;
}

function simulateSeason() {
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures("mls" as never, {
    seasonStartYear: 2026,
    seed: 4242,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  for (let step = 0; step < 12; step += 1) {
    fixtures = fixtures.map((fixture) =>
      fixture.result
        ? fixture
        : {
            ...fixture,
            result: {
              homeGoals: seededGoals(`${fixture.id}|h`),
              awayGoals: seededGoals(`${fixture.id}|a`),
            },
          },
    );
    const next = getNextMlsPhaseFixtures(fixtures, teamIds);
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  return { fixtures, teamIds };
}

describe("LeagueTable F5 MLS con temporada real simulada", () => {
  it("pestañas de conferencia, general/Shield y cuadro de playoffs", () => {
    const { fixtures, teamIds } = simulateSeason();
    const scheduleFixtures: ScheduleFixture[] = fixtures.map((fixture) => ({
      id: fixture.id,
      date: "2027-05-01",
      homeTeam: fixture.homeId,
      awayTeam: fixture.awayId,
      isPlayed: Boolean(fixture.result),
      homeScore: fixture.result?.homeGoals ?? null,
      awayScore: fixture.result?.awayGoals ?? null,
      competition: "Liga" as const,
      matchday: fixture.matchday,
      round: fixture.phaseLabel,
      phaseId: fixture.phaseId,
      phaseLabel: fixture.phaseLabel,
      groupId: fixture.groupId,
      groupLabel: fixture.groupLabel,
      countsForStandings: fixture.countsForStandings,
      leaguePlayoff: fixture.leaguePlayoff,
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        createElement(LeagueTable, {
          league: "mls" as never,
          fixtures: scheduleFixtures,
          teamIds,
          myTeamId: "intermiamicf",
          save: {
            fixtures: { mls: fixtures },
            leagueParallelTables: {},
            teamLeagueOverrides: {},
          } as never,
        }),
      );
    });
    const text = container.textContent ?? "";
    expect(text).toContain("Conferencia Este");
    expect(text).toContain("Conferencia Oeste");
    expect(text).toContain("General · Supporters' Shield");
    expect(text).toContain("Playoffs MLS");
    expect(text).toContain("Wild Card");

    const clickTab = (label: string) => {
      const button = [...container!.querySelectorAll("button")].find((candidate) =>
        candidate.textContent?.includes(label),
      );
      expect(button, `pestaña ${label}`).toBeTruthy();
      act(() => {
        button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      return container!.textContent ?? "";
    };

    const general = clickTab("General · Supporters' Shield");
    expect(general).toContain("Supporters' Shield");
    expect(general).toContain("Concacaf");

    const bracket = clickTab("Playoffs MLS");
    expect(bracket).toContain("Wild Card");
    expect(bracket).toContain("Primera ronda (mejor de 3)");
    expect(bracket).toContain("Semifinal de conferencia");
    expect(bracket).toContain("Final de conferencia");
    expect(bracket).toContain("MLS Cup");
    expect(bracket).toContain("Partido 1");
  });
});
