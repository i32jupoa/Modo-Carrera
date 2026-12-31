// Match statistics + player ratings engine.
// Pure functions: no side effects, no store access.

import type { Player } from "@/data/players";
import { type PosCode } from "@/lib/positions";
import { moraleFormDelta } from "@/lib/moraleForm";

// Funciones auxiliares para determinar tipo de jugador basado en posiciones específicas
function isGoalkeeper(positions: PosCode[]): boolean {
  return positions.includes("GK");
}

function isDefensive(positions: PosCode[]): boolean {
  return positions.some((p) => ["DFC", "LD", "LI"].includes(p));
}

function isMidfield(positions: PosCode[]): boolean {
  return positions.some((p) => ["MCD", "MC", "MCO", "MD", "MI"].includes(p));
}

function isAttacking(positions: PosCode[]): boolean {
  return positions.some((p) => ["ED", "EI", "DC", "MCO"].includes(p));
}

export type TeamStats = {
  possession: number; // 0..100
  shots: number;
  shotsOnTarget: number;
  corners: number;
  fouls: number;
  offsides: number;
  passes: number;
  passesCompleted: number;
  passAccuracy: number; // 0..100
  saves: number;
  xg: number;
};

export type MinuteDelta = {
  minute: number;
  team: "home" | "away";
  shot: number;
  shotOnTarget: number;
  corner: number;
  foul: number;
  offside: number;
  passes: number;
  passesCompleted: number;
  xg: number;
};

export type MatchStats = {
  home: TeamStats;
  away: TeamStats;
  timeline: MinuteDelta[];
};

export type PlayerRating = {
  playerId: string;
  playerName: string;
  team: "home" | "away";
  position: string;
  rating: number;
  goals: number;
  assists: number;
  saves: number;
  yellow: number;
  red: boolean;
  minutes: number;
};

const rnd = () => Math.random();
const between = (min: number, max: number) => min + rnd() * (max - min);
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function emptyStats(): TeamStats {
  return {
    possession: 50,
    shots: 0,
    shotsOnTarget: 0,
    corners: 0,
    fouls: 0,
    offsides: 0,
    passes: 0,
    passesCompleted: 0,
    passAccuracy: 0,
    saves: 0,
    xg: 0,
  };
}

function emptyDelta(minute: number, team: "home" | "away"): MinuteDelta {
  return {
    minute,
    team,
    shot: 0,
    shotOnTarget: 0,
    corner: 0,
    foul: 0,
    offside: 0,
    passes: 0,
    passesCompleted: 0,
    xg: 0,
  };
}

export type StatsInput = {
  xgHome: number;
  xgAway: number;
  homeGoals: number;
  awayGoals: number;
  homeGoalMinutes: number[];
  awayGoalMinutes: number[];
  homeStrength: number;
  awayStrength: number;
  firstMinute?: number;
  lastMinute?: number;
  /** Clima/árbitro/derbi: faltas y precisión de pase (neutro = 1 / 0). */
  foulMultiplier?: number;
  passAccuracyDelta?: number;
  /** Formación: puntos de posesión por superioridad en medio campo. */
  possessionDelta?: number;
  /** Fondo de liga: la timeline se descarta al guardar; no generarla. */
  skipTimeline?: boolean;
};

/**
 * Builds coherent match statistics and a minute-by-minute timeline so the UI
 * can render them live while the clock runs.
 */
