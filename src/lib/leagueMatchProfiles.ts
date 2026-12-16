/**
 * Perfiles de partido por liga (fase C, bloque C2).
 *
 * Cada competición tiene su propio fútbol: ritmo goleador, igualdad entre
 * plantillas, peso del factor local, tendencia al empate y dureza arbitral.
 * Los valores se derivan de las medias reales recientes de cada liga
 * (goles/partido, % de empates y de victorias locales, amarillas/partido)
 * redondeadas a una banda jugable; no pretenden ser la foto exacta de una
 * temporada concreta, sino que una liga cerrada (Argentina, Colombia,
 * Serie B) se sienta cerrada y una abierta (Bundesliga, Eredivisie, MLS)
 * se sienta abierta, sin que ninguna salga de 2,35–3,15 goles/partido.
 *
 * Parámetros:
 * - goalsPerMatch: xG total esperado del partido antes de tácticas.
 * - parity: multiplica la diferencia de calidad entre onces. >1 = liga
 *   desigual (Portugal, Escocia, Ligue 1: el grande manda); <1 = liga
 *   igualada (MLS, J1, México: cualquiera puede ganar a cualquiera).
 * - homeAdvantage: ventaja local en puntos de media de once (antes era un
 *   fijo global de 2,0 sobre una curva mucho más pronunciada).
 * - drawRho: correlación Dixon-Coles de marcadores bajos. Más negativo =
 *   más 0-0/1-1 de lo que darían dos Poisson independientes.
 * - yellowMultiplier: escala la probabilidad base de amarilla (ligas con
 *   arbitraje más tarjetero, p. ej. Brasil/Argentina, frente a J1/Premier).
 * - scorerConcentration: exponente sobre el peso goleador en jugada.
 *   <1 reparte más los goles entre el once (Brasil/J1, donde el pichichi
 *   real sale a 15-23 y no a 33); 1 = reparto estándar.
 */

export type LeagueMatchProfile = {
  goalsPerMatch: number;
  parity: number;
  homeAdvantage: number;
  drawRho: number;
  yellowMultiplier: number;
  scorerConcentration: number;
};

const profile = (
  goalsPerMatch: number,
  parity: number,
  homeAdvantage: number,
  drawRho: number,
  yellowMultiplier: number,
  scorerConcentration = 1,
): LeagueMatchProfile => ({
  goalsPerMatch,
  parity,
  homeAdvantage,
  drawRho,
  yellowMultiplier,
  scorerConcentration,
});

export const DEFAULT_LEAGUE_MATCH_PROFILE: LeagueMatchProfile = profile(
  2.72,
  0.98,
  2.15,
  -0.06,
  1.0,
);

