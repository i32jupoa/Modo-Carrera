/**
 * Núcleo puro de clasificación europea y coeficientes de asociaciones.
 * No importa React, el store ni APIs del navegador; recibe datos planos para
 * poder testearlo headless y reutilizarlo durante la transición de temporada.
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

export type EuropeanFixtureResult = {
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
  result?: unknown;
};

export type EuropeanCoefficientSeason = {
  seasonStartYear: number;
  pointsByAssociation: Record<string, number>;
};

export type EuropeanQualificationInput = {
  seasonStartYear: number;
  associations: readonly EuropeanAssociation[];
  clubs: readonly EuropeanClub[];
  standings?: Readonly<Record<string, readonly EuropeanStanding[] | undefined>>;
  cupWinnersByAssociation?: Readonly<Record<string, string | null | undefined>>;
  /** Ganador del playoff europeo doméstico (Austria/Dinamarca/Rumanía/Grecia): se queda la última plaza de su asociación. */
  europeanPlayoffWinnersByAssociation?: Readonly<Record<string, string | null | undefined>>;
  champions?: { ucl?: string | null; uel?: string | null; uecl?: string | null };
  coefficientHistory?: readonly EuropeanCoefficientSeason[];
  results?: Readonly<Record<"ucl" | "uel" | "uecl", readonly EuropeanFixtureResult[] | undefined>>;
  participants?: Readonly<Record<"ucl" | "uel" | "uecl", readonly string[] | undefined>>;
};

export type EuropeanEntrant = {
  teamId: string;
  associationId: string;
  competition: "ucl" | "uel" | "uecl";
  entry: "direct" | "qualifying";
  meritPosition: number;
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
};

export type EuropeanCoefficientCalculation = {
  seasonStartYear: number;
  pointsByAssociation: Record<string, number>;
  completedMatches: number;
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
  // La primera campaña no contiene cinco temporadas históricas oficiales. Este
  // indicador aproximado parte de la fuerza real de los clubes del juego.
  return clubs.reduce((sum, club) => sum + clubStrength(club), 0) / clubs.length / 30;
}

export function rankEuropeanAssociations(input: EuropeanQualificationInput): {
  ranking: string[];
  scores: Record<string, number>;
} {
  const history = (input.coefficientHistory ?? [])
    .slice()
    .sort((a, b) => a.seasonStartYear - b.seasonStartYear)
    .slice(-5);
  const scores: Record<string, number> = {};
  for (const association of input.associations) {
    if (history.length === 0) {
      scores[association.id] = baselineAssociationScore(association, input);
      continue;
    }
    let weightedPoints = 0;
    let totalWeight = 0;
    history.forEach((season, index) => {
      const weight = index + 1;
      weightedPoints +=
        Math.max(0, Number(season.pointsByAssociation[association.id] ?? 0)) * weight;
      totalWeight += weight;
    });
    scores[association.id] = totalWeight > 0 ? weightedPoints / totalWeight : 0;
  }
  const ranking = input.associations
    .slice()
    .sort((a, b) => (scores[b.id] ?? 0) - (scores[a.id] ?? 0) || a.id.localeCompare(b.id))
    .map((association) => association.id);
  return { ranking, scores };
}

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
      count > 0 ? pointsByAssociation[association.id] / count : 0;
    pointsByAssociation[association.id] =
      Math.round(pointsByAssociation[association.id] * 1000) / 1000;
  }

  return { seasonStartYear: input.seasonStartYear, pointsByAssociation, completedMatches };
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
    }));
}

function interleavedCandidates(
  ranking: readonly string[],
  candidatesByAssociation: ReadonlyMap<string, readonly EuropeanClub[]>,
): string[] {
  const output: string[] = [];
  const maximumDepth = Math.max(
    0,
    ...[...candidatesByAssociation.values()].map((clubs) => clubs.length),
  );
  for (let depth = 0; depth < maximumDepth; depth += 1) {
    for (const associationId of ranking) {
      const club = candidatesByAssociation.get(associationId)?.[depth];
      if (club) output.push(club.id);
    }
  }
  return unique(output);
}

/**
 * Lista de acceso tipo UEFA adaptada a las 24 asociaciones del juego.
 * Por rango de asociación: [UCL directo, UCL clasificatorio, UEL directo,
 * UEL clasificatorio, UECL directo, UECL clasificatorio].
 * Totales: UCL 29 directos + 7 ganadores de 14 en playoff; UEL 17 directos
 * + 7 perdedores UCL + 12 ganadores de 24; UECL 12 directos + 12 perdedores
 * UEL + 12 ganadores de 24. Los perdedores caen a la competición inferior
 * como en la vida real; solo los perdedores del playoff UECL quedan fuera.
 */
