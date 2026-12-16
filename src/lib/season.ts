import { type LeagueId, teamById, teamsByLeague } from "@/data/teams";
import type { Player } from "@/data/players";
import { simulateMatch, type SimResult } from "@/lib/simulation";
import {
  INITIAL_SEASON_START_YEAR,
  createSeasonTeamOrder,
  scopedCalendarSeed,
  createSeededRandom,
  type SeasonCalendarOptions,
} from "@/lib/season/calendarFactory";
import { getLeagueFormat, getLeagueRegularFormat } from "@/lib/leagueFormat";
import { sortRowsWithTiebreaks, type TiebreakFixture } from "@/lib/leagueFormats/tiebreaks";
import type { PlayoffTiebreakRule } from "@/lib/leagueFormats/playoffFormats";
import { getSplitLeagueFormat } from "@/lib/leagueFormats/splitFormats";
import {
  generateShortOpeningFixtures,
  getShortLeagueFormat,
} from "@/lib/leagueFormats/shortTournaments";
import { generateMlsRegularFixtures, getMlsFormat } from "@/lib/leagueFormats/mlsFormat";

export type Competition = "league" | "cup" | "ucl";

export type EuropeanCompetition = "ucl" | "uel" | "uecl";

export type Fixture = {
  id: string;
  competition: Competition;
  league: LeagueId; // for league fixtures = that league; for cup = host league; for UCL = "all" via metadata
  matchday: number; // for league: 1..N; for cup/UCL: round number 1..M
  round?: string; // friendly label e.g. "R16", "QF", "SF", "Final"
  /** Actual calendar date used to play/simulate the fixture (ISO yyyy-mm-dd). */
  date?: string;
  homeId: string;
  awayId: string;
  result?: SimResult;
  /** European cup identity while reusing the Champions League match engine. */
  europeanCompetition?: EuropeanCompetition;
  /** Fase L: supercopa / Concacaf / Intercontinental / ronda clasificatoria europea. */
  faseLCompetition?: string;
  faseLName?: string;
  faseLKind?: "supercup" | "concacaf" | "clubworld" | "qualifying";
  faseLStage?: string;
  /** Eliminatoria a partido único: en vivo, empate = prórroga/penaltis. */
  liveKnockout?: boolean;
  /** Real, scheduled promotion/relegation playoff tie identity. */
  promotionPlayoff?: {
    country: string;
    seasonStartYear: number;
    tieId: string;
    stage: string;
    leg: 1 | 2;
    homeSeed: number;
    awaySeed: number;
    /** Frontera de divisiones F2 a la que pertenece la eliminatoria. */
    boundaryId?: string;
    /** Playoff interno de liga (europeo Eredivisie, Finals A-League, ISL Cup...). */
    leaguePlayoffKind?: string;
    /** Regla de desempate de la eliminatoria (ventaja deportiva, penaltis...). */
    tiebreak?: PlayoffTiebreakRule;
    /** Liga dueña del fixture en cupFixtures. */
    hostLeague?: string;
  };
  /** Formato real por fases (F1): regular / split / placement / european-playoff. */
  phaseId?: string;
  phaseLabel?: string;
  groupId?: string;
  groupLabel?: string;
  countsForStandings?: boolean;
  leaguePlayoff?: {
    kind: "european" | "placement" | "liguilla" | "short-playoff" | "mls-playoff";
    stage:
      | "round16"
      | "quarterfinal"
      | "semifinal"
      | "final"
      | "wildcard"
      | "round-one"
      | "conference-semifinal"
      | "conference-final"
      | "mls-cup";
    tieId: string;
    leg: 1 | 2 | 3;
    homeSeed: number;
    awaySeed: number;
    tiebreak?: "advantage" | "penalties" | "penalties-no-extra-time";
    tournamentId?: string;
  };
};

export type Standing = {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  /** Posición final bloqueada por grupo en ligas con split. */
  position?: number;
  regularPosition?: number | null;
  regularPoints?: number | null;
  carryPoints?: number | null;
  roundingBonus?: boolean;
  phaseGroupId?: string | null;
  phaseGroupLabel?: string | null;
  /** Tabla paralela F3 (promedios/cociente), solo en filas derivadas. */
  average?: number | null;
  seasonsCounted?: number;
};

/**
 * Tercer partido A-League: 4 rondas de derbi (cada equipo juega contra 4
 * rivales fijos/de derbi una tercera vez). Cada ronda es un emparejamiento
 * perfecto y ninguna pareja se repite entre rondas.
 */
