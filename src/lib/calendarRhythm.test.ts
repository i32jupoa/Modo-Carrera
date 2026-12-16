import { describe, expect, it } from "vitest";
import { LEAGUES, type LeagueId } from "@/data/teams";
import { generateLeagueFixtures } from "@/lib/season";
import {
  assignFixtureDates,
  getLeagueRoundTargetDates,
  rescheduleLeagueAroundSpecialFixtures,
} from "@/lib/fixtureScheduler";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { getPlannedLeagueTotalRounds } from "@/lib/leagueFormats/shortTournaments";
import { getInitialEuropeanQualification } from "@/lib/season/europeanQualification";
import { faseLProtectedDates, prepareFaseLQualification } from "@/lib/faseL";
import { getCupStructureForCountry } from "@/lib/cups";

/**
 * Ritmo real de calendario (corrección 16-12-2026, captura de Álvaro:
 * abril de 2027 del Atlético con un solo partido, J33 el 17).
 *
 * Antes: abril con 1 partido en LaLiga/Bundesliga/Ligue 1/Portugal,
 * huecos de 42 días (Atlético) y meses con 1 partido de liga por el
 * derrame sin límite del programador al chocar con las reservas.
 * Ahora: jornada casi cada semana de agosto a mayo, parones en
 * selecciones/Navidad (nunca en abril), solo el partido bloqueado se
 * aplaza a un entre semana libre y el descanso mínimo de 2 días libres
 * se mantiene contra todas las reservas.
 */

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
const faseLReservations = faseLProtectedDates(prepareFaseLQualification({} as never, 2026), 2026);

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

type LeagueRhythm = {
  leagueId: string;
  rounds: number;
  planned: number;
  aprilTargets: number;
  aprilMin: number | null;
  monthMin: number;
  maxGap: number;
  violations: string[];
  byTeamMonth: Map<string, Map<string, number>>;
};

function measureLeague(leagueId: LeagueId, seasonStartYear = 2026): LeagueRhythm {
  const raw = generateLeagueFixtures(leagueId, { seasonStartYear, seed: 1612 });
  const teams = [...new Set(raw.flatMap((fixture) => [fixture.homeId, fixture.awayId]))];
  const planned = getPlannedLeagueTotalRounds(leagueId, teams.length);
  const rounds = Math.max(...raw.map((fixture) => fixture.matchday));
  const total = Math.max(rounds, planned ?? 0);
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
    plannedTotalRounds: planned,
  });
  const targets = getLeagueRoundTargetDates(leagueId, total, seasonStartYear);
  const aprilPrefix = `${seasonStartYear + 1}-04`;
  const months: string[] = [];
  for (let index = 0; index < 10; index += 1) {
    const month = 8 + index;
    months.push(
      month <= 12
        ? `${seasonStartYear}-${String(month).padStart(2, "0")}`
        : `${seasonStartYear + 1}-${String(month - 12).padStart(2, "0")}`,
    );
  }
  const violations: string[] = [];
  const byTeamMonth = new Map<string, Map<string, number>>();
  let monthMin = Number.POSITIVE_INFINITY;
  let aprilMin: number | null = null;
  let maxGap = 0;
  for (const teamId of teams) {
    const dates = raw
      .filter((fixture) => fixture.homeId === teamId || fixture.awayId === teamId)
      .map((fixture) => dateMap.get(fixture.id)!)
      .sort();
    const byMonth = new Map<string, number>();
    for (const date of dates) byMonth.set(date.slice(0, 7), (byMonth.get(date.slice(0, 7)) ?? 0) + 1);
    byTeamMonth.set(teamId, byMonth);
    for (let index = 1; index < dates.length; index += 1) {
      const gap = daysBetween(dates[index - 1], dates[index]);
      if (gap > maxGap) maxGap = gap;
      if (gap < 3) violations.push(`${teamId}: ${dates[index - 1]} -> ${dates[index]} (${gap - 1} libres)`);
    }
    for (const reserved of protectedDates.get(teamId) ?? []) {
      for (const date of dates) {
        if (Math.abs(daysBetween(reserved, date)) < 3) {
          violations.push(`${teamId}: liga ${date} a menos de 2 libres de reserva ${reserved}`);
        }
      }
    }
    const firstMonth = dates[0].slice(0, 7);
    const lastMonth = dates[dates.length - 1].slice(0, 7);
    for (const month of months) {
      if (month > firstMonth && month < lastMonth) {
        monthMin = Math.min(monthMin, byMonth.get(month) ?? 0);
      }
    }
    if (firstMonth <= aprilPrefix && lastMonth >= aprilPrefix) {
      const april = byMonth.get(aprilPrefix) ?? 0;
      aprilMin = aprilMin === null ? april : Math.min(aprilMin, april);
    }
  }
  return {
    leagueId,
    rounds,
    planned: total,
    aprilTargets: targets.filter((date) => date.startsWith(aprilPrefix)).length,
    aprilMin,
    monthMin,
    maxGap,
    violations,
    byTeamMonth,
  };
}

