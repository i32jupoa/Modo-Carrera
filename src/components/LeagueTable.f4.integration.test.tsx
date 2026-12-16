/**
 * Revisión visual F4 con datos reales (sin mocks): temporadas completas
 * simuladas de Argentina, Colombia y Uruguay renderizadas en jsdom.
 * Verifica pestañas de zonas/cuadrangulares/grupos, anual/reclasificación,
 * promedios y lista de playoffs/finales.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LeagueTable } from "@/components/LeagueTable";
import { generateLeagueFixtures } from "@/lib/season";
import {
  getNextShortPhaseFixtures,
  getShortLeagueFormat,
} from "@/lib/leagueFormats/shortTournaments";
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

function simulateSeason(leagueId: string) {
  const format = getShortLeagueFormat(leagueId)!;
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(leagueId as never, {
    seasonStartYear: 2026,
    seed: 4242,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  for (let step = 0; step < 20; step += 1) {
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
    const next = getNextShortPhaseFixtures(format, fixtures, teamIds);
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  return { fixtures, teamIds };
}

function renderLeague(leagueId: string): string {
  const { fixtures, teamIds } = simulateSeason(leagueId);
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
        league: leagueId as never,
        fixtures: scheduleFixtures,
        teamIds,
        myTeamId: teamIds[0],
        save: {
          fixtures: { [leagueId]: fixtures },
          leagueParallelTables: {},
          teamLeagueOverrides: {},
        } as never,
      }),
    );
  });
  return container.textContent ?? "";
}

describe("LeagueTable F4 con temporada real simulada", () => {
  it("Argentina: zonas Apertura/Clausura, anual, promedios y playoffs", () => {
    const text = renderLeague("lpf");
    expect(text).toContain("Apertura · Zona A");
    expect(text).toContain("Apertura · Zona B");
    expect(text).toContain("Clausura · Zona A");
    expect(text).toContain("Tabla Anual");
    expect(text).toContain("Promedios");
    expect(text).toContain("Playoffs");
  });

  it("Colombia: cuadrangulares, reclasificación, promedios y playoffs", () => {
    const text = renderLeague("ligabetplay");
    expect(text).toContain("Apertura");
    expect(text).toContain("Cuadrangular A Apertura");
    expect(text).toContain("Cuadrangular B Finalización");
    expect(text).toContain("Reclasificación");
    expect(text).toContain("Promedios");
    expect(text).toContain("Playoffs");
    expect(text).toContain("punto invisible");
  });

  it("Uruguay: Intermedio por grupos, anual, promedios y finales", () => {
    const text = renderLeague("uruguayprimera");
    expect(text).toContain("Apertura");
    expect(text).toContain("Intermedio A");
    expect(text).toContain("Intermedio B");
    expect(text).toContain("Clausura");
    expect(text).toContain("Tabla Anual");
    expect(text).toContain("Promedios");
    expect(text).toContain("Finales");
  });
});
