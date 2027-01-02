import type { LeagueId } from "@/data/teams";
import { ALL_LEAGUES, loadSave, type SaveGame } from "@/lib/store";
import { LEAGUES, teamById } from "@/data/teams";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { generateLeagueFixtures, type Fixture } from "@/lib/season";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { getNextPhaseFixtures, getSplitLeagueFormat } from "@/lib/leagueFormats/splitFormats";
import {
  getNextShortPhaseFixtures,
  getPlannedLeagueTotalRounds,
  getShortLeagueFormat,
  hasShortTournamentFixtures,
} from "@/lib/leagueFormats/shortTournaments";
import {
  getMlsFormat,
  getNextMlsPhaseFixtures,
  hasMlsFixtures,
} from "@/lib/leagueFormats/mlsFormat";
import { usePlayersStore, type PlayerStats } from "@/store/playersStore";
import { finalLineupIdsOf, participantIdsOf, resultRatings } from "@/lib/saveSlim";
import type { Player } from "@/data/players";
import type { DynamicPlayerStats, MonthlyStats } from "@/types/playerStats";
import {
  awardSeasonScore,
  buildAwardXI,
  buildGlobalSeasonXI,
  buildLeagueSeasonXI,
  europeanAwardScore,
  isTopFiveLeague,
  leaguePrestige,
  monthlyAwardScore,
  positionGroupOf,
  rankAwardSeason,
  type AwardScoreBreakdown,
} from "./awardsCore";

export { LEAGUE_PRESTIGE, leaguePrestige } from "./awardsCore";

export type AwardPlayer = Player & {
  stats: PlayerStats;
  cupGoals: number;
  cupAssists: number;
  teamName: string;
  leagueId: LeagueId;
  leagueName: string;
  leagueMultiplier: number;
  leagueGoals: number;
  leagueAssists: number;
  leagueAppearances: number;
  leagueMotm: number;
  leagueCleanSheets: number;
  averageRating: number;
  seasonGoals: number;
  seasonAssists: number;
  seasonAppearances: number;
  seasonMinutes: number;
  seasonMVPs: number;
  seasonCleanSheets: number;
  uclGoals: number;
  uclAssists: number;
  uclAppearances: number;
  uclMotm: number;
  uclCleanSheets: number;
  uclFinalMvp: boolean;
  uelGoals: number;
  uelAssists: number;
  uelAppearances: number;
  uelMotm: number;
  uelCleanSheets: number;
  uelFinalMvp: boolean;
  ueclGoals: number;
  ueclAssists: number;
  ueclAppearances: number;
  ueclMotm: number;
  ueclCleanSheets: number;
  ueclFinalMvp: boolean;
  titles: number;
  leagueTitles: number;
  domesticCupTitle: boolean;
  uclChampion: boolean;
  uelChampion: boolean;
  ueclChampion: boolean;
  teamSeasonScore: number;
  uclStageScore: number;
  uclDecisiveScore: number;
  uelStageScore: number;
  uelDecisiveScore: number;
  ueclStageScore: number;
  ueclDecisiveScore: number;
  awardScore: number;
  currentOVR: number;
  /** Prestigio deportivo de su liga para premios (0-1, ver awardsCore). */
  leaguePrestige: number;
  /** Nota media ajustada por nivel de liga. */
  adjustedRating: number;
  scoreBreakdown: AwardScoreBreakdown;
};

export type SeasonAward = {
  player: AwardPlayer | null;
  score: number;
  label: string;
  detail: string;
  provisional: boolean;
};

export type GoldenShoeCandidate = AwardPlayer & { points: number };
export type GoldenPassCandidate = AwardPlayer & { points: number };
export type BallonDorCandidate = AwardPlayer & {
  points: number;
  ratingPoints: number;
  productionPoints: number;
  mvpPoints: number;
  cleanSheetPoints: number;
  championsPoints: number;
  decisivePoints: number;
  trophyPoints: number;
  consistencyPoints: number;
  prestigePoints: number;
};
export type ChampionsRankingEntry = AwardPlayer & { points: number };
/** Clasificación de un premio sin desglose propio. */
export type RankedAwardPlayer = AwardPlayer & { points: number };
export type MonthlyRankingEntry = AwardPlayer & { points: number; monthlyStats: MonthlyStats };

export type MonthlyAward = {
  month: number;
  year: number;
  label: string;
  leagueId: LeagueId;
  leagueName: string;
  player: MonthlyRankingEntry | null;
  xi: AwardPlayer[];
  ranking: MonthlyRankingEntry[];
  available: boolean;
  published: boolean;
};

export type SeasonXI = AwardPlayer[];

export type AwardsSnapshot = {
  ballon: SeasonAward;
  ballonRanking: BallonDorCandidate[];
  goldenBoy: SeasonAward;
  goldenBoyRanking: RankedAwardPlayer[];
  shoe: { award: SeasonAward; leaderboard: GoldenShoeCandidate[] };
  pass: { award: SeasonAward; leaderboard: GoldenPassCandidate[] };
  glove: SeasonAward;
  gloveRanking: RankedAwardPlayer[];
  seasonXI: SeasonXI;
  championsPlayer: SeasonAward;
  championsRanking: ChampionsRankingEntry[];
  championsXI: SeasonXI;
  europaLeaguePlayer: SeasonAward;
  europaLeagueRanking: ChampionsRankingEntry[];
  europaLeagueXI: SeasonXI;
  conferenceLeaguePlayer: SeasonAward;
  conferenceLeagueRanking: ChampionsRankingEntry[];
  conferenceLeagueXI: SeasonXI;
};

export type MonthlyPeriod = { year: number; month: number; label: string };

function getZeroStats(): PlayerStats {
  return {
    goals: 0,
    assists: 0,
    appearances: 0,
    cupGoals: 0,
    cupAssists: 0,
    cupAppearances: 0,
    uclGoals: 0,
    uclAssists: 0,
    uclAppearances: 0,
    cleanSheets: 0,
    cupCleanSheets: 0,
    uclCleanSheets: 0,
    motm: 0,
    cupMotm: 0,
    uclMotm: 0,
    uelGoals: 0,
    uelAssists: 0,
    uelAppearances: 0,
    uelCleanSheets: 0,
    uelMotm: 0,
    ueclGoals: 0,
    ueclAssists: 0,
    ueclAppearances: 0,
    ueclCleanSheets: 0,
    ueclMotm: 0,
    uclYellowCards: 0,
    uclRedCards: 0,
    uelYellowCards: 0,
    uelRedCards: 0,
    ueclYellowCards: 0,
    ueclRedCards: 0,
    yellowCards: 0,
    redCards: 0,
    accumulatedYellowCards: 0,
    injuredUntil: 0,
    morale: 70,
    formHistory: [],
    dynamicStats: undefined,
  } as unknown as PlayerStats;
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, decimals = 2): number {
  const p = 10 ** decimals;
  return Math.round(value * p) / p;
}

function isGoalkeeper(player: AwardPlayer): boolean {
  // Grupo por demarcación principal (awardsCore), no por cualquier secundaria.
  return positionGroupOf(player) === "GK";
}

