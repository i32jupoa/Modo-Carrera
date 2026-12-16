/**
 * Torneos cortos Apertura/Clausura y tablas paralelas (bloque F3).
 *
 * Infraestructura genérica reutilizable en F4 (Argentina, Colombia,
 * Uruguay): una liga de torneos cortos repite fases con tabla desde cero y
 * campeón propio por torneo; la tabla acumulada suma los torneos y las
 * tablas paralelas (promedios de descenso, cociente mexicano) persisten un
 * historial de puntos/partidos por equipo con ventana móvil, sembrado por
 * fuerza en la primera temporada.
 *
 * Ligas F3:
 * - Paraguay (12): Apertura y Clausura de doble vuelta (22 + 22 = 44),
 *   campeón por torneo sin playoffs. La acumulativa reparte las plazas
 *   Libertadores/Sudamericana con la cascada campeones → copa (corrimiento)
 *   → acumulativa. Descenso: dos peores promedios de 3 temporadas.
 * - México Liga MX (18): Apertura y Clausura de vuelta única (17 fechas)
 *   + Liguilla cuartos/semifinales resembradas/final, todo a doble partido
 *   (6 jornadas por torneo, 46 en la temporada). Empate global: avanza el
 *   mejor de la fase regular salvo en la final (prórroga y penaltis). Sin
 *   Play-In (formato anunciado) y sin descenso: cociente de 6 torneos con
 *   multa económica a los tres últimos y exclusión de la Liguilla del
 *   último del cociente. Dos campeones por temporada. La Concacaf no se
 *   simula en la app: no hay plaza continental que repartir (documentado).
 *
 * Fechas propias de la app (agosto-mayo): Apertura ago-dic y Clausura
 * ene-may salen del reparto de jornadas reservadas (`totalRounds`).
 * Solo partidas nuevas y rollover: un calendario sin metadatos de torneo
 * (`phaseId` apertura/clausura) conserva su formato hasta el rollover.
 */
import {
  getSplitLeagueFormat,
  type GeneratedPhaseFixture,
  type LeaguePhaseTable,
  type PhaseFixtureLike,
  type PhaseStandingRow,
} from "./splitFormats.ts";
import { sortRowsWithTiebreaks } from "./tiebreaks.ts";
import { getMlsFormat } from "./mlsFormat.ts";

export type ShortTournamentId = "apertura" | "clausura" | "intermedio";

export type ShortTournamentDefinition = {
  id: ShortTournamentId;
  label: string;
  /** Vueltas de la fase regular del torneo. */
  legs: number;
  /** Jornadas de la fase regular del torneo. */
  rounds: number;
  /** Primera jornada del torneo en el calendario de temporada. */
  startMatchday: number;
  /** Jornadas de Liguilla tras la regular (0 = campeón por tabla). */
  playoffRounds: number;
};

export type ParallelTableKind = "promedios" | "cociente";

export type ShortLeagueKind = "paraguay" | "mexico" | "argentina" | "colombia" | "uruguay";

export type ShortLeagueFormat = {
  kind: ShortLeagueKind;
  leagueId: string;
  label: string;
  teamCount: number;
  tournaments: ShortTournamentDefinition[];
  /** Jornadas totales reservadas en calendario (regular + Liguillas). */
  totalRounds: number;
  matchesPerTeamMin: number;
  matchesPerTeamMax: number;
  parallelTable: {
    kind: ParallelTableKind;
    label: string;
    /** Ventana: temporadas (promedios) o torneos (cociente). */
    window: number;
  };
  /** Descensos por tabla paralela (0 = sin descenso, México). */
  relegationCount: number;
};

const FORMATS: Record<string, ShortLeagueFormat> = {
  paraguayprimera: {
    kind: "paraguay",
    leagueId: "paraguayprimera",
    label: "Apertura + Clausura · 22 + 22 jornadas",
    teamCount: 12,
    tournaments: [
      {
        id: "apertura",
        label: "Torneo Apertura",
        legs: 2,
        rounds: 22,
        startMatchday: 1,
        playoffRounds: 0,
      },
      {
        id: "clausura",
        label: "Torneo Clausura",
        legs: 2,
        rounds: 22,
        startMatchday: 23,
        playoffRounds: 0,
      },
    ],
    totalRounds: 44,
    matchesPerTeamMin: 44,
    matchesPerTeamMax: 44,
    parallelTable: { kind: "promedios", label: "Promedios", window: 3 },
    relegationCount: 2,
  },
  ligabbvamx: {
    kind: "mexico",
    leagueId: "ligabbvamx",
    label: "Apertura + Clausura · 17 fechas + Liguilla",
    teamCount: 18,
    tournaments: [
      {
        id: "apertura",
        label: "Torneo Apertura",
        legs: 1,
        rounds: 17,
        startMatchday: 1,
        playoffRounds: 6,
      },
      {
        id: "clausura",
        label: "Torneo Clausura",
        legs: 1,
        rounds: 17,
        startMatchday: 24,
        playoffRounds: 6,
      },
    ],
    totalRounds: 46,
    matchesPerTeamMin: 34,
    matchesPerTeamMax: 46,
    parallelTable: { kind: "cociente", label: "Cociente", window: 6 },
    relegationCount: 0,
  },
  lpf: {
    kind: "argentina",
    leagueId: "lpf",
    label: "Apertura + Clausura · zonas 15 + playoffs · triple campeón",
    teamCount: 30,
    tournaments: [
      {
        id: "apertura",
        label: "Torneo Apertura",
        legs: 1,
        rounds: 16,
        startMatchday: 1,
        playoffRounds: 4,
      },
      {
        id: "clausura",
        label: "Torneo Clausura",
        legs: 1,
        rounds: 16,
        startMatchday: 21,
        playoffRounds: 4,
      },
    ],
    totalRounds: 40,
    matchesPerTeamMin: 32,
    matchesPerTeamMax: 40,
    parallelTable: { kind: "promedios", label: "Promedios", window: 3 },
    // Uno por promedios y otro por tabla anual: ver argentinaRelegatedTeamIds.
    relegationCount: 2,
  },
  ligabetplay: {
    kind: "colombia",
    leagueId: "ligabetplay",
    label: "Apertura + Finalización · cuadrangulares y punto invisible",
    teamCount: 20,
    tournaments: [
      {
        id: "apertura",
        label: "Torneo Apertura",
        legs: 1,
        rounds: 20,
        startMatchday: 1,
        playoffRounds: 8,
      },
      {
        id: "clausura",
        label: "Torneo Finalización",
        legs: 1,
        rounds: 20,
        startMatchday: 29,
        playoffRounds: 8,
      },
    ],
    totalRounds: 56,
    matchesPerTeamMin: 40,
    matchesPerTeamMax: 56,
    parallelTable: { kind: "promedios", label: "Promedios", window: 3 },
    relegationCount: 2,
  },
  uruguayprimera: {
    kind: "uruguay",
    leagueId: "uruguayprimera",
    label: "Apertura + Intermedio + Clausura · anual 37 y finales",
    teamCount: 16,
    tournaments: [
      {
        id: "apertura",
        label: "Torneo Apertura",
        legs: 1,
        rounds: 15,
        startMatchday: 1,
        playoffRounds: 0,
      },
      {
        id: "intermedio",
        label: "Torneo Intermedio",
        legs: 1,
        rounds: 7,
        startMatchday: 16,
        playoffRounds: 1,
      },
      {
        id: "clausura",
        label: "Torneo Clausura",
        legs: 1,
        rounds: 15,
        startMatchday: 24,
        playoffRounds: 3,
      },
    ],
    totalRounds: 43,
    matchesPerTeamMin: 37,
    matchesPerTeamMax: 43,
    parallelTable: { kind: "promedios", label: "Promedios", window: 2 },
    relegationCount: 3,
  },
};

export const SHORT_LEAGUE_IDS = Object.keys(FORMATS);

export function getShortLeagueFormat(
  leagueId: string,
  teamCount?: number,
): ShortLeagueFormat | undefined {
  const format = FORMATS[leagueId];
  if (!format) return undefined;
  if (teamCount !== undefined && teamCount !== format.teamCount) return undefined;
  return format;
}

export function isShortLeague(leagueId: string, teamCount?: number): boolean {
  return Boolean(getShortLeagueFormat(leagueId, teamCount));
}

/** Jornadas reservadas en calendario para ligas con fases (split, torneos cortos o MLS). */
export function getPlannedLeagueTotalRounds(
  leagueId: string,
  teamCount?: number,
): number | undefined {
  return (
    getSplitLeagueFormat(leagueId, teamCount)?.totalRounds ??
    getShortLeagueFormat(leagueId, teamCount)?.totalRounds ??
    getMlsFormat(leagueId, teamCount)?.totalRounds
  );
}

/** ¿Este calendario ya nació con formato de torneos cortos? */
export function hasShortTournamentFixtures(fixtures: readonly PhaseFixtureLike[]): boolean {
  return fixtures.some((fixture) =>
    ["apertura", "clausura", "intermedio"].includes(fixture.phaseId ?? ""),
  );
}

function emptyRow(teamId: string): PhaseStandingRow {
  return {
    teamId,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
    position: 0,
    regularPosition: null,
    regularPoints: null,
    carryPoints: null,
    roundingBonus: false,
    phaseGroupId: null,
    phaseGroupLabel: null,
  };
}

function accumulateRows(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  include: (fixture: PhaseFixtureLike) => boolean,
): PhaseStandingRow[] {
  const rows = new Map(teamIds.map((teamId) => [teamId, emptyRow(teamId)]));
  for (const fixture of fixtures) {
    if (!fixture.result || !include(fixture)) continue;
    const home = rows.get(fixture.homeId);
    const away = rows.get(fixture.awayId);
    if (!home && !away) continue;
    const { homeGoals, awayGoals } = fixture.result;
    // Cada lado suma aunque el rival no esté en la tabla (interzonales en
    // la tabla de zona argentina).
    if (home) {
      home.played += 1;
      home.gf += homeGoals;
      home.ga += awayGoals;
      if (homeGoals > awayGoals) {
        home.won += 1;
        home.points += 3;
      } else if (homeGoals < awayGoals) home.lost += 1;
      else {
        home.drawn += 1;
        home.points += 1;
      }
    }
    if (away) {
      away.played += 1;
      away.gf += awayGoals;
      away.ga += homeGoals;
      if (awayGoals > homeGoals) {
        away.won += 1;
        away.points += 3;
      } else if (awayGoals < homeGoals) away.lost += 1;
      else {
        away.drawn += 1;
        away.points += 1;
      }
    }
  }
  for (const row of rows.values()) row.gd = row.gf - row.ga;
  return [...rows.values()];
}

