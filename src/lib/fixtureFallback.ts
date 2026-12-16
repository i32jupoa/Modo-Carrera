/**
 * Resultado de emergencia determinista para un partido que no se pudo
 * simular (XI imposible, club pool sin plantilla, error de un subsistema).
 *
 * Principio de Álvaro (2026-12-16): pasar de temporada sin problema aunque
 * algo no cargue. Un partido concreto jamás puede bloquear el avance de
 * día, el salto de calendario ni el rollover. Cuando la simulación normal
 * no es posible se resuelve SOLO ese partido con este marcador derivado de
 * la fuerza de ambos clubes y de una semilla estable (el id del fixture):
 * repetir el intento produce el mismo resultado, no un 0-0 ficticio ni un
 * marcador aleatorio distinto en cada reintento. Sin eventos ni ratings:
 * no se inventan goleadores.
 */

export type FixtureFallbackInput = {
  fixtureId: string;
  homeId: string;
  awayId: string;
  /** Media deportiva aproximada (att/mid/def) de cada club; 60 si se ignora. */
  homeRating?: number;
  awayRating?: number;
  /** Eliminatoria a partido único / vuelta decisiva: empate -> penaltis. */
  decisive?: boolean;
};

export type FixtureFallbackResult = {
  homeGoals: number;
  awayGoals: number;
  events: never[];
  cards: never[];
  injuries: never[];
  substitutions: never[];
  highlights: never[];
  ratings: never[];
  xgHome: number;
  xgAway: number;
  penalties?: { homeGoals: number; awayGoals: number; shootout: never[] };
  /** Marca de diagnóstico: este resultado no salió del motor de partidos. */
  fallbackResolution: "deterministic-strength";
};

function hashText(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function unit(seed: string, salt: string): number {
  return (hashText(`${seed}|${salt}`) % 100_000) / 100_000;
}

function goalsFor(expected: number, roll: number): number {
  // Distribución discreta sencilla alrededor de los goles esperados:
  // 0-4 goles, con el 1 y el 2 como resultados más probables.
  const adjusted = expected + (roll - 0.5) * 1.6;
  if (adjusted < 0.35) return 0;
  if (adjusted < 1.15) return 1;
  if (adjusted < 1.95) return 2;
  if (adjusted < 2.75) return 3;
  return 4;
}

export function deterministicFixtureResult(input: FixtureFallbackInput): FixtureFallbackResult {
  const homeRating = Number.isFinite(input.homeRating) ? Number(input.homeRating) : 60;
  const awayRating = Number.isFinite(input.awayRating) ? Number(input.awayRating) : 60;
  const seed = `${input.fixtureId}|${input.homeId}|${input.awayId}`;
  // Ventaja local moderada + diferencia de fuerza acotada: un club pool
  // débil pierde casi siempre contra un Primera, pero no por goleada
  // automática, y dos clubes parejos empatan a menudo.
  const diff = Math.max(-18, Math.min(18, homeRating - awayRating));
  const expectedHome = Math.max(0.25, 1.35 + diff * 0.045);
  const expectedAway = Math.max(0.2, 1.05 - diff * 0.045);
  const homeGoals = goalsFor(expectedHome, unit(seed, "home-goals"));
  const awayGoals = goalsFor(expectedAway, unit(seed, "away-goals"));
  const result: FixtureFallbackResult = {
    homeGoals,
    awayGoals,
    events: [],
    cards: [],
    injuries: [],
    substitutions: [],
    highlights: [],
    ratings: [],
    xgHome: Math.round(expectedHome * 100) / 100,
    xgAway: Math.round(expectedAway * 100) / 100,
    fallbackResolution: "deterministic-strength",
  };
  if (input.decisive && homeGoals === awayGoals) {
    result.penalties = deterministicPenaltyResult(input);
  }
  return result;
}

/** Tanda determinista 4-3 / 3-4 (o 5-4 / 4-5) sesgada por la fuerza. */
export function deterministicPenaltyResult(input: FixtureFallbackInput): {
  homeGoals: number;
  awayGoals: number;
  shootout: never[];
} {
  const homeRating = Number.isFinite(input.homeRating) ? Number(input.homeRating) : 60;
  const awayRating = Number.isFinite(input.awayRating) ? Number(input.awayRating) : 60;
  const seed = `${input.fixtureId}|${input.homeId}|${input.awayId}`;
  const homeEdge = 0.5 + Math.max(-0.18, Math.min(0.18, (homeRating - awayRating) * 0.01));
  const homeWins = unit(seed, "penalties") < homeEdge;
  const longShootout = unit(seed, "penalties-length") < 0.3;
  const winnerGoals = longShootout ? 5 : 4;
  const loserGoals = winnerGoals - 1;
  return {
    homeGoals: homeWins ? winnerGoals : loserGoals,
    awayGoals: homeWins ? loserGoals : winnerGoals,
    shootout: [],
  };
}

const warnedFallbackKeys = new Set<string>();

/** Registra un fallo aislado una sola vez por clave (sin spam en el salto). */
export function warnOnce(key: string, message: string, error?: unknown): void {
  if (warnedFallbackKeys.has(key)) return;
  warnedFallbackKeys.add(key);
  if (error !== undefined) console.warn(message, error);
  else console.warn(message);
}
