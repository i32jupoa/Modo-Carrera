/**
 * Pure promotion/relegation engine. It only receives plain data, does not read
 * browser APIs, mutate input and is deterministic for the same seed + tables.
 *
 * Bloque F2: sin pirámides personalizadas aplica las fronteras reales de
 * `leagueFormats/playoffFormats.ts` (playoffs de ascenso, barrages de
 * permanencia, playout/spareggio internos y rotación contra divisiones pool
 * de segunda). Con pirámides personalizadas sin fronteras conserva el
 * comportamiento legacy de las 5 pirámides europeas, que es también el que
 * usa un save antiguo hasta su primer rollover con calendario F2.
 */
import {
  DIVISION_BOUNDARIES,
  isPoolLeagueId,
  type DivisionBoundary,
  type PlayoffTiebreakRule,
  type PromotionPlayoffSpec,
} from "../leagueFormats/playoffFormats.ts";
export type LeagueStandingRow = {
  teamId: string;
  position?: number;
  played?: number;
  won?: number;
  gd?: number;
  gf?: number;
  points?: number;
};

export type PromotionClub = {
  id: string;
  name: string;
  leagueId: string;
  att: number;
  mid: number;
  def: number;
};

export type PromotionPyramidConfig = {
  country: string;
  leagueIds: readonly string[]; // from highest to lowest
  mode: "promotion-playoff" | "relegation-playoff";
  playoffCandidates?: number;
  boundaries?: readonly DivisionBoundary[];
};

export type ClubMovement = {
  teamId: string;
  teamName: string;
  fromLeague: string;
  toLeague: string;
  reason: "direct-promotion" | "promotion-playoff" | "direct-relegation" | "relegation-playoff";
};

export type PlayoffTieResult = {
  country: string;
  stage: string;
  homeTeamId: string;
  awayTeamId: string;
  firstLeg: { homeGoals: number; awayGoals: number };
  secondLeg: { homeGoals: number; awayGoals: number };
  winnerId: string;
  decidedBy: "aggregate" | "extra-time" | "advantage" | "penalties";
  boundaryId?: string;
};

export type PromotionRelegationResult = {
  seasonStartYear: number;
  nextSeasonStartYear: number;
  movements: ClubMovement[];
  promotedByLeague: Record<string, string[]>;
  relegatedByLeague: Record<string, string[]>;
  playoffTies: PlayoffTieResult[];
  skippedPyramids: { country: string; reason: string }[];
};

export type PromotionRelegationInput = {
  seasonStartYear: number;
  seed: number;
  teams: readonly PromotionClub[];
  standings: Readonly<Record<string, readonly LeagueStandingRow[] | undefined>>;
  pyramids?: readonly PromotionPyramidConfig[];
  /** Winners of completed, match-engine playoff fixtures, keyed by country. */
  playoffWinners?: Readonly<Record<string, string | undefined>>;
  /**
   * Ganadores ya jugados de eliminatorias F2, por clave:
   * `<boundaryId>:promotion`, `<boundaryId>:ladder`,
   * `<boundaryId>:survival:<posición superior>`, `<boundaryId>:internal`.
   * Lo no jugado se simula de forma determinista.
   */
  tieWinners?: Readonly<Record<string, string | undefined>>;
  /**
   * Descendidos directos explícitos por frontera cuando no bajan los
   * últimos de la tabla (Paraguay F3: dos peores promedios de 3 años).
   */
  relegationOverrides?: Readonly<Record<string, readonly string[]>>;
  /** Fronteras F2 explícitas (por defecto, todas las del plan). */
  boundaries?: readonly DivisionBoundary[];
  /** "legacy" fuerza las 5 pirámides antiguas (save previo a F2). */
  formatVersion?: "legacy" | "f2";
};

export const DEFAULT_PROMOTION_PYRAMIDS: readonly PromotionPyramidConfig[] = [
  {
    country: "España",
    leagueIds: ["laliga", "laliga2"],
    mode: "promotion-playoff",
    playoffCandidates: 4,
  },
  {
    country: "Inglaterra",
    leagueIds: ["premier", "championship", "leagueone", "leaguetwo"],
    mode: "promotion-playoff",
    playoffCandidates: 4,
  },
  {
    country: "Italia",
    leagueIds: ["seriea", "serieb"],
    mode: "promotion-playoff",
    playoffCandidates: 6,
  },
  {
    country: "Alemania",
    leagueIds: ["bundesliga", "bundesliga2", "liga3"],
    mode: "relegation-playoff",
  },
  { country: "Francia", leagueIds: ["ligue1", "ligue2"], mode: "relegation-playoff" },
];

function stableSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0 || 1;
}

function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function overall(team: PromotionClub): number {
  return (team.att + team.mid + team.def) / 3;
}

