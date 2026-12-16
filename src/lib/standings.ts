import { teamById } from "@/data/teams";
import type { ScheduleFixture } from "@/lib/leagueSchedule";
import { sortRowsWithTiebreaks } from "@/lib/leagueFormats/tiebreaks";
import {
  computeSplitStandings,
  getSplitLeagueFormat,
  getSplitPhaseTables,
  hasPhaseFixtures,
  type LeaguePhaseTable,
  type PhaseFixtureLike,
} from "@/lib/leagueFormats/splitFormats";
import {
  computeShortLeagueStandings,
  getShortLeagueFormat,
  getShortPhaseTables,
  hasShortTournamentFixtures,
  seedParallelHistory,
  type ParallelHistoryState,
} from "@/lib/leagueFormats/shortTournaments";
import {
  computeMlsLeagueStandings,
  getMlsFormat,
  getMlsPhaseTables,
  hasMlsFixtures,
} from "@/lib/leagueFormats/mlsFormat";

export type LeagueStandingRow = {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  position?: number;
  regularPosition?: number | null;
  regularPoints?: number | null;
  carryPoints?: number | null;
  roundingBonus?: boolean;
  phaseGroupId?: string | null;
  phaseGroupLabel?: string | null;
  average?: number | null;
  seasonsCounted?: number;
};

function emptyRow(teamId: string): LeagueStandingRow {
  return {
    teamId,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
  };
}

function toPhaseFixture(fixture: ScheduleFixture): PhaseFixtureLike {
  return {
    id: fixture.id,
    matchday: fixture.matchday,
    homeId: fixture.homeTeam,
    awayId: fixture.awayTeam,
    result:
      fixture.isPlayed && fixture.homeScore != null && fixture.awayScore != null
        ? { homeGoals: fixture.homeScore, awayGoals: fixture.awayScore }
        : null,
    phaseId: fixture.phaseId,
    phaseLabel: fixture.phaseLabel,
    groupId: fixture.groupId,
    groupLabel: fixture.groupLabel,
    countsForStandings: fixture.countsForStandings,
    leaguePlayoff: fixture.leaguePlayoff,
  };
}

function inferLeagueId(fixtures: ScheduleFixture[]): string | undefined {
  const first = fixtures[0];
  return first?.id.match(/^(.*)-r\d+-/)?.[1];
}

/** Standings from played Liga fixtures in the Zustand schedule. */
export function computeLeagueStandings(
  fixtures: ScheduleFixture[],
  teamIds: string[],
  leagueId?: string,
): LeagueStandingRow[] {
  const resolvedLeagueId = leagueId ?? inferLeagueId(fixtures);
  const format = resolvedLeagueId
    ? getSplitLeagueFormat(resolvedLeagueId, teamIds.length)
    : undefined;
  const phaseFixtures = fixtures.map(toPhaseFixture);
  if (format && hasPhaseFixtures(phaseFixtures)) {
    return computeSplitStandings(format, phaseFixtures, teamIds);
  }
  const shortFormat = resolvedLeagueId
    ? getShortLeagueFormat(resolvedLeagueId, teamIds.length)
    : undefined;
  if (shortFormat && hasShortTournamentFixtures(phaseFixtures)) {
    return computeShortLeagueStandings(shortFormat, phaseFixtures, teamIds);
  }
  if (
    resolvedLeagueId &&
    getMlsFormat(resolvedLeagueId, teamIds.length) &&
    hasMlsFixtures(phaseFixtures)
  ) {
    return computeMlsLeagueStandings(phaseFixtures, teamIds);
  }

  const table = new Map<string, LeagueStandingRow>();
  for (const id of teamIds) table.set(id, emptyRow(id));

  for (const f of fixtures) {
    if (!f.isPlayed || f.homeScore == null || f.awayScore == null) continue;
    if (f.countsForStandings === false) continue;
    const home = table.get(f.homeTeam) ?? emptyRow(f.homeTeam);
    const away = table.get(f.awayTeam) ?? emptyRow(f.awayTeam);
    const hg = f.homeScore;
    const ag = f.awayScore;

    home.played++;
    away.played++;
    home.gf += hg;
    home.ga += ag;
    away.gf += ag;
    away.ga += hg;

    if (hg > ag) {
      home.won++;
      home.points += 3;
      away.lost++;
    } else if (hg < ag) {
      away.won++;
      away.points += 3;
      home.lost++;
    } else {
      home.drawn++;
      away.drawn++;
      home.points += 1;
      away.points += 1;
    }

    table.set(f.homeTeam, home);
    table.set(f.awayTeam, away);
  }

  const rows = [...table.values()].map((r) => ({
    ...r,
    gd: r.gf - r.ga,
  }));

  // Desempates reales por liga (F2): directo primero donde toca, victorias
  // antes que DG en Hungría/Brasil, GF antes que DG en K League, etc.
  const tiebreakFixtures = fixtures
    .filter((fixture) => fixture.countsForStandings !== false)
    .map((fixture) => ({
      homeId: fixture.homeTeam,
      awayId: fixture.awayTeam,
      homeScore: fixture.isPlayed ? fixture.homeScore : null,
      awayScore: fixture.isPlayed ? fixture.awayScore : null,
    }));
  return sortRowsWithTiebreaks(
    rows,
    resolvedLeagueId,
    tiebreakFixtures,
    (teamId) => teamById(teamId).name,
  ).map((row, index) => ({ ...row, position: index + 1 }));
}

