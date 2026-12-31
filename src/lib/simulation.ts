import { getLeagueTier, teamsByLeague, type Team } from "@/data/teams";
import { type Player, getPlayerShootingStats, getPlayerCreativeStats } from "@/data/players";
import {
  buildMatchStats,
  computePlayerRatings,
  type MatchStats,
  type PlayerRating,
} from "@/lib/matchStats";
import {
  tacticsModifiers,
  resolveMatchTactics,
  tacticalMatchupMultiplier,
  TACTICAL_SYSTEMS,
  type TeamTactics,
} from "@/lib/teamTactics";
import { type PosCode } from "@/lib/positions";
import { type FormationName } from "@/lib/formations";
import { drainPerMinute, fatigueInjuryRisk, staminaRatingDelta } from "@/lib/liveMatch";
import type { MatchPostReport } from "@/lib/matchReport";
import { resolveMatchProfile, type LeagueMatchProfile } from "@/lib/leagueMatchProfiles";
import type { MatchMinuteContext } from "@/lib/matchTime";
import { moraleFormDelta } from "@/lib/moraleForm";
import { relapseDurationDays, relapseRiskForMinutes } from "@/lib/injuryRecovery";
import { neutralMatchContext, type MatchContext } from "@/lib/matchContext";
import { decideCpuSubs, type CpuPosture, type UserPlan } from "@/lib/cpuSubs";
import {
  formationModifiers,
  formationPossessionDelta,
  formationProfile,
  formationXgFactor,
  slotAssistFactor,
  slotRatingPenalty,
  slotScorerFactor,
} from "@/lib/formationEffect";

export type { MatchStats, PlayerRating };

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

/**
 * Tactics as configured by the manager in "Editar alineación / Tácticas".
 * The engine honours both the play style (which changes how many chances the
 * team creates and concedes) and the designated set-piece takers / captain.
 */
export type SimTactics = Partial<TeamTactics>;

/**
 * Plan guardado del usuario para los tramos finales simulados (2026-12-30).
 * Solo existe si la táctica no es de CPU (`aiManaged`): al saltar/simular,
 * su equipo sigue su presión/ritmo y no se vuelca ni cierra solo según el
 * marcador. La CPU rival sigue reaccionando como siempre.
 */
function userPlanFromTactics(tactics: SimTactics | null | undefined): UserPlan | null {
  if (!tactics || tactics.aiManaged) return null;
  return {
    pressing: tactics.pressing ?? "mid",
    ballTempo: tactics.ballTempo ?? "normal",
  };
}

export type MatchCompetitionProfile = "ucl" | "uel" | "uecl" | "cup";

/**
 * Parámetros centrales del motor de partido (fase C, C1+C2+C3).
 *
 * Antes: share = 0,5 + 0,39·tanh((diff+2)/7,5) con 2,95 xG fijos para
 * todas las ligas -> campeón de LaLiga de ~97-99 pts, spread ~76, empates
 * ~20 %, 48-50 % de victorias locales y el mismo ritmo goleador en Brasil
 * que en la Premier. Calibrado con simulaciones de 10 temporadas x 13
 * ligas + 600v600 + 1.000 de copa (antes/después en
 * modo-carrera-data/fase-c/): la curva nueva aplana la conversión
 * calidad->ocasiones sin que el favorito deje de serlo, y el ritmo, la
 * igualdad, el peso local y los empates salen del perfil de cada liga
 * (leagueMatchProfiles.ts).
 */
export const MATCH_ENGINE_PARAMS = {
  /** Amplitud de la curva calidad -> cuota de xG (antes 0,39). */
  curveAmplitude: 0.33,
  /** Escala de la curva en puntos de media de once (antes 7,5). */
  curveScale: 10,
  shareMin: 0.14,
  shareMax: 0.86,
  /** Copa a partido único: la diferencia de calidad pesa menos (rotaciones,
   *  campo del pequeño, eliminatoria a un partido). Sin esto la sorpresa
   *  Málaga-Madrid quedaba en ~5-8 %; con 0,85 sale en la banda 12-22 %. */
  cupQualityFactor: 0.85,
  /** Champions: la élite se separa un poco más que en liga (antes 1,20,
   *  excesivo sobre la curva nueva). */
  uclQualityFactor: 1.08,
  /** Cuánto del desplazamiento táctico de la cuota de xG sobrevive. Los
   *  multiplicadores tácticos se apilan (fuerza, posesión, creación,
   *  emparejamiento, riesgo) y sin amortiguar un sistema dominaba a otro
   *  con onces iguales (posesión vs gegenpress: 33 % de puntos). Con 0,35
   *  la táctica sigue importando (~±4 pp de cuota) sin ser el partido. */
  tacticalShareDamping: 0.35,
} as const;

/**
 * Clasificación de cada gol del marcador, idéntica en motor rápido y
 * detallado (C3). Antes el detallado sumaba penaltis independientes encima
 * del Poisson (12,9 % de los goles) y el rápido no tenía ni penaltis ni
 * autogoles (0 %): la liga del usuario no era comparable con las de fondo.
 * Ahora el marcador sale de una sola distribución y cada gol se etiqueta:
 * ~10 % penalti, ~3 % autogol, ~4 % falta directa, resto jugada.
 */
export const GOAL_TYPE_SHARES = {
  penalty: 0.1,
  ownGoal: 0.03,
  freeKick: 0.04,
} as const;

/** All modeled 2nd, 3rd and 4th divisions receive the same parity treatment. */
export function isLowerTierFixture(home: Team, away: Team): boolean {
  return home.league === away.league && getLeagueTier(home.league) >= 2;
}

/**
 * Reduces the influence of XI quality on lower-division matches. The curve is
 * deliberately gentler for big talent gaps so a club with a clearly superior
 * squad still remains the most likely league winner over a full season.
 */
export function moderateLowerTierGap(diff: number): number {
  const magnitude = Math.abs(diff);
  // La curva general ya es mucho más plana desde la fase C; la moderación
  // extra de las divisiones inferiores pasa de 0,48 a 0,78 para no aplanar
  // dos veces (con 0,48 el campeón de LaLiga2 caía a ~70 pts eq.38).
  const factor =
    magnitude <= 10
      ? 0.78
      : magnitude <= 20
        ? 0.78 + ((magnitude - 10) / 10) * 0.12
        : 0.9 + Math.min(0.04, (magnitude - 20) * 0.002);
  return Math.sign(diff) * magnitude * factor;
}

/** Champions League ties should separate elite squads a little more clearly. */
export function applyCompetitionQualityProfile(
  diff: number,
  competitionProfile?: MatchCompetitionProfile | null,
): number {
  if (competitionProfile === "ucl") return diff * MATCH_ENGINE_PARAMS.uclQualityFactor;
  if (competitionProfile === "cup") return diff * MATCH_ENGINE_PARAMS.cupQualityFactor;
  return diff;
}

function rand(): number {
  return Math.random();
}

function effectivePlayerRating(player: Player): number {
  // Moral/forma (2026-12-27): ajuste acotado ±1,6 de media, neutro exacto
  // con moral 70 y forma 6,5/sin historial. Entra aquí, en la única media
  // efectiva, para que xG, goleadores, asistentes y fuerza de líneas lo
  // hereden igual en motor rápido, detallado y partido en vivo original.
  // Energía: delta aditivo acotado (ver staminaRatingDelta), no un
  // multiplicador de la media entera.
  return (
    Number(player.rating) +
    moraleFormDelta(player) +
    (player.recoveryDelta ?? 0) +
    staminaRatingDelta(player.energy ?? 100)
  );
}

// Probabilidad de asistencia en un gol de jugada (penaltis, autogoles y
// faltas directas no llevan asistencia). Con las cuotas de GOAL_TYPE_SHARES
// deja ~68 % de goles asistidos en ambos motores, en línea con el fútbol
// real; antes era 0,88 sobre todos los goles del motor rápido (88 %
// asistidos) frente a ~74 % en el detallado.
export const ASSIST_PROBABILITY = 0.82;

// Weighted scorer pick considering position and OVR for fast simulation
function penaltyTakerScore(player: Player): number {
  const stats = getPlayerShootingStats(player.id, player.attributes);
  const penalties = Number(
    (player as any).penaltyRating ?? (player as any).penalties ?? stats.penalties ?? 0,
  );
  return (
    penalties * 0.45 +
    stats.finishing * 0.22 +
    stats.shooting * 0.13 +
    stats.composure * 0.1 +
    stats.shotPower * 0.05 +
    stats.volleys * 0.03 +
    stats.longShots * 0.02
  );
}

/** Devuelve siempre al lanzador designado si sigue disponible en el campo. */
export function selectPenaltyTaker(xi: Player[], designatedId?: string | null): Player | undefined {
  if (!xi.length) return undefined;
  const designated = designatedId ? xi.find((player) => player.id === designatedId) : undefined;
  if (designated) return designated;
  const outfield = xi.filter((player) => !isGoalkeeper(player.positions ?? []));
  return (
    outfield
      .slice()
      .sort(
        (a, b) =>
          penaltyTakerScore(b) - penaltyTakerScore(a) ||
          Number(b.rating ?? 0) - Number(a.rating ?? 0),
      )[0] ?? xi[0]
  );
}

/** Selecciona al especialista de faltas o córners, con alternativa si ya no está en el campo. */
export function selectDeadBallTaker(
  xi: Player[],
  designatedId?: string | null,
  kind: "freekick" | "corner" = "freekick",
): Player | undefined {
  const designated = designatedId ? xi.find((player) => player.id === designatedId) : undefined;
  if (designated) return designated;
  const outfield = xi.filter((player) => !isGoalkeeper(player.positions ?? []));
  if (!outfield.length) return undefined;
  const score = (player: Player) => {
    const creative = getPlayerCreativeStats(player.id, player.attributes);
    return kind === "corner"
      ? creative.crossing * 0.55 + creative.shortPassing * 0.25 + creative.longPassing * 0.2
      : creative.shortPassing * 0.35 + creative.longPassing * 0.45 + creative.crossing * 0.2;
  };
  return outfield
    .slice()
    .sort((a, b) => score(b) - score(a) || Number(b.rating ?? 0) - Number(a.rating ?? 0))[0];
}

export function scorerGoalThreat(player: Player): number {
  const stats = getPlayerShootingStats(player.id, player.attributes);
  const finishing = Number(stats.finishing) || 0;
  const shooting = Number(stats.shooting) || 0;
  const positioning = Number(stats.positioning) || 0;
  const composure = Number(stats.composure) || 0;
  const shotPower = Number(stats.shotPower) || 0;

  return (
    finishing * 0.39 + positioning * 0.25 + shooting * 0.16 + composure * 0.12 + shotPower * 0.08
  );
}

// Peso de cada demarcación según su orden en la ficha del jugador. Antes
// valía la mejor demarcación declarada sin descuento: Bellingham
// (MCO/MC/MI/DC) remataba como un delantero centro, Pedri (MC/MCD/MCO)
// como un mediapunta y cualquier lateral con MD/MI secundario asistía como
// un extremo. En 30 temporadas x 5 grandes ligas (2026-12-16, datos en
// modo-carrera-data/realismo/) eso dejaba a Mbappé en 17,2 goles/temporada,
// el pichichi de LaLiga en 21,7 de media (con un MCO de 15 alguna vez) y a
// los defensas firmando el 28-33 % de las asistencias. Ahora manda la
// demarcación principal y las secundarias aportan con descuento: el
// polivalente conserva amenaza sin heredar el rol entero de su segunda
// posición.
const POSITION_ORDER_DISCOUNT = [1, 0.65, 0.45, 0.35];
function positionFactorByOrder(player: Player, factorFor: (pos: PosCode) => number): number {
  const positions = player.positions ?? [];
  let best = 0;
  positions.forEach((pos, index) => {
    const discount = POSITION_ORDER_DISCOUNT[index] ?? 0.3;
    best = Math.max(best, factorFor(pos) * discount);
  });
  return best;
}

function scorerPositionFactor(player: Player): number {
  // El delantero centro es el principal rematador; extremos y mediapuntas
  // siguen con cuota importante y los interiores de banda (MD/MI, donde la
  // base de datos coloca a muchos extremos reales) rematan más que un MC.
  // Fase C bajó la concentración (DC 14,5 -> 10,5) para que el pichichi de
  // J1/Brasileirão no saliera a 33-35; esas ligas ya reparten con su
  // scorerConcentration < 1, así que el DC sube a 11,5 sin reabrir aquello
  // (verificado en la re-simulación de realismo).
  return positionFactorByOrder(player, (pos) => {
    switch (pos) {
      case "DC":
        return 11.5;
      case "ED":
      case "EI":
        return 8.4;
      case "MCO":
        return 5.0;
      case "MD":
      case "MI":
        return 4.7;
      case "MC":
        return 1.6;
      case "MCD":
        return 1.1;
      case "LD":
      case "LI":
        return 0.8;
      case "DFC":
        return 0.55;
      default:
        return 0;
    }
  });
}

export function goalScorerWeight(player: Player, slot?: PosCode): number {
  if (slot ? slot === "GK" : isGoalkeeper(player.positions)) return 0;

  const goalThreat = scorerGoalThreat(player);
  const shooting = getPlayerShootingStats(player.id, player.attributes);
  const threatFactor = 0.55 + (goalThreat / 100) * 0.8;
  const ratingFactor = Math.max(0.5, effectivePlayerRating(player) / 84);

  // Los goleadores de élite deben concentrar una parte importante de los goles
  // de su equipo. La producción del equipo sigue dependiendo del xG colectivo,
  // pero dentro de ese xG Haaland/Mbappe/Kane y perfiles similares reciben una
  // ventaja clara por definición + nivel general. No es determinista: un jugador
  // mediocre todavía puede marcar y una estrella puede tener un mal partido.
  const eliteRating = Math.max(0, Math.min(1, (effectivePlayerRating(player) - 82) / 10));
  const eliteFinishing = Math.max(0, Math.min(1, ((Number(shooting.finishing) || 0) - 78) / 22));
  // Las estrellas con nivel y definición de élite concentran más ocasiones
  // convertidas a lo largo de una temporada. La ventaja es probabilística:
  // no fuerza goles y sigue dependiendo del volumen colectivo de ocasiones.
  // Realismo 2026-12-16: con 0,45/0,40 el 9 del mejor equipo se quedaba en
  // 17-22 goles/temporada (Mbappé 17,2; Haaland 21,8; Kane 19,9 en 34
  // jornadas) frente a los 26-36 reales de ese perfil. La élite concentra
  // más sin tocar el marcador: solo cambia quién firma los goles.
  const eliteBoost = 1 + eliteRating * 0.5 + eliteFinishing * 0.42;

  // Con hueco conocido manda el hueco (2026-12-29): un delantero de lateral
  // remata como lateral improvisado. Sin hueco, demarcación natural de siempre.
  const positionFactor = slot ? slotScorerFactor(player, slot) : scorerPositionFactor(player);
  return Math.max(
    0.05,
    positionFactor * threatFactor * Math.pow(ratingFactor, 1.52) * eliteBoost,
  );
}

export function assistCreatorWeight(player: Player, slot?: PosCode): number {
  if (slot ? slot === "GK" : isGoalkeeper(player.positions)) return 0;
  const creative = getPlayerCreativeStats(player.id, player.attributes);
  const creation =
    creative.vision * 0.34 +
    creative.shortPassing * 0.3 +
    creative.crossing * 0.18 +
    creative.dribbling * 0.1 +
    creative.ballControl * 0.08;
  // Mismo descuento por orden de demarcación que en el gol: un lateral con
  // MD/MI secundario ya no asiste como un extremo (los defensas firmaban el
  // 28-33 % de las asistencias y lideraban la tabla en LaLiga/Ligue 1 en la
  // simulación de realismo de 2026-12-16). El lateral ofensivo conserva una
  // cuota real (1,3, y 2,6 si además es interior de banda declarado).
  const naturalFactor = positionFactorByOrder(player, (pos) => {
    switch (pos) {
      case "MCO":
      case "ED":
      case "EI":
        return 4.6;
      case "MD":
      case "MI":
        return 4.0;
      case "MC":
        return 2.6;
      case "MCD":
      case "DC":
        return 1.9;
      case "LD":
      case "LI":
        return 1.3;
      case "DFC":
        return 0.5;
      default:
        return 0;
    }
  });
  const rating = effectivePlayerRating(player);
  const ratingFactor = Math.max(0.55, rating / 82);
  // Premia la visión, el pase y el nivel de los creadores de élite. Esto hace
  // que perfiles como Olise, Vinícius o Lamine generen más asistencias sin
  // convertir a todo extremo en un pasador de 20 asistencias cada temporada.
  // Realismo 2026-12-16: el máximo asistente salía a 10-12 por liga y el
  // mejor creador agregaba 5-8/temporada, frente a los 13-19 reales; la
  // élite creadora concentra más (sigue sin tocar el marcador).
  const eliteCreation = Math.max(0, Math.min(1, (creation - 78) / 20));
  const eliteRating = Math.max(0, Math.min(1, (rating - 83) / 12));
  const creatorBoost = 1 + eliteCreation * 0.95 + eliteRating * 0.5;
  const positionFactor = slot ? slotAssistFactor(player, slot) : naturalFactor;
  return Math.max(
    0.05,
    positionFactor * (0.5 + creation / 100) * Math.pow(ratingFactor, 1.9) * creatorBoost,
  );
}

export function weightedPlayerPick(
  players: Player[],
  weightFn: (player: Player) => number,
): Player | undefined {
  const candidates = players.filter((p) => Number.isFinite(weightFn(p)) && weightFn(p) > 0);
  if (!candidates.length) return undefined;
  const weights = candidates.map(weightFn);
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function fastPickScorerWeighted(xi: Player[]): Player | undefined {
  const candidates = xi.filter((p) => !isGoalkeeper(p.positions));
  if (candidates.length === 0) return xi[0];

  const weights = candidates.map((p) => goalScorerWeight(p));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

// Fast assister pick: creation quality matters more than raw OVR alone.
function fastPickAssister(xi: Player[], scorerId: string): Player | null {
  if (rand() > ASSIST_PROBABILITY) return null;
  return (
    weightedPlayerPick(
      xi.filter((p) => p.id !== scorerId && !isGoalkeeper(p.positions)),
      (p) => assistCreatorWeight(p),
    ) ?? null
  );
}

function poisson(lambda: number): number {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > L);
  return k - 1;
}

/**
 * Marcador de un partido a partir de los xG de cada equipo, con corrección
 * Dixon-Coles de marcadores bajos: dos Poisson independientes dejan los
 * empates en ~20 %; la corrección (rho negativo según la liga) sube el
 * 0-0 y el 1-1 hasta la banda real del 23-27 % sin tocar la media de
 * goles. Es la única vía de generar marcadores en el motor rápido, el
 * detallado y la prórroga, para que no vuelvan a divergir (C3).
 */
export function sampleScoreline(
  lh: number,
  la: number,
  drawRho: number,
): { homeGoals: number; awayGoals: number } {
  const MAX_GOALS = 10;
  const poissonPmf = (lambda: number) => {
    const pmf = [Math.exp(-lambda)];
    for (let k = 1; k <= MAX_GOALS; k++) pmf.push((pmf[k - 1] * lambda) / k);
    return pmf;
  };
  const ph = poissonPmf(Math.max(0.01, lh));
  const pa = poissonPmf(Math.max(0.01, la));
  const tau = (h: number, a: number) => {
    if (h === 0 && a === 0) return Math.max(0.05, 1 - lh * la * drawRho);
    if (h === 0 && a === 1) return Math.max(0.05, 1 + lh * drawRho);
    if (h === 1 && a === 0) return Math.max(0.05, 1 + la * drawRho);
    if (h === 1 && a === 1) return Math.max(0.05, 1 - drawRho);
    return 1;
  };
  let total = 0;
  const weights: number[] = [];
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      const w = ph[h] * pa[a] * tau(h, a);
      weights.push(w);
      total += w;
    }
  }
  let roll = rand() * total;
  for (let h = 0; h <= MAX_GOALS; h++) {
    for (let a = 0; a <= MAX_GOALS; a++) {
      roll -= weights[h * (MAX_GOALS + 1) + a];
      if (roll <= 0) return { homeGoals: h, awayGoals: a };
    }
  }
  return { homeGoals: MAX_GOALS, awayGoals: MAX_GOALS };
}