function sortTable(
  format: ShortLeagueFormat,
  rows: PhaseStandingRow[],
  fixtures: readonly PhaseFixtureLike[],
): PhaseStandingRow[] {
  const sorted = sortRowsWithTiebreaks(
    rows,
    format.leagueId,
    fixtures
      .filter((fixture) => fixture.countsForStandings !== false)
      .map((fixture) => ({
        homeId: fixture.homeId,
        awayId: fixture.awayId,
        result: fixture.result ?? null,
      })),
    (teamId) => teamId,
  );
  sorted.forEach((row, index) => {
    row.position = index + 1;
  });
  return sorted;
}

/** Tabla de un torneo corto desde cero (solo su fase regular). */
export function computeTournamentStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  tournamentId: ShortTournamentId,
): PhaseStandingRow[] {
  const tournamentFixtures = fixtures.filter((fixture) => fixture.phaseId === tournamentId);
  return sortTable(
    format,
    accumulateRows(fixtures, teamIds, (fixture) => fixture.phaseId === tournamentId),
    tournamentFixtures,
  );
}

const REGULAR_PHASE_IDS = new Set(["apertura", "clausura", "intermedio"]);

/** Tabla acumulada/anual regular (sin playoffs ni finales). */
export function computeAccumulatedStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  const regularFixtures = fixtures.filter((fixture) =>
    REGULAR_PHASE_IDS.has(fixture.phaseId ?? ""),
  );
  const rows = sortTable(
    format,
    accumulateRows(fixtures, teamIds, (fixture) => REGULAR_PHASE_IDS.has(fixture.phaseId ?? "")),
    regularFixtures,
  );
  if (format.kind === "uruguay") {
    const winnerId = resolveShortTieWinner(
      fixtures.filter((fixture) => fixture.phaseId === "anual-definition"),
    );
    if (winnerId) {
      const winnerIndex = rows.findIndex((row) => row.teamId === winnerId);
      if (winnerIndex > 0) {
        const [winner] = rows.splice(winnerIndex, 1);
        rows.unshift(winner);
        rows.forEach((row, index) => {
          row.position = index + 1;
        });
      }
    }
  }
  return rows;
}

/** Reclasificación colombiana: suma todos los puntos del año, incluidas fases finales. */
export function computeReclassificationStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  return sortTable(
    format,
    accumulateRows(fixtures, teamIds, () => true),
    fixtures,
  );
}

/** Filas de la temporada en curso que alimentan promedios/cociente (solo regular). */
export function computeParallelCurrentRows(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  return computeAccumulatedStandings(format, fixtures, teamIds);
}

/**
 * Clasificación guardada de la liga (`save.standings`): la acumulada. En
 * Paraguay reparte las plazas continentales; en México ordena la temporada
 * para economía/objetivos (el campeón es el de cada Liguilla, no el líder
 * de la acumulada).
 */
export function computeShortLeagueStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  return format.kind === "colombia"
    ? computeReclassificationStandings(format, fixtures, teamIds)
    : computeAccumulatedStandings(format, fixtures, teamIds);
}

function tournamentRegularFixtures(
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
): PhaseFixtureLike[] {
  return fixtures.filter((fixture) => fixture.phaseId === tournamentId);
}

function isTournamentRegularComplete(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
): boolean {
  const definition = format.tournaments.find((t) => t.id === tournamentId)!;
  const regular = tournamentRegularFixtures(fixtures, tournamentId);
  const expected = (definition.rounds * format.teamCount) / 2;
  return regular.length >= expected && regular.every((fixture) => Boolean(fixture.result));
}

/** Ganador de una eliminatoria de Liguilla ya jugada (o null si falta). */
export function resolveShortTieWinner(tieFixtures: readonly PhaseFixtureLike[]): string | null {
  if (tieFixtures.length === 0 || tieFixtures.some((fixture) => !fixture.result)) {
    return null;
  }
  const goals = new Map<string, number>();
  for (const fixture of tieFixtures) {
    const result = fixture.result!;
    goals.set(
      fixture.homeId,
      (goals.get(fixture.homeId) ?? 0) + result.homeGoals + (result.extraTime?.homeGoals ?? 0),
    );
    goals.set(
      fixture.awayId,
      (goals.get(fixture.awayId) ?? 0) + result.awayGoals + (result.extraTime?.awayGoals ?? 0),
    );
  }
  const entries = [...goals.entries()];
  if (entries.length !== 2) return null;
  const [[firstId, firstGoals], [secondId, secondGoals]] = entries;
  if (firstGoals !== secondGoals) return firstGoals > secondGoals ? firstId : secondId;
  const last = tieFixtures[tieFixtures.length - 1];
  const penalties = last.result?.penalties;
  if (penalties && penalties.homeGoals !== penalties.awayGoals) {
    return penalties.homeGoals > penalties.awayGoals ? last.homeId : last.awayId;
  }
  const meta = tieFixtures[0].leaguePlayoff;
  if (meta?.tiebreak === "advantage") {
    // Empate global en cuartos/semifinales: avanza el mejor de la regular.
    const seedOf = (teamId: string) =>
      tieFixtures[0].homeId === teamId ? meta.homeSeed : meta.awaySeed;
    return seedOf(firstId) <= seedOf(secondId) ? firstId : secondId;
  }
  // Final empatada sin prórroga/penaltis registrados (partido del usuario
  // en vivo): desempate determinista por id, nunca aleatorio al releer.
  const seed = tieFixtures.map((fixture) => fixture.id).join("|");
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % 2 === 0 ? firstId : secondId;
}

// ===========================================================================
// F4: clásicos pareados, zonas argentinas y cuadrangulares colombianos
// ===========================================================================

/** Parejas interzonales oficiales LPF 2026: [Zona A, Zona B]. */
export const ARGENTINA_CLASSIC_PAIRS: readonly (readonly [string, string])[] = [
  ["bocajuniors", "riverplate"],
  ["racingclub", "independiente"],
  ["huracn", "sanlorenzo"],
  ["newells", "rosariocentral"],
  ["estudiantes", "gimnasia"],
  ["belgrano", "talleres"],
  ["banfield", "lans"],
  ["argentinosjrs", "platense"],
  ["clubatlticogimnasiayesgrima", "indrivadavia"],
  ["vlezsarsfield", "tigre"],
  ["centralcrdoba", "atlticotucumn"],
  ["asociacinatlticaestudiantes", "instituto"],
  ["sarmiento", "unin"],
  ["barracascentral", "depriestra"],
  ["aldosivi", "defensa"],
];

/** Fecha de clásicos colombiana (jornada 10 de cada torneo). */
export const COLOMBIA_CLASSIC_PAIRS: readonly (readonly [string, string])[] = [
  ["atlticonacional", "independientemedelln"],
  ["millonarios", "independientesantafe"],
  ["amricadecali", "deportivocali"],
  ["oncecaldas", "deportivopereira"],
  ["ccutadeportivo", "atlticobucaramanga"],
  ["fortaleza", "internacionaldebogot"],
  ["atlticojunior", "jaguaresdecrdoba"],
  ["deportestolima", "llaneros"],
  ["deportivopasto", "boyacchic"],
  ["guilasdoradas", "alianzavalledupar"],
];

/**
 * Zonas argentinas fijas: cada pareja de clásicos en zonas opuestas. Un
 * ascendido del pool ocupa el hueco de zona que deja el descendido (y hereda
 * su clásico si el rival sigue en Primera).
 */
export function assignArgentinaZones(teamIds: readonly string[]): {
  zoneA: string[];
  zoneB: string[];
  pairs: [string, string][];
} {
  const present = new Set(teamIds);
  const zoneA: string[] = [];
  const zoneB: string[] = [];
  const pairs: [string, string][] = [];
  const assigned = new Set<string>();
  for (const [a, b] of ARGENTINA_CLASSIC_PAIRS) {
    if (present.has(a) && present.has(b)) {
      zoneA.push(a);
      zoneB.push(b);
      pairs.push([a, b]);
      assigned.add(a);
      assigned.add(b);
    }
  }
  const knownIds = new Set(ARGENTINA_CLASSIC_PAIRS.flat());
  const unknowns = teamIds.filter((id) => !knownIds.has(id));
  // Supervivientes sin pareja: el ascendido entra en la zona contraria.
  for (const [a, b] of ARGENTINA_CLASSIC_PAIRS) {
    const survivor =
      present.has(a) && !assigned.has(a) ? a : present.has(b) && !assigned.has(b) ? b : null;
    if (!survivor) continue;
    const newcomer = unknowns.shift();
    if (!newcomer) break;
    if (survivor === a) {
      zoneA.push(a);
      zoneB.push(newcomer);
      pairs.push([a, newcomer]);
    } else {
      zoneB.push(b);
      zoneA.push(newcomer);
      pairs.push([newcomer, b]);
    }
    assigned.add(survivor);
    assigned.add(newcomer);
  }
  while (unknowns.length >= 2) {
    const a = unknowns.shift()!;
    const b = unknowns.shift()!;
    zoneA.push(a);
    zoneB.push(b);
    pairs.push([a, b]);
  }
  if (unknowns.length === 1) {
    (zoneA.length <= zoneB.length ? zoneA : zoneB).push(unknowns[0]);
  }
  return { zoneA, zoneB, pairs };
}

/** Parejas de clásicos colombianos adaptadas a ascendidos del pool. */
export function assignColombiaPairs(teamIds: readonly string[]): [string, string][] {
  const present = new Set(teamIds);
  const pairs: [string, string][] = [];
  const assigned = new Set<string>();
  for (const [a, b] of COLOMBIA_CLASSIC_PAIRS) {
    if (present.has(a) && present.has(b)) {
      pairs.push([a, b]);
      assigned.add(a);
      assigned.add(b);
    }
  }
  const knownIds = new Set(COLOMBIA_CLASSIC_PAIRS.flat());
  const unknowns = teamIds.filter((id) => !knownIds.has(id));
  for (const [a, b] of COLOMBIA_CLASSIC_PAIRS) {
    const survivor =
      present.has(a) && !assigned.has(a) ? a : present.has(b) && !assigned.has(b) ? b : null;
    if (!survivor) continue;
    const newcomer = unknowns.shift();
    if (!newcomer) break;
    pairs.push([survivor, newcomer]);
    assigned.add(survivor);
    assigned.add(newcomer);
  }
  while (unknowns.length >= 2) {
    pairs.push([unknowns.shift()!, unknowns.shift()!]);
  }
  return pairs;
}

