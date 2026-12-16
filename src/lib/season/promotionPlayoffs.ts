import { getAllTeamsIncludingPool, type LeagueId } from "@/data/teams";
import { sortStandings, type Fixture } from "@/lib/season";
import {
  getDomesticPlayoffCalendar,
  getF2PlayoffCalendar,
  getSeasonStartYear,
} from "@/lib/season/calendarFactory";
import type { SaveGame } from "@/lib/store";
import {
  DIVISION_BOUNDARIES,
  isPoolLeagueId,
  type DivisionBoundary,
  type LeaguePlayoffKind,
  type PlayoffTiebreakRule,
  type PromotionPlayoffSpec,
} from "@/lib/leagueFormats/playoffFormats";
import { rankPoolDivision } from "./promotionRelegationCore";
import { SPLIT_LEAGUE_IDS } from "@/lib/leagueFormats/splitFormats";
import {
  getLeaguePlayoffWinner as getLeaguePlayoffWinnerShared,
  resolvePlayoffTieWinner as resolvePlayoffTieWinnerShared,
} from "@/lib/leagueFormats/playoffWinner";

/**
 * Generación de fixtures jugables/simulables de playoffs F2.
 *
 * Los playoffs viven en `cupFixtures[liga anfitriona]` con metadatos
 * `promotionPlayoff`, reutilizando calendario, pantalla de partido, stats y
 * simulación de fondo existentes. Cada frontera de
 * `leagueFormats/playoffFormats.ts` genera su cuadro cuando la temporada
 * regular termina; las rondas siguientes nacen cuando la anterior se
 * resuelve. Lo no jugado al rollover lo simula el motor de movimientos con
 * la misma estructura y reglas de desempate (ventaja deportiva incluida).
 *
 * Saves anteriores a F2 (sin metadatos de fase en ligas sin split) conservan
 * los playoffs legacy de España, Inglaterra (Championship 3º-6º), Francia y
 * Alemania hasta el rollover.
 */

export type PromotionPlayoffCountry = string;
export type PromotionPlayoffStage = string;
export type PromotionPlayoffMeta = NonNullable<Fixture["promotionPlayoff"]>;

type Seeded = { teamId: string; seed: number };

function regularSeasonIsComplete(save: SaveGame, league: string): boolean {
  const list = save.fixtures?.[league as LeagueId];
  return Array.isArray(list) && list.length > 0 && list.every((fixture) => Boolean(fixture.result));
}

function maxMatchday(save: SaveGame, league: string): number {
  const list = save.fixtures?.[league as LeagueId] ?? [];
  return list.reduce((max, fixture) => Math.max(max, fixture.matchday || 0), 0);
}

function rankedTeamIds(save: SaveGame, league: string): string[] {
  const rows = Array.isArray(save.standings?.[league as LeagueId])
    ? save.standings[league as LeagueId]
    : [];
  return sortStandings(rows, league, save.fixtures?.[league as LeagueId] ?? []).map(
    (row) => row.teamId,
  );
}

function pointsAtPosition(save: SaveGame, league: string, position: number): number | null {
  const ranked = rankedTeamIds(save, league);
  const teamId = ranked[position - 1];
  if (!teamId) return null;
  const row = (save.standings?.[league as LeagueId] ?? []).find((entry) => entry.teamId === teamId);
  return row && row.played > 0 ? row.points : null;
}

function poolRankedTeamIds(save: SaveGame, poolLeague: string): string[] {
  const overrides = save.teamLeagueOverrides ?? {};
  const teams = getAllTeamsIncludingPool({ teamLeagueOverrides: {} }).map((team) => ({
    id: team.id,
    name: team.name,
    leagueId: overrides[team.id] ?? team.league,
    att: team.att,
    mid: team.mid,
    def: team.def,
  }));
  return rankPoolDivision(
    poolLeague,
    teams,
    save.standings ?? {},
    Number.isSafeInteger(save.calendarSeed) ? Number(save.calendarSeed) : 1,
    getSeasonStartYear(save.season),
  ).map((team) => team.id);
}

function divisionRankedTeamIds(save: SaveGame, league: string): string[] {
  return isPoolLeagueId(league) ? poolRankedTeamIds(save, league) : rankedTeamIds(save, league);
}

function allPlayoffFixtures(save: Pick<SaveGame, "cupFixtures">): Fixture[] {
  return Object.values(save.cupFixtures ?? {})
    .filter(Array.isArray)
    .flatMap((list) => list as Fixture[])
    .filter((fixture) => Boolean(fixture.promotionPlayoff));
}

function tieFixtures(save: Pick<SaveGame, "cupFixtures">, tieId: string): Fixture[] {
  return allPlayoffFixtures(save).filter((fixture) => fixture.promotionPlayoff?.tieId === tieId);
}

function addFixtures(save: SaveGame, hostLeague: string, fixtures: Fixture[]): SaveGame {
  const fresh = fixtures.filter((fixture) =>
    tieFixtures(save, fixture.promotionPlayoff!.tieId).every(
      (existing) => existing.promotionPlayoff?.leg !== fixture.promotionPlayoff?.leg,
    ),
  );
  if (fresh.length === 0) return save;
  const list = Array.isArray(save.cupFixtures?.[hostLeague as LeagueId])
    ? save.cupFixtures[hostLeague as LeagueId]
    : [];
  return {
    ...save,
    cupFixtures: { ...save.cupFixtures, [hostLeague]: [...list, ...fresh] },
  };
}

type TieParams = {
  country: string;
  seasonStartYear: number;
  tieId: string;
  stage: string;
  label: string;
  hostLeague: string;
  a: Seeded;
  b: Seeded;
  legs: 1 | 2;
  dates: [string, string?];
  matchdays: [number, number?];
  tiebreak: PlayoffTiebreakRule;
  boundaryId?: string;
  leaguePlayoffKind?: LeaguePlayoffKind;
  singleLegHomeId?: string;
};

