/**
 * Historial persistente de evolución de un jugador entre temporadas.
 *
 * Hasta ahora la gráfica de la ficha leía solo `monthlyStats`, y ese array
 * se vacía al cerrar la temporada (progresión de fin de temporada y reset
 * de contadores del rollover), así que cada temporada la curva empezaba
 * de cero. `careerSeasons` ya sobrevivía al rollover con las estadísticas
 * clave de cada temporada, pero la gráfica lo ignoraba y solo guardaba la
 * media final redondeada.
 *
 * Aquí se archiva, dentro de cada registro de `careerSeasons`, la curva
 * mensual de la media en formato compacto (`monthlyOvrTenths`: 12 huecos
 * jul-jun en décimas, 0 = sin registro) más la media de arranque
 * (`startOVR`). Es ~50 bytes por jugador y temporada frente a los ~1,5 KB
 * de conservar el `monthlyStats` completo, y el resto del juego sigue
 * viendo `monthlyStats` como solo-temporada-actual (premios mensuales,
 * progresión, etc. no cambian).
 *
 * Saves antiguos: los registros sin curva se pintan con su `finalOVR` como
 * punto de cierre de temporada y se sigue acumulando desde ahí; no hace
 * falta migración al cargar ni se reescribe el save.
 *
 * Convenciones: la temporada 1 es la 2026/27 (mismo criterio que
 * `getSeasonRolloverDates`: seasonNumber = año de inicio - 2025) y los
 * meses de `monthlyStats` del primer equipo van en 0-11 (getUTCMonth).
 * La cantera usa meses 1-12; la gráfica lo admite con `monthIndexBase`.
 */

import type { DynamicPlayerStats, MonthlyStats, SeasonStats } from "@/types/playerStats";

export const FIRST_SEASON_START_YEAR = 2026;

export function seasonStartYearForNumber(seasonNumber: number): number {
  return FIRST_SEASON_START_YEAR + Math.trunc(seasonNumber) - 1;
}

export function seasonLabelForNumber(seasonNumber: number): string {
  const start = seasonStartYearForNumber(seasonNumber);
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Temporada (1 = 2026/27) a la que pertenece un mes 0-11; jul-jun. */
export function seasonNumberForMonth(month: number, year: number): number {
  const startYear = month >= 6 ? year : year - 1;
  return startYear - (FIRST_SEASON_START_YEAR - 1);
}

/** Hueco jul-jun (0 = julio, 11 = junio) de un mes 0-11. */
function slotForMonth(month: number): number {
  return (month - 6 + 12) % 12;
}

function monthYearForSlot(seasonNumber: number, slot: number): { month: number; year: number } {
  const startYear = seasonStartYearForNumber(seasonNumber);
  return slot <= 5
    ? { month: slot + 6, year: startYear }
    : { month: slot - 6, year: startYear + 1 };
}

const finite = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};
const clampOvr = (value: number) => Math.max(50, Math.min(99, value));
const nonNegativeInt = (value: unknown) => Math.max(0, Math.round(finite(value) ?? 0));

function sanitizeTenths(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const slots = raw.slice(0, 12).map((value) => {
    const n = Math.round(finite(value) ?? 0);
    return n >= 500 && n <= 990 ? n : 0;
  });
  while (slots.length && slots[slots.length - 1] === 0) slots.pop();
  return slots.some((value) => value > 0) ? slots : undefined;
}

/**
 * Registros de temporada saneados y ordenados. Los saves antiguos (o un
 * registro corrupto) no deben romper ni la gráfica ni el rollover: lo que
 * no se entiende se descarta y el resto se conserva tal cual.
 */
export function sanitizeCareerSeasons(raw: unknown): SeasonStats[] {
  if (!Array.isArray(raw)) return [];
  const bySeason = new Map<number, SeasonStats>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const season = Math.trunc(finite(record.season) ?? 0);
    if (season < 1) continue;
    const finalOVR = finite(record.finalOVR);
    const startOVR = finite(record.startOVR);
    bySeason.set(season, {
      season,
      teamId: typeof record.teamId === "string" ? record.teamId : "",
      goals: nonNegativeInt(record.goals),
      assists: nonNegativeInt(record.assists),
      appearances: nonNegativeInt(record.appearances),
      averageRating: Math.max(0, Math.min(10, finite(record.averageRating) ?? 0)),
      mvpCount: nonNegativeInt(record.mvpCount),
      cleanSheets: nonNegativeInt(record.cleanSheets),
      trophies: nonNegativeInt(record.trophies),
      finalOVR: finalOVR === undefined ? 0 : Math.round(clampOvr(finalOVR)),
      ...(startOVR === undefined ? {} : { startOVR: Number(clampOvr(startOVR).toFixed(2)) }),
      ...(sanitizeTenths(record.monthlyOvrTenths)
        ? { monthlyOvrTenths: sanitizeTenths(record.monthlyOvrTenths) }
        : {}),
    });
  }
  return [...bySeason.values()].sort((a, b) => a.season - b.season);
}