export function buildMatchStats(input: StatsInput): MatchStats {
  const first = input.firstMinute ?? 1;
  const last = input.lastMinute ?? 90;
  const span = Math.max(1, last - first + 1);

  const home = emptyStats();
  const away = emptyStats();

  home.xg = Math.round(input.xgHome * 100) / 100;
  away.xg = Math.round(input.xgAway * 100) / 100;

  // Possession derives from relative strength + relative xG, with noise.
  const strengthShare = input.homeStrength / Math.max(1, input.homeStrength + input.awayStrength);
  const xgShare = input.xgHome / Math.max(0.1, input.xgHome + input.xgAway);
  const rawPossession = (strengthShare * 0.55 + xgShare * 0.45) * 100 + between(-6, 6) + (input.possessionDelta ?? 0);
  home.possession = Math.round(clamp(rawPossession, 28, 72));
  away.possession = 100 - home.possession;

  // Shots follow xG with realistic conversion noise, never below the goals scored.
  const shotsFrom = (xg: number, goals: number) =>
    Math.max(goals, Math.round(xg / between(0.09, 0.15)) + Math.round(between(0, 3)));
  home.shots = clamp(shotsFrom(input.xgHome, input.homeGoals), 2, 34);
  away.shots = clamp(shotsFrom(input.xgAway, input.awayGoals), 2, 34);

  home.shotsOnTarget = clamp(
    Math.max(input.homeGoals, Math.round(home.shots * between(0.3, 0.5))),
    input.homeGoals,
    home.shots,
  );
  away.shotsOnTarget = clamp(
    Math.max(input.awayGoals, Math.round(away.shots * between(0.3, 0.5))),
    input.awayGoals,
    away.shots,
  );

  home.corners = clamp(Math.round(home.shots * between(0.35, 0.75)), 0, 18);
  away.corners = clamp(Math.round(away.shots * between(0.35, 0.75)), 0, 18);

  const foulMultiplier = input.foulMultiplier ?? 1;
  home.fouls = Math.round(between(6, 16) * (span / 90) * foulMultiplier);
  away.fouls = Math.round(between(6, 16) * (span / 90) * foulMultiplier);
  home.offsides = Math.round(between(0, 4) * (span / 90));
  away.offsides = Math.round(between(0, 4) * (span / 90));

  // Saves = opponent shots on target that were not goals.
  home.saves = Math.max(0, away.shotsOnTarget - input.awayGoals);
  away.saves = Math.max(0, home.shotsOnTarget - input.homeGoals);

  // Passes scale with possession and quality.
  const totalPasses = Math.round(between(780, 1080) * (span / 90));
  home.passes = Math.round((totalPasses * home.possession) / 100);
  away.passes = totalPasses - home.passes;
  const accFor = (strength: number) =>
    clamp(58 + (strength - 60) * 0.75 + between(-4, 4) + (input.passAccuracyDelta ?? 0), 58, 93);
  const homeAcc = accFor(input.homeStrength);
  const awayAcc = accFor(input.awayStrength);
  home.passesCompleted = Math.round((home.passes * homeAcc) / 100);
  away.passesCompleted = Math.round((away.passes * awayAcc) / 100);
  home.passAccuracy = Math.round(homeAcc);
  away.passAccuracy = Math.round(awayAcc);

  // ---- Minute-by-minute distribution -------------------------------------
  if (input.skipTimeline) return { home, away, timeline: [] };
  const timeline: MinuteDelta[] = [];
  const buckets = new Map<string, MinuteDelta>();
  const getBucket = (minute: number, team: "home" | "away") => {
    const key = `${minute}-${team}`;
    let b = buckets.get(key);
    if (!b) {
      b = emptyDelta(minute, team);
      buckets.set(key, b);
      timeline.push(b);
    }
    return b;
  };

  const randomMinute = () => first + Math.floor(rnd() * span);

  const distribute = (
    team: "home" | "away",
    key: keyof MinuteDelta,
    total: number,
    reserved: number[] = [],
  ) => {
    let remaining = total;
    for (const m of reserved) {
      if (remaining <= 0) break;
      const b = getBucket(clamp(m, first, last), team);
      (b[key] as number) += 1;
      remaining--;
    }
    for (let i = 0; i < remaining; i++) {
      const b = getBucket(randomMinute(), team);
      (b[key] as number) += 1;
    }
  };

  // Goals always have a shot + shot on target in the same minute.
  distribute("home", "shot", home.shots, input.homeGoalMinutes);
  distribute("away", "shot", away.shots, input.awayGoalMinutes);
  distribute("home", "shotOnTarget", home.shotsOnTarget, input.homeGoalMinutes);
  distribute("away", "shotOnTarget", away.shotsOnTarget, input.awayGoalMinutes);
  distribute("home", "corner", home.corners);
  distribute("away", "corner", away.corners);
  distribute("home", "foul", home.fouls);
  distribute("away", "foul", away.fouls);
  distribute("home", "offside", home.offsides);
  distribute("away", "offside", away.offsides);

  // xG accumulates on shot minutes, proportionally.
  const spreadXg = (team: "home" | "away", totalXg: number, totalShots: number) => {
    if (totalShots <= 0) return;
    const shotBuckets = timeline.filter((b) => b.team === team && b.shot > 0);
    const shotSum = shotBuckets.reduce((s, b) => s + b.shot, 0) || 1;
    for (const b of shotBuckets) b.xg += (totalXg * b.shot) / shotSum;
  };
  spreadXg("home", home.xg, home.shots);
  spreadXg("away", away.xg, away.shots);

  // Passes spread evenly minute by minute.
  for (let m = first; m <= last; m++) {
    const h = getBucket(m, "home");
    h.passes += Math.round(home.passes / span);
    h.passesCompleted += Math.round(home.passesCompleted / span);
    const a = getBucket(m, "away");
    a.passes += Math.round(away.passes / span);
    a.passesCompleted += Math.round(away.passesCompleted / span);
  }

  timeline.sort((a, b) => a.minute - b.minute);
  return { home, away, timeline };
}

