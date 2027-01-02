/**
 * Eliminatorias a uno o dos partidos, comunes a todas las competiciones:
 * agrupa los partidos en llaves, calcula el global y el clasificado y ordena
 * las rondas para dibujar el cuadro. Solo lee los partidos guardados.
 *
 * Reconoce los dos nombres de ronda del juego: "R16-Leg1" (europeas) y
 * "Octavos · Ida" (continentales y Concacaf).
 */
import type { Fixture } from "@/lib/season";

export function legNumber(fixture: Fixture): 0 | 1 | 2 {
  const round = fixture.round ?? "";
  if (/(-Leg1|· Ida)$/i.test(round)) return 1;
  if (/(-Leg2|· Vuelta)$/i.test(round)) return 2;
  return 0;
}

export function roundWithoutLeg(round?: string): string {
  return String(round ?? "Final").replace(/(-Leg[12]| · (Ida|Vuelta))$/i, "");
}

/** Goles de un equipo en un partido, con la prórroga. */
export function goalsOf(fixture: Fixture, teamId: string): number {
  const result = fixture.result;
  if (!result) return 0;
  return fixture.homeId === teamId
    ? Number(result.homeGoals ?? 0) + Number(result.extraTime?.homeGoals ?? 0)
    : Number(result.awayGoals ?? 0) + Number(result.extraTime?.awayGoals ?? 0);
}

/** Ganador de un partido suelto, con prórroga y penaltis; null si empatan. */
export function fixtureWinner(fixture: Fixture): string | null {
  if (!fixture.result) return null;
  const home = goalsOf(fixture, fixture.homeId);
  const away = goalsOf(fixture, fixture.awayId);
  if (home !== away) return home > away ? fixture.homeId : fixture.awayId;
  const penalties = fixture.result.penalties;
  if (!penalties || penalties.homeGoals === penalties.awayGoals) return null;
  return penalties.homeGoals > penalties.awayGoals ? fixture.homeId : fixture.awayId;
}

export type TieSummary = {
  key: string;
  /** Partidos en orden: ida y vuelta, o el partido único. */
  legs: Fixture[];
  /** Local de la ida (o del partido único) y su rival. */
  teamA: string;
  teamB: string;
  goalsA: number;
  goalsB: number;
  started: boolean;
  complete: boolean;
  winner: string | null;
  /** Penaltis que la decidieron, desde el lado de teamA y teamB. */
  penalties: { a: number; b: number } | null;
  extraTime: boolean;
};

export function summarizeTie(fixtures: Fixture[]): TieSummary {
  const legs = fixtures
    .slice()
    .sort((a, b) => legNumber(a) - legNumber(b) || (a.matchday ?? 0) - (b.matchday ?? 0));
  const { homeId: teamA, awayId: teamB } = legs[0];
  const goalsA = legs.reduce((sum, leg) => sum + goalsOf(leg, teamA), 0);
  const goalsB = legs.reduce((sum, leg) => sum + goalsOf(leg, teamB), 0);
  const last = legs[legs.length - 1];
  // Una ida sin su vuelta generada todavía no decide nada.
  const complete = legs.every((leg) => leg.result) && legNumber(last) !== 1;
  const shootout = last.result?.penalties;
  const penalties = shootout
    ? last.homeId === teamA
      ? { a: shootout.homeGoals, b: shootout.awayGoals }
      : { a: shootout.awayGoals, b: shootout.homeGoals }
    : null;
  let winner: string | null = null;
  if (complete) {
    if (goalsA !== goalsB) winner = goalsA > goalsB ? teamA : teamB;
    else if (penalties && penalties.a !== penalties.b)
      winner = penalties.a > penalties.b ? teamA : teamB;
  }
  return {
    key: `${roundWithoutLeg(legs[0].round)}|${[teamA, teamB].sort().join("|")}`,
    legs,
    teamA,
    teamB,
    goalsA,
    goalsB,
    started: legs.some((leg) => leg.result),
    complete,
    winner,
    penalties,
    extraTime: Boolean(last.result?.extraTime),
  };
}

/** Llaves de una lista de partidos, en el orden en que aparecen. */
export function groupTies(fixtures: Fixture[]): TieSummary[] {
  const byTie = new Map<string, Fixture[]>();
  for (const fixture of fixtures) {
    const teams = [fixture.homeId, fixture.awayId].sort().join("|");
    const key = `${roundWithoutLeg(fixture.round)}|${teams}`;
    byTie.set(key, [...(byTie.get(key) ?? []), fixture]);
  }
  return [...byTie.values()].map(summarizeTie);
}

/** Llave del cuadro; sin equipos es una plaza por decidir. */
export type BracketTie = {
  id: string;
  teamA?: string | null;
  teamB?: string | null;
  /** Texto de la plaza cuando aún no se conoce el equipo. */
  labelA?: string;
  labelB?: string;
  scoreA?: number | null;
  scoreB?: number | null;
  winner?: string | null;
  /** "Pen. 4–3", "Prórroga"… */
  note?: string;
  legs: Fixture[];
};

export function bracketTie(summary: TieSummary): BracketTie {
  const { penalties } = summary;
  return {
    id: summary.key,
    teamA: summary.teamA,
    teamB: summary.teamB,
    scoreA: summary.started ? summary.goalsA : null,
    scoreB: summary.started ? summary.goalsB : null,
    winner: summary.winner,
    note: penalties
      ? `Pen. ${penalties.a}–${penalties.b}`
      : summary.extraTime
        ? "Prórroga"
        : undefined,
    legs: summary.legs,
  };
}

export type BracketRound = {
  id: string;
  label: string;
  subtitle?: string;
  /** Llaves de la ronda completa: 8, 4, 2, 1… */
  size: number;
  ties: BracketTie[];
};

/**
 * Coloca cada llave donde le toca: las dos que alimentan a la llave `i` de la
 * ronda siguiente quedan en `2i` y `2i + 1`. Donde aún no se sabe quién pasa
 * se respeta el orden de la competición, y los huecos se rellenan.
 */
export function arrangeBracket(rounds: BracketRound[]): BracketTie[][] {
  const out: BracketTie[][] = rounds.map(() => []);
  for (let r = rounds.length - 1; r >= 0; r--) {
    const { id, size, ties } = rounds[r];
    const next = out[r + 1];
    const pending = [...ties];
    const slots: (BracketTie | null)[] = Array.from({ length: size }, () => null);
    next?.forEach((parent, i) => {
      [parent.teamA, parent.teamB].forEach((team, side) => {
        if (!team || i * 2 + side >= size) return;
        const at = pending.findIndex((tie) => tie.teamA === team || tie.teamB === team);
        if (at >= 0) slots[i * 2 + side] = pending.splice(at, 1)[0];
      });
    });
    // Primero su posición natural, si sigue libre; si no, la primera que quede.
    for (const tie of pending) {
      const natural = ties.indexOf(tie);
      const at = slots[natural] === null ? natural : slots.indexOf(null);
      if (at >= 0) slots[at] = tie;
    }
    out[r] = slots.map((tie, i) => tie ?? { id: `${id}-hueco-${i + 1}`, legs: [] });
  }
  return out;
}

/** ¿Las rondas forman un cuadro (…8, 4, 2, 1)? */
export function isBracketShape(sizes: number[]): boolean {
  return (
    sizes.length >= 2 &&
    sizes[sizes.length - 1] === 1 &&
    sizes.every((size, i) => i === 0 || sizes[i - 1] === size * 2)
  );
}