export function goldenShoeMultiplier(leagueId: LeagueId): number {
  if (isTopFiveLeague(leagueId)) return 2;
  const onePointFiveLeagues = new Set([
    "ligaportugal",
    "eredivisie",
    "trendyolsperlig",
    "1aproleague",
    "scottish",
    "pkobpekstraklasa",
    "ekstraklasa", // id real de la liga polaca
    "bracksuperleague",
    "3fsuperliga",
    "allsvenskan",
    "eliteserien",
    "austrianbundesliga",
    "superliga",
    // Primeras divisiones europeas nuevas: mismo coeficiente que sus pares.
    "hellasliga",
    "ceskaliga",
    "ukrayinaliha",
    "ligahrvatska",
    "ligacyprus",
    "magyarliga",
    "sseairtricitypd",
  ]);
  return LEAGUES[leagueId] && onePointFiveLeagues.has(leagueId) ? 1.5 : 1;
}

function isEuropeanTopFlight(leagueId: string): boolean {
  // Golden Boy es un premio europeo: ligas europeas de cierto nivel.
  return goldenShoeMultiplier(leagueId) >= 1.5 || leaguePrestige(leagueId) >= 0.5;
}

/** Stats SOLO de liga: resta copa, Europa y continentales (LIB/SUD/AFC). */
export function seasonLeagueStats(st: PlayerStats) {
  const continental = (suffix: string) =>
    Number((st as any)[`libertadores${suffix}`] ?? 0) +
    Number((st as any)[`sudamericana${suffix}`] ?? 0) +
    Number((st as any)[`afc${suffix}`] ?? 0);
  return {
    goals: Math.max(
      0,
      (st.goals ?? 0) -
        (st.cupGoals ?? 0) -
        (st.uclGoals ?? 0) -
        (st.uelGoals ?? 0) -
        (st.ueclGoals ?? 0) -
        continental("Goals"),
    ),
    assists: Math.max(
      0,
      (st.assists ?? 0) -
        (st.cupAssists ?? 0) -
        (st.uclAssists ?? 0) -
        (st.uelAssists ?? 0) -
        (st.ueclAssists ?? 0) -
        continental("Assists"),
    ),
    appearances: Math.max(
      0,
      (st.appearances ?? 0) -
        (st.cupAppearances ?? 0) -
        (st.uclAppearances ?? 0) -
        (st.uelAppearances ?? 0) -
        (st.ueclAppearances ?? 0) -
        continental("Appearances"),
    ),
    motm: Math.max(
      0,
      (st.motm ?? 0) -
        (st.cupMotm ?? 0) -
        (st.uclMotm ?? 0) -
        (st.uelMotm ?? 0) -
        (st.ueclMotm ?? 0) -
        continental("Motm"),
    ),
    cleanSheets: Math.max(
      0,
      (st.cleanSheets ?? 0) -
        (st.cupCleanSheets ?? 0) -
        (st.uclCleanSheets ?? 0) -
        (st.uelCleanSheets ?? 0) -
        (st.ueclCleanSheets ?? 0) -
        continental("CleanSheets"),
    ),
  };
}

function estimatedRating(
  player: Player,
  dynamic: DynamicPlayerStats | undefined,
  rawStats: PlayerStats,
): number {
  const count = dynamic?.seasonRatingCount ?? 0;
  if (count > 0) return clamp(dynamic?.seasonAverageRating ?? 6, 1, 10);

  const appearances = Math.max(1, dynamic?.seasonAppearances ?? rawStats.appearances ?? 1);
  const goals = dynamic?.seasonGoals ?? rawStats.goals ?? 0;
  const assists = dynamic?.seasonAssists ?? rawStats.assists ?? 0;
  const mvps = dynamic?.seasonMVPs ?? rawStats.motm ?? 0;
  const contribution =
    Math.min(0.75, ((goals + assists) / appearances) * 0.38) +
    Math.min(0.32, (mvps / appearances) * 0.32);
  return clamp(
    6.35 +
      (Math.max(player.rating, Number(dynamic?.currentOVR ?? player.rating)) - 75) * 0.045 +
      contribution,
    6,
    8.8,
  );
}

type AwardTeamContext = {
  titlesByTeam: Map<string, number>;
  leagueTitlesByTeam: Map<string, number>;
  seasonScoreByTeam: Map<string, number>;
  uclStageScoreByTeam: Map<string, number>;
  uelStageScoreByTeam: Map<string, number>;
  ueclStageScoreByTeam: Map<string, number>;
};

function domesticCupChampions(save: SaveGame): Set<string> {
  return new Set(
    Object.values(save.cupChampion ?? {}).filter(
      (teamId): teamId is string => typeof teamId === "string" && teamId.length > 0,
    ),
  );
}

function buildAwardTeamContext(save: SaveGame): AwardTeamContext {
  const titlesByTeam = new Map<string, number>();
  const leagueTitlesByTeam = new Map<string, number>();
  const seasonScoreByTeam = new Map<string, number>();
  const uclStageScoreByTeam = new Map<string, number>();
  const uelStageScoreByTeam = new Map<string, number>();
  const ueclStageScoreByTeam = new Map<string, number>();
  const cupChampions = domesticCupChampions(save);

  const add = (map: Map<string, number>, teamId: string, value: number) =>
    map.set(teamId, (map.get(teamId) ?? 0) + value);

  for (const leagueId of ALL_LEAGUES) {
    const table = save.standings?.[leagueId] ?? [];
    if (!table?.length) continue;
    const fixtures = save.fixtures?.[leagueId] ?? [];
    if (fixtures.length && fixtures.some((fixture) => !fixture.result)) continue;
    const sorted = [...table].sort(
      (a, b) =>
        (a.position != null && b.position != null ? a.position - b.position : 0) ||
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf,
    );
    for (let pos = 0; pos < sorted.length; pos++) {
      const teamId = sorted[pos].teamId;
      const base = pos === 0 ? 16 : pos === 1 ? 10 : pos === 2 ? 7 : Math.max(0, 5 - pos * 0.25);
      add(seasonScoreByTeam, teamId, base);
    }
    const champion = sorted[0]?.teamId;
    if (champion) {
      add(leagueTitlesByTeam, champion, 1);
      add(titlesByTeam, champion, 1);
      add(seasonScoreByTeam, champion, 10);
    }
  }

  for (const teamId of cupChampions) {
    add(titlesByTeam, teamId, 1);
    add(seasonScoreByTeam, teamId, 6);
  }
  if (save.uclChampion) {
    add(titlesByTeam, save.uclChampion, 1);
    add(seasonScoreByTeam, save.uclChampion, 18);
  }
  if (save.uelChampion) {
    add(titlesByTeam, save.uelChampion, 1);
    add(seasonScoreByTeam, save.uelChampion, 11);
  }
  if (save.ueclChampion) {
    add(titlesByTeam, save.ueclChampion, 1);
    add(seasonScoreByTeam, save.ueclChampion, 7);
  }

  for (const fixture of save.uclFixtures ?? []) {
    if (!fixture.result) continue;
    const weight = europeanRoundWeight(fixture.round);
    if (fixture.homeId) add(uclStageScoreByTeam, fixture.homeId, weight);
    if (fixture.awayId) add(uclStageScoreByTeam, fixture.awayId, weight);
  }
  for (const fixture of save.uelFixtures ?? []) {
    if (!fixture.result) continue;
    const weight = europeanRoundWeight(fixture.round);
    if (fixture.homeId) add(uelStageScoreByTeam, fixture.homeId, weight);
    if (fixture.awayId) add(uelStageScoreByTeam, fixture.awayId, weight);
  }
  for (const fixture of save.ueclFixtures ?? []) {
    if (!fixture.result) continue;
    const weight = europeanRoundWeight(fixture.round);
    if (fixture.homeId) add(ueclStageScoreByTeam, fixture.homeId, weight);
    if (fixture.awayId) add(ueclStageScoreByTeam, fixture.awayId, weight);
  }
  if (save.uclChampion) add(uclStageScoreByTeam, save.uclChampion, 6);
  if (save.uelChampion) add(uelStageScoreByTeam, save.uelChampion, 4);
  if (save.ueclChampion) add(ueclStageScoreByTeam, save.ueclChampion, 3);

  return {
    titlesByTeam,
    leagueTitlesByTeam,
    seasonScoreByTeam,
    uclStageScoreByTeam,
    uelStageScoreByTeam,
    ueclStageScoreByTeam,
  };
}