/** Accumulates the timeline up to (and including) a given minute. */
export function accumulateStats(
  stats: MatchStats,
  minute: number,
): { home: TeamStats; away: TeamStats } {
  const home = emptyStats();
  const away = emptyStats();
  home.xg = 0;
  away.xg = 0;

  for (const d of stats.timeline) {
    if (d.minute > minute) continue;
    const t = d.team === "home" ? home : away;
    t.shots += d.shot;
    t.shotsOnTarget += d.shotOnTarget;
    t.corners += d.corner;
    t.fouls += d.foul;
    t.offsides += d.offside;
    t.passes += d.passes;
    t.passesCompleted += d.passesCompleted;
    t.xg += d.xg;
  }

  home.saves = Math.min(stats.home.saves, Math.max(0, away.shotsOnTarget));
  away.saves = Math.min(stats.away.saves, Math.max(0, home.shotsOnTarget));
  home.xg = Math.round(home.xg * 100) / 100;
  away.xg = Math.round(away.xg * 100) / 100;
  home.passAccuracy = home.passes > 0 ? Math.round((home.passesCompleted / home.passes) * 100) : 0;
  away.passAccuracy = away.passes > 0 ? Math.round((away.passesCompleted / away.passes) * 100) : 0;

  const totalPoss = home.passes + away.passes;
  if (totalPoss > 0) {
    home.possession = Math.round((home.passes / totalPoss) * 100);
    away.possession = 100 - home.possession;
  } else {
    home.possession = 50;
    away.possession = 50;
  }
  return { home, away };
}

// ---------------------------------------------------------------------------
// Player ratings (1-10)
// ---------------------------------------------------------------------------

export type RatingInput = {
  homeXI: Player[];
  awayXI: Player[];
  homeGoals: number;
  awayGoals: number;
  goals: Array<{ team: "home" | "away"; scorerId: string; assistId?: string; ownGoal?: boolean }>;
  cards: Array<{
    team: "home" | "away";
    playerId: string;
    cardType: "yellow" | "red";
    isSecondYellow?: boolean;
    minute: number;
  }>;
  minutesPlayed: Record<string, number>;
  homeSaves: number;
  awaySaves: number;
  penaltiesMissed?: Array<{ playerId: string }>;
};