/** Equipos de una zona argentina según los fixtures del torneo. */
export function argentinaZoneTeamIds(
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
  zone: "a" | "b",
): string[] {
  const ids: string[] = [];
  for (const fixture of fixtures) {
    if (fixture.phaseId !== tournamentId || fixture.groupId !== `zona-${zone}`) continue;
    for (const id of [fixture.homeId, fixture.awayId]) {
      if (!ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/**
 * Tabla de zona argentina: cuentan los 16 partidos del torneo (14 de zona +
 * clásico + interzonal extra), ordenados solo entre los 15 de la zona.
 */
export function computeArgentinaZoneStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
  zone: "a" | "b",
): PhaseStandingRow[] {
  const zoneIds = argentinaZoneTeamIds(fixtures, tournamentId, zone);
  const tournamentFixtures = fixtures.filter((f) => f.phaseId === tournamentId);
  return sortTable(
    format,
    accumulateRows(fixtures, zoneIds, (f) => f.phaseId === tournamentId),
    tournamentFixtures,
  );
}

/**
 * Tabla de un cuadrangular colombiano con punto invisible: el cabeza de
 * grupo (1º o 2º de la regular) queda por delante de cualquier equipo
 * empatado a puntos con él, sin sumar un punto real.
 */
export function computeCuadrangularStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
  group: "a" | "b",
): PhaseStandingRow[] {
  const groupFixtures = fixtures.filter(
    (f) => f.phaseId === `${tournamentId}-cuadrangular` && f.groupId === `cuadrangular-${group}`,
  );
  const teamIds = [...new Set(groupFixtures.flatMap((f) => [f.homeId, f.awayId]))];
  const headId = groupFixtures[0]?.leaguePlayoff?.tournamentId ? undefined : undefined;
  void headId;
  // El cabeza es el de menor semilla regular registrada en los fixtures.
  const seeds = new Map<string, number>();
  for (const fixture of groupFixtures) {
    const meta = fixture.leaguePlayoff;
    if (!meta) continue;
    seeds.set(fixture.homeId, meta.homeSeed);
    seeds.set(fixture.awayId, meta.awaySeed);
  }
  const head = [...seeds.entries()].sort((x, y) => x[1] - y[1])[0]?.[0];
  const rows = accumulateRows(
    fixtures,
    teamIds,
    (f) => f.phaseId === `${tournamentId}-cuadrangular` && f.groupId === `cuadrangular-${group}`,
  );
  rows.sort((x, y) => {
    if (x.points !== y.points) return y.points - x.points;
    if (x.teamId === head) return -1;
    if (y.teamId === head) return 1;
    return y.gd - x.gd || y.gf - x.gf || x.teamId.localeCompare(y.teamId);
  });
  rows.forEach((row, index) => {
    row.position = index + 1;
  });
  void format;
  return rows;
}

/** Tabla de un grupo del Intermedio uruguayo (solo partidos del grupo). */
export function computeIntermedioGroupStandings(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  group: "a" | "b",
): PhaseStandingRow[] {
  const groupFixtures = fixtures.filter(
    (f) => f.phaseId === "intermedio" && f.groupId === `intermedio-${group}`,
  );
  const teamIds = [...new Set(groupFixtures.flatMap((f) => [f.homeId, f.awayId]))];
  return sortTable(
    format,
    accumulateRows(
      fixtures,
      teamIds,
      (f) => f.phaseId === "intermedio" && f.groupId === `intermedio-${group}`,
    ),
    groupFixtures,
  );
}

/**
 * Descendidos argentinos: último de promedios y último de la tabla anual.
 * Si coinciden, el segundo descenso pasa al anteúltimo de la anual.
 */
export function argentinaRelegatedTeamIds(
  annualRows: readonly PhaseStandingRow[],
  parallelRows: readonly PhaseStandingRow[],
): string[] {
  const byAverage = parallelRows[parallelRows.length - 1]?.teamId;
  const byAnnual = annualRows[annualRows.length - 1]?.teamId;
  const relegated: string[] = [];
  if (byAverage) relegated.push(byAverage);
  if (byAnnual && byAnnual !== byAverage) relegated.push(byAnnual);
  else {
    const penultimate = annualRows[annualRows.length - 2]?.teamId;
    if (penultimate && !relegated.includes(penultimate)) relegated.push(penultimate);
  }
  return relegated;
}

/** Orden de mérito continental argentino (cuotas app 6 Lib + 6 Sud). */
export function argentinaContinentalMeritOrder(input: {
  aperturaChampionId: string | null;
  clausuraChampionId: string | null;
  cupChampionId?: string | null;
  annualTeamIds: readonly string[];
}): string[] {
  const order: string[] = [];
  const push = (id: string | null | undefined) => {
    if (id && !order.includes(id)) order.push(id);
  };
  push(input.aperturaChampionId);
  push(input.clausuraChampionId);
  push(input.cupChampionId);
  for (const id of input.annualTeamIds) push(id);
  return order;
}

/** Orden de mérito continental colombiano (cuotas app 4 Lib + 3 Sud). */
export function colombiaContinentalMeritOrder(input: {
  aperturaChampionId: string | null;
  clausuraChampionId: string | null;
  cupChampionId?: string | null;
  reclassificationTeamIds: readonly string[];
}): string[] {
  const order: string[] = [];
  const push = (id: string | null | undefined) => {
    if (id && !order.includes(id)) order.push(id);
  };
  push(input.aperturaChampionId);
  push(input.clausuraChampionId);
  for (const id of input.reclassificationTeamIds) {
    if (order.length >= 4) break;
    push(id);
  }
  // Sudamericana: campeón de copa por corrimiento y reclasificación.
  push(input.cupChampionId);
  for (const id of input.reclassificationTeamIds) push(id);
  return order;
}

/**
 * Orden de mérito continental uruguayo (cuotas app 3 Lib + 3 Sud):
 * campeón, vicecampeón, mejor de la anual restante; después campeón del
 * Intermedio, campeones cortos no clasificados y anual.
 */
export function uruguayContinentalMeritOrder(input: {
  championId: string | null;
  runnerUpId: string | null;
  intermedioChampionId: string | null;
  aperturaChampionId: string | null;
  clausuraChampionId: string | null;
  cupChampionId?: string | null;
  annualTeamIds: readonly string[];
}): string[] {
  const order: string[] = [];
  const push = (id: string | null | undefined) => {
    if (id && !order.includes(id)) order.push(id);
  };
  push(input.championId);
  push(input.runnerUpId);
  push(input.annualTeamIds.find((id) => !order.includes(id)));
  push(input.intermedioChampionId);
  push(input.aperturaChampionId);
  push(input.clausuraChampionId);
  push(input.cupChampionId);
  for (const id of input.annualTeamIds) push(id);
  return order;
}

export type ShortTournamentChampion = {
  tournamentId: string;
  label: string;
  championId: string | null;
  complete: boolean;
};

function finalWinner(fixtures: readonly PhaseFixtureLike[], phaseId: string): string | null {
  return resolveShortTieWinner(
    fixtures.filter((f) => f.phaseId === phaseId && f.leaguePlayoff?.stage === "final"),
  );
}

/** Campeón de un torneo uruguayo con final de desempate si hay empate arriba. */
function uruguayTournamentChampion(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  tournamentId: "apertura" | "clausura",
): { championId: string | null; complete: boolean } {
  if (!isTournamentRegularComplete(format, fixtures, tournamentId)) {
    return { championId: null, complete: false };
  }
  const table = computeTournamentStandings(format, fixtures, teamIds, tournamentId);
  const tiedTop = table.filter((row) => row.points === table[0]?.points);
  if (tiedTop.length < 2) {
    return { championId: table[0]?.teamId ?? null, complete: true };
  }
  const winner = resolveShortTieWinner(
    fixtures.filter((f) => f.phaseId === `${tournamentId}-definition`),
  );
  return { championId: winner, complete: Boolean(winner) };
}

/** Tabla del Apertura uruguayo con el ganador de la definición primero. */
function uruguayAperturaTable(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  const table = computeTournamentStandings(format, fixtures, teamIds, "apertura");
  const winner = resolveShortTieWinner(fixtures.filter((f) => f.phaseId === "apertura-definition"));
  if (winner) {
    const index = table.findIndex((row) => row.teamId === winner);
    if (index > 0) {
      const [row] = table.splice(index, 1);
      table.unshift(row);
      table.forEach((r, i) => {
        r.position = i + 1;
      });
    }
  }
  return table;
}

/**
 * Ganador de la final uruguaya a doble partido: primero puntos, después
 * diferencia de gol global y por último penaltis.
 */
export function resolveUruguayFinalWinner(tieFixtures: readonly PhaseFixtureLike[]): string | null {
  if (tieFixtures.length < 2 || tieFixtures.some((f) => !f.result)) return null;
  const points = new Map<string, number>();
  const goals = new Map<string, number>();
  for (const fixture of tieFixtures) {
    const result = fixture.result!;
    const homeGoals = result.homeGoals + (result.extraTime?.homeGoals ?? 0);
    const awayGoals = result.awayGoals + (result.extraTime?.awayGoals ?? 0);
    goals.set(fixture.homeId, (goals.get(fixture.homeId) ?? 0) + homeGoals);
    goals.set(fixture.awayId, (goals.get(fixture.awayId) ?? 0) + awayGoals);
    if (homeGoals > awayGoals) points.set(fixture.homeId, (points.get(fixture.homeId) ?? 0) + 3);
    else if (awayGoals > homeGoals)
      points.set(fixture.awayId, (points.get(fixture.awayId) ?? 0) + 3);
    else {
      points.set(fixture.homeId, (points.get(fixture.homeId) ?? 0) + 1);
      points.set(fixture.awayId, (points.get(fixture.awayId) ?? 0) + 1);
    }
  }
  const ids = [...goals.keys()];
  if (ids.length !== 2) return null;
  const [a, b] = ids;
  if ((points.get(a) ?? 0) !== (points.get(b) ?? 0)) {
    return (points.get(a) ?? 0) > (points.get(b) ?? 0) ? a : b;
  }
  if ((goals.get(a) ?? 0) !== (goals.get(b) ?? 0)) {
    return (goals.get(a) ?? 0) > (goals.get(b) ?? 0) ? a : b;
  }
  const last = tieFixtures[tieFixtures.length - 1];
  const penalties = last.result?.penalties;
  if (penalties && penalties.homeGoals !== penalties.awayGoals) {
    return penalties.homeGoals > penalties.awayGoals ? last.homeId : last.awayId;
  }
  return resolveShortTieWinner(tieFixtures);
}

/** Campeón y vicecampeón uruguayos según los casos especiales de finales. */
export function uruguayChampionAndRunnerUp(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): { championId: string | null; runnerUpId: string | null; complete: boolean } {
  const apertura = uruguayTournamentChampion(format, fixtures, teamIds, "apertura");
  const clausura = uruguayTournamentChampion(format, fixtures, teamIds, "clausura");
  if (!apertura.championId || !clausura.championId) {
    return { championId: null, runnerUpId: null, complete: false };
  }
  const annual = computeAccumulatedStandings(format, fixtures, teamIds);
  const annualLeader = annual[0]?.teamId ?? null;
  const annualTied = annual.filter((row) => row.points === annual[0]?.points);
  if (
    annualTied.length >= 2 &&
    !fixtures.some((f) => f.phaseId === "anual-definition" && f.result)
  ) {
    return { championId: null, runnerUpId: null, complete: false };
  }
  const runnerUpFromAnnual = (championId: string) =>
    annual.find((row) => row.teamId !== championId)?.teamId ?? null;
  // Caso automático: mismo campeón de Apertura, Clausura y Anual.
  if (apertura.championId === clausura.championId && apertura.championId === annualLeader) {
    return {
      championId: apertura.championId,
      runnerUpId: runnerUpFromAnnual(apertura.championId),
      complete: true,
    };
  }
  const finalFixtures = fixtures.filter((f) => f.phaseId === "uruguayo-final");
  const finalWinnerId = resolveUruguayFinalWinner(finalFixtures);
  if (finalWinnerId) {
    const runnerUpId =
      finalFixtures.flatMap((f) => [f.homeId, f.awayId]).find((id) => id !== finalWinnerId) ?? null;
    return { championId: finalWinnerId, runnerUpId, complete: true };
  }
  // Si el líder anual gana la semifinal, ya es campeón (ventaja deportiva).
  const semifinal = fixtures.filter((f) => f.phaseId === "uruguayo-semifinal");
  const semifinalWinner = resolveShortTieWinner(semifinal);
  if (semifinalWinner && semifinalWinner === annualLeader) {
    const runnerUpId =
      semifinal.flatMap((f) => [f.homeId, f.awayId]).find((id) => id !== semifinalWinner) ?? null;
    return { championId: semifinalWinner, runnerUpId, complete: true };
  }
  return { championId: null, runnerUpId: null, complete: false };
}

/** Campeones de la temporada: un título por torneo corto (+ anual/uruguayo). */
export function getShortTournamentChampions(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): ShortTournamentChampion[] {
  if (format.kind === "argentina") {
    const champions: ShortTournamentChampion[] = format.tournaments.map((definition) => {
      const championId = finalWinner(fixtures, `${definition.id}-playoffs`);
      return {
        tournamentId: definition.id,
        label: definition.label,
        championId,
        complete: Boolean(championId),
      };
    });
    const annualComplete = format.tournaments.every((definition) =>
      isTournamentRegularComplete(format, fixtures, definition.id),
    );
    const annual = computeAccumulatedStandings(format, fixtures, teamIds);
    champions.push({
      tournamentId: "anual",
      label: "Tabla Anual",
      championId: annualComplete ? (annual[0]?.teamId ?? null) : null,
      complete: annualComplete,
    });
    return champions;
  }
  if (format.kind === "colombia") {
    return format.tournaments.map((definition) => {
      const championId = finalWinner(fixtures, `${definition.id}-final`);
      return {
        tournamentId: definition.id,
        label: definition.label,
        championId,
        complete: Boolean(championId),
      };
    });
  }
  if (format.kind === "uruguay") {
    const apertura = uruguayTournamentChampion(format, fixtures, teamIds, "apertura");
    const intermedioWinner = finalWinner(fixtures, "intermedio-final");
    const clausura = uruguayTournamentChampion(format, fixtures, teamIds, "clausura");
    const uruguayo = uruguayChampionAndRunnerUp(format, fixtures, teamIds);
    return [
      { tournamentId: "apertura", label: "Torneo Apertura", ...apertura },
      {
        tournamentId: "intermedio",
        label: "Torneo Intermedio",
        championId: intermedioWinner,
        complete: Boolean(intermedioWinner),
      },
      { tournamentId: "clausura", label: "Torneo Clausura", ...clausura },
      {
        tournamentId: "uruguayo",
        label: "Campeonato Uruguayo",
        championId: uruguayo.championId,
        complete: uruguayo.complete,
      },
    ];
  }
  return format.tournaments.map((definition) => {
    if (definition.playoffRounds > 0) {
      const championId = finalWinner(fixtures, `${definition.id}-liguilla`);
      return {
        tournamentId: definition.id,
        label: definition.label,
        championId,
        complete: Boolean(championId),
      };
    }
    const complete = isTournamentRegularComplete(format, fixtures, definition.id);
    const table = computeTournamentStandings(format, fixtures, teamIds, definition.id);
    return {
      tournamentId: definition.id,
      label: definition.label,
      championId: complete ? (table[0]?.teamId ?? null) : null,
      complete,
    };
  });
}

function makeFixture(
  format: ShortLeagueFormat,
  matchday: number,
  homeId: string,
  awayId: string,
  phaseId: string,
  phaseLabel: string,
  extra: Partial<GeneratedPhaseFixture> = {},
): GeneratedPhaseFixture {
  return {
    id: `${format.leagueId}-r${matchday}-${homeId}-${awayId}`,
    competition: "league",
    league: format.leagueId,
    matchday,
    round: phaseLabel,
    homeId,
    awayId,
    phaseId,
    phaseLabel,
    countsForStandings: true,
    ...extra,
  };
}

/**
 * Clausura espejo del Apertura: mismos emparejamientos y orden de jornadas
 * con las sedes invertidas, como en la realidad (en México la vuelta única
 * del Clausura invierte la localía del Apertura; en Paraguay cada torneo es
 * doble vuelta y el espejo conserva el equilibrio local/visitante).
 */
function clausuraFixtures(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  startMatchday?: number,
): GeneratedPhaseFixture[] {
  const apertura = format.tournaments[0];
  const clausura = format.tournaments.find((t) => t.id === "clausura")!;
  const start = startMatchday ?? clausura.startMatchday;
  return tournamentRegularFixtures(fixtures, "apertura")
    .slice()
    .sort((a, b) => a.matchday - b.matchday || a.id.localeCompare(b.id))
    .map((fixture) =>
      makeFixture(
        format,
        fixture.matchday - apertura.startMatchday + start,
        fixture.awayId,
        fixture.homeId,
        "clausura",
        clausura.label,
        { groupId: fixture.groupId, groupLabel: fixture.groupLabel },
      ),
    );
}

/**
 * Orientación equilibrada de un grafo de partidos (localías = mitad del
 * grado, ±1): circuito euleriano con vértice ficticio para grados impares.
 */
function orientBalanced<T extends { a: string; b: string }>(
  edges: readonly T[],
): Map<number, string> {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
    degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
  }
  type Link = { a: string; b: string; index: number };
  const links: Link[] = edges.map((edge, index) => ({ a: edge.a, b: edge.b, index }));
  const odd = [...degree.entries()].filter(([, d]) => d % 2 === 1).map(([id]) => id);
  odd.forEach((id, i) => links.push({ a: id, b: "__DUMMY__", index: -1 - i }));
  const adjacency = new Map<string, { link: number; other: string }[]>();
  links.forEach((link, i) => {
    adjacency.set(link.a, [...(adjacency.get(link.a) ?? []), { link: i, other: link.b }]);
    adjacency.set(link.b, [...(adjacency.get(link.b) ?? []), { link: i, other: link.a }]);
  });
  const used = new Set<number>();
  const homeOf = new Map<number, string>();
  // Hierholzer iterativo por componente.
  for (const startNode of adjacency.keys()) {
    if (!(adjacency.get(startNode) ?? []).some((entry) => !used.has(entry.link))) continue;
    const stack: { node: string; via: number }[] = [{ node: startNode, via: -1 }];
    const circuit: { node: string; via: number }[] = [];
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const next = (adjacency.get(top.node) ?? []).find((entry) => !used.has(entry.link));
      if (!next) {
        circuit.push(stack.pop()!);
        continue;
      }
      used.add(next.link);
      stack.push({ node: next.other, via: next.link });
    }
    circuit.reverse();
    for (let i = 1; i < circuit.length; i += 1) {
      const link = links[circuit[i].via];
      if (link && link.index >= 0) homeOf.set(link.index, circuit[i - 1].node);
    }
  }
  return homeOf;
}

