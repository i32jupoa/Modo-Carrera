import type { Fixture } from "@/lib/season";
import type { ScheduleFixture } from "@/lib/leagueSchedule";
import { getLeagueTier } from "@/data/teams";
import { addDaysToIso, parseDateOnly } from "./transferWindows.ts";
import { isEuropeanMatchWeek } from "./calendarRules.ts";
import { warnOnce } from "./fixtureFallback.ts";
import {
  addIsoDays,
  createSeededRandom,
  getDomesticSeasonEndDate,
  getSeasonCalendarAnchors,
  scopedCalendarSeed,
  type SeasonCalendarOptions,
} from "./season/calendarFactory.ts";

/**
 * GARANTÍA DE FECHAS (2026-12-17, bloqueo Watford–Birmingham de Álvaro):
 * asignar fechas NUNCA lanza ni bloquea el avance/rollover. Causa raíz del
 * bloqueo: un club europeo en una segunda división de 46 jornadas
 * (Championship) vetaba las semanas UEFA para TODA la división; con las
 * reservas de copa, 72 partidos quedaban aplazados sin hueco legal antes
 * del deadline (reserva de playoffs) y el derrame greedy hacia adelante
 * empujaba la cascada contra ese deadline hasta lanzar, revirtiendo el
 * checkpoint del rollover. Escalera de fallback, en orden:
 *  1. Fecha segura: ventana de la jornada o aplazado a entre semana libre
 *     (backtracking), 2 días libres, deadline y veto UEFA de 2ª división.
 *  2. Ventana ampliada acotada: solo los aplazados, hasta deadline+28
 *     días sin pasar del cierre doméstico, con descanso y veto UEFA, y solo
 *     si el derrame tras el deadline es menor (pocos partidos, ≤14 días).
 *     Un derrame estructural (p. ej. 6 jornadas enteras a junio) no es
 *     una ventana ampliada: comprimiría playoffs y cierre, así que pasa
 *     al peldaño siguiente.
 *  3. Mejor fecha posible por partido: se relaja primero la reserva menor
 *     (veto UEFA de toda la división; el descanso contra las fechas
 *     europeas reales del club europeo sigue protegido), después el
 *     deadline, y solo en último extremo el descanso, de forma graduada
 *     (nunca mismo día que otro partido si existe alternativa).
 *  4. Algoritmo legacy seguro y, si hasta eso fallara, ancla por jornada.
 * En todos los peldaños se devuelve una fecha por fixture y el fallo se
 * registra una vez por liga (warnOnce), sin revertir nada.
 */

/** Minimum calendar days between two matches for the same team (72h). */
export const MIN_REST_DAYS = 3;

const dayNumberOf = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const isoFromDayNumber = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const weekdayOfDayNumber = (day: number) => (((day + 4) % 7) + 7) % 7;

/**
 * Días (número entero) que caen en semana UEFA de la temporada, cacheados:
 * isEuropeanMatchWeek parsea fechas en cada llamada y el programador la
 * invocaba por candidato (miles de veces por liga densa).
 */
const europeanWeekDaysCache = new Map<number, Set<number>>();
function europeanWeekDayNumbers(seasonStartYear: number): Set<number> {
  const cached = europeanWeekDaysCache.get(seasonStartYear);
  if (cached) return cached;
  const days = new Set<number>();
  const start = dayNumberOf(`${seasonStartYear}-07-01`);
  const end = dayNumberOf(`${seasonStartYear + 1}-06-30`);
  for (let day = start; day <= end; day += 1) {
    if (isEuropeanMatchWeek(isoFromDayNumber(day), seasonStartYear)) days.add(day);
  }
  europeanWeekDaysCache.set(seasonStartYear, days);
  return days;
}

/** Friday anchor retained for older screens and migrations. */
export const LEAGUE_MD1_FRIDAY = "2026-08-14";

const WEEKEND_WINDOW_OFFSETS = [-1, 0, 1]; // Friday, Saturday, Sunday
const MIDWEEK_WINDOW_OFFSETS = [0, 1]; // Tuesday, Wednesday
const MATCHDAY_FALLBACK_WEEKDAYS = new Set([0, 1, 2, 3, 5, 6]); // +lunes: salida tras jueves europeo