function softenModerateRatingGap(diff: number): number {
  const magnitude = Math.abs(diff);
  const factor = magnitude <= 10 ? 0.58 : magnitude < 18 ? 0.58 + ((magnitude - 10) / 8) * 0.42 : 1;
  return Math.sign(diff) * magnitude * factor;
}

function seasonFormOffset(
  team: PromotionClub,
  input: PromotionRelegationInput,
  leagueId: string,
): number {
  // Solo entra como desempate cuando los datos deportivos de la tabla empatan.
  // La pequeña oscilación cambia campañas de equipos parejos sin ocultar una
  // diferencia clara de plantilla (amplitud máxima: cuatro puntos por club).
  const sample =
    stableSeed(`${input.seed}|${input.seasonStartYear}|${leagueId}|${team.id}|season-form`) /
    0xffffffff;
  return (sample - 0.5) * 8;
}

function rankingForLeague(
  leagueId: string,
  input: PromotionRelegationInput,
  effectiveTeamLeague: ReadonlyMap<string, string>,
): PromotionClub[] {
  const rows = new Map((input.standings[leagueId] ?? []).map((row) => [row.teamId, row] as const));
  return input.teams
    .filter((team) => (effectiveTeamLeague.get(team.id) ?? team.leagueId) === leagueId)
    .slice()
    .sort((a, b) => {
      const ar = rows.get(a.id);
      const br = rows.get(b.id);
      if (ar?.position != null && br?.position != null && ar.position !== br.position) {
        return ar.position - br.position;
      }
      const aPoints = Number(ar?.points ?? 0);
      const bPoints = Number(br?.points ?? 0);
      if (aPoints !== bPoints) return bPoints - aPoints;
      const aGd = Number(ar?.gd ?? 0);
      const bGd = Number(br?.gd ?? 0);
      if (aGd !== bGd) return bGd - aGd;
      const aGf = Number(ar?.gf ?? 0);
      const bGf = Number(br?.gf ?? 0);
      if (aGf !== bGf) return bGf - aGf;
      const aWon = Number(ar?.won ?? 0);
      const bWon = Number(br?.won ?? 0);
      if (aWon !== bWon) return bWon - aWon;
      const aPlayed = Number(ar?.played ?? 0);
      const bPlayed = Number(br?.played ?? 0);
      if (aPlayed !== bPlayed) return bPlayed - aPlayed;
      // Empty legacy tables have no merit data yet. In that case use team
      // quality plus a tiny season-specific performance swing for close sides,
      // rather than letting the same alphabetical clubs move up every year.
      const fallbackA = overall(a) + seasonFormOffset(a, input, leagueId);
      const fallbackB = overall(b) + seasonFormOffset(b, input, leagueId);
      return fallbackB - fallbackA || a.name.localeCompare(b.name);
    });
}

function poisson(lambda: number, random: () => number): number {
  const threshold = Math.exp(-Math.max(0.05, Math.min(3.2, lambda)));
  let product = 1;
  let count = 0;
  do {
    count += 1;
    product *= Math.max(Number.MIN_VALUE, random());
  } while (product > threshold && count < 12);
  return count - 1;
}

function goalsFor(
  attacker: PromotionClub,
  defender: PromotionClub,
  home: boolean,
  random: () => number,
): number {
  const attack = Number(attacker.att || overall(attacker));
  const defence = Number(defender.def || overall(defender));
  const lambda = 1.22 + softenModerateRatingGap(attack - defence) * 0.035 + (home ? 0.14 : 0);
  return poisson(Math.max(0.25, Math.min(2.65, lambda)), random);
}

function simulateTwoLegTie(
  first: PromotionClub,
  second: PromotionClub,
  seed: number,
  country: string,
  stage: string,
): PlayoffTieResult {
  const random = makeRandom(seed);
  const firstHomeGoals = goalsFor(first, second, true, random);
  const firstAwayGoals = goalsFor(second, first, false, random);
  const secondHomeGoals = goalsFor(second, first, true, random);
  const secondAwayGoals = goalsFor(first, second, false, random);
  const firstAggregate = firstHomeGoals + secondAwayGoals;
  const secondAggregate = firstAwayGoals + secondHomeGoals;
  let winnerId: string;
  let decidedBy: "aggregate" | "extra-time" = "aggregate";
  if (firstAggregate > secondAggregate) winnerId = first.id;
  else if (secondAggregate > firstAggregate) winnerId = second.id;
  else {
    decidedBy = "extra-time";
    const strengthDiff = softenModerateRatingGap(overall(first) - overall(second)) + 1.5;
    const chanceFirst = 1 / (1 + Math.exp(-strengthDiff / 7));
    winnerId = random() < chanceFirst ? first.id : second.id;
  }
  return {
    country,
    stage,
    homeTeamId: first.id,
    awayTeamId: second.id,
    firstLeg: { homeGoals: firstHomeGoals, awayGoals: firstAwayGoals },
    secondLeg: { homeGoals: secondHomeGoals, awayGoals: secondAwayGoals },
    winnerId,
    decidedBy,
  };
}

