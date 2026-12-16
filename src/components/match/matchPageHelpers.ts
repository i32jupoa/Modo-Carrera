/**
 * Fase M: helpers puros de la pantalla de partido, extraídos tal cual de
 * `src/routes/match.tsx` (7.697 líneas) para trocear el gigante sin cambiar
 * comportamiento: nombre de liga, alineación/formación, tiempo añadido,
 * eliminatorias de ascenso y normalización del resultado en vivo.
 */
import type { SaveGame } from "@/lib/store";
import type { Fixture } from "@/lib/season";
import { FORMATION_COORDINATES, type FormationName } from "@/lib/formations";
import { LEAGUES, type LeagueId } from "@/data/teams";

// Helper to get league name from league ID
export function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

export function getLineupPlayerIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((player: any) => String(typeof player === "string" ? player : (player?.id ?? "")))
    .filter((id: string) => id.length > 0);
}

export const DEFAULT_FORMATION: FormationName = "Táctica 4-4-2";
export type AddedTimePeriod = "firstHalf" | "secondHalf" | "extraFirstHalf" | "extraSecondHalf";
export type StoppageTimes = {
  firstHalf: number;
  secondHalf: number;
  extraFirstHalf: number;
  extraSecondHalf: number;
};

export function normalizeFormation(value: unknown): FormationName {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(FORMATION_COORDINATES, value)
    ? (value as FormationName)
    : DEFAULT_FORMATION;
}

export function normalizeStoppageTimes(result: any): StoppageTimes {
  const existing = result?.stoppageTime;
  const valid = (value: any, fallback: number) =>
    Number.isFinite(Number(value)) && Number(value) >= 1 && Number(value) <= 10
      ? Math.round(Number(value))
      : fallback;
  if (existing && typeof existing === "object") {
    return {
      firstHalf: valid(existing.firstHalf, 2),
      secondHalf: valid(existing.secondHalf, 4),
      extraFirstHalf: valid(existing.extraFirstHalf, 1),
      extraSecondHalf: valid(existing.extraSecondHalf, 2),
    };
  }
  const events = Array.isArray(result?.events) ? result.events : [];
  const cards = Array.isArray(result?.cards) ? result.cards : [];
  const injuries = Array.isArray(result?.injuries) ? result.injuries : [];
  const subs = Array.isArray(result?.substitutions) ? result.substitutions : [];
  const highlights = Array.isArray(result?.highlights) ? result.highlights : [];
  const etEvents = Array.isArray(result?.extraTime?.events) ? result.extraTime.events : [];
  const etSubs = Array.isArray(result?.extraTime?.substitutions)
    ? result.extraTime.substitutions
    : [];
  const countBetween = (items: any[], start: number, end: number) =>
    items.filter((x: any) => Number(x?.minute ?? -1) > start && Number(x?.minute ?? -1) <= end)
      .length;
  const estimate = (start: number, end: number, extra = false) => {
    const periodEvents = countBetween(extra ? etEvents : events, start, end);
    const periodCards = extra ? 0 : countBetween(cards, start, end);
    const periodInjuries = extra ? 0 : countBetween(injuries, start, end);
    const periodSubs = countBetween(extra ? etSubs : subs, start, end);
    const periodVar = extra
      ? 0
      : highlights.filter(
          (x: any) =>
            Number(x?.minute ?? -1) > start &&
            Number(x?.minute ?? -1) <= end &&
            x?.type === "var_disallowed",
        ).length;
    // Usually 2–4 minutes before incidents; additional delays can push it to 8–10.
    const base = 2 + Math.floor(Math.random() * 3);
    const incidentLoad =
      periodEvents * 0.25 +
      periodCards * 0.35 +
      periodInjuries * 1.15 +
      periodSubs * 0.4 +
      periodVar * 0.75;
    return Math.max(1, Math.min(10, base + Math.floor(incidentLoad)));
  };
  return {
    firstHalf: estimate(0, 45),
    secondHalf: estimate(45, 90),
    extraFirstHalf: estimate(90, 105, true),
    extraSecondHalf: estimate(105, 120, true),
  };
}

export function promotionAggregateTiedAtScores(
  save: SaveGame | null | undefined,
  fixture: Fixture | null | undefined,
  homeGoals: number,
  awayGoals: number,
): boolean {
  const metadata = fixture?.promotionPlayoff;
  if (!save || !fixture || !metadata || metadata.leg !== 2) return false;
  let leg1: Fixture | undefined;
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    leg1 = list.find(
      (candidate) =>
        candidate.promotionPlayoff?.tieId === metadata.tieId &&
        candidate.promotionPlayoff.leg === 1,
    );
    if (leg1) break;
  }
  if (!leg1?.result) return false;
  const totals = new Map<string, number>([
    [leg1.homeId, leg1.result.homeGoals],
    [leg1.awayId, leg1.result.awayGoals],
  ]);
  totals.set(fixture.homeId, (totals.get(fixture.homeId) ?? 0) + homeGoals);
  totals.set(fixture.awayId, (totals.get(fixture.awayId) ?? 0) + awayGoals);
  return (totals.get(fixture.homeId) ?? 0) === (totals.get(fixture.awayId) ?? 0);
}

/**
 * F2: ¿este partido decide la eliminatoria y sigue empatada? Vuelta con
 * global empatado o partido único empatado. La regla de desempate
 * (ventaja deportiva / penaltis directos) decide qué viene después.
 */
