/**
 * Resolución de ganadores de eliminatorias F2 sin dependencias de runtime:
 * lo usan historial, plazas continentales y scripts node sin alias loader,
 * además de la generación de fixtures de playoffs.
 */

export type PlayoffFixtureLike = {
  homeId: string;
  awayId: string;
  result?: {
    homeGoals: number;
    awayGoals: number;
    extraTime?: { homeGoals: number; awayGoals: number };
    penalties?: { homeGoals: number; awayGoals: number };
  } | null;
  promotionPlayoff?: {
    tieId: string;
    stage: string;
    homeSeed: number;
    awaySeed: number;
    tiebreak?: string;
    leaguePlayoffKind?: string;
    boundaryId?: string;
    country?: string;
  } | null;
};

/**
 * Ganador de una eliminatoria jugada según su regla de desempate. Devuelve
 * null si aún falta la prórroga o los penaltis que la regla exige; con
 * ventaja deportiva sin prórroga el empate global clasifica al mejor.
 */
export function resolvePlayoffTieWinner(
  fixtures: readonly PlayoffFixtureLike[],
): string | null {
  if (fixtures.length === 0 || fixtures.some((fixture) => !fixture.result)) return null;
  const meta = fixtures[0].promotionPlayoff;
  const tiebreak = meta?.tiebreak ?? "penalties";
  const goals = new Map<string, number>();
  const seeds = new Map<string, number>();
  for (const fixture of fixtures) {
    const result = fixture.result!;
    goals.set(
      fixture.homeId,
      (goals.get(fixture.homeId) ?? 0) + result.homeGoals + (result.extraTime?.homeGoals ?? 0),
    );
    goals.set(
      fixture.awayId,
      (goals.get(fixture.awayId) ?? 0) + result.awayGoals + (result.extraTime?.awayGoals ?? 0),
    );
    if (fixture.promotionPlayoff) {
      seeds.set(fixture.homeId, fixture.promotionPlayoff.homeSeed);
      seeds.set(fixture.awayId, fixture.promotionPlayoff.awaySeed);
    }
  }
  const entries = [...goals.entries()];
  if (entries.length !== 2) return null;
  const [[firstId, firstGoals], [secondId, secondGoals]] = entries;
  if (firstGoals !== secondGoals) return firstGoals > secondGoals ? firstId : secondId;
  const betterSeedId =
    (seeds.get(firstId) ?? 99) <= (seeds.get(secondId) ?? 99) ? firstId : secondId;
  if (tiebreak === "advantage-no-extra-time") return betterSeedId;
  const last = fixtures[fixtures.length - 1];
  if (tiebreak === "advantage-after-extra-time") {
    // La ventaja deportiva se aplica tras la prórroga, sin penaltis.
    return last.result?.extraTime ? betterSeedId : null;
  }
  const penalties = last.result?.penalties;
  if (!penalties || penalties.homeGoals === penalties.awayGoals) return null;
  return penalties.homeGoals > penalties.awayGoals ? last.homeId : last.awayId;
}

/** Ganador de la final de un playoff interno de liga (A-League, ISL, etc.). */
export function getLeaguePlayoffWinner(
  save: { cupFixtures?: Record<string, unknown> },
  kind: string,
): string | null {
  const finals = Object.values(save.cupFixtures ?? {})
    .filter(Array.isArray)
    .flatMap((list) => list as PlayoffFixtureLike[])
    .filter(
      (fixture) =>
        fixture.promotionPlayoff?.leaguePlayoffKind === kind &&
        ["final", "grand-final", "european-final", "spareggio", "definition"].includes(
          fixture.promotionPlayoff.stage,
        ),
    );
  if (finals.length === 0) return null;
  return resolvePlayoffTieWinner(finals);
}