// Media efectiva ajustada por el hueco que ocupa cada uno cuando se conoce
// la formación y el once llega en orden de huecos (contrato de los
// llamadores de store: once guardado y once CPU generado por huecos).
// En su demarcación la penalización es cero exacta.
function slotAdjustedRating(player: Player, index: number, formation?: FormationName): number {
  const base = effectivePlayerRating(player);
  if (!formation) return base;
  const slot = formationProfile(formation).slots[index];
  return slot ? base - slotRatingPenalty(player, slot) : base;
}

function lineOfSlot(slot: PosCode): "GK" | "DEF" | "MID" | "ATT" {
  if (slot === "GK") return "GK";
  if (["DFC", "LD", "LI"].includes(slot)) return "DEF";
  if (["ED", "EI", "DC"].includes(slot)) return "ATT";
  return "MID";
}

// Calculate the dynamic average OVR of exactly 11 players on the pitch
export function calculateActiveOVR(activePlayers: Player[], formation?: FormationName): number {
  if (activePlayers.length === 0) return 70; // Fallback
  const sum = activePlayers.reduce(
    (s, p, index) => s + slotAdjustedRating(p, index, formation),
    0,
  );
  return sum / activePlayers.length;
}

// Calculate attack strength from XI (forwards and midfielders weighted).
// Con formación, las líneas son los huecos ocupados, no la demarcación
// natural: un delantero de lateral defiende como lateral improvisado.
function calculateAttackStrength(xi: Player[], formation?: FormationName): number {
  if (xi.length === 0) return 65;
  const slots = formation && xi.length === 11 ? formationProfile(formation).slots : null;
  const inLine = (player: Player, index: number, line: string) =>
    slots
      ? lineOfSlot(slots[index]) === line || (line === "ATT" && slots[index] === "MCO")
      : line === "ATT"
        ? isAttacking(player.positions)
        : line === "MID"
          ? isMidfield(player.positions)
          : isDefensive(player.positions);
  const avg = (line: string, fallback: number) => {
    const group = xi
      .map((p, index) => ({ p, index }))
      .filter(({ p, index }) => inLine(p, index, line));
    return group.length
      ? group.reduce((sum, { p, index }) => sum + slotAdjustedRating(p, index, formation), 0) /
          group.length
      : fallback;
  };
  const overallAvg = calculateActiveOVR(xi, formation);
  return avg("ATT", overallAvg) * 0.7 + avg("MID", overallAvg) * 0.25 + avg("DEF", overallAvg) * 0.05;
}

// Calculate defense strength from XI (defenders and goalkeepers weighted)
function calculateDefenseStrength(xi: Player[], formation?: FormationName): number {
  if (xi.length === 0) return 65;
  const slots = formation && xi.length === 11 ? formationProfile(formation).slots : null;
  const inLine = (player: Player, index: number, line: string) =>
    slots
      ? lineOfSlot(slots[index]) === line
      : line === "GK"
        ? isGoalkeeper(player.positions)
        : line === "MID"
          ? isMidfield(player.positions)
          : isDefensive(player.positions);
  const avg = (line: string, fallback: number) => {
    const group = xi
      .map((p, index) => ({ p, index }))
      .filter(({ p, index }) => inLine(p, index, line));
    return group.length
      ? group.reduce((sum, { p, index }) => sum + slotAdjustedRating(p, index, formation), 0) /
          group.length
      : fallback;
  };
  const overallAvg = calculateActiveOVR(xi, formation);
  return avg("DEF", overallAvg) * 0.6 + avg("GK", overallAvg) * 0.25 + avg("MID", overallAvg) * 0.15;
}

function tacticalImpactSummary(
  homeTactics: SimTactics | null,
  awayTactics: SimTactics | null,
  homeXI: Player[],
  awayXI: Player[],
) {
  const home = tacticsModifiers(homeTactics, homeXI);
  const away = tacticsModifiers(awayTactics, awayXI);
  const impact = (
    tactics: SimTactics | null,
    own: ReturnType<typeof tacticsModifiers>,
    rival: ReturnType<typeof tacticsModifiers>,
  ) => {
    const system = tactics?.system ?? "possession";
    return {
      system,
      mentality: tactics?.mentality ?? tactics?.style ?? "balanced",
      gameStyle: tactics?.gameStyle ?? "balanced",
      fit: own.tacticalFit,
      highRecoveries: Math.max(0, Math.round(4 + own.highRecoveries * 18)),
      counterAttacks: Math.max(0, Math.round(1.5 + own.counterThreat * 16)),
      crosses: Math.max(0, Math.round(4 + own.crossThreat * 19)),
      setPieceThreat: Math.round(own.setPieceThreat * 100),
      counterAttacksConceded: Math.max(
        0,
        Math.round(1 + rival.counterThreat * Math.max(0.5, own.defensiveRisk) * 15),
      ),
      commentary: [
        TACTICAL_SYSTEMS.find((item) => item.id === system)?.description ??
          "El equipo mantiene su plan de partido.",
      ],
    };
  };
  return {
    home: impact(homeTactics, home, away),
    away: impact(awayTactics, away, home),
  };
}

export function expectedGoals(
  home: Team,
  away: Team,
  homeXI: Player[] = [],
  awayXI: Player[] = [],
  homeTactics?: SimTactics | null,
  awayTactics?: SimTactics | null,
  competitionProfile?: MatchCompetitionProfile | null,
  matchContext?: MatchContext | null,
  formations?: { home?: FormationName; away?: FormationName } | null,
): { lh: number; la: number; drawRho: number; profile: LeagueMatchProfile } {
  // El resultado de una liga debe depender de forma clara de la calidad de los
  // onces, pero sin convertir cada partido en una victoria automática del
  // favorito. La versión anterior daba demasiado peso a pequeñas diferencias
  // aleatorias de xG y eso podía permitir demasiados equipos inferiores arriba
  // de la clasificación después de pocas jornadas.
  const resolvedHomeTactics = resolveMatchTactics(homeTactics ?? null, homeXI, home.id);
  const resolvedAwayTactics = resolveMatchTactics(awayTactics ?? null, awayXI, away.id);
  const baseHomeMod = tacticsModifiers(resolvedHomeTactics, homeXI);
  const baseAwayMod = tacticsModifiers(resolvedAwayTactics, awayXI);
  // Formación (2026-12-29): posesión, bandas, centro y riesgo entran aquí;
  // la creación/concesión de xG se aplica tras la amortiguación táctica
  // para que no se diluya ni se cuente dos veces. Sin formación = 4-4-2.
  const homeFormation = formations?.home;
  const awayFormation = formations?.away;
  const fHome = formationModifiers(homeFormation);
  const fAway = formationModifiers(awayFormation);
  const combineFormation = (
    mod: ReturnType<typeof tacticsModifiers>,
    f: ReturnType<typeof formationModifiers>,
  ) => ({
    ...mod,
    possession: mod.possession * f.possession,
    defensiveRisk: mod.defensiveRisk * f.defensiveRisk,
    crossThreat: mod.crossThreat + f.crossThreat,
    centralThreat: mod.centralThreat + f.centralThreat,
    counterThreat: mod.counterThreat + f.counterThreat,
    stamina: mod.stamina * f.stamina,
    foulRisk: mod.foulRisk * f.foulRisk,
  });
  const hMod = combineFormation(baseHomeMod, fHome);
  const aMod = combineFormation(baseAwayMod, fAway);

  const homeAttack = calculateAttackStrength(homeXI, homeFormation) || 65;
  const homeDefense = calculateDefenseStrength(homeXI, homeFormation) || 65;
  const awayAttack = calculateAttackStrength(awayXI, awayFormation) || 65;
  const awayDefense = calculateDefenseStrength(awayXI, awayFormation) || 65;

  // Fuerza de partido: el XI real es la señal principal. La reputación y las
  // medias históricas del club no suman calidad cuando sus jugadores no están
  // en el campo: solo cuenta la alineación disponible para este encuentro.
  const homeXIOverall = calculateActiveOVR(homeXI, homeFormation);
  const awayXIOverall = calculateActiveOVR(awayXI, awayFormation);
  // La fuerza sale del once que realmente juega. El rating fijo del club no
  // suma calidad gratuita: si un grande alinea once jugadores de media 50,
  // debe rendir como un equipo débil y no como su plantilla histórica.
  // Sin dificultad configurable: la fuerza efectiva sale solo del once,
  // sus líneas y las tácticas, igual para usuario e IA.
  const homeStrength = homeXIOverall * 0.8 + homeAttack * 0.12 + homeDefense * 0.08;
  const awayStrength = awayXIOverall * 0.8 + awayAttack * 0.12 + awayDefense * 0.08;

  // Las tácticas modifican rendimiento, posesión y creación de ocasiones sin
  // borrar la jerarquía de calidad de plantilla.
  const homeTacticalStrength = homeStrength * ((hMod.attack + hMod.defense) / 2);
  const awayTacticalStrength = awayStrength * ((aMod.attack + aMod.defense) / 2);

  // Curva calibrada con temporadas sintéticas de las cinco grandes ligas.
  // Responde algo más a diferencias pequeñas entre equipos parejos, pero se
  // satura antes para que una brecha enorme de OVR no convierta al favorito en
  // ganador casi automático: el rival conserva opciones reales de sorpresa.
  const possessionDiff = (hMod.possession - aMod.possession) * 14;
  const rawQualityDiff = homeTacticalStrength - awayTacticalStrength + possessionDiff;
  const profile = resolveMatchProfile(home.league, away.league, competitionProfile);
  const moderatedQualityDiff = isLowerTierFixture(home, away)
    ? moderateLowerTierGap(rawQualityDiff)
    : rawQualityDiff;
  // La igualdad de la liga escala cuánto pesa la diferencia de calidad:
  // en la MLS/J1 el favorito manda menos que en Portugal/Escocia.
  const parityAdjustedDiff = moderatedQualityDiff * profile.parity;
  const competitionAdjustedDiff = applyCompetitionQualityProfile(
    parityAdjustedDiff,
    competitionProfile,
  );
  const qualityDiff = Math.max(-30, Math.min(30, competitionAdjustedDiff));
  const effectiveDiff = qualityDiff + profile.homeAdvantage;

  // Curva fase C (antes 0,39·tanh(diff/7,5) con local fijo +2,0): con onces
  // iguales el local se queda ~57 % del xG (ratio ~1,33, antes 1,51) y una
  // brecha de 10 puntos de media ya no convierte el partido en trámite.
  const rawShare =
    0.5 +
    MATCH_ENGINE_PARAMS.curveAmplitude * Math.tanh(effectiveDiff / MATCH_ENGINE_PARAMS.curveScale);
  const share = Math.max(
    MATCH_ENGINE_PARAMS.shareMin,
    Math.min(MATCH_ENGINE_PARAMS.shareMax, rawShare),
  );

  // Cuota pura calidad+localía (sin táctica), referencia de la
  // amortiguación táctica del final: la táctica desplaza desde aquí.
  const pureDiff = isLowerTierFixture(home, away)
    ? moderateLowerTierGap(homeStrength - awayStrength)
    : homeStrength - awayStrength;
  const pureEffectiveDiff =
    Math.max(
      -30,
      Math.min(30, applyCompetitionQualityProfile(pureDiff * profile.parity, competitionProfile)),
    ) + profile.homeAdvantage;
  const baseShare = Math.max(
    MATCH_ENGINE_PARAMS.shareMin,
    Math.min(
      MATCH_ENGINE_PARAMS.shareMax,
      0.5 +
        MATCH_ENGINE_PARAMS.curveAmplitude *
          Math.tanh(pureEffectiveDiff / MATCH_ENGINE_PARAMS.curveScale),
    ),
  );

  // Ritmo goleador de la liga (antes 2,95 fijos de LaLiga a la ISL).
  const totalXg = profile.goalsPerMatch;

  let lh = totalXg * share;
  let la = totalXg * (1 - share);

  // El estilo ofensivo/defensivo ya actúa arriba; aplicamos un pequeño ajuste
  // final para no perder por completo el efecto táctico.
  const styleGoalFactorHome = hMod.attack * 0.55 + hMod.defense * 0.45;
  const styleGoalFactorAway = aMod.attack * 0.55 + aMod.defense * 0.45;
  lh *= (1 + (styleGoalFactorHome - 1) * 0.35) * hMod.chanceCreation;
  la *= (1 + (styleGoalFactorAway - 1) * 0.35) * aMod.chanceCreation;

  const homeStyle = resolvedHomeTactics;
  const awayStyle = resolvedAwayTactics;

  // Piedra-papel-tijera suave: el emparejamiento altera el reparto de ocasiones,
  // nunca garantiza un resultado y se limita a una oscilación de pocos puntos.
  lh *= tacticalMatchupMultiplier(homeStyle.system, awayStyle.system);
  la *= tacticalMatchupMultiplier(awayStyle.system, homeStyle.system);

  // El sistema también cambia QUÉ tipo de ataque se fabrica: centros, rupturas,
  // combinaciones centrales, segundas jugadas y balón parado.
  const homeChanceProfile =
    1 +
    hMod.crossThreat * 0.045 +
    hMod.throughThreat * 0.055 +
    hMod.centralThreat * 0.045 +
    hMod.longBallThreat * 0.025 +
    hMod.setPieceThreat * 0.045 +
    hMod.highRecoveries * 0.035;
  const awayChanceProfile =
    1 +
    aMod.crossThreat * 0.045 +
    aMod.throughThreat * 0.055 +
    aMod.centralThreat * 0.045 +
    aMod.longBallThreat * 0.025 +
    aMod.setPieceThreat * 0.045 +
    aMod.highRecoveries * 0.035;
  lh *= Math.max(0.94, Math.min(1.065, homeChanceProfile));
  la *= Math.max(0.94, Math.min(1.065, awayChanceProfile));

  // Una transición rápida es mucho más peligrosa cuando el rival arriesga con
  // línea alta o presión mal encajada. La misma táctica deja huecos al perderla.
  la *= 1 + Math.max(0, aMod.counterThreat) * Math.max(0, hMod.defensiveRisk - 0.92) * 0.22;
  lh *= 1 + Math.max(0, hMod.counterThreat) * Math.max(0, aMod.defensiveRisk - 0.92) * 0.22;

  // Interacciones entre los dos planes. La presión alta puede forzar pérdidas
  // ante salida corta, pero el juego directo/contraataque castiga una línea alta.
  if (homeStyle.pressure === "high" && awayStyle.passingStyle === "short") {
    lh *= 1.045;
    la *= 0.965;
  }
  if (awayStyle.pressure === "high" && homeStyle.passingStyle === "short") {
    la *= 1.045;
    lh *= 0.965;
  }
  const awayUsesTransition =
    awayStyle.counterAttack === true || awayStyle.passingStyle === "direct";
  const homeUsesTransition =
    homeStyle.counterAttack === true || homeStyle.passingStyle === "direct";
  if (homeStyle.defenseLine === "high" && awayUsesTransition) la *= 1.075;
  if (awayStyle.defenseLine === "high" && homeUsesTransition) lh *= 1.075;
  if (homeStyle.counterAttack && (awayStyle.style === "offensive" || awayStyle.tempo === "high"))
    lh *= 1.045;
  if (awayStyle.counterAttack && (homeStyle.style === "offensive" || homeStyle.tempo === "high"))
    la *= 1.045;
  // Presión de tu equipo contra un rival superior (2026-12-29): apretar
  // arriba con un once flojo deja la espalda vendida; replegar protege.
  // Solo equipo del usuario (aiManaged conserva el criterio CPU anterior).
  const pressGapHome = homeStrength - awayStrength;
  if (!homeStyle.aiManaged && homeStyle.pressing === "high" && pressGapHome < -6) {
    lh *= 0.98;
    la *= 1 + Math.min(0.09, (-pressGapHome - 6) * 0.007);
  }
  if (!awayStyle.aiManaged && awayStyle.pressing === "high" && pressGapHome > 6) {
    la *= 0.98;
    lh *= 1 + Math.min(0.09, (pressGapHome - 6) * 0.007);
  }
  if (!homeStyle.aiManaged && homeStyle.pressing === "low" && pressGapHome < -6) la *= 0.985;
  if (!awayStyle.aiManaged && awayStyle.pressing === "low" && pressGapHome > 6) lh *= 0.985;
  // El juego muy ancho genera centros y ocasiones, pero pierde algo de control;
  // el bloque estrecho protege el área a cambio de conceder espacio exterior.
  if (homeStyle.attackingWidth === "wide" && awayStyle.width === "narrow") lh *= 1.025;
  if (awayStyle.attackingWidth === "wide" && homeStyle.width === "narrow") la *= 1.025;
  // El riesgo defensivo propio abre el partido para el rival (espacios a la
  // espalda) y solo un poco para uno mismo. Antes se aplicaba entero sobre
  // el xG propio: el bloque bajo pagaba dos veces (chanceCreation baja y
  // defensiveRisk bajo) y perdía ~63 % de los puntos ante presión media
  // con onces iguales (test:tactics-balance).
  lh *= 1 + (hMod.defensiveRisk - 1) * 0.12 + (aMod.defensiveRisk - 1) * 0.3;
  la *= 1 + (aMod.defensiveRisk - 1) * 0.12 + (hMod.defensiveRisk - 1) * 0.3;

  // Los sistemas redistribuyen el peligro entre equipos; el volumen total se
  // mantiene cerca del ritmo de la liga y evita tácticas dominantes.
  const tacticalTotal = Math.max(0.1, lh + la);
  // Presión/ritmo de tu equipo abren o cierran el partido entero (2026-12-29):
  // sin esto, la normalización al ritmo de la liga hacía que generar más
  // implicara automáticamente conceder menos, sin contrapartida visible.
  const userOpenness = (t: typeof homeStyle) =>
    t.aiManaged
      ? 0
      : (t.pressing === "high" ? 0.028 : t.pressing === "low" ? -0.034 : 0) +
        (t.ballTempo === "high" ? 0.022 : t.ballTempo === "slow" ? -0.036 : 0);
  const targetTotal =
    totalXg *
    Math.max(
      0.94,
      Math.min(
        1.06,
        1 +
          (hMod.setPieceThreat + aMod.setPieceThreat) * 0.012 +
          (hMod.highRecoveries + aMod.highRecoveries) * 0.006 +
          userOpenness(homeStyle) +
          userOpenness(awayStyle) +
          fHome.openness +
          fAway.openness,
      ),
    );
  lh *= targetTotal / tacticalTotal;
  la *= targetTotal / tacticalTotal;

  // Amortiguación táctica: la cuota final se acerca a la cuota base de
  // calidad+localía; el volumen total (ritmo de la liga) no cambia.
  const tacticalShare = lh / Math.max(0.1, lh + la);
  const dampedShare =
    baseShare + (tacticalShare - baseShare) * MATCH_ENGINE_PARAMS.tacticalShareDamping;
  lh = targetTotal * dampedShare;
  la = targetTotal * (1 - dampedShare);

  // Dibujo contra dibujo (2026-12-29): más delanteros crean y conceden,
  // más defensas protegen y generan menos, con interacción acotada.
  lh *= formationXgFactor(homeFormation, awayFormation);
  la *= formationXgFactor(awayFormation, homeFormation);

  // Un toque pequeño de variación por partido evita que el mismo emparejamiento
  // se repita siempre con el mismo xG, pero la aleatoriedad ya no domina el
  // resultado.
  const lowerTierFixture = isLowerTierFixture(home, away);
  const championsFixture = competitionProfile === "ucl";
  const noiseBase = lowerTierFixture ? 0.94 : championsFixture ? 0.985 : 0.97;
  const noiseRange = lowerTierFixture ? 0.12 : championsFixture ? 0.03 : 0.06;
  lh *= noiseBase + rand() * noiseRange;
  la *= noiseBase + rand() * noiseRange;

  // Clima/árbitro/derbi (2026-12-28): ajuste único acotado. El derbi
  // comprime la diferencia de calidad (el favorito sufre más presión) y
  // suma ambiente local; el clima escala el xG de cada equipo según su
  // adaptación. Sin contexto (saves antiguos/tests) = neutro exacto.
  const ctx = matchContext ?? neutralMatchContext();
  const contextTotal = Math.max(0.1, lh + la);
  const contextShare =
    0.5 +
    (lh / contextTotal - 0.5) * (1 - ctx.effects.qualityCompression) +
    ctx.effects.homeShareShift;
  lh = contextTotal * contextShare * ctx.effects.homeXg;
  la = contextTotal * (1 - contextShare) * ctx.effects.awayXg;

  return {
    lh: Math.max(0.22, Math.min(3.65, lh)),
    la: Math.max(0.2, Math.min(3.35, la)),
    drawRho: profile.drawRho,
    profile,
  };
}