function simulatePromotionPlayoff(
  candidates: PromotionClub[],
  seed: number,
  country: string,
  stagePrefix: string,
  ties: PlayoffTieResult[],
): string | null {
  if (candidates.length < 2) return null;
  const match = (a: PromotionClub, b: PromotionClub, stage: string) => {
    const result = simulateTwoLegTie(
      a,
      b,
      stableSeed(`${seed}|${country}|${stage}|${a.id}|${b.id}`),
      country,
      stage,
    );
    ties.push(result);
    return candidates.find((team) => team.id === result.winnerId)!;
  };

  if (candidates.length >= 6) {
    // Italy-style six-team access playoff: 5v8 and 6v7, followed by 3rd/4th.
    const qfA = match(candidates[2], candidates[5], `${stagePrefix}-cuartos-1`);
    const qfB = match(candidates[3], candidates[4], `${stagePrefix}-cuartos-2`);
    const semiA = match(candidates[0], qfB, `${stagePrefix}-semifinal-1`);
    const semiB = match(candidates[1], qfA, `${stagePrefix}-semifinal-2`);
    return match(semiA, semiB, `${stagePrefix}-final`).id;
  }

  const semifinalA = match(
    candidates[0],
    candidates[candidates.length - 1],
    `${stagePrefix}-semifinal-1`,
  );
  const semifinalB = match(
    candidates[1],
    candidates[candidates.length - 2],
    `${stagePrefix}-semifinal-2`,
  );
  return match(semifinalA, semifinalB, `${stagePrefix}-final`).id;
}

/**
 * Calculates tier movements without modifying any input. League sizes are
 * preserved because each movement across a boundary is paired with a movement
 * in the opposite direction. The bottom tier never relegates anyone further.
 */
function calculateLegacyPromotionRelegation(
  input: PromotionRelegationInput,
): PromotionRelegationResult {
  const pyramids = input.pyramids ?? DEFAULT_PROMOTION_PYRAMIDS;
  const effectiveTeamLeague = new Map(input.teams.map((team) => [team.id, team.leagueId] as const));
  const movements: ClubMovement[] = [];
  const playoffTies: PlayoffTieResult[] = [];
  const skippedPyramids: { country: string; reason: string }[] = [];
  const promotedByLeague: Record<string, string[]> = {};
  const relegatedByLeague: Record<string, string[]> = {};
  const moved = new Set<string>();

  const addMovement = (team: PromotionClub, toLeague: string, reason: ClubMovement["reason"]) => {
    if (moved.has(team.id) || team.leagueId === toLeague) return;
    moved.add(team.id);
    movements.push({
      teamId: team.id,
      teamName: team.name,
      fromLeague: team.leagueId,
      toLeague,
      reason,
    });
    if (reason === "direct-promotion" || reason === "promotion-playoff") {
      (promotedByLeague[team.leagueId] ??= []).push(team.id);
    } else {
      (relegatedByLeague[team.leagueId] ??= []).push(team.id);
    }
  };

  for (const pyramid of pyramids) {
    if (pyramid.leagueIds.length < 2) {
      skippedPyramids.push({
        country: pyramid.country,
        reason: "La pirámide no contiene al menos dos divisiones",
      });
      continue;
    }

    for (let index = 0; index < pyramid.leagueIds.length - 1; index += 1) {
      const upperLeague = pyramid.leagueIds[index];
      const lowerLeague = pyramid.leagueIds[index + 1];
      const upper = rankingForLeague(upperLeague, input, effectiveTeamLeague);
      const lower = rankingForLeague(lowerLeague, input, effectiveTeamLeague);
      if (upper.length < 5 || lower.length < 3) {
        skippedPyramids.push({
          country: pyramid.country,
          reason: `${upperLeague}/${lowerLeague}: faltan equipos para resolver los movimientos y posibles playoffs`,
        });
        continue;
      }

      const directCount = Math.min(2, upper.length - 1, lower.length - 1);
      const requiredPlayoffCandidates =
        pyramid.mode === "promotion-playoff" ? (pyramid.playoffCandidates ?? 4) : 0;
      if (
        pyramid.mode === "promotion-playoff" &&
        lower.length - directCount < requiredPlayoffCandidates
      ) {
        skippedPyramids.push({
          country: pyramid.country,
          reason: `${lowerLeague}/${upperLeague}: hacen falta ${requiredPlayoffCandidates} candidatos de playoff tras los ascensos directos`,
        });
        continue;
      }

      // Direct access: the first two in the lower tier rise and the last two
      // in the upper tier descend. These are disjoint from the playoff places.
      for (const team of lower.slice(0, directCount))
        addMovement(team, upperLeague, "direct-promotion");
      for (const team of upper.slice(-directCount))
        addMovement(team, lowerLeague, "direct-relegation");

      if (pyramid.mode === "promotion-playoff") {
        const candidateCount = Math.min(requiredPlayoffCandidates, lower.length - directCount);
        const candidates = lower.slice(directCount, directCount + candidateCount);
        const playedWinnerId = input.playoffWinners?.[pyramid.country];
        const winnerId =
          playedWinnerId && candidates.some((team) => team.id === playedWinnerId)
            ? playedWinnerId
            : simulatePromotionPlayoff(
                candidates,
                stableSeed(
                  `${input.seed}|${input.seasonStartYear}|${pyramid.country}|${lowerLeague}|${upperLeague}`,
                ),
                pyramid.country,
                `${lowerLeague}-ascenso`,
                playoffTies,
              );
        const winner = lower.find((team) => team.id === winnerId);
        if (winner) addMovement(winner, upperLeague, "promotion-playoff");
        // Spain, England and Italy use a third promotion/relegation place.
        for (const team of upper.slice(-3)) {
          if (!moved.has(team.id)) addMovement(team, lowerLeague, "direct-relegation");
        }
      } else {
        // Adapted German/French survival playoff: 16th in the upper tier plays
        // 3rd in the lower tier over two legs. The winner remains/goes up.
        const upperCandidate = upper[upper.length - 3];
        const lowerCandidate = lower[2];
        const playedWinnerId = input.playoffWinners?.[pyramid.country];
        const tie =
          playedWinnerId && [upperCandidate.id, lowerCandidate.id].includes(playedWinnerId)
            ? { winnerId: playedWinnerId }
            : simulateTwoLegTie(
                upperCandidate,
                lowerCandidate,
                stableSeed(
                  `${input.seed}|${input.seasonStartYear}|${pyramid.country}|${upperLeague}|${lowerLeague}|relegation-playoff`,
                ),
                pyramid.country,
                `${upperLeague}-permanencia`,
              );
        if ("firstLeg" in tie) playoffTies.push(tie);
        if (tie.winnerId === lowerCandidate.id) {
          addMovement(upperCandidate, lowerLeague, "relegation-playoff");
          addMovement(lowerCandidate, upperLeague, "promotion-playoff");
        }
      }
    }
  }

  return {
    seasonStartYear: input.seasonStartYear,
    nextSeasonStartYear: input.seasonStartYear + 1,
    movements,
    promotedByLeague,
    relegatedByLeague,
    playoffTies,
    skippedPyramids,
  };
}

