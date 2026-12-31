/**
 * Plan de un salto de calendario (2026-12-30).
 *
 * Antes el bucle del salto tenía un límite fijo de 800 iteraciones:
 * pedir más de 800 días procesaba 800, lanzaba «supera el límite de
 * seguridad» y revertía al último checkpoint (cada 120 días), perdiendo
 * en silencio hasta 119 días ya procesados y quedando corto respecto a
 * la fecha pedida. Ahora el salto largo se encadena solo en tramos
 * seguros de como máximo 700 días, guardando al cerrar cada tramo, y
 * la interfaz avisa antes de empezar cuando pasa de 800 días.
 */

/** A partir de aquí la interfaz avisa antes de confirmar el salto. */
export const LONG_JUMP_NOTICE_DAYS = 800;

/** Tamaño máximo de cada tramo encadenado (con guardado al cerrarlo). */
export const JUMP_SEGMENT_DAYS = 700;

export interface CalendarJumpSegment {
  /** 1-based. */
  index: number;
  from: string;
  to: string;
  days: number;
}

export interface CalendarJumpPlan {
  days: number;
  needsNotice: boolean;
  segments: CalendarJumpSegment[];
}

const DAY_MS = 86_400_000;

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function calendarJumpDays(fromIso: string, toIso: string): number {
  return Math.max(
    0,
    Math.round(
      (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS,
    ),
  );
}

export function planCalendarJump(fromIso: string, toIso: string): CalendarJumpPlan {
  const days = calendarJumpDays(fromIso, toIso);
  const segments: CalendarJumpSegment[] = [];
  let remaining = days;
  let cursor = fromIso;
  while (remaining > 0) {
    const segmentDays = Math.min(JUMP_SEGMENT_DAYS, remaining);
    const to = addDays(cursor, segmentDays);
    segments.push({ index: segments.length + 1, from: cursor, to, days: segmentDays });
    cursor = to;
    remaining -= segmentDays;
  }
  return { days, needsNotice: days > LONG_JUMP_NOTICE_DAYS, segments };
}

/**
 * Tope anti-bucle del salto: escala con los días pedidos (cada día puede
 * consumir alguna iteración extra resolviendo eventos detenidos), en vez
 * del antiguo límite fijo de 800 que cortaba los saltos largos.
 */
export function maxJumpIterations(days: number): number {
  return days * 3 + 100;
}
