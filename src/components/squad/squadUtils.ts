import type { Position } from "@/data/players";
import type { FcPlayer, PlayerStats } from "@/store/playersStore";
import { mapEaPosition, marketValueEuros } from "@/store/playersStore";
import { buildPositions, POS_SHORT, type PosCode } from "@/lib/positions";
import { getPlayer, getPlayerAnnualWage } from "@/lib/transfers";
import type { SquadRole } from "@/lib/transfers/types";
import { formatMoney } from "@/components/central/centralUtils";

export { formatMoney };

/** "20 M€/año" */
export const formatWage = (value: number) => `${formatMoney(value)}/año`;

/** "1 año" / "3 años" */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Código corto de una posición, en castellano (GK → POR). */
export function posShort(code: PosCode | string): string {
  if (code === "GK") return "POR";
  return POS_SHORT[code as PosCode] ?? String(code);
}

export const LINE_ORDER: Position[] = ["GK", "DEF", "MID", "FWD"];

export const LINE_META: Record<Position, { short: string; label: string; one: string }> = {
  GK: { short: "POR", label: "Porteros", one: "portero" },
  DEF: { short: "DEF", label: "Defensas", one: "defensa" },
  MID: { short: "MED", label: "Centrocampistas", one: "centrocampista" },
  FWD: { short: "DEL", label: "Delanteros", one: "delantero" },
};

export const ROLE_ORDER: SquadRole[] = ["star", "starter", "rotation", "secondary", "prospect"];
export const ROLE_LABEL: Record<SquadRole, string> = {
  star: "Estrellas",
  starter: "Titulares",
  rotation: "Rotación",
  secondary: "Secundarios",
  prospect: "Promesas",
};

export type RatingTone = "great" | "good" | "ok" | "bad";

/** Color de una nota de partido (escala 0-10). */
export function ratingTone(rating: number): RatingTone {
  if (rating >= 7.5) return "great";
  if (rating >= 6.8) return "good";
  if (rating >= 6) return "ok";
  return "bad";
}

/** Color de una media/atributo (escala 0-99). */
export function ovrTone(value: number): "elite" | "high" | "mid" | "low" {
  if (value >= 85) return "elite";
  if (value >= 78) return "high";
  if (value >= 70) return "mid";
  return "low";
}

/** Todo lo que la página de Plantilla necesita saber de un jugador, calculado una vez. */
export type SquadRow = {
  p: FcPlayer;
  id: string;
  line: Position;
  positions: PosCode[];
  ovr: number;
  pot: number;
  age: number;
  morale: number;
  role: SquadRole;
  wage: number;
  value: number;
  yearsLeft: number | null;
  injured: boolean;
  injuredUntil?: string;
  suspendedMatches: number;
  listed: boolean;
  loanListed: boolean;
  wantsOut: boolean;
  apps: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  rating: number;
  form: number[];
};

