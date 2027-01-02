// @ts-nocheck
// Fase M: medido sin nocheck en copia = 29 errores; se arreglaron los 11 de
// nombres no definidos (bugs runtime: getCachedCupStarters en fixCupDraws,
// suspendedPlayerIds fuera de ámbito, entrySucceeded/matchday en
// advanceMatchdayLayered, tipo Opponent sin importar). Quedan ~18 de tipos
// (forma de Fixture/SaveGame, process sin tipos de Node, globalSlot...).
// Retirar el nocheck exige tipar SaveGame/fixtures; no se hizo a ciegas en
// un fichero de 13k líneas compartido por varias zonas de la fase M.
import {
  persistCurrentSave,
  persistCurrentSaveWithRaw,
  getCurrentSaveId,
  flushPendingPersist,
} from "./savedGames";
import {
  measureCalendarJumpPhase,
  recordCalendarJumpCounter,
  recordCalendarJumpDuration,
} from "./calendarJumpProfiler";
import {
  getSaveItem,
  setSaveItem,
  removeSaveItem,
  isSaveStorageFallback,
  flushSaveStorage,
  quarantineSaveRaw,
  getUnresolvedSaveWriteFailures,
  SAVE_WRITE_FAILED_EVENT,
  SAVE_WRITE_OK_EVENT,
} from "./saveStorage";
import { stripLegacySettings } from "./saveMigration";
import {
  deterministicFixtureResult,
  deterministicPenaltyResult,
  warnOnce,
} from "./fixtureFallback";
import { installMultiTabLock, isSaveWriteBlocked } from "./multiTabLock";
import { createBatchCheckpointSnapshot } from "./saveBatchSnapshot";

import { saveTransferSystem } from "./transfers/Persistence";
import { isSeasonRolloverInProgress, trackMarketBackgroundTask } from "./season/seasonRolloverLock";
import { preserveUserWageBudget } from "./transfers/SalaryBudget";
import { getPlayer as getMarketPlayer, getClubPlayers } from "./transfers/PlayerIndex";
import {
  LeagueId,
  TEAMS,
  teamById,
  teamsByLeague,
  getAllTeams,
  LEAGUES,
  LEAGUES_BY_COUNTRY,
  getPrimaryLeagueForCountry,
  getTeamLeagueId,
  setActiveTeamLeagueOverrides,
  Team,
} from "@/data/teams";
import { type PosCode, buildPositions } from "@/lib/positions";

// Funciones auxiliares para determinar tipo de jugador basado en posiciones específicas
function isGoalkeeper(positions: PosCode[]): boolean {
  return positions.includes("GK");
}

function isDefensive(positions: PosCode[]): boolean {
  return positions.some((p) => ["DFC", "LD", "LI"].includes(p));
}

function isMidfield(positions: PosCode[]): boolean {
  return positions.some((p) => ["MCD", "MC", "MCO", "MD", "MI"].includes(p));
}

function isAttacking(positions: PosCode[]): boolean {
  return positions.some((p) => ["ED", "EI", "DC", "MCO"].includes(p));
}

import { Player, bestStartingLineup } from "@/data/players";

import {
  buildDefaultLineups,
  playersStoreInit,
  selectInjuredPlayers,
  selectTopAssisters,
  selectTopScorers,
  usePlayersStore,
  defaultStats,
  withPlayerStatsBatch,
  withPlayerStatsBatchAsync,
  isPlayerInjuredAtDate,
  daysRemainingForInjury,
  getTeamMembershipVersion,
} from "@/store/playersStore";
import {
  assignFixtureDates,
  getLeagueRoundTargetDates,
  rescheduleLeagueAroundSpecialFixtures,
} from "@/lib/fixtureScheduler";
import {
  europeanProtectedDatesForPools,
  getLeagueCupProtectedDates,
  getLeagueProtectedDates,
} from "@/lib/leagueSchedule";

import {
  applyResult,
  emptyStandings,
  Fixture,
  generateLeagueFixtures,
  sortStandings,
  Standing,
} from "@/lib/season";
import {
  deriveCareerCalendarSeed,
  getSeasonStartYear,
  getSeasonCalendarAnchors,
} from "@/lib/season/calendarFactory";
import { migrateSeasonEconomyFields } from "@/lib/season/seasonEconomyMigration";
import { nationalCupDateForSeason, nationalCupStartForSeason } from "@/lib/calendarRules";

import { addDaysToIso, transferWindowKey } from "@/lib/transferWindows";
import { lineupEntryId, participantIdsOf, resultRatings, slimSaveFixtures } from "@/lib/saveSlim";
import {
  dueDrawCeremonies,
  isDrawFixtureRevealed,
  markDrawCeremony,
} from "@/lib/drawCeremonies";
import {
  europeanQualifyingWindow,
  GROUP_DRAW_DATES,
  isEuropeanQualifyingComplete,
  pendingEuropeanQualifyingFixtures,
  SUPERCUP_DRAW_DATES,
  type EuropeanCompetitionKey,
} from "@/lib/drawChronology";
import { createTimeBudget } from "@/lib/timeBudget";
import { applySeasonEndProgressionToAll } from "@/lib/seasonEndProgression";
import { applySeasonEndProgressionToPlayer } from "@/lib/progressionHelper";
import { applyMonthlyProgressionToPlayer } from "@/lib/progressionHelper";
import { normalizeDynamicStats } from "@/lib/playerProgression";
import type { DynamicPlayerStats } from "@/types/playerStats";
import { invalidateSquadsCache } from "@/data/players";

import {
  simulateMatch,
  simulateMatchFast as simulateMatchFastRaw,
  simulateCupMatch,
  SimResult,
  MatchEvent,
  InjuryEvent,
  CardEvent,
  simulateExtraTime,
  simulatePenaltyShootout,
  getActivePlayersAtMinute,
  ASSIST_PROBABILITY,
  goalScorerWeight,
  assistCreatorWeight,
  weightedPlayerPick,
  rollInjuryDurationDays,
  rollInjuryProfile,
  MATCH_ENGINE_PARAMS,
  sampleScoreline,
} from "@/lib/simulation";
// Perfilado opt-in del salto (calendarJumpProfiler): sin activar, coste ~0.
// Fondo de liga sin el usuario (sin perfil de copa/Europa): no generar el
// detalle que slimSave descarta al guardar. Tu equipo y copa/Europa van
// siempre con detalle completo.
const simulateMatchFast: typeof simulateMatchFastRaw = (...args: any[]) =>
  measureCalendarJumpPhase("simulation.matchFast", () => {
    const [home, away, , , opts] = args;
    if (!opts?.detail && !opts?.competitionProfile) {
      const myTeamId = usePlayersStore.getState().myTeamId;
      if (myTeamId && home?.id !== myTeamId && away?.id !== myTeamId) {
        args[4] = { ...(opts ?? {}), detail: "background" };
      }
    }
    return (simulateMatchFastRaw as any)(...args);
  });
import { resolveMatchProfile } from "@/lib/leagueMatchProfiles";
import { matchContextForFixture } from "@/lib/matchContext";
import { refreshDynamicRivalries } from "@/lib/dynamicRivalries";
import { loadTactics } from "@/lib/teamTactics";
import { drainPerMinute, fatigueInjuryRisk } from "@/lib/liveMatch";

import {
  buildNextRound,
  CUP_SCHEDULE,
  getCupScheduleForSize,
  initCup,
  initUCL,
  UCL_SCHEDULE,
  getCupStructureForCountry,
  getGlobalCupScheduleForCountry,
} from "@/lib/cups";

import {
  uclCalendarForSeason,
  uclDayOffset,
  uclStartForSeason,
  emptyTableEntry,
  sortUCLTable,
  applyUCLResult as applyUCLTableResult,
  isUCLLeaguePhaseFixture,
  type UCLState,
} from "@/data/ucl";

import {
  buildKnockoutSeedRanks,
  inheritKnockoutSeedRank,
  orientTwoLegTieBySeed,
} from "@/lib/uclBracketLayout";

import {
  runSwissDraw,
  assignmentsToFixtures,
  type Opponent,
  buildFullUCLBracket,
  propagatePlayoffWinnerToR16Fixtures,
  isRealTeamId,
  getAggregateWinner,
  updateBracketWithWinners,
} from "@/lib/uclDraw";
import {
  europeanCalendar,
  type EuropeanStateKey,
  type EuropeanCompetitionConfig,
} from "@/data/europeanCompetitions";
import { getCupFixtureDateIso, getEuropeanFixtureDateIso } from "@/lib/fixtureDates";
import { getBackgroundLeagueSlotSide } from "@/lib/backgroundLeagueSchedule";
import {
  addCommittedFixtureStats,
  hasCommittedFixtureStats,
  normalizeStatsLedger,
} from "@/lib/statsLedger";
import { ensurePromotionPlayoffFixtures } from "@/lib/season/promotionPlayoffs";
import {
  ensureAllLeaguePhaseFixtures,
  ensureLeaguePhaseFixtures,
} from "@/lib/leagueFormats/ensurePhases";
import {
  getPlannedLeagueTotalRounds,
  getShortLeagueFormat,
  seedParallelHistory,
  SHORT_LEAGUE_IDS,
  type ParallelHistoryState,
} from "@/lib/leagueFormats/shortTournaments";
import { hasMlsFixtures } from "@/lib/leagueFormats/mlsFormat";
import { normalizeLeagueAssignments } from "@/lib/leagueFormats/leagueAssignments";
import {
  EUROPEAN_ACCESS_VERSION,
  europeanQualifyingAlreadyPlayed,
  getEuropeanParticipantsForSave,
  getInitialEuropeanQualification,
  recalculateEuropeanQualificationForCurrentSeason,
  seededEuropeanCoefficientHistory,
} from "@/lib/season/europeanQualification";
import {
  advanceSouthAmerican,
  createSouthAmericanCompetition,
  selectSouthAmericanParticipants,
  simulateSouthAmericanFixture,
  SOUTH_AMERICAN_PRIZES,
  southAmericanLeagueName,
  type SouthAmericanKey,
  type SouthAmericanState,
  southAmericanDates,
} from "@/lib/southAmerica";
import {
  advanceAfc,
  createAfcCompetition,
  selectAfcParticipants,
  simulateAfcFixture,
  AFC_PRIZES,
  type AfcState,
  afcDates,
} from "@/lib/afc";
import {
  addBusy,
  advanceFaseL,
  createFaseLState,
  finalizeEuropeanQualifying,
  faseLProtectedDates,
  hasMinimumRest,
  prepareFaseLQualification,
  simulateFaseLFixture,
  FASE_L_PRIZES,
  type BusyDates,
  type FaseLQualification,
  type FaseLState,
} from "@/lib/faseL";
import { assignSquadRoles } from "@/lib/squadRoles";
import {
  SATISFACTION_CONFIG,
  computePostMatchSatisfaction,
  clampMorale,
  hydrateMailboxWantsOutOverrides,
  injuryWasActiveBeforeMatch,
  wasSuspendedBeforeMatch,
} from "@/lib/satisfaction";
import { moraleFormDelta, nextMoraleAfterMatch } from "@/lib/moraleForm";
import { relapseDurationDays, recoveryState } from "@/lib/injuryRecovery";
import {
  createEmptyMailbox,
  generateMailboxMessages,
  resolveMailboxPromises,
  releasePendingMailboxResolutions,
  type MailboxState,
} from "@/lib/mailbox";
import { useNotificationsStore } from "@/store/notificationsStore";
import {
  addFinancialIncomeNotification,
  addSquadMilestoneNotifications,
  removeHatTrickInboxNotifications,
  type SeasonInboxNotification as SeasonInboxNotice,
} from "@/lib/seasonInbox";

import {
  ALL_FORMATIONS,
  FORMATION_COORDINATES,
  slotPosCode,
  type FormationName,
} from "@/lib/formations";
import {
  FIVE_DEFENDER_TEAMS,
  getTeamStyle,
  formationsForStyle,
  isAiFormationAllowed,
} from "@/lib/teamProfile";
import { getRivals } from "@/data/teamExtras";
import { promoteAcademyPlayerForMatchPosition } from "@/lib/academy/academyPromotionEngine";

/** SaveGame persistence can normally checkpoint the market asynchronously, but
 * a season rollover owns that snapshot and writes it after commit/rollback. */
function persistMarketSnapshotFromSave(): void {
  if (isSeasonRolloverInProgress()) return;
  void trackMarketBackgroundTask(
    measureCalendarJumpPhase("simulation.marketPersistence", () => saveTransferSystem()),
  ).catch((error) => console.error("[save] No se pudo persistir el snapshot del mercado:", error));
}

/**
 * Parse season string (e.g., "2026-27") to season number (e.g., 1)
 */
function parseSeasonNumber(season: string): number {
  const startYear = parseInt(season.split("-")[0]);
  return startYear - 2026 + 1; // 2026-27 is season 1
}

/**
 * Apply season-end progression to all players in the players store
 */
export function applySeasonEndProgressionToAllPlayers(seasonNumber: number): void {
  const store = usePlayersStore.getState();
  const allStats = store.stats ?? {};
  const nextStats: Record<string, any> = { ...allStats };
  let changed = false;
  const rawPlayers = store.getRawPlayers();

  const resolveProgressionPlayer = (raw: any, playerId: string): Player | undefined => {
    const market = getMarketPlayer(playerId);
    if (market?.retired) return undefined;
    const simPlayer = store.getSimPlayer(playerId);
    if (simPlayer) {
      // The transfer index is authoritative for club ownership in a career;
      // this matters for AI transfers and players released to free agency.
      return market && market.clubId !== simPlayer.teamId
        ? { ...simPlayer, teamId: market.clubId ?? "" }
        : simPlayer;
    }
    // Released players are still part of the simulated football world and must
    // age/progress. Construct a safe progression view without reviving their
    // static JSON club assignment.
    if (!market || market.clubId) return undefined;
    const stats = allStats[playerId] ?? defaultStats();
    return {
      id: playerId,
      name: market.name,
      positions: buildPositions(raw.Position, raw["Alternative positions"]),
      rating: Number(stats.dynamicStats?.currentOVR ?? market.ovr ?? raw.OVR) || 65,
      potential:
        Number(stats.dynamicStats?.potentialOVR ?? market.potential ?? raw.potential ?? raw.OVR) ||
        70,
      age: Number(market.age ?? raw.Age) || 20,
      teamId: "",
      marketValue: Number(market.value) || 0,
      isReal: true,
      goals: Number(stats.goals) || 0,
      assists: Number(stats.assists) || 0,
      appearances: Number(stats.appearances) || 0,
      injuredUntil: Number(stats.injuredUntil) || 0,
      injuredUntilDate: stats.injuredUntilDate,
      injuryStartDate: stats.injuryStartDate,
      injuryDurationDays: stats.injuryDurationDays,
      injuryType: stats.injuryType,
      injuryArea: stats.injuryArea,
      injuryReason: stats.injuryReason,
      morale: Number(stats.morale) || 65,
      formHistory: stats.formHistory ?? [],
      attributes: stats.dynamicStats?.attributes,
    } as Player;
  };

  const teamTotals = new Map<string, { sum: number; count: number }>();
  for (const raw of rawPlayers) {
    const playerId = String(raw.ID);
    const player = resolveProgressionPlayer(raw, playerId);
    const teamId = getMarketPlayer(playerId)?.clubId ?? player?.teamId;
    if (!teamId) continue;
    const dynamic = allStats[playerId]?.dynamicStats;
    const current = Number(dynamic?.currentOVR ?? raw.OVR) || 70;
    const entry = teamTotals.get(teamId) ?? { sum: 0, count: 0 };
    entry.sum += current;
    entry.count += 1;
    teamTotals.set(teamId, entry);
  }

  const leagueByTeamId = new Map<string, string | null>();
  const leagueForTeam = (teamId: string | null | undefined): string | null => {
    if (!teamId) return null;
    if (!leagueByTeamId.has(teamId)) leagueByTeamId.set(teamId, getTeamLeagueId(teamId));
    return leagueByTeamId.get(teamId) ?? null;
  };
  for (const raw of rawPlayers) {
    const playerId = String(raw.ID);
    const player = resolveProgressionPlayer(raw, playerId);
    if (!player) continue;
    const stats = allStats[playerId] ?? defaultStats();
    const safeDynamic = normalizeDynamicStats(
      stats.dynamicStats,
      Number(raw.OVR) || player.rating || 70,
      Number(raw.potential ?? player.potential ?? raw.OVR) || 70,
      { PAC: raw.PAC, SHO: raw.SHO, PAS: raw.PAS, DRI: raw.DRI, DEF: raw.DEF, PHY: raw.PHY },
    );
    const actualTeamId = getMarketPlayer(playerId)?.clubId ?? player.teamId;
    const teamContext = actualTeamId ? teamTotals.get(actualTeamId) : undefined;
    const teamAverageOVR =
      teamContext && teamContext.count > 0 ? teamContext.sum / teamContext.count : undefined;
    const { updatedStats } = applySeasonEndProgressionToPlayer(player, safeDynamic, seasonNumber, {
      teamAverageOVR,
      injuryDaysRemaining: daysRemainingForInjury(stats, store.currentDate),
      dateIso: store.currentDate,
      // Liga del club al cierre (con overrides de ascenso/descenso):
      // escala solo la subida por rendimiento.
      leagueId: leagueForTeam(actualTeamId),
    });
    nextStats[playerId] = { ...stats, dynamicStats: updatedStats };
    changed = true;
  }

  if (changed) usePlayersStore.setState({ stats: nextStats });
  invalidateSquadsCache();
}

/**
 * Apply monthly progression to all players in the players store
 */
function applyMonthlyProgressionToAllPlayers(currentMonth: number, currentYear: number): void {
  const store = usePlayersStore.getState();
  const allStats = store.stats ?? {};
  const nextStats: Record<string, any> = { ...allStats };
  let changed = false;
  const progressionDate = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-15`;

  const rawPlayers = store.getRawPlayers();
  const teamTotals = new Map<string, { sum: number; count: number }>();
  for (const raw of rawPlayers) {
    const player = store.getSimPlayer(String(raw.ID));
    const teamId = player?.teamId;
    if (!teamId) continue;
    const current =
      Number(allStats[String(raw.ID)]?.dynamicStats?.currentOVR ?? player.rating ?? raw.OVR) || 70;
    const entry = teamTotals.get(teamId) ?? { sum: 0, count: 0 };
    entry.sum += current;
    entry.count += 1;
    teamTotals.set(teamId, entry);
  }

  const leagueByTeamId = new Map<string, string | null>();
  const leagueForTeam = (teamId: string | null | undefined): string | null => {
    if (!teamId) return null;
    if (!leagueByTeamId.has(teamId)) leagueByTeamId.set(teamId, getTeamLeagueId(teamId));
    return leagueByTeamId.get(teamId) ?? null;
  };
  for (const raw of rawPlayers) {
    const playerId = String(raw.ID);
    const player = store.getSimPlayer(playerId);
    if (!player) continue;
    const stats = allStats[playerId] ?? defaultStats();
    const teamContext = player.teamId ? teamTotals.get(player.teamId) : undefined;
    const teamAverageOVR =
      teamContext && teamContext.count > 0 ? teamContext.sum / teamContext.count : undefined;
    let injuryDaysRemaining = 0;
    const injuredUntil = stats.injuredUntilDate;
    if (injuredUntil) {
      const end = new Date(`${injuredUntil}T00:00:00Z`).getTime();
      const now = new Date(`${progressionDate}T00:00:00Z`).getTime();
      if (Number.isFinite(end) && Number.isFinite(now) && end > now) {
        injuryDaysRemaining = Math.max(0, Math.ceil((end - now) / 86400000));
      }
    }
    try {
      const safeDynamicStats = normalizeDynamicStats(
        stats.dynamicStats,
        Number(player.rating) || Number(raw.OVR) || 70,
        Number(player.potential) || Number(raw.potential) || Number(raw.OVR) || 70,
        { PAC: raw.PAC, SHO: raw.SHO, PAS: raw.PAS, DRI: raw.DRI, DEF: raw.DEF, PHY: raw.PHY },
      );
      const { updatedStats } = applyMonthlyProgressionToPlayer(
        player,
        safeDynamicStats,
        currentMonth,
        currentYear,
        {
          teamAverageOVR,
          injuryDaysRemaining,
          dateIso: progressionDate,
          leagueId: leagueForTeam(player.teamId),
        },
      );
      nextStats[playerId] = { ...stats, dynamicStats: updatedStats };
      changed = true;
    } catch (error) {
      console.warn(
        `[monthly progression] jugador ${playerId} omitido para mantener la jornada jugable`,
        error,
      );
    }
  }

  if (changed) usePlayersStore.setState({ stats: nextStats });
  // Solo invalidar: regenerar todas las plantillas aquí (generateAllSquads)
  // era cuadrático y su resultado se descartaba; quien las necesite las
  // regenerará bajo demanda con la caché ya invalidada.
  invalidateSquadsCache();
}

type CpuFixtureCompetition = "league" | "cup" | "ucl" | "uel" | "uecl";

type CpuFixtureContext = {
  fixtureId: string;
  opponentId?: string;
  homeId?: string;
  awayId?: string;
  isHome: boolean;
  competition: CpuFixtureCompetition;
  europeanCompetition?: "ucl" | "uel" | "uecl";
  matchday: number;
  round?: string;
  /** True when another scheduled match falls within four days. */
  isCongested?: boolean;
  /** Match-local date, used for emergency academy call-ups during calendar jumps. */
  date?: string;
};

function normalizeCpuCompetition(fixture: any): CpuFixtureCompetition {
  const european = fixture?.europeanCompetition;
  if (european === "uel" || european === "uecl" || european === "ucl") return european;
  if (fixture?.competition === "cup") return "cup";
  if (fixture?.competition === "ucl") return "ucl";
  return "league";
}

function normalizeCpuFixtureContext(teamId: string, fixture: any): CpuFixtureContext | null {
  if (!fixture) return null;
  const homeId = fixture.homeId == null ? undefined : String(fixture.homeId);
  const awayId = fixture.awayId == null ? undefined : String(fixture.awayId);
  const inferredOpponent = homeId && awayId ? (homeId === teamId ? awayId : homeId) : undefined;
  const isHome = typeof fixture.isHome === "boolean" ? fixture.isHome : homeId === teamId;
  return {
    fixtureId: String(fixture.fixtureId ?? fixture.id ?? ""),
    opponentId: fixture.opponentId == null ? inferredOpponent : String(fixture.opponentId),
    homeId,
    awayId,
    isHome,
    competition: normalizeCpuCompetition(fixture),
    europeanCompetition: fixture.europeanCompetition,
    matchday: Number(fixture.matchday ?? 0),
    round: fixture.round == null ? undefined : String(fixture.round),
    isCongested: fixture.isCongested === true,
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(fixture.date ?? "")) ? String(fixture.date) : undefined,
  };
}

function hashString(value: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded01(seed: string): number {
  return (hashString(seed) % 100000) / 100000;
}

function findNextCpuFixture(save: SaveGame, teamId: string): CpuFixtureContext | null {
  const candidates: { fixture: Fixture; competition: CpuFixtureCompetition }[] = [];
  const addFixtures = (items: unknown, competition: CpuFixtureCompetition) => {
    if (!Array.isArray(items)) return;
    for (const fixture of items as Fixture[]) {
      if (!fixture?.result && (fixture?.homeId === teamId || fixture?.awayId === teamId)) {
        candidates.push({ fixture, competition: fixture.europeanCompetition ?? competition });
      }
    }
  };

  for (const list of Object.values(save.fixtures ?? {})) addFixtures(list, "league");
  for (const list of Object.values(save.cupFixtures ?? {})) addFixtures(list, "cup");
  addFixtures(save.uclFixtures ?? [], "ucl");
  addFixtures(save.uelFixtures ?? [], "uel");
  addFixtures(save.ueclFixtures ?? [], "uecl");
  addFixtures(save.ucl?.fixtures ?? [], "ucl");
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aTime = Date.parse((a.fixture as any).date ?? "") || 0;
    const bTime = Date.parse((b.fixture as any).date ?? "") || 0;
    if (aTime !== bTime) return aTime - bTime;
    return ((a.fixture as any).matchday ?? 0) - ((b.fixture as any).matchday ?? 0);
  });

  const { fixture, competition } = candidates[0];
  const fixtureTime = Date.parse((fixture as any).date ?? "");
  // Only upcoming fixtures are needed here, so congestion can be inferred
  // from the next scheduled match without rescanning the whole calendar later.
  const isCongested =
    Number.isFinite(fixtureTime) &&
    candidates.slice(1).some(({ fixture: next }) => {
      const nextTime = Date.parse((next as any).date ?? "");
      return (
        Number.isFinite(nextTime) &&
        nextTime > fixtureTime &&
        nextTime - fixtureTime <= 4 * 86400000
      );
    });

  return {
    fixtureId: fixture.id,
    opponentId: fixture.homeId === teamId ? fixture.awayId : fixture.homeId,
    isHome: fixture.homeId === teamId,
    competition,
    europeanCompetition: fixture.europeanCompetition,
    matchday: fixture.matchday,
    date: (fixture as any).date,
    round: fixture.round,
    isCongested,
  };
}

const SQUAD_STRENGTH_CACHE = new WeakMap<Player[], number>();
function squadStrengthForSelection(squad: Player[]): number {
  const cached = SQUAD_STRENGTH_CACHE.get(squad);
  if (cached !== undefined) return cached;
  // Top-11 sin ordenar toda la plantilla (se llama por equipo-partido).
  const top: number[] = [];
  for (const player of squad) {
    const rating = player.rating;
    if (top.length < 11) {
      top.push(rating);
      if (top.length === 11) top.sort((a, b) => a - b);
    } else if (rating > top[0]) {
      top[0] = rating;
      top.sort((a, b) => a - b);
    }
  }
  const strength =
    top.reduce((sum, rating) => sum + rating, 0) / Math.max(1, Math.min(11, squad.length));
  SQUAD_STRENGTH_CACHE.set(squad, strength);
  return strength;
}

/**
 * Valida que la formación describe un once futbolísticamente coherente.
 * La comprobación por roles visuales evita esquemas malformados incluso cuando
 * una posición concreta se traduce a un código alternativo en slotPosCode().
 */
function isSensibleAiFormation(formation: FormationName): boolean {
  // La IA nunca utiliza sistemas de tres defensas. Este mismo filtro se aplica
  // a la formación favorita guardada y a todas las alternativas de emergencia.
  return isAiFormationAllowed(formation);
}

/**
 * Soluciona la asignación máxima de pesos (huecos x jugadores) con el algoritmo
 * húngaro rectangular. O(11² · plantilla), suficientemente barato para usarlo
 * al simular cientos de partidos y, a diferencia del greedy por slot, no gasta
 * un extremo en una posición secundaria si eso deja vacío su puesto natural.
 */
function maximumWeightAssignment(weights: number[][]): number[] {
  const rowCount = weights.length;
  if (!rowCount) return [];
  const columnCount = weights[0]?.length ?? 0;
  if (columnCount < rowCount)
    throw new Error("La matriz de alineación debe tener al menos tantas columnas como huecos");

  const u = new Array(rowCount + 1).fill(0);
  const v = new Array(columnCount + 1).fill(0);
  const matchedRow = new Array(columnCount + 1).fill(0);
  const previousColumn = new Array(columnCount + 1).fill(0);

  for (let row = 1; row <= rowCount; row++) {
    matchedRow[0] = row;
    let currentColumn = 0;
    const minimum = new Array(columnCount + 1).fill(Number.POSITIVE_INFINITY);
    const used = new Array(columnCount + 1).fill(false);

    do {
      used[currentColumn] = true;
      const currentRow = matchedRow[currentColumn];
      let delta = Number.POSITIVE_INFINITY;
      let nextColumn = 0;
      for (let column = 1; column <= columnCount; column++) {
        if (used[column]) continue;
        const cost = -weights[currentRow - 1][column - 1] - u[currentRow] - v[column];
        if (cost < minimum[column]) {
          minimum[column] = cost;
          previousColumn[column] = currentColumn;
        }
        if (minimum[column] < delta) {
          delta = minimum[column];
          nextColumn = column;
        }
      }
      for (let column = 0; column <= columnCount; column++) {
        if (used[column]) {
          u[matchedRow[column]] += delta;
          v[column] -= delta;
        } else {
          minimum[column] -= delta;
        }
      }
      currentColumn = nextColumn;
    } while (matchedRow[currentColumn] !== 0);

    do {
      const previous = previousColumn[currentColumn];
      matchedRow[currentColumn] = matchedRow[previous];
      currentColumn = previous;
    } while (currentColumn !== 0);
  }

  const assignment = new Array(rowCount).fill(-1);
  for (let column = 1; column <= columnCount; column++) {
    if (matchedRow[column] > 0) assignment[matchedRow[column] - 1] = column - 1;
  }
  return assignment;
}

function positionalAssignmentScore(player: Player, required: PosCode, base?: number): number {
  const positions = Array.isArray(player.positions) ? player.positions : [];
  const primary = positions[0] === required;
  const secondary = !primary && positions.includes(required);
  const rating = Number(player.rating) || 0;

  // No permitir que una estrella atacante ocupe automáticamente un puesto
  // defensivo incompatible (p. ej. Rodrygo como lateral izquierdo). La IA
  // conserva polivalencia real, pero solo si existe afinidad posicional clara.
  if (required === "GK" && !positions.includes("GK")) return -10000;
  if (required !== "GK" && positions.includes("GK")) return -10000;
  // La media jamás puede convertir a un jugador en lateral o central si esa
  // demarcación no aparece en sus posiciones reales/alternativas. La afinidad
  // se usa para valorar, no para inventar elegibilidad en el XI de la IA.
  if (!positions.includes(required)) return -10000;

  // Entre dos jugadores parecidos, la CPU pone al que llega en racha y con
  // confianza; no basta para sentar a una estrella por un suplente caliente.
  // La CPU también gestiona la vuelta gradual: entre parecidos, no
  // mete de golpe a quien viene de una lesión larga.
  let score = base ?? rating + moraleFormDelta(player) * 0.8 + (player.recoveryDelta ?? 0) * 0.9;
  if (primary) score += 4;
  else if (secondary) score += 2;

  // El portero fuera de portería es una conversión total; en el hueco de GK
  // sólo puede ser asignado un guardameta natural o secundario declarado.
  if (required === "GK" && !positions.includes("GK")) score -= 100;
  if (required !== "GK" && positions.includes("GK")) score -= 100;
  return score;
}

/**
 * Contexto compartido entre las ~24 formaciones que prueba generateCPUXI:
 * disponibles, ranking y la matriz de puntuación por posición requerida se
 * calculan una sola vez por equipo-partido (antes: por formación, con un
 * hash de ruido por celda incluso con rotación 0, donde el ruido vale 0).
 */
interface XiPickContext {
  available: Player[];
  rankMap: Map<string, number>;
  /** Base por jugador (media + moral/forma + recuperación), una sola vez. */
  base: number[];
  scoreByPosition: Map<PosCode, number[]>;
  /** Puntuaciones por posición ordenadas desc, para la cota de poda. */
  sortedScoresByPosition: Map<PosCode, number[]>;
  /** Índices elegibles ordenados por posición, compartidos entre formaciones. */
  eligibleByPosition: Map<PosCode, number[]>;
}

function createXiPickContext(
  squad: Player[],
  unavailable: Set<string>,
  needRank = false,
): XiPickContext {
  const available = squad.filter((player) => !unavailable.has(player.id));
  // rankMap solo lo usa la penalización de descanso con rotación; en fondo
  // la rotación es 0 y ordenar la plantilla por partido era trabajo tirado.
  const rankMap = needRank
    ? new Map(
        [...available]
          .sort((a, b) => b.rating - a.rating)
          .map((player, index) => [player.id, index]),
      )
    : new Map<string, number>();
  const base = available.map(
    (player) =>
      (Number(player.rating) || 0) +
      moraleFormDelta(player) * 0.8 +
      (player.recoveryDelta ?? 0) * 0.9,
  );
  return {
    available,
    rankMap,
    base,
    scoreByPosition: new Map(),
    sortedScoresByPosition: new Map(),
    eligibleByPosition: new Map(),
  };
}

function xiScoresForPosition(ctx: XiPickContext, required: PosCode): number[] {
  let scores = ctx.scoreByPosition.get(required);
  if (!scores) {
    scores = ctx.available.map((player, index) =>
      positionalAssignmentScore(player, required, ctx.base[index]),
    );
    ctx.scoreByPosition.set(required, scores);
  }
  return scores;
}

const FORMATION_SLOTS = new Map<FormationName, { keys: string[]; positions: PosCode[] }>();
function formationSlots(formation: FormationName): { keys: string[]; positions: PosCode[] } {
  let cached = FORMATION_SLOTS.get(formation);
  if (!cached) {
    const keys = Object.keys(FORMATION_COORDINATES[formation] ?? {});
    cached = { keys, positions: keys.map(slotPosCode) };
    FORMATION_SLOTS.set(formation, cached);
  }
  return cached;
}

function pickXIForFormationWithRotation(
  squad: Player[],
  unavailable: Set<string>,
  formation: FormationName,
  rotationLevel = 0,
  seed = "",
  ctx: XiPickContext = createXiPickContext(squad, unavailable, rotationLevel > 0),
): { ids: string[]; score: number; assignedSlots: number; missingPositions: PosCode[] } {
  const { keys: slotKeys, positions: slotPositions } = formationSlots(formation);
  const available = ctx.available;
  if (!slotKeys.length || !available.length) {
    return { ids: [], score: 0, assignedSlots: 0, missingPositions: [...slotPositions] };
  }

  // Penalización de descanso por jugador (solo top-8 y con rotación); la
  // semilla incluye la formación, así que se calcula por formación, pero
  // una vez por jugador y no una vez por celda de la matriz.
  const restPenaltyByIndex = new Array<number>(available.length).fill(0);
  if (rotationLevel > 0) {
    for (let index = 0; index < available.length; index++) {
      const player = available[index];
      const rank = ctx.rankMap.get(player.id) ?? 99;
      if (rank >= 8) continue;
      const restChance = seeded01(`${seed}:rest:${player.id}`);
      if (restChance < rotationLevel * 0.65) restPenaltyByIndex[index] = rotationLevel * 28;
    }
  }
  // Poda exacta de columnas sin rotación (perfil 28-12-2026: elegir once
  // era 56,6 s del salto de 359 días). En una asignación óptima ningún
  // titular puede quedar fuera de los 11 mejores elegibles de su puesto:
  // si lo estuviera, uno de esos 11 estaría libre y cambiarlo mejoraría
  // el once. Se conservan los 13 mejores por posición distinta más los
  // empatados en el corte, así el óptimo y su puntuación no cambian y el
  // húngaro trabaja sobre ~20 columnas en vez de toda la plantilla.
  // Con rotación el ruido depende del hueco y no se poda.
  let columnIndices: number[] | null = null;
  if (rotationLevel === 0 && available.length > 22) {
    const keep = new Set<number>();
    for (const required of new Set(slotPositions)) {
      const scores = xiScoresForPosition(ctx, required);
      let eligible = ctx.eligibleByPosition.get(required);
      if (!eligible) {
        eligible = available
          .map((_, index) => index)
          .filter((index) => scores[index] > -9000)
          .sort((a, b) => scores[b] - scores[a] || a - b);
        ctx.eligibleByPosition.set(required, eligible);
      }
      const cutoff = eligible.length > 13 ? scores[eligible[12]] : -Infinity;
      for (let rank = 0; rank < eligible.length; rank++) {
        const index = eligible[rank];
        if (rank < 13 || scores[index] === cutoff) keep.add(index);
        else break;
      }
    }
    if (keep.size >= slotKeys.length && keep.size < available.length) {
      columnIndices = [...keep].sort((a, b) => a - b);
    }
  }
  const columns = columnIndices ?? available.map((_, index) => index);
  // Añadir columnas ficticias solo cuando la plantilla disponible es más
  // pequeña que once; así no se inventan IDs ni se duplica ningún jugador.
  const columnCount = Math.max(slotKeys.length, columns.length);
  const weights = slotKeys.map((key, slotIndex) => {
    const required = slotPositions[slotIndex];
    const scores = xiScoresForPosition(ctx, required);
    const row = new Array<number>(columnCount);
    for (let column = 0; column < columnCount; column++) {
      if (column >= columns.length) {
        row[column] = -10000;
        continue;
      }
      const index = columns[column];
      // Con rotación 0 el ruido es exactamente 0: no hashear 330 celdas.
      const noise =
        rotationLevel > 0
          ? (seeded01(`${seed}:xi:${formation}:${key}:${available[index].id}`) - 0.5) *
            rotationLevel *
            4
          : 0;
      row[column] = scores[index] - restPenaltyByIndex[index] + noise;
    }
    return row;
  });

  const assignment = maximumWeightAssignment(weights).map((column) =>
    column >= 0 && column < columns.length ? columns[column] : -1,
  );
  // Keep one array entry per formation slot. Compacting a partial assignment
  // shifts every player after the first empty slot and can turn a CB into a ST.
  const ids = new Array<string>(slotKeys.length).fill("");
  const missingPositions: PosCode[] = [];
  let score = 0;
  let assignedSlots = 0;
  for (let slotIndex = 0; slotIndex < assignment.length; slotIndex++) {
    const playerIndex = assignment[slotIndex];
    const column = playerIndex >= 0 ? columns.indexOf(playerIndex) : -1;
    if (
      playerIndex < 0 ||
      playerIndex >= available.length ||
      column < 0 ||
      weights[slotIndex][column] <= -9000
    ) {
      missingPositions.push(slotPositions[slotIndex]);
      continue;
    }
    ids[slotIndex] = available[playerIndex].id;
    score += weights[slotIndex][column];
    assignedSlots++;
  }
  // A CPU XI is accepted only when every slot has a distinct, positionally
  // eligible player. Partial coverage is diagnostic input for youth promotions,
  // never a matchday lineup.
  if (assignedSlots !== slotKeys.length || ids.some((id) => !id)) {
    return { ids: [], score, assignedSlots, missingPositions };
  }
  return { ids, score, assignedSlots, missingPositions: [] };
}

function isHighPriorityCpuFixture(
  squad: Player[],
  team: Team,
  context: CpuFixtureContext | null,
): boolean {
  if (!context) return false;
  const competition = context.europeanCompetition ?? context.competition;
  const round = String(context.round ?? "");
  if (competition !== "league") return true; // Copa y todas las competiciones europeas.
  if (
    /final|semi.?final|quarter.?final|round of 16|r16|octavos|cuartos|semifinal|play.?off|knockout/i.test(
      round,
    )
  )
    return true;

  const opponentId =
    context.opponentId ??
    (context.homeId && context.awayId
      ? context.homeId === team.id
        ? context.awayId
        : context.homeId
      : undefined);
  const opponent = opponentId ? teamById(opponentId) : null;
  if (opponent && getRivals(team).some((rival) => rival.id === opponent.id)) return true;

  if (opponent) {
    const ownStrength = squadStrengthForSelection(squad);
    const opponentSquad = usePlayersStore.getState().getSimSquad(opponent.id);
    const opponentStrength = opponentSquad.length ? squadStrengthForSelection(opponentSquad) : 0;
    if (
      ownStrength >= 78 &&
      opponentStrength >= 78 &&
      Math.abs(ownStrength - opponentStrength) <= 12
    )
      return true;
  }
  return false;
}

const CANDIDATE_FORMATIONS_CACHE = new Map<string, FormationName[]>();
function candidateFormationsFor(
  team: Team,
  preferredFormation?: FormationName,
): FormationName[] {
  const key = `${team.id}:${preferredFormation ?? ""}`;
  let cached = CANDIDATE_FORMATIONS_CACHE.get(key);
  if (!cached) {
    const style = getTeamStyle(team).style;
    const styleFormations = formationsForStyle(style).filter(isSensibleAiFormation);
    const candidates = Array.from(
      new Set([
        ...styleFormations,
        ...ALL_FORMATIONS.filter(isSensibleAiFormation),
        ...(preferredFormation && isSensibleAiFormation(preferredFormation)
          ? [preferredFormation]
          : []),
      ]),
    );
    cached = candidates.length ? candidates : ALL_FORMATIONS.filter(isSensibleAiFormation);
    CANDIDATE_FORMATIONS_CACHE.set(key, cached);
  }
  return cached;
}

/**
 * Plan de once CPU reutilizable en la temporada (salto largo 29-12-2026).
 * Elegir once era 57,6 s del salto de 359 días y materializar la
 * plantilla otros ~10 s por equipo-partido. La firma cuantizada acertaba
 * el 1% y la reutilización exacta con las mismas bajas el 15%: casi cada
 * jornada hay una baja nueva. En su lugar se guarda el plan completo del
 * mes (once, formación y foto de la plantilla con puntuación base) y en
 * los partidos siguientes del mismo mes se sirve reparando solo los
 * huecos de los que hoy están de baja, con el mejor recambio de la foto.
 * Nunca sirve un
 * lesionado/sancionado/fichado fuera (pertenencia y bajas se comprueban
 * en cada servicio) y si vuelve un jugador que estaba de baja al crear
 * el plan y podría ser titular, el plan se rehace. Lo único que puede ir
 * con días de retraso es el ajuste fino de moral/forma/recuperación
 * entre jugadores parecidos, acotado por su propio tope (±1,6). La
 * importancia va en la clave (copa no se sirve en liga ni al revés) y con
 * rotación por congestión no se usa.
 */
type CpuXiPlan = {
  ids: string[];
  formation: FormationName;
  date: string;
  membershipVersion: number;
  unavailableAtCreation: string[];
  pool: Array<{ id: string; positions: PosCode[]; base: number; rating: number; ovrBase: number; slots: number[]; statsRef?: unknown; baseDate?: string }>;
};
const CPU_XI_PLANS = new Map<string, CpuXiPlan>();
const TEAM_STRENGTH_BY_MONTH = new Map<string, number>();

function cpuXiPlanKey(teamId: string, important: boolean, preferredFormation?: FormationName) {
  return `${teamId}|${important ? 1 : 0}|${important ? "" : (preferredFormation ?? "")}`;
}

function rememberTeamStrength(teamId: string, squad: Player[], date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return;
  if (TEAM_STRENGTH_BY_MONTH.size > 6000) TEAM_STRENGTH_BY_MONTH.clear();
  TEAM_STRENGTH_BY_MONTH.set(
    `${teamId}|${date.slice(0, 7)}|${getTeamMembershipVersion(teamId)}`,
    squadStrengthForSelection(squad),
  );
}

function cachedTeamStrength(teamId: string, date: string): number | undefined {
  return TEAM_STRENGTH_BY_MONTH.get(
    `${teamId}|${date.slice(0, 7)}|${getTeamMembershipVersion(teamId)}`,
  );
}

/** Sirve el plan del mes reparando bajas; null si toca resolver de cero. */
function serveCpuXiPlan(
  teamId: string,
  important: boolean,
  preferredFormation: FormationName | undefined,
  unavailable: Set<string>,
  xiDate: string,
): { ids: string[]; formation: FormationName } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(xiDate ?? "")) return null;
  const key = cpuXiPlanKey(teamId, important, preferredFormation);
  const plan = CPU_XI_PLANS.get(key);
  if (!plan) {
    recordCalendarJumpCounter("simulation.starters.xiMissNoPlan");
    return null;
  }
  if (xiDate < plan.date) return null;
  if (plan.membershipVersion !== getTeamMembershipVersion(teamId)) {
    recordCalendarJumpCounter("simulation.starters.xiMissMembership");
    return null;
  }
  // Refresco barato de la foto: media dinámica, moral/forma y recuperación
  // actuales desde stats, sin materializar la plantilla. Así el plan puede
  // vivir toda la temporada sin que la puntuación quede congelada.
  const stats = usePlayersStore.getState().stats;
  const recoveryThreshold = addDaysToIso(xiDate, -49);
  // Lesionados de la foto desde stats: el llamante temprano solo pasa
  // sancionados y no materializa la plantilla para buscar bajas.
  const effectiveUnavailable = new Set(unavailable);
  for (const entry of plan.pool) {
    const entryStats = stats[entry.id];
    if (!entryStats) continue;
    if (
      (entryStats.injuredUntilDate && entryStats.injuredUntilDate > xiDate) ||
      (!entryStats.injuredUntilDate && (entryStats.injuredUntil ?? 0) > 0)
    ) {
      effectiveUnavailable.add(entry.id);
    }
  }
  unavailable = effectiveUnavailable;
  for (const entry of plan.pool) {
    const entryStats = stats[entry.id];
    if (!entryStats) continue;
    const recovering =
      entryStats.injuredUntilDate && entryStats.injuredUntilDate >= recoveryThreshold;
    if (entry.statsRef === entryStats && (!recovering || entry.baseDate === xiDate)) continue;
    const dynamic = entryStats.dynamicStats;
    entry.rating = Number.isFinite(Number(dynamic?.currentOVR))
      ? Math.round(Number(dynamic?.currentOVR))
      : entry.ovrBase;
    entry.base =
      entry.rating +
      moraleFormDelta(entryStats as never) * 0.8 +
      (recovering ? recoveryState(entryStats, xiDate).delta * 0.9 : 0);
    entry.statsRef = entryStats;
    entry.baseDate = xiDate;
  }
  const poolById = new Map(plan.pool.map((entry) => [entry.id, entry]));
  const slotPositions = formationSlots(plan.formation).positions;
  // Comparaciones por demarcación: un delantero suplente no "explota"
  // frente al portero titular; solo frente a un titular de su puesto.
  // Si vuelve un baja de nivel titular o un suplente ha explotado, entra
  // directamente por el titular de su puesto al que supera, sin rehacer
  // el plan con el solver completo.
  const returningIds = new Set(plan.unavailableAtCreation);
  for (let swap = 0; swap < 3; swap += 1) {
    const xiSet = new Set(plan.ids);
    let bestGain = 0;
    let bestEntry: CpuXiPlan["pool"][number] | null = null;
    let bestSlot = -1;
    for (const entry of plan.pool) {
      if (xiSet.has(entry.id) || unavailable.has(entry.id)) continue;
      const threshold = returningIds.has(entry.id) ? 0 : 3;
      for (const index of entry.slots) {
        const starter = poolById.get(plan.ids[index]);
        if (!starter) continue;
        const gain = entry.base - starter.base - threshold;
        if (gain > bestGain) {
          bestGain = gain;
          bestEntry = entry;
          bestSlot = index;
        }
      }
    }
    if (!bestEntry || bestSlot < 0) break;
    plan.ids[bestSlot] = bestEntry.id;
    recordCalendarJumpCounter("simulation.starters.xiPlanSwapIn");
  }
  const ids = [...plan.ids];
  const used = new Set(ids.filter((id) => !unavailable.has(id) && poolById.has(id)));
  let repaired = 0;
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    const entry = poolById.get(id);
    if (entry && !unavailable.has(id) && entry.positions.includes(slotPositions[index])) continue;
    let best: CpuXiPlan["pool"][number] | null = null;
    let bestScore = -Infinity;
    for (const candidate of plan.pool) {
      if (used.has(candidate.id) || unavailable.has(candidate.id)) continue;
      if (!candidate.positions.includes(slotPositions[index])) continue;
      const score =
        candidate.base +
        (candidate.positions[0] === slotPositions[index]
          ? 4
          : candidate.positions.includes(slotPositions[index])
            ? 2
            : 0);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (!best) {
      recordCalendarJumpCounter("simulation.starters.xiMissRepair");
      return null;
    }
    ids[index] = best.id;
    used.add(best.id);
    repaired += 1;
  }
  if (new Set(ids).size !== 11) return null;
  plan.ids = [...ids];
  recordCalendarJumpCounter(
    repaired > 0 ? "simulation.starters.xiPlanRepaired" : "simulation.starters.xiCacheHit",
  );
  return { ids, formation: plan.formation };
}

function storeCpuXiPlan(
  teamId: string,
  important: boolean,
  preferredFormation: FormationName | undefined,
  ids: string[],
  formation: FormationName,
  squad: Player[],
  unavailable: Set<string>,
  xiDate: string,
) {
  if (ids.length !== 11 || !/^\d{4}-\d{2}-\d{2}$/.test(xiDate ?? "")) return;
  if (CPU_XI_PLANS.size > 4000) CPU_XI_PLANS.clear();
  CPU_XI_PLANS.set(cpuXiPlanKey(teamId, important, preferredFormation), {
    ids: [...ids],
    formation,
    date: xiDate,
    membershipVersion: getTeamMembershipVersion(teamId),
    unavailableAtCreation: [...unavailable],
    pool: squad.map((player) => ({
      id: player.id,
      positions: player.positions ?? [],
      base:
        player.rating + moraleFormDelta(player) * 0.8 + (player.recoveryDelta ?? 0) * 0.9,
      rating: player.rating,
      ovrBase: player.rating,
      slots: formationSlots(formation)
        .positions.map((position, index) =>
          (player.positions ?? []).includes(position) ? index : -1,
        )
        .filter((index) => index >= 0),
    })),
  });
}


/** Importancia sin materializar plantillas; null = no se sabe, camino completo. */
function classifyImportantCheap(
  team: Team,
  context: CpuFixtureContext | null,
  xiDate: string,
): boolean | null {
  if (!context) return null;
  const competition = context.europeanCompetition ?? context.competition;
  if (competition !== "league") return true;
  if (
    /final|semi.?final|quarter.?final|round of 16|r16|octavos|cuartos|semifinal|play.?off|knockout/i.test(
      String(context.round ?? ""),
    )
  )
    return true;
  const opponentId =
    context.opponentId ??
    (context.homeId && context.awayId
      ? context.homeId === team.id
        ? context.awayId
        : context.homeId
      : undefined);
  if (!opponentId) return false;
  const opponent = teamById(opponentId);
  if (opponent && getRivals(team).some((rival) => rival.id === opponent.id)) return true;
  const own = cachedTeamStrength(team.id, xiDate);
  const opp = cachedTeamStrength(opponentId, xiDate);
  if (own !== undefined && own < 78) return false;
  if (opp !== undefined && opp < 78) return false;
  if (own !== undefined && opp !== undefined)
    return own >= 78 && opp >= 78 && Math.abs(own - opp) <= 12;
  return null;
}

// Genera el once de un equipo CPU. La formación favorita orienta la elección,
// pero nunca se impone si una alternativa encaja claramente mejor con los
// mejores jugadores disponibles (por ejemplo, dos extremos de élite).
function generateCPUXI(
  squad: Player[],
  unavailable: Set<string>,
  team: Team,
  preferredFormation?: FormationName,
  rotationSeed = "",
  context: CpuFixtureContext | null = null,
): { ids: string[]; formation: FormationName; missingPositions: PosCode[] } {
  // Formaciones candidatas estáticas por equipo/preferida: recalcularlas
  // (estilo + filtro de todas) en cada equipo-partido era trabajo tirado.
  const formations = candidateFormationsFor(team, preferredFormation);
  const important = isHighPriorityCpuFixture(squad, team, context);
  const available = squad.filter((player) => !unavailable.has(player.id));
  // La CPU no arrastra fatiga entre partidos: sus jugadores recuperan el
  // 100% antes del siguiente encuentro. Por eso no tiene sentido sentar
  // titulares automáticamente solo por enfrentarse a un rival inferior: esa
  // rotación artificial podía debilitar a favoritos como Benfica durante
  // varias jornadas seguidas. Solo se rota ligeramente con congestión real.
  let rotationLevel = 0;
  if (!important && context?.isCongested) {
    rotationLevel = 0.12;
    if (context?.isHome) rotationLevel *= 0.9;
  }

  const xiDate =
    context?.date && /^\d{4}-\d{2}-\d{2}$/.test(context.date)
      ? context.date
      : usePlayersStore.getState().currentDate;
  rememberTeamStrength(team.id, squad, xiDate);
  if (rotationLevel === 0 && available.length >= 11) {
    const served = serveCpuXiPlan(team.id, important, preferredFormation, unavailable, xiDate);
    if (served) return { ...served, missingPositions: [] };
    recordCalendarJumpCounter("simulation.starters.xiCacheMiss");
  }
  const cacheXi = (ids: string[], formation: FormationName) => {
    if (rotationLevel !== 0) return;
    storeCpuXiPlan(team.id, important, preferredFormation, ids, formation, squad, unavailable, xiDate);
  };
  const ctx = createXiPickContext(squad, unavailable, rotationLevel > 0);
  const fiveBackBonusFor = (formation: FormationName) =>
    FIVE_DEFENDER_TEAMS.has(team.name) && formation.includes("5-") ? 4 : 0;
  // Cota superior exacta por formación: por posición, suma de las mejores
  // puntuaciones para tantos huecos como tenga esa posición (+ ruido
  // máximo; la penalización de descanso solo resta). Permite podar
  // formaciones que ya no pueden ganar a la mejor completa encontrada ni
  // ser la preferida dentro del margen de 4 puntos, sin cambiar el XI
  // elegido (mismo criterio de ranking y desempate que antes).
  const boundFor = (formation: FormationName): number => {
    const slotPositions = formationSlots(formation).positions;
    const slotsByPosition = new Map<PosCode, number>();
    for (const required of slotPositions) {
      slotsByPosition.set(required, (slotsByPosition.get(required) ?? 0) + 1);
    }
    let bound = fiveBackBonusFor(formation) + slotPositions.length * rotationLevel * 2;
    for (const [required, count] of slotsByPosition) {
      let sorted = ctx.sortedScoresByPosition.get(required);
      if (!sorted) {
        // Solo hacen falta las `count` mejores (máx. 5): selección parcial
        // en vez de ordenar las ~30 puntuaciones por posición y once.
        sorted = [];
        for (const score of xiScoresForPosition(ctx, required)) {
          if (sorted.length < 5) {
            sorted.push(score);
            if (sorted.length === 5) sorted.sort((a, b) => b - a);
          } else if (score > sorted[4]) {
            sorted[4] = score;
            sorted.sort((a, b) => b - a);
          }
        }
        sorted.sort((a, b) => b - a);
        ctx.sortedScoresByPosition.set(required, sorted);
      }
      for (let i = 0; i < count; i++) bound += sorted[i] ?? -10000;
    }
    return bound;
  };
  type RankedFormation = {
    formation: FormationName;
    ids: string[];
    score: number;
    assignedSlots: number;
    missingPositions: PosCode[];
    complete: boolean;
  };
  const evaluated: RankedFormation[] = [];
  let bestComplete: RankedFormation | null = null;
  const candidates = formations
    .map((formation) => ({ formation, bound: boundFor(formation) }))
    .sort((a, b) => b.bound - a.bound || a.formation.localeCompare(b.formation));
  for (const { formation, bound } of candidates) {
    if (bestComplete) {
      const canBeat =
        bound > bestComplete.score ||
        (bound === bestComplete.score && formation.localeCompare(bestComplete.formation) < 0);
      const preferredMatters =
        !important && formation === preferredFormation && bound >= bestComplete.score - 4;
      if (!canBeat && !preferredMatters) continue;
    }
    const picked = pickXIForFormationWithRotation(
      squad,
      unavailable,
      formation,
      rotationLevel,
      `${rotationSeed}:${formation}`,
      ctx,
    );
    const entry: RankedFormation = {
      formation,
      ids: picked.ids,
      score: picked.score + fiveBackBonusFor(formation),
      assignedSlots: picked.assignedSlots,
      missingPositions: picked.missingPositions,
      complete:
        picked.assignedSlots === formationSlots(formation).positions.length &&
        picked.ids.length === 11,
    };
    evaluated.push(entry);
    if (
      entry.complete &&
      (!bestComplete ||
        entry.score > bestComplete.score ||
        (entry.score === bestComplete.score &&
          entry.formation.localeCompare(bestComplete.formation) < 0))
    ) {
      bestComplete = entry;
    }
  }
  const ranked = evaluated.sort(
    (a, b) =>
      Number(b.complete) - Number(a.complete) ||
      b.assignedSlots - a.assignedSlots ||
      b.score - a.score ||
      a.formation.localeCompare(b.formation),
  );

  const best = ranked[0];
  if (!best)
    return {
      ids: [],
      formation: "Táctica 4-4-2",
      missingPositions: Object.keys(FORMATION_COORDINATES["Táctica 4-4-2"]).map(slotPosCode),
    };
  if (!best.complete)
    return { ids: [], formation: best.formation, missingPositions: best.missingPositions };
  if (important) {
    cacheXi(best.ids, best.formation);
    return { ids: best.ids, formation: best.formation, missingPositions: [] };
  }

  // Respetar la formación preferida solo si su once queda prácticamente al
  // nivel del óptimo. No sortear esquemas claramente peores: la IA debe alinear
  // a sus mejores futbolistas en los puestos donde más rinden.
  const preferred = preferredFormation
    ? ranked.find((candidate) => candidate.formation === preferredFormation)
    : undefined;
  if (preferred && preferred.complete && best.score - preferred.score <= 4) {
    cacheXi(preferred.ids, preferred.formation);
    return { ids: preferred.ids, formation: preferred.formation, missingPositions: [] };
  }
  cacheXi(best.ids, best.formation);
  return { ids: best.ids, formation: best.formation, missingPositions: [] };
}

/**
 * Ganador de una final/eliminatoria a partido único solo si el
 * resultado ya está decidido: tanda decisiva o marcador total
 * (90' + prórroga) no empatado. Una final en vivo empatada con la
 * prórroga/tanda pendientes devuelve null: coronar al local por
 * defecto era un campeón inventado (auditoría finales 21-12-2026).
 */
function decisiveKnockoutWinner(result: any): "home" | "away" | null {
  if (!result) return null;
  const pens = result.penalties;
  if (pens && Number(pens.homeGoals) !== Number(pens.awayGoals)) {
    return Number(pens.homeGoals) > Number(pens.awayGoals) ? "home" : "away";
  }
  const totalHome = Number(result.homeGoals ?? 0) + Number(result.extraTime?.homeGoals ?? 0);
  const totalAway = Number(result.awayGoals ?? 0) + Number(result.extraTime?.awayGoals ?? 0);
  if (totalHome === totalAway) return null;
  return totalHome > totalAway ? "home" : "away";
}

/**
 * Registra el campeón de copa en cuanto la final está decidida. Antes
 * solo lo hacían el avance de días y autoDrawForeignCups: ganar la
 * final en la cabina y volver a la temporada dejaba la página de copa
 * sin campeón hasta avanzar un día (auditoría finales 21-12-2026).
 */
function recordCupChampionIfFinalDecided(save: SaveGame, lg: LeagueId) {
  if (!lg || save.cupChampion?.[lg]) return;
  const final = (save.cupFixtures?.[lg] ?? []).find(
    (f) => f.round === "Final" && !f.promotionPlayoff,
  );
  const winner = decisiveKnockoutWinner(final?.result);
  if (!final || !winner) return;
  save.cupChampion = {
    ...(save.cupChampion ?? {}),
    [lg]: winner === "home" ? final.homeId : final.awayId,
  };
}

// Helper to determine winner of a cup match (considering extra time and penalties)

function getCupMatchWinner(result: any): "home" | "away" {
  if (!result) return "home";

  // If penalties exist, they determine the winner

  if (result.penalties) {
    return result.penalties.homeGoals >= result.penalties.awayGoals ? "home" : "away";
  }

  // If extra time exists, use total score (regular + extra time)

  if (result.extraTime) {
    const totalHome = result.homeGoals + result.extraTime.homeGoals;

    const totalAway = result.awayGoals + result.extraTime.awayGoals;

    return totalHome >= totalAway ? "home" : "away";
  }

  // Regular time only

  return result.homeGoals >= result.awayGoals ? "home" : "away";
}

/**







 * Fix cup draws that were simulated before extra time/penalty logic was implemented







 * This function adds extra time and penalty data to cup matches that ended in draws







 */

function isPromotionPlayoffFixture(fixture: any): boolean {
  // Los playoffs viven en cupFixtures para reutilizar el calendario y el visor
  // de partidos, pero no son partidos de copa nacional y no deben migrarse
  // con la lógica de prórroga/penaltis de las copas.
  return (
    Boolean(fixture?.promotionPlayoff) || String(fixture?.id ?? "").startsWith("promotion-playoff:")
  );
}

/**
 * Listas de copa ya reparadas (salto largo): fixCupDraws escaneaba todas
 * las copas a diario. Una lista solo cambia creando otra (sorteo, resultado
 * o migración reemplazan la lista), así que identidad+longitud basta para
 * saltarla; la primera pasada de cada lista siempre es completa.
 */
const fixedCupLists = new WeakMap<object, number>();

export function fixCupDraws(save: SaveGame): SaveGame {
  const next: SaveGame = createFastMutationSnapshot(save);
  const seasonStartYear = getSeasonStartYear(save.season);

  let fixed = false;

  // Migrate old cup calendars. The current system aligns every country to a
  // shared set of round slots, so old fixture dates are no longer compatible.
  // Reset only cups whose existing fixture dates disagree with the new schedule.
  for (const lg of Object.keys(next.cupFixtures) as LeagueId[]) {
    const list = next.cupFixtures[lg];
    const country = LEAGUES[lg]?.country;
    if (!country) continue;

    const expectedSchedule = getGlobalCupScheduleForCountry(country, seasonStartYear);
    const expected = new Map(expectedSchedule.map((step) => [step.round, step.matchday]));
    const storedStructure = (next.cupFixtures as any)[`${lg}_structure`];
    const storedSchedule = Array.isArray(storedStructure?.schedule)
      ? storedStructure.schedule
      : null;

    const staleStructure =
      storedSchedule &&
      (storedSchedule.length !== expectedSchedule.length ||
        storedSchedule.some(
          (step: any) =>
            expected.get(step.round) !== undefined &&
            Number(step.matchday) !== expected.get(step.round),
        ));

    if (staleStructure) {
      // Keep progress from older saves but replace the schedule metadata with
      // the current synchronized calendar.
      const currentStructure = getCupStructureForCountry(country, seasonStartYear);
      (next.cupFixtures as any)[`${lg}_structure`] = {
        schedule: expectedSchedule,
        preliminaryTeams: currentStructure.preliminaryTeams,
        mainBracketSize: currentStructure.mainBracketSize,
      };
      fixed = true;
    }

    if (!Array.isArray(list) || list.length === 0) continue;
    if (fixedCupLists.get(list) === list.length && !staleStructure) continue;

    // Solo se crea la lista migrada si algo cambia de verdad: en el avance
    // diario las fechas ya son las canónicas y mapear todos los fixtures
    // de todas las copas (objetos nuevos) era trabajo tirado cada día.
    const dateByMatchday = new Map<number, string>();
    let migratedList: any[] | null = null;
    for (let i = 0; i < list.length; i++) {
      const f: any = list[i];
      // No mover los playoffs de ascenso/permanencia al calendario de copa.
      if (isPromotionPlayoffFixture(f)) continue;
      const expectedMatchday = expected.get(f.round);
      if (expectedMatchday === undefined) continue;
      let expectedDate = dateByMatchday.get(expectedMatchday);
      if (!expectedDate) {
        expectedDate = nationalCupDateForSeason(expectedMatchday, seasonStartYear);
        dateByMatchday.set(expectedMatchday, expectedDate);
      }
      if (
        Number(f.matchday) === expectedMatchday &&
        String(f.date ?? "").slice(0, 10) === expectedDate
      ) {
        continue;
      }
      migratedList ??= [...list];
      migratedList[i] = { ...f, matchday: expectedMatchday, date: expectedDate };
    }

    if (migratedList) {
      next.cupFixtures[lg] = migratedList;
      fixed = true;
    }
  }

  for (const lg of Object.keys(next.cupFixtures) as LeagueId[]) {
    const cupFixtures = next.cupFixtures[lg];

    if (!Array.isArray(cupFixtures)) continue;
    if (fixedCupLists.get(cupFixtures) === cupFixtures.length) continue;

    for (let i = 0; i < cupFixtures.length; i++) {
      const f = cupFixtures[i];

      // Los playoffs tienen su propio motor de ida/vuelta y no deben pasar
      // por la reparación heredada que simula prórrogas de copa al abrir Liga.
      if (isPromotionPlayoffFixture(f)) continue;
      if (!f?.result) continue;

      // Check if this is a draw without extra time/penalty data

      if (f.result.homeGoals === f.result.awayGoals && !f.result.extraTime && !f.result.penalties) {
        if (next.cupFixtures[lg] === save.cupFixtures[lg]) {
          next.cupFixtures[lg] = [...cupFixtures];
        }
        const mutableFixture = { ...next.cupFixtures[lg][i], result: { ...f.result } };
        next.cupFixtures[lg][i] = mutableFixture;
        const mutableResult = mutableFixture.result!;
        console.log(
          `[fixCupDraws] Fixing draw in fixture ${f.id}: ${f.homeId} ${f.result.homeGoals}-${f.result.awayGoals} ${f.awayId}`,
        );

        const home = teamById(f.homeId);

        const away = teamById(f.awayId);

        if (!home || !away) continue;

        // Fase M: getCachedCupStarters solo existía dentro de
        // simulateRemainingCupMatches; aquí era ReferenceError al reparar
        // un empate de copa. Misma llamada que hace aquella función.
        const cupStarters = (teamId: string, isHome: boolean) =>
          getStartersWithFormation(next, teamId, {
            fixture: {
              fixtureId: f.id,
              opponentId: isHome ? f.awayId : f.homeId,
              isHome,
              competition: "cup",
              europeanCompetition: (f as any).europeanCompetition,
              matchday: f.matchday,
              date: (f as any).date,
            },
          });
        const homeData = cupStarters(f.homeId, true);
        const awayData = cupStarters(f.awayId, false);
        const homeXI = homeData.players;
        const awayXI = awayData.players;

        // Simulate extra time with the additional legal substitution allowance.
        const homeBench = getCupSimulationBench(next, f.homeId, homeXI, "cup", (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined);
        const awayBench = getCupSimulationBench(next, f.awayId, awayXI, "cup", (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined);
        const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
          homeBench,
          awayBench,
          regularSubstitutions: f.result.substitutions ?? [],
          regularCards: f.result.cards ?? [],
          regularInjuries: f.result.injuries ?? [],
          homeFormation: (f.result as any).homeFormation,
          awayFormation: (f.result as any).awayFormation,
          competitionProfile: "cup",
          matchContext: matchContextForFixture(f, home, away),
        });
        mutableResult.substitutions = [
          ...(mutableResult.substitutions ?? []),
          ...(etResult.substitutions ?? []),
        ].sort((a, b) => a.minute - b.minute);
        mutableResult.extraTime = {
          homeGoals: etResult.homeGoals,
          awayGoals: etResult.awayGoals,
          events: etResult.events,
          substitutions: etResult.substitutions,
        };

        // Check if still tied after extra time

        const totalHome = mutableResult.homeGoals + etResult.homeGoals;

        const totalAway = mutableResult.awayGoals + etResult.awayGoals;

        if (totalHome === totalAway) {
          // Use the players who are actually still on the pitch after extra time.
          const finalHome = getActivePlayersAtMinute(
            homeXI,
            homeBench,
            mutableResult.substitutions ?? [],
            mutableResult.cards ?? [],
            "home",
            120,
            mutableResult.injuries ?? [],
          );
          const finalAway = getActivePlayersAtMinute(
            awayXI,
            awayBench,
            mutableResult.substitutions ?? [],
            mutableResult.cards ?? [],
            "away",
            120,
            mutableResult.injuries ?? [],
          );
          const penaltyResult = simulatePenaltyShootout(finalHome, finalAway, {
            injuries: mutableResult.injuries ?? [],
            homePenaltyTakerId: loadTactics(f.homeId).penaltyTakerId,
            awayPenaltyTakerId: loadTactics(f.awayId).penaltyTakerId,
          });

          mutableResult.penalties = {
            homeGoals: penaltyResult.homeGoals,

            awayGoals: penaltyResult.awayGoals,

            shootout: penaltyResult.shootout,
          };
        }

        fixed = true;
      }
    }
  }

  for (const lg of Object.keys(next.cupFixtures) as LeagueId[]) {
    const list = next.cupFixtures[lg];
    if (Array.isArray(list)) fixedCupLists.set(list, list.length);
  }
  if (fixed) {
    console.log("[fixCupDraws] Fixed cup draws in save");
  }

  // Avoid persisting a fresh shallow snapshot on every calendar mount when no
  // migration or cup-result repair was necessary.
  return fixed ? next : save;
}

export type SuspensionCompetition =
  "league" | "cup" | "ucl" | "uel" | "uecl" | "libertadores" | "sudamericana" | "afc";

export type Suspension = {
  playerId: string;

  playerName: string;

  /** Competition in which the suspension must be served. */
  competition: SuspensionCompetition;

  matchdaysRemaining: number; // Remaining matches in this competition
};

export type SaveGame = {
  version: 2;
  /** Save slot identifier used to retrieve this career's external history archives. */
  saveId?: string;

  myTeamId: string;

  myLeague: LeagueId;

  /** Nombre de mánager elegido al crear la carrera; fijo durante la partida. */
  managerName?: string;

  /** Último partido cuyas alertas de lesión/expulsión ya se han leído en Central. */
  matchAlertsReadFixtureId?: string;

  /** Claves `temporada::fixtureId` ya contabilizadas; ledger JSON-safe, reseteado en el rollover. */
  statsCommittedFixtureIds?: string[];

  season: string;

  /** Semilla persistida para calendarios/sorteos deterministas de esta carrera. */
  calendarSeed?: number;
  /** Global domestic calendar revision; upgrades pending dates while preserving played matches. */
  leagueCalendarVersion?: number;

  /** Coeficientes europeos de las últimas cinco temporadas, por asociación. */
  associationCoefficientHistory?: Array<{
    seasonStartYear: number;
    pointsByAssociation: Record<string, number>;
    scaleVersion?: number;
  }>;

  /** Plazas europeas preparadas al cierre de la temporada anterior. */
  europeanQualification?: import("@/lib/season/europeanQualification").EuropeanQualificationSnapshot;

  /** Club -> liga asignada en ESTA carrera. Ausente en guardados legacy = ligas estáticas. */
  teamLeagueOverrides?: Record<string, LeagueId>;

  /** Fecha actual persistida para reconstruir pantallas y continuar la carrera. */
  currentDate?: string;

  // league

  fixtures: Record<LeagueId, Fixture[]>;

  standings: Record<LeagueId, Standing[]>;

  currentMatchday: Record<LeagueId, number>;

  // lineups per team: ordered XI player ids (EA FC player IDs as strings)

  lineups: Record<string, string[]>;

  // formations per team

  formations: Record<string, string>;

  // convocados para el banquillo: como máximo 12 jugadores por equipo.
  // Los jugadores del roster que no estén aquí quedan como reservas.
  substitutes?: Record<string, string[]>;

  // player suspensions (red cards)

  suspensions: Record<string, Suspension[]>; // teamId -> suspensions

  // cups (per league)

  cupFixtures: Record<LeagueId, Fixture[]>;

  cupChampion: Record<LeagueId, string | null>;

  // cup draw pending state (for user's league only)

  cupDrawPending: { league: LeagueId; round: string; teams: string[] } | null;

  // Scheduled background league/cup simulations: { league, matchday, isCup, scheduledDate }

  pendingBackgroundSims: { league: LeagueId; matchday: number; isCup: boolean; date: string }[];

  // UCL (legacy flat fixtures — kept for backward compat)

  uclFixtures: Fixture[];

  uclChampion: string | null;

  /** Prize milestone keys already paid to the user's team (avoid duplicates). */
  uclPrizesAwarded?: string[];
  /** Ledger de ingresos no procedentes de fichajes, con IDs idempotentes por temporada. */
  financialIncomeLedger?: string[];

  // UCL Swiss format (new)

  ucl: import("@/data/ucl").UCLState | null;

  // UEFA Europa League / Conference League (same Swiss/bracket engine as UCL)
  uelFixtures: Fixture[];
  ueclFixtures: Fixture[];
  uelChampion: string | null;
  ueclChampion: string | null;
  uelPrizesAwarded?: string[];
  ueclPrizesAwarded?: string[];
  uel: import("@/data/ucl").UCLState | null;
  uecl: import("@/data/ucl").UCLState | null;

  // Copa Libertadores / Copa Sudamericana (opcionales: saves antiguos no los traen)
  libertadores?: SouthAmericanState | null;
  sudamericana?: SouthAmericanState | null;
  libertadoresFixtures?: Fixture[];
  sudamericanaFixtures?: Fixture[];
  libertadoresChampion?: string | null;
  sudamericanaChampion?: string | null;
  libertadoresPrizesAwarded?: string[];
  sudamericanaPrizesAwarded?: string[];
  southAmericanQualification?: {
    seasonStartYear: number;
    libertadores: string[];
    sudamericana: string[];
  };
  // AFC Champions League Elite (opcional: saves antiguos no lo traen)
  afc?: AfcState | null;
  afcFixtures?: Fixture[];
  afcChampion?: string | null;
  afcPrizesAwarded?: string[];
  afcQualification?: { seasonStartYear: number; participants: string[] };
  // Fase L: supercopas, Concacaf, Intercontinental y rondas clasificatorias europeas
  // (opcional: saves antiguos estrenan al rollover).
  faseL?: FaseLState | null;
  faseLQualification?: FaseLQualification;
  /** Estado de ceremonias de sorteo continentales/Concacaf/supercopa saudí. */
  drawCeremonies?: Record<string, import("@/lib/drawCeremonies").DrawCeremonyState>;

  /** Mensajería persistente y acotada del vestuario. */
  mailbox?: MailboxState;

  /** Fase L: directiva/prensa/entrenamientos. Ausente en saves antiguos. */
  // Vida del club retirada el 2026-12-31: un save antiguo puede traer
  // `clubLife`; se descarta al cargar y ya no se usa ni se guarda.
  clubLife?: unknown;

  /** Ventana de mercado para la que ya se recalcularon los roles automáticos. */
  squadRoleRecalculationKey?: string;

  /** Version of the appearance-counter repair already applied to this save. */
  appearanceStatsRepairVersion?: number;

  /** Noticias estructuradas de la carrera; opcional para partidas antiguas. */
  news?: import("@/lib/news/NewsEvents").NewsState;
  /** Hechos estructurados de cantera, compactos y reutilizables por Noticias/Buzón. */
  academyEvents?: import("@/lib/academy/academyTypes").AcademyPromotionEvent[];
  /** Negociaciones internas abiertas/recientes, opcional para compatibilidad con partidas antiguas. */
  internalContractNegotiations?: Record<string, unknown>;

  /** Seasons already committed by the rollover engine (idempotence ledger). */
  seasonRolloverLedger?: string[];
  /** Versioned, career-scoped ledger that prevents season income from being paid twice. */
  seasonEconomyVersion?: number;
  seasonEconomyLedger?: string[];
  /** Compact pointer only; full archives are stored separately in IndexedDB. */
  seasonHistoryIndex?: { count: number; latestSeason: string; updatedAt: string };
  /** History of retired players still relevant to this career (full archive per year is separate). */
  retiredPlayers?: Array<{
    playerId: string;
    playerName: string;
    age: number;
    ovr: number;
    lastClubId: string | null;
    season: string;
    retiredAt: string;
    reason: "age" | "age-and-injury" | "free-agent";
  }>;
  /** Events generated by the last rollover; UI presents and acknowledges them in a later phase. */
  seasonNotifications?: SeasonInboxNotice[];
  /** Players at the user's club whose contracts will expire at the end of the current campaign. */
  pendingUserContractRenewals?: Array<{
    playerId: string;
    playerName: string;
    yearsLeft: number;
    wage: number;
    expiresAt: string;
    season: string;
  }>;
  /** Historial de tablas paralelas F3 (promedios Paraguay / cociente México). */
  leagueParallelTables?: Record<string, ParallelHistoryState>;
};

const STORAGE_KEY = "fcsim:save:v2";
const STORAGE_KEY_MULTIPLE = "fcsim:saves:v2";

// Caché del objeto SaveGame activo. Evita volver a ejecutar JSON.parse sobre
// una carrera completa cada vez que una pantalla llama a loadSave().
let legacySaveKeyCleanupDone = false;

let parsedSaveCache: {
  saveId: string | null;
  save: SaveGame;
  raw: string | null;
  authoritative: boolean;
} | null = null;

// Guardado diferido: la UI recibe primero el estado en memoria y la
// compactación/serialización grande se ejecuta en un hueco de CPU posterior.
let pendingSaveForDisk: SaveGame | null = null;
let pendingSaveTimer: number | null = null;
let pendingSaveRevision = 0;

// Durante un salto de calendario las mutaciones siguen publicándose en la caché
// autoritativa; solo se difiere la serialización/IO. Se guarda un checkpoint
// cada ciertos días y siempre al terminar, para no serializar la carrera varias
// veces dentro de una misma fecha.
let saveBatchDepth = 0;
let saveBatchDaysSinceCheckpoint = 0;
let saveBatchCheckpointEveryDays = 7;
let saveBatchCheckpointSave: SaveGame | null = null;
// Checkpoint como JSON ya serializado: revertir lo parsea solo si hace
// falta; clonar en profundidad en cada checkpoint costaba ~0,5 s extra.
let saveBatchCheckpointRaw: string | null = null;

// ---------------------------------------------------------------------------
// Red de guardado (fase J, P1-4): aviso visible y persistente si el guardado
// falla o el save está corrupto. Es un banner DOM imperativo (sin depender
// de que una ruta concreta lo monte) con reintento y exportación/descarga
// del crudo. Antes el fallo era un `true` optimista silencioso.
// ---------------------------------------------------------------------------

const SAVE_ALERT_BANNER_ID = "fcsim-save-alert-banner";
let saveFailureListenersInstalled = false;

function removeSaveAlertBanner(): void {
  if (typeof document === "undefined") return;
  document.getElementById(SAVE_ALERT_BANNER_ID)?.remove();
}

function showSaveAlertBanner(input: {
  title: string;
  message: string;
  actions: Array<{ label: string; onClick: () => void }>;
}): void {
  if (typeof document === "undefined" || !document.body) return;
  removeSaveAlertBanner();
  const banner = document.createElement("div");
  banner.id = SAVE_ALERT_BANNER_ID;
  banner.setAttribute("role", "alert");
  banner.style.cssText =
    "position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:99999;" +
    "max-width:min(560px,calc(100vw - 24px));background:#450a0a;color:#fee2e2;" +
    "border:1px solid #ef4444;border-radius:12px;padding:12px 14px;" +
    "box-shadow:0 12px 40px rgba(0,0,0,.55);font-family:inherit;font-size:13px;line-height:1.45";
  const title = document.createElement("div");
  title.textContent = input.title;
  title.style.cssText = "font-weight:800;margin-bottom:4px";
  const message = document.createElement("div");
  message.textContent = input.message;
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px";
  for (const action of input.actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.style.cssText =
      "background:#7f1d1d;color:#fff;border:1px solid #f87171;border-radius:8px;" +
      "padding:6px 12px;font-weight:700;cursor:pointer;font-size:13px";
    button.addEventListener("click", action.onClick);
    row.appendChild(button);
  }
  banner.append(title, message, row);
  document.body.appendChild(banner);
}

function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exporta la partida activa como red de seguridad desde el banner. */
async function exportActiveSaveFromBanner(): Promise<void> {
  try {
    const activeId = getCurrentSaveId();
    const [{ exportSaveToFile }, { loadAllSaves }] = await Promise.all([
      import("./saveTransfer"),
      import("./savedGames"),
    ]);
    const meta = activeId ? loadAllSaves().find((save) => save.id === activeId) : undefined;
    if (meta) {
      await exportSaveToFile(meta);
      return;
    }
    const current = parsedSaveCache?.save;
    if (current) downloadTextFile("modo-carrera-partida.json", JSON.stringify(current));
  } catch (error) {
    console.error("[store] no se pudo exportar desde el banner de fallo:", error);
  }
}

/** Banner persistente de fallo de guardado, con reintento y exportación. */
export function notifySaveWriteFailure(reason?: string): void {
  showSaveAlertBanner({
    title: "⚠️ No se ha podido guardar tu partida",
    message:
      "El navegador ha rechazado la escritura (sin espacio o almacenamiento bloqueado). " +
      "Tu carrera sigue en memoria: no cierres la pestaña. Reintenta el guardado o exporta una copia JSON." +
      (reason ? ` (${reason})` : ""),
    actions: [
      {
        label: "Reintentar guardado",
        onClick: () => {
          const syncOk = flushPendingSaveNow();
          void flushSaveStorage().then((ok) => {
            if (ok && syncOk) removeSaveAlertBanner();
          });
        },
      },
      { label: "Exportar partida (JSON)", onClick: () => void exportActiveSaveFromBanner() },
      { label: "Cerrar aviso", onClick: removeSaveAlertBanner },
    ],
  });
}

/**
 * Save corrupto al cargar: cuarentena del crudo (la ranura original NO se
 * borra ni se sobrescribe) + aviso visible con descarga del JSON crudo.
 */
const corruptSaveNotifiedThisSession = new Set<string>();

export function notifyCorruptSave(saveKey: string, raw: string, reason: string): string | null {
  const quarantineKey = quarantineSaveRaw(saveKey, raw);
  // loadSave se llama desde el render de muchas pantallas: avisar una vez
  // por ranura/crudo y sesión, o el banner reaparecería sin poder cerrarse.
  const fingerprint = `${saveKey}:${raw.length}:${raw.slice(0, 64)}`;
  if (corruptSaveNotifiedThisSession.has(fingerprint)) return quarantineKey;
  corruptSaveNotifiedThisSession.add(fingerprint);
  showSaveAlertBanner({
    title: "⚠️ Una partida guardada está dañada",
    message:
      `No se ha podido leer (${reason}). No se ha borrado nada: el archivo original sigue en su ranura` +
      (quarantineKey ? " y se ha guardado una copia en cuarentena." : ".") +
      " Puedes descargar el JSON crudo para intentar recuperarlo.",
    actions: [
      {
        label: "Descargar JSON crudo",
        onClick: () => downloadTextFile("modo-carrera-partida-corrupta.json", raw),
      },
      { label: "Cerrar aviso", onClick: removeSaveAlertBanner },
    ],
  });
  return quarantineKey;
}

/** Escucha los fallos asíncronos de IndexedDB y los convierte en banner. */
function installSaveFailureBanner(): void {
  if (typeof window === "undefined" || saveFailureListenersInstalled) return;
  saveFailureListenersInstalled = true;
  window.addEventListener(SAVE_WRITE_FAILED_EVENT, (event) => {
    const detail = (event as CustomEvent<{ reason?: string }>).detail;
    notifySaveWriteFailure(detail?.reason);
  });
  window.addEventListener(SAVE_WRITE_OK_EVENT, () => removeSaveAlertBanner());
}
installSaveFailureBanner();

export type SavedGameMeta = {
  id: string;
  teamId: string;
  teamName: string;
  teamColor: string;
  league: string;
  season: string;
  createdAt: string;
  lastPlayed: string;
};

// Dynamically get all league IDs from the LEAGUES object (supports all 45+ leagues)

export const ALL_LEAGUES: LeagueId[] = Object.keys(LEAGUES) as LeagueId[];

type LegacySave = SaveGame & { players?: Record<string, Player> };

const APPEARANCE_STATS_REPAIR_VERSION = 1;

type AppearanceCompetition = "league" | "cup" | "ucl" | "uel" | "uecl";

function appearanceCompetitionOfFixture(fixture: Fixture): AppearanceCompetition {
  if (fixture.europeanCompetition === "uel") return "uel";
  if (fixture.europeanCompetition === "uecl") return "uecl";
  if (fixture.europeanCompetition === "ucl") return "ucl";
  if (fixture.competition === "cup") return "cup";
  if (fixture.competition === "ucl") return "ucl";
  return "league";
}

function participantIdsFromResult(result: any): string[] {
  if (!result) return [];
  const ids = new Set<string>();
  const addPlayers = (list: any) => {
    if (!Array.isArray(list)) return;
    for (const p of list) {
      const id = typeof p === "string" ? p : (p?.id ?? p?.playerId);
      if (id != null && String(id)) ids.add(String(id));
    }
  };

  for (const rating of result.ratings ?? []) {
    if (rating?.playerId != null) ids.add(String(rating.playerId));
  }
  addPlayers(result.homeStartingLineup);
  addPlayers(result.awayStartingLineup);
  // Older saves used homeLineup/awayLineup for the full participant set.
  addPlayers(result.homeLineup);
  addPlayers(result.awayLineup);
  addPlayers(result.homeFinalLineup);
  addPlayers(result.awayFinalLineup);

  for (const sub of result.substitutions ?? []) {
    if (sub?.playerInId != null) ids.add(String(sub.playerInId));
    if (sub?.playerOutId != null) ids.add(String(sub.playerOutId));
  }
  for (const sub of result.extraTime?.substitutions ?? []) {
    if (sub?.playerInId != null) ids.add(String(sub.playerInId));
    if (sub?.playerOutId != null) ids.add(String(sub.playerOutId));
  }

  return [...ids];
}

function dedupeFixtureList(list: Fixture[]): { list: Fixture[]; changed: boolean } {
  // cupFixtures también guarda claves `${liga}_structure` (objeto, no
  // lista): un save antiguo al que la migración le acaba de crear las
  // copas explotaba aquí y loadSave devolvía null como si estuviera roto.
  if (!Array.isArray(list)) return { list, changed: false };
  const seen = new Map<string, Fixture>();
  let changed = false;
  for (const fixture of list) {
    if (!fixture?.id) continue;
    const previous = seen.get(fixture.id);
    if (!previous) {
      seen.set(fixture.id, fixture);
      continue;
    }
    changed = true;
    // Prefer the version that already has a result. If both do, keep the one
    // carrying the richer/latest result payload.
    if (!previous.result && fixture.result) seen.set(fixture.id, fixture);
  }
  return { list: [...seen.values()], changed };
}

function dedupeAllFixtureCollections(save: SaveGame): boolean {
  let changed = false;
  for (const league of Object.keys(save.fixtures ?? {}) as LeagueId[]) {
    const result = dedupeFixtureList(save.fixtures[league] ?? []);
    if (result.changed) {
      save.fixtures[league] = result.list;
      changed = true;
    }
  }
  for (const league of Object.keys(save.cupFixtures ?? {}) as LeagueId[]) {
    const result = dedupeFixtureList(save.cupFixtures[league] ?? []);
    if (result.changed) {
      save.cupFixtures[league] = result.list;
      changed = true;
    }
  }
  for (const key of ["uclFixtures", "uelFixtures", "ueclFixtures"] as const) {
    const result = dedupeFixtureList((save[key] ?? []) as Fixture[]);
    if (result.changed) {
      save[key] = result.list as any;
      changed = true;
    }
  }
  return changed;
}

function rebuildAppearanceCountersFromFixtures(save: SaveGame): boolean {
  const store = usePlayersStore.getState();
  const counters = new Map<string, Record<AppearanceCompetition, Set<string>>>();
  const allPlayerIds = new Set(Object.keys(store.stats ?? {}));

  const ensure = (playerId: string) => {
    let current = counters.get(playerId);
    if (!current) {
      current = {
        league: new Set<string>(),
        cup: new Set<string>(),
        ucl: new Set<string>(),
        uel: new Set<string>(),
        uecl: new Set<string>(),
      };
      counters.set(playerId, current);
    }
    return current;
  };

  const visitFixture = (fixture: Fixture) => {
    if (
      !fixture?.result?.events &&
      !fixture?.result?.ratings &&
      !fixture?.result?.homeStartingLineup &&
      !fixture?.result?.homeLineup
    ) {
      return;
    }
    if (!fixture.result) return;
    const competition = appearanceCompetitionOfFixture(fixture);
    const participantIds = participantIdsFromResult(fixture.result);
    for (const playerId of participantIds) {
      allPlayerIds.add(playerId);
      ensure(playerId)[competition].add(fixture.id);
    }
  };

  for (const list of Object.values(save.fixtures ?? {})) {
    for (const fixture of list ?? []) visitFixture(fixture);
  }
  for (const list of Object.values(save.cupFixtures ?? {})) {
    for (const fixture of list ?? []) visitFixture(fixture);
  }
  for (const fixture of save.uclFixtures ?? []) visitFixture(fixture);
  for (const fixture of save.uelFixtures ?? []) visitFixture(fixture);
  for (const fixture of save.ueclFixtures ?? []) visitFixture(fixture);

  const currentStats = store.stats ?? {};
  const nextStats: Record<string, any> = { ...currentStats };
  let changed = false;

  for (const playerId of allPlayerIds) {
    const existing = currentStats[playerId];
    if (!existing) continue;
    const c = counters.get(playerId) ?? {
      league: new Set<string>(),
      cup: new Set<string>(),
      ucl: new Set<string>(),
      uel: new Set<string>(),
      uecl: new Set<string>(),
    };
    const leagueAppearances = c.league.size;
    const cupAppearances = c.cup.size;
    const uclAppearances = c.ucl.size;
    const uelAppearances = c.uel.size;
    const ueclAppearances = c.uecl.size;
    const totalAppearances =
      leagueAppearances + cupAppearances + uclAppearances + uelAppearances + ueclAppearances;

    const dynamic = existing.dynamicStats
      ? { ...existing.dynamicStats, seasonAppearances: totalAppearances }
      : existing.dynamicStats;

    if (
      existing.appearances !== totalAppearances ||
      existing.cupAppearances !== cupAppearances ||
      existing.uclAppearances !== uclAppearances ||
      existing.uelAppearances !== uelAppearances ||
      existing.ueclAppearances !== ueclAppearances ||
      (dynamic && dynamic !== existing.dynamicStats)
    ) {
      nextStats[playerId] = {
        ...existing,
        appearances: totalAppearances,
        cupAppearances,
        uclAppearances,
        uelAppearances,
        ueclAppearances,
        ...(dynamic ? { dynamicStats: dynamic } : {}),
      };
      changed = true;
    }
  }

  if (changed) usePlayersStore.setState({ stats: nextStats });
  return changed;
}

const SQUAD_ROLE_ALGORITHM_VERSION = 4;
const SQUAD_ROLE_ASSIGNMENT_KEY = `stable:v${SQUAD_ROLE_ALGORITHM_VERSION}`;

/**
 * Asigna roles únicamente a jugadores que aún no tienen uno, salvo la única
 * migración del algoritmo v3 al v4. Después de esa migración, los roles quedan
 * fijados durante toda la carrera: un cambio de fecha, temporada, media,
 * alineación o mercado no puede alterar el rol de un jugador ya asignado.
 * Las renovaciones siguen pudiendo cambiarlo porque escriben explícitamente
 * squadRole y squadRoleIsNegotiated desde renewPlayerContract.
 */
export function recalculateUserSquadRoles(
  save: SaveGame,
  _force = false,
  deferStoreUpdate = false,
): SaveGame {
  const store = usePlayersStore.getState();
  const squad = store.getSimSquad(save.myTeamId);
  if (squad.length === 0) return save;

  const stats = { ...(store.stats ?? {}) };
  const rolesComplete = squad.every((player) => Boolean(stats[player.id]?.squadRole));
  const isLegacyAlgorithm =
    Boolean(save.squadRoleRecalculationKey) &&
    save.squadRoleRecalculationKey !== SQUAD_ROLE_ASSIGNMENT_KEY;

  if (save.squadRoleRecalculationKey === SQUAD_ROLE_ASSIGNMENT_KEY && rolesComplete) {
    hydrateMailboxWantsOutOverrides(stats);
    return save;
  }

  const typicalXIIds = new Set((save.lineups?.[save.myTeamId] ?? []).slice(0, 11));
  const negotiated = new Map<string, import("@/lib/transfers/types").SquadRole>();
  for (const player of squad) {
    const current = stats[player.id];
    if (current?.squadRoleIsNegotiated && current.squadRole)
      negotiated.set(player.id, current.squadRole);
  }
  const roles = assignSquadRoles(squad, typicalXIIds, negotiated);
  let changed = false;
  const nextStats = { ...stats };
  for (const player of squad) {
    const previous = nextStats[player.id] ?? defaultStats();
    const role = roles[player.id];
    // El algoritmo previo recalculaba a todos en cada ventana/temporada. Se
    // reconstruyen una sola vez los roles de carreras antiguas (v3); fuera de
    // esa migración, solo reciben rol los fichajes/promociones sin clasificación.
    const mayInitialize = isLegacyAlgorithm || !previous.squadRole;
    if (mayInitialize && role && previous.squadRole !== role) {
      nextStats[player.id] = { ...previous, squadRole: role };
      changed = true;
    }
  }
  hydrateMailboxWantsOutOverrides(nextStats);
  if (changed) {
    if (deferStoreUpdate && typeof window !== "undefined") {
      // loadSave() también se ejecuta durante render. Publicamos los campos
      // después del render y fusionamos contra el estado más reciente.
      const roleUpdates = new Map(
        squad.map((player) => [player.id, nextStats[player.id]?.squadRole] as const),
      );
      window.setTimeout(() => {
        const latestStore = usePlayersStore.getState();
        if (latestStore.myTeamId !== save.myTeamId) return;
        const latest = latestStore.stats ?? {};
        let merged: Record<string, any> | null = null;
        for (const [playerId, role] of roleUpdates) {
          if (!role) continue;
          const latestStats = latest[playerId];
          const shouldUpdate = isLegacyAlgorithm
            ? !latestStats?.squadRoleIsNegotiated
            : !latestStats?.squadRole;
          if (!shouldUpdate || latestStats?.squadRole === role) continue;
          merged ??= { ...latest };
          merged[playerId] = { ...(latest[playerId] ?? defaultStats()), squadRole: role };
        }
        if (merged) usePlayersStore.setState({ stats: merged });
      }, 0);
    } else {
      usePlayersStore.setState({ stats: nextStats });
    }
  }
  return { ...save, squadRoleRecalculationKey: SQUAD_ROLE_ASSIGNMENT_KEY };
}

export function initializeUserSquadRoles(save: SaveGame): SaveGame {
  // En una carrera nueva asigna los roles que faltan; al cargar una existente
  // conserva los ya pactados/asignados y solo migra carreras con algoritmo v3.
  return recalculateUserSquadRoles(save, false);
}


// Rivalidades que crecen con los años: registro derivado de los archivos
// de temporada del save activo (sin guardar nada nuevo). Se refresca con
// la misma cadencia que los overrides de liga; si no cambió la clave
// (save+temporada+índice de historial) no cuesta nada, también en salto.
function syncDynamicRivalries(save: SaveGame | null | undefined): void {
  if (!save) {
    refreshDynamicRivalries(null, null);
    return;
  }
  refreshDynamicRivalries(save.saveId, save.season, save.seasonHistoryIndex ?? null);
}

/**
 * Deja en la partida la liga real de cada club: conserva los descensos a
 * divisiones no jugables y recupera los que se perdieron en cargas antiguas.
 * Devuelve true si ha cambiado algo.
 */
export function repairLeagueAssignments(
  save: Pick<SaveGame, "standings" | "teamLeagueOverrides">,
): boolean {
  const stored: unknown = save.teamLeagueOverrides;
  const valid = stored && typeof stored === "object" && !Array.isArray(stored);
  const before = (valid ? stored : {}) as Record<string, LeagueId>;
  const after: Record<string, LeagueId> = normalizeLeagueAssignments({
    overrides: before,
    standings: save.standings,
    clubs: getAllTeams({ teamLeagueOverrides: {} }),
    leagues: LEAGUES,
  });
  const ids = Object.keys(after);
  if (
    valid &&
    ids.length === Object.keys(before).length &&
    ids.every((id) => before[id] === after[id])
  )
    return false;
  save.teamLeagueOverrides = after;
  return true;
}

export function loadSave(): SaveGame | null {
  recordCalendarJumpCounter("loadSave.calls");
  return measureCalendarJumpPhase("loadSave.total", loadSaveImpl);
}

function loadSaveImpl(): SaveGame | null {
  if (typeof window === "undefined") return null;

  // Para la cuarentena si el JSON está corrupto: el crudo y su clave deben
  // sobrevivir al catch (la ranura original nunca se borra).
  let rawForQuarantine: string | null = null;
  let saveKeyForQuarantine = "";
  try {
    const activeId = getCurrentSaveId();
    // Después de un guardado la memoria es la fuente de verdad inmediata.
    // Esto hace que volver a /season no dependa de leer/parsear la partida.
    if (parsedSaveCache?.saveId === activeId && parsedSaveCache.authoritative) {
      if (activeId) parsedSaveCache.save.saveId = activeId;
      stripLegacySettings(parsedSaveCache.save as Record<string, unknown>);
      setActiveTeamLeagueOverrides(parsedSaveCache.save.teamLeagueOverrides);
      syncDynamicRivalries(parsedSaveCache.save);
      return parsedSaveCache.save;
    }

    // La clave v1 es obsoleta. Antes se intentaba borrarla en CADA loadSave(),
    // incluso cuando la caché ya podía responder; en saltos largos sumaba I/O
    // síncrono repetido sin aportar nada. Limpiarla una sola vez por sesión.
    if (!legacySaveKeyCleanupDone) {
      localStorage.removeItem("fcsim:save:v1");
      legacySaveKeyCleanupDone = true;
    }

    const saveKey = activeId ? `${STORAGE_KEY}:${activeId}` : STORAGE_KEY;
    saveKeyForQuarantine = saveKey;
    const raw = getSaveItem(saveKey);
    rawForQuarantine = raw;
    if (!raw) {
      parsedSaveCache = null;
      setActiveTeamLeagueOverrides(undefined);
      syncDynamicRivalries(null);
      return null;
    }

    if (parsedSaveCache?.saveId === activeId && parsedSaveCache.raw === raw) {
      if (activeId) parsedSaveCache.save.saveId = activeId;
      stripLegacySettings(parsedSaveCache.save as Record<string, unknown>);
      setActiveTeamLeagueOverrides(parsedSaveCache.save.teamLeagueOverrides);
      syncDynamicRivalries(parsedSaveCache.save);
      return parsedSaveCache.save;
    }

    const parsed = measureCalendarJumpPhase(
      "loadSave.JSON.parse",
      () => JSON.parse(raw) as LegacySave,
    );
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      typeof (parsed as any).myTeamId !== "string" ||
      !(parsed as any).myTeamId
    ) {
      // Corrupto: aviso + cuarentena, la partida no desaparece en silencio.
      notifyCorruptSave(saveKey, raw, "la ranura no contiene una partida válida");
      parsedSaveCache = null;
      setActiveTeamLeagueOverrides(undefined);
      syncDynamicRivalries(null);
      return null;
    }
    if (activeId) (parsed as any).saveId = activeId;
    if (parsed.version !== 2) {
      notifyCorruptSave(
        saveKey,
        raw,
        `versión de guardado no compatible (${String(parsed.version)})`,
      );
      parsedSaveCache = null;
      setActiveTeamLeagueOverrides(undefined);
      syncDynamicRivalries(null);
      return null;
    }

    // `loadSave()` is used from render/effect paths very frequently. It must
    // not serialize and rewrite the whole career on every read: that made
    // buttons such as “Volver a la temporada” spend most of their time in
    // JSON serialization instead of in the actual match simulation. Only
    // persist when this read really performed a migration.
    let needsMigrationSave = false;
    // Sin Ajustes/Tutorial: se conserva solo el nombre de mánager y se
    // descarta cualquier dificultad guardada por versiones anteriores.
    if (stripLegacySettings(parsed as Record<string, unknown>)) needsMigrationSave = true;
    // New idempotency ledger is optional in the public save format so older
    // careers remain readable. Persist its empty initial value through the
    // existing migration-save mechanism.
    {
      // Ledger segmentado por temporada: descartar claves de temporadas
      // anteriores y legacy sin temporada que no correspondan a un partido
      // ya jugado de esta temporada (contaminación que bloqueaba stats).
      const playedFixtureIds = new Set<string>();
      const collectPlayed = (list: unknown) => {
        if (!Array.isArray(list)) return;
        for (const fixture of list) {
          if (fixture?.result && typeof fixture.id === "string") playedFixtureIds.add(fixture.id);
        }
      };
      for (const list of Object.values((parsed as any).fixtures ?? {})) collectPlayed(list);
      for (const list of Object.values((parsed as any).cupFixtures ?? {})) collectPlayed(list);
      collectPlayed((parsed as any).uclFixtures);
      collectPlayed((parsed as any).uelFixtures);
      collectPlayed((parsed as any).ueclFixtures);
      collectPlayed((parsed as any).libertadoresFixtures);
      collectPlayed((parsed as any).sudamericanaFixtures);
      collectPlayed((parsed as any).afcFixtures);
      const normalizedLedger = normalizeStatsLedger(
        (parsed as any).statsCommittedFixtureIds,
        (parsed as any).season,
        playedFixtureIds,
      );
      const previousLedger = (parsed as any).statsCommittedFixtureIds;
      if (
        !Array.isArray(previousLedger) ||
        previousLedger.length !== normalizedLedger.length ||
        previousLedger.some((entry: unknown, index: number) => entry !== normalizedLedger[index])
      ) {
        (parsed as any).statsCommittedFixtureIds = normalizedLedger;
        needsMigrationSave = true;
      }
    }

    // Mutable divisions belong to the save, never to the shared Team registry.
    // Legacy saves simply start with no overrides and keep their existing tables.
    if (repairLeagueAssignments(parsed as SaveGame)) needsMigrationSave = true;

    // Set the active read context before initializing any player/market helpers
    // below. Switching careers must not make migration resolve clubs using the
    // previous career's promotions or relegations.
    setActiveTeamLeagueOverrides(parsed.teamLeagueOverrides);
    syncDynamicRivalries(parsed as SaveGame);

    // MIGRACIÓN acceso europeo: siembra el historial quinquenal y, si el
    // snapshot de plazas es antiguo y la previa aún no se jugó, lo
    // recalcula con el acceso real (snapshot + Fase L + sorteos +
    // calendario) antes de que las migraciones de calendario usen los
    // pools europeos. Si la previa ya se jugó, termina como empezó.
    try {
      if (migrateEuropeanAccessInSave(parsed as SaveGame)) needsMigrationSave = true;
    } catch (error) {
      console.warn("[acceso-europeo] Migración no aplicada; la partida sigue:", error);
    }
    // MIGRACIÓN cronología de sorteos: previas adelantadas antes del
    // sorteo de fase liga y sorteo prematuro deshecho si aún no se jugó.
    try {
      if (migrateDrawChronologyInSave(parsed as SaveGame)) needsMigrationSave = true;
    } catch (error) {
      console.warn("[cronologia-sorteos] Migración no aplicada; la partida sigue:", error);
    }

    if (!Array.isArray(parsed.financialIncomeLedger)) {
      parsed.financialIncomeLedger = [];
      needsMigrationSave = true;
    }
    if (!Array.isArray(parsed.seasonRolloverLedger)) {
      parsed.seasonRolloverLedger = [];
      needsMigrationSave = true;
    }
    const economyMigration = migrateSeasonEconomyFields(parsed as any);
    Object.assign(parsed, economyMigration.save);
    if (economyMigration.changed) needsMigrationSave = true;
    if (!Array.isArray(parsed.retiredPlayers)) {
      parsed.retiredPlayers = [];
      needsMigrationSave = true;
    }
    if (!Array.isArray(parsed.seasonNotifications)) {
      parsed.seasonNotifications = [];
      needsMigrationSave = true;
    } else {
      const cleanedSeasonNotifications = removeHatTrickInboxNotifications(
        parsed.seasonNotifications as any[],
      );
      if (cleanedSeasonNotifications.length !== parsed.seasonNotifications.length) {
        parsed.seasonNotifications = cleanedSeasonNotifications as any;
        needsMigrationSave = true;
      }
    }
    if (!Array.isArray(parsed.pendingUserContractRenewals)) {
      parsed.pendingUserContractRenewals = [];
      needsMigrationSave = true;
    }

    // Persist a career-scoped random seed. New careers use it from matchday 1;
    // legacy saves get a stable seed without reordering already-created fixtures.
    if (!Number.isSafeInteger(parsed.calendarSeed) || Number(parsed.calendarSeed) < 0) {
      parsed.calendarSeed = deriveCareerCalendarSeed(
        String(parsed.myTeamId ?? "legacy-career"),
        getSeasonStartYear(parsed.season),
      );
      needsMigrationSave = true;
    }

    // Backward compatibility for careers created before these collections
    // became mandatory. Without this, opening /match could crash while the
    // CPU lineup/formation preview is being built.
    if (parsed.formations == null) {
      parsed.formations = {};
      needsMigrationSave = true;
    }
    if (parsed.substitutes == null) {
      parsed.substitutes = {};
      needsMigrationSave = true;
    }
    if (parsed.suspensions == null) {
      parsed.suspensions = {};
      needsMigrationSave = true;
    }
    if (parsed.lineups == null) {
      parsed.lineups = {};
      needsMigrationSave = true;
    }
    if (
      parsed.fixtures == null ||
      typeof parsed.fixtures !== "object" ||
      Array.isArray(parsed.fixtures)
    ) {
      parsed.fixtures = {};
      needsMigrationSave = true;
    }
    if (
      parsed.standings == null ||
      typeof parsed.standings !== "object" ||
      Array.isArray(parsed.standings)
    ) {
      parsed.standings = {};
      needsMigrationSave = true;
    }
    if (
      parsed.currentMatchday == null ||
      typeof parsed.currentMatchday !== "object" ||
      Array.isArray(parsed.currentMatchday)
    ) {
      parsed.currentMatchday = {};
      needsMigrationSave = true;
    }
    if (
      parsed.cupFixtures == null ||
      typeof parsed.cupFixtures !== "object" ||
      Array.isArray(parsed.cupFixtures)
    ) {
      parsed.cupFixtures = {};
      needsMigrationSave = true;
    }
    if (
      parsed.cupChampion == null ||
      typeof parsed.cupChampion !== "object" ||
      Array.isArray(parsed.cupChampion)
    ) {
      parsed.cupChampion = {};
      needsMigrationSave = true;
    }

    // MIGRATION: register leagues newly normalized from legacy source-data labels
    // (Scottish Premiership / Ekstraklasa). A mid-season save does not receive
    // retroactive unplayed fixtures: these leagues start with an empty campaign
    // state and get a full calendar during the next season rollover.
    const migrationSeasonYear = getSeasonStartYear(parsed.season);
    const currentDate = typeof parsed.currentDate === "string" ? parsed.currentDate : null;
    const campaignAlreadyUnderway = Boolean(
      currentDate &&
      currentDate >= `${migrationSeasonYear}-07-01` &&
      currentDate < `${migrationSeasonYear + 1}-07-01` &&
      currentDate > `${migrationSeasonYear}-07-01`,
    );
    const newlyRegisteredLeagueIds = new Set(["ekstraklasa", "scottish"]);
    for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
      if (!Array.isArray(parsed.fixtures[leagueId])) {
        parsed.fixtures[leagueId] =
          campaignAlreadyUnderway && newlyRegisteredLeagueIds.has(String(leagueId))
            ? []
            : generateLeagueFixtures(leagueId, {
                seasonStartYear: migrationSeasonYear,
                seed: parsed.calendarSeed,
                teamLeagueOverrides: parsed.teamLeagueOverrides,
              });
        needsMigrationSave = true;
      }
      if (!Array.isArray(parsed.standings[leagueId])) {
        parsed.standings[leagueId] = emptyStandings(leagueId, {
          teamLeagueOverrides: parsed.teamLeagueOverrides,
        });
        needsMigrationSave = true;
      }
      if (!Number.isFinite(parsed.currentMatchday[leagueId])) {
        parsed.currentMatchday[leagueId] = 1;
        needsMigrationSave = true;
      }
    }
    // Earlier saves persisted real dates only for the user's division. Give
    // every other domestic league the same season-wide calendar once, while
    // preserving all existing fixture dates and match results.
    const migratedEuropeanTeamIds = [
      ...new Set([
        ...getEuropeanParticipantsForSave(parsed as any, "ucl"),
        ...getEuropeanParticipantsForSave(parsed as any, "uel"),
        ...getEuropeanParticipantsForSave(parsed as any, "uecl"),
      ]),
    ];
    for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
      const leagueFixtures = parsed.fixtures?.[leagueId];
      if (!Array.isArray(leagueFixtures) || leagueFixtures.length === 0) continue;
      if (
        !leagueFixtures.some(
          (fixture: any) => !/^\d{4}-\d{2}-\d{2}$/.test(String(fixture?.date ?? "")),
        )
      )
        continue;
      const context = { teamLeagueOverrides: parsed.teamLeagueOverrides ?? {} };
      const protectedDates = getLeagueCupProtectedDates(leagueId, migrationSeasonYear, context);
      const dateMap = assignFixtureDates(leagueFixtures, protectedDates, {
        seasonStartYear: migrationSeasonYear,
        seed: Number(parsed.calendarSeed) || 1,
        teamLeagueOverrides: parsed.teamLeagueOverrides,
        europeanTeamIds: migratedEuropeanTeamIds,
        plannedTotalRounds:
          leagueFixtures.some((fixture: any) => fixture?.phaseId) &&
          (leagueId !== "mls" || hasMlsFixtures(leagueFixtures))
            ? getPlannedLeagueTotalRounds(
                leagueId,
                new Set(leagueFixtures.flatMap((fixture: any) => [fixture.homeId, fixture.awayId]))
                  .size,
              )
            : undefined,
      });
      parsed.fixtures[leagueId] = leagueFixtures.map((fixture: any) =>
        fixture.date ? fixture : { ...fixture, date: dateMap.get(fixture.id) },
      );
      needsMigrationSave = true;
    }

    // CALENDAR MIGRATION: v2 aligns regular domestic leagues with the first-Saturday-
    // of-June UCL final. Re-slot only pending matches; played dates/results remain
    // fixed reservations. This also upgrades v4/v5 saves whose secondary leagues
    // already had dates but still used the previous season-end deadline.
    if (Number((parsed as any).leagueCalendarVersion ?? 0) < 2) {
      for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
        const leagueFixtures = parsed.fixtures?.[leagueId];
        if (
          !Array.isArray(leagueFixtures) ||
          leagueFixtures.length === 0 ||
          !leagueFixtures.some((fixture: any) => !fixture?.result)
        )
          continue;
        const context = { teamLeagueOverrides: parsed.teamLeagueOverrides ?? {} };
        const protectedDates = getLeagueCupProtectedDates(leagueId, migrationSeasonYear, context);
        const scheduleFixtures = leagueFixtures.map((fixture: any) => ({
          id: fixture.id,
          date: fixture.date,
          homeTeam: fixture.homeId,
          awayTeam: fixture.awayId,
          isPlayed: Boolean(fixture.result),
          homeScore: fixture.result?.homeGoals ?? null,
          awayScore: fixture.result?.awayGoals ?? null,
          competition: "Liga" as const,
          matchday: fixture.matchday,
        }));
        try {
          const migratedSchedule = rescheduleLeagueAroundSpecialFixtures(
            scheduleFixtures,
            protectedDates,
            {
              seasonStartYear: migrationSeasonYear,
              seed: Number(parsed.calendarSeed) || 1,
              teamLeagueOverrides: parsed.teamLeagueOverrides,
              europeanTeamIds: migratedEuropeanTeamIds,
              notBeforeDate: currentDate ?? undefined,
              plannedTotalRounds:
                leagueFixtures.some((fixture: any) => fixture?.phaseId) &&
                (leagueId !== "mls" || hasMlsFixtures(leagueFixtures))
                  ? getPlannedLeagueTotalRounds(
                      leagueId,
                      new Set(
                        leagueFixtures.flatMap((fixture: any) => [fixture.homeId, fixture.awayId]),
                      ).size,
                    )
                  : undefined,
            },
          );
          const datesById = new Map(migratedSchedule.map((fixture) => [fixture.id, fixture.date]));
          parsed.fixtures[leagueId] = leagueFixtures.map((fixture: any) =>
            fixture.result
              ? fixture
              : { ...fixture, date: datesById.get(fixture.id) ?? fixture.date },
          );
          needsMigrationSave = true;
        } catch (error) {
          // A career loaded after its old schedule's deadline may have no legal
          // room to move all remaining games. Keep it playable instead of
          // breaking loadSave; new seasons use the strict calendar from day one.
          console.warn(
            `[calendar-migration] No se pudo reubicar ${leagueId}; se conservan las fechas pendientes.`,
            error,
          );
        }
      }
      (parsed as any).leagueCalendarVersion = 2;
      needsMigrationSave = true;
    }

    // CALENDAR MIGRATION v3 (cambios 16-12): las ligas de fondo no
    // reservaban los jueves de Europa/Conference ni las supercopas, así
    // que un club podía jugar jueves europeo y sábado de liga (1 día
    // libre). Reubicar solo pendientes alrededor de todas las reservas;
    // jugados intactos. Si una liga no tiene hueco legal, se conserva.
    if (Number((parsed as any).leagueCalendarVersion ?? 0) < 3) {
      const pools = {
        ucl: getEuropeanParticipantsForSave(parsed as any, "ucl"),
        uel: getEuropeanParticipantsForSave(parsed as any, "uel"),
        uecl: getEuropeanParticipantsForSave(parsed as any, "uecl"),
      };
      const faseLReservations = faseLProtectedDates(
        (parsed as any).faseLQualification?.seasonStartYear === migrationSeasonYear
          ? (parsed as any).faseLQualification
          : migrationSeasonYear === 2026
            ? prepareFaseLQualification({} as never, 2026)
            : null,
        migrationSeasonYear,
      );
      for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
        const leagueFixtures = parsed.fixtures?.[leagueId];
        if (
          !Array.isArray(leagueFixtures) ||
          leagueFixtures.length === 0 ||
          !leagueFixtures.some((fixture: any) => !fixture?.result)
        )
          continue;
        const context = { teamLeagueOverrides: parsed.teamLeagueOverrides ?? {} };
        const protectedDates = getLeagueProtectedDates(
          leagueId,
          migrationSeasonYear,
          context,
          pools,
        );
        for (const [teamId, dates] of faseLReservations) {
          const existing = protectedDates.get(teamId) ?? new Set<string>();
          for (const date of dates) existing.add(date);
          protectedDates.set(teamId, existing);
        }
        for (const fixture of (parsed as any).faseL?.fixtures ?? []) {
          if (fixture.result || !fixture.date) continue;
          for (const teamId of [fixture.homeId, fixture.awayId]) {
            const existing = protectedDates.get(teamId) ?? new Set<string>();
            existing.add(fixture.date);
            protectedDates.set(teamId, existing);
          }
        }
        const scheduleFixtures = leagueFixtures.map((fixture: any) => ({
          id: fixture.id,
          date: fixture.date,
          homeTeam: fixture.homeId,
          awayTeam: fixture.awayId,
          isPlayed: Boolean(fixture.result),
          homeScore: fixture.result?.homeGoals ?? null,
          awayScore: fixture.result?.awayGoals ?? null,
          competition: "Liga" as const,
          matchday: fixture.matchday,
        }));
        try {
          const migratedSchedule = rescheduleLeagueAroundSpecialFixtures(
            scheduleFixtures,
            protectedDates,
            {
              seasonStartYear: migrationSeasonYear,
              seed: Number(parsed.calendarSeed) || 1,
              teamLeagueOverrides: parsed.teamLeagueOverrides,
              europeanTeamIds: migratedEuropeanTeamIds,
              europeanTeamIdsByCompetition: pools,
              notBeforeDate: currentDate ?? undefined,
              plannedTotalRounds: getPlannedLeagueTotalRounds(
                leagueId,
                new Set(leagueFixtures.flatMap((fixture: any) => [fixture.homeId, fixture.awayId]))
                  .size,
              ),
            },
          );
          const datesById = new Map(migratedSchedule.map((fixture) => [fixture.id, fixture.date]));
          parsed.fixtures[leagueId] = leagueFixtures.map((fixture: any) =>
            fixture.result
              ? fixture
              : { ...fixture, date: datesById.get(fixture.id) ?? fixture.date },
          );
        } catch (error) {
          console.warn(
            `[calendar-migration-v3] No se pudo reubicar ${leagueId}; se conservan las fechas pendientes.`,
            error,
          );
        }
      }
      (parsed as any).leagueCalendarVersion = 3;
      needsMigrationSave = true;
    }

    // CALENDAR MIGRATION v4 (ritmo real, 16-12): el derrame sin límite del
    // programador anterior comprimía unos meses y dejaba otros con un solo
    // partido (abril del Atlético en la captura de Álvaro). Reprogramar
    // solo los partidos de liga pendientes al ritmo semanal nuevo, con
    // aplazados a entre semana libre; jugados y playoffs intactos. Las
    // fechas reales ya existentes de copa/Europa/continentales/fase L
    // (incluida la copa antigua en jueves ya jugada) quedan protegidas.
    if (Number((parsed as any).leagueCalendarVersion ?? 0) < 4) {
      const pools = {
        ucl: getEuropeanParticipantsForSave(parsed as any, "ucl"),
        uel: getEuropeanParticipantsForSave(parsed as any, "uel"),
        uecl: getEuropeanParticipantsForSave(parsed as any, "uecl"),
      };
      const faseLReservations = faseLProtectedDates(
        (parsed as any).faseLQualification?.seasonStartYear === migrationSeasonYear
          ? (parsed as any).faseLQualification
          : migrationSeasonYear === 2026
            ? prepareFaseLQualification({} as never, 2026)
            : null,
        migrationSeasonYear,
      );
      const actualNonLeagueDates = new Map<string, Set<string>>();
      const addActual = (fixture: any, date: string | null | undefined) => {
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
        for (const teamId of [fixture?.homeId, fixture?.awayId]) {
          if (!teamId) continue;
          const existing = actualNonLeagueDates.get(teamId) ?? new Set<string>();
          existing.add(date);
          actualNonLeagueDates.set(teamId, existing);
        }
      };
      for (const list of Object.values<any>(parsed.cupFixtures ?? {})) {
        if (!Array.isArray(list)) continue;
        for (const fixture of list) {
          addActual(fixture, getCupFixtureDateIso(fixture, migrationSeasonYear));
          addActual(fixture, fixture?.date);
        }
      }
      for (const comp of ["ucl", "uel", "uecl"] as const) {
        for (const fixture of (parsed as any)[`${comp}Fixtures`] ?? []) {
          addActual(fixture, getEuropeanFixtureDateIso(fixture, comp, migrationSeasonYear));
          addActual(fixture, fixture?.date);
        }
      }
      for (const key of ["libertadoresFixtures", "sudamericanaFixtures", "afcFixtures"]) {
        for (const fixture of (parsed as any)[key] ?? []) addActual(fixture, fixture?.date);
      }
      for (const fixture of (parsed as any).faseL?.fixtures ?? []) {
        addActual(fixture, fixture?.date);
      }
      for (const leagueId of Object.keys(LEAGUES) as LeagueId[]) {
        const leagueFixtures = parsed.fixtures?.[leagueId];
        if (
          !Array.isArray(leagueFixtures) ||
          leagueFixtures.length === 0 ||
          !leagueFixtures.some((fixture: any) => !fixture?.result)
        )
          continue;
        const context = { teamLeagueOverrides: parsed.teamLeagueOverrides ?? {} };
        const protectedDates = getLeagueProtectedDates(
          leagueId,
          migrationSeasonYear,
          context,
          pools,
        );
        for (const source of [faseLReservations, actualNonLeagueDates]) {
          for (const [teamId, dates] of source) {
            const existing = protectedDates.get(teamId) ?? new Set<string>();
            for (const date of dates) existing.add(date);
            protectedDates.set(teamId, existing);
          }
        }
        const isFixed = (fixture: any) =>
          Boolean(fixture?.result || fixture?.promotionPlayoff || fixture?.leaguePlayoff);
        const scheduleFixtures = leagueFixtures.map((fixture: any) => ({
          id: fixture.id,
          date: fixture.date,
          homeTeam: fixture.homeId,
          awayTeam: fixture.awayId,
          isPlayed: isFixed(fixture),
          homeScore: fixture.result?.homeGoals ?? null,
          awayScore: fixture.result?.awayGoals ?? null,
          competition: "Liga" as const,
          matchday: fixture.matchday,
        }));
        try {
          const migratedSchedule = rescheduleLeagueAroundSpecialFixtures(
            scheduleFixtures,
            protectedDates,
            {
              seasonStartYear: migrationSeasonYear,
              seed: Number(parsed.calendarSeed) || 1,
              teamLeagueOverrides: parsed.teamLeagueOverrides,
              europeanTeamIds: migratedEuropeanTeamIds,
              europeanTeamIdsByCompetition: pools,
              notBeforeDate: currentDate ?? undefined,
              plannedTotalRounds: getPlannedLeagueTotalRounds(
                leagueId,
                new Set(leagueFixtures.flatMap((fixture: any) => [fixture.homeId, fixture.awayId]))
                  .size,
              ),
            },
          );
          const datesById = new Map(migratedSchedule.map((fixture) => [fixture.id, fixture.date]));
          parsed.fixtures[leagueId] = leagueFixtures.map((fixture: any) =>
            isFixed(fixture)
              ? fixture
              : { ...fixture, date: datesById.get(fixture.id) ?? fixture.date },
          );
        } catch (error) {
          console.warn(
            `[calendar-migration-v4] No se pudo reubicar ${leagueId}; se conservan las fechas pendientes.`,
            error,
          );
        }
      }
      (parsed as any).leagueCalendarVersion = 4;
      needsMigrationSave = true;
    }

    if (parsed.uclFixtures == null) {
      parsed.uclFixtures = [];
      needsMigrationSave = true;
    }
    if (parsed.uelFixtures == null) {
      parsed.uelFixtures = [];
      needsMigrationSave = true;
    }
    if (parsed.ueclFixtures == null) {
      parsed.ueclFixtures = [];
      needsMigrationSave = true;
    }
    if (parsed.uelChampion === undefined) {
      parsed.uelChampion = null;
      needsMigrationSave = true;
    }
    if (parsed.ueclChampion === undefined) {
      parsed.ueclChampion = null;
      needsMigrationSave = true;
    }
    if (parsed.uelPrizesAwarded == null) {
      parsed.uelPrizesAwarded = [];
      needsMigrationSave = true;
    }
    if (parsed.ueclPrizesAwarded == null) {
      parsed.ueclPrizesAwarded = [];
      needsMigrationSave = true;
    }
    if (parsed.uel === undefined) {
      parsed.uel = null;
      needsMigrationSave = true;
    }
    if (parsed.uecl === undefined) {
      parsed.uecl = null;
      needsMigrationSave = true;
    }
    if (!Array.isArray(parsed.associationCoefficientHistory)) {
      parsed.associationCoefficientHistory = [];
      needsMigrationSave = true;
    }

    // Legacy saves may contain a completed European competition but no
    // drawState (or only some flags). Repair it once at load, preserving any
    // explicit booleans and inferring missing ones from phase/fixtures.
    for (const [competition, fixtureKey] of [
      ["ucl", "uclFixtures"],
      ["uel", "uelFixtures"],
      ["uecl", "ueclFixtures"],
    ] as const) {
      const state = (parsed as any)[competition];
      if (!state || typeof state !== "object") continue;
      const phase = typeof state.phase === "string" ? state.phase : "league";
      const nestedFixtures = Array.isArray(state.fixtures) ? state.fixtures : [];
      const flatFixtures = Array.isArray((parsed as any)[fixtureKey])
        ? (parsed as any)[fixtureKey]
        : [];
      const hasLeagueDraw = [...flatFixtures, ...nestedFixtures].some(
        (fixture: any) => typeof fixture?.round === "string" && fixture.round.startsWith("Jornada"),
      );
      const previous =
        state.drawState && typeof state.drawState === "object" ? state.drawState : {};
      const drawState = {
        // Later phases imply earlier draws are complete even if old flags
        // contradict the phase due to a partially-written legacy save.
        leagueDone: phase !== "league" || previous.leagueDone === true || hasLeagueDraw,
        playoffDone:
          ["playoff", "r16", "qf", "sf", "final", "done"].includes(phase) ||
          previous.playoffDone === true,
        knockoutDone:
          ["r16", "qf", "sf", "final", "done"].includes(phase) || previous.knockoutDone === true,
      };
      if (
        previous.leagueDone !== drawState.leagueDone ||
        previous.playoffDone !== drawState.playoffDone ||
        previous.knockoutDone !== drawState.knockoutDone
      ) {
        state.drawState = drawState;
        needsMigrationSave = true;
      }
    }

    if (parsed.mailbox == null) {
      parsed.mailbox = createEmptyMailbox();
      needsMigrationSave = true;
    }
    if (parsed.clubLife != null) {
      delete parsed.clubLife;
      needsMigrationSave = true;
    }
    if (!Array.isArray(parsed.academyEvents)) {
      parsed.academyEvents = [];
      needsMigrationSave = true;
    }
    parsed.academyEvents = parsed.academyEvents.slice(-80);
    if (!Array.isArray(parsed.mailbox.conversations)) {
      parsed.mailbox.conversations = [];
      needsMigrationSave = true;
    }
    if (!Array.isArray(parsed.mailbox.promises)) {
      parsed.mailbox.promises = [];
      needsMigrationSave = true;
    }
    if (!Number.isFinite(Number(parsed.mailbox.sequence))) {
      parsed.mailbox.sequence = 0;
      needsMigrationSave = true;
    }
    parsed.mailbox.generatedDate =
      typeof parsed.mailbox.generatedDate === "string" ? parsed.mailbox.generatedDate : undefined;
    parsed.mailbox.generatedCount = Math.max(
      0,
      Math.min(2, Number(parsed.mailbox.generatedCount) || 0),
    );
    parsed.mailbox.conversations = parsed.mailbox.conversations.slice(0, 40);
    parsed.mailbox.conversations.forEach((conversation: any) => {
      const rawMessages = Array.isArray(conversation.messages)
        ? conversation.messages.slice(-30)
        : [];
      const normalizedMessages: any[] = [];
      for (const message of rawMessages) {
        const previous = normalizedMessages.at(-1);
        const isDuplicateManagerReply = Boolean(
          previous &&
          previous.sender === "manager" &&
          message?.sender === "manager" &&
          previous.playerId === message.playerId &&
          previous.text === message.text,
        );
        if (!isDuplicateManagerReply) normalizedMessages.push(message);
        needsMigrationSave = needsMigrationSave || isDuplicateManagerReply;
      }
      conversation.messages = normalizedMessages.slice(-30);
      conversation.unreadCount = conversation.messages.filter(
        (message: any) => message?.sender === "player" && !message?.read,
      ).length;
    });
    parsed.mailbox.promises = parsed.mailbox.promises.slice(-40);

    // MIGRATION: repair league fixtures created by the broken calendar bridge.
    // That bridge copied homeId/awayId from ScheduleFixture, but ScheduleFixture
    // actually uses homeTeam/awayTeam. Some saves can therefore contain league
    // fixtures with missing team ids, making Central unable to find the next
    // match. Rebuild only the missing ids from the immutable canonical fixture
    // definition; dates/results are preserved exactly as stored.
    for (const lg of Object.keys(parsed.fixtures ?? {}) as LeagueId[]) {
      const list = parsed.fixtures[lg];
      if (!Array.isArray(list) || list.length === 0) continue;
      const canonical = new Map(
        generateLeagueFixtures(lg, {
          seasonStartYear: getSeasonStartYear(parsed.season),
          seed: parsed.calendarSeed,
          teamLeagueOverrides: parsed.teamLeagueOverrides,
        }).map((f) => [f.id, f]),
      );
      let repaired = false;
      const fixed = list.map((f: any) => {
        if (f?.homeId && f?.awayId) return f;
        const source = canonical.get(f?.id);
        if (!source) return f;
        repaired = true;
        return {
          ...source,
          ...f,
          homeId: f.homeId ?? source.homeId,
          awayId: f.awayId ?? source.awayId,
        };
      });
      if (repaired) {
        parsed.fixtures[lg] = fixed;
        needsMigrationSave = true;
      }
    }

    // MIGRATION: Convert old cupFixtures structure if needed

    // Old structure: cupFixtures keyed by league (each league had its own cup)

    // New structure: cupFixtures keyed by primary league (one cup per country)

    const primaryCupLeagues = new Set<LeagueId>();
    for (const lg of Object.keys(LEAGUES) as LeagueId[]) {
      const country = LEAGUES[lg]?.country;
      if (!country || primaryCupLeagues.has(lg)) continue;
      const primary = getPrimaryLeagueForCountry(country);
      if (primary) primaryCupLeagues.add(primary as LeagueId);
    }
    const hasLegacyCupStructure = Object.keys(parsed.cupFixtures ?? {}).some(
      (key) => !primaryCupLeagues.has(key as LeagueId),
    );

    if (parsed.cupFixtures && hasLegacyCupStructure) {
      const countriesWithLeagues = new Map<string, LeagueId[]>();

      for (const lg of Object.keys(LEAGUES) as LeagueId[]) {
        const country = LEAGUES[lg]?.country;

        if (country) {
          if (!countriesWithLeagues.has(country)) {
            countriesWithLeagues.set(country, []);
          }

          countriesWithLeagues.get(country)!.push(lg);
        }
      }

      // Create new cupFixtures structure

      const newCupFixtures: Record<LeagueId, Fixture[]> = {} as never;

      const newCupChampion: Record<LeagueId, string | null> = {} as never;

      for (const [country, leaguesInCountry] of countriesWithLeagues) {
        const primaryLeague = leaguesInCountry[0];

        // Merge cup fixtures from all leagues in this country

        let allFixtures: Fixture[] = [];

        for (const lg of leaguesInCountry) {
          const leagueFixtures = parsed.cupFixtures[lg];

          if (leagueFixtures) {
            allFixtures = [...allFixtures, ...leagueFixtures];
          }
        }

        newCupFixtures[primaryLeague] = allFixtures;

        newCupChampion[primaryLeague] = null;
      }

      parsed.cupFixtures = newCupFixtures;

      parsed.cupChampion = newCupChampion;
      needsMigrationSave = true;
    }

    // MIGRATION: ensure every currently registered association has a national
    // cup entry. Existing draw/results are preserved; only missing countries are
    // initialized, avoiding cross-country leakage in older careers.
    for (const country of new Set(
      Object.values(LEAGUES)
        .map((league) => league.country)
        .filter(Boolean),
    )) {
      const primaryLeague = getPrimaryLeagueForCountry(country) as LeagueId | undefined;
      if (!primaryLeague) continue;
      if (!Array.isArray(parsed.cupFixtures[primaryLeague])) {
        const cup = initCup(country, migrationSeasonYear, {
          teamLeagueOverrides: parsed.teamLeagueOverrides,
        });
        parsed.cupFixtures[primaryLeague] = [];
        (parsed.cupFixtures as any)[`${primaryLeague}_structure`] = cup.structure;
        needsMigrationSave = true;
      }
      if (!(primaryLeague in parsed.cupChampion)) {
        parsed.cupChampion[primaryLeague] = null;
        needsMigrationSave = true;
      }
    }

    if (dedupeAllFixtureCollections(parsed)) {
      needsMigrationSave = true;
    }

    playersStoreInit();

    // MIGRATION: older saves stored suspensions without a competition and, in
    // some versions, under the team's league id instead of the team id.
    // Normalize them now so suspensions are attached to the player/team and
    // are only served in the competition that generated them.
    {
      const normalizedSuspensions: Record<string, Suspension[]> = {};
      const playerStore = usePlayersStore.getState();

      for (const [storedTeamId, list] of Object.entries(parsed.suspensions ?? {})) {
        if (!Array.isArray(list)) continue;
        for (const rawSuspension of list as any[]) {
          if (!rawSuspension?.playerId) continue;
          const player = playerStore.getSimPlayer(rawSuspension.playerId);
          const teamId = player?.teamId || storedTeamId;
          const competition =
            rawSuspension.competition === "cup" || rawSuspension.competition === "ucl"
              ? rawSuspension.competition
              : "league";
          const suspension: Suspension = {
            playerId: String(rawSuspension.playerId),
            playerName: String(rawSuspension.playerName || player?.name || "Jugador"),
            competition,
            matchdaysRemaining: Math.max(1, Number(rawSuspension.matchdaysRemaining) || 1),
          };
          const originalTeamId = String(storedTeamId);
          const originalCompetition = rawSuspension.competition;
          const originalDays = Number(rawSuspension.matchdaysRemaining);
          const originalPlayerName = rawSuspension.playerName;
          if (
            String(suspension.playerId) !== String(rawSuspension.playerId) ||
            teamId !== originalTeamId ||
            originalCompetition !== competition ||
            originalDays !== suspension.matchdaysRemaining ||
            originalPlayerName !== suspension.playerName
          ) {
            needsMigrationSave = true;
          }
          (normalizedSuspensions[teamId] ??= []).push(suspension);
        }
      }

      parsed.suspensions = normalizedSuspensions;
    }

    let legacyPlayersToImport: Record<string, Player> | null = null;
    if (parsed.players && Object.keys(parsed.players).length > 0) {
      legacyPlayersToImport = parsed.players as Record<string, Player>;
      parsed.lineups = buildDefaultLineups();
      delete parsed.players;
      needsMigrationSave = true;
    }

    const repairAppearanceStats =
      parsed.appearanceStatsRepairVersion !== APPEARANCE_STATS_REPAIR_VERSION;
    if (repairAppearanceStats) {
      // The counter rebuild publishes Zustand state. Defer it because loadSave
      // can be called by a component during render.
      parsed.appearanceStatsRepairVersion = APPEARANCE_STATS_REPAIR_VERSION;
      needsMigrationSave = true;
    }

    let save = parsed as SaveGame;
    if (usePlayersStore.getState().myTeamId === save.myTeamId) {
      save = recalculateUserSquadRoles(save, false, true);
      if (save.squadRoleRecalculationKey !== (parsed as SaveGame).squadRoleRecalculationKey)
        needsMigrationSave = true;
    } else {
      hydrateMailboxWantsOutOverrides(usePlayersStore.getState().stats ?? {});
    }

    if (legacyPlayersToImport || repairAppearanceStats) {
      const migrationSave = save;
      const migrationSaveId = activeId;
      window.setTimeout(() => {
        // Do not apply a deferred migration after the active career changes.
        if (getCurrentSaveId() !== migrationSaveId) return;
        if (legacyPlayersToImport) {
          usePlayersStore.getState().importLegacyStats(legacyPlayersToImport!);
        }
        if (repairAppearanceStats) rebuildAppearanceCountersFromFixtures(migrationSave);
        if (
          legacyPlayersToImport &&
          usePlayersStore.getState().myTeamId === migrationSave.myTeamId
        ) {
          // The legacy import replaces individual stats, so recalculate roles
          // once more against the imported values outside React's render phase.
          recalculateUserSquadRoles(migrationSave, false);
        }
      }, 0);
    }

    // Keep legacy consumers (market, academy and team lists) aligned with the
    // currently active career. Persisted state remains on SaveGame itself.
    setActiveTeamLeagueOverrides(save.teamLeagueOverrides);
    syncDynamicRivalries(save);
    parsedSaveCache = {
      saveId: activeId,
      save,
      raw,
      authoritative: false,
    };

    // Ligas con split: si la fase regular ya acabó (p. ej. cierre por una
    // ruta que no generó la siguiente fase), crearla al cargar y refrescar
    // la clasificación bloqueada. Saves antiguos sin metadatos: no toca nada.
    if (ensureAllLeaguePhaseFixtures(save).length > 0) needsMigrationSave = true;

    // Persist only actual migrations. Ordinary reads must stay read-only so
    // loading the career is cheap even when the save contains a large season.
    if (needsMigrationSave) saveSave(save);
    stripLegacySettings(save as Record<string, unknown>);

    return save;
  } catch (err) {
    // A failed load must not leave the prior career's league overrides active.
    setActiveTeamLeagueOverrides(undefined);
      syncDynamicRivalries(null);
    console.error("Error loading save:", err);
    // Corrupto al cargar (p. ej. JSON roto): aviso visible + cuarentena del
    // crudo con descarga; la ranura original queda intacta, no desaparece.
    if (rawForQuarantine) {
      notifyCorruptSave(
        saveKeyForQuarantine,
        rawForQuarantine,
        err instanceof Error ? err.message : "error de lectura",
      );
    }

    return null;
  }
}

/**
 * Aligera la partida antes de guardarla (fase I-A, ver `saveSlim.ts`).
 *
 * Detalle completo solo para partidos del usuario y VIP (finales, playoffs
 * y eliminatorias continentales); el fondo IA-vs-IA se guarda compacto
 * (resultado + goleadores/asistentes + XI como IDs, sin ratings/momentum/
 * crónica) y su acta se regenera al abrirla. Un save antiguo con detalle
 * en el fondo se recorta aquí al guardar, sin perder marcador ni eventos.
 */
export function slimSave(s: SaveGame): SaveGame {
  try {
    return slimSaveFixtures(s);
  } catch {
    return s;
  }
}

/**
 * Guarda la carrera.
 *
 * Cuando hay una partida activa, la copia buena es su ranura propia
 * (`fcsim:save:v2:{id}`): escribir además la clave global duplicaba el
 * tamaño de la partida en `localStorage` y era la causa principal de que se
 * desbordara la cuota. Si el navegador se queda sin espacio NO se borra todo
 * (eso arrasaba con el mercado y las demás partidas): se liberan cachés
 * reconstruibles y, como mucho, no se guarda esta vez. Nunca lanza.
 *
 * En IndexedDB devuelve `true` en cuanto el nuevo estado quedó publicado en
 * memoria y en la cola de persistencia. Así los llamantes pueden navegar o
 * continuar simulando sin esperar a serializar una carrera completa. En el
 * fallback de `localStorage` sí mantiene el guardado síncrono.
 */
export function saveSave(s: SaveGame): boolean {
  recordCalendarJumpCounter("saveSave.calls");
  return measureCalendarJumpPhase("saveSave.total", () => saveSaveImpl(s));
}

function saveSaveImpl(s: SaveGame): boolean {
  if (typeof window === "undefined") return false;
  // Multi-pestaña (fase M): la segunda pestaña es solo-lectura; su estado
  // desfasado no debe pisar el guardado de la pestaña que está jugando.
  if (isSaveWriteBlocked()) return false;

  const activeId = getCurrentSaveId();
  if (activeId) s.saveId = activeId;
  // Ningún save vuelve a persistir ajustes ni dificultades heredadas.
  stripLegacySettings(s as Record<string, unknown>);
  setActiveTeamLeagueOverrides(s.teamLeagueOverrides);
  syncDynamicRivalries(s);

  // Publicamos el nuevo estado en memoria inmediatamente. La navegación y
  // los siguientes renders ya no esperan a compactar toda la temporada.
  const previousSeasonUnreadCount = (parsedSaveCache?.save.seasonNotifications ?? []).filter(
    (item) => !item.read,
  ).length;
  const nextSeasonUnreadCount = (s.seasonNotifications ?? []).filter((item) => !item.read).length;
  parsedSaveCache = {
    saveId: activeId,
    save: s,
    raw: parsedSaveCache?.raw ?? null,
    authoritative: true,
  };
  if (previousSeasonUnreadCount !== nextSeasonUnreadCount) {
    window.dispatchEvent(new Event("career-season-notifications-updated"));
  }
  pendingSaveForDisk = s;
  pendingSaveRevision += 1;

  // Dentro del salto no se serializa ni se escribe en disco por cada mutación.
  // loadSave() seguirá devolviendo este último objeto por la caché autoritativa.
  if (saveBatchDepth > 0) {
    recordCalendarJumpCounter("saveSave.deferredByBatch");
    return true;
  }

  // Solo las escrituras normales necesitan eliminar la clave global antigua.
  // Dentro del batch también evitamos esta operación síncrona por cada partido.
  if (activeId) removeSaveItem(STORAGE_KEY);

  // Si IndexedDB no está disponible, localStorage es síncrono y no hay otro
  // camino seguro: mantenemos el guardado inmediato en ese entorno.
  if (isSaveStorageFallback()) {
    try {
      const slim = measureCalendarJumpPhase("save.slimSave", () => slimSave(s));
      const ok = activeId
        ? measureCalendarJumpPhase("save.persistCurrentSave", () =>
            persistCurrentSave(slim, { immediate: true }),
          )
        : measureCalendarJumpPhase("save.JSON.stringify", () =>
            setSaveItem(STORAGE_KEY, JSON.stringify(slim)),
          );
      parsedSaveCache = {
        saveId: activeId,
        save: slim,
        raw: null,
        authoritative: true,
      };
      // Fallo síncrono real (fallback localStorage): se devuelve false Y
      // se avisa con banner persistente; nada de true optimista silencioso.
      if (!ok) {
        pendingSaveForDisk = s;
        notifySaveWriteFailure("localStorage rechazó la escritura");
        return false;
      }
      pendingSaveForDisk = null;
      persistMarketSnapshotFromSave();
      return ok;
    } catch (e) {
      console.error("Error persisting current save:", e);
      pendingSaveForDisk = s;
      notifySaveWriteFailure(e instanceof Error ? e.message : undefined);
      return false;
    }
  }

  // Con IndexedDB la escritura es asíncrona: true = espejo + cola. Si la
  // transacción falla de verdad, saveStorage emite el evento que pone el
  // banner y la escritura queda en cola para reintentar (fase J).
  scheduleSaveForDisk();
  return true;
}

function scheduleSaveForDisk(): void {
  if (pendingSaveTimer !== null || typeof window === "undefined") return;

  const run = () => {
    pendingSaveTimer = null;
    // Un requestIdleCallback puede haberse programado justo antes de empezar el
    // salto. Si llega durante un batch no debe serializar un estado intermedio.
    if (saveBatchDepth > 0) return;
    const target = pendingSaveForDisk;
    pendingSaveForDisk = null;
    if (!target) return;

    const revisionAtStart = pendingSaveRevision;
    try {
      const slim = measureCalendarJumpPhase("save.slimSave", () => slimSave(target));
      const activeId = getCurrentSaveId();
      const persisted = activeId
        ? measureCalendarJumpPhase("save.persistCurrentSave", () =>
            persistCurrentSave(slim, { immediate: true }),
          )
        : measureCalendarJumpPhase("save.JSON.stringify", () =>
            setSaveItem(STORAGE_KEY, JSON.stringify(slim)),
          );
      if (!persisted) {
        // Fallo real: conservar el estado para reintentar y avisar ya.
        if (!pendingSaveForDisk) pendingSaveForDisk = target;
        notifySaveWriteFailure();
        return;
      }

      parsedSaveCache = {
        saveId: activeId,
        save: slim,
        raw: null,
        authoritative: true,
      };

      // El mercado también queda fuera del camino del click.
      persistMarketSnapshotFromSave();

      if (pendingSaveRevision !== revisionAtStart && pendingSaveForDisk) {
        scheduleSaveForDisk();
      }
    } catch (error) {
      console.error("Error persisting current save in background:", error);
      if (!pendingSaveForDisk) pendingSaveForDisk = target;
      notifySaveWriteFailure(error instanceof Error ? error.message : undefined);
    }
  };

  const ric = (window as any).requestIdleCallback as
    ((cb: () => void, options?: { timeout?: number }) => number) | undefined;

  // Dejamos respirar al render/navegación antes de compactar una carrera larga.
  // requestIdleCallback permite que el navegador mueva todavía más este trabajo
  // fuera de interacciones activas; con navegadores antiguos usamos 100 ms.
  pendingSaveTimer = window.setTimeout(() => {
    pendingSaveTimer = null;
    if (typeof ric === "function") ric(run, { timeout: 1500 });
    else run();
  }, 100);
}

/** Inicia una sección de guardado por lotes. Se pueden anidar de forma segura. */
export function beginSaveBatch(options?: { checkpointEveryDays?: number }): boolean {
  if (saveBatchDepth === 0) {
    // Cierra cualquier escritura pendiente anterior al salto para que el primer
    // punto de recuperación corresponda exactamente al estado inicial.
    if (pendingSaveForDisk && !flushSaveBatchNow()) return false;
    saveBatchDaysSinceCheckpoint = 0;
    saveBatchCheckpointEveryDays = Math.max(1, Math.floor(options?.checkpointEveryDays ?? 7));
    if (pendingSaveTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(pendingSaveTimer);
      pendingSaveTimer = null;
    }
    // Checkpoint profundo (fase M): el snapshot rápido comparte fixtures/
    // standings/continentales y el batch los muta en sitio; abortar no
    // revertiría. Solo se paga al abrir el batch y en cada checkpoint.
    saveBatchCheckpointSave = parsedSaveCache?.save
      ? createBatchCheckpointSnapshot(parsedSaveCache.save)
      : null;
  }
  saveBatchDepth += 1;
  return true;
}

/** Indica si el próximo día completado exige checkpoint; permite drenar tareas asíncronas antes de fijarlo. */
export function isSaveBatchCheckpointDueNextDay(): boolean {
  return saveBatchDepth > 0 && saveBatchDaysSinceCheckpoint + 1 >= saveBatchCheckpointEveryDays;
}

/** Marca un día ya procesado y escribe un checkpoint solo cada N días. */
/** Persiste y espera el almacenamiento separado del mercado durante un salto. */
export async function persistCalendarJumpMarketState(): Promise<boolean> {
  // Las partidas heredadas sin id no tienen una clave de mercado separada.
  // During rollover, its commit/rollback exclusively owns the market snapshot.
  if (!getCurrentSaveId() || isSeasonRolloverInProgress()) return true;
  return measureCalendarJumpPhase("simulation.marketPersistence", () => saveTransferSystem());
}

export function checkpointSaveBatchDay(): { checkpointed: boolean; persisted: boolean } {
  if (saveBatchDepth <= 0) return { checkpointed: false, persisted: true };
  saveBatchDaysSinceCheckpoint += 1;
  if (saveBatchDaysSinceCheckpoint < saveBatchCheckpointEveryDays) {
    return { checkpointed: false, persisted: true };
  }
  recordCalendarJumpCounter("saveBatch.checkpoints");
  // Reintento inmediato y, si aun así falla, el checkpoint sigue vencido
  // para reintentarlo al día siguiente en vez de esperar otros 7 días.
  const persisted = flushSaveBatchNow() || flushSaveBatchNow();
  if (persisted) saveBatchDaysSinceCheckpoint = 0;
  return { checkpointed: persisted, persisted };
}

/** Finaliza el batch y persiste su último estado autoritativo. */
export function endSaveBatch(): boolean {
  if (saveBatchDepth <= 0) return true;
  saveBatchDepth -= 1;
  if (saveBatchDepth > 0) return true;
  saveBatchDaysSinceCheckpoint = 0;
  const persisted = flushSaveBatchNow() || flushSaveBatchNow();
  // Si la escritura falla conservamos el snapshot anterior para que el llamador
  // pueda revertir el batch; nunca descartamos el último checkpoint válido.
  if (persisted) {
    saveBatchCheckpointSave = null;
    saveBatchCheckpointRaw = null;
  }
  return persisted;
}

/** Descarta cambios no confirmados y devuelve el último checkpoint válido. */
export function abortSaveBatch(): SaveGame | null {
  saveBatchDepth = 0;
  saveBatchDaysSinceCheckpoint = 0;
  if (pendingSaveTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  pendingSaveForDisk = null;
  pendingSaveRevision += 1;
  let checkpoint = saveBatchCheckpointSave;
  if (!checkpoint && saveBatchCheckpointRaw) {
    try {
      checkpoint = JSON.parse(saveBatchCheckpointRaw) as SaveGame;
    } catch {
      checkpoint = null;
    }
  }
  if (checkpoint) {
    parsedSaveCache = {
      saveId: getCurrentSaveId(),
      save: checkpoint,
      raw: null,
      authoritative: true,
    };
  } else {
    parsedSaveCache = null;
  }
  saveBatchCheckpointSave = null;
  saveBatchCheckpointRaw = null;
  return checkpoint;
}

/** Escribe un checkpoint sin volver a entrar en saveSave(). */
function flushSaveBatchNow(): boolean {
  const target =
    pendingSaveForDisk ?? (parsedSaveCache?.authoritative ? parsedSaveCache.save : null);
  if (!target || typeof window === "undefined") return true;

  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const slim = measureCalendarJumpPhase("save.slimSave", () => slimSave(target));
    const activeId = getCurrentSaveId();
    let checkpointRaw: string | null = null;
    const ok = activeId
      ? measureCalendarJumpPhase("save.persistCurrentSave", () => {
          const persisted = persistCurrentSaveWithRaw(slim);
          checkpointRaw = persisted.raw;
          return persisted.ok;
        })
      : measureCalendarJumpPhase("save.JSON.stringify", () => {
          checkpointRaw = JSON.stringify(slim);
          return setSaveItem(STORAGE_KEY, checkpointRaw);
        });

    if (!ok) {
      pendingSaveForDisk = target;
      notifySaveWriteFailure();
      return false;
    }

    parsedSaveCache = {
      saveId: activeId,
      save: slim,
      raw: null,
      authoritative: true,
    };
    pendingSaveForDisk = null;
    // Solo dentro de un batch este checkpoint es el punto de aborto; un
    // flush de cierre fuera de batch no debe pisarlo. Se conserva el JSON
    // ya serializado y solo se parsea si hay que revertir.
    if (saveBatchDepth > 0) {
      saveBatchCheckpointRaw = checkpointRaw;
      saveBatchCheckpointSave = checkpointRaw ? null : createBatchCheckpointSnapshot(slim);
    }
    recordCalendarJumpCounter("saveBatch.flushes");
    return true;
  } catch (error) {
    pendingSaveForDisk = target;
    console.error("Error persisting calendar-jump checkpoint:", error);
    notifySaveWriteFailure(error instanceof Error ? error.message : undefined);
    return false;
  } finally {
    const endedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    recordCalendarJumpDuration("saveBatch.flush", endedAt - startedAt);
  }
}

export function saveSaveWithRetry(s: SaveGame): boolean {
  // El almacenamiento moderno hace el guardado pesado fuera del camino del
  // click. El fallback sin IndexedDB sigue guardando de forma síncrona.
  return saveSave(s);
}

/**
 * Flush completo y síncrono del guardado (fase H/J): serializa ya la
 * última acción aunque su escritura estuviera diferida por el timer/idle
 * de `scheduleSaveForDisk` o por el throttle de `persistCurrentSave`,
 * dispara el snapshot de mercado y arranca las transacciones de
 * IndexedDB pendientes antes de que la pestaña muera. Sin esto, cerrar
 * justo después de jugar una jornada podía perder esa última acción.
 * Idempotente y seguro de llamar en cada ocultación.
 */
export function flushPendingSaveNow(): boolean {
  if (typeof window === "undefined") return false;
  if (isSaveWriteBlocked()) return false;
  if (pendingSaveTimer !== null) {
    window.clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  let ok = true;
  // Con estado pendiente (o autoritativo en memoria) se escribe el
  // checkpoint completo: también captura cambios solo-playersStore
  // (presupuesto, plantilla) que aún no pasaron por un saveSave.
  if (pendingSaveForDisk || parsedSaveCache?.authoritative) {
    ok = flushSaveBatchNow() && ok;
    persistMarketSnapshotFromSave();
  }
  ok = flushPendingPersist() && ok;
  // Arranca ya las escrituras a IndexedDB (la transacción se crea de
  // forma síncrona dentro del handler de pagehide/visibilitychange).
  void flushSaveStorage();
  // Un fallo asíncrono anterior aún sin resolver también es un false real:
  // el reintento del banner pasa por aquí y no debe prometer éxito falso.
  if (getUnresolvedSaveWriteFailures().length > 0) {
    notifySaveWriteFailure(getUnresolvedSaveWriteFailures()[0]?.reason);
    return false;
  }
  return ok;
}

let saveFlushListenersInstalled = false;

/**
 * Instala el flush al cerrar/ocultar la pestaña. Devuelve la función de
 * desinstalación. `pagehide` cubre cierre/navegación (incl. móvil);
 * `visibilitychange` a oculto cubre el cambio de app/pestaña tras el que
 * el navegador puede matar el proceso sin más aviso.
 */
export function installSaveFlushOnHide(): () => void {
  installMultiTabLock();
  if (typeof window === "undefined" || saveFlushListenersInstalled) return () => {};
  saveFlushListenersInstalled = true;
  const onPageHide = () => {
    flushPendingSaveNow();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") flushPendingSaveNow();
  };
  window.addEventListener("pagehide", onPageHide);
  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    saveFlushListenersInstalled = false;
    window.removeEventListener("pagehide", onPageHide);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

function mapValues<T>(obj: Record<string, T> | undefined, fn: (v: T) => T): Record<string, T> {
  if (!obj) return obj as any;
  const out: Record<string, T> = {};
  for (const k of Object.keys(obj)) out[k] = fn(obj[k]);
  return out;
}

export function clearSave() {
  if (typeof window === "undefined") return;
  setActiveTeamLeagueOverrides(undefined);
      syncDynamicRivalries(null);

  if (pendingSaveTimer !== null) {
    window.clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  pendingSaveForDisk = null;
  pendingSaveRevision += 1;
  parsedSaveCache = null;

  localStorage.removeItem(STORAGE_KEY);

  usePlayersStore.getState().resetAllStats();

  usePlayersStore.getState().clear();
}

export function newSave(myTeamId: string): SaveGame {
  // A new career always starts from the static database, never from the former
  // active career's ascended/relegated divisions.
  setActiveTeamLeagueOverrides(undefined);
      syncDynamicRivalries(null);
  const team = teamById(myTeamId, { teamLeagueOverrides: {} });

  if (!team || team.id !== myTeamId) throw new Error("Equipo no encontrado");

  playersStoreInit();

  usePlayersStore.getState().resetAllStats();

  usePlayersStore.getState().resetGameDate();

  usePlayersStore.getState().setMyTeam(myTeamId, { resetBudget: true });

  const calendarSeed = deriveCareerCalendarSeed(myTeamId, 2026);
  usePlayersStore.getState().generateLeagueSchedule(myTeamId, team.league, calendarSeed);

  const initialEuropeanQualification = getInitialEuropeanQualification(2026, {});

  const lineups = buildDefaultLineups();

  // La carrera arranca con el sistema que mejor aprovecha la plantilla elegida.
  // La asignación optimiza los once huecos a la vez y solo admite posiciones
  // principales o alternativas declaradas; nunca rellena con jugadores fuera
  // de puesto. Se conservan los huecos vacíos para no desplazar demarcaciones.
  const initialUserSquad = usePlayersStore.getState().getSimSquad(myTeamId);
  const initialUserSetup = bestStartingLineup(initialUserSquad);
  const initialUserXI = initialUserSetup.ids.slice(0, 11);
  lineups[myTeamId] = [...initialUserXI];
  const initialUserBench = initialUserSquad
    .filter((p) => !initialUserXI.includes(p.id))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 12)
    .map((p) => p.id);

  const fixtures: Record<LeagueId, Fixture[]> = {} as never;

  const standings: Record<LeagueId, Standing[]> = {} as never;

  const currentMatchday: Record<LeagueId, number> = {} as never;

  const cupFixtures: Record<LeagueId, Fixture[]> = {} as never;

  const cupChampion: Record<LeagueId, string | null> = {} as never;

  const formations: Record<string, string> = {} as never;

  const substitutes: Record<string, string[]> = {} as never;

  const suspensions: Record<string, Suspension[]> = {} as never;

  // Generate fixtures for ALL leagues dynamically, not just Big 5

  const allLeagues = Object.keys(LEAGUES) as LeagueId[];

  const europeanTeamIds = [
    ...new Set([
      ...initialEuropeanQualification.ucl,
      ...initialEuropeanQualification.uel,
      ...initialEuropeanQualification.uecl,
      ...((initialEuropeanQualification as any).entrants ?? []).map(
        (entrant: any) => entrant.teamId,
      ),
    ]),
  ];

  const initialFaseLQualification = prepareFaseLQualification({} as never, 2026);
  const faseLReservations = faseLProtectedDates(initialFaseLQualification, 2026);
  for (const lg of allLeagues) {
    const rawFixtures = generateLeagueFixtures(lg, { seasonStartYear: 2026, seed: calendarSeed });
    const cupReservations = getLeagueProtectedDates(lg, 2026, undefined, {
      ucl: [
        ...initialEuropeanQualification.ucl,
        ...((initialEuropeanQualification as any).entrants ?? [])
          .filter((e: any) => e.competition === "ucl")
          .map((e: any) => e.teamId),
      ],
      uel: [
        ...initialEuropeanQualification.uel,
        ...((initialEuropeanQualification as any).entrants ?? [])
          .filter((e: any) => e.competition === "uel")
          .map((e: any) => e.teamId),
      ],
      uecl: [
        ...initialEuropeanQualification.uecl,
        ...((initialEuropeanQualification as any).entrants ?? [])
          .filter((e: any) => e.competition === "uecl")
          .map((e: any) => e.teamId),
      ],
    });
    for (const [teamId, dates] of faseLReservations) {
      const existing = cupReservations.get(teamId) ?? new Set<string>();
      for (const date of dates) existing.add(date);
      cupReservations.set(teamId, existing);
    }
    const dateMap = assignFixtureDates(rawFixtures, cupReservations, {
      seasonStartYear: 2026,
      seed: calendarSeed,
      europeanTeamIds,
      plannedTotalRounds: getPlannedLeagueTotalRounds(
        lg,
        new Set(rawFixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId])).size,
      ),
    });
    fixtures[lg] = rawFixtures.map((fixture) => ({ ...fixture, date: dateMap.get(fixture.id) }));

    standings[lg] = emptyStandings(lg);

    currentMatchday[lg] = 1;
  }

  // The player's domestic calendar is generated by the same frozen scheduler
  // used by the calendar screen. Persist those exact dates into SaveGame too;
  // otherwise Central/advanceTime could see an old undated fixture list after
  // a fresh save/reload and appear to move league matches by a day.
  const scheduledUserFixtures = usePlayersStore.getState().fixtures ?? [];
  if (scheduledUserFixtures.length > 0) {
    const rawById = new Map((fixtures[team.league] ?? []).map((f) => [f.id, f]));
    fixtures[team.league] = scheduledUserFixtures.map((sf) => {
      const raw = rawById.get(sf.id);
      return {
        ...(raw ?? sf),
        // ScheduleFixture uses `homeTeam` / `awayTeam`; it does NOT carry
        // `homeId` / `awayId`. The previous mapping overwrote the real fixture
        // ids with undefined, which made Central unable to find ANY upcoming
        // league match after creating a new career. Always preserve the ids
        // from the canonical raw league fixture, and only fall back to the
        // schedule's team fields if a raw fixture is unexpectedly missing.
        id: sf.id,
        homeId: raw?.homeId ?? sf.homeTeam,
        awayId: raw?.awayId ?? sf.awayTeam,
        round: (sf as any).round ?? raw?.round,
        matchday: sf.matchday,
        date: sf.date,
        phaseId: (sf as any).phaseId ?? raw?.phaseId,
        phaseLabel: (sf as any).phaseLabel ?? raw?.phaseLabel,
        groupId: (sf as any).groupId ?? raw?.groupId,
        groupLabel: (sf as any).groupLabel ?? raw?.groupLabel,
        countsForStandings: (sf as any).countsForStandings ?? raw?.countsForStandings,
        leaguePlayoff: (sf as any).leaguePlayoff ?? raw?.leaguePlayoff,
      };
    });
  }

  // Generate cups BY COUNTRY (not by league) - Domestic cups aggregate all teams from all leagues within the same country

  // We use the league ID as the key, but only create one cup per country

  const countriesWithLeagues = new Map<string, LeagueId[]>();

  for (const lg of allLeagues) {
    const country = LEAGUES[lg]?.country;

    if (country) {
      if (!countriesWithLeagues.has(country)) {
        countriesWithLeagues.set(country, []);
      }

      countriesWithLeagues.get(country)!.push(lg);
    }
  }

  for (const [country, leaguesInCountry] of countriesWithLeagues) {
    try {
      // Use the first league in the country as the key for the cup

      const primaryLeague = leaguesInCountry[0];

      // Initialize cup using the new country-based function

      const cupData = initCup(country);

      // Store the structure for later use

      (cupFixtures as any)[`${primaryLeague}_structure`] = cupData.structure;

      // DO NOT create fixtures initially - fixtures are only created after the draw

      cupFixtures[primaryLeague] = [];

      cupChampion[primaryLeague] = null;
    } catch (err) {
      console.error(`Error initializing cup for country ${country}:`, err);

      // Fallback: create empty cup for this country

      const primaryLeague = leaguesInCountry[0];

      cupFixtures[primaryLeague] = [];

      cupChampion[primaryLeague] = null;
    }
  }

  const ucl: import("@/lib/season").Fixture[] = []; // UCL fixtures generated on draw day, not at init

  // F3: promedios (Paraguay) y cociente (México) sembrados por fuerza para
  // que el primer descenso y las primeras multas ya tengan sentido.
  const leagueParallelTables: Record<string, ParallelHistoryState> = {};
  for (const leagueId of SHORT_LEAGUE_IDS) {
    const teams = teamsByLeague(leagueId as LeagueId);
    const format = getShortLeagueFormat(leagueId, teams.length);
    if (!format) continue;
    leagueParallelTables[leagueId] = seedParallelHistory(
      format,
      teams.map((club) => ({
        id: club.id,
        rating: ((club.att || 0) + (club.mid || 0) + (club.def || 0)) / 3,
      })),
    );
  }

  const initialSave: SaveGame = {
    version: 2,

    myTeamId,

    myLeague: team.league,

    managerName: "",

    season: "2026/27",

    calendarSeed,
    leagueCalendarVersion: 4,
    teamLeagueOverrides: {},
    seasonEconomyVersion: 1,
    seasonEconomyLedger: [],
    europeanQualification: initialEuropeanQualification,
    // Base quinquenal real sembrada: el ranking no depende de una sola
    // temporada simulada (España no puede caer a previa de Champions).
    associationCoefficientHistory: seededEuropeanCoefficientHistory([]).history,

    fixtures,
    standings,
    currentMatchday,

    lineups,

    formations: {
      ...formations,
      [myTeamId]: initialUserSetup.formation,
    },

    substitutes: {
      ...substitutes,
      [myTeamId]: initialUserBench,
    },

    suspensions,

    cupFixtures,
    cupChampion,

    cupDrawPending: null,

    pendingBackgroundSims: [],

    uclFixtures: ucl,

    uclChampion: null,

    ucl: null,

    uelFixtures: [],
    ueclFixtures: [],
    uelChampion: null,
    ueclChampion: null,
    uelPrizesAwarded: [],
    ueclPrizesAwarded: [],
    financialIncomeLedger: [],
    uel: null,
    uecl: null,
    libertadores: null,
    sudamericana: null,
    libertadoresFixtures: [],
    sudamericanaFixtures: [],
    libertadoresChampion: null,
    sudamericanaChampion: null,
    libertadoresPrizesAwarded: [],
    sudamericanaPrizesAwarded: [],
    afc: null,
    afcFixtures: [],
    afcChampion: null,
    afcPrizesAwarded: [],
    faseL: null,
    faseLQualification: initialFaseLQualification,
    mailbox: createEmptyMailbox(),
    leagueParallelTables,
  };

  // El premio de participación se acredita al arrancar la campaña (1 de julio),
  // cuando las plazas europeas ya están determinadas; no debe esperar al primer partido.
  const created = initializeFaseLCompetitions(
    grantAfcParticipation(
      grantSouthAmericanParticipation(
        grantEuropeanParticipationAtSeasonStart(
          initializeAfcCompetition(initializeSouthAmericanCompetitions(initialSave)),
        ),
      ),
    ),
  );
  stripLegacySettings(created as Record<string, unknown>);
  return created;
}

/* ============================================================







 *  SIMULATION CORE







 * ============================================================ */

// Discipline/suspension helpers ------------------------------------------------

function suspensionAppliesToCompetition(
  suspension: Partial<Suspension> | undefined,
  competition: SuspensionCompetition,
): boolean {
  // Legacy suspensions had no competition field. They were generated by the
  // old league-based system, so treat them as league suspensions on migration.
  return (suspension?.competition ?? "league") === competition;
}

function consumeSuspensionsForFixture(
  save: SaveGame,
  teamIds: string[],
  competition: SuspensionCompetition,
): SaveGame {
  // Este helper se ejecuta para cada partido. No debe clonar la partida
  // completa: el caller ya trabaja sobre un snapshot mutable.
  save.suspensions ??= {};

  for (const teamId of teamIds) {
    const suspensions = save.suspensions[teamId];
    if (!Array.isArray(suspensions) || suspensions.length === 0) continue;

    save.suspensions[teamId] = suspensions
      .map((s: Suspension) =>
        suspensionAppliesToCompetition(s, competition)
          ? {
              ...s,
              competition: s.competition ?? competition,
              matchdaysRemaining: s.matchdaysRemaining - 1,
            }
          : s.competition
            ? s
            : { ...s, competition: "league" as const },
      )
      .filter((s: Suspension) => s.matchdaysRemaining > 0);
  }

  return save;
}

function addSuspension(
  save: SaveGame,
  teamId: string,
  playerId: string,
  playerName: string,
  competition: SuspensionCompetition,
  matchdaysRemaining: number,
): SaveGame {
  const next = save;
  next.suspensions ??= {};
  const list = (next.suspensions[teamId] ??= []);
  const normalizedLength = Math.max(1, Math.floor(matchdaysRemaining));
  const existing = list.find(
    (s) => s.playerId === playerId && suspensionAppliesToCompetition(s, competition),
  );

  if (existing) {
    existing.competition = competition;
    existing.matchdaysRemaining = Math.max(existing.matchdaysRemaining || 0, normalizedLength);
    existing.playerName = playerName || existing.playerName;
  } else {
    list.push({
      playerId,
      playerName,
      competition,
      matchdaysRemaining: normalizedLength,
    });
  }

  return next;
}

function directRedSuspensionLength(competition: SuspensionCompetition): number {
  // National cup and all European competitions: every direct red = exactly one match.
  if (
    competition === "cup" ||
    competition === "ucl" ||
    competition === "uel" ||
    competition === "uecl"
  )
    return 1;

  // League direct reds: 75% 1 match, 15% 2, 7.5% 3, 2.5% 4.
  const roll = Math.random();
  if (roll < 0.75) return 1;
  if (roll < 0.9) return 2;
  if (roll < 0.975) return 3;
  return 4;
}

function processRedCards(
  save: SaveGame,
  cards: CardEvent[],
  homeTeamId: string,
  awayTeamId: string,
  competition: SuspensionCompetition,
): SaveGame {
  const next: SaveGame = save;

  for (const card of cards) {
    if (card.cardType !== "red" && !card.isSecondYellow) continue;

    const teamId = card.team === "home" ? homeTeamId : awayTeamId;
    const suspensionLength = card.isSecondYellow ? 1 : directRedSuspensionLength(competition);

    addSuspension(next, teamId, card.playerId, card.playerName, competition, suspensionLength);

    console.log(
      `Red card for ${card.playerName} (${teamId}) in ${competition}: ${suspensionLength} match suspension`,
    );
  }

  return next;
}

function processAccumulatedYellowSuspension(
  save: SaveGame,
  playerId: string,
  teamId: string,
  competition: SuspensionCompetition,
): SaveGame {
  const store = usePlayersStore.getState();
  const stats = store.stats[playerId];
  if (!stats || stats.accumulatedYellowCards < 5) return save;

  const p = store.getSimPlayer(playerId);
  if (!p) return save;

  addSuspension(save, teamId, playerId, p.name, competition, 1);
  store.resetAccumulatedYellowCards(playerId);
  return save;
}

// Kept only for compatibility with older callers. New suspension logic is
// consumed by the competition of each completed fixture, not by global
// matchday increments.
export function getSuspendedPlayerIdsForCompetition(
  save: SaveGame,
  teamId: string,
  competition: SuspensionCompetition,
): Set<string> {
  const suspensions = save.suspensions?.[teamId] ?? [];
  return new Set(
    suspensions
      .filter((s) => s.matchdaysRemaining > 0 && suspensionAppliesToCompetition(s, competition))
      .map((s) => s.playerId),
  );
}

export function getSuspensionForPlayer(
  save: SaveGame,
  teamId: string,
  playerId: string,
  competition: SuspensionCompetition,
): Suspension | undefined {
  return (save.suspensions?.[teamId] ?? []).find(
    (s) =>
      s.playerId === playerId &&
      s.matchdaysRemaining > 0 &&
      suspensionAppliesToCompetition(s, competition),
  );
}

// Cheap copy-on-write snapshot for interactive actions. The old code cloned
// the whole career with JSON.parse(JSON.stringify(save)), which meant a single
// button click had to copy every fixture, player-related map and historical
// result accumulated so far. Only maps that are commonly written by the
// simulation are shallow-copied here; the caller clones the one fixture list
// it is actually going to modify.
function createFastMutationSnapshot(save: SaveGame): SaveGame {
  return {
    ...save,
    fixtures: { ...save.fixtures },
    standings: { ...save.standings },
    cupFixtures: { ...save.cupFixtures },
    uclFixtures: Array.isArray(save.uclFixtures) ? [...save.uclFixtures] : [],
    uelFixtures: Array.isArray(save.uelFixtures) ? [...save.uelFixtures] : [],
    ueclFixtures: Array.isArray(save.ueclFixtures) ? [...save.ueclFixtures] : [],
    libertadoresFixtures: Array.isArray(save.libertadoresFixtures)
      ? [...save.libertadoresFixtures]
      : [],
    sudamericanaFixtures: Array.isArray(save.sudamericanaFixtures)
      ? [...save.sudamericanaFixtures]
      : [],
    afcFixtures: Array.isArray(save.afcFixtures) ? [...save.afcFixtures] : [],
    libertadores: save.libertadores ? { ...save.libertadores } : save.libertadores,
    sudamericana: save.sudamericana ? { ...save.sudamericana } : save.sudamericana,
    afc: save.afc ? { ...save.afc } : save.afc,
    faseL: save.faseL
      ? {
          ...save.faseL,
          fixtures: [...save.faseL.fixtures],
          competitions: Object.fromEntries(
            Object.entries(save.faseL.competitions).map(([id, comp]) => [id, { ...comp }]),
          ),
          prizesAwarded: [...(save.faseL.prizesAwarded ?? [])],
        }
      : save.faseL,
    financialIncomeLedger: Array.isArray(save.financialIncomeLedger)
      ? [...save.financialIncomeLedger]
      : [],
    uelPrizesAwarded: Array.isArray(save.uelPrizesAwarded) ? [...save.uelPrizesAwarded] : [],
    ueclPrizesAwarded: Array.isArray(save.ueclPrizesAwarded) ? [...save.ueclPrizesAwarded] : [],
    currentMatchday: { ...save.currentMatchday },
    formations: { ...(save.formations ?? {}) },
    lineups: { ...(save.lineups ?? {}) },
    substitutes: { ...(save.substitutes ?? {}) },
    suspensions: Object.fromEntries(
      Object.entries(save.suspensions ?? {}).map(([teamId, list]) => [
        teamId,
        Array.isArray(list) ? list.map((item) => ({ ...item })) : [],
      ]),
    ),
    ucl: save.ucl
      ? {
          ...save.ucl,
          table: Array.isArray(save.ucl.table)
            ? save.ucl.table.map((entry) => ({ ...entry }))
            : save.ucl.table,
          knockoutSeedRanks: save.ucl.knockoutSeedRanks
            ? { ...save.ucl.knockoutSeedRanks }
            : save.ucl.knockoutSeedRanks,
        }
      : save.ucl,
    uel: save.uel
      ? {
          ...save.uel,
          table: Array.isArray(save.uel.table)
            ? save.uel.table.map((e) => ({ ...e }))
            : save.uel.table,
          bracket: (save.uel.bracket ?? []).map((b) => ({ ...b })),
          knockoutSeedRanks: save.uel.knockoutSeedRanks
            ? { ...save.uel.knockoutSeedRanks }
            : save.uel.knockoutSeedRanks,
        }
      : save.uel,
    uecl: save.uecl
      ? {
          ...save.uecl,
          table: Array.isArray(save.uecl.table)
            ? save.uecl.table.map((e) => ({ ...e }))
            : save.uecl.table,
          bracket: (save.uecl.bracket ?? []).map((b) => ({ ...b })),
          knockoutSeedRanks: save.uecl.knockoutSeedRanks
            ? { ...save.uecl.knockoutSeedRanks }
            : save.uecl.knockoutSeedRanks,
        }
      : save.uecl,
  };
}

/**
 * Commits discipline from a live fixture without replaying the rest of the
 * match statistics. Live matches are marked `liveCommitted`, so the normal
 * matchday simulator intentionally skips them; therefore red-card sanctions
 * must be committed explicitly when the live chronicle is finalized.
 *
 * This is idempotent through `disciplineCommitted`, which also protects older
 * flows that may call the finalization path more than once.
 */
export function commitLiveFixtureDiscipline(save: SaveGame, fixtureId: string): SaveGame {
  let next: SaveGame = createFastMutationSnapshot(save);
  next.suspensions ??= {};

  let target: Fixture | undefined;
  let result: any;
  let competition: import("@/lib/season").Competition | undefined;
  let applyResultToFixture: ((updated: any) => void) | null = null;

  const leagueList = next.fixtures?.[next.myLeague] ?? [];
  const leagueIndex = leagueList.findIndex((f) => f.id === fixtureId);
  if (leagueIndex >= 0) {
    next.fixtures[next.myLeague] = [...leagueList];
    const mutableLeagueList = next.fixtures[next.myLeague];
    target = mutableLeagueList[leagueIndex];
    result = target.result;
    competition = "league";
    applyResultToFixture = (updated) => {
      next.fixtures[next.myLeague][leagueIndex] = { ...target!, result: updated };
    };
  }

  if (!target) {
    for (const [lg, list] of Object.entries(next.cupFixtures ?? {})) {
      if (!Array.isArray(list)) continue;
      const index = list.findIndex((f) => f.id === fixtureId);
      if (index >= 0) {
        next.cupFixtures[lg as LeagueId] = [...list];
        const mutableCupList = next.cupFixtures[lg as LeagueId];
        target = mutableCupList[index];
        result = target.result;
        competition = "cup";
        applyResultToFixture = (updated) => {
          next.cupFixtures[lg as LeagueId][index] = { ...target!, result: updated };
        };
        break;
      }
    }
  }

  if (!target && Array.isArray(next.uclFixtures)) {
    const index = next.uclFixtures.findIndex((f) => f.id === fixtureId);
    if (index >= 0) {
      target = next.uclFixtures[index];
      result = target.result;
      competition = "ucl";
      applyResultToFixture = (updated) => {
        next.uclFixtures[index] = { ...target!, result: updated };
      };
    }
  }

  if (!target || !result || !competition || !applyResultToFixture) return next;
  if (result.disciplineCommitted) return next;

  const cards: CardEvent[] = Array.isArray(result.cards) ? result.cards : [];
  if (cards.length > 0) {
    next = processRedCards(next, cards, target.homeId, target.awayId, competition);

    const playerStore = usePlayersStore.getState();
    for (const card of cards) {
      if (card.cardType === "yellow") {
        playerStore.recordYellowCard(card.playerId);
        playerStore.incrementAccumulatedYellowCards(card.playerId);
        const player = playerStore.getSimPlayer(card.playerId);
        if (player) {
          next = processAccumulatedYellowSuspension(
            next,
            card.playerId,
            player.teamId,
            competition,
          );
        }
      } else if (card.isSecondYellow) {
        // A second-yellow red also counts as the player's second yellow.
        playerStore.recordYellowCard(card.playerId);
        playerStore.incrementAccumulatedYellowCards(card.playerId);
      }
      playerStore.recordRedCard(card.playerId);
    }
  }

  applyResultToFixture({ ...result, disciplineCommitted: true });
  return next;
}

/**
 * Reloj del partido (auditoría avance 29-12-2026): en garantía final,
 * layered y puesta al día se simulan en una sola pasada partidos de
 * fechas muy distintas con el `currentDate` congelado (al principio o
 * al final del salto). Evaluar lesiones/energía a `currentDate` dejaba
 * fuera a quien ya había vuelto para el partido, alineaba a quien
 * estaba de baja ese día y drenaba la energía partido tras partido sin
 * los +5/día entre fechas (Madrid 7/11 a energía 0 en la garantía,
 * Ceuta 5/11 en layered). Todo once/banquillo de un fixture se evalúa
 * a la fecha DEL FIXTURE.
 */
function validFixtureClockDate(value: unknown): string | undefined {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

function fixtureClockDate(
  save: SaveGame,
  context: CpuFixtureContext | null | undefined,
): string | undefined {
  const direct = validFixtureClockDate(context?.date);
  if (direct) return direct;
  const fixtureId = (context as any)?.fixtureId;
  if (!fixtureId) return undefined;
  // Contextos antiguos sin fecha (copa layered, reparación de stats):
  // se resuelve desde el propio fixture guardado, con su fecha canónica
  // de ronda si el fixture no la lleva escrita.
  const seasonStartYear = getSeasonStartYear(save.season);
  const search = (
    lists: Array<readonly any[] | undefined>,
    kind: "league" | "cup" | "european",
  ): string | undefined => {
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      const found = list.find((f: any) => f?.id === fixtureId);
      if (!found) continue;
      const stored = validFixtureClockDate(found.date);
      if (kind === "cup") return getCupFixtureDateIso(found, seasonStartYear) ?? stored;
      if (kind === "european") {
        return (
          getEuropeanFixtureDateIso(found, found.europeanCompetition, seasonStartYear) ?? stored
        );
      }
      return stored;
    }
    return undefined;
  };
  const competition = (context as any)?.europeanCompetition ?? context?.competition;
  if (competition === "cup") {
    return search(Object.values(save.cupFixtures ?? {}), "cup");
  }
  if (competition === "ucl" || competition === "uel" || competition === "uecl") {
    return search([save.uclFixtures, save.uelFixtures, save.ueclFixtures], "european");
  }
  return (
    search(Object.values(save.fixtures ?? {}), "league") ??
    search(Object.values(save.cupFixtures ?? {}), "cup") ??
    search(
      [
        save.uclFixtures,
        save.uelFixtures,
        save.ueclFixtures,
        (save as any).libertadoresFixtures,
        (save as any).sudamericanaFixtures,
        (save as any).afcFixtures,
      ],
      "european",
    )
  );
}

/**
 * Vuelta gradual evaluada a la fecha del fixture: las vistas de jugador
 * traen recoveryDelta/relapseRisk calculados a `currentDate`; si el
 * partido es de otra fecha se clona solo a quien tiene historial de
 * lesión y cuyo estado cambia, sin tocar la vista cacheada.
 */
function withRecoveryAtFixtureDate(
  players: Player[],
  fixtureDate: string | undefined,
  currentDate: string,
): Player[] {
  if (!fixtureDate || fixtureDate === currentDate) return players;
  let changed = false;
  const mapped = players.map((player) => {
    if (!player.injuredUntilDate) return player;
    const recovery = recoveryState(player, fixtureDate);
    if (
      recovery.delta === (player.recoveryDelta ?? 0) &&
      recovery.relapseRisk === (player.relapseRisk ?? 0)
    ) {
      return player;
    }
    changed = true;
    return { ...player, recoveryDelta: recovery.delta, relapseRisk: recovery.relapseRisk };
  });
  return changed ? mapped : players;
}

export function getStartersWithFormation(
  ...args: Parameters<typeof getStartersWithFormationImpl>
): ReturnType<typeof getStartersWithFormationImpl> {
  return measureCalendarJumpPhase("simulation.starters", () =>
    getStartersWithFormationImpl(...args),
  );
}
function getStartersWithFormationImpl(
  save: SaveGame,
  teamId: string,
  options?: { randomFormation?: boolean; fixture?: CpuFixtureContext | null },
): { players: Player[]; formation: FormationName } {
  // Be defensive when this helper is called with a legacy/incomplete save.
  // Match preview needs these maps even for CPU teams.
  save.formations ??= {};
  save.lineups ??= {};
  save.suspensions ??= {};

  let store = usePlayersStore.getState();

  store.init();

  // Energía del usuario recuperada hasta la fecha del partido antes de
  // materializar su once: entre partidos de una misma pasada (garantía,
  // layered, puesta al día) median días que el reloj congelado no
  // contaba. Solo su equipo: la CPU sigue sin fatiga entre partidos.
  const fixtureDate = fixtureClockDate(save, options?.fixture);
  if (fixtureDate && teamId === save.myTeamId) {
    store.recoverPlayerEnergyToDate(fixtureDate);
    store = usePlayersStore.getState();
  }

  const team = teamById(teamId);

  if (!team) return { players: [], formation: "Táctica 4-4-2" };

  const lg = team.league;

  const md = save.currentMatchday[lg] ?? 1;

  const lineup = save.lineups[teamId] ?? [];

  const suspensions = save.suspensions[teamId] ?? [];
  let matchCompetition =
    (options?.fixture as any)?.europeanCompetition ?? options?.fixture?.competition ?? "league";
  const fixtureId = (options?.fixture as any)?.fixtureId;
  // Con competición doméstica explícita el escaneo continental (spread de
  // ~1.000 fixtures por equipo-partido) no puede aportar nada: los ids de
  // liga/copa no colisionan con los continentales. Sin competición en el
  // contexto se mantiene la búsqueda, que es quien la descubre.
  const explicitCompetition =
    Boolean(options?.fixture?.competition) ||
    Boolean((options?.fixture as any)?.europeanCompetition);
  if (fixtureId && !explicitCompetition) {
    const europeanFixture =
      (save.uclFixtures ?? []).find((f: any) => f?.id === fixtureId) ??
      (save.uelFixtures ?? []).find((f: any) => f?.id === fixtureId) ??
      (save.ueclFixtures ?? []).find((f: any) => f?.id === fixtureId) ??
      ((save as any).libertadoresFixtures ?? []).find((f: any) => f?.id === fixtureId) ??
      ((save as any).sudamericanaFixtures ?? []).find((f: any) => f?.id === fixtureId) ??
      ((save as any).afcFixtures ?? []).find((f: any) => f?.id === fixtureId);
    if (europeanFixture?.europeanCompetition) {
      matchCompetition = europeanFixture.europeanCompetition;
    }
  }

  const suspendedPlayerIds = new Set(
    suspensions
      .filter(
        (s) => s.matchdaysRemaining > 0 && suspensionAppliesToCompetition(s, matchCompetition),
      )
      .map((s) => s.playerId),
  );

  // Camino temprano CPU (salto largo): si hay plan del mes válido, se sirve
  // sin materializar la plantilla entera; solo se materializa el once.
  if (teamId !== save.myTeamId && !options?.randomFormation && options?.fixture) {
    const earlyContext = normalizeCpuFixtureContext(teamId, options.fixture);
    const earlyDate =
      earlyContext?.date && /^\d{4}-\d{2}-\d{2}$/.test(earlyContext.date)
        ? earlyContext.date
        : store.currentDate;
    const earlyImportant = classifyImportantCheap(team, earlyContext, earlyDate);
    if (earlyImportant !== null && !(earlyContext?.isCongested && !earlyImportant)) {
      const earlyUnavailable = suspendedPlayerIds;
      const served = measureCalendarJumpPhase("simulation.starters.earlyServe", () =>
        serveCpuXiPlan(
        teamId,
        earlyImportant,
        save.formations[teamId] as FormationName | undefined,
        earlyUnavailable,
        earlyDate,
        ),
      );
      if (served) {
        const earlyPlayers = buildAiMatchSquad(
          teamId,
          measureCalendarJumpPhase("simulation.starters.materialise", () =>
            served.ids.map((id) => store.getSimPlayer(id)).filter((p): p is Player => !!p),
          ),
          earlyUnavailable,
          undefined,
          served.formation,
        );
        if (earlyPlayers.length === 11) {
          if (
            !save.formations[teamId] ||
            !isSensibleAiFormation(save.formations[teamId] as FormationName)
          ) {
            save.formations[teamId] = served.formation;
          }
          return {
            players: withRecoveryAtFixtureDate(earlyPlayers, fixtureDate, store.currentDate),
            formation: served.formation,
          };
        }
      }
    }
  }

  const squad = withRecoveryAtFixtureDate(
    measureCalendarJumpPhase("simulation.starters.squad", () => store.getSimSquad(teamId)),
    fixtureDate,
    store.currentDate,
  );

  // Lesionados a fecha del fixture, no al reloj congelado de la pasada.
  const clockDate = fixtureDate ?? store.currentDate;
  const injuredIds = new Set(
    squad.filter((p) => isPlayerInjuredAtDate(p, clockDate, md)).map((p) => p.id),
  );

  const unavailable = new Set([...suspendedPlayerIds, ...injuredIds]);

  // Solo el equipo del usuario tiene una alineación persistente.
  // Los equipos CPU deben generar su XI desde la plantilla ACTUAL de la partida,
  // para que los fichajes, lesiones y sanciones se reflejen inmediatamente.
  const isUserTeam = teamId === save.myTeamId;

  if (!isUserTeam || lineup.length === 0 || options?.randomFormation) {
    // `save.formations[teamId]` representa la formación FAVORITA del club,
    // no una formación obligatoria. En cada partido la IA puede escoger otra
    // dentro del catálogo de su estilo, manteniendo la favorita como opción
    // con mayor probabilidad.
    // No recorrer todo el calendario al simular un fixture: los contextos
    // explícitos son frecuentes durante el avance de jornada. La densidad se
    // calcula en findNextCpuFixture cuando el motor necesita descubrir el partido.
    const fixtureContext = options?.fixture
      ? normalizeCpuFixtureContext(teamId, options.fixture)
      : findNextCpuFixture(save, teamId);
    const rotationSeed = `${save.season}:${teamId}:${fixtureContext?.fixtureId ?? save.currentMatchday[lg] ?? 0}`;
    let workingSquad = squad;
    let selection = measureCalendarJumpPhase("simulation.starters.generateXI", () =>
      generateCPUXI(
        workingSquad,
      unavailable,
      team,
      save.formations[teamId] as FormationName | undefined,
        rotationSeed,
        fixtureContext,
      ),
    );
    let formation = selection.formation;
    let players = buildAiMatchSquad(
      teamId,
      selection.ids.map((id) => store.getSimPlayer(id)).filter((p): p is Player => !!p),
      unavailable,
      workingSquad,
      formation,
    );

    // Las plantillas de IA pueden quedarse cortas para una jornada concreta
    // por lesiones/sanciones o por una distribución de posiciones incompleta.
    // Antes de dejar la jornada bloqueada, promocionamos canteranos de la
    // demarcación exacta que falta y volvemos a resolver el XI completo.
    const emergencyMatchDate =
      fixtureContext?.date ??
      (/^\d{4}-\d{2}-\d{2}$/.test(String(store.currentDate ?? ""))
        ? String(store.currentDate)
        : `${Number(String(save.season ?? "").split(/[/-]/)[0]) || 2026}-08-14`);
    const getMissingPositions = (): PosCode[] => {
      // El solver devuelve `ids: []` cuando el XI es parcial, pero ya informa
      // exactamente qué huecos no pudo cubrir en `missingPositions`. No hay
      // que interpretar ese array vacío como si faltaran los once puestos:
      // hacerlo promocionaba juveniles innecesarios de posiciones ya cubiertas.
      const solverMissing = [...new Set(selection.missingPositions ?? [])];
      if (solverMissing.length) return solverMissing;

      // Si el XI parecía completo pero algún ID no se pudo materializar o
      // validar, localizar solo los slots afectados.
      const slots = Object.keys(FORMATION_COORDINATES[selection.formation] ?? {});
      const invalidSlots: PosCode[] = [];
      for (let index = 0; index < slots.length; index += 1) {
        const required = slotPosCode(slots[index]);
        const playerId = selection.ids[index];
        const player = playerId ? store.getSimPlayer(playerId) : undefined;
        if (!player || !player.positions?.includes(required)) invalidSlots.push(required);
      }
      return [...new Set(invalidSlots.length ? invalidSlots : slots.map(slotPosCode))];
    };
    if (players.length !== 11 && teamId !== save.myTeamId) {
      const triedWithoutCandidate = new Set<PosCode>();
      let promotionAttempts = 0;
      const maxAttempts = 11;

      while (players.length !== 11 && promotionAttempts < maxAttempts) {
        const requiredPosition = getMissingPositions().find(
          (position) => !triedWithoutCandidate.has(position),
        );
        if (!requiredPosition) break;
        promotionAttempts += 1;
        const promoted = promoteAcademyPlayerForMatchPosition(
          teamId,
          emergencyMatchDate,
          requiredPosition,
        );
        if (!promoted) {
          triedWithoutCandidate.add(requiredPosition);
          continue;
        }

        workingSquad = store.getSimSquad(teamId);
        selection = generateCPUXI(
          workingSquad,
          unavailable,
          team,
          formation,
          `${rotationSeed}:academy:${promotionAttempts}`,
          fixtureContext,
        );
        formation = selection.formation;
        players = buildAiMatchSquad(
          teamId,
          selection.ids.map((id) => store.getSimPlayer(id)).filter((p): p is Player => !!p),
          unavailable,
          workingSquad,
          formation,
        );
        // Si sigue faltando la misma posición, puede hacer falta más de un
        // canterano de esa demarcación; no bloquear un segundo hueco idéntico.
      }
    }

    if (
      !save.formations[teamId] ||
      !isSensibleAiFormation(save.formations[teamId] as FormationName)
    ) {
      // Si el guardado antiguo no tenía favorita, guardar la formación que
      // acaba de superar la asignación óptima y mantener compatibilidad.
      save.formations[teamId] = formation;
    }

    if (players.length !== 11) {
      warnOnce(
        `lineup-xi:${teamId}:${emergencyMatchDate}`,
        `[lineup] No se pudo completar un XI legal para ${team.name} (${teamId}, ${emergencyMatchDate}, plantilla ${workingSquad.length}, faltan ${(selection.missingPositions ?? []).join(",") || "?"}); el partido se resolverá por fallback si hace falta.`,
      );
    }

    return {
      players: withRecoveryAtFixtureDate(players, fixtureDate, store.currentDate),
      formation,
    };
  }

  // Once del usuario (29-12-2026): se respeta tal cual lo guardó —rotaciones,
  // descansos, jóvenes y formación, también de tres centrales, que el filtro
  // de formaciones IA descartaba— en salto, avance diario y saltar al final,
  // igual que al entrar a jugar. Solo se sustituye en su hueco a quien no
  // puede jugar (lesión, sanción, vendido/cedido): primero el suplente que
  // dejó en el banquillo de esa demarcación, luego el mejor natural de la
  // plantilla y, si no queda natural, el más parecido de su línea sin
  // cambiar la formación ni reordenar el resto. Si ni así hay once, se
  // devuelve lo disponible y el fallback anti-bloqueo resuelve el partido;
  // la decisión del canterano automático sigue sin implementarse.
  const savedFormation = save.formations[teamId] as FormationName | undefined;
  const preferredFormation =
    savedFormation && Object.keys(FORMATION_COORDINATES[savedFormation] ?? {}).length === 11
      ? savedFormation
      : "Táctica 4-4-2";
  const slotKeys = Object.keys(FORMATION_COORDINATES[preferredFormation] ?? {});
  const eligible = squad.filter((player) => !unavailable.has(player.id));
  const used = new Set<string>();
  const repairedIds: string[] = [];
  const eligibleById = new Map(eligible.map((player) => [player.id, player]));
  const orderedEligible = [...eligible].sort(
    (a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0),
  );
  const benchOrder = (save.substitutes?.[teamId] ?? [])
    .map((id) => eligibleById.get(id))
    .filter((player): player is Player => !!player);
  const lineOf = (position: string): string =>
    position === "GK"
      ? "GK"
      : ["DFC", "LD", "LI", "CAD", "CAI"].includes(position)
        ? "DEF"
        : ["MCD", "MC", "MCO", "MD", "MI"].includes(position)
          ? "MID"
          : "FWD";
  const forcedSlots: string[] = [];

  if (slotKeys.length === 11) {
    // Primero los guardados disponibles, en su hueco, aunque jueguen fuera
    // de su demarcación natural: es la elección del usuario, como en vivo.
    for (let index = 0; index < slotKeys.length; index++) {
      const savedPlayer = eligibleById.get(lineup[index] ?? "");
      if (savedPlayer && !used.has(savedPlayer.id)) {
        used.add(savedPlayer.id);
        repairedIds[index] = savedPlayer.id;
      }
    }
    for (let index = 0; index < slotKeys.length; index++) {
      if (repairedIds[index]) continue;
      const required = slotPosCode(slotKeys[index]);
      const chosen =
        benchOrder.find(
          (player) => !used.has(player.id) && player.positions?.includes(required),
        ) ??
        orderedEligible.find(
          (player) => !used.has(player.id) && player.positions?.includes(required),
        ) ??
        benchOrder.find(
          (player) =>
            !used.has(player.id) &&
            player.positions?.some((position) => lineOf(position) === lineOf(required)),
        ) ??
        orderedEligible.find(
          (player) =>
            !used.has(player.id) &&
            player.positions?.some((position) => lineOf(position) === lineOf(required)),
        ) ??
        benchOrder.find((player) => !used.has(player.id)) ??
        orderedEligible.find((player) => !used.has(player.id));
      if (!chosen) continue;
      if (!chosen.positions?.includes(required)) {
        forcedSlots.push(`${chosen.name} de ${required}`);
      }
      used.add(chosen.id);
      repairedIds[index] = chosen.id;
    }
  }

  const players = repairedIds
    .map((id) => eligibleById.get(id))
    .filter((player): player is Player => !!player);
  let lineupNotice: string | undefined;
  if (forcedSlots.length > 0 || players.length !== 11) {
    lineupNotice =
      players.length === 11
        ? `Tu once guardado no se podía alinear tal cual y se completó sin cambiar tu formación: ${forcedSlots.join(", ")}.`
        : `Tu once guardado quedó imposible: solo había ${players.length} jugadores disponibles y el partido se resolvió sin bloquear el avance.`;
    const fixtureId = options?.fixture?.fixtureId;
    const noticeDate =
      options?.fixture?.date && /^\d{4}-\d{2}-\d{2}$/.test(options.fixture.date)
        ? options.fixture.date
        : store.currentDate;
    if (fixtureId) {
      save.seasonNotifications = appendSeasonInboxNotification(
        save.seasonNotifications ?? [],
        {
          id: `${save.season}:lineup_completed:${fixtureId}`,
          type: "lineup_completed",
          season: save.season,
          date: noticeDate,
          teamId,
          message: lineupNotice,
          read: false,
        },
      );
    }
  }
  return {
    players: withRecoveryAtFixtureDate(players, fixtureDate, store.currentDate),
    formation: preferredFormation,
    lineupNotice,
  } as {
    players: Player[];
    formation: FormationName;
    lineupNotice?: string;
  };
}

/**
 * Final validation for the slot-ordered XI produced by the positional solver.
 * It never adds arbitrary or unavailable players to reach eleven.
 */
export function buildAiMatchSquad(
  _teamId: string,
  preferred: Player[],
  unavailable: Set<string> = new Set(),
  roster?: Player[],
  formation?: FormationName,
): Player[] {
  // `preferred` is already a slot-ordered, full XI produced by the positional
  // assignment solver. Do not append arbitrary reserves or unavailable players:
  // doing so can put a defender up front or bring on a suspended/injured player.
  const rosterIds = roster ? new Set(roster.map((player) => player.id)) : null;
  const selected = preferred.filter(
    (player) =>
      !!player?.id && !unavailable.has(player.id) && (!rosterIds || rosterIds.has(player.id)),
  );
  if (selected.length !== 11 || new Set(selected.map((player) => player.id)).size !== 11) return [];
  if (formation && !isXIPositionallyCoherent(selected, formation)) return [];
  return selected;
}

export function getStarters(
  save: SaveGame,
  teamId: string,
  options?: { fixture?: CpuFixtureContext | null },
): Player[] {
  // All match-entry paths share the same competition-aware, position-safe XI
  // builder so league, domestic cups and European fixtures cannot diverge.
  return getStartersWithFormation(save, teamId, options).players;
}

/** Banquillo simulado de 12 convocados (29-12-2026): antes se recortaba a 7 y los puestos 8-12 no existían al simular/saltar. */
function getCupSimulationBench(
  save: SaveGame,
  teamId: string,
  xi: Player[],
  competition: SuspensionCompetition = "cup",
  fixtureDate?: string,
): Player[] {
  const configured = getBenchForTeam(save, teamId, xi, competition, fixtureDate);
  if (configured.length > 0) return configured;

  // Cup simulation must still have legal substitutes even in the preliminary
  // rounds and in older saves that never stored a manual bench. This fallback
  // only affects the simulation engine; Dirección de equipo keeps its normal
  // rule of not promoting Reservas automatically.
  const store = usePlayersStore.getState();
  const xiIds = new Set(xi.map((p) => p.id));
  const suspensions = save.suspensions?.[teamId] ?? [];
  const suspended = new Set(
    suspensions
      .filter((s) => s.matchdaysRemaining > 0 && suspensionAppliesToCompetition(s, competition))
      .map((s) => s.playerId),
  );
  const team = teamById(teamId);
  const md = team ? (save.currentMatchday[team.league] ?? 1) : 1;
  // Lesionados a fecha del fixture, no al reloj congelado de la pasada.
  const clockDate = validFixtureClockDate(fixtureDate) ?? store.currentDate;
  const eligible = store
    .getSimSquad(teamId)
    .filter(
      (p) => !xiIds.has(p.id) && !suspended.has(p.id) && !isPlayerInjuredAtDate(p, clockDate, md),
    )
    .sort((a, b) => b.rating - a.rating);
  const bench = eligible.slice(0, 12);
  const keeper = eligible.find((p) => Array.isArray(p.positions) && p.positions.includes("GK"));
  if (keeper && !bench.some((p) => p.id === keeper.id)) {
    if (bench.length >= 12) bench[bench.length - 1] = keeper;
    else bench.push(keeper);
  }
  return withRecoveryAtFixtureDate(bench, validFixtureClockDate(fixtureDate), store.currentDate);
}

export function getBenchForTeam(
  save: SaveGame,
  teamId: string,
  xi: Player[],
  competition: SuspensionCompetition = "league",
  fixtureDate?: string,
): Player[] {
  const clockDate = validFixtureClockDate(fixtureDate);
  // Banquillo del usuario con la energía recuperada a fecha del partido
  // (idempotente si el once ya la recuperó en getStartersWithFormation).
  if (clockDate && teamId === save.myTeamId) {
    usePlayersStore.getState().recoverPlayerEnergyToDate(clockDate);
  }
  const bench = getBenchForTeamImpl(save, teamId, xi, competition, clockDate);
  return withRecoveryAtFixtureDate(
    bench,
    clockDate,
    usePlayersStore.getState().currentDate,
  );
}

function getBenchForTeamImpl(
  save: SaveGame,
  teamId: string,
  xi: Player[],
  competition: SuspensionCompetition = "league",
  fixtureDate?: string,
): Player[] {
  const store = usePlayersStore.getState();
  store.init();

  const team = teamById(teamId);
  if (!team) return [];

  const lg = team.league;
  const md = save.currentMatchday[lg] ?? 1;

  const suspensions = save.suspensions[teamId] ?? [];
  const suspendedPlayerIds = new Set(
    suspensions
      .filter((s) => s.matchdaysRemaining > 0 && suspensionAppliesToCompetition(s, competition))
      .map((s) => s.playerId),
  );

  const xiIds = new Set(xi.map((p) => p.id));
  const configured = save.substitutes?.[teamId];

  // Banquillo CPU desde la foto del plan del mes (salto largo): mismo
  // criterio (convocados válidos + mejores disponibles + portero reserva)
  // sin materializar la plantilla. Si algo no cuadra, camino completo.
  if (teamId !== save.myTeamId) {
    // Plan CPU y lesionados a fecha del fixture, no al reloj congelado.
    const benchDate = fixtureDate ?? store.currentDate;
    const benchFromPlan = measureCalendarJumpPhase("simulation.benchPlan", () => {
    const plans = [true, false]
      .map((important) =>
        CPU_XI_PLANS.get(
          cpuXiPlanKey(teamId, important, save.formations?.[teamId] as FormationName | undefined),
        ),
      )
      .filter(
        (plan): plan is CpuXiPlan =>
          !!plan &&
          String(benchDate) >= plan.date &&
          plan.membershipVersion === getTeamMembershipVersion(teamId),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    const plan = plans[0];
    if (plan) {
      const unavailable = new Set(suspendedPlayerIds);
      const benchStats = store.stats;
      for (const entry of plan.pool) {
        const entryStats = benchStats[entry.id];
        if (
          entryStats &&
          ((entryStats.injuredUntilDate && entryStats.injuredUntilDate > benchDate) ||
            (!entryStats.injuredUntilDate && (entryStats.injuredUntil ?? 0) > 0))
        ) {
          unavailable.add(entry.id);
        }
      }
      const poolById = new Map(plan.pool.map((entry) => [entry.id, entry]));
      const eligible = [...plan.pool]
        .filter((entry) => !xiIds.has(entry.id) && !unavailable.has(entry.id))
        .sort((a, b) => b.rating - a.rating);
      const configuredIds = (Array.isArray(configured) ? configured : []).filter(
        (id) => poolById.has(id) && !xiIds.has(id) && !unavailable.has(id),
      );
      const combinedIds: string[] = [];
      for (const id of [...configuredIds, ...eligible.map((entry) => entry.id)]) {
        if (!combinedIds.includes(id)) combinedIds.push(id);
      }
      const benchIds = combinedIds.slice(0, 12);
      const keeper = eligible.find((entry) => entry.positions.includes("GK"));
      if (keeper && !benchIds.includes(keeper.id)) {
        if (benchIds.length >= 12) benchIds[benchIds.length - 1] = keeper.id;
        else benchIds.push(keeper.id);
      }
      const bench = benchIds
        .map((id) => store.getSimPlayer(id))
        .filter((player): player is Player => !!player && !unavailable.has(player.id));
      if (bench.length === benchIds.length) return bench;
    }
    return null;
    });
    if (benchFromPlan) return benchFromPlan;
  }

  const squad = store.getSimSquad(teamId);
  const clockDate = fixtureDate ?? store.currentDate;
  const injuredIds = new Set(
    squad.filter((p) => isPlayerInjuredAtDate(p, clockDate, md)).map((p) => p.id),
  );
  const unavailable = new Set([...suspendedPlayerIds, ...injuredIds]);


  // Respeta los suplentes elegidos y completa automáticamente con reservas
  // disponibles cuando hay bajas, evitando banquillos vacíos en simulaciones.
  if (teamId === save.myTeamId) {
    const configuredPlayers = (Array.isArray(configured) ? configured : [])
      .map((id) => squad.find((p) => p.id === id))
      .filter((p): p is Player => !!p)
      .filter((p) => !xiIds.has(p.id) && !unavailable.has(p.id));
    const eligible = squad
      .filter((p) => !xiIds.has(p.id) && !unavailable.has(p.id))
      .sort((a, b) => b.rating - a.rating);
    // Convocatoria completa de 12: se respeta tal cual, en su orden, sin
    // cambiar al duodécimo por un portero reserva no convocado.
    if (configuredPlayers.length >= 12) return configuredPlayers.slice(0, 12);
    const combined = [
      ...new Map([...configuredPlayers, ...eligible].map((p) => [p.id, p])).values(),
    ];
    const bench = combined.slice(0, 12);
    const keeper = eligible.find((p) => isGoalkeeper(p.positions));
    if (keeper && !bench.some((p) => p.id === keeper.id)) {
      if (bench.length >= 12) bench[bench.length - 1] = keeper;
      else bench.push(keeper);
    }
    return bench;
  }

  // La IA conserva sus jugadores convocados válidos, pero también completa la
  // lista desde la plantilla para no quedarse sin cambios por una convocatoria
  // antigua/incompleta. Se reserva SIEMPRE un portero suplente si hay alguno
  // disponible, incluso si su valoración no entra entre los doce mejores.
  const configuredPlayers = (Array.isArray(configured) ? configured : [])
    .map((id) => squad.find((p) => p.id === id))
    .filter((p): p is Player => !!p)
    .filter((p) => !xiIds.has(p.id) && !unavailable.has(p.id));
  const eligible = squad
    .filter((p) => !xiIds.has(p.id) && !unavailable.has(p.id))
    .sort((a, b) => b.rating - a.rating);
  const combined: Player[] = [];
  const seenBench = new Set<string>();
  for (const player of [...configuredPlayers, ...eligible]) {
    if (seenBench.has(player.id)) continue;
    seenBench.add(player.id);
    combined.push(player);
  }
  const bench = combined.slice(0, 12);
  const reserveKeeper = eligible.find(
    (p) => Array.isArray(p.positions) && p.positions.includes("GK"),
  );
  if (reserveKeeper && !bench.some((p) => p.id === reserveKeeper.id)) {
    if (bench.length >= 12) bench[bench.length - 1] = reserveKeeper;
    else bench.push(reserveKeeper);
  }
  return bench;
}

/**
 * Once, banquillo y formación para un partido de LIGA simulado por el calendario
 * (avance diario o salto de fechas). Usa exactamente la misma lógica que el
 * resto del juego (`getStartersWithFormation`): el once del usuario respeta su
 * alineación guardada y su formación; la IA elige formación y jugadores por
 * posición. El orden del array coincide con los huecos de la formación.
 *
 * Si algún titular del usuario no está disponible (lesión/sanción/traspaso), se
 * sustituye EN SU HUECO por el suplente guardado de su demarcación o el mejor
 * natural, porque en una simulación automática el usuario no puede intervenir.
 */
export function getCalendarMatchTeamData(
  save: SaveGame,
  teamId: string,
  fixture: { id: string; homeTeam: string; awayTeam: string; matchday: number; date?: string },
): { players: Player[]; formation: FormationName; bench: Player[]; lineupNotice?: string } {
  const isHome = fixture.homeTeam === teamId;
  const base = getStartersWithFormation(save, teamId, {
    fixture: {
      fixtureId: fixture.id,
      opponentId: isHome ? fixture.awayTeam : fixture.homeTeam,
      isHome,
      competition: "league",
      matchday: fixture.matchday,
      date: fixture.date,
    },
  });
  // Sin regeneración CPU para el usuario: base ya trae su once, formación
  // y sustituciones en hueco. Antes este bloque lo sustituía por el mejor
  // once por media y otra formación, ignorando sus rotaciones al saltar.
  const players = base.players;

  // Nunca rellenar huecos con futbolistas fuera de posición. Si la plantilla
  // no permite un once legal, dejar constancia en vez de inventar demarcaciones.
  if (players.length !== 11) {
    console.error(`No se pudo formar un once legal de 11 jugadores para ${teamId}`, {
      fixtureId: fixture.id,
      selected: players.length,
    });
  }

  return {
    players,
    formation: base.formation,
    bench: players.length > 0 ? getBenchForTeam(save, teamId, players, "league", fixture.date) : [],
    lineupNotice: (base as any).lineupNotice,
  };
}

function isXIPositionallyCoherent(players: Player[], formation: FormationName): boolean {
  const slotKeys = Object.keys(FORMATION_COORDINATES[formation] ?? {});
  if (slotKeys.length !== 11 || players.length !== 11) return false;
  if (new Set(players.map((player) => player.id)).size !== 11) return false;
  return players.every((player, index) => {
    const required = slotPosCode(slotKeys[index]);
    return Array.isArray(player.positions) && player.positions.includes(required);
  });
}

export function squadOf(_save: SaveGame, teamId: string): Player[] {
  const store = usePlayersStore.getState();

  store.init();

  return store.getSimSquad(teamId);
}

function fixtureDisciplineCompetition(fixture: Fixture): SuspensionCompetition {
  const league = String((fixture as any).league ?? "");
  if (league === "libertadores" || league === "sudamericana" || league === "afc") return league;
  // Fase L: la ronda clasificatoria europea sanciona en su competición; supercopas,
  // Concacaf y Mundial comparten cubo de copa.
  if (fixture.faseLKind === "qualifying" && fixture.europeanCompetition)
    return fixture.europeanCompetition;
  if (fixture.faseLCompetition) return "cup";
  return (fixture.europeanCompetition ?? fixture.competition) as SuspensionCompetition;
}
export function fixtureStatsCompetition(fixture: Fixture): string {
  return fixtureDisciplineCompetition(fixture);
}

function applyMatchToStats(
  save: SaveGame,
  fixture: Fixture,
  options: Parameters<typeof applyMatchToStatsImpl>[2] = {},
): SaveGame {
  // Siempre en batch: registra ~32 jugadores por partido y fuera de batch
  // cada registro copiaba el mapa completo de stats.
  return withPlayerStatsBatch(() => applyMatchToStatsImpl(save, fixture, options));
}

function applyMatchToStatsImpl(
  save: SaveGame,
  fixture: Fixture,
  options: {
    skipPerformanceTeamId?: string;
    skipPlayerPerformanceStats?: boolean;
    /** Scheduler has already counted appearances/goals/assists, but ratings/MOTM/clean sheets are still required. */
    skipAppearanceAndScoringStats?: boolean;
    skipInjuryRecord?: boolean;
    homeXI?: Player[];
    awayXI?: Player[];
  } = {},
): SaveGame {
  if (!fixture.result) return save;

  const r = fixture.result;
  // A fixture can pass through more than one simulation/commit path during
  // long advances and live-match reconciliation. Once its match bookkeeping
  // is applied, never count the same player appearance/statistics twice.
  if (r.matchStatsApplied || hasCommittedFixtureStats(save, fixture.id)) return save;

  const statsCompetition = fixtureStatsCompetition(fixture) as never;
  const store = usePlayersStore.getState();
  const isUserFixture = fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId;
  const preMatchUserStats = isUserFixture ? { ...store.stats } : store.stats;
  const preMatchUserSuspensions = isUserFixture
    ? Object.fromEntries(
        Object.entries(save.suspensions ?? {}).map(([teamId, list]) => [
          teamId,
          (list ?? []).map((item) => ({ ...item })),
        ]),
      )
    : (save.suspensions ?? {});

  // IMPORTANT: existing suspensions must still be active while selecting the
  // XI for THIS fixture. Consuming first made a one-match ban disappear before
  // the lineup was built, allowing an expelled player to play the next match.
  let updatedSave = save;

  // El resultado ya trae el once titular real que jugó: recalcularlo aquí
  // duplicaba la selección de XI de cada partido de fondo (y podía diferir
  // si algo cambiaba entre simular y aplicar). Solo se recalcula si el
  // resultado no trae onces utilizables (saves antiguos/slim).
  const usableLineup = (lineup: unknown): Player[] | null =>
    Array.isArray(lineup) &&
    lineup.length === 11 &&
    lineup.every(
      (p: any) => p && p.id && Array.isArray(p.positions) && typeof p.teamId === "string",
    )
      ? (lineup as Player[])
      : null;
  const resultHomeXI = usableLineup((r as any).homeStartingLineup);
  const resultAwayXI = usableLineup((r as any).awayStartingLineup);
  const homeData = options.homeXI
    ? { players: options.homeXI, formation: (fixture as any).homeFormation ?? "Táctica 4-4-2" }
    : resultHomeXI
      ? { players: resultHomeXI, formation: (r as any).homeFormation ?? "Táctica 4-4-2" }
      : getStartersWithFormation(updatedSave, fixture.homeId, {
          fixture: {
            fixtureId: fixture.id,
            opponentId: fixture.awayId,
            isHome: true,
            competition: fixture.competition,
            europeanCompetition: fixture.europeanCompetition,
            matchday: fixture.matchday,
            date: (fixture as any).date,
          },
        });

  const awayData = options.awayXI
    ? { players: options.awayXI, formation: (fixture as any).awayFormation ?? "Táctica 4-4-2" }
    : resultAwayXI
      ? { players: resultAwayXI, formation: (r as any).awayFormation ?? "Táctica 4-4-2" }
      : getStartersWithFormation(updatedSave, fixture.awayId, {
          fixture: {
            fixtureId: fixture.id,
            opponentId: fixture.homeId,
            isHome: false,
            competition: fixture.competition,
            europeanCompetition: fixture.europeanCompetition,
            matchday: fixture.matchday,
            date: (fixture as any).date,
          },
        });
  const homeXI = homeData.players;
  const awayXI = awayData.players;
  if (
    typeof process !== "undefined" &&
    process.env.NODE_ENV !== "production" &&
    (homeXI.length !== 11 || awayXI.length !== 11)
  ) {
    console.warn(`[match-stats] Fixture ${fixture.id} llegó con XI incompleto`, {
      home: `${fixture.homeId}: ${homeXI.length}/11`,
      away: `${fixture.awayId}: ${awayXI.length}/11`,
    });
  }

  // The current fixture now serves any suspension that was already pending.
  // Do this AFTER XI selection but BEFORE adding sanctions generated by this
  // fixture, so today's red card is never consumed immediately.
  const disciplineCompetition = fixtureDisciplineCompetition(fixture);
  updatedSave = consumeSuspensionsForFixture(
    updatedSave,
    [fixture.homeId, fixture.awayId],
    disciplineCompetition,
  );
  // Process red cards and create suspensions for the same competition.
  if (r.cards && r.cards.length > 0) {
    updatedSave = processRedCards(
      updatedSave,
      r.cards,
      fixture.homeId,
      fixture.awayId,
      disciplineCompetition,
    );
  }

  // For a match watched live by the manager, defer the manager's own
  // appearance/minute/rating/MVP/clean-sheet stats until the real chronicle is
  // finished. The engine may have planned different substitutions up front.
  const skipTeamId = options.skipPerformanceTeamId;
  // Live matches commit player performance (appearances, goals, assists,
  // ratings, MOTM and clean sheets) from the actual chronicle in match.tsx.
  // Keep the normal post-match bookkeeping for cards/suspensions/lineups, but
  // do not run the same performance mutations a second time.
  const skipPlayerPerformanceStats = options.skipPlayerPerformanceStats === true;
  const skipAppearanceAndScoringStats =
    skipPlayerPerformanceStats || options.skipAppearanceAndScoringStats === true;
  const skipInjuryRecord = options.skipInjuryRecord === true;

  // Persist the end-of-match physical energy. For live user matches the
  // manager's own exact stamina timeline is written later by match.tsx; here
  // we intentionally persist only the opponent when a team is skipped.
  // La energía persistente solo pertenece al equipo del usuario. Los rivales
  // se consumen durante el partido, pero empiezan el siguiente con 100.
  if (r.energyAtEnd && save.myTeamId) {
    if (save.myTeamId === fixture.homeId && skipTeamId !== fixture.homeId) {
      store.setTeamMatchEnergy(fixture.homeId, r.energyAtEnd, fixture.date);
    } else if (save.myTeamId === fixture.awayId && skipTeamId !== fixture.awayId) {
      store.setTeamMatchEnergy(fixture.awayId, r.energyAtEnd, fixture.date);
    }
  }

  const teamForPlayer = (playerId: string) =>
    homeXI.some((p) => p.id === playerId) ||
    (r.substitutions ?? []).some((sub) => sub.playerInId === playerId && sub.team === "home")
      ? fixture.homeId
      : fixture.awayId;

  const minuteMap = new Map(
    (r.ratings ?? []).map((pr: any) => [pr.playerId, Number(pr.minutes) || 0]),
  );
  const participation = r.ratings?.length
    ? r.ratings.map((pr: any) => pr.playerId)
    : [
        ...homeXI.map((p) => p.id),
        ...awayXI.map((p) => p.id),
        ...(r.substitutions ?? []).map((sub) => sub.playerInId),
      ];

  if (!skipAppearanceAndScoringStats) {
    for (const playerId of [...new Set(participation)]) {
      if (skipTeamId && teamForPlayer(playerId) === skipTeamId) continue;
      store.recordAppearance(
        playerId,
        statsCompetition,
        minuteMap.has(playerId) ? minuteMap.get(playerId) : 90,
      );
    }

    // Process regular time events

    for (const ev of r.events) {
      // Own goals must never be credited to the scorer in the stats tables.
      if (ev.type === "own_goal") continue;

      store.recordGoal(ev.scorerId, statsCompetition);

      if (ev.assistId) store.recordAssist(ev.assistId, statsCompetition);
    }

    // Process extra time events (goals and assists count for stats)

    if (r.extraTime && r.extraTime.events) {
      for (const ev of r.extraTime.events) {
        if (ev.type === "own_goal") continue;

        store.recordGoal(ev.scorerId, statsCompetition);

        if (ev.assistId) store.recordAssist(ev.assistId, statsCompetition);
      }
    }
  }

  // Process cards (including those from extra time)

  for (const card of r.cards) {
    if (card.cardType === "red" || card.isSecondYellow) {
      store.recordRedCard(card.playerId, statsCompetition);

      // A second-yellow dismissal also counts as a yellow booking.
      if (card.isSecondYellow) {
        store.recordYellowCard(card.playerId, statsCompetition);
        store.incrementAccumulatedYellowCards(card.playerId);
      }
    } else if (card.cardType === "yellow") {
      store.recordYellowCard(card.playerId, statsCompetition);
      store.incrementAccumulatedYellowCards(card.playerId);

      // Keep the existing fifth-yellow suspension rule, but make it
      // competition-specific and store it under the player's actual team.
      const p = store.getSimPlayer(card.playerId);
      if (p) {
        updatedSave = processAccumulatedYellowSuspension(
          updatedSave,
          card.playerId,
          p.teamId,
          disciplineCompetition,
        );
      }
    }
  }

  if (!skipInjuryRecord) {
    for (const inj of r.injuries) {
      const p = store.getSimPlayer(inj.playerId);

      if (!p) continue;

      const teamLeague = teamById(p.teamId).league;

      const durationDays = Math.min(180, inj.durationDays ?? Math.max(7, inj.weeks * 7));
      const startDate = fixture.date || usePlayersStore.getState().currentDate;
      const untilDate = addDaysToIso(startDate, durationDays);

      store.recordInjury(
        inj.playerId,

        updatedSave.currentMatchday[teamLeague] + Math.max(1, inj.weeks),

        inj.reason,
        {
          startDate,
          untilDate,
          durationDays,
          injuryType: inj.injuryType ?? inj.diagnosis,
          injuryArea: inj.bodyPart,
        },
      );
    }
  }

  // El once guardado NO se reescribe tras lesión/roja (29-12-2026): la
  // sustitución en hueco la hace getStartersWithFormation en cada partido
  // y el titular vuelve solo al recuperarse o cumplir sanción. Antes el
  // auto-ajuste lo sacaba para siempre y metía a otro de la plantilla.

  // Clean sheets / ratings / MOTM are also performance stats. Live matches
  // already committed them from the actual chronicle, so skip this block there.
  if (!skipPlayerPerformanceStats) {
    // Clean sheets (GK of team that conceded 0)
    try {
      const homeGoals = (r.homeGoals ?? 0) + (r.extraTime?.homeGoals ?? 0);
      const awayGoals = (r.awayGoals ?? 0) + (r.extraTime?.awayGoals ?? 0);
      if (awayGoals === 0) {
        const gk = homeXI.find((p) => p.positions.includes("GK"));
        if (gk && gk.teamId !== skipTeamId) store.recordCleanSheet(gk.id, statsCompetition);
        for (const defender of homeXI.filter((p) =>
          (p.positions[0] === "MCD" || p.positions.some((pos) => ["DFC", "LD", "LI"].includes(pos))),
        )) {
          if (defender.teamId !== skipTeamId) store.recordDefensiveCleanSheet(defender.id);
        }
      }
      if (homeGoals === 0) {
        const gk = awayXI.find((p) => p.positions.includes("GK"));
        if (gk && gk.teamId !== skipTeamId) store.recordCleanSheet(gk.id, statsCompetition);
        for (const defender of awayXI.filter((p) =>
          (p.positions[0] === "MCD" || p.positions.some((pos) => ["DFC", "LD", "LI"].includes(pos))),
        )) {
          if (defender.teamId !== skipTeamId) store.recordDefensiveCleanSheet(defender.id);
        }
      }
      // MOTM: top scorer of the match (or a random starter of winner if 0-0)
      const scorerCounts: Record<string, number> = {};
      for (const ev of r.events ?? []) {
        if (ev.type === "own_goal") continue;
        scorerCounts[ev.scorerId] = (scorerCounts[ev.scorerId] ?? 0) + 1;
      }
      for (const ev of r.extraTime?.events ?? []) {
        if (ev.type === "own_goal") continue;
        scorerCounts[ev.scorerId] = (scorerCounts[ev.scorerId] ?? 0) + 1;
      }
      let motmId: string | undefined;
      let best = 0;
      for (const [pid, n] of Object.entries(scorerCounts)) {
        if (n > best) {
          best = n;
          motmId = pid;
        }
      }
      // The simulation now produces per-player ratings: the MVP is the best rated
      // player of the match, which is far more accurate than "top scorer".
      if (r.mvp?.playerId) motmId = r.mvp.playerId;
      // Match ratings feed each player's form history.
      for (const pr of r.ratings ?? []) {
        const prTeamId = pr.team === "home" ? fixture.homeId : fixture.awayId;
        if (skipTeamId && prTeamId === skipTeamId) continue;
        store.recordMatchRating(pr.playerId, pr.rating);
      }
      if (!motmId) {
        const winnerXI =
          homeGoals > awayGoals
            ? homeXI
            : awayGoals > homeGoals
              ? awayXI
              : Math.random() < 0.5
                ? homeXI
                : awayXI;
        motmId = winnerXI[Math.floor(Math.random() * winnerXI.length)]?.id;
      }
      if (motmId) {
        const motmTeamId =
          r.ratings?.find((pr) => pr.playerId === motmId)?.team === "home"
            ? fixture.homeId
            : r.ratings?.find((pr) => pr.playerId === motmId)?.team === "away"
              ? fixture.awayId
              : null;
        if (!skipTeamId || motmTeamId !== skipTeamId) {
          store.recordMotm(motmId, statsCompetition);
        }
      }
    } catch {}
  }

  // Moral del rival CPU también en la ruta del usuario (liga/copa/vivo);
  // el equipo del usuario queda excluido dentro del helper.
  applyCpuMoraleAfterMatch(store, r as SimResult, fixture.homeId, fixture.awayId, save.myTeamId);

  if (
    (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId) &&
    !r.satisfactionApplied
  ) {
    updatedSave = applyUserMatchPlayerSystems(
      updatedSave,
      fixture,
      preMatchUserStats,
      preMatchUserSuspensions,
    );
  }

  r.matchStatsApplied = true;
  addCommittedFixtureStats(updatedSave, fixture.id);
  return updatedSave;
}

function userMatchMinuteMap(fixture: Fixture, userTeamId: string): Map<string, number> {
  const result = fixture.result;
  const minutes = new Map<string, number>();
  if (!result) return minutes;
  const isHome = fixture.homeId === userTeamId;
  const starters = isHome
    ? (result.homeStartingLineup ?? result.homeLineup ?? [])
    : (result.awayStartingLineup ?? result.awayLineup ?? []);
  for (const player of starters) {
    const id = lineupEntryId(player);
    if (id) minutes.set(id, 90);
  }
  for (const rating of result.ratings ?? []) {
    if (rating.team && ((isHome && rating.team !== "home") || (!isHome && rating.team !== "away")))
      continue;
    minutes.set(rating.playerId, Math.max(0, Math.round(Number(rating.minutes) || 0)));
  }
  for (const substitution of result.substitutions ?? []) {
    if ((isHome && substitution.team !== "home") || (!isHome && substitution.team !== "away"))
      continue;
    minutes.set(
      substitution.playerOutId,
      Math.max(0, Math.min(90, Math.round(substitution.minute))),
    );
    minutes.set(substitution.playerInId, Math.max(1, 90 - Math.round(substitution.minute)));
  }
  return minutes;
}

type SeasonInboxNotification = NonNullable<SaveGame["seasonNotifications"]>[number];

function appendSeasonInboxNotification(
  current: SeasonInboxNotification[],
  entry: SeasonInboxNotification,
): SeasonInboxNotification[] {
  if (current.some((item) => item.id === entry.id)) return current;
  return [...current, entry].slice(-250);
}

/**
 * Publica reconocimientos oficiales de liga y competiciones UEFA.
 * Solo se notifica si el ganador pertenece al club del usuario y todas las
 * jornadas/partidos del ámbito correspondiente ya tienen resultado.
 */
/**
 * Mejor jugador ya evaluado por jornada/mes (salto largo 29-12-2026): si no
 * era del usuario, no se guardaba nada y la evaluación (ratings estimados
 * de ~40 partidos) se repetía cada día durante 7 días. La clave lleva el
 * mes actual porque las medias dinámicas solo cambian al cambiar de mes.
 */
const MAILBOX_EVALUATED_BEST = new Map<string, string>();

function addCompletedLeagueRoundInboxNews(save: SaveGame, currentDate: string): SaveGame {
  const userTeamId = save.myTeamId;
  if (!userTeamId) return save;
  const leagueFixtures = (save.fixtures?.[save.myLeague] ?? []).filter(
    (fixture) => fixture.competition === "league" && Number.isFinite(Number(fixture.matchday)),
  );
  let notifications = [...(save.seasonNotifications ?? [])];
  const notificationIds = new Set(notifications.map((item) => item.id));
  let changed = false;

  const bestPlayer = (fixtures: Fixture[]) => {
    let best: {
      playerId: string;
      playerName: string;
      teamId: string;
      rating: number;
      goals: number;
      assists: number;
    } | null = null;
    for (const fixture of fixtures) {
      for (const rating of resultRatings(fixture.result, (id) =>
        usePlayersStore.getState().getSimPlayer(id),
      )) {
        const teamId = rating.team === "home" ? fixture.homeId : fixture.awayId;
        if (!teamId || !Number.isFinite(Number(rating.rating)) || Number(rating.minutes ?? 0) <= 0)
          continue;
        const candidate = {
          playerId: String(rating.playerId),
          playerName: String(rating.playerName ?? rating.playerId),
          teamId,
          rating: Number(rating.rating),
          goals: Number(rating.goals ?? 0),
          assists: Number(rating.assists ?? 0),
        };
        if (
          !best ||
          candidate.rating > best.rating ||
          (candidate.rating === best.rating && candidate.goals > best.goals) ||
          (candidate.rating === best.rating &&
            candidate.goals === best.goals &&
            candidate.assists > best.assists)
        )
          best = candidate;
      }
    }
    return best;
  };
  const allPlayed = (fixtures: Fixture[]) =>
    fixtures.length > 0 &&
    fixtures.every(
      (fixture) =>
        fixture.result &&
        Number.isFinite(Number(fixture.result.homeGoals)) &&
        Number.isFinite(Number(fixture.result.awayGoals)),
    );
  const latestDate = (fixtures: Fixture[]) => {
    let latest: string | undefined;
    for (const fixture of fixtures) {
      if (fixture.date && (!latest || fixture.date > latest)) latest = fixture.date;
    }
    return latest ?? currentDate;
  };
  const recentThreshold = currentDate ? addDaysToIso(currentDate, -7) : "";
  const recentEnough = (date: string) => !date || !currentDate || date >= recentThreshold;

  // Jugador de cada jornada de la liga del usuario.
  const byMatchday = new Map<number, Fixture[]>();
  for (const fixture of leagueFixtures) {
    const key = Number(fixture.matchday);
    const group = byMatchday.get(key) ?? [];
    group.push(fixture);
    byMatchday.set(key, group);
  }
  for (const [matchday, fixtures] of byMatchday) {
    if (!allPlayed(fixtures)) continue;
    const date = latestDate(fixtures);
    if (!recentEnough(date)) continue;
    const id = `${save.season}:player_of_round:${save.myLeague}:${matchday}`;
    if (notificationIds.has(id)) continue;
    const evaluatedKey = `${id}|${currentDate.slice(0, 7)}`;
    if (MAILBOX_EVALUATED_BEST.has(evaluatedKey)) continue;
    const best = bestPlayer(fixtures);
    if (MAILBOX_EVALUATED_BEST.size > 5000) MAILBOX_EVALUATED_BEST.clear();
    MAILBOX_EVALUATED_BEST.set(evaluatedKey, best?.teamId ?? "");
    if (!best || best.teamId !== userTeamId) continue;
    notifications = appendSeasonInboxNotification(notifications, {
      id,
      type: "player_of_round",
      season: save.season,
      date,
      playerId: best.playerId,
      playerName: best.playerName,
      teamId: userTeamId,
      message: `${best.playerName} ha sido elegido jugador de la jornada ${matchday} de ${LEAGUES[String(save.myLeague)]?.name ?? "la liga"}, con una valoración de ${best.rating.toFixed(1)}.`,
      read: false,
    });
    changed = true;
  }

  const bestMonthlyPlayer = (fixtures: Fixture[]) => {
    const totals = new Map<
      string,
      {
        playerId: string;
        playerName: string;
        teamId: string;
        ratingTotal: number;
        appearances: number;
        minutes: number;
        goals: number;
        assists: number;
      }
    >();
    for (const fixture of fixtures) {
      for (const rating of resultRatings(fixture.result, (id) =>
        usePlayersStore.getState().getSimPlayer(id),
      )) {
        const teamId = rating.team === "home" ? fixture.homeId : fixture.awayId;
        const minutes = Math.max(0, Number(rating.minutes ?? 0));
        const value = Number(rating.rating);
        if (!teamId || minutes <= 0 || !Number.isFinite(value)) continue;
        const playerId = String(rating.playerId);
        const current = totals.get(playerId) ?? {
          playerId,
          playerName: String(rating.playerName ?? rating.playerId),
          teamId,
          ratingTotal: 0,
          appearances: 0,
          minutes: 0,
          goals: 0,
          assists: 0,
        };
        current.ratingTotal += value * minutes;
        current.minutes += minutes;
        current.appearances += 1;
        current.goals += Number(rating.goals ?? 0);
        current.assists += Number(rating.assists ?? 0);
        totals.set(playerId, current);
      }
    }
    const candidates = [...totals.values()].filter((item) => item.minutes >= 180);
    candidates.sort(
      (a, b) =>
        b.ratingTotal / b.minutes - a.ratingTotal / a.minutes ||
        b.goals - a.goals ||
        b.assists - a.assists,
    );
    const best = candidates[0];
    return best ? { ...best, rating: best.ratingTotal / best.minutes } : null;
  };

  // Jugador del mes: se comparan todos los futbolistas de todos los partidos
  // de ese mes en la liga, y solo se publica cuando el mes deportivo está completo.
  const byMonth = new Map<string, Fixture[]>();
  for (const fixture of leagueFixtures) {
    if (!fixture.date || !/^\d{4}-\d{2}-\d{2}$/.test(fixture.date)) continue;
    const key = fixture.date.slice(0, 7);
    const group = byMonth.get(key) ?? [];
    group.push(fixture);
    byMonth.set(key, group);
  }
  for (const [month, fixtures] of byMonth) {
    if (!allPlayed(fixtures)) continue;
    const date = latestDate(fixtures);
    if (!recentEnough(date)) continue;
    const id = `${save.season}:player_of_month:${save.myLeague}:${month}`;
    if (notificationIds.has(id)) continue;
    const evaluatedKey = `${id}|${currentDate.slice(0, 7)}`;
    if (MAILBOX_EVALUATED_BEST.has(evaluatedKey)) continue;
    const best = bestMonthlyPlayer(fixtures);
    if (MAILBOX_EVALUATED_BEST.size > 5000) MAILBOX_EVALUATED_BEST.clear();
    MAILBOX_EVALUATED_BEST.set(evaluatedKey, best?.teamId ?? "");
    if (!best || best.teamId !== userTeamId) continue;
    const monthLabel = new Intl.DateTimeFormat("es-ES", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${month}-01T12:00:00Z`));
    notifications = appendSeasonInboxNotification(notifications, {
      id,
      type: "player_of_month",
      season: save.season,
      date,
      playerId: best.playerId,
      playerName: best.playerName,
      teamId: userTeamId,
      message: `${best.playerName} ha sido elegido jugador del mes de ${monthLabel} en ${LEAGUES[String(save.myLeague)]?.name ?? "la liga"}, con una valoración media destacada de ${best.rating.toFixed(1)}.`,
      read: false,
    });
    changed = true;
  }

  // Jugador de la jornada europea: se evalúa por competición y jornada UEFA,
  // no por partido individual. Se admiten Champions, Europa League y Conference.
  const europeanFixtures = [
    ...(save.uclFixtures ?? []),
    ...(save.uelFixtures ?? []),
    ...(save.ueclFixtures ?? []),
  ].filter(
    (fixture) =>
      fixture.europeanCompetition === "ucl" ||
      fixture.europeanCompetition === "uel" ||
      fixture.europeanCompetition === "uecl",
  );
  const byEuropeanRound = new Map<string, Fixture[]>();
  for (const fixture of europeanFixtures) {
    const competition = fixture.europeanCompetition!;
    const roundLabel = String(fixture.round ?? "");
    const round = /league|jornada|fase/i.test(roundLabel)
      ? String(fixture.matchday)
      : roundLabel || String(fixture.matchday);
    const key = `${competition}:${round}`;
    const group = byEuropeanRound.get(key) ?? [];
    group.push(fixture);
    byEuropeanRound.set(key, group);
  }
  for (const [roundKey, fixtures] of byEuropeanRound) {
    if (!fixtures.some((fixture) => fixture.homeId === userTeamId || fixture.awayId === userTeamId))
      continue;
    if (!allPlayed(fixtures)) continue;
    const date = latestDate(fixtures);
    if (!recentEnough(date)) continue;
    const id = `${save.season}:player_of_european_round:${roundKey}`;
    if (notificationIds.has(id)) continue;
    const evaluatedKey = `${id}|${currentDate.slice(0, 7)}`;
    if (MAILBOX_EVALUATED_BEST.has(evaluatedKey)) continue;
    const best = bestPlayer(fixtures);
    if (MAILBOX_EVALUATED_BEST.size > 5000) MAILBOX_EVALUATED_BEST.clear();
    MAILBOX_EVALUATED_BEST.set(evaluatedKey, best?.teamId ?? "");
    if (!best || best.teamId !== userTeamId) continue;
    const competitionName = roundKey.startsWith("ucl:")
      ? "Champions League"
      : roundKey.startsWith("uel:")
        ? "Europa League"
        : "Conference League";
    notifications = appendSeasonInboxNotification(notifications, {
      id,
      type: "player_of_european_round",
      season: save.season,
      date,
      playerId: best.playerId,
      playerName: best.playerName,
      teamId: userTeamId,
      message: `${best.playerName} ha sido elegido jugador de la jornada de ${competitionName}, con una valoración de ${best.rating.toFixed(1)}.`,
      read: false,
    });
    changed = true;
  }

  return changed ? { ...save, seasonNotifications: notifications } : save;
}

function applyUserMatchPlayerSystems(
  save: SaveGame,
  fixture: Fixture,
  preMatchStats: Record<string, any>,
  preMatchSuspensions: Record<string, Suspension[]>,
): SaveGame {
  if (!fixture.result || fixture.result.satisfactionApplied) return save;
  const userTeamId = save.myTeamId;
  if (fixture.homeId !== userTeamId && fixture.awayId !== userTeamId) return save;
  const store = usePlayersStore.getState();
  const squad = store.getSimSquad(userTeamId);
  if (squad.length === 0) {
    fixture.result.satisfactionApplied = true;
    return save;
  }
  const typicalXIIds = new Set((save.lineups?.[userTeamId] ?? []).slice(0, 11));
  const computed = computePostMatchSatisfaction({
    teamId: userTeamId,
    homeTeamId: fixture.homeId,
    squad,
    stats: store.stats,
    matchDate: fixture.date ?? store.currentDate,
    competition: fixture.europeanCompetition ?? fixture.competition,
    result: fixture.result,
    suspensions: preMatchSuspensions,
    typicalXIIds,
    calledUpIds: new Set([
      ...(save.lineups?.[userTeamId] ?? []),
      ...(save.substitutes?.[userTeamId] ?? []),
    ]),
  });
  usePlayersStore.setState({ stats: computed.updatedStats });

  let mailbox = save.mailbox ?? createEmptyMailbox();
  let seasonNotifications = [...(save.seasonNotifications ?? [])];
  const fixtureDate = fixture.date ?? store.currentDate;
  const userSide = fixture.homeId === userTeamId ? "home" : "away";
  const opponentId = userSide === "home" ? fixture.awayId : fixture.homeId;
  const opponentName = TEAMS.find((team) => team.id === opponentId)?.name ?? "el rival";
  const playerById = new Map(squad.map((player) => [player.id, player]));

  // Match injuries belonging to the user's club become durable inbox items.
  for (const injury of fixture.result.injuries ?? []) {
    if (injury.team !== userSide) continue;
    const player = playerById.get(String(injury.playerId));
    if (!player) continue;
    const duration =
      Number(injury.weeks) > 0
        ? ` Se estima una baja de ${Number(injury.weeks)} ${Number(injury.weeks) === 1 ? "semana" : "semanas"}.`
        : " El cuerpo médico está evaluando el alcance de la lesión.";
    const bodyPart = injury.bodyPart ? ` en ${String(injury.bodyPart).toLowerCase()}` : "";
    seasonNotifications = appendSeasonInboxNotification(seasonNotifications, {
      id: `${save.season}:player_injured:${fixture.id}:${player.id}`,
      type: "player_injured",
      season: save.season,
      date: fixtureDate,
      playerId: player.id,
      playerName: player.name,
      teamId: userTeamId,
      message: `${player.name} ha sufrido una lesión${bodyPart} durante el partido contra ${opponentName}.${duration}`,
      read: false,
    });
  }

  if ((fixture.result as any).lineupNotice) {
    seasonNotifications = appendSeasonInboxNotification(seasonNotifications, {
      id: `${save.season}:lineup_completed:${fixture.id}`,
      type: "lineup_completed",
      season: save.season,
      date: fixtureDate,
      teamId: userTeamId,
      message: String((fixture.result as any).lineupNotice),
      read: false,
    });
  }

  const playerAvailability = new Map<
    string,
    {
      minutes: number;
      started: boolean;
      available: boolean;
      rating?: number;
      isMvp?: boolean;
      scored?: boolean;
    }
  >();
  const mailboxUnavailable = new Set<string>();
  const mailboxInjured = new Set<string>();
  const mailboxSuspended = new Set<string>();
  const minutes = userMatchMinuteMap(fixture, userTeamId);
  for (const player of squad) {
    const previous = preMatchStats[player.id] ?? {};
    const preMatchUnavailable =
      wasSuspendedBeforeMatch(
        preMatchSuspensions,
        userTeamId,
        player.id,
        fixture.europeanCompetition ?? fixture.competition,
      ) || injuryWasActiveBeforeMatch(previous, fixture.date ?? store.currentDate);
    const postMatchSuspended = (save.suspensions?.[userTeamId] ?? []).some(
      (s) =>
        s.playerId === player.id &&
        s.matchdaysRemaining > 0 &&
        s.competition === (fixture.europeanCompetition ?? fixture.competition),
    );
    const currentPlayerStats = usePlayersStore.getState().stats[player.id] ?? previous;
    const postMatchInjured =
      preMatchUnavailable ||
      (currentPlayerStats.injuryStartDate === (fixture.date ?? store.currentDate) &&
        Boolean(
          currentPlayerStats.injuredUntilDate &&
          currentPlayerStats.injuredUntilDate > (fixture.date ?? store.currentDate),
        ));
    const available = !preMatchUnavailable;
    if (!available || postMatchSuspended || postMatchInjured) mailboxUnavailable.add(player.id);
    if (postMatchInjured) mailboxInjured.add(player.id);
    if (postMatchSuspended) mailboxSuspended.add(player.id);
    const isHome = fixture.homeId === userTeamId;
    const starters = isHome
      ? (fixture.result?.homeStartingLineup ?? fixture.result?.homeLineup ?? [])
      : (fixture.result?.awayStartingLineup ?? fixture.result?.awayLineup ?? []);
    const started = starters.some((candidate) => lineupEntryId(candidate) === player.id);
    const playerRating = fixture.result?.ratings?.find(
      (rating) =>
        rating.playerId === player.id &&
        (!rating.team || (isHome ? rating.team === "home" : rating.team === "away")),
    );
    const scored = (fixture.result?.events ?? []).some(
      (event) => event.scorerId === player.id && event.type !== "own_goal",
    );
    const isMvp = fixture.result?.mvp?.playerId === player.id;
    playerAvailability.set(player.id, {
      minutes: minutes.get(player.id) ?? 0,
      started,
      available,
      rating: playerRating?.rating,
      scored,
      isMvp,
    });
  }
  const resolved = resolveMailboxPromises(
    mailbox,
    fixture.id,
    playerAvailability,
    squad,
    fixture.date ?? store.currentDate,
  );
  mailbox = resolved.state;
  if (Object.keys(resolved.moraleDeltas).length > 0) {
    const adjusted = { ...usePlayersStore.getState().stats };
    for (const [playerId, delta] of Object.entries(resolved.moraleDeltas)) {
      const previous = adjusted[playerId];
      const preMatch = preMatchStats[playerId];
      if (!previous) continue;
      const isPromiseFailure = delta === SATISFACTION_CONFIG.mailboxPromiseFailurePenalty;
      const targetMorale =
        isPromiseFailure && preMatch
          ? clampMorale(preMatch.morale + delta)
          : clampMorale(previous.morale + delta);
      const reason =
        delta === SATISFACTION_CONFIG.mailboxPromiseGreatBonus
          ? "Cumplió una promesa de minutos y rindió a gran nivel."
          : delta === SATISFACTION_CONFIG.mailboxPromisePoorBonus
            ? "Cumplió una promesa de minutos, aunque tuvo un partido discreto."
            : delta === SATISFACTION_CONFIG.mailboxPromiseFailurePenalty
              ? "No cumplió una promesa de minutos."
              : "Cumplió una promesa de minutos.";
      adjusted[playerId] = { ...previous, morale: targetMorale, satisfactionLastReason: reason };
    }
    usePlayersStore.setState({ stats: adjusted });
  }

  fixture.result.satisfactionApplied = true;

  if (resolved.messages.length) {
    const notifications = useNotificationsStore.getState();
    const seenMsgPlayers = new Set<string>();
    for (const message of resolved.messages) {
      const player = squad.find((p) => p.id === message.playerId);
      if (!player || seenMsgPlayers.has(player.id)) continue;
      seenMsgPlayers.add(player.id);
      notifications.addMailbox(player.name, fixture.date ?? store.currentDate, player.id);
    }
  }
  return { ...save, mailbox, seasonNotifications };
}

let TEAM_NAMES_BY_ID: Map<string, string> | null = null;
function teamNamesById(): Map<string, string> {
  TEAM_NAMES_BY_ID ??= new Map(TEAMS.map((team) => [team.id, team.name]));
  return TEAM_NAMES_BY_ID;
}

export function applyDailyMailboxMessages(save: SaveGame, date: string): SaveGame {
  const withRoundNews = addCompletedLeagueRoundInboxNews(save, date);
  const userTeamId = withRoundNews.myTeamId;
  const store = usePlayersStore.getState();
  const squad = store.getSimSquad(userTeamId);

  // Los hitos de plantilla se procesan todos los días, incluso si el equipo
  // juega ese día (la lógica de mensajes del vestuario sí se omite en ese caso).
  const recoveries = squad.map((player) => {
    const stats = store.stats[player.id];
    return {
      id: player.id,
      name: player.name,
      injuryStartDate: stats?.injuryStartDate,
      injuredUntilDate: stats?.injuredUntilDate,
    };
  });
  const savedContractDates = new Map(
    (withRoundNews.pendingUserContractRenewals ?? []).map((contract) => [
      String(contract.playerId),
      String(contract.expiresAt),
    ]),
  );
  // Reconstruye los candidatos desde la plantilla activa para que las partidas
  // creadas antes de introducir estos avisos también puedan recibirlos. La fecha
  // de vencimiento estándar es el 30 de junio al cierre de la temporada actual.
  const seasonEndYear = getSeasonStartYear(withRoundNews.season) + 1;
  const expiringContracts = getClubPlayers(userTeamId)
    .filter((player) => !player.retired && Number(player.contract?.yearsLeft ?? 99) <= 1)
    .map((player) => ({
      playerId: String(player.id),
      playerName: String(player.name),
      expiresAt: savedContractDates.get(String(player.id)) ?? `${seasonEndYear}-06-30`,
    }));
  const withMilestoneNews: SaveGame = {
    ...withRoundNews,
    seasonNotifications: addSquadMilestoneNotifications({
      existing: withRoundNews.seasonNotifications ?? [],
      season: withRoundNews.season,
      date,
      teamId: userTeamId,
      recoveries,
      expiringContracts,
    }),
  };

  // El buzón solo mira partidos del usuario (mailbox.ts filtra por equipo
  // en cada helper): pasarle los ~2.000 fixtures de todas las copas hacía
  // que los copiara y ordenara varias veces por día.
  const allFixtures: Fixture[] = [];
  const collectUserFixtures = (list: Fixture[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const fixture of list) {
      if (fixture.homeId === userTeamId || fixture.awayId === userTeamId) allFixtures.push(fixture);
    }
  };
  collectUserFixtures(withMilestoneNews.fixtures?.[withMilestoneNews.myLeague]);
  for (const list of Object.values(withMilestoneNews.cupFixtures ?? {}))
    collectUserFixtures(list as Fixture[]);
  collectUserFixtures(withMilestoneNews.uclFixtures);
  collectUserFixtures(withMilestoneNews.uelFixtures);
  collectUserFixtures(withMilestoneNews.ueclFixtures);
  const hasUserMatch = allFixtures.some(
    (fixture) =>
      fixture.date === date && (fixture.homeId === userTeamId || fixture.awayId === userTeamId),
  );
  if (hasUserMatch || squad.length === 0) return withMilestoneNews;
  const injured = new Set<string>();
  for (const player of squad) {
    const stat = store.stats[player.id];
    if (stat?.injuredUntilDate && stat.injuredUntilDate > date) injured.add(player.id);
  }
  const suspended = new Set<string>(
    (withRoundNews.suspensions?.[userTeamId] ?? [])
      .filter((entry) => entry.matchdaysRemaining > 0)
      .map((entry) => entry.playerId),
  );
  const unavailable = new Set([...injured, ...suspended]);
  const teamNames = teamNamesById();
  let mailbox = withRoundNews.mailbox ?? createEmptyMailbox();
  const released = releasePendingMailboxResolutions(mailbox, squad, date, allFixtures, userTeamId);
  mailbox = released.state;
  const generated = generateMailboxMessages(
    mailbox,
    {
      teamId: userTeamId,
      players: squad,
      stats: store.stats,
      fixtures: allFixtures,
      matchDate: date,
      currentFixtureId: `day-${date}`,
      unavailablePlayerIds: unavailable,
      injuredPlayerIds: injured,
      suspendedPlayerIds: suspended,
    },
    teamNames,
  );
  mailbox = generated.state;
  if (released.messages.length || generated.messages.length) {
    const notifications = useNotificationsStore.getState();
    const seenMsgPlayers = new Set<string>();
    for (const message of [...released.messages, ...generated.messages]) {
      const player = squad.find((p) => p.id === message.playerId);
      if (!player || seenMsgPlayers.has(player.id)) continue;
      seenMsgPlayers.add(player.id);
      notifications.addMailbox(player.name, date, player.id);
    }
  }
  return { ...withMilestoneNews, mailbox };
}

/**
 * Aislamiento por partido (principio anti-bloqueo): ningún fallo de un
 * fixture —XI imposible, club pool sin plantilla, error de un subsistema—
 * puede propagarse al avance de día, al salto ni al rollover. Si la
 * simulación normal lanza o no produce resultado, SOLO ese partido se
 * resuelve con el marcador determinista por fuerza de fixtureFallback
 * (mismo resultado en cada reintento, penaltis si es eliminatoria
 * decisiva) y se registra una vez.
 */
function simulateFixtureInline(
  save: SaveGame,
  fixture: Fixture,
  fast = false,
  isCup = false,
): Fixture {
  if (fixture.result) return fixture;
  try {
    const simulated = simulateFixtureInlineInner(save, fixture, fast, isCup);
    if (simulated.result) return simulated;
    warnOnce(
      `fixture-unresolved:${fixture.id}`,
      `[simulateFixtureInline] ${fixture.id} quedó sin resultado; se resuelve por fuerza determinista.`,
    );
  } catch (error) {
    warnOnce(
      `fixture-failed:${fixture.id}`,
      `[simulateFixtureInline] fallo aislado en ${fixture.id}; se resuelve por fuerza determinista y el calendario sigue.`,
      error,
    );
  }
  const home = teamById(fixture.homeId);
  const away = teamById(fixture.awayId);
  const decisive = Boolean(
    isCup ||
    fixture.competition === "cup" ||
    fixture.promotionPlayoff ||
    (fixture.leaguePlayoff &&
      (fixture.leaguePlayoff.leg === 2 || fixture.leaguePlayoff.kind === "mls-playoff")),
  );
  return {
    ...fixture,
    result: deterministicFixtureResult({
      fixtureId: fixture.id,
      homeId: fixture.homeId,
      awayId: fixture.awayId,
      homeRating: (home.att + home.mid + home.def) / 3,
      awayRating: (away.att + away.mid + away.def) / 3,
      decisive,
    }) as Fixture["result"],
  };
}

function simulateFixtureInlineInner(
  save: SaveGame,
  fixture: Fixture,
  fast = false,
  isCup = false,
): Fixture {
  const competitionProfile =
    fixture.europeanCompetition ??
    (fixture.competition === "ucl"
      ? "ucl"
      : isCup || fixture.competition === "cup"
        ? "cup"
        : undefined);

  // Apply monthly progression for league matches (only once per month)
  if (fixture.competition === "league") {
    const seasonStartYear = getSeasonStartYear(save.season);
    const seasonStart = new Date(
      `${getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday}T12:00:00Z`,
    );
    const matchDate = new Date(seasonStart.getTime() + (fixture.matchday - 1) * 7 * 86400000);
    const currentMonth = matchDate.getMonth();
    const currentYear = matchDate.getFullYear();

    // Check if we haven't applied monthly progression for this month yet
    const progressionKey = `monthlyProgression-${currentYear}-${currentMonth}`;
    const progressionKeys = Array.isArray(save.uclPrizesAwarded) ? save.uclPrizesAwarded : [];
    if (!progressionKeys.includes(progressionKey)) {
      applyMonthlyProgressionToAllPlayers(currentMonth, currentYear);
      save.uclPrizesAwarded = [...progressionKeys, progressionKey];
    }
  }

  if (fixture.result) return fixture;

  const home = teamById(fixture.homeId);

  const away = teamById(fixture.awayId);

  if (!home || !away) {
    console.warn(`simulateFixtureInline: Team not found for fixture ${fixture.id}`, {
      homeId: fixture.homeId,
      awayId: fixture.awayId,
      home,
      away,
    });

    // Return fixture with default result to avoid breaking the simulation

    return {
      ...fixture,
      result: {
        homeGoals: 0,
        awayGoals: 0,
        events: [],
        cards: [],
        injuries: [],
        xgHome: 0,
        xgAway: 0,
      },
    };
  }

  const homeData = getStartersWithFormation(save, fixture.homeId, {
    fixture: {
      fixtureId: fixture.id,
      opponentId: fixture.awayId,
      isHome: true,
      competition: fixture.competition,
      europeanCompetition: fixture.europeanCompetition,
      matchday: fixture.matchday,
      date: (fixture as any).date,
    },
  });

  const awayData = getStartersWithFormation(save, fixture.awayId, {
    fixture: {
      fixtureId: fixture.id,
      opponentId: fixture.homeId,
      isHome: false,
      competition: fixture.competition,
      europeanCompetition: fixture.europeanCompetition,
      matchday: fixture.matchday,
      date: (fixture as any).date,
    },
  });
  const homeXI = homeData.players;
  const awayXI = awayData.players;

  // A fixture is played only when both clubs can field eleven eligible players.

  if (homeXI.length !== 11 || awayXI.length !== 11) {
    warnOnce(
      `fixture-xi:${fixture.id}`,
      `simulateFixtureInline: no hay dos onces legales de 11 para ${fixture.id} (${fixture.homeId}: ${homeXI.length}, ${fixture.awayId}: ${awayXI.length}); el wrapper lo resuelve por fuerza determinista.`,
    );
    // Sin resultado aquí: el wrapper anti-bloqueo resuelve SOLO este
    // partido por fuerza determinista. Antes quedaba sin resolver para
    // siempre y bloqueaba playoff, salto y rollover.
    return fixture;
  }

  // Use cup simulation for cup matches (with extra time and penalties)

  // Use fast simulation for bulk matchdays, detailed for user's matches

  const homeFormationForSim =
    homeData?.formation ||
    (save.formations[fixture.homeId] as FormationName | undefined) ||
    "Táctica 4-4-2";
  const awayFormationForSim =
    awayData?.formation ||
    (save.formations[fixture.awayId] as FormationName | undefined) ||
    "Táctica 4-4-2";
  // National-cup simulations (including the preliminary round) must always
  // have a real bench available so AI and user cup matches can generate
  // substitutions even when an older/new save has no manually stored bench.
  // League/UCL lineup rules continue to use the normal configured bench.
  const disciplineCompetition = fixtureDisciplineCompetition(fixture);
  const homeBenchForSim =
    fixture.competition === "cup"
      ? getCupSimulationBench(save, fixture.homeId, homeXI, disciplineCompetition, (fixture as any).date)
      : getBenchForTeam(save, fixture.homeId, homeXI, disciplineCompetition, (fixture as any).date);
  const awayBenchForSim =
    fixture.competition === "cup"
      ? getCupSimulationBench(save, fixture.awayId, awayXI, disciplineCompetition, (fixture as any).date)
      : getBenchForTeam(save, fixture.awayId, awayXI, disciplineCompetition, (fixture as any).date);

  const leaguePlayoff = fixture.leaguePlayoff;
  // MLS F5: cada partido de playoff tiene ganador (sin global): Wild Card
  // y primera ronda van directos a penaltis; desde semifinales de
  // conferencia hay prórroga y penaltis.
  const isMlsPlayoff = leaguePlayoff?.kind === "mls-playoff";
  const mlsPlayoffDecisive = Boolean(
    isMlsPlayoff && fixture.homeId !== save.myTeamId && fixture.awayId !== save.myTeamId,
  );
  const leaguePlayoffDecisive = Boolean(
    leaguePlayoff &&
    !isMlsPlayoff &&
    fixture.homeId !== save.myTeamId &&
    fixture.awayId !== save.myTeamId &&
    (leaguePlayoff.leg === 2 ||
      !(save.fixtures[fixture.league] ?? []).some(
        (candidate) =>
          candidate.leaguePlayoff?.tieId === leaguePlayoff.tieId &&
          candidate.leaguePlayoff.leg === 2,
      )),
  );
  // Liguilla mexicana: cuartos/semifinales no juegan prórroga (empate global
  // avanza el mejor de la regular) y la final resuelve por global con
  // prórroga/penaltis en el bloque posterior; en ambos casos el partido se
  // simula como uno de liga, sin la prórroga automática de copa.
  const isLiguilla = leaguePlayoff?.kind === "liguilla";
  const tieContext = (() => {
    if (leaguePlayoff?.leg === 2) {
      const leg1 = (save.fixtures[fixture.league] ?? []).find(
        (candidate) => candidate.leaguePlayoff?.tieId === leaguePlayoff.tieId && candidate.leaguePlayoff.leg === 1,
      );
      if (leg1?.result) {
        const homeAgg = leg1.homeId === fixture.homeId ? leg1.result.homeGoals : leg1.result.awayGoals;
        const awayAgg = leg1.homeId === fixture.awayId ? leg1.result.homeGoals : leg1.result.awayGoals;
        return { aggregateDiff: homeAgg - awayAgg, decisiveDraw: leaguePlayoff.tiebreak !== "advantage" };
      }
    }
    if (isCup || leaguePlayoffDecisive) return { aggregateDiff: 0, decisiveDraw: true };
    return null;
  })();
  let result: any;
  try {
    result =
      isCup ||
      (leaguePlayoffDecisive && !isLiguilla) ||
      (mlsPlayoffDecisive && leaguePlayoff?.tiebreak === "penalties")
        ? simulateCupMatch(home, away, homeXI, awayXI, {
            homeBench: homeBenchForSim,
            awayBench: awayBenchForSim,
            homeTactics: loadTactics(fixture.homeId),
            awayTactics: loadTactics(fixture.awayId),
            homeFormation: homeFormationForSim,
            awayFormation: awayFormationForSim,
            competitionProfile,
            matchContext: matchContextForFixture(fixture, home, away),
            tie: tieContext,
          } as any)
        : fast
          ? simulateMatchFast(home, away, homeXI, awayXI, {
              homeBench: homeBenchForSim,
              awayBench: awayBenchForSim,
              homeTactics: loadTactics(fixture.homeId),
              awayTactics: loadTactics(fixture.awayId),
              homeFormation: homeFormationForSim,
              awayFormation: awayFormationForSim,
              competitionProfile,
              matchContext: matchContextForFixture(fixture, home, away),
              tie: tieContext,
            })
          : simulateMatch(home, away, homeXI, awayXI, {
              homeBench: homeBenchForSim,
              awayBench: awayBenchForSim,
              homeTactics: loadTactics(fixture.homeId),
              awayTactics: loadTactics(fixture.awayId),
              homeFormation: homeFormationForSim,
              awayFormation: awayFormationForSim,
              competitionProfile,
              matchContext: matchContextForFixture(fixture, home, away),
              tie: tieContext,
            });
  } catch (error) {
    // Última barrera de seguridad: una carrera no puede quedarse bloqueada
    // porque un dato histórico aislado esté mal formado. Reintentamos con la
    // simulación rápida y, si tampoco fuese posible, damos un 0-0 válido.
    console.error(
      `[simulateFixtureInline] fallo en ${fixture.id}; reintentando en modo seguro`,
      error,
    );
    try {
      result = simulateMatchFast(home, away, homeXI, awayXI, {
        homeBench: homeBenchForSim,
        awayBench: awayBenchForSim,
        homeTactics: loadTactics(fixture.homeId),
        awayTactics: loadTactics(fixture.awayId),
        homeFormation: homeFormationForSim,
        awayFormation: awayFormationForSim,
        competitionProfile,
        matchContext: matchContextForFixture(fixture, home, away),
      });
    } catch (fallbackError) {
      console.error(
        `[simulateFixtureInline] fallback también falló en ${fixture.id}`,
        fallbackError,
      );
      result = deterministicFixtureResult({
        fixtureId: fixture.id,
        homeId: fixture.homeId,
        awayId: fixture.awayId,
        homeRating: (home.att + home.mid + home.def) / 3,
        awayRating: (away.att + away.mid + away.def) / 3,
        decisive: Boolean(isCup || fixture.competition === "cup" || fixture.promotionPlayoff),
      });
    }
  }

  if (
    leaguePlayoffDecisive &&
    result &&
    !result.penalties &&
    leaguePlayoff?.tiebreak !== "advantage"
  ) {
    const goals = new Map<string, number>([
      [fixture.homeId, result.homeGoals + (result.extraTime?.homeGoals ?? 0)],
      [fixture.awayId, result.awayGoals + (result.extraTime?.awayGoals ?? 0)],
    ]);
    if (leaguePlayoff!.leg === 2) {
      const leg1 = (save.fixtures[fixture.league] ?? []).find(
        (candidate) =>
          candidate.leaguePlayoff?.tieId === leaguePlayoff!.tieId &&
          candidate.leaguePlayoff.leg === 1,
      );
      if (leg1?.result) {
        goals.set(leg1.homeId, (goals.get(leg1.homeId) ?? 0) + leg1.result.homeGoals);
        goals.set(leg1.awayId, (goals.get(leg1.awayId) ?? 0) + leg1.result.awayGoals);
      }
    }
    if ((goals.get(fixture.homeId) ?? 0) === (goals.get(fixture.awayId) ?? 0)) {
      if (!result.extraTime) {
        const extraTime = simulateExtraTime(home, away, homeXI, awayXI, {
          homeBench: homeBenchForSim,
          awayBench: awayBenchForSim,
          regularSubstitutions: result.substitutions ?? [],
          regularCards: result.cards ?? [],
          regularInjuries: result.injuries ?? [],
          homeFormation: (result as any).homeFormation,
          awayFormation: (result as any).awayFormation,
          homeTactics: loadTactics(fixture.homeId),
          awayTactics: loadTactics(fixture.awayId),
          competitionProfile: "cup",
          matchContext: matchContextForFixture(fixture, home, away),
        });
        result = {
          ...result,
          extraTime: {
            homeGoals: extraTime.homeGoals,
            awayGoals: extraTime.awayGoals,
            events: extraTime.events,
            substitutions: extraTime.substitutions,
          },
          substitutions: [...(result.substitutions ?? []), ...(extraTime.substitutions ?? [])].sort(
            (a: any, b: any) => a.minute - b.minute,
          ),
        };
        goals.set(fixture.homeId, (goals.get(fixture.homeId) ?? 0) + extraTime.homeGoals);
        goals.set(fixture.awayId, (goals.get(fixture.awayId) ?? 0) + extraTime.awayGoals);
      }
      if ((goals.get(fixture.homeId) ?? 0) === (goals.get(fixture.awayId) ?? 0)) {
        const finalHome = getActivePlayersAtMinute(
          homeXI,
          homeBenchForSim,
          result.substitutions ?? [],
          result.cards ?? [],
          "home",
          120,
          result.injuries ?? [],
        );
        const finalAway = getActivePlayersAtMinute(
          awayXI,
          awayBenchForSim,
          result.substitutions ?? [],
          result.cards ?? [],
          "away",
          120,
          result.injuries ?? [],
        );
        const penalties = simulatePenaltyShootout(finalHome, finalAway, {
          injuries: result.injuries ?? [],
          homePenaltyTakerId: loadTactics(fixture.homeId).penaltyTakerId,
          awayPenaltyTakerId: loadTactics(fixture.awayId).penaltyTakerId,
        });
        result = {
          ...result,
          penalties: {
            homeGoals: penalties.homeGoals,
            awayGoals: penalties.awayGoals,
            shootout: penalties.shootout,
          },
        };
      }
    }
  }

  if (
    mlsPlayoffDecisive &&
    result &&
    !result.penalties &&
    result.homeGoals + (result.extraTime?.homeGoals ?? 0) ===
      result.awayGoals + (result.extraTime?.awayGoals ?? 0)
  ) {
    const finalHome = getActivePlayersAtMinute(
      homeXI,
      homeBenchForSim,
      result.substitutions ?? [],
      result.cards ?? [],
      "home",
      120,
      result.injuries ?? [],
    );
    const finalAway = getActivePlayersAtMinute(
      awayXI,
      awayBenchForSim,
      result.substitutions ?? [],
      result.cards ?? [],
      "away",
      120,
      result.injuries ?? [],
    );
    const penalties = simulatePenaltyShootout(finalHome, finalAway, {
      injuries: result.injuries ?? [],
      homePenaltyTakerId: loadTactics(fixture.homeId).penaltyTakerId,
      awayPenaltyTakerId: loadTactics(fixture.awayId).penaltyTakerId,
    });
    result = {
      ...result,
      penalties: {
        homeGoals: penalties.homeGoals,
        awayGoals: penalties.awayGoals,
        shootout: penalties.shootout,
      },
    };
  }

  const lineupNotice =
    (homeData as any).lineupNotice ?? (awayData as any).lineupNotice;
  if (lineupNotice && result) result = { ...result, lineupNotice };
  return { ...fixture, result };
}

function getPromotionPlayoffLeg1(save: SaveGame, fixture: Fixture): Fixture | null {
  const metadata = fixture.promotionPlayoff;
  if (!metadata) return null;
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    const leg = list.find(
      (candidate) =>
        candidate.promotionPlayoff?.tieId === metadata.tieId &&
        candidate.promotionPlayoff.leg === 1,
    );
    if (leg) return leg;
  }
  return null;
}

function promotionAggregateAfter90(save: SaveGame, fixture: Fixture, result: SimResult): boolean {
  const leg1 = getPromotionPlayoffLeg1(save, fixture);
  if (!leg1?.result || !fixture.promotionPlayoff || fixture.promotionPlayoff.leg !== 2)
    return false;
  const goals = new Map<string, number>([
    [leg1.homeId, leg1.result.homeGoals],
    [leg1.awayId, leg1.result.awayGoals],
  ]);
  goals.set(fixture.homeId, (goals.get(fixture.homeId) ?? 0) + result.homeGoals);
  goals.set(fixture.awayId, (goals.get(fixture.awayId) ?? 0) + result.awayGoals);
  return (goals.get(fixture.homeId) ?? 0) === (goals.get(fixture.awayId) ?? 0);
}

/**
 * Creates and resolves dated promotion/relegation playoff fixtures through the
 * given day. They are stored in cupFixtures so saves, stats, match reports and
 * the normal match screen use the same durable fixture pipeline as cup ties.
 */
let promotionEnsureGuard = { key: "", date: "" };

export function simulatePromotionPlayoffsThroughDate(
  save: SaveGame,
  cutoffDate: string,
  includeUserTeam = false,
): SaveGame {
  // Aislamiento anti-bloqueo: ni la generación del cuadro ni una
  // eliminatoria concreta pueden impedir el avance/rollover. Cada partido
  // que falle se resuelve por fuerza determinista y se sigue con el resto.
  let next: SaveGame;
  // Guarda de ensure (salto largo): los cuadros nacen al acabar la regular
  // (primavera) o al resolverse la ronda anterior; escanear todas las
  // fronteras a diario desde agosto era trabajo tirado. La primera pasada
  // de la temporada siempre es completa (save heredado con playoffs
  // vencidos) y desde marzo se vuelve al ritmo diario.
  const ensureKey = `${save.season}|${save.myTeamId}`;
  const ensureMonth = Number(cutoffDate.slice(5, 7));
  const skipEnsure =
    ensureMonth >= 8 || ensureMonth <= 2
      ? promotionEnsureGuard.key === ensureKey && promotionEnsureGuard.date <= cutoffDate
      : false;
  try {
    next = skipEnsure
      ? save
      : measureCalendarJumpPhase("simulation.promotionEnsure", () =>
          ensurePromotionPlayoffFixtures(save, cutoffDate),
        );
    if (!skipEnsure) promotionEnsureGuard = { key: ensureKey, date: cutoffDate };
  } catch (error) {
    warnOnce(
      "promotion-playoffs:ensure",
      "[playoffs] no se pudo generar el cuadro de ascenso; se continúa sin él esta pasada.",
      error,
    );
    next = save;
  }
  const seasonStartYear = getSeasonStartYear(next.season);
  const userTeamId = next.myTeamId;
  const processed = new Set<string>();

  // Guarda barata: los playoffs caen en mayo/junio; el resto del año no
  // hay nada vencido y el bucle de escaneo completo por día es trabajo
  // tirado. Solo se entra si algún playoff sin jugar ya venció.
  let anyDue = false;
  for (const list of Object.values(next.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const fixture of list) {
      if (!fixture.promotionPlayoff || fixture.result) continue;
      if (
        !includeUserTeam &&
        (fixture.homeId === userTeamId || fixture.awayId === userTeamId)
      )
        continue;
      const date = getCupFixtureDateIso(fixture, seasonStartYear);
      if (date && date <= cutoffDate) {
        anyDue = true;
        break;
      }
    }
    if (anyDue) break;
  }
  if (!anyDue) return next;

  for (let iteration = 0; iteration < 200; iteration += 1) {
    const pending = Object.entries(next.cupFixtures ?? {})
      .flatMap(([league, list]) =>
        Array.isArray(list) ? list.map((fixture) => ({ league: league as LeagueId, fixture })) : [],
      )
      .filter(
        ({ fixture }) => fixture.promotionPlayoff && !fixture.result && !processed.has(fixture.id),
      )
      .filter(
        ({ fixture }) =>
          includeUserTeam || (fixture.homeId !== userTeamId && fixture.awayId !== userTeamId),
      )
      .map((entry) => ({ ...entry, date: getCupFixtureDateIso(entry.fixture, seasonStartYear) }))
      .filter((entry) => Boolean(entry.date) && String(entry.date) <= cutoffDate)
      .sort(
        (a, b) =>
          String(a.date).localeCompare(String(b.date)) || a.fixture.id.localeCompare(b.fixture.id),
      );
    if (pending.length === 0) break;

    // All legs sharing a date are resolved during the same calendar tick.
    const dueDate = pending[0].date!;
    const due = pending.filter((entry) => entry.date === dueDate);
    // Índice de vueltas una vez por fecha (antes: escaneo completo de
    // cupFixtures por cada eliminatoria).
    const secondLegTieIds = new Set(
      Object.values(next.cupFixtures ?? {})
        .filter(Array.isArray)
        .flat()
        .filter((candidate: Fixture) => candidate.promotionPlayoff?.leg === 2)
        .map((candidate: Fixture) => candidate.promotionPlayoff?.tieId),
    );
    for (const { league, fixture } of due) {
      if (fixture.result) continue;
      try {
        const simulated = simulateFixtureInline(next, fixture, true, false);
        let result = simulated.result as SimResult | undefined;
        if (!result) {
          processed.add(fixture.id);
          continue;
        }

        // F2: la regla de desempate manda. Ventaja deportiva española/italiana
        // no va a penaltis; la escalera Ligue 2 va a penaltis directos; el
        // resto juega prórroga y penaltis. Partido decisivo = vuelta o
        // eliminatoria a partido único (sin fixture de vuelta).
        const tiebreakRule = fixture.promotionPlayoff?.tiebreak ?? "penalties";
        const hasSecondLeg = secondLegTieIds.has(fixture.promotionPlayoff?.tieId);
        const isDecisiveLeg = fixture.promotionPlayoff?.leg === 2 || !hasSecondLeg;
        const tieLevelAfter90 = !isDecisiveLeg
          ? false
          : fixture.promotionPlayoff?.leg === 2
            ? promotionAggregateAfter90(next, fixture, result)
            : result.homeGoals === result.awayGoals;
        const needsExtraTime =
          tieLevelAfter90 &&
          (tiebreakRule === "penalties" || tiebreakRule === "advantage-after-extra-time");
        const needsDirectPenalties = tieLevelAfter90 && tiebreakRule === "penalties-no-extra-time";
        if (needsExtraTime) {
          const home = teamById(fixture.homeId);
          const away = teamById(fixture.awayId);
          const homeData = getStartersWithFormation(next, fixture.homeId, {
            fixture: {
              fixtureId: fixture.id,
              opponentId: fixture.awayId,
              isHome: true,
              competition: "cup",
              matchday: fixture.matchday,
              date: (fixture as any).date,
            },
          });
          const awayData = getStartersWithFormation(next, fixture.awayId, {
            fixture: {
              fixtureId: fixture.id,
              opponentId: fixture.homeId,
              isHome: false,
              competition: "cup",
              matchday: fixture.matchday,
              date: (fixture as any).date,
            },
          });
          if (home && away && homeData.players.length === 11 && awayData.players.length === 11) {
            const homeXI = homeData.players;
            const awayXI = awayData.players;
            const homeBench = getCupSimulationBench(next, fixture.homeId, homeXI, "cup", (fixture as any).date ?? getCupFixtureDateIso(fixture, getSeasonStartYear(next.season)) ?? undefined);
            const awayBench = getCupSimulationBench(next, fixture.awayId, awayXI, "cup", (fixture as any).date ?? getCupFixtureDateIso(fixture, getSeasonStartYear(next.season)) ?? undefined);
            const extraTime = simulateExtraTime(home, away, homeXI, awayXI, {
              homeBench,
              awayBench,
              regularSubstitutions: result.substitutions ?? [],
              regularCards: result.cards ?? [],
              regularInjuries: result.injuries ?? [],
              homeFormation: (result as any).homeFormation,
              awayFormation: (result as any).awayFormation,
              homeTactics: loadTactics(fixture.homeId),
              awayTactics: loadTactics(fixture.awayId),
              competitionProfile: "cup",
              matchContext: matchContextForFixture(fixture, home, away),
            });
            result = {
              ...result,
              extraTime: {
                homeGoals: extraTime.homeGoals,
                awayGoals: extraTime.awayGoals,
                events: extraTime.events,
                substitutions: extraTime.substitutions,
              },
              substitutions: [
                ...(result.substitutions ?? []),
                ...(extraTime.substitutions ?? []),
              ].sort((a, b) => a.minute - b.minute),
            };
            const resultAfterExtraTime = {
              ...result,
              homeGoals: result.homeGoals + extraTime.homeGoals,
              awayGoals: result.awayGoals + extraTime.awayGoals,
            };
            const aggregateAfterET =
              fixture.promotionPlayoff?.leg === 2
                ? promotionAggregateAfter90(next, fixture, resultAfterExtraTime)
                : resultAfterExtraTime.homeGoals === resultAfterExtraTime.awayGoals;
            if (aggregateAfterET && tiebreakRule === "penalties") {
              const finalHome = getActivePlayersAtMinute(
                homeXI,
                homeBench,
                result.substitutions ?? [],
                result.cards ?? [],
                "home",
                120,
                result.injuries ?? [],
              );
              const finalAway = getActivePlayersAtMinute(
                awayXI,
                awayBench,
                result.substitutions ?? [],
                result.cards ?? [],
                "away",
                120,
                result.injuries ?? [],
              );
              const penalties = simulatePenaltyShootout(finalHome, finalAway, {
                injuries: result.injuries ?? [],
                homePenaltyTakerId: loadTactics(fixture.homeId).penaltyTakerId,
                awayPenaltyTakerId: loadTactics(fixture.awayId).penaltyTakerId,
              });
              result.penalties = {
                homeGoals: penalties.homeGoals,
                awayGoals: penalties.awayGoals,
                shootout: penalties.shootout,
              };
            }
          }
        }

        if (needsDirectPenalties && !result.penalties) {
          const homeData = getStartersWithFormation(next, fixture.homeId, {
            fixture: {
              fixtureId: fixture.id,
              opponentId: fixture.awayId,
              isHome: true,
              competition: "cup",
              matchday: fixture.matchday,
              date: (fixture as any).date,
            },
          });
          const awayData = getStartersWithFormation(next, fixture.awayId, {
            fixture: {
              fixtureId: fixture.id,
              opponentId: fixture.homeId,
              isHome: false,
              competition: "cup",
              matchday: fixture.matchday,
              date: (fixture as any).date,
            },
          });
          if (homeData.players.length === 11 && awayData.players.length === 11) {
            const penalties = simulatePenaltyShootout(homeData.players, awayData.players, {
              injuries: result.injuries ?? [],
              homePenaltyTakerId: loadTactics(fixture.homeId).penaltyTakerId,
              awayPenaltyTakerId: loadTactics(fixture.awayId).penaltyTakerId,
            });
            result = {
              ...result,
              penalties: {
                homeGoals: penalties.homeGoals,
                awayGoals: penalties.awayGoals,
                shootout: penalties.shootout,
              },
            };
          }
        }

        // Empate decisivo sin penaltis jugables (XI imposible de un club
        // pool, prórroga no disponible): tanda determinista por fuerza. La
        // eliminatoria siempre produce un ganador; nunca queda colgada.
        if (
          tieLevelAfter90 &&
          (tiebreakRule === "penalties" || tiebreakRule === "penalties-no-extra-time") &&
          !result.penalties &&
          !(result as any).extraTime
        ) {
          const home = teamById(fixture.homeId);
          const away = teamById(fixture.awayId);
          result = {
            ...result,
            penalties: deterministicPenaltyResult({
              fixtureId: fixture.id,
              homeId: fixture.homeId,
              awayId: fixture.awayId,
              homeRating: (home.att + home.mid + home.def) / 3,
              awayRating: (away.att + away.mid + away.def) / 3,
              decisive: true,
            }),
          };
        }

        const officialFixture: Fixture = { ...fixture, date: fixture.date ?? dueDate, result };
        const list = Array.isArray(next.cupFixtures?.[league]) ? [...next.cupFixtures[league]] : [];
        const index = list.findIndex((candidate) => candidate.id === fixture.id);
        if (index < 0) continue;
        list[index] = officialFixture;
        next = { ...next, cupFixtures: { ...next.cupFixtures, [league]: list } };
        try {
          next = applyMatchToStats(next, officialFixture);
          next = consumeSuspensionsForFixture(next, [fixture.homeId, fixture.awayId], "cup");
        } catch (statsError) {
          warnOnce(
            `promotion-playoff-stats:${fixture.id}`,
            `[playoffs] estadísticas/sanciones fallidas en ${fixture.id}; el resultado se conserva y se sigue.`,
            statsError,
          );
        }
        processed.add(fixture.id);
      } catch (fixtureError) {
        // Fallo aislado de esta eliminatoria: resultado determinista por
        // fuerza (con penaltis si es decisiva) y a por la siguiente.
        warnOnce(
          `promotion-playoff:${fixture.id}`,
          `[playoffs] fallo aislado en ${fixture.id} (${fixture.homeId}–${fixture.awayId}); se resuelve por fuerza determinista.`,
          fixtureError,
        );
        const home = teamById(fixture.homeId);
        const away = teamById(fixture.awayId);
        const fallbackFixture: Fixture = {
          ...fixture,
          date: fixture.date ?? dueDate,
          result: deterministicFixtureResult({
            fixtureId: fixture.id,
            homeId: fixture.homeId,
            awayId: fixture.awayId,
            homeRating: (home.att + home.mid + home.def) / 3,
            awayRating: (away.att + away.mid + away.def) / 3,
            decisive:
              fixture.promotionPlayoff?.leg === 2 ||
              !secondLegTieIds.has(fixture.promotionPlayoff?.tieId),
          }) as Fixture["result"],
        };
        const list = Array.isArray(next.cupFixtures?.[league]) ? [...next.cupFixtures[league]] : [];
        const index = list.findIndex((candidate) => candidate.id === fixture.id);
        if (index >= 0) {
          list[index] = fallbackFixture;
          next = { ...next, cupFixtures: { ...next.cupFixtures, [league]: list } };
        }
        processed.add(fixture.id);
      }
    }

    // Completing both Spanish semifinals unlocks the final immediately.
    try {
      next = ensurePromotionPlayoffFixtures(next, cutoffDate);
    } catch (error) {
      warnOnce(
        "promotion-playoffs:ensure-next",
        "[playoffs] no se pudo desbloquear la siguiente ronda; se reintentará en la próxima pasada.",
        error,
      );
      break;
    }
  }
  return next;
}

/* ============================================================







 *  USER FLOW







 * ============================================================ */

export function getMyNextFixture(save: SaveGame): Fixture | null {
  const lg = save.myLeague;

  return (
    (save.fixtures[lg] ?? []).find((f) => {
      const result = f.result as any;
      const played =
        result &&
        typeof result === "object" &&
        typeof result.homeGoals === "number" &&
        Number.isFinite(result.homeGoals) &&
        typeof result.awayGoals === "number" &&
        Number.isFinite(result.awayGoals);
      return (
        !played &&
        f.matchday === save.currentMatchday[lg] &&
        (f.homeId === save.myTeamId || f.awayId === save.myTeamId)
      );
    }) ?? null
  );
}

export function getMyNextFixtureAny(save: SaveGame): Fixture | null {
  return getMyUpcomingFixturesAny(save, 1)[0] ?? null;
}

/**
 * Próximos partidos pendientes del usuario en todas las competiciones,
 * ordenados por fecha. `getMyNextFixtureAny` es el primero de esta lista.
 */
export function getMyUpcomingFixturesAny(save: SaveGame, limit = 5): Fixture[] {
  const myTeamId = save.myTeamId;

  // Central debe mostrar siempre el siguiente fixture REAL pendiente. Los
  // calendarios de las distintas competiciones han pasado por varias
  // migraciones, por lo que no podemos depender de un único campo `date` ni
  // asumir que todas las carreras antiguas tienen la misma forma.
  const parseIso = (value: unknown): number | null => {
    if (typeof value !== "string") return null;
    const iso = value.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const ms = Date.parse(`${iso}T12:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  };

  const kickoffSaturday = getSeasonCalendarAnchors(
    getSeasonStartYear(save.season),
  ).leagueKickoffSaturday;
  const leagueFallback = (matchday: number): number =>
    Date.parse(`${kickoffSaturday}T12:00:00Z`) + Math.max(0, matchday - 1) * 7 * 86400000;

  // Un resultado válido siempre contiene ambos marcadores. Esto protege
  // partidas antiguas donde pudo quedar serializado un objeto `result: {}` o
  // un placeholder que no significa que el partido se haya jugado.
  const hasPlayedResult = (fixture: Fixture): boolean => {
    const result = fixture.result as any;
    if (!result || typeof result !== "object") return false;

    // IMPORTANTE: Number(null) === 0. Los saves/calendarios antiguos pueden
    // contener un `result` provisional con homeGoals/awayGoals = null. Eso
    // NO significa que el partido esté jugado. Solo consideramos completado
    // un fixture cuando ambos marcadores son números reales (incluido 0).
    const homeGoals = result.homeGoals;
    const awayGoals = result.awayGoals;
    return (
      typeof homeGoals === "number" &&
      Number.isFinite(homeGoals) &&
      typeof awayGoals === "number" &&
      Number.isFinite(awayGoals)
    );
  };

  const candidateFixtures: Array<{ fixture: Fixture; order: number; dateMs: number | null }> = [];
  let insertionOrder = 0;

  const addFixture = (fixture: Fixture, dateMs: number | null) => {
    if (!fixture?.id) return;
    if (fixture.homeId !== myTeamId && fixture.awayId !== myTeamId) return;
    if (hasPlayedResult(fixture)) return;
    // Anti-spoiler en Central: un cruce precalculado no es «próximo partido»
    // hasta que su sorteo se celebra o se resuelve automáticamente.
    if (
      !isDrawFixtureRevealed(
        save as never,
        fixture as never,
        getSeasonStartYear(save.season),
        save.currentDate ?? usePlayersStore.getState().currentDate,
      )
    ) {
      return;
    }
    candidateFixtures.push({ fixture, dateMs, order: insertionOrder++ });
  };

  // Liga: usar la fecha almacenada si existe. Solo usamos el fallback de
  // jornada cuando una carrera antigua no tiene `date`.
  for (const fixture of save.fixtures[save.myLeague] ?? []) {
    addFixture(fixture, parseIso(fixture.date) ?? leagueFallback(Number(fixture.matchday ?? 1)));
  }

  // Copa nacional.
  const userCountry = LEAGUES[save.myLeague]?.country;
  const primaryCupLeague = userCountry ? getPrimaryLeagueForCountry(userCountry) : save.myLeague;
  const cupCandidates: Fixture[][] = [];
  const primaryCup = primaryCupLeague
    ? save.cupFixtures?.[primaryCupLeague as LeagueId]
    : undefined;
  if (Array.isArray(primaryCup)) {
    cupCandidates.push(primaryCup);
  } else {
    for (const list of Object.values(save.cupFixtures ?? {})) {
      if (Array.isArray(list)) cupCandidates.push(list);
    }
  }
  const consideredCupFixtureIds = new Set<string>();
  for (const list of cupCandidates) {
    for (const fixture of list) {
      if (consideredCupFixtureIds.has(fixture.id)) continue;
      consideredCupFixtureIds.add(fixture.id);
      addFixture(fixture, parseIso(getCupFixtureDateIso(fixture, getSeasonStartYear(save.season))));
    }
  }
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const fixture of list) {
      if (!fixture.promotionPlayoff || consideredCupFixtureIds.has(fixture.id)) continue;
      consideredCupFixtureIds.add(fixture.id);
      addFixture(fixture, parseIso(getCupFixtureDateIso(fixture, getSeasonStartYear(save.season))));
    }
  }

  // Europa/Conference/Champions. Primero usamos la fecha fija canónica; si
  // una carrera muy antigua tiene una ronda no reconocida, el helper todavía
  // intenta recuperar una fecha desde matchday o la fecha persistida.
  for (const fixture of save.uclFixtures ?? []) {
    addFixture(
      fixture,
      parseIso(getEuropeanFixtureDateIso(fixture, "ucl", getSeasonStartYear(save.season))) ??
        parseIso(fixture.date),
    );
  }
  for (const fixture of save.uelFixtures ?? []) {
    addFixture(
      fixture,
      parseIso(getEuropeanFixtureDateIso(fixture, "uel", getSeasonStartYear(save.season))) ??
        parseIso(fixture.date),
    );
  }
  for (const fixture of save.ueclFixtures ?? []) {
    addFixture(
      fixture,
      parseIso(getEuropeanFixtureDateIso(fixture, "uecl", getSeasonStartYear(save.season))) ??
        parseIso(fixture.date),
    );
  }
  // Continentales no europeas: Libertadores, Sudamericana y AFC con fecha propia.
  for (const fixture of save.libertadoresFixtures ?? [])
    addFixture(fixture, parseIso(fixture.date));
  for (const fixture of save.sudamericanaFixtures ?? [])
    addFixture(fixture, parseIso(fixture.date));
  for (const fixture of save.afcFixtures ?? []) addFixture(fixture, parseIso(fixture.date));
  // Fase L: supercopas, Concacaf, Intercontinental y rondas clasificatorias europeas.
  for (const fixture of save.faseL?.fixtures ?? []) addFixture(fixture, parseIso(fixture.date));

  if (candidateFixtures.length === 0) return [];

  // En las carreras normales todos los fixtures tienen fecha. Si alguno
  // carece de ella, lo colocamos detrás de los que sí la tienen usando
  // matchday + orden de creación, nunca descartándolo por ese motivo.
  candidateFixtures.sort((a, b) => {
    if (a.dateMs != null && b.dateMs != null && a.dateMs !== b.dateMs) {
      return a.dateMs - b.dateMs;
    }
    if (a.dateMs != null) return -1;
    if (b.dateMs != null) return 1;
    const mdA = Number(a.fixture.matchday ?? Number.MAX_SAFE_INTEGER);
    const mdB = Number(b.fixture.matchday ?? Number.MAX_SAFE_INTEGER);
    if (mdA !== mdB) return mdA - mdB;
    return a.order - b.order;
  });

  return candidateFixtures.slice(0, Math.max(0, limit)).map((candidate) => candidate.fixture);
}

export function getMyUpcomingCupFixtures(save: SaveGame): Fixture[] {
  const out: Fixture[] = [];

  const leagueMd = save.currentMatchday[save.myLeague];

  try {
    // Get the primary league for the user's country (the league that holds the cup)

    const userCountry = LEAGUES[save.myLeague]?.country;

    const primaryLeague = userCountry ? getPrimaryLeagueForCountry(userCountry) : save.myLeague;

    const cupKey = (primaryLeague || save.myLeague) as LeagueId;

    // Get the dynamic cup structure for the user's country

    const structure =
      (save.cupFixtures as any)[`${cupKey}_structure`] ||
      getCupStructureForCountry(userCountry || "", getSeasonStartYear(save.season));

    const cupSchedule = structure.schedule;

    // Only show fixtures for rounds that have been drawn (fixtures exist)

    const cupFixtures =
      save.cupFixtures[cupKey]?.filter(
        (f) => !f.result && (f.homeId === save.myTeamId || f.awayId === save.myTeamId),
      ) || [];

    // Show all cup fixtures that exist (have been drawn)

    // Don't filter by drawMatchday since draws can happen earlier than scheduled

    if (cupFixtures.length > 0) {
      out.push(...cupFixtures);
    }
    for (const list of Object.values(save.cupFixtures ?? {})) {
      if (!Array.isArray(list)) continue;
      out.push(
        ...list.filter(
          (fixture) =>
            fixture.promotionPlayoff &&
            !fixture.result &&
            (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId),
        ),
      );
    }
  } catch (err) {
    console.error("Error en getMyUpcomingCupFixtures:", err);
  }

  const ucl = save.uclFixtures?.find(
    (f) => !f.result && (f.homeId === save.myTeamId || f.awayId === save.myTeamId),
  );

  if (ucl) out.push(ucl);

  return out;
}

/**







 * Get round name based on team count (pure mathematical calculation)







 * Used for dynamic round naming in cup draws







 */

export function getRoundNameByTeamCount(teamCount: number): string {
  if (teamCount === 128) return "64avos de Final";

  if (teamCount === 64) return "32avos de Final";

  if (teamCount === 32) return "16avos de Final";

  if (teamCount === 16) return "Octavos de Final";

  if (teamCount === 8) return "Cuartos de Final";

  if (teamCount === 4) return "Semifinales";

  if (teamCount === 2) return "Final";

  return "Fase Previa";
}

/**







 * Get surviving teams for the next cup round based on current fixtures







 * This calculates winners from the most recent completed round







 */

export function getSurvivingCupTeams(save: SaveGame, league: LeagueId): string[] {
  const list = save.cupFixtures[league];

  if (!list || list.length === 0) return [];

  const roundOrder = ["Preliminar", "R32", "R16", "Octavos", "QF", "SF", "Final"];

  const existingRounds = [...new Set(list.map((f) => f.round).filter((r): r is string => !!r))];

  const sortedRounds = existingRounds.sort((a, b) => roundOrder.indexOf(a) - roundOrder.indexOf(b));

  console.log(`getSurvivingCupTeams: Existing rounds: ${sortedRounds.join(", ")}`);

  // Find the most recent completed round

  let mostRecentCompletedRound: string | null = null;

  for (let i = sortedRounds.length - 1; i >= 0; i--) {
    const round = sortedRounds[i];

    const roundFixtures = list.filter((f) => f.round === round);

    const allHaveResults = roundFixtures.every((f) => f.result);

    console.log(
      `getSurvivingCupTeams: Round ${round} has ${roundFixtures.length} fixtures, all have results: ${allHaveResults}`,
    );

    if (allHaveResults) {
      mostRecentCompletedRound = round;

      break;
    }
  }

  if (!mostRecentCompletedRound) {
    console.log(`getSurvivingCupTeams: No completed rounds found`);

    return [];
  }

  console.log(`getSurvivingCupTeams: Most recent completed round: ${mostRecentCompletedRound}`);

  // Get winners from the most recent completed round

  const completedRoundFixtures = list.filter((f) => f.round === mostRecentCompletedRound);

  const winners = completedRoundFixtures.map((f) => {
    if (!f.result) return f.homeId;

    return getCupMatchWinner(f.result) === "home" ? f.homeId : f.awayId;
  });

  console.log(
    `getSurvivingCupTeams: Found ${winners.length} winners from ${mostRecentCompletedRound}`,
  );

  return winners;
}

/**







 * Simulate all unplayed cup fixtures for a specific matchday







 */

export function simulateCupMatchday(save: SaveGame, league: LeagueId, matchday: number): SaveGame {
  if (isSaveWriteBlocked()) return save;
  let next: SaveGame = createFastMutationSnapshot(save);

  const sourceCupFixtures = next.cupFixtures[league];
  if (Array.isArray(sourceCupFixtures)) next.cupFixtures[league] = [...sourceCupFixtures];
  const cupFixtures = next.cupFixtures[league];

  if (!cupFixtures) return next;

  const roundFixtures = cupFixtures.filter(
    (f) => f.matchday === matchday && !f.result && !f.promotionPlayoff,
  );

  for (const f of roundFixtures) {
    const simmed = simulateFixtureInline(next, f, false, true);

    const idx = cupFixtures.findIndex((x) => x.id === f.id);

    if (idx >= 0) {
      cupFixtures[idx] = simmed;

      next = applyMatchToStats(next, simmed);
    }
  }

  // Process cup draws after simulating matches

  processCupDrawsOnly(next, league);
  recordCupChampionIfFinalDecided(next, league);

  return next;
}

/**







 * Simulate all unplayed cup fixtures for a specific matchday across ALL VIP countries







 * Uses the EXACT same logic format as advanceMatchdayLayered:







 * - VIP countries (Big 5 + Belgium + Netherlands + Portugal + Turkey + user's country): detailed simulation







 * - Background countries: O(1) mathematical simulation







 */

export async function simulateCupMatchdayLayered(
  save: SaveGame,
  matchday: number,
  onProgress?: (processed: number, total: number) => void,
  onlyLeague?: LeagueId,
): Promise<SaveGame> {
  // Solo-lectura (segunda pestaña): no simular, devolver tal cual.
  if (isSaveWriteBlocked()) return save;
  const BATCH_SIZE = 100;

  const userLeague = save.myLeague;

  // Cup league for the user's country (used to decide deep vs fast sim)

  const userCountryForCup = LEAGUES[userLeague]?.country;

  const userCupLeague = userCountryForCup
    ? (getPrimaryLeagueForCountry(userCountryForCup) as LeagueId)
    : userLeague;

  // Determine VIP cup leagues upfront to avoid cloning all cup fixtures

  const vipCupLeagueSet = new Set(
    (Object.keys(save.cupFixtures) as LeagueId[]).filter(
      (lg) =>
        Array.isArray(save.cupFixtures[lg]) &&
        isVIPLeague(lg, userLeague) &&
        (!onlyLeague || lg === onlyLeague),
    ),
  );

  // Partial clone: only deep copy VIP cup fixtures

  let next: SaveGame = {
    ...save,

    fixtures: { ...save.fixtures },

    standings: { ...save.standings },

    cupFixtures: { ...save.cupFixtures },

    currentMatchday: { ...save.currentMatchday },

    suspensions: Object.fromEntries(
      Object.entries(save.suspensions ?? {}).map(([teamId, list]) => [
        teamId,
        Array.isArray(list) ? list.map((item) => ({ ...item })) : [],
      ]),
    ),
  };

  for (const lg of vipCupLeagueSet) {
    if (Array.isArray(save.cupFixtures[lg])) {
      next.cupFixtures[lg] = save.cupFixtures[lg].map((f) => ({ ...f }));
    }
  }

  const store = usePlayersStore.getState();

  // This simulator runs outside advanceMatchdayLayered(), so it must own its
  // tactics cache. Previously it called getCachedTactics(), a helper declared
  // only inside advanceMatchdayLayered; the user's first domestic-cup match
  // therefore threw ReferenceError and aborted/rolled back the calendar jump.
  const cupTacticsCache = new Map<string, ReturnType<typeof loadTactics>>();
  const getCachedTactics = (teamId: string) => {
    const cached = cupTacticsCache.get(teamId);
    if (cached) return cached;
    const tactics = loadTactics(teamId);
    cupTacticsCache.set(teamId, tactics);
    return tactics;
  };

  const allFixtures: { fixture: Fixture; league: LeagueId; isVIP: boolean }[] = [];

  // Collect only VIP cup fixtures for this matchday

  for (const lg of vipCupLeagueSet) {
    const cupFixtures = next.cupFixtures[lg];

    if (!Array.isArray(cupFixtures)) continue;

    const fixtures = cupFixtures.filter(
      (f) => f.matchday === matchday && !f.result && !f.promotionPlayoff,
    );

    for (const f of fixtures) {
      allFixtures.push({ fixture: f, league: lg, isVIP: true });
    }
  }

  const totalMatches = allFixtures.length;

  let processed = 0;

  // Troceo por presupuesto de tiempo (fase I-A): ceder al navegador cada
  // ~12 ms de trabajo, con progreso, sin cambiar orden ni resultados.
  const budget = createTimeBudget();

  for (let i = 0; i < allFixtures.length; i += BATCH_SIZE) {
    const batch = allFixtures.slice(i, i + BATCH_SIZE);

    for (const { fixture, league, isVIP } of batch) {
      const home = teamById(fixture.homeId);

      const away = teamById(fixture.awayId);

      if (!home || !away) continue;

      let result: SimResult;

      if (league === userCupLeague) {
        // DEEP SIMULATION for user's own cup

        const homeData = getStartersWithFormation(next, fixture.homeId, {
          fixture: {
            fixtureId: fixture.id,
            opponentId: fixture.awayId,
            isHome: true,
            competition: "cup",
            matchday: fixture.matchday,
          },
        });

        const awayData = getStartersWithFormation(next, fixture.awayId, {
          fixture: {
            fixtureId: fixture.id,
            opponentId: fixture.homeId,
            isHome: false,
            competition: "cup",
            matchday: fixture.matchday,
          },
        });
        const homeXI = homeData.players;
        const awayXI = awayData.players;

        if (homeXI.length !== 11 || awayXI.length !== 11) {
          console.error(`Copa ${fixture.id} pendiente: no hay dos onces legales de 11`, {
            home: homeXI.length,
            away: awayXI.length,
          });
          continue;
        } else {
          const homeBench = getCupSimulationBench(
            next,
            fixture.homeId,
            homeXI,
            fixture.competition,
            (fixture as any).date ?? getCupFixtureDateIso(fixture, getSeasonStartYear(next.season)) ?? undefined,
          );
          const awayBench = getCupSimulationBench(
            next,
            fixture.awayId,
            awayXI,
            fixture.competition,
            (fixture as any).date ?? getCupFixtureDateIso(fixture, getSeasonStartYear(next.season)) ?? undefined,
          );

          result = simulateCupMatch(home, away, homeXI, awayXI, {
            homeBench,
            awayBench,
            homeTactics: getCachedTactics(fixture.homeId),
            awayTactics: getCachedTactics(fixture.awayId),
            homeFormation: homeData.formation,
            awayFormation: awayData.formation,
            matchContext: matchContextForFixture(fixture, home, away),
          });

          next = applyMatchToStats(next, { ...fixture, result });
        }
      } else {
        // Other VIP cups use the fast event simulation, but still receive real
        // benches, substitutions, cards, injuries and the same extra-time
        // substitution allowance. This is important for national cups from
        // the preliminary round onward and keeps their chronicles complete.
        const homeData = getStartersWithFormation(next, fixture.homeId, {
          fixture: {
            fixtureId: fixture.id,
            opponentId: fixture.awayId,
            isHome: true,
            competition: fixture.competition,
            matchday: fixture.matchday,
          },
        });
        const awayData = getStartersWithFormation(next, fixture.awayId, {
          fixture: {
            fixtureId: fixture.id,
            opponentId: fixture.homeId,
            isHome: false,
            competition: fixture.competition,
            matchday: fixture.matchday,
          },
        });
        const homeXI = homeData.players;
        const awayXI = awayData.players;
        if (homeXI.length !== 11 || awayXI.length !== 11) {
          console.error(`Copa VIP ${fixture.id} pendiente: no hay dos onces legales de 11`, {
            home: homeXI.length,
            away: awayXI.length,
          });
          continue;
        }
        const homeBench = getCupSimulationBench(next, fixture.homeId, homeXI, fixture.competition, (fixture as any).date ?? getCupFixtureDateIso(fixture, getSeasonStartYear(next.season)) ?? undefined);
        const awayBench = getCupSimulationBench(next, fixture.awayId, awayXI, fixture.competition, (fixture as any).date ?? getCupFixtureDateIso(fixture, getSeasonStartYear(next.season)) ?? undefined);

        result = simulateMatchFast(home, away, homeXI, awayXI, {
          homeBench,
          awayBench,
          homeTactics: loadTactics(fixture.homeId),
          awayTactics: loadTactics(fixture.awayId),
          homeFormation: homeData.formation,
          awayFormation: awayData.formation,
          competitionProfile: "cup",
          matchContext: matchContextForFixture(fixture, home, away),
        });

        if (result.homeGoals === result.awayGoals) {
          const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
            homeBench,
            awayBench,
            regularSubstitutions: result.substitutions ?? [],
            regularCards: result.cards ?? [],
            regularInjuries: result.injuries ?? [],
            homeFormation: (result as any).homeFormation,
            awayFormation: (result as any).awayFormation,
            homeTactics: loadTactics(fixture.homeId),
            awayTactics: loadTactics(fixture.awayId),
            competitionProfile: "cup",
            matchContext: matchContextForFixture(fixture, home, away),
          });
          result.substitutions = [
            ...(result.substitutions ?? []),
            ...(etResult.substitutions ?? []),
          ].sort((a, b) => a.minute - b.minute);
          result.extraTime = {
            homeGoals: etResult.homeGoals,
            awayGoals: etResult.awayGoals,
            events: etResult.events,
            substitutions: etResult.substitutions,
          };

          const totalHome = result.homeGoals + etResult.homeGoals;
          const totalAway = result.awayGoals + etResult.awayGoals;
          if (totalHome === totalAway) {
            const finalHome = getActivePlayersAtMinute(
              homeXI,
              homeBench,
              result.substitutions ?? [],
              result.cards ?? [],
              "home",
              120,
              result.injuries ?? [],
            );
            const finalAway = getActivePlayersAtMinute(
              awayXI,
              awayBench,
              result.substitutions ?? [],
              result.cards ?? [],
              "away",
              120,
              result.injuries ?? [],
            );
            const penaltyResult = simulatePenaltyShootout(finalHome, finalAway, {
              injuries: result.injuries ?? [],
              homePenaltyTakerId: loadTactics(fixture.homeId).penaltyTakerId,
              awayPenaltyTakerId: loadTactics(fixture.awayId).penaltyTakerId,
            });
            result.penalties = {
              homeGoals: penaltyResult.homeGoals,
              awayGoals: penaltyResult.awayGoals,
              shootout: penaltyResult.shootout,
            };
          }
        }

        recordFakeMatchStats(
          store,
          homeXI,
          awayXI,
          result,
          next.currentMatchday[league],
          "cup",
          fixture.date,
          fixture.id,
          next,
        );
        next = consumeSuspensionsForFixture(
          next,
          [fixture.homeId, fixture.awayId],
          fixture.competition,
        );
        if (result.cards?.length) {
          next = processRedCards(
            next,
            result.cards,
            fixture.homeId,
            fixture.awayId,
            fixture.competition,
          );
          for (const card of result.cards) {
            const p = store.getSimPlayer(card.playerId);
            if (card.cardType === "yellow" && p) {
              next = processAccumulatedYellowSuspension(
                next,
                card.playerId,
                p.teamId,
                fixture.competition,
              );
            }
          }
        }
      }

      // Apply result to cup fixtures

      const cupFixtures = next.cupFixtures[league];

      if (cupFixtures) {
        const idx = cupFixtures.findIndex((x) => x.id === fixture.id);

        if (idx >= 0) {
          cupFixtures[idx] = { ...fixture, result };
        }
      }

      processed++;
      if (await budget.yieldIfNeeded()) onProgress?.(processed, totalMatches);
    }

    onProgress?.(processed, totalMatches);
  }

  // Si esta jornada era la final, el campeón queda registrado al
  // volver a la temporada, no al avanzar el siguiente día.
  for (const lg of vipCupLeagueSet) recordCupChampionIfFinalDecided(next, lg);

  return next;
}

/**







 * Simulate all remaining Cup fixtures for a specific round across ALL active countries







 * This is used after the user plays a Cup match to simulate AI vs AI matches







 * Uses the EXACT same logic format as league matchday simulations:







 * - VIP countries (Big 5 + Belgium + Netherlands + Portugal + Turkey + user's country): detailed simulation







 * - Background countries: O(1) mathematical simulation







 */

export async function simulateRemainingCupMatches(
  save: SaveGame,
  currentRound: string,
  onProgress?: (processed: number, total: number) => void,
): Promise<SaveGame> {
  if (isSaveWriteBlocked()) return save;
  let next: SaveGame = createFastMutationSnapshot(save);

  // The round simulator updates cup fixture entries in-place. Clone only the
  // fixture arrays (not every historical fixture object) so this remains cheap
  // even late in a season.
  for (const [lg, list] of Object.entries(next.cupFixtures ?? {})) {
    if (Array.isArray(list)) next.cupFixtures[lg as LeagueId] = [...list];
  }

  const userLeague = next.myLeague;
  const starterCache = new Map<string, { players: Player[]; formation: FormationName }>();
  const tacticsCache = new Map<string, ReturnType<typeof loadTactics>>();
  const getCachedCupStarters = (teamId: string, fixture: any, isHome: boolean) => {
    const key = `${teamId}:${fixture.id}:${isHome ? "h" : "a"}`;
    const cached = starterCache.get(key);
    if (cached) return cached;
    const data = getStartersWithFormation(next, teamId, {
      fixture: {
        fixtureId: fixture.id,
        opponentId: isHome ? fixture.awayId : fixture.homeId,
        isHome,
        competition: "cup",
        europeanCompetition: fixture.europeanCompetition,
        matchday: fixture.matchday,
        date: (fixture as any).date,
      },
    });
    starterCache.set(key, data);
    return data;
  };
  const getCachedCupTactics = (teamId: string) => {
    const cached = tacticsCache.get(teamId);
    if (cached) return cached;
    const tactics = loadTactics(teamId);
    tacticsCache.set(teamId, tactics);
    return tactics;
  };

  // Get all leagues that have cup fixtures

  const allLeagues = Object.keys(next.cupFixtures) as LeagueId[];

  // Troceo por presupuesto de tiempo con progreso (fase I-A).
  const budget = createTimeBudget();
  let processedMatches = 0;
  const totalMatches = allLeagues.reduce((total, lg) => {
    const list = next.cupFixtures[lg];
    if (!Array.isArray(list)) return total;
    return (
      total +
      list.filter(
        (f) =>
          f.round === currentRound &&
          !f.result &&
          !f.promotionPlayoff &&
          f.homeId !== next.myTeamId &&
          f.awayId !== next.myTeamId,
      ).length
    );
  }, 0);

  for (const lg of allLeagues) {
    const cupFixtures = next.cupFixtures[lg];

    if (!Array.isArray(cupFixtures)) continue;

    // Determine if this league/country is VIP (active) - MIRRORS league logic

    const isVIP = isVIPLeague(lg, userLeague);

    // Get fixtures for the current round that don't have results

    const roundFixtures = cupFixtures.filter(
      (f) => f.round === currentRound && !f.result && !f.promotionPlayoff,
    );

    for (const f of roundFixtures) {
      // Skip if this is the user's team (already played)

      if (f.homeId === next.myTeamId || f.awayId === next.myTeamId) continue;

      const home = teamById(f.homeId);

      const away = teamById(f.awayId);

      if (!home || !away) continue;

      let result: SimResult;

      if (isVIP) {
        // DEEP SIMULATION for VIP countries - EXACT same logic as league VIP matches

        const homeData = getStartersWithFormation(next, f.homeId, {
          fixture: {
            fixtureId: f.id,
            opponentId: f.awayId,
            isHome: true,
            competition: "cup",
            matchday: f.matchday,
          },
        });

        const awayData = getStartersWithFormation(next, f.awayId, {
          fixture: {
            fixtureId: f.id,
            opponentId: f.homeId,
            isHome: false,
            competition: "cup",
            matchday: f.matchday,
          },
        });
        const homeXI = homeData.players;
        const awayXI = awayData.players;

        if (homeXI.length !== 11 || awayXI.length !== 11) {
          console.error(`VIP cup fixture ${f.id} postponed: legal XI unavailable`, {
            home: homeXI.length,
            away: awayXI.length,
          });
          continue;
        } else {
          result = simulateMatchFast(home, away, homeXI, awayXI, {
            homeBench: getCupSimulationBench(next, f.homeId, homeXI, f.competition, (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined),
            awayBench: getCupSimulationBench(next, f.awayId, awayXI, f.competition, (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined),
            homeTactics: getCachedCupTactics(f.homeId),
            awayTactics: getCachedCupTactics(f.awayId),
            homeFormation: homeData.formation,
            awayFormation: awayData.formation,
            competitionProfile: "cup",
            matchContext: matchContextForFixture(f, home, away),
          });

          // Handle cup draws: extra time and penalties

          if (result.homeGoals === result.awayGoals) {
            // Simulate extra time

            const homeBench = getCupSimulationBench(next, f.homeId, homeXI, f.competition, (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined);
            const awayBench = getCupSimulationBench(next, f.awayId, awayXI, f.competition, (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined);
            const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
              homeBench,
              awayBench,
              regularSubstitutions: result.substitutions ?? [],
              regularCards: result.cards ?? [],
              regularInjuries: result.injuries ?? [],
              homeFormation: (result as any).homeFormation,
              awayFormation: (result as any).awayFormation,
              homeTactics: getCachedCupTactics(f.homeId),
              awayTactics: getCachedCupTactics(f.awayId),
              competitionProfile: "cup",
              matchContext: matchContextForFixture(f, home, away),
            });

            result.substitutions = [
              ...(result.substitutions ?? []),
              ...(etResult.substitutions ?? []),
            ].sort((a, b) => a.minute - b.minute);
            result.extraTime = {
              homeGoals: etResult.homeGoals,

              awayGoals: etResult.awayGoals,

              events: etResult.events,
              substitutions: etResult.substitutions,
            };

            // Check if still tied after extra time

            const totalHome = result.homeGoals + etResult.homeGoals;

            const totalAway = result.awayGoals + etResult.awayGoals;

            if (totalHome === totalAway) {
              // Simulate penalties with the players who are actually still
              // on the pitch after regular time + extra time.
              const finalHome = getActivePlayersAtMinute(
                homeXI,
                homeBench,
                result.substitutions ?? [],
                result.cards ?? [],
                "home",
                120,
                result.injuries ?? [],
              );
              const finalAway = getActivePlayersAtMinute(
                awayXI,
                awayBench,
                result.substitutions ?? [],
                result.cards ?? [],
                "away",
                120,
                result.injuries ?? [],
              );
              const penaltyResult = simulatePenaltyShootout(finalHome, finalAway, {
                injuries: result.injuries ?? [],
                homePenaltyTakerId: getCachedCupTactics(f.homeId).penaltyTakerId,
                awayPenaltyTakerId: getCachedCupTactics(f.awayId).penaltyTakerId,
              });

              result.penalties = {
                homeGoals: penaltyResult.homeGoals,

                awayGoals: penaltyResult.awayGoals,

                shootout: penaltyResult.shootout,
              };
            }
          }
          next = applyMatchToStats(next, { ...f, result });
        }
      } else {
        // O(1) MATH SIMULATION for background countries - EXACT same logic as league background matches

        const homeData = getCachedCupStarters(f.homeId, f as any, true);
        const awayData = getCachedCupStarters(f.awayId, f as any, false);
        const homeXI = homeData.players;
        const awayXI = awayData.players;
        if (homeXI.length !== 11 || awayXI.length !== 11) {
          console.error(`Copa de fondo ${f.id} pendiente: no hay dos onces legales de 11`, {
            home: homeXI.length,
            away: awayXI.length,
          });
          continue;
        }
        const homeBench = getCupSimulationBench(next, f.homeId, homeXI, f.competition, (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined);
        const awayBench = getCupSimulationBench(next, f.awayId, awayXI, f.competition, (f as any).date ?? getCupFixtureDateIso(f, getSeasonStartYear(next.season)) ?? undefined);
        result = simulateMatchFast(home, away, homeXI, awayXI, {
          homeBench,
          awayBench,
          homeTactics: getCachedCupTactics(f.homeId),
          awayTactics: getCachedCupTactics(f.awayId),
          homeFormation: homeData.formation,
          awayFormation: awayData.formation,
          competitionProfile: "cup",
          matchContext: matchContextForFixture(f, home, away),
        });

        // Handle cup draws: extra time and penalties for background countries

        if (result.homeGoals === result.awayGoals) {
          // Simulate extra time (simplified for background)

          const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
            homeBench,
            awayBench,
            regularSubstitutions: result.substitutions ?? [],
            regularCards: result.cards ?? [],
            regularInjuries: result.injuries ?? [],
            homeFormation: (result as any).homeFormation,
            awayFormation: (result as any).awayFormation,
            homeTactics: getCachedCupTactics(f.homeId),
            awayTactics: getCachedCupTactics(f.awayId),
            competitionProfile: "cup",
            matchContext: matchContextForFixture(f, home, away),
          });
          result.substitutions = [
            ...(result.substitutions ?? []),
            ...(etResult.substitutions ?? []),
          ].sort((a, b) => a.minute - b.minute);
          result.extraTime = {
            homeGoals: etResult.homeGoals,
            awayGoals: etResult.awayGoals,
            events: etResult.events,
            substitutions: etResult.substitutions,
          };

          // Check if still tied after extra time

          const totalHome = result.homeGoals + etResult.homeGoals;

          const totalAway = result.awayGoals + etResult.awayGoals;

          if (totalHome === totalAway) {
            // Use the final extra-time lineups so players who entered in ET can
            // also take part in the shootout.
            const finalHome = getActivePlayersAtMinute(
              homeXI,
              homeBench,
              result.substitutions ?? [],
              result.cards ?? [],
              "home",
              120,
              result.injuries ?? [],
            );
            const finalAway = getActivePlayersAtMinute(
              awayXI,
              awayBench,
              result.substitutions ?? [],
              result.cards ?? [],
              "away",
              120,
              result.injuries ?? [],
            );
            const penaltyResult = simulatePenaltyShootout(finalHome, finalAway, {
              injuries: result.injuries ?? [],
              homePenaltyTakerId: getCachedCupTactics(f.homeId).penaltyTakerId,
              awayPenaltyTakerId: getCachedCupTactics(f.awayId).penaltyTakerId,
            });

            result.penalties = {
              homeGoals: penaltyResult.homeGoals,

              awayGoals: penaltyResult.awayGoals,

              shootout: penaltyResult.shootout,
            };
          }
        }

        // No stats recording for background countries to save time (same as league)
      }

      // Apply result to cup fixtures

      const idx = cupFixtures.findIndex((x) => x.id === f.id);

      if (idx >= 0) {
        cupFixtures[idx] = { ...f, result };
      } else {
        console.warn(`Cup fixture not found in array: ${f.id} in league ${lg}`);
      }

      processedMatches += 1;
      if (await budget.yieldIfNeeded()) onProgress?.(processedMatches, totalMatches);
    }
  }
  onProgress?.(processedMatches, totalMatches);

  // DO NOT call processCupDrawsOnly here - it's for advancing bracket after league matchdays

  // Cup draws are handled separately in the calendar

  return next;
}

/**







 * Simulate all unplayed UCL fixtures for a specific matchday







 */

/**
 * Premios UEFA por rendimiento 2024/25 (circular de distribución del
 * ciclo 2024-27), por competición. Solo se acreditan al equipo del
 * usuario; los hitos usan el ledger de cada competición
 * (`uclPrizesAwarded`/`uelPrizesAwarded`/`ueclPrizesAwarded`) como clave
 * de idempotencia para que re-simular nunca pague dos veces.
 *
 * `champion` es el extra por ganar la final sobre el premio de
 * finalista (Champions 18,5 + 6,5 = 25 M€ en total por la final;
 * Europa 7 + 6 = 13 M€; Conference 4 + 3 = 7 M€), no un segundo premio
 * completo encima del de finalista.
 *
 * No se modelan el bonus por posición en la fase liga, el extra
 * top-8/9º-16º ni el premio por disputar el playoff: nunca estuvieron
 * en el juego y quedan fuera de esta tabla.
 */
export const EUROPEAN_PRIZES = {
  ucl: {
    participation: 18_620_000,
    leagueWin: 2_100_000,
    leagueDraw: 700_000,
    advanceR16: 11_000_000,
    advanceQF: 12_500_000,
    advanceSF: 15_000_000,
    finalist: 18_500_000,
    champion: 6_500_000,
  },
  uel: {
    participation: 4_310_000,
    leagueWin: 450_000,
    leagueDraw: 150_000,
    advanceR16: 1_750_000,
    advanceQF: 2_500_000,
    advanceSF: 4_200_000,
    finalist: 7_000_000,
    champion: 6_000_000,
  },
  uecl: {
    participation: 3_170_000,
    leagueWin: 400_000,
    leagueDraw: 133_000,
    advanceR16: 800_000,
    advanceQF: 1_300_000,
    advanceSF: 2_500_000,
    finalist: 4_000_000,
    champion: 3_000_000,
  },
} as const;

export type EuropeanPrizeCompetition = keyof typeof EUROPEAN_PRIZES;
export type EuropeanPrizeKey = keyof (typeof EUROPEAN_PRIZES)["ucl"];

/** Alias histórico: la tabla de Champions. */
export const UCL_PRIZES = EUROPEAN_PRIZES.ucl;

function addToUserBudget(
  save: SaveGame,
  teamId: string,
  amount: number,
  income: { key: string; category: string; description: string; date?: string },
) {
  const cleanAmount = Math.max(0, Math.round(Number(amount) || 0));
  if (cleanAmount <= 0 || teamId !== save.myTeamId) return;
  const incomeId = `${save.season}:financial_income:${income.key}`;
  const ledger = Array.isArray(save.financialIncomeLedger) ? save.financialIncomeLedger : [];
  if (ledger.includes(incomeId)) return;

  try {
    usePlayersStore.setState((s: any) => {
      const oldTotal = Math.max(0, Math.round(s.budget || 0));
      const nextTotal = Math.max(0, Math.round(oldTotal + cleanAmount));
      const wageBudget = preserveUserWageBudget(nextTotal, s.wageBill ?? 0, s.wageBudget ?? 0);
      return { budget: nextTotal, wageBudget };
    });
  } catch {
    return;
  }

  save.financialIncomeLedger = [...ledger, incomeId].slice(-1000);
  const date = income.date ?? save.currentDate ?? `${getSeasonStartYear(save.season)}-07-01`;
  save.seasonNotifications = addFinancialIncomeNotification(save.seasonNotifications ?? [], {
    id: incomeId,
    season: save.season,
    date,
    teamId,
    amount: cleanAmount,
    category: income.category,
    message: income.description,
  });
}

function europeanCompetitionLabelById(
  competition: string | undefined,
): { id: EuropeanPrizeCompetition; name: string } {
  if (competition === "uel") return { id: "uel", name: "Europa League" };
  if (competition === "uecl") return { id: "uecl", name: "Conference League" };
  return { id: "ucl", name: "Champions League" };
}

function europeanCompetitionLabel(save: SaveGame): { id: EuropeanPrizeCompetition; name: string } {
  // En el motor compartido, los fixtures de Europa/Conference viajan
  // mapeados a `uclFixtures` con su `europeanCompetition` de origen.
  const competition = save.uclFixtures?.find(
    (fixture) => fixture.europeanCompetition,
  )?.europeanCompetition;
  return europeanCompetitionLabelById(competition);
}

function uefaPrizeDescription(key: string, competitionName: string): string {
  if (key === "participation")
    return `El club ha recibido un premio por participar en la fase liga de la ${competitionName}.`;
  if (key.startsWith("advanceR16-"))
    return `El club ha recibido un premio por clasificarse para los octavos de final de la ${competitionName}.`;
  if (key.startsWith("advanceQF-"))
    return `El club ha recibido un premio por alcanzar los cuartos de final de la ${competitionName}.`;
  if (key.startsWith("advanceSF-"))
    return `El club ha recibido un premio por alcanzar las semifinales de la ${competitionName}.`;
  if (key.startsWith("finalist-"))
    return `El club ha recibido un premio por clasificarse para la final de la ${competitionName}.`;
  if (key.startsWith("champion-"))
    return `El club ha recibido el premio económico por ganar la ${competitionName}.`;
  return `El club ha recibido un premio deportivo de la ${competitionName}.`;
}

function grantUCLPrizeOnce(
  save: SaveGame,
  key: string,
  teamId: string,
  prizeKey: EuropeanPrizeKey,
) {
  if (teamId !== save.myTeamId) return;
  const progressionKeys = Array.isArray(save.uclPrizesAwarded) ? save.uclPrizesAwarded : [];
  if (progressionKeys.includes(key)) return;
  save.uclPrizesAwarded = [...progressionKeys, key];
  const competition = europeanCompetitionLabel(save);
  addToUserBudget(save, teamId, EUROPEAN_PRIZES[competition.id][prizeKey], {
    key: `${competition.id}:${key}`,
    category: `Premio deportivo · ${competition.name}`,
    description: uefaPrizeDescription(key, competition.name),
    date: save.currentDate,
  });
}

const EUROPEAN_PARTICIPATION_COMPETITIONS = [
  { id: "ucl", name: "Champions League", ledger: "uclPrizesAwarded" },
  { id: "uel", name: "Europa League", ledger: "uelPrizesAwarded" },
  { id: "uecl", name: "Conference League", ledger: "ueclPrizesAwarded" },
] as const;

/**
 * Acredita el premio por participar en la fase liga el 1 de julio de la campaña.
 * Se llama al crear una carrera, al cargar partidas antiguas y al cerrar la
 * temporada anterior. El ledger por competición hace la operación idempotente.
 * Si una partida antigua ya cobró el premio al disputar su primer encuentro,
 * se conserva el dinero y se corrige la fecha del aviso a 1 de julio.
 */
export function grantEuropeanParticipationAtSeasonStart(save: SaveGame): SaveGame {
  if (!save?.myTeamId) return save;

  const seasonStartDate = `${getSeasonStartYear(save.season)}-07-01`;
  const financialLedger = Array.isArray(save.financialIncomeLedger)
    ? save.financialIncomeLedger
    : [];
  const notifications = Array.isArray(save.seasonNotifications) ? save.seasonNotifications : [];
  let nextNotifications = notifications;

  for (const competition of EUROPEAN_PARTICIPATION_COMPETITIONS) {
    const participants = getEuropeanParticipantsForSave(save, competition.id);
    if (!participants.includes(save.myTeamId)) continue;

    const progressionLedger = Array.isArray((save as any)[competition.ledger])
      ? ((save as any)[competition.ledger] as string[])
      : [];
    const incomeId = `${save.season}:financial_income:${competition.id}:participation`;
    const wasAlreadyPaid =
      progressionLedger.includes("participation") || financialLedger.includes(incomeId);

    if (!progressionLedger.includes("participation")) {
      (save as any)[competition.ledger] = [...progressionLedger, "participation"];
    }

    if (wasAlreadyPaid) {
      // Migración visual: el ingreso pudo abonarse al primer partido en versiones
      // anteriores. No se vuelve a sumar al presupuesto; solo se fecha el aviso
      // en el día en que debió recibirse.
      const existingIndex = nextNotifications.findIndex((item: any) => item.id === incomeId);
      if (existingIndex >= 0) {
        nextNotifications = nextNotifications.map((item: any) =>
          item.id === incomeId ? { ...item, date: seasonStartDate } : item,
        );
      } else {
        nextNotifications = addFinancialIncomeNotification(nextNotifications, {
          id: incomeId,
          season: save.season,
          date: seasonStartDate,
          teamId: save.myTeamId,
          amount: EUROPEAN_PRIZES[competition.id].participation,
          category: `Premio deportivo · ${competition.name}`,
          message: `El club ha recibido un premio por participar en la fase liga de la ${competition.name}.`,
        });
      }
      continue;
    }

    addToUserBudget(save, save.myTeamId, EUROPEAN_PRIZES[competition.id].participation, {
      key: `${competition.id}:participation`,
      category: `Premio deportivo · ${competition.name}`,
      description: `El club ha recibido un premio por participar en la fase liga de la ${competition.name}.`,
      date: seasonStartDate,
    });
    // addToUserBudget crea un array nuevo con el comunicado; sincronízalo para
    // no sobrescribirlo al finalizar esta migración/abono.
    nextNotifications = Array.isArray(save.seasonNotifications)
      ? save.seasonNotifications
      : nextNotifications;
  }

  save.seasonNotifications = nextNotifications;
  return save;
}

/**
 * Apply post-match aftermath for a UCL fixture to BOTH teams:
 *  - decrement suspension counters by 1 (remove completed)
 *  - decrement injuredUntil by 1 for still-injured squad members (recover one matchday earlier)
 *  - credit league-phase prize money to the user's team when applicable
 */
function applyUCLMatchAftermath(save: SaveGame, homeId: string, awayId: string): SaveGame {
  // Se llama por partido; mutamos el snapshot que ya posee el simulador en vez
  // de serializar toda la carrera cada vez.
  const next = save;
  for (const teamId of [homeId, awayId]) {
    // Injuries — bump injuredUntil down by 1 for players still injured per their league matchday
    const lg = teamById(teamId).league as any;
    const md = next.currentMatchday?.[lg] ?? 0;
    const squad = next.squads?.[teamId];
    if (squad?.length) {
      for (const p of squad) {
        if (p.injuredUntil && p.injuredUntil > md) {
          p.injuredUntil = Math.max(md, p.injuredUntil - 1);
        }
      }
    }
  }

  // Prize money — participation + league-phase W/D for user's team.
  // Every non-transfer payment creates a persistent, idempotent inbox entry.
  if (next.myTeamId === homeId || next.myTeamId === awayId) {
    const fx = next.uclFixtures?.find(
      (f) =>
        f.homeId === homeId && f.awayId === awayId && f.result && f.round?.startsWith("Jornada"),
    );
    const competition = fx?.europeanCompetition
      ? europeanCompetitionLabelById(fx.europeanCompetition)
      : europeanCompetitionLabel(next);
    if (fx?.result) {
      const isHome = next.myTeamId === homeId;
      const gf = isHome ? fx.result.homeGoals : fx.result.awayGoals;
      const ga = isHome ? fx.result.awayGoals : fx.result.homeGoals;
      if (gf > ga) {
        addToUserBudget(next, next.myTeamId, EUROPEAN_PRIZES[competition.id].leagueWin, {
          key: `${competition.id}:match:${fx.id}:win`,
          category: `Premio por partido · ${competition.name}`,
          description: `El club ha recibido un premio por ganar su partido de la fase liga de la ${competition.name}.`,
          date: fx.date ?? next.currentDate,
        });
      } else if (gf === ga) {
        addToUserBudget(next, next.myTeamId, EUROPEAN_PRIZES[competition.id].leagueDraw, {
          key: `${competition.id}:match:${fx.id}:draw`,
          category: `Premio por partido · ${competition.name}`,
          description: `El club ha recibido un premio por empatar su partido de la fase liga de la ${competition.name}.`,
          date: fx.date ?? next.currentDate,
        });
      }
    }
  }

  return next;
}

export function simulateUCLMatchday(save: SaveGame, matchday: number): SaveGame {
  let next: SaveGame = createFastMutationSnapshot(save);

  if (!next.uclFixtures) return next;

  const matchdayFixtures = next.uclFixtures.filter((f) => f.matchday === matchday && !f.result);

  for (const f of matchdayFixtures) {
    const simmed = simulateFixtureInline(next, f);

    const idx = next.uclFixtures.findIndex((x) => x.id === f.id);

    if (idx >= 0) {
      next.uclFixtures[idx] = simmed;

      next = applyMatchToStats(next, simmed);
      next = applyUCLMatchAftermath(next, simmed.homeId, simmed.awayId);

      // Update UCL table (league phase only)

      if (simmed.result && next.ucl && isUCLLeaguePhaseFixture(simmed.round)) {
        next.ucl.table = applyUCLTableResult(
          next.ucl.table,
          simmed.homeId,
          simmed.awayId,
          simmed.result.homeGoals,
          simmed.result.awayGoals,
        );
      }
    }
  }

  // Note: UCL draws are not implemented yet, but could be added here in the future

  return next;
}

/**







 * Play a specific fixture by ID: simulate just my game, leave the rest of the matchday open.







 */

export function playSpecificFixture(
  save: SaveGame,
  fixtureId: string,
  fast = false,
): { save: SaveGame; fixture: Fixture | null } {
  let next: SaveGame = createFastMutationSnapshot(save);

  // Try to find fixture in league fixtures

  const leagueFixtures = Array.isArray(next.fixtures?.[next.myLeague])
    ? next.fixtures[next.myLeague]
    : [];
  let fixture = leagueFixtures.find((f) => f.id === fixtureId);

  if (fixture && !fixture.result) {
    next.fixtures[next.myLeague] = [...leagueFixtures];
    const mutableLeagueFixtures = next.fixtures[next.myLeague];
    fixture = mutableLeagueFixtures.find((f) => f.id === fixtureId);
    const simmed = simulateFixtureInline(next, fixture!, fast);

    const idx = mutableLeagueFixtures.findIndex((x) => x.id === fixtureId);

    if (idx >= 0) {
      mutableLeagueFixtures[idx] = simmed;

      const isUserMatch = simmed.homeId === next.myTeamId || simmed.awayId === next.myTeamId;
      // A live match is only provisional here. The manager can alter goals,
      // scorers, substitutions and even missed/converted penalties before the
      // final chronicle becomes official.
      if (!isUserMatch) {
        next.standings[next.myLeague] = applyResult(next.standings[next.myLeague], simmed);
        next = applyMatchToStats(next, simmed);
        ensureLeaguePhaseFixtures(next, next.myLeague);
      }
    }

    return { save: next, fixture: simmed };
  }

  // A user match can reach this function with a result already present because
  // another calendar path produced a provisional/pre-simulated result. That
  // result is still valid input for the live match player; returning null here
  // used to abort `startMatch()` and leave the UI stuck at 0'.
  if (fixture?.result && (fixture.homeId === next.myTeamId || fixture.awayId === next.myTeamId)) {
    console.log("Using existing provisional user fixture result:", fixture.id);
    return { save: next, fixture };
  }

  // Try to find fixture in cup fixtures

  for (const lg of Object.keys(next.cupFixtures)) {
    const cupList = next.cupFixtures[lg as LeagueId];
    if (!Array.isArray(cupList)) continue;

    fixture = cupList.find((f) => f.id === fixtureId);

    if (fixture && !fixture.result) {
      next.cupFixtures[lg as LeagueId] = [...cupList];
      const mutableCupList = next.cupFixtures[lg as LeagueId];
      fixture = mutableCupList.find((f) => f.id === fixtureId);
      // Check if this is a user match - if so, use regular simulation (no auto extra time/penalties)

      const isUserMatch = fixture!.homeId === next.myTeamId || fixture!.awayId === next.myTeamId;

      const simmed = simulateFixtureInline(next, fixture!, fast, isUserMatch ? false : true);

      const idx = mutableCupList.findIndex((x) => x.id === fixtureId);

      if (idx >= 0) {
        mutableCupList[idx] = simmed;

        // Live cup matches are also provisional until the manager finishes
        // the watched chronicle (including extra time / shootout where used).
        if (!isUserMatch) next = applyMatchToStats(next, simmed);
      }

      return { save: next, fixture: simmed };
    }
  }

  // Try to find fixture in UCL fixtures

  if (next.uclFixtures) {
    fixture = next.uclFixtures.find((f) => f.id === fixtureId);

    if (fixture && !fixture.result) {
      next.uclFixtures = [...next.uclFixtures];
      fixture = next.uclFixtures.find((f) => f.id === fixtureId);
      const simmed = simulateFixtureInline(next, fixture!, fast);

      const idx = next.uclFixtures.findIndex((x) => x.id === fixtureId);

      if (idx >= 0) {
        next.uclFixtures[idx] = simmed;

        const isUserMatch = simmed.homeId === next.myTeamId || simmed.awayId === next.myTeamId;
        if (!isUserMatch) {
          next = applyMatchToStats(next, simmed);

          // Update UCL table (league phase only)
          if (simmed.result && next.ucl && isUCLLeaguePhaseFixture(simmed.round)) {
            next.ucl.table = applyUCLTableResult(
              next.ucl.table,
              simmed.homeId,
              simmed.awayId,
              simmed.result.homeGoals,
              simmed.result.awayGoals,
            );
          }
        }
      }

      return { save: next, fixture: simmed };
    }
  }

  if (fixture?.result && (fixture.homeId === next.myTeamId || fixture.awayId === next.myTeamId)) {
    console.log("Using existing provisional user fixture result:", fixture.id);
    return { save: next, fixture };
  }

  // Try to find fixture in the isolated Europa League / Conference League
  // stores. These competitions reuse the Champions engine internally, but
  // their fixtures must remain completely isolated from `uclFixtures`.
  for (const comp of ["uel", "uecl"] as const) {
    const key = comp === "uel" ? "uelFixtures" : "ueclFixtures";
    const europeanList = Array.isArray((next as any)[key]) ? (next as any)[key] : [];
    fixture = europeanList.find((f: Fixture) => f.id === fixtureId);

    if (fixture && !fixture.result) {
      (next as any)[key] = [...europeanList];
      const mutableEuropeanList = (next as any)[key] as Fixture[];
      fixture = mutableEuropeanList.find((f) => f.id === fixtureId);
      if (!fixture) break;

      const simmed = {
        ...simulateFixtureInline(next, { ...fixture, europeanCompetition: comp } as Fixture, fast),
        europeanCompetition: comp,
      };

      const idx = mutableEuropeanList.findIndex((x) => x.id === fixtureId);
      if (idx >= 0) {
        mutableEuropeanList[idx] = simmed;
      }

      return { save: next, fixture: simmed };
    }

    if (fixture?.result && (fixture.homeId === next.myTeamId || fixture.awayId === next.myTeamId)) {
      return {
        save: next,
        fixture: { ...fixture, europeanCompetition: comp },
      };
    }
  }

  // Continental (Libertadores/Sudamericana/AFC) y fase L: el live los
  // encuentra aquí igual que a Europa; el resultado es provisional hasta
  // el commit final de la crónica.
  const continentalLists: Array<[string, Fixture[]]> = [
    ["libertadoresFixtures", next.libertadoresFixtures ?? []],
    ["sudamericanaFixtures", next.sudamericanaFixtures ?? []],
    ["afcFixtures", next.afcFixtures ?? []],
    ["faseLFixtures", next.faseL?.fixtures ?? []],
  ];
  for (const [key, list] of continentalLists) {
    fixture = list.find((f: Fixture) => f.id === fixtureId);
    if (fixture && !fixture.result) {
      const mutableList = [...list];
      fixture = mutableList.find((f) => f.id === fixtureId);
      if (!fixture) break;
      const simmed = simulateFixtureInline(next, fixture, fast);
      const idx = mutableList.findIndex((x) => x.id === fixtureId);
      if (idx >= 0) mutableList[idx] = simmed;
      if (key === "faseLFixtures" && next.faseL)
        next.faseL = { ...next.faseL, fixtures: mutableList };
      else (next as any)[key] = mutableList;
      return { save: next, fixture: simmed };
    }
    if (fixture?.result && (fixture.homeId === next.myTeamId || fixture.awayId === next.myTeamId)) {
      return { save: next, fixture };
    }
  }

  return { save: next, fixture: null };
}

/**
 * Commit the final chronicle of a user-watched fixture exactly once.
 * The live route keeps the result provisional until this transition, so goals,
 * cards, injuries, substitutions and standings all use the same final state.
 */
export function commitLiveFixtureResult(save: SaveGame, fixtureId: string, result: any): SaveGame {
  if (!result) return save;

  // Idempotencia persistida (29-12-2026): si la partida ya confirmó este
  // fixture, un segundo commit (refresco/rejuego) actualiza el resultado
  // guardado —p. ej. la prórroga— pero no vuelve a aplicar clasificación,
  // tarjetas ni progresión. Antes solo se miraba la bandera del resultado
  // entrante, y un rejuego traía un provisional sin bandera.
  const existingLists: any[][] = [
    save.fixtures?.[save.myLeague] ?? [],
    ...Object.values(save.cupFixtures ?? {}),
    save.uclFixtures ?? [],
    (save as any).uelFixtures ?? [],
    (save as any).ueclFixtures ?? [],
    save.libertadoresFixtures ?? [],
    save.sudamericanaFixtures ?? [],
    save.afcFixtures ?? [],
    save.faseL?.fixtures ?? [],
  ];
  const existingFixture = existingLists
    .filter(Array.isArray)
    .flatMap((list) => list)
    .find((f: any) => f?.id === fixtureId);
  const alreadyCommittedInSave =
    (existingFixture?.result as any)?.liveCommitted === true ||
    (existingFixture?.result as any)?.liveStatsCommitted === true ||
    hasCommittedFixtureStats(save, fixtureId);

  let next: SaveGame = createFastMutationSnapshot(save);
  let fixture: Fixture | undefined;
  let competition: "league" | "cup" | "ucl" | "european" | "continental" | undefined;
  let continentalKey: "libertadores" | "sudamericana" | "afc" | "faseL" | undefined;
  let europeanCompetition: "uel" | "uecl" | undefined;
  let cupLeague: LeagueId | undefined;

  const leagueList = next.fixtures?.[next.myLeague] ?? [];
  const leagueIndex = leagueList.findIndex((f) => f.id === fixtureId);
  if (leagueIndex >= 0) {
    next.fixtures[next.myLeague] = [...leagueList];
    const mutableLeagueList = next.fixtures[next.myLeague];
    fixture = mutableLeagueList[leagueIndex];
    competition = "league";
    mutableLeagueList[leagueIndex] = {
      ...fixture,
      result: { ...result, liveCommitted: true },
    };
  }

  if (!fixture && next.cupFixtures) {
    for (const [lg, list] of Object.entries(next.cupFixtures)) {
      if (!Array.isArray(list)) continue;
      const index = list.findIndex((f) => f.id === fixtureId);
      if (index >= 0) {
        next.cupFixtures[lg as LeagueId] = [...list];
        const mutableCupList = next.cupFixtures[lg as LeagueId];
        fixture = mutableCupList[index];
        competition = "cup";
        cupLeague = lg as LeagueId;
        mutableCupList[index] = {
          ...fixture,
          result: { ...result, liveCommitted: true },
        };
        break;
      }
    }
  }

  if (!fixture && next.uclFixtures) {
    const index = next.uclFixtures.findIndex((f) => f.id === fixtureId);
    if (index >= 0) {
      fixture = next.uclFixtures[index];
      competition = "ucl";
      next.uclFixtures[index] = {
        ...fixture,
        result: { ...result, liveCommitted: true },
      };
    }
  }

  if (!fixture) {
    for (const comp of ["uel", "uecl"] as const) {
      const key = comp === "uel" ? "uelFixtures" : "ueclFixtures";
      const list = Array.isArray((next as any)[key]) ? ((next as any)[key] as Fixture[]) : [];
      const index = list.findIndex((f) => f.id === fixtureId);
      if (index >= 0) {
        (next as any)[key] = [...list];
        const mutableList = (next as any)[key] as Fixture[];
        fixture = mutableList[index];
        europeanCompetition = comp;
        competition = "european";
        mutableList[index] = {
          ...fixture,
          result: { ...result, liveCommitted: true },
          europeanCompetition: comp,
        };
        fixture = mutableList[index];
        break;
      }
    }
  }

  if (!fixture) {
    // Continental en vivo (Libertadores/Sudamericana/AFC) y fase L
    // (supercopas/Concacaf/Mundial/previas): mismo commit que Europa.
    const lists: Array<["libertadores" | "sudamericana" | "afc" | "faseL", Fixture[]]> = [
      ["libertadores", next.libertadoresFixtures ?? []],
      ["sudamericana", next.sudamericanaFixtures ?? []],
      ["afc", next.afcFixtures ?? []],
      ["faseL", next.faseL?.fixtures ?? []],
    ];
    for (const [key, list] of lists) {
      const index = list.findIndex((f) => f.id === fixtureId);
      if (index < 0) continue;
      const mutableList = [...list];
      fixture = mutableList[index];
      competition = "continental";
      continentalKey = key;
      mutableList[index] = { ...fixture, result: { ...result, liveCommitted: true } };
      fixture = mutableList[index];
      if (key === "faseL" && next.faseL) next.faseL = { ...next.faseL, fixtures: mutableList };
      else (next as any)[`${key}Fixtures`] = mutableList;
      break;
    }
  }

  if (!fixture || !competition) return save;

  if (!result.liveCommitted && !alreadyCommittedInSave) {
    const officialFixture = { ...fixture, result: { ...result, liveCommitted: true } };

    if (competition === "league") {
      next.standings[next.myLeague] = applyResult(next.standings[next.myLeague], officialFixture);
      next = applyMatchToStats(next, officialFixture, {
        skipPlayerPerformanceStats: true,
        skipInjuryRecord: true,
      });
    } else if (competition === "cup") {
      next = applyMatchToStats(next, officialFixture, {
        skipPlayerPerformanceStats: true,
        skipInjuryRecord: true,
      });
    } else if (competition === "continental") {
      next = applyMatchToStats(next, officialFixture, {
        skipPlayerPerformanceStats: true,
        skipInjuryRecord: true,
      });
      // Progresión de la competición: resto de partidos de la fecha,
      // siguiente ronda, campeón y premios, igual que en simulación.
      const throughDate = officialFixture.date ?? next.currentDate ?? "9999-12-31";
      if (continentalKey === "faseL") next = simulateFaseLThroughDate(next, throughDate);
      else if (continentalKey === "afc") next = simulateAfcThroughDate(next, throughDate);
      else next = simulateSouthAmericanThroughDate(next, throughDate);
    } else if (competition === "european" && europeanCompetition) {
      next = applyMatchToStats(next, officialFixture, {
        skipPlayerPerformanceStats: true,
        skipInjuryRecord: true,
      });
      next = runEuropeanEngine(next, europeanCompetition, (engine) => {
        if (
          officialFixture.result &&
          engine.ucl &&
          isUCLLeaguePhaseFixture(officialFixture.round)
        ) {
          engine.ucl.table = applyUCLTableResult(
            engine.ucl.table,
            officialFixture.homeId,
            officialFixture.awayId,
            officialFixture.result.homeGoals,
            officialFixture.result.awayGoals,
          );
        }
        return applyUCLMatchAftermath(engine, officialFixture.homeId, officialFixture.awayId);
      });
    } else {
      next = applyMatchToStats(next, officialFixture, {
        skipPlayerPerformanceStats: true,
        skipInjuryRecord: true,
      });
      if (officialFixture.result && next.ucl && isUCLLeaguePhaseFixture(officialFixture.round)) {
        next.ucl.table = applyUCLTableResult(
          next.ucl.table,
          officialFixture.homeId,
          officialFixture.awayId,
          officialFixture.result.homeGoals,
          officialFixture.result.awayGoals,
        );
      }
      next = applyUCLMatchAftermath(next, officialFixture.homeId, officialFixture.awayId);
    }
  }

  // Final de copa decidida en la cabina: campeón registrado al
  // confirmar, también si el resultado ya venía liveCommitted del 90'
  // y la prórroga/tanda llegaron en un segundo commit.
  if (competition === "cup" && cupLeague) recordCupChampionIfFinalDecided(next, cupLeague);

  ensureAllLeaguePhaseFixtures(next, [next.myLeague]);
  next = ensurePromotionPlayoffFixtures(next, next.currentDate);
  saveSaveWithRetry(next);
  return next;
}

/**
 * Persists the detailed results already simulated by the calendar scheduler.
 * The scheduler owns the exact day/score shown to the player; this bridge
 * updates the official save, league table, discipline, injuries and match
 * bookkeeping without counting player appearances/goals twice.
 */
export function commitCalendarScheduleResults(
  save: SaveGame,
  results: Array<{ fixtureId: string; date?: string; result: SimResult; scoreOnly?: boolean }>,
): SaveGame {
  // Batch de stats: aplicar ratings/tarjetas de toda la jornada sin copiar
  // el mapa de ~25.000 entradas por jugador registrado.
  return withPlayerStatsBatch(() => commitCalendarScheduleResultsImpl(save, results));
}

function commitCalendarScheduleResultsImpl(
  save: SaveGame,
  results: Array<{ fixtureId: string; date?: string; result: SimResult; scoreOnly?: boolean }>,
): SaveGame {
  if (!save || !Array.isArray(results) || results.length === 0) return save;

  const league = save.myLeague;
  const originalFixtures = Array.isArray(save.fixtures?.[league]) ? save.fixtures[league] : [];
  if (originalFixtures.length === 0) return save;

  let next = createFastMutationSnapshot(save);
  next.fixtures[league] = [...originalFixtures];
  let changed = false;
  const seen = new Set<string>();
  const orderedResults = [...results].sort(
    (a, b) =>
      String(a.date ?? "").localeCompare(String(b.date ?? "")) ||
      a.fixtureId.localeCompare(b.fixtureId),
  );

  for (const entry of orderedResults) {
    if (!entry?.fixtureId || !entry.result || seen.has(entry.fixtureId)) continue;
    seen.add(entry.fixtureId);

    const fixtureIndex = next.fixtures[league].findIndex(
      (fixture) => fixture.id === entry.fixtureId,
    );
    if (fixtureIndex < 0) continue;

    const existing = next.fixtures[league][fixtureIndex];
    // Existing official results are never applied to standings or discipline a second time.
    if (existing.result) continue;

    const officialFixture: Fixture = {
      ...existing,
      date: entry.date || existing.date || usePlayersStore.getState().currentDate,
      result: entry.scoreOnly ? { ...entry.result, matchStatsApplied: true } : { ...entry.result },
    };
    next.fixtures[league][fixtureIndex] = officialFixture;
    if (Array.isArray(next.standings?.[league])) {
      next.standings[league] = applyResult(next.standings[league], officialFixture);
    }

    // Calendar simulations have already recorded appearances, goals and assists
    // in the players store. Keep the rich result here for history/news, but only
    // apply the remaining official post-match systems in this pass. Old saves may
    // only have a score in the schedule; they contain no detail to reconstruct,
    // so avoid fabricating player ratings, injuries, sanctions or MOTM.
    if (!entry.scoreOnly) {
      // Reutilizar el once y la formación con los que se simuló el partido: así
      // las tarjetas/sanciones/estadísticas se aplican a los jugadores que de
      // verdad jugaron, en vez de regenerar una alineación distinta.
      const simResult: any = entry.result;
      const simHomeXI =
        Array.isArray(simResult.homeStartingLineup) && simResult.homeStartingLineup.length > 0
          ? simResult.homeStartingLineup
          : undefined;
      const simAwayXI =
        Array.isArray(simResult.awayStartingLineup) && simResult.awayStartingLineup.length > 0
          ? simResult.awayStartingLineup
          : undefined;
      next = applyMatchToStats(
        next,
        simHomeXI && simAwayXI
          ? ({
              ...officialFixture,
              homeFormation: simResult.homeFormation,
              awayFormation: simResult.awayFormation,
            } as any)
          : officialFixture,
        {
          skipAppearanceAndScoringStats: true,
          ...(simHomeXI && simAwayXI ? { homeXI: simHomeXI, awayXI: simAwayXI } : {}),
        },
      );
    }
    changed = true;

    // `currentMatchday` means the next league round to process. Advance it only
    // when every fixture in the current round has an official result, and do so
    // sequentially in case several complete rounds were queued together.
    let currentMatchday = Number(next.currentMatchday?.[league] ?? 1);
    while (true) {
      const roundFixtures = (next.fixtures[league] ?? []).filter(
        (fixture) => Number(fixture.matchday) === currentMatchday,
      );
      if (roundFixtures.length === 0 || roundFixtures.some((fixture) => !fixture.result)) break;
      next.currentMatchday[league] = currentMatchday + 1;
      currentMatchday += 1;
    }
  }

  if (!changed) return save;

  const country = LEAGUES[league]?.country;
  if (country) {
    const cupLeague = getPrimaryLeagueForCountry(country) as LeagueId | undefined;
    if (
      cupLeague &&
      cupLeague !== league &&
      next.currentMatchday[cupLeague] < next.currentMatchday[league]
    ) {
      next.currentMatchday[cupLeague] = next.currentMatchday[league];
    }
  }

  ensureAllLeaguePhaseFixtures(next, [league]);
  next = ensurePromotionPlayoffFixtures(next, usePlayersStore.getState().currentDate);
  saveSaveWithRetry(next);
  return next;
}

/**







 * Play my next league match: simulate just my game, leave the rest of the matchday open.







 */

/**
 * Repara resultados 0-0 procedentes del antiguo fallback de XI vacío.
 * Solo toca resultados sin xG, alineaciones, valoraciones ni eventos; los 0-0
 * normales que sí guardan datos completos se conservan intactos.
 */
export function repairPlaceholderCalendarResults(save: SaveGame): {
  save: SaveGame;
  repairedIds: string[];
} {
  if (!save?.fixtures) return { save, repairedIds: [] };
  const isEmpty = (value: any) => !Array.isArray(value) || value.length === 0;
  const isPlaceholder = (fixture: Fixture) => {
    const result: any = fixture.result;
    if (!result || Number(result.homeGoals) !== 0 || Number(result.awayGoals) !== 0) return false;
    if (Number(result.xgHome ?? 0) !== 0 || Number(result.xgAway ?? 0) !== 0) return false;
    return [
      result.events,
      result.cards,
      result.injuries,
      result.ratings,
      result.homeLineup,
      result.awayLineup,
      result.homeStartingLineup,
      result.awayStartingLineup,
      result.homeFinalLineup,
      result.awayFinalLineup,
    ].every(isEmpty);
  };

  // Solo reparamos la liga del usuario. Los marcadores de ligas de fondo son
  // deliberadamente compactos y pueden representar empates 0-0 legítimos.
  const league = save.myLeague;
  const placeholders = (save.fixtures[league] ?? [])
    .filter((fixture) => isPlaceholder(fixture))
    .map((fixture) => ({ league, fixture }));
  if (placeholders.length === 0) return { save, repairedIds: [] };

  let next: SaveGame = createFastMutationSnapshot(save);
  const repairedIds: string[] = [];
  const clonedLeagues = new Set<LeagueId>();

  for (const { league, fixture } of placeholders) {
    const list = next.fixtures?.[league];
    if (!Array.isArray(list)) continue;
    if (!clonedLeagues.has(league)) {
      next.fixtures[league] = [...list];
      clonedLeagues.add(league);
    }
    const index = next.fixtures[league].findIndex((candidate) => candidate.id === fixture.id);
    if (index < 0 || !isPlaceholder(next.fixtures[league][index])) continue;
    const home = teamById(fixture.homeId);
    const away = teamById(fixture.awayId);
    if (!home || !away) continue;

    const homeContext = {
      fixtureId: fixture.id,
      opponentId: fixture.awayId,
      isHome: true,
      competition: fixture.competition,
      matchday: fixture.matchday,
    };
    const awayContext = {
      fixtureId: fixture.id,
      opponentId: fixture.homeId,
      isHome: false,
      competition: fixture.competition,
      matchday: fixture.matchday,
    };
    const homeData = getStartersWithFormation(next, fixture.homeId, {
      fixture: homeContext as any,
    });
    const awayData = getStartersWithFormation(next, fixture.awayId, {
      fixture: awayContext as any,
    });
    if (homeData.players.length !== 11 || awayData.players.length !== 11) {
      console.error(`[stats-repair] Fixture ${fixture.id} kept pending: legal XI unavailable`, {
        home: homeData.players.length,
        away: awayData.players.length,
      });
      continue;
    }
    const result = simulateMatchFast(home, away, homeData.players, awayData.players, {
      homeTactics: loadTactics(fixture.homeId),
      awayTactics: loadTactics(fixture.awayId),
      homeFormation: homeData.formation,
      awayFormation: awayData.formation,
      matchContext: matchContextForFixture(fixture, home, away),
    });

    const repairedFixture = { ...next.fixtures[league][index], result };
    next.fixtures[league][index] = repairedFixture;
    next = applyMatchToStats(next, repairedFixture, {
      homeXI: homeData.players,
      awayXI: awayData.players,
    });
    repairedIds.push(fixture.id);
  }

  for (const league of clonedLeagues) {
    let standings = emptyStandings(league);
    for (const fixture of next.fixtures[league] ?? []) {
      if (fixture.result) standings = applyResult(standings, fixture);
    }
    next.standings[league] = sortStandings(standings, league, next.fixtures[league] ?? []);
    ensureLeaguePhaseFixtures(next, league);
    let matchday = 1;
    while (true) {
      const round = (next.fixtures[league] ?? []).filter(
        (fixture) => Number(fixture.matchday) === matchday,
      );
      if (round.length === 0 || round.some((fixture) => !fixture.result)) break;
      matchday += 1;
    }
    next.currentMatchday[league] = matchday;
  }

  return { save: next, repairedIds };
}

export function playMyNextMatch(save: SaveGame): { save: SaveGame; fixture: Fixture | null } {
  let next: SaveGame = createFastMutationSnapshot(save);

  const my = getMyNextFixture(next);

  if (!my) return { save: next, fixture: null };

  const simmed = simulateFixtureInline(next, my);

  next.fixtures[next.myLeague] = [...(next.fixtures[next.myLeague] ?? [])];
  const idx = next.fixtures[next.myLeague].findIndex((x) => x.id === my.id);

  next.fixtures[next.myLeague][idx] = simmed;

  next.standings[next.myLeague] = applyResult(next.standings[next.myLeague], simmed);

  next = applyMatchToStats(next, simmed);
  ensureLeaguePhaseFixtures(next, next.myLeague);

  return { save: next, fixture: simmed };
}

/**







 * Play my next cup match: simulate just my cup game.







 */

export function playMyNextCupMatch(save: SaveGame): { save: SaveGame; fixture: Fixture | null } {
  let next: SaveGame = createFastMutationSnapshot(save);

  const myCupFixtures = getMyUpcomingCupFixtures(next).filter((f) => f.competition === "cup");

  if (myCupFixtures.length === 0) return { save: next, fixture: null };

  const my = myCupFixtures[0];
  const targetLeague = my.league ?? next.myLeague;
  const sourceCupList = next.cupFixtures[targetLeague] ?? [];
  next.cupFixtures[targetLeague] = [...sourceCupList];

  const simmed = simulateFixtureInline(next, my, false, true);

  const idx = next.cupFixtures[targetLeague].findIndex((x) => x.id === my.id);

  if (idx >= 0) next.cupFixtures[targetLeague][idx] = simmed;

  next = applyMatchToStats(next, simmed);
  ensureLeaguePhaseFixtures(next, next.myLeague);

  return { save: next, fixture: simmed };
}

// Fast synchronous version for UI responsiveness - only simulates essential leagues

export function finishMatchdayFast(save: SaveGame, leaguesToSim?: LeagueId[]): SaveGame {
  let next: SaveGame = createFastMutationSnapshot(save);

  const targetLeagues = leaguesToSim || [save.myLeague];

  for (const lg of targetLeagues) {
    if (Array.isArray(next.fixtures[lg])) next.fixtures[lg] = [...next.fixtures[lg]];
    if (Array.isArray(next.standings[lg])) next.standings[lg] = [...next.standings[lg]];
  }

  for (const lg of targetLeagues) {
    const md = next.currentMatchday[lg];

    const remaining = next.fixtures[lg]?.filter((f) => f.matchday === md && !f.result) || [];

    for (const f of remaining) {
      // Use fast simulation mode for all matches in fast mode

      const sim = simulateFixtureInline(next, f, true);

      const idx = next.fixtures[lg].findIndex((x) => x.id === f.id);

      if (idx >= 0) next.fixtures[lg][idx] = sim;

      next.standings[lg] = applyResult(next.standings[lg], sim);

      next = applyMatchToStats(next, sim);
    }

    next.currentMatchday[lg] = md + 1;
  }

  // Advance cup for simulated leagues only

  for (const cupLg of targetLeagues) {
    advanceCupForLeague(next, cupLg);
  }

  if (targetLeagues.includes(save.myLeague)) {
    advanceUCL(next);
  }

  ensureAllLeaguePhaseFixtures(next, targetLeagues);
  return next;
}

// ULTRA-FAST: Generate fake but realistic match result (no squad lookup, O(1))
// Fase C: usa los mismos parámetros centrales y perfil de liga que el motor
// real; antes replicaba la curva vieja (0,39/7,5, 2,95 fijos) y habría
// quedado desalineado con el resto de partidos.
function generateFakeMatchResult(home: Team, away: Team): SimResult {
  const homeOvr = (home.att + home.mid + home.def) / 3;
  const awayOvr = (away.att + away.mid + away.def) / 3;
  const profile = resolveMatchProfile(home.league, away.league);
  const diff = Math.max(-30, Math.min(30, (homeOvr - awayOvr) * profile.parity));
  const effectiveDiff = diff + profile.homeAdvantage;
  const rawShare =
    0.5 +
    MATCH_ENGINE_PARAMS.curveAmplitude * Math.tanh(effectiveDiff / MATCH_ENGINE_PARAMS.curveScale);
  const share = Math.max(
    MATCH_ENGINE_PARAMS.shareMin,
    Math.min(MATCH_ENGINE_PARAMS.shareMax, rawShare),
  );
  const homeXg = profile.goalsPerMatch * share * (0.97 + Math.random() * 0.06);
  const awayXg = profile.goalsPerMatch * (1 - share) * (0.97 + Math.random() * 0.06);
  const { homeGoals, awayGoals } = sampleScoreline(homeXg, awayXg, profile.drawRho);
  return {
    homeGoals: Math.min(7, homeGoals),
    awayGoals: Math.min(6, awayGoals),
    events: [],
    cards: [],
    injuries: [],
    xgHome: homeXg,
    xgAway: awayXg,
  };
}

// Ultra-fast fake stats generation - simplified for speed

function generateFakeStatsForBackgroundLeagues(_save: SaveGame, _leagues: LeagueId[]) {
  // Disabled intentionally: season statistics must be derived from official
  // fixture results through the shared match-stat commit path. Synthetic goals
  // and appearances were independent of scores and could inflate rankings.
}

// Big 5 European leagues for VIP deep simulation

const BIG5_LEAGUES: LeagueId[] = ["laliga", "premier", "seriea", "bundesliga", "ligue1"];

// Additional important leagues for VIP deep simulation

const IMPORTANT_LEAGUES: LeagueId[] = [
  "ligaportugal",
  "1aproleague",
  "eredivisie",
  "trendyolsperlig",
];

function isVIPLeague(leagueId: LeagueId, userLeague: LeagueId): boolean {
  return (
    leagueId === userLeague ||
    BIG5_LEAGUES.includes(leagueId) ||
    IMPORTANT_LEAGUES.includes(leagueId)
  );
}

/**







 * LAYERED SIMULATION - MAXIMUM PERFORMANCE:







 * - VIP Leagues (Big 5 + User's league): Deep simulation







 * - Background Leagues: fast detailed simulation on the calendar's due dates







 * - Daily work is split between the day before and after the user's league match







 */

export function simulateBackgroundLeaguesOnly(
  save: SaveGame,
  currentDate: string,
  nextMatchDate?: string,
  includeAllLeagues = false,
): SaveGame {
  return measureCalendarJumpPhase("simulation.backgroundLeaguesSchedule", () =>
    simulateBackgroundLeaguesOnlyImpl(save, currentDate, nextMatchDate, includeAllLeagues),
  );
}

/**
 * Guarda de próxima jornada de fondo (salto largo): escanear las 46 ligas
 * (~14.000 fixtures) cada día para descubrir que ninguna jornada vence
 * hasta dentro de unos días era trabajo tirado. Solo en modo
 * includeAllLeagues (salto); la primera pasada siempre es completa, así
 * lo vencido heredado se encola igual, y si nacen fixtures de fase
 * (cambia el total) se reescanea.
 */
let backgroundLeaguesGuard: { key: string; nextDue: string; fixtureCount: number } | null = null;

function simulateBackgroundLeaguesOnlyImpl(
  save: SaveGame,
  currentDate: string,
  _nextMatchDate?: string,
  includeAllLeagues = false,
): SaveGame {
  const userLeague = save.myLeague;
  const seasonStartYear = getSeasonStartYear(save.season);
  const leagueKickoff = getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday;
  if (currentDate < addDaysToIso(leagueKickoff, -1)) return save;

  const guardKey = `${save.season}|${userLeague}|${includeAllLeagues ? 1 : 0}`;
  let fixtureCount = 0;
  if (includeAllLeagues) {
    for (const list of Object.values(save.fixtures ?? {})) {
      if (Array.isArray(list)) fixtureCount += list.length;
    }
    if (
      backgroundLeaguesGuard &&
      backgroundLeaguesGuard.key === guardKey &&
      backgroundLeaguesGuard.fixtureCount === fixtureCount &&
      currentDate < backgroundLeaguesGuard.nextDue
    ) {
      return save;
    }
  }
  let nextDueCandidate: string | null = null;
  let rescanTomorrow = false;

  // Participantes europeos solo hacen falta si alguna liga necesita fechas
  // canónicas (fixtures sin fecha); en el avance normal no se calculan.
  let europeanTeamIds: Set<string> | null = null;
  const europeanIds = () =>
    (europeanTeamIds ??= new Set([
      ...getEuropeanParticipantsForSave(save, "ucl"),
      ...getEuropeanParticipantsForSave(save, "uel"),
      ...getEuropeanParticipantsForSave(save, "uecl"),
    ]));
  let changed = false;
  const previousPending = save.pendingBackgroundSims ?? [];
  const newScheduledSims = previousPending.filter(
    (entry) =>
      entry.isCup ||
      entry.league === userLeague ||
      (!includeAllLeagues && isVIPLeague(entry.league, userLeague)),
  );
  // Secondary-league queue dates from older versions were tied to the user's
  // matchday counter. Rebuild those entries from the official fixture dates.
  if (newScheduledSims.length !== previousPending.length) changed = true;

  const pendingIndex = new Map<string, number>();
  const fixtureDateMigrations = new Map<LeagueId, Fixture[]>();
  newScheduledSims.forEach((entry, index) => {
    if (entry.isCup) return;
    pendingIndex.set(`${entry.league}:${Number(entry.matchday)}`, index);
  });

  const leagues = Object.keys(save.fixtures ?? {}) as LeagueId[];
  let simulationLeagueIndex = 0;

  for (const league of leagues) {
    if (league === userLeague) continue; // La liga propia la gestiona el calendario visible.
    const side = getBackgroundLeagueSlotSide(simulationLeagueIndex++);
    if (!includeAllLeagues && isVIPLeague(league, userLeague)) continue;

    const originalFixtures = save.fixtures?.[league] ?? [];
    if (originalFixtures.length === 0) continue;

    // Una sola pasada por liga: primera jornada incompleta, su fecha más
    // tardía y si falta alguna fecha. Antes: regex por fixture, mapa por
    // jornada y fechas canónicas de las 47 ligas en cada día de avance.
    const isIso = (value: unknown): value is string => {
      if (typeof value !== "string" || value.length !== 10) return false;
      if (value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) return false;
      for (let i = 0; i < 10; i++) {
        if (i === 4 || i === 7) continue;
        const code = value.charCodeAt(i);
        if (code < 48 || code > 57) return false;
      }
      return true;
    };
    let anyMissingDate = false;
    let maxMatchday = 0;
    const roundProgress = new Map<
      number,
      { unfinished: number; latestDate: string | null; allDated: boolean }
    >();
    for (const fixture of originalFixtures) {
      if (!isIso(fixture.date)) anyMissingDate = true;
      const matchday = Number(fixture.matchday);
      if (!Number.isFinite(matchday) || matchday <= 0) continue;
      if (matchday > maxMatchday) maxMatchday = matchday;
      let progress = roundProgress.get(matchday);
      if (!progress) {
        progress = { unfinished: 0, latestDate: null, allDated: true };
        roundProgress.set(matchday, progress);
      }
      if (!fixture.result) progress.unfinished += 1;
      if (isIso(fixture.date)) {
        if (!progress.latestDate || fixture.date > progress.latestDate)
          progress.latestDate = fixture.date;
      } else {
        progress.allDated = false;
      }
    }

    let fixtures = originalFixtures;
    let canonicalRoundDates: string[] | null = null;
    const canonicalDates = () => {
      if (!canonicalRoundDates) {
        const ids = europeanIds();
        const hasEuropeanParticipant = originalFixtures.some(
          (fixture) => ids.has(fixture.homeId) || ids.has(fixture.awayId),
        );
        canonicalRoundDates = getLeagueRoundTargetDates(
          league,
          maxMatchday,
          seasonStartYear,
          hasEuropeanParticipant,
        );
      }
      return canonicalRoundDates;
    };
    if (anyMissingDate) {
      const dates = canonicalDates();
      fixtures = originalFixtures.map((fixture) => ({
        ...fixture,
        date: fixture.date || dates[Number(fixture.matchday) - 1] || null,
      }));
      fixtureDateMigrations.set(league, fixtures);
      changed = true;
      // La migración puede dar fecha a la jornada incompleta: recalcular
      // su estado con las fechas ya asignadas.
      for (const progress of roundProgress.values()) {
        progress.latestDate = null;
        progress.allDated = true;
      }
      for (const fixture of fixtures) {
        const matchday = Number(fixture.matchday);
        const progress = roundProgress.get(matchday);
        if (!progress) continue;
        if (isIso(fixture.date)) {
          if (!progress.latestDate || fixture.date > progress.latestDate)
            progress.latestDate = fixture.date;
        } else {
          progress.allDated = false;
        }
      }
    }

    // Resolve only the first incomplete round for this division in each daily
    // tick. This prevents a legacy save from trying to simulate half a season
    // in one frame; overdue rounds catch up naturally on subsequent advances.
    const incompleteMatchdays = [...roundProgress.entries()]
      .filter(([, progress]) => progress.unfinished > 0)
      .map(([matchday]) => matchday)
      .sort((a, b) => a - b);
    for (const matchday of incompleteMatchdays) {
      const progress = roundProgress.get(matchday)!;
      const scheduledRoundDate = progress.allDated
        ? progress.latestDate
        : canonicalDates()[matchday - 1];
      if (!scheduledRoundDate) continue;
      // Each background league is split consistently: half is simulated one
      // day before its scheduled round and half one day after it.
      const dueDate = addDaysToIso(scheduledRoundDate, side === "before" ? -1 : 1);
      if (dueDate > currentDate) {
        if (!nextDueCandidate || dueDate < nextDueCandidate) nextDueCandidate = dueDate;
        break;
      }
      rescanTomorrow = true;
      const key = `${league}:${matchday}`;
      const existingAt = pendingIndex.get(key);
      if (existingAt !== undefined) {
        const existing = newScheduledSims[existingAt];
        if (existing.date !== dueDate && existing.date > currentDate) {
          newScheduledSims[existingAt] = { ...existing, date: dueDate };
          changed = true;
        }
        break;
      }
      newScheduledSims.push({ league, matchday, isCup: false, date: dueDate });
      pendingIndex.set(key, newScheduledSims.length - 1);
      changed = true;
      break;
    }
  }

  if (includeAllLeagues) {
    backgroundLeaguesGuard = {
      key: guardKey,
      fixtureCount,
      nextDue: rescanTomorrow
        ? addDaysToIso(currentDate, 1)
        : (nextDueCandidate ?? addDaysToIso(currentDate, 7)),
    };
  }
  if (!changed) return save;
  const next: SaveGame = createFastMutationSnapshot(save);
  if (fixtureDateMigrations.size > 0) {
    next.fixtures = { ...save.fixtures };
    for (const [league, datedFixtures] of fixtureDateMigrations) {
      next.fixtures[league] = datedFixtures;
    }
  }
  next.pendingBackgroundSims = newScheduledSims;
  return next;
}

/**
 * Repara rondas de copa ya sorteadas pero incompletas o malformadas en un
 * save antiguo (p. ej. octavos con 7 de 8 partidos, un cruce sin rival o un
 * duplicado sin jugar). Sin esto, los ganadores salen en número impar y la
 * siguiente ronda nunca se sortea: la copa se queda parada en esa ronda.
 * Solo actúa cuando los equipos elegibles se conocen con certeza (ronda
 * anterior completa) y los que faltan cuadran exactamente con los partidos
 * que faltan; nunca toca un resultado ya jugado ni inventa una ronda que
 * aún no se ha sorteado (eso lo hace autoDrawForeignCups / la ceremonia).
 */
function repairNationalCupRounds(save: SaveGame, cutoffDate: string): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  const cupStart = nationalCupStartForSeason(seasonStartYear);
  const cutoffOffset = Math.floor(
    (new Date(`${cutoffDate}T00:00:00Z`).getTime() -
      new Date(`${cupStart}T00:00:00Z`).getTime()) /
      86400000,
  );
  let next = save;
  const countries = [
    ...new Set(
      (Object.values(LEAGUES) as Array<{ country?: string }>)
        .map((league) => league.country)
        .filter((country): country is string => Boolean(country)),
    ),
  ];

  for (const country of countries) {
    const primaryLeague = getPrimaryLeagueForCountry(country) as LeagueId | undefined;
    if (!primaryLeague) continue;
    const schedule = getCupStructureForCountry(country, seasonStartYear).schedule;
    let list = next.cupFixtures?.[primaryLeague];
    if (!Array.isArray(list) || list.length === 0) continue;
    let cupData: ReturnType<typeof initCup> | null = null;
    const roundFixturesOf = (round: string) =>
      list.filter((fixture) => fixture.round === round && !fixture.promotionPlayoff);
    const winnersOf = (round: string): string[] | null => {
      const fixtures = roundFixturesOf(round);
      if (fixtures.length === 0 || fixtures.some((fixture) => !fixture.result)) return null;
      return fixtures.map((fixture) =>
        getCupMatchWinner(fixture.result) === "home" ? fixture.homeId : fixture.awayId,
      );
    };

    for (let stepIdx = 0; stepIdx < schedule.length; stepIdx++) {
      const step = schedule[stepIdx];
      if (cutoffOffset < step.drawMatchday) continue;
      const fixtures = roundFixturesOf(step.round);
      if (fixtures.length === 0) continue;
      // Vía rápida del avance diario: ronda completa y sana, nada que reparar.
      if (fixtures.length * 2 === step.size) {
        const teams = new Set<string>();
        let healthy = true;
        for (const fixture of fixtures) {
          if (
            !fixture.homeId ||
            !fixture.awayId ||
            fixture.homeId === fixture.awayId ||
            teams.has(fixture.homeId) ||
            teams.has(fixture.awayId)
          ) {
            healthy = false;
            break;
          }
          teams.add(fixture.homeId);
          teams.add(fixture.awayId);
        }
        if (healthy) continue;
      }
      cupData ??= initCup(country, seasonStartYear);

      const previousStep = schedule[stepIdx - 1];
      let eligible: string[] | null;
      if (step.round === "Preliminar") {
        eligible = [...(cupData.preliminaryParticipants ?? [])];
      } else if (previousStep?.round === "Preliminar") {
        const prelimWinners = winnersOf("Preliminar");
        eligible = prelimWinners ? [...prelimWinners, ...cupData.participants] : null;
      } else if (previousStep) {
        eligible = winnersOf(previousStep.round);
      } else {
        eligible = [...cupData.participants];
      }
      if (!eligible || eligible.length < 2 || eligible.length % 2 !== 0) continue;
      const expectedFixtures = eligible.length / 2;

      // Cruces malformados sin jugar (sin rival, equipo desconocido o equipo
      // repetido en la ronda) se retiran para poder reprogramar a sus
      // equipos; un duplicado ya jugado solo se retira si sobra en la ronda.
      const seenTeams = new Set<string>();
      const kept: Fixture[] = [];
      let dropped = false;
      for (const fixture of fixtures) {
        const malformed =
          !fixture.homeId ||
          !fixture.awayId ||
          fixture.homeId === fixture.awayId ||
          !teamById(fixture.homeId) ||
          !teamById(fixture.awayId) ||
          seenTeams.has(fixture.homeId) ||
          seenTeams.has(fixture.awayId);
        if (malformed && (!fixture.result || fixtures.length > expectedFixtures)) {
          dropped = true;
          continue;
        }
        seenTeams.add(fixture.homeId);
        seenTeams.add(fixture.awayId);
        kept.push(fixture);
      }

      const missingTeams = eligible.filter((teamId) => !seenTeams.has(teamId));
      const missingFixtures = expectedFixtures - kept.length;
      const canComplete =
        missingFixtures > 0 && missingTeams.length === missingFixtures * 2;
      if (!dropped && !canComplete) continue;
      if (missingFixtures > 0 && !canComplete) continue;

      if (next === save) next = createFastMutationSnapshot(save);
      if (next.cupFixtures[primaryLeague] === save.cupFixtures[primaryLeague]) {
        next.cupFixtures[primaryLeague] = [...list];
        list = next.cupFixtures[primaryLeague];
      }
      if (dropped) {
        const keptIds = new Set(kept.map((fixture) => fixture.id));
        const fixtureIds = new Set(fixtures.map((fixture) => fixture.id));
        list = list.filter(
          (fixture) => !fixtureIds.has(fixture.id) || keptIds.has(fixture.id),
        );
        next.cupFixtures[primaryLeague] = list;
      }
      if (canComplete) {
        for (let i = 0; i + 1 < missingTeams.length; i += 2) {
          let id = `cup-${primaryLeague}-${step.round}-repair-${i}`;
          let suffix = 0;
          while (list.some((fixture) => fixture.id === id)) {
            suffix += 1;
            id = `cup-${primaryLeague}-${step.round}-repair-${i}-${suffix}`;
          }
          list.push({
            id,
            competition: "cup",
            league: primaryLeague,
            matchday: step.matchday,
            round: step.round,
            date: nationalCupDateForSeason(step.matchday, seasonStartYear),
            homeId: missingTeams[i],
            awayId: missingTeams[i + 1],
          });
        }
      }
    }
  }
  return next;
}

/**
 * Resolve every already-drawn national-cup fixture up to a calendar date.
 *
 * Cup fixtures keep their fixed date; this helper never moves them. It is used
 * by the matchday/season fast-forward paths, which previously advanced league
 * matches but only processed cup draws, leaving cup results permanently empty.
 * Set includeUserTeam=false to leave the controlled club's own cup fixture for
 * the normal match screen.
 *
 * Con `dailyAdvance` (avance día a día) el partido del usuario de HOY se
 * respeta para que lo juegue, pero uno ya vencido (fecha pasada sin jugar,
 * p. ej. sorteo reanudado tarde en un save parado) se simula al avanzar:
 * antes el avance diario solo encolaba partidos con fecha exactamente
 * igual al día siguiente, así que una ronda sorteada tarde nacía con fecha
 * pasada y no se jugaba nunca.
 */
export function simulateNationalCupsThroughDate(
  save: SaveGame,
  cutoffDate: string,
  includeUserTeam = false,
  options?: { dailyAdvance?: boolean; forceUserCupDraw?: boolean },
): SaveGame {
  const dailyAdvance = options?.dailyAdvance === true;
  // En un salto confirmado que pasa del día del partido, la ceremonia del
  // usuario no puede retener el sorteo: se sortea solo aunque su club siga
  // vivo (includeUserTeam ya lo implicaba; forceUserCupDraw lo separa de
  // proteger su partido de hoy en el avance diario).
  const drawUserCupEvenIfAlive = includeUserTeam || options?.forceUserCupDraw === true;
  let next = fixCupDraws(save);
  const userTeamId = next.myTeamId;
  const MAX_ITERATIONS = 64;
  const isUserFixture = (fixture: Fixture) =>
    Boolean(userTeamId) && (fixture.homeId === userTeamId || fixture.awayId === userTeamId);
  // En avance diario solo se protege el partido del usuario de la fecha
  // destino; el vencido se juega. En el resto de vías manda includeUserTeam.
  const protectsUserFixture = (fixture: Fixture, date: string) =>
    isUserFixture(fixture) &&
    !includeUserTeam &&
    (!dailyAdvance || date >= cutoffDate);

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    next = repairNationalCupRounds(next, cutoffDate);
    // Draw foreign rounds whose draw date has arrived; this creates fixtures but
    // deliberately does not simulate them.
    next = autoDrawForeignCups(next, cutoffDate, drawUserCupEvenIfAlive);

    const pendingByDate = new Map<string, Map<string, number>>();

    for (const [league, rawList] of Object.entries(next.cupFixtures ?? {})) {
      if (!Array.isArray(rawList)) continue;
      for (const fixture of rawList as Fixture[]) {
        if (fixture.promotionPlayoff) continue;
        if (fixture.result) continue;

        const date = getCupFixtureDateIso(fixture, getSeasonStartYear(next.season));
        if (!date || date > cutoffDate) continue;
        if (protectsUserFixture(fixture, date)) continue;

        const byLeague = pendingByDate.get(date) ?? new Map<string, number>();
        byLeague.set(`${league}:${Number(fixture.matchday)}`, Number(fixture.matchday));
        pendingByDate.set(date, byLeague);
      }
    }

    if (pendingByDate.size === 0) break;

    const date = [...pendingByDate.keys()].sort()[0];
    const entries = pendingByDate.get(date);
    if (!entries?.size) break;

    const pending = [...(next.pendingBackgroundSims ?? [])].filter(
      (entry) => !(entry.isCup && entry.date === date),
    );

    for (const [key, matchday] of entries) {
      const league = key.split(":")[0] as LeagueId;
      pending.push({ league, matchday, isCup: true, date });
    }

    const before = [...pendingByDate.values()]
      .flatMap((m) => [...m.keys()])
      .sort()
      .join("|");

    next = processScheduledBackgroundSims(
      { ...next, pendingBackgroundSims: pending },
      date,
      // Solo se protege al usuario en la fecha destino del avance diario
      // (su partido de hoy); un partido vencido se resuelve en esta pasada.
      includeUserTeam || (dailyAdvance && date < cutoffDate) ? undefined : userTeamId,
    );

    // A completed cup round may now unlock the next draw. Re-run the draw gate
    // before looking for the next due date.
    next = repairNationalCupRounds(next, cutoffDate);
    next = autoDrawForeignCups(next, cutoffDate, drawUserCupEvenIfAlive);

    // Avoid an infinite loop on a malformed legacy fixture.
    const remaining = [
      ...new Set(
        Object.entries(next.cupFixtures ?? {}).flatMap(([league, list]: [string, any]) =>
          Array.isArray(list)
            ? list
                .filter((f: any) => !f.promotionPlayoff && !f.result)
                .filter((f: any) => {
                  const d = getCupFixtureDateIso(f, getSeasonStartYear(next.season));
                  return !!d && d <= cutoffDate && !protectsUserFixture(f, d);
                })
                .map((f: any) => `${league}:${Number(f.matchday)}`)
            : [],
        ),
      ),
    ]
      .sort()
      .join("|");

    if (remaining && remaining === before) break;
  }

  return next;
}

/**
 * Puesta al día de las copas nacionales al avanzar un día hasta `date`.
 *
 * Garantía: ninguna copa se queda parada en una ronda porque su fecha ya
 * pasó. Si falta el sorteo se hace (respetando la ceremonia del usuario
 * solo mientras no llegue el día del partido), si faltan partidos de una
 * ronda sorteada se programan, y todo partido vencido se juega en esta
 * pasada, en cadena ronda a ronda, hasta dejar cada copa al día o con
 * campeón. El único partido que no se simula es el del usuario en la
 * propia fecha destino, que queda para que lo juegue ese día.
 */
export function advanceNationalCupsToDate(save: SaveGame, date: string): SaveGame {
  return simulateNationalCupsThroughDate(save, date, false, { dailyAdvance: true });
}

/**
 * Garantía de cierre de un salto/simulación hasta `date`: todas las copas
 * nacionales quedan sorteadas y jugadas hasta esa fecha, esté el club del
 * usuario vivo o eliminado y hubiera ceremonia pendiente o no. Si la fecha
 * pasa de la final, cada copa termina con campeón. La ceremonia solo se
 * respeta en el avance normal que se detiene en su ventana; un salto
 * confirmado más allá del partido la resuelve sola.
 */
export function completeNationalCupsThroughDate(save: SaveGame, date: string): SaveGame {
  return simulateNationalCupsThroughDate(save, date, true, { forceUserCupDraw: true });
}

/**
 * Garantía de cierre de un salto confirmado / «saltar al final» hasta
 * `date` para TODAS las competiciones con sorteo, ceremonia o eliminatoria,
 * no solo las copas nacionales (auditoría 19-12-2026, misma clase de fallo
 * que la copa parada en octavos):
 *
 * - Previas europeas, supercopas (incl. semis sorteadas de España/Arabia),
 *   Concacaf e Intercontinental (fase L), Libertadores, Sudamericana y AFC:
 *   se juegan hasta la fecha incluido el club del usuario y también el
 *   partido de la propia fecha destino, que el pipeline diario del salto
 *   dejaba sin resolver (`isJumpTargetDate` lo saltaba y el resolvedor del
 *   calendario no conoce estas competiciones).
 * - Champions/Europa/Conference: si el sorteo de fase liga, playoff o
 *   eliminatorias está pendiente con el usuario vivo, se hace solo y se
 *   juegan todos los partidos vencidos, también los del usuario que
 *   hubieran quedado con fecha pasada (el motor de fondo solo simula a la
 *   IA y el resolvedor del calendario solo mira la fecha exacta del día).
 * - Playoffs de ascenso/descenso y de liga en cuadro de copa: incluido el
 *   club del usuario, que en modo salto quedaba como único sin jugar con
 *   fecha pasada (50/52 jugados y los 2 del Ceuta parados al saltar al
 *   25 de junio).
 * - Copas nacionales: la garantía ya existente.
 * - Ceremonias de sorteo vencidas: quedan marcadas como celebradas en
 *   automático, para que ninguna cola resucite al terminar el salto.
 *
 * Cada subsistema va aislado: si uno falla se registra y los demás cierran
 * igual. En avance normal no se usa: la ceremonia y el partido de hoy del
 * usuario se respetan allí.
 */
export function completeCompetitionsThroughDate(save: SaveGame, date: string): SaveGame {
  // Solo-lectura: la garantía de cierre de un salto no se ejecuta en la
  // segunda pestaña; simularla divergía de la partida guardada.
  if (isSaveWriteBlocked()) return save;
  let next = save;
  const seasonStartYear = getSeasonStartYear(next.season);
  const isolated = (label: string, run: (current: SaveGame) => SaveGame) => {
    try {
      next = run(next);
    } catch (error) {
      warnOnce(
        `complete-competitions:${label}:${date}`,
        `[salto] no se pudo cerrar ${label} hasta ${date}; el resto de competiciones sigue y se reintentará al avanzar.`,
        error,
      );
    }
  };

  // Fase L primero: cierra previas (puerta del sorteo de fase liga),
  // supercopas, Concacaf e Intercontinental hasta la fecha destino.
  isolated("fase L (previas/supercopas/Concacaf/Intercontinental)", (current) =>
    simulateFaseLThroughDate(current, date),
  );
  isolated("Libertadores/Sudamericana", (current) =>
    simulateSouthAmericanThroughDate(current, date),
  );
  isolated("AFC Champions", (current) => simulateAfcThroughDate(current, date));

  isolated("Champions/Europa/Conference", (current) => {
    let european = current;
    const offset = uclDayOffset(date, seasonStartYear);
    const uclCalendar = uclCalendarForSeason(seasonStartYear);
    const euCalendar = europeanCalendar(seasonStartYear);
    if (offset >= uclCalendar.leagueDraw) {
      european = initializeChampionsCompetition(european);
    }
    for (const comp of ["uel", "uecl"] as const) {
      if (offset >= euCalendar.leagueDraw) {
        european = initializeEuropeanCompetition(european, comp);
      }
    }

    const snapshot = () =>
      JSON.stringify([
        european.ucl?.drawState,
        european.uel?.drawState,
        european.uecl?.drawState,
        european.uclChampion ?? null,
        (european as any).uelChampion ?? null,
        (european as any).ueclChampion ?? null,
        (european.uclFixtures ?? []).filter((f) => f.result).length,
        (european.uelFixtures ?? []).filter((f) => f.result).length,
        (european.ueclFixtures ?? []).filter((f) => f.result).length,
        (european.uclFixtures ?? []).length,
        (european.uelFixtures ?? []).length,
        (european.ueclFixtures ?? []).length,
      ]);

    // Varias pasadas: cerrar la fase liga desbloquea el sorteo de playoff,
    // cerrar el playoff cablea octavos, etc., todo hasta la misma fecha.
    for (let pass = 0; pass < 10; pass += 1) {
      const before = snapshot();

      if (european.ucl) {
        if (
          offset >= uclCalendar.leagueDraw &&
          !european.ucl.drawState.leagueDone &&
          isEuropeanQualifyingComplete(european as never, "ucl")
        ) {
          european = applyUCLLeagueDraw(
            european,
            runSwissDraw(european.ucl.participants),
          );
        }
        if (european.ucl?.drawState.leagueDone) {
          const pendingDays = [
            ...new Set(
              (european.uclFixtures ?? [])
                .filter((f) => !f.result && f.matchday <= offset)
                .map((f) => f.matchday),
            ),
          ].sort((a, b) => a - b);
          for (const matchday of pendingDays) {
            const dayFixtures = (european.uclFixtures ?? []).filter(
              (f) => f.matchday === matchday && !f.result,
            );
            european = dayFixtures.some((f) => /^Jornada\s+\d+$/i.test(String(f.round ?? "")))
              ? simulateUCLLeagueMatchday(european, matchday)
              : simulateUCLKnockoutMatchday(european, matchday);
          }
          european = processUCLKnockoutProgress(european, offset);
        }
        if (
          european.ucl?.drawState.leagueDone &&
          !european.ucl.drawState.playoffDone &&
          offset >= uclCalendar.playoffDraw &&
          !(european.uclFixtures ?? []).some(
            (f) => /^Jornada\s+\d+$/i.test(String(f.round ?? "")) && !f.result,
          )
        ) {
          european = applyUCLPlayoffDraw(european);
        }
        if (
          european.ucl?.drawState.playoffDone &&
          !european.ucl.drawState.knockoutDone &&
          offset >= uclCalendar.knockoutDraw
        ) {
          european = applyUCLKnockoutDraw(european);
        }
      }

      for (const comp of ["uel", "uecl"] as const) {
        const state = european[comp];
        if (!state) continue;
        const fixtureKey = comp === "uel" ? "uelFixtures" : "ueclFixtures";
        if (
          offset >= euCalendar.leagueDraw &&
          !state.drawState.leagueDone &&
          isEuropeanQualifyingComplete(european as never, comp)
        ) {
          european = applyEuropeanLeagueDraw(
            european,
            comp,
            runSwissDraw(european[comp]!.participants),
          );
        }
        if (european[comp]?.drawState.leagueDone) {
          // Los fixtures de Europa/Conference llevan matchday = offset + 1.
          const pendingDays = [
            ...new Set(
              ((european[fixtureKey] ?? []) as Fixture[])
                .filter((f) => !f.result && f.matchday <= offset + 1)
                .map((f) => f.matchday),
            ),
          ].sort((a, b) => a - b);
          for (const matchday of pendingDays) {
            const dayFixtures = ((european[fixtureKey] ?? []) as Fixture[]).filter(
              (f) => f.matchday === matchday && !f.result,
            );
            european = dayFixtures.some((f) => /^Jornada\s+\d+$/i.test(String(f.round ?? "")))
              ? simulateEuropeanLeagueMatchday(european, comp, matchday)
              : simulateEuropeanKnockoutMatchday(european, comp, matchday);
          }
          european = processEuropeanKnockoutProgress(european, comp, offset);
        }
        if (
          european[comp]?.drawState.leagueDone &&
          !european[comp]!.drawState.playoffDone &&
          offset >= euCalendar.playoffDraw &&
          !((european[fixtureKey] ?? []) as Fixture[]).some(
            (f) => /^Jornada\s+\d+$/i.test(String(f.round ?? "")) && !f.result,
          )
        ) {
          european = applyEuropeanPlayoffDraw(european, comp);
        }
        if (
          european[comp]?.drawState.playoffDone &&
          !european[comp]!.drawState.knockoutDone &&
          offset >= euCalendar.knockoutDraw
        ) {
          european = applyEuropeanKnockoutDraw(european, comp);
        }
      }

      if (snapshot() === before) break;
    }
    return european;
  });

  isolated("playoffs de ascenso/descenso", (current) =>
    simulatePromotionPlayoffsThroughDate(current, date, true),
  );
  isolated("copas nacionales", (current) => completeNationalCupsThroughDate(current, date));
  // La copa completa puede desbloquear la final de un playoff generado tarde.
  isolated("playoffs de ascenso/descenso (cierre)", (current) =>
    simulatePromotionPlayoffsThroughDate(current, date, true),
  );

  isolated("ceremonias de sorteo", (current) => {
    for (const ceremony of dueDrawCeremonies(current as never, seasonStartYear, date)) {
      markDrawCeremony(current as never, ceremony, seasonStartYear, true);
    }
    if (current.cupDrawPending) current = { ...current, cupDrawPending: null };
    return current;
  });

  return next;
}

/**
 * Schedule foreign national cups in small, predictable daily batches.
 *
 * The user's country is always handled by the normal cup flow. Every other
 * country gets its cup round assigned to a nearby day so advancing the
 * calendar never has to simulate all national cups at once.
 *
 * Countries are assigned to safe Tue/Wed/Thu dates inside the current round
 * window. The batch size is calculated from the number of safe dates available,
 * so normal rounds use small batches while compressed UEFA weeks still finish
 * before the global draw gate.
 */
// Foreign cups share the same round slot globally, but their actual simulations
// are spread over the 14-day match window. Two countries per day means even a
// 28-country season finishes the whole wave before the next draw at +14 days.
function getForeignCupLeagues(save: SaveGame): LeagueId[] {
  const userCountry = LEAGUES[save.myLeague]?.country;
  const seenCountries = new Set<string>();

  return (Object.keys(save.cupFixtures) as LeagueId[])
    .filter((lg) => {
      if (!Array.isArray(save.cupFixtures[lg])) return false;
      const country = LEAGUES[lg]?.country;
      if (!country || seenCountries.has(country)) return false;
      const primary = getPrimaryLeagueForCountry(country);
      if (!primary || primary !== lg) return false;

      // La copa del país del usuario también entra en la cola de simulación
      // cuando la ronda activa NO contiene a su equipo (por ejemplo, una
      // ronda previa en la que el Villarreal tiene bye). Si el usuario tiene
      // un partido en esa ronda, se deja fuera para que se resuelva mediante
      // el flujo de "volver a la temporada".
      if (country === userCountry) {
        const structure =
          (save.cupFixtures as any)[`${primary}_structure`] ||
          getCupStructureForCountry(country, getSeasonStartYear(save.season));
        const schedule = structure?.schedule || [];
        const cupFixtures = save.cupFixtures[primary] || [];
        const activeStep = schedule.find((step: any) =>
          cupFixtures.some((f: any) => f.round === step.round && !f.result),
        );

        if (!activeStep) return false;

        const userHasActiveFixture = cupFixtures.some(
          (f: any) =>
            f.round === activeStep.round &&
            !f.result &&
            (f.homeId === save.myTeamId || f.awayId === save.myTeamId),
        );

        if (userHasActiveFixture) return false;
      }

      seenCountries.add(country);
      return true;
    })
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Returns true only when every country that participates in the given global
 * cup slot has finished that slot's round. This is the gate for the NEXT draw.
 */
export function isGlobalNationalCupRoundComplete(save: SaveGame, globalSlot: number): boolean {
  const userCountry = LEAGUES[save.myLeague]?.country;
  const countries = new Set<string>();

  for (const lg of Object.keys(LEAGUES) as LeagueId[]) {
    const country = LEAGUES[lg]?.country;
    if (country) countries.add(country);
  }

  for (const country of countries) {
    const primaryLeague = getPrimaryLeagueForCountry(country) as LeagueId | undefined;
    if (!primaryLeague) continue;

    const schedule = getGlobalCupScheduleForCountry(country, getSeasonStartYear(save.season));
    const step = schedule.find((s: any) => s.globalSlot === globalSlot);
    if (!step) continue; // This country joined the common calendar later.

    const fixtures = save.cupFixtures[primaryLeague];

    // The round must have been drawn and every match must be resolved before
    // the common draw for the following slot is allowed.
    if (!Array.isArray(fixtures)) return false;

    const roundFixtures = fixtures.filter(
      (f: any) => f.round === step.round && !f.promotionPlayoff,
    );
    if (roundFixtures.length === 0) return false;

    if (!roundFixtures.every((f: any) => !!f.result)) return false;
  }

  return true;
}

export async function scheduleBackgroundCupsOnly(
  save: SaveGame,
  _matchday: number,
  currentDate: string,
): Promise<SaveGame> {
  const next: SaveGame = createFastMutationSnapshot(save);
  const foreignCupLeagues = getForeignCupLeagues(next);

  if (foreignCupLeagues.length === 0) return save;

  const newScheduledSims = [...(next.pendingBackgroundSims || [])];
  for (let index = 0; index < foreignCupLeagues.length; index++) {
    const lg = foreignCupLeagues[index];
    const cupFixtures = next.cupFixtures[lg];
    if (!Array.isArray(cupFixtures)) continue;

    const country = LEAGUES[lg]?.country;
    if (!country) continue;

    const structure =
      (next.cupFixtures as any)[`${lg}_structure`] ||
      getCupStructureForCountry(country, getSeasonStartYear(save.season));
    const schedule = structure.schedule || [];

    // Only schedule the first round that still has unplayed fixtures. The next
    // round is not created until the global draw gate is reached.
    const activeStep = schedule.find((step: any) =>
      cupFixtures.some((f: any) => f.round === step.round && !f.result),
    );

    if (!activeStep) continue;

    const activeFixtures = cupFixtures.filter(
      (f: any) => f.round === activeStep.round && !f.result,
    );
    if (activeFixtures.length === 0) continue;

    const roundFixtures = cupFixtures.filter((f: any) => f.round === activeStep.round && !f.result);
    // The fixture date is fixed when the round is created. Never move it here.
    // The background scheduler is only a simulation queue, not a calendar
    // authority.
    const scheduledByDate = new Map<string, typeof roundFixtures>();
    for (const fixture of roundFixtures) {
      const date = getCupFixtureDateIso(fixture, getSeasonStartYear(next.season));
      if (!date) continue;
      const list = scheduledByDate.get(date) ?? [];
      list.push(fixture);
      scheduledByDate.set(date, list);
    }
    for (const [date] of scheduledByDate) {
      const exists = newScheduledSims.some(
        (entry) =>
          entry.isCup &&
          entry.league === lg &&
          entry.matchday === activeStep.matchday &&
          entry.date === date,
      );
      if (!exists) {
        newScheduledSims.push({
          league: lg,
          matchday: activeStep.matchday,
          isCup: true,
          date,
        });
      }
    }
  }

  next.pendingBackgroundSims = newScheduledSims;
  return next;
}

/**
 * Rebuilds current-season scoring and appearance counters from official saved
 * fixtures. This intentionally preserves non-statistical player state (injuries,
 * morale, energy, ratings and discipline) and does not change fixture results.
 *
 * Missing scorer events are reconstructed deterministically from participants
 * and position weights, so repaired team goal totals agree with official scores.
 */
export function repairCurrentSeasonPlayerStats(save: SaveGame): {
  fixturesProcessed: number;
  missingGoalEventsReconstructed: number;
} {
  const store = usePlayersStore.getState();
  const allFixtures: Fixture[] = [
    ...Object.values(save.fixtures ?? {}).flat(),
    ...Object.values(save.cupFixtures ?? {}).flat(),
    ...(save.uclFixtures ?? []),
    ...(save.uelFixtures ?? []),
    ...(save.ueclFixtures ?? []),
    ...((save.ucl as any)?.fixtures ?? []),
    ...((save.ucl as any)?.leagueFixtures ?? []),
    ...((save.uel as any)?.fixtures ?? []),
    ...((save.uel as any)?.leagueFixtures ?? []),
    ...((save.uecl as any)?.fixtures ?? []),
    ...((save.uecl as any)?.leagueFixtures ?? []),
  ];
  const fixtures = [
    ...new Map(allFixtures.filter((f) => f?.id && f.result).map((f) => [f.id, f])).values(),
  ];
  const zeroKeys = [
    "goals",
    "assists",
    "appearances",
    "cupGoals",
    "cupAssists",
    "cupAppearances",
    "uclGoals",
    "uclAssists",
    "uclAppearances",
    "uelGoals",
    "uelAssists",
    "uelAppearances",
    "ueclGoals",
    "ueclAssists",
    "ueclAppearances",
    "libertadoresGoals",
    "libertadoresAssists",
    "libertadoresAppearances",
    "sudamericanaGoals",
    "sudamericanaAssists",
    "sudamericanaAppearances",
    "afcGoals",
    "afcAssists",
    "afcAppearances",
  ];
  const nextStats: Record<string, any> = {};
  for (const [id, existing] of Object.entries(store.stats ?? {})) {
    const next: any = { ...existing };
    for (const key of zeroKeys) next[key] = 0;
    if (existing.dynamicStats) {
      next.dynamicStats = {
        ...existing.dynamicStats,
        seasonGoals: 0,
        seasonAssists: 0,
        seasonAppearances: 0,
        seasonMinutes: 0,
      };
    }
    nextStats[id] = next;
  }
  store.setState({ stats: nextStats });

  let missingGoalEventsReconstructed = 0;
  const committed = new Set<string>();
  const competitionOf = (fixture: Fixture): string => fixtureStatsCompetition(fixture);
  const isScoringEvent = (event: any) =>
    event && ["goal", "penalty_goal", "free_kick_goal"].includes(event.type) && event.scorerId;
  const positionWeight = (player: Player) => {
    const positions = player.positions ?? [];
    if (positions.includes("GK")) return 0.01;
    if (positions.some((p) => ["ST", "CF"].includes(p))) return 5;
    if (positions.some((p) => ["LW", "RW", "CAM", "LF", "RF"].includes(p))) return 3.5;
    if (positions.some((p) => ["CM", "LM", "RM", "CDM"].includes(p))) return 1.8;
    return 0.65;
  };

  for (const fixture of fixtures) {
    if (committed.has(fixture.id) || !fixture.result) continue;
    committed.add(fixture.id);
    const result = fixture.result;
    const competition = competitionOf(fixture);
    const unique = (players: Player[]) => [
      ...new Map(players.filter(Boolean).map((p) => [p.id, p])).values(),
    ];
    const playerForId = (id: string) => store.getSimPlayer(id);
    const homeIds = new Set<string>(participantIdsOf(result, "home"));
    const awayIds = new Set<string>(participantIdsOf(result, "away"));
    for (const rating of result.ratings ?? []) {
      const player = playerForId(rating.playerId);
      if (homeIds.has(rating.playerId) || player?.clubId === fixture.homeId)
        homeIds.add(rating.playerId);
      else if (awayIds.has(rating.playerId) || player?.clubId === fixture.awayId)
        awayIds.add(rating.playerId);
    }
    let home = unique([...homeIds].map(playerForId).filter(Boolean) as Player[]);
    let away = unique([...awayIds].map(playerForId).filter(Boolean) as Player[]);
    if (home.length === 0) home = store.getSimSquad(fixture.homeId).slice(0, 11);
    if (away.length === 0) away = store.getSimSquad(fixture.awayId).slice(0, 11);
    const minutes = new Map<string, number>(
      resultRatings(result, (id) => store.getSimPlayer(id)).map((r: any) => [
        r.playerId,
        Math.max(0, Number(r.minutes) || 0),
      ]),
    );
    const participants = new Set<string>([
      ...home.map((p) => p.id),
      ...away.map((p) => p.id),
      ...(result.substitutions ?? []).map((sub: any) => sub.playerInId),
    ]);
    for (const id of participants) store.recordAppearance(id, competition, minutes.get(id) ?? 90);

    const regularEvents = [...(result.events ?? []), ...(result.extraTime?.events ?? [])].filter(
      isScoringEvent,
    );
    const ownGoals = [...(result.events ?? []), ...(result.extraTime?.events ?? [])].filter(
      (event: any) => event?.type === "own_goal",
    );
    const creditedByTeam = { home: 0, away: 0 };
    for (const event of regularEvents) {
      const scorer = String(event.scorerId);
      const team = event.team === "home" ? "home" : "away";
      creditedByTeam[team] += 1;
      store.recordGoal(scorer, competition);
      if (event.assistId) store.recordAssist(String(event.assistId), competition);
    }
    // Reconstruct only goals whose scorer event is absent. Own goals are
    // included in the score but deliberately excluded from individual goals.
    // MatchEvent.team is the team receiving the own-goal score.
    const ownByTeam = {
      home: ownGoals.filter((event: any) => event.team === "home").length,
      away: ownGoals.filter((event: any) => event.team === "away").length,
    };
    const creditMissing = (team: "home" | "away", target: number, players: Player[]) => {
      const count = Math.max(0, target - ownByTeam[team] - creditedByTeam[team]);
      const candidates = players.filter((p) => !p.positions?.includes("GK"));
      if (!candidates.length) return;
      const total = candidates.reduce((sum, p) => sum + positionWeight(p), 0);
      for (let i = 0; i < count; i++) {
        // Stable weighted selection: repair is reproducible for the same save.
        let roll =
          ((i * 0.61803398875 +
            (Number.parseInt(fixture.id.replace(/\D/g, "").slice(-5) || "1", 10) % 97) / 97) %
            1) *
          total;
        let scorer = candidates[candidates.length - 1];
        for (const candidate of candidates) {
          roll -= positionWeight(candidate);
          if (roll <= 0) {
            scorer = candidate;
            break;
          }
        }
        store.recordGoal(scorer.id, competition);
        missingGoalEventsReconstructed += 1;
      }
    };
    creditMissing("home", Number(result.homeGoals) || 0, home);
    creditMissing("away", Number(result.awayGoals) || 0, away);
  }
  return { fixturesProcessed: fixtures.length, missingGoalEventsReconstructed };
}


/**
 * Moral post-partido de los equipos CPU (2026-12-27). Antes la moral solo
 * se movía en el equipo del usuario (satisfaction.ts) y la CPU vivía en
 * 70 para siempre; ahora participantes CPU decaen hacia neutro y se
 * mueven por resultado, nota, goles/asistencias y lesión, con tope por
 * partido. Se llama solo desde rutas de registro ya idempotentes
 * (matchStatsApplied / ledger), nunca para el equipo del usuario.
 */
function applyCpuMoraleAfterMatch(
  store: ReturnType<typeof usePlayersStore.getState>,
  result: SimResult,
  homeTeamId: string,
  awayTeamId: string,
  userTeamId: string | null | undefined,
): void {
  const homeGoals = (result.homeGoals ?? 0) + (result.extraTime?.homeGoals ?? 0);
  const awayGoals = (result.awayGoals ?? 0) + (result.extraTime?.awayGoals ?? 0);
  const goalsBy = new Map<string, number>();
  const assistsBy = new Map<string, number>();
  for (const event of [...(result.events ?? []), ...(result.extraTime?.events ?? [])]) {
    if (event.type === "own_goal" || !event.scorerId) continue;
    goalsBy.set(event.scorerId, (goalsBy.get(event.scorerId) ?? 0) + 1);
    if (event.assistId) assistsBy.set(event.assistId, (assistsBy.get(event.assistId) ?? 0) + 1);
  }
  const injuredIds = new Set((result.injuries ?? []).map((injury) => injury.playerId));
  withPlayerStatsBatch(() => {
    for (const rating of result.ratings ?? []) {
      const teamId = rating.team === "home" ? homeTeamId : awayTeamId;
      if (!teamId || teamId === userTeamId) continue;
      const own = rating.team === "home" ? homeGoals : awayGoals;
      const rival = rating.team === "home" ? awayGoals : homeGoals;
      store.recordMoraleAfterMatch(rating.playerId, {
        minutes: Number(rating.minutes) || 0,
        rating: rating.rating,
        goals: goalsBy.get(rating.playerId) ?? 0,
        assists: assistsBy.get(rating.playerId) ?? 0,
        result: own > rival ? "win" : own < rival ? "loss" : "draw",
        injured: injuredIds.has(rating.playerId),
      });
    }
  });
}

// Shared helper: given a squad of players and a result, record goals/assists/cards/injuries

export function recordFakeMatchStats(
  ...args: Parameters<typeof recordFakeMatchStatsImpl>
): ReturnType<typeof recordFakeMatchStatsImpl> {
  return measureCalendarJumpPhase("simulation.recordStats", () =>
    recordFakeMatchStatsImpl(...args),
  );
}
function recordFakeMatchStatsImpl(
  store: ReturnType<typeof usePlayersStore.getState>,
  homePlayers: Player[],
  awayPlayers: Player[],
  result: SimResult,
  currentMatchday: number,
  competition: "league" | "cup" | "ucl" | "uel" | "uecl" = "league",
  matchDate?: string,
  fixtureId?: string,
  ledgerSave?: SaveGame,
) {
  // La clave temporada+fixture es el token durable de idempotencia; el flag
  // del resultado se conserva por compatibilidad con saves anteriores.
  if (result.matchStatsApplied || hasCommittedFixtureStats(ledgerSave, fixtureId)) return;
  // Fast-simulated matches already contain the same authoritative events as
  // detailed matches. Never generate a second, random set of scorers/cards:
  // that could credit a player who had already been substituted.
  const allPlayers = new Map(
    [
      ...homePlayers,
      ...awayPlayers,
      ...((result.homeLineup ?? []) as any[]).filter((p) => p && typeof p === "object"),
      ...((result.awayLineup ?? []) as any[]).filter((p) => p && typeof p === "object"),
    ].map((p) => [p.id, p]),
  );

  const minuteMap = new Map(
    (result.ratings ?? []).map((pr: any) => [pr.playerId, Number(pr.minutes) || 0]),
  );
  const participants = new Set<string>();
  if (result.ratings?.length) {
    for (const pr of result.ratings) participants.add(pr.playerId);
  } else {
    for (const id of participantIdsOf(result)) participants.add(id);
    if (participants.size === 0) {
      for (const p of homePlayers) participants.add(p.id);
      for (const p of awayPlayers) participants.add(p.id);
    }
  }

  // Registro fusionado (salto largo 29-12-2026): se agregan primero los
  // conteos por jugador en el mismo orden (incluida la reconstrucción de
  // goles sin eventos, que consume aleatoriedad) y se aplica una sola
  // mutación por participante con recordMatchParticipantStats. El estado
  // final es el de las llamadas sueltas de antes: aparición, nota
  // (auditoría de demarcaciones 18-12-2026: sin nota registrada el fondo
  // progresaba con nota neutra), moral CPU (el usuario va por
  // satisfaction.ts), goles/asistencias, tarjetas, porterías a cero y MVP.
  type ParticipantDelta = {
    minutes?: number;
    rating?: number;
    moraleOutcome?: Parameters<typeof nextMoraleAfterMatch>[1];
    goals: number;
    assists: number;
    yellowCards: number;
    redCards: number;
    accumulatedYellowCards: number;
    cleanSheet: boolean;
    defensiveCleanSheet: boolean;
    motm: boolean;
  };
  const deltas = new Map<string, ParticipantDelta>();
  const deltaFor = (playerId: string): ParticipantDelta => {
    let delta = deltas.get(playerId);
    if (!delta) {
      delta = {
        goals: 0,
        assists: 0,
        yellowCards: 0,
        redCards: 0,
        accumulatedYellowCards: 0,
        cleanSheet: false,
        defensiveCleanSheet: false,
        motm: false,
      };
      deltas.set(playerId, delta);
    }
    return delta;
  };
  for (const playerId of participants) {
    deltaFor(playerId).minutes = minuteMap.has(playerId) ? minuteMap.get(playerId) : 90;
  }
  for (const pr of result.ratings ?? []) {
    deltaFor(pr.playerId).rating = pr.rating;
  }
  {
    const homeTeamId = homePlayers[0]?.teamId ?? "";
    const awayTeamId = awayPlayers[0]?.teamId ?? "";
    const userTeamId = ledgerSave?.myTeamId;
    const homeGoalsTotal = (result.homeGoals ?? 0) + (result.extraTime?.homeGoals ?? 0);
    const awayGoalsTotal = (result.awayGoals ?? 0) + (result.extraTime?.awayGoals ?? 0);
    const goalsBy = new Map<string, number>();
    const assistsBy = new Map<string, number>();
    for (const event of [...(result.events ?? []), ...(result.extraTime?.events ?? [])]) {
      if (event.type === "own_goal" || !event.scorerId) continue;
      goalsBy.set(event.scorerId, (goalsBy.get(event.scorerId) ?? 0) + 1);
      if (event.assistId) assistsBy.set(event.assistId, (assistsBy.get(event.assistId) ?? 0) + 1);
    }
    const injuredIds = new Set((result.injuries ?? []).map((injury) => injury.playerId));
    for (const rating of result.ratings ?? []) {
      const teamId = rating.team === "home" ? homeTeamId : awayTeamId;
      if (!teamId || teamId === userTeamId) continue;
      const own = rating.team === "home" ? homeGoalsTotal : awayGoalsTotal;
      const rival = rating.team === "home" ? awayGoalsTotal : homeGoalsTotal;
      deltaFor(rating.playerId).moraleOutcome = {
        minutes: Number(rating.minutes) || 0,
        rating: rating.rating,
        goals: goalsBy.get(rating.playerId) ?? 0,
        assists: assistsBy.get(rating.playerId) ?? 0,
        result: own > rival ? "win" : own < rival ? "loss" : "draw",
        injured: injuredIds.has(rating.playerId),
      };
    }
  }

  const isGoalEvent = (event: any) =>
    event && ["goal", "penalty_goal", "free_kick_goal"].includes(event.type) && event.scorerId;

  // Some ultra-fast/background results intentionally omit the event list to
  // save CPU. That must never mean that player scoring stats are lost: the
  // final score is authoritative, so credit each goal to a real participant.
  const creditGoalEvents = (events: any[], homeGoals: number, awayGoals: number) => {
    const regular = (events ?? []).filter(isGoalEvent);
    const ownGoalsByTeam = {
      home: (events ?? []).filter((e) => e?.type === "own_goal" && e.team === "home").length,
      away: (events ?? []).filter((e) => e?.type === "own_goal" && e.team === "away").length,
    };

    const creditExisting = (team: "home" | "away") => {
      for (const event of regular.filter((e) => e.team === team)) {
        deltaFor(event.scorerId).goals += 1;
        if (event.assistId) deltaFor(event.assistId).assists += 1;
      }
    };

    creditExisting("home");
    creditExisting("away");

    const pickScorer = (players: Player[]) => {
      const candidates = players.filter((p) => !isGoalkeeper(p.positions));
      if (candidates.length === 0) return undefined;
      const weights = candidates.map((p) => Math.max(0.1, goalScorerWeight(p)));
      let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < candidates.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return candidates[i];
      }
      return candidates[candidates.length - 1];
    };

    const creditMissing = (team: "home" | "away", targetGoals: number, players: Player[]) => {
      const existing = regular.filter((e) => e.team === team).length;
      const targetNormalGoals = Math.max(0, targetGoals - ownGoalsByTeam[team]);
      const missing = Math.max(0, targetNormalGoals - existing);
      for (let i = 0; i < missing; i++) {
        const scorer = pickScorer(players);
        if (!scorer) continue;
        deltaFor(scorer.id).goals += 1;
        if (Math.random() <= ASSIST_PROBABILITY) {
          const candidates = players.filter(
            (p) => p.id !== scorer.id && !isGoalkeeper(p.positions),
          );
          const assister = weightedPlayerPick(candidates, assistCreatorWeight);
          if (assister) deltaFor(assister.id).assists += 1;
        }
      }
    };

    creditMissing("home", homeGoals, homePlayers);
    creditMissing("away", awayGoals, awayPlayers);
  };

  creditGoalEvents(result.events ?? [], result.homeGoals ?? 0, result.awayGoals ?? 0);

  for (const card of result.cards ?? []) {
    const delta = deltaFor(card.playerId);
    if (card.cardType === "yellow") {
      delta.yellowCards += 1;
      delta.accumulatedYellowCards += 1;
    } else {
      delta.redCards += 1;
      if (card.isSecondYellow) {
        delta.yellowCards += 1;
        delta.accumulatedYellowCards += 1;
      }
    }
  }

  const extraEvents = result.extraTime?.events ?? [];
  for (const event of extraEvents) {
    if (!isGoalEvent(event)) continue;
    deltaFor(event.scorerId).goals += 1;
    if (event.assistId) deltaFor(event.assistId).assists += 1;
  }

  const extraHomeTarget = result.extraTime?.homeGoals ?? 0;
  const extraAwayTarget = result.extraTime?.awayGoals ?? 0;
  const extraHomeExisting = extraEvents.filter((e) => isGoalEvent(e) && e.team === "home").length;
  const extraAwayExisting = extraEvents.filter((e) => isGoalEvent(e) && e.team === "away").length;
  const pickExtraScorer = (players: Player[]) => {
    const candidates = players.filter((p) => !isGoalkeeper(p.positions));
    if (candidates.length === 0) return undefined;
    return candidates[Math.floor(Math.random() * candidates.length)];
  };
  for (let i = extraHomeExisting; i < extraHomeTarget; i++) {
    const scorer = pickExtraScorer(homePlayers);
    if (scorer) deltaFor(scorer.id).goals += 1;
  }
  for (let i = extraAwayExisting; i < extraAwayTarget; i++) {
    const scorer = pickExtraScorer(awayPlayers);
    if (scorer) deltaFor(scorer.id).goals += 1;
  }

  // Porterías a cero y MVP de los partidos simulados fuera de la liga del
  // usuario: solo se registran las estadísticas que ya produce el resultado.
  const finalHomeGoals = (result.homeGoals ?? 0) + (result.extraTime?.homeGoals ?? 0);
  const finalAwayGoals = (result.awayGoals ?? 0) + (result.extraTime?.awayGoals ?? 0);
  const findGoalkeeper = (team: "home" | "away", fallback: Player[]) => {
    const lineup =
      team === "home" ? (result.homeLineup ?? fallback) : (result.awayLineup ?? fallback);
    return lineup.find((p) => isGoalkeeper(p.positions));
  };
  if (finalAwayGoals === 0) {
    const gk = findGoalkeeper("home", homePlayers);
    if (gk) deltaFor(gk.id).cleanSheet = true;
    const homeLineup = result.homeLineup ?? homePlayers;
    for (const defender of homeLineup.filter(
      (p) =>
        p.positions[0] === "MCD" || p.positions.some((pos) => ["DFC", "LD", "LI"].includes(pos)),
    )) {
      deltaFor(defender.id).defensiveCleanSheet = true;
    }
  }
  if (finalHomeGoals === 0) {
    const gk = findGoalkeeper("away", awayPlayers);
    if (gk) deltaFor(gk.id).cleanSheet = true;
    const awayLineup = result.awayLineup ?? awayPlayers;
    for (const defender of awayLineup.filter(
      (p) =>
        p.positions[0] === "MCD" || p.positions.some((pos) => ["DFC", "LD", "LI"].includes(pos)),
    )) {
      deltaFor(defender.id).defensiveCleanSheet = true;
    }
  }

  const motmId =
    result.mvp?.playerId ??
    (result.ratings?.length
      ? result.ratings.reduce((best, cur) => (cur.rating > best.rating ? cur : best)).playerId
      : undefined);
  if (motmId) deltaFor(motmId).motm = true;

  withPlayerStatsBatch(() => {
    for (const [playerId, delta] of deltas) {
      store.recordMatchParticipantStats(playerId, { competition, ...delta });
    }
  });

  // Las lesiones van después: recordInjury reinicia recoveryMinutes y
  // avisa al mercado, igual que cuando la aparición se registraba antes.
  for (const injury of result.injuries ?? []) {
    const player = allPlayers.get(injury.playerId);
    if (player) {
      const durationDays = Math.min(180, injury.durationDays ?? Math.max(7, injury.weeks * 7));
      const startDate = matchDate ?? store.currentDate;
      const untilDate = addDaysToIso(startDate, durationDays);
      store.recordInjury(
        injury.playerId,
        currentMatchday + Math.max(1, injury.weeks),
        injury.reason,
        {
          startDate,
          untilDate,
          durationDays,
          injuryType: injury.injuryType ?? injury.diagnosis,
          injuryArea: injury.bodyPart,
        },
      );
    }
  }

  result.matchStatsApplied = true;
  addCommittedFixtureStats(ledgerSave, fixtureId);
}

// Shared helper: select 11 match players from a squad

function selectMatchPlayers(squad: Player[]): Player[] {
  const gks = squad.filter((p) => isGoalkeeper(p.positions)).slice(0, 1);

  const defs = squad.filter((p) => isDefensive(p.positions)).slice(0, 4);

  const mids = squad.filter((p) => isMidfield(p.positions)).slice(0, 4);

  const fwds = squad.filter((p) => isAttacking(p.positions)).slice(0, 2);

  let players = [...gks, ...defs, ...mids, ...fwds];

  if (players.length < 11) {
    const remaining = squad.filter((p) => !players.includes(p));

    players = [...players, ...remaining.slice(0, 11 - players.length)];
  }

  return players.slice(0, 11);
}

const TARGET_AVERAGE_INJURIES_PER_LEAGUE_MATCHDAY = 5.5;

function injuryChanceForLeague(teamCount: number): number {
  // Each team plays once per league matchday. One injury roll per team gives
  // an expected league average of roughly 5.5 injuries, with natural variance.
  return Math.min(
    0.45,
    Math.max(0.12, TARGET_AVERAGE_INJURIES_PER_LEAGUE_MATCHDAY / Math.max(1, teamCount)),
  );
}

function generateBackgroundInjury(
  players: Player[],
  team: "home" | "away",
  leagueTeamCount: number,
): InjuryEvent | null {
  if (players.length === 0) return null;

  const minute = 10 + Math.floor(Math.random() * 80);
  const candidates = players.map((player) => {
    const estimatedStamina = Math.max(
      0,
      100 - minute * drainPerMinute(player.positions?.[0] ?? "CM", "medium"),
    );
    return {
      player,
      estimatedStamina,
      fatigueRisk: fatigueInjuryRisk(estimatedStamina),
    };
  });

  // Las lesiones siguen siendo poco frecuentes, pero aumentan claramente
  // cuando un jugador llega al partido con menos del 40% de energía.
  const anyVeryTired = candidates.some((candidate) => candidate.estimatedStamina < 40);
  const baseChance = injuryChanceForLeague(leagueTeamCount);
  const chance = Math.min(0.55, baseChance * (anyVeryTired ? 2.2 : 1));
  // Recaída en fondo con el mismo criterio que en el motor detallado.
  const relapseCandidate = players
    .filter((p) => (p.relapseRisk ?? 0) > 0.01)
    .sort((a, b) => (b.relapseRisk ?? 0) - (a.relapseRisk ?? 0))[0];
  if (relapseCandidate && Math.random() < (relapseCandidate.relapseRisk ?? 0)) {
    const durationDays = relapseDurationDays(relapseCandidate.injuryDurationDays ?? 28, Math.random());
    return {
      team,
      playerId: relapseCandidate.id,
      playerName: relapseCandidate.name,
      weeks: Math.max(1, Math.ceil(durationDays / 7)),
      durationDays,
      injuryType: relapseCandidate.injuryType ?? "Recaída",
      bodyPart: relapseCandidate.injuryArea,
      diagnosis: "Recaída de la lesión anterior",
      minute,
      reason: `Recaída · ${relapseCandidate.injuryArea ?? "misma zona"}`,
      forcedSub: false,
    };
  }
  if (Math.random() > chance) return null;

  const totalWeight = candidates.reduce(
    (sum, candidate) => sum + Math.max(0.25, candidate.fatigueRisk),
    0,
  );
  let pick = Math.random() * totalWeight;
  let victim = candidates[candidates.length - 1].player;

  for (const candidate of candidates) {
    pick -= Math.max(0.25, candidate.fatigueRisk);
    if (pick <= 0) {
      victim = candidate.player;
      break;
    }
  }

  const profile = rollInjuryProfile();
  const durationDays = Math.min(180, rollInjuryDurationDays(profile));
  const reason = `${profile.diagnosis} · ${profile.area}`;

  return {
    team,
    playerId: victim.id,
    playerName: victim.name,
    weeks: Math.max(1, Math.ceil(durationDays / 7)),
    durationDays,
    injuryType: profile.type,
    bodyPart: profile.area,
    diagnosis: profile.diagnosis,
    minute,
    reason,
    forcedSub: false,
  };
}

export function processScheduledBackgroundSims(
  save: SaveGame,
  today: string,
  skipCupTeamId?: string,
): SaveGame {
  return measureCalendarJumpPhase("simulation.processScheduledBackgroundSims", () =>
    withPlayerStatsBatch(() => processScheduledBackgroundSimsImpl(save, today, skipCupTeamId)),
  );
}

function processScheduledBackgroundSimsImpl(
  save: SaveGame,
  today: string,
  skipCupTeamId?: string,
): SaveGame {
  // Legacy saves may carry pending work from a schedule that was rebuilt in
  // a newer version. A queue entry is only actionable when its date,
  // competition and matchday still point at a real fixture. Keep real failed
  // simulations queued for retry, but do not let an orphan queue item block
  // every future calendar jump forever.
  const pendingContainerValid =
    save.pendingBackgroundSims == null || Array.isArray(save.pendingBackgroundSims);
  const rawPending = Array.isArray(save.pendingBackgroundSims) ? save.pendingBackgroundSims : [];
  if (!pendingContainerValid) {
    console.warn(
      "[processScheduledBackgroundSims] La cola de simulación de fondo no era una lista; se reconstruirá vacía.",
    );
  }
  const pending = rawPending.filter((entry) => {
    if (!entry || typeof entry !== "object") {
      console.warn(
        "[processScheduledBackgroundSims] Se elimina una tarea pendiente vacía/mal formada",
        entry,
      );
      return false;
    }
    const validDate =
      typeof entry.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
      Number.isFinite(Date.parse(`${entry.date}T00:00:00Z`));
    const validMatchday = Number.isFinite(Number(entry.matchday)) && Number(entry.matchday) > 0;
    const validLeague = typeof entry.league === "string" && entry.league.length > 0;
    if (validDate && validMatchday && validLeague) return true;
    console.warn(
      "[processScheduledBackgroundSims] Se elimina una tarea pendiente mal formada",
      entry,
    );
    return false;
  });

  const due = pending
    .filter((p) => typeof p.date === "string" && p.date <= today)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.league.localeCompare(b.league) ||
        Number(a.matchday) - Number(b.matchday),
    );

  if (due.length === 0) {
    if (pending.length === rawPending.length && pendingContainerValid) return save;
    const cleaned = createFastMutationSnapshot(save);
    cleaned.pendingBackgroundSims = pending;
    return cleaned;
  }

  // Partial clone: only deep copy leagues/cups that are due today

  const dueLeagues = new Set(due.filter((p) => !p.isCup).map((p) => p.league));

  const dueCups = new Set(due.filter((p) => p.isCup).map((p) => p.league));

  let next: SaveGame = createFastMutationSnapshot(save);
  next.pendingBackgroundSims = [...pending];

  for (const lg of dueLeagues) {
    if (save.fixtures[lg]) next.fixtures[lg] = [...save.fixtures[lg]];

    if (save.standings[lg]) next.standings[lg] = [...save.standings[lg]];
  }

  for (const lg of dueCups) {
    if (Array.isArray(save.cupFixtures[lg])) {
      next.cupFixtures[lg] = [...save.cupFixtures[lg]];
    }
  }

  // Índices por id: antes se hacía findIndex sobre la temporada completa por
  // cada partido, disparando un coste cuadrático al cerrar jornadas grandes.
  const leagueFixtureIndex = new Map<LeagueId, Map<string, number>>();
  for (const lg of dueLeagues) {
    leagueFixtureIndex.set(
      lg,
      new Map((next.fixtures[lg] ?? []).map((fixture, index) => [fixture.id, index])),
    );
  }
  const cupFixtureIndex = new Map<LeagueId, Map<string, number>>();
  for (const lg of dueCups) {
    cupFixtureIndex.set(
      lg,
      new Map((next.cupFixtures[lg] ?? []).map((fixture, index) => [fixture.id, index])),
    );
  }

  const processedKeys = new Set<string>();

  const store = usePlayersStore.getState();
  // Caché local por llamada: processScheduledBackgroundSims puede resolver
  // decenas de partidos de copa en una misma fecha. El helper anterior
  // `getCachedCupTactics` pertenecía a otro ámbito y provocaba el error
  // "getCachedCupTactics is not defined" al volver desde un partido.
  const scheduledTacticsCache = new Map<string, ReturnType<typeof loadTactics>>();
  const getScheduledTactics = (teamId: string) => {
    const cached = scheduledTacticsCache.get(teamId);
    if (cached) return cached;
    const tactics = loadTactics(teamId);
    scheduledTacticsCache.set(teamId, tactics);
    return tactics;
  };

  for (const entry of due) {
    const { league, matchday, isCup } = entry;

    const key = `${isCup ? "cup" : "lg"}:${league}:${Number(matchday)}`;

    if (isCup) {
      const list = next.cupFixtures[league];

      if (!list) {
        console.warn(
          "[processScheduledBackgroundSims] Se elimina una tarea de copa huérfana: no existe la lista de partidos",
          { league, matchday, date: entry.date },
        );
        processedKeys.add(key);
        continue;
      }

      const roundFixtures = list.filter(
        (f) => Number(f.matchday) === Number(matchday) && !f.promotionPlayoff,
      );
      if (roundFixtures.length === 0) {
        // No actual match exists for this saved queue entry (commonly a stale
        // entry from an older calendar format). Prune the queue item instead
        // of repeatedly cancelling every jump that reaches this date.
        console.warn(
          "[processScheduledBackgroundSims] Se elimina una tarea de copa huérfana: no existe la ronda programada",
          { league, matchday, date: entry.date },
        );
        processedKeys.add(key);
        continue;
      }
      const fixtures = roundFixtures.filter(
        (f) =>
          !f.result &&
          !(skipCupTeamId && (f.homeId === skipCupTeamId || f.awayId === skipCupTeamId)),
      );
      let entrySucceeded = true;

      for (const f of fixtures) {
        const home = teamById(f.homeId);
        const away = teamById(f.awayId);
        if (!home || !away) {
          entrySucceeded = false;
          console.error("[processScheduledBackgroundSims] Copa pendiente: equipo no encontrado", {
            league,
            matchday,
            fixtureId: f.id,
            homeId: f.homeId,
            awayId: f.awayId,
          });
          continue;
        }
        const simulatedDate = f.date || entry.date || today;

        const homeData = getStartersWithFormation(next, f.homeId, {
          fixture: {
            fixtureId: f.id,
            opponentId: f.awayId,
            isHome: true,
            competition: f.competition,
            matchday: f.matchday,
            date: simulatedDate,
          },
        });
        const awayData = getStartersWithFormation(next, f.awayId, {
          fixture: {
            fixtureId: f.id,
            opponentId: f.homeId,
            isHome: false,
            competition: f.competition,
            matchday: f.matchday,
            date: simulatedDate,
          },
        });
        const homeXI = homeData.players;
        const awayXI = awayData.players;

        if (homeXI.length !== 11 || awayXI.length !== 11) {
          // Anti-bloqueo: la eliminatoria se resuelve por fuerza
          // determinista y la jornada sale de la cola; antes quedaba
          // pendiente para siempre y el salto se detenía por ella.
          warnOnce(
            `background-cup-xi:${f.id}`,
            `[processScheduledBackgroundSims] Copa sin dos onces legales en ${f.id} (${f.homeId}: ${homeXI.length}, ${f.awayId}: ${awayXI.length}); se resuelve por fuerza determinista.`,
          );
          const idx = cupFixtureIndex.get(league)?.get(f.id) ?? -1;
          if (idx >= 0) {
            list[idx] = {
              ...f,
              date: simulatedDate,
              result: deterministicFixtureResult({
                fixtureId: f.id,
                homeId: f.homeId,
                awayId: f.awayId,
                homeRating: (home.att + home.mid + home.def) / 3,
                awayRating: (away.att + away.mid + away.def) / 3,
                decisive: true,
              }) as Fixture["result"],
            };
          }
          continue;
        }

        const homeBench = getCupSimulationBench(next, f.homeId, homeXI, f.competition, simulatedDate);
        const awayBench = getCupSimulationBench(next, f.awayId, awayXI, f.competition, simulatedDate);
        const result = simulateMatchFast(home, away, homeXI, awayXI, {
          homeBench,
          awayBench,
          homeTactics: getScheduledTactics(f.homeId),
          awayTactics: getScheduledTactics(f.awayId),
          homeFormation: homeData.formation,
          awayFormation: awayData.formation,
          competitionProfile: "cup",
          matchContext: matchContextForFixture(f, home, away),
        });

        if (result.homeGoals === result.awayGoals) {
          const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
            homeBench,
            awayBench,
            regularSubstitutions: result.substitutions ?? [],
            regularCards: result.cards ?? [],
            regularInjuries: result.injuries ?? [],
            homeFormation: (result as any).homeFormation,
            awayFormation: (result as any).awayFormation,
            homeTactics: getScheduledTactics(f.homeId),
            awayTactics: getScheduledTactics(f.awayId),
            competitionProfile: "cup",
            matchContext: matchContextForFixture(f, home, away),
          });
          result.substitutions = [
            ...(result.substitutions ?? []),
            ...(etResult.substitutions ?? []),
          ].sort((a, b) => a.minute - b.minute);
          result.extraTime = {
            homeGoals: etResult.homeGoals,
            awayGoals: etResult.awayGoals,
            events: etResult.events,
            substitutions: etResult.substitutions,
          };

          const totalHome = result.homeGoals + etResult.homeGoals;
          const totalAway = result.awayGoals + etResult.awayGoals;
          if (totalHome === totalAway) {
            const penaltyHome = getActivePlayersAtMinute(
              homeXI,
              homeBench,
              result.substitutions ?? [],
              result.cards ?? [],
              "home",
              120,
              result.injuries ?? [],
            );
            const penaltyAway = getActivePlayersAtMinute(
              awayXI,
              awayBench,
              result.substitutions ?? [],
              result.cards ?? [],
              "away",
              120,
              result.injuries ?? [],
            );
            const penaltyResult = simulatePenaltyShootout(penaltyHome, penaltyAway, {
              injuries: result.injuries ?? [],
              homePenaltyTakerId: getScheduledTactics(f.homeId).penaltyTakerId,
              awayPenaltyTakerId: getScheduledTactics(f.awayId).penaltyTakerId,
            });
            result.penalties = {
              homeGoals: penaltyResult.homeGoals,
              awayGoals: penaltyResult.awayGoals,
              shootout: penaltyResult.shootout,
            };
          }
        }

        const idx = cupFixtureIndex.get(league)?.get(f.id) ?? -1;
        if (idx >= 0) {
          list[idx] = { ...f, date: simulatedDate, result };
          recordFakeMatchStats(
            store,
            homeXI,
            awayXI,
            result,
            next.currentMatchday[league],
            "cup",
            simulatedDate,
            f.id,
            next,
          );
          next = consumeSuspensionsForFixture(next, [f.homeId, f.awayId], f.competition);
          if (result.cards?.length) {
            next = processRedCards(next, result.cards, f.homeId, f.awayId, f.competition);
            for (const card of result.cards) {
              const p = store.getSimPlayer(card.playerId);
              if (card.cardType === "yellow" && p) {
                next = processAccumulatedYellowSuspension(
                  next,
                  card.playerId,
                  p.teamId,
                  f.competition,
                );
              }
            }
          }
        }
      }

      // Una ronda no se retira de la cola si quedó algún partido real sin
      // resolver. El partido del equipo del usuario se excluye explícitamente
      // arriba y lo resolverá el flujo normal del calendario.
      if (entrySucceeded) processedKeys.add(key);
    } else {
      const leagueFixtures = next.fixtures[league];

      if (!leagueFixtures) {
        console.warn(
          "[processScheduledBackgroundSims] Se elimina una tarea de liga huérfana: no existe la lista de partidos",
          { league, matchday, date: entry.date },
        );
        processedKeys.add(key);
        continue;
      }

      const roundFixtures = leagueFixtures.filter((f) => Number(f.matchday) === Number(matchday));
      if (roundFixtures.length === 0) {
        // The queue has no corresponding league round. There are no fixtures
        // to simulate or results to lose, so discard only this orphan entry.
        console.warn(
          "[processScheduledBackgroundSims] Se elimina una tarea de liga huérfana: no existe la jornada programada",
          { league, matchday, date: entry.date },
        );
        processedKeys.add(key);
        continue;
      }
      const fixtures = roundFixtures.filter((f) => !f.result);
      let entrySucceeded = true;

      // Resolve the authoritative XI once per fixture in the simulation pass.
      // The old preliminary pass selected a positional slice of an already
      // filtered squad and could leave the match with fewer than eleven.

      // Third pass: simulate and assign all player stats in one place.
      // `recordFakeMatchStats` is responsible for appearances too, so they are
      // not double-counted here.

      for (const f of fixtures) {
        const home = teamById(f.homeId);

        const away = teamById(f.awayId);

        if (!home || !away) {
          entrySucceeded = false;
          continue;
        }

        const simulatedDate = f.date || entry.date || today;
        const homeData = getStartersWithFormation(next, f.homeId, {
          fixture: {
            fixtureId: f.id,
            opponentId: f.awayId,
            isHome: true,
            competition: f.competition,
            matchday: f.matchday,
            date: simulatedDate,
          },
        });
        const awayData = getStartersWithFormation(next, f.awayId, {
          fixture: {
            fixtureId: f.id,
            opponentId: f.homeId,
            isHome: false,
            competition: f.competition,
            matchday: f.matchday,
            date: simulatedDate,
          },
        });
        const homePlayers = homeData.players;
        const awayPlayers = awayData.players;
        if (homePlayers.length !== 11 || awayPlayers.length !== 11) {
          // Anti-bloqueo: resultado determinista por fuerza, aplicado a la
          // clasificación, y la jornada sale de la cola.
          warnOnce(
            `background-league-xi:${f.id}`,
            `[processScheduledBackgroundSims] Liga sin dos onces legales en ${f.id}; se resuelve por fuerza determinista.`,
            {
              league,
              matchday,
              fixtureId: f.id,
              date: simulatedDate,
              homeId: f.homeId,
              homeName: home.name,
              homeXI: homePlayers.length,
              awayId: f.awayId,
              awayName: away.name,
              awayXI: awayPlayers.length,
            },
          );
          const idx = leagueFixtureIndex.get(league)?.get(f.id) ?? -1;
          if (idx >= 0) {
            next.fixtures[league][idx] = {
              ...f,
              date: simulatedDate,
              result: deterministicFixtureResult({
                fixtureId: f.id,
                homeId: f.homeId,
                awayId: f.awayId,
                homeRating: (home.att + home.mid + home.def) / 3,
                awayRating: (away.att + away.mid + away.def) / 3,
                decisive: Boolean(f.leaguePlayoff),
              }) as Fixture["result"],
            };
            next.standings[league] = applyResult(
              next.standings[league],
              next.fixtures[league][idx],
            );
          }
          continue;
        }
        const homeBench = getCupSimulationBench(next, f.homeId, homePlayers, f.competition, simulatedDate);
        const awayBench = getCupSimulationBench(next, f.awayId, awayPlayers, f.competition, simulatedDate);
        let result = simulateMatchFast(home, away, homePlayers, awayPlayers, {
          homeBench,
          awayBench,
          homeTactics: getScheduledTactics(f.homeId),
          awayTactics: getScheduledTactics(f.awayId),
          homeFormation: homeData.formation,
          awayFormation: awayData.formation,
          competitionProfile: "cup",
          // Liga de fondo sin el usuario y sin playoff: no generar el
          // detalle que slimSave descarta (highlights/momentum/timeline).
          detail:
            !f.leaguePlayoff && f.homeId !== next.myTeamId && f.awayId !== next.myTeamId
              ? "background"
              : "full",
          matchContext: matchContextForFixture(f, home, away),
        });

        // Eliminatorias de liga (playoff europeo / grupo medio checo / final
        // de Liguilla): prórroga y penaltis si el global queda empatado.
        // Cuartos/semifinales de Liguilla no: avanza el mejor de la regular.
        if (f.leaguePlayoff && f.leaguePlayoff.tiebreak !== "advantage") {
          // MLS: cada partido decide por sí mismo, sin global; Wild Card
          // y primera ronda sin prórroga, directos a penaltis.
          const isMlsPlayoff = f.leaguePlayoff.kind === "mls-playoff";
          const decisive =
            isMlsPlayoff ||
            f.leaguePlayoff.leg === 2 ||
            !leagueFixtures.some(
              (candidate) =>
                candidate.leaguePlayoff?.tieId === f.leaguePlayoff!.tieId &&
                candidate.leaguePlayoff.leg === 2,
            );
          if (decisive) {
            const goals = new Map<string, number>([
              [f.homeId, result.homeGoals],
              [f.awayId, result.awayGoals],
            ]);
            if (!isMlsPlayoff && f.leaguePlayoff.leg === 2) {
              const leg1 = leagueFixtures.find(
                (candidate) =>
                  candidate.leaguePlayoff?.tieId === f.leaguePlayoff!.tieId &&
                  candidate.leaguePlayoff.leg === 1,
              );
              if (leg1?.result) {
                goals.set(leg1.homeId, (goals.get(leg1.homeId) ?? 0) + leg1.result.homeGoals);
                goals.set(leg1.awayId, (goals.get(leg1.awayId) ?? 0) + leg1.result.awayGoals);
              }
            }
            if ((goals.get(f.homeId) ?? 0) === (goals.get(f.awayId) ?? 0)) {
              const etResult =
                f.leaguePlayoff.tiebreak === "penalties-no-extra-time"
                  ? { homeGoals: 0, awayGoals: 0, events: [], substitutions: [] }
                  : simulateExtraTime(home, away, homePlayers, awayPlayers, {
                      homeBench,
                      awayBench,
                      regularSubstitutions: result.substitutions ?? [],
                      regularCards: result.cards ?? [],
                      regularInjuries: result.injuries ?? [],
                      homeFormation: (result as any).homeFormation,
                      awayFormation: (result as any).awayFormation,
                      homeTactics: getScheduledTactics(f.homeId),
                      awayTactics: getScheduledTactics(f.awayId),
                      competitionProfile: "cup",
                      matchContext: matchContextForFixture(f, home, away),
                    });
              if (f.leaguePlayoff.tiebreak !== "penalties-no-extra-time") {
                result = {
                  ...result,
                  extraTime: {
                    homeGoals: etResult.homeGoals,
                    awayGoals: etResult.awayGoals,
                    events: etResult.events,
                    substitutions: etResult.substitutions,
                  },
                  substitutions: [
                    ...(result.substitutions ?? []),
                    ...(etResult.substitutions ?? []),
                  ].sort((a, b) => a.minute - b.minute),
                };
              }
              goals.set(f.homeId, (goals.get(f.homeId) ?? 0) + etResult.homeGoals);
              goals.set(f.awayId, (goals.get(f.awayId) ?? 0) + etResult.awayGoals);
              if ((goals.get(f.homeId) ?? 0) === (goals.get(f.awayId) ?? 0)) {
                const penaltyHome = getActivePlayersAtMinute(
                  homePlayers,
                  homeBench,
                  result.substitutions ?? [],
                  result.cards ?? [],
                  "home",
                  120,
                  result.injuries ?? [],
                );
                const penaltyAway = getActivePlayersAtMinute(
                  awayPlayers,
                  awayBench,
                  result.substitutions ?? [],
                  result.cards ?? [],
                  "away",
                  120,
                  result.injuries ?? [],
                );
                const penaltyResult = simulatePenaltyShootout(penaltyHome, penaltyAway, {
                  injuries: result.injuries ?? [],
                  homePenaltyTakerId: getScheduledTactics(f.homeId).penaltyTakerId,
                  awayPenaltyTakerId: getScheduledTactics(f.awayId).penaltyTakerId,
                });
                result = {
                  ...result,
                  penalties: {
                    homeGoals: penaltyResult.homeGoals,
                    awayGoals: penaltyResult.awayGoals,
                    shootout: penaltyResult.shootout,
                  },
                };
              }
            }
          }
        }

        const idx = leagueFixtureIndex.get(league)?.get(f.id) ?? -1;
        if (idx < 0) entrySucceeded = false;

        if (idx >= 0) {
          next.fixtures[league][idx] = { ...f, date: simulatedDate, result };

          next.standings[league] = applyResult(next.standings[league], next.fixtures[league][idx]);

          recordFakeMatchStats(
            store,
            homePlayers,
            awayPlayers,
            result,
            next.currentMatchday[league],
            "league",
            simulatedDate,
            f.id,
            next,
          );
          next = consumeSuspensionsForFixture(next, [f.homeId, f.awayId], f.competition);
          if (result.cards?.length) {
            next = processRedCards(next, result.cards, f.homeId, f.awayId, f.competition);
            for (const card of result.cards) {
              const p = store.getSimPlayer(card.playerId);
              if (card.cardType === "yellow" && p) {
                next = processAccumulatedYellowSuspension(
                  next,
                  card.playerId,
                  p.teamId,
                  f.competition,
                );
              }
            }
          }
        }
      }

      // National-cup fixtures use their own fixed round/date schedule; do not
      // advance the league's currentMatchday counter for a cup simulation.
      // Recalculate from official results rather than blindly incrementing: a
      // catch-up jump can resolve several overdue rounds in a single call.
      if (!isCup) {
        let nextMatchday = Math.max(1, Number(next.currentMatchday?.[league] ?? 1));
        while (true) {
          const round = (next.fixtures[league] ?? []).filter(
            (fixture) => Number(fixture.matchday) === nextMatchday,
          );
          if (round.length === 0 || round.some((fixture) => !fixture.result)) break;
          nextMatchday += 1;
        }
        next.currentMatchday[league] = nextMatchday;
      }

      // Si algún partido no se pudo aplicar, la jornada permanece pendiente y
      // se podrá reintentar. Los partidos ya guardados no se simulan de nuevo.
      if (entrySucceeded) processedKeys.add(key);
    }
  }

  // Remove processed entries from pendingBackgroundSims

  next.pendingBackgroundSims = (next.pendingBackgroundSims ?? []).filter((p) => {
    const key = `${p.isCup ? "cup" : "lg"}:${p.league}:${Number(p.matchday)}`;

    return !processedKeys.has(key);
  });

  // Solo las ligas que acaban de jugar (liga o copa) pueden estrenar fase.
  ensureAllLeaguePhaseFixtures(
    next,
    due.map((entry) => entry.league),
  );
  return next;
}

export async function advanceMatchdayLayered(
  save: SaveGame,
  onProgress?: (processed: number, total: number) => void,
): Promise<SaveGame> {
  // Solo-lectura: «saltar al final»/avance por jornadas se aborta.
  if (isSaveWriteBlocked()) return save;
  return withPlayerStatsBatchAsync(async () => {
    const BATCH_SIZE = 100;

    const userLeague = save.myLeague;

    // Determine VIP leagues upfront to avoid cloning all 7000+ fixtures

    const vipLeagueSet = new Set(
      (Object.keys(save.fixtures) as LeagueId[]).filter((lg) => isVIPLeague(lg, userLeague)),
    );

    // Partial clone: shallow copy top-level, deep copy only VIP fixtures/standings/cupFixtures

    let next: SaveGame = {
      ...save,

      fixtures: { ...save.fixtures },

      standings: { ...save.standings },

      cupFixtures: { ...save.cupFixtures },

      currentMatchday: { ...save.currentMatchday },

      formations: { ...save.formations },

      suspensions: Object.fromEntries(
        Object.entries(save.suspensions ?? {}).map(([teamId, list]) => [
          teamId,
          Array.isArray(list) ? list.map((item) => ({ ...item })) : [],
        ]),
      ),

      lineups: { ...save.lineups },
    };

    for (const lg of vipLeagueSet) {
      next.fixtures[lg] = [...(save.fixtures[lg] ?? [])];

      next.standings[lg] = [...(save.standings[lg] ?? [])];

      if (Array.isArray(save.cupFixtures[lg])) {
        next.cupFixtures[lg] = [...save.cupFixtures[lg]];
      }
    }

    // Only process VIP leagues - background leagues are handled by the scheduling system

    const allFixtures: { fixture: Fixture; league: LeagueId; isVIP: boolean }[] = [];

    for (const lg of vipLeagueSet) {
      const md = next.currentMatchday[lg];

      const fixtures = next.fixtures[lg].filter((f) => f.matchday === md && !f.result);

      for (const f of fixtures) {
        allFixtures.push({ fixture: f, league: lg, isVIP: true });
      }
    }

    // console.log(`advanceMatchdayLayered: Total fixtures to simulate: ${allFixtures.length}`);

    // console.log(`advanceMatchdayLayered: Leagues with fixtures:`, [...new Set(allFixtures.map(f => f.league))]);

    const totalMatches = allFixtures.length;

    const store = usePlayersStore.getState();

    let processed = 0;

    // Per-matchday caches: a team only plays once, so avoid regenerating its XI
    // and rereading tactics from localStorage for every fixture.
    const starterCache = new Map<string, { players: Player[]; formation: FormationName }>();
    const tacticsCache = new Map<string, ReturnType<typeof loadTactics>>();
    const benchCache = new Map<string, Player[]>();
    const getCachedStarters = (teamId: string, fixture: Fixture, isHome: boolean) => {
      const key = `${teamId}:${fixture.id}:${isHome ? "h" : "a"}`;
      const cached = starterCache.get(key);
      if (cached) return cached;
      const data = getStartersWithFormation(next, teamId, {
        fixture: {
          fixtureId: fixture.id,
          opponentId: isHome ? fixture.awayId : fixture.homeId,
          isHome,
          competition: fixture.competition,
          europeanCompetition: fixture.europeanCompetition,
          matchday: fixture.matchday,
          date: (fixture as any).date,
        },
      });
      starterCache.set(key, data);
      return data;
    };
    const getCachedTactics = (teamId: string) => {
      const cached = tacticsCache.get(teamId);
      if (cached) return cached;
      const tactics = loadTactics(teamId);
      tacticsCache.set(teamId, tactics);
      return tactics;
    };
    const getCachedBench = (
      teamId: string,
      xi: Player[],
      competition: SuspensionCompetition,
      fixtureDate?: string,
    ) => {
      const key = `${teamId}:${competition}:${fixtureDate ?? ""}`;
      const cached = benchCache.get(key);
      if (cached) return cached;
      const bench = getBenchForTeam(next, teamId, xi, competition, fixtureDate);
      benchCache.set(key, bench);
      return bench;
    };

    // Leagues that actually have fixtures to resolve this matchday. Each one
    // must have its currentMatchday advanced EXACTLY ONCE no matter how many
    // batches it takes to process all of its fixtures (a matchday can span
    // several batches once there are 100+ VIP fixtures in a single round).

    const leaguesToAdvance = new Set(allFixtures.map((f) => f.league));

    // Troceo por presupuesto de tiempo (fase I-A): ceder cada ~12 ms con
    // progreso, sin cambiar orden ni resultados.
    const budget = createTimeBudget();

    for (let i = 0; i < allFixtures.length; i += BATCH_SIZE) {
      const batch = allFixtures.slice(i, i + BATCH_SIZE);

      // Process this batch synchronously (fast)

      for (const { fixture, league, isVIP } of batch) {
        const home = teamById(fixture.homeId);

        const away = teamById(fixture.awayId);

        if (!home || !away) continue;

        let result: SimResult;

        if (league === userLeague) {
          // The user's own league still needs rich stats, injuries, cards and
          // substitutions, but the ultra-detailed minute-by-minute engine is
          // unnecessary for AI-vs-AI fixtures. The fast engine produces the same
          // result shape for the stats/standings pipeline at a fraction of the cost.
          const homeData = getCachedStarters(fixture.homeId, fixture, true);
          const awayData = getCachedStarters(fixture.awayId, fixture, false);
          const homeXI = homeData.players;
          const awayXI = awayData.players;

          if (homeXI.length !== 11 || awayXI.length !== 11) {
            // Anti-bloqueo: resultado determinista por fuerza; la jornada
            // avanza igual y el partido no queda pendiente para siempre.
            warnOnce(
              `layered-league-xi:${fixture.id}`,
              `[advanceMatchdayLayered] Liga sin dos onces legales en ${fixture.id}; se resuelve por fuerza determinista.`,
            );
            result = deterministicFixtureResult({
              fixtureId: fixture.id,
              homeId: fixture.homeId,
              awayId: fixture.awayId,
              homeRating: (home.att + home.mid + home.def) / 3,
              awayRating: (away.att + away.mid + away.def) / 3,
              decisive: Boolean(fixture.leaguePlayoff),
            }) as SimResult;
          } else {
            const disciplineCompetition = fixtureDisciplineCompetition(fixture);
            const homeBench = getCachedBench(fixture.homeId, homeXI, disciplineCompetition, (fixture as any).date);
            const awayBench = getCachedBench(fixture.awayId, awayXI, disciplineCompetition, (fixture as any).date);
            result = simulateMatchFast(home, away, homeXI, awayXI, {
              homeBench,
              awayBench,
              homeTactics: getCachedTactics(fixture.homeId),
              awayTactics: getCachedTactics(fixture.awayId),
              homeFormation: homeData.formation,
              awayFormation: awayData.formation,
              matchContext: matchContextForFixture(fixture, home, away),
            });

            next = applyMatchToStats(next, { ...fixture, result }, { homeXI, awayXI });
          }
        } else {
          // FAST, pero detallada: incluso los partidos de otros equipos deben
          // guardar XI, formación, goleadores, asistencias, tarjetas, paradones,
          // palos y sustituciones para que la pantalla de crónica sea completa.
          const homeData = getCachedStarters(fixture.homeId, fixture, true);
          const awayData = getCachedStarters(fixture.awayId, fixture, false);
          const hXI = homeData.players;
          const aXI = awayData.players;
          if (hXI.length !== 11 || aXI.length !== 11) {
            warnOnce(
              `layered-background-xi:${fixture.id}`,
              `[advanceMatchdayLayered] Liga de fondo sin dos onces legales en ${fixture.id}; se resuelve por fuerza determinista.`,
            );
            result = deterministicFixtureResult({
              fixtureId: fixture.id,
              homeId: fixture.homeId,
              awayId: fixture.awayId,
              homeRating: (home.att + home.mid + home.def) / 3,
              awayRating: (away.att + away.mid + away.def) / 3,
              decisive: Boolean(fixture.leaguePlayoff),
            }) as SimResult;
          } else {
            const disciplineCompetition = fixtureDisciplineCompetition(fixture);
            const homeBench = getCachedBench(fixture.homeId, hXI, disciplineCompetition, (fixture as any).date);
            const awayBench = getCachedBench(fixture.awayId, aXI, disciplineCompetition, (fixture as any).date);
            result = simulateMatchFast(home, away, hXI, aXI, {
              homeBench,
              awayBench,
              homeTactics: getCachedTactics(fixture.homeId),
              awayTactics: getCachedTactics(fixture.awayId),
              homeFormation: homeData.formation,
              awayFormation: awayData.formation,
              matchContext: matchContextForFixture(fixture, home, away),
            });

            recordFakeMatchStats(
              store,
              hXI,
              aXI,
              result,
              next.currentMatchday[league],
              "league",
              fixture.date,
              fixture.id,
              next,
            );
            next = consumeSuspensionsForFixture(
              next,
              [fixture.homeId, fixture.awayId],
              fixture.competition,
            );
            if (result.cards?.length) {
              next = processRedCards(
                next,
                result.cards,
                fixture.homeId,
                fixture.awayId,
                fixture.competition,
              );
              for (const card of result.cards) {
                const p = store.getSimPlayer(card.playerId);
                if (card.cardType === "yellow" && p) {
                  next = processAccumulatedYellowSuspension(
                    next,
                    card.playerId,
                    p.teamId,
                    fixture.competition,
                  );
                }
              }
            }
          }
        }

        // Apply result

        const idx = next.fixtures[league].findIndex((x) => x.id === fixture.id);

        if (idx >= 0) {
          next.fixtures[league][idx] = { ...fixture, result };

          next.standings[league] = applyResult(next.standings[league], next.fixtures[league][idx]);
        } else {
          console.warn(`Fixture not found in array: ${fixture.id} in league ${league}`);
        }

        processed++;
        if (await budget.yieldIfNeeded()) onProgress?.(processed, totalMatches);
      }

      onProgress?.(processed, totalMatches);
    }

    // Advance matchday counters ONCE per league, after every batch for that
    // league has been processed (see leaguesToAdvance above). Doing this
    // inside the batch loop used to bump some leagues' matchday more than
    // once whenever a single round needed more than one batch, which could
    // silently skip a round and desync fixtures/standings.

    for (const lg of leaguesToAdvance) {
      next.currentMatchday[lg]++;
    }

    console.log(
      `advanceMatchdayLayered: Completed. Processed ${processed}/${totalMatches} matches`,
    );

    // Sync currentMatchday for the cup league to match user's league

    const userCountry = LEAGUES[next.myLeague]?.country;

    if (userCountry) {
      const cupLeague = getPrimaryLeagueForCountry(userCountry) as LeagueId;

      if (cupLeague && cupLeague !== next.myLeague) {
        next.currentMatchday[cupLeague] = next.currentMatchday[next.myLeague];
      }
    }

    // Reset CPU team formations so each matchday they pick a new random formation

    for (const teamId in next.formations) {
      if (teamId !== next.myTeamId) {
        delete next.formations[teamId];
      }
    }

    // National cups must progress with the same fast-forward. Previously this
    // path advanced league matchdays and only processed cup draws, so cup
    // fixtures could remain without results for an entire simulated season.
    // Leave the controlled club's own cup fixture untouched so it can still be
    // opened and played normally from the match screen.
    const latestLeagueDate = allFixtures
      .map(({ fixture }) => fixture.date)
      .filter((date): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}/.test(date))
      .sort()
      .at(-1);

    if (latestLeagueDate) {
      next = simulateNationalCupsThroughDate(next, latestLeagueDate, false);
    }

    // Process cup draws after resolving the matches that were due.
    const vipCupLeagues = (Object.keys(next.cupFixtures) as LeagueId[]).filter(
      (lg) => Array.isArray(next.cupFixtures[lg]) && isVIPLeague(lg, userLeague),
    );

    for (const cupLg of vipCupLeagues) {
      processCupDrawsOnly(next, cupLg);
    }

    ensureAllLeaguePhaseFixtures(next);
    return next;
  });
}

/**







 * Legacy function - kept for compatibility.







 * Use advanceMatchdayLayered for better performance.







 */

export async function finishMatchday(
  save: SaveGame,
  onProgress?: (leaguesDone: number, total: number) => void,
): Promise<SaveGame> {
  return advanceMatchdayLayered(save, onProgress);
}

/**







 * Process cup draws without simulating matches







 * This is called when advancing league matchdays to trigger draw notifications







 */

function processCupDrawsOnly(save: SaveGame, lg: LeagueId) {
  const list = save.cupFixtures[lg];

  if (!list) return; // No cup for this league

  const leagueMd = save.currentMatchday[lg];

  // Get the dynamic cup structure for this league's country

  const country = LEAGUES[lg]?.country;

  if (!country) return;

  // Check if user is in the same country (not necessarily same league)

  const userCountry = LEAGUES[save.myLeague]?.country;

  const isUserCountry = country === userCountry;

  const structure =
    (save.cupFixtures as any)[`${lg}_structure`] ||
    getCupStructureForCountry(country, getSeasonStartYear(save.season));

  const cupSchedule = structure.schedule;

  // Special case: if no fixtures exist yet, do nothing - calendar.tsx handles draw notifications based on game date

  // Get unique rounds that exist in this cup and sort them in order

  const roundOrder = cupSchedule.map((s) => s.round);

  const existingRounds = [...new Set(list.map((f) => f.round).filter((r): r is string => !!r))];

  const sortedRounds = existingRounds.sort((a, b) => roundOrder.indexOf(a) - roundOrder.indexOf(b));

  // Build dynamic schedule based on existing rounds

  const dynamicSchedule = sortedRounds
    .map((round) => {
      const schedule = cupSchedule.find((s) => s.round === round);

      if (!schedule) return null;

      return {
        matchday: schedule.matchday,
        round,
        size: 0,
        drawMatchday: schedule.drawMatchday,
        globalSlot: schedule.globalSlot,
      };
    })
    .filter(Boolean) as Array<{
    matchday: number;
    round: string;
    size: number;
    drawMatchday: number;
  }>;

  for (let roundIdx = 0; roundIdx < dynamicSchedule.length; roundIdx++) {
    const step = dynamicSchedule[roundIdx];

    const roundFixtures = list.filter((f) => f.round === step.round);

    if (roundFixtures.length === 0) continue;

    // Check if we've reached the draw matchday for the NEXT round (if current round is complete)

    const playedAll = roundFixtures.every((f) => f.result);

    const nextStep = cupSchedule[roundIdx + 1];

    if (playedAll && nextStep && isUserCountry) {
      // If current round is complete and we've reached the draw matchday for next round

      // Skip draw for Final - auto-assign the final matchup

      if (
        nextStep.round === "Final" &&
        leagueMd >= nextStep.drawMatchday &&
        isGlobalNationalCupRoundComplete(save, step.globalSlot)
      ) {
        const winners = roundFixtures.map((f) => {
          if (!f.result) return f.homeId;

          return getCupMatchWinner(f.result) === "home" ? f.homeId : f.awayId;
        });

        // Auto-create final fixture without draw

        if (winners.length === 2) {
          const nextStepWithDraw = {
            matchday: nextStep.matchday,
            round: nextStep.round,
            drawMatchday: nextStep.drawMatchday,
          };

          const built = buildNextRound(
            "cup",
            lg,
            step.round,
            winners,
            nextStepWithDraw,
            roundIdx + 1,
            getSeasonStartYear(save.season),
          );

          list.push(...built);
        }
      }
    }
  }
}

function advanceCupForLeague(save: SaveGame, lg: LeagueId) {
  const next: SaveGame = save;

  const list = next.cupFixtures[lg];

  if (!list) return; // No cup for this league

  const leagueMd = next.currentMatchday[lg];

  // Get the dynamic cup structure for this league's country

  const country = LEAGUES[lg]?.country;

  if (!country) return;

  // Check if user is in the same country (not necessarily same league)

  const userCountry = LEAGUES[next.myLeague]?.country;

  const isUserCountry = country === userCountry;

  const structure =
    (save.cupFixtures as any)[`${lg}_structure`] ||
    getCupStructureForCountry(country, getSeasonStartYear(save.season));

  const cupSchedule = structure.schedule;

  // Special case: if no fixtures exist yet, do nothing - calendar.tsx handles draw notifications based on game date

  // Get unique rounds that exist in this cup and sort them in order

  const roundOrder = cupSchedule.map((s) => s.round);

  const existingRounds = [...new Set(list.map((f) => f.round).filter((r): r is string => !!r))];

  const sortedRounds = existingRounds.sort((a, b) => roundOrder.indexOf(a) - roundOrder.indexOf(b));

  // Build dynamic schedule based on existing rounds

  const dynamicSchedule = sortedRounds
    .map((round, idx) => {
      const schedule = cupSchedule.find((s) => s.round === round);

      if (!schedule) return null;

      return { matchday: schedule.matchday, round, size: 0, drawMatchday: schedule.drawMatchday };
    })
    .filter(Boolean) as Array<{
    matchday: number;
    round: string;
    size: number;
    drawMatchday: number;
  }>;

  for (let roundIdx = 0; roundIdx < dynamicSchedule.length; roundIdx++) {
    const step = dynamicSchedule[roundIdx];

    const roundFixtures = list.filter((f) => f.round === step.round);

    if (roundFixtures.length === 0) continue;

    // Check if we've reached the draw matchday for the NEXT round (if current round is complete)

    const playedAll = roundFixtures.every((f) => f.result);

    const nextStep = cupSchedule[roundIdx + 1];

    if (playedAll && nextStep && isUserCountry) {
      // If current round is complete and we've reached the draw matchday for next round

      // Skip draw for Final - auto-assign the final matchup

      if (nextStep.round === "Final" && leagueMd >= nextStep.drawMatchday) {
        const winners = roundFixtures.map((f) => {
          if (!f.result) return f.homeId;

          return getCupMatchWinner(f.result) === "home" ? f.homeId : f.awayId;
        });

        // Auto-create final fixture without draw

        if (winners.length === 2) {
          const nextStepWithDraw = {
            matchday: nextStep.matchday,
            round: nextStep.round,
            drawMatchday: nextStep.drawMatchday,
          };

          const built = buildNextRound(
            "cup",
            lg,
            step.round,
            winners,
            nextStepWithDraw,
            roundIdx + 1,
            getSeasonStartYear(save.season),
          );

          list.push(...built);
        }
      }
    }

    if (!playedAll && leagueMd > step.matchday) {
      // sim unplayed

      for (const f of roundFixtures) {
        if (f.result) continue;

        const sim = simulateFixtureInline(save, f, false, true);

        const idx = list.findIndex((x) => x.id === f.id);

        if (idx >= 0) list[idx] = sim;

        save = applyMatchToStats(save, sim);
      }
    }

    const playedAllAfterSim = roundFixtures.every((f) => f.result);

    if (playedAllAfterSim) {
      if (!nextStep) {
        // final winner

        recordCupChampionIfFinalDecided(save, lg);

        continue;
      }

      const alreadyBuilt = list.some((f) => f.round === nextStep.round);

      if (!alreadyBuilt && !isUserCountry) {
        // For non-user leagues, auto-build next round

        const winners = roundFixtures.map((f) => {
          if (!f.result) return f.homeId;

          return getCupMatchWinner(f.result) === "home" ? f.homeId : f.awayId;
        });

        const nextStepWithDraw = {
          matchday: nextStep.matchday,
          round: nextStep.round,
          drawMatchday: nextStep.drawMatchday,
        };

        const built = buildNextRound(
          "cup",
          lg,
          step.round,
          winners,
          nextStepWithDraw,
          roundIdx + 1,
        );

        list.push(...built);
      }

      // For user's league, we wait for the draw modal to build the next round
    }
  }
}

function advanceUCL(save: SaveGame) {
  let list = save.uclFixtures;

  // UCL "match calendar" tied to user's league matchday (simpler)

  const leagueMd = save.currentMatchday[save.myLeague];

  for (let roundIdx = 0; roundIdx < UCL_SCHEDULE.length; roundIdx++) {
    const step = UCL_SCHEDULE[roundIdx];

    const roundFixtures = list.filter((f) => f.round === step.round);

    if (roundFixtures.length === 0) continue;

    if (leagueMd > step.matchday) {
      for (const f of roundFixtures) {
        if (f.result) continue;

        const sim = simulateFixtureInline(save, f);

        const idx = list.findIndex((x) => x.id === f.id);

        list[idx] = sim;

        save = applyMatchToStats(save, sim);
        // applyMatchToStats returns a fresh SaveGame; keep the local fixture
        // list attached to that fresh state so subsequent UCL matches and
        // their disciplinary state are not lost.
        list = save.uclFixtures;
      }
    }

    const playedAll = save.uclFixtures.filter((f) => f.round === step.round).every((f) => f.result);

    if (playedAll) {
      const next = UCL_SCHEDULE[roundIdx + 1];

      if (!next) {
        const final = list.find((f) => f.round === "Final");
        const finalWinner = decisiveKnockoutWinner(final?.result);

        if (final && finalWinner && !save.uclChampion) {
          save.uclChampion = finalWinner === "home" ? final.homeId : final.awayId;
        }

        continue;
      }

      const alreadyBuilt = list.some((f) => f.round === next.round);

      if (!alreadyBuilt) {
        const winners = list

          .filter((f) => f.round === step.round)

          .map((f) => (getCupMatchWinner(f.result!) === "home" ? f.homeId : f.awayId));

        const built = buildNextRound(
          "ucl",
          null,
          step.round,
          winners,
          next,
          roundIdx + 1,
          getSeasonStartYear(save.season),
        );

        list.push(...built);
      }
    }
  }
}

/* ============================================================







 *  SELECTORS







 * ============================================================ */

export function getSortedStandings(save: SaveGame, league: LeagueId): Standing[] {
  return sortStandings(save.standings[league] ?? [], league, save.fixtures?.[league] ?? []);
}

export function getMyRecentResults(save: SaveGame, limit = 5): Fixture[] {
  return save.fixtures[save.myLeague]

    .filter((f) => f.result && (f.homeId === save.myTeamId || f.awayId === save.myTeamId))

    .slice(-limit)

    .reverse();
}

export function getTeamRecentResults(
  save: SaveGame,
  teamId: string,
  leagueId: string,
  limit = 5,
): Fixture[] {
  return save.fixtures[leagueId]

    .filter((f) => f.result && (f.homeId === teamId || f.awayId === teamId))

    .slice(-limit)

    .reverse();
}

export function getMatchdayFixtures(save: SaveGame, league: LeagueId, matchday: number): Fixture[] {
  return save.fixtures[league].filter((f) => f.matchday === matchday);
}

export function topScorers(_save: SaveGame, limit = 30, leagueFilter?: LeagueId): Player[] {
  return selectTopScorers(leagueFilter, limit);
}

export function topAssisters(_save: SaveGame, limit = 30, leagueFilter?: LeagueId): Player[] {
  return selectTopAssisters(leagueFilter, limit);
}

export function currentInjuries(save: SaveGame, teamId?: string): Player[] {
  const store = usePlayersStore.getState();
  return selectInjuredPlayers(store.currentDate, teamId, save.currentMatchday);
}

export function isPlayerInjured(save: SaveGame, playerId: string): boolean {
  const store = usePlayersStore.getState();
  const p = store.getSimPlayer(playerId);

  if (!p) return false;

  const league = teamById(p.teamId)?.league;
  const md = league ? save.currentMatchday[league] : undefined;

  return isPlayerInjuredAtDate(p, store.currentDate, md);
}

export function setLineup(save: SaveGame, teamId: string, xi: string[]): SaveGame {
  return {
    ...save,
    lineups: { ...(save.lineups ?? {}), [teamId]: [...xi] },
  };
}

export function setFormation(save: SaveGame, teamId: string, formation: string): SaveGame {
  return {
    ...save,
    formations: { ...(save.formations ?? {}), [teamId]: formation },
  };
}

export function setSubstitutes(save: SaveGame, teamId: string, substitutes: string[]): SaveGame {
  return {
    ...save,
    substitutes: {
      ...(save.substitutes ?? {}),
      [teamId]: Array.from(new Set(substitutes.filter(Boolean))).slice(0, 12),
    },
  };
}

/**







 * Check if a date has any fixtures within 2 days (before or after)







 */

function hasFixtureConflict(save: SaveGame, date: Date): boolean {
  const dateIso = date.toISOString().split("T")[0];

  const dateObj = new Date(dateIso);

  // Check 2 days before and after

  for (let i = -2; i <= 2; i++) {
    const checkDate = new Date(dateObj.getTime() + i * 86400000);

    const checkDateIso = checkDate.toISOString().split("T")[0];

    // Check league fixtures

    for (const lg of Object.keys(save.fixtures)) {
      const hasFixture = save.fixtures[lg as LeagueId]?.some((f) => {
        const fixtureDate = new Date(
          seasonStartForLeague(lg, f.matchday, getSeasonStartYear(save.season)),
        );

        return fixtureDate.toISOString().split("T")[0] === checkDateIso;
      });

      if (hasFixture) return true;
    }

    // Check cup fixtures

    for (const lg of Object.keys(save.cupFixtures)) {
      const cupList = save.cupFixtures[lg as LeagueId];
      if (!Array.isArray(cupList)) continue;
      const hasFixture = cupList.some((f) => {
        const fixtureDate = new Date(
          seasonStartForLeague(lg, f.matchday, getSeasonStartYear(save.season)),
        );

        return fixtureDate.toISOString().split("T")[0] === checkDateIso;
      });

      if (hasFixture) return true;
    }

    // Check UCL fixtures

    const hasUclFixture = save.uclFixtures?.some((f) => {
      const fixtureDateIso = getEuropeanFixtureDateIso(f, "ucl", getSeasonStartYear(save.season));
      return fixtureDateIso === checkDateIso;
    });

    if (hasUclFixture) return true;
  }

  return false;
}

function seasonStartForLeague(league: LeagueId, matchday: number, seasonStartYear = 2026): Date {
  const seasonStart = new Date(
    `${getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday}T12:00:00Z`,
  );
  return new Date(seasonStart.getTime() + (matchday - 1) * 7 * 86400000);
}

/**







 * Apply cup draw results - creates fixtures for the next cup round







 * Schedules cup matches intelligently to avoid conflicts with other fixtures







 */

/**







 * Get the current cup round for a league







 */

export function getCurrentCupRound(save: SaveGame, league: LeagueId): string | null {
  const list = save.cupFixtures[league];

  if (!list || list.length === 0) return null;

  const roundOrder = ["Preliminar", "R32", "R16", "Octavos", "QF", "SF", "Final"];

  const existingRounds = [...new Set(list.map((f) => f.round).filter((r): r is string => !!r))];

  const sortedRounds = existingRounds.sort((a, b) => roundOrder.indexOf(a) - roundOrder.indexOf(b));

  // Find the first round with unplayed fixtures

  for (const round of sortedRounds) {
    const roundFixtures = list.filter((f) => f.round === round);

    if (roundFixtures.some((f) => !f.result)) {
      return round;
    }
  }

  return sortedRounds[sortedRounds.length - 1] || null;
}

/**







 * Automatically draw cup fixtures for foreign countries (VIP leagues)







 * This is called before opening the user's cup draw modal to ensure all AI leagues have their matchups







 */

export function autoDrawForeignCups(
  save: SaveGame,
  currentDate?: string,
  // true en simulación completa (salto/simulación de temporada): la copa
  // del país del usuario también se sortea sola aunque su club siga vivo.
  drawUserCupEvenIfAlive = false,
): SaveGame {
  const next: SaveGame = createFastMutationSnapshot(save);

  const userLeague = next.myLeague;

  const userCountry = LEAGUES[userLeague]?.country;

  // Each career season gets its own July 7 anchor; fixtures store the derived ISO date.
  const seasonStartYear = getSeasonStartYear(next.season);
  const CUP_START = new Date(`${nationalCupStartForSeason(seasonStartYear)}T00:00:00Z`);

  const todayDate = currentDate ? new Date(currentDate + "T00:00:00Z") : new Date();

  const cupDayOffset = Math.floor((todayDate.getTime() - CUP_START.getTime()) / 86400000);

  // Un save antiguo puede no traer la lista de alguna copa (país nuevo o
  // migración): sin lista, esa copa nunca sorteaba y la puerta global de
  // ronda bloqueaba el sorteo siguiente de todos los países para siempre.
  for (const league of Object.values(LEAGUES) as Array<{ country?: string }>) {
    if (!league.country) continue;
    const primaryLeague = getPrimaryLeagueForCountry(league.country) as
      | LeagueId
      | undefined;
    if (primaryLeague && !Array.isArray(next.cupFixtures[primaryLeague])) {
      next.cupFixtures[primaryLeague] = [];
    }
  }

  // All foreign national cups are now managed by the background scheduler.
  // This function is responsible only for creating/drawing the brackets so
  // that match simulation itself can be spread across several days.

  const foreignCupLeagues = getForeignCupLeagues(next);

  for (const lg of foreignCupLeagues) {
    const country = LEAGUES[lg]?.country;

    if (!country) continue;

    // Skip if this is the user's country

    if (country === userCountry) continue;

    // Find the primary league for this country (the league that holds the cup)

    const primaryLeague = getPrimaryLeagueForCountry(country) as LeagueId;

    if (!primaryLeague) continue;

    let list = next.cupFixtures[primaryLeague];

    if (!list) continue;

    // All writes in this routine are local to this country's cup. Clone the
    // array lazily, only if a draw actually appends fixtures: en el avance
    // diario casi ningún país sortea y clonar las ~40 listas cada día solo
    // creaba identidades nuevas.
    const ensureListCloned = () => {
      if (next.cupFixtures[primaryLeague] === save.cupFixtures[primaryLeague]) {
        next.cupFixtures[primaryLeague] = [...list];
        list = next.cupFixtures[primaryLeague];
      }
    };

    // Always recalculate fresh cup data to avoid stale saves

    const freshCupData = initCup(country, seasonStartYear);

    const freshSchedule = getCupStructureForCountry(country, seasonStartYear).schedule;

    // Detect and reset stale cup data with wrong number of fixtures (from old buggy saves)

    if (list.length > 0) {
      const expectedPrelimMatches = Math.floor(freshCupData.preliminaryParticipants.length / 2);

      const prelimFixtures = list.filter((f) => f.round === "Preliminar");

      // If Preliminar exists but has significantly fewer matches than expected, reset

      if (
        prelimFixtures.length > 0 &&
        expectedPrelimMatches > 1 &&
        prelimFixtures.length < expectedPrelimMatches * 0.8
      ) {
        // Los playoffs de ascenso viven en esta misma lista: resetear la
        // copa no puede borrarlos.
        next.cupFixtures[primaryLeague] = list.filter((f) => f.promotionPlayoff);

        delete (next.cupFixtures as any)[`${primaryLeague}_structure`];

        list = next.cupFixtures[primaryLeague];
      } else {
        // Also check first main round

        const firstMainStep = freshSchedule.find((s) => s.round !== "Preliminar");

        if (firstMainStep) {
          const mainFixtures = list.filter((f) => f.round === firstMainStep.round);

          const expectedMainMatches = Math.floor(
            (freshCupData.participants.length +
              Math.floor(freshCupData.preliminaryParticipants.length / 2)) /
              2,
          );

          if (
            mainFixtures.length > 0 &&
            expectedMainMatches > 1 &&
            mainFixtures.length < expectedMainMatches * 0.8
          ) {
            next.cupFixtures[primaryLeague] = list.filter((f) => f.promotionPlayoff);

            delete (next.cupFixtures as any)[`${primaryLeague}_structure`];

            list = next.cupFixtures[primaryLeague];
          }
        }
      }
    }

    // Use fresh schedule (not the potentially stale saved structure)

    const cupSchedule = freshSchedule;

    // Special case: if no cup fixtures exist yet, trigger first round draw.
    // Ojo: la lista también guarda playoffs de ascenso; en las ligas pool
    // con playoff (Turquía, Arabia, Polonia, Japón) ese cuadro se crea al
    // arrancar la temporada, antes del sorteo de copa. Contar solo los
    // partidos de copa: con list.length la preliminar no se sorteaba
    // nunca y la puerta global de ronda paraba octavos en TODOS los
    // países (auditoría cierre de temporada 22-12-2026).
    if (!list.some((f) => !f.promotionPlayoff)) {
      const firstRound = cupSchedule[0];

      if (firstRound && cupDayOffset >= firstRound.drawMatchday) {
        // Reuse already-computed fresh cup data

        const cupData = freshCupData;

        // Auto-simulate preliminary round if it exists

        if (firstRound.round === "Preliminar") {
          // Use only preliminary participants for the preliminary round

          const preliminaryTeams = cupData.preliminaryParticipants || [];

          // Create preliminary fixtures and simulate them

          const preliminaryFixtures: Fixture[] = [];

          for (let i = 0; i < preliminaryTeams.length; i += 2) {
            if (i + 1 < preliminaryTeams.length) {
              preliminaryFixtures.push({
                id: `cup-${primaryLeague}-prelim-${i}`,

                competition: "cup",

                league: primaryLeague,

                matchday: firstRound.matchday,

                round: firstRound.round,

                date: nationalCupDateForSeason(firstRound.matchday, seasonStartYear),

                homeId: preliminaryTeams[i],

                awayId: preliminaryTeams[i + 1],
              });
            }
          }

          // IMPORTANT: do not simulate the preliminary round here.
          // The fixtures are merely created on draw day; the background cup
          // scheduler will spread the actual matches over several days.

          list = next.cupFixtures[primaryLeague]!;
          ensureListCloned();

          for (const f of preliminaryFixtures) {
            if (!list.some((existing) => existing.id === f.id)) list.push(f);
          }
        } else {
          // No preliminary round, create first round fixtures directly

          const cupTeams = cupData.participants;

          const nextStepWithDraw = {
            matchday: firstRound.matchday,
            round: firstRound.round,
            drawMatchday: firstRound.drawMatchday,
          };

          const built = buildNextRound(
            "cup",
            primaryLeague,
            "",
            cupTeams,
            nextStepWithDraw,
            0,
            seasonStartYear,
          );

          ensureListCloned();
          list.push(...built);
        }
      }
    }

    // Auto-simulate remaining rounds for foreign countries

    // Re-sync list in case the Special case above created new fixtures (applyMatchToStats reassigns next)

    list = next.cupFixtures[primaryLeague]!;

    const roundOrder = cupSchedule.map((s) => s.round);

    const existingRounds = [
      ...new Set(
        list
          .filter((f) => !f.promotionPlayoff)
          .map((f) => f.round)
          .filter((r): r is string => !!r),
      ),
    ];

    const sortedRounds = existingRounds.sort(
      (a, b) => roundOrder.indexOf(a) - roundOrder.indexOf(b),
    );

    const dynamicSchedule = sortedRounds
      .map((round) => {
        const schedule = cupSchedule.find((s) => s.round === round);

        if (!schedule) return null;

        return {
          matchday: schedule.matchday,
          round,
          size: 0,
          drawMatchday: schedule.drawMatchday,
          globalSlot: schedule.globalSlot,
        };
      })
      .filter(Boolean) as Array<{
      matchday: number;
      round: string;
      size: number;
      drawMatchday: number;
    }>;

    for (let roundIdx = 0; roundIdx < dynamicSchedule.length; roundIdx++) {
      // Re-sync list in case applyMatchToStats reassigned next in a previous iteration

      list = next.cupFixtures[primaryLeague]!;

      const step = dynamicSchedule[roundIdx];

      const roundFixtures = list.filter((f) => f.round === step.round && !f.promotionPlayoff);

      if (roundFixtures.length === 0) continue;

      // Check if current round is complete

      const playedAll = roundFixtures.every((f) => f.result);

      // Find index of this round in the full cupSchedule (not dynamicSchedule)

      const fullRoundIdx = cupSchedule.findIndex((s) => s.round === step.round);

      const nextStepFull = fullRoundIdx >= 0 ? cupSchedule[fullRoundIdx + 1] : undefined;

      // Check next round doesn't already have fixtures

      const nextRoundAlreadyExists = nextStepFull
        ? list.some((f) => f.round === nextStepFull.round && !f.promotionPlayoff)
        : false;

      if (
        playedAll &&
        nextStepFull &&
        !nextRoundAlreadyExists &&
        cupDayOffset >= nextStepFull.drawMatchday &&
        isGlobalNationalCupRoundComplete(next, step.globalSlot)
      ) {
        // Collect winners from this round

        const roundWinners = roundFixtures.map((f) => {
          if (!f.result) return f.homeId;

          return getCupMatchWinner(f.result) === "home" ? f.homeId : f.awayId;
        });

        let drawTeams = roundWinners;

        // If current round is Preliminar, combine winners with bye teams for the main bracket

        if (step.round === "Preliminar") {
          const cupData = initCup(country, seasonStartYear);

          const prelimTeamIds = cupData.preliminaryParticipants || [];

          const mainBracketTeams = cupData.participants.filter((id) => !prelimTeamIds.includes(id));

          drawTeams = [...roundWinners, ...mainBracketTeams];
        }

        // Auto-create next round fixtures

        const nextStepWithDraw = {
          matchday: nextStepFull.matchday,
          round: nextStepFull.round,
          drawMatchday: nextStepFull.drawMatchday,
        };

        const built = buildNextRound(
          "cup",
          primaryLeague,
          step.round,
          drawTeams,
          nextStepWithDraw,
          fullRoundIdx + 1,
          seasonStartYear,
        );

        ensureListCloned();
        list.push(...built);
      }

      // Match simulation is intentionally NOT performed here.
      // processScheduledBackgroundSims() handles a small batch each day.
    }

    recordCupChampionIfFinalDecided(next, primaryLeague);
  }

  // Copa del país del usuario: mismo ciclo que las extranjeras. Si su club
  // sigue en el sorteo, manda la ceremonia/modal (o el salto, que pasa
  // drawUserCupEvenIfAlive); si ya cayó o no entra en esa ronda, el sorteo
  // se hace solo. Antes nadie sorteaba la ronda siguiente tras su
  // eliminación: la copa se paraba en dieciseisavos y la puerta global
  // bloqueaba también cuartos del resto de países.
  if (userCountry) {
    const primaryLeague = getPrimaryLeagueForCountry(userCountry) as LeagueId | undefined;
    if (primaryLeague) {
      const country = userCountry;
      const freshCupData = initCup(country, seasonStartYear);
      const freshSchedule = getCupStructureForCountry(country, seasonStartYear).schedule;
      if (!Array.isArray(next.cupFixtures[primaryLeague])) {
        next.cupFixtures[primaryLeague] = [];
      }
      let list = next.cupFixtures[primaryLeague];
      const ensureCloned = () => {
        if (next.cupFixtures[primaryLeague] === save.cupFixtures[primaryLeague]) {
          next.cupFixtures[primaryLeague] = [...list];
          list = next.cupFixtures[primaryLeague];
        }
      };
      const cupFixturesOf = (round: string) =>
        list.filter((f) => f.round === round && !f.promotionPlayoff);
      const winnersOf = (round: string) =>
        cupFixturesOf(round).map((f) =>
          getCupMatchWinner(f.result) === "home" ? f.homeId : f.awayId,
        );

      // Una ceremonia pendiente obsoleta (ronda ya sorteada o club ya fuera
      // de ella) no puede resucitar el modal ni bloquear el avance.
      if (
        next.cupDrawPending &&
        (next.cupDrawPending.league !== primaryLeague ||
          cupFixturesOf(next.cupDrawPending.round).length > 0 ||
          !next.cupDrawPending.teams?.includes(next.myTeamId))
      ) {
        next.cupDrawPending = null;
      }

      // Campeón si la final ya se decidió (save parado incluido); una
      // final en vivo empatada sin prórroga/tanda no corona a nadie.
      recordCupChampionIfFinalDecided(next, primaryLeague);

      for (let stepIdx = 0; stepIdx < freshSchedule.length; stepIdx++) {
        const step = freshSchedule[stepIdx];
        if (cupDayOffset < step.drawMatchday) break;
        if (cupFixturesOf(step.round).length > 0) continue;

        // Puerta global: la ronda anterior del calendario común completa.
        const previousStep = freshSchedule[stepIdx - 1];
        if (previousStep && !isGlobalNationalCupRoundComplete(next, previousStep.globalSlot)) {
          break;
        }
        if (previousStep && cupFixturesOf(previousStep.round).some((f) => !f.result)) {
          break;
        }

        let drawTeams: string[];
        if (step.round === "Preliminar") {
          drawTeams = [...(freshCupData.preliminaryParticipants ?? [])];
        } else if (previousStep?.round === "Preliminar") {
          const mainBracketTeams = freshCupData.participants.filter(
            (id) => !freshCupData.preliminaryParticipants?.includes(id),
          );
          drawTeams = [...winnersOf("Preliminar"), ...mainBracketTeams];
        } else if (previousStep) {
          drawTeams = winnersOf(previousStep.round);
        } else {
          drawTeams = [...freshCupData.participants];
        }
        if (drawTeams.length < 2 || drawTeams.length % 2 !== 0) break;

        const userInDraw = drawTeams.includes(next.myTeamId);
        if (
          userInDraw &&
          !drawUserCupEvenIfAlive &&
          step.round !== "Preliminar" &&
          cupDayOffset < step.matchday
        ) {
          // Sigue vivo y aún no es el día del partido: ceremonia del
          // usuario, no auto-sorteo silencioso. Llegado el día del partido
          // la ceremonia caduca y el sorteo se hace solo: cerrar el modal,
          // no entrar en Calendario o un save parado con la fecha pasada
          // ya no pueden dejar la copa sin sortear indefinidamente.
          break;
        }

        ensureCloned();
        if (step.round === "Preliminar") {
          for (let i = 0; i + 1 < drawTeams.length; i += 2) {
            const id = `cup-${primaryLeague}-prelim-${i}`;
            if (list.some((existing) => existing.id === id)) continue;
            list.push({
              id,
              competition: "cup",
              league: primaryLeague,
              matchday: step.matchday,
              round: "Preliminar",
              date: nationalCupDateForSeason(step.matchday, seasonStartYear),
              homeId: drawTeams[i],
              awayId: drawTeams[i + 1],
            });
          }
        } else {
          const built = buildNextRound(
            "cup",
            primaryLeague,
            previousStep?.round ?? "",
            drawTeams,
            { matchday: step.matchday, round: step.round, drawMatchday: step.drawMatchday },
            stepIdx,
            seasonStartYear,
          );
          for (const fixture of built) {
            if (!list.some((existing) => existing.id === fixture.id)) list.push(fixture);
          }
          if (next.cupDrawPending?.round === step.round) next.cupDrawPending = null;
        }
        // Una ronda por llamada: la siguiente espera a que esta se juegue
        // y a su fecha de sorteo; el avance diario/salto vuelve a entrar.
        break;
      }
    }
  }

  return next;
}

export function applyCupDraw(
  save: SaveGame,
  league: LeagueId,
  round: string,
  matchups: [string, string][],
): SaveGame {
  const next: SaveGame = createFastMutationSnapshot(save);

  const sourceList = next.cupFixtures[league];
  if (Array.isArray(sourceList)) next.cupFixtures[league] = [...sourceList];
  const list = next.cupFixtures[league];

  console.log(
    `applyCupDraw called for league: ${league}, round: ${round}, matchups: ${matchups.length}`,
  );

  console.log(`cupFixtures keys: ${Object.keys(next.cupFixtures)}`);

  console.log(`list exists: ${!!list}, list length: ${list?.length || 0}`);

  if (!list) {
    console.error(`Cup fixtures list not found for league: ${league}`);

    return next;
  }

  // Get the dynamic cup structure for this league's country

  const country = LEAGUES[league]?.country;

  if (!country) {
    console.error(`Country not found for league: ${league}`);

    return next;
  }

  const structure =
    (next.cupFixtures as any)[`${league}_structure`] ||
    getCupStructureForCountry(country, getSeasonStartYear(next.season));

  const cupSchedule = structure.schedule;

  // Find the matchday for this round from the dynamic schedule

  const roundSchedule = cupSchedule.find((s) => s.round === round);

  if (!roundSchedule) {
    console.error(`Round ${round} not found in cup schedule`);

    return next;
  }

  // matchday in schedule = day offset from July 7th (draw=0, match=1, draw=2, match=3...)

  const matchDayOffset = roundSchedule.matchday;

  console.log(
    `Creating ${matchups.length} fixtures for day offset ${matchDayOffset} from July 7th (round: ${round})`,
  );

  // Una ronda ya sorteada no se vuelve a crear: repetir la ceremonia (doble
  // clic, modal reabierto) duplicaba los cruces y los ganadores salían
  // duplicados, dejando la siguiente ronda sin sorteo válido.
  if (list.some((fixture) => fixture.round === round && !fixture.promotionPlayoff)) {
    next.cupDrawPending = null;
    return next;
  }

  // Create fixtures from matchups

  for (let i = 0; i < matchups.length; i++) {
    const [home, away] = matchups[i];
    if (!home || !away || home === away) continue;

    const fixture = {
      id: `cup-${league}-${round}-${i}`,

      competition: "cup" as const,

      league,

      matchday: matchDayOffset, // day offset from July 7th

      round,

      date: nationalCupDateForSeason(matchDayOffset, getSeasonStartYear(next.season)),

      homeId: home,

      awayId: away,
    };

    list.push(fixture);
  }

  // Clear cup draw pending

  next.cupDrawPending = null;

  return next;
}

// ============================================================

//  UCL DRAW FUNCTIONS

// ============================================================

export function applyUCLLeagueDraw(
  save: SaveGame,
  preCalculatedDraw?: {
    assignments: Map<string, Opponent[]>;
    matrix: boolean[][];
    teamIndex: Map<string, number>;
  },
  competition: EuropeanCompetitionKey = "ucl",
): SaveGame {
  // Cronología de sorteos (17-12-2026): el sorteo de fase liga nunca se
  // celebra con una ronda clasificatoria pendiente, aunque su fecha ya
  // haya llegado (save antiguo). Se pospone sin bloquear: el avance lo
  // reintentará al cerrarse la previa. Si la previa ya se jugó pero aún
  // no se aplicaron las plazas finales, se aplican aquí para sortear con
  // los clasificados reales, no con la lista provisional.
  if (!isEuropeanQualifyingComplete(save as never, competition)) {
    console.warn(
      `[cronologia-sorteos] Sorteo de fase liga ${competition} pospuesto: rondas clasificatorias sin cerrar.`,
    );
    return save;
  }
  // En el motor compartido de Europa/Conference la finalización ya la
  // hizo applyEuropeanLeagueDraw sobre el save real antes de mapear.
  const ready =
    competition === "ucl" && save.faseL && !save.faseL.qualifyingFinalized
      ? applyEuropeanQualifyingResults(save)
      : save;
  const next: SaveGame = {
    ...ready,
    ucl: ready.ucl ? { ...ready.ucl, drawState: { ...ready.ucl.drawState } } : null,
  };

  if (!next.ucl) return next;

  const participants = next.ucl.participants;

  // Robust retry: regenerate the swiss draw entirely if scheduling 8x18 fails.
  let fixtures: Fixture[] | null = null;
  const MAX_REGEN = 20;
  for (let attempt = 0; attempt < MAX_REGEN && !fixtures; attempt++) {
    try {
      const draw =
        attempt === 0 && preCalculatedDraw ? preCalculatedDraw : runSwissDraw(participants);
      const calendar = uclCalendarForSeason(getSeasonStartYear(save.season));
      const f = assignmentsToFixtures(
        draw.assignments,
        participants,
        calendar.leagueDay[0],
        getSeasonStartYear(save.season),
      );
      // Verify every team has exactly 8 fixtures across the 8 matchdays
      const counts = new Map<string, number>();
      for (const fx of f) {
        counts.set(fx.homeId, (counts.get(fx.homeId) || 0) + 1);
        counts.set(fx.awayId, (counts.get(fx.awayId) || 0) + 1);
      }
      const allEight = participants.every((t) => counts.get(t) === 8);
      if (f.length === 144 && allEight) {
        fixtures = f;
      } else {
        console.warn(`[applyUCLLeagueDraw] Attempt ${attempt + 1}: invalid distribution, retrying`);
      }
    } catch (err) {
      console.warn(`[applyUCLLeagueDraw] Attempt ${attempt + 1} threw:`, err);
    }
  }
  if (!fixtures) {
    throw new Error(
      "UCL league draw failed after retries — could not produce 8 matches for every team",
    );
  }

  next.uclFixtures = [
    ...(next.uclFixtures ?? []).filter((f) => !f.round?.startsWith("Jornada")),
    ...fixtures,
  ];

  next.ucl.drawState.leagueDone = true;

  next.ucl.phase = "league";

  return next;
}

export function applyUCLLeagueResult(save: SaveGame, fixtureId: string): SaveGame {
  const next: SaveGame = {
    ...save,
    ucl: save.ucl ? { ...save.ucl, table: [...save.ucl.table] } : null,
  };

  if (!next.ucl) return next;

  const f = next.uclFixtures.find((x) => x.id === fixtureId);

  if (!f?.result) return next;

  if (isUCLLeaguePhaseFixture(f.round)) {
    next.ucl.table = applyUCLTableResult(
      next.ucl.table,
      f.homeId,
      f.awayId,
      f.result.homeGoals,
      f.result.awayGoals,
    );
  }

  return next;
}

export function applyUCLPlayoffDraw(save: SaveGame): SaveGame {
  const next: SaveGame = {
    ...save,
    ucl: save.ucl ? { ...save.ucl, drawState: { ...save.ucl.drawState } } : null,
  };

  if (!next.ucl) return next;

  const sorted = sortUCLTable(next.ucl.table).map((e) => e.teamId);

  // Freeze league-phase standings for the table UI
  next.ucl.leaguePhaseTable = sortUCLTable([...next.ucl.table]);
  next.ucl.knockoutSeedRanks = buildKnockoutSeedRanks(sorted);

  const calendar = uclCalendarForSeason(getSeasonStartYear(save.season));
  const full = buildFullUCLBracket(
    sorted,
    {
      playoffLeg1: calendar.playoffLeg1,
      playoffLeg2: calendar.playoffLeg2,
      r16Leg1: calendar.r16Leg1,
      r16Leg2: calendar.r16Leg2,
      qfLeg1: calendar.qfLeg1,
      qfLeg2: calendar.qfLeg2,
      sfLeg1: calendar.sfLeg1,
      sfLeg2: calendar.sfLeg2,
      final: calendar.final,
    },
    getSeasonStartYear(save.season),
  );

  const leagueFixtures = (next.uclFixtures ?? []).filter((f) => f.round?.startsWith("Jornada"));

  next.uclFixtures = [
    ...leagueFixtures,
    ...full.playoffFixtures,
    ...full.r16Fixtures,
    ...full.qfFixtures,
    ...full.sfFixtures,
    ...full.finalFixture,
  ];

  next.ucl.bracket = full.bracket;
  next.ucl.drawState.playoffDone = true;
  next.ucl.drawState.knockoutDone = true;
  next.ucl.phase = "playoff";

  return next;
}

/** Legacy no-op: full bracket is created at play-off draw. */
export function applyUCLKnockoutDraw(save: SaveGame): SaveGame {
  const next: SaveGame = {
    ...save,
    ucl: save.ucl ? { ...save.ucl, drawState: { ...save.ucl.drawState } } : null,
  };

  if (!next.ucl) return next;

  if (!next.ucl.drawState.knockoutDone) {
    next.ucl.drawState.knockoutDone = true;
  }

  return next;
}

// Simulate a UCL league matchday with proper simulation and table updates

export function simulateUCLLeagueMatchday(save: SaveGame, matchday: number): SaveGame {
  let next: SaveGame = createFastMutationSnapshot(save);

  if (!next.uclFixtures || !next.ucl) return next;
  next.uclFixtures = [...next.uclFixtures];

  const toSimulate = next.uclFixtures.filter(
    (f) =>
      f.matchday === matchday && !f.result && !f.round?.includes("-Leg") && f.round !== "Final",
  );

  for (const f of toSimulate) {
    const simmed = simulateFixtureInline(next, f, false, false);

    const idx = next.uclFixtures.findIndex((x) => x.id === f.id);

    if (idx >= 0) {
      next.uclFixtures[idx] = simmed;

      next = applyMatchToStats(next, simmed);
      next = applyUCLMatchAftermath(next, simmed.homeId, simmed.awayId);

      // Update UCL table (league phase only)

      if (simmed.result && isUCLLeaguePhaseFixture(simmed.round)) {
        next.ucl.table = applyUCLTableResult(
          next.ucl.table,
          simmed.homeId,
          simmed.awayId,
          simmed.result.homeGoals,
          simmed.result.awayGoals,
        );
      }
    }
  }

  return next;
}

// Simulate a UCL knockout matchday with proper two-leg logic

export function simulateUCLKnockoutMatchday(save: SaveGame, matchday: number): SaveGame {
  let next: SaveGame = createFastMutationSnapshot(save);

  if (!next.uclFixtures) return next;
  next.uclFixtures = [...next.uclFixtures];

  const toSimulate = next.uclFixtures.filter((f) => f.matchday === matchday && !f.result);

  console.log(
    `[simulateUCLKnockoutMatchday] matchday: ${matchday}, fixtures to simulate: ${toSimulate.length}`,
  );

  for (const f of toSimulate) {
    if (!isRealTeamId(f.homeId) || !isRealTeamId(f.awayId)) continue;

    const isUserMatch = f.homeId === next.myTeamId || f.awayId === next.myTeamId;
    const isLeg2 = f.round?.endsWith("-Leg2");
    const isLeg1 = f.round?.endsWith("-Leg1");

    const isFinal = f.round === "Final";

    const isKnockout =
      isFinal ||
      isLeg2 ||
      isLeg1 ||
      f.round?.includes("Playoff") ||
      f.round?.includes("R16") ||
      f.round?.includes("QF") ||
      f.round?.includes("SF");

    let simmed: Fixture;

    if (isFinal) {
      // Single leg — ET+penalties if draw
      simmed = simulateFixtureInline(next, f, false, true);
    } else {
      // Leg1 / Leg2 / any knockout leg — plain 90' simulation
      simmed = simulateFixtureInline(next, f, false, false);
    }

    // Resolve aggregate ties on Leg2: simulate ET and (if still level) penalties.
    if (isLeg2 && simmed.result) {
      const leg1 = next.uclFixtures!.find(
        (l) =>
          l.round === f.round!.replace("Leg2", "Leg1") &&
          ((l.homeId === f.awayId && l.awayId === f.homeId) ||
            (l.homeId === f.homeId && l.awayId === f.awayId)),
      );
      if (leg1?.result) {
        const aggHome = simmed.result.homeGoals + leg1.result.awayGoals;
        const aggAway = simmed.result.awayGoals + leg1.result.homeGoals;
        if (aggHome === aggAway && !simmed.result.extraTime) {
          const home = teamById(simmed.homeId);
          const away = teamById(simmed.awayId);
          const homeData = getStartersWithFormation(next, simmed.homeId, {
            fixture: {
              fixtureId: simmed.id,
              opponentId: simmed.awayId,
              isHome: true,
              competition: "ucl",
              matchday: simmed.matchday,
              date: simmed.date,
            },
          });
          const awayData = getStartersWithFormation(next, simmed.awayId, {
            fixture: {
              fixtureId: simmed.id,
              opponentId: simmed.homeId,
              isHome: false,
              competition: "ucl",
              matchday: simmed.matchday,
              date: simmed.date,
            },
          });
          const homeXI = homeData.players;
          const awayXI = awayData.players;
          if (homeXI.length !== 11 || awayXI.length !== 11) {
            console.error(
              `[UCL knockout] ${simmed.id}: extra time postponed, legal XI unavailable`,
              {
                home: homeXI.length,
                away: awayXI.length,
              },
            );
          } else {
            const homeBench = getCupSimulationBench(next, simmed.homeId, homeXI, "ucl", simmed.date);
            const awayBench = getCupSimulationBench(next, simmed.awayId, awayXI, "ucl", simmed.date);
            const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
              homeBench,
              awayBench,
              regularSubstitutions: simmed.result.substitutions ?? [],
              regularCards: simmed.result.cards ?? [],
              regularInjuries: simmed.result.injuries ?? [],
              homeFormation: (simmed.result as any).homeFormation,
              awayFormation: (simmed.result as any).awayFormation,
              competitionProfile: simmed.europeanCompetition ?? "ucl",
              matchContext: matchContextForFixture(simmed, home, away),
            });
            simmed.result.substitutions = [
              ...(simmed.result.substitutions ?? []),
              ...(etResult.substitutions ?? []),
            ].sort((a, b) => a.minute - b.minute);
            simmed.result.extraTime = {
              homeGoals: etResult.homeGoals,
              awayGoals: etResult.awayGoals,
              events: etResult.events,
              substitutions: etResult.substitutions,
            };
            if (aggHome + etResult.homeGoals === aggAway + etResult.awayGoals) {
              const finalHome = getActivePlayersAtMinute(
                homeXI,
                homeBench,
                simmed.result.substitutions ?? [],
                simmed.result.cards ?? [],
                "home",
                120,
                simmed.result.injuries ?? [],
              );
              const finalAway = getActivePlayersAtMinute(
                awayXI,
                awayBench,
                simmed.result.substitutions ?? [],
                simmed.result.cards ?? [],
                "away",
                120,
                simmed.result.injuries ?? [],
              );
              const penResult = simulatePenaltyShootout(finalHome, finalAway, {
                injuries: simmed.result.injuries ?? [],
                homePenaltyTakerId: loadTactics(simmed.homeId).penaltyTakerId,
                awayPenaltyTakerId: loadTactics(simmed.awayId).penaltyTakerId,
              });
              simmed.result.penalties = {
                homeGoals: penResult.homeGoals,
                awayGoals: penResult.awayGoals,
                shootout: penResult.shootout,
              };
            }
          }
        }
      }
    }

    console.log(
      `[simulateUCLKnockoutMatchday] simulated ${f.id} (${f.round}): ${simmed.result?.homeGoals}-${simmed.result?.awayGoals}`,
    );

    const idx = next.uclFixtures.findIndex((x) => x.id === f.id);

    if (idx >= 0) {
      next.uclFixtures[idx] = simmed;

      next = applyMatchToStats(next, simmed);
      next = applyUCLMatchAftermath(next, simmed.homeId, simmed.awayId);
    }
  }

  return next;
}

/** Check if user team is participating in a specific UCL phase */
function isUserParticipatingInUCLPhase(
  save: SaveGame,
  userTeamId: string,
  fixtureRound: string,
): boolean {
  if (!save.ucl) return false;

  // League phase: check if user is in participants
  if (isUCLLeaguePhaseFixture(fixtureRound)) {
    return save.ucl.participants.includes(userTeamId);
  }

  // Playoff: check if user is in playoff bracket (positions 9-16 in league table)
  if (fixtureRound?.includes("Playoff")) {
    if (!save.ucl.table) return false;
    const sorted = sortUCLTable(save.ucl.table);
    const userIndex = sorted.findIndex((e) => e.teamId === userTeamId);
    return userIndex >= 8 && userIndex < 16; // Positions 9-16
  }

  // Knockout phases: check if user is in bracket for that round
  if (save.ucl.bracket) {
    const phase = fixtureRound?.includes("R16")
      ? "r16"
      : fixtureRound?.includes("QF")
        ? "qf"
        : fixtureRound?.includes("SF")
          ? "sf"
          : fixtureRound === "Final"
            ? "final"
            : null;

    if (phase) {
      return save.ucl.bracket.some(
        (slot) =>
          slot.round === phase && (slot.homeId === userTeamId || slot.awayId === userTeamId),
      );
    }
  }

  return false;
}

/**
 * Fast European background fixture simulation.
 *
 * European AI matches do not need the full match chronicle that the player's
 * watched matches use. We still use the game's real fast simulator, preserve
 * goals/cards/subs/injuries/ratings, and keep knockout extra-time/penalties.
 * The important optimization is that lineups are resolved once and stats are
 * recorded through the batched background-stats path instead of re-running the
 * full `applyMatchToStats` pipeline for every fixture.
 */
function simulateEuropeanFixtureFast(
  save: SaveGame,
  fixture: Fixture,
): { fixture: Fixture; homeXI: Player[]; awayXI: Player[] } {
  const home = teamById(fixture.homeId);
  const away = teamById(fixture.awayId);

  if (!home || !away || !isRealTeamId(fixture.homeId) || !isRealTeamId(fixture.awayId)) {
    return {
      fixture: {
        ...fixture,
        result: {
          homeGoals: 0,
          awayGoals: 0,
          events: [],
          cards: [],
          injuries: [],
          substitutions: [],
          xgHome: 0,
          xgAway: 0,
        },
      },
      homeXI: [],
      awayXI: [],
    };
  }

  const europeanDisciplineCompetition = (fixture.europeanCompetition ??
    "ucl") as SuspensionCompetition;
  const homeData = getStartersWithFormation(save, fixture.homeId, {
    fixture: {
      fixtureId: fixture.id,
      opponentId: fixture.awayId,
      isHome: true,
      competition: "ucl",
      europeanCompetition: fixture.europeanCompetition,
      matchday: fixture.matchday,
      date: (fixture as any).date,
    },
  });
  const awayData = getStartersWithFormation(save, fixture.awayId, {
    fixture: {
      fixtureId: fixture.id,
      opponentId: fixture.homeId,
      isHome: false,
      competition: "ucl",
      europeanCompetition: fixture.europeanCompetition,
      matchday: fixture.matchday,
      date: (fixture as any).date,
    },
  });

  const homeXI = homeData.players;
  const awayXI = awayData.players;

  if (homeXI.length !== 11 || awayXI.length !== 11) {
    console.error(`[European match] ${fixture.id} postponed: no legal XI of eleven`, {
      competition: fixture.europeanCompetition ?? "ucl",
      home: homeXI.length,
      away: awayXI.length,
    });
    return { fixture, homeXI, awayXI };
  }

  const homeBench = getBenchForTeam(save, fixture.homeId, homeXI, europeanDisciplineCompetition, (fixture as any).date ?? getEuropeanFixtureDateIso(fixture, fixture.europeanCompetition, getSeasonStartYear(save.season)) ?? undefined);
  const awayBench = getBenchForTeam(save, fixture.awayId, awayXI, europeanDisciplineCompetition, (fixture as any).date ?? getEuropeanFixtureDateIso(fixture, fixture.europeanCompetition, getSeasonStartYear(save.season)) ?? undefined);

  const result = simulateMatchFast(home, away, homeXI, awayXI, {
    homeBench,
    awayBench,
    homeTactics: loadTactics(fixture.homeId),
    awayTactics: loadTactics(fixture.awayId),
    homeFormation: homeData.formation,
    awayFormation: awayData.formation,
    competitionProfile: fixture.europeanCompetition ?? "ucl",
    matchContext: matchContextForFixture(fixture, home, away),
  });

  const isLeg2 = fixture.round?.endsWith("-Leg2");
  const isFinal = fixture.round === "Final";
  let needsExtraTime = isFinal && result.homeGoals === result.awayGoals;

  if (isLeg2 && result.homeGoals !== undefined && result.awayGoals !== undefined) {
    const leg1 = (save.uclFixtures ?? []).find(
      (l) =>
        l.round === fixture.round!.replace("Leg2", "Leg1") &&
        ((l.homeId === fixture.awayId && l.awayId === fixture.homeId) ||
          (l.homeId === fixture.homeId && l.awayId === fixture.awayId)),
    );
    if (leg1?.result) {
      const aggregateHome = result.homeGoals + leg1.result.awayGoals;
      const aggregateAway = result.awayGoals + leg1.result.homeGoals;
      needsExtraTime = aggregateHome === aggregateAway;
    }
  }

  if (needsExtraTime) {
    const etResult = simulateExtraTime(home, away, homeXI, awayXI, {
      homeBench,
      awayBench,
      regularSubstitutions: result.substitutions ?? [],
      regularCards: result.cards ?? [],
      regularInjuries: result.injuries ?? [],
      homeFormation: (result as any).homeFormation,
      awayFormation: (result as any).awayFormation,
      homeTactics: loadTactics(fixture.homeId),
      awayTactics: loadTactics(fixture.awayId),
      competitionProfile: fixture.europeanCompetition ?? "ucl",
      matchContext: matchContextForFixture(fixture, home, away),
    });

    result.substitutions = [
      ...(result.substitutions ?? []),
      ...(etResult.substitutions ?? []),
    ].sort((a, b) => a.minute - b.minute);
    result.extraTime = {
      homeGoals: etResult.homeGoals,
      awayGoals: etResult.awayGoals,
      events: etResult.events,
      substitutions: etResult.substitutions,
    };

    let totalHome = result.homeGoals + etResult.homeGoals;
    let totalAway = result.awayGoals + etResult.awayGoals;

    if (isLeg2) {
      const leg1 = (save.uclFixtures ?? []).find(
        (l) =>
          l.round === fixture.round!.replace("Leg2", "Leg1") &&
          ((l.homeId === fixture.awayId && l.awayId === fixture.homeId) ||
            (l.homeId === fixture.homeId && l.awayId === fixture.awayId)),
      );
      if (leg1?.result) {
        totalHome += leg1.result.awayGoals;
        totalAway += leg1.result.homeGoals;
      }
    }

    if (totalHome === totalAway) {
      const finalHome = getActivePlayersAtMinute(
        homeXI,
        homeBench,
        result.substitutions ?? [],
        result.cards ?? [],
        "home",
        120,
        result.injuries ?? [],
      );
      const finalAway = getActivePlayersAtMinute(
        awayXI,
        awayBench,
        result.substitutions ?? [],
        result.cards ?? [],
        "away",
        120,
        result.injuries ?? [],
      );
      const penResult = simulatePenaltyShootout(finalHome, finalAway, {
        injuries: result.injuries ?? [],
        homePenaltyTakerId: loadTactics(fixture.homeId).penaltyTakerId,
        awayPenaltyTakerId: loadTactics(fixture.awayId).penaltyTakerId,
      });
      result.penalties = {
        homeGoals: penResult.homeGoals,
        awayGoals: penResult.awayGoals,
        shootout: penResult.shootout,
      };
    }
  }

  return { fixture: { ...fixture, result }, homeXI, awayXI };
}

function applyEuropeanFastResult(
  save: SaveGame,
  simmed: Fixture,
  homeXI: Player[],
  awayXI: Player[],
  fixtureKeyOverride?: EuropeanFixtureKey | "uclFixtures",
): SaveGame {
  let next = save;
  const europeanCompetition = simmed.europeanCompetition ?? "ucl";
  // Europa League / Conference reuse the UCL engine through runEuropeanEngine().
  // During that temporary engine pass their fixtures live in `uclFixtures`,
  // even though their statistics and disciplinary state must keep their real
  // competition identity.  Allow the caller to override only the storage key.
  const fixtureKey =
    fixtureKeyOverride ??
    (europeanCompetition === "uel"
      ? "uelFixtures"
      : europeanCompetition === "uecl"
        ? "ueclFixtures"
        : "uclFixtures");
  const idx = (next as any)[fixtureKey]?.findIndex((x: Fixture) => x.id === simmed.id) ?? -1;
  if (idx < 0 || !simmed.result) return next;

  (next as any)[fixtureKey][idx] = simmed;
  const store = usePlayersStore.getState();
  const isUserFixture = simmed.homeId === save.myTeamId || simmed.awayId === save.myTeamId;
  const preMatchUserStats = isUserFixture ? { ...store.stats } : store.stats;
  const preMatchUserSuspensions = isUserFixture
    ? Object.fromEntries(
        Object.entries(save.suspensions ?? {}).map(([teamId, list]) => [
          teamId,
          (list ?? []).map((item) => ({ ...item })),
        ]),
      )
    : (save.suspensions ?? {});

  // Batch-friendly stat recording: unlike applyMatchToStats, this does not
  // resolve both lineups a second time for the same fixture.
  recordFakeMatchStats(
    store,
    homeXI,
    awayXI,
    simmed.result,
    simmed.matchday,
    europeanCompetition,
    simmed.date,
    simmed.id,
    next,
  );

  next.currentMatchday = { ...next.currentMatchday };
  next = consumeSuspensionsForFixture(next, [simmed.homeId, simmed.awayId], europeanCompetition);
  if (simmed.result.cards?.length) {
    next = processRedCards(
      next,
      simmed.result.cards,
      simmed.homeId,
      simmed.awayId,
      europeanCompetition,
    );
    for (const card of simmed.result.cards) {
      if (card.cardType !== "yellow") continue;
      const p = store.getSimPlayer(card.playerId);
      if (p) {
        next = processAccumulatedYellowSuspension(
          next,
          card.playerId,
          p.teamId,
          europeanCompetition,
        );
      }
    }
  }

  if (
    (simmed.homeId === save.myTeamId || simmed.awayId === save.myTeamId) &&
    !simmed.result.satisfactionApplied
  ) {
    next = applyUserMatchPlayerSystems(next, simmed, preMatchUserStats, preMatchUserSuspensions);
  }

  next = applyUCLMatchAftermath(next, simmed.homeId, simmed.awayId);

  if (next.ucl && isUCLLeaguePhaseFixture(simmed.round)) {
    next.ucl.table = applyUCLTableResult(
      next.ucl.table,
      simmed.homeId,
      simmed.awayId,
      simmed.result.homeGoals,
      simmed.result.awayGoals,
    );
  }

  return next;
}

/** Simulate UCL fixtures on a calendar day that do not involve the user's team. */
export function simulateBackgroundUCLDay(
  save: SaveGame,
  dayOffset: number,
  userTeamId: string,
): SaveGame {
  const dayFixtures = (save.uclFixtures ?? []).filter((f) => f.matchday === dayOffset && !f.result);
  const aiFixtures = dayFixtures.filter(
    (f) =>
      f.homeId !== userTeamId &&
      f.awayId !== userTeamId &&
      isRealTeamId(f.homeId) &&
      isRealTeamId(f.awayId),
  );
  if (aiFixtures.length === 0) return save;

  const userParticipating = aiFixtures.some((f) =>
    isUserParticipatingInUCLPhase(save, userTeamId, f.round || ""),
  );
  if (userParticipating) return save;

  return withPlayerStatsBatch(() => {
    let next = createFastMutationSnapshot(save);
    next.uclFixtures = [...(save.uclFixtures ?? [])];

    for (const f of aiFixtures) {
      const sim = simulateEuropeanFixtureFast(next, f);
      next = applyEuropeanFastResult(next, sim.fixture, sim.homeXI, sim.awayXI);
    }

    return next;
  });
}

/** Simulate UCL AI fixtures on a calendar day where user is participating (called on "return to season"). */
export function simulateUserPhaseUCLDay(
  save: SaveGame,
  dayOffset: number,
  userTeamId: string,
  fixtureKeyOverride?: EuropeanFixtureKey | "uclFixtures",
): SaveGame {
  const dayFixtures = (save.uclFixtures ?? []).filter((f) => f.matchday === dayOffset && !f.result);
  const aiFixtures = dayFixtures.filter(
    (f) =>
      f.homeId !== userTeamId &&
      f.awayId !== userTeamId &&
      isRealTeamId(f.homeId) &&
      isRealTeamId(f.awayId),
  );
  if (aiFixtures.length === 0) return save;

  const userParticipating = aiFixtures.some((f) =>
    isUserParticipatingInUCLPhase(save, userTeamId, f.round || ""),
  );
  if (!userParticipating) return save;

  return withPlayerStatsBatch(() => {
    let next = createFastMutationSnapshot(save);
    next.uclFixtures = [...(save.uclFixtures ?? [])];

    for (const f of aiFixtures) {
      const sim = simulateEuropeanFixtureFast(next, f);
      next = applyEuropeanFastResult(next, sim.fixture, sim.homeXI, sim.awayXI, fixtureKeyOverride);
    }

    return next;
  });
}

function allPlayoffTiesComplete(fixtures: Fixture[]): boolean {
  for (let i = 0; i < 8; i++) {
    const leg1 = fixtures.find((f) => f.id === `ucl-playoff-${i}-leg1`);
    const leg2 = fixtures.find((f) => f.id === `ucl-playoff-${i}-leg2`);
    if (!leg1?.result || !leg2?.result) return false;
  }
  return true;
}

function allKnockoutLeg2Complete(fixtures: Fixture[], prefix: string, count: number): boolean {
  for (let i = 0; i < count; i++) {
    const leg2 = fixtures.find((f) => f.id === `ucl-${prefix}-${i}-leg2`);
    if (!leg2?.result) return false;
  }
  return true;
}

/** Simulate all unplayed UCL AI fixtures from league phase through the given calendar offset. */
export function simulatePendingUCLThroughDay(
  save: SaveGame,
  throughOffset: number,
  userTeamId: string,
): SaveGame {
  const pendingMatchdays = new Set(
    (save.uclFixtures ?? [])
      .filter((f) => !f.result && f.matchday <= throughOffset)
      .map((f) => f.matchday),
  );

  if (pendingMatchdays.size === 0) return save;

  return withPlayerStatsBatch(() => {
    let next = save;
    const ordered = [...pendingMatchdays].sort((a, b) => a - b);
    for (const md of ordered) {
      next = simulateBackgroundUCLDay(next, md, userTeamId);
    }
    return processUCLKnockoutProgress(next, throughOffset);
  });
}

/** Wire winners into the bracket and advance UCL phase after results exist. */
export function processUCLKnockoutProgress(save: SaveGame, throughOffset: number): SaveGame {
  const next: SaveGame = createFastMutationSnapshot(save);
  const calendar = uclCalendarForSeason(getSeasonStartYear(save.season));
  if (!next.ucl || !next.uclFixtures) return save;

  // Old careers may not have the inherited-seed map yet. Rebuild its base
  // from the frozen league-phase table (or the still-final table in legacy
  // saves), then preserve any priority already inherited in this edition.
  const frozenTable =
    Array.isArray(next.ucl.leaguePhaseTable) && next.ucl.leaguePhaseTable.length > 0
      ? next.ucl.leaguePhaseTable
      : next.ucl.table;
  let seedRanks = {
    ...buildKnockoutSeedRanks(sortUCLTable(frozenTable ?? []).map((entry) => entry.teamId)),
    ...(next.ucl.knockoutSeedRanks ?? {}),
  };
  next.ucl.knockoutSeedRanks = seedRanks;

  // Only fixture object fields (homeId/awayId) are rewritten here; clone the
  // small European fixture list without deep-cloning the whole career.
  next.uclFixtures = next.uclFixtures.map((fixture) => ({ ...fixture }));
  let fixtures = next.uclFixtures;

  const inheritEliminatedPriority = (winnerId: string | null | undefined, leg2: Fixture) => {
    if (!winnerId) return;
    const loserId = winnerId === leg2.homeId ? leg2.awayId : leg2.homeId;
    if (!loserId) return;
    seedRanks = inheritKnockoutSeedRank(seedRanks, winnerId, loserId);
    next.ucl!.knockoutSeedRanks = seedRanks;
  };

  const orientFutureTie = (
    round: "qf" | "sf",
    index: number,
    firstPathWinner: string | null | undefined,
    secondPathWinner: string | null | undefined,
  ) => {
    if (
      !firstPathWinner ||
      !secondPathWinner ||
      !isRealTeamId(firstPathWinner) ||
      !isRealTeamId(secondPathWinner)
    )
      return;
    const orientation = orientTwoLegTieBySeed(firstPathWinner, secondPathWinner, seedRanks);
    const leg1 = next.uclFixtures!.find((fixture) => fixture.id === `ucl-${round}-${index}-leg1`);
    const leg2 = next.uclFixtures!.find((fixture) => fixture.id === `ucl-${round}-${index}-leg2`);

    // Venue order is changed only before either leg has been played. This
    // keeps old saves internally consistent: changing only Leg 2 after Leg 1
    // would break the home/away aggregate calculation for that tie.
    if (leg1 && leg2 && !leg1.result && !leg2.result) {
      leg1.homeId = orientation.leg1HomeId;
      leg1.awayId = orientation.leg1AwayId;
      leg2.homeId = orientation.leg2HomeId;
      leg2.awayId = orientation.leg2AwayId;
    }
  };

  if (throughOffset >= calendar.playoffLeg2 && allPlayoffTiesComplete(fixtures)) {
    next.ucl.bracket = updateBracketWithWinners(next.ucl.bracket, fixtures, "playoff");
    for (let i = 0; i < 8; i++) {
      const leg1 = fixtures.find((f) => f.id === `ucl-playoff-${i}-leg1`);
      const leg2 = fixtures.find((f) => f.id === `ucl-playoff-${i}-leg2`);
      if (!leg1?.result || !leg2?.result) continue;
      const winner = getAggregateWinner(leg1, leg2);
      const winnerId =
        winner === "extra" ? null : winner === "leg2Home" ? leg2.homeId : leg2.awayId;
      inheritEliminatedPriority(winnerId, leg2);
      if (winnerId) {
        next.uclFixtures = propagatePlayoffWinnerToR16Fixtures(next.uclFixtures, i, winnerId);
        grantUCLPrizeOnce(next, `advanceR16-${winnerId}`, winnerId, "advanceR16");
      }
    }
    // Los 8 primeros de la fase liga entran directos a octavos y cobran
    // el mismo premio de octavos que los ganadores del playoff (UEFA lo
    // paga al cerrarse el playoff). Antes solo lo cobraban los del
    // playoff. El ledger impide duplicarlo y, en una partida antigua
    // que ya pasó el playoff sin cobrarlo, entra al siguiente avance.
    const topEight = sortUCLTable(frozenTable ?? []).slice(0, 8);
    if (topEight.length === 8 && topEight.every((entry) => Number(entry.played) > 0)) {
      for (const entry of topEight) {
        grantUCLPrizeOnce(next, `advanceR16-${entry.teamId}`, entry.teamId, "advanceR16");
      }
    }
    fixtures = next.uclFixtures;
    if (next.ucl.phase === "playoff") {
      next.ucl.phase = "r16";
    }
  }

  if (throughOffset >= calendar.r16Leg2 && allKnockoutLeg2Complete(fixtures, "r16", 8)) {
    next.ucl.bracket = updateBracketWithWinners(next.ucl.bracket, fixtures, "r16");
    const r16Winners: Array<string | null> = [];
    for (let i = 0; i < 8; i++) {
      const leg1 = fixtures.find((f) => f.id === `ucl-r16-${i}-leg1`);
      const leg2 = fixtures.find((f) => f.id === `ucl-r16-${i}-leg2`);
      if (!leg1?.result || !leg2?.result) {
        r16Winners.push(null);
        continue;
      }
      const winner = getAggregateWinner(leg1, leg2);
      const winnerId =
        winner === "extra" ? null : winner === "leg2Home" ? leg2.homeId : leg2.awayId;
      r16Winners.push(winnerId ?? null);
      inheritEliminatedPriority(winnerId, leg2);
      if (winnerId)
        grantUCLPrizeOnce(next, `advanceQF-${winnerId}`, winnerId, "advanceQF");
    }

    // Fixed tree pairing remains unchanged; only the venues are selected by
    // the best inherited league-phase priority in each quarter-final.
    for (let i = 0; i < 4; i++) {
      const firstPathWinner = r16Winners[i * 2];
      const secondPathWinner = r16Winners[i * 2 + 1];
      const qfSlot = next.ucl.bracket.find((slot) => slot.id === `QF-${i + 1}`);
      if (qfSlot && firstPathWinner && secondPathWinner) {
        qfSlot.homeId = firstPathWinner;
        qfSlot.awayId = secondPathWinner;
      }
      orientFutureTie("qf", i, firstPathWinner, secondPathWinner);
    }

    if (["playoff", "r16"].includes(next.ucl.phase)) {
      next.ucl.phase = "qf";
    }
  }

  if (throughOffset >= calendar.qfLeg2 && allKnockoutLeg2Complete(fixtures, "qf", 4)) {
    next.ucl.bracket = updateBracketWithWinners(next.ucl.bracket, fixtures, "qf");
    const qfWinners: Array<string | null> = [];
    for (let i = 0; i < 4; i++) {
      const leg1 = fixtures.find((f) => f.id === `ucl-qf-${i}-leg1`);
      const leg2 = fixtures.find((f) => f.id === `ucl-qf-${i}-leg2`);
      if (!leg1?.result || !leg2?.result) {
        qfWinners.push(null);
        continue;
      }
      const winner = getAggregateWinner(leg1, leg2);
      const winnerId =
        winner === "extra" ? null : winner === "leg2Home" ? leg2.homeId : leg2.awayId;
      qfWinners.push(winnerId ?? null);
      inheritEliminatedPriority(winnerId, leg2);
      if (winnerId)
        grantUCLPrizeOnce(next, `advanceSF-${winnerId}`, winnerId, "advanceSF");
    }

    // The two semi-final pairings follow the fixed bracket paths, while the
    // team with the strongest inherited seed hosts the return leg.
    for (let i = 0; i < 2; i++) {
      const firstPathWinner = qfWinners[i * 2];
      const secondPathWinner = qfWinners[i * 2 + 1];
      const sfSlot = next.ucl.bracket.find((slot) => slot.id === `SF-${i + 1}`);
      if (sfSlot && firstPathWinner && secondPathWinner) {
        sfSlot.homeId = firstPathWinner;
        sfSlot.awayId = secondPathWinner;
      }
      orientFutureTie("sf", i, firstPathWinner, secondPathWinner);
    }

    if (["playoff", "r16", "qf"].includes(next.ucl.phase)) {
      next.ucl.phase = "sf";
    }
  }

  if (throughOffset >= calendar.sfLeg2 && allKnockoutLeg2Complete(fixtures, "sf", 2)) {
    next.ucl.bracket = updateBracketWithWinners(next.ucl.bracket, fixtures, "sf");
    for (let i = 0; i < 2; i++) {
      const leg1 = fixtures.find((f) => f.id === `ucl-sf-${i}-leg1`);
      const leg2 = fixtures.find((f) => f.id === `ucl-sf-${i}-leg2`);
      if (!leg1?.result || !leg2?.result) continue;
      const winner = getAggregateWinner(leg1, leg2);
      const winnerId =
        winner === "extra" ? null : winner === "leg2Home" ? leg2.homeId : leg2.awayId;
      inheritEliminatedPriority(winnerId, leg2);
      const finalFixture = next.uclFixtures.find((f) => f.id === "ucl-final");
      if (finalFixture && winnerId) {
        if (i === 0) finalFixture.homeId = winnerId;
        else finalFixture.awayId = winnerId;
      }
      if (winnerId) grantUCLPrizeOnce(next, `finalist-${winnerId}`, winnerId, "finalist");
    }
    if (["playoff", "r16", "qf", "sf"].includes(next.ucl.phase)) {
      next.ucl.phase = "final";
    }
  }

  next.ucl.knockoutSeedRanks = seedRanks;
  const final = next.uclFixtures.find((f) => f.id === "ucl-final");
  if (throughOffset >= calendar.final && final?.result) {
    // Campeón con prórroga y tanda: un empate en los 90' no corona al
    // local por defecto, y una final en vivo empatada sin resolver no
    // corona a nadie todavía.
    const finalHome =
      final.result.homeGoals + Number((final.result as any).extraTime?.homeGoals ?? 0);
    const finalAway =
      final.result.awayGoals + Number((final.result as any).extraTime?.awayGoals ?? 0);
    const finalPens = (final.result as any).penalties;
    const champion =
      finalHome !== finalAway
        ? finalHome > finalAway
          ? final.homeId
          : final.awayId
        : finalPens
          ? finalPens.homeGoals > finalPens.awayGoals
            ? final.homeId
            : final.awayId
          : null;
    if (champion) {
      next.ucl.phase = "done";
      next.uclChampion = champion;
    }
    if (champion && next.uclChampion) {
      // Extra de campeón sobre el premio de finalista ya otorgado al
      // cerrar las semifinales (no un segundo premio completo).
      grantUCLPrizeOnce(
        next,
        `champion-${next.uclChampion}`,
        next.uclChampion,
        "champion",
      );
    }

    // La progresión y el reinicio de temporada ya no dependen de que la final
    // de Champions se procese primero. Los aplica `advanceToNextSeason()` una
    // sola vez después de archivar todas las competiciones.
  }

  return next;
}

// ============================================================
// EUROPEAN COMPETITIONS — UEL / UECL
// Reuses the Champions League Swiss/bracket engine with isolated state.
// ============================================================

type EuropeanFixtureKey = "uelFixtures" | "ueclFixtures";

type EuropeanFixtureId = "uel" | "uecl";

function europeanFixtureKey(comp: EuropeanStateKey): EuropeanFixtureKey {
  return comp === "uel" ? "uelFixtures" : "ueclFixtures";
}

function europeanIdPrefix(comp: EuropeanStateKey): string {
  return `${comp}-`;
}

function mapEuropeanFixtureId(id: string, comp: EuropeanStateKey, toUcl: boolean): string {
  const prefix = europeanIdPrefix(comp);
  if (toUcl) return id.startsWith(prefix) ? `ucl-${id.slice(prefix.length)}` : id;
  return id.startsWith("ucl-") ? `${comp}-${id.slice(4)}` : id;
}

function shiftEuropeanState(state: any, delta: number): any {
  if (!state) return state;
  return {
    ...state,
    participants: [...(state.participants ?? [])],
    table: (state.table ?? []).map((e: any) => ({ ...e })),
    leaguePhaseTable: state.leaguePhaseTable
      ? state.leaguePhaseTable.map((e: any) => ({ ...e }))
      : state.leaguePhaseTable,
    knockoutSeedRanks: state.knockoutSeedRanks
      ? { ...state.knockoutSeedRanks }
      : state.knockoutSeedRanks,
    drawState: state.drawState ? { ...state.drawState } : state.drawState,
    bracket: (state.bracket ?? []).map((slot: any) => ({
      ...slot,
      legOneMatchday:
        slot.legOneMatchday == null ? slot.legOneMatchday : slot.legOneMatchday + delta,
      legTwoMatchday:
        slot.legTwoMatchday == null ? slot.legTwoMatchday : slot.legTwoMatchday + delta,
    })),
  };
}

function toEuropeanEngineSave(save: SaveGame, comp: EuropeanStateKey): SaveGame {
  const key = europeanFixtureKey(comp);
  const targetFixtures = Array.isArray((save as any)[key]) ? (save as any)[key] : [];
  const mappedFixtures = targetFixtures.map((f: any) => ({
    ...f,
    id: mapEuropeanFixtureId(f.id, comp, true),
    matchday: typeof f.matchday === "number" ? f.matchday - 1 : f.matchday,
    europeanCompetition: comp,
  }));
  const targetLedger = Array.isArray((save as any)[`${comp}PrizesAwarded`])
    ? [...(save as any)[`${comp}PrizesAwarded`]]
    : [];
  const progressionKey = `seasonEndProgression-${save.season}`;
  const globalProgressionDone = [
    save.uclPrizesAwarded,
    save.uelPrizesAwarded,
    save.ueclPrizesAwarded,
  ].some((ledger: unknown) => Array.isArray(ledger) && ledger.includes(progressionKey));
  if (globalProgressionDone && !targetLedger.includes(progressionKey)) {
    targetLedger.push(progressionKey);
  }
  return {
    ...save,
    uclFixtures: mappedFixtures,
    ucl: shiftEuropeanState((save as any)[comp], -1),
    uclChampion: (save as any)[`${comp}Champion`] ?? null,
    uclPrizesAwarded: targetLedger,
  } as SaveGame;
}

function fromEuropeanEngineSave(save: SaveGame, comp: EuropeanStateKey): SaveGame {
  const key = europeanFixtureKey(comp);
  const mappedFixtures = (save.uclFixtures ?? []).map((f: any) => {
    const mappedMatchday = typeof f.matchday === "number" ? f.matchday + 1 : f.matchday;
    const mapped = {
      ...f,
      id: mapEuropeanFixtureId(f.id, comp, false),
      matchday: mappedMatchday,
      europeanCompetition: comp,
    };
    const dateIso = getEuropeanFixtureDateIso(mapped, comp, getSeasonStartYear(save.season));
    return dateIso ? { ...mapped, date: dateIso } : mapped;
  });
  const next = {
    ...save,
    [key]: mappedFixtures,
    [`${comp}Champion`]: save.uclChampion ?? null,
    [`${comp}PrizesAwarded`]: Array.isArray(save.uclPrizesAwarded)
      ? [...save.uclPrizesAwarded]
      : [],
    [comp]: shiftEuropeanState(save.ucl, +1),
  } as SaveGame;
  // Restore Champions fields from the caller's original object is done by the public
  // wrappers below; their temporary engine save never escapes this function.
  return next;
}

function initializeEuropeanState(save: SaveGame, comp: EuropeanStateKey): SaveGame {
  const existing = (save as any)[comp];
  const participants = getEuropeanParticipantsForSave(save, comp);
  if (existing) {
    const currentParticipants = Array.isArray(existing.participants)
      ? (existing.participants as string[])
      : [];
    const sameParticipants =
      currentParticipants.length === participants.length &&
      new Set(currentParticipants).size === currentParticipants.length &&
      currentParticipants.every((teamId) => participants.includes(teamId));
    if (sameParticipants) return save;

    // Migration segura de una clasificación antigua: solo se reordena una
    // competición antes de disputarse partidos. Nunca se reescriben resultados
    // ni eliminatorias que ya hayan comenzado.
    const fixtureKey = europeanFixtureKey(comp);
    const fixtures = Array.isArray((save as any)[fixtureKey])
      ? ((save as any)[fixtureKey] as any[])
      : [];
    const stateTable = Array.isArray(existing.leaguePhaseTable)
      ? existing.leaguePhaseTable
      : existing.table;
    const alreadyPlayed =
      fixtures.some(
        (fixture) =>
          fixture?.result &&
          Number.isFinite(Number(fixture.result.homeGoals)) &&
          Number.isFinite(Number(fixture.result.awayGoals)),
      ) ||
      (Array.isArray(stateTable) && stateTable.some((row: any) => Number(row.played) > 0));
    if (alreadyPlayed) return save;

    return {
      ...save,
      [comp]: {
        ...existing,
        phase: "league",
        participants: [...participants],
        table: participants.map((teamId) => emptyTableEntry(teamId)),
        drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
        leaguePhaseTable: null,
        bracket: [],
      },
      [fixtureKey]: [],
    } as SaveGame;
  }
  return {
    ...save,
    [comp]: {
      phase: "league",
      seasonNumber: Number((save.season ?? "2026").slice(0, 4)) - 2025,
      participants: [...participants],
      table: participants.map((teamId) => emptyTableEntry(teamId)),
      drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
      leaguePhaseTable: null,
      bracket: [],
    },
    [europeanFixtureKey(comp)]: Array.isArray((save as any)[europeanFixtureKey(comp)])
      ? (save as any)[europeanFixtureKey(comp)]
      : [],
  } as SaveGame;
}

export function initializeEuropeanCompetition(save: SaveGame, comp: EuropeanStateKey): SaveGame {
  return initializeEuropeanState(save, comp);
}

/** Initializes the Champions state from this career's merit-based qualification. */
export function initializeChampionsCompetition(save: SaveGame): SaveGame {
  if (save.ucl) return save;
  const participants = getEuropeanParticipantsForSave(save, "ucl");
  return {
    ...save,
    ucl: {
      phase: "league",
      seasonNumber: getSeasonStartYear(save.season) - 2025,
      participants: [...participants],
      table: participants.map((teamId) => emptyTableEntry(teamId)),
      drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
      leaguePhaseTable: null,
      bracket: [],
    },
    uclFixtures: [],
    uclChampion: null,
  } as SaveGame;
}

function runEuropeanEngine(
  save: SaveGame,
  comp: EuropeanStateKey,
  fn: (engineSave: SaveGame) => SaveGame,
): SaveGame {
  const initialized = initializeEuropeanState(save, comp);
  const engine = toEuropeanEngineSave(initialized, comp);
  const result = fn(engine);
  const restored = fromEuropeanEngineSave(result, comp);
  return {
    ...save,
    ...restored,
    // Never leak the temporary mapped Champions state/fixtures into the real UCL.
    uclFixtures: save.uclFixtures,
    ucl: save.ucl,
    uclChampion: save.uclChampion,
    uclPrizesAwarded: save.uclPrizesAwarded,
    // Keep target copies only.
    [europeanFixtureKey(comp)]: restored[europeanFixtureKey(comp)],
    [comp]: restored[comp],
    [`${comp}Champion`]: restored[`${comp}Champion`],
  } as SaveGame;
}

function europeanPreDraw(
  save: SaveGame,
  comp: EuropeanStateKey,
  preCalculatedDraw?: {
    assignments: Map<string, Opponent[]>;
    matrix: boolean[][];
    teamIndex: Map<string, number>;
  },
): SaveGame {
  // Misma guarda de cronología que Champions, sobre el save real: sin
  // previas cerradas no hay sorteo; con previas jugadas se aplican las
  // plazas finales antes de sortear.
  if (!isEuropeanQualifyingComplete(save as never, comp)) {
    console.warn(
      `[cronologia-sorteos] Sorteo de fase liga ${comp} pospuesto: rondas clasificatorias sin cerrar.`,
    );
    return save;
  }
  const ready =
    save.faseL && !save.faseL.qualifyingFinalized
      ? applyEuropeanQualifyingResults(save)
      : save;
  return runEuropeanEngine(ready, comp, (engine) =>
    applyUCLLeagueDraw(engine, preCalculatedDraw, comp),
  );
}

export function applyEuropeanLeagueDraw(
  save: SaveGame,
  comp: EuropeanStateKey,
  preCalculatedDraw?: {
    assignments: Map<string, Opponent[]>;
    matrix: boolean[][];
    teamIndex: Map<string, number>;
  },
): SaveGame {
  return europeanPreDraw(save, comp, preCalculatedDraw);
}

export function applyEuropeanPlayoffDraw(save: SaveGame, comp: EuropeanStateKey): SaveGame {
  return runEuropeanEngine(save, comp, (engine) => applyUCLPlayoffDraw(engine));
}

export function applyEuropeanKnockoutDraw(save: SaveGame, comp: EuropeanStateKey): SaveGame {
  return runEuropeanEngine(save, comp, (engine) => applyUCLKnockoutDraw(engine));
}

export function simulateEuropeanLeagueMatchday(
  save: SaveGame,
  comp: EuropeanStateKey,
  matchday: number,
): SaveGame {
  return runEuropeanEngine(save, comp, (engine) => simulateUCLLeagueMatchday(engine, matchday - 1));
}

export function simulateEuropeanKnockoutMatchday(
  save: SaveGame,
  comp: EuropeanStateKey,
  matchday: number,
): SaveGame {
  return runEuropeanEngine(save, comp, (engine) =>
    simulateUCLKnockoutMatchday(engine, matchday - 1),
  );
}

export function simulateEuropeanUserPhaseDay(
  save: SaveGame,
  comp: EuropeanStateKey,
  dayOffset: number,
  userTeamId: string,
): SaveGame {
  return runEuropeanEngine(save, comp, (engine) =>
    simulateUserPhaseUCLDay(engine, dayOffset - 1, userTeamId, "uclFixtures"),
  );
}

function simulateAllEuropeanAIThroughDay(
  save: SaveGame,
  throughOffset: number,
  userTeamId: string,
): SaveGame {
  const pendingMatchdays = new Set(
    (save.uclFixtures ?? [])
      .filter((f) => !f.result && typeof f.matchday === "number" && f.matchday <= throughOffset)
      .map((f) => f.matchday),
  );

  if (pendingMatchdays.size === 0) return save;

  return withPlayerStatsBatch(() => {
    let next = createFastMutationSnapshot(save);
    next.uclFixtures = [...(save.uclFixtures ?? [])];

    const ordered = [...pendingMatchdays].sort((a, b) => a - b);
    for (const md of ordered) {
      const dayFixtures = next.uclFixtures.filter((f) => f.matchday === md && !f.result);
      const aiFixtures = dayFixtures.filter(
        (f) =>
          f.homeId !== userTeamId &&
          f.awayId !== userTeamId &&
          isRealTeamId(f.homeId) &&
          isRealTeamId(f.awayId),
      );

      for (const f of aiFixtures) {
        const sim = simulateEuropeanFixtureFast(next, f);
        next = applyEuropeanFastResult(next, sim.fixture, sim.homeXI, sim.awayXI, "uclFixtures");
      }
    }

    return next;
  });
}

function europeanTeamIsUserParticipant(
  save: SaveGame,
  comp: EuropeanStateKey,
  userTeamId: string,
): boolean {
  const participants = (save as any)[comp]?.participants;
  return Array.isArray(participants) && participants.length > 0
    ? participants.includes(userTeamId)
    : getEuropeanParticipantsForSave(save, comp).includes(userTeamId);
}

type ProgressTuple = Array<string | number | boolean | null | undefined>;

function europeanFixtureProgressSnapshot(fixtures: any): ProgressTuple[] {
  if (!Array.isArray(fixtures)) return [];
  return fixtures.map((fixture: any) => {
    const result = fixture?.result;
    const extraTime = result?.extraTime;
    const penalties = result?.penalties;
    return [
      fixture?.id,
      fixture?.round,
      fixture?.homeId,
      fixture?.awayId,
      fixture?.matchday,
      result ? 1 : 0,
      result?.homeGoals,
      result?.awayGoals,
      extraTime?.homeGoals,
      extraTime?.awayGoals,
      penalties?.homeGoals,
      penalties?.awayGoals,
    ];
  });
}

function sameProgressSnapshot(a: ProgressTuple[], b: ProgressTuple[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].length !== b[i].length) return false;
    for (let j = 0; j < a[i].length; j++) if (a[i][j] !== b[i][j]) return false;
  }
  return true;
}

function europeanBracketProgressSnapshot(stateOrBracket: any): ProgressTuple[] {
  const state = Array.isArray(stateOrBracket) ? null : stateOrBracket;
  const bracket = Array.isArray(stateOrBracket) ? stateOrBracket : stateOrBracket?.bracket;
  const slots = Array.isArray(bracket)
    ? bracket.map(
        (slot: any) =>
          [
            slot?.id,
            slot?.round,
            slot?.homeId,
            slot?.awayId,
            slot?.legOneMatchday,
            slot?.legTwoMatchday,
            slot?.isFinal,
          ] as ProgressTuple,
      )
    : [];
  const ranks =
    state?.knockoutSeedRanks && typeof state.knockoutSeedRanks === "object"
      ? Object.entries(state.knockoutSeedRanks)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([teamId, rank]) => ["seed", teamId, rank] as ProgressTuple)
      : [];
  return [...slots, ...ranks];
}

/**
 * Synchronise one Europa/Conference competition up to a calendar offset.
 *
 * Important distinction:
 * - if the user's club participates in the competition, draw notifications are
 *   left to the calendar/modal flow;
 * - if it is an AI-only competition, draws are executed automatically so the
 *   competition can never get stuck waiting for a UI event that the manager is
 *   not expected to see.
 *
 * The loop is intentionally idempotent and runs several passes because a pass
 * can complete a playoff, which unlocks R16 fixtures that in turn need to be
 * simulated before the next bracket progression can be calculated.
 */
/**
 * Guarda europea (salto largo): entre jornada y jornada no hay nada que
 * sincronizar, pero el bucle de pasadas (con snapshots de progreso) corría
 * a diario. Si no cambió el número de resultados/fixtures y aún no llega
 * ni el próximo partido ni el próximo sorteo pendiente, se devuelve tal
 * cual. La primera llamada de cada estado siempre es completa.
 */
const europeanSyncGuard = new Map<
  string,
  { played: number; fixtures: number; validUntilOffset: number }
>();

export function simulatePendingEuropeanThroughDay(
  save: SaveGame,
  comp: EuropeanStateKey,
  throughOffset: number,
  userTeamId: string,
): SaveGame {
  const calendar = europeanCalendar(getSeasonStartYear(save.season));
  const guardKey = `${save.season}|${comp}|${userTeamId}`;
  const guardFixtures = ((save as any)[europeanFixtureKey(comp)] ?? []) as Fixture[];
  const guardState = (save as any)[comp];
  if (guardState?.drawState) {
    let played = 0;
    let nextPending = Infinity;
    for (const fixture of guardFixtures) {
      if (fixture.result) played += 1;
      else if (typeof fixture.matchday === "number" && fixture.matchday < nextPending)
        nextPending = fixture.matchday;
    }
    const drawState = guardState.drawState;
    const nextDraw = !drawState.leagueDone
      ? calendar.leagueDraw
      : !drawState.playoffDone
        ? calendar.playoffDraw
        : !drawState.knockoutDone
          ? calendar.knockoutDraw
          : Infinity;
    const validUntilOffset = Math.min(nextPending, nextDraw);
    const guard = europeanSyncGuard.get(guardKey);
    if (
      guard &&
      guard.played === played &&
      guard.fixtures === guardFixtures.length &&
      throughOffset < guard.validUntilOffset &&
      throughOffset < validUntilOffset
    ) {
      return save;
    }
    europeanSyncGuard.set(guardKey, {
      played,
      fixtures: guardFixtures.length,
      validUntilOffset,
    });
  }
  let next = initializeEuropeanState(save, comp);
  const aiOnly = !europeanTeamIsUserParticipant(next, comp, userTeamId);

  const hasPendingAtOrBefore = (state: SaveGame) => {
    const fixtures = ((state as any)[europeanFixtureKey(comp)] ?? []) as Fixture[];
    return fixtures.some(
      (f) => !f.result && typeof f.matchday === "number" && f.matchday <= throughOffset,
    );
  };

  const hasUnplayedLeagueFixtures = (state: SaveGame) => {
    const fixtures = ((state as any)[europeanFixtureKey(comp)] ?? []) as Fixture[];
    return fixtures.some((f) => f.round?.startsWith("Jornada") && !f.result);
  };

  // Several passes are intentional. Completing a playoff can wire the R16
  // opponents; completing R16 can wire QF opponents, etc. The next pass then
  // simulates the newly materialised fixtures up to the same date.
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    let state = (next as any)[comp];
    if (!state) break;
    if (
      !state.drawState ||
      typeof state.drawState !== "object" ||
      typeof state.drawState.leagueDone !== "boolean" ||
      typeof state.drawState.playoffDone !== "boolean" ||
      typeof state.drawState.knockoutDone !== "boolean"
    ) {
      const phase = state.phase ?? "league";
      const fixtureList = (next as any)[europeanFixtureKey(comp)] ?? [];
      const hasLeagueDraw =
        Array.isArray(fixtureList) && fixtureList.some((f: any) => f?.round?.startsWith("Jornada"));
      const previous =
        state.drawState && typeof state.drawState === "object" ? state.drawState : {};
      state = {
        ...state,
        drawState: {
          leagueDone: phase !== "league" || previous.leagueDone === true || hasLeagueDraw,
          playoffDone:
            ["playoff", "r16", "qf", "sf", "final", "done"].includes(phase) ||
            previous.playoffDone === true,
          knockoutDone:
            ["r16", "qf", "sf", "final", "done"].includes(phase) || previous.knockoutDone === true,
        },
      };
      (next as any)[comp] = state;
    }

    // AI-only competitions never depend on a modal opened by the manager.
    // Cronología: tampoco sortean con previas pendientes (save antiguo).
    if (
      aiOnly &&
      throughOffset >= calendar.leagueDraw &&
      !state.drawState.leagueDone &&
      isEuropeanQualifyingComplete(next as never, comp)
    ) {
      next = applyEuropeanLeagueDraw(next, comp);
      changed = true;
      state = (next as any)[comp];
    }

    if (
      state.drawState.leagueDone &&
      throughOffset >= calendar.leagueDay[0] &&
      hasPendingAtOrBefore(next)
    ) {
      const before = europeanFixtureProgressSnapshot((next as any)[europeanFixtureKey(comp)] ?? []);
      next = runEuropeanEngine(next, comp, (engine) =>
        simulateAllEuropeanAIThroughDay(engine, throughOffset - 1, userTeamId),
      );
      const after = europeanFixtureProgressSnapshot((next as any)[europeanFixtureKey(comp)] ?? []);
      if (!sameProgressSnapshot(before, after)) changed = true;
      state = (next as any)[comp];
    }

    // The shared UCL engine creates the complete knockout bracket when the
    // playoff draw is applied. Do not create it until the league phase has
    // actually produced its final table.
    if (
      aiOnly &&
      state.drawState.leagueDone &&
      !state.drawState.playoffDone &&
      throughOffset >= calendar.playoffDraw &&
      !hasUnplayedLeagueFixtures(next)
    ) {
      next = applyEuropeanPlayoffDraw(next, comp);
      changed = true;
      state = (next as any)[comp];
    }

    if (
      state.drawState.playoffDone &&
      throughOffset >= calendar.playoffLeg1 &&
      hasPendingAtOrBefore(next)
    ) {
      const before = europeanFixtureProgressSnapshot((next as any)[europeanFixtureKey(comp)] ?? []);
      next = runEuropeanEngine(next, comp, (engine) =>
        simulateAllEuropeanAIThroughDay(engine, throughOffset - 1, userTeamId),
      );
      const after = europeanFixtureProgressSnapshot((next as any)[europeanFixtureKey(comp)] ?? []);
      if (!sameProgressSnapshot(before, after)) changed = true;
      state = (next as any)[comp];
    }

    const beforeProgress = europeanBracketProgressSnapshot((next as any)[comp]);
    const beforePhase = (next as any)[comp]?.phase;
    next = processEuropeanKnockoutProgress(next, comp, throughOffset);
    if (
      !sameProgressSnapshot(beforeProgress, europeanBracketProgressSnapshot((next as any)[comp])) ||
      (next as any)[comp]?.phase !== beforePhase
    ) {
      changed = true;
    }
    state = (next as any)[comp];

    // `applyUCLPlayoffDraw` already sets knockoutDone because the full R16/QF/
    // SF/final bracket is built at that point. Keep the explicit state update
    // for compatibility with older saves where knockoutDone was left false.
    if (
      aiOnly &&
      state.drawState.playoffDone &&
      !state.drawState.knockoutDone &&
      throughOffset >= calendar.knockoutDraw
    ) {
      next = applyEuropeanKnockoutDraw(next, comp);
      changed = true;
      state = (next as any)[comp];
    }

    if (
      state.drawState.knockoutDone &&
      throughOffset >= calendar.r16Leg1 &&
      hasPendingAtOrBefore(next)
    ) {
      const before = europeanFixtureProgressSnapshot((next as any)[europeanFixtureKey(comp)] ?? []);
      next = runEuropeanEngine(next, comp, (engine) =>
        simulateAllEuropeanAIThroughDay(engine, throughOffset - 1, userTeamId),
      );
      const after = europeanFixtureProgressSnapshot((next as any)[europeanFixtureKey(comp)] ?? []);
      if (!sameProgressSnapshot(before, after)) changed = true;
    }

    const beforeLateProgress = europeanBracketProgressSnapshot((next as any)[comp]);
    const beforeLatePhase = (next as any)[comp]?.phase;
    next = processEuropeanKnockoutProgress(next, comp, throughOffset);
    if (
      !sameProgressSnapshot(
        beforeLateProgress,
        europeanBracketProgressSnapshot((next as any)[comp]),
      ) ||
      (next as any)[comp]?.phase !== beforeLatePhase
    ) {
      changed = true;
    }

    state = (next as any)[comp];
    const drawDue =
      aiOnly &&
      ((throughOffset >= calendar.leagueDraw &&
        !state?.drawState?.leagueDone &&
        isEuropeanQualifyingComplete(next as never, comp)) ||
        (throughOffset >= calendar.playoffDraw &&
          state?.drawState?.leagueDone &&
          !state?.drawState?.playoffDone) ||
        (throughOffset >= calendar.knockoutDraw &&
          state?.drawState?.playoffDone &&
          !state?.drawState?.knockoutDone));

    if (!hasPendingAtOrBefore(next) && !drawDue && !changed) break;
  }

  return next;
}

export function processEuropeanKnockoutProgress(
  save: SaveGame,
  comp: EuropeanStateKey,
  throughOffset: number,
): SaveGame {
  return runEuropeanEngine(save, comp, (engine) =>
    processUCLKnockoutProgress(engine, throughOffset - 1),
  );
}

/* ============================================================
 * COPA LIBERTADORES / COPA SUDAMERICANA
 * ============================================================ */

const SOUTH_AMERICAN_KEYS: SouthAmericanKey[] = ["libertadores", "sudamericana"];

/** Crea ambas competiciones si aún no existen en esta temporada. Idempotente. */
export function initializeSouthAmericanCompetitions(save: SaveGame): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  // En el rollover la clasificación ya viene calculada desde las tablas de la
  // temporada anterior: hay que respetarla, no recalcularla con la tabla a cero.
  const precomputed = save.southAmericanQualification;
  const participants =
    precomputed &&
    precomputed.seasonStartYear === seasonStartYear &&
    precomputed.libertadores.length === 32 &&
    precomputed.sudamericana.length === 32
      ? { libertadores: precomputed.libertadores, sudamericana: precomputed.sudamericana }
      : selectSouthAmericanParticipants(save as never, seasonStartYear);
  save.southAmericanQualification = { seasonStartYear, ...participants };
  for (const comp of SOUTH_AMERICAN_KEYS) {
    const state = save[comp];
    if (state && state.seasonStartYear === seasonStartYear && state.participants.length === 32)
      continue;
    const created = createSouthAmericanCompetition(comp, participants[comp], seasonStartYear);
    save[comp] = created.state;
    save[comp === "libertadores" ? "libertadoresFixtures" : "sudamericanaFixtures"] =
      created.fixtures;
    save[comp === "libertadores" ? "libertadoresChampion" : "sudamericanaChampion"] = null;
  }
  return save;
}

/**
 * ¿Ganó el usuario el partido a goles, contando la prórroga? Criterio
 * único de premio por victoria continental/Fase L (auditoría
 * 23-12-2026): el campeón ya se decidía con goles+prórroga, pero el
 * premio por victoria solo miraba los 90' y una final ganada en la
 * prórroga cobraba título sin victoria. Ganar en penaltis sin prórroga
 * sigue sin premio por victoria: la tanda no suma goles.
 */
function userWonFixtureOnGoals(fixture: Fixture, myTeamId: string): boolean {
  if (!fixture.result) return false;
  const result = fixture.result as {
    homeGoals?: number;
    awayGoals?: number;
    extraTime?: { homeGoals?: number; awayGoals?: number } | null;
  };
  const homeGoals = Number(result.homeGoals ?? 0) + Number(result.extraTime?.homeGoals ?? 0);
  const awayGoals = Number(result.awayGoals ?? 0) + Number(result.extraTime?.awayGoals ?? 0);
  return (
    (fixture.homeId === myTeamId && homeGoals > awayGoals) ||
    (fixture.awayId === myTeamId && awayGoals > homeGoals)
  );
}

export function grantSouthAmericanParticipation(save: SaveGame): SaveGame {
  if (!save?.myTeamId) return save;
  const seasonStartDate = `${getSeasonStartYear(save.season)}-07-01`;
  for (const comp of SOUTH_AMERICAN_KEYS) {
    const state = save[comp];
    if (!state?.participants.includes(save.myTeamId)) continue;
    const ledgerKey =
      comp === "libertadores" ? "libertadoresPrizesAwarded" : "sudamericanaPrizesAwarded";
    const ledger = Array.isArray(save[ledgerKey]) ? save[ledgerKey]! : [];
    if (ledger.includes("participation")) continue;
    save[ledgerKey] = [...ledger, "participation"];
    addToUserBudget(save, save.myTeamId, SOUTH_AMERICAN_PRIZES[comp].participation, {
      key: `${comp}:participation`,
      category: `Premio deportivo · ${southAmericanLeagueName(comp)}`,
      description: `El club ha recibido un premio por participar en la ${southAmericanLeagueName(comp)}.`,
      date: seasonStartDate,
    });
  }
  return save;
}

/**
 * Simula los partidos sudamericanos vencidos hasta la fecha dada, genera
 * eliminatorias y corona campeones. Premia al usuario por victoria y título.
 */

/**
 * ¿Hay algo que avanzar en una competición continental hasta esta fecha?
 * Sin partidos vencidos ni ronda completa esperando generación, el avance
 * diario era un escaneo completo (buildBusyDates recorría los ~15.000
 * partidos del save cada día del salto). Los premios se siguen escaneando
 * aparte: son baratos y su momento de cobro no cambia.
 */
function continentalAdvanceNeeded(
  fixtures: readonly Fixture[],
  throughDateIso: string,
  keepUserFixtureDate: string | undefined,
  myTeamId: string,
  champion: string | null | undefined,
): boolean {
  let allPlayed = fixtures.length > 0;
  for (const fixture of fixtures) {
    if (fixture.result) continue;
    allPlayed = false;
    if (!fixture.date || fixture.date > throughDateIso) continue;
    if (
      keepUserFixtureDate &&
      fixture.date === keepUserFixtureDate &&
      (fixture.homeId === myTeamId || fixture.awayId === myTeamId)
    )
      continue;
    return true;
  }
  return allPlayed && !champion;
}

function simulateSouthAmericanThroughDateImpl(
  save: SaveGame,
  throughDateIso: string,
  options: { keepUserFixtureDate?: string } = {},
): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  // Saves antiguos (sin campos sudamericanos): se inicializan en la temporada
  // en curso sin tocar su calendario doméstico.
  if (!save.libertadores || save.libertadores.seasonStartYear !== seasonStartYear) {
    initializeSouthAmericanCompetitions(save);
  }
  // Participación incondicional e idempotente (ledger): si el estado ya
  // existía porque se entró a la página continental antes de avanzar,
  // antes no se concedía nunca y el premio se perdía (auditoría
  // 23-12-2026). Cubre también saves heredados con el ledger vacío.
  grantSouthAmericanParticipation(save);
  for (const comp of SOUTH_AMERICAN_KEYS) {
    const state = save[comp];
    const fixturesKey = comp === "libertadores" ? "libertadoresFixtures" : "sudamericanaFixtures";
    const fixtures = save[fixturesKey] ?? [];
    if (!state) continue;
    const playedBefore = new Set(fixtures.filter((f) => f.result).map((f) => f.id));
    if (
      continentalAdvanceNeeded(
        fixtures,
        throughDateIso,
        options.keepUserFixtureDate,
        save.myTeamId,
        state.champion,
      )
    )
    advanceSouthAmerican(
      comp,
      state,
      fixtures,
      throughDateIso,
      save.myTeamId,
      (fixture) => {
        try {
          // simulateFixtureInline puede devolver el fixture sin resultado si
          // no hay dos onces legales: en ese caso, simulación determinista
          // para que la competición nunca se quede bloqueada.
          return (
            simulateFixtureInline(save, fixture, true).result ??
            simulateSouthAmericanFixture(fixture)
          );
        } catch {
          return simulateSouthAmericanFixture(fixture);
        }
      },
      options.keepUserFixtureDate,
    );
    save[fixturesKey] = fixtures;
    recordContinentalMatchStats(save, fixtures, playedBefore);
    // Premios al usuario por victorias nuevas y por el título.
    const ledgerKey =
      comp === "libertadores" ? "libertadoresPrizesAwarded" : "sudamericanaPrizesAwarded";
    const ledger = new Set(Array.isArray(save[ledgerKey]) ? save[ledgerKey]! : []);
    for (const f of fixtures) {
      if (!f.result) continue;
      const userWon = userWonFixtureOnGoals(f, save.myTeamId);
      const key = `win:${f.id}`;
      if (userWon && !ledger.has(key)) {
        ledger.add(key);
        addToUserBudget(save, save.myTeamId, SOUTH_AMERICAN_PRIZES[comp].win, {
          key: `${comp}:win:${f.id}`,
          category: `Premio deportivo · ${southAmericanLeagueName(comp)}`,
          description: `Premio por victoria en la ${southAmericanLeagueName(comp)}.`,
          date: f.date,
        });
      }
    }
    if (state.champion) {
      save[comp === "libertadores" ? "libertadoresChampion" : "sudamericanaChampion"] =
        state.champion;
      if (state.champion === save.myTeamId && !ledger.has("champion")) {
        ledger.add("champion");
        addToUserBudget(save, save.myTeamId, SOUTH_AMERICAN_PRIZES[comp].champion, {
          key: `${comp}:champion`,
          category: `Premio deportivo · ${southAmericanLeagueName(comp)}`,
          description: `¡Campeones de la ${southAmericanLeagueName(comp)}! Premio por el título.`,
        });
      }
    }
    save[ledgerKey] = [...ledger];
  }
  return save;
}

/**
 * Registra estadísticas individuales de partidos continentales recién jugados
 * (Libertadores/Sudamericana/AFC): goles, asistencias, PJ, porterías, MVP y
 * tarjetas en su cubo por competición. Si la simulación rápida no trae
 * goleadores, se asignan desde la plantilla de forma determinista.
 */
export function recordContinentalMatchStats(
  save: SaveGame,
  fixtures: Fixture[],
  playedBefore: Set<string>,
): void {
  const store = usePlayersStore.getState();
  for (const fixture of fixtures) {
    if (!fixture.result || playedBefore.has(fixture.id)) continue;
    const result: any = fixture.result;
    const events: any[] = Array.isArray(result.events) ? result.events : [];
    const needsScorers =
      events.some((e) => e && e.type !== "own_goal" && !e.scorerId) ||
      (events.length === 0 && (result.homeGoals > 0 || result.awayGoals > 0));
    if (needsScorers) {
      const pick = (teamId: string, seed: string, excludeId?: string) => {
        const squad = (store.getSimSquad(teamId) ?? [])
          .filter((pl: any) => pl.id !== excludeId && !(pl.positions ?? []).includes("GK"))
          .sort((a: any, b: any) => (b.ovr ?? 70) - (a.ovr ?? 70))
          .slice(0, 14);
        if (!squad.length) return null;
        const weights = squad.map((pl: any) => {
          const pos = pl.positions ?? [];
          const base = pos.some((x: string) => ["ST", "CF"].includes(x))
            ? 5
            : pos.some((x: string) => ["LW", "RW", "CAM", "LF", "RF"].includes(x))
              ? 3.5
              : pos.some((x: string) => ["CM", "LM", "RM", "CDM"].includes(x))
                ? 1.8
                : 0.65;
          return base * Math.max(0.4, ((pl.ovr ?? 70) - 55) / 30);
        });
        const total = weights.reduce((a, b) => a + b, 0);
        let roll = seeded01(seed) * total;
        for (let i = 0; i < squad.length; i++) {
          roll -= weights[i];
          if (roll <= 0) return squad[i];
        }
        return squad[squad.length - 1];
      };
      const ensure = (team: "home" | "away", count: number) => {
        const teamId = team === "home" ? fixture.homeId : fixture.awayId;
        const existing = events.filter((e) => e.team === team && e.type !== "own_goal");
        for (let i = existing.length; i < count; i++) {
          events.push({ minute: 10 + i * 17, type: "goal", team, scorerId: "", scorerName: "" });
        }
        existing
          .concat(
            events.filter((e) => e.team === team && e.type !== "own_goal" && !existing.includes(e)),
          )
          .forEach((event, i) => {
            if (!event.scorerId) {
              const scorer = pick(teamId, `${fixture.id}-${team}-scorer-${i}`);
              if (scorer) {
                event.scorerId = scorer.id;
                event.scorerName = scorer.name;
              }
            }
            if (!event.assistId && seeded01(`${fixture.id}-${team}-assist-${i}`) < 0.72) {
              const assist = pick(teamId, `${fixture.id}-${team}-assistpick-${i}`, event.scorerId);
              if (assist) {
                event.assistId = assist.id;
                event.assistName = assist.name;
              }
            }
          });
      };
      ensure("home", Number(result.homeGoals) || 0);
      ensure("away", Number(result.awayGoals) || 0);
      result.events = events.sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
    }
    const isUserFixture = fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId;
    if (isUserFixture) {
      try {
        const updated = applyMatchToStats(save, fixture);
        Object.assign(save, updated);
      } catch (error) {
        console.warn(`[continental-stats] ${fixture.id}`, error);
      }
      continue;
    }
    // Fondo: registro ligero (PJ/goles/asistencias/portería/MVP/tarjetas)
    // sin re-resolver onces completos; applyMatchToStats es demasiado caro
    // para 250 partidos continentales en un salto de calendario.
    if (result.matchStatsApplied || hasCommittedFixtureStats(save, fixture.id)) continue;
    const competition = fixtureStatsCompetition(fixture) as never;
    const xiOf = (teamId: string, lineup: any) => {
      const ids = Array.isArray(lineup) ? lineup.map((pl: any) => pl.id).filter(Boolean) : [];
      if (ids.length >= 11) return ids.slice(0, 11);
      return (store.getSimSquad(teamId) ?? []).slice(0, 11).map((pl: any) => pl.id);
    };
    const homeXI = xiOf(fixture.homeId, result.homeStartingLineup ?? result.homeLineup);
    const awayXI = xiOf(fixture.awayId, result.awayStartingLineup ?? result.awayLineup);
    for (const id of [...homeXI, ...awayXI]) store.recordAppearance(id, competition, 90);
    for (const event of result.events ?? []) {
      if (event.type === "own_goal" || !event.scorerId) continue;
      store.recordGoal(event.scorerId, competition);
      if (event.assistId) store.recordAssist(event.assistId, competition);
    }
    for (const card of result.cards ?? []) {
      if (card.cardType === "red" || card.isSecondYellow)
        store.recordRedCard(card.playerId, competition);
      if (card.cardType === "yellow" || card.isSecondYellow)
        store.recordYellowCard(card.playerId, competition);
    }
    const gkOf = (teamId: string, xi: string[]) =>
      (store.getSimSquad(teamId) ?? []).find(
        (pl: any) => xi.includes(pl.id) && (pl.positions ?? []).includes("GK"),
      );
    // Auditoría de demarcaciones (2026-12-18): la ruta continental de
    // fondo tampoco registraba la portería defensiva (solo la del GK) ni
    // las notas si el resultado las trae.
    for (const pr of result.ratings ?? []) {
      if (pr?.playerId && Number.isFinite(Number(pr.rating))) {
        store.recordMatchRating(pr.playerId, pr.rating);
      }
    }
    applyCpuMoraleAfterMatch(store, result, fixture.homeId, fixture.awayId, save.myTeamId);
    const defensiveClean = (teamId: string, xi: string[]) => {
      for (const pl of store.getSimSquad(teamId) ?? []) {
        const pos = (pl as any).positions ?? [];
        if (
          xi.includes((pl as any).id) &&
          (pos[0] === "MCD" || pos.some((x: string) => ["DFC", "LD", "LI"].includes(x)))
        ) {
          store.recordDefensiveCleanSheet((pl as any).id);
        }
      }
    };
    if ((result.awayGoals ?? 0) === 0) {
      const gk = gkOf(fixture.homeId, homeXI);
      if (gk) store.recordCleanSheet(gk.id, competition);
      defensiveClean(fixture.homeId, homeXI);
    }
    if ((result.homeGoals ?? 0) === 0) {
      const gk = gkOf(fixture.awayId, awayXI);
      if (gk) store.recordCleanSheet(gk.id, competition);
      defensiveClean(fixture.awayId, awayXI);
    }
    const motmId =
      result.mvp?.playerId ??
      (result.events ?? []).find((e: any) => e.scorerId)?.scorerId ??
      homeXI[0];
    if (motmId) store.recordMotm(motmId, competition);
    result.matchStatsApplied = true;
    addCommittedFixtureStats(save, fixture.id);
  }
}

/* ============================================================
 * AFC CHAMPIONS LEAGUE ELITE
 * ============================================================ */

export function initializeAfcCompetition(save: SaveGame): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  const precomputed = save.afcQualification;
  const participants =
    precomputed &&
    precomputed.seasonStartYear === seasonStartYear &&
    precomputed.participants.length === 24
      ? precomputed.participants
      : selectAfcParticipants(save as never, seasonStartYear);
  save.afcQualification = { seasonStartYear, participants };
  if (
    save.afc &&
    save.afc.seasonStartYear === seasonStartYear &&
    save.afc.participants.length === 24
  ) {
    return save;
  }
  const created = createAfcCompetition(participants, seasonStartYear);
  save.afc = created.state;
  save.afcFixtures = created.fixtures;
  save.afcChampion = null;
  return save;
}

export function grantAfcParticipation(save: SaveGame): SaveGame {
  if (!save?.myTeamId) return save;
  if (!save.afc?.participants.includes(save.myTeamId)) return save;
  const ledger = Array.isArray(save.afcPrizesAwarded) ? save.afcPrizesAwarded : [];
  if (ledger.includes("participation")) return save;
  save.afcPrizesAwarded = [...ledger, "participation"];
  addToUserBudget(save, save.myTeamId, AFC_PRIZES.participation, {
    key: "afc:participation",
    category: "Premio deportivo · AFC Champions League Elite",
    description: "El club ha recibido un premio por participar en la AFC Champions League Elite.",
    date: `${getSeasonStartYear(save.season)}-07-01`,
  });
  return save;
}

function simulateAfcThroughDateImpl(
  save: SaveGame,
  throughDateIso: string,
  options: { keepUserFixtureDate?: string } = {},
): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  if (!save.afc || save.afc.seasonStartYear !== seasonStartYear) {
    initializeAfcCompetition(save);
  }
  // Como en Libertadores/Sudamericana: participación incondicional e
  // idempotente, también si la página AFC ya creó el estado.
  grantAfcParticipation(save);
  const state = save.afc;
  const fixtures = save.afcFixtures ?? [];
  if (!state) return save;
  const playedBefore = new Set(fixtures.filter((f) => f.result).map((f) => f.id));
  const championBefore = state.champion;
  if (
    continentalAdvanceNeeded(
      fixtures,
      throughDateIso,
      options.keepUserFixtureDate,
      save.myTeamId,
      state.champion,
    )
  )
  advanceAfc(
    state,
    fixtures,
    throughDateIso,
    (fixture) => {
      try {
        return simulateFixtureInline(save, fixture, true).result ?? simulateAfcFixture(fixture);
      } catch {
        return simulateAfcFixture(fixture);
      }
    },
    options.keepUserFixtureDate
      ? { teamId: save.myTeamId, date: options.keepUserFixtureDate }
      : undefined,
  );
  save.afcFixtures = fixtures;
  recordContinentalMatchStats(save, fixtures, playedBefore);
  const ledger = new Set(Array.isArray(save.afcPrizesAwarded) ? save.afcPrizesAwarded : []);
  for (const f of fixtures) {
    if (!f.result) continue;
    const userWon = userWonFixtureOnGoals(f, save.myTeamId);
    const key = `win:${f.id}`;
    if (userWon && !ledger.has(key)) {
      ledger.add(key);
      addToUserBudget(save, save.myTeamId, AFC_PRIZES.win, {
        key: `afc:win:${f.id}`,
        category: "Premio deportivo · AFC Champions League Elite",
        description: "Premio por victoria en la AFC Champions League Elite.",
        date: f.date,
      });
    }
  }
  if (state.champion) {
    save.afcChampion = state.champion;
    if (state.champion === save.myTeamId && !ledger.has("champion")) {
      ledger.add("champion");
      addToUserBudget(save, save.myTeamId, AFC_PRIZES.champion, {
        key: "afc:champion",
        category: "Premio deportivo · AFC Champions League Elite",
        description: "¡Campeones de la AFC Champions League Elite! Premio por el título.",
      });
    }
  }
  save.afcPrizesAwarded = [...ledger];
  return save;
}

/* ============================================================
 * FASE L · SUPERCOPAS / CONCACAF / MUNDIAL DE CLUBES / PREVIAS
 * ============================================================ */

/** Fechas ocupadas por equipo (liga, copa, Europa, continental, fase L). */
export function buildBusyDates(save: SaveGame): BusyDates {
  const busy: BusyDates = new Map();
  const seasonStartYear = getSeasonStartYear(save.season);
  const addFixture = (fixture: Fixture, date?: string | null) => {
    if (!date) return;
    addBusy(busy, fixture.homeId, date);
    addBusy(busy, fixture.awayId, date);
  };
  for (const list of Object.values(save.fixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const fixture of list) addFixture(fixture, fixture.date);
  }
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const fixture of list as Fixture[]) {
      addFixture(fixture, getCupFixtureDateIso(fixture, seasonStartYear));
    }
  }
  for (const [comp, list] of [
    ["ucl", save.uclFixtures],
    ["uel", save.uelFixtures],
    ["uecl", save.ueclFixtures],
  ] as const) {
    for (const fixture of list ?? []) {
      addFixture(fixture, getEuropeanFixtureDateIso(fixture, comp, seasonStartYear));
    }
  }
  for (const list of [
    save.libertadoresFixtures,
    save.sudamericanaFixtures,
    save.afcFixtures,
    save.faseL?.fixtures,
  ]) {
    for (const fixture of list ?? []) addFixture(fixture, fixture.date);
  }
  // Reservas canónicas aunque el sorteo aún no haya creado fixtures:
  // sin esto una supercopa podía caer a 1 día libre de un jueves europeo
  // porque en agosto la fase liga todavía no estaba sorteada.
  const mergeBusy = (source: Map<string, Set<string>>) => {
    for (const [teamId, dates] of source) {
      for (const date of dates) addBusy(busy, teamId, date);
    }
  };
  const qualification = (save as any).europeanQualification;
  const entrants = (qualification?.entrants ?? []) as Array<{
    teamId: string;
    competition: "ucl" | "uel" | "uecl";
  }>;
  mergeBusy(
    europeanProtectedDatesForPools(
      seasonStartYear,
      {
        ucl: [
          ...((save as any).ucl?.participants ?? []),
          ...(qualification?.ucl ?? []),
          ...entrants.filter((e) => e.competition === "ucl").map((e) => e.teamId),
        ],
        uel: [
          ...((save as any).uel?.participants ?? []),
          ...(qualification?.uel ?? []),
          ...entrants.filter((e) => e.competition === "uel").map((e) => e.teamId),
        ],
        uecl: [
          ...((save as any).uecl?.participants ?? []),
          ...(qualification?.uecl ?? []),
          ...entrants.filter((e) => e.competition === "uecl").map((e) => e.teamId),
        ],
      },
      // Sin las nominales de previa: bloqueaban su propio partido y
      // empujaban la vuelta tras el sorteo (17-12-2026). Los fixtures
      // reales de Fase L ya entraron arriba como fechas ocupadas.
      { includeQualifying: false },
    ),
  );
  const continentalPools: Array<[string[], string[]]> = [
    [
      [
        ...((save as any).libertadores?.participants ?? []),
        ...((save as any).southAmericanQualification?.libertadores ?? []),
      ],
      Object.values(southAmericanDates(seasonStartYear, "libertadores")).flat() as string[],
    ],
    [
      [
        ...((save as any).sudamericana?.participants ?? []),
        ...((save as any).southAmericanQualification?.sudamericana ?? []),
      ],
      Object.values(southAmericanDates(seasonStartYear, "sudamericana")).flat() as string[],
    ],
    [
      [
        ...((save as any).afc?.participants ?? []),
        ...((save as any).afcQualification?.participants ?? []),
      ],
      Object.values(afcDates(seasonStartYear)).flat() as string[],
    ],
  ];
  for (const [teamIds, dates] of continentalPools) {
    for (const teamId of teamIds) for (const date of dates) addBusy(busy, teamId, date);
  }
  for (const leagueId of Object.keys(save.fixtures ?? {})) {
    mergeBusy(
      getLeagueCupProtectedDates(
        leagueId as LeagueId,
        seasonStartYear,
        save.teamLeagueOverrides ? { teamLeagueOverrides: save.teamLeagueOverrides } : undefined,
      ),
    );
  }
  return busy;
}

/**
 * Crea las competiciones fase L de la temporada si aún no existen.
 * Save antiguo a mitad de temporada: no se inyecta nada retroactivo;
 * estrena en el rollover (la clasificación ya viene preparada).
 */
/**
 * Migración atómica del acceso europeo en un save antiguo: siembra el
 * historial quinquenal y, si el snapshot de plazas se calculó con la
 * lista antigua y ninguna previa ni partido europeo se ha jugado,
 * recalcula snapshot/entrantes/eliminatorias desde la temporada anterior
 * archivada, reconstruye solo las competiciones clasificatorias de Fase L
 * (supercopas y demás fixtures intactos), resetea los estados europeos
 * sin sortear y marca el calendario para reprogramar los partidos de liga
 * pendientes alrededor de los nuevos pools. Si la previa ya se jugó o se
 * finalizó, la temporada termina como empezó y solo se siembra el
 * historial para el futuro. Devuelve true si cambió algo.
 */
export function migrateEuropeanAccessInSave(save: SaveGame): boolean {
  let changed = false;
  const seeded = seededEuropeanCoefficientHistory(save.associationCoefficientHistory);
  if (seeded.changed) {
    save.associationCoefficientHistory = seeded.history;
    changed = true;
  }
  const seasonStartYear = getSeasonStartYear(save.season);
  const stored = save.europeanQualification;
  if (!stored || stored.seasonStartYear !== seasonStartYear) return changed;
  if (seasonStartYear === 2026) {
    if ((stored.accessVersion ?? 0) < EUROPEAN_ACCESS_VERSION) {
      save.europeanQualification = getInitialEuropeanQualification(
        2026,
        save.teamLeagueOverrides ?? {},
      );
      changed = true;
    }
    return changed;
  }
  if ((stored.accessVersion ?? 0) >= EUROPEAN_ACCESS_VERSION) return changed;
  const defer = () => {
    if (!stored.accessMigrationDeferred) {
      save.europeanQualification = { ...stored, accessMigrationDeferred: true };
      changed = true;
    }
    return changed;
  };
  if (europeanQualifyingAlreadyPlayed(save as never)) return defer();
  const recalculated = recalculateEuropeanQualificationForCurrentSeason(save as never);
  if (!recalculated) return defer();

  // Construir el reemplazo de Fase L antes de tocar el save (atómico).
  let nextFaseL = save.faseL;
  if (save.faseL && save.faseL.seasonStartYear === seasonStartYear) {
    const busySave = {
      ...save,
      europeanQualification: recalculated,
      faseL: {
        ...save.faseL,
        fixtures: (save.faseL.fixtures ?? []).filter(
          (fixture) => fixture.faseLKind !== "qualifying",
        ),
      },
    } as SaveGame;
    const tempState = createFaseLState(
      { ...save, europeanQualification: recalculated } as never,
      seasonStartYear,
      buildBusyDates(busySave),
    );
    const competitions = { ...(save.faseL.competitions ?? {}) };
    for (const id of Object.keys(competitions)) {
      if (competitions[id]?.kind === "qualifying") delete competitions[id];
    }
    for (const [id, comp] of Object.entries(tempState.competitions)) {
      if (comp.kind === "qualifying") competitions[id] = comp;
    }
    nextFaseL = {
      ...save.faseL,
      competitions,
      fixtures: [
        ...(save.faseL.fixtures ?? []).filter((fixture) => fixture.faseLKind !== "qualifying"),
        ...tempState.fixtures.filter((fixture) => fixture.faseLKind === "qualifying"),
      ],
      qualifyingFinalized: false,
    };
  }

  save.europeanQualification = recalculated;
  if (nextFaseL) save.faseL = nextFaseL;
  for (const comp of ["ucl", "uel", "uecl"] as const) {
    const existing = (save as any)[comp];
    if (existing) {
      (save as any)[comp] = {
        ...existing,
        phase: "league",
        participants: [...recalculated[comp]],
        table: recalculated[comp].map((teamId: string) => emptyTableEntry(teamId)),
        drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
        leaguePhaseTable: null,
        bracket: [],
      };
      (save as any)[`${comp}Fixtures`] = [];
    }
  }
  if (save.drawCeremonies) {
    const ceremonies = { ...save.drawCeremonies };
    for (const comp of ["ucl", "uel", "uecl"] as const) {
      delete ceremonies[`${seasonStartYear}:qualifying-${comp}`];
    }
    save.drawCeremonies = ceremonies;
  }
  // Reprogramar solo los partidos de liga pendientes alrededor de los
  // nuevos pools europeos en la migración de calendario v4 de la carga.
  if (Number(save.leagueCalendarVersion ?? 0) >= 4) save.leagueCalendarVersion = 3;
  return true;
}

/**
 * Migración de cronología de sorteos (17-12-2026) para saves antiguos:
 * - Si el sorteo de fase liga ya se celebró con una previa pendiente y
 *   aún no se jugó ningún partido de fase liga, se deshace el sorteo
 *   (fuera cruces provisionales, anti-spoiler) y las previas tardías se
 *   adelantan a su ventana, antes de la fecha fija del sorteo (se mueven
 *   los partidos clasificatorios, no el sorteo); la guarda de
 *   `applyUCLLeagueDraw` impide re-sortear hasta cerrarse la previa.
 * - Si la fase liga ya se jugó, la temporada termina como empezó: no se
 *   reescribe ningún resultado (documentado en el informe).
 * - Cruces sorteados de Concacaf/supercopas anteriores a su sorteo se
 *   mueven a después del sorteo si aún no se jugaron.
 * Idempotente y anti-bloqueo: cualquier duda deja el save como estaba.
 */
export function migrateDrawChronologyInSave(save: SaveGame): boolean {
  const seasonStartYear = getSeasonStartYear(save.season);
  if (!save.faseL || save.faseL.seasonStartYear !== seasonStartYear) return false;
  const currentDate =
    typeof save.currentDate === "string" && save.currentDate
      ? save.currentDate
      : `${seasonStartYear}-07-01`;
  let changed = false;
  const faseLFixtures = save.faseL.fixtures ?? [];

  const busyExcluding = (excludedIds: Set<string>): BusyDates =>
    buildBusyDates({
      ...save,
      faseL: {
        ...save.faseL!,
        fixtures: faseLFixtures.filter((fixture) => !excludedIds.has(fixture.id)),
      },
    } as SaveGame);

  for (const comp of ["ucl", "uel", "uecl"] as const) {
    const pendingIds = new Set(
      pendingEuropeanQualifyingFixtures(save as never, comp).map((fixture) =>
        String((fixture as Fixture).id),
      ),
    );
    if (pendingIds.size === 0) continue;
    const window = europeanQualifyingWindow(comp, seasonStartYear);
    const fixtureKey = comp === "ucl" ? "uclFixtures" : comp === "uel" ? "uelFixtures" : "ueclFixtures";
    const europeanFixtures = ((save as any)[fixtureKey] ?? []) as Fixture[];
    const leagueFixtures = europeanFixtures.filter((fixture) =>
      String(fixture.round ?? "").startsWith("Jornada"),
    );
    const leaguePlayed = europeanFixtures.some(
      (fixture) =>
        fixture.result &&
        Number.isFinite(Number(fixture.result.homeGoals)) &&
        Number.isFinite(Number(fixture.result.awayGoals)),
    );
    if (leaguePlayed) continue; // Temporada ya en marcha: termina como empezó.
    const state = (save as any)[comp];
    const drawDone = Boolean(state?.drawState?.leagueDone) || leagueFixtures.length > 0;
    if (drawDone && state) {
      (save as any)[comp] = {
        ...state,
        phase: "league",
        table: (state.participants ?? []).map((teamId: string) => emptyTableEntry(teamId)),
        drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
        leaguePhaseTable: null,
        bracket: [],
      };
      (save as any)[fixtureKey] = europeanFixtures.filter(
        (fixture) =>
          !String(fixture.round ?? "").startsWith("Jornada") &&
          !/^(Playoff|R16|QF|SF|Final)/.test(String(fixture.round ?? "")),
      );
      changed = true;
    }
    // Reprogramar previas fuera de ventana adelantándolas antes del
    // sorteo: la fecha del sorteo no se mueve (criterio de Álvaro
    // 17-12-2026), se mueven los partidos clasificatorios. Si el save ya
    // pasó la fecha del sorteo con la previa pendiente, la previa se
    // adelanta igualmente a su ventana (quedan vencidas y se simulan en
    // el siguiente avance; la del usuario queda pendiente de jugar) y el
    // sorteo deshecho se celebra con los clasificados reales.
    const misplaced = faseLFixtures
      .filter(
        (fixture) =>
          pendingIds.has(fixture.id) &&
          fixture.date &&
          (fixture.date < window.notBefore || fixture.date >= window.leaguePhaseDrawDate),
      )
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));
    if (misplaced.length === 0) continue;
    const busy = busyExcluding(new Set(misplaced.map((fixture) => fixture.id)));
    for (const fixture of misplaced) {
      const isLeg1 = fixture.id.endsWith("-l1");
      const leg2Id = fixture.id.replace(/-l1$/, "-l2");
      const leg1Id = fixture.id.replace(/-l2$/, "-l1");
      const leg1 = faseLFixtures.find((candidate) => candidate.id === leg1Id);
      // Antes del sorteo no se mueve nada al pasado; si ya pasó, la
      // previa se adelanta a su ventana aunque quede vencida.
      let earliest =
        currentDate < window.leaguePhaseDrawDate && window.notBefore < currentDate
          ? currentDate
          : window.notBefore;
      if (!isLeg1 && leg1?.date) {
        const afterLeg1 = addDaysToIso(leg1.date, 3);
        if (afterLeg1 > earliest) earliest = afterLeg1;
      }
      const latest =
        isLeg1 && pendingIds.has(leg2Id) ? addDaysToIso(window.deadline, -3) : window.deadline;
      if (earliest > latest) continue;
      let chosen: string | null = null;
      for (let date = latest; date >= earliest; date = addDaysToIso(date, -1)) {
        if (hasMinimumRest(date, [fixture.homeId, fixture.awayId], busy)) {
          chosen = date;
          break;
        }
      }
      if (!chosen) {
        for (let date = latest; date >= earliest; date = addDaysToIso(date, -1)) {
          if (!busy.get(fixture.homeId)?.has(date) && !busy.get(fixture.awayId)?.has(date)) {
            chosen = date;
            break;
          }
        }
      }
      if (chosen && chosen !== fixture.date) {
        fixture.date = chosen;
        changed = true;
      }
      if (fixture.date) {
        addBusy(busy, fixture.homeId, fixture.date);
        addBusy(busy, fixture.awayId, fixture.date);
      }
    }
  }

  // Cruces que nacen de un sorteo (Concacaf, semis de supercopa): ningún
  // partido sin jugar puede quedar fechado antes de su sorteo.
  const drawnFixtures: Array<{ fixture: Fixture; drawDate: string }> = [];
  for (const fixture of faseLFixtures) {
    if (fixture.result || !fixture.date || fixture.date < currentDate) continue;
    if (fixture.faseLKind === "concacaf" && fixture.faseLStage === "r16") {
      const drawDate = GROUP_DRAW_DATES.concacaf(seasonStartYear);
      if (fixture.date <= drawDate) drawnFixtures.push({ fixture, drawDate });
    } else if (
      (fixture.faseLCompetition === "supercopa-es" || fixture.faseLCompetition === "saudi-super") &&
      fixture.faseLStage === "sf"
    ) {
      const drawDate = SUPERCUP_DRAW_DATES[fixture.faseLCompetition](seasonStartYear);
      if (fixture.date <= drawDate) drawnFixtures.push({ fixture, drawDate });
    }
  }
  if (drawnFixtures.length > 0) {
    const busy = busyExcluding(new Set(drawnFixtures.map(({ fixture }) => fixture.id)));
    for (const { fixture, drawDate } of drawnFixtures) {
      let chosen: string | null = null;
      for (let offset = 1; offset <= 35 && !chosen; offset++) {
        const candidate = addDaysToIso(drawDate, offset);
        if (hasMinimumRest(candidate, [fixture.homeId, fixture.awayId], busy)) chosen = candidate;
      }
      if (chosen && chosen !== fixture.date) {
        fixture.date = chosen;
        changed = true;
      }
      if (fixture.date) {
        addBusy(busy, fixture.homeId, fixture.date);
        addBusy(busy, fixture.awayId, fixture.date);
      }
    }
  }
  return changed;
}

export function initializeFaseLCompetitions(save: SaveGame): SaveGame {
  const seasonStartYear = getSeasonStartYear(save.season);
  // Save antiguo con previa española sin jugar: migrar antes de dar por
  // bueno el Fase L existente.
  try {
    migrateEuropeanAccessInSave(save);
  } catch (error) {
    console.warn("[acceso-europeo] Migración no aplicada; la partida sigue:", error);
  }
  if (save.faseL && save.faseL.seasonStartYear === seasonStartYear) {
    try {
      migrateDrawChronologyInSave(save);
    } catch (error) {
      console.warn("[cronologia-sorteos] Migración no aplicada; la partida sigue:", error);
    }
    // Premios de participación idempotentes (ledger): una partida antigua
    // que aún no los cobró los recibe al inicializar, no de golpe y sin
    // explicación al avanzar el primer día.
    grantFaseLPrizes(save);
    return save;
  }
  const hasQualification = save.faseLQualification?.seasonStartYear === seasonStartYear;
  const currentDate = typeof save.currentDate === "string" ? save.currentDate : null;
  const earlySeason = !currentDate || currentDate <= `${seasonStartYear}-08-01`;
  if (!hasQualification && !earlySeason) return save;
  save.faseL = createFaseLState(save as never, seasonStartYear, buildBusyDates(save));
  // Como el premio de participación europeo: se acredita al arrancar la
  // campaña (aviso fechado el 1 de julio), no al avanzar el primer día.
  // Antes la Supercopa ingresaba 250.000 € en el primer avance, con el
  // aviso fechado semanas atrás.
  grantFaseLPrizes(save);
  return save;
}

function grantFaseLPrizes(save: SaveGame): void {
  const state = save.faseL;
  if (!state || !save.myTeamId) return;
  const ledger = new Set(state.prizesAwarded ?? []);
  for (const comp of Object.values(state.competitions)) {
    const prizes = FASE_L_PRIZES[comp.kind];
    if (!prizes) continue;
    if (comp.participants.includes(save.myTeamId) && prizes.participation > 0) {
      const key = `${comp.id}:participation`;
      if (!ledger.has(key)) {
        ledger.add(key);
        addToUserBudget(save, save.myTeamId, prizes.participation, {
          key: `faseL:${key}`,
          category: `Premio deportivo · ${comp.name}`,
          description: `El club ha recibido un premio por participar en ${comp.name}.`,
          date: `${state.seasonStartYear}-07-01`,
        });
      }
    }
    if (comp.champion === save.myTeamId && prizes.champion > 0) {
      const key = `${comp.id}:champion`;
      if (!ledger.has(key)) {
        ledger.add(key);
        addToUserBudget(save, save.myTeamId, prizes.champion, {
          key: `faseL:${key}`,
          category: `Premio deportivo · ${comp.name}`,
          description: `¡Campeones de ${comp.name}! Premio por el título.`,
        });
      }
    }
  }
  for (const fixture of state.fixtures) {
    if (!fixture.result || !fixture.faseLCompetition) continue;
    const comp = state.competitions[fixture.faseLCompetition];
    if (!comp) continue;
    const prizes = FASE_L_PRIZES[comp.kind];
    if (!prizes || prizes.win <= 0) continue;
    const userWon = userWonFixtureOnGoals(fixture, save.myTeamId);
    const key = `${comp.id}:win:${fixture.id}`;
    if (userWon && !ledger.has(key)) {
      ledger.add(key);
      addToUserBudget(save, save.myTeamId, prizes.win, {
        key: `faseL:${key}`,
        category: `Premio deportivo · ${comp.name}`,
        description: `Premio por victoria en ${comp.name}.`,
        date: fixture.date,
      });
    }
  }
  state.prizesAwarded = [...ledger];
}

/**
 * Al completar las rondas clasificatorias europeas, aplica las plazas finales de fase
 * liga y resincroniza los estados UCL/UEL/UECL antes del sorteo.
 */
export function applyEuropeanQualifyingResults(save: SaveGame): SaveGame {
  const state = save.faseL;
  if (!state || state.qualifyingFinalized) return save;
  const lists = finalizeEuropeanQualifying(save as never);
  if (!lists) return save;
  if (save.europeanQualification) {
    save.europeanQualification = { ...save.europeanQualification, ...lists };
  }
  state.qualifyingFinalized = true;
  // UCL: resincronizar participantes si aún no se sorteó ni se jugó.
  if (
    save.ucl &&
    !save.ucl.drawState?.leagueDone &&
    !(save.uclFixtures ?? []).some((fixture) => fixture.result)
  ) {
    save.ucl = {
      ...save.ucl,
      participants: [...lists.ucl],
      table: lists.ucl.map((teamId) => emptyTableEntry(teamId)),
    } as SaveGame["ucl"];
  }
  let next = initializeEuropeanCompetition(save, "uel");
  next = initializeEuropeanCompetition(next, "uecl");
  return next;
}

/**
 * Simula supercopas/Concacaf/Mundial/previas hasta la fecha dada.
 * El partido del usuario de hoy se conserva para jugarlo en vivo.
 */
function simulateFaseLThroughDateImpl(
  save: SaveGame,
  throughDateIso: string,
  options: { keepUserFixtureDate?: string } = {},
): SaveGame {
  initializeFaseLCompetitions(save);
  const state = save.faseL;
  if (!state) return save;
  // Salida temprana: sin partidos vencidos ni ronda completa esperando la
  // siguiente, advanceFaseL + buildBusyDates escaneaban todo el save a
  // diario. Premios y cierre de previas se siguen comprobando (baratos).
  const compProgress = new Map<string, { total: number; played: number }>();
  let faseLDue = false;
  for (const fixture of state.fixtures) {
    const progress = compProgress.get(fixture.faseLCompetition ?? "") ?? { total: 0, played: 0 };
    progress.total += 1;
    if (fixture.result) progress.played += 1;
    compProgress.set(fixture.faseLCompetition ?? "", progress);
    if (
      !fixture.result &&
      fixture.date &&
      fixture.date <= throughDateIso &&
      !(
        options.keepUserFixtureDate &&
        fixture.date === options.keepUserFixtureDate &&
        (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId)
      )
    )
      faseLDue = true;
  }
  const faseLStagePending = Object.values(state.competitions).some((comp) => {
    if (comp.phase === "done") return false;
    const progress = compProgress.get(comp.id);
    return Boolean(progress && progress.total > 0 && progress.played === progress.total);
  });
  if (!faseLDue && !faseLStagePending) {
    grantFaseLPrizes(save);
    return state.qualifyingFinalized ? save : applyEuropeanQualifyingResults(save);
  }
  const playedBefore = new Set(
    state.fixtures.filter((fixture) => fixture.result).map((fixture) => fixture.id),
  );
  advanceFaseL(state, throughDateIso, {
    keepUserFixtureDate: options.keepUserFixtureDate,
    userTeamId: save.myTeamId,
    busy: buildBusyDates(save),
    simulate: (fixture) => {
      try {
        return simulateFixtureInline(save, fixture, true).result ?? simulateFaseLFixture(fixture);
      } catch {
        return simulateFaseLFixture(fixture);
      }
    },
  });
  recordContinentalMatchStats(save, state.fixtures, playedBefore);
  grantFaseLPrizes(save);
  return applyEuropeanQualifyingResults(save);
}

/** Clasificación fase L de la próxima temporada (desde la que termina). */
export function prepareFaseLQualificationForNextSeason(save: SaveGame): FaseLQualification {
  return prepareFaseLQualification(save as never, getSeasonStartYear(save.season) + 1);
}

/**
 * Envolturas con batch de stats: el registro continental llama
 * recordAppearance/recordGoal por participante; sin batch cada llamada
 * copiaba el mapa de ~25.000 entradas de stats (días continentales de
 * 13-16 s en el salto de septiembre).
 */
export function simulateSouthAmericanThroughDate(
  save: SaveGame,
  throughDateIso: string,
  options: { keepUserFixtureDate?: string } = {},
): SaveGame {
  return withPlayerStatsBatch(() =>
    simulateSouthAmericanThroughDateImpl(save, throughDateIso, options),
  );
}

export function simulateAfcThroughDate(
  save: SaveGame,
  throughDateIso: string,
  options: { keepUserFixtureDate?: string } = {},
): SaveGame {
  return withPlayerStatsBatch(() => simulateAfcThroughDateImpl(save, throughDateIso, options));
}

export function simulateFaseLThroughDate(
  save: SaveGame,
  throughDateIso: string,
  options: { keepUserFixtureDate?: string } = {},
): SaveGame {
  return withPlayerStatsBatch(() => simulateFaseLThroughDateImpl(save, throughDateIso, options));
}
