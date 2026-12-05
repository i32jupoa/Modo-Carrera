import type { Position } from "@/data/players";
import type { FcPlayer, PlayerStats } from "@/store/playersStore";
import { mapEaPosition, marketValueEuros } from "@/store/playersStore";
import { positionGroupFromCode, type PosCode } from "@/lib/positions";
import { ACADEMY_LIMITS } from "@/lib/academy/academyConstants";
import { academyPlayerToFcPlayer } from "@/lib/academy/academyAdapters";
import type { AcademyPlayer, AcademyStatus } from "@/lib/academy/academyTypes";
import type { PositionGroup } from "@/lib/transfers/types";
import {
  LINE_META,
  LINE_ORDER,
  posShort,
  plural,
  formatMoney,
} from "@/components/squad/squadUtils";

export { LINE_META, LINE_ORDER, posShort, plural, formatMoney };

/** Estados que se muestran en la pantalla de Cantera. */
export const VISIBLE_STATUS: AcademyStatus[] = ["academy", "loaned", "called-up", "listed"];

export const STATUS_LABEL: Record<string, string> = {
  academy: "En cantera",
  loaned: "Cedido",
  "called-up": "Convocado",
  listed: "En venta",
};

export const TRAIT_LABEL: Record<string, string> = {
  diamond: "Diamante en bruto",
  early: "Talento precoz",
  "late-bloomer": "Late bloomer",
  "hard-worker": "Trabajador",
  temperamental: "Temperamental",
};

export function traitLabel(player: AcademyPlayer): string {
  for (const key of ["diamond", "late-bloomer", "early", "hard-worker", "temperamental"] as const) {
    if (player.traits.includes(key)) return TRAIT_LABEL[key];
  }
  return "Proyecto";
}

export type AcademyRow = {
  p: AcademyPlayer;
  id: number;
  line: Position;
  code: string;
  positions: PosCode[];
  ovr: number;
  potMin: number;
  potMax: number;
  age: number;
  status: AcademyStatus;
  yearsLeft: number;
  apps: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  rating: number;
  form: number[];
  /** Variación de OVR desde el inicio del curso (null si no hay dato). */
  delta: number | null;
  ready: boolean;
  highPot: boolean;
  trait: string;
  value: number;
  mentorId?: number;
  firstTeamApps: number;
  firstTeamRating: number;
  /** Nivel del jugador frente a la media de su línea en el primer equipo (0-100+). */
  fit: number;
};

export function seasonFromDate(date: string): number {
  const year = Number(date.slice(0, 4));
  return Number.isFinite(year) ? year : 2026;
}

/** Media del OVR de los cinco mejores de cada línea del primer equipo. */
export function lineTargets(
  squad: FcPlayer[],
  stats: Record<string, PlayerStats>,
): Record<Position, number> {
  const out: Record<Position, number[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const p of squad) {
    if (String(p.ID).startsWith("900")) continue;
    const dyn = stats[String(p.ID)]?.dynamicStats;
    out[mapEaPosition(p.Position)].push(Math.round(Number(dyn?.currentOVR ?? p.OVR)));
  }
  const avg = (values: number[], take: number) => {
    const top = values.sort((a, b) => b - a).slice(0, take);
    return top.length ? top.reduce((s, v) => s + v, 0) / top.length : 0;
  };
  return { GK: avg(out.GK, 1), DEF: avg(out.DEF, 5), MID: avg(out.MID, 5), FWD: avg(out.FWD, 3) };
}

export function buildAcademyRow(
  p: AcademyPlayer,
  ctx: {
    stats: Record<string, PlayerStats>;
    teamName: string;
    leagueName: string;
    targets: Record<Position, number>;
  },
): AcademyRow {
  const internal = Number(p.internalOvr ?? p.ovr);
  const ovr = Math.round(internal);
  const line = positionGroupFromCode(p.positions[0] ?? "MC") as Position;
  const season = p.academyStats;
  const first = ctx.stats[String(p.id)];
  const fc = academyPlayerToFcPlayer(p, ctx.teamName, ctx.leagueName);
  const target = ctx.targets[line] || 0;
  return {
    p,
    id: p.id,
    line,
    code: posShort(p.positions[0] ?? "MC"),
    positions: p.positions,
    ovr,
    potMin: Math.round(p.potentialEstimate.min),
    potMax: Math.round(p.potentialEstimate.max),
    age: p.age,
    status: p.status,
    yearsLeft: p.contractYearsLeft,
    apps: season?.appearances ?? 0,
    minutes: season?.minutes ?? p.minutesThisSeason ?? 0,
    goals: season?.goals ?? 0,
    assists: season?.assists ?? 0,
    cleanSheets: season?.cleanSheets ?? 0,
    rating: season?.averageRating ?? 0,
    form: season?.formHistory ?? [],
    delta: season?.startingOvr != null ? internal - season.startingOvr : null,
    ready: p.age >= ACADEMY_LIMITS.professionalPromotionMinAge && ovr >= 55,
    highPot: p.potentialEstimate.min >= ACADEMY_LIMITS.notificationPotentialThreshold,
    trait: traitLabel(p),
    value: p.value ?? marketValueEuros(fc),
    mentorId: p.mentorId,
    firstTeamApps: Number(first?.appearances ?? first?.dynamicStats?.seasonAppearances ?? 0),
    firstTeamRating: Number(first?.dynamicStats?.seasonAverageRating ?? 0),
    fit: target > 0 ? Math.round((ovr / target) * 100) : 0,
  };
}