/** Vueltas únicas por método del círculo: rondas de parejas [local, visitante]. */
function roundRobinRounds(teamIds: readonly string[]): [string, string][][] {
  const teams = teamIds.length % 2 === 0 ? [...teamIds] : [...teamIds, "__BYE__"];
  const n = teams.length;
  const rounds: { a: string; b: string }[][] = [];
  let rotating = teams.slice(1);
  for (let round = 0; round < n - 1; round += 1) {
    const order = [teams[0], ...rotating];
    const pairs: { a: string; b: string }[] = [];
    for (let i = 0; i < n / 2; i += 1) {
      const a = order[i];
      const b = order[n - 1 - i];
      if (a === "__BYE__" || b === "__BYE__") continue;
      pairs.push({ a, b });
    }
    rounds.push(pairs);
    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
  }
  const flat = rounds.flat();
  const homeOf = orientBalanced(flat);
  let cursor = 0;
  return rounds.map((pairs) =>
    pairs.map((pair) => {
      const home = homeOf.get(cursor) ?? pair.a;
      cursor += 1;
      return home === pair.a
        ? ([pair.a, pair.b] as [string, string])
        : ([pair.b, pair.a] as [string, string]);
    }),
  );
}

/**
 * Apertura argentino: 15 fechas de zona (con interzonal extra del equipo que
 * descansa en cada zona) + fecha de clásicos en la 8. Cada equipo: 14 de
 * zona + clásico + interzonal extra = 16, con 8 localías (orientación
 * euleriana del grafo, todos los grados son 16).
 */
function argentinaAperturaFixtures(
  format: ShortLeagueFormat,
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  const { zoneA, zoneB: zoneBRaw, pairs } = assignArgentinaZones(teamIds);
  // Zona B rotada: el que descansa en cada ronda no es el clásico del que
  // descansa en la A, así el interzonal extra es descanso contra descanso.
  const zoneB = [...zoneBRaw.slice(5), ...zoneBRaw.slice(0, 5)];
  type Edge = { a: string; b: string; matchday: number; groupId: string; groupLabel: string };
  const edges: Edge[] = [];
  const zoneRounds = (zone: string[], groupId: string, groupLabel: string) => {
    // Zona de 15: en la ronda r descansa el equipo r y el resto se empareja
    // i <-> 2r-i (mod 15). Las rondas van a las fechas 1-7 y 9-16.
    for (let r = 0; r < 15; r += 1) {
      const matchday = r < 7 ? r + 1 : r + 2;
      const seen = new Set<number>();
      for (let i = 0; i < 15; i += 1) {
        if (i === r || seen.has(i)) continue;
        const j = (((2 * r - i) % 15) + 15) % 15;
        seen.add(i);
        seen.add(j);
        edges.push({ a: zone[i], b: zone[j], matchday, groupId, groupLabel });
      }
    }
  };
  zoneRounds(zoneA, "zona-a", "Zona A");
  zoneRounds(zoneB, "zona-b", "Zona B");
  for (let r = 0; r < 15; r += 1) {
    const matchday = r < 7 ? r + 1 : r + 2;
    // Interzonal extra: descansan A[r] y B[r] en su zona y se cruzan.
    edges.push({
      a: zoneA[r],
      b: zoneB[r],
      matchday,
      groupId: "interzonal",
      groupLabel: "Interzonal",
    });
  }
  for (const [a, b] of pairs) {
    edges.push({ a, b, matchday: 8, groupId: "interzonal", groupLabel: "Clásicos interzonales" });
  }
  const homeOf = orientBalanced(edges);
  return edges.map((edge, index) => {
    const homeId = homeOf.get(index) ?? edge.a;
    const awayId = homeId === edge.a ? edge.b : edge.a;
    return makeFixture(format, edge.matchday, homeId, awayId, "apertura", "Torneo Apertura", {
      groupId: edge.groupId,
      groupLabel: edge.groupLabel,
    });
  });
}

