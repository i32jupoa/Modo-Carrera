import { describe, expect, it } from "vitest";
import {
  newSave,
  initializeChampionsCompetition,
  initializeEuropeanCompetition,
  applyUCLLeagueDraw,
  applyEuropeanLeagueDraw,
  applyUCLPlayoffDraw,
  applyEuropeanPlayoffDraw,
} from "@/lib/store";
import { getCupFixtureDateIso, getEuropeanFixtureDateIso } from "@/lib/fixtureDates";
import { LEAGUES, type LeagueId } from "@/data/teams";
import { generateLeagueFixtures } from "@/lib/season";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { getPlannedLeagueTotalRounds } from "@/lib/leagueFormats/shortTournaments";
import { getInitialEuropeanQualification } from "@/lib/season/europeanQualification";
import { faseLProtectedDates, prepareFaseLQualification } from "@/lib/faseL";

type AuditFixture = {
  date?: string | null;
  homeId: string;
  awayId: string;
  src: string;
  round?: string;
};

function auditRest(fixtures: AuditFixture[]) {
  const byTeam = new Map<string, AuditFixture[]>();
  for (const fixture of fixtures) {
    if (!fixture.date) continue;
    for (const id of [fixture.homeId, fixture.awayId]) {
      if (String(id).startsWith("winner-")) continue;
      const list = byTeam.get(id) ?? [];
      list.push(fixture);
      byTeam.set(id, list);
    }
  }
  let minFree = Number.POSITIVE_INFINITY;
  const violations: string[] = [];
  for (const [team, list] of byTeam) {
    const sorted = [...list].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = Math.round(
        (Date.parse(`${sorted[i].date}T12:00:00Z`) -
          Date.parse(`${sorted[i - 1].date}T12:00:00Z`)) /
          86_400_000,
      );
      const free = gap - 1;
      if (free < minFree) minFree = free;
      if (free < 2) {
        violations.push(
          `${team}: ${sorted[i - 1].date} ${sorted[i - 1].src} -> ${sorted[i].date} ${sorted[i].src} (${free} libres)`,
        );
      }
    }
  }
  return { minFree, violations };
}

function collectCalendar(save: any, europeanSource: any): AuditFixture[] {
  const all: AuditFixture[] = [];
  for (const [league, list] of Object.entries<any>(save.fixtures)) {
    for (const fixture of list) all.push({ ...fixture, src: `league:${league}` });
  }
  for (const [league, list] of Object.entries<any>(save.cupFixtures)) {
    if (!Array.isArray(list)) continue;
    for (const fixture of list) {
      all.push({ ...fixture, date: getCupFixtureDateIso(fixture, 2026), src: `cup:${league}` });
    }
  }
  for (const comp of ["ucl", "uel", "uecl"] as const) {
    for (const fixture of europeanSource[`${comp}Fixtures`] ?? []) {
      all.push({
        ...fixture,
        date: getEuropeanFixtureDateIso(fixture, comp, 2026),
        src: comp,
      });
    }
  }
  for (const [key, src] of [
    ["libertadoresFixtures", "libertadores"],
    ["sudamericanaFixtures", "sudamericana"],
    ["afcFixtures", "afc"],
  ] as const) {
    for (const fixture of save[key] ?? []) all.push({ ...fixture, src });
  }
  for (const fixture of save.faseL?.fixtures ?? []) {
    all.push({ ...fixture, src: `faseL:${fixture.faseLKind}` });
  }
  return all;
}

describe("calendario · descanso mínimo", () => {
  it("temporada inicial completa: ningún club con menos de 2 días libres", () => {
    let save: any = newSave("rma");
    save = initializeChampionsCompetition(save);
    save = applyUCLLeagueDraw(save);
    save = initializeEuropeanCompetition(save, "uel");
    save = applyEuropeanLeagueDraw(save, "uel");
    save = initializeEuropeanCompetition(save, "uecl");
    save = applyEuropeanLeagueDraw(save, "uecl");

    const leaguePhase = auditRest(collectCalendar(save, save));
    expect(leaguePhase.violations.slice(0, 20)).toEqual([]);
    expect(leaguePhase.minFree).toBeGreaterThanOrEqual(2);

    let knockout = applyUCLPlayoffDraw(save);
    knockout = applyEuropeanPlayoffDraw(knockout, "uel");
    knockout = applyEuropeanPlayoffDraw(knockout, "uecl");
    const withKnockouts = auditRest(collectCalendar(save, knockout));
    expect(withKnockouts.violations.slice(0, 20)).toEqual([]);
    expect(withKnockouts.minFree).toBeGreaterThanOrEqual(2);
  }, 180_000);

  it("calendarios de liga 2027-2030 respetan reservas europeas, copa, continentales y fase L", () => {
    const qualification: any = getInitialEuropeanQualification(2026, {});
    const pools = {
      ucl: [
        ...qualification.ucl,
        ...(qualification.entrants ?? [])
          .filter((entrant: any) => entrant.competition === "ucl")
          .map((entrant: any) => entrant.teamId),
      ],
      uel: [
        ...qualification.uel,
        ...(qualification.entrants ?? [])
          .filter((entrant: any) => entrant.competition === "uel")
          .map((entrant: any) => entrant.teamId),
      ],
      uecl: [
        ...qualification.uecl,
        ...(qualification.entrants ?? [])
          .filter((entrant: any) => entrant.competition === "uecl")
          .map((entrant: any) => entrant.teamId),
      ],
    };
    const europeanTeamIds = [...new Set([...pools.ucl, ...pools.uel, ...pools.uecl])];

    for (const seasonStartYear of [2027, 2028, 2029, 2030]) {
      const faseLReservations = faseLProtectedDates(
        prepareFaseLQualification({} as never, seasonStartYear),
        seasonStartYear,
      );
      const violations: string[] = [];
      for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
        const raw = generateLeagueFixtures(leagueId, { seasonStartYear, seed: 1612 });
        if (raw.length === 0) continue;
        const protectedDates = getLeagueProtectedDates(leagueId, seasonStartYear, undefined, pools);
        for (const [teamId, dates] of faseLReservations) {
          const existing = protectedDates.get(teamId) ?? new Set<string>();
          for (const date of dates) existing.add(date);
          protectedDates.set(teamId, existing);
        }
        const dateMap = assignFixtureDates(raw, protectedDates, {
          seasonStartYear,
          seed: 1612,
          europeanTeamIds,
          plannedTotalRounds: getPlannedLeagueTotalRounds(
            leagueId,
            new Set(raw.flatMap((fixture) => [fixture.homeId, fixture.awayId])).size,
          ),
        });
        const fixtures: AuditFixture[] = raw.map((fixture) => ({
          ...fixture,
          date: dateMap.get(fixture.id),
          src: `league:${leagueId}`,
        }));
        const audit = auditRest(fixtures);
        violations.push(...audit.violations.map((item) => `${seasonStartYear} ${item}`));
        for (const fixture of fixtures) {
          for (const teamId of [fixture.homeId, fixture.awayId]) {
            for (const reserved of protectedDates.get(teamId) ?? []) {
              const gap = Math.abs(
                Math.round(
                  (Date.parse(`${fixture.date}T12:00:00Z`) - Date.parse(`${reserved}T12:00:00Z`)) /
                    86_400_000,
                ),
              );
              if (gap < 3) {
                violations.push(
                  `${seasonStartYear} ${teamId}: liga ${fixture.date} a ${gap - 1} libres de reserva ${reserved}`,
                );
              }
            }
          }
        }
      }
      expect(violations.slice(0, 20)).toEqual([]);
    }
  }, 300_000);
});
