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

/**
 * Busca un fixture por id en TODAS las colecciones que pueden llegar a
 * /match: liga del usuario, copas (incl. playoffs de ascenso y de liga
 * de otros países), Champions, Europa/Conference y continental/fase L
 * (Libertadores/Sudamericana/AFC, supercopas, Intercontinental,
 * Concacaf y rondas clasificatorias).
 *
 * Auditoría 20-12-2026: había tres copias de esta búsqueda en match.tsx
 * y la de «volver de editar alineación» no miraba uclFixtures, así que
 * editar la alineación antes de la prórroga de una final de Champions
 * te echaba a /season sin partido. Una sola búsqueda para las tres
 * entradas (directa, vuelta de alineación y reanudar en vivo).
 */
export function findFixtureAnywhere(save: any, fixtureId: string): any | null {
  if (!save || !fixtureId) return null;
  let found = save.fixtures?.[save.myLeague]?.find((f: any) => f.id === fixtureId);
  if (found) return found;
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    found = list.find((f: any) => f.id === fixtureId);
    if (found) return found;
  }
  found = (save.uclFixtures ?? []).find((f: any) => f.id === fixtureId);
  if (found) return found;
  return (
    findFixtureInEuropeanCompetitions(save, fixtureId) ??
    findFixtureInContinental(save, fixtureId)
  );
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

/**
 * Tipos de evento que cuentan como gol en el marcador. La prórroga en
 * vivo solo contaba `goal`: un penalti o una falta directa marcados en
 * la prórroga salían en la crónica pero no en el marcador registrado
 * (auditoría finales 21-12-2026: prórroga 1-1 en eventos, 0-1 en el
 * resultado, y la final se decidía sin tanda).
 */
export function isGoalEventType(type: unknown): boolean {
  return (
    type === "goal" || type === "penalty_goal" || type === "free_kick_goal" || type === "own_goal"
  );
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

/**
 * Resolución de una eliminatoria decisiva jugada en vivo (auditoría
 * vuelta 21-12-2026). Antes cada competición decidía por su cuenta si
 * ofrecía prórroga: Europa miraba el global, el playoff de ascenso su
 * tiebreak, y la vuelta de fase L/continental (Concacaf, previas,
 * Libertadores/Sudamericana/AFC) no ofrecía nada — el global empatado
 * se resolvía con penaltis deterministas inventados al progresar la
 * competición, sin que Álvaro jugara la tanda.
 *
 * La regla es la de la simulación CPU de cada competición:
 * - Europa (Champions/Europa/Conference) vuelta y final: prórroga y
 *   penaltis si el global sigue empatado.
 * - Playoff de ascenso: su tiebreak (prórroga+penaltis, penaltis
 *   directos, prórroga y ventaja deportiva, o ventaja sin prórroga).
 * - Playoff de liga: prórroga+penaltis (MLS wildcard/primera ronda y
 *   liguilla según tiebreak: penaltis directos o ventaja).
 * - Fase L y continental a doble partido: penaltis directos si el
 *   global queda empatado (sin prórroga, como en CPU).
 * - Partido único eliminatorio (copa nacional, supercopa,
 *   Intercontinental, final continental): prórroga y penaltis.
 */
export type TieResolution =
  | "extra-time"
  | "direct-penalties"
  | "extra-time-advantage"
  | "advantage"
  | null;

/** Ida de una vuelta, buscada en todas las colecciones que llegan a /match. */
export function findFirstLegFixture(save: any, fixture: any): any | null {
  if (!save || !fixture) return null;
  if (fixture.promotionPlayoff?.leg === 2) {
    for (const list of Object.values(save.cupFixtures ?? {})) {
      if (!Array.isArray(list)) continue;
      const leg1 = (list as any[]).find(
        (candidate) =>
          candidate.promotionPlayoff?.tieId === fixture.promotionPlayoff.tieId &&
          candidate.promotionPlayoff?.leg === 1,
      );
      if (leg1) return leg1;
    }
    return null;
  }
  if (fixture.leaguePlayoff?.leg === 2) {
    const list = save.fixtures?.[fixture.league] ?? [];
    return (
      list.find(
        (candidate: any) =>
          candidate.leaguePlayoff?.tieId === fixture.leaguePlayoff.tieId &&
          candidate.leaguePlayoff?.leg === 1,
      ) ?? null
    );
  }
  const round = String(fixture.round ?? "");
  if (round.endsWith("-Leg2")) {
    const leg1Round = round.replace(/Leg2$/, "Leg1");
    const lists = [save.uclFixtures, save.uelFixtures, save.ueclFixtures];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      const leg1 = list.find(
        (candidate: any) =>
          candidate.round === leg1Round &&
          ((candidate.homeId === fixture.awayId && candidate.awayId === fixture.homeId) ||
            (candidate.homeId === fixture.homeId && candidate.awayId === fixture.awayId)),
      );
      if (leg1) return leg1;
    }
    return null;
  }
  if (String(fixture.id ?? "").endsWith("-l2")) {
    const leg1Id = String(fixture.id).replace(/-l2$/, "-l1");
    const lists = [
      save.faseL?.fixtures,
      save.libertadoresFixtures,
      save.sudamericanaFixtures,
      save.afcFixtures,
    ];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      const leg1 = list.find((candidate: any) => candidate.id === leg1Id);
      if (leg1) return leg1;
    }
    return null;
  }
  return null;
}

/**
 * Global de la eliminatoria para el local y el visitante de la vuelta,
 * sumando por equipo (no por orientación de la ida: si una partida
 * antigua trae la ida con la misma orientación, el global sigue
 * siendo el de cada club). Sin ida, es el marcador del partido.
 */
