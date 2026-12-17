import {
  teamById,
  teamsByLeague,
  LEAGUES,
  type LeagueId,
  type TeamLeagueContext,
} from "@/data/teams";
import { getCupStructureForCountry } from "@/lib/cups";
import { LIBERTADORES_QUOTAS, SUDAMERICANA_QUOTAS, southAmericanDates } from "@/lib/southAmerica";
import { AFC_QUOTAS, afcDates } from "@/lib/afc";
import { nationalCupDateForSeason } from "@/lib/calendarRules";
import { uclCalendarForSeason, uclStartForSeason } from "@/data/ucl";
import { europeanCalendar } from "@/data/europeanCompetitions";
import { addDaysToIso } from "@/lib/transferWindows";
import { generateLeagueFixtures } from "@/lib/season";
import { getPlannedLeagueTotalRounds } from "@/lib/leagueFormats/shortTournaments";
import {
  getSeasonCalendarAnchors,
  INITIAL_SEASON_START_YEAR,
  type SeasonCalendarOptions,
} from "@/lib/season/calendarFactory";
import {
  assignFixtureDates,
  LEAGUE_MD1_FRIDAY,
  rawToSchedule,
  scheduleNeedsRealisticDates,
} from "@/lib/fixtureScheduler";
import { europeanQualifyingNominalDates } from "@/lib/drawChronology";

/** Legacy constants retained for consumers that still need 2026/27 anchors. */
export const LEAGUE_SEASON_KICKOFF = "2026-08-15";
export function leagueSeasonKickoff(seasonStartYear = INITIAL_SEASON_START_YEAR): string {
  return getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday;
}
export function leagueMatchday1Friday(seasonStartYear = INITIAL_SEASON_START_YEAR): string {
  return getSeasonCalendarAnchors(seasonStartYear).leagueMatchday1Friday;
}
export { LEAGUE_MD1_FRIDAY, scheduleNeedsRealisticDates };

export type ScheduleFixture = {
  id: string;
  date: string;
  homeTeam: string;
  awayTeam: string;
  isPlayed: boolean;
  homeScore: number | null;
  awayScore: number | null;
  competition: "Liga" | "cup" | "ucl";
  /** UEFA competition identity when the fixture reuses the UCL schedule engine. */
  europeanCompetition?: "uel" | "uecl";
  matchday: number;
  /** Optional descriptive round label for non-league fixtures (e.g. promotion playoffs). */
  round?: string;
  /** Marks promotion/relegation playoff matches in the day modal. */
  promotionPlayoff?: boolean;
  phaseId?: string;
  phaseLabel?: string;
  groupId?: string;
  groupLabel?: string;
  countsForStandings?: boolean;
  leaguePlayoff?: {
    kind: "european" | "placement" | "liguilla" | "short-playoff" | "mls-playoff";
    stage:
      | "round16"
      | "quarterfinal"
      | "semifinal"
      | "final"
      | "wildcard"
      | "round-one"
      | "conference-semifinal"
      | "conference-final"
      | "mls-cup";
    tieId: string;
    leg: 1 | 2 | 3;
    homeSeed: number;
    awaySeed: number;
    tiebreak?: "advantage" | "penalties" | "penalties-no-extra-time";
    tournamentId?: string;
  };
};

/**
 * Reserve the national-cup dates for every club in a division. The cup belongs
 * to the association, but every team in the domestic league can be drawn into
 * it, so the reservation must be applied before league dates are assigned.
 */
export function getLeagueCupProtectedDates(
  league: LeagueId,
  seasonStartYear = INITIAL_SEASON_START_YEAR,
  teamContext?: TeamLeagueContext,
): Map<string, Set<string>> {
  const protectedDates = new Map<string, Set<string>>();
  const country = LEAGUES[league]?.country;
  if (!country) return protectedDates;
  const teams = teamsByLeague(league, teamContext);
  const structure = getCupStructureForCountry(country, seasonStartYear, teamContext);
  for (const step of structure.schedule ?? []) {
    if (typeof step.matchday !== "number") continue;
    const date = nationalCupDateForSeason(step.matchday, seasonStartYear);
    for (const team of teams) {
      const dates = protectedDates.get(team.id) ?? new Set<string>();
      dates.add(date);
      protectedDates.set(team.id, dates);
    }
  }
  return protectedDates;
}

