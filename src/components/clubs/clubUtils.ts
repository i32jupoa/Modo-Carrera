import {
  getAllTeamsIncludingPool,
  LEAGUES,
  leagueDisplayName,
  teamsByLeague,
  type Team,
} from "@/data/teams";
import {
  isPoolLeagueId,
  poolLeagueId,
  poolParentLeagueId,
} from "@/lib/leagueFormats/playoffFormats";
import { isPoolTeamId } from "@/lib/leagueFormats/poolClubs";
import type { CompetitionMark } from "@/lib/season/archiveTitles";
import { getNationalCup } from "@/lib/competitionLogos";
import { usePlayersStore } from "@/store/playersStore";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import { resultRatings } from "@/lib/saveSlim";
import { getAllPlayedFixtures } from "@/lib/teamForm";

export function norm(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export const byName = (a: Team, b: Team) => a.name.localeCompare(b.name, "es");

/**
 * Nombre, país y liga jugable de referencia de una liga o de una división
 * no jugable, como Primera Federación.
 */
export function leagueInfo(id: string) {
  const playable = !isPoolLeagueId(id);
  const parent = playable ? id : poolParentLeagueId(id);
  return { id, parent, playable, name: leagueDisplayName(id), country: LEAGUES[parent]?.country };
}

/**
 * Clubes de una liga esta temporada, por orden alfabético. De las divisiones
 * no jugables, solo los que tienen plantilla: los descendidos (y todos si tu
 * club juega en ella).
 */
export function leagueClubs(save: SaveGame, id: string): Team[] {
  const clubs =
    isPoolLeagueId(id) && id !== save.myLeague
      ? getAllTeamsIncludingPool().filter((team) => team.league === id && !isPoolTeamId(team.id))
      : teamsByLeague(id);
  return clubs.slice().sort(byName);
}

/** Ligas de un país y, al final, la división no jugable si hay descendidos en ella. */
export function countryLeagues(save: SaveGame, leagues: { id: string }[]) {
  const pools = leagues
    .map((league) => poolLeagueId(league.id))
    .filter((id) => leagueClubs(save, id).length > 0);
  return [...leagues.map((league) => league.id), ...pools].map(leagueInfo);
}

/** Nota media de la temporada de cada jugador, con todos los partidos jugados. */
export function seasonRatings(save: SaveGame): Map<string, number> {
  const totals = new Map<string, { total: number; count: number }>();
  const seasonStart = Number(String(save.season ?? "").slice(0, 4));
  for (const fixture of getAllPlayedFixtures(save)) {
    if (!fixture.result) continue;
    if (seasonStart && fixture.date && /^\d{4}-\d{2}-\d{2}/.test(fixture.date)) {
      const year = Number(fixture.date.slice(0, 4));
      const month = Number(fixture.date.slice(5, 7));
      const inSeason =
        (year === seasonStart && month >= 7) || (year === seasonStart + 1 && month <= 6);
      if (!inSeason) continue;
    }
    // Los partidos de fondo se guardan compactos: sus notas se estiman.
    for (const rating of resultRatings(fixture.result, (id) =>
      usePlayersStore.getState().getSimPlayer(id),
    )) {
      const id = String(rating.playerId ?? "");
      const minutes = Number(rating.minutes ?? 0);
      const value = Number(rating.rating);
      if (!id || minutes <= 0 || !Number.isFinite(value)) continue;
      const current = totals.get(id) ?? { total: 0, count: 0 };
      current.total += value;
      current.count += 1;
      totals.set(id, current);
    }
  }
  return new Map([...totals].map(([id, { total, count }]) => [id, total / count]));
}

export type ClubMatch = { fixture: Fixture; competition: string; mark: CompetitionMark };

/** Partidos de un club: los jugados en todas las competiciones y lo que queda de liga. */
export function clubMatches(
  save: SaveGame,
  team: Team,
): { played: ClubMatch[]; next: ClubMatch[] } {
  const faseL = (save as { faseL?: { competitions?: Record<string, any>; fixtures?: Fixture[] } })
    .faseL;
  const country = leagueInfo(team.league).country;
  const continental = (competition: string): CompetitionMark => ({
    group: "international",
    competition,
  });
  const sources: [competition: string, fixtures: unknown, mark: CompetitionMark][] = [
    ...Object.entries(save.fixtures ?? {}).map(
      ([id, list]) =>
        [leagueDisplayName(id), list, { group: "league", leagueId: id }] as [
          string,
          unknown,
          CompetitionMark,
        ],
    ),
    ...Object.values(save.cupFixtures ?? {}).map(
      (list) =>
        [
          country ? getNationalCup(country).name : "Copa",
          list,
          { group: "cup", competition: "cup", country },
        ] as [string, unknown, CompetitionMark],
    ),
    ["Champions League", save.uclFixtures, continental("ucl")],
    ["Europa League", save.uelFixtures, continental("uel")],
    ["Conference League", save.ueclFixtures, continental("uecl")],
    ["Copa Libertadores", save.libertadoresFixtures, continental("libertadores")],
    ["Copa Sudamericana", save.sudamericanaFixtures, continental("sudamericana")],
    ["AFC Champions League", save.afcFixtures, continental("afc")],
    ...Object.values(faseL?.competitions ?? {}).map(
      (comp) =>
        [
          comp?.kind === "clubworld" ? "Intercontinental" : String(comp?.name ?? "Supercopa"),
          (faseL?.fixtures ?? []).filter((f: any) => f.faseLCompetition === comp?.id),
          { group: comp?.kind === "clubworld" ? "international" : "supercup" },
        ] as [string, unknown, CompetitionMark],
    ),
  ];
  const seen = new Set<string>();
  const played: ClubMatch[] = [];
  for (const [competition, list, mark] of sources) {
    if (!Array.isArray(list)) continue;
    for (const fixture of list as Fixture[]) {
      if (!fixture?.result || (fixture.homeId !== team.id && fixture.awayId !== team.id)) continue;
      if (seen.has(fixture.id)) continue;
      seen.add(fixture.id);
      played.push({ fixture, competition, mark });
    }
  }
  const order = (match: ClubMatch) =>
    match.fixture.date ?? String(match.fixture.matchday ?? 0).padStart(4, "0");
  const league = save.fixtures?.[team.league];
  return {
    played: played.sort((a, b) => order(b).localeCompare(order(a))),
    // Solo la liga: los cruces de copa y Europa pueden estar sin sortear.
    next: (Array.isArray(league) ? (league as Fixture[]) : [])
      .filter((f) => !f.result && f.date && (f.homeId === team.id || f.awayId === team.id))
      .map((fixture) => ({
        fixture,
        competition: leagueDisplayName(team.league),
        mark: { group: "league" as const, leagueId: team.league },
      }))
      .sort((a, b) => order(a).localeCompare(order(b))),
  };
}
