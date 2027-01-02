/**
 * Números de un equipo a partir de sus partidos jugados: balance, medias por
 * partido, goles por tramo, rachas y récords. Puro: no lee la partida.
 */
import type { Fixture } from "@/lib/season";
import { fixtureWinner, goalsOf } from "@/lib/knockoutTie";
import type { CompetitionMark } from "@/lib/season/archiveTitles";

export type Venue = "home" | "away";

export type TeamMatch = {
  fixture: Fixture;
  competition: string;
  /** Para el logo de la competición. */
  mark?: CompetitionMark;
  home: boolean;
  rivalId: string;
  goalsFor: number;
  goalsAgainst: number;
  /** Una tanda ganada cuenta como victoria. */
  outcome: "win" | "draw" | "loss";
};

export type TeamRecord = {
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
};

/** Partidos del equipo, del primero al último. */
export function teamMatches(
  played: { fixture: Fixture; competition: string; mark?: CompetitionMark }[],
  teamId: string,
): TeamMatch[] {
  return played
    .filter(({ fixture }) => fixture.result)
    .map(({ fixture, competition, mark }) => {
      const home = fixture.homeId === teamId;
      const rivalId = home ? fixture.awayId : fixture.homeId;
      const winner = fixtureWinner(fixture);
      return {
        fixture,
        competition,
        mark,
        home,
        rivalId,
        goalsFor: goalsOf(fixture, teamId),
        goalsAgainst: goalsOf(fixture, rivalId),
        outcome: !winner ? "draw" : winner === teamId ? "win" : "loss",
      } satisfies TeamMatch;
    })
    .sort((a, b) => (a.fixture.date ?? "").localeCompare(b.fixture.date ?? ""));
}

export function teamRecord(matches: TeamMatch[]): TeamRecord {
  const count = (outcome: TeamMatch["outcome"]) =>
    matches.filter((match) => match.outcome === outcome).length;
  return {
    played: matches.length,
    won: count("win"),
    drawn: count("draw"),
    lost: count("loss"),
    goalsFor: matches.reduce((sum, match) => sum + match.goalsFor, 0),
    goalsAgainst: matches.reduce((sum, match) => sum + match.goalsAgainst, 0),
    cleanSheets: matches.filter((match) => match.goalsAgainst === 0).length,
  };
}

export const MATCH_METRICS = [
  ["possession", "Posesión", "%"],
  ["shots", "Tiros", ""],
  ["shotsOnTarget", "Tiros a puerta", ""],
  ["xg", "Goles esperados", ""],
  ["passes", "Pases", ""],
  ["passAccuracy", "Acierto en el pase", "%"],
  ["corners", "Córners", ""],
  ["fouls", "Faltas", ""],
  ["offsides", "Fueras de juego", ""],
  ["saves", "Paradas", ""],
] as const;
export type MatchMetric = (typeof MATCH_METRICS)[number][0];

/** Media por partido propia y de los rivales; solo partidos con estadística guardada. */
export function teamAverages(matches: TeamMatch[]) {
  const sides = matches.flatMap(({ fixture, home }) => {
    const stats = fixture.result?.stats as
      Record<"home" | "away", Partial<Record<MatchMetric, number>>> | undefined;
    if (!stats?.home || !stats.away) return [];
    return [home ? [stats.home, stats.away] : [stats.away, stats.home]];
  });
  return MATCH_METRICS.flatMap(([metric, label, unit]) => {
    const values = sides.filter(
      ([own, rival]) => Number.isFinite(own[metric]) && Number.isFinite(rival[metric]),
    );
    if (!values.length) return [];
    const mean = (side: 0 | 1) =>
      values.reduce((sum, pair) => sum + Number(pair[side][metric]), 0) / values.length;
    return [{ metric, label, unit, own: mean(0), rival: mean(1) }];
  });
}

export const GOAL_SPANS = ["1-15", "16-30", "31-45", "46-60", "61-75", "76-90", "Prórroga"];