/**
 * Apertura colombiano: todos contra todos (19 fechas) + fecha de clásicos
 * en la 10 = 20 fechas, 10 localías por equipo.
 */
function colombiaAperturaFixtures(
  format: ShortLeagueFormat,
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  type Edge = { a: string; b: string; matchday: number; clasico?: boolean };
  const edges: Edge[] = [];
  roundRobinRounds(teamIds).forEach((pairs, roundIndex) => {
    const matchday = roundIndex < 9 ? roundIndex + 1 : roundIndex + 2;
    for (const [a, b] of pairs) edges.push({ a, b, matchday });
  });
  for (const [a, b] of assignColombiaPairs(teamIds)) {
    edges.push({ a, b, matchday: 10, clasico: true });
  }
  const homeOf = orientBalanced(edges);
  return edges.map((edge, index) => {
    const homeId = homeOf.get(index) ?? edge.a;
    const awayId = homeId === edge.a ? edge.b : edge.a;
    return makeFixture(
      format,
      edge.matchday,
      homeId,
      awayId,
      "apertura",
      "Torneo Apertura",
      edge.clasico ? { groupId: "clasicos", groupLabel: "Fecha de clásicos" } : {},
    );
  });
}

/** Apertura uruguayo: vuelta única de 15 fechas. */
function uruguayAperturaFixtures(
  format: ShortLeagueFormat,
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  return roundRobinRounds(teamIds).flatMap((pairs, roundIndex) =>
    pairs.map(([homeId, awayId]) =>
      makeFixture(format, roundIndex + 1, homeId, awayId, "apertura", "Torneo Apertura"),
    ),
  );
}

/**
 * Calendario inicial F4 (solo Apertura; el resto nace por fases). Devuelve
 * [] para ligas F3, cuyo Apertura genera el calendario genérico.
 */
export function generateShortOpeningFixtures(
  format: ShortLeagueFormat,
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  if (format.kind === "argentina") return argentinaAperturaFixtures(format, teamIds);
  if (format.kind === "colombia") return colombiaAperturaFixtures(format, teamIds);
  if (format.kind === "uruguay") return uruguayAperturaFixtures(format, teamIds);
  return [];
}

type SeededTeam = { teamId: string; seed: number };

const LIGUILLA_STAGE_LABELS = {
  quarterfinal: "Cuartos de final",
  semifinal: "Semifinales",
  final: "Final",
} as const;

function liguillaTieFixtures(
  format: ShortLeagueFormat,
  definition: ShortTournamentDefinition,
  stage: keyof typeof LIGUILLA_STAGE_LABELS,
  tieIndex: number,
  better: SeededTeam,
  worse: SeededTeam,
): GeneratedPhaseFixture[] {
  const stageOffset = stage === "quarterfinal" ? 0 : stage === "semifinal" ? 2 : 4;
  const firstMatchday = definition.startMatchday + definition.rounds + stageOffset;
  const label = `Liguilla ${definition.label.replace("Torneo ", "")} · ${LIGUILLA_STAGE_LABELS[stage]}`;
  const tieId = `${definition.id}-liguilla-${stage}-${tieIndex}`;
  const tiebreak = stage === "final" ? "penalties" : "advantage";
  const make = (leg: 1 | 2, home: SeededTeam, away: SeededTeam): GeneratedPhaseFixture =>
    makeFixture(
      format,
      firstMatchday + leg - 1,
      home.teamId,
      away.teamId,
      `${definition.id}-liguilla`,
      label,
      {
        countsForStandings: false,
        groupId: tieId,
        groupLabel: label,
        leaguePlayoff: {
          kind: "liguilla",
          stage,
          tieId,
          leg,
          homeSeed: home.seed,
          awaySeed: away.seed,
          tiebreak,
          tournamentId: definition.id,
        },
      },
    );
  // Ida en casa del peor clasificado, vuelta en casa del mejor.
  return [make(1, worse, better), make(2, better, worse)];
}

function liguillaStageFixtures(
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
  stage: keyof typeof LIGUILLA_STAGE_LABELS,
): PhaseFixtureLike[] {
  return fixtures.filter(
    (fixture) =>
      fixture.phaseId === `${tournamentId}-liguilla` && fixture.leaguePlayoff?.stage === stage,
  );
}

function liguillaWinners(
  fixtures: readonly PhaseFixtureLike[],
  tournamentId: ShortTournamentId,
  stage: keyof typeof LIGUILLA_STAGE_LABELS,
): SeededTeam[] | null {
  const stageFixtures = liguillaStageFixtures(fixtures, tournamentId, stage);
  const byTie = new Map<string, PhaseFixtureLike[]>();
  for (const fixture of stageFixtures) {
    const tieId = fixture.leaguePlayoff!.tieId;
    byTie.set(tieId, [...(byTie.get(tieId) ?? []), fixture]);
  }
  const winners: SeededTeam[] = [];
  for (const tie of byTie.values()) {
    const winnerId = resolveShortTieWinner(tie);
    if (!winnerId) return null;
    const meta = tie[0].leaguePlayoff!;
    const seed = tie[0].homeId === winnerId ? meta.homeSeed : meta.awaySeed;
    winners.push({ teamId: winnerId, seed });
  }
  return winners.sort((a, b) => a.seed - b.seed);
}

// ===========================================================================
// F4: generación de fases (playoffs ARG, cuadrangulares COL, finales URU)
// ===========================================================================

type PlayoffStage = "round16" | "quarterfinal" | "semifinal" | "final";

const STAGE_LABELS: Record<PlayoffStage, string> = {
  round16: "Octavos de final",
  quarterfinal: "Cuartos de final",
  semifinal: "Semifinales",
  final: "Final",
};

function phaseStageFixtures(
  fixtures: readonly PhaseFixtureLike[],
  phaseId: string,
  stage: PlayoffStage,
): PhaseFixtureLike[] {
  return fixtures.filter((f) => f.phaseId === phaseId && f.leaguePlayoff?.stage === stage);
}

/** Ganadores de una ronda en orden de llave (cuadro fijo, sin resiembra). */
function stageWinnersInTieOrder(
  fixtures: readonly PhaseFixtureLike[],
  phaseId: string,
  stage: PlayoffStage,
): SeededTeam[] | null {
  const stageFixtures = phaseStageFixtures(fixtures, phaseId, stage);
  const byTie = new Map<string, PhaseFixtureLike[]>();
  for (const fixture of stageFixtures) {
    const tieId = fixture.leaguePlayoff!.tieId;
    byTie.set(tieId, [...(byTie.get(tieId) ?? []), fixture]);
  }
  const winners: SeededTeam[] = [];
  for (const tieId of [...byTie.keys()].sort()) {
    const tie = byTie.get(tieId)!;
    const winnerId = resolveShortTieWinner(tie);
    if (!winnerId) return null;
    const meta = tie[0].leaguePlayoff!;
    const seed = tie[0].homeId === winnerId ? meta.homeSeed : meta.awaySeed;
    winners.push({ teamId: winnerId, seed });
  }
  return winners;
}

function singleTieFixture(
  format: ShortLeagueFormat,
  matchday: number,
  phaseId: string,
  label: string,
  stage: PlayoffStage,
  tieIndex: number,
  home: SeededTeam,
  away: SeededTeam,
  tournamentId: string,
): GeneratedPhaseFixture {
  const tieId = `${phaseId}-${stage}-${tieIndex}`;
  return makeFixture(format, matchday, home.teamId, away.teamId, phaseId, label, {
    countsForStandings: false,
    groupId: tieId,
    groupLabel: label,
    leaguePlayoff: {
      kind: "short-playoff",
      stage,
      tieId,
      leg: 1,
      homeSeed: home.seed,
      awaySeed: away.seed,
      tiebreak: "penalties",
      tournamentId,
    },
  });
}

function twoLegTieFixtures(
  format: ShortLeagueFormat,
  firstMatchday: number,
  phaseId: string,
  label: string,
  stage: PlayoffStage,
  tieIndex: number,
  leg1Home: SeededTeam,
  leg2Home: SeededTeam,
  tournamentId: string,
): GeneratedPhaseFixture[] {
  const tieId = `${phaseId}-${stage}-${tieIndex}`;
  const make = (leg: 1 | 2, home: SeededTeam, away: SeededTeam) =>
    makeFixture(format, firstMatchday + leg - 1, home.teamId, away.teamId, phaseId, label, {
      countsForStandings: false,
      groupId: tieId,
      groupLabel: label,
      leaguePlayoff: {
        kind: "short-playoff",
        stage,
        tieId,
        leg,
        homeSeed: home.seed,
        awaySeed: away.seed,
        tiebreak: "penalties",
        tournamentId,
      },
    });
  return [make(1, leg1Home, leg2Home), make(2, leg2Home, leg1Home)];
}

function nextMatchday(fixtures: readonly PhaseFixtureLike[]): number {
  return Math.max(0, ...fixtures.map((f) => f.matchday)) + 1;
}