export const EUROPEAN_ACCESS_LIST: Array<[number, number, number, number, number, number]> = [
  [5, 0, 1, 0, 1, 0],
  [5, 0, 1, 0, 1, 0], // 1-2 (incl. plaza EPS: 5º a UCL)
  [4, 0, 2, 0, 1, 0],
  [4, 0, 2, 0, 1, 0], // 3-4
  [3, 1, 1, 1, 1, 0], // 5
  [2, 1, 1, 1, 1, 0], // 6
  [2, 0, 1, 1, 0, 1],
  [2, 0, 1, 1, 0, 1], // 7-8
  [1, 1, 1, 1, 0, 1],
  [1, 1, 1, 1, 0, 1], // 9-10
  [0, 1, 1, 1, 1, 2],
  [0, 1, 1, 1, 1, 2],
  [0, 1, 1, 1, 1, 2], // 11-13: campeón a clasificatorio UCL
  [0, 1, 1, 1, 1, 1],
  [0, 1, 1, 1, 1, 1], // 14-15
  [0, 1, 0, 1, 0, 2],
  [0, 1, 0, 1, 0, 2],
  [0, 1, 0, 1, 0, 2],
  [0, 1, 0, 1, 0, 2], // 16-19
  [0, 0, 0, 2, 0, 1],
  [0, 0, 0, 2, 0, 1],
  [0, 0, 0, 2, 0, 1],
  [0, 0, 0, 2, 0, 1], // 20-23
  [0, 1, 0, 1, 1, 0], // 24
];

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
    // Distribución discreta aproximada a Poisson con media xg.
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
      // Penaltis deterministas, ligero favoritismo al cabeza de serie.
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
    // Pool impar (asociación ausente o plaza sin cubrir): el club central
    // pasa por bye; no hay perdedor que caiga a la competición inferior.
    winners.push(seeded[Math.floor(seeded.length / 2)]);
  }
  return { winners, losers, ties };
}