export const ALEAGUE_DERBY_ROUNDS: Array<Array<[string, string]>> = [
  [
    ["sydneyfc", "westernsydneywanderers"],
    ["melbournecity", "melbournevictory"],
    ["newcastlejets", "centralcoastmariners"],
    ["adelaideunited", "perthglory"],
    ["brisbaneroar", "macarthurfc"],
    ["aucklandfc", "wellingtonphoenix"],
  ],
  [
    ["sydneyfc", "melbournevictory"],
    ["westernsydneywanderers", "macarthurfc"],
    ["melbournecity", "adelaideunited"],
    ["perthglory", "brisbaneroar"],
    ["newcastlejets", "wellingtonphoenix"],
    ["centralcoastmariners", "aucklandfc"],
  ],
  [
    ["sydneyfc", "macarthurfc"],
    ["westernsydneywanderers", "melbournevictory"],
    ["melbournecity", "perthglory"],
    ["adelaideunited", "brisbaneroar"],
    ["newcastlejets", "aucklandfc"],
    ["centralcoastmariners", "wellingtonphoenix"],
  ],
  [
    ["sydneyfc", "newcastlejets"],
    ["westernsydneywanderers", "centralcoastmariners"],
    ["melbournevictory", "perthglory"],
    ["melbournecity", "brisbaneroar"],
    ["adelaideunited", "wellingtonphoenix"],
    ["macarthurfc", "aucklandfc"],
  ],
];