export type MatchEvent = {
  minute: number;
  team: "home" | "away";
  /**
   * `goal`          -> regular goal, credited to scorerId
   * `penalty_goal`  -> goal from the penalty spot, credited to scorerId
   * `free_kick_goal`-> direct free kick, credited to scorerId
   * `own_goal`      -> counts for `team` but scorerId belongs to the OTHER team
   *                    and must NOT be credited in the scorers table
   * `penalty`       -> shootout entry (playback only)
   */
  type: "goal" | "penalty_goal" | "free_kick_goal" | "own_goal" | "penalty";
  scorerId: string;
  scorerName: string;
  assistId?: string;
  assistName?: string;
  /** Lanzador real de una falta directa o del córner que originó el gol. */
  setPieceTakerId?: string;
  setPieceTakerName?: string;
  /**
   * Extra context shown in the chronicle, e.g. which rival player conceded the
   * penalty. Lets a penalty produce a SINGLE chronicle line instead of two.
   */
  detail?: string;
};

/** Non-scoring highlights: saves, woodwork, VAR, missed penalties, forced subs. */
export type HighlightType =
  | "save"
  | "woodwork"
  | "var_disallowed"
  | "penalty_missed"
  | "penalty_awarded"
  | "big_chance"
  | "injury"
  | "forced_sub";

export type HighlightEvent = {
  minute: number;
  team: "home" | "away";
  type: HighlightType;
  playerId: string;
  playerName: string;
  detail?: string;
};

export type CardEvent = MatchMinuteContext & {
  minute: number;
  team: "home" | "away";
  playerId: string;
  playerName: string;
  cardType: "yellow" | "red";
  isSecondYellow: boolean; // true if red card is due to second yellow
  reason?: string;
};

/** A second yellow is an expulsion even when an old/malformed save labels it yellow. */
export function isExpulsionCard(
  card: Pick<CardEvent, "cardType" | "isSecondYellow"> | null | undefined,
): boolean {
  return card?.cardType === "red" || card?.isSecondYellow === true;
}

export type InjuryEvent = {
  team: "home" | "away";
  playerId: string;
  playerName: string;
  weeks: number;
  /** Exact calendar duration, capped at 180 days. */
  durationDays?: number;
  injuryType?: string;
  bodyPart?: string;
  diagnosis?: string;
  reason: string;
  /** Exact minute of the injury. */
  minute?: number;
  /** Player who came on for the injured one, when a sub was available. */
  replacementId?: string;
  replacementName?: string;
  forcedSub?: boolean;
};

export type SubstitutionEvent = {
  minute: number;
  team: "home" | "away";
  playerOutId: string;
  playerOutName: string;
  playerInId: string;
  playerInName: string;
  /** Motivo del cambio CPU en palabras claras (ausente en saves antiguos). */
  reason?: string;
  posture?: CpuPosture;
};

export type SimResult = {
  homeGoals: number;
  awayGoals: number;
  events: MatchEvent[];
  cards: CardEvent[];
  injuries: InjuryEvent[];
  xgHome: number;
  xgAway: number;
  highlights?: HighlightEvent[];
  /** Resolved live-only moments (saves, penalty decisions, VAR, injuries, etc.) for historical chronicle replay. */
  keyMoments?: any[];
  stats?: MatchStats;
  ratings?: PlayerRating[];
  mvp?: PlayerRating | null;
  extraTime?: {
    homeGoals: number;
    awayGoals: number;
    events: MatchEvent[];
    highlights?: HighlightEvent[];
    substitutions?: SubstitutionEvent[];
  };
  penalties?: {
    homeGoals: number;
    awayGoals: number;
    shootout: Array<{ team: "home" | "away"; scored: boolean; playerId?: string }>;
  };
  homeLineup?: Player[];
  awayLineup?: Player[];
  /** Explicit starting XI, preserved even when substitutions occur. */
  homeStartingLineup?: Player[];
  awayStartingLineup?: Player[];
  /** Optional final XI at full time. */
  homeFinalLineup?: Player[];
  awayFinalLineup?: Player[];
  homeFormation?: FormationName;
  awayFormation?: FormationName;
  substitutions?: SubstitutionEvent[];
  /** Resumen de impacto táctico del encuentro para paneles y crónica. */
  tacticalImpact?: Record<
    "home" | "away",
    {
      system: string;
      mentality?: string;
      gameStyle?: string;
      fit: number;
      highRecoveries: number;
      counterAttacks: number;
      crosses: number;
      setPieceThreat: number;
      counterAttacksConceded: number;
      commentary: string[];
    }
  >;
  /** Final physical energy by player id. */
  energyAtEnd?: Record<string, number>;
  /** Guard for the user-team post-match satisfaction/mailbox hook. */
  satisfactionApplied?: boolean;
  /** Minute-by-minute manager-side momentum, persisted for post-match/history charts. */
  momentumHistory?: Array<{ minute: number; value: number }>;
  /** Which side the live momentum values represent (the managed club). */
  momentumUserSide?: "home" | "away";
  /** Played-through minute used to render the final chart (90 or 120). */
  momentumFinalMinute?: number;
  /** Compact post-match text persisted with the fixture for every competition. */
  postMatchReport?: MatchPostReport;
  /** Backward-compatible guard preventing duplicate stat commits for this result. */
  matchStatsApplied?: boolean;
  /** Clima/árbitro/derbi con los que se simuló (ausente en saves antiguos). */
  matchContext?: MatchContext;
};

function pickScorer(
  xi: Player[],
  scorerConcentration = 1,
  slotById?: Map<string, PosCode>,
): Player {
  const candidates = xi.filter((p) => (slotById?.get(p.id) ?? null) !== "GK" && !(slotById ? false : isGoalkeeper(p.positions)));
  if (candidates.length === 0) return xi[0];
  return weightedPick(
    candidates,
    candidates.map((p) =>
      Math.pow(goalScorerWeight(p, slotById?.get(p.id)), scorerConcentration),
    ),
  );
}

function pickAssister(
  xi: Player[],
  scorerId: string,
  slotById?: Map<string, PosCode>,
): Player | null {
  if (rand() > ASSIST_PROBABILITY) return null;
  const candidates = xi.filter(
    (p) =>
      p.id !== scorerId &&
      (slotById?.get(p.id) ?? null) !== "GK" &&
      !(slotById ? false : isGoalkeeper(p.positions)),
  );
  if (candidates.length === 0) return null;
  return weightedPick(
    candidates,
    candidates.map((p) => assistCreatorWeight(p, slotById?.get(p.id))),
  );
}

/**
 * Hueco de cada jugador en un minuto dado: los titulares en orden de
 * formación y cada suplente hereda el hueco de quien sale.
 */
export function slotByIdAt(
  xi: Player[],
  formation: FormationName | undefined,
  substitutions: Array<{ minute: number; team: string; playerOutId: string; playerInId: string }>,
  team: "home" | "away",
  minute: number,
): Map<string, PosCode> {
  const slots = formationProfile(formation).slots;
  const map = new Map<string, PosCode>();
  xi.forEach((player, index) => {
    if (slots[index]) map.set(player.id, slots[index]);
  });
  for (const sub of substitutions
    .filter((item) => item.team === team && item.minute <= minute)
    .sort((a, b) => a.minute - b.minute)) {
    const inherited = map.get(sub.playerOutId);
    if (inherited) map.set(sub.playerInId, inherited);
  }
  return map;
}

function weightedPick<T>(items: T[], weights: number[]): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export type InjuryProfile = {
  type: string;
  area: string;
  diagnosis: string;
  /** Weight used when selecting a common injury profile. */
  weight: number;
  /** Rango de baja coherente con el tipo (antes la duración era
   *  independiente: una fractura podía durar 7 días). */
  minDays: number;
  maxDays: number;
};

export const INJURY_PROFILES: InjuryProfile[] = [
  { type: "Lesión muscular", area: "Muslo", diagnosis: "Contractura muscular", weight: 24, minDays: 7, maxDays: 14 },
  { type: "Lesión muscular", area: "Isquiotibiales", diagnosis: "Sobrecarga muscular", weight: 18, minDays: 5, maxDays: 12 },
  { type: "Esguince", area: "Tobillo", diagnosis: "Esguince de tobillo", weight: 17, minDays: 12, maxDays: 32 },
  { type: "Contusión", area: "Rodilla", diagnosis: "Golpe durante el partido", weight: 13, minDays: 5, maxDays: 14 },
  { type: "Lesión muscular", area: "Gemelo", diagnosis: "Rotura fibrilar", weight: 11, minDays: 32, maxDays: 63 },
  { type: "Tendinitis", area: "Rodilla", diagnosis: "Inflamación tendinosa", weight: 7, minDays: 24, maxDays: 56 },
  { type: "Lesión articular", area: "Hombro", diagnosis: "Distensión articular", weight: 4, minDays: 21, maxDays: 56 },
  { type: "Fractura", area: "Pie", diagnosis: "Fractura por traumatismo", weight: 0.9, minDays: 75, maxDays: 135 },
  { type: "Luxación", area: "Hombro", diagnosis: "Luxación articular", weight: 0.7, minDays: 45, maxDays: 90 },
  { type: "Fractura", area: "Pierna", diagnosis: "Fractura de larga recuperación", weight: 0.4, minDays: 150, maxDays: 180 },
];

export function rollInjuryProfile(): InjuryProfile {
  const total = INJURY_PROFILES.reduce((sum, p) => sum + p.weight, 0);
  let r = rand() * total;
  for (const profile of INJURY_PROFILES) {
    r -= profile.weight;
    if (r <= 0) return profile;
  }
  return INJURY_PROFILES[0];
}

/**
 * Duración dentro del rango del perfil sorteado, con sesgo hacia la
 * parte baja del rango (la mayoría vuelve antes del peor caso).
 * Media global ~20 días, parecida a los 23 de antes sin escalones.
 */
export function rollInjuryDurationDays(profile?: InjuryProfile): number {
  const p = profile ?? rollInjuryProfile();
  const roll = Math.pow(rand(), 1.25);
  return Math.round(p.minDays + roll * (p.maxDays - p.minDays));
}

const TARGET_AVERAGE_INJURIES_PER_LEAGUE_MATCHDAY = 5.5;

function injuryChanceForLeague(teamCount: number): number {
  return Math.min(
    0.45,
    Math.max(0.12, TARGET_AVERAGE_INJURIES_PER_LEAGUE_MATCHDAY / Math.max(1, teamCount)),
  );
}

function maybeInjury(
  xi: Player[],
  team: "home" | "away",
  bench: Player[] = [],
  plannedSubs: SubstitutionEvent[] = [],
  redCards: Map<string, number> = new Map(),
  tactics: SimTactics | null = null,
  leagueTeamCount = 20,
  contextInjuryMultiplier = 1,
): InjuryEvent | null {
  const minute = 5 + Math.floor(rand() * 90);
  const active = activePlayersAt(xi, bench, plannedSubs, redCards, team, minute);
  if (active.length === 0) return null;

  const pressure = (tactics?.pressure ?? "medium") as "low" | "medium" | "high";
  const baseTacticMods = tacticsModifiers(tactics, xi);
  const staminaMult = baseTacticMods.stamina;
  const candidates = active.map((player) => {
    const priorSub = plannedSubs
      .filter((sub) => sub.team === team && sub.playerInId === player.id && sub.minute <= minute)
      .sort((a, b) => b.minute - a.minute)[0];
    const startedWith = player.energy ?? 100;
    const elapsed = priorSub ? Math.max(0, minute - priorSub.minute) : minute;
    const estimatedStamina = Math.max(
      0,
      startedWith - elapsed * drainPerMinute(player.positions?.[0] ?? "CM", pressure, staminaMult),
    );
    return {
      player,
      estimatedStamina,
      fatigueRisk: fatigueInjuryRisk(estimatedStamina),
    };
  });
  const projectedAverageStamina = candidates.length
    ? candidates.reduce((sum, candidate) => sum + candidate.estimatedStamina, 0) / candidates.length
    : 100;
  const tacticMods = tacticsModifiers(tactics, xi, {
    minute,
    averageStamina: projectedAverageStamina,
  });
  const fatigueAdjustedCandidates = candidates.map((candidate) => ({
    ...candidate,
    fatigueRisk: candidate.fatigueRisk * tacticMods.injuryRisk,
  }));

  // A typical match injury is still uncommon, but slightly more likely than before.
  // Once a player is below 40% energy, the match-level risk rises sharply.
  const anyVeryTired = fatigueAdjustedCandidates.some((c) => c.estimatedStamina < 40);
  const baseChance = injuryChanceForLeague(leagueTeamCount);
  const matchInjuryChance = Math.min(
    0.6,
    baseChance * (anyVeryTired ? 2.2 : 1) * tacticMods.injuryRisk * contextInjuryMultiplier,
  );
  // Recaída: quien vuelve de una lesión larga y juega de golpe puede
  // recaer en la misma zona. Es un sorteo propio, anterior al genérico,
  // para que forzar tenga consecuencia visible y esperar la evite.
  const relapseCandidate = active
    .filter((p) => (p.relapseRisk ?? 0) > 0.01)
    .sort((a, b) => (b.relapseRisk ?? 0) - (a.relapseRisk ?? 0))[0];
  // El riesgo está cotizado para 90': se prorratea por los minutos que
  // el jugador va a estar en el campo según los cambios planeados
  // (entrar en el 80' o salir en el 60' protege de verdad).
  const relapsePlannedMinutes = relapseCandidate
    ? (() => {
        const entry =
          plannedSubs
            .filter((s) => s.team === team && s.playerInId === relapseCandidate.id)
            .sort((a, b) => a.minute - b.minute)[0]?.minute ?? 0;
        const exit =
          plannedSubs
            .filter(
              (s) => s.team === team && s.playerOutId === relapseCandidate.id && s.minute > entry,
            )
            .sort((a, b) => a.minute - b.minute)[0]?.minute ?? 90;
        return Math.max(0, Math.min(90, exit) - Math.max(0, entry));
      })()
    : 0;
  if (
    relapseCandidate &&
    rand() < relapseRiskForMinutes(relapseCandidate.relapseRisk ?? 0, relapsePlannedMinutes)
  ) {
    const durationDays = relapseDurationDays(relapseCandidate.injuryDurationDays ?? 28, rand());
    const replacementCandidates = bench.filter(
      (p) => p.id !== relapseCandidate.id && !plannedSubs.some((s) => s.team === team && s.playerInId === p.id),
    );
    const replacement = replacementCandidates
      .slice()
      .sort(
        (a, b) =>
          b.rating - bench.indexOf(b) * 0.05 - (a.rating - bench.indexOf(a) * 0.05),
      )[0];
    const canForceSub =
      plannedSubs.filter((s) => s.team === team).length < 5 && !!replacement && minute < 88;
    return {
      team,
      playerId: relapseCandidate.id,
      playerName: relapseCandidate.name,
      weeks: Math.max(1, Math.ceil(durationDays / 7)),
      durationDays,
      injuryType: relapseCandidate.injuryType ?? "Recaída",
      bodyPart: relapseCandidate.injuryArea,
      diagnosis: "Recaída de la lesión anterior",
      minute,
      reason: `Recaída · ${relapseCandidate.injuryArea ?? "misma zona"}`,
      forcedSub: canForceSub,
      replacementId: canForceSub ? replacement.id : undefined,
      replacementName: canForceSub ? replacement.name : undefined,
    };
  }

  if (rand() > matchInjuryChance) return null;

  // Fatigue also makes the low-energy players more likely to be the one who
  // actually suffers the injury.
  const weighted = fatigueAdjustedCandidates.map((c) => ({
    player: c.player,
    weight: Math.max(0.25, c.fatigueRisk),
  }));
  const totalWeight = weighted.reduce((sum, c) => sum + c.weight, 0);
  let pick = rand() * totalWeight;
  let victim = weighted[weighted.length - 1].player;
  for (const candidate of weighted) {
    pick -= candidate.weight;
    if (pick <= 0) {
      victim = candidate.player;
      break;
    }
  }

  const profile = rollInjuryProfile();
  const durationDays = Math.min(180, rollInjuryDurationDays(profile));

  // A forced substitution happens whenever a bench player of a compatible
  // profile is available and the injury happens before the 88th minute.
  const plannedIncomingIds = new Set(
    plannedSubs.filter((s) => s.team === team).map((s) => s.playerInId),
  );
  const replacementCandidates = bench.filter(
    (p) => p.id !== victim.id && !plannedIncomingIds.has(p.id),
  );
  const samePos = replacementCandidates.filter((p) =>
    p.positions.some((pos) => victim.positions.includes(pos)),
  );
  const replacement = (samePos.length > 0 ? samePos : replacementCandidates)
    .slice()
    .sort(
      (a, b) => b.rating - bench.indexOf(b) * 0.05 - (a.rating - bench.indexOf(a) * 0.05),
    )[0];

  const teamSubs = plannedSubs.filter((sub) => sub.team === team);
  const teamSubCount = teamSubs.length;
  const windowAlreadyOpen = teamSubs.some((sub) => Math.abs(sub.minute - minute) <= 3);
  const windowsUsed = countSubWindows(plannedSubs, team);
  const canForceSub =
    teamSubCount < 5 && (windowsUsed < 3 || windowAlreadyOpen) && !!replacement && minute < 88;
  const reason = `${profile.diagnosis} · ${profile.area}`;

  return {
    team,
    playerId: victim.id,
    playerName: victim.name,
    weeks: Math.max(1, Math.ceil(durationDays / 7)),
    durationDays,
    injuryType: profile.type,
    bodyPart: profile.area,
    diagnosis: profile.diagnosis,
    minute,
    reason,
    forcedSub: canForceSub,
    replacementId: canForceSub ? replacement.id : undefined,
    replacementName: canForceSub ? replacement.name : undefined,
  };
}

