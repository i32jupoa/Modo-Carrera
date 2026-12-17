/**
 * Núcleo puro de clasificación europea y coeficientes de asociaciones.
 * No importa React, el store ni APIs del navegador; recibe datos planos para
 * poder testearlo headless y reutilizarlo durante la transición de temporada.
 *
 * Acceso real UEFA 2026/27 adaptado a las 24 asociaciones jugables y a una
 * única ronda clasificatoria jugable por competición (la ronda final tipo
 * play-off). Las rondas previas Q1/Q2/Q3 no se modelan como eliminatorias
 * separadas: los clubes que en la realidad caerían en esas rondas entran en
 * la app directamente en su destino paracaídas (p. ej. el campeón de la
 * asociación 20 entra en el clasificatorio de Europa League, que es donde
 * caería si pierde la Q2 de Champions). Quién entra directo a fase liga y
 * quién juega previa sí sigue la lista de acceso real:
 *
 * - Champions fase liga: 25 directos de liga (campeones 1-10, subcampeones
 *   1-6, terceros 1-5, cuartos 1-4) + campeón UCL + campeón UEL + 2 EPS = 29
 *   directos y 7 ganadores de 14 en la ronda clasificatoria.
 * - Europa League fase liga: campeón de copa 1-7 y 5º de liga 1-5 directos
 *   (12) + campeón UECL = 13 directos, 7 perdedores de la previa UCL y 16
 *   ganadores de 32 en la ronda clasificatoria.
 * - Conference League: nadie directo. 16 perdedores de la previa UEL y 20
 *   ganadores de 40 en la ronda clasificatoria.
 *
 * EPS (European Performance Spots): plaza extra de fase liga de Champions
 * para las 2 asociaciones con mejor coeficiente de la temporada anterior.
 * Es independiente del ranking quinquenal: el 5º de Inglaterra/España solo
 * va a Champions directa si su asociación gana un EPS esa temporada.
 */
export type EuropeanAssociation = {
  id: string;
  name: string;
  topLeagueId: string;
};

export type EuropeanClub = {
  id: string;
  name: string;
  leagueId: string;
  associationId: string | null;
  strength: number;
};

export type EuropeanStanding = {
  teamId: string;
  position?: number;
  points?: number;
  gd?: number;
  gf?: number;
  won?: number;
  played?: number;
};

export type EuropeanCoefficientSeason = {
  seasonStartYear: number;
  pointsByAssociation: Record<string, number>;
  /** 2 = escala con bonus tipo Anexo D UEFA (desde el arreglo de acceso). */
  scaleVersion?: number;
};

export type EuropeanQualificationInput = {
  seasonStartYear: number;
  associations: readonly EuropeanAssociation[];
  clubs: readonly EuropeanClub[];
  standings?: Readonly<Record<string, readonly EuropeanStanding[] | undefined>>;
  cupWinnersByAssociation?: Readonly<Record<string, string | null | undefined>>;
  /** Ganador del playoff europeo doméstico (Austria/Dinamarca/Rumanía/Grecia/Países Bajos): se queda la última plaza de su asociación. */
  europeanPlayoffWinnersByAssociation?: Readonly<Record<string, string | null | undefined>>;
  champions?: { ucl?: string | null; uel?: string | null; uecl?: string | null };
  coefficientHistory?: readonly EuropeanCoefficientSeason[];
  /**
   * Asociaciones con EPS para esta clasificación. Si se omite, se derivan
   * del coeficiente de `seasonStartYear` en el historial (la temporada que
   * acaba de terminar al preparar la siguiente). `[]` = sin EPS conocidos
   * (proyección de tabla antes de jugarse Europa).
   */
  epsAssociationIds?: readonly string[];
  /**
   * Proyección de tabla durante la temporada: sin EPS/campeones conocidos
   * no se rebalancean los pools a 29/13/0 directos (eso promocionaría a
   * campeones de previa a directos en las zonas). Los entrantes son el
   * acceso base + EPS proyectados; las listas finales se completan a 36
   * solo como relleno defensivo.
   */
  projected?: boolean;
  results?: Readonly<Record<"ucl" | "uel" | "uecl", readonly EuropeanFixtureResult[] | undefined>>;
  participants?: Readonly<Record<"ucl" | "uel" | "uecl", readonly string[] | undefined>>;
};

export type EuropeanFixtureResult = {
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
  result?: unknown;
};

export type EuropeanEntrantSource =
  "league" | "cup" | "eps" | "titleholder" | "playoff" | "reserve";

export type EuropeanEntrant = {
  teamId: string;
  associationId: string;
  competition: "ucl" | "uel" | "uecl";
  entry: "direct" | "qualifying";
  /** Posición liguera real del club (99 si entra por copa desde otra división). */
  meritPosition: number;
  source?: EuropeanEntrantSource;
};

export type EuropeanQualifyingTie = {
  competition: "ucl" | "uel" | "uecl";
  round: string;
  homeId: string;
  awayId: string;
  leg1: [number, number];
  leg2: [number, number];
  winnerId: string;
  loserDestination: "uel" | "uecl" | "out";
};

