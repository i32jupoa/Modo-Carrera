/**
 * Revisión visual F3 con datos reales (sin mocks): temporadas completas
 * simuladas de México, Ecuador y Paraguay renderizadas en jsdom. Verifica
 * pestañas Apertura/Clausura/Acumulada/Cociente/Promedios, Liguilla y los
 * grupos 6/4/6 ecuatorianos.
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
import {
  getNextShortPhaseFixtures,
  getShortLeagueFormat,
} from "@/lib/leagueFormats/shortTournaments";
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
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(leagueId as never, {
    seasonStartYear: 2026,
    seed: 4242,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  const shortFormat = getShortLeagueFormat(leagueId);
  const splitFormat = getSplitLeagueFormat(leagueId);
  for (let step = 0; step < 10; step += 1) {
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
    const next = shortFormat
      ? getNextShortPhaseFixtures(shortFormat, fixtures, teamIds)
      : splitFormat
        ? getNextPhaseFixtures(splitFormat, fixtures, teamIds)
        : [];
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

describe("LeagueTable F3 con temporada real simulada", () => {
  it("México: pestañas Apertura/Clausura/Acumulada/Cociente y Liguilla", () => {
    const text = renderLeague("ligabbvamx");
    expect(text).toContain("Apertura");
    expect(text).toContain("Clausura");
    expect(text).toContain("Acumulada");
    expect(text).toContain("Cociente");
    expect(text).toContain("Liguilla");
    expect(text).toContain("sin Play-In");
  });

  it("Ecuador: hexagonal título, grupo Sudamericana y hexagonal descenso", () => {
    const text = renderLeague("ligaproecuador");
    expect(text).toContain("Clasificación final");
    expect(text).toContain("Hexagonal Título");
    expect(text).toContain("Grupo Sudamericana");
    expect(text).toContain("Hexagonal Descenso");
    expect(text).toContain("Fase regular");
  });

  it("Paraguay: pestañas Apertura/Clausura/Acumulada/Promedios", () => {
    const text = renderLeague("paraguayprimera");
    expect(text).toContain("Apertura");
    expect(text).toContain("Clausura");
    expect(text).toContain("Acumulada");
    expect(text).toContain("Promedios");
  });
});
