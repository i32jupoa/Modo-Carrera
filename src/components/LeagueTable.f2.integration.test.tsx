/**
 * Revisión visual F2 en jsdom (sin navegador real): Championship con
 * playoff 3º-8º y A-League con Premiers + Finals, pestaña Playoffs incluida.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LeagueTable } from "@/components/LeagueTable";
import { teamsByLeague } from "@/data/teams";
import { generateLeagueFixtures, type Fixture, type Standing } from "@/lib/season";
import { ensurePromotionPlayoffFixtures } from "@/lib/season/promotionPlayoffs";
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

function buildSave(leagues: string[]) {
  const fixtures: Record<string, Fixture[]> = {};
  const standings: Record<string, Standing[]> = {};
  for (const leagueId of leagues) {
    fixtures[leagueId] = generateLeagueFixtures(leagueId as never, {
      seasonStartYear: 2026,
      seed: 11,
    }).map((fixture) => ({ ...fixture, result: { homeGoals: 1, awayGoals: 0 } })) as Fixture[];
    standings[leagueId] = teamsByLeague(leagueId as never).map((team, index) => ({
      teamId: team.id,
      played: 40,
      won: 20,
      drawn: 5,
      lost: 15,
      gf: 80 - index,
      ga: 20 + index,
      gd: 60 - index * 2,
      points: 120 - index * 2,
      position: index + 1,
    })) as Standing[];
  }
  const save = {
    season: "2026/27",
    calendarSeed: 11,
    myLeague: leagues[0],
    myTeamId: standings[leagues[0]][0].teamId,
    fixtures,
    standings,
    cupFixtures: {},
    cupChampion: {},
    teamLeagueOverrides: {},
  };
  return ensurePromotionPlayoffFixtures(save as never) as unknown as typeof save & {
    cupFixtures: Record<string, Fixture[]>;
  };
}

function renderLeague(leagueId: string, leagues: string[]): string {
  const save = buildSave(leagues);
  const teamIds = teamsByLeague(leagueId as never).map((team) => team.id);
  const fixtures: ScheduleFixture[] = (save.fixtures[leagueId] ?? []).map((fixture) => ({
    id: fixture.id,
    date: fixture.date ?? "2027-05-01",
    homeTeam: fixture.homeId,
    awayTeam: fixture.awayId,
    isPlayed: Boolean(fixture.result),
    homeScore: fixture.result?.homeGoals ?? null,
    awayScore: fixture.result?.awayGoals ?? null,
    competition: "Liga" as const,
    matchday: fixture.matchday,
    round: fixture.round,
    phaseId: fixture.phaseId,
    phaseLabel: fixture.phaseLabel,
    countsForStandings: fixture.countsForStandings,
  })) as ScheduleFixture[];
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
        save: save as never,
      }),
    );
  });
  return container.textContent ?? "";
}

function clickPlayoffsTab(): string {
  const button = [...(container?.querySelectorAll("button") ?? [])].find(
    (candidate) => candidate.textContent?.trim() === "Playoffs",
  );
  expect(button).toBeTruthy();
  act(() => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  return container?.textContent ?? "";
}

describe("LeagueTable F2 Championship y A-League", () => {
  it("Championship: zonas de ascenso/playoff/descenso y pestaña Playoffs 3º-8º", () => {
    const text = renderLeague("championship", ["premier", "championship", "leagueone"]);
    expect(text).toContain("46 jornadas · playoff 3º-8º");
    expect(text).toContain("Playoffs");
    const playoffsText = clickPlayoffsTab();
    expect(playoffsText).toContain("Playoff de ascenso Championship");
    // Render de integración pesado: con workers acotados y carga el timeout
    // por defecto de 5 s lo hacía fallar sin que hubiera regresión (fase M).
  }, 60_000);

  it("A-League: Premiers Plate, Finals y eliminatorias en la pestaña Playoffs", () => {
    const text = renderLeague("aleague", ["aleague"]);
    expect(text).toContain("26 jornadas · Premiers + Finals");
    expect(text).toContain("Premiers Plate");
    expect(text).toContain("Playoffs");
    const playoffsText = clickPlayoffsTab();
    expect(playoffsText).toContain("A-League Finals · Elimination 3º-6º");
    expect(playoffsText).toContain("A-League Finals · Elimination 4º-5º");
  });
});