export type EuropeanQualification = {
  seasonStartYear: number;
  ucl: string[];
  uel: string[];
  uecl: string[];
  associationRanking: string[];
  associationScores: Record<string, number>;
  entrants?: EuropeanEntrant[];
  qualifying?: EuropeanQualifyingTie[];
  /** Asociaciones que recibieron plaza EPS en esta clasificación. */
  epsAssociationIds?: string[];
  /** Versión de la lista de acceso con la que se calculó el snapshot. */
  accessVersion?: number;
};

export type EuropeanCoefficientCalculation = {
  seasonStartYear: number;
  pointsByAssociation: Record<string, number>;
  completedMatches: number;
  scaleVersion: number;
};

/** Versión de la lista de acceso; snapshots antiguos sin ella se migran. */
export const EUROPEAN_ACCESS_VERSION = 2;

/** Tamaños reales de la ronda final: directos + entrantes en previa. */
export const EUROPEAN_POOL_TARGETS: Record<
  "ucl" | "uel" | "uecl",
  { direct: number; qualifying: number }
> = {
  ucl: { direct: 29, qualifying: 14 },
  uel: { direct: 13, qualifying: 32 },
  uecl: { direct: 0, qualifying: 40 },
};

function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    output.push(value);
  }
  return output;
}

function clubStrength(club: EuropeanClub | undefined): number {
  return club && Number.isFinite(club.strength) ? club.strength : 0;
}

function rowsForAssociation(
  association: EuropeanAssociation,
  input: EuropeanQualificationInput,
  clubsById: ReadonlyMap<string, EuropeanClub>,
): EuropeanClub[] {
  const leagueClubs = input.clubs.filter(
    (club) => club.associationId === association.id && club.leagueId === association.topLeagueId,
  );
  const validIds = new Set(leagueClubs.map((club) => club.id));
  const rows = (input.standings?.[association.topLeagueId] ?? []).filter((row) =>
    validIds.has(row.teamId),
  );
  const rowRank = new Map(rows.map((row, index) => [row.teamId, { row, index }] as const));
  return leagueClubs
    .slice()
    .sort((a, b) => {
      const ar = rowRank.get(a.id);
      const br = rowRank.get(b.id);
      if (ar && br) {
        if (
          ar.row.position != null &&
          br.row.position != null &&
          ar.row.position !== br.row.position
        ) {
          return ar.row.position - br.row.position;
        }
        const ap = Number(ar.row.points ?? 0);
        const bp = Number(br.row.points ?? 0);
        if (ap !== bp) return bp - ap;
        const agd = Number(ar.row.gd ?? 0);
        const bgd = Number(br.row.gd ?? 0);
        if (agd !== bgd) return bgd - agd;
        const agf = Number(ar.row.gf ?? 0);
        const bgf = Number(br.row.gf ?? 0);
        if (agf !== bgf) return bgf - agf;
        const aw = Number(ar.row.won ?? 0);
        const bw = Number(br.row.won ?? 0);
        if (aw !== bw) return bw - aw;
        return ar.index - br.index;
      }
      if (ar) return -1;
      if (br) return 1;
      return clubStrength(b) - clubStrength(a) || a.id.localeCompare(b.id);
    })
    .filter((club) => clubsById.has(club.id));
}

function baselineAssociationScore(
  association: EuropeanAssociation,
  input: EuropeanQualificationInput,
): number {
  const clubs = input.clubs
    .filter(
      (club) => club.associationId === association.id && club.leagueId === association.topLeagueId,
    )
    .slice()
    .sort((a, b) => clubStrength(b) - clubStrength(a))
    .slice(0, 5);
  if (clubs.length === 0) return 0;
  return clubs.reduce((sum, club) => sum + clubStrength(club), 0) / clubs.length / 30;
}

/**
 * Ranking de asociaciones tipo UEFA: suma de los coeficientes de las
 * últimas cinco temporadas. El historial de una partida nueva viene
 * sembrado con la base quinquenal real (ver europeanQualification.ts), así
 * que una sola temporada simulada mala no hunde a una asociación grande:
 * solo un desplome sostenido de varias temporadas mueve el ranking.
 */
export function rankEuropeanAssociations(input: EuropeanQualificationInput): {
  ranking: string[];
  scores: Record<string, number>;
} {
  const history = (input.coefficientHistory ?? [])
    .slice()
    .sort((a, b) => a.seasonStartYear - b.seasonStartYear)
    .slice(-5);
  const scores: Record<string, number> = {};
  const baselines: Record<string, number> = {};
  for (const association of input.associations) {
    baselines[association.id] = baselineAssociationScore(association, input);
    if (history.length === 0) {
      scores[association.id] = baselines[association.id] * 5;
      continue;
    }
    scores[association.id] = history.reduce(
      (sum, season) => sum + Math.max(0, Number(season.pointsByAssociation[association.id] ?? 0)),
      0,
    );
  }
  const ranking = input.associations
    .slice()
    .sort(
      (a, b) =>
        (scores[b.id] ?? 0) - (scores[a.id] ?? 0) ||
        (baselines[b.id] ?? 0) - (baselines[a.id] ?? 0) ||
        a.id.localeCompare(b.id),
    )
    .map((association) => association.id);
  return { ranking, scores };
}

/** Las 2 asociaciones con mejor coeficiente de una temporada (EPS). */
export function europeanPerformanceSpotAssociations(
  pointsByAssociation: Record<string, number>,
  ranking: readonly string[],
): string[] {
  return ranking
    .filter((id) => Number(pointsByAssociation[id] ?? 0) > 0)
    .slice()
    .sort(
      (a, b) =>
        Number(pointsByAssociation[b] ?? 0) - Number(pointsByAssociation[a] ?? 0) ||
        ranking.indexOf(a) - ranking.indexOf(b),
    )
    .slice(0, 2);
}