export function promotionTieLevelAtScores(
  save: SaveGame | null | undefined,
  fixture: Fixture | null | undefined,
  homeGoals: number,
  awayGoals: number,
): boolean {
  const metadata = fixture?.promotionPlayoff;
  if (!save || !fixture || !metadata) return false;
  if (metadata.leg === 2) {
    return promotionAggregateTiedAtScores(save, fixture, homeGoals, awayGoals);
  }
  const hasSecondLeg = Object.values(save.cupFixtures ?? {})
    .filter(Array.isArray)
    .flat()
    .some(
      (candidate: Fixture) =>
        candidate.promotionPlayoff?.tieId === metadata.tieId &&
        candidate.promotionPlayoff?.leg === 2,
    );
  return !hasSecondLeg && homeGoals === awayGoals;
}

export function getEuropeanFixtureList(save: any, competition?: string): any[] {
  if (competition === "uel") return Array.isArray(save?.uelFixtures) ? save.uelFixtures : [];
  if (competition === "uecl") return Array.isArray(save?.ueclFixtures) ? save.ueclFixtures : [];
  return [];
}

export function findFixtureInEuropeanCompetitions(save: any, fixtureId: string): any | null {
  for (const [competition, list] of [
    ["uel", save?.uelFixtures],
    ["uecl", save?.ueclFixtures],
  ] as const) {
    if (!Array.isArray(list)) continue;
    const found = list.find((f: any) => f.id === fixtureId);
    if (found) return { ...found, europeanCompetition: competition };
  }
  return null;
}

/** Continental (LIB/SUD/AFC) y fase L (supercopas/Concacaf/Mundial/previas). */
export function findFixtureInContinental(save: any, fixtureId: string): any | null {
  const lists = [
    save?.libertadoresFixtures,
    save?.sudamericanaFixtures,
    save?.afcFixtures,
    save?.faseL?.fixtures,
  ];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    const found = list.find((f: any) => f.id === fixtureId);
    if (found) return found;
  }
  return null;
}

/** Eliminatoria a partido único: empate en vivo = prórroga/penaltis. */
export function isLiveKnockoutFixture(fixture: any): boolean {
  if (!fixture) return false;
  if (fixture.liveKnockout) return true;
  const league = String(fixture.league ?? "");
  if (["libertadores", "sudamericana", "afc"].includes(league)) {
    const round = String(fixture.round ?? "");
    return /^(Final|Cuartos|Semifinales)$/.test(round);
  }
  return fixture.competition === "cup" && !fixture.faseLCompetition;
}

export function europeanCompetitionOf(fixture: any): "uel" | "uecl" | undefined {
  const value = fixture?.europeanCompetition;
  return value === "uel" || value === "uecl" ? value : undefined;
}

export function isEuropeanFixture(fixture: any): boolean {
  return !!europeanCompetitionOf(fixture);
}

export function normalizeLiveArray(value: any): any[] {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

export function mergeMatchSubstitutions(result: any): any[] {
  const regular = normalizeLiveArray(result?.substitutions);
  const extraTime = normalizeLiveArray(result?.extraTime?.substitutions);
  const merged = [...regular, ...extraTime];
  const seen = new Set<string>();
  return merged
    .filter((sub: any) => {
      const key = [
        Number(sub?.minute ?? 0),
        sub?.team ?? "",
        sub?.playerOutId ?? sub?.outId ?? "",
        sub?.playerInId ?? sub?.inId ?? "",
      ].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a: any, b: any) => Number(a?.minute ?? 0) - Number(b?.minute ?? 0));
}

export function normalizeLiveResult(rawResult: any): any {
  const r = rawResult && typeof rawResult === "object" ? { ...rawResult } : {};
  r.events = normalizeLiveArray(r.events);
  r.cards = normalizeLiveArray(r.cards);
  r.highlights = normalizeLiveArray(r.highlights);
  r.substitutions = mergeMatchSubstitutions(r);
  r.injuries = normalizeLiveArray(r.injuries);
  r.homeGoals = Number.isFinite(Number(r.homeGoals)) ? Number(r.homeGoals) : 0;
  r.awayGoals = Number.isFinite(Number(r.awayGoals)) ? Number(r.awayGoals) : 0;
  if (r.extraTime && typeof r.extraTime === "object") {
    r.extraTime = {
      ...r.extraTime,
      events: normalizeLiveArray(r.extraTime.events),
      substitutions: normalizeLiveArray(r.extraTime.substitutions),
      homeGoals: Number.isFinite(Number(r.extraTime.homeGoals)) ? Number(r.extraTime.homeGoals) : 0,
      awayGoals: Number.isFinite(Number(r.extraTime.awayGoals)) ? Number(r.extraTime.awayGoals) : 0,
    };
  }
  if (r.penalties && typeof r.penalties === "object") {
    r.penalties = {
      ...r.penalties,
      shootout: normalizeLiveArray(r.penalties.shootout),
      homeGoals: Number.isFinite(Number(r.penalties.homeGoals)) ? Number(r.penalties.homeGoals) : 0,
      awayGoals: Number.isFinite(Number(r.penalties.awayGoals)) ? Number(r.penalties.awayGoals) : 0,
    };
  }
  r.homeLineup = normalizeLiveArray(r.homeLineup);
  r.awayLineup = normalizeLiveArray(r.awayLineup);
  if (!Number.isFinite(Number(r.xgHome))) r.xgHome = r.homeGoals;
  if (!Number.isFinite(Number(r.xgAway))) r.xgAway = r.awayGoals;
  return r;
}

export type Phase = "preview" | "playing" | "done" | "extra_time" | "penalty_order" | "penalties";