export type { LeaguePhaseTable };

/** Tablas por fase/grupo para la UI; ligas sin fases devuelven una sola. */
export function getLeaguePhaseTables(
  fixtures: ScheduleFixture[],
  teamIds: string[],
  leagueId?: string,
  options: { parallelHistory?: ParallelHistoryState | null } = {},
): LeaguePhaseTable[] {
  const resolvedLeagueId = leagueId ?? inferLeagueId(fixtures);
  const format = resolvedLeagueId
    ? getSplitLeagueFormat(resolvedLeagueId, teamIds.length)
    : undefined;
  const phaseFixtures = fixtures.map(toPhaseFixture);
  if (format && hasPhaseFixtures(phaseFixtures)) {
    return getSplitPhaseTables(format, phaseFixtures, teamIds);
  }
  const shortFormat = resolvedLeagueId
    ? getShortLeagueFormat(resolvedLeagueId, teamIds.length)
    : undefined;
  if (shortFormat && hasShortTournamentFixtures(phaseFixtures)) {
    // Sin historial persistido (p. ej. primera pintura), sembrar por fuerza
    // igual que ensureParallelTables: la tabla paralela se ve desde el día 1.
    const parallelHistory = seedParallelHistory(
      shortFormat,
      teamIds.map((teamId) => {
        const team = teamById(teamId);
        return {
          id: teamId,
          rating: ((team.att || 0) + (team.mid || 0) + (team.def || 0)) / 3,
        };
      }),
      options.parallelHistory,
    );
    return getShortPhaseTables(shortFormat, phaseFixtures, teamIds, parallelHistory);
  }
  if (
    resolvedLeagueId &&
    getMlsFormat(resolvedLeagueId, teamIds.length) &&
    hasMlsFixtures(phaseFixtures)
  ) {
    return getMlsPhaseTables(phaseFixtures, teamIds);
  }
  return [
    {
      id: "final",
      label: "Clasificación",
      kind: "final",
      rows: computeLeagueStandings(fixtures, teamIds, leagueId).map((row) => ({
        ...row,
        position: row.position ?? 0,
        regularPosition: row.regularPosition ?? null,
        regularPoints: row.regularPoints ?? null,
        carryPoints: row.carryPoints ?? null,
        roundingBonus: row.roundingBonus ?? false,
        phaseGroupId: row.phaseGroupId ?? null,
        phaseGroupLabel: row.phaseGroupLabel ?? null,
      })),
    },
  ];
}