function resolveEpsAssociationIds(
  input: EuropeanQualificationInput,
  ranking: readonly string[],
): string[] {
  if (input.epsAssociationIds) {
    return unique(input.epsAssociationIds.filter((id) => ranking.includes(id))).slice(0, 2);
  }
  const season = (input.coefficientHistory ?? []).find(
    (item) => item.seasonStartYear === input.seasonStartYear,
  );
  if (!season) return [];
  return europeanPerformanceSpotAssociations(season.pointsByAssociation, ranking);
}

/**
 * Coeficiente de asociación de una temporada, aproximación al Anexo D UEFA:
 * 2 puntos por victoria y 1 por empate, bonus por club en fase liga
 * (Champions 4, Europa 2, Conference 1), dividido entre los clubes que
 * representaron a la asociación y escalado a la magnitud real UEFA
 * (una buena temporada española ronda 19-22; una mala, 12-14).
 */
export function calculateEuropeanAssociationCoefficient(
  input: EuropeanQualificationInput,
): EuropeanCoefficientCalculation {
  const pointsByAssociation: Record<string, number> = Object.fromEntries(
    input.associations.map((association) => [association.id, 0]),
  );
  const clubIdsByAssociation: Record<string, Set<string>> = Object.fromEntries(
    input.associations.map((association) => [association.id, new Set<string>()]),
  );
  const clubById = new Map(input.clubs.map((club) => [club.id, club] as const));
  const leaguePhaseBonus = { ucl: 4, uel: 2, uecl: 1 } as const;
  let completedMatches = 0;

  for (const competition of ["ucl", "uel", "uecl"] as const) {
    const participatingIds = unique([
      ...(input.participants?.[competition] ?? []),
      ...(input.results?.[competition] ?? []).flatMap((fixture) => [
        fixture.homeId,
        fixture.awayId,
      ]),
    ]);
    for (const teamId of participatingIds) {
      const associationId = clubById.get(teamId)?.associationId;
      if (associationId && clubIdsByAssociation[associationId])
        clubIdsByAssociation[associationId].add(teamId);
    }
    for (const teamId of unique(input.participants?.[competition] ?? [])) {
      const associationId = clubById.get(teamId)?.associationId;
      if (associationId && pointsByAssociation[associationId] !== undefined)
        pointsByAssociation[associationId] += leaguePhaseBonus[competition];
    }

    for (const fixture of input.results?.[competition] ?? []) {
      if (!fixture || !fixture.homeId || !fixture.awayId) continue;
      if (!Number.isFinite(fixture.homeGoals) || !Number.isFinite(fixture.awayGoals)) continue;
      completedMatches += 1;
      const homeAssociation = clubById.get(fixture.homeId)?.associationId;
      const awayAssociation = clubById.get(fixture.awayId)?.associationId;
      if (fixture.homeGoals > fixture.awayGoals) {
        if (homeAssociation && pointsByAssociation[homeAssociation] !== undefined)
          pointsByAssociation[homeAssociation] += 2;
      } else if (fixture.homeGoals < fixture.awayGoals) {
        if (awayAssociation && pointsByAssociation[awayAssociation] !== undefined)
          pointsByAssociation[awayAssociation] += 2;
      } else {
        if (homeAssociation && pointsByAssociation[homeAssociation] !== undefined)
          pointsByAssociation[homeAssociation] += 1;
        if (awayAssociation && pointsByAssociation[awayAssociation] !== undefined)
          pointsByAssociation[awayAssociation] += 1;
      }
    }
  }

  for (const association of input.associations) {
    const count = clubIdsByAssociation[association.id]?.size ?? 0;
    pointsByAssociation[association.id] =
      count > 0 ? (pointsByAssociation[association.id] / count) * 1.25 : 0;
    pointsByAssociation[association.id] =
      Math.round(pointsByAssociation[association.id] * 1000) / 1000;
  }

  return {
    seasonStartYear: input.seasonStartYear,
    pointsByAssociation,
    completedMatches,
    scaleVersion: 2,
  };
}

export function appendEuropeanCoefficientSeason(
  history: readonly EuropeanCoefficientSeason[] | undefined,
  season: EuropeanCoefficientSeason,
): EuropeanCoefficientSeason[] {
  const deduped = new Map<number, EuropeanCoefficientSeason>();
  for (const item of history ?? []) deduped.set(item.seasonStartYear, item);
  if (!deduped.has(season.seasonStartYear)) deduped.set(season.seasonStartYear, season);
  return [...deduped.values()]
    .sort((a, b) => a.seasonStartYear - b.seasonStartYear)
    .slice(-5)
    .map((item) => ({
      seasonStartYear: item.seasonStartYear,
      pointsByAssociation: { ...item.pointsByAssociation },
      ...(item.scaleVersion ? { scaleVersion: item.scaleVersion } : {}),
    }));
}

export type EuropeanAccessSlot = {
  competition: "ucl" | "uel" | "uecl";
  entry: "direct" | "qualifying";
  source: "league" | "cup" | "eps";
};