function europeanRoundWeight(round?: string): number {
  if (!round) return 0;
  if (round === "Final") return 9;
  if (round.includes("SF")) return 7;
  if (round.includes("QF")) return 5;
  if (round.includes("R16")) return 3.5;
  if (round === "Playoff") return 2.5;
  return 1;
}

function uclRoundWeight(round?: string): number {
  return europeanRoundWeight(round);
}

function europeanFixtures(save: SaveGame, competition: "ucl" | "uel" | "uecl"): Fixture[] {
  if (competition === "ucl") return save.uclFixtures ?? [];
  if (competition === "uel") return save.uelFixtures ?? [];
  return save.ueclFixtures ?? [];
}

function europeanChampion(save: SaveGame, competition: "ucl" | "uel" | "uecl"): string | null {
  if (competition === "ucl") return save.uclChampion ?? null;
  if (competition === "uel") return save.uelChampion ?? null;
  return save.ueclChampion ?? null;
}

function europeanFinalMvpIds(save: SaveGame, competition: "ucl" | "uel" | "uecl"): Set<string> {
  const ids = new Set<string>();
  for (const fixture of europeanFixtures(save, competition)) {
    if (fixture.round === "Final" && fixture.result?.mvp?.playerId)
      ids.add(fixture.result.mvp.playerId);
  }
  return ids;
}

function uclFinalMvpIds(save: SaveGame): Set<string> {
  return europeanFinalMvpIds(save, "ucl");
}

function buildEuropeanDecisivePlayerScores(
  save: SaveGame,
  competition: "ucl" | "uel" | "uecl",
): Map<string, number> {
  const scores = new Map<string, number>();
  for (const fixture of europeanFixtures(save, competition)) {
    if (!fixture.result) continue;
    const weight = europeanRoundWeight(fixture.round);
    if (weight <= 0) continue;
    const result = fixture.result;
    const lineupIds = new Set<string>(participantIdsOf(result));
    const ratingMap = new Map(
      resultRatings(result, (id) => usePlayersStore.getState().getSimPlayer(id)).map((r) => [
        r.playerId,
        r.rating,
      ]),
    );
    const goalCount = new Map<string, number>();
    const assistCount = new Map<string, number>();
    for (const event of [...(result.events ?? []), ...(result.extraTime?.events ?? [])]) {
      if (event.type === "own_goal") continue;
      if (
        event.type === "goal" ||
        event.type === "penalty_goal" ||
        event.type === "free_kick_goal"
      ) {
        goalCount.set(event.scorerId, (goalCount.get(event.scorerId) ?? 0) + 1);
        if (event.assistId)
          assistCount.set(event.assistId, (assistCount.get(event.assistId) ?? 0) + 1);
      }
    }
    for (const playerId of lineupIds) {
      const rating = ratingMap.get(playerId) ?? 6;
      const goals = goalCount.get(playerId) ?? 0;
      const assists = assistCount.get(playerId) ?? 0;
      const mvp = result.mvp?.playerId === playerId ? 1 : 0;
      const performance = Math.max(0, (rating - 6) * 1.9) + goals * 2.3 + assists * 1.2 + mvp * 3.6;
      scores.set(playerId, (scores.get(playerId) ?? 0) + performance * weight);
    }
  }
  return scores;
}

function buildUclDecisivePlayerScores(save: SaveGame): Map<string, number> {
  return buildEuropeanDecisivePlayerScores(save, "ucl");
}

function buildEuropeanTeamStageScore(
  save: SaveGame,
  teamId: string,
  competition: "ucl" | "uel" | "uecl",
): number {
  return europeanFixtures(save, competition).reduce((total, fixture) => {
    if (!fixture.result) return total;
    if (fixture.homeId !== teamId && fixture.awayId !== teamId) return total;
    return total + europeanRoundWeight(fixture.round);
  }, 0);
}