/**
 * Curva mensual compacta de una temporada a partir de su `monthlyStats`.
 * `finalOvrDecimal` (media tras el ajuste de cierre) se escribe en el
 * hueco de junio para que el último punto archivado sea la media real con
 * la que empieza la temporada siguiente.
 */
export function monthlyOvrTenthsForSeason(
  monthlyStats: MonthlyStats[] | undefined,
  seasonNumber: number,
  finalOvrDecimal?: number,
): number[] | undefined {
  const slots = new Array<number>(12).fill(0);
  for (const entry of monthlyStats ?? []) {
    const month = Math.trunc(finite(entry?.month) ?? -1);
    const year = Math.trunc(finite(entry?.year) ?? 0);
    const ovr = finite(entry?.ovr);
    if (month < 0 || month > 11 || year < 2000 || ovr === undefined) continue;
    if (seasonNumberForMonth(month, year) !== seasonNumber) continue;
    slots[slotForMonth(month)] = Math.round(clampOvr(ovr) * 10);
  }
  const final = finite(finalOvrDecimal);
  if (final !== undefined) slots[11] = Math.round(clampOvr(final) * 10);
  return sanitizeTenths(slots);
}

function lastTrailOvr(record: SeasonStats | undefined): number | undefined {
  const tenths = record?.monthlyOvrTenths;
  if (tenths) {
    for (let i = tenths.length - 1; i >= 0; i -= 1) {
      if (tenths[i] > 0) return tenths[i] / 10;
    }
  }
  return record && record.finalOVR > 0 ? record.finalOVR : undefined;
}

/** Media con la que arrancó una temporada: cierre de la anterior o base. */
function startOvrForSeason(
  careerSeasons: SeasonStats[],
  seasonNumber: number,
  baseOVR: number | undefined,
  monthlyStats: MonthlyStats[] | undefined,
): number | undefined {
  const previous = [...careerSeasons]
    .filter((record) => record.season < seasonNumber)
    .sort((a, b) => b.season - a.season)[0];
  const fromPrevious = lastTrailOvr(previous);
  if (fromPrevious !== undefined) return Number(clampOvr(fromPrevious).toFixed(2));
  const base = finite(baseOVR);
  if (base !== undefined && base > 0) return Number(clampOvr(base).toFixed(2));
  const firstMonthly = [...(monthlyStats ?? [])]
    .filter(
      (entry) =>
        finite(entry?.ovr) !== undefined &&
        seasonNumberForMonth(Math.trunc(entry.month), Math.trunc(entry.year)) === seasonNumber,
    )
    .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month))[0];
  const first = finite(firstMonthly?.ovr);
  return first === undefined ? undefined : Number(clampOvr(first).toFixed(2));
}

function upsertSeasonRecord(careerSeasons: SeasonStats[], record: SeasonStats): SeasonStats[] {
  return [...careerSeasons.filter((entry) => entry.season !== record.season), record].sort(
    (a, b) => a.season - b.season,
  );
}

/**
 * Archiva la temporada que acaba de cerrar la progresión de fin de
 * temporada: `before` conserva el `monthlyStats` y los contadores de la
 * temporada, `after` es el resultado del motor (que ya creó/actualizó el
 * registro en `careerSeasons` y vació `monthlyStats`). Solo se enriquece
 * ese registro con la curva y la media de arranque; si el motor no creó
 * registro, se crea desde los contadores previos. Nunca lanza: un fallo
 * aquí no puede bloquear el rollover.
 */
