/**
 * Desempates por liga (bloque F2).
 *
 * Cadena ordenada de criterios por liga, reutilizada por la clasificación
 * (`standings.ts`), la ordenación de tablas guardadas (`sortStandings`), los
 * splits F1 y el rollover (ascensos/descensos y plazas continentales leen la
 * posición ya ordenada con esta cadena).
 *
 * Criterios reales aplicados (plan de formatos reales, tabla liga a liga):
 * - Enfrentamiento directo (mini-liga entre empatados) primero: LaLiga y
 *   Hypermotion, Liga Portugal, Ekstraklasa, Süper Lig, CSL, Serie A/B,
 *   Ligue 1/2, Chequia, Rumanía, Grecia, Chipre, Croacia, Ucrania y
 *   Bélgica (en Bélgica el primer desempate real es victorias; se aplica
 *   victorias antes que el directo, ver cadena).
 * - Victorias antes que diferencia de goles: Hungría y Brasil.
 * - MLS (F5): victorias, diferencia de goles, goles a favor y después
 *   diferencia/goles fuera y en casa. El criterio real intermedio de
 *   puntos disciplinarios no se aplica: la app no agrega tarjetas por
 *   equipo en la clasificación. El sorteo/moneda final se sustituye por
 *   el recurso determinista por nombre.
 * - Goles a favor antes que diferencia de goles: K League 1.
 * - Premier/EFL: diferencia de goles y goles a favor; el enfrentamiento
 *   directo solo decidiría un puesto decisivo (título/descenso/Europa) con
 *   partido de desempate, no se aplica a la tabla corrida.
 * - Resto: diferencia de goles, goles a favor y victorias.
 *
 * Casos especiales que no son cadena de tabla y se resuelven con partido:
 * definición chilena si hay empate en la cima, spareggio italiano (título y
 * 17º/18º) y co-campeones J1 si el empate total persiste tras DG/GF.
 */

export type TiebreakCriterion =
  | "points"
  | "headToHead"
  | "goalDifference"
  | "goalsFor"
  | "wins"
  | "awayGoalDifference"
  | "awayGoalsFor"
  | "homeGoalDifference"
  | "homeGoalsFor";

export type TiebreakRow = {
  teamId: string;
  points: number;
  gd: number;
  gf: number;
  won: number;
};

export type TiebreakFixture = {
  homeId: string;
  awayId: string;
  result?: { homeGoals: number; awayGoals: number } | null;
  homeScore?: number | null;
  awayScore?: number | null;
  countsForStandings?: boolean;
};

const GD_FIRST: TiebreakCriterion[] = ["points", "goalDifference", "goalsFor", "wins"];
const H2H_FIRST: TiebreakCriterion[] = [
  "points",
  "headToHead",
  "goalDifference",
  "goalsFor",
  "wins",
];
const WINS_BEFORE_GD: TiebreakCriterion[] = [
  "points",
  "wins",
  "goalDifference",
  "goalsFor",
];
const MLS_CHAIN: TiebreakCriterion[] = [
  "points",
  "wins",
  "goalDifference",
  "goalsFor",
  "awayGoalDifference",
  "awayGoalsFor",
  "homeGoalDifference",
  "homeGoalsFor",
];
const GF_BEFORE_GD: TiebreakCriterion[] = [
  "points",
  "goalsFor",
  "goalDifference",
  "wins",
];