const slot = (
  competition: EuropeanAccessSlot["competition"],
  entry: EuropeanAccessSlot["entry"],
  source: EuropeanAccessSlot["source"] = "league",
): EuropeanAccessSlot => ({ competition, entry, source });
const repeat = (item: EuropeanAccessSlot, count: number): EuropeanAccessSlot[] =>
  Array.from({ length: count }, () => ({ ...item }));

/**
 * Plazas de una asociación según su rango (1 = mejor) en el ranking
 * quinquenal, en orden de mérito. La plaza de copa va en su sitio real:
 * si el campeón de copa ya está clasificado por liga a algo igual o mejor,
 * la plaza corre al siguiente clasificado liguero; si está fuera de zona
 * europea, entra él y la plaza liguera inferior corre hacia arriba (el
 * subcampeón de copa nunca hereda nada).
 *
 * Con EPS se inserta una plaza extra de Champions directa tras las plazas
 * directas de liga: el cupo total crece en 1 y las plazas inferiores
 * corren un puesto liguero (España con EPS: 1º-5º Champions directa,
 * copa y 6º a Europa directa, 7º a previa de Conference).
 */
export function europeanAccessSlotsForRank(rank: number, eps = false): EuropeanAccessSlot[] {
  const epsSlot = eps ? [slot("ucl", "direct", "eps")] : [];
  if (rank <= 4) {
    // Inglaterra/Italia/España/Alemania: 1º-4º Champions directa, copa y
    // 5º Europa directa, 6º previa Conference. Nadie en previa Champions.
    return [
      ...repeat(slot("ucl", "direct"), 4),
      ...epsSlot,
      slot("uel", "direct", "cup"),
      slot("uel", "direct"),
      slot("uecl", "qualifying"),
    ];
  }
  if (rank === 5) {
    // Francia: 1º-3º Champions directa, 4º previa Champions, copa y 5º
    // Europa directa, 6º/7º previa Conference.
    return [
      ...repeat(slot("ucl", "direct"), 3),
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "direct", "cup"),
      slot("uel", "direct"),
      slot("uecl", "qualifying"),
    ];
  }
  if (rank === 6) {
    // Países Bajos: 1º-2º Champions directa, 3º previa Champions, copa
    // Europa directa, 4º previa Europa, playoff 5º-8º previa Conference.
    return [
      ...repeat(slot("ucl", "direct"), 2),
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "direct", "cup"),
      slot("uel", "qualifying"),
      slot("uecl", "qualifying"),
    ];
  }
  if (rank === 7) {
    // Portugal: campeón Champions directa, subcampeón previa Champions,
    // copa Europa directa, 3º previa Europa, 4º previa Conference.
    return [
      slot("ucl", "direct"),
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "direct", "cup"),
      slot("uel", "qualifying"),
      slot("uecl", "qualifying"),
    ];
  }
  if (rank <= 10) {
    // Bélgica/Chequia/Turquía: campeón Champions directa, subcampeón
    // previa Champions, copa y 3º previa Europa, 4º/5º previa Conference.
    return [
      slot("ucl", "direct"),
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "qualifying", "cup"),
      slot("uel", "qualifying"),
      slot("uecl", "qualifying"),
    ];
  }
  if (rank <= 12) {
    // Noruega/Grecia: campeón previa Champions (play-off), subcampeón
    // paracaídas a previa Europa, copa y 3º previa Europa, 4º Conference.
    return [
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "qualifying"),
      slot("uel", "qualifying", "cup"),
      slot("uel", "qualifying"),
      slot("uecl", "qualifying"),
    ];
  }
  if (rank <= 15) {
    // Austria/Escocia/Polonia: campeón previa Champions, subcampeón
    // paracaídas a previa Europa, copa previa Europa, 2 Conference.
    return [
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "qualifying"),
      slot("uel", "qualifying", "cup"),
      ...repeat(slot("uecl", "qualifying"), 2),
    ];
  }
  if (rank <= 18) {
    // Dinamarca/Suiza/Chipre: campeón previa Champions, copa previa
    // Europa, 2 previa Conference.
    return [
      ...epsSlot,
      slot("ucl", "qualifying"),
      slot("uel", "qualifying", "cup"),
      ...repeat(slot("uecl", "qualifying"), 2),
    ];
  }
  if (rank <= 21) {
    // Suecia/Croacia/Ucrania: el campeón caería de la Q2 de Champions a
    // la previa de Europa (paracaídas), copa previa Europa, 2 Conference.
    return [
      ...epsSlot,
      slot("uel", "qualifying"),
      slot("uel", "qualifying", "cup"),
      ...repeat(slot("uecl", "qualifying"), 2),
    ];
  }
  // Hungría/Rumanía/Irlanda (y rangos inferiores si hubiera más
  // asociaciones): copa previa Europa y 3 previa Conference, incluido el
  // campeón, que caería de la Q1 de Champions a la previa de Conference.
  return [...epsSlot, slot("uel", "qualifying", "cup"), ...repeat(slot("uecl", "qualifying"), 3)];
}

/**
 * Conteos por rango sin EPS: [UCL directo, UCL previa, UEL directo,
 * UEL previa, UECL directo, UECL previa]. Conference nunca tiene directos.
 * Totales base (24 asociaciones): UCL 25+14, UEL 12+32, UECL 0+39; los
 * EPS, los campeones continentales y un reserva de Conference completan
 * los pools reales 29+14 / 13+32 / 0+40.
 */