function makeTieFixtures(params: TieParams): Fixture[] {
  const better = params.a.seed <= params.b.seed ? params.a : params.b;
  const worse = better === params.a ? params.b : params.a;
  const make = (
    leg: 1 | 2,
    home: Seeded,
    away: Seeded,
    date: string,
    matchday: number,
  ): Fixture => ({
    id: `promotion-playoff:${params.seasonStartYear}:${params.country}:${params.tieId}:leg${leg}`,
    competition: "cup",
    league: params.hostLeague as LeagueId,
    matchday,
    round: `${params.label}${params.legs === 2 ? (leg === 1 ? " · Ida" : " · Vuelta") : ""}`,
    date,
    homeId: home.teamId,
    awayId: away.teamId,
    promotionPlayoff: {
      country: params.country,
      seasonStartYear: params.seasonStartYear,
      tieId: params.tieId,
      stage: params.stage,
      leg,
      homeSeed: home.seed,
      awaySeed: away.seed,
      boundaryId: params.boundaryId,
      leaguePlayoffKind: params.leaguePlayoffKind,
      tiebreak: params.tiebreak,
      hostLeague: params.hostLeague,
    },
  });
  if (params.legs === 1) {
    const home = params.singleLegHomeId === worse.teamId ? worse : better;
    const away = home === better ? worse : better;
    return [make(1, home, away, params.dates[0], params.matchdays[0])];
  }
  return [
    make(1, worse, better, params.dates[0], params.matchdays[0]),
    make(
      2,
      better,
      worse,
      params.dates[1] ?? params.dates[0],
      params.matchdays[1] ?? params.matchdays[0] + 1,
    ),
  ];
}

export const resolvePlayoffTieWinner = resolvePlayoffTieWinnerShared;

function winnerSeeded(save: SaveGame, tieId: string, participants: Seeded[]): Seeded | null {
  const winnerId = resolvePlayoffTieWinner(tieFixtures(save, tieId));
  if (!winnerId) return null;
  return participants.find((participant) => participant.teamId === winnerId) ?? null;
}

type BracketRound = Array<{
  tieKey: string;
  stage: string;
  legs: 1 | 2;
  dates: [string, string?];
  matchdays: [number, number?];
  a: Seeded;
  b: Seeded;
  label: string;
  singleLegHomeId?: string;
}>;

/**
 * Genera la primera ronda no creada de un cuadro; las siguientes nacen en
 * llamadas posteriores cuando los ganadores ya se conocen.
 */
function ensureBracket(
  save: SaveGame,
  params: {
    country: string;
    hostLeague: string;
    tiebreak: PlayoffTiebreakRule;
    boundaryId?: string;
    leaguePlayoffKind?: LeaguePlayoffKind;
    rounds: (winners: Map<string, Seeded>) => BracketRound[] | null;
  },
): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  // Resolver ganadores conocidos iterando las rondas definidas.
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const winners = new Map<string, Seeded>();
    const rounds = params.rounds(winners);
    if (!rounds) return save;
    let created = false;
    for (const round of rounds) {
      for (const tie of round) {
        const tieId = tie.tieKey;
        const existing = tieFixtures(save, tieId);
        if (existing.length === 0) {
          save = addFixtures(
            save,
            params.hostLeague,
            makeTieFixtures({
              country: params.country,
              seasonStartYear,
              tieId,
              stage: tie.stage,
              label: tie.label,
              hostLeague: params.hostLeague,
              a: tie.a,
              b: tie.b,
              legs: tie.legs,
              dates: tie.dates,
              matchdays: tie.matchdays,
              tiebreak: params.tiebreak,
              boundaryId: params.boundaryId,
              leaguePlayoffKind: params.leaguePlayoffKind,
              singleLegHomeId: tie.singleLegHomeId,
            }),
          );
          created = true;
        }
        const winner = winnerSeeded(save, tieId, [tie.a, tie.b]);
        if (winner) winners.set(tieKeyName(tieId), winner);
      }
    }
    if (!created) return save;
    // Si se creó una ronda nueva, puede desbloquear la siguiente en la
    // misma llamada solo si ya hay resultados (no es el caso habitual).
    const nextRounds = params.rounds(winners);
    const pending = (nextRounds ?? [])
      .flat()
      .some((tie) => tieFixtures(save, tie.tieKey).length === 0);
    if (!pending) return save;
  }
  return save;
}

function tieKeyName(tieId: string): string {
  return tieId.split(":").slice(-1)[0];
}