/**
 * Goals are not uniformly distributed across a match: there are more goals in
 * the second half and a clear spike in the closing minutes.
 */
function seededNoise(value: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h % 10000) / 10000;
}

function goalMinute(from = 1, to = 94): number {
  const span = to - from + 1;
  const r = rand();
  // Skew towards the end of the match (quadratic-ish bias).
  const skewed = 1 - Math.pow(1 - r, 1.35);
  return from + Math.min(span - 1, Math.floor(skewed * span));
}

// Generate realistic in-match substitutions using each team's actual bench,
// spread across the second half and preferring same-position replacements.
export function generateTacticalSubs(
  xi: Player[],
  bench: Player[],
  team: "home" | "away",
  redCardedPlayers: Map<string, number> = new Map(),
  context?: {
    teamStyle?: "defensive" | "balanced" | "offensive";
    teamStrength?: number;
    opponentStrength?: number;
    isHome?: boolean;
    seed?: string;
  },
): SubstitutionEvent[] {
  if (bench.length === 0 || xi.length === 0) return [];

  const availableOut = xi.filter((p) => !isGoalkeeper(p.positions) && !redCardedPlayers.has(p.id));
  const availableIn = bench.filter((p) => !isGoalkeeper(p.positions));
  if (availableOut.length === 0 || availableIn.length === 0) return [];

  // Sistema de ventanas de cambios: máximo 5 cambios en 3 ventanas
  // Una ventana = cambios en el mismo minuto o muy cercanos
  // El descanso no cuenta como ventana
  const maxSubs = Math.min(5, availableOut.length, availableIn.length);
  if (maxSubs <= 0) return [];

  // Determinar cuántos cambios queremos hacer en total
  const desiredTotal = 1 + Math.floor(rand() * 5); // 1-5 cambios deseados
  const totalSubs = Math.min(desiredTotal, maxSubs);

  // Determinar cuántas ventanas usaremos (máximo 3)
  const maxWindows = Math.min(3, totalSubs);
  let numWindows = 1;

  if (totalSubs >= 4) {
    // Para 4-5 cambios, usar 2-3 ventanas
    numWindows = 2 + Math.floor(rand() * 2); // 2-3 ventanas
  } else if (totalSubs >= 2) {
    // Para 2-3 cambios, usar 1-2 ventanas
    numWindows = 1 + Math.floor(rand() * 2); // 1-2 ventanas
  }

  // Distribuir cambios entre las ventanas
  const subsPerWindow: number[] = [];
  let remainingSubs = totalSubs;

  for (let i = 0; i < numWindows; i++) {
    if (i === numWindows - 1) {
      // Última ventana: todos los cambios restantes
      subsPerWindow.push(remainingSubs);
    } else {
      // Ventanas anteriores: al menos 1 cambio
      const maxInWindow = Math.min(remainingSubs - (numWindows - i - 1), 3);
      const subsInWindow = 1 + Math.floor(rand() * maxInWindow);
      subsPerWindow.push(subsInWindow);
      remainingSubs -= subsInWindow;
    }
  }

  // Asignar minutos a cada ventana
  const windowMinutes: number[] = [];
  const usedMinutes = new Set<number>();

  for (let i = 0; i < numWindows; i++) {
    let minute: number;

    if (i === 0) {
      // Primera ventana: 52-70 minutos (antes 45-70: el titular tipo salía
      // demasiado pronto y el 9 franquicia perdía los goles del tramo
      // final; el primer cambio real ronda el 60-65).
      minute = 52 + Math.floor(rand() * 19);
    } else if (i === 1) {
      // Segunda ventana: después de la primera ventana + 5-15 minutos
      const minMinute = windowMinutes[0] + 5;
      minute = Math.min(minMinute + Math.floor(rand() * 16), 85);
    } else {
      // Tercera ventana: después de la segunda ventana + 5-10 minutos
      const minMinute = windowMinutes[1] + 5;
      minute = Math.min(minMinute + Math.floor(rand() * 11), 88);
    }

    windowMinutes.push(minute);
    usedMinutes.add(minute);
  }

  // Generar los cambios agrupados por ventana
  const subs: SubstitutionEvent[] = [];
  const usedOut = new Set<string>();
  const usedIn = new Set<string>();

  // No se repite siempre el mismo orden de cambios: la prioridad combina
  // media, perfil táctico, contexto del rival y una semilla estable por partido.
  const seed =
    context?.seed ?? `${team}:${xi.map((p) => p.id).join(",")}:${bench.map((p) => p.id).join(",")}`;
  const style = context?.teamStyle ?? "balanced";
  const strengthDiff = (context?.teamStrength ?? 75) - (context?.opponentStrength ?? 75);

  // Puntuación precalculada por jugador: el comparador hasheaba la semilla
  // en cada comparación del sort (y addSub repetía el patrón por cambio).
  const outScore = (p: Player) => {
    const impact =
      style === "offensive" && isAttacking(p.positions)
        ? 2
        : style === "defensive" && isDefensive(p.positions)
          ? 1.5
          : 0;
    const fatigue = Math.max(0, 90 - p.rating) / 10 + seededNoise(`${seed}:out:${p.id}`) * 2;
    const contextBoost =
      strengthDiff > 6 && style === "offensive" && isAttacking(p.positions) ? 0.6 : impact;
    return effectivePlayerRating(p) - fatigue - contextBoost;
  };
  const outPool = availableOut
    .map((p) => ({ p, score: outScore(p) }))
    .sort((a, b) => a.score - b.score)
    .map(({ p }) => p);

  for (let windowIdx = 0; windowIdx < numWindows; windowIdx++) {
    const minute = windowMinutes[windowIdx];
    const numSubsInWindow = subsPerWindow[windowIdx];

    for (let i = 0; i < numSubsInWindow; i++) {
      if (
        !addSub(subs, minute, team, outPool, availableIn, usedOut, usedIn, {
          style,
          strengthDiff,
          seed,
          windowIdx,
          changeIndex: i,
        })
      )
        break;
    }
  }

  return subs.sort((a, b) => a.minute - b.minute);
}

function addSub(
  subs: SubstitutionEvent[],
  minute: number,
  team: "home" | "away",
  outPool: Player[],
  availableIn: Player[],
  usedOut: Set<string>,
  usedIn: Set<string>,
  context?: {
    style: "defensive" | "balanced" | "offensive";
    strengthDiff: number;
    seed: string;
    windowIdx: number;
    changeIndex: number;
  },
): boolean {
  const stayScore = (p: Player) =>
    effectivePlayerRating(p) * 0.14 +
    seededNoise(
      `${context?.seed ?? ""}:outpick:${context?.windowIdx}:${context?.changeIndex}:${p.id}`,
    ) *
      0.8 -
    (isAttacking(p.positions) ? 0.5 : 0) +
    (isDefensive(p.positions) ? 0.4 : 0);
  const playerOut = outPool
    .filter((p) => !usedOut.has(p.id))
    .map((p) => ({ p, score: stayScore(p) }))
    .sort((a, b) => a.score - b.score)[0]?.p;
  if (!playerOut) return false;

  const candidatesIn = availableIn.filter((p) => !usedIn.has(p.id));
  if (candidatesIn.length === 0) return false;

  const samePos = candidatesIn.filter((p) =>
    p.positions.some((pos) => playerOut.positions.includes(pos)),
  );
  const pool = samePos.length > 0 ? samePos : candidatesIn;
  const inScore = (p: Player) => {
    const noise =
      seededNoise(
        `${context?.seed ?? ""}:inpick:${context?.windowIdx}:${context?.changeIndex}:${p.id}`,
      ) * 3;
    const roleBoost =
      context?.style === "offensive" && isAttacking(p.positions)
        ? 2
        : context?.style === "defensive" && isDefensive(p.positions)
          ? 1.5
          : 0;
    const underdogBoost = (context?.strengthDiff ?? 0) < -6 && isAttacking(p.positions) ? 1.5 : 0;
    return effectivePlayerRating(p) + noise + roleBoost + underdogBoost;
  };
  const playerIn = pool
    .map((p) => ({ p, score: inScore(p) }))
    .sort((a, b) => b.score - a.score)[0].p;

  usedOut.add(playerOut.id);
  usedIn.add(playerIn.id);
  subs.push({
    minute,
    team,
    playerOutId: playerOut.id,
    playerOutName: playerOut.name,
    playerInId: playerIn.id,
    playerInName: playerIn.name,
  });

  return true;
}

function countSubWindows(substitutions: SubstitutionEvent[], team: "home" | "away"): number {
  const minutes = substitutions
    .filter((sub) => sub.team === team)
    .map((sub) => Number(sub.minute) || 0)
    .sort((a, b) => a - b);
  let windows = 0;
  let lastWindowMinute = -Infinity;
  for (const minute of minutes) {
    if (minute - lastWindowMinute > 3) {
      windows += 1;
      lastWindowMinute = minute;
    }
  }
  return windows;
}

/**
 * Generate the additional substitution allowance available during extra time.
 * The regular phase allows 5 changes in 3 windows; extra time adds exactly
 * one more change and one more window, so the remaining allowance is calculated
 * from what each side actually used before minute 90.
 */
export function generateExtraTimeSubs(
  xi: Player[],
  bench: Player[],
  team: "home" | "away",
  regularSubs: SubstitutionEvent[] = [],
  regularCards: CardEvent[] = [],
  context?: {
    teamStyle?: "defensive" | "balanced" | "offensive";
    teamStrength?: number;
    opponentStrength?: number;
    seed?: string;
    regularInjuries?: InjuryEvent[];
    scoreDiff?: number;
    aggregateDiff?: number;
    userPlan?: UserPlan | null;
  },
): SubstitutionEvent[] {
  if (xi.length === 0 || bench.length === 0) return [];

  const regularTeamSubs = regularSubs.filter((s) => s.team === team);
  const remainingSubs = Math.max(0, 6 - regularTeamSubs.length);
  const remainingWindows = Math.max(0, 4 - countSubWindows(regularSubs, team));
  if (remainingSubs <= 0 || remainingWindows <= 0) return [];

  const redCards = new Map<string, number>();
  for (const card of regularCards) {
    if (card.team === team && isExpulsionCard(card)) redCards.set(card.playerId, card.minute);
  }

  const onPitchAt90 = activePlayersAt(
    xi,
    bench,
    regularSubs,
    redCards,
    team,
    90,
    context?.regularInjuries ?? [],
  );
  const availableOut = onPitchAt90.filter((p) => !isGoalkeeper(p.positions));
  const usedIn = new Set(regularTeamSubs.map((s) => s.playerInId));
  const availableIn = bench.filter(
    (p) => !usedIn.has(p.id) && !redCards.has(p.id) && !isGoalkeeper(p.positions),
  );
  if (availableOut.length === 0 || availableIn.length === 0) return [];

  // In extra time teams commonly use the additional allowance, but not all
  // remaining changes are mandatory. Prefer 1-2 changes, capped by the legal
  // remaining allowance and the available players.
  const maxPossible = Math.min(remainingSubs, availableOut.length, availableIn.length);
  const desiredTotal = maxPossible <= 1 ? 1 : Math.random() < 0.72 ? 2 : 1;
  const totalSubs = Math.min(maxPossible, desiredTotal);
  if (totalSubs <= 0) return [];

  const numWindows = Math.min(
    remainingWindows,
    totalSubs,
    totalSubs > 1 && Math.random() < 0.65 ? 2 : 1,
  );
  const windowMinutes =
    numWindows === 1
      ? [94 + Math.floor(Math.random() * 18)]
      : [93 + Math.floor(Math.random() * 8), 107 + Math.floor(Math.random() * 10)];

  const counts = Array<number>(numWindows).fill(1);
  let left = totalSubs - numWindows;
  while (left > 0) {
    counts[Math.floor(Math.random() * numWindows)] += 1;
    left -= 1;
  }

  const seed =
    context?.seed ??
    `${team}:extra:${xi.map((p) => p.id).join(",")}:${bench.map((p) => p.id).join(",")}`;
  if (context?.scoreDiff !== undefined || context?.aggregateDiff !== undefined) {
    const decided: SubstitutionEvent[] = [];
    let active = [...availableOut];
    let benchLeft = [...availableIn];
    let used = regularTeamSubs.length;
    let windows = countSubWindows(regularSubs, team);
    for (const minute of [96, 110]) {
      const decision = decideCpuSubs({
        minute: minute >= 110 ? 110 : 96,
        scoreDiff: context.scoreDiff ?? 0,
        aggregateDiff: context.aggregateDiff ?? 0,
        decisiveDraw: true,
        userPlan: context.userPlan ?? null,
        active,
        bench: benchLeft,
        subsUsed: used,
        windowsUsed: windows,
        maxSubs: 6,
        maxWindows: 4,
        bookedIds: new Set(regularCards.filter((c) => c.team === team && c.cardType === "yellow").map((c) => c.playerId)),
        seedNoise: (id) => seededNoise(`${seed}:${minute}:${id}`),
      });
      for (const sub of decision.subs) {
        decided.push({ minute, team, playerOutId: sub.playerOut.id, playerOutName: sub.playerOut.name, playerInId: sub.playerIn.id, playerInName: sub.playerIn.name, reason: sub.reason, posture: decision.posture });
        active = active.map((p) => (p.id === sub.playerOut.id ? sub.playerIn : p));
        benchLeft = benchLeft.filter((p) => p.id !== sub.playerIn.id);
      }
      if (decision.subs.length) { used += decision.subs.length; windows += 1; }
      if (used >= 6 || windows >= 4) break;
    }
    if (decided.length) return decided.sort((a, b) => a.minute - b.minute);
  }
  const style = context?.teamStyle ?? "balanced";
  const strengthDiff = (context?.teamStrength ?? 75) - (context?.opponentStrength ?? 75);
  const outPool = [...availableOut];
  const subs: SubstitutionEvent[] = [];
  const usedOut = new Set<string>();
  const usedInIds = new Set<string>();

  for (let w = 0; w < numWindows; w++) {
    for (let j = 0; j < counts[w]; j++) {
      if (
        !addSub(subs, windowMinutes[w], team, outPool, availableIn, usedOut, usedInIds, {
          style,
          strengthDiff,
          seed,
          windowIdx: w,
          changeIndex: j,
        })
      )
        break;
    }
  }

  return subs.sort((a, b) => a.minute - b.minute);
}

/**
 * Returns the players actually on the pitch at a given minute, taking into
 * account tactical substitutions and red cards. A player who has left the
 * pitch is never eligible for a later goal, assist, card, injury or highlight.
 */
function activePlayersAt(
  xi: Player[],
  bench: Player[],
  substitutions: SubstitutionEvent[],
  redCards: Map<string, number>,
  team: "home" | "away",
  minute: number,
  injuries: InjuryEvent[] = [],
): Player[] {
  const all = [...xi, ...bench];
  const byId = new Map(all.map((p) => [p.id, p]));
  const starters = new Set(xi.map((p) => p.id));

  const entered = new Set<string>();
  const left = new Set<string>();
  for (const sub of substitutions) {
    if (sub.team !== team || sub.minute > minute) continue;
    left.add(sub.playerOutId);
    entered.add(sub.playerInId);
  }

  const active = all.filter((p) => {
    const wasStarter = starters.has(p.id);
    const onPitch = wasStarter ? !left.has(p.id) : entered.has(p.id);
    if (!onPitch) return false;
    const redMinute = redCards.get(p.id);
    if (redMinute !== undefined && redMinute <= minute) return false;
    // An injury at the current minute is still resolved chronologically by the
    // live UI; once the minute has passed, the player is no longer eligible.
    const wasInjured = injuries.some(
      (injury) =>
        injury.team === team &&
        injury.playerId === p.id &&
        injury.minute !== undefined &&
        injury.minute <= minute,
    );
    return !wasInjured;
  });

  // Emergency keeper: if the only goalkeeper has been dismissed/injured and
  // no legal keeper substitution could be made, an active outfielder takes the
  // gloves for simulation purposes. It remains the same player/id in stats.
  if (!active.some((player) => isGoalkeeper(player.positions))) {
    const unavailableStartingKeeper = xi.some((player) => {
      if (!isGoalkeeper(player.positions)) return false;
      const redMinute = redCards.get(player.id);
      const dismissed = redMinute !== undefined && redMinute <= minute;
      const injured = injuries.some(
        (injury) =>
          injury.team === team &&
          injury.playerId === player.id &&
          injury.minute !== undefined &&
          injury.minute <= minute,
      );
      return dismissed || injured;
    });
    if (unavailableStartingKeeper && active.length > 0) {
      const emergency = active
        .filter((player) => !isGoalkeeper(player.positions))
        .sort((a, b) => {
          const keeperFit = (player: Player) =>
            (isDefensive(player.positions) ? 8 : 0) +
            Number(player.attributes?.DEF ?? 0) * 0.04 +
            Number(player.attributes?.PHY ?? 0) * 0.03 +
            player.rating * 0.01;
          return keeperFit(b) - keeperFit(a);
        })[0];
      if (emergency) {
        return active.map((player) =>
          player.id === emergency.id
            ? {
                ...player,
                positions: [
                  "GK",
                  ...player.positions.filter((position) => position !== "GK"),
                ] as PosCode[],
              }
            : player,
        );
      }
    }
  }
  return active;
}

/**
 * If a goalkeeper is sent off, use the reserve goalkeeper and remove an
 * outfielder when a substitution and a window remain. Otherwise activePlayersAt
 * automatically makes the best emergency outfielder act as keeper.
 */
function replaceDismissedGoalkeepers(
  xi: Player[],
  bench: Player[],
  team: "home" | "away",
  redCards: Map<string, number>,
  substitutions: SubstitutionEvent[],
  injuries: InjuryEvent[] = [],
): void {
  const sentOffKeepers = xi
    .filter((player) => isGoalkeeper(player.positions) && redCards.has(player.id))
    .map((player) => ({ player, minute: Number(redCards.get(player.id)) }))
    .sort((a, b) => a.minute - b.minute);
  const usedIncoming = new Set(
    substitutions.filter((sub) => sub.team === team).map((sub) => sub.playerInId),
  );
  for (const dismissal of sentOffKeepers) {
    const minute = dismissal.minute;
    if (!Number.isFinite(minute)) continue;
    const stillHasKeeper = activePlayersAt(
      xi,
      bench,
      substitutions,
      redCards,
      team,
      minute,
      injuries,
    ).some((player) => isGoalkeeper(player.positions));
    if (stillHasKeeper) continue;
    const incomingKeeper = bench.find(
      (player) =>
        isGoalkeeper(player.positions) && !usedIncoming.has(player.id) && !redCards.has(player.id),
    );
    if (!incomingKeeper) continue;
    const teamSubs = substitutions.filter((sub) => sub.team === team);
    const windows = countSubWindows(substitutions, team);
    const alreadyInWindow = teamSubs.some((sub) => Math.abs(sub.minute - minute) <= 3);
    if (teamSubs.length >= 5 || (windows >= 3 && !alreadyInWindow)) continue;
    const activeOutfield = activePlayersAt(
      xi,
      bench,
      substitutions,
      redCards,
      team,
      minute,
      injuries,
    )
      .filter((player) => !isGoalkeeper(player.positions))
      .sort((a, b) => a.rating - b.rating);
    const outgoing = activeOutfield[0];
    if (!outgoing) continue;
    substitutions.push({
      minute,
      team,
      playerOutId: outgoing.id,
      playerOutName: outgoing.name,
      playerInId: incomingKeeper.id,
      playerInName: incomingKeeper.name,
    });
    usedIncoming.add(incomingKeeper.id);
    substitutions.sort((a, b) => a.minute - b.minute);
  }
}

