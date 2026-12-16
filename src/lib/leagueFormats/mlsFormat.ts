/**
 * MLS formato 2025 (bloque F5): conferencias Este/Oeste de 15, temporada
 * regular de 34 partidos por equipo (28 de conferencia a doble vuelta + 6
 * contra la otra conferencia), Supporters' Shield al primero de la tabla
 * general y playoffs top-9 por conferencia (Wild Card único 8º-9º, primera
 * ronda al mejor de 3 sin empates, semifinales y final de conferencia a
 * partido único en casa del mejor clasificado y MLS Cup a partido único en
 * casa del finalista con mejor temporada regular). Sin descenso.
 *
 * No se implementa el formato anunciado 2027-28 (tabla única y divisiones):
 * la decisión aprobada es el formato 2025, reconocible, con fechas propias
 * de la app (agosto-mayo). Solo partidas nuevas y rollover: un calendario
 * MLS antiguo (sin metadatos de conferencia) conserva su formato hasta el
 * cambio de temporada.
 *
 * Composición real de conferencias 2025: los 30 clubes de la app encajan
 * exactos, 15 y 15, sin ningún equipo fuera de sitio.
 *
 * Concacaf: la app no tiene competición Concacaf jugable, así que no se
 * inventan plazas. La cascada documentada (ver `mlsConcacafMeritOrder`)
 * sería: campeón de la MLS Cup, Supporters' Shield, ganadores de
 * conferencia en temporada regular y después la tabla general (en la
 * realidad también entran Leagues Cup, U.S. Open Cup y Canadian
 * Championship, que la app no simula como vía continental).
 */
import type {
  GeneratedPhaseFixture,
  LeaguePhaseTable,
  PhaseFixtureLike,
  PhaseStandingRow,
} from "./splitFormats.ts";
import { sortRowsWithTiebreaks } from "./tiebreaks.ts";

export type MlsConference = "east" | "west";

/** Conferencia Este 2025 (15): ids exactos del catálogo de la app. */
export const MLS_EAST_TEAM_IDS: readonly string[] = [
  "atlantaunited",
  "charlottefc",
  "chicagofirefc",
  "fccincinnati",
  "columbuscrew",
  "dcunited",
  "intermiamicf",
  "cfmontral",
  "nashvillesc",
  "newengland",
  "newyorkcityfc",
  "redbulls",
  "orlandocity",
  "philadelphiau",
  "torontofc",
];

/** Conferencia Oeste 2025 (15): ids exactos del catálogo de la app. */
export const MLS_WEST_TEAM_IDS: readonly string[] = [
  "austinfc",
  "coloradorapids",
  "fcdallas",
  "houstondynamo",
  "lagalaxy",
  "lafc",
  "minnesotaunited",
  "portlandtimbers",
  "realsaltlake",
  "sandiegofc",
  "sjearthquakes",
  "soundersfc",
  "sportingkc",
  "stlouiscitysc",
  "whitecapsfc",
];

export const MLS_CONFERENCE_LABELS: Record<MlsConference, string> = {
  east: "Conferencia Este",
  west: "Conferencia Oeste",
};

export function mlsConferenceOf(teamId: string): MlsConference | null {
  if (MLS_EAST_TEAM_IDS.includes(teamId)) return "east";
  if (MLS_WEST_TEAM_IDS.includes(teamId)) return "west";
  return null;
}

export type MlsFormat = {
  leagueId: "mls";
  label: string;
  teamCount: 30;
  /** Jornadas de temporada regular (todos juegan en cada una). */
  regularRounds: 34;
  /** Jornadas reservadas: 34 regular + Wild Card + 3 de primera ronda +
   * semifinales + finales de conferencia + MLS Cup. */
  totalRounds: 41;
  matchesPerTeamMin: 34;
  /** Wild Card + mejor de 3 completo + semifinal + final + MLS Cup. */
  matchesPerTeamMax: 41;
};