function promotionBracketRounds(
  boundary: DivisionBoundary,
  spec: PromotionPlayoffSpec,
  candidates: Seeded[],
  save: SaveGame,
): (winners: Map<string, Seeded>) => BracketRound[] | null {
  const calendar = getF2PlayoffCalendar(getSeasonStartYear(save.season));
  const bySeed = new Map(candidates.map((candidate) => [candidate.seed, candidate] as const));
  const seeds = spec.candidatePositions;
  const at = (position: number) => bySeed.get(position)!;
  const prefix = `${boundary.id}:promotion`;
  const tie = (
    name: string,
    stage: string,
    legs: 1 | 2,
    dates: [string, string?],
    matchdays: [number, number?],
    a: Seeded,
    b: Seeded,
    singleLegHomeId?: string,
  ) => ({
    tieKey: `${prefix}:${name}`,
    stage,
    legs,
    dates,
    matchdays,
    a,
    b,
    label: spec.label,
    singleLegHomeId,
  });

  return (winners) => {
    // Los ganadores se resuelven desde los fixtures ya jugados.
    const winnerOf = (name: string, participants: Seeded[]) =>
      winners.get(name) ?? winnerSeeded(save, `${prefix}:${name}`, participants);
    switch (spec.kind) {
      case "semis-double-final": {
        const rounds: BracketRound[] = [
          [
            tie(
              "semi1",
              "semifinal",
              2,
              [calendar.semifinalLeg1, calendar.semifinalLeg2],
              [901, 902],
              at(seeds[0]),
              at(seeds[3]),
            ),
            tie(
              "semi2",
              "semifinal",
              2,
              [calendar.semifinalLeg1, calendar.semifinalLeg2],
              [901, 902],
              at(seeds[1]),
              at(seeds[2]),
            ),
          ],
        ];
        const semi1 = winnerOf("semi1", [at(seeds[0]), at(seeds[3])]);
        const semi2 = winnerOf("semi2", [at(seeds[1]), at(seeds[2])]);
        if (semi1 && semi2) {
          rounds.push([
            spec.finalSingleLeg
              ? tie("final", "final", 1, [calendar.singleLegFinal], [903], semi1, semi2)
              : tie(
                  "final",
                  "final",
                  2,
                  [calendar.finalLeg1, calendar.finalLeg2],
                  [903, 904],
                  semi1,
                  semi2,
                ),
          ]);
        }
        return rounds;
      }
      case "eliminators-semis-double-final-single": {
        const rounds: BracketRound[] = [
          [
            tie(
              "elim1",
              "eliminator",
              1,
              [calendar.preliminary],
              [900],
              at(seeds[2]),
              at(seeds[5]),
            ),
            tie(
              "elim2",
              "eliminator",
              1,
              [calendar.preliminary],
              [900],
              at(seeds[3]),
              at(seeds[4]),
            ),
          ],
        ];
        const elim1 = winnerOf("elim1", [at(seeds[2]), at(seeds[5])]);
        const elim2 = winnerOf("elim2", [at(seeds[3]), at(seeds[4])]);
        if (elim1 && elim2) {
          const ordered = [elim1, elim2].sort((x, y) => x.seed - y.seed);
          rounds.push([
            tie(
              "semi1",
              "semifinal",
              2,
              [calendar.semifinalLeg1, calendar.semifinalLeg2],
              [901, 902],
              at(seeds[0]),
              ordered[1],
            ),
            tie(
              "semi2",
              "semifinal",
              2,
              [calendar.semifinalLeg1, calendar.semifinalLeg2],
              [901, 902],
              at(seeds[1]),
              ordered[0],
            ),
          ]);
          const semi1 = winnerOf("semi1", [at(seeds[0]), ordered[1]]);
          const semi2 = winnerOf("semi2", [at(seeds[1]), ordered[0]]);
          if (semi1 && semi2) {
            rounds.push([tie("final", "final", 1, [calendar.singleLegFinal], [903], semi1, semi2)]);
          }
        }
        return rounds;
      }
      case "preliminary-semis-final-double": {
        const rounds: BracketRound[] = [
          [
            tie(
              "prelim1",
              "preliminary",
              1,
              [calendar.preliminary],
              [900],
              at(seeds[2]),
              at(seeds[5]),
            ),
            tie(
              "prelim2",
              "preliminary",
              1,
              [calendar.preliminary],
              [900],
              at(seeds[3]),
              at(seeds[4]),
            ),
          ],
        ];
        const prelim1 = winnerOf("prelim1", [at(seeds[2]), at(seeds[5])]);
        const prelim2 = winnerOf("prelim2", [at(seeds[3]), at(seeds[4])]);
        if (prelim1 && prelim2) {
          rounds.push([
            tie(
              "semi1",
              "semifinal",
              2,
              [calendar.semifinalLeg1, calendar.semifinalLeg2],
              [901, 902],
              at(seeds[0]),
              prelim2,
            ),
            tie(
              "semi2",
              "semifinal",
              2,
              [calendar.semifinalLeg1, calendar.semifinalLeg2],
              [901, 902],
              at(seeds[1]),
              prelim1,
            ),
          ]);
          const semi1 = winnerOf("semi1", [at(seeds[0]), prelim2]);
          const semi2 = winnerOf("semi2", [at(seeds[1]), prelim1]);
          if (semi1 && semi2) {
            rounds.push([
              tie(
                "final",
                "final",
                2,
                [calendar.finalLeg1, calendar.finalLeg2],
                [903, 904],
                semi1,
                semi2,
              ),
            ]);
          }
        }
        return rounds;
      }
      case "ladder-single": {
        const ladderPrefix = `${boundary.id}:ladder`;
        const rounds: BracketRound[] = [
          [
            {
              tieKey: `${ladderPrefix}:semi`,
              stage: "ladder",
              legs: 1,
              dates: [calendar.ladderLeg1],
              matchdays: [905],
              a: at(seeds[1]),
              b: at(seeds[2]),
              label: spec.label,
            },
          ],
        ];
        const semiWinner =
          winners.get("semi") ??
          winnerSeeded(save, `${ladderPrefix}:semi`, [at(seeds[1]), at(seeds[2])]);
        if (semiWinner) {
          rounds.push([
            {
              tieKey: `${ladderPrefix}:final`,
              stage: "ladder",
              legs: 1,
              dates: [calendar.ladderLeg2],
              matchdays: [906],
              a: at(seeds[0]),
              b: semiWinner,
              label: spec.label,
              singleLegHomeId: at(seeds[0]).teamId,
            },
          ]);
        }
        return rounds;
      }
      case "semis-final-single": {
        const rounds: BracketRound[] = [
          [
            tie(
              "semi1",
              "semifinal",
              1,
              [calendar.semifinalLeg1],
              [901],
              at(seeds[0]),
              at(seeds[3]),
            ),
            tie(
              "semi2",
              "semifinal",
              1,
              [calendar.semifinalLeg1],
              [901],
              at(seeds[1]),
              at(seeds[2]),
            ),
          ],
        ];
        const semi1 = winnerOf("semi1", [at(seeds[0]), at(seeds[3])]);
        const semi2 = winnerOf("semi2", [at(seeds[1]), at(seeds[2])]);
        if (semi1 && semi2) {
          rounds.push([tie("final", "final", 1, [calendar.singleLegFinal], [903], semi1, semi2)]);
        }
        return rounds;
      }
      case "ladder-turkey": {
        const rounds: BracketRound[] = [
          [
            tie(
              "quarter1",
              "quarterfinal",
              1,
              [calendar.quarterFinal],
              [900],
              at(seeds[1]),
              at(seeds[4]),
            ),
            tie(
              "quarter2",
              "quarterfinal",
              1,
              [calendar.quarterFinal],
              [900],
              at(seeds[2]),
              at(seeds[3]),
            ),
          ],
        ];
        const quarter1 = winnerOf("quarter1", [at(seeds[1]), at(seeds[4])]);
        const quarter2 = winnerOf("quarter2", [at(seeds[2]), at(seeds[3])]);
        if (quarter1 && quarter2) {
          rounds.push([
            tie("semi", "semifinal", 1, [calendar.semifinalLeg1], [901], quarter1, quarter2),
          ]);
          const semi = winnerOf("semi", [quarter1, quarter2]);
          if (semi) {
            rounds.push([
              tie(
                "final",
                "final",
                1,
                [calendar.singleLegFinal],
                [903],
                at(seeds[0]),
                semi,
                at(seeds[0]).teamId,
              ),
            ]);
          }
        }
        return rounds;
      }
      default:
        return null;
    }
  };
}