/** Public wrapper used by tournament/store flows that need the exact players
 * still on the pitch at a given minute (including extra-time substitutions and
 * red cards). */
export function getActivePlayersAtMinute(
  xi: Player[],
  bench: Player[],
  substitutions: SubstitutionEvent[],
  cards: CardEvent[],
  team: "home" | "away",
  minute: number,
  injuries: InjuryEvent[] = [],
): Player[] {
  const redCards = new Map<string, number>(
    cards.filter((c) => c.team === team && isExpulsionCard(c)).map((c) => [c.playerId, c.minute]),
  );
  return activePlayersAt(xi, bench, substitutions, redCards, team, minute, injuries);
}

function participantsFromSubs(
  xi: Player[],
  bench: Player[],
  substitutions: SubstitutionEvent[],
  team: "home" | "away",
): Player[] {
  const ids = new Set(xi.map((p) => p.id));
  const all = [...xi, ...bench];
  for (const sub of substitutions) {
    if (sub.team === team) ids.add(sub.playerInId);
  }
  return all.filter((p) => ids.has(p.id));
}

function buildMinutesPlayed(
  xi: Player[],
  bench: Player[],
  substitutions: SubstitutionEvent[],
  cards: CardEvent[],
  injuries: InjuryEvent[],
  team: "home" | "away",
  matchDuration = 90,
): Record<string, number> {
  const minutes: Record<string, number> = {};
  const participants = participantsFromSubs(xi, bench, substitutions, team);
  const all = new Set(participants.map((p) => p.id));
  const startAt = new Map<string, number>();
  const onPitch = new Set<string>(xi.map((p) => p.id));

  for (const id of onPitch) startAt.set(id, 0);

  const addInterval = (id: string, endMinute: number) => {
    const started = startAt.get(id);
    if (started === undefined) return;
    minutes[id] = (minutes[id] ?? 0) + Math.max(0, endMinute - started);
    startAt.delete(id);
  };

  const timeline = substitutions
    .filter((s) => s.team === team)
    .slice()
    .sort((a, b) => a.minute - b.minute);

  for (const sub of timeline) {
    if (onPitch.has(sub.playerOutId)) {
      addInterval(sub.playerOutId, sub.minute);
      onPitch.delete(sub.playerOutId);
    }
    if (all.has(sub.playerInId) && !onPitch.has(sub.playerInId)) {
      onPitch.add(sub.playerInId);
      startAt.set(sub.playerInId, sub.minute);
    }
  }

  for (const card of cards) {
    if (card.team !== team || !isExpulsionCard(card)) continue;
    if (onPitch.has(card.playerId)) {
      addInterval(card.playerId, card.minute);
      onPitch.delete(card.playerId);
    }
  }

  for (const injury of injuries) {
    if (injury.team !== team || injury.minute === undefined || injury.forcedSub) continue;
    if (onPitch.has(injury.playerId)) {
      addInterval(injury.playerId, injury.minute);
      onPitch.delete(injury.playerId);
    }
  }

  for (const id of onPitch) {
    addInterval(id, matchDuration);
  }

  // A player who entered and was later injured/expelled is already accounted
  // for above; keep a deterministic integer minute count for the UI.
  for (const id of all) {
    minutes[id] = Math.max(0, Math.min(matchDuration, Math.round(minutes[id] ?? 0)));
  }

  return minutes;
}

/**
 * Calculates final physical energy from the player's persistent pre-match
 * energy, minutes actually spent on the pitch and the team's effort level.
 * Everyone starts from their saved energy: substitutes do not reset to
 * 100 on entry and non-participants keep theirs (recovery is by days).
 * CPU players arrive here at 100 by design (no CPU fatigue).
 */
export function calculateEnergyAtEnd(
  xi: Player[],
  bench: Player[],
  substitutions: SubstitutionEvent[],
  cards: CardEvent[],
  injuries: InjuryEvent[],
  team: "home" | "away",
  tactics?: SimTactics | null,
  matchDuration = 90,
  contextDrainMultiplier = 1,
  formationStaminaMultiplier = 1,
): Record<string, number> {
  const minutes = buildMinutesPlayed(
    xi,
    bench,
    substitutions,
    cards,
    injuries,
    team,
    matchDuration,
  );
  const all = [...xi, ...bench];
  const result: Record<string, number> = {};
  const pressure = (tactics?.pressure ?? "medium") as "low" | "medium" | "high";
  const baseStaminaMultiplier = tacticsModifiers(tactics ?? null, xi).stamina * formationStaminaMultiplier;
  const projectedEnergy = all
    .filter((player) => Number(minutes[player.id] ?? 0) > 0)
    .map((player) => {
      const mins = Number(minutes[player.id] ?? 0);
      const startEnergy = player.energy ?? 100;
      const drain = drainPerMinute(player.positions?.[0] ?? "MC", pressure, baseStaminaMultiplier);
      return Math.max(0, Math.min(100, startEnergy - mins * drain * contextDrainMultiplier));
    });
  const projectedAverageStamina = projectedEnergy.length
    ? projectedEnergy.reduce((sum, energy) => sum + energy, 0) / projectedEnergy.length
    : 100;
  const staminaMultiplier =
    tacticsModifiers(tactics ?? null, xi, {
      minute: matchDuration,
      averageStamina: projectedAverageStamina,
    }).stamina * formationStaminaMultiplier;
  for (const player of all) {
    const mins = Number(minutes[player.id] ?? 0);
    if (mins <= 0) {
      result[player.id] = Math.max(0, Math.min(100, player.energy ?? 100));
      continue;
    }
    const startEnergy = player.energy ?? 100;
    const drain = drainPerMinute(player.positions?.[0] ?? "MC", pressure, staminaMultiplier);
    result[player.id] =
      Math.round(Math.max(0, Math.min(100, startEnergy - mins * drain * contextDrainMultiplier)) * 10) / 10;
  }
  return result;
}

const buildSaveDetail = (keeper: Player, attacker?: Player) => {
  const name = attacker?.name || "El atacante";
  const variants = [
    `${keeper.name} se estira abajo y atrapa el disparo cruzado de ${name}.`,
    `${name} prueba de primeras, pero ${keeper.name} responde con una mano firme y desvía el balón.`,
    `${keeper.name} sale bien de su portería y tapa el remate de ${name} antes de que pueda ajustar el tiro.`,
    `Disparo raso de ${name} al palo largo; ${keeper.name} llega a tiempo y manda la pelota a córner.`,
    `${name} consigue girarse en el área, aunque ${keeper.name} aguanta el movimiento y bloquea el golpeo.`,
    `${keeper.name} reacciona a quemarropa ante el remate de ${name} y evita el gol con una parada de reflejos.`,
    `Centro atrás y remate de ${name}. ${keeper.name} se hace enorme y rechaza el balón con las dos manos.`,
    `${name} encuentra un pequeño espacio en la frontal, pero ${keeper.name} se vence a tiempo para desviar el disparo.`,
    `Remate potente de ${name}; ${keeper.name} mete los puños y aleja el peligro antes del rechace.`,
    `${keeper.name} lee la jugada, se coloca a tiempo y acaba sacando el tiro de ${name}.`,
    `${name} busca sorprender con un tiro ajustado, pero ${keeper.name} baja rápido y evita que entre por su palo.`,
    `La ocasión termina con un mano a mano: ${keeper.name} espera hasta el último segundo y tapa el remate de ${name}.`,
  ];
  return variants[Math.floor(rand() * variants.length)];
};

const buildWoodworkDetail = (player: Player) => {
  const variants = [
    `${player.name} recorta desde la banda y estrella un disparo seco en el palo.`,
    `${player.name} conecta un remate de primeras que golpea el travesaño y sale despedido.`,
    `Gran golpeo de ${player.name} desde la frontal: la pelota besa la madera y se va fuera.`,
    `${player.name} gana el segundo palo y cabecea al poste. El balón queda muerto antes del despeje.`,
    `Rechace al borde del área y ${player.name} no se lo piensa: latigazo al poste.`,
    `${player.name} encuentra la escuadra con una vaselina, pero el travesaño evita el gol.`,
    `Disparo cruzado de ${player.name} que supera al portero y termina estrellándose en el palo.`,
    `${player.name} se hace hueco entre dos rivales y saca un derechazo que retumba en la madera.`,
    `Centro al segundo palo y remate de ${player.name}; la pelota toca el poste y se marcha por línea de fondo.`,
    `${player.name} engancha un balón suelto dentro del área y el remate acaba en el larguero.`,
  ];
  return variants[Math.floor(rand() * variants.length)];
};

// Ultra-fast simulation for bulk matchdays (no detailed events, just results)
// NOTE: Stats recording is handled by applyMatchToStats after the simulation

const LEAGUE_TEAM_COUNT_CACHE = new Map<string, number>();

function cachedLeagueTeamCount(leagueId: string): number {
  const cached = LEAGUE_TEAM_COUNT_CACHE.get(leagueId);
  if (cached !== undefined) return cached;
  const count = teamsByLeague(leagueId).length;
  LEAGUE_TEAM_COUNT_CACHE.set(leagueId, count);
  return count;
}

/** Build a deterministic home-oriented momentum curve for instant/AI simulations.
 * It uses the same scored chances, saves, penalties and woodwork that are
 * persisted with the fixture, so a skipped match still has a meaningful chart.
 */
function buildFastMatchMomentumHistory(
  homeStrength: number,
  awayStrength: number,
  events: MatchEvent[],
  highlights: HighlightEvent[],
): Array<{ minute: number; value: number }> {
  const strengthBias = Math.max(-12, Math.min(12, (homeStrength - awayStrength) * 0.34));
  const impulses = new Map<number, number>();
  const add = (minute: number, side: "home" | "away", weight: number) => {
    if (!Number.isFinite(minute) || minute < 1 || minute > 90) return;
    impulses.set(minute, (impulses.get(minute) ?? 0) + (side === "home" ? weight : -weight));
  };
  for (const event of events) {
    const weight =
      event.type === "penalty_goal"
        ? 13
        : event.type === "goal" || event.type === "own_goal" || event.type === "free_kick_goal"
          ? 11
          : 0;
    add(event.minute, event.team, weight);
  }
  for (const item of highlights) {
    const weight =
      item.type === "big_chance"
        ? 9
        : item.type === "woodwork"
          ? 10
          : item.type === "penalty_missed"
            ? 10
            : item.type === "var_disallowed"
              ? 8
              : item.type === "save"
                ? 6
                : item.type === "penalty_awarded"
                  ? 7
                  : 0;
    // Saves are recorded against the defending goalkeeper; the attacking
    // team created the pressure that caused the save.
    const side = item.type === "save" ? (item.team === "home" ? "away" : "home") : item.team;
    add(item.minute, side, weight);
  }
  let value = 50 + strengthBias;
  const history = [{ minute: 0, value: Math.max(8, Math.min(92, value)) }];
  for (let minute = 1; minute <= 90; minute++) {
    const impulse = impulses.get(minute) ?? 0;
    const ebb = Math.sin(minute * 0.47) * 1.8 + Math.sin(minute * 0.19 + 1.4) * 1.2;
    value += (50 + strengthBias - value) * 0.13 + ebb + impulse;
    value = Math.max(6, Math.min(94, value));
    history.push({ minute, value: Number(value.toFixed(2)) });
  }
  return history;
}

/**
 * Tarjetas compartidas por el motor rápido y el detallado (C1+C3).
 *
 * Antes: ~1,6-2,0 amarillas/partido (real ~3,2-4,5) con base por bloque
 * posicional y tope 0,20. Ahora la base es por demarcación principal —un
 * pivote o un central amonesta mucho más que un extremo— escalada por el
 * estilo (presión/agresividad vía tacticsModifiers) y por la dureza
 * arbitral de la liga. Las rojas se mantienen en su rango anterior
 * (~0,14-0,18/partido): al duplicar amarillas, la segunda amarilla baja
 * de coeficiente 0,10 a 0,05 y la roja directa de 0,0035 a 0,0032 por
 * jugador. Con ~3,8 amarillas/partido, un central titular acumula ~7-8
 * por temporada y cumple un ciclo de sanción, como en el fútbol real.
 */
const YELLOW_BASE_BY_POSITION: Record<string, number> = {
  GK: 0.03,
  DFC: 0.235,
  LD: 0.195,
  LI: 0.195,
  MCD: 0.255,
  MC: 0.185,
  MD: 0.15,
  MI: 0.15,
  MCO: 0.125,
  ED: 0.105,
  EI: 0.105,
  DC: 0.115,
};

const CARD_REASONS_SHARED = [
  "entrada dura",
  "juego peligroso",
  "protestar",
  "cortar un contragolpe",
  "agarrón",
  "perder tiempo",
  "falta táctica",
];
const RED_REASONS_SHARED = [
  "entrada muy dura",
  "mano en el área",
  "última falta",
  "conducta violenta",
];

function simulateTeamCardsShared(
  xi: Player[],
  bench: Player[],
  team: "home" | "away",
  tactics: SimTactics | null,
  substitutions: SubstitutionEvent[],
  yellowMultiplier: number,
  redMultiplier = 1,
): CardEvent[] {
  const cards: CardEvent[] = [];
  const mods = tacticsModifiers(tactics, xi);
  const aggression = mods.aggression * mods.foulRisk;
  for (const player of [...xi, ...bench]) {
    const primary = player.positions?.[0] ?? "MC";
    // Sin confianza se llega tarde y se protesta más; en racha, menos.
    const base = Math.min(
      0.4,
      (YELLOW_BASE_BY_POSITION[primary] ?? 0.15) *
        aggression *
        yellowMultiplier *
        (1 - moraleFormDelta(player) * 0.07),
    );

    // Roja directa: rara, disponible en cualquier competición/modo.
    if (rand() < 0.0032 * redMultiplier * (1 - moraleFormDelta(player) * 0.08)) {
      const minute = 15 + Math.floor(rand() * 80);
      const active = activePlayersAt(xi, bench, substitutions, new Map(), team, minute);
      if (!active.some((p) => p.id === player.id)) continue;
      cards.push({
        minute,
        team,
        playerId: player.id,
        playerName: player.name,
        cardType: "red",
        isSecondYellow: false,
        reason: RED_REASONS_SHARED[Math.floor(rand() * RED_REASONS_SHARED.length)],
      });
      continue;
    }

    if (rand() >= base) continue;

    const firstMinute = 8 + Math.floor(rand() * 87);
    const activeAtFirst = activePlayersAt(xi, bench, substitutions, new Map(), team, firstMinute);
    if (!activeAtFirst.some((p) => p.id === player.id)) continue;
    cards.push({
      minute: firstMinute,
      team,
      playerId: player.id,
      playerName: player.name,
      cardType: "yellow",
      isSecondYellow: false,
      reason: CARD_REASONS_SHARED[Math.floor(rand() * CARD_REASONS_SHARED.length)],
    });

    // Segunda amarilla contextual: más probable cuanto antes llegó la
    // primera y para perfiles defensivos (pivote/central/lateral).
    const timeLeft = Math.max(0, 94 - firstMinute) / 94;
    const defensiveProfile = ["DFC", "LD", "LI", "MCD"].includes(primary) ? 1.35 : 1;
    const secondYellowChance = 0.05 * redMultiplier * timeLeft * defensiveProfile;
    if (rand() < secondYellowChance) {
      const secondMinute = Math.min(
        94,
        firstMinute + 5 + Math.floor(rand() * Math.max(1, 94 - firstMinute)),
      );
      const activeAtSecond = activePlayersAt(
        xi,
        bench,
        substitutions,
        new Map(),
        team,
        secondMinute,
      );
      if (activeAtSecond.some((p) => p.id === player.id)) {
        cards.push({
          minute: secondMinute,
          team,
          playerId: player.id,
          playerName: player.name,
          cardType: "red",
          isSecondYellow: true,
          reason: "doble amarilla",
        });
      }
    }
  }
  return cards;
}

const PENALTY_FOUL_REASONS = [
  "derriba",
  "hace falta sobre",
  "agarra a",
  "pisa a",
  "comete mano ante",
];

/**
 * Construye el evento de un gol ya incluido en el marcador, con la misma
 * clasificación en motor rápido, detallado y prórroga (GOAL_TYPE_SHARES).
 * El marcador nunca depende de esta clasificación: solo se etiqueta quién
 * y cómo lo marcó, así que ambos motores comparten distribución exacta.
 */
function buildGoalEventShared(params: {
  minute: number;
  team: "home" | "away";
  attackActive: Player[];
  defendActive: Player[];
  tactics: SimTactics | null;
  scorerConcentration?: number;
  matchContext?: MatchContext | null;
  slotById?: Map<string, PosCode>;
}): MatchEvent | null {
  const { minute, team, attackActive, defendActive, tactics } = params;
  if (attackActive.length === 0) return null;
  const roll = rand();
  // Árbitro tarjetero/penaltero y clima de errores mueven la clasificación
  // del gol ya incluido en el marcador, igual en rápido, detallado y prórroga.
  const ctx = params.matchContext ?? neutralMatchContext();
  const ownGoalShare = Math.min(0.06, GOAL_TYPE_SHARES.ownGoal * ctx.effects.ownGoal);
  const penaltyShare = Math.min(0.16, GOAL_TYPE_SHARES.penalty * ctx.effects.penalty);

  if (roll < ownGoalShare && defendActive.length > 0) {
    const defenders = defendActive.filter((p) => isDefensive(p.positions));
    const keeper = defendActive.find((p) => isGoalkeeper(p.positions));
    const pool = defenders.length > 0 ? defenders : defendActive;
    const unlucky =
      keeper && rand() < 0.12
        ? keeper
        : (weightedPlayerPick(pool, (p) => Math.max(0.2, 1 - moraleFormDelta(p) * 0.35)) ??
          pool[0]);
    return { minute, team, type: "own_goal", scorerId: unlucky.id, scorerName: unlucky.name };
  }

  if (roll < ownGoalShare + penaltyShare) {
    const taker = selectPenaltyTaker(attackActive, tactics?.penaltyTakerId);
    if (taker) {
      const foulPool = defendActive.filter((p) => !isGoalkeeper(p.positions));
      const offender = foulPool[Math.floor(rand() * Math.max(1, foulPool.length))];
      const foulVerb = PENALTY_FOUL_REASONS[Math.floor(rand() * PENALTY_FOUL_REASONS.length)];
      return {
        minute,
        team,
        type: "penalty_goal",
        scorerId: taker.id,
        scorerName: taker.name,
        detail: offender
          ? `Penalti: ${offender.name} ${foulVerb} ${taker.name}`
          : "Penalti señalado",
      };
    }
  }

  if (roll < ownGoalShare + penaltyShare + GOAL_TYPE_SHARES.freeKick) {
    const shooter =
      selectDeadBallTaker(attackActive, tactics?.freekickTakerId, "freekick") ??
      pickScorer(attackActive, 1, params.slotById);
    if (shooter) {
      return {
        minute,
        team,
        type: "free_kick_goal",
        scorerId: shooter.id,
        scorerName: shooter.name,
        setPieceTakerId: shooter.id,
        setPieceTakerName: shooter.name,
        detail: "Falta directa",
      };
    }
  }

  const scorer = pickScorer(attackActive, params.scorerConcentration ?? 1, params.slotById);
  const assister = pickAssister(attackActive, scorer.id, params.slotById);
  const fromCorner = !!assister && rand() < 0.15;
  return {
    minute,
    team,
    type: "goal",
    scorerId: scorer.id,
    scorerName: scorer.name,
    assistId: assister?.id,
    assistName: assister?.name,
    setPieceTakerId: fromCorner ? assister?.id : undefined,
    setPieceTakerName: fromCorner ? assister?.name : undefined,
    detail: fromCorner ? "A la salida de un córner" : undefined,
  };
}