/** Cadena de desempate de las 47 ligas jugables. */
export const LEAGUE_TIEBREAKS: Record<string, TiebreakCriterion[]> = {
  // Inglaterra: DG/GF (directo solo para puestos decisivos, no en tabla).
  premier: GD_FIRST,
  championship: GD_FIRST,
  leagueone: GD_FIRST,
  leaguetwo: GD_FIRST,
  // España: enfrentamiento directo primero.
  laliga: H2H_FIRST,
  laliga2: H2H_FIRST,
  // Italia: classifica avulsa (directo) antes que DG; spareggio aparte.
  seriea: H2H_FIRST,
  serieb: H2H_FIRST,
  // Alemania: DG, GF y después directo (se aproxima con victorias al final).
  bundesliga: GD_FIRST,
  bundesliga2: GD_FIRST,
  liga3: GD_FIRST,
  // Francia: DG primero en la práctica de la LFP moderna (directo tras DG/GF).
  ligue1: GD_FIRST,
  ligue2: GD_FIRST,
  // Portugal, Polonia, Turquía y China: directo primero.
  ligaportugal: H2H_FIRST,
  ekstraklasa: H2H_FIRST,
  trendyolsperlig: H2H_FIRST,
  csl: H2H_FIRST,
  // Países Bajos: DG/GF.
  eredivisie: GD_FIRST,
  // Bélgica: victorias primero, luego DG/GF.
  "1aproleague": WINS_BEFORE_GD,
  // Splits F1 y medianas europeas.
  scottish: GD_FIRST,
  bracksuperleague: GD_FIRST,
  austrianbundesliga: GD_FIRST,
  "3fsuperliga": GD_FIRST,
  ceskaliga: H2H_FIRST,
  superliga: H2H_FIRST,
  hellasliga: H2H_FIRST,
  ligacyprus: H2H_FIRST,
  kleague1: GF_BEFORE_GD,
  magyarliga: WINS_BEFORE_GD,
  ligahrvatska: H2H_FIRST,
  sseairtricitypd: GD_FIRST,
  allsvenskan: GD_FIRST,
  eliteserien: GD_FIRST,
  ukrayinaliha: H2H_FIRST,
  // América (F3-F5 no cambian su formato; solo desempate).
  lpf: GD_FIRST,
  brasileirao: WINS_BEFORE_GD,
  ligabetplay: GD_FIRST,
  ligabbvamx: GD_FIRST,
  paraguayprimera: GD_FIRST,
  chileprimera: GD_FIRST,
  ligaproecuador: GD_FIRST,
  uruguayprimera: GD_FIRST,
  mls: MLS_CHAIN,
  // Asia y Oceanía.
  j1league: GD_FIRST,
  roshnsaudileague: H2H_FIRST,
  aleague: GD_FIRST,
  isl: H2H_FIRST,
};

export function getLeagueTiebreakChain(leagueId: string | undefined | null): TiebreakCriterion[] {
  if (leagueId && LEAGUE_TIEBREAKS[leagueId]) return LEAGUE_TIEBREAKS[leagueId];
  // Divisiones pool simuladas y ligas desconocidas: DG/GF/victorias.
  return GD_FIRST;
}

function fixtureScore(fixture: TiebreakFixture): { home: number; away: number } | null {
  if (fixture.countsForStandings === false) return null;
  if (fixture.result) return { home: fixture.result.homeGoals, away: fixture.result.awayGoals };
  if (fixture.homeScore != null && fixture.awayScore != null) {
    return { home: fixture.homeScore, away: fixture.awayScore };
  }
  return null;
}

type HeadToHeadStats = { points: number; gd: number; gf: number };

/** Mini-liga de enfrentamiento directo entre los equipos empatados. */
export function headToHeadStats(
  teamIds: readonly string[],
  fixtures: readonly TiebreakFixture[],
): Map<string, HeadToHeadStats> {
  const members = new Set(teamIds);
  const stats = new Map<string, HeadToHeadStats>(
    teamIds.map((teamId) => [teamId, { points: 0, gd: 0, gf: 0 }]),
  );
  for (const fixture of fixtures) {
    if (!members.has(fixture.homeId) || !members.has(fixture.awayId)) continue;
    const score = fixtureScore(fixture);
    if (!score) continue;
    const home = stats.get(fixture.homeId)!;
    const away = stats.get(fixture.awayId)!;
    home.gf += score.home;
    home.gd += score.home - score.away;
    away.gf += score.away;
    away.gd += score.away - score.home;
    if (score.home > score.away) home.points += 3;
    else if (score.away > score.home) away.points += 3;
    else {
      home.points += 1;
      away.points += 1;
    }
  }
  return stats;
}

type HomeAwayStats = {
  awayGd: number;
  awayGf: number;
  homeGd: number;
  homeGf: number;
};

/** Registros fuera/casa para la cadena MLS, desde los fixtures jugados. */
export function homeAwayStats(
  teamIds: readonly string[],
  fixtures: readonly TiebreakFixture[],
): Map<string, HomeAwayStats> {
  const stats = new Map<string, HomeAwayStats>(
    teamIds.map((teamId) => [
      teamId,
      { awayGd: 0, awayGf: 0, homeGd: 0, homeGf: 0 },
    ]),
  );
  for (const fixture of fixtures) {
    const score = fixtureScore(fixture);
    if (!score) continue;
    const home = stats.get(fixture.homeId);
    if (home) {
      home.homeGf += score.home;
      home.homeGd += score.home - score.away;
    }
    const away = stats.get(fixture.awayId);
    if (away) {
      away.awayGf += score.away;
      away.awayGd += score.away - score.home;
    }
  }
  return stats;
}