/** Goles a favor y en contra por tramos de 15 minutos. */
export function goalsBySpan(matches: TeamMatch[]) {
  const spans = GOAL_SPANS.map((label) => ({ label, goalsFor: 0, goalsAgainst: 0 }));
  for (const { fixture, home } of matches) {
    const add = (events: unknown, extra: boolean) => {
      if (!Array.isArray(events)) return;
      for (const event of events) {
        if (event?.type === "penalty") continue;
        const minute = Number(event?.minute);
        if (!Number.isFinite(minute)) continue;
        const index = extra ? 6 : Math.min(5, Math.max(0, Math.ceil(minute / 15) - 1));
        spans[index][(event.team === "home") === home ? "goalsFor" : "goalsAgainst"] += 1;
      }
    };
    add(fixture.result?.events, false);
    add(fixture.result?.extraTime?.events, true);
  }
  const extra = spans[6];
  return extra.goalsFor + extra.goalsAgainst > 0 ? spans : spans.slice(0, 6);
}

/**
 * Puesto de un equipo en su liga contando solo los partidos de todos como
 * local o como visitante; sin `venue`, contándolos todos.
 */
export function leaguePlaces(fixtures: Fixture[], teamId: string, venue: Venue | null) {
  type Row = {
    played: number;
    points: number;
    won: number;
    goalsFor: number;
    goalsAgainst: number;
  };
  const table = new Map<string, Row>();
  for (const fixture of fixtures) {
    if (!fixture.result || fixture.countsForStandings === false) continue;
    const goals = { home: fixture.result.homeGoals ?? 0, away: fixture.result.awayGoals ?? 0 };
    for (const side of ["home", "away"] as const) {
      const id = side === "home" ? fixture.homeId : fixture.awayId;
      const row = table.get(id) ?? { played: 0, points: 0, won: 0, goalsFor: 0, goalsAgainst: 0 };
      table.set(id, row);
      if (venue && side !== venue) continue;
      const own = goals[side];
      const rival = goals[side === "home" ? "away" : "home"];
      row.played += 1;
      row.points += own > rival ? 3 : own === rival ? 1 : 0;
      row.won += own > rival ? 1 : 0;
      row.goalsFor += own;
      row.goalsAgainst += rival;
    }
  }
  const mine = table.get(teamId);
  if (!mine?.played) return null;
  const place = (key: keyof Row, lowest = false) => ({
    value: mine[key],
    place:
      1 +
      [...table.values()].filter((row) => (lowest ? row[key] < mine[key] : row[key] > mine[key]))
        .length,
  });
  return {
    clubs: table.size,
    points: place("points"),
    won: place("won"),
    goalsFor: place("goalsFor"),
    goalsAgainst: place("goalsAgainst", true),
  };
}

/** Racha más larga que cumple la condición y la que sigue viva. */
function streak(matches: TeamMatch[], holds: (match: TeamMatch) => boolean) {
  let best = 0;
  let current = 0;
  for (const match of matches) {
    current = holds(match) ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { best, current };
}

export function teamStreaks(matches: TeamMatch[]) {
  return {
    wins: streak(matches, (match) => match.outcome === "win"),
    unbeaten: streak(matches, (match) => match.outcome !== "loss"),
    scoring: streak(matches, (match) => match.goalsFor > 0),
    clean: streak(matches, (match) => match.goalsAgainst === 0),
  };
}

/** Mayor victoria y peor derrota: por diferencia y, a igualdad, por goles. */
export function teamExtremes(matches: TeamMatch[]) {
  const pick = (outcome: TeamMatch["outcome"], sign: 1 | -1) =>
    matches
      .filter((match) => match.outcome === outcome)
      .sort(
        (a, b) =>
          sign * (b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst)) ||
          b.goalsFor + b.goalsAgainst - (a.goalsFor + a.goalsAgainst),
      )[0] ?? null;
  return { bestWin: pick("win", 1), worstLoss: pick("loss", -1) };
}