function ensureBoundaryPlayoffs(save: SaveGame, boundary: DivisionBoundary): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  const calendar = getF2PlayoffCalendar(seasonStartYear);
  const upperComplete = regularSeasonIsComplete(save, boundary.upperLeague);
  const lowerIsPool = isPoolLeagueId(boundary.lowerLeague);
  const lowerComplete = lowerIsPool || regularSeasonIsComplete(save, boundary.lowerLeague);
  const hostLeague = lowerIsPool ? boundary.upperLeague : boundary.lowerLeague;

  // Playoff de ascenso de la inferior.
  if (boundary.promotionPlayoff && lowerComplete) {
    const spec = boundary.promotionPlayoff;
    const conditional = boundary.conditionalDirectUp;
    let skipPlayoff = false;
    if (conditional) {
      const candidatePoints = pointsAtPosition(save, boundary.lowerLeague, conditional.position);
      const nextPoints = pointsAtPosition(save, boundary.lowerLeague, conditional.position + 1);
      if (
        candidatePoints != null &&
        nextPoints != null &&
        candidatePoints - nextPoints > conditional.marginOverNext
      ) {
        skipPlayoff = true;
      }
    }
    if (!skipPlayoff) {
      const ranked = divisionRankedTeamIds(save, boundary.lowerLeague);
      const candidates = spec.candidatePositions
        .map((position) => ({ teamId: ranked[position - 1], seed: position }))
        .filter((candidate) => Boolean(candidate.teamId));
      if (candidates.length === spec.candidatePositions.length) {
        save = ensureBracket(save, {
          country: boundary.country,
          hostLeague,
          tiebreak: spec.tiebreak,
          boundaryId: boundary.id,
          rounds: promotionBracketRounds(boundary, spec, candidates, save),
        });
      }
    }
  }

  // Barrages de permanencia.
  if (upperComplete && lowerComplete) {
    const upperRanked = rankedTeamIds(save, boundary.upperLeague);
    const lowerRanked = divisionRankedTeamIds(save, boundary.lowerLeague);
    for (const tie of boundary.survivalTies ?? []) {
      const upperTeamId = upperRanked[tie.upperPosition - 1];
      if (!upperTeamId) continue;
      let lowerSeeded: Seeded | null = null;
      if (tie.lowerFromPromotionPlayoff) {
        const ladderFinal = tieFixtures(save, `${boundary.id}:ladder:final`);
        const winnerId = resolvePlayoffTieWinner(ladderFinal);
        if (!winnerId) continue;
        const seed =
          ladderFinal.find((fixture) => fixture.homeId === winnerId)?.promotionPlayoff?.homeSeed ??
          ladderFinal.find((fixture) => fixture.awayId === winnerId)?.promotionPlayoff?.awaySeed ??
          3;
        lowerSeeded = { teamId: winnerId, seed };
      } else if (tie.lowerPosition) {
        const teamId = lowerRanked[tie.lowerPosition - 1];
        if (!teamId) continue;
        lowerSeeded = { teamId, seed: tie.lowerPosition };
      }
      if (!lowerSeeded) continue;
      save = addFixtures(
        save,
        hostLeague,
        makeTieFixtures({
          country: boundary.country,
          seasonStartYear,
          tieId: `${boundary.id}:survival:${tie.upperPosition}`,
          stage: "survival",
          label: tie.label,
          hostLeague,
          a: { teamId: upperTeamId, seed: tie.upperPosition },
          b: lowerSeeded,
          legs: tie.legs,
          dates:
            tie.legs === 2
              ? [calendar.survivalLeg1, calendar.survivalLeg2]
              : [calendar.survivalLeg2],
          matchdays: tie.legs === 2 ? [911, 912] : [912],
          tiebreak: tie.tiebreak,
          boundaryId: boundary.id,
        }),
      );
    }
  }

  // Playoff interno (playout Serie B / spareggio Serie A).
  if (upperComplete && boundary.internalRelegationPlayoff) {
    const spec = boundary.internalRelegationPlayoff;
    const [betterPosition, worsePosition] = spec.positions;
    const betterPoints = pointsAtPosition(save, boundary.upperLeague, betterPosition);
    const worsePoints = pointsAtPosition(save, boundary.upperLeague, worsePosition);
    const gap = betterPoints != null && worsePoints != null ? betterPoints - worsePoints : null;
    const mustPlay = spec.onlyIfLevelOnPoints
      ? gap === 0
      : spec.maxPointsGap == null || gap == null || gap <= spec.maxPointsGap;
    if (mustPlay) {
      const ranked = rankedTeamIds(save, boundary.upperLeague);
      const betterId = ranked[betterPosition - 1];
      const worseId = ranked[worsePosition - 1];
      if (betterId && worseId) {
        save = addFixtures(
          save,
          boundary.upperLeague,
          makeTieFixtures({
            country: boundary.country,
            seasonStartYear,
            tieId: `${boundary.id}:internal`,
            stage: "internal",
            label: spec.label,
            hostLeague: boundary.upperLeague,
            a: { teamId: betterId, seed: betterPosition },
            b: { teamId: worseId, seed: worsePosition },
            legs: spec.legs,
            dates:
              spec.legs === 2
                ? [calendar.survivalLeg1, calendar.survivalLeg2]
                : [calendar.survivalLeg2],
            matchdays: spec.legs === 2 ? [913, 914] : [914],
            tiebreak: spec.tiebreak,
            boundaryId: boundary.id,
          }),
        );
      }
    }
  }
  return save;
}