export function buildSquadRow(
  p: FcPlayer,
  stats: PlayerStats | undefined,
  extras: { listed: boolean; suspendedMatches: number; currentDate: string },
): SquadRow {
  const id = String(p.ID);
  const market = getPlayer(id);
  const dyn = stats?.dynamicStats;
  const form = stats?.formHistory ?? [];
  const injuredUntil = stats?.injuredUntilDate;
  const injured = injuredUntil
    ? injuredUntil > extras.currentDate.slice(0, 10)
    : (stats?.injuredUntil ?? 0) > 0;
  const ratingCount = Number(dyn?.seasonRatingCount ?? 0);
  const rating = Number(
    dyn?.seasonAverageRating ??
      (ratingCount > 0 ? Number(dyn?.seasonRatingTotal ?? 0) / ratingCount : 0),
  );
  return {
    p,
    id,
    line: mapEaPosition(p.Position),
    positions: buildPositions(p.Position, p["Alternative positions"]),
    ovr: Math.round(Number(dyn?.currentOVR ?? p.OVR)),
    pot: Math.round(Number(dyn?.potentialOVR ?? p.potential ?? p.OVR)),
    age: Number(p.Age) || 0,
    morale: Math.max(0, Math.min(100, Math.round(Number(stats?.morale ?? 70)))),
    role: stats?.squadRole ?? "secondary",
    wage: market?.contract?.wage ?? getPlayerAnnualWage(id),
    value: marketValueEuros(p),
    yearsLeft: market?.contract?.yearsLeft ?? null,
    injured,
    injuredUntil: injured ? injuredUntil : undefined,
    suspendedMatches: extras.suspendedMatches,
    listed: extras.listed,
    loanListed: !!market?.loanListed,
    wantsOut: !!stats?.mailboxWantsOut,
    apps: Number(stats?.appearances ?? dyn?.seasonAppearances ?? 0),
    minutes: Number(dyn?.seasonMinutes ?? 0),
    goals: Number(stats?.goals ?? dyn?.seasonGoals ?? 0),
    assists: Number(stats?.assists ?? dyn?.seasonAssists ?? 0),
    cleanSheets: Number(dyn?.seasonCleanSheets ?? stats?.cleanSheets ?? 0),
    rating: Number.isFinite(rating) ? rating : 0,
    form,
  };
}

/* ---- Filtros del tablón ---- */

export type NoticeFilter = "expiring" | "injured" | "suspended" | "unhappy" | "market" | "idle";

export const NOTICE_LABEL: Record<NoticeFilter, string> = {
  expiring: "Contratos que acaban",
  injured: "Lesionados",
  suspended: "Sancionados",
  unhappy: "Descontentos",
  market: "En venta o cesión",
  idle: "Promesas sin minutos",
};

export const isExpiring = (r: SquadRow) => r.yearsLeft !== null && r.yearsLeft <= 1;
export const isUnhappy = (r: SquadRow) => r.morale < 40 || r.wantsOut;

export function matchesNotice(r: SquadRow, filter: NoticeFilter, teamMatches: number): boolean {
  switch (filter) {
    case "expiring":
      return isExpiring(r);
    case "injured":
      return r.injured;
    case "suspended":
      return r.suspendedMatches > 0;
    case "unhappy":
      return isUnhappy(r);
    case "market":
      return r.listed || r.loanListed;
    case "idle":
      return r.role === "prospect" && r.minutes === 0 && teamMatches >= 3;
  }
}

/* ---- Orden ---- */

export type SortKey =
  "position" | "ovr" | "pot" | "age" | "wage" | "contract" | "morale" | "minutes" | "value";

export const SORT_LABEL: Record<SortKey, string> = {
  position: "Posición",
  ovr: "Media",
  pot: "Potencial",
  age: "Edad",
  wage: "Salario",
  contract: "Contrato",
  morale: "Satisfacción",
  minutes: "Minutos",
  value: "Valor",
};

const LINE_RANK: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

export function compareRows(a: SquadRow, b: SquadRow, key: SortKey): number {
  switch (key) {
    case "position":
      return LINE_RANK[a.line] - LINE_RANK[b.line] || b.ovr - a.ovr;
    case "ovr":
      return b.ovr - a.ovr || b.pot - a.pot;
    case "pot":
      return b.pot - a.pot || a.age - b.age;
    case "age":
      return a.age - b.age || b.ovr - a.ovr;
    case "wage":
      return b.wage - a.wage;
    case "contract":
      return (a.yearsLeft ?? 99) - (b.yearsLeft ?? 99) || b.ovr - a.ovr;
    case "morale":
      return a.morale - b.morale;
    case "minutes":
      return b.minutes - a.minutes || b.apps - a.apps;
    case "value":
      return b.value - a.value;
  }
}

/** Recuento por puesto concreto ("DFC 4 · LI 2 · LD 3"), según la posición principal. */
export function depthByPosition(rows: SquadRow[]): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const code = row.positions[0] ? posShort(row.positions[0]) : LINE_META[row.line].short;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()].map(([code, count]) => ({ code, count }));
}
