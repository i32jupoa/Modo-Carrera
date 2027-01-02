/**
 * Historial y récords de TU carrera (2026-12-28).
 *
 * Agrega solo datos reales archivados al cerrar cada temporada
 * (SeasonArchive). Nada se inventa: si un archivo antiguo no trae
 * partidos de tu club, rachas/goleadas/memorables empiezan a contar
 * desde la primera temporada cerrada con myClubMatches, y la vista
 * lo dice. Reentrar nunca duplica: todo se deriva de los archivos.
 */
import {
  buildSeasonTeamOfSeason,
  type ArchivedMatch,
  type PlayerSeasonArchiveRecord,
  type SeasonArchive,
  type SeasonArchiveElevenPlayer,
} from "./seasonHistory";

export type CareerSeasonRow = {
  season: string;
  leagueId: string | null;
  position: number | null;
  points: number | null;
  played: number | null;
  won: number | null;
  drawn: number | null;
  lost: number | null;
  gf: number | null;
  ga: number | null;
  titles: string[];
  topScorer: { playerId: string; playerName: string; goals: number } | null;
  bestPlayer: {
    playerId: string;
    playerName: string;
    detail: string;
  } | null;
};

export type CareerRecord = {
  label: string;
  value: string;
  detail: string;
  playerId?: string;
};

export type MemorableMatch = {
  season: string;
  match: ArchivedMatch;
  tag: string;
  myGoals: number;
  theirGoals: number;
  opponentId: string;
};

export type CareerHistory = {
  teamId: string | null;
  seasons: CareerSeasonRow[];
  totalTitles: number;
  records: CareerRecord[];
  eraEleven: Array<SeasonArchiveElevenPlayer & { nationality?: string; seasons: number }>;
  memorable: MemorableMatch[];
  /** Temporadas con partidos de tu club archivados (rachas/goleadas). */
  seasonsWithMatches: number;
  /** true si hay temporadas antiguas sin partidos archivados. */
  hasLegacySeasons: boolean;
};

function seasonYear(season: string) {
  return Number.parseInt(season.slice(0, 4), 10) || 0;
}

function titlesFor(archive: SeasonArchive, teamId: string): string[] {
  const titles: string[] = [];
  for (const league of archive.leagues ?? []) {
    if (league.tournamentChampions?.length) {
      for (const champion of league.tournamentChampions)
        if (champion.championId === teamId) titles.push(`${champion.label} · ${league.leagueId}`);
    } else if (league.championId === teamId) {
      titles.push(`Liga · ${league.leagueId}`);
    }
    if (league.coChampionIds?.includes(teamId) && league.championId !== teamId)
      titles.push(`Liga · ${league.leagueId}`);
    if (league.regularChampionId === teamId && league.leagueId === "aleague")
      titles.push("Premiers Plate");
    if (league.regularChampionId === teamId && league.leagueId === "isl") titles.push("Shield");
  }
  for (const cup of archive.domesticCupChampions ?? [])
    if (cup.teamId === teamId) titles.push(`Copa · ${cup.leagueId}`);
  const euro = archive.europeanChampions;
  if (euro?.ucl === teamId) titles.push("Champions League");
  if (euro?.uel === teamId) titles.push("Europa League");
  if (euro?.uecl === teamId) titles.push("Conference League");
  if (euro?.libertadores === teamId) titles.push("Copa Libertadores");
  if (euro?.sudamericana === teamId) titles.push("Copa Sudamericana");
  if (euro?.afc === teamId) titles.push("AFC Champions League Elite");
  for (const comp of archive.faseLChampions ?? [])
    if (comp.championId === teamId)
      titles.push(comp.kind === "clubworld" ? "Intercontinental" : comp.name);
  return titles;
}

function myRecords(archive: SeasonArchive, teamId: string): PlayerSeasonArchiveRecord[] {
  return (archive.playerSeasonRecords ?? []).filter((record) => record.clubId === teamId);
}