/* ---- Avisos ---- */

export type NoticeFilter =
  "ready" | "highPot" | "loaned" | "calledUp" | "listed" | "expiring" | "idle";

export const NOTICE_LABEL: Record<NoticeFilter, string> = {
  ready: "Listos para subir",
  highPot: "Alto potencial",
  loaned: "Cedidos",
  calledUp: "Convocados al primer equipo",
  listed: "En venta",
  expiring: "Contrato juvenil que acaba",
  idle: "Sin minutos",
};

export function matchesNotice(r: AcademyRow, filter: NoticeFilter, teamMatches: number): boolean {
  switch (filter) {
    case "ready":
      return r.ready && r.status !== "listed";
    case "highPot":
      return r.highPot;
    case "loaned":
      return r.status === "loaned";
    case "calledUp":
      return r.status === "called-up";
    case "listed":
      return r.status === "listed";
    case "expiring":
      return r.status === "academy" && r.yearsLeft <= 1;
    case "idle":
      return r.status === "academy" && r.minutes === 0 && teamMatches >= 3;
  }
}

export type StatusFilter = "all" | "academy" | "loaned" | "called-up" | "listed";

/* ---- Orden ---- */

export type SortKey = "position" | "ovr" | "pot" | "age" | "minutes" | "contract" | "growth";

export const SORT_LABEL: Record<SortKey, string> = {
  position: "Posición",
  ovr: "Media",
  pot: "Potencial",
  age: "Edad",
  minutes: "Minutos",
  contract: "Contrato",
  growth: "Progresión",
};

const LINE_RANK: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

export function compareRows(a: AcademyRow, b: AcademyRow, key: SortKey): number {
  switch (key) {
    case "position":
      return LINE_RANK[a.line] - LINE_RANK[b.line] || b.ovr - a.ovr;
    case "ovr":
      return b.ovr - a.ovr || b.potMax - a.potMax;
    case "pot":
      return b.potMax - a.potMax || b.potMin - a.potMin || a.age - b.age;
    case "age":
      return a.age - b.age || b.ovr - a.ovr;
    case "minutes":
      return b.minutes - a.minutes || b.apps - a.apps;
    case "contract":
      return a.yearsLeft - b.yearsLeft || b.ovr - a.ovr;
    case "growth":
      return (b.delta ?? -99) - (a.delta ?? -99) || b.ovr - a.ovr;
  }
}

export function depthByPosition(rows: AcademyRow[]): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.code, (counts.get(row.code) ?? 0) + 1);
  return [...counts.entries()].map(([code, count]) => ({ code, count }));
}

/** Puntuación para ordenar a los candidatos a subir al primer equipo. */
export function promotionScore(r: AcademyRow): number {
  return (
    r.ovr * 0.62 +
    r.potMax * 0.28 +
    Math.min(r.apps, 20) * 0.15 +
    (r.rating > 0 ? (r.rating - 6) * 1.2 : 0)
  );
}

/* ---- Necesidades (Squad analyzer) ---- */

export const GROUP_LABEL: Record<PositionGroup, string> = {
  GK: "Porteros",
  CB: "Centrales",
  FB: "Laterales",
  CM: "Centrocampistas",
  WING: "Extremos",
  ST: "Delanteros",
};

export function marketGroupOf(code: PosCode | string): PositionGroup {
  switch (code) {
    case "GK":
      return "GK";
    case "DFC":
      return "CB";
    case "LD":
    case "LI":
      return "FB";
    case "ED":
    case "EI":
      return "WING";
    case "DC":
      return "ST";
    default:
      return "CM";
  }
}

export const PRIORITY_LABEL = {
  critical: "Crítica",
  high: "Alta",
  medium: "Media",
  low: "Cubierta",
} as const;

/** Estrellas (1-5) de una hornada según su potencial medio. */
export function intakeStars(avgPotMax: number): number {
  if (avgPotMax >= 80) return 5;
  if (avgPotMax >= 75) return 4;
  if (avgPotMax >= 70) return 3;
  if (avgPotMax >= 65) return 2;
  return 1;
}