export const MLS_FORMAT: MlsFormat = {
  leagueId: "mls",
  label: "Conferencias Este/Oeste · 34 partidos + playoffs · Shield y MLS Cup",
  teamCount: 30,
  regularRounds: 34,
  totalRounds: 41,
  matchesPerTeamMin: 34,
  matchesPerTeamMax: 41,
};

export function getMlsFormat(leagueId: string, teamCount?: number): MlsFormat | undefined {
  if (leagueId !== "mls") return undefined;
  if (teamCount !== undefined && teamCount !== MLS_FORMAT.teamCount) return undefined;
  return MLS_FORMAT;
}

/**
 * ¿Este calendario ya nació con formato F5? Los saves antiguos MLS traen
 * `phaseId: "regular"` sin grupo de conferencia (o ni eso) y conservan su
 * liga corrida hasta el rollover.
 */
export function hasMlsFixtures(fixtures: readonly PhaseFixtureLike[]): boolean {
  return fixtures.some(
    (fixture) =>
      fixture.groupId === "conference-east" ||
      fixture.groupId === "conference-west" ||
      fixture.groupId === "interconference" ||
      fixture.phaseId?.startsWith("mls-"),
  );
}

/**
 * Reparto en conferencias de los 30 equipos presentes: composición real
 * fija; un equipo desconocido (defensivo, no debería ocurrir sin descenso)
 * ocupa el hueco libre de la conferencia que le falte un miembro.
 */
export function assignMlsConferences(teamIds: readonly string[]): {
  east: string[];
  west: string[];
} {
  const present = new Set(teamIds);
  const east = MLS_EAST_TEAM_IDS.filter((id) => present.has(id));
  const west = MLS_WEST_TEAM_IDS.filter((id) => present.has(id));
  const known = new Set([...MLS_EAST_TEAM_IDS, ...MLS_WEST_TEAM_IDS]);
  for (const teamId of teamIds) {
    if (known.has(teamId)) continue;
    (east.length <= west.length ? east : west).push(teamId);
  }
  return { east, west };
}

function rotate<T>(list: readonly T[], by: number): T[] {
  if (list.length === 0) return [];
  const shift = ((by % list.length) + list.length) % list.length;
  return [...list.slice(shift), ...list.slice(0, shift)];
}

/**
 * Orientación equilibrada de un grafo de partidos (localías = mitad del
 * grado, ±1): circuito euleriano con vértice ficticio para grados impares.
 * Misma técnica que los torneos cortos F3/F4.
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

function makeFixture(
  matchday: number,
  homeId: string,
  awayId: string,
  phaseId: string,
  phaseLabel: string,
  extra: Partial<GeneratedPhaseFixture> = {},
): GeneratedPhaseFixture {
  return {
    id: `mls-r${matchday}-${homeId}-${awayId}`,
    competition: "league",
    league: "mls",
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
 * Temporada regular MLS: 34 jornadas con los 30 equipos jugando en cada una.
 *
 * - Conferencia: doble vuelta de 15 (30 jornadas de conferencia con un
 *   descanso por equipo y vuelta; 28 partidos, 14 local / 14 visitante por
 *   el espejo de la segunda vuelta).
 * - Interconferencia: 6 rivales distintos de la otra conferencia. Dos de
 *   esos partidos ocupan los descansos de conferencia (el que descansa en
 *   el Este se cruza con el que descansa en el Oeste) y los otros cuatro
 *   forman jornadas interconferencia completas intercaladas (9, 18, 27 y
 *   34). Localías interconferencia equilibradas 3/3: total 17/17.
 * - Rotación entre temporadas: el desplazamiento de cruces avanza 6 por
 *   año (ventanas de rivales casi disjuntas) y el orden interno de cada
 *   conferencia rota con año/semilla, así el calendario no se repite.
 */
