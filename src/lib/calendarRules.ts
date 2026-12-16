import { uclCalendarForSeason, uclStartForSeason } from "@/data/ucl";
import { addDaysToIso, parseDateOnly } from "@/lib/transferWindows";
import {
  getSeasonCalendarAnchors,
  inferSeasonStartYearFromDate,
  INITIAL_SEASON_START_YEAR,
} from "@/lib/season/calendarFactory";

/** Legacy 2026/27 anchor retained for existing callers and saved data. */
export const NATIONAL_CUP_START = "2026-07-07";
export function nationalCupStartForSeason(seasonStartYear = INITIAL_SEASON_START_YEAR): string {
  return getSeasonCalendarAnchors(seasonStartYear).nationalCupStart;
}
export function nationalCupDateForSeason(
  matchdayOffset: number,
  seasonStartYear = INITIAL_SEASON_START_YEAR,
): string {
  return addDaysToIso(nationalCupStartForSeason(seasonStartYear), matchdayOffset);
}

/** A cup match is only allowed Tue/Wed/Thu in a week with no European match. */
export const NATIONAL_CUP_MATCH_WEEKDAYS = new Set([2, 3, 4]);

function dateAtOffset(startIso: string, offset: number): string {
  return addDaysToIso(startIso, offset);
}

function weekday(iso: string): number {
  return parseDateOnly(iso).getDay();
}

function weekStart(iso: string): string {
  const d = parseDateOnly(iso);
  const mondayOffset = (d.getDay() + 6) % 7;
  return addDaysToIso(iso, -mondayOffset);
}

function nextThursdayOffset(offset: number, seasonStartYear: number): number {
  const iso = dateAtOffset(uclStartForSeason(seasonStartYear), offset);
  const day = weekday(iso);
  const delta = (4 - day + 7) % 7;
  return offset + (delta === 0 ? 7 : delta);
}

/** The Europa/Conference finals are played on the Thursday immediately before the UCL final. */
function previousThursdayOffset(offset: number, seasonStartYear: number): number {
  const iso = dateAtOffset(uclStartForSeason(seasonStartYear), offset);
  const day = weekday(iso);
  const delta = (day - 4 + 7) % 7;
  return offset - (delta === 0 ? 7 : delta);
}

/** All Tuesday/Wednesday dates from the Champions calendar. */
export function getChampionsMatchDateOffsets(
  seasonStartYear = INITIAL_SEASON_START_YEAR,
): number[] {
  const calendar = uclCalendarForSeason(seasonStartYear);
  return [
    ...calendar.leagueDay,
    calendar.playoffLeg1,
    calendar.playoffLeg2,
    calendar.r16Leg1,
    calendar.r16Leg2,
    calendar.qfLeg1,
    calendar.qfLeg2,
    calendar.sfLeg1,
    calendar.sfLeg2,
    calendar.final,
  ];
}

/** Europa League and Conference League use the Thursday of the UEFA match week. */
export function getEuropeanThursdayOffsets(seasonStartYear = INITIAL_SEASON_START_YEAR): number[] {
  const calendar = uclCalendarForSeason(seasonStartYear);
  return [
    ...new Set(
      getChampionsMatchDateOffsets(seasonStartYear).map((offset) =>
        offset === calendar.final
          ? previousThursdayOffset(offset, seasonStartYear)
          : nextThursdayOffset(offset, seasonStartYear),
      ),
    ),
  ].sort((a, b) => a - b);
}

const europeanWeekStartsCache = new Map<number, Set<string>>();

function europeanWeekStarts(seasonStartYear: number): Set<string> {
  const cached = europeanWeekStartsCache.get(seasonStartYear);
  if (cached) return cached;
  const start = uclStartForSeason(seasonStartYear);
  const weeks = new Set<string>();
  for (const offset of getChampionsMatchDateOffsets(seasonStartYear)) {
    weeks.add(weekStart(dateAtOffset(start, offset)));
  }
  for (const offset of getEuropeanThursdayOffsets(seasonStartYear)) {
    weeks.add(weekStart(dateAtOffset(start, offset)));
  }
  europeanWeekStartsCache.set(seasonStartYear, weeks);
  return weeks;
}

/** Weeks containing a European fixture are protected from national-cup matches. */
export function isEuropeanMatchWeek(dateIso: string, seasonStartYear?: number): boolean {
  const resolvedYear = seasonStartYear ?? inferSeasonStartYearFromDate(dateIso);
  return europeanWeekStarts(resolvedYear).has(weekStart(dateIso));
}

export function isSafeNationalCupDate(dateIso: string, seasonStartYear?: number): boolean {
  return (
    NATIONAL_CUP_MATCH_WEEKDAYS.has(weekday(dateIso)) &&
    !isEuropeanMatchWeek(dateIso, seasonStartYear)
  );
}

export function getSafeNationalCupDatesBetween(
  startIso: string,
  endIsoInclusive: string,
  seasonStartYear?: number,
): string[] {
  const dates: string[] = [];
  const resolvedYear = seasonStartYear ?? inferSeasonStartYearFromDate(startIso);
  let cursor = startIso;
  for (let guard = 0; guard < 400 && cursor <= endIsoInclusive; guard += 1) {
    if (isSafeNationalCupDate(cursor, resolvedYear)) dates.push(cursor);
    cursor = addDaysToIso(cursor, 1);
  }
  return dates;
}

export function findSafeNationalCupDateOnOrBefore(
  startIso: string,
  seasonStartYear?: number,
): string {
  const resolvedYear = seasonStartYear ?? inferSeasonStartYearFromDate(startIso);
  // Copa entre semana como en la vida real, preferiblemente miércoles:
  // un jueves de copa bloqueaba viernes y sábado de liga (con el descanso
  // de 2 días libres) y, combinado con Europa/continental el martes
  // siguiente, dejaba jornadas enteras sin fin de semana posible. El
  // miércoles deja el sábado de liga a 3 días y el anterior también.
  const safe: string[] = [];
  let cursor = startIso;
  // Ventana de dos semanas: basta para encontrar el miércoles seguro más
  // cercano sin escanear media temporada en cada estructura de copa.
  for (let guard = 0; guard < 21; guard += 1) {
    if (isSafeNationalCupDate(cursor, resolvedYear)) safe.push(cursor);
    cursor = addDaysToIso(cursor, -1);
  }
  if (safe.length === 0) return startIso;
  const preference = [3, 2, 4]; // miércoles, martes, jueves
  for (const day of preference) {
    const match = safe.find((date) => weekday(date) === day);
    if (match) return match;
  }
  return safe[0];
}