// ===========================================================================
// Motor F2: fronteras reales entre divisiones (incluidas divisiones pool)
// ===========================================================================

type SeededClub = { team: PromotionClub; seed: number };

function poolRanking(
  leagueId: string,
  input: PromotionRelegationInput,
  effectiveTeamLeague: ReadonlyMap<string, string>,
): PromotionClub[] {
  const members = input.teams.filter(
    (team) => (effectiveTeamLeague.get(team.id) ?? team.leagueId) === leagueId,
  );
  const rows = input.standings[leagueId] ?? [];
  const played = rows.some((row) => (row.played ?? 0) > 0);
  if (played) {
    // División pool materializada (el usuario descendió a ella): manda la
    // clasificación jugada, como en cualquier liga.
    return rankingForLeague(leagueId, input, effectiveTeamLeague);
  }
  // Clasificación simulada de segunda: fuerza del club más una oscilación de
  // forma determinista por temporada (±5) para que la rotación no fosilice
  // ni asciendan siempre los mismos; un descendido fuerte suele volver,
  // pero no siempre.
  return members.slice().sort((a, b) => {
    const formA =
      (stableSeed(`${input.seed}|${input.seasonStartYear}|${leagueId}|${a.id}|pool-form`) /
        0xffffffff -
        0.5) *
      10;
    const formB =
      (stableSeed(`${input.seed}|${input.seasonStartYear}|${leagueId}|${b.id}|pool-form`) /
        0xffffffff -
        0.5) *
      10;
    return overall(b) + formB - (overall(a) + formA) || a.name.localeCompare(b.name);
  });
}

function rankingForDivision(
  leagueId: string,
  input: PromotionRelegationInput,
  effectiveTeamLeague: ReadonlyMap<string, string>,
): PromotionClub[] {
  return isPoolLeagueId(leagueId)
    ? poolRanking(leagueId, input, effectiveTeamLeague)
    : rankingForLeague(leagueId, input, effectiveTeamLeague);
}