export function generateMlsRegularFixtures(
  teamIds: readonly string[],
  options: { seasonStartYear?: number; seed?: number } = {},
): GeneratedPhaseFixture[] {
  if (teamIds.length !== 30) return [];
  const { east: eastBase, west: westBase } = assignMlsConferences(teamIds);
  if (eastBase.length !== 15 || westBase.length !== 15) return [];
  const year = options.seasonStartYear ?? 2026;
  const seed = options.seed ?? 0;
  const east = rotate(eastBase, year + seed);
  const west = rotate(westBase, year * 2 + seed);

  type Edge = {
    a: string;
    b: string;
    /** Jornada interna de conferencia 0-29, o jornada interconferencia. */
    slot: number;
    groupId: string;
    groupLabel: string;
    cross: boolean;
  };
  const edges: Edge[] = [];

  // Jornadas interconferencia completas tras los bloques de conferencia.
  const crossMatchdays = [9, 18, 27, 34];
  const conferenceMatchday = (slot: number): number => {
    // 30 jornadas de conferencia repartidas evitando 9/18/27/34.
    let matchday = slot + 1;
    for (const crossDay of crossMatchdays) {
      if (matchday >= crossDay) matchday += 1;
    }
    return matchday;
  };

  // Doble vuelta de conferencia: en la ronda r descansa el equipo r y el
  // resto se empareja i <-> 2r-i (mod 15). Segunda vuelta espejo. La
  // segunda vuelta del Oeste se reordena (+5 rondas) para que el cruce de
  // descanso de la segunda vuelta sea contra un rival distinto: así los
  // cruces interconferencia de cada equipo son los desplazamientos 0-5
  // sobre el orden rotado, seis rivales distintos.
  const conferenceEdges = (
    teams: string[],
    conference: MlsConference,
    leg2RoundShift: number,
  ): { byeBySlot: string[] } => {
    const byeBySlot: string[] = [];
    for (let leg = 0; leg < 2; leg += 1) {
      for (let slotInLeg = 0; slotInLeg < 15; slotInLeg += 1) {
        const slot = leg * 15 + slotInLeg;
        const r = leg === 0 ? slotInLeg : (slotInLeg + leg2RoundShift) % 15;
        byeBySlot[slot] = teams[r];
        const seen = new Set<number>();
        for (let i = 0; i < 15; i += 1) {
          if (i === r || seen.has(i)) continue;
          const j = (((2 * r - i) % 15) + 15) % 15;
          seen.add(i);
          seen.add(j);
          edges.push({
            a: teams[i],
            b: teams[j],
            slot,
            groupId: `conference-${conference}`,
            groupLabel: MLS_CONFERENCE_LABELS[conference],
            cross: false,
          });
        }
      }
    }
    return { byeBySlot };
  };
  const eastByes = conferenceEdges(east, "east", 0).byeBySlot;
  const westByes = conferenceEdges(west, "west", 5).byeBySlot;

  // Cruces en los descansos: los dos equipos que descansan ese día se
  // enfrentan (desplazamientos 0 y 5). La rotación entre temporadas viene
  // de rotar el orden interno de cada conferencia por año/semilla, con
  // ritmos distintos Este/Oeste, así los rivales interconferencia cambian.
  for (let slot = 0; slot < 30; slot += 1) {
    edges.push({
      a: eastByes[slot],
      b: westByes[slot],
      slot,
      groupId: "interconference",
      groupLabel: "Interconferencia",
      cross: true,
    });
  }
  // Cuatro jornadas interconferencia completas: desplazamientos 1-4.
  for (let round = 0; round < 4; round += 1) {
    const shift = round + 1;
    for (let i = 0; i < 15; i += 1) {
      edges.push({
        a: east[i],
        b: west[(i + shift) % 15],
        slot: 100 + round,
        groupId: "interconference",
        groupLabel: "Interconferencia",
        cross: true,
      });
    }
  }

  // Localías: conferencia por espejo (segunda vuelta invertida) e
  // interconferencia equilibrada 3/3 con orientación euleriana.
  const crossEdges = edges.filter((edge) => edge.cross);
  const crossHome = orientBalanced(crossEdges);
  const crossIndex = new Map(crossEdges.map((edge, index) => [edge, index]));
  const conferenceFirstLeg = edges.filter((edge) => !edge.cross && edge.slot < 15);
  const firstLegHome = orientBalanced(conferenceFirstLeg);
  const firstLegIndex = new Map(conferenceFirstLeg.map((edge, index) => [edge, index]));
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");
  const firstLegHomeByPair = new Map<string, string>();
  for (const edge of conferenceFirstLeg) {
    firstLegHomeByPair.set(
      pairKey(edge.a, edge.b),
      firstLegHome.get(firstLegIndex.get(edge)!) ?? edge.a,
    );
  }

  return edges.map((edge) => {
    let homeId: string;
    if (edge.cross) {
      homeId = crossHome.get(crossIndex.get(edge)!) ?? edge.a;
    } else if (edge.slot < 15) {
      homeId = firstLegHomeByPair.get(pairKey(edge.a, edge.b)) ?? edge.a;
    } else {
      const firstHome = firstLegHomeByPair.get(pairKey(edge.a, edge.b)) ?? edge.a;
      homeId = firstHome === edge.a ? edge.b : edge.a;
    }
    const awayId = homeId === edge.a ? edge.b : edge.a;
    const matchday =
      edge.slot >= 100 ? crossMatchdays[edge.slot - 100] : conferenceMatchday(edge.slot);
    return makeFixture(matchday, homeId, awayId, "regular", "Temporada regular", {
      groupId: edge.groupId,
      groupLabel: edge.groupLabel,
    });
  });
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

export type MlsTableScope = "overall" | MlsConference;

/**
 * Tabla MLS (general o de conferencia) solo con la temporada regular: los
 * playoffs no suman. Desempate real MLS (ver tiebreaks.ts): puntos,
 * victorias, diferencia de goles, goles a favor, diferencia/goles fuera,
 * diferencia/goles en casa. Los puntos disciplinarios reales no se
 * aplican porque la app no agrega tarjetas por equipo en la tabla.
 */
export function computeMlsStandings(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  scope: MlsTableScope = "overall",
): PhaseStandingRow[] {
  const { east, west } = assignMlsConferences(teamIds);
  const members = scope === "overall" ? teamIds : scope === "east" ? east : west;
  const rows = new Map(members.map((teamId) => [teamId, emptyRow(teamId)]));
  const regular = fixtures.filter((fixture) => fixture.phaseId === "regular");
  for (const fixture of regular) {
    if (!fixture.result) continue;
    const { homeGoals, awayGoals } = fixture.result;
    const home = rows.get(fixture.homeId);
    const away = rows.get(fixture.awayId);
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
  const sorted = sortRowsWithTiebreaks(
    [...rows.values()],
    "mls",
    regular.map((fixture) => ({
      homeId: fixture.homeId,
      awayId: fixture.awayId,
      result: fixture.result ?? null,
      countsForStandings: fixture.countsForStandings,
    })),
    (teamId) => teamId,
  );
  sorted.forEach((row, index) => {
    row.position = index + 1;
    if (scope !== "overall") {
      row.phaseGroupId = `conference-${scope}`;
      row.phaseGroupLabel = MLS_CONFERENCE_LABELS[scope];
    }
  });
  return sorted;
}

/** Clasificación guardada de la liga: la tabla general (Shield). */
export function computeMlsLeagueStandings(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  return computeMlsStandings(fixtures, teamIds, "overall");
}

function isRegularComplete(fixtures: readonly PhaseFixtureLike[]): boolean {
  const regular = fixtures.filter((fixture) => fixture.phaseId === "regular");
  return regular.length >= 510 && regular.every((fixture) => Boolean(fixture.result));
}

/**
 * Ganador de un partido de playoff MLS ya jugado: sin empates. Wild Card y
 * primera ronda van directos a penaltis; desde semifinales de conferencia
 * hay prórroga y penaltis. Si el partido del usuario en vivo quedó empatado
 * sin penaltis registrados, desempate determinista por id (nunca aleatorio
 * al releer), como en las finales F3/F4.
 */
export function resolveMlsGameWinner(fixture: PhaseFixtureLike): string | null {
  if (!fixture.result) return null;
  const homeGoals = fixture.result.homeGoals + (fixture.result.extraTime?.homeGoals ?? 0);
  const awayGoals = fixture.result.awayGoals + (fixture.result.extraTime?.awayGoals ?? 0);
  if (homeGoals !== awayGoals) {
    return homeGoals > awayGoals ? fixture.homeId : fixture.awayId;
  }
  const penalties = fixture.result.penalties;
  if (penalties && penalties.homeGoals !== penalties.awayGoals) {
    return penalties.homeGoals > penalties.awayGoals ? fixture.homeId : fixture.awayId;
  }
  let hash = 0;
  for (let i = 0; i < fixture.id.length; i += 1) {
    hash = (hash * 31 + fixture.id.charCodeAt(i)) >>> 0;
  }
  return hash % 2 === 0 ? fixture.homeId : fixture.awayId;
}

/**
 * Ganador de una eliminatoria MLS: partido único (Wild Card, semifinales,
 * finales, MLS Cup) o serie al mejor de 3 (primera ronda: primero que gana
 * dos partidos; el 2-0 no necesita tercer partido).
 */
export function resolveMlsSeriesWinner(tieFixtures: readonly PhaseFixtureLike[]): string | null {
  if (tieFixtures.length === 0) return null;
  const stage = tieFixtures[0].leaguePlayoff?.stage;
  if (stage !== "round-one") {
    return tieFixtures.length === 1 ? resolveMlsGameWinner(tieFixtures[0]) : null;
  }
  const wins = new Map<string, number>();
  for (const fixture of tieFixtures) {
    const winner = resolveMlsGameWinner(fixture);
    if (!winner) return null;
    wins.set(winner, (wins.get(winner) ?? 0) + 1);
  }
  for (const [teamId, count] of wins) {
    if (count >= 2) return teamId;
  }
  return null;
}

export type MlsChampion = {
  tournamentId: "supporters-shield" | "mls-cup";
  label: string;
  championId: string | null;
  complete: boolean;
};

/**
 * Dos títulos separados: Supporters' Shield (1º de la tabla general) y MLS
 * Cup (campeón de playoffs). El campeón de liga a efectos de objetivos,
 * historial y palmarés es el de la MLS Cup (último de la lista, como el
 * Clausura en los torneos cortos).
 */
export function getMlsChampions(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): MlsChampion[] {
  const regularComplete = isRegularComplete(fixtures);
  const overall = computeMlsStandings(fixtures, teamIds, "overall");
  const cupFixtures = fixtures.filter((fixture) => fixture.phaseId === "mls-cup");
  const cupWinner = cupFixtures.length === 1 ? resolveMlsGameWinner(cupFixtures[0]) : null;
  return [
    {
      tournamentId: "supporters-shield",
      label: "Supporters' Shield",
      championId: regularComplete ? (overall[0]?.teamId ?? null) : null,
      complete: regularComplete,
    },
    {
      tournamentId: "mls-cup",
      label: "MLS Cup",
      championId: cupWinner,
      complete: Boolean(cupWinner),
    },
  ];
}

/** Clasificados a playoffs: top-9 de cada conferencia (18 en total). */
export function mlsPlayoffQualifiers(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): { east: PhaseStandingRow[]; west: PhaseStandingRow[] } {
  return {
    east: computeMlsStandings(fixtures, teamIds, "east").slice(0, 9),
    west: computeMlsStandings(fixtures, teamIds, "west").slice(0, 9),
  };
}

type SeededTeam = { teamId: string; seed: number };

function playoffFixture(
  matchday: number,
  phaseId: string,
  label: string,
  stage: NonNullable<PhaseFixtureLike["leaguePlayoff"]>["stage"],
  tieId: string,
  leg: 1 | 2 | 3,
  home: SeededTeam,
  away: SeededTeam,
  conference?: MlsConference,
): GeneratedPhaseFixture {
  return makeFixture(matchday, home.teamId, away.teamId, phaseId, label, {
    countsForStandings: false,
    groupId: tieId,
    groupLabel: label,
    leaguePlayoff: {
      kind: "mls-playoff",
      stage,
      tieId,
      leg,
      homeSeed: home.seed,
      awaySeed: away.seed,
      // Wild Card y primera ronda: penaltis directos sin prórroga.
      // Semifinales/finales/MLS Cup: prórroga y penaltis.
      tiebreak:
        stage === "wildcard" || stage === "round-one" ? "penalties-no-extra-time" : "penalties",
      tournamentId: conference ?? "mls-cup",
    },
  });
}

function tieFixturesOf(fixtures: readonly PhaseFixtureLike[], tieId: string): PhaseFixtureLike[] {
  return fixtures
    .filter((fixture) => fixture.leaguePlayoff?.tieId === tieId)
    .slice()
    .sort((a, b) => (a.leaguePlayoff?.leg ?? 1) - (b.leaguePlayoff?.leg ?? 1));
}

function seriesWinnerSeeded(
  fixtures: readonly PhaseFixtureLike[],
  tieId: string,
): SeededTeam | null {
  const tie = tieFixturesOf(fixtures, tieId);
  const winnerId = resolveMlsSeriesWinner(tie);
  if (!winnerId) return null;
  const meta = tie[0].leaguePlayoff!;
  const seed = tie[0].homeId === winnerId ? meta.homeSeed : meta.awaySeed;
  // En la serie al mejor de 3 el local cambia por partido: la semilla del
  // ganador se busca en cualquier partido de la serie.
  for (const fixture of tie) {
    const fixtureMeta = fixture.leaguePlayoff!;
    if (fixture.homeId === winnerId) return { teamId: winnerId, seed: fixtureMeta.homeSeed };
    if (fixture.awayId === winnerId) return { teamId: winnerId, seed: fixtureMeta.awaySeed };
  }
  return { teamId: winnerId, seed };
}

/** Series de primera ronda por conferencia: [mejor, peor] con semilla. */
function roundOneSeries(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  conference: MlsConference,
): [SeededTeam, SeededTeam][] | null {
  const table = computeMlsStandings(fixtures, teamIds, conference);
  const seeded = (position: number): SeededTeam => ({
    teamId: table[position - 1].teamId,
    seed: position,
  });
  const wildcardWinner = seriesWinnerSeeded(fixtures, `mls-wildcard-${conference}`);
  if (!wildcardWinner) return null;
  return [
    [seeded(1), wildcardWinner],
    [seeded(2), seeded(7)],
    [seeded(3), seeded(6)],
    [seeded(4), seeded(5)],
  ];
}

/**
 * Fixtures de la siguiente fase de playoffs si la previa ya terminó; [] en
 * caso contrario. Idempotente. Cuadro fijo sin resiembra, como en la
 * realidad: semifinales 1/WC contra 4/5 y 2/7 contra 3/6.
 */
export function getNextMlsPhaseFixtures(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): GeneratedPhaseFixture[] {
  if (!hasMlsFixtures(fixtures)) return [];
  if (!isRegularComplete(fixtures)) return [];
  const conferences: MlsConference[] = ["east", "west"];

  // Wild Card: 8º contra 9º en casa del 8º, partido único.
  const wildcards = fixtures.filter((fixture) => fixture.phaseId === "mls-wildcard");
  if (wildcards.length === 0) {
    return conferences.map((conference) => {
      const table = computeMlsStandings(fixtures, teamIds, conference);
      return playoffFixture(
        35,
        "mls-wildcard",
        `Playoffs MLS · Wild Card · ${MLS_CONFERENCE_LABELS[conference]}`,
        "wildcard",
        `mls-wildcard-${conference}`,
        1,
        { teamId: table[7].teamId, seed: 8 },
        { teamId: table[8].teamId, seed: 9 },
        conference,
      );
    });
  }
  if (wildcards.some((fixture) => !fixture.result)) return [];

  // Primera ronda al mejor de 3: partidos 1 y 2 de golpe (localía del
  // mejor en el 1, del peor en el 2); el 3 solo si la serie va 1-1.
  const roundOne = fixtures.filter((fixture) => fixture.phaseId === "mls-round-one");
  if (roundOne.length === 0) {
    const generated: GeneratedPhaseFixture[] = [];
    for (const conference of conferences) {
      const series = roundOneSeries(fixtures, teamIds, conference);
      if (!series) return [];
      series.forEach(([better, worse], index) => {
        const tieId = `mls-round-one-${conference}-${index + 1}`;
        const label = `Playoffs MLS · Primera ronda (mejor de 3) · ${MLS_CONFERENCE_LABELS[conference]}`;
        generated.push(
          playoffFixture(
            36,
            "mls-round-one",
            label,
            "round-one",
            tieId,
            1,
            better,
            worse,
            conference,
          ),
          playoffFixture(
            37,
            "mls-round-one",
            label,
            "round-one",
            tieId,
            2,
            worse,
            better,
            conference,
          ),
        );
      });
    }
    return generated;
  }
  const roundOneTieIds = [...new Set(roundOne.map((fixture) => fixture.leaguePlayoff!.tieId))];
  const game3Fixtures: GeneratedPhaseFixture[] = [];
  for (const tieId of roundOneTieIds) {
    const tie = tieFixturesOf(fixtures, tieId);
    if (tie.some((fixture) => !fixture.result)) return [];
    if (resolveMlsSeriesWinner(tie)) continue;
    if (tie.length >= 3) return [];
    // Serie 1-1: tercer partido en casa del mejor clasificado.
    const conference = tieId.includes("-east-") ? "east" : "west";
    const seeds = new Map<string, number>();
    for (const fixture of tie) {
      seeds.set(fixture.homeId, fixture.leaguePlayoff!.homeSeed);
      seeds.set(fixture.awayId, fixture.leaguePlayoff!.awaySeed);
    }
    const [betterId, worseId] = [...seeds.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([teamId]) => teamId);
    game3Fixtures.push(
      playoffFixture(
        38,
        "mls-round-one",
        `Playoffs MLS · Primera ronda (mejor de 3) · ${MLS_CONFERENCE_LABELS[conference]}`,
        "round-one",
        tieId,
        3,
        { teamId: betterId, seed: seeds.get(betterId)! },
        { teamId: worseId, seed: seeds.get(worseId)! },
        conference,
      ),
    );
  }
  if (game3Fixtures.length > 0) return game3Fixtures;

  // Semifinales de conferencia a partido único en casa del mejor.
  const semifinals = fixtures.filter((fixture) => fixture.phaseId === "mls-conference-semifinal");
  if (semifinals.length === 0) {
    const generated: GeneratedPhaseFixture[] = [];
    for (const conference of conferences) {
      const winners = [1, 2, 3, 4].map((index) =>
        seriesWinnerSeeded(fixtures, `mls-round-one-${conference}-${index}`),
      );
      if (winners.some((winner) => !winner)) return [];
      const pairings: [SeededTeam, SeededTeam][] = [
        [winners[0]!, winners[3]!],
        [winners[1]!, winners[2]!],
      ];
      pairings.forEach(([x, y], index) => {
        const home = x.seed <= y.seed ? x : y;
        const away = home === x ? y : x;
        generated.push(
          playoffFixture(
            39,
            "mls-conference-semifinal",
            `Playoffs MLS · Semifinal de conferencia · ${MLS_CONFERENCE_LABELS[conference]}`,
            "conference-semifinal",
            `mls-conference-semifinal-${conference}-${index + 1}`,
            1,
            home,
            away,
            conference,
          ),
        );
      });
    }
    return generated;
  }
  if (semifinals.some((fixture) => !fixture.result)) return [];

  // Finales de conferencia a partido único en casa del mejor.
  const conferenceFinals = fixtures.filter((fixture) => fixture.phaseId === "mls-conference-final");
  if (conferenceFinals.length === 0) {
    return conferences.map((conference) => {
      const winners = [1, 2].map((index) =>
        seriesWinnerSeeded(fixtures, `mls-conference-semifinal-${conference}-${index}`),
      );
      const [x, y] = winners as [SeededTeam, SeededTeam];
      const home = x.seed <= y.seed ? x : y;
      const away = home === x ? y : x;
      return playoffFixture(
        40,
        "mls-conference-final",
        `Playoffs MLS · Final de conferencia · ${MLS_CONFERENCE_LABELS[conference]}`,
        "conference-final",
        `mls-conference-final-${conference}`,
        1,
        home,
        away,
        conference,
      );
    });
  }
  if (conferenceFinals.some((fixture) => !fixture.result)) return [];

  // MLS Cup: partido único en casa del finalista con mejor temporada
  // regular (posición en la tabla general, no semilla de conferencia).
  const cup = fixtures.filter((fixture) => fixture.phaseId === "mls-cup");
  if (cup.length === 0) {
    const overall = computeMlsStandings(fixtures, teamIds, "overall");
    const overallPosition = (teamId: string) =>
      overall.find((row) => row.teamId === teamId)?.position ?? 99;
    const finalists = conferences.map((conference) => {
      const winner = seriesWinnerSeeded(fixtures, `mls-conference-final-${conference}`)!;
      return { teamId: winner.teamId, seed: overallPosition(winner.teamId) };
    });
    const [x, y] = finalists;
    const home = x.seed <= y.seed ? x : y;
    const away = home === x ? y : x;
    return [playoffFixture(41, "mls-cup", "MLS Cup · Final", "mls-cup", "mls-cup", 1, home, away)];
  }
  return [];
}

export function isMlsSeasonComplete(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): boolean {
  if (!hasMlsFixtures(fixtures)) return false;
  if (fixtures.some((fixture) => !fixture.result)) return false;
  return (
    getNextMlsPhaseFixtures(fixtures, teamIds).length === 0 &&
    getMlsChampions(fixtures, teamIds).every((champion) => champion.complete)
  );
}

/**
 * Cascada Concacaf documentada (sin competición jugable en la app):
 * MLS Cup, Supporters' Shield, ganadores de conferencia y tabla general.
 */
export function mlsConcacafMeritOrder(input: {
  mlsCupChampionId: string | null;
  shieldChampionId: string | null;
  eastWinnerId: string | null;
  westWinnerId: string | null;
  overallTeamIds: readonly string[];
}): string[] {
  const order: string[] = [];
  const push = (teamId: string | null | undefined) => {
    if (teamId && !order.includes(teamId)) order.push(teamId);
  };
  push(input.mlsCupChampionId);
  push(input.shieldChampionId);
  push(input.eastWinnerId);
  push(input.westWinnerId);
  for (const teamId of input.overallTeamIds) push(teamId);
  return order;
}

/** Pestañas de clasificación MLS: Este, Oeste y general/Shield. */
export function getMlsPhaseTables(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): LeaguePhaseTable[] {
  const champions = getMlsChampions(fixtures, teamIds);
  const shieldChampionId = champions[0].championId;
  const cupChampionId = champions[1].championId;
  return [
    {
      id: "conference-east",
      label: "Conferencia Este",
      kind: "group",
      rows: computeMlsStandings(fixtures, teamIds, "east"),
      note: "34 partidos: 28 de conferencia a doble vuelta y 6 contra el Oeste. Los siete primeros van directos a la primera ronda (mejor de 3); 8º y 9º juegan el Wild Card.",
    },
    {
      id: "conference-west",
      label: "Conferencia Oeste",
      kind: "group",
      rows: computeMlsStandings(fixtures, teamIds, "west"),
      note: "34 partidos: 28 de conferencia a doble vuelta y 6 contra el Este. Los siete primeros van directos a la primera ronda (mejor de 3); 8º y 9º juegan el Wild Card.",
    },
    {
      id: "overall",
      label: "General · Supporters' Shield",
      kind: "final",
      rows: computeMlsStandings(fixtures, teamIds, "overall"),
      championId: shieldChampionId,
      note: cupChampionId
        ? "El primero de la tabla general gana el Supporters' Shield; el campeón de liga es el de la MLS Cup. Sin descenso. La Concacaf no se simula en la app: la cascada documentada es MLS Cup, Shield, ganadores de conferencia y tabla general."
        : "El primero de la tabla general gana el Supporters' Shield, título separado de la MLS Cup (campeón de playoffs). Sin descenso. Desempate MLS: victorias, diferencia de goles, goles a favor y registros fuera/casa.",
    },
  ];
}