/**
 * Penalti fallado como highlight (no mueve el marcador: los penaltis
 * convertidos ya están dentro de la clasificación de goles). Misma
 * frecuencia en ambos motores; escala con el dominio atacante.
 */
function maybeMissedPenaltyHighlight(params: {
  team: "home" | "away";
  attackActiveAt: (minute: number) => Player[];
  defendActiveAt: (minute: number) => Player[];
  tactics: SimTactics | null;
  attackShare: number;
  penaltyMultiplier?: number;
}): HighlightEvent | null {
  const chance =
    (0.025 + 0.035 * Math.max(0, Math.min(1, params.attackShare))) *
    (params.penaltyMultiplier ?? 1);
  if (rand() >= chance) return null;
  const minute = 8 + Math.floor(rand() * 81);
  const attackActive = params.attackActiveAt(minute);
  const taker = selectPenaltyTaker(attackActive, params.tactics?.penaltyTakerId);
  if (!taker) return null;
  const keeper = params.defendActiveAt(minute).find((p) => isGoalkeeper(p.positions));
  return {
    minute,
    team: params.team,
    type: "penalty_missed",
    playerId: taker.id,
    playerName: taker.name,
    detail: keeper
      ? `Penalti señalado — lo falla, para ${keeper.name}`
      : "Penalti señalado — lo falla",
  };
}

/**
 * Gol anulado por el VAR como highlight independiente. Antes el motor
 * detallado anulaba el 7 % de los goles del Poisson (y el rápido ninguno),
 * otra fuente de divergencia; ahora es un lance extra que no consume
 * goles del marcador y aparece igual en ambos motores.
 */
function maybeVarDisallowedHighlight(params: {
  homeActiveAt: (minute: number) => Player[];
  awayActiveAt: (minute: number) => Player[];
}): HighlightEvent | null {
  if (rand() >= 0.09) return null;
  const team = rand() < 0.5 ? "home" : "away";
  const minute = 5 + Math.floor(rand() * 88);
  const pool = (team === "home" ? params.homeActiveAt(minute) : params.awayActiveAt(minute)).filter(
    (p) => !isGoalkeeper(p.positions),
  );
  if (pool.length === 0) return null;
  const player = pool[Math.floor(rand() * pool.length)];
  return {
    minute,
    team,
    type: "var_disallowed",
    playerId: player.id,
    playerName: player.name,
    detail:
      rand() < 0.6 ? "Gol anulado por fuera de juego (VAR)" : "Gol anulado por falta previa (VAR)",
  };
}


export type TieContext = {
  /** Diferencia de global antes del partido, desde el local. */
  aggregateDiff?: number;
  /** Empate al final = prórroga/penaltis. */
  decisiveDraw?: boolean;
};

/**
 * Cronología compartida rápido/detallado (cambios CPU inteligentes,
 * 2026-12-29). Antes el marcador se sorteaba entero y los cambios se
 * planeaban antes sin mirar el resultado. Ahora el partido se simula por
 * tramos y en cada ventana (58', 72', 83') cada CPU decide con el marcador
 * —y el global— conocido: la postura mueve el xG del tramo siguiente con
 * topes (volcarse crea y concede; cerrar baja ambos). Tarjetas y lesiones
 * se sortean antes como línea temporal provisional y se filtran al final
 * contra los cambios realmente hechos.
 */
function simulateChronology(params: {
  home: Team;
  away: Team;
  homeXI: Player[];
  awayXI: Player[];
  homeBench: Player[];
  awayBench: Player[];
  homeTactics: SimTactics | null;
  awayTactics: SimTactics | null;
  homeFormation?: FormationName;
  awayFormation?: FormationName;
  lh: number;
  la: number;
  scorerConcentration: number;
  yellowMultiplier: number;
  ctx: MatchContext;
  tie?: TieContext | null;
}): {
  events: MatchEvent[];
  cards: CardEvent[];
  injuries: InjuryEvent[];
  substitutions: SubstitutionEvent[];
  lh: number;
  la: number;
} {
  const { homeXI, awayXI, homeBench, awayBench, ctx } = params;
  let cards: CardEvent[] = [
    ...simulateTeamCardsShared(homeXI, homeBench, "home", params.homeTactics, [], params.yellowMultiplier * ctx.effects.yellow * formationModifiers(params.homeFormation).foulRisk, ctx.effects.red),
    ...simulateTeamCardsShared(awayXI, awayBench, "away", params.awayTactics, [], params.yellowMultiplier * ctx.effects.yellow * formationModifiers(params.awayFormation).foulRisk, ctx.effects.red),
  ].sort((a, b) => a.minute - b.minute);
  const redsOf = (team: "home" | "away") => {
    const map = new Map<string, number>();
    for (const c of cards) if (c.team === team && isExpulsionCard(c)) map.set(c.playerId, Math.min(map.get(c.playerId) ?? 99, c.minute));
    return map;
  };
  let homeReds = redsOf("home");
  let awayReds = redsOf("away");

  let injuries: InjuryEvent[] = [];
  const homeInj = maybeInjury(homeXI, "home", homeBench, [], homeReds, params.homeTactics, cachedLeagueTeamCount(params.home.league), ctx.effects.injury);
  const awayInj = maybeInjury(awayXI, "away", awayBench, [], awayReds, params.awayTactics, cachedLeagueTeamCount(params.away.league), ctx.effects.injury);
  if (homeInj) injuries.push(homeInj);
  if (awayInj) injuries.push(awayInj);

  const substitutions: SubstitutionEvent[] = [];
  for (const inj of injuries) {
    if (inj.forcedSub && inj.replacementId && inj.replacementName && inj.minute !== undefined) {
      substitutions.push({ minute: inj.minute, team: inj.team, playerOutId: inj.playerId, playerOutName: inj.playerName, playerInId: inj.replacementId, playerInName: inj.replacementName, reason: "Cambio forzado por lesión" });
    }
  }

  const redExposure = (reds: Map<string, number>) =>
    Math.min(1.5, [...reds.values()].reduce((sum, m) => sum + Math.max(0, 90 - m) / 90, 0));
  const homeRedExp = redExposure(homeReds);
  const awayRedExp = redExposure(awayReds);
  const baseLh = Math.max(0.05, params.lh * Math.max(0.55, 1 - homeRedExp * 0.24 + awayRedExp * 0.1));
  const baseLa = Math.max(0.05, params.la * Math.max(0.55, 1 - awayRedExp * 0.24 + homeRedExp * 0.1));

  const activeAt = (team: "home" | "away", minute: number) =>
    activePlayersAt(team === "home" ? homeXI : awayXI, team === "home" ? homeBench : awayBench, substitutions, team === "home" ? homeReds : awayReds, team, minute, injuries);
  const posById = new Map<string, string[]>();
  for (const p of [...homeXI, ...homeBench, ...awayXI, ...awayBench]) posById.set(p.id, p.positions);
  const posOf = (id?: string) => (id ? (posById.get(id) ?? []) : []);

  const events: MatchEvent[] = [];
  const segments = [
    { from: 1, to: 57, share: 0.5, checkpoint: 0 },
    { from: 58, to: 71, share: 0.15, checkpoint: 58 },
    { from: 72, to: 82, share: 0.14, checkpoint: 72 },
    { from: 83, to: 94, share: 0.21, checkpoint: 83 },
  ];
  let homeMult = 1;
  let awayMult = 1;
  let expectedHome = 0;
  let expectedAway = 0;

  for (const segment of segments) {
    if (segment.checkpoint > 0) {
      const minute = segment.checkpoint;
      const homeGoals = events.filter((e) => e.team === "home").length;
      const awayGoals = events.filter((e) => e.team === "away").length;
      const decisions = (["home", "away"] as const).map((team) => {
        const active = activeAt(team, minute - 1);
        const activeIds = new Set(active.map((p) => p.id));
        const usedIn = new Set(substitutions.filter((s) => s.team === team).map((s) => s.playerInId));
        const bench = (team === "home" ? homeBench : awayBench).filter((p) => !activeIds.has(p.id) && !usedIn.has(p.id));
        const oppEvents = events.filter((e) => e.team !== team);
        let rightThreat = 0;
        let leftThreat = 0;
        for (const e of oppEvents) {
          for (const id of [e.scorerId, e.assistId]) {
            const pos = posOf(id);
            if (pos.includes("ED") || pos.includes("MD")) rightThreat++;
            if (pos.includes("EI") || pos.includes("MI")) leftThreat++;
          }
        }
        const threatenedSide = rightThreat > leftThreat && rightThreat >= 2 ? "left" : leftThreat > rightThreat && leftThreat >= 2 ? "right" : null;
        const teamSubs = substitutions.filter((s) => s.team === team);
        return decideCpuSubs({
          minute,
          scoreDiff: team === "home" ? homeGoals - awayGoals : awayGoals - homeGoals,
          aggregateDiff: team === "home" ? (params.tie?.aggregateDiff ?? 0) : -(params.tie?.aggregateDiff ?? 0),
          decisiveDraw: params.tie?.decisiveDraw,
          userPlan: userPlanFromTactics(team === "home" ? params.homeTactics : params.awayTactics),
          active,
          bench,
          subsUsed: teamSubs.length,
          windowsUsed: countSubWindows(substitutions, team),
          bookedIds: new Set(cards.filter((c) => c.team === team && c.cardType === "yellow" && c.minute < minute).map((c) => c.playerId)),
          threatenedSide,
          seedNoise: (id) => seededNoise(`${team}:${minute}:${id}`),
        });
      });
      (["home", "away"] as const).forEach((team, i) => {
        for (const sub of decisions[i].subs) {
          substitutions.push({ minute, team, playerOutId: sub.playerOut.id, playerOutName: sub.playerOut.name, playerInId: sub.playerIn.id, playerInName: sub.playerIn.name, reason: sub.reason, posture: decisions[i].posture });
        }
      });
      homeMult = Math.max(0.72, Math.min(1.42, decisions[0].ownXg * decisions[1].oppXg));
      awayMult = Math.max(0.72, Math.min(1.42, decisions[1].ownXg * decisions[0].oppXg));
    }
    const segLh = baseLh * segment.share * homeMult;
    const segLa = baseLa * segment.share * awayMult;
    expectedHome += segLh;
    expectedAway += segLa;
    const minuteInSegment = () => {
      const span = segment.to - segment.from + 1;
      const skewed = 1 - Math.pow(1 - rand(), 1.2);
      return segment.from + Math.min(span - 1, Math.floor(skewed * span));
    };
    const goals: Array<{ minute: number; team: "home" | "away" }> = [
      ...Array.from({ length: poisson(segLh) }, () => ({ minute: minuteInSegment(), team: "home" as const })),
      ...Array.from({ length: poisson(segLa) }, () => ({ minute: minuteInSegment(), team: "away" as const })),
    ].sort((a, b) => a.minute - b.minute);
    for (const goal of goals) {
      const event = buildGoalEventShared({
        minute: goal.minute,
        team: goal.team,
        attackActive: activeAt(goal.team, goal.minute),
        defendActive: activeAt(goal.team === "home" ? "away" : "home", goal.minute),
        tactics: goal.team === "home" ? params.homeTactics : params.awayTactics,
        scorerConcentration: params.scorerConcentration,
        matchContext: ctx,
        slotById: slotByIdAt(
          goal.team === "home" ? homeXI : awayXI,
          goal.team === "home" ? params.homeFormation : params.awayFormation,
          substitutions,
          goal.team,
          goal.minute,
        ),
      });
      if (event) events.push(event);
    }
  }
  events.sort((a, b) => a.minute - b.minute);
  substitutions.sort((a, b) => a.minute - b.minute);

  // Coherencia final: nadie recibe tarjeta/lesión tras salir, ni un cambio
  // saca a quien ya estaba lesionado/expulsado.
  const subOutAt = new Map<string, number>();
  const subInAt = new Map<string, number>();
  for (const s of substitutions) { subOutAt.set(s.playerOutId, s.minute); subInAt.set(s.playerInId, s.minute); }
  injuries = injuries.filter((inj) => {
    const out = subOutAt.get(inj.playerId);
    const red = (inj.team === "home" ? homeReds : awayReds).get(inj.playerId);
    return (out === undefined || out >= (inj.minute ?? 0)) && (red === undefined || red > (inj.minute ?? 0));
  });
  const validInjuryIds = new Set(injuries.map((i) => i.playerId));
  const finalSubs = substitutions.filter((s) => {
    if (s.reason === "Cambio forzado por lesión") return validInjuryIds.has(s.playerOutId);
    const inj = injuries.find((i) => i.team === s.team && i.playerId === s.playerOutId);
    const red = (s.team === "home" ? homeReds : awayReds).get(s.playerOutId);
    return (!inj || s.minute <= (inj.minute ?? 99)) && (red === undefined || red > s.minute);
  });
  cards = cards.filter((c) => {
    const out = subOutAt.get(c.playerId);
    const inn = subInAt.get(c.playerId);
    const inj = injuries.find((i) => i.team === c.team && i.playerId === c.playerId);
    const red = (c.team === "home" ? homeReds : awayReds).get(c.playerId);
    if (out !== undefined && c.minute > out) return false;
    if (inn !== undefined && c.minute < inn) return false;
    if (inj && c.minute > (inj.minute ?? 99)) return false;
    if (red !== undefined && c.minute > red && !isExpulsionCard(c)) return false;
    return true;
  });
  homeReds = redsOf("home");
  awayReds = redsOf("away");
  return { events, cards, injuries, substitutions: finalSubs, lh: expectedHome, la: expectedAway };
}

