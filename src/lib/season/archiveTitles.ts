/**
 * Títulos de una temporada archivada en un único formato (nombre, logo y
 * familia) para todas las vistas de Historia y palmarés. Solo lee archivos.
 */
import {
  getPrimaryLeagueForCountry,
  leagueCountry,
  leagueDisplayName,
  type LeagueId,
} from "@/data/teams";
import { getClubHonours } from "@/data/transfermarktHonours";
import { getNationalCup } from "@/lib/competitionLogos";
import type { ArchivedMatch, SeasonArchive } from "@/lib/season/seasonHistory";
import type { Fixture } from "@/lib/season";

export type TitleGroup = "international" | "league" | "cup" | "supercup";

export type ArchiveTitle = {
  /** Identifica la competición entre temporadas. */
  key: string;
  name: string;
  group: TitleGroup;
  season: string;
  teamId: string;
  /** Para el logo. */
  competition?: string;
  country?: string;
  leagueId?: string;
};

/** Lo que hace falta para pintar el logo de una competición. */
export type CompetitionMark = Pick<ArchiveTitle, "group" | "competition" | "country" | "leagueId">;

export const TITLE_GROUPS: { id: TitleGroup; label: string }[] = [
  { id: "international", label: "Internacionales" },
  { id: "league", label: "Ligas" },
  { id: "cup", label: "Copas nacionales" },
  { id: "supercup", label: "Supercopas" },
];

const CONTINENTAL = [
  ["ucl", "Champions League"],
  ["uel", "Europa League"],
  ["uecl", "Conference League"],
  ["libertadores", "Copa Libertadores"],
  ["sudamericana", "Copa Sudamericana"],
  ["afc", "AFC Champions League"],
] as const;

/** Todos los campeones de la temporada, de los internacionales a las supercopas. */
export function seasonTitles(archive: SeasonArchive): ArchiveTitle[] {
  const titles: ArchiveTitle[] = [];
  const { season } = archive;
  const add = (
    teamId: string | null | undefined,
    title: Omit<ArchiveTitle, "season" | "teamId">,
  ) => {
    if (teamId) titles.push({ ...title, season, teamId });
  };
  for (const [key, name] of CONTINENTAL)
    add(archive.europeanChampions?.[key], {
      key,
      name,
      group: "international",
      competition: key,
    });
  for (const comp of archive.faseLChampions ?? []) {
    const supercup = comp.kind === "supercup";
    add(comp.championId, {
      key: comp.competitionId,
      name: comp.kind === "clubworld" ? "Intercontinental" : comp.name,
      group: supercup ? "supercup" : "international",
    });
  }
  for (const league of archive.leagues ?? []) {
    const { leagueId } = league;
    const base = { group: "league" as const, leagueId };
    const name = leagueDisplayName(leagueId);
    if (league.tournamentChampions?.length) {
      for (const champion of league.tournamentChampions)
        add(champion.championId, {
          ...base,
          key: `${leagueId}-${champion.tournamentId}`,
          name: `${name} · ${champion.label}`,
        });
    } else {
      add(league.championId, { ...base, key: leagueId, name });
      for (const id of league.coChampionIds ?? [])
        if (id !== league.championId) add(id, { ...base, key: leagueId, name });
    }
    if (leagueId === "aleague")
      add(league.regularChampionId, { ...base, key: "aleague-plate", name: "Premiers Plate" });
    if (leagueId === "isl")
      add(league.regularChampionId, { ...base, key: "isl-shield", name: "ISL Shield" });
  }
  for (const cup of archive.domesticCupChampions ?? []) {
    const country = leagueCountry(cup.leagueId);
    add(cup.teamId, {
      key: `cup-${country ?? cup.leagueId}`,
      name: country ? getNationalCup(country).name : `Copa · ${leagueDisplayName(cup.leagueId)}`,
      group: "cup",
      competition: "cup",
      country,
    });
  }
  return titles;
}

/** Títulos del club que dirigías en esa temporada. */
export function myTitles(archive: SeasonArchive, fallbackTeamId?: string | null): ArchiveTitle[] {
  const teamId = archive.myTeamId ?? fallbackTeamId;
  return teamId ? seasonTitles(archive).filter((title) => title.teamId === teamId) : [];
}

export type CabinetTrophy = Omit<ArchiveTitle, "season" | "teamId"> & {
  /** Antes de la partida, según el palmarés real. */
  before: number;
  /** Temporadas de la partida en que se ganó. */
  seasons: string[];
  total: number;
};

/** Vitrina del club: palmarés real previo más lo ganado en la partida. */
export function clubCabinet(
  club: { name: string; league: string },
  won: ArchiveTitle[],
): { trophies: CabinetTrophy[]; verifiedAt: string | null } {
  const honours = getClubHonours(club.name);
  const country = leagueCountry(club.league);
  const top = country ? getPrimaryLeagueForCountry(country) : undefined;
  const byKey = new Map<string, CabinetTrophy>();
  const before = (
    count: number | null | undefined,
    trophy: Omit<ArchiveTitle, "season" | "teamId">,
  ) => {
    if (count) byKey.set(trophy.key, { ...trophy, before: count, seasons: [], total: count });
  };
  if (honours) {
    const { counts } = honours;
    const continental = (key: string, name: string) => ({
      key,
      name,
      group: "international" as const,
      competition: key,
    });
    before(counts.championsLeague, continental("ucl", "Champions League"));
    before(counts.europaLeague, continental("uel", "Europa League"));
    before(counts.conferenceLeague, continental("uecl", "Conference League"));
    before(counts.libertadores, continental("libertadores", "Copa Libertadores"));
    if (top)
      before(counts.nationalLeague1, {
        key: top,
        name: leagueDisplayName(top),
        group: "league",
        leagueId: top,
      });
    if (country)
      before(counts.nationalCup, {
        key: `cup-${country}`,
        name: getNationalCup(country).name,
        group: "cup",
        competition: "cup",
        country,
      });
  }
  for (const { season, teamId: _club, ...title } of won) {
    const trophy = byKey.get(title.key) ?? { ...title, before: 0, seasons: [], total: 0 };
    trophy.seasons.push(season);
    trophy.total += 1;
    byKey.set(title.key, trophy);
  }
  const order = TITLE_GROUPS.map((group) => group.id);
  return {
    trophies: [...byKey.values()].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group)),
    verifiedAt: honours?.verifiedAt ?? null,
  };
}

/** Partido archivado con la forma de los de competición, para las mismas filas y cuadros. */
export function archivedFixture(match: ArchivedMatch): Fixture {
  return {
    id: match.id,
    competition: "cup",
    league: match.leagueId as LeagueId,
    matchday: match.matchday,
    round: match.round ?? undefined,
    date: match.date ?? undefined,
    homeId: match.homeId,
    awayId: match.awayId,
    result: {
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      events: [],
      ...(match.homePenalties != null && match.awayPenalties != null
        ? { penalties: { homeGoals: match.homePenalties, awayGoals: match.awayPenalties } }
        : {}),
      ...(match.extraTimeHomeGoals != null || match.extraTimeAwayGoals != null
        ? {
            extraTime: {
              homeGoals: match.extraTimeHomeGoals ?? 0,
              awayGoals: match.extraTimeAwayGoals ?? 0,
            },
          }
        : {}),
    },
  } as unknown as Fixture;
}