function getPlayers(save = loadSave()): AwardPlayer[] {
  const store = usePlayersStore.getState();
  store.init();
  const raw = store.getRawPlayers();
  const stats = (store.stats ?? {}) as Record<string, PlayerStats>;
  const safeSave = save ?? ({} as SaveGame);
  const finalMvpIds = uclFinalMvpIds(safeSave);
  const uclDecisivePlayerScores = buildUclDecisivePlayerScores(safeSave);
  const uelDecisivePlayerScores = buildEuropeanDecisivePlayerScores(safeSave, "uel");
  const ueclDecisivePlayerScores = buildEuropeanDecisivePlayerScores(safeSave, "uecl");
  const uelFinalMvpIds = europeanFinalMvpIds(safeSave, "uel");
  const ueclFinalMvpIds = europeanFinalMvpIds(safeSave, "uecl");
  const cupChampions = domesticCupChampions(safeSave);
  const teamContext = save
    ? buildAwardTeamContext(save)
    : {
        titlesByTeam: new Map<string, number>(),
        leagueTitlesByTeam: new Map<string, number>(),
        seasonScoreByTeam: new Map<string, number>(),
        uclStageScoreByTeam: new Map<string, number>(),
        uelStageScoreByTeam: new Map<string, number>(),
        ueclStageScoreByTeam: new Map<string, number>(),
      };

  const out: AwardPlayer[] = [];
  for (const rawPlayer of raw ?? []) {
    const id = String(rawPlayer.ID);
    const player = store.getSimPlayer(id);
    if (!player) continue;
    const team = teamById(player.teamId);
    if (!team || !LEAGUES[team.league]) continue;

    const st = stats[id] ?? getZeroStats();
    const d = st.dynamicStats as DynamicPlayerStats | undefined;
    const totalAppearances = Math.max(d?.seasonAppearances ?? 0, st.appearances ?? 0);
    if (totalAppearances <= 0) continue;
    const league = team.league as LeagueId;
    const domestic = seasonLeagueStats(st);
    const avg = estimatedRating(player, d, st);
    const titleCount = teamContext.titlesByTeam.get(player.teamId) ?? 0;
    const leagueTitleCount = teamContext.leagueTitlesByTeam.get(player.teamId) ?? 0;
    const teamScore = teamContext.seasonScoreByTeam.get(player.teamId) ?? 0;
    const uclStageScore = teamContext.uclStageScoreByTeam.get(player.teamId) ?? 0;
    const uelStageScore = teamContext.uelStageScoreByTeam.get(player.teamId) ?? 0;
    const ueclStageScore = teamContext.ueclStageScoreByTeam.get(player.teamId) ?? 0;
    const currentOVR = Number(d?.currentOVR ?? player.rating);
    const uclChampion = save?.uclChampion === player.teamId;
    const uelChampion = save?.uelChampion === player.teamId;
    const ueclChampion = save?.ueclChampion === player.teamId;
    const domesticCupTitle = cupChampions.has(player.teamId);

    const candidate = {
      ...player,
      stats: st,
      teamName: team.name,
      leagueName: LEAGUES[league]?.name ?? league,
      leagueId: league,
      leagueMultiplier: goldenShoeMultiplier(league),
      cupGoals: st.cupGoals ?? 0,
      cupAssists: st.cupAssists ?? 0,
      leagueGoals: domestic.goals,
      leagueAssists: domestic.assists,
      leagueAppearances: domestic.appearances,
      leagueMotm: domestic.motm,
      leagueCleanSheets: domestic.cleanSheets,
      averageRating: avg,
      seasonGoals: d?.seasonGoals ?? st.goals ?? 0,
      seasonAssists: d?.seasonAssists ?? st.assists ?? 0,
      seasonAppearances: d?.seasonAppearances ?? st.appearances ?? 0,
      seasonMinutes: d?.seasonMinutes ?? Math.max(0, (st.appearances ?? 0) * 90),
      seasonMVPs: d?.seasonMVPs ?? st.motm ?? 0,
      seasonCleanSheets: d?.seasonCleanSheets ?? st.cleanSheets ?? 0,
      uclGoals: st.uclGoals ?? 0,
      uclAssists: st.uclAssists ?? 0,
      uclAppearances: st.uclAppearances ?? 0,
      uclMotm: st.uclMotm ?? 0,
      uclCleanSheets: st.uclCleanSheets ?? 0,
      uclFinalMvp: finalMvpIds.has(id),
      uelGoals: st.uelGoals ?? 0,
      uelAssists: st.uelAssists ?? 0,
      uelAppearances: st.uelAppearances ?? 0,
      uelMotm: st.uelMotm ?? 0,
      uelCleanSheets: st.uelCleanSheets ?? 0,
      uelFinalMvp: uelFinalMvpIds.has(id),
      ueclGoals: st.ueclGoals ?? 0,
      ueclAssists: st.ueclAssists ?? 0,
      ueclAppearances: st.ueclAppearances ?? 0,
      ueclMotm: st.ueclMotm ?? 0,
      ueclCleanSheets: st.ueclCleanSheets ?? 0,
      ueclFinalMvp: ueclFinalMvpIds.has(id),
      titles: titleCount,
      leagueTitles: leagueTitleCount,
      domesticCupTitle,
      uclChampion,
      uelChampion,
      ueclChampion,
      teamSeasonScore: teamScore,
      uclStageScore,
      uclDecisiveScore: uclDecisivePlayerScores.get(id) ?? 0,
      uelStageScore,
      uelDecisiveScore: uelDecisivePlayerScores.get(id) ?? 0,
      ueclStageScore,
      ueclDecisiveScore: ueclDecisivePlayerScores.get(id) ?? 0,
      currentOVR,
    };
    // Puntuación base única de premios (awardsCore): la misma que ordena el
    // Balón de Oro y forma el 11 de la temporada.
    const scoreBreakdown = awardSeasonScore(candidate);
    out.push({
      ...candidate,
      awardScore: scoreBreakdown.points,
      leaguePrestige: scoreBreakdown.leaguePrestige,
      adjustedRating: scoreBreakdown.adjustedRating,
      scoreBreakdown,
    });
  }
  return out;
}

export function getAwardPlayers(save = loadSave()): AwardPlayer[] {
  return getPlayers(save);
}

function ballonDorBreakdown(p: AwardPlayer): BallonDorCandidate {
  // Misma puntuación base que el 11 de la temporada (awardsCore): nota
  // ajustada por nivel de liga, producción según demarcación, MVP, Champions
  // y rondas decisivas, títulos según la liga, minutos y un desempate de
  // prestigio. Sin filtros de "élite" que fuercen al ganador: manda la
  // temporada, ponderada como en la vida real.
  const breakdown = p.scoreBreakdown ?? awardSeasonScore(p);
  return {
    ...p,
    points: breakdown.points,
    ratingPoints: breakdown.ratingPoints,
    productionPoints: breakdown.productionPoints,
    mvpPoints: breakdown.mvpPoints,
    cleanSheetPoints: breakdown.cleanSheetPoints,
    championsPoints: breakdown.championsPoints,
    trophyPoints: breakdown.trophyPoints,
    decisivePoints: breakdown.decisivePoints,
    consistencyPoints: breakdown.consistencyPoints,
    prestigePoints: breakdown.prestigePoints,
  };
}

export function getBallonDorRanking(
  limit = 30,
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): BallonDorCandidate[] {
  if (!save) return [];
  return rankAwardSeason(players, limit).map(({ player }) => ballonDorBreakdown(player));
}

export function getBallonDor(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: BallonDorCandidate[],
): SeasonAward {
  if (!save)
    return {
      player: null,
      score: 0,
      label: "Balón de Oro",
      detail: "Sin partida activa",
      provisional: true,
    };
  const top = (ranking ?? getBallonDorRanking(30, players, save))[0];
  return {
    player: top ?? null,
    score: round(top?.points ?? 0),
    label: "Balón de Oro",
    detail: top
      ? `${round(top.averageRating, 2)} de media en ${top.leagueName} · ${top.seasonGoals + top.seasonAssists} G+A · ${top.seasonMVPs} MVP · ${top.titles} títulos · ${top.uclGoals + top.uclAssists} G+A en Champions${top.uclFinalMvp ? " · MVP de la final" : ""}`
      : "Necesita una muestra suficiente de partidos.",
    provisional: !seasonIsComplete(save),
  };
}

export function getGoldenBoyRanking(
  limit = 30,
  players = getPlayers(loadSave() ?? undefined),
): RankedAwardPlayer[] {
  return (
    players
      .filter(
        (p) =>
          p.age <= 21 &&
          p.seasonAppearances >= 5 &&
          (p.rating >= 75 || p.potential >= 85) &&
          isEuropeanTopFlight(p.leagueId),
      )
      // Misma puntuación base de temporada que el Balón de Oro, con un
      // pequeño plus por potencial (es un premio de promesas).
      .map((p) => ({ ...p, points: p.awardScore + Math.max(0, p.potential - 82) * 0.35 }))
      .sort(
        (a, b) =>
          b.points - a.points || b.adjustedRating - a.adjustedRating || b.currentOVR - a.currentOVR,
      )
      .slice(0, limit)
  );
}