export function simulateMatchFast(
  home: Team,
  away: Team,
  homeXI: Player[],
  awayXI: Player[],
  opts: {
    homeBench?: Player[];
    awayBench?: Player[];
    homeTactics?: SimTactics | null;
    awayTactics?: SimTactics | null;
    homeFormation?: FormationName;
    awayFormation?: FormationName;
    competitionProfile?: MatchCompetitionProfile;
    matchContext?: MatchContext | null;
    tie?: TieContext | null;
    /**
     * "background": fondo de liga sin el usuario. No genera el detalle
     * que slimSave descarta al guardar (highlights, momentum, timeline,
     * energía, once final); marcador, eventos, tarjetas, lesiones,
     * cambios, notas y MVP se generan igual, y el conteo de paradas
     * que alimenta la nota del portero conserva su distribución.
     */
    detail?: "full" | "background";
  } = {},
): SimResult {
  const homeBench = opts.homeBench ?? [];
  const awayBench = opts.awayBench ?? [];
  const homeTactics = resolveMatchTactics(opts.homeTactics ?? null, homeXI, home.id);
  const awayTactics = resolveMatchTactics(opts.awayTactics ?? null, awayXI, away.id);
  const homeFormation = opts.homeFormation ?? "Táctica 4-4-2";
  const awayFormation = opts.awayFormation ?? "Táctica 4-4-2";
  const ctx = opts.matchContext ?? neutralMatchContext();
  const backgroundDetail = opts.detail === "background";

  // A legacy/incomplete save can temporarily produce an empty XI (for example
  // when every available player is suspended or injured). A fast simulation
  // must still complete the matchday instead of dereferencing scorer.id.
  if (homeXI.length === 0 || awayXI.length === 0) {
    return {
      homeGoals: 0,
      awayGoals: 0,
      events: [],
      cards: [],
      injuries: [],
      xgHome: 0,
      xgAway: 0,
      highlights: [],
      stats: {
        home: {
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
        },
        away: {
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
        },
        timeline: [],
      },
      ratings: [],
      mvp: null,
      homeLineup: homeXI,
      awayLineup: awayXI,
      homeStartingLineup: homeXI,
      awayStartingLineup: awayXI,
      homeFinalLineup: homeXI,
      awayFinalLineup: awayXI,
      homeFormation,
      awayFormation,
      substitutions: [],
      energyAtEnd: {},
    };
  }

  const matchProfile = resolveMatchProfile(home.league, away.league, opts.competitionProfile);
  const baseXg = expectedGoals(home, away, homeXI, awayXI, homeTactics, awayTactics, opts.competitionProfile, opts.matchContext, { home: homeFormation, away: awayFormation });
  const chronology = simulateChronology({
    home, away, homeXI, awayXI, homeBench, awayBench, homeTactics, awayTactics, homeFormation, awayFormation,
    lh: baseXg.lh, la: baseXg.la,
    scorerConcentration: matchProfile.scorerConcentration,
    yellowMultiplier: matchProfile.yellowMultiplier,
    ctx, tie: opts.tie,
  });
  const substitutions = chronology.substitutions;
  const injuries = chronology.injuries;
  const cards = chronology.cards;
  const events = chronology.events;
  const lh = chronology.lh;
  const la = chronology.la;
  const homeGoals = events.filter((e) => e.team === "home").length;
  const awayGoals = events.filter((e) => e.team === "away").length;
  const fastHomeRedCardedPlayers = new Map(cards.filter((c) => c.team === "home" && isExpulsionCard(c)).map((c) => [c.playerId, c.minute]));
  const fastAwayRedCardedPlayers = new Map(cards.filter((c) => c.team === "away" && isExpulsionCard(c)).map((c) => [c.playerId, c.minute]));
  replaceDismissedGoalkeepers(homeXI, homeBench, "home", fastHomeRedCardedPlayers, substitutions, injuries);
  replaceDismissedGoalkeepers(awayXI, awayBench, "away", fastAwayRedCardedPlayers, substitutions, injuries);
  substitutions.sort((a, b) => a.minute - b.minute);

  const highlights: HighlightEvent[] = [];
  // En fondo solo hace falta el conteo de paradas (nota del portero),
  // con la misma distribución 1-3 por equipo que los highlights.
  const backgroundHomeSaves = backgroundDetail ? 1 + Math.floor(rand() * 3) : 0;
  const backgroundAwaySaves = backgroundDetail ? 1 + Math.floor(rand() * 3) : 0;

  const fastActiveAt = (team: "home" | "away") => (minute: number) =>
    activePlayersAt(
      team === "home" ? homeXI : awayXI,
      team === "home" ? homeBench : awayBench,
      substitutions,
      team === "home" ? fastHomeRedCardedPlayers : fastAwayRedCardedPlayers,
      team,
      minute,
      injuries,
    );
  const totalLambda = Math.max(0.1, lh + la);
  for (const team of backgroundDetail ? ([] as const) : (["home", "away"] as const)) {
    const missed = maybeMissedPenaltyHighlight({
      team,
      attackActiveAt: fastActiveAt(team),
      defendActiveAt: fastActiveAt(team === "home" ? "away" : "home"),
      tactics: team === "home" ? homeTactics : awayTactics,
      attackShare: (team === "home" ? lh : la) / totalLambda,
      penaltyMultiplier: ctx.effects.penalty,
    });
    if (missed) highlights.push(missed);
  }
  if (!backgroundDetail) {
    const varHighlight = maybeVarDisallowedHighlight({
      homeActiveAt: fastActiveAt("home"),
      awayActiveAt: fastActiveAt("away"),
    });
    if (varHighlight) highlights.push(varHighlight);
  }

  const addFastSaves = (xi: Player[], bench: Player[], team: "home" | "away") => {
    const count = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < count; i++) {
      const minute = 3 + Math.floor(rand() * 92);
      const activeKeeperPool = activePlayersAt(
        xi,
        bench,
        substitutions,
        team === "home" ? fastHomeRedCardedPlayers : fastAwayRedCardedPlayers,
        team,
        minute,
        injuries,
      );
      const gk = activeKeeperPool.find((p) => isGoalkeeper(p.positions));
      if (!gk) continue;
      const attackingSide = team === "home" ? "away" : "home";
      const attackerPool = activePlayersAt(
        attackingSide === "home" ? homeXI : awayXI,
        attackingSide === "home" ? homeBench : awayBench,
        substitutions,
        attackingSide === "home" ? fastHomeRedCardedPlayers : fastAwayRedCardedPlayers,
        attackingSide,
        minute,
        injuries,
      ).filter((p) => !isGoalkeeper(p.positions));
      const attacker = attackerPool.length
        ? attackerPool[Math.floor(rand() * attackerPool.length)]
        : undefined;
      highlights.push({
        minute,
        team,
        type: "save",
        playerId: gk.id,
        playerName: gk.name,
        detail: buildSaveDetail(gk, attacker),
      });
    }
  };
  if (!backgroundDetail) {
    addFastSaves(homeXI, homeBench, "home");
    addFastSaves(awayXI, awayBench, "away");
  }

  const addFastWoodwork = (xi: Player[], bench: Player[], team: "home" | "away") => {
    if (rand() > 0.18) return;
    const minute = 3 + Math.floor(rand() * 92);
    const candidates = activePlayersAt(
      xi,
      bench,
      substitutions,
      team === "home" ? fastHomeRedCardedPlayers : fastAwayRedCardedPlayers,
      team,
      minute,
      injuries,
    ).filter((p) => !isGoalkeeper(p.positions));
    if (candidates.length === 0) return;
    const p = candidates[Math.floor(rand() * candidates.length)];
    highlights.push({
      minute,
      team,
      type: "woodwork",
      playerId: p.id,
      playerName: p.name,
      detail: buildWoodworkDetail(p),
    });
  };
  if (!backgroundDetail) {
    addFastWoodwork(homeXI, homeBench, "home");
    addFastWoodwork(awayXI, awayBench, "away");
  }

  for (const injury of backgroundDetail ? [] : injuries) {
    highlights.push({
      minute: injury.minute ?? 60,
      team: injury.team,
      type: "injury",
      playerId: injury.playerId,
      playerName: injury.playerName,
      detail: injury.reason,
    });
    if (
      injury.forcedSub &&
      injury.replacementId &&
      injury.replacementName &&
      injury.minute !== undefined
    ) {
      highlights.push({
        minute: injury.minute,
        team: injury.team,
        type: "forced_sub",
        playerId: injury.replacementId,
        playerName: injury.replacementName,
        detail: `Entra por ${injury.playerName} (cambio forzado)`,
      });
    }
  }

  highlights.sort((a, b) => a.minute - b.minute);

  const homeParticipants = participantsFromSubs(homeXI, homeBench, substitutions, "home");
  const awayParticipants = participantsFromSubs(awayXI, awayBench, substitutions, "away");
  const minutesPlayed = {
    ...buildMinutesPlayed(homeXI, homeBench, substitutions, cards, injuries, "home"),
    ...buildMinutesPlayed(awayXI, awayBench, substitutions, cards, injuries, "away"),
  };
  const homeSaves = backgroundDetail
    ? backgroundHomeSaves
    : highlights.filter((h) => h.team === "home" && h.type === "save").length;
  const awaySaves = backgroundDetail
    ? backgroundAwaySaves
    : highlights.filter((h) => h.team === "away" && h.type === "save").length;
  const { ratings, mvp } = computePlayerRatings({
    homeXI: homeParticipants,
    awayXI: awayParticipants,
    homeGoals,
    awayGoals,
    goals: events.map((e) => ({
      team: e.team,
      scorerId: e.scorerId,
      assistId: e.assistId,
      ownGoal: e.type === "own_goal",
    })),
    cards: cards.map((c) => ({
      team: c.team,
      playerId: c.playerId,
      cardType: c.cardType,
      isSecondYellow: c.isSecondYellow,
      minute: c.minute,
    })),
    minutesPlayed,
    homeSaves,
    awaySaves,
  });

  // Fast/background simulations now retain the same aggregate match metrics
  // as user-played fixtures. This powers the historical statistics tab for
  // every AI-vs-AI match; the save layer drops only the minute timeline.
  const stats = buildMatchStats({
    xgHome: lh,
    xgAway: la,
    homeGoals,
    awayGoals,
    homeGoalMinutes: events.filter((event) => event.team === "home").map((event) => event.minute),
    awayGoalMinutes: events.filter((event) => event.team === "away").map((event) => event.minute),
    homeStrength:
      homeXI.reduce((sum, player) => sum + Number(player.rating || 0), 0) /
      Math.max(1, homeXI.length),
    awayStrength:
      awayXI.reduce((sum, player) => sum + Number(player.rating || 0), 0) /
      Math.max(1, awayXI.length),
    foulMultiplier: ctx.effects.foul,
    passAccuracyDelta: ctx.effects.passAccuracyDelta,
    possessionDelta: formationPossessionDelta(homeFormation, awayFormation),
    skipTimeline: backgroundDetail,
  });

  return {
    homeGoals,
    awayGoals,
    events,
    cards,
    injuries,
    xgHome: lh,
    xgAway: la,
    matchContext: ctx,
    stats,
    momentumHistory: backgroundDetail
      ? []
      : buildFastMatchMomentumHistory(
      homeXI.reduce((sum, player) => sum + Number(player.rating || 0), 0) /
        Math.max(1, homeXI.length),
      awayXI.reduce((sum, player) => sum + Number(player.rating || 0), 0) /
        Math.max(1, awayXI.length),
          events,
          highlights,
        ),
    momentumUserSide: "home",
    momentumFinalMinute: 90,
    tacticalImpact: backgroundDetail
      ? undefined
      : tacticalImpactSummary(homeTactics, awayTactics, homeXI, awayXI),
    highlights,
    ratings,
    mvp,
    homeLineup: homeParticipants,
    awayLineup: awayParticipants,
    homeStartingLineup: homeXI,
    awayStartingLineup: awayXI,
    // En fondo el once final se regenera desde cambios/expulsiones al
    // abrir el acta y la energía CPU no se arrastra: no calcularlos.
    homeFinalLineup: backgroundDetail
      ? homeParticipants
      : activePlayersAt(
          homeXI,
          homeBench,
          substitutions,
          new Map(
            cards
              .filter((c) => c.team === "home" && isExpulsionCard(c))
              .map((c) => [c.playerId, c.minute]),
          ),
          "home",
          90,
          injuries,
        ),
    awayFinalLineup: backgroundDetail
      ? awayParticipants
      : activePlayersAt(
          awayXI,
          awayBench,
          substitutions,
          new Map(
            cards
              .filter((c) => c.team === "away" && isExpulsionCard(c))
              .map((c) => [c.playerId, c.minute]),
          ),
          "away",
          90,
          injuries,
        ),
    homeFormation,
    awayFormation,
    substitutions,
    energyAtEnd: backgroundDetail
      ? {}
      : {
          ...calculateEnergyAtEnd(
            homeXI,
            homeBench,
            substitutions,
            cards,
            injuries,
            "home",
            homeTactics,
            90,
            ctx.effects.energyDrain,
            formationModifiers(homeFormation).stamina,
          ),
          ...calculateEnergyAtEnd(
            awayXI,
            awayBench,
            substitutions,
            cards,
            injuries,
            "away",
            awayTactics,
            90,
            ctx.effects.energyDrain,
            formationModifiers(awayFormation).stamina,
          ),
        },
  };
}

// Detailed simulation with events and injuries
// NOTE: Stats recording is handled by applyMatchToStats after the simulation
export function simulateMatch(
  home: Team,
  away: Team,
  homeXI: Player[],
  awayXI: Player[],
  opts: {
    homeBench?: Player[];
    awayBench?: Player[];
    homeTactics?: SimTactics | null;
    awayTactics?: SimTactics | null;
    homeFormation?: FormationName;
    awayFormation?: FormationName;
    competitionProfile?: MatchCompetitionProfile;
    matchContext?: MatchContext | null;
    tie?: TieContext | null;
  } = {},
): SimResult {
  const homeBench = opts.homeBench ?? [];
  const awayBench = opts.awayBench ?? [];
  const homeTactics = resolveMatchTactics(opts.homeTactics ?? null, homeXI, home.id);
  const awayTactics = resolveMatchTactics(opts.awayTactics ?? null, awayXI, away.id);
  const homeFormation = opts.homeFormation ?? "Táctica 4-4-2";
  const awayFormation = opts.awayFormation ?? "Táctica 4-4-2";
  const ctx = opts.matchContext ?? neutralMatchContext();
  const homeMods = tacticsModifiers(homeTactics, homeXI);
  const awayMods = tacticsModifiers(awayTactics, awayXI);

  const matchProfile = resolveMatchProfile(home.league, away.league, opts.competitionProfile);
  function withCaptainBoost(xi: Player[], tactics: SimTactics | null): Player[] {
    const captainId = tactics?.captainId;
    if (!captainId || !xi.some((p) => p.id === captainId)) return xi;
    return xi.map((p) => ({ ...p, rating: p.rating * (p.id === captainId ? 1.03 : 1.008) }));
  }
  const baseXg = expectedGoals(home, away, withCaptainBoost(homeXI, homeTactics), withCaptainBoost(awayXI, awayTactics), homeTactics, awayTactics, opts.competitionProfile, opts.matchContext, { home: homeFormation, away: awayFormation });
  const chronology = simulateChronology({
    home, away, homeXI, awayXI, homeBench, awayBench, homeTactics, awayTactics, homeFormation, awayFormation,
    lh: baseXg.lh, la: baseXg.la,
    scorerConcentration: matchProfile.scorerConcentration,
    yellowMultiplier: matchProfile.yellowMultiplier,
    ctx, tie: opts.tie,
  });
  let substitutions = chronology.substitutions;
  const cards = chronology.cards;
  const injuries = chronology.injuries;
  const events = chronology.events;
  const lh = chronology.lh;
  const la = chronology.la;
  const homeRedCardedPlayers = new Map(cards.filter((c) => c.team === "home" && isExpulsionCard(c)).map((c) => [c.playerId, c.minute]));
  const awayRedCardedPlayers = new Map(cards.filter((c) => c.team === "away" && isExpulsionCard(c)).map((c) => [c.playerId, c.minute]));
  replaceDismissedGoalkeepers(homeXI, homeBench, "home", homeRedCardedPlayers, substitutions, injuries);
  replaceDismissedGoalkeepers(awayXI, awayBench, "away", awayRedCardedPlayers, substitutions, injuries);
  substitutions.sort((a, b) => a.minute - b.minute);
  const highlights: HighlightEvent[] = [];
  for (const inj of injuries) {
    if (inj.forcedSub && inj.replacementId && inj.replacementName && inj.minute !== undefined) {
      highlights.push({ minute: inj.minute, team: inj.team, type: "forced_sub", playerId: inj.replacementId, playerName: inj.replacementName, detail: `Entra por ${inj.playerName} (cambio forzado)` });
    }
    highlights.push({ minute: inj.minute ?? 60, team: inj.team, type: "injury", playerId: inj.playerId, playerName: inj.playerName, detail: inj.reason });
  }
  const activeAt = (xi: Player[], reds: Map<string, number>, minute: number, team: "home" | "away") =>
    activePlayersAt(xi, team === "home" ? homeBench : awayBench, substitutions, reds, team, minute, injuries);
  const penaltiesMissed: Array<{ playerId: string }> = [];
  const detailedActiveAt = (team: "home" | "away") => (minute: number) =>
    activeAt(team === "home" ? homeXI : awayXI, team === "home" ? homeRedCardedPlayers : awayRedCardedPlayers, minute, team);
  const totalLambda = Math.max(0.1, lh + la);
  for (const team of ["home", "away"] as const) {
    const missed = maybeMissedPenaltyHighlight({
      team,
      attackActiveAt: detailedActiveAt(team),
      defendActiveAt: detailedActiveAt(team === "home" ? "away" : "home"),
      tactics: team === "home" ? homeTactics : awayTactics,
      attackShare: (team === "home" ? lh : la) / totalLambda,
      penaltyMultiplier: ctx.effects.penalty,
    });
    if (missed) { highlights.push(missed); penaltiesMissed.push({ playerId: missed.playerId }); }
  }
  const varHighlight = maybeVarDisallowedHighlight({ homeActiveAt: detailedActiveAt("home"), awayActiveAt: detailedActiveAt("away") });
  if (varHighlight) highlights.push(varHighlight);
  const finalHomeGoalMinutes = events.filter((e) => e.team === "home").map((e) => e.minute);
  const finalAwayGoalMinutes = events.filter((e) => e.team === "away").map((e) => e.minute);
  const homeGoals = finalHomeGoalMinutes.length;
  const awayGoals = finalAwayGoalMinutes.length;
  events.sort((a, b) => a.minute - b.minute);

  // -------------------------------------------------------------------------
  // 4. Match statistics (possession, shots, corners, fouls, passes, live xG).
  // -------------------------------------------------------------------------
  const homeStrength = calculateActiveOVR(homeXI);
  const awayStrength = calculateActiveOVR(awayXI);
  const stats = buildMatchStats({
    xgHome: lh,
    xgAway: la,
    homeGoals,
    awayGoals,
    homeGoalMinutes: finalHomeGoalMinutes,
    awayGoalMinutes: finalAwayGoalMinutes,
    homeStrength: homeStrength * homeMods.possession,
    awayStrength: awayStrength * awayMods.possession,
    foulMultiplier: ctx.effects.foul,
    passAccuracyDelta: ctx.effects.passAccuracyDelta,
    possessionDelta: formationPossessionDelta(homeFormation, awayFormation),
  });
  // Táctica de posesión/ritmo: se aplica también a estadísticas visibles.
  // La función de base mantiene sus límites 20–80 y la suma en 100.

  // -------------------------------------------------------------------------
  // 5. Extra highlights: saves and woodwork, tied to the generated stats.
  // -------------------------------------------------------------------------
  const addSaves = (team: "home" | "away", count: number) => {
    const shown = Math.min(count, 4);
    const xi = team === "home" ? homeXI : awayXI;
    for (let i = 0; i < shown; i++) {
      const minute = 3 + Math.floor(rand() * 92);
      const activeKeeperPool = activeAt(
        xi,
        team === "home" ? homeRedCardedPlayers : awayRedCardedPlayers,
        minute,
        team,
      );
      const gk = activeKeeperPool.find((p) => isGoalkeeper(p.positions));
      if (!gk) continue;
      const attackingSide = team === "home" ? "away" : "home";
      const attackerPool = activeAt(
        attackingSide === "home" ? homeXI : awayXI,
        attackingSide === "home" ? homeRedCardedPlayers : awayRedCardedPlayers,
        minute,
        attackingSide,
      ).filter((p) => !isGoalkeeper(p.positions));
      const attacker = attackerPool.length
        ? attackerPool[Math.floor(rand() * attackerPool.length)]
        : undefined;
      highlights.push({
        minute,
        team,
        type: "save",
        playerId: gk.id,
        playerName: gk.name,
        detail: buildSaveDetail(gk, attacker),
      });
    }
  };
  addSaves("home", stats.home.saves);
  addSaves("away", stats.away.saves);

  const addWoodwork = (team: "home" | "away") => {
    if (rand() > 0.18) return;
    const xi = team === "home" ? homeXI : awayXI;
    const minute = 3 + Math.floor(rand() * 92);
    const active = activeAt(
      xi,
      team === "home" ? homeRedCardedPlayers : awayRedCardedPlayers,
      minute,
      team,
    );
    const candidates = active.filter((p) => !isGoalkeeper(p.positions));
    if (candidates.length === 0) return;
    const p = candidates[Math.floor(rand() * candidates.length)];
    highlights.push({
      minute,
      team,
      type: "woodwork",
      playerId: p.id,
      playerName: p.name,
      detail: buildWoodworkDetail(p),
    });
  };
  addWoodwork("home");
  addWoodwork("away");

  highlights.sort((a, b) => a.minute - b.minute);

  // -------------------------------------------------------------------------
  // 6. Player ratings (1-10) and MVP.
  // -------------------------------------------------------------------------
  const minutesPlayed: Record<string, number> = {
    ...buildMinutesPlayed(homeXI, homeBench, substitutions, cards, injuries, "home"),
    ...buildMinutesPlayed(awayXI, awayBench, substitutions, cards, injuries, "away"),
  };

  const homeParticipants = participantsFromSubs(homeXI, homeBench, substitutions, "home");
  const awayParticipants = participantsFromSubs(awayXI, awayBench, substitutions, "away");

  const { ratings, mvp } = computePlayerRatings({
    homeXI: homeParticipants,
    awayXI: awayParticipants,
    homeGoals,
    awayGoals,
    goals: events.map((e) => ({
      team: e.team,
      scorerId: e.scorerId,
      assistId: e.assistId,
      ownGoal: e.type === "own_goal",
    })),
    cards: cards.map((c) => ({
      team: c.team,
      playerId: c.playerId,
      cardType: c.cardType,
      isSecondYellow: c.isSecondYellow,
      minute: c.minute,
    })),
    minutesPlayed,
    homeSaves: stats.home.saves,
    awaySaves: stats.away.saves,
    penaltiesMissed,
  });

  // -------------------------------------------------------------------------
  // 7. Substitutions. The tactical substitutions were planned before the
  // event simulation so all previous sections can respect their timing.
  // -------------------------------------------------------------------------
  substitutions = substitutions.filter((sub) => {
    const redAt =
      sub.team === "home"
        ? homeRedCardedPlayers.get(sub.playerOutId)
        : awayRedCardedPlayers.get(sub.playerOutId);
    return redAt === undefined || redAt > sub.minute;
  });

  return {
    homeGoals,
    awayGoals,
    events,
    cards,
    injuries,
    xgHome: lh,
    xgAway: la,
    matchContext: ctx,
    tacticalImpact: tacticalImpactSummary(homeTactics, awayTactics, homeXI, awayXI),
    highlights,
    stats,
    momentumHistory: buildFastMatchMomentumHistory(
      homeXI.reduce((sum, player) => sum + Number(player.rating || 0), 0) /
        Math.max(1, homeXI.length),
      awayXI.reduce((sum, player) => sum + Number(player.rating || 0), 0) /
        Math.max(1, awayXI.length),
      events,
      highlights,
    ),
    momentumUserSide: "home",
    momentumFinalMinute: 90,
    ratings,
    mvp,
    homeLineup: homeXI,
    awayLineup: awayXI,
    homeStartingLineup: homeXI,
    awayStartingLineup: awayXI,
    homeFinalLineup: activePlayersAt(
      homeXI,
      homeBench,
      substitutions,
      new Map(
        cards
          .filter((c) => c.team === "home" && isExpulsionCard(c))
          .map((c) => [c.playerId, c.minute]),
      ),
      "home",
      90,
      injuries,
    ),
    awayFinalLineup: activePlayersAt(
      awayXI,
      awayBench,
      substitutions,
      new Map(
        cards
          .filter((c) => c.team === "away" && isExpulsionCard(c))
          .map((c) => [c.playerId, c.minute]),
      ),
      "away",
      90,
      injuries,
    ),
    homeFormation,
    awayFormation,
    substitutions,
    energyAtEnd: {
      ...calculateEnergyAtEnd(
        homeXI,
        homeBench,
        substitutions,
        cards,
        injuries,
        "home",
        homeTactics,
        90,
        ctx.effects.energyDrain,
        formationModifiers(homeFormation).stamina,
      ),
      ...calculateEnergyAtEnd(
        awayXI,
        awayBench,
        substitutions,
        cards,
        injuries,
        "away",
        awayTactics,
        90,
        ctx.effects.energyDrain,
        formationModifiers(awayFormation).stamina,
      ),
    },
  };
}