export const LEAGUE_MATCH_PROFILES: Record<string, LeagueMatchProfile> = {
  // Cinco grandes
  // scorerConcentration (realismo 2026-12-16): con el reparto nuevo el 9
  // franquicia de las ligas de ritmo alto (Haaland/Kane/Dembélé, solo en
  // punta con extremos de menor media) se iba a 33-36 goles/temporada de
  // media; el exponente <1 lo deja en su banda real sin tocar LaLiga
  // (Mbappé ~25-28) ni Serie A (pichichi ~22-24, ritmo bajo).
  laliga: profile(2.68, 0.97, 2.2, -0.08, 1.12, 0.98),
  premier: profile(2.95, 1.06, 2.05, -0.09, 0.98, 0.92),
  seriea: profile(2.58, 1.08, 2.25, -0.1, 1.08),
  bundesliga: profile(3.15, 1.08, 2.1, -0.12, 0.97, 0.92),
  ligue1: profile(2.95, 1.02, 2.1, -0.09, 1.02, 0.95),
  // Segundas y terceras categorías (además reciben la moderación de
  // moderateLowerTierGap en simulation.ts)
  laliga2: profile(2.45, 1.0, 2.2, -0.03, 1.1),
  championship: profile(2.55, 0.95, 2.1, -0.06, 0.95),
  leagueone: profile(2.6, 0.95, 2.1, -0.07, 0.95),
  leaguetwo: profile(2.65, 0.95, 2.1, -0.07, 0.98),
  serieb: profile(2.45, 0.98, 2.15, -0.11, 1.05),
  bundesliga2: profile(2.95, 1.0, 2.1, -0.04, 0.92),
  liga3: profile(2.75, 0.98, 2.1, -0.05, 0.95),
  ligue2: profile(2.5, 1.0, 2.1, -0.06, 1.0),
  // Resto de Europa
  ligaportugal: profile(2.62, 1.22, 2.3, -0.07, 1.1),
  eredivisie: profile(3.08, 1.1, 2.05, -0.03, 0.88),
  "1aproleague": profile(2.85, 1.02, 2.1, -0.05, 1.0),
  trendyolsperlig: profile(2.85, 1.05, 2.35, -0.06, 1.12),
  scottish: profile(2.75, 1.25, 2.15, -0.05, 0.98),
  ekstraklasa: profile(2.7, 0.95, 2.15, -0.07, 1.02),
  austrianbundesliga: profile(2.95, 1.08, 2.1, -0.04, 0.95),
  bracksuperleague: profile(2.9, 1.05, 2.1, -0.05, 1.0),
  "3fsuperliga": profile(2.9, 1.02, 2.05, -0.05, 0.9),
  allsvenskan: profile(2.85, 0.9, 2.0, -0.05, 0.88),
  eliteserien: profile(3.05, 0.95, 2.05, -0.03, 0.85),
  superliga: profile(2.55, 1.02, 2.2, -0.08, 1.08),
  hellasliga: profile(2.5, 1.15, 2.35, -0.08, 1.1),
  ceskaliga: profile(2.75, 1.05, 2.15, -0.06, 1.0),
  ukrayinaliha: profile(2.6, 1.08, 2.15, -0.07, 1.02),
  ligahrvatska: profile(2.7, 1.12, 2.2, -0.06, 1.05),
  ligacyprus: profile(2.8, 1.08, 2.2, -0.06, 1.05),
  magyarliga: profile(2.85, 1.05, 2.15, -0.05, 1.0),
  sseairtricitypd: profile(2.6, 1.0, 2.1, -0.07, 0.98),
  // América
  mls: profile(3.1, 0.8, 1.95, -0.02, 0.95, 0.9),
  lpf: profile(2.42, 0.9, 2.45, -0.1, 1.15, 0.85),
  brasileirao: profile(2.48, 0.92, 2.55, -0.08, 1.35, 0.78),
  ligabbvamx: profile(2.75, 0.88, 2.4, -0.06, 1.05, 0.9),
  ligabetplay: profile(2.38, 0.92, 2.4, -0.1, 1.12, 0.85),
  chileprimera: profile(2.55, 0.95, 2.3, -0.05, 1.08),
  ligaproecuador: profile(2.45, 0.95, 2.4, -0.09, 1.1),
  uruguayprimera: profile(2.45, 1.0, 2.35, -0.09, 1.12),
  paraguayprimera: profile(2.5, 0.98, 2.35, -0.08, 1.1),
  // Asia y Oceanía
  roshnsaudileague: profile(2.95, 1.1, 2.15, -0.05, 1.05),
  j1league: profile(2.55, 0.9, 1.95, -0.07, 1.05, 0.88),
  kleague1: profile(2.62, 0.9, 2.0, -0.04, 1.0),
  csl: profile(3.05, 1.02, 2.15, -0.03, 1.0),
  aleague: profile(3.05, 0.85, 2.0, -0.02, 0.95),
  isl: profile(2.85, 0.92, 2.1, -0.04, 1.08),
};

/** Perfil de una liga; las ligas sin perfil propio usan el genérico. */
export function getLeagueMatchProfile(leagueId: string | null | undefined): LeagueMatchProfile {
  if (!leagueId) return DEFAULT_LEAGUE_MATCH_PROFILE;
  return LEAGUE_MATCH_PROFILES[leagueId] ?? DEFAULT_LEAGUE_MATCH_PROFILE;
}

/** Mezcla de dos perfiles (partidos entre ligas distintas: continentales). */
export function blendLeagueMatchProfiles(
  a: LeagueMatchProfile,
  b: LeagueMatchProfile,
): LeagueMatchProfile {
  return {
    goalsPerMatch: (a.goalsPerMatch + b.goalsPerMatch) / 2,
    parity: (a.parity + b.parity) / 2,
    homeAdvantage: (a.homeAdvantage + b.homeAdvantage) / 2,
    drawRho: (a.drawRho + b.drawRho) / 2,
    yellowMultiplier: (a.yellowMultiplier + b.yellowMultiplier) / 2,
    scorerConcentration: (a.scorerConcentration + b.scorerConcentration) / 2,
  };
}

/**
 * Perfil efectivo de un partido. Misma liga = perfil de la liga. Ligas
 * distintas = mezcla de ambas (Libertadores, AFC, amistosos entre países),
 * salvo en competiciones UEFA, que tienen ritmo propio.
 */
export function resolveMatchProfile(
  homeLeague: string | null | undefined,
  awayLeague: string | null | undefined,
  competitionProfile?: string | null,
): LeagueMatchProfile {
  if (competitionProfile === "ucl") return profile(2.95, 1.0, 2.0, -0.05, 0.95);
  if (competitionProfile === "uel") return profile(2.85, 1.0, 2.05, -0.05, 0.98);
  if (competitionProfile === "uecl") return profile(2.8, 1.0, 2.05, -0.05, 1.0);
  if (homeLeague && homeLeague === awayLeague) return getLeagueMatchProfile(homeLeague);
  return blendLeagueMatchProfiles(
    getLeagueMatchProfile(homeLeague),
    getLeagueMatchProfile(awayLeague),
  );
}