function resolveDrawnTie(
  better: PromotionClub,
  worse: PromotionClub,
  tiebreak: PlayoffTiebreakRule,
  random: () => number,
): { winnerId: string; decidedBy: PlayoffTieResult["decidedBy"] } {
  if (tiebreak === "advantage-no-extra-time") {
    return { winnerId: better.id, decidedBy: "advantage" };
  }
  if (tiebreak === "advantage-after-extra-time") {
    // Prórroga simulada: gol de oro ponderado por fuerza; si nadie marca,
    // pasa el mejor clasificado (ventaja deportiva española).
    const diff = softenModerateRatingGap(overall(better) - overall(worse));
    const chanceBetterScores = 1 / (1 + Math.exp(-(diff + 2) / 7));
    const roll = random();
    if (roll < 0.32) return { winnerId: better.id, decidedBy: "advantage" };
    return {
      winnerId: random() < chanceBetterScores ? better.id : worse.id,
      decidedBy: "extra-time",
    };
  }
  // Penaltis (con o sin prórroga previa): ligera ventaja al más fuerte.
  const diff = softenModerateRatingGap(overall(better) - overall(worse));
  const chanceBetter = 1 / (1 + Math.exp(-diff / 12));
  return {
    winnerId: random() < chanceBetter ? better.id : worse.id,
    decidedBy: tiebreak === "penalties" ? "extra-time" : "penalties",
  };
}

function simulateF2Tie(
  a: SeededClub,
  b: SeededClub,
  options: {
    legs: 1 | 2;
    tiebreak: PlayoffTiebreakRule;
    seed: number;
    country: string;
    stage: string;
    boundaryId: string;
    /** Local del partido único (por defecto, el mejor clasificado). */
    singleLegHomeId?: string;
  },
): PlayoffTieResult {
  const random = makeRandom(options.seed);
  const better = a.seed <= b.seed ? a : b;
  const worse = better === a ? b : a;
  if (options.legs === 1) {
    const home = options.singleLegHomeId === worse.team.id ? worse : better;
    const away = home === better ? worse : better;
    const homeGoals = goalsFor(home.team, away.team, true, random);
    const awayGoals = goalsFor(away.team, home.team, false, random);
    let winnerId: string;
    let decidedBy: PlayoffTieResult["decidedBy"] = "aggregate";
    if (homeGoals > awayGoals) winnerId = home.team.id;
    else if (awayGoals > homeGoals) winnerId = away.team.id;
    else {
      const resolved = resolveDrawnTie(better.team, worse.team, options.tiebreak, random);
      winnerId = resolved.winnerId;
      decidedBy = resolved.decidedBy;
    }
    return {
      country: options.country,
      stage: options.stage,
      homeTeamId: home.team.id,
      awayTeamId: away.team.id,
      firstLeg: { homeGoals, awayGoals },
      secondLeg: { homeGoals: 0, awayGoals: 0 },
      winnerId,
      decidedBy,
      boundaryId: options.boundaryId,
    };
  }
  // Doble partido: ida en casa del peor, vuelta en casa del mejor.
  const firstHomeGoals = goalsFor(worse.team, better.team, true, random);
  const firstAwayGoals = goalsFor(better.team, worse.team, false, random);
  const secondHomeGoals = goalsFor(better.team, worse.team, true, random);
  const secondAwayGoals = goalsFor(worse.team, better.team, false, random);
  const betterAggregate = firstAwayGoals + secondHomeGoals;
  const worseAggregate = firstHomeGoals + secondAwayGoals;
  let winnerId: string;
  let decidedBy: PlayoffTieResult["decidedBy"] = "aggregate";
  if (betterAggregate > worseAggregate) winnerId = better.team.id;
  else if (worseAggregate > betterAggregate) winnerId = worse.team.id;
  else {
    const resolved = resolveDrawnTie(better.team, worse.team, options.tiebreak, random);
    winnerId = resolved.winnerId;
    decidedBy = resolved.decidedBy;
  }
  return {
    country: options.country,
    stage: options.stage,
    homeTeamId: worse.team.id,
    awayTeamId: better.team.id,
    firstLeg: { homeGoals: firstHomeGoals, awayGoals: firstAwayGoals },
    secondLeg: { homeGoals: secondHomeGoals, awayGoals: secondAwayGoals },
    winnerId,
    decidedBy,
    boundaryId: options.boundaryId,
  };
}

/**
 * Simula el cuadro de un playoff de ascenso y devuelve el ganador (o el
 * candidato que disputará el barrage en el caso francés).
 */