/** Argentina: playoffs top-8 por zona a partido único + Clausura espejo. */
function argentinaNextFixtures(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  void teamIds;
  for (const definition of format.tournaments) {
    if (!isTournamentRegularComplete(format, fixtures, definition.id)) continue;
    const phaseId = `${definition.id}-playoffs`;
    const base = definition.startMatchday + definition.rounds;
    const name = definition.label.replace("Torneo ", "");
    const round16 = phaseStageFixtures(fixtures, phaseId, "round16");
    if (round16.length === 0) {
      const zoneA = computeArgentinaZoneStandings(format, fixtures, definition.id, "a");
      const zoneB = computeArgentinaZoneStandings(format, fixtures, definition.id, "b");
      if (zoneA.length !== 15 || zoneB.length !== 15) return [];
      const seed = (row: PhaseStandingRow): SeededTeam => ({
        teamId: row.teamId,
        seed: row.position,
      });
      const pointsOf = (row: PhaseStandingRow) => row.points * 100 + row.gd;
      const pairings: [PhaseStandingRow, PhaseStandingRow][] = [
        [zoneA[0], zoneB[7]],
        [zoneB[1], zoneA[6]],
        [zoneA[2], zoneB[5]],
        [zoneB[3], zoneA[4]],
        [zoneB[0], zoneA[7]],
        [zoneA[1], zoneB[6]],
        [zoneB[2], zoneA[5]],
        [zoneA[3], zoneB[4]],
      ];
      return pairings.map(([x, y], index) => {
        const homeRow =
          x.position < y.position || (x.position === y.position && pointsOf(x) >= pointsOf(y))
            ? x
            : y;
        const awayRow = homeRow === x ? y : x;
        return singleTieFixture(
          format,
          base,
          phaseId,
          `Playoffs ${name} · ${STAGE_LABELS.round16}`,
          "round16",
          index + 1,
          seed(homeRow),
          seed(awayRow),
          definition.id,
        );
      });
    }
    const stages: [PlayoffStage, PlayoffStage, number][] = [
      ["round16", "quarterfinal", 1],
      ["quarterfinal", "semifinal", 2],
      ["semifinal", "final", 3],
    ];
    for (const [previous, stage, offset] of stages) {
      if (phaseStageFixtures(fixtures, phaseId, stage).length > 0) continue;
      const winners = stageWinnersInTieOrder(fixtures, phaseId, previous);
      if (!winners || winners.length < 2) return [];
      const label =
        stage === "final"
          ? `Playoffs ${name} · Final (cancha neutral)`
          : `Playoffs ${name} · ${STAGE_LABELS[stage]}`;
      const ties: GeneratedPhaseFixture[] = [];
      for (let i = 0; i < winners.length; i += 2) {
        const [x, y] = [winners[i], winners[i + 1]];
        const home = x.seed <= y.seed ? x : y;
        const away = home === x ? y : x;
        ties.push(
          singleTieFixture(
            format,
            base + offset,
            phaseId,
            label,
            stage,
            i / 2 + 1,
            home,
            away,
            definition.id,
          ),
        );
      }
      return ties;
    }
  }
  const hasClausura = tournamentRegularFixtures(fixtures, "clausura").length > 0;
  if (!hasClausura && finalWinner(fixtures, "apertura-playoffs")) {
    return clausuraFixtures(format, fixtures);
  }
  return [];
}

/** Colombia: cuadrangulares con punto invisible + final doble + espejo. */
function colombiaNextFixtures(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  for (const definition of format.tournaments) {
    if (!isTournamentRegularComplete(format, fixtures, definition.id)) continue;
    const name = definition.label.replace("Torneo ", "");
    const cuadrangular = fixtures.filter((f) => f.phaseId === `${definition.id}-cuadrangular`);
    if (cuadrangular.length === 0) {
      const table = computeTournamentStandings(format, fixtures, teamIds, definition.id);
      const top8 = table.slice(0, 8);
      if (top8.length !== 8) return [];
      // Sorteo determinista por parejas: A = 1,4,5,8 · B = 2,3,6,7.
      const groups: ["a" | "b", PhaseStandingRow[]][] = [
        ["a", [top8[0], top8[3], top8[4], top8[7]]],
        ["b", [top8[1], top8[2], top8[5], top8[6]]],
      ];
      const generated: GeneratedPhaseFixture[] = [];
      for (const [group, rows] of groups) {
        const seedOf = new Map(rows.map((row) => [row.teamId, row.position]));
        const label = `Cuadrangular ${group.toUpperCase()} ${name}`;
        roundRobinRounds(rows.map((row) => row.teamId)).forEach((pairs, roundIndex) => {
          for (const [homeId, awayId] of pairs) {
            const tieId = `${definition.id}-cuadrangular-${group}-${homeId}-${awayId}`;
            generated.push(
              makeFixture(
                format,
                definition.startMatchday + definition.rounds + roundIndex,
                homeId,
                awayId,
                `${definition.id}-cuadrangular`,
                label,
                {
                  countsForStandings: false,
                  groupId: `cuadrangular-${group}`,
                  groupLabel: label,
                  leaguePlayoff: {
                    kind: "short-playoff",
                    stage: "quarterfinal",
                    tieId,
                    leg: 1,
                    homeSeed: seedOf.get(homeId) ?? 0,
                    awaySeed: seedOf.get(awayId) ?? 0,
                    tournamentId: definition.id,
                  },
                },
              ),
            );
          }
        });
        // Vuelta con sedes invertidas.
        roundRobinRounds(rows.map((row) => row.teamId)).forEach((pairs, roundIndex) => {
          for (const [homeId, awayId] of pairs) {
            const tieId = `${definition.id}-cuadrangular-${group}-${awayId}-${homeId}`;
            generated.push(
              makeFixture(
                format,
                definition.startMatchday + definition.rounds + 3 + roundIndex,
                awayId,
                homeId,
                `${definition.id}-cuadrangular`,
                label,
                {
                  countsForStandings: false,
                  groupId: `cuadrangular-${group}`,
                  groupLabel: label,
                  leaguePlayoff: {
                    kind: "short-playoff",
                    stage: "quarterfinal",
                    tieId,
                    leg: 2,
                    homeSeed: seedOf.get(awayId) ?? 0,
                    awaySeed: seedOf.get(homeId) ?? 0,
                    tournamentId: definition.id,
                  },
                },
              ),
            );
          }
        });
      }
      return generated;
    }
    const final = phaseStageFixtures(fixtures, `${definition.id}-final`, "final");
    if (final.length === 0) {
      if (cuadrangular.some((f) => !f.result)) return [];
      const winnerA = computeCuadrangularStandings(format, fixtures, definition.id, "a")[0];
      const winnerB = computeCuadrangularStandings(format, fixtures, definition.id, "b")[0];
      if (!winnerA || !winnerB) return [];
      const reclassification = computeReclassificationStandings(format, fixtures, teamIds);
      const seedOf = (teamId: string) =>
        reclassification.find((row) => row.teamId === teamId)?.position ?? 99;
      const seededA = { teamId: winnerA.teamId, seed: seedOf(winnerA.teamId) };
      const seededB = { teamId: winnerB.teamId, seed: seedOf(winnerB.teamId) };
      const leg2Home = seededA.seed <= seededB.seed ? seededA : seededB;
      const leg1Home = leg2Home === seededA ? seededB : seededA;
      return twoLegTieFixtures(
        format,
        definition.startMatchday + definition.rounds + 6,
        `${definition.id}-final`,
        `Final ${name}`,
        "final",
        1,
        leg1Home,
        leg2Home,
        definition.id,
      );
    }
  }
  const hasClausura = tournamentRegularFixtures(fixtures, "clausura").length > 0;
  if (!hasClausura && finalWinner(fixtures, "apertura-final")) {
    return clausuraFixtures(format, fixtures);
  }
  return [];
}

/** Uruguay: definiciones, Intermedio, Clausura espejo y finales. */
function uruguayNextFixtures(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  const definitionFixture = (
    phaseId: string,
    label: string,
    rows: PhaseStandingRow[],
  ): GeneratedPhaseFixture =>
    singleTieFixture(
      format,
      nextMatchday(fixtures),
      phaseId,
      label,
      "final",
      1,
      { teamId: rows[0].teamId, seed: 1 },
      { teamId: rows[1].teamId, seed: 2 },
      "apertura",
    );

  if (!isTournamentRegularComplete(format, fixtures, "apertura")) return [];
  const aperturaTable = uruguayAperturaTable(format, fixtures, teamIds);
  const aperturaTied = aperturaTable.filter((row) => row.points === aperturaTable[0]?.points);
  if (aperturaTied.length >= 2) {
    const definition = fixtures.filter((f) => f.phaseId === "apertura-definition");
    if (definition.length === 0) {
      return [definitionFixture("apertura-definition", "Definición Apertura", aperturaTable)];
    }
    if (!resolveShortTieWinner(definition)) return [];
  }
  const intermedio = tournamentRegularFixtures(fixtures, "intermedio");
  if (intermedio.length === 0) {
    const groupA = aperturaTable.filter((_, i) => i % 2 === 0).map((r) => r.teamId);
    const groupB = aperturaTable.filter((_, i) => i % 2 === 1).map((r) => r.teamId);
    const start = nextMatchday(fixtures);
    return (
      [
        ["a", groupA],
        ["b", groupB],
      ] as const
    ).flatMap(([group, ids]) =>
      roundRobinRounds(ids).flatMap((pairs, roundIndex) =>
        pairs.map(([homeId, awayId]) =>
          makeFixture(
            format,
            start + roundIndex,
            homeId,
            awayId,
            "intermedio",
            "Torneo Intermedio",
            {
              groupId: `intermedio-${group}`,
              groupLabel: `Intermedio Grupo ${group.toUpperCase()}`,
            },
          ),
        ),
      ),
    );
  }
  if (!isTournamentRegularComplete(format, fixtures, "intermedio")) return [];
  const intermedioFinal = fixtures.filter((f) => f.phaseId === "intermedio-final");
  if (intermedioFinal.length === 0) {
    const winnerA = computeIntermedioGroupStandings(format, fixtures, "a")[0];
    const winnerB = computeIntermedioGroupStandings(format, fixtures, "b")[0];
    if (!winnerA || !winnerB) return [];
    return [
      singleTieFixture(
        format,
        nextMatchday(fixtures),
        "intermedio-final",
        "Final Intermedio (cancha neutral)",
        "final",
        1,
        { teamId: winnerA.teamId, seed: 1 },
        { teamId: winnerB.teamId, seed: 2 },
        "intermedio",
      ),
    ];
  }
  if (!resolveShortTieWinner(intermedioFinal)) return [];
  const hasClausura = tournamentRegularFixtures(fixtures, "clausura").length > 0;
  if (!hasClausura) {
    return clausuraFixtures(format, fixtures, nextMatchday(fixtures));
  }
  if (!isTournamentRegularComplete(format, fixtures, "clausura")) return [];
  const clausuraTable = computeTournamentStandings(format, fixtures, teamIds, "clausura");
  const clausuraTied = clausuraTable.filter((row) => row.points === clausuraTable[0]?.points);
  if (clausuraTied.length >= 2) {
    const definition = fixtures.filter((f) => f.phaseId === "clausura-definition");
    if (definition.length === 0) {
      return [definitionFixture("clausura-definition", "Definición Clausura", clausuraTable)];
    }
    if (!resolveShortTieWinner(definition)) return [];
  }
  const annual = computeAccumulatedStandings(format, fixtures, teamIds);
  const annualTied = annual.filter((row) => row.points === annual[0]?.points);
  if (annualTied.length >= 2) {
    const definition = fixtures.filter((f) => f.phaseId === "anual-definition");
    if (definition.length === 0) {
      return [definitionFixture("anual-definition", "Definición Tabla Anual", annual)];
    }
    if (!resolveShortTieWinner(definition)) return [];
  }
  const aperturaChampion = uruguayTournamentChampion(
    format,
    fixtures,
    teamIds,
    "apertura",
  ).championId;
  const clausuraChampion = uruguayTournamentChampion(
    format,
    fixtures,
    teamIds,
    "clausura",
  ).championId;
  const annualLeader = computeAccumulatedStandings(format, fixtures, teamIds)[0]?.teamId;
  if (!aperturaChampion || !clausuraChampion || !annualLeader) return [];
  if (aperturaChampion === clausuraChampion && aperturaChampion === annualLeader) {
    return [];
  }
  const finalFixtures = fixtures.filter((f) => f.phaseId === "uruguayo-final");
  if (finalFixtures.length > 0) return [];
  const makeFinal = (challengerId: string) =>
    twoLegTieFixtures(
      format,
      nextMatchday(fixtures),
      "uruguayo-final",
      "Final Campeonato Uruguayo",
      "final",
      1,
      { teamId: challengerId, seed: 2 },
      { teamId: annualLeader, seed: 1 },
      "clausura",
    );
  if (aperturaChampion === clausuraChampion) {
    return makeFinal(aperturaChampion);
  }
  const semifinal = fixtures.filter((f) => f.phaseId === "uruguayo-semifinal");
  if (semifinal.length === 0) {
    return [
      singleTieFixture(
        format,
        nextMatchday(fixtures),
        "uruguayo-semifinal",
        "Semifinal Campeonato Uruguayo",
        "semifinal",
        1,
        { teamId: aperturaChampion, seed: 1 },
        { teamId: clausuraChampion, seed: 2 },
        "clausura",
      ),
    ];
  }
  const semifinalWinner = resolveShortTieWinner(semifinal);
  if (!semifinalWinner || semifinalWinner === annualLeader) return [];
  return makeFinal(semifinalWinner);
}