export function generateLeagueFixtures(
  league: LeagueId,
  options: SeasonCalendarOptions = {},
): Fixture[] {
  const seasonStartYear = options.seasonStartYear ?? INITIAL_SEASON_START_YEAR;
  const teamContext =
    options.teamLeagueOverrides === undefined
      ? undefined
      : { teamLeagueOverrides: options.teamLeagueOverrides };
  const teams = teamsByLeague(league, teamContext);
  let ids = teams.map((t) => t.id);

  // F4 (Argentina/Colombia/Uruguay): el Apertura tiene estructura propia
  // (zonas e interzonales, fecha de clásicos, vuelta única uruguaya) y el
  // resto de fases nace con ensurePhases.
  // F5 MLS: temporada regular de conferencias (34 partidos); los playoffs
  // nacen por fases con ensurePhases cuando la regular termina.
  if (getMlsFormat(league, teams.length)) {
    const mlsFixtures = generateMlsRegularFixtures(ids, {
      seasonStartYear,
      seed: options.seed,
    });
    if (mlsFixtures.length > 0) {
      return mlsFixtures.map((fixture) => ({ ...fixture, league }) as Fixture);
    }
  }

  const openingFormat = getShortLeagueFormat(league, teams.length);
  if (openingFormat && ["argentina", "colombia", "uruguay"].includes(openingFormat.kind)) {
    const openingIds =
      openingFormat.kind === "argentina"
        ? ids
        : createSeasonTeamOrder(ids, seasonStartYear, options.seed, `league-fixtures:${league}`);
    return generateShortOpeningFixtures(openingFormat, openingIds).map(
      (fixture) => ({ ...fixture, league }) as Fixture,
    );
  }

  // Every campaign, including 2026/27, uses a career-seeded order so the
  // circle method does not permanently pin the highest-rated club to round one.
  const scheduleScope = `league-fixtures:${league}`;
  const scheduleSeed = scopedCalendarSeed(options.seed, seasonStartYear, scheduleScope);
  const random = createSeededRandom(scheduleSeed);
  ids = createSeasonTeamOrder(ids, seasonStartYear, options.seed, scheduleScope);

  // Handle odd number of teams by adding a bye.
  if (ids.length % 2 !== 0) ids.push("__BYE__");

  const numTeams = ids.length;
  const rounds = numTeams - 1;
  const matchesPerRound = numTeams / 2;
  const fixtures: Fixture[] = [];
  let teamArray = ids.slice();
  const lastHomeAway = new Map<string, { side: "home" | "away"; streak: number }>();

  for (let round = 0; round < rounds; round += 1) {
    const pairings: Array<{ team1: string; team2: string }> = [];
    for (let index = 0; index < matchesPerRound; index += 1) {
      const team1 = teamArray[index];
      const team2 = teamArray[numTeams - 1 - index];
      if (team1 === "__BYE__" || team2 === "__BYE__") continue;
      pairings.push({ team1, team2 });
    }

    // Choose each round's home/away orientation to minimise repeated runs;
    // a seeded tie-break keeps this reproducible in every campaign.
    const orientationCost = (invert: boolean): number => {
      let cost = 0;
      for (const pair of pairings) {
        const home = invert ? pair.team2 : pair.team1;
        const away = invert ? pair.team1 : pair.team2;
        for (const [teamId, side] of [
          [home, "home"],
          [away, "away"],
        ] as const) {
          const previous = lastHomeAway.get(teamId);
          if (previous?.side === side) cost += previous.streak >= 2 ? 6 : 2;
        }
      }
      return cost;
    };
    const normalCost = orientationCost(false);
    const invertedCost = orientationCost(true);
    const invertRound =
      invertedCost < normalCost || (invertedCost === normalCost && random() < 0.5);

    for (const pair of pairings) {
      const home = invertRound ? pair.team2 : pair.team1;
      const away = invertRound ? pair.team1 : pair.team2;
      fixtures.push({
        id: `${league}-r${round + 1}-${home}-${away}`,
        competition: "league",
        league,
        matchday: round + 1,
        homeId: home,
        awayId: away,
      });
      for (const [teamId, side] of [
        [home, "home"],
        [away, "away"],
      ] as const) {
        const previous = lastHomeAway.get(teamId);
        lastHomeAway.set(teamId, {
          side,
          streak: previous?.side === side ? previous.streak + 1 : 1,
        });
      }
    }

    // Circle method: keep the first item fixed and rotate the remainder.
    teamArray = [teamArray[0], teamArray[numTeams - 1], ...teamArray.slice(1, numTeams - 1)];
  }

  // C4a format caps (see lib/leagueFormat.ts): the number of legs depends on
  // the division size so every league lands between 26 and 44 matchdays.
  // Even legs mirror the first leg with inverted venues; odd legs repeat it
  // as-is. A partial final leg reuses the first rounds of that leg. For the
  // historical double round-robin (14-22 teams) this produces exactly the
  // same fixtures, ids and order as before C4a, and the first leg is
  // identical for every size, which keeps old-save id repairs working.
  const splitFormat = getSplitLeagueFormat(league, teams.length);
  // Torneos cortos F3 (Paraguay/México): el calendario nace solo con el
  // Apertura; Liguilla y Clausura se generan al terminar la fase previa
  // (ensurePhases), con las jornadas reservadas en `totalRounds`.
  const shortFormat = getShortLeagueFormat(league, teams.length);
  const baseFormat = getLeagueRegularFormat(league, teams.length);
  const format = splitFormat
    ? {
        ...baseFormat,
        fullLegs: splitFormat.regularLegs,
        extraRounds: 0,
        totalRounds: splitFormat.regularRounds,
        kind: (splitFormat.regularLegs === 3 ? "triple" : "double") as typeof baseFormat.kind,
      }
    : shortFormat
      ? {
          ...baseFormat,
          fullLegs: shortFormat.tournaments[0].legs,
          extraRounds: 0,
          totalRounds: shortFormat.tournaments[0].rounds,
          kind: (shortFormat.tournaments[0].legs === 1
            ? "single"
            : "double") as typeof baseFormat.kind,
        }
      : baseFormat;
  const firstLegFixtures = fixtures.slice();
  const appendLeg = (legIndex: number, legRounds: number) => {
    const invertVenues = legIndex % 2 === 0; // leg 2, 4, ... invert leg 1
    const matchdayOffset = (legIndex - 1) * rounds;
    for (const fixture of firstLegFixtures) {
      if (fixture.matchday > legRounds) continue;
      const homeId = invertVenues ? fixture.awayId : fixture.homeId;
      const awayId = invertVenues ? fixture.homeId : fixture.awayId;
      fixtures.push({
        id: `${fixture.league}-r${fixture.matchday + matchdayOffset}-${homeId}-${awayId}`,
        competition: "league",
        league: fixture.league,
        matchday: fixture.matchday + matchdayOffset,
        homeId,
        awayId,
      });
    }
  };
  for (let leg = 2; leg <= format.fullLegs; leg += 1) appendLeg(leg, rounds);
  const isAleagueDerbyFormat =
    league === "aleague" &&
    teams.length === 12 &&
    ALEAGUE_DERBY_ROUNDS.flat(2).every((teamId) => teams.some((team) => team.id === teamId));
  if (isAleagueDerbyFormat) {
    // Jornadas 23-26: tercer partido contra los 4 rivales de derbi, con
    // sedes equilibradas para cerrar 13 local / 13 visitante por equipo.
    const homeCount = new Map<string, number>(teams.map((team) => [team.id, 0]));
    for (const fixture of fixtures) {
      homeCount.set(fixture.homeId, (homeCount.get(fixture.homeId) ?? 0) + 1);
    }
    // Orientación exacta: cada equipo debe cerrar 13 locales en 26 partidos.
    // Backtracking determinista sobre los 24 derbis con poda por grado.
    const derbyEdges = ALEAGUE_DERBY_ROUNDS.flatMap((pairings, roundIndex) =>
      pairings.map(([a, b]) => ({ a, b, roundIndex })),
    );
    const neededHome = new Map(teams.map((team) => [team.id, 13 - (homeCount.get(team.id) ?? 0)]));
    const remainingDegree = new Map<string, number>(teams.map((team) => [team.id, 0]));
    for (const edge of derbyEdges) {
      remainingDegree.set(edge.a, (remainingDegree.get(edge.a) ?? 0) + 1);
      remainingDegree.set(edge.b, (remainingDegree.get(edge.b) ?? 0) + 1);
    }
    const derbyHome = new Array<string>(derbyEdges.length);
    const orient = (index: number): boolean => {
      if (index === derbyEdges.length) {
        return [...neededHome.values()].every((needed) => needed === 0);
      }
      const edge = derbyEdges[index];
      remainingDegree.set(edge.a, (remainingDegree.get(edge.a) ?? 0) - 1);
      remainingDegree.set(edge.b, (remainingDegree.get(edge.b) ?? 0) - 1);
      for (const homeId of [edge.a, edge.b]) {
        const awayId = homeId === edge.a ? edge.b : edge.a;
        if ((neededHome.get(homeId) ?? 0) <= 0) continue;
        if ((neededHome.get(awayId) ?? 0) > (remainingDegree.get(awayId) ?? 0)) continue;
        neededHome.set(homeId, (neededHome.get(homeId) ?? 0) - 1);
        derbyHome[index] = homeId;
        if (orient(index + 1)) return true;
        neededHome.set(homeId, (neededHome.get(homeId) ?? 0) + 1);
      }
      remainingDegree.set(edge.a, (remainingDegree.get(edge.a) ?? 0) + 1);
      remainingDegree.set(edge.b, (remainingDegree.get(edge.b) ?? 0) + 1);
      return false;
    };
    if (!orient(0)) {
      // Sin solución exacta (no debería pasar con 12 equipos): greedy.
      derbyEdges.forEach((edge, index) => {
        derbyHome[index] = edge.a;
      });
    }
    derbyEdges.forEach((edge, index) => {
      const matchday = format.fullLegs * rounds + edge.roundIndex + 1;
      const homeId = derbyHome[index];
      const awayId = homeId === edge.a ? edge.b : edge.a;
      fixtures.push({
        id: `${league}-r${matchday}-${homeId}-${awayId}`,
        competition: "league",
        league,
        matchday,
        homeId,
        awayId,
      });
    });
  } else if (format.extraRounds > 0) {
    appendLeg(format.fullLegs + 1, format.extraRounds);
  }
  if (format.fullLegs === 0) {
    // Defensive partial single leg (>45 teams, not in the game): keep only
    // the first extraRounds rounds of the generated first leg.
    return fixtures.filter((fixture) => fixture.matchday <= format.extraRounds);
  }

  // The round-level venue orientation above only minimises home/away
  // streaks, which in a single leg can leave a club with 16 home and 13 away
  // matches. For the new C4a formats (never for the historical double
  // round-robin, whose fixtures must stay byte-identical) rebalance venues
  // by flipping whole pairings: every meeting between the same two clubs
  // flips together, so venue splits per pairing stay as balanced as the
  // format allows while total home counts converge to half of each club's
  // matches. Deterministic: units are visited in fixture order.
  if (format.kind !== "double" && !isAleagueDerbyFormat) {
    const pairUnits = new Map<string, Fixture[]>();
    const homeCount = new Map<string, number>();
    const playedCount = new Map<string, number>();
    for (const fixture of fixtures) {
      const key = [fixture.homeId, fixture.awayId].sort().join("|");
      const unit = pairUnits.get(key) ?? [];
      unit.push(fixture);
      pairUnits.set(key, unit);
      homeCount.set(fixture.homeId, (homeCount.get(fixture.homeId) ?? 0) + 1);
      playedCount.set(fixture.homeId, (playedCount.get(fixture.homeId) ?? 0) + 1);
      playedCount.set(fixture.awayId, (playedCount.get(fixture.awayId) ?? 0) + 1);
    }
    const imbalance = (teamId: string, home: number) => {
      const deviation = home - (playedCount.get(teamId) ?? 0) / 2;
      return deviation * deviation;
    };
    for (let pass = 0; pass < 12; pass += 1) {
      let flippedAny = false;
      for (const unit of pairUnits.values()) {
        const [teamA, teamB] = [unit[0].homeId, unit[0].awayId];
        const homeA = homeCount.get(teamA) ?? 0;
        const homeB = homeCount.get(teamB) ?? 0;
        // Flipping the unit swaps each club's home meetings within the pair.
        const pairHomeA = unit.filter((fixture) => fixture.homeId === teamA).length;
        const pairHomeB = unit.length - pairHomeA;
        const nextHomeA = homeA - pairHomeA + pairHomeB;
        const nextHomeB = homeB - pairHomeB + pairHomeA;
        const before = imbalance(teamA, homeA) + imbalance(teamB, homeB);
        const after = imbalance(teamA, nextHomeA) + imbalance(teamB, nextHomeB);
        if (after >= before) continue;
        for (const fixture of unit) {
          [fixture.homeId, fixture.awayId] = [fixture.awayId, fixture.homeId];
          fixture.id = `${fixture.league}-r${fixture.matchday}-${fixture.homeId}-${fixture.awayId}`;
        }
        homeCount.set(teamA, nextHomeA);
        homeCount.set(teamB, nextHomeB);
        flippedAny = true;
      }
      if (!flippedAny) break;
    }
  }

  // Metadatos de fase en calendarios nuevos (F1 splits y F2 playoffs): un
  // save antiguo sin `phaseId` conserva su formato hasta el rollover, y la
  // generación de playoffs F2 solo se activa en calendarios con metadatos.
  for (const fixture of fixtures) {
    if (shortFormat) {
      fixture.phaseId = shortFormat.tournaments[0].id;
      fixture.phaseLabel = shortFormat.tournaments[0].label;
      fixture.round = shortFormat.tournaments[0].label;
    } else {
      fixture.phaseId = "regular";
      fixture.phaseLabel = "Fase regular";
      if (splitFormat) fixture.round = "Fase regular";
    }
    fixture.countsForStandings = true;
  }
  return fixtures;
}