function daysBetween(fromIso: string, toIso: string): number {
  const a = parseDateOnly(fromIso).getTime();
  const b = parseDateOnly(toIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

function matchdayFriday(matchday: number, seasonStartYear = 2026): string {
  const anchor = getSeasonCalendarAnchors(seasonStartYear).leagueMatchday1Friday;
  return addDaysToIso(anchor, (matchday - 1) * 7);
}

function teamCanPlayBeforeNext(
  teamId: string,
  dateIso: string,
  nextPlayed: Map<string, string>,
): boolean {
  const next = nextPlayed.get(teamId);
  if (!next) return true;
  return daysBetween(dateIso, next) >= MIN_REST_DAYS;
}

function teamCanPlayWithProtections(
  teamId: string,
  dateIso: string,
  nextPlayed: Map<string, string>,
  protectedDates?: Map<string, Set<string>>,
): boolean {
  const specialDates = protectedDates?.get(teamId);
  if (specialDates) {
    for (const specialDate of specialDates) {
      if (Math.abs(daysBetween(specialDate, dateIso)) < MIN_REST_DAYS) return false;
    }
  }
  return teamCanPlayBeforeNext(teamId, dateIso, nextPlayed);
}

function seededShuffle<T>(values: readonly T[], seed: number): T[] {
  const result = values.slice();
  const random = createSeededRandom(seed);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function leagueIdFromFixtures(raw: readonly { league?: string; id: string }[]): string {
  return raw[0]?.league ?? raw[0]?.id.match(/^(.*)-r\d+-/)?.[1] ?? "league";
}

function selectEvenly<T>(values: readonly T[], count: number): T[] {
  if (count <= 0 || values.length === 0) return [];
  if (count >= values.length) return values.slice();
  if (count === 1) return [values[values.length - 1]];
  const selected: T[] = [];
  const used = new Set<number>();
  for (let index = 0; index < count; index += 1) {
    const candidate = Math.round((index * (values.length - 1)) / (count - 1));
    if (!used.has(candidate)) {
      used.add(candidate);
      selected.push(values[candidate]);
    }
  }
  return selected;
}

/**
 * Domestic leagues finish one week before the first-Saturday-of-June UCL final.
 * Divisions with promotion/relegation play-offs reserve the two weeks before
 * the domestic deadline for those ties. The English Championship (46 rounds)
 * and other 42+ round divisions use Tuesday/Saturday slots to finish regular
 * season early enough for their post-season phase.
 */
export function getLeagueSchedulingDeadline(
  leagueId: string,
  totalRounds: number,
  seasonStartYear = 2026,
): string {
  let reserveDays = 0;
  if (
    ["paraguayprimera", "ligabbvamx", "lpf", "ligabetplay", "uruguayprimera"].includes(leagueId)
  ) {
    // F3: la última jornada ya es el cierre (Clausura paraguayo / final de
    // Liguilla mexicana); no hay playoff posterior que reservar y el
    // calendario de 44/46 jornadas necesita todo el margen hasta el cierre
    // doméstico, con continentales protegidas en Paraguay.
    reserveDays = 0;
  } else if (
    totalRounds >= 42 ||
    ["laliga2", "championship", "leagueone", "leaguetwo", "serieb"].includes(leagueId)
  ) {
    reserveDays = 15;
  } else if (["ligue1", "ligue2", "bundesliga", "bundesliga2"].includes(leagueId)) {
    reserveDays = 13;
  } else if (
    [
      // F2: ligas con barrage/playoff posterior a la regular (incluidos
      // splits con playoff de permanencia y Finals A-League / ISL Cup).
      "ligaportugal",
      "eredivisie",
      "scottish",
      "bracksuperleague",
      "ceskaliga",
      "superliga",
      "kleague1",
      "magyarliga",
      "sseairtricitypd",
      "allsvenskan",
      "eliteserien",
      "ukrayinaliha",
      "ekstraklasa",
      "trendyolsperlig",
      "j1league",
      "roshnsaudileague",
      "aleague",
      "isl",
      "seriea",
      "chileprimera",
    ].includes(leagueId)
  ) {
    reserveDays = 12;
  }
  return addIsoDays(getDomesticSeasonEndDate(seasonStartYear), -reserveDays);
}

/**
 * Semanas sin jornada de liga (parones) como en la vida real: parón de
 * selecciones de septiembre/noviembre/marzo, Navidad y un respiro en
 * octubre/enero/febrero. Nunca en abril/mayo si se puede evitar: el tramo
 * final se juega cada semana, con varias jornadas en abril. Antes los
 * sábados se elegían uniformemente y el hueco caía, por ejemplo, el
 * 24 de abril, dejando abril con tres jornadas objetivo que luego las
 * reservas europeas/de copa desplazaban a marzo/mayo (abril con un solo
 * partido en la captura de Álvaro, 16-12-2026).
 */
function selectLeagueSaturdays(
  saturdays: string[],
  totalRounds: number,
  seasonStartYear: number,
): string[] {
  const skipsNeeded = saturdays.length - totalRounds;
  if (skipsNeeded <= 0) return saturdays.slice();
  if (totalRounds === 1) return [saturdays[0]];
  if (totalRounds === 2) return [saturdays[0], saturdays[saturdays.length - 1]];
  const first = saturdays[0];
  const last = saturdays[saturdays.length - 1];
  const skipped = new Set<string>();
  const finish = () => {
    // Conteo exacto de parones aunque selectEvenly redondee duplicados.
    const removable = saturdays.filter((date) => date !== first && date !== last);
    let index = 0;
    while (skipped.size < skipsNeeded && index < removable.length * 2) {
      skipped.add(removable[Math.floor(index / 2) % removable.length]);
      index += 1;
    }
    while (skipped.size > skipsNeeded) {
      const extra = [...skipped].sort().reverse()[0];
      skipped.delete(extra);
    }
    return saturdays.filter((date) => !skipped.has(date));
  };
  const anchor = (month: number, day: number) =>
    `${month >= 7 ? seasonStartYear : seasonStartYear + 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const anchors = [
    anchor(9, 26),
    anchor(11, 14),
    anchor(12, 26),
    anchor(3, 27),
    anchor(10, 24),
    anchor(1, 30),
    anchor(2, 13),
    anchor(9, 5),
    anchor(12, 5),
    anchor(1, 9),
    anchor(10, 3),
    anchor(11, 28),
    anchor(2, 27),
    anchor(8, 29),
    anchor(3, 6),
  ];

  if (skipsNeeded > 8) {
    // Ligas cortas (26-30 jornadas): parones repartidos de agosto a marzo
    // y tramo final semanal; un parón navideño garantizado.
    const springStart = anchor(4, 1);
    const beforeSpring = saturdays.filter((date) => date < springStart && date !== first);
    const springSkips = Math.min(skipsNeeded, Math.max(0, beforeSpring.length - 1));
    for (const date of selectEvenly(beforeSpring, springSkips)) skipped.add(date);
    const christmas = anchor(12, 26);
    if (![...skipped].some((date) => Math.abs(daysBetween(christmas, date)) <= 7)) {
      const nearest = [...saturdays]
        .filter((date) => date !== first && date !== last)
        .sort(
          (a, b) => Math.abs(daysBetween(christmas, a)) - Math.abs(daysBetween(christmas, b)),
        )[0];
      const removable = [...skipped].sort(
        (a, b) => Math.abs(daysBetween(christmas, b)) - Math.abs(daysBetween(christmas, a)),
      )[0];
      if (nearest && removable && nearest !== removable) {
        skipped.delete(removable);
        skipped.add(nearest);
      }
    }
    if (skipped.size < skipsNeeded) {
      const rest = saturdays.filter(
        (date) => !skipped.has(date) && date !== first && date !== last,
      );
      for (const date of selectEvenly(rest, skipsNeeded - skipped.size)) skipped.add(date);
    }
    return finish();
  }

  for (const minDistance of [21, 14, 7, 0]) {
    for (const target of anchors) {
      if (skipped.size >= skipsNeeded) break;
      const candidate = [...saturdays].sort(
        (a, b) => Math.abs(daysBetween(target, a)) - Math.abs(daysBetween(target, b)),
      )[0];
      if (!candidate || skipped.has(candidate)) continue;
      if (candidate === first || candidate === last) continue;
      if ([...skipped].some((date) => Math.abs(daysBetween(date, candidate)) < minDistance))
        continue;
      skipped.add(candidate);
    }
    if (skipped.size >= skipsNeeded) break;
  }
  while (skipped.size < skipsNeeded) {
    const remaining = saturdays.filter(
      (date) => !skipped.has(date) && date !== first && date !== last,
    );
    const beforeApril = remaining.filter((date) => date < anchor(4, 1));
    const pool = beforeApril.length > 0 ? beforeApril : remaining;
    let best: string | null = null;
    let bestScore = -1;
    for (const candidate of pool) {
      const score = Math.min(
        ...[...skipped, first, last].map((date) => Math.abs(daysBetween(date, candidate))),
      );
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (!best) break;
    skipped.add(best);
  }
  return finish();
}

/**
 * Generate the official dates for league matchdays. Ordinary seasons use
 * weekly Saturdays with real-life breaks (international windows and
 * Christmas), never an April/May break when it can be avoided.
 * 42/46-round seasons insert occasional Tuesdays. When a lower-division
 * club is in Europe, the *whole division's* round dates avoid UEFA weeks;
 * available Tuesday/Saturday slots are used to keep the season within its
 * deadline without making that club play during Europe weeks.
 */
const leagueRoundTargetsCache = new Map<string, string[]>();

export function getLeagueRoundTargetDates(
  leagueId: string,
  totalRounds: number,
  seasonStartYear = 2026,
  hasEuropeanParticipant = false,
): string[] {
  if (!Number.isInteger(totalRounds) || totalRounds <= 0) return [];
  const cacheKey = `${leagueId}|${totalRounds}|${seasonStartYear}|${hasEuropeanParticipant ? 1 : 0}`;
  const cached = leagueRoundTargetsCache.get(cacheKey);
  if (cached) return cached.slice();
  const kickoff = getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday;
  const deadline = getLeagueSchedulingDeadline(leagueId, totalRounds, seasonStartYear);
  // Only a second-tier league with a European participant must reserve the
  // entire UEFA week. First divisions can play on the adjacent weekend when
  // the exact UEFA fixture date and the 72h rest window are protected.
  const skipEuropeanWeeks = hasEuropeanParticipant && getLeagueTier(leagueId) === 2;
  const saturdays: string[] = [];
  const tuesdays: string[] = [];

  for (let cursor = kickoff; cursor <= deadline; cursor = addIsoDays(cursor, 1)) {
    const day = parseDateOnly(cursor).getDay();
    if (day !== 2 && day !== 6) continue;
    if (skipEuropeanWeeks && isEuropeanMatchWeek(cursor, seasonStartYear)) continue;
    if (day === 6) saturdays.push(cursor);
    else tuesdays.push(cursor);
  }

  let selected: string[];
  if (saturdays.length >= totalRounds) {
    selected = selectLeagueSaturdays(saturdays, totalRounds, seasonStartYear);
  } else {
    const extraMidweeks = totalRounds - saturdays.length;
    if (tuesdays.length >= extraMidweeks) {
      selected = [...saturdays, ...selectEvenly(tuesdays, extraMidweeks)].sort();
    } else {
      // Calendario imposible con huecos seguros (p. ej. 46 jornadas con
      // veto UEFA de toda la división): objetivos repartidos uniformemente
      // entre kickoff y deadline. Nunca se lanza: la colocación posterior
      // aplica su escalera de fallback partido a partido.
      const allCandidates = [...saturdays, ...tuesdays].sort();
      if (allCandidates.length >= totalRounds) {
        selected = selectEvenly(allCandidates, totalRounds).sort();
      } else {
        warnOnce(
          `fixture-scheduler:targets:${leagueId}`,
          `[fixture-scheduler] ${leagueId}: sin huecos seguros para ${totalRounds} jornadas antes del ${deadline}; objetivos uniformes y fallback por partido.`,
        );
        const startDay = dayNumberOf(kickoff);
        const endDay = Math.max(dayNumberOf(deadline), startDay + totalRounds - 1);
        selected = Array.from({ length: totalRounds }, (_, index) =>
          isoFromDayNumber(
            totalRounds === 1
              ? startDay
              : Math.round(startDay + (index * (endDay - startDay)) / (totalRounds - 1)),
          ),
        );
      }
    }
  }

  if (selected.length !== totalRounds) {
    // selectLeagueSaturdays/selectEvenly pueden redondear: completar o
    // recortar con el último objetivo +7 días, sin lanzar jamás.
    warnOnce(
      `fixture-scheduler:targets-count:${leagueId}`,
      `[fixture-scheduler] ${leagueId}: objetivos ${selected.length}/${totalRounds}; se completa el calendario sin bloquear.`,
    );
    const completed = selected.slice(0, totalRounds);
    while (completed.length < totalRounds) {
      const last = completed[completed.length - 1] ?? kickoff;
      completed.push(addIsoDays(last, 7));
    }
    selected = completed;
  }
  // Un objetivo con <2 días libres respecto al anterior no bloquea: la
  // colocación real comprueba el descanso partido a partido y aplaza.
  for (let index = 1; index < selected.length; index += 1) {
    if (daysBetween(selected[index - 1], selected[index]) < MIN_REST_DAYS) {
      warnOnce(
        `fixture-scheduler:targets-rest:${leagueId}`,
        `[fixture-scheduler] ${leagueId}: algún objetivo de jornada no respeta los ${MIN_REST_DAYS} días; la colocación aplazará lo necesario.`,
      );
      break;
    }
  }
  leagueRoundTargetsCache.set(cacheKey, selected);
  return selected.slice();
}

function windowForTargetDate(targetDate: string): string[] {
  const weekday = parseDateOnly(targetDate).getDay();
  const offsets = weekday === 2 ? MIDWEEK_WINDOW_OFFSETS : WEEKEND_WINDOW_OFFSETS;
  return offsets.map((offset) => addIsoDays(targetDate, offset));
}

type DateSelectionOptions = {
  leagueId: string;
  seasonStartYear: number;
  deadline: string;
  notBeforeDate: string;
  europeanTeamIds?: ReadonlySet<string>;
};

function teamCanUseDate(teamId: string, dateIso: string, options: DateSelectionOptions): boolean {
  // The user's explicit no-league-in-UEFA-weeks rule is for second divisions
  // that can schedule midweek rounds to compensate. Top-flight clubs must be
  // allowed to use the adjacent weekend when 72h rest is respected; blocking
  // the entire UEFA week made 38-round calendars mathematically over-constrained.
  return !(
    getLeagueTier(options.leagueId) === 2 &&
    Boolean(options.europeanTeamIds?.size) &&
    isEuropeanMatchWeek(dateIso, options.seasonStartYear)
  );
}

function isSafeLeagueDate(
  homeId: string,
  awayId: string,
  dateIso: string,
  nextPlayed: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: DateSelectionOptions,
): boolean {
  if (dateIso < options.notBeforeDate || dateIso > options.deadline) return false;
  if (!teamCanUseDate(homeId, dateIso, options) || !teamCanUseDate(awayId, dateIso, options))
    return false;
  return (
    teamCanPlayWithProtections(homeId, dateIso, nextPlayed, protectedDates) &&
    teamCanPlayWithProtections(awayId, dateIso, nextPlayed, protectedDates)
  );
}

type BestEffortPlacement = {
  homeId: string;
  awayId: string;
  targetDay: number;
  /** Días con partido ya fechado por club (descanso duro). */
  busyDaysByTeam: ReadonlyMap<string, readonly number[]>;
  /**
   * Reservas genéricas (copa/continental potencial) por club: en el
   * peldaño relajado solo vetan con fuerza el día exacto; acercarse a
   * 1-2 días es preferible a derramar a junio (fases densas F3/F4).
   */
  protectedDaysByTeam?: ReadonlyMap<string, readonly number[]>;
  seasonStartYear: number;
  deadlineDay: number;
  notBeforeDay: number;
  /** Veto de semana UEFA para toda la división (2ª con club europeo). */
  europeanWeekVeto: boolean;
  involvesEuropeanTeam: boolean;
  /**
   * Peldaño «ventana ampliada segura»: solo fechas con descanso completo
   * y veto UEFA intacto, aunque pasen del deadline. Devuelve null si no
   * existe ninguna; el peldaño siguiente siempre encuentra fecha.
   */
  safeOnly?: boolean;
};

/**
 * Mejor fecha posible para UN partido (peldaños 2-3 de la escalera).
 * Coste graduado: distancia al objetivo < reserva menor (semana UEFA de
 * la división) < pasar del deadline (ventana ampliada) << romper el
 * descanso de 2 días libres << jugar el mismo día que otro partido.
 * Sin safeOnly siempre devuelve una fecha: la ventana de búsqueda nunca
 * está vacía aunque notBefore supere al deadline.
 */
function bestEffortFixtureDay(placement: BestEffortPlacement): number | null {
  const kickoffDay = dayNumberOf(
    getSeasonCalendarAnchors(placement.seasonStartYear).leagueKickoffSaturday,
  );
  // La ventana ampliada entra en la reserva de playoffs, nunca más allá
  // del cierre doméstico (salvo que el propio deadline ya lo supere):
  // derramar a junio comprimía fases finales y cierre de temporada.
  const domesticEndDay = dayNumberOf(getDomesticSeasonEndDate(placement.seasonStartYear));
  const extendedDeadlineDay = Math.max(
    placement.deadlineDay,
    Math.min(placement.deadlineDay + 28, domesticEndDay),
  );
  const windowStart = Math.max(kickoffDay, placement.notBeforeDay);
  const windowEnd = Math.max(extendedDeadlineDay, placement.targetDay + 14, windowStart);
  const europeanDays = placement.europeanWeekVeto
    ? europeanWeekDayNumbers(placement.seasonStartYear)
    : null;
  const busyHome = placement.busyDaysByTeam.get(placement.homeId) ?? [];
  const busyAway = placement.busyDaysByTeam.get(placement.awayId) ?? [];
  const protectedHome = placement.protectedDaysByTeam?.get(placement.homeId) ?? [];
  const protectedAway = placement.protectedDaysByTeam?.get(placement.awayId) ?? [];
  let bestDay: number | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let day = windowStart; day <= windowEnd; day += 1) {
    let minGap = Number.POSITIVE_INFINITY;
    for (const busy of busyHome) {
      const gap = Math.abs(day - busy);
      if (gap < minGap) minGap = gap;
      if (minGap === 0) break;
    }
    if (minGap !== 0) {
      for (const busy of busyAway) {
        const gap = Math.abs(day - busy);
        if (gap < minGap) minGap = gap;
        if (minGap === 0) break;
      }
    }
    let minProtectedGap = Number.POSITIVE_INFINITY;
    for (const reserved of protectedHome) {
      const gap = Math.abs(day - reserved);
      if (gap < minProtectedGap) minProtectedGap = gap;
      if (minProtectedGap === 0) break;
    }
    if (minProtectedGap !== 0) {
      for (const reserved of protectedAway) {
        const gap = Math.abs(day - reserved);
        if (gap < minProtectedGap) minProtectedGap = gap;
        if (minProtectedGap === 0) break;
      }
    }
    const inEuropeanWeek = europeanDays?.has(day) ?? false;
    if (
      placement.safeOnly &&
      (minGap < MIN_REST_DAYS || minProtectedGap < MIN_REST_DAYS || inEuropeanWeek)
    )
      continue;
    const distance = day - placement.targetDay;
    const weekday = weekdayOfDayNumber(day);
    const weekdayCost =
      weekday === 6 || weekday === 0
        ? 0
        : weekday === 2 || weekday === 3
          ? 4
          : weekday === 5 || weekday === 1
            ? 8
            : 14;
    let cost = Math.abs(distance) * 3 + (distance < 0 ? -distance * 2 : 0) + weekdayCost;
    if (inEuropeanWeek) cost += placement.involvesEuropeanTeam ? 260 : 180;
    if (day > placement.deadlineDay) cost += 1500 + (day - placement.deadlineDay) * 25;
    if (minGap === 0) cost += 100_000;
    else if (minGap === 1) cost += 30_000;
    else if (minGap === 2) cost += 8_000;
    if (minProtectedGap === 0) cost += 8_000;
    else if (minProtectedGap === 1) cost += 1_200;
    else if (minProtectedGap === 2) cost += 400;
    if (cost < bestCost) {
      bestCost = cost;
      bestDay = day;
    }
  }
  return bestDay;
}

/**
 * Search a safe Tue/Wed/Fri/Sat/Sun around the target within the competition's
 * hard deadline. A forward-only overflow can cascade: one postponed fixture
 * is pushed into the following round, which then pushes the next round, until
 * the final fixture has no room left before the deadline. Search both sides
 * while respecting the already reserved next match for each club.
 */
/** Peldaños 2-3 para el algoritmo legacy: ventana ampliada, luego mejor fecha. */
function legacyBestEffortDate(
  homeId: string,
  awayId: string,
  preferredIso: string,
  anchorPlayed: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: DateSelectionOptions,
): string {
  const busyDaysByTeam = new Map<string, number[]>();
  const protectedDaysByTeam = new Map<string, number[]>();
  for (const teamId of [homeId, awayId]) {
    const anchor = anchorPlayed.get(teamId);
    busyDaysByTeam.set(teamId, anchor ? [dayNumberOf(anchor)] : []);
    protectedDaysByTeam.set(
      teamId,
      [...(protectedDates?.get(teamId) ?? [])].map(dayNumberOf),
    );
  }
  const placement: BestEffortPlacement = {
    homeId,
    awayId,
    targetDay: dayNumberOf(preferredIso),
    busyDaysByTeam,
    protectedDaysByTeam,
    seasonStartYear: options.seasonStartYear,
    deadlineDay: dayNumberOf(options.deadline),
    notBeforeDay: dayNumberOf(options.notBeforeDate),
    europeanWeekVeto:
      getLeagueTier(options.leagueId) === 2 && Boolean(options.europeanTeamIds?.size),
    involvesEuropeanTeam: Boolean(
      options.europeanTeamIds?.has(homeId) || options.europeanTeamIds?.has(awayId),
    ),
  };
  const day =
    bestEffortFixtureDay({ ...placement, safeOnly: true }) ??
    bestEffortFixtureDay(placement) ??
    placement.targetDay;
  warnOnce(
    `fixture-scheduler:best-effort:${options.leagueId}`,
    `[fixture-scheduler] ${options.leagueId}: sin fecha segura antes del ${options.deadline} para ${homeId} - ${awayId}; se usa la mejor fecha posible (${isoFromDayNumber(day)}) sin bloquear el calendario.`,
  );
  return isoFromDayNumber(day);
}

function findSafeSpillDate(
  homeId: string,
  awayId: string,
  startIso: string,
  nextPlayed: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: DateSelectionOptions,
): string {
  const kickoff = getSeasonCalendarAnchors(options.seasonStartYear).leagueKickoffSaturday;
  const anchor = startIso < kickoff ? kickoff : startIso;
  const maxDistance = Math.max(
    Math.abs(daysBetween(kickoff, anchor)),
    Math.abs(daysBetween(anchor, options.deadline)),
  );

  for (let distance = 0; distance <= maxDistance; distance += 1) {
    // Prefer the earlier date at equal distance. Later rounds are already
    // reserved, so this fills gaps without pushing the calendar tail forward.
    const candidates =
      distance === 0 ? [anchor] : [addIsoDays(anchor, -distance), addIsoDays(anchor, distance)];
    for (const cursor of candidates) {
      if (cursor < kickoff || cursor > options.deadline) continue;
      if (!MATCHDAY_FALLBACK_WEEKDAYS.has(parseDateOnly(cursor).getDay())) continue;
      if (isSafeLeagueDate(homeId, awayId, cursor, nextPlayed, protectedDates, options))
        return cursor;
    }
  }
  return legacyBestEffortDate(homeId, awayId, startIso, nextPlayed, protectedDates, options);
}

function chooseFixtureDate(
  homeId: string,
  awayId: string,
  preferredIso: string,
  candidates: string[],
  nextPlayed: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: DateSelectionOptions,
): string {
  const viable = candidates
    .filter((candidate) => candidate <= options.deadline)
    .sort(
      (a, b) => Math.abs(daysBetween(preferredIso, a)) - Math.abs(daysBetween(preferredIso, b)),
    );
  for (const candidate of viable) {
    if (isSafeLeagueDate(homeId, awayId, candidate, nextPlayed, protectedDates, options))
      return candidate;
  }
  return findSafeSpillDate(homeId, awayId, preferredIso, nextPlayed, protectedDates, options);
}

function isSafeLeagueDateForward(
  homeId: string,
  awayId: string,
  dateIso: string,
  prevPlayed: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: DateSelectionOptions,
): boolean {
  if (dateIso < options.notBeforeDate || dateIso > options.deadline) return false;
  if (!teamCanUseDate(homeId, dateIso, options) || !teamCanUseDate(awayId, dateIso, options))
    return false;
  for (const teamId of [homeId, awayId]) {
    const prev = prevPlayed.get(teamId);
    if (prev && daysBetween(prev, dateIso) < MIN_REST_DAYS) return false;
    const specialDates = protectedDates?.get(teamId);
    if (specialDates) {
      for (const specialDate of specialDates) {
        if (Math.abs(daysBetween(specialDate, dateIso)) < MIN_REST_DAYS) return false;
      }
    }
  }
  return true;
}

function chooseFixtureDateForward(
  homeId: string,
  awayId: string,
  preferredIso: string,
  candidates: string[],
  prevPlayed: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: DateSelectionOptions,
): string {
  const viable = candidates
    .filter((candidate) => candidate <= options.deadline)
    .sort(
      (a, b) => Math.abs(daysBetween(preferredIso, a)) - Math.abs(daysBetween(preferredIso, b)),
    );
  for (const candidate of viable) {
    if (isSafeLeagueDateForward(homeId, awayId, candidate, prevPlayed, protectedDates, options))
      return candidate;
  }
  // Spill preferring later dates: an early spill would collide with the
  // previous round that is already fixed in the forward pass.
  const kickoff = getSeasonCalendarAnchors(options.seasonStartYear).leagueKickoffSaturday;
  const anchor = preferredIso < kickoff ? kickoff : preferredIso;
  const maxDistance = Math.max(
    Math.abs(daysBetween(kickoff, anchor)),
    Math.abs(daysBetween(anchor, options.deadline)),
  );
  for (let distance = 0; distance <= maxDistance; distance += 1) {
    const spill =
      distance === 0 ? [anchor] : [addIsoDays(anchor, distance), addIsoDays(anchor, -distance)];
    for (const cursor of spill) {
      if (cursor < kickoff || cursor > options.deadline) continue;
      if (!MATCHDAY_FALLBACK_WEEKDAYS.has(parseDateOnly(cursor).getDay())) continue;
      if (isSafeLeagueDateForward(homeId, awayId, cursor, prevPlayed, protectedDates, options))
        return cursor;
    }
  }
  return legacyBestEffortDate(homeId, awayId, preferredIso, prevPlayed, protectedDates, options);
}

function dateSelectionOptions(
  leagueId: string,
  totalRounds: number,
  seasonStartYear: number,
  options: SeasonCalendarOptions,
  raw?: readonly { homeId?: string; awayId?: string }[],
): DateSelectionOptions {
  const europeanTeamIds = new Set(options.europeanTeamIds ?? []);
  const hasEuropeanParticipant =
    raw?.some(
      (fixture) =>
        europeanTeamIds.has(String(fixture.homeId)) || europeanTeamIds.has(String(fixture.awayId)),
    ) ?? false;
  return {
    leagueId,
    seasonStartYear,
    deadline: getLeagueSchedulingDeadline(leagueId, totalRounds, seasonStartYear),
    notBeforeDate:
      options.notBeforeDate ?? getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday,
    europeanTeamIds: hasEuropeanParticipant ? europeanTeamIds : undefined,
  };
}

type RawLikeFixture = { id: string; matchday: number; homeId: string; awayId: string };

/**
 * Ritmo real de liga (corrección 16-12, abril con un solo partido):
 *
 * Antes, un partido cuya ventana de fin de semana estaba bloqueada por
 * reservas (Europa martes/jueves, copa, supercopa) se derramaba sin límite
 * buscando la fecha segura más cercana, prefiriendo hacia atrás. Ese
 * derrame comprimía diciembre/enero (partidos cada 3 días) y vaciaba
 * febrero/abril, y a través de los rivales arrastraba a media liga
 * (Atlético: 6 partidos de liga en diciembre, 1 en febrero, hueco de
 * 42 días; Villarreal: abril con 1).
 *
 * Ahora cada jornada se juega en su fin de semana (vie-lun) o entre semana
 * (mar-jue para jornadas de martes) y SOLO el partido bloqueado se aplaza,
 * como en la vida real, a un entre semana libre cercano, sin mover el
 * resto de jornadas ni a los rivales. El descanso mínimo de 2 días libres
 * se comprueba contra reservas y contra todos los partidos ya fechados
 * de ambos clubes, así que un aplazado puede caer después de la jornada
 * siguiente sin pegar partidos.
 */
function scheduleRoundsWithPostponements(
  raw: RawLikeFixture[],
  protectedDates: Map<string, Set<string>> | undefined,
  options: SeasonCalendarOptions,
  leagueId: string,
  totalRounds: number,
  fixedDates?: Map<string, string[]>,
): Map<string, string> {
  const seasonStartYear = options.seasonStartYear ?? 2026;
  const selection = dateSelectionOptions(leagueId, totalRounds, seasonStartYear, options, raw);
  // Aritmética en días enteros: el programador se ejecuta para las 47
  // ligas al crear partida / rollover / migración y las fechas ISO con
  // parseo en cada comprobación lo hacían demasiado lento.
  const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
  const isoFromDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
  const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;
  const kickoff = dayNumber(getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday);
  const deadline = dayNumber(selection.deadline);
  const notBefore = dayNumber(selection.notBeforeDate);
  const roundTargets = getLeagueRoundTargetDates(
    leagueId,
    totalRounds,
    seasonStartYear,
    Boolean(selection.europeanTeamIds?.size),
  ).map(dayNumber);
  const byMatchday = new Map<number, RawLikeFixture[]>();
  for (const fixture of raw) {
    const list = byMatchday.get(fixture.matchday) ?? [];
    list.push(fixture);
    byMatchday.set(fixture.matchday, list);
  }
  // Jornadas ya vencidas en una partida antigua: se reprograman desde hoy
  // con ritmo semanal, no todas el mismo fin de semana.
  const effectiveTarget = new Map<number, number>();
  let overdueCount = 0;
  for (const matchday of [...byMatchday.keys()].sort((a, b) => a - b)) {
    const target = roundTargets[matchday - 1] ?? kickoff + (matchday - 1) * 7;
    if (target < notBefore) {
      effectiveTarget.set(matchday, notBefore + overdueCount * 7);
      overdueCount += 1;
    } else {
      effectiveTarget.set(matchday, target);
    }
  }

  const dates = new Map<string, number>();
  const protectedDays = new Map<string, number[]>();
  // Fechas vetadas por club (reserva o partido ya fechado ±2 días) con
  // contador, para que la comprobación de descanso sea O(1) en el
  // backtracking de aplazados.
  const blocked = new Map<string, Map<number, number>>();
  const blockAround = (teamId: string, day: number, delta: number) => {
    const map = blocked.get(teamId) ?? new Map<number, number>();
    for (let offset = -(MIN_REST_DAYS - 1); offset <= MIN_REST_DAYS - 1; offset += 1) {
      map.set(day + offset, (map.get(day + offset) ?? 0) + delta);
    }
    blocked.set(teamId, map);
  };
  for (const [teamId, reserved] of protectedDates ?? []) {
    const days = [...reserved].map(dayNumber);
    protectedDays.set(teamId, days);
    for (const day of days) blockAround(teamId, day, 1);
  }
  for (const [teamId, list] of fixedDates ?? []) {
    for (const date of list) blockAround(teamId, dayNumber(date), 1);
  }
  const secondTierEuropean =
    getLeagueTier(leagueId) === 2 && Boolean(selection.europeanTeamIds?.size);
  const europeanDays = secondTierEuropean ? europeanWeekDayNumbers(seasonStartYear) : null;
  const isSafe = (fixture: RawLikeFixture, day: number): boolean => {
    if (day < notBefore || day > deadline || day < kickoff) return false;
    if (europeanDays?.has(day)) return false;
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      if ((blocked.get(teamId)?.get(day) ?? 0) > 0) return false;
    }
    return true;
  };
  const put = (fixture: RawLikeFixture, day: number) => {
    dates.set(fixture.id, day);
    blockAround(fixture.homeId, day, 1);
    blockAround(fixture.awayId, day, 1);
  };
  const unput = (fixture: RawLikeFixture, day: number) => {
    dates.delete(fixture.id);
    blockAround(fixture.homeId, day, -1);
    blockAround(fixture.awayId, day, -1);
  };

  type Deferred = { fixture: RawLikeFixture; target: number };
  const deferred: Deferred[] = [];
  // Hacia atrás: el cierre de temporada queda reservado primero y un
  // aplazado de primavera no empuja la última jornada fuera de plazo.
  for (const matchday of [...byMatchday.keys()].sort((a, b) => b - a)) {
    const target = effectiveTarget.get(matchday)!;
    const ordered = seededShuffle(
      byMatchday.get(matchday)!,
      scopedCalendarSeed(options.seed, seasonStartYear, `league-date-slots:${leagueId}:${matchday}`),
    ).sort((a, b) => {
      const score = (fixture: RawLikeFixture) =>
        [fixture.homeId, fixture.awayId].reduce(
          (sum, teamId) =>
            sum +
            (protectedDays.get(teamId) ?? []).filter((day) => Math.abs(day - target) <= 7).length,
          0,
        );
      return score(b) - score(a);
    });
    const weekday = weekdayOf(target);
    const offsets =
      weekday === 2 ? [0, 1, -1, 2] : weekday === 6 ? [0, 1, -1, 2] : [0, 1, -1, 2, -2];
    for (const fixture of ordered) {
      let chosen: number | null = null;
      for (const offset of offsets) {
        const candidate = target + offset;
        if (isSafe(fixture, candidate)) {
          chosen = candidate;
          break;
        }
      }
      if (chosen !== null) put(fixture, chosen);
      else deferred.push({ fixture, target });
    }
  }

  const teamMonthCounts = new Map<string, number>();
  const countMonth = (teamId: string, day: number) => {
    const key = `${teamId}|${isoFromDay(day).slice(0, 7)}`;
    teamMonthCounts.set(key, (teamMonthCounts.get(key) ?? 0) + 1);
  };
  for (const fixture of raw) {
    const day = dates.get(fixture.id);
    if (day === undefined) continue;
    countMonth(fixture.homeId, day);
    countMonth(fixture.awayId, day);
  }
  for (const [teamId, list] of fixedDates ?? []) {
    for (const date of list) countMonth(teamId, dayNumber(date));
  }
  const candidatesFor = ({ fixture, target }: Deferred) => {
    const list: { day: number; cost: number }[] = [];
    for (let offset = -10; offset <= 70; offset += 1) {
      const day = target + offset;
      if (day < notBefore || day > deadline || day < kickoff) continue;
      const weekday = weekdayOf(day);
      const weekdayCost =
        weekday === 2 || weekday === 3
          ? 0
          : weekday === 1 || weekday === 5
            ? 2
            : weekday === 4
              ? 4
              : 6;
      const month = isoFromDay(day).slice(0, 7);
      const monthLoad = Math.max(
        teamMonthCounts.get(`${fixture.homeId}|${month}`) ?? 0,
        teamMonthCounts.get(`${fixture.awayId}|${month}`) ?? 0,
      );
      const cost =
        Math.abs(offset) +
        (offset < 0 ? 80 + Math.abs(offset) : 0) +
        (Math.abs(offset) > 7 ? 20 : 0) +
        (Math.abs(offset) > 21 ? 30 : 0) +
        (monthLoad >= 5 ? 18 : monthLoad >= 4 ? 8 : 0) +
        weekdayCost;
      list.push({ day, cost });
    }
    return list.sort((a, b) => a.cost - b.cost || a.day - b.day);
  };

  // Colocación de aplazados con backtracking (MRV): cada uno busca el
  // entre semana libre más cercano sin quitarle el hueco a otro aplazado.
  // Si no cabe, se libera también la jornada vecina de los clubes
  // implicados (p. ej. última jornada bloqueada por finales continentales)
  // y se reintenta; el llamador conserva el algoritmo anterior como red
  // de seguridad si ni así hubiera hueco legal.
  // Foto del estado seguro antes del backtracking: la expansión descoloca
  // jornadas vecinas y, si ni así cabe, hay que restaurar los partidos ya
  // bien fechados antes de aplicar los peldaños de fallback (antes se
  // perdían y se lanzaba con el calendario a medias).
  const safeDatesSnapshot = new Map(dates);
  let pool = deferred;
  for (let expansion = 0; expansion <= 3; expansion += 1) {
    const items = pool.map((item) => ({ ...item, candidates: candidatesFor(item) }));
    let nodes = 0;
    // Presupuesto de nodos decreciente con el tamaño del pool: con decenas
    // de aplazados el MRV escanea pool×candidatos por nodo y quemaba
    // cientos de ms en un calendario estructuralmente imposible.
    const nodeBudget = pool.length > 24 ? 3_000 : 20_000;
    const solve = (remaining: typeof items): boolean => {
      if (remaining.length === 0) return true;
      if (++nodes > nodeBudget) return false;
      let bestIndex = -1;
      let bestOptions: { day: number; cost: number }[] | null = null;
      for (let index = 0; index < remaining.length; index += 1) {
        const optionsForItem = remaining[index].candidates.filter((candidate) =>
          isSafe(remaining[index].fixture, candidate.day),
        );
        if (optionsForItem.length === 0) return false;
        if (!bestOptions || optionsForItem.length < bestOptions.length) {
          bestIndex = index;
          bestOptions = optionsForItem;
          if (optionsForItem.length <= 2) break;
        }
      }
      const item = remaining[bestIndex];
      const rest = remaining.filter((_, index) => index !== bestIndex);
      for (const candidate of bestOptions!.slice(0, 40)) {
        put(item.fixture, candidate.day);
        if (solve(rest)) return true;
        unput(item.fixture, candidate.day);
        if (nodes > nodeBudget) return false;
      }
      return false;
    };
    if (solve(items)) {
      return new Map([...dates].map(([id, day]) => [id, isoFromDay(day)]));
    }
    if (expansion === 3) break;
    const poolIds = new Set(pool.map((item) => item.fixture.id));
    const involvedTeams = new Set(pool.flatMap((item) => [item.fixture.homeId, item.fixture.awayId]));
    const involvedMatchdays = new Set(pool.map((item) => item.fixture.matchday));
    const expanded = [...pool];
    for (const fixture of raw) {
      if (poolIds.has(fixture.id) || !dates.has(fixture.id)) continue;
      const adjacent =
        involvedMatchdays.has(fixture.matchday - 1) ||
        involvedMatchdays.has(fixture.matchday + 1) ||
        involvedMatchdays.has(fixture.matchday);
      if (!adjacent) continue;
      if (!involvedTeams.has(fixture.homeId) && !involvedTeams.has(fixture.awayId)) continue;
      unput(fixture, dates.get(fixture.id)!);
      expanded.push({
        fixture,
        target: effectiveTarget.get(fixture.matchday) ?? kickoff,
      });
    }
    if (expanded.length === pool.length || expanded.length > 40) break;
    pool = expanded;
  }
  // Peldaños 2-3: restaurar lo bien fechado y colocar SOLO los aplazados.
  // Primero ventana ampliada segura (descanso + veto UEFA intactos, hasta
  // deadline+28); si algún partido ni así cabe, mejor fecha posible por
  // partido relajando la reserva menor y, en último extremo, el descanso
  // de forma graduada. Nunca se lanza: siempre sale una fecha por fixture.
  dates.clear();
  for (const [id, day] of safeDatesSnapshot) dates.set(id, day);
  const busyDaysByTeam = new Map<string, number[]>();
  const addBusyDay = (teamId: string, day: number) => {
    const list = busyDaysByTeam.get(teamId) ?? [];
    list.push(day);
    busyDaysByTeam.set(teamId, list);
  };
  for (const [teamId, list] of fixedDates ?? [])
    for (const date of list) addBusyDay(teamId, dayNumber(date));
  for (const fixture of raw) {
    const day = dates.get(fixture.id);
    if (day === undefined) continue;
    addBusyDay(fixture.homeId, day);
    addBusyDay(fixture.awayId, day);
  }
  const orderedDeferred = [...deferred].sort(
    (a, b) => a.target - b.target || a.fixture.id.localeCompare(b.fixture.id),
  );
  const placeDeferred = (safeOnly: boolean): Map<string, number> | null => {
    const busy = new Map([...busyDaysByTeam].map(([teamId, days]) => [teamId, [...days]]));
    const placed = new Map<string, number>();
    for (const { fixture, target } of orderedDeferred) {
      const day = bestEffortFixtureDay({
        homeId: fixture.homeId,
        awayId: fixture.awayId,
        targetDay: target,
        busyDaysByTeam: busy,
        protectedDaysByTeam: protectedDays,
        seasonStartYear,
        deadlineDay: deadline,
        notBeforeDay: notBefore,
        europeanWeekVeto: secondTierEuropean,
        involvesEuropeanTeam: Boolean(
          selection.europeanTeamIds?.has(fixture.homeId) ||
            selection.europeanTeamIds?.has(fixture.awayId),
        ),
        safeOnly,
      });
      if (day === null) return null;
      placed.set(fixture.id, day);
      for (const teamId of [fixture.homeId, fixture.awayId]) {
        const list = busy.get(teamId) ?? [];
        list.push(day);
        busy.set(teamId, list);
      }
    }
    return placed;
  };
  const extendedPlaced = placeDeferred(true);
  const extendedSpill = extendedPlaced
    ? [...extendedPlaced.values()].filter((day) => day > deadline)
    : [];
  const extendedIsMinor =
    extendedPlaced !== null &&
    extendedSpill.length <= Math.max(6, Math.floor(orderedDeferred.length / 4)) &&
    extendedSpill.every((day) => day <= deadline + 14);
  const fallbackPlaced =
    (extendedIsMinor ? extendedPlaced : null) ??
    placeDeferred(false) ??
    extendedPlaced ??
    new Map<string, number>();
  for (const { fixture, target } of orderedDeferred) {
    dates.set(fixture.id, fallbackPlaced.get(fixture.id) ?? target);
  }
  warnOnce(
    `fixture-scheduler:deferred-fallback:${leagueId}`,
    `[fixture-scheduler] ${leagueId}: ${orderedDeferred.length} partidos sin hueco seguro antes del ${selection.deadline}; colocados con ventana ampliada/mejor fecha posible sin bloquear el calendario.`,
  );
  return new Map([...dates].map(([id, day]) => [id, isoFromDay(day)]));
}

/**
 * Re-date an existing schedule while retaining played results and fixture IDs.
 * Unplayed fixtures follow the new season-wide matchday calendar. Completed
 * fixtures are fixed reservations and are never modified.
 */
function legacyRescheduleLeagueAroundSpecialFixtures(
  fixtures: ScheduleFixture[],
  protectedDates?: Map<string, Set<string>>,
  options: SeasonCalendarOptions = {},
): ScheduleFixture[] {
  if (fixtures.length === 0) return fixtures;

  const next = fixtures.map((fixture) => ({ ...fixture }));
  const fixedDates = new Map<string, Set<string>>();
  for (const [teamId, dates] of protectedDates ?? []) fixedDates.set(teamId, new Set(dates));
  for (const fixture of next.filter((fixture) => fixture.isPlayed)) {
    for (const teamId of [fixture.homeTeam, fixture.awayTeam]) {
      const dates = fixedDates.get(teamId) ?? new Set<string>();
      dates.add(fixture.date);
      fixedDates.set(teamId, dates);
    }
  }

  const byMatchday = new Map<number, ScheduleFixture[]>();
  for (const fixture of next.filter((fixture) => !fixture.isPlayed)) {
    const list = byMatchday.get(Number(fixture.matchday)) ?? [];
    list.push(fixture);
    byMatchday.set(Number(fixture.matchday), list);
  }

  const seasonStartYear = options.seasonStartYear ?? 2026;
  const leagueScope = next[0]?.id.match(/^(.*)-r\d+-/)?.[1] ?? "league";
  const totalRounds = Math.max(
    1,
    ...next.map((fixture) => Number(fixture.matchday) || 0),
    options.plannedTotalRounds ?? 0,
  );
  const allRaw = next.map((fixture) => ({ homeId: fixture.homeTeam, awayId: fixture.awayTeam }));
  const selection = dateSelectionOptions(
    leagueScope,
    totalRounds,
    seasonStartYear,
    options,
    allRaw,
  );
  const roundTargets = getLeagueRoundTargetDates(
    leagueScope,
    totalRounds,
    seasonStartYear,
    Boolean(selection.europeanTeamIds?.size),
  );
  const notBeforeDate =
    options.notBeforeDate ?? getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday;
  // Schedule from the final round backwards. This gives every earlier round
  // an already-reserved next match and prevents late spill dates from cascading
  // into the final weeks of the season.
  const nextPlayed = new Map<string, string>();

  const originalDates = new Map(next.map((fixture) => [fixture.id, fixture.date]));
  try {
    for (const matchday of [...byMatchday.keys()].sort((a, b) => b - a)) {
      const matches = byMatchday.get(matchday)!;
      const ordered = seededShuffle(
        matches,
        scopedCalendarSeed(
          options.seed,
          seasonStartYear,
          `league-date-slots:${leagueScope}:${matchday}`,
        ),
      );
      const target =
        roundTargets[matchday - 1] ??
        addDaysToIso(
          getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday,
          (matchday - 1) * 7,
        );
      const preferred = target < notBeforeDate ? notBeforeDate : target;
      const candidates = windowForTargetDate(preferred).filter((date) => date >= notBeforeDate);

      for (const fixture of ordered) {
        const date = chooseFixtureDate(
          fixture.homeTeam,
          fixture.awayTeam,
          preferred,
          candidates,
          nextPlayed,
          fixedDates,
          selection,
        );
        fixture.date = date;
        nextPlayed.set(fixture.homeTeam, date);
        nextPlayed.set(fixture.awayTeam, date);
      }
    }
    return next;
  } catch {
    // Same corner as assignFixtureDates: retry forwards from played dates.
    for (const fixture of next) fixture.date = originalDates.get(fixture.id) ?? fixture.date;
    const prevPlayed = new Map<string, string>();
    for (const fixture of next.filter((item) => item.isPlayed && item.date)) {
      for (const teamId of [fixture.homeTeam, fixture.awayTeam]) {
        const prev = prevPlayed.get(teamId);
        if (!prev || fixture.date > prev) prevPlayed.set(teamId, fixture.date);
      }
    }
    for (const matchday of [...byMatchday.keys()].sort((a, b) => a - b)) {
      const matches = byMatchday.get(matchday)!;
      const ordered = seededShuffle(
        matches,
        scopedCalendarSeed(
          options.seed,
          seasonStartYear,
          `league-date-slots:${leagueScope}:${matchday}`,
        ),
      );
      const target =
        roundTargets[matchday - 1] ??
        addDaysToIso(
          getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday,
          (matchday - 1) * 7,
        );
      const preferred = target < notBeforeDate ? notBeforeDate : target;
      const candidates = windowForTargetDate(preferred).filter((date) => date >= notBeforeDate);
      for (const fixture of ordered) {
        const date = chooseFixtureDateForward(
          fixture.homeTeam,
          fixture.awayTeam,
          preferred,
          candidates,
          prevPlayed,
          fixedDates,
          selection,
        );
        fixture.date = date;
        prevPlayed.set(fixture.homeTeam, date);
        prevPlayed.set(fixture.awayTeam, date);
      }
    }
    return next;
  }
}

/** Algoritmo anterior (derrame sin límite), solo como red de seguridad. */
function legacyAssignFixtureDates(
  raw: (Pick<Fixture, "id" | "matchday" | "homeId" | "awayId"> & { league?: string })[],
  protectedDates?: Map<string, Set<string>>,
  options: SeasonCalendarOptions = {},
): Map<string, string> {
  const byMatchday = new Map<number, typeof raw>();
  for (const fixture of raw) {
    const list = byMatchday.get(fixture.matchday) ?? [];
    list.push(fixture);
    byMatchday.set(fixture.matchday, list);
  }

  const dates = new Map<string, string>();
  // Work backwards so future rounds constrain each placement. A forward-only
  // greedy pass can push an early fixture past several later rounds and leave
  // the last matchday impossible to schedule.
  const nextPlayed = new Map<string, string>();
  const matchdays = [...byMatchday.keys()].sort((a, b) => b - a);
  const leagueId = leagueIdFromFixtures(raw);
  const totalRounds = Math.max(1, ...matchdays, options.plannedTotalRounds ?? 0);
  const seasonStartYear = options.seasonStartYear ?? 2026;
  const selection = dateSelectionOptions(leagueId, totalRounds, seasonStartYear, options, raw);
  const roundTargets = getLeagueRoundTargetDates(
    leagueId,
    totalRounds,
    seasonStartYear,
    Boolean(selection.europeanTeamIds?.size),
  );

  try {
    for (const matchday of matchdays) {
      const shuffledMatches = seededShuffle(
        byMatchday.get(matchday)!,
        scopedCalendarSeed(
          options.seed,
          seasonStartYear,
          `league-date-slots:${leagueId}:${matchday}`,
        ),
      );
      const preferred = roundTargets[matchday - 1] ?? matchdayFriday(matchday, seasonStartYear);
      const candidates = windowForTargetDate(preferred);

      for (const fixture of shuffledMatches) {
        const date = chooseFixtureDate(
          fixture.homeId,
          fixture.awayId,
          preferred,
          candidates,
          nextPlayed,
          protectedDates,
          selection,
        );
        nextPlayed.set(fixture.homeId, date);
        nextPlayed.set(fixture.awayId, date);
        dates.set(fixture.id, date);
      }
    }
    return dates;
  } catch {
    // Backwards greedy can paint itself into a corner at the season start
    // (e.g. Thu qualifying -> Sun league -> Tue league leaves <2 free days,
    // while Sun/Wed/Sat works). Retry forwards, which sees the previous
    // round and picks the Wednesday.
    dates.clear();
    const prevPlayed = new Map<string, string>();
    for (const matchday of [...matchdays].sort((a, b) => a - b)) {
      const shuffledMatches = seededShuffle(
        byMatchday.get(matchday)!,
        scopedCalendarSeed(
          options.seed,
          seasonStartYear,
          `league-date-slots:${leagueId}:${matchday}`,
        ),
      );
      const preferred = roundTargets[matchday - 1] ?? matchdayFriday(matchday, seasonStartYear);
      const candidates = windowForTargetDate(preferred);
      for (const fixture of shuffledMatches) {
        const date = chooseFixtureDateForward(
          fixture.homeId,
          fixture.awayId,
          preferred,
          candidates,
          prevPlayed,
          protectedDates,
          selection,
        );
        prevPlayed.set(fixture.homeId, date);
        prevPlayed.set(fixture.awayId, date);
        dates.set(fixture.id, date);
      }
    }
    return dates;
  }
}


/**
 * Puntuación de violaciones duras de un calendario (deadline, descanso,
 * reservas). Si el peldaño de fallback del programador principal deja
 * alguna, se compara con el algoritmo legacy y se queda el mejor: hay
 * ligas (p. ej. ligabetplay) donde el greedy principal no encuentra el
 * hueco seguro que el derrame legacy sí encuentra.
 */
function assignmentViolationScore(
  raw: (Pick<Fixture, "id" | "matchday" | "homeId" | "awayId"> & { league?: string })[],
  dates: Map<string, string>,
  protectedDates: Map<string, Set<string>> | undefined,
  options: SeasonCalendarOptions,
  leagueId: string,
  totalRounds: number,
): number {
  const seasonStartYear = options.seasonStartYear ?? 2026;
  const deadlineDay = dayNumberOf(
    getLeagueSchedulingDeadline(leagueId, totalRounds, seasonStartYear),
  );
  let score = 0;
  const byTeam = new Map<string, number[]>();
  for (const fixture of raw) {
    const date = dates.get(fixture.id);
    if (!date) {
      score += 1000;
      continue;
    }
    const day = dayNumberOf(date);
    if (day > deadlineDay) score += 10 + (day - deadlineDay);
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      const list = byTeam.get(teamId) ?? [];
      list.push(day);
      byTeam.set(teamId, list);
      for (const reserved of protectedDates?.get(teamId) ?? []) {
        if (Math.abs(day - dayNumberOf(reserved)) < MIN_REST_DAYS) score += 100;
      }
    }
  }
  for (const list of byTeam.values()) {
    list.sort((a, b) => a - b);
    for (let i = 1; i < list.length; i += 1) {
      const gap = list[i] - list[i - 1];
      if (gap === 0) score += 1000;
      else if (gap < MIN_REST_DAYS) score += 100;
    }
  }
  return score;
}

/**
 * Último peldaño: ancla semanal por jornada. No puede fallar ni con
 * datos corruptos (año/jornada inválidos se sanean) y garantiza una
 * fecha ISO por fixture.
 */
function anchoredFixtureDates(
  raw: (Pick<Fixture, "id" | "matchday" | "homeId" | "awayId"> & { league?: string })[],
  options: SeasonCalendarOptions,
): Map<string, string> {
  const year =
    Number.isInteger(options.seasonStartYear) && Number(options.seasonStartYear) >= 1900
      ? Number(options.seasonStartYear)
      : 2026;
  let kickoffDay: number;
  try {
    kickoffDay = dayNumberOf(getSeasonCalendarAnchors(year).leagueKickoffSaturday);
  } catch {
    kickoffDay = dayNumberOf(`${year}-08-15`);
  }
  const notBeforeDay =
    options.notBeforeDate && /^\d{4}-\d{2}-\d{2}$/.test(options.notBeforeDate)
      ? dayNumberOf(options.notBeforeDate)
      : kickoffDay;
  const dates = new Map<string, string>();
  for (const fixture of raw) {
    const matchday =
      Number.isInteger(fixture.matchday) && fixture.matchday > 0 ? fixture.matchday : 1;
    dates.set(
      fixture.id,
      isoFromDayNumber(Math.max(notBeforeDay, kickoffDay + (matchday - 1) * 7)),
    );
  }
  return dates;
}

/**
 * Assign realistic dates to every official league matchday.
 * GARANTÍA: nunca lanza (ver escalera al principio del fichero); siempre
 * devuelve una fecha por fixture. `disableForwardFallback` queda como
 * opción heredada sin efecto: las fases densas reciben la mejor fecha
 * posible del propio programador en vez de un error para el llamador.
 */
export function assignFixtureDates(
  raw: (Pick<Fixture, "id" | "matchday" | "homeId" | "awayId"> & { league?: string })[],
  protectedDates?: Map<string, Set<string>>,
  options: SeasonCalendarOptions = {},
): Map<string, string> {
  if (!Array.isArray(raw) || raw.length === 0) return new Map();
  const leagueId = leagueIdFromFixtures(raw);
  const totalRounds = Math.max(
    1,
    ...raw.map((fixture) => (Number.isInteger(fixture.matchday) ? fixture.matchday : 1)),
    options.plannedTotalRounds ?? 0,
  );
  let dates: Map<string, string> | null = null;
  try {
    dates = scheduleRoundsWithPostponements(raw, protectedDates, options, leagueId, totalRounds);
    const primaryScore = assignmentViolationScore(
      raw,
      dates,
      protectedDates,
      options,
      leagueId,
      totalRounds,
    );
    if (primaryScore > 0) {
      try {
        const legacyDates = legacyAssignFixtureDates(raw, protectedDates, options);
        const legacyScore = assignmentViolationScore(
          raw,
          legacyDates,
          protectedDates,
          options,
          leagueId,
          totalRounds,
        );
        if (legacyScore < primaryScore) dates = legacyDates;
      } catch {
        // El resultado principal ya es válido como calendario; seguir.
      }
    }
  } catch (primaryError) {
    warnOnce(
      `fixture-scheduler:primary:${leagueId}`,
      `[fixture-scheduler] ${leagueId}: el programador principal falló; se usa el algoritmo legacy sin bloquear.`,
      primaryError,
    );
    try {
      dates = legacyAssignFixtureDates(raw, protectedDates, options);
    } catch (legacyError) {
      warnOnce(
        `fixture-scheduler:legacy:${leagueId}`,
        `[fixture-scheduler] ${leagueId}: también falló el legacy; fechas ancladas por jornada sin bloquear.`,
        legacyError,
      );
      dates = anchoredFixtureDates(raw, options);
    }
  }
  // Completitud: ningún fixture puede quedarse sin fecha válida.
  const anchored = anchoredFixtureDates(raw, options);
  for (const fixture of raw) {
    const date = dates.get(fixture.id);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      dates.set(fixture.id, anchored.get(fixture.id)!);
    }
  }
  return dates;
}

/**
 * Re-date an existing schedule while retaining played results and fixture IDs.
 * Unplayed fixtures follow the new season-wide matchday calendar at a
 * real-life weekly rhythm; completed fixtures are never modified.
 */
export function rescheduleLeagueAroundSpecialFixtures(
  fixtures: ScheduleFixture[],
  protectedDates?: Map<string, Set<string>>,
  options: SeasonCalendarOptions = {},
): ScheduleFixture[] {
  if (fixtures.length === 0) return fixtures;
  const unplayed = fixtures.filter((fixture) => !fixture.isPlayed);
  if (unplayed.length === 0) return fixtures;
  const leagueScope = fixtures[0]?.id.match(/^(.*)-r\d+-/)?.[1] ?? "league";
  const totalRounds = Math.max(
    1,
    ...fixtures.map((fixture) => Number(fixture.matchday) || 0),
    options.plannedTotalRounds ?? 0,
  );
  const fixedDates = new Map<string, string[]>();
  for (const fixture of fixtures.filter((item) => item.isPlayed && item.date)) {
    for (const teamId of [fixture.homeTeam, fixture.awayTeam]) {
      const list = fixedDates.get(teamId) ?? [];
      list.push(fixture.date);
      fixedDates.set(teamId, list);
    }
  }
  try {
    const dates = scheduleRoundsWithPostponements(
      unplayed.map((fixture) => ({
        id: fixture.id,
        matchday: Number(fixture.matchday),
        homeId: fixture.homeTeam,
        awayId: fixture.awayTeam,
      })),
      protectedDates,
      options,
      leagueScope,
      totalRounds,
      fixedDates,
    );
    return fixtures.map((fixture) =>
      fixture.isPlayed
        ? fixture
        : { ...fixture, date: dates.get(fixture.id) ?? fixture.date },
    );
  } catch (primaryError) {
    try {
      return legacyRescheduleLeagueAroundSpecialFixtures(fixtures, protectedDates, options);
    } catch (legacyError) {
      // Nunca bloquear una migración/rollover por re-fechar: se conservan
      // las fechas existentes y solo se anclan los partidos sin fecha.
      warnOnce(
        `fixture-scheduler:reschedule:${leagueScope}`,
        `[fixture-scheduler] ${leagueScope}: no se pudo re-fechar; se conservan las fechas actuales sin bloquear.`,
        legacyError ?? primaryError,
      );
      const anchored = anchoredFixtureDates(
        unplayed.map((fixture) => ({
          id: fixture.id,
          matchday: Number(fixture.matchday) || 1,
          homeId: fixture.homeTeam,
          awayId: fixture.awayTeam,
        })),
        options,
      );
      return fixtures.map((fixture) =>
        fixture.isPlayed || fixture.date
          ? fixture
          : { ...fixture, date: anchored.get(fixture.id) ?? fixture.date },
      );
    }
  }
}

export function rawToSchedule(
  raw: Fixture[],
  dates: Map<string, string>,
  options: SeasonCalendarOptions = {},
): ScheduleFixture[] {
  return raw.map((fixture) => ({
    id: fixture.id,
    date: dates.get(fixture.id) ?? matchdayFriday(fixture.matchday, options.seasonStartYear),
    homeTeam: fixture.homeId,
    awayTeam: fixture.awayId,
    isPlayed: false,
    homeScore: null,
    awayScore: null,
    competition: "Liga" as const,
    matchday: fixture.matchday,
    round: fixture.round,
    phaseId: fixture.phaseId,
    phaseLabel: fixture.phaseLabel,
    groupId: fixture.groupId,
    groupLabel: fixture.groupLabel,
    countsForStandings: fixture.countsForStandings,
    leaguePlayoff: fixture.leaguePlayoff,
  }));
}

/** Re-date unplayed fixtures; keep played results as-is. */
export function rescheduleUnplayedFixtures(
  fixtures: ScheduleFixture[],
  raw: Fixture[],
  options: SeasonCalendarOptions = {},
): ScheduleFixture[] {
  const unplayedIds = new Set(
    fixtures.filter((fixture) => !fixture.isPlayed).map((fixture) => fixture.id),
  );
  const rawUnplayed = raw.filter((fixture) => unplayedIds.has(fixture.id));
  if (rawUnplayed.length === 0) return fixtures;

  const played = fixtures.filter((fixture) => fixture.isPlayed);
  const fixedDates = new Map<string, Set<string>>();
  for (const fixture of played) {
    if (!fixture.date) continue;
    for (const teamId of [fixture.homeTeam, fixture.awayTeam]) {
      const set = fixedDates.get(teamId) ?? new Set<string>();
      set.add(fixture.date);
      fixedDates.set(teamId, set);
    }
  }
  try {
    const dateMap = assignFixtureDates(rawUnplayed, fixedDates, options);
    return fixtures.map((fixture) =>
      unplayedIds.has(fixture.id)
        ? { ...fixture, date: dateMap.get(fixture.id) ?? fixture.date }
        : fixture,
    );
  } catch (error) {
    warnOnce(
      "fixture-scheduler:reschedule-unplayed",
      "[fixture-scheduler] no se pudieron re-fechar los partidos pendientes; se conservan sus fechas sin bloquear.",
      error,
    );
    return fixtures;
  }
}

export function scheduleNeedsRealisticDates(fixtures: ScheduleFixture[]): boolean {
  const sample = fixtures.filter((fixture) => !fixture.isPlayed).slice(0, 40);
  if (sample.length === 0) return false;
  const weekdays = new Set(sample.map((fixture) => parseDateOnly(fixture.date).getDay()));
  return weekdays.size <= 1;
}