/**
 * Reserve the Libertadores/Sudamericana/AFC dates for every club in a league
 * with continental quotas (C4a: league calendars must not overlap the
 * continentals). Participants are not all known when the league calendar is
 * generated, so — like the national cup — the reservation covers the whole
 * division; the scheduler then keeps 72h rest around every continental date,
 * including the Saturday finals in May. UEFA dates are protected separately
 * by the caller, which knows the European participant pool.
 */
export function getLeagueContinentalProtectedDates(
  league: LeagueId,
  seasonStartYear = INITIAL_SEASON_START_YEAR,
  teamContext?: TeamLeagueContext,
): Map<string, Set<string>> {
  const protectedDates = new Map<string, Set<string>>();
  const dates = new Set<string>();
  if (LIBERTADORES_QUOTAS[league]) {
    const lib = southAmericanDates(seasonStartYear, "libertadores");
    [...lib.groups, ...lib.r16, ...lib.qf, ...lib.sf, lib.final].forEach((date) => dates.add(date));
  }
  if (SUDAMERICANA_QUOTAS[league]) {
    const sud = southAmericanDates(seasonStartYear, "sudamericana");
    [...sud.groups, ...sud.r16, ...sud.qf, ...sud.sf, sud.final].forEach((date) => dates.add(date));
  }
  if (AFC_QUOTAS[league]) {
    const afc = afcDates(seasonStartYear);
    [...afc.groups, ...afc.r16, afc.qf, afc.sf, afc.final].forEach((date) => dates.add(date));
  }
  if (dates.size === 0) return protectedDates;
  for (const team of teamsByLeague(league, teamContext)) {
    protectedDates.set(team.id, new Set(dates));
  }
  return protectedDates;
}

/**
 * Reserve every UEFA date (incl. rondas clasificatorias de agosto y
 * eliminatorias) for the European participant pool of this league.
 * Sin esto, un jueves de Europa/Conference quedaba a 1 día libre del
 * sábado de liga; con la reserva el scheduler mueve ese partido al
 * domingo (2 días libres) o al viernes según la semana.
 */
const europeanDatesCache = new Map<
  number,
  Record<"ucl" | "uel" | "uecl", Set<string>>
>();

function europeanDatesByCompetition(
  seasonStartYear: number,
): Record<"ucl" | "uel" | "uecl", Set<string>> {
  const cached = europeanDatesCache.get(seasonStartYear);
  if (cached) return cached;
  const start = uclStartForSeason(seasonStartYear);
  const champions = uclCalendarForSeason(seasonStartYear);
  const europe = europeanCalendar(seasonStartYear);
  const championsOffsets = [
    ...champions.leagueDay,
    champions.playoffLeg1,
    champions.playoffLeg2,
    champions.r16Leg1,
    champions.r16Leg2,
    champions.qfLeg1,
    champions.qfLeg2,
    champions.sfLeg1,
    champions.sfLeg2,
    champions.final,
  ];
  const europeOffsets = [
    ...europe.leagueDay,
    europe.playoffLeg1,
    europe.playoffLeg2,
    europe.r16Leg1,
    europe.r16Leg2,
    europe.qfLeg1,
    europe.qfLeg2,
    europe.sfLeg1,
    europe.sfLeg2,
    europe.final,
  ];
  // Reservas de previas para el calendario de liga: las fechas nominales
  // de la ventana de cronología (la liga no cae a menos de 2 días libres
  // de la ida/vuelta nominal; el fixture real se desplaza dentro de la
  // ventana, nunca después del sorteo de fase liga).
  const dates: Record<"ucl" | "uel" | "uecl", Set<string>> = {
    ucl: new Set([
      ...championsOffsets.map((offset) => addDaysToIso(start, offset)),
      ...europeanQualifyingNominalDates("ucl", seasonStartYear),
    ]),
    uel: new Set([
      ...europeOffsets.map((offset) => addDaysToIso(start, offset)),
      ...europeanQualifyingNominalDates("uel", seasonStartYear),
    ]),
    uecl: new Set([
      ...europeOffsets.map((offset) => addDaysToIso(start, offset)),
      ...europeanQualifyingNominalDates("uecl", seasonStartYear),
    ]),
  };
  europeanDatesCache.set(seasonStartYear, dates);
  return dates;
}