export function calculateEuropeanQualification(
  input: EuropeanQualificationInput,
): EuropeanQualification {
  const clubsById = new Map(input.clubs.map((club) => [club.id, club] as const));
  const { ranking, scores } = rankEuropeanAssociations(input);
  const candidatesByAssociation = new Map<string, EuropeanClub[]>();
  for (const association of input.associations) {
    candidatesByAssociation.set(association.id, rowsForAssociation(association, input, clubsById));
  }

  const entrants: EuropeanEntrant[] = [];
  const used = new Set<string>();
  const slotOrder: Array<{ competition: "ucl" | "uel" | "uecl"; entry: "direct" | "qualifying" }> =
    [
      { competition: "ucl", entry: "direct" },
      { competition: "ucl", entry: "qualifying" },
      { competition: "uel", entry: "direct" },
      { competition: "uel", entry: "qualifying" },
      { competition: "uecl", entry: "direct" },
      { competition: "uecl", entry: "qualifying" },
    ];

  ranking.forEach((associationId, index) => {
    const access = EUROPEAN_ACCESS_LIST[Math.min(index, EUROPEAN_ACCESS_LIST.length - 1)];
    const merit = candidatesByAssociation.get(associationId) ?? [];
    let cursor = 0;
    const associationEntrants: EuropeanEntrant[] = [];
    slotOrder.forEach((slot, slotIndex) => {
      for (let i = 0; i < access[slotIndex]; i++) {
        const club = merit[cursor];
        if (!club) break;
        cursor += 1;
        if (used.has(club.id)) {
          i -= 1;
          continue;
        }
        used.add(club.id);
        associationEntrants.push({
          teamId: club.id,
          associationId,
          competition: slot.competition,
          entry: slot.entry,
          meritPosition: cursor,
        });
      }
    });
    // Campeón de copa: plaza Europa League (directa si la asociación la tiene,
    // si no clasificatorio UEL), salvo que ya esté en Champions.
    const cupWinner = input.cupWinnersByAssociation?.[associationId];
    if (cupWinner && clubsById.has(cupWinner)) {
      const existing = associationEntrants.find((e) => e.teamId === cupWinner);
      if (!existing || (existing.competition !== "ucl" && existing.competition !== "uel")) {
        const uelSlot =
          associationEntrants.find((e) => e.competition === "uel" && e.entry === "direct") ??
          associationEntrants.find((e) => e.competition === "uel");
        if (uelSlot) {
          const displaced = uelSlot.teamId;
          uelSlot.teamId = cupWinner;
          used.add(cupWinner);
          if (existing) {
            existing.teamId = displaced;
          } else {
            used.delete(displaced);
          }
        }
      }
    }
    // Playoff europeo doméstico: el ganador se queda la última plaza de la
    // asociación (desplaza al club que la ocupaba por posición), salvo que
    // ya tenga una plaza igual o mejor por liga/copa.
    const playoffWinner = input.europeanPlayoffWinnersByAssociation?.[associationId];
    if (playoffWinner && clubsById.has(playoffWinner) && associationEntrants.length > 0) {
      const existing = associationEntrants.find((e) => e.teamId === playoffWinner);
      const lastSlot = associationEntrants[associationEntrants.length - 1];
      if (!existing && lastSlot.teamId !== playoffWinner) {
        used.delete(lastSlot.teamId);
        lastSlot.teamId = playoffWinner;
        used.add(playoffWinner);
      }
    }
    entrants.push(...associationEntrants);
  });

  // Campeones continentales: UCL y UEL defienden plaza en Champions;
  // el de Conference, en Europa League. Si no estaban clasificados, ocupan
  // la plaza directa más débil y ese club baja al clasificatorio.
  const promoteChampion = (teamId: string | null | undefined, competition: "ucl" | "uel") => {
    if (!teamId || !clubsById.has(teamId)) return;
    const existing = entrants.find((e) => e.teamId === teamId);
    if (existing && existing.competition === competition && existing.entry === "direct") return;
    if (existing && competition === "uel" && existing.competition === "ucl") return;
    const directSlots = entrants
      .filter((e) => e.competition === competition && e.entry === "direct" && e.teamId !== teamId)
      .sort(
        (a, b) => clubStrength(clubsById.get(a.teamId)) - clubStrength(clubsById.get(b.teamId)),
      );
    const target = directSlots[0];
    if (!target) return;
    const displaced = target.teamId;
    target.teamId = teamId;
    used.add(teamId);
    if (existing) {
      existing.teamId = displaced;
    } else {
      // El desplazado baja al clasificatorio de la misma competición,
      // sustituyendo al entrante más débil de ese playoff (que cae a la
      // competición inferior ocupando el hueco equivalente si existe).
      const qualifyingSlots = entrants
        .filter((e) => e.competition === competition && e.entry === "qualifying")
        .sort(
          (a, b) => clubStrength(clubsById.get(a.teamId)) - clubStrength(clubsById.get(b.teamId)),
        );
      const qTarget = qualifyingSlots[0];
      if (qTarget) {
        const dropped = qTarget.teamId;
        qTarget.teamId = displaced;
        const lower: "uel" | "uecl" = competition === "ucl" ? "uel" : "uecl";
        const lowerSlots = entrants
          .filter((e) => e.competition === lower && e.entry === "qualifying")
          .sort(
            (a, b) => clubStrength(clubsById.get(a.teamId)) - clubStrength(clubsById.get(b.teamId)),
          );
        if (lowerSlots[0]) {
          used.delete(lowerSlots[0].teamId);
          lowerSlots[0].teamId = dropped;
        } else {
          used.delete(dropped);
        }
      }
    }
  };
  promoteChampion(input.champions?.ucl, "ucl");
  promoteChampion(input.champions?.uel, "ucl");
  promoteChampion(input.champions?.uecl, "uel");

  const pool = (competition: "ucl" | "uel" | "uecl", entry: "direct" | "qualifying") =>
    entrants.filter((e) => e.competition === competition && e.entry === entry).map((e) => e.teamId);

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
    unique(ids).sort(
      (a, b) =>
        clubStrength(clubsById.get(b)) - clubStrength(clubsById.get(a)) || a.localeCompare(b),
    );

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

  // Degradar con relleno en vez de abortar el cierre de temporada: si faltan
  // asociaciones (p. ej. una liga no disponible) o sobran plazas, cada
  // competición se completa/recorta a 36 con los siguientes clubes por
  // mérito (orden de asociación, luego posición en su liga) aún sin plaza.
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
      entrants.push({
        teamId: candidate.club.id,
        associationId: candidate.associationId,
        competition,
        entry: "direct",
        meritPosition: candidate.meritPosition,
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

  return {
    seasonStartYear: input.seasonStartYear,
    ucl,
    uel,
    uecl,
    associationRanking: ranking,
    associationScores: scores,
    entrants,
    qualifying,
  };
}