export function getGoldenBoy(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: RankedAwardPlayer[],
): SeasonAward {
  if (!save)
    return {
      player: null,
      score: 0,
      label: "Golden Boy",
      detail: "Sin partida activa",
      provisional: true,
    };
  const top = (ranking ?? getGoldenBoyRanking(1, players))[0];
  return {
    player: top ?? null,
    score: round(top?.points ?? 0),
    label: "Golden Boy",
    detail: top
      ? `Sub-21 europeo · ${round(top.averageRating, 2)} de media · ${top.seasonGoals + top.seasonAssists} G+A`
      : "Sin candidato con muestra suficiente.",
    provisional: !seasonIsComplete(save),
  };
}

export function getGoldenShoe(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): { award: SeasonAward; leaderboard: GoldenShoeCandidate[] } {
  if (!save) {
    return {
      award: {
        player: null,
        score: 0,
        label: "Bota de Oro",
        detail: "Sin partida activa",
        provisional: true,
      },
      leaderboard: [],
    };
  }
  const leaderboard = players
    .filter((p) => p.leagueAppearances > 0 && p.leagueGoals > 0)
    .map((p) => ({ ...p, points: p.leagueGoals * p.leagueMultiplier }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.leagueGoals - a.leagueGoals ||
        b.averageRating - a.averageRating ||
        a.leagueAppearances - b.leagueAppearances,
    );
  const top = leaderboard[0];
  return {
    award: {
      player: top ?? null,
      score: top?.points ?? 0,
      label: "Bota de Oro",
      detail: top
        ? `${top.leagueGoals} goles de liga × ${top.leagueMultiplier} = ${round(top.points, 1)} puntos`
        : "Sin datos de liga.",
      provisional: !seasonIsComplete(save),
    },
    leaderboard: leaderboard.slice(0, 30),
  };
}

export function getGoldenPass(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): { award: SeasonAward; leaderboard: GoldenPassCandidate[] } {
  if (!save) {
    return {
      award: {
        player: null,
        score: 0,
        label: "Pase de Oro",
        detail: "Sin partida activa",
        provisional: true,
      },
      leaderboard: [],
    };
  }
  const leaderboard = players
    .filter((p) => p.leagueAppearances > 0 && p.leagueAssists > 0)
    .map((p) => ({ ...p, points: p.leagueAssists * p.leagueMultiplier }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.leagueAssists - a.leagueAssists ||
        b.averageRating - a.averageRating ||
        a.leagueAppearances - b.leagueAppearances,
    );
  const top = leaderboard[0];
  return {
    award: {
      player: top ?? null,
      score: top?.points ?? 0,
      label: "Pase de Oro",
      detail: top
        ? `${top.leagueAssists} asistencias de liga × ${top.leagueMultiplier} = ${round(top.points, 1)} puntos`
        : "Sin datos de liga.",
      provisional: !seasonIsComplete(save),
    },
    leaderboard: leaderboard.slice(0, 30),
  };
}

export function getGoldenGloveRanking(
  limit = 30,
  players = getPlayers(loadSave() ?? undefined),
): RankedAwardPlayer[] {
  // Porterías a cero ponderadas por nivel de liga (mismo criterio que el
  // resto de premios): 20 en Arabia no valen lo que 20 en la Premier.
  return players
    .filter((p) => isGoalkeeper(p) && p.leagueAppearances > 0)
    .map((p) => ({
      ...p,
      points:
        p.leagueCleanSheets * (0.35 + 0.65 * p.leaguePrestige) +
        p.uclCleanSheets * 0.9 +
        p.uelCleanSheets * 0.65 +
        p.ueclCleanSheets * 0.5,
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.leagueCleanSheets - a.leagueCleanSheets ||
        b.adjustedRating - a.adjustedRating,
    )
    .slice(0, limit);
}

export function getGoldenGlove(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: RankedAwardPlayer[],
): SeasonAward {
  if (!save)
    return {
      player: null,
      score: 0,
      label: "Guante de Oro",
      detail: "Sin partida activa",
      provisional: true,
    };
  const top = (ranking ?? getGoldenGloveRanking(1, players))[0];
  return {
    player: top ?? null,
    score: top ? round(top.points, 1) : 0,
    label: "Guante de Oro",
    detail: top
      ? `${top.leagueCleanSheets} porterías a cero en ${top.leagueName} · ${round(top.points, 1)} pts ponderados · ${top.leagueAppearances} partidos de liga`
      : "Sin porteros con partidos de liga.",
    provisional: !seasonIsComplete(save),
  };
}

function europeanProgressBonus(
  save: SaveGame,
  teamId: string,
  competition: "ucl" | "uel" | "uecl",
): number {
  const fixtures = europeanFixtures(save, competition).filter(
    (fixture) => fixture.result && (fixture.homeId === teamId || fixture.awayId === teamId),
  );
  if (!fixtures.length) return 0;
  const ranks = fixtures.map((fixture) => {
    const round = String(fixture.round ?? "");
    if (round === "Final") return 10;
    if (round.includes("SF")) return 8;
    if (round.includes("QF")) return 6;
    if (round.includes("R16")) return 4.5;
    if (round === "Playoff") return 3;
    return 1.5;
  });
  return Math.max(...ranks);
}

function playerEuropeanScore(
  save: SaveGame,
  p: AwardPlayer,
  competition: "ucl" | "uel" | "uecl",
): number {
  // Misma estructura que la puntuación de temporada, restringida a la
  // competición (awardsCore): el ranking y el 11 europeo comparten base.
  return europeanAwardScore(p, competition, europeanProgressBonus(save, p.teamId, competition));
}

export function getEuropeanRanking(
  competition: "ucl" | "uel" | "uecl",
  limit = 25,
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): ChampionsRankingEntry[] {
  if (!save) return [];
  return players
    .filter(
      (p) =>
        (competition === "ucl"
          ? p.uclAppearances
          : competition === "uel"
            ? p.uelAppearances
            : p.ueclAppearances) > 0,
    )
    .map((p) => ({ ...p, points: playerEuropeanScore(save, p, competition) }))
    .sort(
      (a, b) =>
        b.points - a.points || b.adjustedRating - a.adjustedRating || b.currentOVR - a.currentOVR,
    )
    .slice(0, limit);
}

export function getChampionsRanking(
  limit = 25,
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): ChampionsRankingEntry[] {
  return getEuropeanRanking("ucl", limit, players, save);
}

function europeanBestPlayer(
  competition: "ucl" | "uel" | "uecl",
  label: string,
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: ChampionsRankingEntry[],
): SeasonAward {
  if (!save)
    return { player: null, score: 0, label, detail: "Sin partida activa", provisional: true };
  const top = (ranking ?? getEuropeanRanking(competition, 25, players, save))[0];
  if (!top)
    return {
      player: null,
      score: 0,
      label,
      detail: "Sin datos de competición.",
      provisional: true,
    };
  const goals =
    competition === "ucl" ? top.uclGoals : competition === "uel" ? top.uelGoals : top.ueclGoals;
  const assists =
    competition === "ucl"
      ? top.uclAssists
      : competition === "uel"
        ? top.uelAssists
        : top.ueclAssists;
  const motm =
    competition === "ucl" ? top.uclMotm : competition === "uel" ? top.uelMotm : top.ueclMotm;
  const finalMvp =
    competition === "ucl"
      ? top.uclFinalMvp
      : competition === "uel"
        ? top.uelFinalMvp
        : top.ueclFinalMvp;
  const champion =
    competition === "ucl"
      ? top.uclChampion
      : competition === "uel"
        ? top.uelChampion
        : top.ueclChampion;
  return {
    player: top,
    score: round(top.points),
    label,
    detail: `${goals} goles · ${assists} asistencias · ${motm} MVP · ${round(top.averageRating, 2)} de media${champion ? " · Campeón" : ""}${finalMvp ? " · MVP de la final" : ""}`,
    provisional: !seasonIsComplete(save) || !champion,
  };
}

export function getChampionsBestPlayer(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: ChampionsRankingEntry[],
): SeasonAward {
  return europeanBestPlayer("ucl", "Mejor jugador Champions", players, save, ranking);
}

export function getEuropaLeagueRanking(
  limit = 25,
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): ChampionsRankingEntry[] {
  return getEuropeanRanking("uel", limit, players, save);
}

export function getEuropaLeagueBestPlayer(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: ChampionsRankingEntry[],
): SeasonAward {
  return europeanBestPlayer("uel", "Mejor jugador Europa League", players, save, ranking);
}

export function getConferenceLeagueRanking(
  limit = 25,
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): ChampionsRankingEntry[] {
  return getEuropeanRanking("uecl", limit, players, save);
}

export function getConferenceLeagueBestPlayer(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
  ranking?: ChampionsRankingEntry[],
): SeasonAward {
  return europeanBestPlayer("uecl", "Mejor jugador Conference League", players, save, ranking);
}

/**
 * 11 de la temporada global: mejor 4-3-3 con la MISMA puntuación que el
 * Balón de Oro y demarcaciones naturales (awardsCore). El top-5 del Balón
 * de Oro queda bloqueado en su puesto natural si hay hueco, así que una
 * estrella solo se queda fuera si otro de su demarcación le gana el puesto.
 */
export function getSeasonXI(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): SeasonXI {
  if (!save) return [];
  return buildGlobalSeasonXI(players);
}

/**
 * 11 de la temporada de una liga (apartado Ligas, junto al 11 del mes):
 * solo jugadores de esa liga y solo estadística de liga, con la misma base
 * de puntuación y demarcaciones naturales.
 */
export function getLeagueSeasonXI(
  leagueId: LeagueId,
  players = getPlayers(loadSave() ?? undefined),
): SeasonXI {
  return buildLeagueSeasonXI(leagueId, players);
}

function getEuropeanXI(
  competition: "ucl" | "uel" | "uecl",
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): SeasonXI {
  if (!save) return [];
  const appearancesOf = (p: AwardPlayer) =>
    competition === "ucl"
      ? p.uclAppearances
      : competition === "uel"
        ? p.uelAppearances
        : p.ueclAppearances;
  const scoreOf = (p: AwardPlayer) => playerEuropeanScore(save, p, competition);
  // Coherencia con el ranking de la competición: su top-3, bloqueado en su
  // puesto natural si hay hueco.
  const lockedIds = [...players]
    .filter((p) => appearancesOf(p) >= 3)
    .sort((a, b) => scoreOf(b) - scoreOf(a))
    .slice(0, 3)
    .map((p) => p.id);
  // Una sola aparición no basta para representar una competición en el XI.
  for (const minAppearances of [3, 2, 1]) {
    const xi = buildAwardXI(
      players.filter((p) => appearancesOf(p) >= minAppearances),
      scoreOf,
      lockedIds,
    );
    if (xi.length === 11) return xi;
  }
  return [];
}

export function getChampionsXI(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): SeasonXI {
  return getEuropeanXI("ucl", players, save);
}

export function getEuropaLeagueXI(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): SeasonXI {
  return getEuropeanXI("uel", players, save);
}

export function getConferenceLeagueXI(
  players = getPlayers(loadSave() ?? undefined),
  save = loadSave(),
): SeasonXI {
  return getEuropeanXI("uecl", players, save);
}

function monthLabel(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
}

function currentMonthKey(): { year: number; month: number } {
  const date = usePlayersStore.getState().currentDate;
  const parsed = (date || new Date().toISOString().slice(0, 10)).split("-").map(Number);
  const year = parsed[0] || new Date().getFullYear();
  const month = Math.max(0, (parsed[1] || 1) - 1);
  return { year, month };
}

function seasonStartYear(save: SaveGame): number {
  return getSeasonStartYear(save.season);
}

function monthlyEntriesForPlayer(p: AwardPlayer, year: number, month: number): MonthlyStats | null {
  return (
    p.stats.dynamicStats?.monthlyStats?.find((m) => m.year === year && m.month === month) ?? null
  );
}

function ensureMonthly(
  map: Map<string, MonthlyStats>,
  playerId: string,
  patch: Partial<MonthlyStats>,
): MonthlyStats {
  const existing = map.get(playerId) ?? {
    month: patch.month ?? 0,
    year: patch.year ?? 0,
    goals: 0,
    assists: 0,
    appearances: 0,
    averageRating: 6,
    mvpCount: 0,
    cleanSheets: 0,
    ratingTotal: 0,
    ratingCount: 0,
  };
  Object.assign(existing, patch);
  map.set(playerId, existing);
  return existing;
}

function deriveLeagueMonthlyStats(
  save: SaveGame,
  leagueId: LeagueId,
  year: number,
  month: number,
): Map<string, MonthlyStats> {
  const result = new Map<string, MonthlyStats>();
  const rawFixtures = save.fixtures?.[leagueId] ?? [];
  if (!rawFixtures.length) return result;
  const calendarOptions = {
    seasonStartYear: getSeasonStartYear(save.season),
    seed: save.calendarSeed,
  };
  const generatedFixtures = generateLeagueFixtures(leagueId, calendarOptions);
  const dateMap = assignFixtureDates(generatedFixtures, undefined, {
    ...calendarOptions,
    plannedTotalRounds: getPlannedLeagueTotalRounds(
      leagueId,
      new Set(generatedFixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId])).size,
    ),
  });

  for (const fixture of rawFixtures) {
    if (!fixture.result) continue;
    // Prefer the date stored on the played fixture: saves created before the
    // C4a format caps keep their old calendar (e.g. 58-round MLS), whose
    // later fixture ids no longer exist in the regenerated canonical list.
    const iso =
      (typeof fixture.date === "string" && fixture.date.trim() ? fixture.date : null) ??
      dateMap.get(fixture.id);
    if (!iso) continue;
    const date = new Date(`${iso}T12:00:00Z`);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month) continue;

    const r = fixture.result;
    const playerTeam = new Map<string, string>();
    for (const id of participantIdsOf(r, "home")) playerTeam.set(id, fixture.homeId);
    for (const id of participantIdsOf(r, "away")) playerTeam.set(id, fixture.awayId);

    // En partidos de fondo los ratings son estimados desde lo guardado
    // (fase I-A): la media mensual sigue existiendo sin guardar ratings.
    for (const rating of resultRatings(r, (id) => usePlayersStore.getState().getSimPlayer(id))) {
      const player = usePlayersStore.getState().getSimPlayer(rating.playerId);
      const teamId = playerTeam.get(rating.playerId) ?? player?.teamId;
      if (!teamId) continue;
      const m = ensureMonthly(result, rating.playerId, { month, year, teamId });
      m.appearances += 1;
      m.ratingTotal = (m.ratingTotal ?? 0) + rating.rating;
      m.ratingCount = (m.ratingCount ?? 0) + 1;
      m.averageRating = (m.ratingTotal ?? 0) / (m.ratingCount ?? 1);
    }

    for (const [side, teamId] of [
      ["home", fixture.homeId],
      ["away", fixture.awayId],
    ] as const) {
      for (const id of participantIdsOf(r, side)) {
        if (result.has(id)) continue;
        ensureMonthly(result, id, { month, year, teamId }).appearances += 1;
      }
    }

    for (const event of [...(r.events ?? []), ...(r.extraTime?.events ?? [])]) {
      if (event.type === "own_goal") continue;
      if (
        event.type === "goal" ||
        event.type === "penalty_goal" ||
        event.type === "free_kick_goal"
      ) {
        const m = ensureMonthly(result, event.scorerId, {
          month,
          year,
          teamId: playerTeam.get(event.scorerId),
        });
        m.goals += 1;
        if (event.assistId)
          ensureMonthly(result, event.assistId, {
            month,
            year,
            teamId: playerTeam.get(event.assistId),
          }).assists += 1;
      }
    }

    if (r.mvp?.playerId)
      ensureMonthly(result, r.mvp.playerId, {
        month,
        year,
        teamId: playerTeam.get(r.mvp.playerId),
      }).mvpCount += 1;

    const cleanSheetGkId = (side: "home" | "away") => {
      const finalIds = finalLineupIdsOf(r, side);
      return (
        finalIds.find((id) => {
          const player = usePlayersStore.getState().getSimPlayer(id);
          return player ? positionGroupOf(player as AwardPlayer) === "GK" : false;
        }) ?? finalIds[0]
      );
    };
    if ((r.awayGoals ?? 0) === 0) {
      const gkId = cleanSheetGkId("home");
      if (gkId)
        ensureMonthly(result, gkId, { month, year, teamId: fixture.homeId }).cleanSheets += 1;
    }
    if ((r.homeGoals ?? 0) === 0) {
      const gkId = cleanSheetGkId("away");
      if (gkId)
        ensureMonthly(result, gkId, { month, year, teamId: fixture.awayId }).cleanSheets += 1;
    }
  }

  return result;
}

function mergeMonthlyStats(
  persisted: MonthlyStats | null,
  derived: MonthlyStats | null,
  year: number,
  month: number,
): MonthlyStats | null {
  if (!persisted && !derived) return null;
  const p = persisted;
  const d = derived;
  const ratingTotal = Math.max(p?.ratingTotal ?? 0, d?.ratingTotal ?? 0);
  const ratingCount = Math.max(p?.ratingCount ?? 0, d?.ratingCount ?? 0);
  const averageRating =
    ratingCount > 0 ? ratingTotal / ratingCount : (p?.averageRating ?? d?.averageRating ?? 6);
  return {
    month,
    year,
    goals: Math.max(p?.goals ?? 0, d?.goals ?? 0),
    assists: Math.max(p?.assists ?? 0, d?.assists ?? 0),
    appearances: Math.max(p?.appearances ?? 0, d?.appearances ?? 0),
    averageRating,
    mvpCount: Math.max(p?.mvpCount ?? 0, d?.mvpCount ?? 0),
    cleanSheets: Math.max(p?.cleanSheets ?? 0, d?.cleanSheets ?? 0),
    ratingTotal,
    ratingCount,
    teamId: p?.teamId ?? d?.teamId,
  };
}

function isMonthFinalized(year: number, month: number): boolean {
  const current = currentMonthKey();
  return year < current.year || (year === current.year && month < current.month);
}

export function getMonthlyAward(
  leagueId: LeagueId,
  year = currentMonthKey().year,
  month = currentMonthKey().month,
  players = getPlayers(),
  save = loadSave(),
): MonthlyAward {
  const leagueName = LEAGUES[leagueId]?.name ?? leagueId;

  // Monthly awards are published only once the calendar month has ended.
  if (!isMonthFinalized(year, month)) {
    return {
      month,
      year,
      label: monthLabel(year, month),
      leagueId,
      leagueName,
      player: null,
      xi: [],
      ranking: [],
      available: false,
      published: false,
    };
  }

  const derived = save
    ? deriveLeagueMonthlyStats(save, leagueId, year, month)
    : new Map<string, MonthlyStats>();
  const ranking: MonthlyRankingEntry[] = players
    .map((p) => {
      const persisted = monthlyEntriesForPlayer(p, year, month);
      const calculated = derived.get(p.id) ?? null;
      const m = mergeMonthlyStats(persisted, calculated, year, month);
      return m ? { p, m } : null;
    })
    .filter(
      (x): x is { p: AwardPlayer; m: MonthlyStats } =>
        !!x &&
        x.m.appearances >= 3 &&
        (x.m.teamId ? teamById(x.m.teamId)?.league : x.p.leagueId) === leagueId,
    )
    .map(({ p, m }) => ({ ...p, points: monthlyAwardScore(m, p), monthlyStats: m }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.monthlyStats.mvpCount - a.monthlyStats.mvpCount ||
        b.monthlyStats.appearances - a.monthlyStats.appearances ||
        b.averageRating - a.averageRating,
    );

  // 11 del mes con demarcaciones naturales; el jugador del mes queda
  // bloqueado en su puesto natural si hay hueco.
  const xi = buildAwardXI(
    ranking,
    (entry) => entry.points,
    ranking.slice(0, 1).map((entry) => entry.id),
  );
  return {
    month,
    year,
    label: monthLabel(year, month),
    leagueId,
    leagueName,
    player: ranking[0] ?? null,
    xi,
    ranking: ranking.slice(0, 20),
    available: ranking.length > 0,
    published: true,
  };
}

export function getMonthlyPeriods(
  leagueId?: LeagueId,
  players = getPlayers(),
  save = loadSave(),
): MonthlyPeriod[] {
  const periods = new Map<string, MonthlyPeriod>();
  const addPeriod = (year: number, month: number) => {
    // El selector solo debe ofrecer meses que ya han terminado. Así nunca
    // aparece el mes en curso ni meses futuros como si sus premios estuvieran
    // publicados.
    if (!Number.isFinite(year) || !Number.isFinite(month) || !isMonthFinalized(year, month)) return;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    periods.set(key, { year, month, label: monthLabel(year, month) });
  };

  // Conservamos los meses persistidos para partidas antiguas.
  for (const p of players) {
    for (const month of p.stats.dynamicStats?.monthlyStats ?? []) {
      if (month.appearances <= 0) continue;
      const monthLeague = month.teamId ? teamById(month.teamId)?.league : p.leagueId;
      if (leagueId && monthLeague !== leagueId) continue;
      addPeriod(month.year, month.month);
    }
  }

  // Y, de forma autoritativa, reconstruimos todos los meses que realmente
  // tuvieron partidos de liga ya disputados en la partida. Esto evita perder
  // meses cuando faltan snapshots mensuales en una partida antigua.
  if (save) {
    for (const currentLeagueId of ALL_LEAGUES) {
      if (leagueId && currentLeagueId !== leagueId) continue;
      const rawFixtures = save.fixtures?.[currentLeagueId] ?? [];
      if (!rawFixtures.length) continue;
      const calendarOptions = {
        seasonStartYear: getSeasonStartYear(save.season),
        seed: save.calendarSeed,
      };
      const generatedFixtures = generateLeagueFixtures(currentLeagueId, calendarOptions);
      const dates = assignFixtureDates(generatedFixtures, undefined, {
        ...calendarOptions,
        plannedTotalRounds: getPlannedLeagueTotalRounds(
          currentLeagueId,
          new Set(generatedFixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId])).size,
        ),
      });
      for (const fixture of rawFixtures) {
        if (!fixture.result) continue;
        // Prefer the actual date stored on the played fixture. Older saves may
        // not have it, so fall back to the scheduler and normalize that
        // generated date to the current season.
        const actualDate =
          typeof fixture.date === "string" && fixture.date.trim() ? fixture.date : null;
        const iso = actualDate ?? dates.get(fixture.id);
        if (!iso) continue;
        const normalizedIso = actualDate ?? iso;
        const date = new Date(`${normalizedIso}T12:00:00Z`);
        if (Number.isNaN(date.getTime())) continue;
        addPeriod(date.getUTCFullYear(), date.getUTCMonth());
      }
    }
  }

  return [...periods.values()].sort((a, b) => b.year - a.year || b.month - a.month);
}