function ensureLeaguePlayoffs(save: SaveGame): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  const calendar = getF2PlayoffCalendar(seasonStartYear);

  // Eredivisie: playoff europeo 5º-8º por la plaza UECL.
  if (regularSeasonIsComplete(save, "eredivisie")) {
    const ranked = rankedTeamIds(save, "eredivisie");
    const cupChampion = save.cupChampion?.eredivisie ?? null;
    const candidates = ranked
      .slice(4)
      .filter((teamId) => teamId !== cupChampion)
      .slice(0, 4)
      .map((teamId) => ({ teamId, seed: ranked.indexOf(teamId) + 1 }));
    if (candidates.length === 4) {
      save = ensureBracket(save, {
        country: "Países Bajos",
        hostLeague: "eredivisie",
        tiebreak: "penalties",
        leaguePlayoffKind: "eredivisie-europe",
        rounds: (winners) => {
          const rounds: BracketRound[] = [
            [
              {
                tieKey: "eredivisie-europe:semi1",
                stage: "european-semifinal",
                legs: 1,
                dates: [calendar.semifinalLeg1],
                matchdays: [921],
                a: candidates[0],
                b: candidates[3],
                label: "Playoff europeo Eredivisie · Semifinal",
              },
              {
                tieKey: "eredivisie-europe:semi2",
                stage: "european-semifinal",
                legs: 1,
                dates: [calendar.semifinalLeg1],
                matchdays: [921],
                a: candidates[1],
                b: candidates[2],
                label: "Playoff europeo Eredivisie · Semifinal",
              },
            ],
          ];
          const semi1 =
            winners.get("semi1") ??
            winnerSeeded(save, "eredivisie-europe:semi1", [candidates[0], candidates[3]]);
          const semi2 =
            winners.get("semi2") ??
            winnerSeeded(save, "eredivisie-europe:semi2", [candidates[1], candidates[2]]);
          if (semi1 && semi2) {
            rounds.push([
              {
                tieKey: "eredivisie-europe:final",
                stage: "european-final",
                legs: 1,
                dates: [calendar.singleLegFinal],
                matchdays: [923],
                a: semi1,
                b: semi2,
                label: "Playoff europeo Eredivisie · Final",
              },
            ]);
          }
          return rounds;
        },
      });
    }
  }

  // A-League Finals: elimination únicas, semis dobles resembradas, Grand Final.
  if (regularSeasonIsComplete(save, "aleague") && maxMatchday(save, "aleague") === 26) {
    const ranked = rankedTeamIds(save, "aleague");
    const seeded = (position: number): Seeded => ({ teamId: ranked[position - 1], seed: position });
    if (ranked.length >= 6) {
      save = ensureBracket(save, {
        country: "Australia",
        hostLeague: "aleague",
        tiebreak: "penalties",
        leaguePlayoffKind: "aleague-finals",
        rounds: (winners) => {
          const rounds: BracketRound[] = [
            [
              {
                tieKey: "aleague-finals:elim1",
                stage: "elimination",
                legs: 1,
                dates: [calendar.preliminary],
                matchdays: [930],
                a: seeded(3),
                b: seeded(6),
                label: "A-League Finals · Elimination 3º-6º",
              },
              {
                tieKey: "aleague-finals:elim2",
                stage: "elimination",
                legs: 1,
                dates: [calendar.preliminary],
                matchdays: [930],
                a: seeded(4),
                b: seeded(5),
                label: "A-League Finals · Elimination 4º-5º",
              },
            ],
          ];
          const elim1 =
            winners.get("elim1") ??
            winnerSeeded(save, "aleague-finals:elim1", [seeded(3), seeded(6)]);
          const elim2 =
            winners.get("elim2") ??
            winnerSeeded(save, "aleague-finals:elim2", [seeded(4), seeded(5)]);
          if (elim1 && elim2) {
            const ordered = [elim1, elim2].sort((x, y) => x.seed - y.seed);
            rounds.push([
              {
                tieKey: "aleague-finals:semi1",
                stage: "semifinal",
                legs: 2,
                dates: [calendar.semifinalLeg1, calendar.semifinalLeg2],
                matchdays: [931, 932],
                a: seeded(1),
                b: ordered[1],
                label: "A-League Finals · Semifinal",
              },
              {
                tieKey: "aleague-finals:semi2",
                stage: "semifinal",
                legs: 2,
                dates: [calendar.semifinalLeg1, calendar.semifinalLeg2],
                matchdays: [931, 932],
                a: seeded(2),
                b: ordered[0],
                label: "A-League Finals · Semifinal",
              },
            ]);
            const semi1 =
              winners.get("semi1") ??
              winnerSeeded(save, "aleague-finals:semi1", [seeded(1), ordered[1]]);
            const semi2 =
              winners.get("semi2") ??
              winnerSeeded(save, "aleague-finals:semi2", [seeded(2), ordered[0]]);
            if (semi1 && semi2) {
              rounds.push([
                {
                  tieKey: "aleague-finals:final",
                  stage: "grand-final",
                  legs: 1,
                  dates: [calendar.singleLegFinal],
                  matchdays: [933],
                  a: semi1,
                  b: semi2,
                  label: "A-League Grand Final",
                },
              ]);
            }
          }
          return rounds;
        },
      });
    }
  }

  // ISL Cup: knockouts únicos 3º-6º/4º-5º, semis dobles cuadro fijo, final.
  if (regularSeasonIsComplete(save, "isl") && maxMatchday(save, "isl") === 26) {
    const ranked = rankedTeamIds(save, "isl");
    const seeded = (position: number): Seeded => ({ teamId: ranked[position - 1], seed: position });
    if (ranked.length >= 6) {
      save = ensureBracket(save, {
        country: "India",
        hostLeague: "isl",
        tiebreak: "penalties",
        leaguePlayoffKind: "isl-cup",
        rounds: (winners) => {
          const rounds: BracketRound[] = [
            [
              {
                tieKey: "isl-cup:knockout1",
                stage: "knockout",
                legs: 1,
                dates: [calendar.preliminary],
                matchdays: [940],
                a: seeded(3),
                b: seeded(6),
                label: "ISL Cup · Knockout 3º-6º",
              },
              {
                tieKey: "isl-cup:knockout2",
                stage: "knockout",
                legs: 1,
                dates: [calendar.preliminary],
                matchdays: [940],
                a: seeded(4),
                b: seeded(5),
                label: "ISL Cup · Knockout 4º-5º",
              },
            ],
          ];
          const knockout1 =
            winners.get("knockout1") ??
            winnerSeeded(save, "isl-cup:knockout1", [seeded(3), seeded(6)]);
          const knockout2 =
            winners.get("knockout2") ??
            winnerSeeded(save, "isl-cup:knockout2", [seeded(4), seeded(5)]);
          if (knockout1 && knockout2) {
            rounds.push([
              {
                tieKey: "isl-cup:semi1",
                stage: "semifinal",
                legs: 2,
                dates: [calendar.semifinalLeg1, calendar.semifinalLeg2],
                matchdays: [941, 942],
                a: seeded(1),
                b: knockout2,
                label: "ISL Cup · Semifinal",
              },
              {
                tieKey: "isl-cup:semi2",
                stage: "semifinal",
                legs: 2,
                dates: [calendar.semifinalLeg1, calendar.semifinalLeg2],
                matchdays: [941, 942],
                a: seeded(2),
                b: knockout1,
                label: "ISL Cup · Semifinal",
              },
            ]);
            const semi1 =
              winners.get("semi1") ?? winnerSeeded(save, "isl-cup:semi1", [seeded(1), knockout2]);
            const semi2 =
              winners.get("semi2") ?? winnerSeeded(save, "isl-cup:semi2", [seeded(2), knockout1]);
            if (semi1 && semi2) {
              rounds.push([
                {
                  tieKey: "isl-cup:final",
                  stage: "final",
                  legs: 1,
                  dates: [calendar.singleLegFinal],
                  matchdays: [943],
                  a: semi1,
                  b: semi2,
                  label: "ISL Cup · Final",
                },
              ]);
            }
          }
          return rounds;
        },
      });
    }
  }

  // Spareggio por el título (Serie A) y definición chilena: empate a puntos
  // en la cima, partido único con prórroga y penaltis.
  const titlePlayoffs: Array<{
    league: string;
    country: string;
    kind: LeaguePlayoffKind;
    label: string;
  }> = [
    {
      league: "seriea",
      country: "Italia",
      kind: "seriea-title-spareggio",
      label: "Spareggio por el título Serie A",
    },
    {
      league: "chileprimera",
      country: "Chile",
      kind: "chile-definition",
      label: "Partido de definición Chile",
    },
  ];
  for (const titlePlayoff of titlePlayoffs) {
    if (!regularSeasonIsComplete(save, titlePlayoff.league)) continue;
    const firstPoints = pointsAtPosition(save, titlePlayoff.league, 1);
    const secondPoints = pointsAtPosition(save, titlePlayoff.league, 2);
    if (firstPoints == null || firstPoints !== secondPoints) continue;
    const ranked = rankedTeamIds(save, titlePlayoff.league);
    if (ranked.length < 2) continue;
    save = addFixtures(
      save,
      titlePlayoff.league,
      makeTieFixtures({
        country: titlePlayoff.country,
        seasonStartYear,
        tieId: `${titlePlayoff.kind}:final`,
        stage: titlePlayoff.kind === "seriea-title-spareggio" ? "spareggio" : "definition",
        label: titlePlayoff.label,
        hostLeague: titlePlayoff.league,
        a: { teamId: ranked[0], seed: 1 },
        b: { teamId: ranked[1], seed: 2 },
        legs: 1,
        dates: [calendar.singleLegFinal],
        matchdays: [950],
        tiebreak: "penalties",
        leaguePlayoffKind: titlePlayoff.kind,
      }),
    );
  }
  return save;
}