/**
 * Fixtures de la siguiente fase de una liga de torneos cortos si la previa
 * ya terminó; [] en caso contrario. Idempotente.
 *
 * `excludedTeamId` es el último del cociente mexicano: no puede jugar la
 * Liguilla y su plaza corre al siguiente clasificado.
 */
export function getNextShortPhaseFixtures(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  options: { excludedTeamId?: string | null } = {},
): GeneratedPhaseFixture[] {
  if (!hasShortTournamentFixtures(fixtures)) return [];
  if (format.kind === "argentina") return argentinaNextFixtures(format, fixtures, teamIds);
  if (format.kind === "colombia") return colombiaNextFixtures(format, fixtures, teamIds);
  if (format.kind === "uruguay") return uruguayNextFixtures(format, fixtures, teamIds);
  const [apertura, clausura] = format.tournaments;

  for (const definition of format.tournaments) {
    if (definition.playoffRounds === 0) continue;
    if (!isTournamentRegularComplete(format, fixtures, definition.id)) continue;
    const quarters = liguillaStageFixtures(fixtures, definition.id, "quarterfinal");
    if (quarters.length === 0) {
      const table = computeTournamentStandings(format, fixtures, teamIds, definition.id);
      const qualifiers = table
        .filter((row) => row.teamId !== options.excludedTeamId)
        .slice(0, 8)
        .map((row) => ({ teamId: row.teamId, seed: row.position }));
      if (qualifiers.length !== 8) return [];
      // Cuartos: 1º-8º, 2º-7º, 3º-6º, 4º-5º (posiciones de la regular;
      // si el excluido estaba entre los ocho, entra el 9º con su semilla).
      return [0, 1, 2, 3].flatMap((index) =>
        liguillaTieFixtures(
          format,
          definition,
          "quarterfinal",
          index + 1,
          qualifiers[index],
          qualifiers[7 - index],
        ),
      );
    }
    const semis = liguillaStageFixtures(fixtures, definition.id, "semifinal");
    if (semis.length === 0) {
      const winners = liguillaWinners(fixtures, definition.id, "quarterfinal");
      if (!winners || winners.length !== 4) return [];
      // Semifinales resembradas: el mejor superviviente contra el peor.
      return [
        ...liguillaTieFixtures(format, definition, "semifinal", 1, winners[0], winners[3]),
        ...liguillaTieFixtures(format, definition, "semifinal", 2, winners[1], winners[2]),
      ];
    }
    const final = liguillaStageFixtures(fixtures, definition.id, "final");
    if (final.length === 0) {
      const winners = liguillaWinners(fixtures, definition.id, "semifinal");
      if (!winners || winners.length !== 2) return [];
      return liguillaTieFixtures(format, definition, "final", 1, winners[0], winners[1]);
    }
  }

  // Clausura cuando el Apertura (con su Liguilla si la hay) ya terminó.
  const hasClausura = tournamentRegularFixtures(fixtures, "clausura").length > 0;
  if (!hasClausura) {
    const aperturaDone =
      apertura.playoffRounds > 0
        ? Boolean(resolveShortTieWinner(liguillaStageFixtures(fixtures, "apertura", "final")))
        : isTournamentRegularComplete(format, fixtures, "apertura");
    if (aperturaDone) return clausuraFixtures(format, fixtures);
  }
  void clausura;
  return [];
}

export function isShortSeasonComplete(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): boolean {
  if (!hasShortTournamentFixtures(fixtures)) return false;
  if (fixtures.some((fixture) => !fixture.result)) return false;
  return (
    getNextShortPhaseFixtures(format, fixtures, teamIds).length === 0 &&
    getShortTournamentChampions(format, fixtures, teamIds).every((champion) => champion.complete)
  );
}

// ===========================================================================
// Tablas paralelas persistidas: promedios (Paraguay) y cociente (México)
// ===========================================================================

export type ParallelHistoryEntry = {
  /** Clave idempotente: temporada (`2026`) o torneo (`2026:apertura`). */
  key: string;
  points: number;
  played: number;
  /** Entrada sembrada por fuerza (historial ficticio previo a la partida). */
  seeded?: boolean;
};

export type ParallelHistoryState = {
  /** Historial cronológico por equipo, sin la temporada en curso. */
  entriesByTeam: Record<string, ParallelHistoryEntry[]>;
};

/** Puntos por partido esperados según fuerza global del club. */
export function seededPointsPerGame(rating: number): number {
  return Math.min(2.05, Math.max(0.55, 0.35 + (rating - 55) * 0.05));
}

function seededEntries(format: ShortLeagueFormat, rating: number): ParallelHistoryEntry[] {
  // Se siembra la ventana menos la temporada/torneo en curso, para que el
  // primer descenso/multas ya tengan sentido (decisión aprobada: sembrar
  // por fuerza). Paraguay: 2 temporadas de 44; México: 5 torneos de 17.
  const count = format.parallelTable.window - 1;
  const playedPerEntry =
    format.parallelTable.kind === "promedios"
      ? format.tournaments.reduce((sum, t) => sum + t.rounds, 0)
      : format.tournaments[0].rounds;
  const ppg = seededPointsPerGame(rating);
  return Array.from({ length: count }, (_, index) => ({
    key: `seed:${index + 1}`,
    points: Math.round(ppg * playedPerEntry),
    played: playedPerEntry,
    seeded: true,
  }));
}

/**
 * Historial paralelo sembrado por fuerza para los clubes dados. Un club sin
 * historial (ascendido del pool) se siembra igual al aparecer.
 */
export function seedParallelHistory(
  format: ShortLeagueFormat,
  teams: readonly { id: string; rating: number }[],
  existing?: ParallelHistoryState | null,
): ParallelHistoryState {
  const entriesByTeam: Record<string, ParallelHistoryEntry[]> = {
    ...(existing?.entriesByTeam ?? {}),
  };
  const hasExistingHistory = Object.values(entriesByTeam).some((entries) => entries.length > 0);
  for (const team of teams) {
    if (!entriesByTeam[team.id]?.length) {
      // F4: un ascendido que aparece con historial ya existente parte de
      // cero (regla real ARG/COL/URU); solo se siembra al nacer la partida
      // o al adoptar el formato en rollover desde un save antiguo.
      const isF4 = ["argentina", "colombia", "uruguay"].includes(format.kind);
      if (isF4 && hasExistingHistory) continue;
      entriesByTeam[team.id] = seededEntries(format, team.rating);
    }
  }
  return { entriesByTeam };
}

/**
 * Añade la temporada terminada al historial (idempotente por clave):
 * Paraguay una entrada de temporada (44 partidos); México una por torneo
 * (17), para que la ventana de 6 torneos deslice torneo a torneo.
 */
export function appendSeasonToParallelHistory(
  format: ShortLeagueFormat,
  state: ParallelHistoryState,
  seasonStartYear: number,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): ParallelHistoryState {
  const entriesByTeam: Record<string, ParallelHistoryEntry[]> = {};
  for (const [teamId, entries] of Object.entries(state.entriesByTeam)) {
    // Quien sale de la liga pierde su historial: si vuelve ascendido,
    // su promedio parte de cero como en la realidad.
    if (teamIds.includes(teamId)) entriesByTeam[teamId] = entries.slice();
  }
  const append = (teamId: string, entry: ParallelHistoryEntry) => {
    const entries = entriesByTeam[teamId] ?? [];
    if (entries.some((existing) => existing.key === entry.key)) return;
    entriesByTeam[teamId] = [...entries, entry].slice(-format.parallelTable.window);
  };
  if (format.parallelTable.kind === "promedios") {
    const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
    for (const row of accumulated) {
      append(row.teamId, {
        key: `${seasonStartYear}`,
        points: row.points,
        played: row.played,
      });
    }
  } else {
    for (const definition of format.tournaments) {
      const table = computeTournamentStandings(format, fixtures, teamIds, definition.id);
      for (const row of table) {
        append(row.teamId, {
          key: `${seasonStartYear}:${definition.id}`,
          points: row.points,
          played: row.played,
        });
      }
    }
  }
  return { entriesByTeam };
}

/**
 * Tabla paralela viva: historial persistido + temporada en curso (puntos y
 * partidos de las fases regulares ya jugadas), recortada a la ventana.
 * Ordenada de mejor a peor promedio/cociente.
 */
export function computeParallelTable(
  format: ShortLeagueFormat,
  state: ParallelHistoryState | null | undefined,
  currentRows: readonly PhaseStandingRow[],
): PhaseStandingRow[] {
  const rows = currentRows.map((current) => {
    const history = (state?.entriesByTeam[current.teamId] ?? []).slice(
      -(format.parallelTable.window - 1),
    );
    const points = history.reduce((sum, entry) => sum + entry.points, 0) + current.points;
    const played = history.reduce((sum, entry) => sum + entry.played, 0) + current.played;
    return {
      ...emptyRow(current.teamId),
      played,
      won: current.won,
      drawn: current.drawn,
      lost: current.lost,
      gf: current.gf,
      ga: current.ga,
      gd: current.gd,
      points,
      average: played > 0 ? points / played : 0,
      seasonsCounted: history.length + (current.played > 0 ? 1 : 0),
    } satisfies PhaseStandingRow;
  });
  rows.sort(
    (a, b) =>
      (b.average ?? 0) - (a.average ?? 0) ||
      b.points - a.points ||
      a.teamId.localeCompare(b.teamId),
  );
  rows.forEach((row, index) => {
    row.position = index + 1;
  });
  return rows;
}