function simulatePromotionBracket(
  boundary: DivisionBoundary,
  spec: PromotionPlayoffSpec,
  candidates: SeededClub[],
  input: PromotionRelegationInput,
  ties: PlayoffTieResult[],
): SeededClub | null {
  if (candidates.length < 2) return null;
  const bySeed = new Map(candidates.map((candidate) => [candidate.seed, candidate] as const));
  const play = (
    a: SeededClub,
    b: SeededClub,
    stage: string,
    legs: 1 | 2,
    singleLegHomeId?: string,
  ): SeededClub => {
    const result = simulateF2Tie(a, b, {
      legs,
      tiebreak: spec.tiebreak,
      seed: stableSeed(
        `${input.seed}|${input.seasonStartYear}|${boundary.id}|${stage}|${a.team.id}|${b.team.id}`,
      ),
      country: boundary.country,
      stage: `${boundary.id}-${stage}`,
      boundaryId: boundary.id,
      singleLegHomeId,
    });
    ties.push(result);
    return result.winnerId === a.team.id ? a : b;
  };
  const seeds = spec.candidatePositions;
  const at = (position: number) => bySeed.get(position)!;

  switch (spec.kind) {
    case "semis-double-final": {
      const semiA = play(at(seeds[0]), at(seeds[3]), "semifinal-1", 2);
      const semiB = play(at(seeds[1]), at(seeds[2]), "semifinal-2", 2);
      return play(semiA, semiB, "final", spec.finalSingleLeg ? 1 : 2);
    }
    case "eliminators-semis-double-final-single": {
      // Championship 3º-8º anunciado: eliminatorias únicas 5º-8º y 6º-7º,
      // semifinales dobles resembradas y final única.
      const elimA = play(at(seeds[2]), at(seeds[5]), "eliminatoria-1", 1);
      const elimB = play(at(seeds[3]), at(seeds[4]), "eliminatoria-2", 1);
      const winners = [elimA, elimB].sort((x, y) => x.seed - y.seed);
      const semiA = play(at(seeds[0]), winners[1], "semifinal-1", 2);
      const semiB = play(at(seeds[1]), winners[0], "semifinal-2", 2);
      return play(semiA, semiB, "final", 1);
    }
    case "preliminary-semis-final-double": {
      // Serie B: preliminar único 5º-8º/6º-7º, semis 3º contra ganador
      // 6º-7º y 4º contra ganador 5º-8º, final doble. Ventaja deportiva.
      const prelimA = play(at(seeds[2]), at(seeds[5]), "preliminar-1", 1);
      const prelimB = play(at(seeds[3]), at(seeds[4]), "preliminar-2", 1);
      const semiA = play(at(seeds[0]), prelimB, "semifinal-1", 2);
      const semiB = play(at(seeds[1]), prelimA, "semifinal-2", 2);
      return play(semiA, semiB, "final", 2);
    }
    case "ladder-single": {
      // Ligue 2: 4º-5º único y el ganador visita al 3º, penaltis directos.
      const first = play(at(seeds[1]), at(seeds[2]), "escalera-1", 1);
      return play(at(seeds[0]), first, "escalera-2", 1, at(seeds[0]).team.id);
    }
    case "semis-final-single": {
      const semiA = play(at(seeds[0]), at(seeds[3]), "semifinal-1", 1);
      const semiB = play(at(seeds[1]), at(seeds[2]), "semifinal-2", 1);
      return play(semiA, semiB, "final", 1);
    }
    case "ladder-turkey": {
      const quarterA = play(at(seeds[1]), at(seeds[4]), "cuartos-1", 1);
      const quarterB = play(at(seeds[2]), at(seeds[3]), "cuartos-2", 1);
      const semi = play(quarterA, quarterB, "semifinal", 1);
      return play(at(seeds[0]), semi, "final", 1, at(seeds[0]).team.id);
    }
    default:
      return null;
  }
}