function criterionValue(row: TiebreakRow, criterion: TiebreakCriterion): number {
  switch (criterion) {
    case "points":
      return row.points;
    case "goalDifference":
      return row.gd;
    case "goalsFor":
      return row.gf;
    case "wins":
      return row.won;
    default:
      return 0;
  }
}

/**
 * Ordena filas con la cadena de la liga. El enfrentamiento directo se aplica
 * como mini-liga dentro de cada grupo empatado a puntos (no como comparador
 * por parejas, que no es transitivo con tres o más empatados). El último
 * recurso es el nombre/id para que el orden sea determinista; los empates
 * totales que la realidad resuelve con partido (Chile, Serie A, J1) se
 * detectan con `isTotalTie` antes de ese recurso.
 */
export function sortRowsWithTiebreaks<T extends TiebreakRow>(
  rows: readonly T[],
  leagueId: string | undefined | null,
  fixtures: readonly TiebreakFixture[] = [],
  nameOf: (teamId: string) => string = (teamId) => teamId,
): T[] {
  const chain = getLeagueTiebreakChain(leagueId);
  const byPoints = [...rows].sort((a, b) => b.points - a.points);
  const sorted: T[] = [];
  let index = 0;
  while (index < byPoints.length) {
    let end = index + 1;
    while (end < byPoints.length && byPoints[end].points === byPoints[index].points) end += 1;
    const group = byPoints.slice(index, end);
    if (group.length > 1) {
      const h2h = chain.includes("headToHead")
        ? headToHeadStats(group.map((row) => row.teamId), fixtures)
        : null;
      const homeAway = chain.includes("awayGoalDifference")
        ? homeAwayStats(group.map((row) => row.teamId), fixtures)
        : null;
      group.sort((a, b) => {
        for (const criterion of chain) {
          if (criterion === "points") continue;
          if (criterion === "headToHead") {
            const aStats = h2h?.get(a.teamId);
            const bStats = h2h?.get(b.teamId);
            if (!aStats || !bStats) continue;
            const diff =
              bStats.points - aStats.points || bStats.gd - aStats.gd || bStats.gf - aStats.gf;
            if (diff !== 0) return diff;
            continue;
          }
          if (
            criterion === "awayGoalDifference" ||
            criterion === "awayGoalsFor" ||
            criterion === "homeGoalDifference" ||
            criterion === "homeGoalsFor"
          ) {
            const key =
              criterion === "awayGoalDifference"
                ? "awayGd"
                : criterion === "awayGoalsFor"
                  ? "awayGf"
                  : criterion === "homeGoalDifference"
                    ? "homeGd"
                    : "homeGf";
            const diff =
              (homeAway?.get(b.teamId)?.[key] ?? 0) -
              (homeAway?.get(a.teamId)?.[key] ?? 0);
            if (diff !== 0) return diff;
            continue;
          }
          const diff = criterionValue(b, criterion) - criterionValue(a, criterion);
          if (diff !== 0) return diff;
        }
        return nameOf(a.teamId).localeCompare(nameOf(b.teamId));
      });
    }
    sorted.push(...group);
    index = end;
  }
  return sorted;
}

/**
 * Empate total según la cadena de la liga (sin el recurso alfabético): los
 * casos que la realidad resuelve con partido único o co-campeones.
 */
export function isTotalTie(
  a: TiebreakRow,
  b: TiebreakRow,
  leagueId: string | undefined | null,
  fixtures: readonly TiebreakFixture[] = [],
): boolean {
  const chain = getLeagueTiebreakChain(leagueId);
  for (const criterion of chain) {
    if (criterion === "headToHead") {
      const stats = headToHeadStats([a.teamId, b.teamId], fixtures);
      const aStats = stats.get(a.teamId)!;
      const bStats = stats.get(b.teamId)!;
      if (
        aStats.points !== bStats.points ||
        aStats.gd !== bStats.gd ||
        aStats.gf !== bStats.gf
      ) {
        return false;
      }
      continue;
    }
    if (
      criterion === "awayGoalDifference" ||
      criterion === "awayGoalsFor" ||
      criterion === "homeGoalDifference" ||
      criterion === "homeGoalsFor"
    ) {
      const stats = homeAwayStats([a.teamId, b.teamId], fixtures);
      const key =
        criterion === "awayGoalDifference"
          ? "awayGd"
          : criterion === "awayGoalsFor"
            ? "awayGf"
            : criterion === "homeGoalDifference"
              ? "homeGd"
              : "homeGf";
      if (stats.get(a.teamId)![key] !== stats.get(b.teamId)![key]) return false;
      continue;
    }
    if (criterionValue(a, criterion) !== criterionValue(b, criterion)) return false;
  }
  return true;
}
