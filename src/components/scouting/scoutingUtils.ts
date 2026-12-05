import { getCurrentSaveId } from "@/lib/savedGames";
import {
  getScoutCapabilities,
  getScoutSlots,
  type ScoutCandidate,
  type ScoutRating,
} from "@/lib/transfers/Scouting";
import { candidateCount } from "@/lib/transfers/YouthScouting";

export {
  formatMoney,
  plural,
  shortDate,
  daysBetween,
  scoutProgress,
} from "@/components/market/marketUtils";

/** Secciones de la pantalla de Ojeador. */
export type ScoutTab =
  "scout" | "search" | "results" | "assignments" | "youth-network" | "youth-reports";

export const SCOUT_TABS: readonly ScoutTab[] = [
  "scout",
  "search",
  "results",
  "assignments",
  "youth-network",
  "youth-reports",
];

export function isScoutTab(value: unknown): value is ScoutTab {
  return typeof value === "string" && (SCOUT_TABS as readonly string[]).includes(value);
}

/** "3,5" */
export function ratingText(rating: number): string {
  return rating.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/** Fecha larga sin depender de la zona horaria: "1 de marzo de 2027". */
export function longDate(iso: string): string {
  const value = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(value)
    ? new Date(value).toLocaleDateString("es-ES", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : iso;
}

/** Nombre del mes de una fecha ISO: "marzo de 2027". */
export function monthLabel(iso: string): string {
  const [year, month] = iso.slice(0, 7).split("-").map(Number);
  const date = new Date(Date.UTC(year || 2026, (month || 1) - 1, 1));
  return date.toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Días que faltan para el próximo catálogo (se renueva el día 1 de cada mes). */
export function daysUntilNextCatalog(currentDate: string): number {
  const [year, month, day] = currentDate.split("-").map(Number);
  const next = month === 12 ? Date.UTC(year + 1, 0, 1) : Date.UTC(year, month, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.max(1, Math.ceil((next - current) / 86_400_000));
}

/** "1 de abril" */
export function nextCatalogDateLabel(currentDate: string): string {
  const [year, month] = currentDate.split("-").map(Number);
  const next =
    month === 12 ? new Date(Date.UTC(year + 1, 0, 1)) : new Date(Date.UTC(year, month, 1));
  return next.toLocaleDateString("es-ES", { day: "numeric", month: "long", timeZone: "UTC" });
}

/** Rango legible: "4–5" o "4" si coinciden. */
export function rangeText(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`;
}

export type ScoutTerm = { label: string; value: string; hint?: string };

/** Lo que ofrece un ojeador estándar concreto. */
export function standardScoutTerms(scout: Pick<ScoutCandidate, "id" | "rating">): ScoutTerm[] {
  const caps = getScoutCapabilities(scout.rating);
  const slots = getScoutSlots(scout.id, scout.rating);
  return [
    {
      label: "Encargos",
      value: String(slots),
      hint: "Jugadores que puede investigar al mismo tiempo",
    },
    {
      label: "Plazo",
      value: `${rangeText(caps.minDays, caps.maxDays)} días`,
      hint: "Tiempo que tarda en entregar cada informe",
    },
    {
      label: "Datos",
      value: `${caps.fieldsDetected} de 5`,
      hint: "Potencial, valor, salario, precio y salario pedido: cuántos descubre en cada informe",
    },
    {
      label: "Precisión",
      value: `${ratingText(caps.precision)} / 5`,
      hint: "Cuanto más alta, más estrechas son las horquillas del informe",
    },
  ];
}

/** Diferencias de un candidato frente al ojeador que ya tienes. */
export function compareWithHired(
  candidate: Pick<ScoutCandidate, "id" | "rating">,
  hired: Pick<ScoutCandidate, "id" | "rating"> | null,
): Array<{ text: string; tone: "ok" | "bad" }> {
  if (!hired) return [];
  const a = getScoutCapabilities(candidate.rating);
  const b = getScoutCapabilities(hired.rating);
  const out: Array<{ text: string; tone: "ok" | "bad" }> = [];
  const slots =
    getScoutSlots(candidate.id, candidate.rating) - getScoutSlots(hired.id, hired.rating);
  if (slots)
    out.push({
      text: `${slots > 0 ? "+" : "−"}${Math.abs(slots)} ${Math.abs(slots) === 1 ? "encargo" : "encargos"}`,
      tone: slots > 0 ? "ok" : "bad",
    });
  const days = (b.minDays + b.maxDays) / 2 - (a.minDays + a.maxDays) / 2;
  if (days) {
    const n = Math.abs(Math.round(days));
    out.push({
      text: `${n} ${n === 1 ? "día" : "días"} ${days > 0 ? "más rápido" : "más lento"}`,
      tone: days > 0 ? "ok" : "bad",
    });
  }
  const fields = a.fieldsDetected - b.fieldsDetected;
  if (fields)
    out.push({
      text: `${fields > 0 ? "+" : "−"}${Math.abs(fields)} ${Math.abs(fields) === 1 ? "dato" : "datos"}`,
      tone: fields > 0 ? "ok" : "bad",
    });
  if (!out.length) {
    const precision = a.precision - b.precision;
    if (precision)
      out.push({
        text: precision > 0 ? "Más preciso" : "Menos preciso",
        tone: precision > 0 ? "ok" : "bad",
      });
  }
  return out;
}

/** Promesas que encuentra un ojeador de cantera en cada informe. */
export const youthCandidateCount = candidateCount;

export function youthScoutSummary(rating: ScoutRating): string {
  if (rating >= 4) return "Detecta con frecuencia talento de alto potencial.";
  if (rating >= 2.5) return "Equilibrio entre número de promesas y calidad.";
  return "Más barato, con resultados menos previsibles.";
}

/* ---------------- Informes abiertos ("Nuevo") ---------------- */

const VIEWED_PREFIX = "fcsim:scouting-viewed:v1:";

function viewedKey(): string | null {
  const saveId = getCurrentSaveId();
  return saveId ? `${VIEWED_PREFIX}${saveId}` : null;
}

export function standardReportKey(entry: { playerId: string; readyAt: string }): string {
  return `std:${entry.playerId}:${entry.readyAt}`;
}

export function youthReportKey(reportId: string): string {
  return `youth:${reportId}`;
}

/** Informes que ya se han abierto al menos una vez en esta partida. */
export function readViewedReports(): Set<string> {
  if (typeof window === "undefined") return new Set();
  const key = viewedKey();
  if (!key) return new Set();
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || "[]");
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * Primera vez que se abre Ojeador con esta versión en una partida: los
 * informes que ya estaban terminados se dan por vistos, para no llenar la
 * pantalla de etiquetas "Nuevo" en partidas antiguas.
 */
export function initViewedReports(existingIds: string[]): Set<string> {
  if (typeof window === "undefined") return new Set(existingIds);
  const key = viewedKey();
  if (!key) return new Set();
  try {
    if (window.localStorage.getItem(key) === null) {
      window.localStorage.setItem(key, JSON.stringify(existingIds.slice(-1000)));
      return new Set(existingIds);
    }
  } catch {
    return new Set(existingIds);
  }
  return readViewedReports();
}

export function markReportViewed(id: string): void {
  if (typeof window === "undefined") return;
  const key = viewedKey();
  if (!key) return;
  try {
    const current = readViewedReports();
    if (current.has(id)) return;
    current.add(id);
    window.localStorage.setItem(key, JSON.stringify(Array.from(current).slice(-1000)));
  } catch {
    // Solo sirve para la etiqueta "Nuevo"; nunca bloquea la partida.
  }
}

/* ---------------- Preferencias de pantalla ---------------- */

export function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const value = window.localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* nada */
  }
}