export const EUROPEAN_ACCESS_LIST: Array<[number, number, number, number, number, number]> =
  Array.from({ length: 24 }, (_, index) => {
    const counts: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
    const order = [
      ["ucl", "direct"],
      ["ucl", "qualifying"],
      ["uel", "direct"],
      ["uel", "qualifying"],
      ["uecl", "direct"],
      ["uecl", "qualifying"],
    ] as const;
    for (const item of europeanAccessSlotsForRank(index + 1)) {
      const at = order.findIndex(
        ([competition, entry]) => competition === item.competition && entry === item.entry,
      );
      if (at >= 0) counts[at] += 1;
    }
    return counts;
  });

function seededUnit(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

function simulateQualifyingTies(
  competition: "ucl" | "uel" | "uecl",
  pool: string[],
  clubsById: ReadonlyMap<string, EuropeanClub>,
  seasonStartYear: number,
  loserDestination: "uel" | "uecl" | "out",
): { winners: string[]; losers: string[]; ties: EuropeanQualifyingTie[] } {
  const seeded = [...pool].sort(
    (a, b) => clubStrength(clubsById.get(b)) - clubStrength(clubsById.get(a)) || a.localeCompare(b),
  );
  const ties: EuropeanQualifyingTie[] = [];
  const winners: string[] = [];
  const losers: string[] = [];
  const goals = (seed: string, attack: number, defence: number, home: boolean) => {
    const xg = Math.max(0.2, 1.3 + (attack - defence) * 0.02 + (home ? 0.3 : 0));
    const roll = seededUnit(seed);
    const p0 = Math.exp(-xg);
    if (roll < p0) return 0;
    if (roll < p0 * (1 + xg)) return 1;
    if (roll < p0 * (1 + xg + (xg * xg) / 2)) return 2;
    if (roll < p0 * (1 + xg + (xg * xg) / 2 + xg ** 3 / 6)) return 3;
    return 4;
  };
  for (let i = 0; i < Math.floor(seeded.length / 2); i++) {
    const homeId = seeded[i];
    const awayId = seeded[seeded.length - 1 - i];
    const homeStrength = clubStrength(clubsById.get(homeId));
    const awayStrength = clubStrength(clubsById.get(awayId));
    const leg1: [number, number] = [
      goals(`${seasonStartYear}-${competition}-q${i}-l1h`, homeStrength, awayStrength, true),
      goals(`${seasonStartYear}-${competition}-q${i}-l1a`, awayStrength, homeStrength, false),
    ];
    const leg2: [number, number] = [
      goals(`${seasonStartYear}-${competition}-q${i}-l2h`, awayStrength, homeStrength, true),
      goals(`${seasonStartYear}-${competition}-q${i}-l2a`, homeStrength, awayStrength, false),
    ];
    const aggHome = leg1[0] + leg2[1];
    const aggAway = leg1[1] + leg2[0];
    let winnerId: string;
    if (aggHome !== aggAway) winnerId = aggHome > aggAway ? homeId : awayId;
    else {
      winnerId =
        seededUnit(`${seasonStartYear}-${competition}-q${i}-pens`) < 0.55 ? homeId : awayId;
    }
    const loserId = winnerId === homeId ? awayId : homeId;
    winners.push(winnerId);
    losers.push(loserId);
    ties.push({
      competition,
      round: "Playoff clasificatorio",
      homeId,
      awayId,
      leg1,
      leg2,
      winnerId,
      loserDestination,
    });
  }
  if (seeded.length % 2 === 1) {
    winners.push(seeded[Math.floor(seeded.length / 2)]);
  }
  return { winners, losers, ties };
}

export function calculateEuropeanQualification(
  input: EuropeanQualificationInput,
): EuropeanQualification {
  const clubsById = new Map(input.clubs.map((club) => [club.id, club] as const));
  const { ranking, scores } = rankEuropeanAssociations(input);
  const rankIndex = new Map(ranking.map((id, index) => [id, index] as const));
  const epsAssociationIds = resolveEpsAssociationIds(input, ranking);
  const candidatesByAssociation = new Map<string, EuropeanClub[]>();
  for (const association of input.associations) {
    candidatesByAssociation.set(association.id, rowsForAssociation(association, input, clubsById));
  }
  const meritPositionOf = (associationId: string, teamId: string): number => {
    const index = (candidatesByAssociation.get(associationId) ?? []).findIndex(
      (club) => club.id === teamId,
    );
    return index >= 0 ? index + 1 : 99;
  };

  const entrants: EuropeanEntrant[] = [];
  const used = new Set<string>();

  ranking.forEach((associationId, index) => {
    const slots = europeanAccessSlotsForRank(index + 1, epsAssociationIds.includes(associationId));
    const merit = candidatesByAssociation.get(associationId) ?? [];
    const cupWinner = input.cupWinnersByAssociation?.[associationId];
    const validCupWinner = cupWinner && clubsById.has(cupWinner) ? cupWinner : null;
    let cursor = 0;
    const nextMeritClub = (): EuropeanClub | null => {
      while (cursor < merit.length && used.has(merit[cursor].id)) cursor += 1;
      return cursor < merit.length ? merit[cursor++] : null;
    };
    const associationEntrants: EuropeanEntrant[] = [];
    for (const accessSlot of slots) {
      let teamId: string | null = null;
      if (accessSlot.source === "cup" && validCupWinner && !used.has(validCupWinner)) {
        // Campeón de copa fuera de las plazas ya asignadas por liga: la
        // plaza de copa es suya aunque su puesto liguero sea bajo.
        teamId = validCupWinner;
      } else {
        // Plaza de liga, EPS, o plaza de copa que corre al siguiente
        // clasificado liguero porque el campeón de copa ya tiene plaza
        // igual o mejor por liga.
        teamId = nextMeritClub()?.id ?? null;
      }
      if (!teamId || used.has(teamId)) continue;
      used.add(teamId);
      associationEntrants.push({
        teamId,
        associationId,
        competition: accessSlot.competition,
        entry: accessSlot.entry,
        meritPosition: meritPositionOf(associationId, teamId),
        source: accessSlot.source,
      });
    }
    // Playoff europeo doméstico: el ganador se queda la última plaza de la
    // asociación, salvo que ya tenga una plaza igual o mejor por liga/copa.
    const playoffWinner = input.europeanPlayoffWinnersByAssociation?.[associationId];
    if (playoffWinner && clubsById.has(playoffWinner) && associationEntrants.length > 0) {
      const existing = associationEntrants.find((e) => e.teamId === playoffWinner);
      const lastSlot = associationEntrants[associationEntrants.length - 1];
      if (!existing && lastSlot.teamId !== playoffWinner) {
        used.delete(lastSlot.teamId);
        lastSlot.teamId = playoffWinner;
        lastSlot.meritPosition = meritPositionOf(associationId, playoffWinner);
        lastSlot.source = "playoff";
        used.add(playoffWinner);
      }
    }
    entrants.push(...associationEntrants);
  });

  const strengthOf = (teamId: string) => clubStrength(clubsById.get(teamId));
  const poolOf = (competition: "ucl" | "uel" | "uecl", entry: "direct" | "qualifying") =>
    entrants.filter((e) => e.competition === competition && e.entry === entry);

  /** Rellena una plaza vacante con el siguiente club liguero de la asociación. */
  const backfillSlot = (vacated: EuropeanEntrant) => {
    const merit = candidatesByAssociation.get(vacated.associationId) ?? [];
    const club = merit.find((candidate) => !used.has(candidate.id));
    if (!club) return;
    used.add(club.id);
    entrants.push({
      teamId: club.id,
      associationId: vacated.associationId,
      competition: vacated.competition,
      entry: vacated.entry,
      meritPosition: meritPositionOf(vacated.associationId, club.id),
      source: "league",
    });
  };

  /**
   * Rebalanceo UEFA cuando el campeón ya está clasificado: su plaza directa
   * pasa al club de la previa con mejor coeficiente (aproximado por fuerza;
   * para el campeón UCL, entre campeones de liga; para el campeón UEL,
   * entre no campeones de la ruta liga; para el campeón UECL, entre
   * campeones de copa de la previa UEL).
   */
  const promoteBestQualifying = (
    competition: "ucl" | "uel",
    holder: "ucl" | "uel" | "uecl",
  ): boolean => {
    const candidates = poolOf(competition, "qualifying").slice();
    if (candidates.length === 0) return false;
    const preference = (entrant: EuropeanEntrant): number => {
      if (holder === "ucl") return entrant.meritPosition === 1 ? 0 : 1;
      if (holder === "uel") return entrant.meritPosition === 1 ? 1 : 0;
      return entrant.source === "cup" ? 0 : 1;
    };
    candidates.sort(
      (a, b) =>
        preference(a) - preference(b) ||
        strengthOf(b.teamId) - strengthOf(a.teamId) ||
        a.teamId.localeCompare(b.teamId),
    );
    candidates[0].entry = "direct";
    return true;
  };

  /**
   * Campeones continentales: UCL y UEL defienden plaza directa en
   * Champions; el de Conference, directa en Europa League. Nunca desplazan
   * a un directo a la previa: si no estaban clasificados, su plaza es
   * extra (su asociación suma un club y las plazas inferiores corren); si
   * ya estaban, la plaza se rebalancea al mejor club de la previa.
   */
  const applyTitleholder = (
    teamId: string | null | undefined,
    competition: "ucl" | "uel",
    holder: "ucl" | "uel" | "uecl",
  ) => {
    if (!teamId || !clubsById.has(teamId)) return;
    const existing = entrants.find((e) => e.teamId === teamId);
    if (existing && existing.competition === competition && existing.entry === "direct") {
      promoteBestQualifying(competition, holder);
      return;
    }
    if (existing && competition === "uel" && existing.competition === "ucl") {
      // El campeón de Conference ya está en Champions: su plaza de Europa
      // se rebalancea al mejor club de la previa de Europa.
      promoteBestQualifying("uel", holder);
      return;
    }
    const club = clubsById.get(teamId)!;
    const associationId = club.associationId ?? existing?.associationId ?? "titleholder";
    if (existing) {
      const vacated = { ...existing };
      existing.competition = competition;
      existing.entry = "direct";
      existing.associationId = associationId;
      existing.meritPosition = meritPositionOf(associationId, teamId);
      existing.source = "titleholder";
      backfillSlot(vacated);
    } else {
      used.add(teamId);
      entrants.push({
        teamId,
        associationId,
        competition,
        entry: "direct",
        meritPosition: meritPositionOf(associationId, teamId),
        source: "titleholder",
      });
    }
  };
  applyTitleholder(input.champions?.ucl, "ucl", "ucl");
  applyTitleholder(input.champions?.uel, "ucl", "uel");
  applyTitleholder(input.champions?.uecl, "uel", "uecl");

  // Normalización de pools a los tamaños reales de la ronda final. Con 24
  // asociaciones y EPS/campeones solo falta un reserva de Conference (la
  // app no tiene las asociaciones 18/22/27... que rellenan la previa real);
  // el resto de ajustes cubre campeones ya clasificados (la previa se
  // rellena subiendo al campeón paracaídas siguiente), campeones ausentes
  // en saves antiguos y asociaciones ausentes o de más. Nunca se degrada
  // a un directo de una asociación grande a la previa para cuadrar.
  const entrantCountByAssociation = () => {
    const counts = new Map<string, number>();
    for (const entrant of entrants)
      counts.set(entrant.associationId, (counts.get(entrant.associationId) ?? 0) + 1);
    return counts;
  };
  const reserveClub = (minRank: number): EuropeanClub | null => {
    const counts = entrantCountByAssociation();
    const candidates: Array<{ club: EuropeanClub; associationId: string; extra: number }> = [];
    for (const associationId of ranking) {
      if ((rankIndex.get(associationId) ?? 99) + 1 < minRank) continue;
      const merit = candidatesByAssociation.get(associationId) ?? [];
      const club = merit.find((candidate) => !used.has(candidate.id));
      if (!club) continue;
      candidates.push({
        club,
        associationId,
        extra: meritPositionOf(associationId, club.id) - (counts.get(associationId) ?? 0),
      });
    }
    candidates.sort(
      (a, b) =>
        a.extra - b.extra ||
        (rankIndex.get(a.associationId) ?? 99) - (rankIndex.get(b.associationId) ?? 99) ||
        a.club.id.localeCompare(b.club.id),
    );
    return candidates[0]?.club ?? null;
  };
  const addReserveEntrant = (
    competition: "ucl" | "uel" | "uecl",
    entry: "direct" | "qualifying",
  ): boolean => {
    const minRank = competition === "ucl" ? 1 : competition === "uel" ? 7 : 13;
    const club = reserveClub(minRank) ?? reserveClub(1);
    if (!club) return false;
    const associationId = club.associationId ?? "reserve";
    used.add(club.id);
    entrants.push({
      teamId: club.id,
      associationId,
      competition,
      entry,
      meritPosition: meritPositionOf(associationId, club.id),
      source: "reserve",
    });
    return true;
  };
  /** Sube a la previa superior al campeón paracaídas siguiente. */
  const moveUpFromLowerQualifying = (competition: "ucl" | "uel"): boolean => {
    const lower: Array<"uel" | "uecl"> = competition === "ucl" ? ["uel", "uecl"] : ["uecl"];
    const candidates = entrants
      .filter(
        (e) =>
          lower.includes(e.competition as "uel" | "uecl") &&
          e.entry === "qualifying" &&
          e.meritPosition === 1 &&
          (rankIndex.get(e.associationId) ?? 99) + 1 >= 19,
      )
      .sort(
        (a, b) =>
          (rankIndex.get(a.associationId) ?? 99) - (rankIndex.get(b.associationId) ?? 99) ||
          strengthOf(b.teamId) - strengthOf(a.teamId),
      );
    const candidate = candidates[0];
    if (!candidate) return false;
    candidate.competition = competition;
    candidate.entry = "qualifying";
    candidate.source = "reserve";
    return true;
  };
  const demotionCandidates = (
    competition: "ucl" | "uel" | "uecl",
    entry: "direct" | "qualifying",
  ) => {
    const protectedRank =
      entry === "direct" ? (competition === "ucl" ? 4 : 7) : competition === "uecl" ? 15 : 18;
    return poolOf(competition, entry)
      .slice()
      .sort((a, b) => {
        const aProtected =
          a.source === "eps" ||
          a.source === "titleholder" ||
          (rankIndex.get(a.associationId) ?? 99) + 1 <= protectedRank;
        const bProtected =
          b.source === "eps" ||
          b.source === "titleholder" ||
          (rankIndex.get(b.associationId) ?? 99) + 1 <= protectedRank;
        return (
          Number(aProtected) - Number(bProtected) ||
          (rankIndex.get(b.associationId) ?? 99) - (rankIndex.get(a.associationId) ?? 99) ||
          b.meritPosition - a.meritPosition ||
          strengthOf(a.teamId) - strengthOf(b.teamId) ||
          a.teamId.localeCompare(b.teamId)
        );
      });
  };

  for (const competition of input.projected ? [] : (["ucl", "uel", "uecl"] as const)) {
    const target = EUROPEAN_POOL_TARGETS[competition];
    // Directos de más (solo con asociaciones de más): bajan a la previa.
    while (poolOf(competition, "direct").length > target.direct) {
      const candidate = demotionCandidates(competition, "direct")[0];
      if (!candidate) break;
      candidate.entry = "qualifying";
    }
    // Directos de menos (campeón ausente en un save antiguo): sube el
    // mejor club de la previa, como el rebalanceo UEFA.
    while (poolOf(competition, "direct").length < target.direct) {
      if (
        competition !== "uecl" &&
        promoteBestQualifying(competition, competition === "ucl" ? "ucl" : "uecl")
      )
        continue;
      if (!addReserveEntrant(competition, "direct")) break;
    }
    // Previa de más: el entrante más débil cae a la previa inferior
    // (o queda fuera si es Conference).
    while (poolOf(competition, "qualifying").length > target.qualifying) {
      const candidate = demotionCandidates(competition, "qualifying")[0];
      if (!candidate) break;
      if (competition === "uecl") {
        entrants.splice(entrants.indexOf(candidate), 1);
        used.delete(candidate.teamId);
      } else {
        candidate.competition = competition === "ucl" ? "uel" : "uecl";
        candidate.entry = "qualifying";
        candidate.source = "reserve";
      }
    }
    // Previa de menos: sube el campeón paracaídas siguiente o entra un
    // reserva de una asociación menor (relleno documentado).
    while (poolOf(competition, "qualifying").length < target.qualifying) {
      if (competition !== "uecl" && moveUpFromLowerQualifying(competition)) continue;
      if (!addReserveEntrant(competition, "qualifying")) break;
    }
  }

  const pool = (competition: "ucl" | "uel" | "uecl", entry: "direct" | "qualifying") =>
    poolOf(competition, entry).map((e) => e.teamId);

  const qualifying: EuropeanQualifyingTie[] = [];
  const uclQualifying = simulateQualifyingTies(
    "ucl",
    pool("ucl", "qualifying"),
    clubsById,
    input.seasonStartYear,
    "uel",
  );
  qualifying.push(...uclQualifying.ties);
  const uelQualifying = simulateQualifyingTies(
    "uel",
    pool("uel", "qualifying"),
    clubsById,
    input.seasonStartYear,
    "uecl",
  );
  qualifying.push(...uelQualifying.ties);
  const ueclQualifying = simulateQualifyingTies(
    "uecl",
    pool("uecl", "qualifying"),
    clubsById,
    input.seasonStartYear,
    "out",
  );
  qualifying.push(...ueclQualifying.ties);

  const byStrength = (ids: string[]) =>
    unique(ids).sort((a, b) => strengthOf(b) - strengthOf(a) || a.localeCompare(b));

  const ucl = byStrength([...pool("ucl", "direct"), ...uclQualifying.winners]);
  const uel = byStrength([
    ...pool("uel", "direct"),
    ...uclQualifying.losers,
    ...uelQualifying.winners,
  ]);
  const uecl = byStrength([
    ...pool("uecl", "direct"),
    ...uelQualifying.losers,
    ...ueclQualifying.winners,
  ]);

  // Degradar con relleno en vez de abortar el cierre de temporada: si
  // faltan asociaciones o clubes, cada competición se completa a 36 con
  // los siguientes clubes por mérito aún sin plaza.
  const lists = { ucl, uel, uecl };
  const selected = new Set([...ucl, ...uel, ...uecl]);
  const meritQueue: Array<{ club: EuropeanClub; associationId: string; meritPosition: number }> =
    [];
  const maxDepth = Math.max(
    0,
    ...ranking.map((id) => candidatesByAssociation.get(id)?.length ?? 0),
  );
  for (let depth = 0; depth < maxDepth; depth += 1) {
    for (const associationId of ranking) {
      const club = candidatesByAssociation.get(associationId)?.[depth];
      if (club) meritQueue.push({ club, associationId, meritPosition: depth + 1 });
    }
  }
  for (const competition of ["ucl", "uel", "uecl"] as const) {
    const list = lists[competition];
    if (list.length > 36) {
      for (const dropped of list.splice(36)) selected.delete(dropped);
    }
    for (const candidate of meritQueue) {
      if (list.length >= 36) break;
      if (selected.has(candidate.club.id)) continue;
      selected.add(candidate.club.id);
      list.push(candidate.club.id);
      if (input.projected) continue;
      entrants.push({
        teamId: candidate.club.id,
        associationId: candidate.associationId,
        competition,
        entry: "direct",
        meritPosition: candidate.meritPosition,
        source: "reserve",
      });
    }
    if (list.length !== 36 || new Set(list).size !== 36) {
      throw new Error(
        `La clasificación europea (${competition}) debe producir 36 clubes distintos; obtenidos ${list.length}.`,
      );
    }
  }
  const allSelected = [...ucl, ...uel, ...uecl];
  if (new Set(allSelected).size !== 108) {
    throw new Error(
      "La clasificación europea debe producir 108 plazas distintas sin solapamientos.",
    );
  }

  const competitionOrder = { ucl: 0, uel: 1, uecl: 2 } as const;
  entrants.sort(
    (a, b) =>
      (rankIndex.get(a.associationId) ?? 99) - (rankIndex.get(b.associationId) ?? 99) ||
      competitionOrder[a.competition] - competitionOrder[b.competition] ||
      (a.entry === b.entry ? 0 : a.entry === "direct" ? -1 : 1) ||
      a.meritPosition - b.meritPosition ||
      a.teamId.localeCompare(b.teamId),
  );

  return {
    seasonStartYear: input.seasonStartYear,
    ucl,
    uel,
    uecl,
    associationRanking: ranking,
    associationScores: scores,
    entrants,
    qualifying,
    epsAssociationIds,
    accessVersion: EUROPEAN_ACCESS_VERSION,
  };
}