describe("calendario · ritmo real de partidos", () => {
  it("las 47 ligas: abril con varias jornadas objetivo y descanso intacto", () => {
    const failures: string[] = [];
    for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
      const rhythm = measureLeague(leagueId);
      if (rhythm.aprilTargets < 3) {
        failures.push(`${leagueId}: solo ${rhythm.aprilTargets} jornadas objetivo en abril`);
      }
      if (rhythm.violations.length > 0) {
        failures.push(`${leagueId}: ${rhythm.violations.slice(0, 3).join("; ")}`);
      }
      // Liga completa en la primera fase (sin split/torneo corto posterior):
      // ningún club con menos de 3 partidos de liga en abril ni meses con
      // un solo partido. Excepción documentada: ISL (13 equipos, descansos
      // por jornada impar) puede tener un mes con 1.
      const isFullLeague = rhythm.planned === rhythm.rounds;
      if (isFullLeague && rhythm.aprilMin !== null && rhythm.aprilMin < 3) {
        failures.push(`${leagueId}: abril con ${rhythm.aprilMin} partidos para algún club`);
      }
      if (isFullLeague && leagueId !== "isl" && rhythm.monthMin < 2) {
        failures.push(`${leagueId}: mes con ${rhythm.monthMin} partidos para algún club`);
      }
      if (rhythm.maxGap > 31) {
        failures.push(`${leagueId}: hueco máximo de ${rhythm.maxGap} días entre jornadas`);
      }
    }
    expect(failures).toEqual([]);
  }, 180_000);

  it("representativas con y sin Europa/copa: distribución por mes", () => {
    // LaLiga (Atlético, con Champions y Supercopa), Premier, Bundesliga,
    // Ligue 1, Serie A y Brasileirão: abril con 4 partidos de liga por club.
    for (const leagueId of ["laliga", "premier", "bundesliga", "ligue1", "seriea", "brasileirao"] as LeagueId[]) {
      const rhythm = measureLeague(leagueId);
      expect(rhythm.aprilMin, leagueId).toBeGreaterThanOrEqual(4);
      expect(rhythm.monthMin, leagueId).toBeGreaterThanOrEqual(2);
      expect(rhythm.violations, leagueId).toEqual([]);
    }
    const atm = measureLeague("laliga").byTeamMonth.get("atm")!;
    expect(atm.get("2027-04")).toBeGreaterThanOrEqual(4);
    expect(atm.get("2026-12")).toBeLessThanOrEqual(4);
    expect(atm.get("2027-02")).toBeGreaterThanOrEqual(2);
    // Split escocés y MLS: la fase regular llega a abril y el total
    // planificado (split/playoffs) pone 4 jornadas objetivo en abril.
    for (const leagueId of ["scottish", "mls"] as LeagueId[]) {
      const rhythm = measureLeague(leagueId);
      expect(rhythm.aprilTargets, leagueId).toBeGreaterThanOrEqual(4);
      expect(rhythm.aprilMin, leagueId).toBeGreaterThanOrEqual(2);
    }
    // Latina de torneos cortos (Liga MX): Apertura ago-nov y el calendario
    // planificado completo también tiene 4 jornadas objetivo en abril.
    const mexico = measureLeague("ligabbvamx");
    expect(mexico.aprilTargets).toBeGreaterThanOrEqual(4);
    expect(mexico.monthMin).toBeGreaterThanOrEqual(3);
  }, 180_000);

  it("temporadas 2027-2030: abril sigue con varias jornadas en LaLiga y Premier", () => {
    for (const seasonStartYear of [2027, 2028, 2029, 2030]) {
      for (const leagueId of ["laliga", "premier"] as LeagueId[]) {
        const rhythm = measureLeague(leagueId, seasonStartYear);
        expect(rhythm.aprilTargets, `${leagueId} ${seasonStartYear}`).toBeGreaterThanOrEqual(3);
        expect(rhythm.aprilMin, `${leagueId} ${seasonStartYear}`).toBeGreaterThanOrEqual(3);
        expect(rhythm.violations, `${leagueId} ${seasonStartYear}`).toEqual([]);
      }
    }
  }, 180_000);

  it("la copa nacional se juega entre semana (miércoles), no en jueves", () => {
    const structure = getCupStructureForCountry("España", 2026);
    const dates = structure.schedule.map((step: any) => {
      const date = new Date(Date.UTC(2026, 6, 7) + Number(step.matchday) * 86_400_000);
      return date.toISOString().slice(0, 10);
    });
    expect(dates).toContain("2027-03-31");
    for (const date of dates) {
      expect(new Date(`${date}T12:00:00Z`).getUTCDay(), date).toBe(3);
    }
  });

  it("partida antigua: pendientes al ritmo nuevo sin mover jugados", () => {
    const raw = generateLeagueFixtures("laliga", { seasonStartYear: 2026, seed: 1612 });
    const protectedDates = getLeagueProtectedDates("laliga", 2026, undefined, pools);
    for (const [teamId, dates] of faseLReservations) {
      const existing = protectedDates.get(teamId) ?? new Set<string>();
      for (const date of dates) existing.add(date);
      protectedDates.set(teamId, existing);
    }
    // Calendario antiguo roto: abril con un solo partido (como la captura).
    const oldDates = assignFixtureDates(raw, undefined, { seasonStartYear: 2026, seed: 1612 });
    const schedule = raw.map((fixture) => ({
      id: fixture.id,
      date: fixture.matchday >= 30 && fixture.matchday !== 33 ? "2027-03-01" : oldDates.get(fixture.id)!,
      homeTeam: fixture.homeId,
      awayTeam: fixture.awayId,
      isPlayed: fixture.matchday <= 20,
      homeScore: fixture.matchday <= 20 ? 1 : null,
      awayScore: fixture.matchday <= 20 ? 0 : null,
      competition: "Liga" as const,
      matchday: fixture.matchday,
    }));
    const playedBefore = new Map(
      schedule.filter((fixture) => fixture.isPlayed).map((fixture) => [fixture.id, fixture.date]),
    );
    const migrated = rescheduleLeagueAroundSpecialFixtures(schedule, protectedDates, {
      seasonStartYear: 2026,
      seed: 1612,
      europeanTeamIds,
      notBeforeDate: "2027-01-20",
    });
    for (const fixture of migrated.filter((item) => item.isPlayed)) {
      expect(fixture.date).toBe(playedBefore.get(fixture.id));
    }
    const atmApril = migrated.filter(
      (fixture) =>
        (fixture.homeTeam === "atm" || fixture.awayTeam === "atm") &&
        fixture.date.startsWith("2027-04"),
    );
    expect(atmApril.length).toBeGreaterThanOrEqual(3);
    // Descanso mínimo también tras la migración (jugados incluidos).
    const byTeam = new Map<string, string[]>();
    for (const fixture of migrated) {
      for (const teamId of [fixture.homeTeam, fixture.awayTeam]) {
        const list = byTeam.get(teamId) ?? [];
        list.push(fixture.date);
        byTeam.set(teamId, list);
      }
    }
    for (const [teamId, dates] of byTeam) {
      const sorted = [...dates].sort();
      for (let index = 1; index < sorted.length; index += 1) {
        expect(daysBetween(sorted[index - 1], sorted[index]), teamId).toBeGreaterThanOrEqual(3);
      }
    }
  }, 120_000);
});