function bestPlayerOf(records: PlayerSeasonArchiveRecord[]) {
  const eligible = records.filter((r) => r.appearances >= 5 || r.goals + r.assists >= 5);
  if (!eligible.length) return null;
  const scored = eligible
    .map((r) => ({
      record: r,
      score:
        (r.averageRating ? (r.averageRating - 6) * 20 : 0) +
        r.goals * 1.2 +
        r.assists * 0.8 +
        Math.min(45, r.appearances) * 0.15,
    }))
    .sort((a, b) => b.score - a.score || a.record.playerName.localeCompare(b.record.playerName));
  const best = scored[0].record;
  return {
    playerId: best.playerId,
    playerName: best.playerName,
    detail: [
      best.averageRating ? `${best.averageRating.toFixed(2)} de nota media` : null,
      `${best.goals} goles`,
      `${best.assists} asistencias`,
      `${best.appearances} partidos`,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

type EraPlayer = {
  playerId: string;
  playerName: string;
  positions: string[];
  nationality?: string;
  goals: number;
  assists: number;
  appearances: number;
  seasons: number;
  bestOvr: number;
  ratingWeighted: number;
  ratingWeight: number;
  bestSeason: { season: string; goals: number; assists: number; appearances: number } | null;
  youngestAge: number | null;
  youngestScorerAge: number | null;
};

export function buildCareerHistory(archives: readonly SeasonArchive[]): CareerHistory {
  const sorted = [...archives].sort((a, b) => seasonYear(a.season) - seasonYear(b.season));
  const teamId = sorted.at(-1)?.myTeamId ?? sorted.find((a) => a.myTeamId)?.myTeamId ?? null;
  if (!teamId) {
    return {
      teamId: null,
      seasons: [],
      totalTitles: 0,
      records: [],
      eraEleven: [],
      memorable: [],
      seasonsWithMatches: 0,
      hasLegacySeasons: false,
    };
  }

  const seasons: CareerSeasonRow[] = [];
  const era = new Map<string, EraPlayer>();
  const allMatches: Array<{ season: string; match: ArchivedMatch }> = [];
  let seasonsWithMatches = 0;
  let totalTitles = 0;

  for (const archive of sorted) {
    const club = archive.myTeamId ?? teamId;
    const standing = archive.leagues
      .find((league) => league.leagueId === archive.myLeague)
      ?.table.find((row) => row.teamId === club);
    const titles = titlesFor(archive, club);
    totalTitles += titles.length;
    const records = myRecords(archive, club);
    const topScorer = [...records].sort(
      (a, b) => b.goals - a.goals || a.playerName.localeCompare(b.playerName),
    )[0];
    seasons.push({
      season: archive.season,
      leagueId: archive.myLeague ?? null,
      position: standing?.position ?? archive.myFinalPosition ?? null,
      points: standing?.points ?? null,
      played: standing?.played ?? null,
      won: standing?.won ?? null,
      drawn: standing?.drawn ?? null,
      lost: standing?.lost ?? null,
      gf: standing?.gf ?? null,
      ga: standing?.ga ?? null,
      titles,
      topScorer:
        topScorer && topScorer.goals > 0
          ? { playerId: topScorer.playerId, playerName: topScorer.playerName, goals: topScorer.goals }
          : null,
      bestPlayer: bestPlayerOf(records),
    });

    for (const record of records) {
      const current = era.get(record.playerId) ?? {
        playerId: record.playerId,
        playerName: record.playerName,
        positions: record.positions ?? [],
        nationality: record.nationality,
        goals: 0,
        assists: 0,
        appearances: 0,
        seasons: 0,
        bestOvr: 0,
        ratingWeighted: 0,
        ratingWeight: 0,
        bestSeason: null,
        youngestAge: null,
        youngestScorerAge: null,
      };
      current.playerName = record.playerName;
      if (record.positions?.length) current.positions = record.positions;
      if (record.nationality) current.nationality = record.nationality;
      current.goals += record.goals;
      current.assists += record.assists;
      current.appearances += record.appearances;
      current.seasons += 1;
      current.bestOvr = Math.max(current.bestOvr, record.ovr ?? 0);
      if (record.averageRating && record.appearances > 0) {
        current.ratingWeighted += record.averageRating * record.appearances;
        current.ratingWeight += record.appearances;
      }
      if (
        !current.bestSeason ||
        record.goals + record.assists >
          current.bestSeason.goals + current.bestSeason.assists
      ) {
        current.bestSeason = {
          season: archive.season,
          goals: record.goals,
          assists: record.assists,
          appearances: record.appearances,
        };
      }
      if (record.age && record.appearances > 0)
        current.youngestAge =
          current.youngestAge == null ? record.age : Math.min(current.youngestAge, record.age);
      if (record.age && record.goals > 0)
        current.youngestScorerAge =
          current.youngestScorerAge == null
            ? record.age
            : Math.min(current.youngestScorerAge, record.age);
      era.set(record.playerId, current);
    }

    const matches = (archive.myClubMatches ?? []).filter(
      (m) => m.homeId === club || m.awayId === club,
    );
    if (matches.length) seasonsWithMatches += 1;
    for (const match of matches) allMatches.push({ season: archive.season, match });
  }

  // Récords de jugadores de tu era.
  const eraPlayers = [...era.values()];
  const records: CareerRecord[] = [];
  const pushPlayerRecord = (
    label: string,
    player: EraPlayer | undefined,
    detail: (p: EraPlayer) => string,
  ) => {
    if (player) records.push({ label, value: player.playerName, detail: detail(player), playerId: player.playerId });
  };
  pushPlayerRecord(
    "Más goles en tu era",
    [...eraPlayers].sort((a, b) => b.goals - a.goals)[0],
    (p) => `${p.goals} ${p.goals === 1 ? "gol" : "goles"} · ${p.seasons} ${p.seasons === 1 ? "temporada" : "temporadas"}`,
  );
  pushPlayerRecord(
    "Más asistencias en tu era",
    [...eraPlayers].sort((a, b) => b.assists - a.assists)[0],
    (p) => `${p.assists} asistencias · ${p.seasons} ${p.seasons === 1 ? "temporada" : "temporadas"}`,
  );
  pushPlayerRecord(
    "Más partidos en tu era",
    [...eraPlayers].sort((a, b) => b.appearances - a.appearances)[0],
    (p) => `${p.appearances} partidos · ${p.seasons} ${p.seasons === 1 ? "temporada" : "temporadas"}`,
  );
  const bestSeasonPlayer = [...eraPlayers]
    .filter((p) => p.bestSeason)
    .sort(
      (a, b) =>
        b.bestSeason!.goals + b.bestSeason!.assists - (a.bestSeason!.goals + a.bestSeason!.assists),
    )[0];
  pushPlayerRecord("Mejor temporada individual", bestSeasonPlayer, (p) =>
    `${p.bestSeason!.goals} ${p.bestSeason!.goals === 1 ? "gol" : "goles"} y ${p.bestSeason!.assists} asistencias en ${p.bestSeason!.season}`,
  );
  pushPlayerRecord(
    "Más joven en jugar",
    [...eraPlayers]
      .filter((p) => p.youngestAge != null)
      .sort((a, b) => a.youngestAge! - b.youngestAge!)[0],
    (p) => `${p.youngestAge} años`,
  );
  pushPlayerRecord(
    "Más joven en marcar",
    [...eraPlayers]
      .filter((p) => p.youngestScorerAge != null)
      .sort((a, b) => a.youngestScorerAge! - b.youngestScorerAge!)[0],
    (p) => `${p.youngestScorerAge} años`,
  );

  // Fichaje más caro y venta más cara de tu club.
  const transfers = sorted.flatMap((archive) =>
    (archive.seasonTransfers ?? archive.featuredTransfers ?? []).map((t) => ({
      ...t,
      season: archive.season,
      club: archive.myTeamId ?? teamId,
    })),
  );
  const biggestSigning = transfers
    .filter((t) => t.toClubId === t.club && t.fee > 0)
    .sort((a, b) => b.fee - a.fee)[0];
  if (biggestSigning)
    records.push({
      label: "Fichaje más caro",
      value: biggestSigning.playerName,
      detail: `${(biggestSigning.fee / 1_000_000).toFixed(1).replace(/\.0$/, "")} M€ · ${biggestSigning.season}`,
      playerId: biggestSigning.playerId,
    });
  const biggestSale = transfers
    .filter((t) => t.fromClubId === t.club && t.fee > 0)
    .sort((a, b) => b.fee - a.fee)[0];
  if (biggestSale)
    records.push({
      label: "Venta más cara",
      value: biggestSale.playerName,
      detail: `${(biggestSale.fee / 1_000_000).toFixed(1).replace(/\.0$/, "")} M€ · ${biggestSale.season}`,
      playerId: biggestSale.playerId,
    });

  // Goleadas y rachas desde los partidos archivados de tu club.
  const oriented = allMatches
    .map(({ season, match }) => {
      const club = teamId;
      const home = match.homeId === club;
      return {
        season,
        match,
        myGoals: home ? match.homeGoals : match.awayGoals,
        theirGoals: home ? match.awayGoals : match.homeGoals,
        opponentId: home ? match.awayId : match.homeId,
      };
    })
    .sort(
      (a, b) =>
        String(a.match.date ?? "").localeCompare(String(b.match.date ?? "")) ||
        seasonYear(a.season) - seasonYear(b.season),
    );
  const biggestWin = [...oriented].sort(
    (a, b) => b.myGoals - b.theirGoals - (a.myGoals - a.theirGoals) || b.myGoals - a.myGoals,
  )[0];
  if (biggestWin && biggestWin.myGoals > biggestWin.theirGoals)
    records.push({
      label: "Mayor goleada a favor",
      value: `${biggestWin.myGoals}-${biggestWin.theirGoals}`,
      detail: `${biggestWin.match.competitionLabel ?? "Partido"} · ${biggestWin.season}`,
    });
  const biggestLoss = [...oriented].sort(
    (a, b) => b.theirGoals - b.myGoals - (a.theirGoals - a.myGoals) || b.theirGoals - a.theirGoals,
  )[0];
  if (biggestLoss && biggestLoss.theirGoals > biggestLoss.myGoals)
    records.push({
      label: "Mayor goleada en contra",
      value: `${biggestLoss.myGoals}-${biggestLoss.theirGoals}`,
      detail: `${biggestLoss.match.competitionLabel ?? "Partido"} · ${biggestLoss.season}`,
    });
  let bestWinStreak = 0;
  let bestUnbeaten = 0;
  let winRun = 0;
  let unbeatenRun = 0;
  for (const item of oriented) {
    if (item.myGoals > item.theirGoals) {
      winRun += 1;
      unbeatenRun += 1;
    } else if (item.myGoals === item.theirGoals) {
      winRun = 0;
      unbeatenRun += 1;
    } else {
      winRun = 0;
      unbeatenRun = 0;
    }
    bestWinStreak = Math.max(bestWinStreak, winRun);
    bestUnbeaten = Math.max(bestUnbeaten, unbeatenRun);
  }
  if (bestWinStreak >= 3)
    records.push({
      label: "Racha de victorias",
      value: `${bestWinStreak} seguidas`,
      detail: "En todas las competiciones",
    });
  if (bestUnbeaten >= 5)
    records.push({
      label: "Racha invicto",
      value: `${bestUnbeaten} partidos`,
      detail: "En todas las competiciones",
    });

  // Once de tu era: rendimiento acumulado con demarcaciones naturales,
  // reutilizando el selector del once de la temporada sobre totales.
  const eraRecords: PlayerSeasonArchiveRecord[] = eraPlayers.map((p) => ({
    playerId: p.playerId,
    playerName: p.playerName,
    clubId: teamId,
    goals: p.goals,
    assists: p.assists,
    appearances: p.appearances,
    positions: p.positions,
    ovr: p.bestOvr,
    averageRating: p.ratingWeight ? p.ratingWeighted / p.ratingWeight : undefined,
    nationality: p.nationality,
  }));
  const eraEleven = buildSeasonTeamOfSeason(eraRecords).map((player) => ({
    ...player,
    nationality: era.get(player.playerId)?.nationality,
    seasons: era.get(player.playerId)?.seasons ?? 1,
  }));

  // Partidos que marcaron tu carrera.
  const memorable: MemorableMatch[] = [];
  const seenMatch = new Set<string>();
  const addMemorable = (item: (typeof oriented)[number], tag: string) => {
    const key = `${item.season}|${item.match.id}|${item.match.homeId}|${item.match.awayId}`;
    if (seenMatch.has(key)) return;
    seenMatch.add(key);
    memorable.push({ season: item.season, match: item.match, tag, myGoals: item.myGoals, theirGoals: item.theirGoals, opponentId: item.opponentId });
  };
  for (const item of oriented) {
    const round = String(item.match.round ?? "").toLowerCase();
    if (round.includes("final") && !round.includes("semi") && !round.includes("cuart"))
      addMemorable(item, `Final · ${item.match.competitionLabel ?? ""}`.trim());
  }
  for (const item of oriented) if (item.match.derbyTitle) addMemorable(item, item.match.derbyTitle);
  for (const item of oriented) if (item.match.comeback) addMemorable(item, "Remontada");
  for (const item of [...oriented]
    .filter((i) => i.myGoals - i.theirGoals >= 4)
    .sort((a, b) => b.myGoals - b.theirGoals - (a.myGoals - a.theirGoals))
    .slice(0, 5))
    addMemorable(item, "Goleada");

  return {
    teamId,
    seasons,
    totalTitles,
    records,
    eraEleven,
    memorable: memorable.slice(0, 40),
    seasonsWithMatches,
    hasLegacySeasons: seasonsWithMatches < sorted.length,
  };
}