export function getAllLeagueIds(): LeagueId[] {
  return ALL_LEAGUES.filter((league) => !!LEAGUES[league]);
}

export function getAwardsSnapshot(
  save = loadSave(),
  players = getPlayers(save ?? undefined),
): AwardsSnapshot {
  if (!save) {
    const empty: SeasonAward = {
      player: null,
      score: 0,
      label: "Premio",
      detail: "Sin partida activa",
      provisional: true,
    };
    return {
      ballon: { ...empty, label: "Balón de Oro" },
      ballonRanking: [],
      goldenBoy: { ...empty, label: "Golden Boy" },
      goldenBoyRanking: [],
      shoe: { award: { ...empty, label: "Bota de Oro" }, leaderboard: [] },
      pass: { award: { ...empty, label: "Pase de Oro" }, leaderboard: [] },
      glove: { ...empty, label: "Guante de Oro" },
      gloveRanking: [],
      seasonXI: [],
      championsPlayer: { ...empty, label: "Mejor jugador Champions" },
      championsRanking: [],
      championsXI: [],
      europaLeaguePlayer: { ...empty, label: "Mejor jugador Europa League" },
      europaLeagueRanking: [],
      europaLeagueXI: [],
      conferenceLeaguePlayer: { ...empty, label: "Mejor jugador Conference League" },
      conferenceLeagueRanking: [],
      conferenceLeagueXI: [],
    };
  }

  const ballonRanking = getBallonDorRanking(30, players, save);
  const goldenBoyRanking = getGoldenBoyRanking(30, players);
  const gloveRanking = getGoldenGloveRanking(30, players);
  const championsRanking = getChampionsRanking(25, players, save);
  const europaLeagueRanking = getEuropaLeagueRanking(25, players, save);
  const conferenceLeagueRanking = getConferenceLeagueRanking(25, players, save);
  return {
    ballon: getBallonDor(players, save, ballonRanking),
    ballonRanking,
    goldenBoy: getGoldenBoy(players, save, goldenBoyRanking),
    goldenBoyRanking,
    shoe: getGoldenShoe(players, save),
    pass: getGoldenPass(players, save),
    glove: getGoldenGlove(players, save, gloveRanking),
    gloveRanking,
    seasonXI: getSeasonXI(players, save),
    championsPlayer: getChampionsBestPlayer(players, save, championsRanking),
    championsRanking,
    championsXI: getChampionsXI(players, save),
    europaLeaguePlayer: getEuropaLeagueBestPlayer(players, save, europaLeagueRanking),
    europaLeagueRanking,
    europaLeagueXI: getEuropaLeagueXI(players, save),
    conferenceLeaguePlayer: getConferenceLeagueBestPlayer(players, save, conferenceLeagueRanking),
    conferenceLeagueRanking,
    conferenceLeagueXI: getConferenceLeagueXI(players, save),
  };
}