function calculateF2PromotionRelegation(
  input: PromotionRelegationInput,
  boundaries: readonly DivisionBoundary[],
): PromotionRelegationResult {
  const effectiveTeamLeague = new Map(input.teams.map((team) => [team.id, team.leagueId] as const));
  const movements: ClubMovement[] = [];
  const playoffTies: PlayoffTieResult[] = [];
  const skippedPyramids: { country: string; reason: string }[] = [];
  const promotedByLeague: Record<string, string[]> = {};
  const relegatedByLeague: Record<string, string[]> = {};
  const moved = new Set<string>();

  const addMovement = (team: PromotionClub, toLeague: string, reason: ClubMovement["reason"]) => {
    if (moved.has(team.id) || team.leagueId === toLeague) return;
    moved.add(team.id);
    movements.push({
      teamId: team.id,
      teamName: team.name,
      fromLeague: team.leagueId,
      toLeague,
      reason,
    });
    if (reason === "direct-promotion" || reason === "promotion-playoff") {
      (promotedByLeague[team.leagueId] ??= []).push(team.id);
    } else {
      (relegatedByLeague[team.leagueId] ??= []).push(team.id);
    }
  };

  const pointsOf = (leagueId: string, teamId: string): number | null => {
    const row = (input.standings[leagueId] ?? []).find((entry) => entry.teamId === teamId);
    return row && (row.played ?? 0) > 0 ? Number(row.points ?? 0) : null;
  };

  for (const boundary of boundaries) {
    const upper = rankingForDivision(boundary.upperLeague, input, effectiveTeamLeague);
    const lower = rankingForDivision(boundary.lowerLeague, input, effectiveTeamLeague);
    const neededUpper = Math.max(
      boundary.directDown,
      ...(boundary.survivalTies ?? []).map((tie) => tie.upperPosition),
      boundary.internalRelegationPlayoff?.positions[1] ?? 0,
    );
    const neededLower = Math.max(
      boundary.directUp,
      ...(boundary.promotionPlayoff?.candidatePositions ?? []),
      ...(boundary.survivalTies ?? []).map((tie) => tie.lowerPosition ?? 0),
    );
    if (upper.length < neededUpper || lower.length < neededLower) {
      skippedPyramids.push({
        country: boundary.country,
        reason: `${boundary.upperLeague}/${boundary.lowerLeague}: faltan equipos (${upper.length}/${lower.length}) para la frontera F2`,
      });
      continue;
    }
    const upperAt = (position: number) => upper[position - 1];
    const lowerAt = (position: number) => lower[position - 1];

    // Ascensos y descensos directos.
    for (let position = 1; position <= boundary.directUp; position += 1) {
      addMovement(lowerAt(position), boundary.upperLeague, "direct-promotion");
    }
    const overrideIds = input.relegationOverrides?.[boundary.id];
    const overrideTeams = overrideIds
      ? overrideIds
          .map((teamId) => upper.find((team) => team.id === teamId))
          .filter((team): team is PromotionClub => Boolean(team))
      : [];
    if (overrideTeams.length === boundary.directDown && boundary.directDown > 0) {
      // Descenso por promedios (Paraguay): bajan los indicados, no los
      // últimos de la tabla acumulativa.
      for (const team of overrideTeams) {
        addMovement(team, boundary.lowerLeague, "direct-relegation");
      }
    } else {
      for (let index = 0; index < boundary.directDown; index += 1) {
        addMovement(upper[upper.length - 1 - index], boundary.lowerLeague, "direct-relegation");
      }
    }

    // Playoff de ascenso de la división inferior.
    let promotionPlayoffWinner: SeededClub | null = null;
    if (boundary.promotionPlayoff) {
      const spec = boundary.promotionPlayoff;
      const conditional = boundary.conditionalDirectUp;
      let conditionalWinner: SeededClub | null = null;
      if (conditional) {
        const candidate = lowerAt(conditional.position);
        const next = lowerAt(conditional.position + 1);
        const candidatePoints = pointsOf(boundary.lowerLeague, candidate.id);
        const nextPoints = pointsOf(boundary.lowerLeague, next.id);
        if (
          candidatePoints != null &&
          nextPoints != null &&
          candidatePoints - nextPoints > conditional.marginOverNext
        ) {
          conditionalWinner = { team: candidate, seed: conditional.position };
        }
      }
      if (conditionalWinner) {
        // Serie B: el 3º supera al 4º por más de 14 puntos y asciende sin playoff.
        promotionPlayoffWinner = conditionalWinner;
      } else {
        const candidates = spec.candidatePositions.map((position) => ({
          team: lowerAt(position),
          seed: position,
        }));
        const playedWinnerId =
          input.tieWinners?.[`${boundary.id}:promotion`] ??
          input.tieWinners?.[`${boundary.id}:ladder`] ??
          input.playoffWinners?.[boundary.country];
        const playedWinner = playedWinnerId
          ? candidates.find((candidate) => candidate.team.id === playedWinnerId)
          : undefined;
        promotionPlayoffWinner =
          playedWinner ?? simulatePromotionBracket(boundary, spec, candidates, input, playoffTies);
      }
      const feedsSurvival = (boundary.survivalTies ?? []).some(
        (tie) => tie.lowerFromPromotionPlayoff,
      );
      if (promotionPlayoffWinner && !feedsSurvival) {
        addMovement(promotionPlayoffWinner.team, boundary.upperLeague, "promotion-playoff");
      }
    }

    // Barrages de permanencia: si gana el de abajo, intercambian plaza.
    for (const tie of boundary.survivalTies ?? []) {
      const upperTeam = upperAt(tie.upperPosition);
      const lowerSeeded: SeededClub | null = tie.lowerFromPromotionPlayoff
        ? promotionPlayoffWinner
        : tie.lowerPosition
          ? { team: lowerAt(tie.lowerPosition), seed: tie.lowerPosition }
          : null;
      if (!upperTeam || !lowerSeeded) continue;
      const playedWinnerId = input.tieWinners?.[`${boundary.id}:survival:${tie.upperPosition}`];
      let winnerId: string;
      if (playedWinnerId && [upperTeam.id, lowerSeeded.team.id].includes(playedWinnerId)) {
        winnerId = playedWinnerId;
      } else {
        const result = simulateF2Tie({ team: upperTeam, seed: tie.upperPosition }, lowerSeeded, {
          legs: tie.legs,
          tiebreak: tie.tiebreak,
          seed: stableSeed(
            `${input.seed}|${input.seasonStartYear}|${boundary.id}|survival-${tie.upperPosition}|${upperTeam.id}|${lowerSeeded.team.id}`,
          ),
          country: boundary.country,
          stage: `${boundary.id}-permanencia-${tie.upperPosition}`,
          boundaryId: boundary.id,
        });
        playoffTies.push(result);
        winnerId = result.winnerId;
      }
      if (winnerId === lowerSeeded.team.id) {
        addMovement(upperTeam, boundary.lowerLeague, "relegation-playoff");
        addMovement(lowerSeeded.team, boundary.upperLeague, "promotion-playoff");
      }
    }

    // Playoff interno de la superior (playout/spareggio): el perdedor
    // desciende y libera una plaza extra de ascenso si la frontera no la
    // cubre ya con su playoff de ascenso (Serie B contra Serie C).
    if (boundary.internalRelegationPlayoff) {
      const spec = boundary.internalRelegationPlayoff;
      const [betterPosition, worsePosition] = spec.positions;
      const better = upperAt(betterPosition);
      const worse = upperAt(worsePosition);
      const betterPoints = pointsOf(boundary.upperLeague, better.id);
      const worsePoints = pointsOf(boundary.upperLeague, worse.id);
      const gap = betterPoints != null && worsePoints != null ? betterPoints - worsePoints : null;
      const mustPlay = spec.onlyIfLevelOnPoints
        ? gap === 0
        : spec.maxPointsGap == null || gap == null || gap <= spec.maxPointsGap;
      let loser = worse;
      if (mustPlay) {
        const playedWinnerId = input.tieWinners?.[`${boundary.id}:internal`];
        let winnerId: string;
        if (playedWinnerId && [better.id, worse.id].includes(playedWinnerId)) {
          winnerId = playedWinnerId;
        } else {
          const result = simulateF2Tie(
            { team: better, seed: betterPosition },
            { team: worse, seed: worsePosition },
            {
              legs: spec.legs,
              tiebreak: spec.tiebreak,
              seed: stableSeed(
                `${input.seed}|${input.seasonStartYear}|${boundary.id}|internal|${better.id}|${worse.id}`,
              ),
              country: boundary.country,
              stage: `${boundary.id}-interno`,
              boundaryId: boundary.id,
            },
          );
          playoffTies.push(result);
          winnerId = result.winnerId;
        }
        loser = winnerId === better.id ? worse : better;
      }
      addMovement(loser, boundary.lowerLeague, "relegation-playoff");
      if (!boundary.promotionPlayoff) {
        // Plaza extra para el siguiente de la inferior (Serie C: 4º asciende).
        const extra = lowerAt(boundary.directUp + 1);
        if (extra) addMovement(extra, boundary.upperLeague, "promotion-playoff");
      }
    }
  }

  return {
    seasonStartYear: input.seasonStartYear,
    nextSeasonStartYear: input.seasonStartYear + 1,
    movements,
    promotedByLeague,
    relegatedByLeague,
    playoffTies,
    skippedPyramids,
  };
}

