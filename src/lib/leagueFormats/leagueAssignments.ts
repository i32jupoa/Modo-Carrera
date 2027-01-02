/**
 * Liga de cada club en una partida (ascensos y descensos ya aplicados).
 *
 * Hasta el 01-01-2027 la carga descartaba las asignaciones a divisiones no
 * jugables (Primera Federación, Serie C…) y las de los clubes que suben desde
 * ellas: al recargar, los descendidos volvían a su liga de origen y los
 * ascendidos desaparecían. Las clasificaciones guardadas sí conservaban los
 * participantes reales, así que de ellas se recuperan esas partidas.
 */
import { isPoolLeagueId, poolLeagueId, poolParentLeagueId } from "./playoffFormats";
import { POOL_DIVISIONS, POOL_TEAMS, isPoolTeamId, poolDivisionFor } from "./poolClubs";

type League = { id: string; country: string };

export function normalizeLeagueAssignments(input: {
  overrides: Readonly<Record<string, unknown>>;
  standings: unknown;
  /** Clubes del catálogo con su liga de origen (sin los de divisiones simuladas). */
  clubs: readonly { id: string; league: string }[];
  leagues: Readonly<Record<string, League>>;
}): Record<string, string> {
  const { leagues } = input;
  const origin = new Map(
    [...input.clubs, ...POOL_TEAMS].map((club) => [club.id, club.league] as const),
  );
  const result: Record<string, string> = {};
  for (const [teamId, leagueId] of Object.entries(input.overrides)) {
    if (!origin.has(teamId) || typeof leagueId !== "string") continue;
    const known =
      Boolean(leagues[leagueId]) ||
      (isPoolLeagueId(leagueId) && Boolean(poolDivisionFor(poolParentLeagueId(leagueId))));
    if (known) result[teamId] = leagueId;
  }

  const standings = (input.standings ?? {}) as Record<string, unknown>;
  const assign = (teamId: string, leagueId: string) => {
    if (origin.get(teamId) === leagueId) delete result[teamId];
    else result[teamId] = leagueId;
  };
  for (const division of POOL_DIVISIONS) {
    const country = leagues[division.parentLeague]?.country;
    if (!country) continue;
    const tiers = new Set(
      Object.values(leagues)
        .filter((league) => league.country === country)
        .map((league) => league.id),
    );
    const seat = new Map<string, string>();
    const complete = new Set<string>();
    for (const leagueId of tiers) {
      const rows = standings[leagueId];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      complete.add(leagueId);
      for (const row of rows) if (origin.has(row?.teamId)) seat.set(row.teamId, leagueId);
    }
    // Sin ningún ascendido desde la división simulada no hubo intercambio.
    if (![...seat.keys()].some(isPoolTeamId)) continue;
    for (const [teamId, home] of origin) {
      const current = result[teamId] ?? home;
      const place = seat.get(teamId);
      if (place) assign(teamId, place);
      else if (complete.has(current)) assign(teamId, poolLeagueId(division.parentLeague));
    }
  }
  return result;
}