export function emptyStandings(
  league: LeagueId,
  context?: { teamLeagueOverrides?: Readonly<Record<string, string>> },
): Standing[] {
  return teamsByLeague(league, context).map((t) => ({
    teamId: t.id,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
  }));
}

export function applyResult(standings: Standing[], f: Fixture): Standing[] {
  if (!f.result || f.countsForStandings === false) return standings;
  const { homeGoals, awayGoals } = f.result;
  return standings.map((s) => {
    if (s.teamId === f.homeId) {
      const won = homeGoals > awayGoals ? 1 : 0;
      const drawn = homeGoals === awayGoals ? 1 : 0;
      const lost = homeGoals < awayGoals ? 1 : 0;
      return {
        ...s,
        played: s.played + 1,
        won: s.won + won,
        drawn: s.drawn + drawn,
        lost: s.lost + lost,
        gf: s.gf + homeGoals,
        ga: s.ga + awayGoals,
        gd: s.gd + (homeGoals - awayGoals),
        points: s.points + won * 3 + drawn,
      };
    }
    if (s.teamId === f.awayId) {
      const won = awayGoals > homeGoals ? 1 : 0;
      const drawn = homeGoals === awayGoals ? 1 : 0;
      const lost = awayGoals < homeGoals ? 1 : 0;
      return {
        ...s,
        played: s.played + 1,
        won: s.won + won,
        drawn: s.drawn + drawn,
        lost: s.lost + lost,
        gf: s.gf + awayGoals,
        ga: s.ga + homeGoals,
        gd: s.gd + (awayGoals - homeGoals),
        points: s.points + won * 3 + drawn,
      };
    }
    return s;
  });
}

/**
 * Ordena una tabla con la cadena de desempates de la liga (F2). Si las filas
 * traen posición bloqueada de split, esa posición manda. Sin liga/fixtures
 * se aplica la cadena genérica DG/GF/victorias.
 */
export function sortStandings(
  standings: Standing[],
  leagueId?: string,
  fixtures: readonly TiebreakFixture[] = [],
): Standing[] {
  if (standings.every((row) => row.position != null)) {
    return standings.slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }
  return sortRowsWithTiebreaks(standings, leagueId, fixtures, (teamId) => teamById(teamId).name);
}