export function archiveSeasonEvolution(
  before: DynamicPlayerStats,
  after: DynamicPlayerStats,
  seasonNumber: number,
  teamId?: string,
): DynamicPlayerStats {
  try {
    if (!after || !Number.isFinite(seasonNumber) || seasonNumber < 1) return after;
    const careerSeasons = sanitizeCareerSeasons(after.careerSeasons);
    const existing = careerSeasons.find((record) => record.season === seasonNumber);
    const monthlyOvrTenths = monthlyOvrTenthsForSeason(
      before?.monthlyStats,
      seasonNumber,
      after.currentOVR,
    );
    const startOVR =
      existing?.startOVR ??
      startOvrForSeason(careerSeasons, seasonNumber, before?.baseOVR, before?.monthlyStats);
    const record: SeasonStats = existing
      ? {
          ...existing,
          ...(startOVR === undefined ? {} : { startOVR }),
          ...(monthlyOvrTenths ? { monthlyOvrTenths } : {}),
        }
      : {
          season: seasonNumber,
          teamId: teamId ?? "",
          goals: nonNegativeInt(before?.seasonGoals),
          assists: nonNegativeInt(before?.seasonAssists),
          appearances: nonNegativeInt(before?.seasonAppearances),
          averageRating: Math.max(0, Math.min(10, finite(before?.seasonAverageRating) ?? 0)),
          mvpCount: nonNegativeInt(before?.seasonMVPs),
          cleanSheets: nonNegativeInt(before?.seasonCleanSheets),
          trophies: nonNegativeInt(before?.seasonTrophies),
          finalOVR: Math.round(clampOvr(finite(after.currentOVR) ?? 50)),
          ...(startOVR === undefined ? {} : { startOVR }),
          ...(monthlyOvrTenths ? { monthlyOvrTenths } : {}),
        };
    return { ...after, careerSeasons: upsertSeasonRecord(careerSeasons, record) };
  } catch {
    return after;
  }
}

/**
 * Red de seguridad del reset de contadores del rollover: si la etapa de
 * progresión falló o se saltó (el rollover es anti-bloqueo y sigue), el
 * `monthlyStats` de la temporada que termina aún está presente justo antes
 * de vaciarlo. Se archiva su curva (y el registro completo si no existía,
 * desde los contadores de temporada o, en su defecto, sumando los meses)
 * para que la gráfica no pierda esa temporada. Idempotente y sin lanzar.
 */
export function archivePendingMonthlyEvolution(dynamic: DynamicPlayerStats): SeasonStats[] {
  const careerSeasons = sanitizeCareerSeasons(dynamic?.careerSeasons);
  try {
    const monthly = (dynamic?.monthlyStats ?? []).filter((entry) => {
      const month = Math.trunc(finite(entry?.month) ?? -1);
      const year = Math.trunc(finite(entry?.year) ?? 0);
      return month >= 0 && month <= 11 && year >= 2000;
    });
    if (!monthly.length) return careerSeasons;

    const bySeason = new Map<number, MonthlyStats[]>();
    for (const entry of monthly) {
      const season = seasonNumberForMonth(Math.trunc(entry.month), Math.trunc(entry.year));
      if (season < 1) continue;
      bySeason.set(season, [...(bySeason.get(season) ?? []), entry]);
    }
    if (!bySeason.size) return careerSeasons;

    const latestSeason = Math.max(...bySeason.keys());
    let result = careerSeasons;
    for (const season of [...bySeason.keys()].sort((a, b) => a - b)) {
      const entries = bySeason.get(season) ?? [];
      const existing = result.find((record) => record.season === season);
      if (existing?.monthlyOvrTenths) continue;
      const isLatest = season === latestSeason;
      const monthlyOvrTenths = monthlyOvrTenthsForSeason(
        entries,
        season,
        // Solo la temporada que se está cerrando puede cerrar su curva con
        // la media actual; una antigua sin archivar conserva sus meses.
        isLatest && !existing ? dynamic.currentOVR : undefined,
      );
      const startOVR =
        existing?.startOVR ?? startOvrForSeason(result, season, dynamic.baseOVR, entries);
      if (existing) {
        result = upsertSeasonRecord(result, {
          ...existing,
          ...(startOVR === undefined ? {} : { startOVR }),
          ...(monthlyOvrTenths ? { monthlyOvrTenths } : {}),
        });
        continue;
      }
      const sum = (pick: (entry: MonthlyStats) => number) =>
        entries.reduce((total, entry) => total + Math.max(0, finite(pick(entry)) ?? 0), 0);
      const monthlyAppearances = sum((entry) => entry.appearances);
      const ratingTotal = sum((entry) => entry.ratingTotal ?? 0);
      const ratingCount = sum((entry) => entry.ratingCount ?? 0);
      // Los contadores de temporada incluyen todas las competiciones; los
      // meses pueden quedarse cortos. Solo valen para la temporada que se
      // cierra y si no contradicen lo ya sumado por meses.
      const useCounters =
        isLatest && nonNegativeInt(dynamic.seasonAppearances) >= monthlyAppearances;
      const lastEntry = [...entries].sort(
        (a, b) => a.year * 12 + a.month - (b.year * 12 + b.month),
      )[entries.length - 1];
      const lastOvr = [...entries]
        .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month))
        .reverse()
        .find((entry) => finite(entry.ovr) !== undefined)?.ovr;
      result = upsertSeasonRecord(result, {
        season,
        teamId: lastEntry?.teamId ?? "",
        goals: useCounters ? nonNegativeInt(dynamic.seasonGoals) : Math.round(sum((e) => e.goals)),
        assists: useCounters
          ? nonNegativeInt(dynamic.seasonAssists)
          : Math.round(sum((e) => e.assists)),
        appearances: useCounters
          ? nonNegativeInt(dynamic.seasonAppearances)
          : Math.round(monthlyAppearances),
        averageRating: useCounters
          ? Math.max(0, Math.min(10, finite(dynamic.seasonAverageRating) ?? 0))
          : ratingCount > 0
            ? Math.max(0, Math.min(10, ratingTotal / ratingCount))
            : 0,
        mvpCount: useCounters
          ? nonNegativeInt(dynamic.seasonMVPs)
          : Math.round(sum((e) => e.mvpCount)),
        cleanSheets: useCounters
          ? nonNegativeInt(dynamic.seasonCleanSheets)
          : Math.round(sum((e) => e.cleanSheets)),
        trophies: useCounters ? nonNegativeInt(dynamic.seasonTrophies) : 0,
        finalOVR: Math.round(
          clampOvr(
            isLatest
              ? (finite(dynamic.currentOVR) ?? finite(lastOvr) ?? 50)
              : (finite(lastOvr) ?? 50),
          ),
        ),
        ...(startOVR === undefined ? {} : { startOVR }),
        ...(monthlyOvrTenths ? { monthlyOvrTenths } : {}),
      });
    }
    return result;
  } catch {
    return careerSeasons;
  }
}