export function seasonIsComplete(save = loadSave()): boolean {
  if (!save) return false;
  const leagueComplete = ALL_LEAGUES.every((league) => {
    const fixtures = save.fixtures?.[league] ?? [];
    if (!fixtures.every((fixture) => !!fixture.result)) return false;
    // Liga con split: si la siguiente fase aún no se ha generado, la
    // temporada no está completa aunque la fase regular haya terminado.
    const teamIds = [...new Set(fixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId]))];
    const format = getSplitLeagueFormat(league, teamIds.length);
    if (format && fixtures.some((fixture) => fixture.phaseId)) {
      return (
        getNextPhaseFixtures(format, fixtures, teamIds, {
          cupChampionId: save.cupChampion?.[league] ?? null,
        }).length === 0
      );
    }
    // Torneos cortos F3: Liguilla/Clausura pendientes = temporada incompleta.
    const shortFormat = getShortLeagueFormat(league, teamIds.length);
    if (shortFormat && hasShortTournamentFixtures(fixtures)) {
      return getNextShortPhaseFixtures(shortFormat, fixtures, teamIds).length === 0;
    }
    // Playoffs MLS F5 pendientes = temporada incompleta.
    if (getMlsFormat(league, teamIds.length) && hasMlsFixtures(fixtures)) {
      return getNextMlsPhaseFixtures(fixtures, teamIds).length === 0;
    }
    return true;
  });
  const cupComplete = Object.values(save.cupFixtures ?? {})
    .flat()
    .every((fixture) => !fixture || !!fixture.result);
  const europeanComplete = (fixtures: Fixture[], champion: string | null) =>
    fixtures.length === 0 || champion != null || fixtures.every((fixture) => !!fixture.result);
  return (
    leagueComplete &&
    cupComplete &&
    europeanComplete(save.uclFixtures ?? [], save.uclChampion ?? null) &&
    europeanComplete(save.uelFixtures ?? [], save.uelChampion ?? null) &&
    europeanComplete(save.ueclFixtures ?? [], save.ueclChampion ?? null)
  );
}