// ---------------------------------------------------------------------------
// Playoffs legacy (save anterior a F2): España, Inglaterra 3º-6º, Francia y
// Alemania con los ids y fechas históricos.
// ---------------------------------------------------------------------------

function ensureLegacyPlayoffs(save: SaveGame): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  const calendar = getDomesticPlayoffCalendar(seasonStartYear);
  const legacyTie = (
    country: string,
    hostLeague: string,
    tieId: string,
    stage: string,
    label: string,
    a: Seeded,
    b: Seeded,
    legs: 1 | 2,
    dates: [string, string?],
    matchdays: [number, number?],
  ) => {
    save = addFixtures(
      save,
      hostLeague,
      makeTieFixtures({
        country,
        seasonStartYear,
        tieId,
        stage,
        label,
        hostLeague,
        a,
        b,
        legs,
        dates,
        matchdays,
        tiebreak: "penalties",
      }),
    );
  };

  if (regularSeasonIsComplete(save, "laliga2")) {
    const ranked = rankedTeamIds(save, "laliga2");
    if (ranked.length >= 6) {
      legacyTie(
        "España",
        "laliga2",
        "es-laliga2-sf-3-6",
        "semifinal",
        "Playoff ascenso · Semifinal 3.º-6.º",
        { teamId: ranked[2], seed: 3 },
        { teamId: ranked[5], seed: 6 },
        2,
        [calendar.semifinalLeg1, calendar.semifinalLeg2],
        [901, 902],
      );
      legacyTie(
        "España",
        "laliga2",
        "es-laliga2-sf-4-5",
        "semifinal",
        "Playoff ascenso · Semifinal 4.º-5.º",
        { teamId: ranked[3], seed: 4 },
        { teamId: ranked[4], seed: 5 },
        2,
        [calendar.semifinalLeg1, calendar.semifinalLeg2],
        [901, 902],
      );
      const semi1 = winnerSeeded(save, "es-laliga2-sf-3-6", [
        { teamId: ranked[2], seed: 3 },
        { teamId: ranked[5], seed: 6 },
      ]);
      const semi2 = winnerSeeded(save, "es-laliga2-sf-4-5", [
        { teamId: ranked[3], seed: 4 },
        { teamId: ranked[4], seed: 5 },
      ]);
      if (semi1 && semi2) {
        legacyTie(
          "España",
          "laliga2",
          "es-laliga2-final",
          "final",
          "Playoff ascenso · Final",
          semi1,
          semi2,
          2,
          [calendar.finalLeg1, calendar.finalLeg2],
          [903, 904],
        );
      }
    }
  }

  if (regularSeasonIsComplete(save, "championship")) {
    const ranked = rankedTeamIds(save, "championship");
    if (ranked.length >= 6) {
      legacyTie(
        "Inglaterra",
        "championship",
        "en-championship-sf-3-6",
        "semifinal",
        "Playoff ascenso Championship · Semifinal 3.º-6.º",
        { teamId: ranked[2], seed: 3 },
        { teamId: ranked[5], seed: 6 },
        2,
        [calendar.semifinalLeg1, calendar.semifinalLeg2],
        [931, 932],
      );
      legacyTie(
        "Inglaterra",
        "championship",
        "en-championship-sf-4-5",
        "semifinal",
        "Playoff ascenso Championship · Semifinal 4.º-5.º",
        { teamId: ranked[3], seed: 4 },
        { teamId: ranked[4], seed: 5 },
        2,
        [calendar.semifinalLeg1, calendar.semifinalLeg2],
        [931, 932],
      );
      const semi1 = winnerSeeded(save, "en-championship-sf-3-6", [
        { teamId: ranked[2], seed: 3 },
        { teamId: ranked[5], seed: 6 },
      ]);
      const semi2 = winnerSeeded(save, "en-championship-sf-4-5", [
        { teamId: ranked[3], seed: 4 },
        { teamId: ranked[4], seed: 5 },
      ]);
      if (semi1 && semi2) {
        legacyTie(
          "Inglaterra",
          "championship",
          "en-championship-final",
          "final",
          "Playoff ascenso Championship · Final",
          semi1,
          semi2,
          1,
          [calendar.singleLegFinal],
          [933],
        );
      }
    }
  }

  if (regularSeasonIsComplete(save, "ligue1") && regularSeasonIsComplete(save, "ligue2")) {
    const upper = rankedTeamIds(save, "ligue1");
    const lower = rankedTeamIds(save, "ligue2");
    if (upper.length >= 3 && lower.length >= 3) {
      legacyTie(
        "Francia",
        "ligue2",
        "fr-ligue1-ligue2-survival",
        "survival",
        "Playoff permanencia Ligue 1-Ligue 2",
        { teamId: upper[upper.length - 3], seed: upper.length - 2 },
        { teamId: lower[2], seed: 3 },
        2,
        [calendar.survivalLeg1, calendar.survivalLeg2],
        [911, 912],
      );
    }
  }

  if (regularSeasonIsComplete(save, "bundesliga") && regularSeasonIsComplete(save, "bundesliga2")) {
    const upper = rankedTeamIds(save, "bundesliga");
    const lower = rankedTeamIds(save, "bundesliga2");
    if (upper.length >= 3 && lower.length >= 3) {
      legacyTie(
        "Alemania",
        "bundesliga2",
        "de-bundesliga-bundesliga2-survival",
        "survival",
        "Playoff permanencia Bundesliga-2. Bundesliga",
        { teamId: upper[upper.length - 3], seed: upper.length - 2 },
        { teamId: lower[2], seed: 3 },
        2,
        [calendar.survivalLeg1, calendar.survivalLeg2],
        [921, 922],
      );
    }
  }
  return save;
}