/* ------------------------------------------------------------------ */
/* Puntos de la gráfica                                                */
/* ------------------------------------------------------------------ */

export interface EvolutionChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  ovr: number;
  /** Etiqueta de la temporada del punto, p. ej. "2026/27". */
  seasonLabel?: string;
  /** Primer punto de su temporada: ahí va el marcador vertical. */
  seasonStart?: boolean;
  /** Estadísticas clave de la temporada, en su punto de cierre. */
  detail?: string;
}

const monthShort = (month: number, year: number) =>
  `${new Intl.DateTimeFormat("es-ES", { month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month, 1)))
    .replace(".", "")} ${String(year).slice(-2)}`;

const monthLong = (month: number, year: number) =>
  new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month, 1)),
  );

function seasonDetail(record: SeasonStats): string {
  const rating = record.averageRating
    ? ` · nota ${record.averageRating.toLocaleString("es-ES", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : "";
  const cleanSheets = record.cleanSheets ? ` · ${record.cleanSheets} porterías a 0` : "";
  const trophies = record.trophies ? ` · ${record.trophies} trofeos` : "";
  return `${seasonLabelForNumber(record.season)} · ${record.appearances} partidos · ${record.goals} goles · ${record.assists} asistencias${cleanSheets}${rating}${trophies}`;
}

type RawPoint = EvolutionChartPoint & { sortKey: number; season: number };

/**
 * Serie acumulada de la gráfica: media inicial, curva archivada de cada
 * temporada cerrada (o su media final en saves antiguos sin curva) y los
 * meses de la temporada actual. Sin reinicio al cambiar de temporada.
 *
 * `monthIndexBase`: 0 para el primer equipo (meses 0-11), 1 para cantera.
 */
export function buildEvolutionPoints(
  monthlyStats: MonthlyStats[] | undefined,
  baseOvr: number,
  options?: { careerSeasons?: SeasonStats[]; monthIndexBase?: 0 | 1 },
): EvolutionChartPoint[] {
  const monthIndexBase = options?.monthIndexBase ?? 0;
  const byMonth = new Map<number, RawPoint>();
  const put = (point: RawPoint, overwrite: boolean) => {
    const previous = byMonth.get(point.sortKey);
    if (!previous) {
      byMonth.set(point.sortKey, point);
      return;
    }
    // Mismo mes en archivo y en temporada actual: manda el dato mensual
    // (dos decimales) pero se conserva el detalle de cierre archivado.
    byMonth.set(point.sortKey, {
      ...(overwrite ? point : previous),
      detail: point.detail ?? previous.detail,
      seasonLabel: point.seasonLabel ?? previous.seasonLabel,
    });
  };

  for (const record of sanitizeCareerSeasons(options?.careerSeasons)) {
    const seasonLabel = seasonLabelForNumber(record.season);
    const tenths = record.monthlyOvrTenths;
    const points: RawPoint[] = [];
    if (tenths) {
      tenths.forEach((value, slot) => {
        if (value <= 0) return;
        const { month, year } = monthYearForSlot(record.season, slot);
        points.push({
          key: `${year}-${month}`,
          label: monthShort(month, year),
          fullLabel: `${monthLong(month, year)} · ${seasonLabel}`,
          ovr: value / 10,
          seasonLabel,
          sortKey: year * 12 + month,
          season: record.season,
        });
      });
    }
    // Arranque de temporada si la curva no cubre julio (o no hay curva).
    const start = finite(record.startOVR);
    const july = monthYearForSlot(record.season, 0);
    if (
      start !== undefined &&
      !points.some((point) => point.sortKey === july.year * 12 + july.month)
    ) {
      points.unshift({
        key: `${july.year}-${july.month}`,
        label: monthShort(july.month, july.year),
        fullLabel: `Inicio ${seasonLabel}`,
        ovr: Number(clampOvr(start).toFixed(2)),
        seasonLabel,
        sortKey: july.year * 12 + july.month,
        season: record.season,
      });
    }
    if (!points.length && record.finalOVR > 0) {
      // Save antiguo sin curva: punto de cierre con la media final guardada.
      const june = monthYearForSlot(record.season, 11);
      points.push({
        key: `${june.year}-${june.month}`,
        label: monthShort(june.month, june.year),
        fullLabel: `Cierre ${seasonLabel}`,
        ovr: record.finalOVR,
        seasonLabel,
        sortKey: june.year * 12 + june.month,
        season: record.season,
      });
    }
    if (points.length) points[points.length - 1].detail = seasonDetail(record);
    for (const point of points) put(point, false);
  }

  for (const entry of monthlyStats ?? []) {
    const month = Math.trunc(finite(entry?.month) ?? -1) - monthIndexBase;
    const year = Math.trunc(finite(entry?.year) ?? 0);
    const ovr = finite(entry?.ovr);
    if (month < 0 || month > 11 || year < 2000 || ovr === undefined) continue;
    const season = seasonNumberForMonth(month, year);
    const seasonLabel = season >= 1 ? seasonLabelForNumber(season) : undefined;
    put(
      {
        key: `${year}-${month}`,
        label: monthShort(month, year),
        fullLabel: seasonLabel
          ? `${monthLong(month, year)} · ${seasonLabel}`
          : monthLong(month, year),
        ovr: Number(clampOvr(ovr).toFixed(2)),
        seasonLabel,
        sortKey: year * 12 + month,
        season,
      },
      true,
    );
  }

  const sorted = [...byMonth.values()].sort((a, b) => a.sortKey - b.sortKey);
  const seenSeasons = new Set<number>();
  for (const point of sorted) {
    if (point.season >= 1 && !seenSeasons.has(point.season)) {
      point.seasonStart = true;
      seenSeasons.add(point.season);
    }
  }

  const startOvr = Number(clampOvr(finite(baseOvr) ?? 50).toFixed(2));
  const points: EvolutionChartPoint[] = sorted.map(
    ({ sortKey: _sortKey, season: _season, ...point }) => point,
  );
  if (points.length && points[0].ovr === startOvr) return points;
  return [{ key: "start", label: "Inicio", fullLabel: "Media inicial", ovr: startOvr }, ...points];
}

/** Filas del resumen por temporada bajo la gráfica. */
export function seasonHistoryRows(careerSeasons: SeasonStats[] | undefined) {
  return sanitizeCareerSeasons(careerSeasons).map((record) => ({
    season: record.season,
    label: seasonLabelForNumber(record.season),
    startOVR: record.startOVR,
    finalOVR: record.finalOVR,
    appearances: record.appearances,
    goals: record.goals,
    assists: record.assists,
    averageRating: record.averageRating,
    mvpCount: record.mvpCount,
    cleanSheets: record.cleanSheets,
    trophies: record.trophies,
  }));
}