export function aggregateGoalsAtScores(
  save: any,
  fixture: any,
  homeGoals: number,
  awayGoals: number,
): { home: number; away: number } {
  const totals = new Map<string, number>([
    [fixture.homeId, homeGoals],
    [fixture.awayId, awayGoals],
  ]);
  const leg1 = findFirstLegFixture(save, fixture);
  if (leg1?.result) {
    totals.set(leg1.homeId, (totals.get(leg1.homeId) ?? 0) + Number(leg1.result.homeGoals ?? 0));
    totals.set(leg1.awayId, (totals.get(leg1.awayId) ?? 0) + Number(leg1.result.awayGoals ?? 0));
  }
  return {
    home: totals.get(fixture.homeId) ?? homeGoals,
    away: totals.get(fixture.awayId) ?? awayGoals,
  };
}

function hasSecondLeg(save: any, fixture: any): boolean {
  if (fixture.promotionPlayoff) {
    return Object.values(save?.cupFixtures ?? {})
      .filter(Array.isArray)
      .flat()
      .some(
        (candidate: any) =>
          candidate.promotionPlayoff?.tieId === fixture.promotionPlayoff.tieId &&
          candidate.promotionPlayoff?.leg === 2,
      );
  }
  if (fixture.leaguePlayoff) {
    return (save?.fixtures?.[fixture.league] ?? []).some(
      (candidate: any) =>
        candidate.leaguePlayoff?.tieId === fixture.leaguePlayoff.tieId &&
        candidate.leaguePlayoff?.leg === 2,
    );
  }
  return false;
}

/**
 * Qué toca tras el 90' (o tras la prórroga registrada) en un partido
 * decisivo con ese marcador: prórroga, penaltis directos, prórroga con
 * ventaja deportiva, ventaja sin prórroga, o nada (partido no decisivo
 * o eliminatoria ya resuelta por el global).
 */
export function decisiveTieResolution(
  save: any,
  fixture: any,
  homeGoals: number,
  awayGoals: number,
): TieResolution {
  if (!fixture) return null;
  if (fixture.result?.penalties) return null;
  const extraTimePlayed = Boolean(fixture.result?.extraTime);
  const aggregate = aggregateGoalsAtScores(save, fixture, homeGoals, awayGoals);
  const aggregateTied = aggregate.home === aggregate.away;
  const matchTied = homeGoals === awayGoals;

  const afterExtraTime = (resolution: TieResolution): TieResolution => {
    if (!extraTimePlayed) return resolution;
    // Prórroga ya jugada y global aún empatado: toca tanda, salvo que
    // la regla sea ventaja deportiva (clasifica el mejor clasificado).
    if (!aggregateTied) return null;
    // Ventaja deportiva tras la prórroga: clasifica el mejor
    // clasificado y no se ofrece otra prórroga ni tanda.
    if (resolution === "extra-time-advantage") return null;
    return resolution === "extra-time" ? "direct-penalties" : resolution;
  };

  if (fixture.promotionPlayoff) {
    const decisive = fixture.promotionPlayoff.leg === 2 || !hasSecondLeg(save, fixture);
    if (!decisive || !aggregateTied) return null;
    const rule = fixture.promotionPlayoff.tiebreak ?? "penalties";
    if (rule === "penalties-no-extra-time") return "direct-penalties";
    if (rule === "advantage-after-extra-time") return afterExtraTime("extra-time-advantage");
    if (rule === "advantage-no-extra-time" || rule === "advantage") return "advantage";
    return afterExtraTime("extra-time");
  }

  if (fixture.leaguePlayoff) {
    const rule = fixture.leaguePlayoff.tiebreak ?? "penalties";
    if (fixture.leaguePlayoff.kind === "mls-playoff") {
      // MLS: cada partido decide por sí mismo, sin global.
      if (!matchTied) return null;
      return rule === "penalties-no-extra-time"
        ? "direct-penalties"
        : afterExtraTime("extra-time");
    }
    const decisive = fixture.leaguePlayoff.leg === 2 || !hasSecondLeg(save, fixture);
    if (!decisive || !aggregateTied) return null;
    if (rule === "advantage") return "advantage";
    if (rule === "penalties-no-extra-time") return "direct-penalties";
    return afterExtraTime("extra-time");
  }

  const round = String(fixture.round ?? "");
  const league = String(fixture.league ?? "");
  const isContinentalOrFaseL =
    Boolean(fixture.faseLCompetition) ||
    ["libertadores", "sudamericana", "afc"].includes(league);
  if (isContinentalOrFaseL) {
    // Vuelta a doble partido: penaltis directos si el global empata,
    // la misma regla que la simulación CPU de estas competiciones.
    if (String(fixture.id ?? "").endsWith("-l2") || /·\s*Vuelta$/.test(round)) {
      return aggregateTied ? "direct-penalties" : null;
    }
    // Partido único eliminatorio: prórroga y penaltis.
    if (isLiveKnockoutFixture(fixture)) {
      return matchTied ? afterExtraTime("extra-time") : null;
    }
    return null;
  }

  const isEuropean =
    fixture.competition === "ucl" ||
    fixture.competition === "uel" ||
    fixture.competition === "uecl" ||
    Boolean(fixture.europeanCompetition);
  if (isEuropean && !fixture.faseLCompetition) {
    if (round.endsWith("-Leg2")) return aggregateTied ? afterExtraTime("extra-time") : null;
    if (round === "Final") return matchTied ? afterExtraTime("extra-time") : null;
    return null;
  }

  // Copa nacional a partido único.
  if (fixture.competition === "cup") {
    return matchTied ? afterExtraTime("extra-time") : null;
  }
  return null;
}