function saveUsesF2Playoffs(save: SaveGame): boolean {
  const fixtures = save.fixtures ?? {};
  for (const leagueId of ["championship", "premier", "laliga", "eredivisie"]) {
    const list = fixtures[leagueId as LeagueId];
    if (Array.isArray(list) && list.length > 0) {
      return list.some((fixture) => Boolean(fixture.phaseId));
    }
  }
  // Save parcial sin esas ligas: cualquier liga sin split con metadatos de
  // fase regular es F2 (las ligas split ya llevaban phaseId desde F1).
  for (const [leagueId, list] of Object.entries(fixtures)) {
    if (SPLIT_LEAGUE_IDS.includes(leagueId) || !Array.isArray(list) || list.length === 0) continue;
    return list.some((fixture) => Boolean(fixture.phaseId));
  }
  return false;
}

function scheduledPromotionPlayoffDate(
  meta: PromotionPlayoffMeta,
  calendar: ReturnType<typeof getDomesticPlayoffCalendar>,
): string {
  if (meta.boundaryId || meta.leaguePlayoffKind) return "";
  if (meta.country === "España" || meta.country === "Inglaterra") {
    if (meta.stage === "semifinal")
      return meta.leg === 1 ? calendar.semifinalLeg1 : calendar.semifinalLeg2;
    if (meta.stage === "final") {
      if (meta.country === "Inglaterra") return calendar.singleLegFinal;
      return meta.leg === 1 ? calendar.finalLeg1 : calendar.finalLeg2;
    }
  }
  if ((meta.country === "Francia" || meta.country === "Alemania") && meta.stage === "survival") {
    return meta.leg === 1 ? calendar.survivalLeg1 : calendar.survivalLeg2;
  }
  return "";
}