/** Canonical UEFA dates per club for the given participant pools (all leagues). */
export function europeanProtectedDatesForPools(
  seasonStartYear: number,
  pools: Partial<Record<"ucl" | "uel" | "uecl", readonly string[]>>,
  options: { includeQualifying?: boolean } = {},
): Map<string, Set<string>> {
  const datesByCompetition = europeanDatesByCompetition(seasonStartYear);
  // Al programar las propias rondas clasificatorias, su fecha nominal no
  // puede bloquearse a sí misma (causa raíz 17-12-2026: la reserva de la
  // previa empujaba la vuelta fuera de la ventana, tras el sorteo). Los
  // fixtures reales de previa se añaden aparte como fechas ocupadas.
  const qualifyingDates = new Set(
    (["ucl", "uel", "uecl"] as const).flatMap((competition) =>
      europeanQualifyingNominalDates(competition, seasonStartYear),
    ),
  );
  const result = new Map<string, Set<string>>();
  for (const competition of ["ucl", "uel", "uecl"] as const) {
    for (const teamId of pools[competition] ?? []) {
      const existing = result.get(teamId) ?? new Set<string>();
      for (const date of datesByCompetition[competition]) {
        if (options.includeQualifying === false && qualifyingDates.has(date)) continue;
        existing.add(date);
      }
      result.set(teamId, existing);
    }
  }
  return result;
}

export type EuropeanTeamPools =
  readonly string[] | Partial<Record<"ucl" | "uel" | "uecl", readonly string[]>>;

export function getLeagueEuropeanProtectedDates(
  league: LeagueId,
  seasonStartYear = INITIAL_SEASON_START_YEAR,
  europeanTeams?: EuropeanTeamPools,
  teamContext?: TeamLeagueContext,
): Map<string, Set<string>> {
  const protectedDates = new Map<string, Set<string>>();
  if (!europeanTeams) return protectedDates;
  const datesByCompetition = europeanDatesByCompetition(seasonStartYear);
  const leagueTeamIds = new Set(teamsByLeague(league, teamContext).map((team) => team.id));
  const addDates = (teamId: string, dates: Set<string>) => {
    if (!leagueTeamIds.has(teamId)) return;
    const existing = protectedDates.get(teamId) ?? new Set<string>();
    for (const date of dates) existing.add(date);
    protectedDates.set(teamId, existing);
  };
  if (Array.isArray(europeanTeams)) {
    const all = new Set<string>([
      ...datesByCompetition.ucl,
      ...datesByCompetition.uel,
      ...datesByCompetition.uecl,
    ]);
    for (const teamId of europeanTeams) addDates(teamId, all);
  } else {
    for (const competition of ["ucl", "uel", "uecl"] as const) {
      for (const teamId of (
        europeanTeams as Partial<Record<"ucl" | "uel" | "uecl", readonly string[]>>
      )[competition] ?? []) {
        addDates(teamId, datesByCompetition[competition]);
      }
    }
  }
  return protectedDates;
}