export function computePlayerRatings(input: RatingInput): {
  ratings: PlayerRating[];
  mvp: PlayerRating | null;
} {
  const ratings: PlayerRating[] = [];

  // Conteos por jugador una sola vez (antes: filter por participante).
  const goalsBy = new Map<string, number>();
  const ownGoalsBy = new Map<string, number>();
  const assistsBy = new Map<string, number>();
  for (const g of input.goals) {
    if (g.scorerId) {
      if (g.ownGoal) ownGoalsBy.set(g.scorerId, (ownGoalsBy.get(g.scorerId) ?? 0) + 1);
      else goalsBy.set(`${g.team}:${g.scorerId}`, (goalsBy.get(`${g.team}:${g.scorerId}`) ?? 0) + 1);
    }
    if (g.assistId) assistsBy.set(g.assistId, (assistsBy.get(g.assistId) ?? 0) + 1);
  }
  const yellowBy = new Map<string, number>();
  const redBy = new Set<string>();
  for (const c of input.cards) {
    if (c.cardType === "yellow" || c.isSecondYellow)
      yellowBy.set(c.playerId, (yellowBy.get(c.playerId) ?? 0) + 1);
    if (c.cardType === "red" || c.isSecondYellow) redBy.add(c.playerId);
  }
  const missedPenBy = new Map<string, number>();
  for (const x of input.penaltiesMissed ?? [])
    missedPenBy.set(x.playerId, (missedPenBy.get(x.playerId) ?? 0) + 1);

  const build = (xi: Player[], team: "home" | "away") => {
    const scored = team === "home" ? input.homeGoals : input.awayGoals;
    const conceded = team === "home" ? input.awayGoals : input.homeGoals;
    const teamSaves = team === "home" ? input.homeSaves : input.awaySaves;
    const resultMod = scored > conceded ? 0.4 : scored === conceded ? 0 : -0.35;

    for (const p of xi) {
      const minutes = input.minutesPlayed[p.id] ?? 90;
      const goals = goalsBy.get(`${team}:${p.id}`) ?? 0;
      const ownGoals = ownGoalsBy.get(p.id) ?? 0;
      const assists = assistsBy.get(p.id) ?? 0;
      const yellow = yellowBy.get(p.id) ?? 0;
      const red = redBy.has(p.id);
      const saves = isGoalkeeper(p.positions) ? teamSaves : 0;
      const missedPen = missedPenBy.get(p.id) ?? 0;

      // Positional baseline is deliberately moderate so defenders and midfielders
      // can earn strong ratings from team performance, not only goal contributions.
      let r = 6.35;

      // Quality influences consistency, but must not dominate match performance.
      r += ((p.rating - 72) / 100) * 0.8;
      // Moral/forma: en racha se juega suelto y la nota lo refleja un poco
      // (±0,29 máx.); acotado para que la forma no se autoalimente sin fin.
      r += moraleFormDelta(p) * 0.18;
      // Vuelta gradual: sin ritmo, la nota también lo nota un poco.
      r += (p.recoveryDelta ?? 0) * 0.12;

      // Attacking contributions.
      const goalBonus = isAttacking(p.positions)
        ? 1.0
        : isMidfield(p.positions)
          ? 1.25
          : isDefensive(p.positions)
            ? 1.5
            : 2.5;
      r += goals * goalBonus;
      r += assists * 0.75;

      // Goalkeeper / defensive contributions.
      if (isGoalkeeper(p.positions)) {
        r += saves * 0.16;
        r += conceded === 0 ? 0.9 : -conceded * 0.25;
      } else if (isDefensive(p.positions)) {
        r += conceded === 0 ? 0.75 : -conceded * 0.12;
        r += resultMod > 0 ? 0.12 : 0;
      } else if (isMidfield(p.positions)) {
        r += conceded === 0 ? 0.15 : -conceded * 0.035;
        r += assists * 0.15;
      }

      // Penalties.
      r -= yellow * 0.28;
      if (red) r -= 1.6;
      r -= ownGoals * 1.6;
      r -= missedPen * 0.9;

      // Result and time on the pitch.
      r += resultMod;
      if (minutes < 90) r -= ((90 - minutes) / 90) * 0.35;

      // Small random spread for the intangibles.
      r += between(-0.25, 0.25);

      ratings.push({
        playerId: p.id,
        playerName: p.name,
        team,
        position: p.positions[0] || "MC",
        rating: Math.round(clamp(r, 3, 10) * 10) / 10,
        goals,
        assists,
        saves,
        yellow,
        red,
        minutes,
      });
    }
  };

  build(input.homeXI, "home");
  build(input.awayXI, "away");

  const mvp = ratings.length
    ? ratings.reduce((best, cur) => (cur.rating > best.rating ? cur : best))
    : null;

  return { ratings, mvp };
}