/** Descendidos por promedios (Paraguay): los peores de la tabla paralela. */
export function parallelRelegatedTeamIds(
  format: ShortLeagueFormat,
  parallelRows: readonly PhaseStandingRow[],
): string[] {
  if (format.relegationCount <= 0) return [];
  return parallelRows.slice(-format.relegationCount).map((row) => row.teamId);
}

/**
 * Multas del cociente mexicano, adaptadas a la escala económica de la app
 * (en la realidad: 80/47/33 millones de pesos para los tres últimos).
 */
export const COCIENTE_FINES: readonly number[] = [2_500_000, 1_500_000, 1_000_000];

export type CocienteSanction = {
  teamId: string;
  /** Posición en la tabla de cociente (18 = último). */
  position: number;
  fine: number;
  /** El último del cociente no puede jugar la Liguilla. */
  excludedFromLiguilla: boolean;
};

export function getCocienteSanctions(
  parallelRows: readonly PhaseStandingRow[],
): CocienteSanction[] {
  return parallelRows.slice(-3).map((row, index, lastThree) => ({
    teamId: row.teamId,
    position: row.position,
    fine: COCIENTE_FINES[lastThree.length - 1 - index] ?? 0,
    excludedFromLiguilla: index === lastThree.length - 1,
  }));
}

/**
 * Orden de mérito continental paraguayo: campeón Apertura, campeón
 * Clausura, campeón de copa (corrimiento) y después la acumulativa. Con
 * cuotas Libertadores 3 / Sudamericana 2 de la app, la cascada reparte
 * primero a los campeones y el resto por acumulativa.
 */
export function paraguayContinentalMeritOrder(input: {
  aperturaChampionId: string | null;
  clausuraChampionId: string | null;
  cupChampionId?: string | null;
  accumulatedTeamIds: readonly string[];
}): string[] {
  const order: string[] = [];
  const push = (teamId: string | null | undefined) => {
    if (teamId && !order.includes(teamId)) order.push(teamId);
  };
  push(input.aperturaChampionId);
  push(input.clausuraChampionId);
  push(input.cupChampionId);
  for (const teamId of input.accumulatedTeamIds) push(teamId);
  return order;
}

/**
 * Orden de mérito continental ecuatoriano (cupos solo desde la fase final,
 * posiciones bloqueadas 6/4/6): 1º y 2º del Hexagonal Título, campeón de
 * Copa Ecuador por corrimiento, 3º del hexagonal y, para Sudamericana,
 * 4º y 5º del hexagonal más el ganador del Grupo Sudamericana (7º final)
 * antes que el 6º del hexagonal.
 */
export function ecuadorContinentalMeritOrder(input: {
  finalTeamIds: readonly string[];
  cupChampionId?: string | null;
}): string[] {
  const final = input.finalTeamIds;
  const order: string[] = [];
  const push = (teamId: string | null | undefined) => {
    if (teamId && !order.includes(teamId)) order.push(teamId);
  };
  push(final[0]);
  push(final[1]);
  push(input.cupChampionId);
  push(final[2]);
  push(final[3]);
  push(final[4]);
  push(final[6]); // Ganador del Grupo Sudamericana (7º bloqueado).
  for (const teamId of final) push(teamId);
  return order;
}

/** Pestañas de clasificación de una liga de torneos cortos. */
export function getShortPhaseTables(
  format: ShortLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  parallelState?: ParallelHistoryState | null,
): LeaguePhaseTable[] {
  const champions = getShortTournamentChampions(format, fixtures, teamIds);
  const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
  const parallel = computeParallelTable(format, parallelState, accumulated);
  const parallelTable: LeaguePhaseTable = {
    id: format.parallelTable.kind,
    label: format.parallelTable.label,
    kind: "parallel",
    rows: parallel,
    note:
      format.kind === "argentina"
        ? "Promedio de las últimas 3 temporadas (sembrado por fuerza la primera): el peor desciende, junto al último de la Tabla Anual."
        : format.kind === "colombia"
          ? "Promedio de las últimas 3 temporadas, solo fase regular (sembrado por fuerza la primera): los dos peores descienden."
          : format.kind === "uruguay"
            ? "Promedio de las últimas 2 temporadas (sembrado por fuerza la primera): los tres peores descienden."
            : format.parallelTable.kind === "promedios"
              ? `Promedio de puntos por partido de las últimas ${format.parallelTable.window} temporadas (sembrado por fuerza la primera): los dos peores descienden.`
              : `Cociente de los últimos ${format.parallelTable.window} torneos (sembrado por fuerza al inicio): sin descenso, los tres últimos pagan multa y el último no juega la Liguilla.`,
  };

  if (format.kind === "argentina") {
    const tables: LeaguePhaseTable[] = [];
    for (const definition of format.tournaments) {
      if (tournamentRegularFixtures(fixtures, definition.id).length === 0) continue;
      const name = definition.label.replace("Torneo ", "");
      for (const zone of ["a", "b"] as const) {
        tables.push({
          id: `${definition.id}-zona-${zone}`,
          label: `${name} · Zona ${zone.toUpperCase()}`,
          kind: "group",
          rows: computeArgentinaZoneStandings(format, fixtures, definition.id, zone),
          championId: champions.find((c) => c.tournamentId === definition.id)?.championId,
          note: "16 partidos: 14 de zona + clásico interzonal + interzonal extra. Los ocho primeros de cada zona juegan los playoffs a partido único.",
        });
      }
    }
    tables.push({
      id: "anual",
      label: "Tabla Anual",
      kind: "final",
      rows: accumulated,
      championId: champions.find((c) => c.tournamentId === "anual")?.championId,
      note: "Suma de Apertura y Clausura: el primero es campeón anual (tercer título) y el último desciende. Reparte las plazas continentales tras los campeones.",
    });
    tables.push(parallelTable);
    return tables;
  }

  if (format.kind === "colombia") {
    const tables: LeaguePhaseTable[] = [];
    for (const definition of format.tournaments) {
      if (tournamentRegularFixtures(fixtures, definition.id).length === 0) continue;
      const name = definition.label.replace("Torneo ", "");
      tables.push({
        id: definition.id,
        label: name,
        kind: "tournament",
        rows: computeTournamentStandings(format, fixtures, teamIds, definition.id),
        championId: champions.find((c) => c.tournamentId === definition.id)?.championId,
        note: "20 fechas (19 + clásicos). Los ocho primeros juegan los cuadrangulares; 1º y 2º tienen punto invisible.",
      });
      for (const group of ["a", "b"] as const) {
        const rows = computeCuadrangularStandings(format, fixtures, definition.id, group);
        if (rows.length === 0) continue;
        tables.push({
          id: `${definition.id}-cuadrangular-${group}`,
          label: `Cuadrangular ${group.toUpperCase()} ${name}`,
          kind: "group",
          rows,
          note: "Ida y vuelta entre cuatro: el ganador juega la final. El cabeza de grupo tiene punto invisible: gana cualquier empate a puntos por el primer puesto.",
        });
      }
    }
    tables.push({
      id: "reclasificacion",
      label: "Reclasificación",
      kind: "final",
      rows: computeReclassificationStandings(format, fixtures, teamIds),
      note: "Suma todos los puntos del año, incluidos cuadrangulares y finales: reparte las plazas de Libertadores y Sudamericana tras los campeones.",
    });
    tables.push(parallelTable);
    return tables;
  }

  if (format.kind === "uruguay") {
    const tables: LeaguePhaseTable[] = [
      {
        id: "apertura",
        label: "Apertura",
        kind: "tournament",
        rows: uruguayAperturaTable(format, fixtures, teamIds),
        championId: champions.find((c) => c.tournamentId === "apertura")?.championId,
        note: "Vuelta única de 15 fechas. Empate en el primer puesto: final de definición.",
      },
    ];
    for (const group of ["a", "b"] as const) {
      const rows = computeIntermedioGroupStandings(format, fixtures, group);
      if (rows.length === 0) continue;
      tables.push({
        id: `intermedio-${group}`,
        label: `Intermedio ${group.toUpperCase()}`,
        kind: "group",
        rows,
        championId: champions.find((c) => c.tournamentId === "intermedio")?.championId,
        note: "Grupos por posiciones impares/pares del Apertura: los ganadores juegan la final del Intermedio.",
      });
    }
    if (tournamentRegularFixtures(fixtures, "clausura").length > 0) {
      tables.push({
        id: "clausura",
        label: "Clausura",
        kind: "tournament",
        rows: computeTournamentStandings(format, fixtures, teamIds, "clausura"),
        championId: champions.find((c) => c.tournamentId === "clausura")?.championId,
        note: "Espejo del Apertura con sedes invertidas. Empate en el primer puesto: final de definición.",
      });
    }
    tables.push({
      id: "anual",
      label: "Tabla Anual",
      kind: "final",
      rows: accumulated,
      championId: champions.find((c) => c.tournamentId === "uruguayo")?.championId,
      note: "Apertura + Intermedio + Clausura (37 partidos). El líder espera en la final del Uruguayo; semifinal entre campeones de Apertura y Clausura.",
    });
    tables.push(parallelTable);
    return tables;
  }

  const tables: LeaguePhaseTable[] = format.tournaments.map((definition, index) => ({
    id: definition.id,
    label: definition.label.replace("Torneo ", ""),
    kind: "tournament" as const,
    rows: computeTournamentStandings(format, fixtures, teamIds, definition.id),
    championId: champions[index].championId,
    note:
      definition.playoffRounds > 0
        ? "Los ocho primeros juegan la Liguilla (sin Play-In); el último del cociente queda excluido y su plaza corre al siguiente."
        : "Campeón por tabla, sin playoffs. Título independiente del otro torneo.",
  }));
  tables.push({
    id: "acumulada",
    label: "Acumulada",
    kind: "final",
    rows: accumulated,
    note:
      format.leagueId === "paraguayprimera"
        ? "Suma de Apertura y Clausura: tras los campeones de cada torneo (y la copa por corrimiento), reparte las plazas de Libertadores y Sudamericana."
        : "Suma de Apertura y Clausura. La Concacaf no se simula en la app, así que no reparte plazas continentales; los títulos son los de cada Liguilla.",
  });
  tables.push(parallelTable);
  return tables;
}

/** Alias histórico F3. */
export const resolveLiguillaTieWinner = resolveShortTieWinner;
