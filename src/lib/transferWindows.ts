/** Transfer windows + date helpers (local calendar, no UTC drift). */

import { getSeasonCalendarAnchors, INITIAL_SEASON_START_YEAR } from "./season/calendarFactory.ts";

/** Legacy initial-career anchor; new season-aware code should call gameStartDateForSeason. */
export const GAME_START_DATE = "2026-07-01";

export function gameStartDateForSeason(seasonStartYear = INITIAL_SEASON_START_YEAR): string {
  return getSeasonCalendarAnchors(seasonStartYear).gameStartDate;
}

export const TRANSFER_WINDOWS = {
  summer: {
    id: "summer",
    label: "Ventana de verano",
    /** 1 Jul — 1 Sep (inclusive) */
    startMonth: 6,
    startDay: 1,
    endMonth: 8,
    endDay: 1,
  },
  winter: {
    id: "winter",
    label: "Ventana de invierno",
    /** 1 Ene — 31 Ene (inclusive) */
    startMonth: 0,
    startDay: 1,
    endMonth: 0,
    endDay: 31,
  },
} as const;

export function parseDateOnly(iso: string): Date {
  // Sin split/map: esta función se llama millones de veces en la
  // simulación diaria del mercado (perfil 2026-12-29: ~26% del tiempo de
  // una temporada de harness). El resultado es idéntico.
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

/** Año/mes/día de una fecha ISO sin construir un Date. */
function isoParts(iso: string): { year: number; month: number; day: number } {
  return {
    year: Number(iso.slice(0, 4)),
    month: Number(iso.slice(5, 7)),
    day: Number(iso.slice(8, 10)),
  };
}

// Caché por fecha ISO: en una ventana hay ~63 fechas distintas y estas
// consultas se hacen millones de veces (perfil 2026-12-29). El resultado
// por fecha es inmutable, así que la caché no cambia ningún resultado.
interface WindowInfo {
  window: TransferWindowId;
  dayInto: number;
  length: number;
  daysToClose: number;
}
const windowInfoCache = new Map<string, WindowInfo>();

/** Días desde una época civil (algoritmo de Hinnant), para diferencias exactas. */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe;
}

