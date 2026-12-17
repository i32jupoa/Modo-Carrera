/**
 * Filtros del registro de mercado (Actualidad, Entradas y Salidas):
 * año natural, ventana (verano/invierno) y tipo de operación, combinables.
 *
 * El año es el año natural de la fecha de la operación: «verano 2026» es
 * la ventana de julio-septiembre de 2026 y «invierno 2027» la de enero de
 * 2027, igual que se habla de los fichajes de cada año. Los años
 * disponibles salen del propio historial de la partida (que se conserva
 * entre temporadas archivado por ventana, ver `Persistence.ts`), nunca de
 * una lista fija.
 */
import { windowForDate } from "@/lib/transferWindows";

export type HistoryWindowFilter = "all" | "summer" | "winter";
export type HistoryOperationFilter = "all" | "permanent" | "loan" | "free";
/** Año natural elegido, o "all" para todo el historial de la partida. */
export type HistoryYearFilter = "all" | number;

export interface HistoryFilter {
  year: HistoryYearFilter;
  window: HistoryWindowFilter;
  operation: HistoryOperationFilter;
}

export const ALL_HISTORY_FILTER: HistoryFilter = {
  year: "all",
  window: "all",
  operation: "all",
};

/** Año natural de una fecha ISO (YYYY-MM-DD), o null si no es válida. */
export function historyDateYear(date: string | null | undefined): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  const year = Number(date.slice(0, 4));
  return Number.isInteger(year) && year > 0 ? year : null;
}

/**
 * Años con actividad en la partida, del más reciente al más antiguo.
 * Se alimenta de las fechas del historial (y rumores si se pasan), así que
 * crece solo al avanzar temporadas y nunca ofrece años sin fichajes.
 */
export function availableHistoryYears(dates: Iterable<string>): number[] {
  const years = new Set<number>();
  for (const date of dates) {
    const year = historyDateYear(date);
    if (year !== null) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

/** ¿La fecha cae en el año/ventana elegidos? (sin mirar la operación). */
export function matchesHistoryDate(
  date: string,
  filter: Pick<HistoryFilter, "year" | "window">,
): boolean {
  if (filter.year !== "all" && historyDateYear(date) !== filter.year) return false;
  if (filter.window !== "all" && windowForDate(date) !== filter.window) return false;
  return true;
}

/** Filtro completo y combinable sobre una operación del historial. */
export function matchesTransferHistory(
  record: { date: string; type: string },
  filter: HistoryFilter,
): boolean {
  if (!matchesHistoryDate(record.date, filter)) return false;
  if (filter.operation === "permanent") return record.type === "permanent";
  if (filter.operation === "loan") return record.type.startsWith("loan");
  if (filter.operation === "free") return record.type === "free";
  return true;
}

export function isHistoryFilterActive(filter: HistoryFilter): boolean {
  return filter.year !== "all" || filter.window !== "all" || filter.operation !== "all";
}

/**
 * Etiqueta del periodo elegido para la cabecera de Actualidad:
 * «Verano 2026», «Invierno 2027», «2026», «Verano · todos los años» o
 * null si no hay filtro de año ni de ventana.
 */
export function historyPeriodLabel(filter: Pick<HistoryFilter, "year" | "window">): string | null {
  const windowLabel =
    filter.window === "summer" ? "Verano" : filter.window === "winter" ? "Invierno" : null;
  if (windowLabel && filter.year !== "all") return `${windowLabel} ${filter.year}`;
  if (windowLabel) return `${windowLabel} · todos los años`;
  if (filter.year !== "all") return `${filter.year}`;
  return null;
}