/**
 * Generate dated playoff legs after the regular seasons finish, and migrate
 * pending legacy fixtures from older saves to the current country-specific
 * windows. Played results and their historical dates are never changed.
 */
export function ensurePromotionPlayoffFixtures(save: SaveGame, _currentDate?: string): SaveGame {
  let next = saveUsesF2Playoffs(save)
    ? DIVISION_BOUNDARIES.reduce(
        (current, boundary) => ensureBoundaryPlayoffs(current, boundary),
        save,
      )
    : ensureLegacyPlayoffs(save);
  if (saveUsesF2Playoffs(next)) {
    next = ensureLeaguePlayoffs(next);
  }

  let fixturesChanged = false;
  const cupFixtures = { ...next.cupFixtures };
  for (const [leagueId, fixtures] of Object.entries(cupFixtures)) {
    if (!Array.isArray(fixtures)) continue;
    let leagueChanged = false;
    const updated = fixtures.map((fixture) => {
      const meta = fixture.promotionPlayoff;
      if (!meta || fixture.result) return fixture;
      const calendar = getDomesticPlayoffCalendar(
        meta.seasonStartYear || getSeasonStartYear(next.season),
      );
      const date = scheduledPromotionPlayoffDate(meta, calendar);
      if (!date || fixture.date === date) return fixture;
      leagueChanged = true;
      return { ...fixture, date };
    });
    if (leagueChanged) {
      cupFixtures[leagueId as LeagueId] = updated;
      fixturesChanged = true;
    }
  }

  return fixturesChanged ? { ...next, cupFixtures } : next;
}

/**
 * Ganadores ya jugados por clave de frontera para el motor de movimientos:
 * `<boundaryId>:promotion|ladder|survival:<posición>|internal`.
 */
export function getPlayedTieWinners(save: Pick<SaveGame, "cupFixtures">): Record<string, string> {
  const winners: Record<string, string> = {};
  const byTie = new Map<string, Fixture[]>();
  for (const fixture of allPlayoffFixtures(save)) {
    const tieId = fixture.promotionPlayoff!.tieId;
    byTie.set(tieId, [...(byTie.get(tieId) ?? []), fixture]);
  }
  for (const [tieId, fixtures] of byTie) {
    const winner = resolvePlayoffTieWinner(fixtures);
    if (!winner) continue;
    const meta = fixtures[0].promotionPlayoff!;
    if (meta.boundaryId) {
      if (tieId.endsWith(":promotion:final")) winners[`${meta.boundaryId}:promotion`] = winner;
      else if (tieId.endsWith(":ladder:final")) winners[`${meta.boundaryId}:ladder`] = winner;
      else if (tieId.includes(":survival:")) {
        const position = tieId.split(":survival:")[1];
        winners[`${meta.boundaryId}:survival:${position}`] = winner;
      } else if (tieId.endsWith(":internal")) winners[`${meta.boundaryId}:internal`] = winner;
      continue;
    }
    // Legacy sin boundaryId.
    if (meta.country === "España" && meta.stage === "final") {
      winners["laliga-laliga2:promotion"] = winner;
    } else if (meta.country === "Inglaterra" && meta.stage === "final") {
      winners["premier-championship:promotion"] = winner;
    } else if (meta.country === "Francia" && meta.stage === "survival") {
      winners["ligue1-ligue2:survival:16"] = winner;
    } else if (meta.country === "Alemania" && meta.stage === "survival") {
      winners["bundesliga-bundesliga2:survival:16"] = winner;
    }
  }
  return winners;
}

/** Ganador de un playoff interno de liga (Finals A-League, ISL Cup, europeo...). */
export function getLeaguePlayoffWinner(
  save: Pick<SaveGame, "cupFixtures">,
  kind: LeaguePlayoffKind,
): string | null {
  return getLeaguePlayoffWinnerShared(save as never, kind);
}

/** Winner IDs from the completed, played ties; used by the season rollover instead of random re-draws. */
export function getPlayedPromotionPlayoffWinners(
  save: Pick<SaveGame, "cupFixtures">,
): Partial<Record<string, string>> {
  const tieWinners = getPlayedTieWinners(save);
  const winners: Partial<Record<string, string>> = {};
  if (tieWinners["laliga-laliga2:promotion"])
    winners["España"] = tieWinners["laliga-laliga2:promotion"];
  if (tieWinners["premier-championship:promotion"]) {
    winners["Inglaterra"] = tieWinners["premier-championship:promotion"];
  }
  if (tieWinners["ligue1-ligue2:survival:16"])
    winners["Francia"] = tieWinners["ligue1-ligue2:survival:16"];
  if (tieWinners["bundesliga-bundesliga2:survival:16"]) {
    winners["Alemania"] = tieWinners["bundesliga-bundesliga2:survival:16"];
  }
  return winners;
}

/** Find a saved playable playoff fixture by its stable ID. */
export function findPromotionPlayoffFixture(
  save: Pick<SaveGame, "cupFixtures">,
  fixtureId: string,
): Fixture | null {
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    const match = list.find((fixture) => fixture.id === fixtureId && fixture.promotionPlayoff);
    if (match) return match;
  }
  return null;
}