export function toDateOnly(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysToIso(iso: string, days: number): string {
  const d = parseDateOnly(iso);
  d.setDate(d.getDate() + days);
  return toDateOnly(d);
}

export function sameDateOnly(a: string, b: string): boolean {
  return a === b;
}

function isInRange(
  d: Date,
  startMonth: number,
  startDay: number,
  endMonth: number,
  endDay: number,
): boolean {
  // Comparación mes/día directa: construir tres Date por llamada era el
  // segundo mayor coste del mercado diario. Mismo resultado (las ventanas
  // no cruzan el año).
  const month = d.getMonth();
  const day = d.getDate();
  const afterStart = month > startMonth || (month === startMonth && day >= startDay);
  const beforeEnd = month < endMonth || (month === endMonth && day <= endDay);
  return afterStart && beforeEnd;
}

export function isSummerTransferWindow(d: Date): boolean {
  const w = TRANSFER_WINDOWS.summer;
  return isInRange(d, w.startMonth, w.startDay, w.endMonth, w.endDay);
}

export function isWinterTransferWindow(d: Date): boolean {
  const w = TRANSFER_WINDOWS.winter;
  return isInRange(d, w.startMonth, w.startDay, w.endMonth, w.endDay);
}

function isSummerParts(month: number, day: number): boolean {
  // 1 jul — 1 sep inclusive (mes 1-12).
  return (month === 7 || month === 8) || (month === 9 && day <= 1);
}

function isWinterParts(month: number): boolean {
  return month === 1;
}

export function isMarketOpenForDate(d: Date): boolean {
  return isSummerTransferWindow(d) || isWinterTransferWindow(d);
}

export function isMarketOpenForIso(iso: string): boolean {
  const { month, day } = isoParts(iso);
  return isSummerParts(month, day) || isWinterParts(month);
}

export type TransferWindowId = "summer" | "winter" | "closed";

/**
 * Devuelve la ventana de mercado activa para una fecha ISO.
 * Se exporta desde este módulo porque es la fuente única de verdad de
 * las fechas del mercado y varios motores/UI necesitan el mismo resultado.
 */
function windowInfo(iso: string): WindowInfo {
  const cached = windowInfoCache.get(iso);
  if (cached) return cached;
  const { year, month, day } = isoParts(iso);
  const bounds = windowBoundsParts(year, month, day);
  const info: WindowInfo = bounds
    ? {
        window: isSummerParts(month, day) ? "summer" : "winter",
        dayInto: daysFromCivil(year, month, day) - bounds.start + 1,
        length: bounds.end - bounds.start + 1,
        daysToClose: bounds.end - daysFromCivil(year, month, day),
      }
    : { window: "closed", dayInto: 0, length: 0, daysToClose: -1 };
  if (windowInfoCache.size > 4096) windowInfoCache.clear();
  windowInfoCache.set(iso, info);
  return info;
}

export function windowForDate(date: string): TransferWindowId {
  return windowInfo(date).window;
}

/** Regla de Álvaro (2026-12-27): clausulazos solo en el mercado de verano. */
export const RELEASE_CLAUSE_SUMMER_ONLY_REASON =
  "Los clausulazos solo se pueden hacer en el mercado de verano.";

/** ¿Se puede pagar una cláusula de rescisión en esta fecha? Solo en verano. */
export function canPayReleaseClauseOn(date: string): boolean {
  return windowForDate(date) === "summer";
}

export function activeTransferWindowLabel(d: Date): string | null {
  if (isSummerTransferWindow(d)) return TRANSFER_WINDOWS.summer.label;
  if (isWinterTransferWindow(d)) return TRANSFER_WINDOWS.winter.label;
  return null;
}

export function formatGameDate(iso: string): string {
  return parseDateOnly(iso).toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * Identificador estable de la ventana de mercado (año + tipo) para una fecha
 * ISO dada. Se usa para llevar la cuenta de cosas por ventana (cupos,
 * límites entre dos clubes...) sin depender de la simulación diaria.
 */
export function transferWindowKey(iso: string): string {
  const { year, month, day } = isoParts(iso);
  if (isSummerParts(month, day)) return `${year}:summer`;
  if (isWinterParts(month)) return `${year}:winter`;
  return `${year}:closed`;
}

/** True if `day` falls inside the transfer window that contains `current` (same year). */
export function isTransferWindowDay(day: Date, current: Date): boolean {
  if (isSummerTransferWindow(current)) return isSummerTransferWindow(day);
  if (isWinterTransferWindow(current)) return isWinterTransferWindow(day);
  return false;
}

/** Límites (inicio/fin) de la ventana que contiene la fecha, o null si está cerrado. */
function windowBoundsParts(
  year: number,
  month: number,
  day: number,
): { start: number; end: number } | null {
  if (isSummerParts(month, day)) {
    return { start: daysFromCivil(year, 7, 1), end: daysFromCivil(year, 9, 1) };
  }
  if (isWinterParts(month)) {
    return { start: daysFromCivil(year, 1, 1), end: daysFromCivil(year, 1, 31) };
  }
  return null;
}

/**
 * Día dentro de la ventana de mercado vigente (1 = primer día). 0 si el
 * mercado está cerrado en esa fecha. Se usa para repartir la actividad de
 * la IA a lo largo de toda la ventana en vez de amontonarla al principio
 * (ver `transfers/MarketPacing.ts`).
 */
export function daysIntoTransferWindow(iso: string): number {
  return windowInfo(iso).dayInto;
}

/** Duración total (en días) de la ventana de mercado vigente en `iso`, o 0 si está cerrado. */
export function transferWindowLengthDays(iso: string): number {
  return windowInfo(iso).length;
}

/** ¿Estamos en los últimos `days` días de la ventana abierta? */
export function isDeadlineWindowDay(iso: string, days = 3): boolean {
  const { daysToClose } = windowInfo(iso);
  return daysToClose >= 0 && daysToClose < days;
}