/**
 * Calcula los movimientos entre divisiones. Sin pirámides personalizadas
 * aplica las fronteras reales F2; con pirámides personalizadas sin
 * fronteras (o `formatVersion: "legacy"`, save anterior a F2) conserva el
 * comportamiento legacy de las 5 pirámides europeas.
 */
export function calculatePromotionRelegation(
  input: PromotionRelegationInput,
): PromotionRelegationResult {
  const explicitBoundaries =
    input.boundaries ?? input.pyramids?.flatMap((pyramid) => pyramid.boundaries ?? []);
  if (input.formatVersion === "legacy") {
    return calculateLegacyPromotionRelegation(input);
  }
  if (explicitBoundaries && explicitBoundaries.length > 0) {
    return calculateF2PromotionRelegation(input, explicitBoundaries);
  }
  if (input.pyramids && input.formatVersion !== "f2") {
    return calculateLegacyPromotionRelegation(input);
  }
  return calculateF2PromotionRelegation(input, DIVISION_BOUNDARIES);
}

/**
 * Clasificación de una división pool (jugada si el usuario descendió a ella,
 * simulada por fuerza/forma en caso contrario). La generación de fixtures
 * de barrage usa exactamente este orden para elegir al candidato pool.
 */
export function rankPoolDivision(
  leagueId: string,
  teams: readonly PromotionClub[],
  standings: PromotionRelegationInput["standings"],
  seed: number,
  seasonStartYear: number,
): PromotionClub[] {
  const input: PromotionRelegationInput = { seasonStartYear, seed, teams, standings };
  const effective = new Map(teams.map((team) => [team.id, team.leagueId] as const));
  return poolRanking(leagueId, input, effective);
}
