/**
 * Revisión visual F1 con datos reales (sin mocks): temporada completa
 * simulada de Escocia y Grecia renderizada en jsdom. Verifica pestañas,
 * grupos, posiciones bloqueadas y nota de puntos a la mitad.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LeagueTable } from "@/components/LeagueTable";
import { generateLeagueFixtures } from "@/lib/season";
import {
  getNextPhaseFixtures,
  getSplitLeagueFormat,
  type PhaseFixtureLike,
} from "@/lib/leagueFormats/splitFormats";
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

function simulateSeasonSchedule(leagueId: string): {
  fixtures: ScheduleFixture[];
  teamIds: string[];
} {
  const format = getSplitLeagueFormat(leagueId)!;
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(leagueId as never, {
    seasonStartYear: 2026,
    seed: 4242,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  for (let step = 0; step < 8; step += 1) {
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
    const next = getNextPhaseFixtures(format, fixtures, teamIds, { cupChampionId: teamIds[0] });
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  return {
    teamIds,
    fixtures: fixtures.map((fixture) => ({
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
    })),
  };
}

function renderLeague(leagueId: string): string {
  const { fixtures, teamIds } = simulateSeasonSchedule(leagueId);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      createElement(LeagueTable, {
        league: leagueId as never,
        fixtures,
        teamIds,
        myTeamId: teamIds[0],
        save: null,
      }),
    );
  });
  return container.textContent ?? "";
}

describe("LeagueTable F1 con temporada real simulada", () => {
  it("Escocia: pestañas final/grupos/regular y descenso claro", () => {
    const text = renderLeague("scottish");
    expect(text).toContain("Clasificación final");
    expect(text).toContain("Grupo Campeonato");
    expect(text).toContain("Grupo Descenso");
    expect(text).toContain("Fase regular");
    expect(text).toContain("Descenso");
  });

  it("Grecia: tres grupos y nota de puntos a la mitad del grupo Europa", () => {
    const text = renderLeague("hellasliga");
    expect(text).toContain("Clasificación final");
    expect(text).toContain("Playoff Campeonato");
    expect(text).toContain("Playoff Europa");
    expect(text).toContain("Playout Descenso");
    expect(text).toContain("a la mitad");
  });
});