// Simulate extra time (90-120 minutes) - lower intensity than regular time
export function simulateExtraTime(
  home: Team,
  away: Team,
  homeXI: Player[],
  awayXI: Player[],
  opts: {
    homeBench?: Player[];
    awayBench?: Player[];
    regularSubstitutions?: SubstitutionEvent[];
    regularCards?: CardEvent[];
    regularInjuries?: InjuryEvent[];
    homeTactics?: SimTactics | null;
    awayTactics?: SimTactics | null;
    homeFormation?: FormationName;
    awayFormation?: FormationName;
    competitionProfile?: MatchCompetitionProfile;
    matchContext?: MatchContext | null;
    regularHomeGoals?: number;
    regularAwayGoals?: number;
    tie?: TieContext | null;
  } = {},
): {
  homeGoals: number;
  awayGoals: number;
  events: MatchEvent[];
  substitutions: SubstitutionEvent[];
} {
  const homeBench = opts.homeBench ?? [];
  const awayBench = opts.awayBench ?? [];
  const regularSubs = opts.regularSubstitutions ?? [];
  const regularCards = opts.regularCards ?? [];
  const regularInjuries = opts.regularInjuries ?? [];
  const homeRedCards = new Map<string, number>();
  const awayRedCards = new Map<string, number>();
  for (const card of regularCards) {
    if (!isExpulsionCard(card)) continue;
    if (card.team === "home") homeRedCards.set(card.playerId, card.minute);
    else awayRedCards.set(card.playerId, card.minute);
  }

  const homeSubs = generateExtraTimeSubs(homeXI, homeBench, "home", regularSubs, regularCards, {
    teamStyle: opts.homeTactics?.style,
    teamStrength: homeXI.reduce((sum, p) => sum + p.rating, 0) / Math.max(1, homeXI.length),
    opponentStrength: awayXI.reduce((sum, p) => sum + p.rating, 0) / Math.max(1, awayXI.length),
    seed: `et:home:${home.name}:${away.name}:${homeXI.map((p) => p.id).join(",")}`,
    regularInjuries,
    scoreDiff: (opts.regularHomeGoals ?? 0) - (opts.regularAwayGoals ?? 0),
    aggregateDiff: opts.tie?.aggregateDiff ?? 0,
    userPlan: userPlanFromTactics(opts.homeTactics),
  });
  const awaySubs = generateExtraTimeSubs(awayXI, awayBench, "away", regularSubs, regularCards, {
    teamStyle: opts.awayTactics?.style,
    teamStrength: awayXI.reduce((sum, p) => sum + p.rating, 0) / Math.max(1, awayXI.length),
    opponentStrength: homeXI.reduce((sum, p) => sum + p.rating, 0) / Math.max(1, homeXI.length),
    seed: `et:away:${home.name}:${away.name}:${awayXI.map((p) => p.id).join(",")}`,
    regularInjuries,
    scoreDiff: (opts.regularAwayGoals ?? 0) - (opts.regularHomeGoals ?? 0),
    aggregateDiff: -(opts.tie?.aggregateDiff ?? 0),
    userPlan: userPlanFromTactics(opts.awayTactics),
  });
  const substitutions = [...homeSubs, ...awaySubs].sort((a, b) => a.minute - b.minute);
  const allSubs = [...regularSubs, ...substitutions];

  const activeHome90 = activePlayersAt(
    homeXI,
    homeBench,
    regularSubs,
    homeRedCards,
    "home",
    90,
    regularInjuries,
  );
  const activeAway90 = activePlayersAt(
    awayXI,
    awayBench,
    regularSubs,
    awayRedCards,
    "away",
    90,
    regularInjuries,
  );
  const etHomeAvg = activeHome90.length
    ? activeHome90.reduce((s, p) => s + p.rating, 0) / activeHome90.length
    : 60;
  const etAwayAvg = activeAway90.length
    ? activeAway90.reduce((s, p) => s + p.rating, 0) / activeAway90.length
    : 60;

  const extraTimeHomeTactics = resolveMatchTactics(
    opts.homeTactics ?? null,
    activeHome90,
    home.id,
    { minute: 90 },
  );
  const extraTimeAwayTactics = resolveMatchTactics(
    opts.awayTactics ?? null,
    activeAway90,
    away.id,
    { minute: 90 },
  );
  const { lh, la, drawRho } = expectedGoals(
    home,
    away,
    activeHome90.map((p) => ({ ...p, rating: p.rating * 0.96 })),
    activeAway90.map((p) => ({ ...p, rating: p.rating * 0.96 })),
    extraTimeHomeTactics,
    extraTimeAwayTactics,
    opts.competitionProfile,
    opts.matchContext,
    { home: opts.homeFormation, away: opts.awayFormation },
  );
  const etXGHome = Math.max(
    0.03,
    lh * (0.34 + Math.min(0.1, activeHome90.length * 0.005) + Math.max(0, etHomeAvg - 75) * 0.001),
  );
  const etXGAway = Math.max(
    0.03,
    la * (0.34 + Math.min(0.1, activeAway90.length * 0.005) + Math.max(0, etAwayAvg - 75) * 0.001),
  );

  // Misma distribución de marcador y clasificación de gol que en los 90'.
  const { homeGoals, awayGoals } = sampleScoreline(etXGHome, etXGAway, drawRho);
  const events: MatchEvent[] = [];

  const buildETGoals = (team: "home" | "away", count: number) => {
    for (let i = 0; i < count; i++) {
      const minute = 91 + Math.floor(rand() * 30);
      const attackActive = activePlayersAt(
        team === "home" ? homeXI : awayXI,
        team === "home" ? homeBench : awayBench,
        allSubs,
        team === "home" ? homeRedCards : awayRedCards,
        team,
        minute,
        regularInjuries,
      );
      const defendActive = activePlayersAt(
        team === "home" ? awayXI : homeXI,
        team === "home" ? awayBench : homeBench,
        allSubs,
        team === "home" ? awayRedCards : homeRedCards,
        team === "home" ? "away" : "home",
        minute,
        regularInjuries,
      );
      const event = buildGoalEventShared({
        minute,
        team,
        attackActive,
        defendActive,
        tactics: team === "home" ? extraTimeHomeTactics : extraTimeAwayTactics,
        scorerConcentration: resolveMatchProfile(home.league, away.league, opts.competitionProfile)
          .scorerConcentration,
        matchContext: opts.matchContext,
        slotById: slotByIdAt(
          team === "home" ? homeXI : awayXI,
          team === "home" ? opts.homeFormation : opts.awayFormation,
          allSubs,
          team,
          minute,
        ),
      });
      if (event) events.push(event);
    }
  };
  buildETGoals("home", homeGoals);
  buildETGoals("away", awayGoals);
  events.sort((a, b) => a.minute - b.minute);

  return { homeGoals, awayGoals, events, substitutions };
}

// Simulate penalty shootout (ABAB format, 5 rounds, sudden death)
export function simulatePenaltyShootout(
  homeXI: Player[],
  awayXI: Player[],
  options: {
    injuries?: readonly InjuryEvent[];
    homePenaltyTakerId?: string | null;
    awayPenaltyTakerId?: string | null;
    homePenaltyOrderIds?: readonly string[];
    awayPenaltyOrderIds?: readonly string[];
  } = {},
): {
  homeGoals: number;
  awayGoals: number;
  shootout: Array<{ team: "home" | "away"; scored: boolean; playerId?: string }>;
} {
  const shootout: Array<{ team: "home" | "away"; scored: boolean; playerId?: string }> = [];
  const matchInjuries = Array.isArray(options.injuries) ? options.injuries : [];

  // Solo participan jugadores que llegaron al final del encuentro sin haber
  // sufrido una lesión durante ese partido. Las sustituciones/expulsiones ya
  // deben venir reflejadas en las alineaciones recibidas.
  const eligibleTakers = (
    xi: Player[],
    team: "home" | "away",
    designatedId?: string | null,
    orderedIds: readonly string[] = [],
  ) => {
    const injuredIds = new Set(
      matchInjuries
        .filter((injury) => injury.team === team && injury.playerId)
        .map((injury) => injury.playerId),
    );
    const seen = new Set<string>();
    const available = xi.filter((player: any) => {
      if (!player?.id || seen.has(player.id) || injuredIds.has(player.id)) return false;
      seen.add(player.id);
      return true;
    });
    const preferred = designatedId
      ? available.find((player) => player.id === designatedId)
      : undefined;
    const ranked = available
      .filter((player) => player.id !== preferred?.id)
      .sort(
        (a, b) =>
          penaltyTakerScore(b) - penaltyTakerScore(a) ||
          Number(b.rating ?? 0) - Number(a.rating ?? 0),
      );
    const fallbackOrder = preferred ? [preferred, ...ranked] : ranked;
    if (!orderedIds.length) return fallbackOrder;
    const byId = new Map(fallbackOrder.map((player) => [player.id, player]));
    const ordered = orderedIds
      .map((id) => byId.get(id))
      .filter((player): player is Player => Boolean(player));
    for (const player of fallbackOrder)
      if (!ordered.some((entry) => entry.id === player.id)) ordered.push(player);
    return ordered;
  };
  const homeTakers = eligibleTakers(
    homeXI,
    "home",
    options.homePenaltyTakerId,
    options.homePenaltyOrderIds,
  );
  const awayTakers = eligibleTakers(
    awayXI,
    "away",
    options.awayPenaltyTakerId,
    options.awayPenaltyOrderIds,
  );

  // If one side has fewer eligible players (e.g. a dismissal), the other side
  // must reduce its taker pool to the same size before the first kick.
  const equalizedSquadSize = Math.min(homeTakers.length, awayTakers.length);
  homeTakers.length = equalizedSquadSize;
  awayTakers.length = equalizedSquadSize;

  // Defensive guard for malformed old saves: never enter sudden-death with an
  // empty taker list (which otherwise causes modulo-by-zero and an endless loop).
  if (homeTakers.length === 0 || awayTakers.length === 0) {
    return { homeGoals: 0, awayGoals: 0, shootout: [] };
  }

  // Penalty success rate: 50% for each team (as requested)
  const getPenaltySuccess = () => rand() < 0.5;

  let homeGoals = 0;
  let awayGoals = 0;
  let homeTakerIndex = 0;
  let awayTakerIndex = 0;

  // First 5 rounds (ABAB format). After every kick, check whether the
  // trailing side still has enough remaining kicks to catch up. This also
  // handles the important case where one team misses its fifth kick: the
  // other team may already be mathematically confirmed as the winner, so its
  // own fifth kick must NOT be taken.
  for (let round = 0; round < 5; round++) {
    // Home team penalty
    const homeTaker = homeTakers[homeTakerIndex % homeTakers.length];
    const homeScored = getPenaltySuccess();
    shootout.push({ team: "home", scored: homeScored, playerId: homeTaker.id });
    if (homeScored) homeGoals++;
    homeTakerIndex++;

    // Remaining home kicks in the regular five-kick phase.
    const homeRemaining = 5 - (round + 1);
    const awayRemaining = 5 - round;

    // If the away side is already ahead by more than home can possibly make
    // up with its remaining kicks, the shootout ends before the next kick.
    if (awayGoals > homeGoals + homeRemaining) break;

    // The home side may already be mathematically ahead, but the away side
    // still has its kick in this pair and can therefore tie. Only stop here
    // when the away side cannot catch up.
    if (homeGoals > awayGoals + awayRemaining) break;

    // Away team penalty
    const awayTaker = awayTakers[awayTakerIndex % awayTakers.length];
    const awayScored = getPenaltySuccess();
    shootout.push({ team: "away", scored: awayScored, playerId: awayTaker.id });
    if (awayScored) awayGoals++;
    awayTakerIndex++;

    const awayStillRemaining = 5 - (round + 1);
    const homeStillRemaining = 5 - (round + 1);

    // After the away kick, check both mathematical clinching conditions before
    // starting another round.
    if (homeGoals > awayGoals + awayStillRemaining) break;
    if (awayGoals > homeGoals + homeStillRemaining) break;
  }

  // Sudden death: both teams must take one penalty in each pair. A goal by
  // the first taker does NOT finish the shootout because the second taker can
  // still equalise; the winner is decided only after the pair is complete.
  while (homeGoals === awayGoals) {
    const homeTaker = homeTakers[homeTakerIndex % homeTakers.length];
    const homeScored = getPenaltySuccess();
    shootout.push({ team: "home", scored: homeScored, playerId: homeTaker.id });
    if (homeScored) homeGoals++;
    homeTakerIndex++;

    const awayTaker = awayTakers[awayTakerIndex % awayTakers.length];
    const awayScored = getPenaltySuccess();
    shootout.push({ team: "away", scored: awayScored, playerId: awayTaker.id });
    if (awayScored) awayGoals++;
    awayTakerIndex++;

    if (homeGoals !== awayGoals) break;
  }

  return { homeGoals, awayGoals, shootout };
}

// Simulate a full cup match with extra time and penalties
export function simulateCupMatch(
  home: Team,
  away: Team,
  homeXI: Player[],
  awayXI: Player[],
  opts: {
    homeBench?: Player[];
    awayBench?: Player[];
    homeTactics?: SimTactics | null;
    awayTactics?: SimTactics | null;
    homeFormation?: FormationName;
    awayFormation?: FormationName;
    competitionProfile?: MatchCompetitionProfile;
    matchContext?: MatchContext | null;
    tie?: TieContext | null;
  } = {},
): SimResult {
  // Copa a partido único: perfil "cup" (diferencia de calidad comprimida)
  // salvo que el llamador pida explícitamente otro perfil continental.
  const cupOpts = { ...opts, competitionProfile: opts.competitionProfile ?? ("cup" as const) };
  const ctx = opts.matchContext ?? neutralMatchContext();
  const regularResult = simulateMatch(home, away, homeXI, awayXI, cupOpts);

  // Check if it's a draw - if so, go to extra time
  if (regularResult.homeGoals === regularResult.awayGoals) {
    const regularSubstitutions = regularResult.substitutions ?? [];
    const extraTimeResult = simulateExtraTime(home, away, homeXI, awayXI, {
      homeBench: opts.homeBench ?? [],
      awayBench: opts.awayBench ?? [],
      regularSubstitutions,
      regularCards: regularResult.cards ?? [],
      regularInjuries: regularResult.injuries ?? [],
      homeTactics: opts.homeTactics ?? null,
      awayTactics: opts.awayTactics ?? null,
      homeFormation: opts.homeFormation,
      awayFormation: opts.awayFormation,
      competitionProfile: cupOpts.competitionProfile,
      matchContext: opts.matchContext,
      regularHomeGoals: regularResult.homeGoals,
      regularAwayGoals: regularResult.awayGoals,
      tie: opts.tie,
    });
    const totalHome = regularResult.homeGoals + extraTimeResult.homeGoals;
    const combinedSubstitutions = [
      ...regularSubstitutions,
      ...(extraTimeResult.substitutions ?? []),
    ].sort((a, b) => a.minute - b.minute);
    const homeRedCarded120 = new Map<string, number>(
      regularResult.cards
        .filter((c) => c.team === "home" && isExpulsionCard(c))
        .map((c) => [c.playerId, c.minute]),
    );
    const awayRedCarded120 = new Map<string, number>(
      regularResult.cards
        .filter((c) => c.team === "away" && isExpulsionCard(c))
        .map((c) => [c.playerId, c.minute]),
    );
    const finalHomeLineup120 = activePlayersAt(
      homeXI,
      opts.homeBench ?? [],
      combinedSubstitutions,
      homeRedCarded120,
      "home",
      120,
      [...(regularResult.injuries ?? []), ...((extraTimeResult as any).injuries ?? [])],
    );
    const finalAwayLineup120 = activePlayersAt(
      awayXI,
      opts.awayBench ?? [],
      combinedSubstitutions,
      awayRedCarded120,
      "away",
      120,
      [...(regularResult.injuries ?? []), ...((extraTimeResult as any).injuries ?? [])],
    );
    const totalAway = regularResult.awayGoals + extraTimeResult.awayGoals;

    // If still tied after extra time, go to penalties
    if (totalHome === totalAway) {
      const penaltyResult = simulatePenaltyShootout(finalHomeLineup120, finalAwayLineup120, {
        injuries: [...(regularResult.injuries ?? []), ...((extraTimeResult as any).injuries ?? [])],
        homePenaltyTakerId: opts.homeTactics?.penaltyTakerId,
        awayPenaltyTakerId: opts.awayTactics?.penaltyTakerId,
      });

      // Combine all results, preserving lineups/formation/ratings/mvp from regular time
      return {
        ...regularResult,
        events: [...regularResult.events, ...extraTimeResult.events],
        extraTime: {
          homeGoals: extraTimeResult.homeGoals,
          awayGoals: extraTimeResult.awayGoals,
          events: extraTimeResult.events,
          substitutions: extraTimeResult.substitutions,
        },
        substitutions: combinedSubstitutions,
        homeFinalLineup: finalHomeLineup120,
        awayFinalLineup: finalAwayLineup120,
        penalties: {
          homeGoals: penaltyResult.homeGoals,
          awayGoals: penaltyResult.awayGoals,
          shootout: penaltyResult.shootout,
        },
        energyAtEnd: {
          ...calculateEnergyAtEnd(
            homeXI,
            opts.homeBench ?? [],
            combinedSubstitutions,
            regularResult.cards ?? [],
            regularResult.injuries ?? [],
            "home",
            opts.homeTactics,
            120,
            ctx.effects.energyDrain,
            formationModifiers(opts.homeFormation).stamina,
          ),
          ...calculateEnergyAtEnd(
            awayXI,
            opts.awayBench ?? [],
            combinedSubstitutions,
            regularResult.cards ?? [],
            regularResult.injuries ?? [],
            "away",
            opts.awayTactics,
            120,
            ctx.effects.energyDrain,
            formationModifiers(opts.awayFormation).stamina,
          ),
        },
      };
    } else {
      // Match ended in extra time with a winner
      return {
        ...regularResult,
        events: [...regularResult.events, ...extraTimeResult.events],
        extraTime: {
          homeGoals: extraTimeResult.homeGoals,
          awayGoals: extraTimeResult.awayGoals,
          events: extraTimeResult.events,
          substitutions: extraTimeResult.substitutions,
        },
        substitutions: combinedSubstitutions,
        homeFinalLineup: finalHomeLineup120,
        awayFinalLineup: finalAwayLineup120,
        energyAtEnd: {
          ...calculateEnergyAtEnd(
            homeXI,
            opts.homeBench ?? [],
            combinedSubstitutions,
            regularResult.cards ?? [],
            regularResult.injuries ?? [],
            "home",
            opts.homeTactics,
            120,
            ctx.effects.energyDrain,
            formationModifiers(opts.homeFormation).stamina,
          ),
          ...calculateEnergyAtEnd(
            awayXI,
            opts.awayBench ?? [],
            combinedSubstitutions,
            regularResult.cards ?? [],
            regularResult.injuries ?? [],
            "away",
            opts.awayTactics,
            120,
            ctx.effects.energyDrain,
            formationModifiers(opts.awayFormation).stamina,
          ),
        },
      };
    }
  } else {
    // Match ended in regular time with a winner
    return regularResult;
  }
}