/** Cup + continental + European reservations for a fresh league calendar. */
export function getLeagueProtectedDates(
  league: LeagueId,
  seasonStartYear = INITIAL_SEASON_START_YEAR,
  teamContext?: TeamLeagueContext,
  europeanTeamIds?: EuropeanTeamPools,
): Map<string, Set<string>> {
  return mergeProtectedDates(
    mergeProtectedDates(
      getLeagueCupProtectedDates(league, seasonStartYear, teamContext),
      getLeagueContinentalProtectedDates(league, seasonStartYear, teamContext),
    ),
    getLeagueEuropeanProtectedDates(league, seasonStartYear, europeanTeamIds, teamContext),
  );
}

function mergeProtectedDates(
  first: Map<string, Set<string>>,
  second: Map<string, Set<string>>,
): Map<string, Set<string>> {
  const merged = new Map<string, Set<string>>();
  for (const source of [first, second]) {
    for (const [teamId, dates] of source) {
      const existing = merged.get(teamId) ?? new Set<string>();
      for (const date of dates) existing.add(date);
      merged.set(teamId, existing);
    }
  }
  return merged;
}

/** Full league calendar with realistic weekday spread + 72h rest. */
export function buildFullLeagueSchedule(
  league: LeagueId,
  protectedDates?: Map<string, Set<string>>,
  options: SeasonCalendarOptions = {},
): ScheduleFixture[] {
  const raw = generateLeagueFixtures(league, options);
  const reservedDates = getLeagueProtectedDates(
    league,
    options.seasonStartYear ?? INITIAL_SEASON_START_YEAR,
    options.teamLeagueOverrides ? { teamLeagueOverrides: options.teamLeagueOverrides } : undefined,
    options.europeanTeamIdsByCompetition ?? options.europeanTeamIds,
  );
  const plannedTotalRounds = getPlannedLeagueTotalRounds(
    league,
    raw.length ? new Set(raw.flatMap((f) => [f.homeId, f.awayId])).size : undefined,
  );
  const dates = assignFixtureDates(
    raw,
    mergeProtectedDates(protectedDates ?? new Map(), reservedDates),
    {
      ...options,
      plannedTotalRounds: options.plannedTotalRounds ?? plannedTotalRounds,
    },
  );
  return rawToSchedule(raw, dates, options);
}

export function buildUserLeagueSchedule(
  myTeamId: string,
  league: LeagueId,
  protectedDates?: Map<string, Set<string>>,
  options: SeasonCalendarOptions = {},
): ScheduleFixture[] {
  return buildFullLeagueSchedule(league, protectedDates, options).filter(
    (f) => f.homeTeam === myTeamId || f.awayTeam === myTeamId,
  );
}

/** Merge played results when upgrading from partial (user-only) schedules. */
export function mergeScheduleWithPlayed(
  full: ScheduleFixture[],
  existing: ScheduleFixture[],
  league: LeagueId,
): ScheduleFixture[] {
  const played = new Map(existing.filter((f) => f.isPlayed).map((f) => [f.id, f]));
  const merged = full.map((f) => {
    const prev = played.get(f.id);
    if (!prev) return f;
    return {
      ...f,
      isPlayed: prev.isPlayed,
      homeScore: prev.homeScore,
      awayScore: prev.awayScore,
    };
  });
  // Existing dates are part of the fixed season calendar. Never shift an
  // unplayed fixture after the season has started. The optional `full` schedule
  // already contains the canonical dates for newly-added fixtures.
  return merged;
}

export function userFixtures(fixtures: ScheduleFixture[], myTeamId: string): ScheduleFixture[] {
  return fixtures.filter((f) => f.homeTeam === myTeamId || f.awayTeam === myTeamId);
}

export function scheduleFixturesByDate(
  fixtures: ScheduleFixture[],
): Map<string, ScheduleFixture[]> {
  const map = new Map<string, ScheduleFixture[]>();
  for (const f of fixtures) {
    const list = map.get(f.date) ?? [];
    list.push(f);
    map.set(f.date, list);
  }
  return map;
}

export function opponentLabel(fixture: ScheduleFixture, myTeamId: string): string {
  const oppId = fixture.homeTeam === myTeamId ? fixture.awayTeam : fixture.homeTeam;
  return teamById(oppId).short;
}
