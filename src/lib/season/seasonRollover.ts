/**
 * Transactional season rollover. Heavy systems are imported lazily so the
 * module is safe to load from the UI without creating circular store imports.
 */
import { settleSeasonEconomyForCampaign } from "./seasonEconomyCore";
import type { SaveGame } from "../store";
import { getCupFixtureDateIso, getEuropeanFixtureDateIso } from "@/lib/fixtureDates";
import { getSeasonCalendarAnchors, getSeasonStartYear } from "./calendarFactory";
import {
  getSeasonRolloverDates,
  isSeasonRolloverDue,
  resetPlayerSeasonCounters,
  type RolloverProgress,
  type RolloverProgressStage,
} from "./seasonRolloverCore";
export { isSeasonRolloverDue };
import { selectSeasonRetirements, type RetiredPlayerRecord } from "./retirements";
import {
  beginSeasonRollover,
  endSeasonRollover,
  waitForMarketBackgroundTasks,
} from "./seasonRolloverLock";
import {
  buildSeasonArchive,
  getSeasonArchive,
  persistSeasonArchive,
  type PlayerSeasonArchiveRecord,
  type SeasonArchive,
} from "./seasonHistory";
import { selectSouthAmericanParticipants } from "@/lib/southAmerica";
import { derbyFor } from "@/lib/matchContext";
import { selectAfcParticipants } from "../afc";
import {
  ensureAllLeaguePhaseFixtures,
  ensureParallelTables,
} from "@/lib/leagueFormats/ensurePhases";
import {
  appendSeasonToParallelHistory,
  computeAccumulatedStandings,
  computeParallelTable,
  getCocienteSanctions,
  getShortLeagueFormat,
  hasShortTournamentFixtures,
  SHORT_LEAGUE_IDS,
  type CocienteSanction,
  type ParallelHistoryState,
} from "@/lib/leagueFormats/shortTournaments";

import { warnOnce } from "../fixtureFallback";
import { isSaveWriteBlocked } from "../multiTabLock";

/**
 * Aislamiento anti-bloqueo del rollover (principio de Álvaro: pasar de
 * temporada sin problema aunque algo no cargue). Una fase no esencial que
 * falle se registra una vez y el cambio de temporada continúa con el
 * fallback. Ni siquiera el checkpoint bloquea ya (2026-12-17): si la
 * copia de recuperación no cabe, se cambia de temporada sin red de
 * rollback antes que dejar a Álvaro atrapado en la temporada anterior.
 * Lo único esencial es persistir la temporada nueva al final (con
 * reintento liberando el checkpoint si falta cuota).
 */
function safeRolloverStage<T>(stage: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    warnOnce(
      `season-rollover:${stage}`,
      `[season-rollover] la fase "${stage}" falló; se continúa el cambio de temporada sin ella.`,
      error,
    );
    return fallback;
  }
}

async function safeRolloverStageAsync<T>(
  stage: string,
  run: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    warnOnce(
      `season-rollover:${stage}`,
      `[season-rollover] la fase "${stage}" falló; se continúa el cambio de temporada sin ella.`,
      error,
    );
    return fallback;
  }
}

const BACKUP_PREFIX = "fcsim:season-transition-backup:v1:";
const JOURNAL_PREFIX = "fcsim:season-transition-journal:v1:";
const JOURNAL_VERSION = 1;

type TransitionJournal = {
  version: number;
  saveId: string;
  fromSeason: string;
  toSeason: string;
  stage: RolloverProgressStage | "committed";
  updatedAt: string;
  hadArchive: boolean;
};

type TransitionBackup = {
  version: number;
  saveId: string;
  fromSeason: string;
  toSeason: string;
  /** Legacy inline fields are still accepted when recovering older checkpoints. */
  savePayload?: string;
  market?: any;
  academy?: any;
  /** Large snapshots live in separate storage records to avoid a giant JSON.stringify peak. */
  savePayloadKey?: string;
  marketPayloadKey?: string;
  academyPayloadKey?: string;
  hadArchive: boolean;
};

function transitionCheckpointKeys(saveId: string) {
  const prefix = `${BACKUP_PREFIX}${saveId}`;
  return {
    backup: prefix,
    savePayload: `${prefix}:save-payload`,
    marketPayload: `${prefix}:market-payload`,
    academyPayload: `${prefix}:academy-payload`,
  };
}

function resolveTransitionBackup(
  stored: TransitionBackup | null,
  getSaveItem: (key: string) => string | null,
): TransitionBackup | null {
  if (!stored || stored.version !== JOURNAL_VERSION || !stored.saveId) return null;
  const savePayload =
    stored.savePayload ??
    (stored.savePayloadKey ? (getSaveItem(stored.savePayloadKey) ?? undefined) : undefined);
  if (!savePayload) return null;

  let market = stored.market;
  if (market === undefined && stored.marketPayloadKey) {
    const raw = getSaveItem(stored.marketPayloadKey);
    if (!raw) return null;
    market = safeJson(raw);
    if (!market) return null;
  }

  let academy = stored.academy;
  if (academy === undefined && stored.academyPayloadKey) {
    const raw = getSaveItem(stored.academyPayloadKey);
    if (raw === null) return null;
    try {
      academy = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  return { ...stored, savePayload, market, academy };
}

function removeTransitionCheckpointSidecars(saveId: string, removeSaveItem: (key: string) => void) {
  const keys = transitionCheckpointKeys(saveId);
  removeSaveItem(keys.savePayload);
  removeSaveItem(keys.marketPayload);
  removeSaveItem(keys.academyPayload);
}

export type AdvanceSeasonOptions = {
  onProgress?: (progress: RolloverProgress) => void;
  /** Test hooks only. Production should use the persisted current save. */
  allowIncompleteCompetitions?: boolean;
};

let activeRollover: { key: string; promise: Promise<SaveGame> } | null = null;
const broadcastRolloverKeys = new Set<string>();

function hasResult(fixture: any): boolean {
  const result = fixture?.result;
  return Boolean(
    result &&
    Number.isFinite(Number(result.homeGoals)) &&
    Number.isFinite(Number(result.awayGoals)),
  );
}

/**
 * Ensures a due season rollover runs from any entry point (calendar, global day
 * bar, or a recovered legacy save). The persisted SaveGame remains authoritative,
 * but the live Zustand clock may be newer while a save batch is being flushed.
 */
export async function advanceSeasonIfDue(
  _save?: SaveGame | null,
  options: AdvanceSeasonOptions = {},
): Promise<SaveGame | null> {
  const { loadSave, saveSave } = await import("../store");
  const { usePlayersStore } = await import("@/store/playersStore");
  const persisted = loadSave();
  if (!persisted) return null;

  const liveState = usePlayersStore.getState();
  let effectiveSave = persisted;
  if (
    _save &&
    _save.myTeamId === persisted.myTeamId &&
    _save.season === persisted.season &&
    String(_save.currentDate ?? "") > String(effectiveSave.currentDate ?? "")
  ) {
    effectiveSave = { ...effectiveSave, currentDate: String(_save.currentDate) };
  }
  if (
    liveState.myTeamId &&
    liveState.myTeamId === persisted.myTeamId &&
    liveState.currentDate &&
    String(liveState.currentDate) > String(effectiveSave.currentDate ?? "")
  ) {
    effectiveSave = { ...effectiveSave, currentDate: liveState.currentDate };
  }
  if (effectiveSave.currentDate !== persisted.currentDate) saveSave(effectiveSave);

  if (!isSeasonRolloverDue(effectiveSave)) return null;
  if (liveState.myTeamId === effectiveSave.myTeamId && liveState.pendingUserMatch) {
    const pendingMatchId = liveState.pendingUserMatch.id;
    // At the hard season boundary, don't strand the career because the calendar
    // jump left a legacy pending-user-match marker behind. Try to resolve it with
    // the normal match/statistics pipeline; rollover remains recoverable if the
    // cached fixture no longer exists in the current calendar.
    const resolved = liveState.simulateMatchForCalendarJump(pendingMatchId);
    if (!resolved) {
      console.warn(
        `[season-rollover] El partido pendiente ${pendingMatchId} no pudo reconciliarse automáticamente; se continúa con el cierre para no bloquear la carrera.`,
      );
    }
  }
  const readiness = canAdvanceToNextSeason(effectiveSave);
  if (!readiness.ok && !options.allowIncompleteCompetitions) {
    throw new Error(readiness.reason ?? "La temporada todavía no está lista para cerrarse.");
  }
  const nextSave = await advanceToNextSeason(effectiveSave, options);
  if (nextSave.season !== effectiveSave.season && typeof window !== "undefined") {
    const { getCurrentSaveId } = await import("../savedGames");
    const broadcastKey = `${getCurrentSaveId() ?? "career"}:${effectiveSave.myTeamId}:${effectiveSave.season}->${nextSave.season}`;
    if (!broadcastRolloverKeys.has(broadcastKey)) {
      broadcastRolloverKeys.add(broadcastKey);
      window.dispatchEvent(
        new CustomEvent("fcsim:save-updated", {
          detail: {
            reason: "season-rollover",
            fromSeason: effectiveSave.season,
            toSeason: nextSave.season,
          },
        }),
      );
    }
  }
  return nextSave;
}

/**
 * While the season is in progress, reports unresolved fixtures. At the 30 June
 * boundary, the rollover must remain available: background leagues are not all
 * simulated in real time, and stale fixture records must never deadlock a career.
 */
export function canAdvanceToNextSeason(save: SaveGame): { ok: boolean; reason?: string } {
  const dates = getSeasonRolloverDates(save.season);
  const currentDate = String(save.currentDate ?? "");
  // The season boundary must always be recoverable. Background leagues are not
  // all simulated day-by-day, so requiring every world fixture to have a result
  // makes 30 June a permanent dead end. We still validate fixtures while the
  // season is in progress, but at/after the cutoff the rollover owns recovery.
  // A save strictly after the cutoff is a legacy/inconsistent career and must
  // also be repaired retroactively without touching summer transfers.
  if (currentDate >= dates.endDate) return { ok: true };
  const seasonStartYear = dates.seasonStartYear;
  const leagueStart = getSeasonCalendarAnchors(seasonStartYear).leagueKickoffSaturday;

  const fixtureDate = (
    fixture: any,
    kind: "league" | "cup" | "ucl" | "uel" | "uecl",
  ): string | null => {
    if (!fixture) return null;
    if (kind === "cup") return getCupFixtureDateIso(fixture, seasonStartYear);
    if (kind === "ucl" || kind === "uel" || kind === "uecl") {
      return getEuropeanFixtureDateIso(fixture, kind, seasonStartYear);
    }
    if (typeof fixture.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(fixture.date))
      return fixture.date.slice(0, 10);
    const matchday = Number(fixture.matchday);
    if (!Number.isFinite(matchday) || matchday < 1) return null;
    const date = new Date(`${leagueStart}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + (matchday - 1) * 7);
    return date.toISOString().slice(0, 10);
  };

  const domestic = Object.values(save.fixtures ?? {}).flatMap((fixtures: any) =>
    Array.isArray(fixtures) ? fixtures : [],
  );
  // cupFixtures contains `${league}_structure` metadata beside actual arrays.
  const cups = Object.values(save.cupFixtures ?? {})
    .filter(Array.isArray)
    .flatMap((fixtures: any) => fixtures ?? []);
  const european = [
    ...(save.uclFixtures ?? []).map((fixture: any) => ({ ...fixture, __competition: "ucl" })),
    ...(save.uelFixtures ?? []).map((fixture: any) => ({ ...fixture, __competition: "uel" })),
    ...(save.ueclFixtures ?? []).map((fixture: any) => ({ ...fixture, __competition: "uecl" })),
  ];
  const southAmerican = [
    ...((save as any).libertadoresFixtures ?? []),
    ...((save as any).sudamericanaFixtures ?? []),
  ];
  const all = [
    ...domestic.map((fixture: any) => ({ fixture, kind: "league" as const })),
    ...cups.map((fixture: any) => ({ fixture, kind: "cup" as const })),
    ...european.map((fixture: any) => ({
      fixture,
      kind: fixture.__competition as "ucl" | "uel" | "uecl",
    })),
    // Los fixtures sudamericanos llevan fecha ISO explícita: kind "league"
    // hace que fixtureDate use esa fecha.
    ...southAmerican.map((fixture: any) => ({ fixture, kind: "league" as const })),
  ];
  // Only fixtures belonging to the season being closed and scheduled on/before
  // 30 June can block the rollover. Future/next-season fixtures often have no
  // result yet and must not deadlock the boundary forever.
  const seasonFixtures = all.filter(({ fixture, kind }) => {
    const date = fixtureDate(fixture, kind);
    return date !== null && date <= dates.endDate;
  });
  if (!seasonFixtures.length)
    return {
      ok: false,
      reason: "No se han encontrado partidos fechados para la temporada que se va a cerrar.",
    };
  const pending = seasonFixtures.filter(({ fixture }) => !hasResult(fixture));
  if (pending.length) {
    const examples = pending
      .slice(0, 4)
      .map(({ fixture, kind }) => {
        const date = fixtureDate(fixture, kind);
        return `${fixture.homeId ?? "?"}–${fixture.awayId ?? "?"}${date ? ` (${date})` : ""}`;
      })
      .join(", ");
    return {
      ok: false,
      reason: `Quedan ${pending.length} partidos de esta temporada sin resultado${examples ? `, por ejemplo: ${examples}` : ""}. El cierre automático los tratará como pendientes de fondo.`,
    };
  }
  return { ok: true };
}

let lastRolloverStage = "init";
function emitProgress(
  options: AdvanceSeasonOptions,
  stage: RolloverProgressStage,
  progress: number,
  message: string,
) {
  lastRolloverStage = stage;
  console.info(`[season-rollover] ${progress}% · ${stage} · ${message}`);
  options.onProgress?.({ stage, progress, message });
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function safeJson<T>(value: string | null | undefined): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

async function keysFor(saveId: string) {
  const { getSaveItem } = await import("../saveStorage");
  return {
    saveKey: `fcsim:save:v2:${saveId}`,
    backupKey: `${BACKUP_PREFIX}${saveId}`,
    journalKey: `${JOURNAL_PREFIX}${saveId}`,
    getSaveItem,
  };
}

async function persistJournal(key: string, journal: TransitionJournal) {
  const { setSaveItem, flushSaveStorage } = await import("../saveStorage");
  if (!setSaveItem(key, JSON.stringify({ ...journal, updatedAt: new Date().toISOString() }))) {
    throw new Error("No se pudo guardar el registro de recuperación de fin de temporada.");
  }
  await flushSaveStorage();
}

async function rollbackFromBackup(backup: TransitionBackup): Promise<void> {
  const { setSaveItem, removeSaveItem, flushSaveStorage } = await import("../saveStorage");
  const { saveSave } = await import("../store");
  const { restorePlayersStoreState } = await import("../savedGames");
  const { detachWorldBridge, attachWorldBridge, hydrateWorld, flushWorldMoves } =
    await import("../transfers/WorldSync");
  const { resetMarketIndex } = await import("../transfers/PlayerIndex");
  const { applyTransferSnapshot, saveTransferSystem } = await import("../transfers/Persistence");
  const { saveAcademySave, clearAcademySave } = await import("../academy/academyPersistence");
  const { flushSaveStorage: flush } = await import("../saveStorage");

  detachWorldBridge();
  const parsedSave = safeJson<SaveGame & { playersStoreState?: any }>(backup.savePayload);
  // Fase M: parsedSave solo existe si savePayload era un string JSON válido;
  // la guarda explícita lo deja probado para el typecheck sin cambiar runtime.
  if (parsedSave && backup.savePayload) {
    restorePlayersStoreState(parsedSave);
    const originalSave = parsedSave as SaveGame;
    setSaveItem(`fcsim:save:v2:${backup.saveId}`, backup.savePayload);
    resetMarketIndex();
    if (backup.market) applyTransferSnapshot(backup.market);
    if (backup.academy) await saveAcademySave(backup.academy, backup.saveId);
    else await clearAcademySave(backup.saveId);
    attachWorldBridge();
    hydrateWorld();
    flushWorldMoves();
    await saveTransferSystem();
    saveSave(originalSave);
    // Restore the exact checkpoint payload again after the store cache is reset.
    setSaveItem(`fcsim:save:v2:${backup.saveId}`, backup.savePayload);
    await flush();
  }
  if (!backup.hadArchive) {
    const { removeSeasonArchive } = await import("./seasonHistory");
    removeSeasonArchive(backup.saveId, backup.fromSeason);
  }
  const { removeSaveItem: remove } = await import("../saveStorage");
  remove(`${BACKUP_PREFIX}${backup.saveId}`);
  remove(`${JOURNAL_PREFIX}${backup.saveId}`);
  removeTransitionCheckpointSidecars(backup.saveId, remove);
  await flushSaveStorage();
}

/** Recover an interrupted transaction at startup. Returns true if recovery ran. */
export async function recoverInterruptedSeasonTransition(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  beginSeasonRollover();
  try {
    const { initSaveStorage, getSaveItem, removeSaveItem, flushSaveStorage } =
      await import("../saveStorage");
    const { getCurrentSaveId } = await import("../savedGames");
    await initSaveStorage();
    // Drain market work started before the recovery lock; do not restore over an in-flight write.
    await waitForMarketBackgroundTasks();
    const saveId = getCurrentSaveId();
    if (!saveId) return false;
    const journalKey = `${JOURNAL_PREFIX}${saveId}`;
    const checkpointKeys = transitionCheckpointKeys(saveId);
    const backupKey = checkpointKeys.backup;
    const journal = safeJson<TransitionJournal>(getSaveItem(journalKey));
    const backupRecord = safeJson<TransitionBackup>(getSaveItem(backupKey));
    const backup = resolveTransitionBackup(backupRecord, getSaveItem);
    if (!journal && !backupRecord) {
      // A renderer may have stopped between writing checkpoint sidecars and
      // publishing the small checkpoint index. Remove those orphaned copies.
      removeTransitionCheckpointSidecars(saveId, removeSaveItem);
      await flushSaveStorage();
      return false;
    }
    if (journal?.stage === "committed") {
      removeSaveItem(backupKey);
      removeSaveItem(journalKey);
      removeTransitionCheckpointSidecars(saveId, removeSaveItem);
      await flushSaveStorage();
      return true;
    }
    if (!backup || backup.saveId !== saveId) {
      // A backup without a valid journal means no mutation should have started.
      if (!journal) {
        removeSaveItem(backupKey);
        removeTransitionCheckpointSidecars(saveId, removeSaveItem);
      }
      await flushSaveStorage();
      return false;
    }
    await rollbackFromBackup(backup);
    return true;
  } finally {
    endSeasonRollover();
  }
}

function awardsForArchive(snapshot: any): Record<string, string | null> {
  return {
    ballonDor: snapshot?.ballon?.player?.name ?? null,
    goldenBoy: snapshot?.goldenBoy?.player?.name ?? null,
    goldenShoe: snapshot?.shoe?.award?.player?.name ?? null,
    goldenPass: snapshot?.pass?.award?.player?.name ?? null,
    goldenGlove: snapshot?.glove?.player?.name ?? null,
    championsBestPlayer: snapshot?.championsPlayer?.player?.name ?? null,
    europaLeagueBestPlayer: snapshot?.europaLeaguePlayer?.player?.name ?? null,
    conferenceLeagueBestPlayer: snapshot?.conferenceLeaguePlayer?.player?.name ?? null,
  };
}

function awardWinnersForArchive(snapshot: any) {
  const candidates: Array<[string, any]> = [
    ["Balón de Oro", snapshot?.ballon?.player],
    ["Golden Boy", snapshot?.goldenBoy?.player],
    ["Bota de Oro", snapshot?.shoe?.award?.player],
    ["Pase de Oro", snapshot?.pass?.award?.player],
    ["Guante de Oro", snapshot?.glove?.player],
    ["Mejor jugador Champions", snapshot?.championsPlayer?.player],
    ["Mejor jugador Europa League", snapshot?.europaLeaguePlayer?.player],
    ["Mejor jugador Conference League", snapshot?.conferenceLeaguePlayer?.player],
  ];
  return candidates
    .filter(([, player]) => player && String(player.name ?? "").trim())
    .map(([category, player]) => ({
      category,
      playerId: player.id == null ? null : String(player.id),
      playerName: String(player.name),
    }));
}

function topScorersFromStore(
  store: any,
  rawPlayers: any[] = store.getRawPlayers(),
): Array<{ playerId: string; playerName: string; clubId: string | null; goals: number }> {
  return rawPlayers
    .map((player: any) => {
      const id = String(player.ID);
      const stats = store.stats?.[id];
      const goals = Math.max(
        0,
        Number(stats?.goals ?? 0),
        Number(stats?.dynamicStats?.seasonGoals ?? 0),
      );
      const sim = store.getSimPlayer(id);
      return {
        playerId: id,
        playerName: String(player.Name ?? sim?.name ?? id),
        clubId: sim?.teamId ?? null,
        goals,
      };
    })
    .filter((player: any) => player.goals > 0)
    .sort((a: any, b: any) => b.goals - a.goals || a.playerName.localeCompare(b.playerName))
    .slice(0, 100);
}

function playerSeasonRecordsFromStore(
  store: any,
  rawPlayers: any[] = store.getRawPlayers(),
): PlayerSeasonArchiveRecord[] {
  const records: PlayerSeasonArchiveRecord[] = [];
  for (const player of rawPlayers) {
    const id = String(player.ID);
    if (!id) continue;
    const stats = store.stats?.[id];
    const dynamic = stats?.dynamicStats ?? {};
    const sim = store.getSimPlayer(id);
    const goals = Math.max(0, Number(stats?.goals ?? 0), Number(dynamic?.seasonGoals ?? 0));
    const assists = Math.max(0, Number(stats?.assists ?? 0), Number(dynamic?.seasonAssists ?? 0));
    const appearances = Math.max(
      0,
      Number(stats?.appearances ?? 0),
      Number(dynamic?.seasonAppearances ?? 0),
    );
    if (goals <= 0 && assists <= 0 && appearances <= 0) continue;
    records.push({
      playerId: id,
      playerName: String(player.Name ?? sim?.name ?? id),
      clubId: sim?.teamId == null ? null : String(sim.teamId),
      goals,
      assists,
      appearances,
      positions: Array.isArray(sim?.positions)
        ? sim.positions.map(String)
        : [String(player.Position ?? "")].filter(Boolean),
      ovr: Math.max(0, Number(sim?.rating ?? player.OVR) || 0),
      ...(Number(dynamic?.averageRating ?? stats?.averageRating ?? 0) > 0
        ? { averageRating: Math.round(Number(dynamic?.averageRating ?? stats?.averageRating) * 100) / 100 }
        : Number(stats?.ratingCount ?? dynamic?.ratingCount ?? 0) > 0
        ? {
            averageRating:
              Math.round(
                (Number(stats?.ratingTotal ?? dynamic?.ratingTotal ?? 0) /
                  Number(stats?.ratingCount ?? dynamic?.ratingCount)) *
                  100,
              ) / 100,
          }
        : Array.isArray(stats?.formHistory) && stats.formHistory.length
          ? {
              averageRating:
                Math.round(
                  (stats.formHistory.reduce((sum: number, r: number) => sum + Number(r || 0), 0) /
                    stats.formHistory.length) *
                    100,
                ) / 100,
            }
          : {}),
      ...(Number(player.Age ?? sim?.age) > 0 ? { age: Number(player.Age ?? sim?.age) } : {}),
      ...(player.Nation ? { nationality: String(player.Nation) } : {}),
      trophies: [],
    });
  }
  return records;
}

function notification(
  type: NonNullable<SaveGame["seasonNotifications"]>[number]["type"],
  season: string,
  date: string,
  message: string,
  extra: Partial<NonNullable<SaveGame["seasonNotifications"]>[number]> = {},
) {
  return {
    id: `${season}:${type}:${extra.playerId ?? extra.teamId ?? message.slice(0, 24)}`,
    type,
    season,
    date,
    message,
    read: false,
    ...extra,
  };
}

function ensureValidAiSquads(
  teamIds: string[],
  overrides: Record<string, string>,
  userTeamId: string,
  nextDate: string,
) {
  // Emergency free-agent fills are deliberately limited to clubs with a missing
  // XI or a missing core position; normal market strategy remains untouched.
  return import("../transfers/PlayerIndex").then(
    ({ getClubPlayers, getFreeAgents, reassignPlayerClub, updatePlayer }) => {
      const { getTeamLeagueId, teamById } = requireTeams();
      let free = getFreeAgents();
      const needFor = (players: any[], group: string) =>
        players.filter((p) => p.group === group).length;
      for (const teamId of teamIds) {
        if (teamId === userTeamId) continue;
        let roster = getClubPlayers(teamId);
        const leagueId =
          getTeamLeagueId(teamId, { teamLeagueOverrides: overrides }) ?? teamById(teamId).league;
        let additions = 0;
        const needs: string[] = [];
        if (needFor(roster, "GK") < 1) needs.push("GK");
        if (roster.filter((p) => p.group === "CB" || p.group === "FB").length < 3)
          needs.push("DEF");
        if (roster.filter((p) => p.group === "CM" || p.group === "WING").length < 3)
          needs.push("MID");
        if (needFor(roster, "ST") < 1) needs.push("ST");
        if (roster.length < 11)
          while (needs.length + additions < Math.max(4, 11 - roster.length)) needs.push("ANY");
        for (const need of needs) {
          if (additions >= 11 || roster.length >= 18) break;
          const eligible = free.filter((p) => {
            if (p.retired || p.clubId || p.loanClubId) return false;
            if (need === "GK") return p.group === "GK";
            if (need === "DEF") return p.group === "CB" || p.group === "FB";
            if (need === "MID") return p.group === "CM" || p.group === "WING";
            if (need === "ST") return p.group === "ST";
            return true;
          });
          if (!eligible.length) continue;
          const target = roster.length
            ? roster.reduce((sum: number, p: any) => sum + p.ovr, 0) / roster.length
            : 65;
          eligible.sort(
            (a, b) =>
              Math.abs(a.ovr - target) - Math.abs(b.ovr - target) || a.id.localeCompare(b.id),
          );
          const player = eligible[0];
          reassignPlayerClub(player.id, teamId, leagueId, { force: true });
          updatePlayer(player.id, {
            retired: false,
            contract: {
              ...player.contract,
              yearsLeft: Math.max(2, player.contract.yearsLeft),
              wage: player.contract.wage,
            },
            loanClubId: null,
            loanOwnerClubId: null,
            loanEndDate: null,
            loanListed: false,
            transferListed: false,
            listReason: null,
            minutesShare: 0,
          });
          additions++;
          roster = getClubPlayers(teamId);
          free = free.filter((candidate) => candidate.id !== player.id);
        }
      }
    },
  );
}

// Kept as a function so the module doesn't eagerly import the large team data
// registry if only the pure helpers are used in tests.
function requireTeams() {
  // These imports are statically resolved by TypeScript/Vite, but the helper is
  // only reached inside the async market phase.
  return teamHelpers;
}
import * as teamHelpers from "@/data/teams";

/**
 * Close the current campaign and construct the next one. The original SaveGame
 * is never mutated; all persistent side effects are protected by a backup and
 * an idempotence ledger.
 */
export function advanceToNextSeason(
  save: SaveGame,
  options: AdvanceSeasonOptions = {},
): Promise<SaveGame> {
  // Segunda pestaña en solo-lectura: el rollover se aborta antes de
  // tocar nada. Antes avanzaba en memoria y escribía los sidecars
  // (mercado/cantera de la temporada nueva) aunque el SaveGame no
  // pudiera guardarse, dejando la partida divergente en disco.
  if (isSaveWriteBlocked()) {
    return Promise.reject(
      new Error(
        "Esta pestaña está en solo-lectura (la partida está abierta en otra). Ciérrala o recarga esta pestaña para cambiar de temporada.",
      ),
    );
  }
  const key = `${save.myTeamId}:${save.season}`;
  if (activeRollover) {
    if (activeRollover.key === key) return activeRollover.promise;
    return Promise.reject(new Error("Ya hay una transición de temporada activa en otra carrera."));
  }

  // This must be synchronous: runAdvanceToNextSeason changes currentDate after
  // yielding to the UI, which would otherwise wake MarketClock mid-transaction.
  beginSeasonRollover();
  let promise!: Promise<SaveGame>;
  // eslint-disable-next-line prefer-const -- el finally se referencia a sí mismo
  promise = runAdvanceToNextSeason(save, options).finally(() => {
    // Keep the clock frozen through a possible rollback, and ALWAYS release it.
    endSeasonRollover();
    if (activeRollover?.promise === promise) activeRollover = null;
  });
  activeRollover = { key, promise };
  return promise;
}

async function runAdvanceToNextSeason(
  save: SaveGame,
  options: AdvanceSeasonOptions = {},
): Promise<SaveGame> {
  lastRolloverStage = "initialization";
  if (typeof window === "undefined")
    throw new Error("El cambio de temporada solo puede ejecutarse en el navegador.");
  const { initSaveStorage, getSaveItem, setSaveItem, removeSaveItem, flushSaveStorage } =
    await import("../saveStorage");
  const { getCurrentSaveId, persistCurrentSave, restorePlayersStoreState } =
    await import("../savedGames");
  const {
    loadSave,
    saveSave,
    simulatePromotionPlayoffsThroughDate,
    applySeasonEndProgressionToAllPlayers,
    recalculateUserSquadRoles,
    initializeEuropeanCompetition,
    initializeChampionsCompetition,
    grantEuropeanParticipationAtSeasonStart,
    initializeSouthAmericanCompetitions,
    grantSouthAmericanParticipation,
    initializeAfcCompetition,
    grantAfcParticipation,
    initializeFaseLCompetitions,
    prepareFaseLQualificationForNextSeason,
  } = await import("../store");
  const { usePlayersStore, defaultStats } = await import("@/store/playersStore");
  const { invalidateSquadsCache } = await import("@/data/players");
  const { getAllTeams, getTeamLeagueId, setActiveTeamLeagueOverrides, teamById } =
    await import("@/data/teams");
  const {
    calculateSavePromotionRelegation,
    fallbackPromotionRelegationResult,
    prepareNextSeasonDomesticState,
    refreshSaveStandingsOrder,
  } = await import("./promotionRelegation");
  const { prepareEuropeanQualificationForNextSeason } = await import("./europeanQualification");
  const {
    getClubPlayers,
    getMarketIndex,
    getFreeAgents,
    reassignPlayerClub,
    updatePlayer,
    refreshMarketValues,
    snapshotAllPlayerDeltas,
    resetMarketIndex,
  } = await import("../transfers/PlayerIndex");
  const { loadTransferSave, applyTransferSnapshot, snapshotTransferSystem, saveTransferSystem } =
    await import("../transfers/Persistence");
  const {
    attachWorldBridge,
    detachWorldBridge,
    hydrateWorld,
    flushWorldMoves,
    syncUserLoanRoster,
  } = await import("../transfers/WorldSync");
  const { runClubContractCycle, advanceSeason: advanceContracts } =
    await import("../transfers/ContractEngine");
  const { setUserClubBridge: setRolloverUserClubBridge } =
    await import("../transfers/BudgetManager");
  const { resolveLoansEndOfSeason } = await import("../transfers/LoanEngine");
  const { reconcileAcademyLoans } = await import("../academy/academyLoanBridge");
  const { loadAcademySave, saveAcademySave, clearAcademySave } =
    await import("../academy/academyPersistence");
  const { useAcademyStore } = await import("../academy/academyStore");
  const { beginAcademyAiFastForward, endAcademyAiFastForward, flushAcademyAiPendingChanges } =
    await import("../academy/academyAiMatchdayRunner");
  const { runAcademyAnnualIntakeForAllClubs, runAcademyPreseasonPromotions } =
    await import("../academy/academyPromotionEngine");
  const { getAwardsSnapshot } = await import("../awards");
  const { listTransfers } = await import("../transfers/TransferHistory");
  const { getTeamLeagueId: resolveTeamLeague } = await import("@/data/teams");

  // Wait for ticks/save operations that began before the lock was acquired.
  // The lock prevents new ticks; draining old tasks makes backup/rollback coherent.
  await waitForMarketBackgroundTasks();
  await initSaveStorage();
  const saveId = getCurrentSaveId();
  if (!saveId)
    throw new Error("No hay una partida activa; no se puede iniciar una transición de temporada.");
  const current = loadSave();
  if (!current || current.myTeamId !== save.myTeamId || current.season !== save.season) {
    throw new Error(
      "La partida activa ha cambiado desde que se solicitó el cierre. Vuelve a cargar la carrera.",
    );
  }
  const rolloverDates = getSeasonRolloverDates(current.season);
  // A committed transition always changes `season` and records the closed season
  // in the ledger in the same SaveGame. If the *current* season is still in the
  // ledger, the save is inconsistent (e.g. a partial/legacy write). Retry only
  // once its calendar has reached the cutoff; before then, don't mutate it.
  const staleLedgerEntry = (current.seasonRolloverLedger ?? []).includes(current.season);
  if (staleLedgerEntry && String(current.currentDate ?? "") < rolloverDates.endDate) return current;
  const readiness = canAdvanceToNextSeason(current);
  if (!readiness.ok && !options.allowIncompleteCompetitions)
    throw new Error(readiness.reason ?? "La temporada todavía no está lista para cerrarse.");

  const dates = getSeasonRolloverDates(current.season);
  const originalCurrentDate = String(current.currentDate ?? dates.endDate);
  const retroactiveRollover = originalCurrentDate > dates.endDate;
  const backupKey = `${BACKUP_PREFIX}${saveId}`;
  const journalKey = `${JOURNAL_PREFIX}${saveId}`;
  const saveKey = `fcsim:save:v2:${saveId}`;
  let backup: TransitionBackup | null = null;
  let archiveSaved = false;
  let worldAttached = false;
  let userFinanceSummary: NonNullable<SeasonArchive["financeSummary"]> | undefined;
  let userFinanceIncomeNotice: { amount: number; message: string } | undefined;
  let nextSeasonEconomyLedger: string[] = [...(current.seasonEconomyLedger ?? [])];
  let economySettlementFailed = false;
  let postSeasonTransferPlayerIds = new Set<string>();

  lastRolloverStage = "init";
  try {
    emitProgress(options, "checkpoint", 2, "Preparando punto de recuperación…");
    // Ensure market runtime represents this save before taking its checkpoint.
    await safeRolloverStageAsync(
      "checkpoint:market-load",
      async () => {
        const savedMarket = await loadTransferSave();
        if (savedMarket) applyTransferSnapshot(savedMarket);
      },
      undefined,
    );
    if (retroactiveRollover) {
      // Repairing an August save must retain permanent signings and loans already
      // completed in July/August. Those players' current contracts/loan states
      // belong to the next campaign and must not be rolled back one year.
      postSeasonTransferPlayerIds = safeRolloverStage(
        "checkpoint:post-season-transfers",
        () =>
          new Set(
            listTransfers()
              .filter((record) => record.date > dates.endDate && record.date <= originalCurrentDate)
              .flatMap((record: any) => [
                String(record.playerId),
                ...(record.clauses?.playerSwapIds ?? []).map(String),
              ]),
          ),
        new Set<string>(),
      );
    }
    // El puente del club del usuario se activa ANTES de hidratar el mundo y
    // de cualquier etapa de contratos/mercado, no solo en la etapa de
    // economía: todas las protecciones ambientales (`getUserClubId()`)
    // deben apuntar a ESTA carrera aunque el reloj de mercado de React no
    // esté montado o conserve el club de una carrera anterior. Sin esto,
    // el cierre descontaba los contratos del usuario dos veces y liberaba
    // en masa a los que quedaban a un año (once vacío en septiembre T2).
    setRolloverUserClubBridge({
      clubId: current.myTeamId,
      getBudget: () => usePlayersStore.getState().budget,
      setBudget: (value) => usePlayersStore.setState({ budget: Math.max(0, Math.round(value)) }),
      getWageBudget: () => usePlayersStore.getState().wageBudget,
      setWageBudget: (value) =>
        usePlayersStore.setState({ wageBudget: Math.max(0, Math.round(value)) }),
    });
    safeRolloverStage(
      "checkpoint:world-bridge",
      () => {
        attachWorldBridge();
        worldAttached = true;
        hydrateWorld();
        flushWorldMoves();
        syncUserLoanRoster();
      },
      undefined,
    );
    let hadArchive = false;
    try {
    if (!persistCurrentSave(current, { immediate: true }))
      throw new Error("No se pudo guardar el punto de recuperación de la partida.");
    await flushSaveStorage();
    const savePayload = getSaveItem(saveKey);
    if (!savePayload) throw new Error("No se pudo leer el punto de recuperación recién guardado.");
    const checkpointKeys = transitionCheckpointKeys(saveId);
    const academySnapshot = await loadAcademySave(saveId);
    hadArchive = safeRolloverStage(
      "checkpoint:had-archive",
      () => Boolean(getSeasonArchive(saveId, current.season)),
      false,
    );

    // Do not serialize the save, full market snapshot, and academy snapshot into
    // one enormous JSON string. This duplicated tens of megabytes at rollover
    // and could make Chrome terminate the renderer with "out of memory". The
    // save payload is already a string, so reusing that string in its own key
    // avoids another stringify/copy; each other snapshot is serialized alone.
    if (!setSaveItem(checkpointKeys.savePayload, savePayload)) {
      throw new Error("No se pudo guardar la copia de recuperación de la partida.");
    }
    const marketSnapshotPayload = JSON.stringify({
      ...snapshotTransferSystem(),
      players: snapshotAllPlayerDeltas(),
    });
    if (!setSaveItem(checkpointKeys.marketPayload, marketSnapshotPayload)) {
      throw new Error("No se pudo guardar la copia de recuperación del mercado.");
    }
    if (!setSaveItem(checkpointKeys.academyPayload, JSON.stringify(academySnapshot))) {
      throw new Error("No se pudo guardar la copia de recuperación de la cantera.");
    }
    backup = {
      version: JOURNAL_VERSION,
      saveId,
      fromSeason: current.season,
      toSeason: dates.toSeason,
      savePayloadKey: checkpointKeys.savePayload,
      marketPayloadKey: checkpointKeys.marketPayload,
      academyPayloadKey: checkpointKeys.academyPayload,
      hadArchive,
    };
    if (!setSaveItem(backupKey, JSON.stringify(backup)))
      throw new Error("No se pudo guardar el índice del checkpoint de la transición.");
    await flushSaveStorage();
    await persistJournal(journalKey, {
      version: JOURNAL_VERSION,
      saveId,
      fromSeason: current.season,
      toSeason: dates.toSeason,
      stage: "checkpoint",
      updatedAt: new Date().toISOString(),
      hadArchive,
    });
    } catch (checkpointError) {
      // Checkpoint best-effort: sin copia de recuperación se sigue igual.
      // La copia duplica decenas de MB; si no cabe por cuota, bloquear el
      // cambio de temporada es peor que cambiar sin red de rollback.
      warnOnce(
        "season-rollover:checkpoint",
        "[season-rollover] no se pudo guardar el checkpoint; se cambia de temporada sin copia de recuperación.",
        checkpointError,
      );
      backup = null;
      try {
        removeSaveItem(backupKey);
        removeSaveItem(journalKey);
        removeTransitionCheckpointSidecars(saveId, removeSaveItem);
      } catch {
        // Limpiar sidecars huérfanos es opcional.
      }
    }
    await yieldToUi();

    usePlayersStore.setState({ currentDate: dates.endDate } as any);
    // Ligas con split: generar la fase que falte y refrescar clasificaciones
    // bloqueadas antes de premios, plazas continentales, economía e historial.
    safeRolloverStage("league-phases", () => ensureAllLeaguePhaseFixtures(current), undefined);
    // Playoffs F2/legacy pendientes al cierre (ascenso, barrages, Finals
    // A-League, ISL Cup, playoff europeo Eredivisie, spareggio/definición):
    // se generan y simulan antes de premios, plazas, movimientos e
    // historial, para que campeón y ascensos salgan del cuadro jugado.
    safeRolloverStage(
      "promotion-playoffs",
      () =>
        Object.assign(current, simulatePromotionPlayoffsThroughDate(current, dates.endDate, true)),
      undefined,
    );
    // Desempates reales por liga (F2) y spareggio/definición: la posición
    // final que leen premios, plazas continentales, movimientos e historial.
    safeRolloverStage("standings-order", () => refreshSaveStandingsOrder(current), undefined);
    // F3: cerrar tablas paralelas (promedios Paraguay / cociente México):
    // la temporada terminada entra en el historial persistido y las multas
    // del cociente se calculan sobre la ventana completa de 6 torneos.
    safeRolloverStage("parallel-tables", () => ensureParallelTables(current), undefined);
    const nextLeagueParallelTables: Record<string, ParallelHistoryState> = {
      ...(current.leagueParallelTables ?? {}),
    };
    let cocienteSanctions: CocienteSanction[] = [];
    for (const leagueId of SHORT_LEAGUE_IDS) {
      const leagueFixtures = current.fixtures?.[leagueId as never] ?? [];
      if (!hasShortTournamentFixtures(leagueFixtures)) continue;
      const teamIds = [...new Set(leagueFixtures.flatMap((f: any) => [f.homeId, f.awayId]))];
      const format = getShortLeagueFormat(leagueId, teamIds.length);
      if (!format) continue;
      const history = nextLeagueParallelTables[leagueId] ?? { entriesByTeam: {} };
      if (format.parallelTable.kind === "cociente") {
        cocienteSanctions = safeRolloverStage(
          `cociente:${leagueId}`,
          () =>
            getCocienteSanctions(
              computeParallelTable(
                format,
                history,
                computeAccumulatedStandings(format, leagueFixtures, teamIds),
              ),
            ),
          cocienteSanctions,
        );
      }
      nextLeagueParallelTables[leagueId] = safeRolloverStage(
        `parallel-history:${leagueId}`,
        () =>
          appendSeasonToParallelHistory(
            format,
            history,
            dates.seasonStartYear,
            leagueFixtures,
            teamIds,
          ),
        history,
      );
    }
    const awardsSnapshot = safeRolloverStage(
      "awards-snapshot",
      () => getAwardsSnapshot(current),
      null as ReturnType<typeof getAwardsSnapshot> | null,
    );
    const awards = awardsForArchive(awardsSnapshot);
    const awardWinners = awardWinnersForArchive(awardsSnapshot);
    // One raw-player projection is enough for both archive views. Calling
    // getRawPlayers twice rebuilt tens of thousands of player objects at once.
    const storeForArchive = usePlayersStore.getState();
    const rawPlayersForArchive = safeRolloverStage(
      "archive:raw-players",
      () => storeForArchive.getRawPlayers(),
      [] as ReturnType<typeof storeForArchive.getRawPlayers>,
    );
    const playerSeasonRecords = safeRolloverStage(
      "archive:player-records",
      () => playerSeasonRecordsFromStore(storeForArchive, rawPlayersForArchive),
      [] as ReturnType<typeof playerSeasonRecordsFromStore>,
    );
    const topScorers = safeRolloverStage(
      "archive:top-scorers",
      () => topScorersFromStore(storeForArchive, rawPlayersForArchive),
      [] as ReturnType<typeof topScorersFromStore>,
    );
    const seasonStartDate = `${dates.seasonStartYear}-07-01`;
    const { seasonTransfers, featuredTransfers } = safeRolloverStage(
      "archive:transfers",
      () => {
      const seasonTransfers = listTransfers()
        .filter((record) => record.date >= seasonStartDate && record.date <= dates.endDate)
        .map((record) => ({
          id: record.id,
          date: record.date,
          playerId: record.playerId,
          playerName: record.playerName,
          fromClubId: record.fromClubId,
          toClubId: record.toClubId,
          fromLeague: record.fromClubId
            ? (getTeamLeagueId(record.fromClubId, {
                teamLeagueOverrides: current.teamLeagueOverrides,
              }) ?? teamById(record.fromClubId).league)
            : null,
          toLeague:
            getTeamLeagueId(record.toClubId, { teamLeagueOverrides: current.teamLeagueOverrides }) ??
            teamById(record.toClubId).league,
          fee: record.fee,
          type: record.type,
        }));
      const featuredTransfers = [...seasonTransfers]
        .sort(
          (a, b) =>
            (Number(b.fee) || 0) - (Number(a.fee) || 0) ||
            Number(a.type !== "permanent") - Number(b.type !== "permanent") ||
            b.date.localeCompare(a.date),
        )
        .slice(0, 12)
        .map(({ id, date, playerId, playerName, fromClubId, toClubId, fee, type }) => ({
          id,
          date,
          playerId,
          playerName,
          fromClubId,
          toClubId,
          fee,
          type,
        }));
        return { seasonTransfers, featuredTransfers };
      },
      {
        seasonTransfers: [] as any[],
        featuredTransfers: [] as any[],
      },
    );
    const movement = safeRolloverStage(
      "movements",
      () => calculateSavePromotionRelegation(current),
      fallbackPromotionRelegationResult(current),
    );
    const european = safeRolloverStage(
      "european-qualification",
      () => prepareEuropeanQualificationForNextSeason(current),
      current,
    );
    // Plazas sudamericanas de la próxima campaña desde tablas/copas actuales.
    const southAmericanQualification = safeRolloverStage(
      "south-american-qualification",
      () => ({
        seasonStartYear: dates.nextSeasonStartYear,
        ...selectSouthAmericanParticipants(
        {
          standings: current.standings,
          fixtures: current.fixtures,
          cupChampion: current.cupChampion,
          cupFixtures: current.cupFixtures,
          teamLeagueOverrides: current.teamLeagueOverrides,
        } as never,
          dates.nextSeasonStartYear,
        ),
      }),
      current.southAmericanQualification ?? {
        seasonStartYear: dates.nextSeasonStartYear,
        libertadores: [],
        sudamericana: [],
      },
    );
    const afcQualification = safeRolloverStage(
      "afc-qualification",
      () => ({
      seasonStartYear: dates.nextSeasonStartYear,
      participants: selectAfcParticipants(
        {
          standings: current.standings,
          fixtures: current.fixtures,
          cupChampion: current.cupChampion,
          cupFixtures: current.cupFixtures,
          teamLeagueOverrides: current.teamLeagueOverrides,
        } as never,
          dates.nextSeasonStartYear,
        ),
      }),
      current.afcQualification ?? {
        seasonStartYear: dates.nextSeasonStartYear,
        participants: [],
      },
    );
    // Fase L: supercopas/Concacaf/Mundial de la próxima campaña desde
    // campeones y tablas de la que termina (antes de limpiar el save).
    const faseLQualification = safeRolloverStage(
      "fase-l-qualification",
      () => prepareFaseLQualificationForNextSeason(current),
      current.faseLQualification ?? undefined,
    );
    // Estado doméstico: aislamiento por liga dentro de prepare; si aun así
    // fallara, reintento mínimo sin movimientos ni reservas continentales.
    // Un partido/liga suelto jamás revierte el cambio de temporada.
    let domestic: ReturnType<typeof prepareNextSeasonDomesticState>;
    try {
      domestic = prepareNextSeasonDomesticState(
        current,
        movement,
        european.europeanQualification,
        faseLQualification ?? null,
      );
    } catch (domesticError) {
      warnOnce(
        "season-rollover:domestic-state",
        "[season-rollover] estado doméstico falló; reintento mínimo sin movimientos ni reservas continentales.",
        domesticError,
      );
      domestic = prepareNextSeasonDomesticState(
        current,
        fallbackPromotionRelegationResult(current),
        undefined,
        null,
      );
    }

    emitProgress(options, "archive", 12, "Archivando clasificaciones, premios y goleadores…");
    const archiveBase = safeRolloverStage(
      "archive:build",
      () =>
        buildSeasonArchive({
          saveId,
          save: current,
          awards,
          awardWinners,
          playerSeasonRecords,
          featuredTransfers,
          seasonTransfers,
          nextSeasonEuropeanQualification: european.europeanQualification,
          topScorers,
          retirements: [],
          movement,
          derbyTitleFor: (homeId, awayId) => {
            try {
              return derbyFor(teamHelpers.teamById(homeId), teamHelpers.teamById(awayId))?.title;
            } catch {
              return undefined;
            }
          },
        }),
      { saveId, season: current.season } as ReturnType<typeof buildSeasonArchive>,
    );
    await safeRolloverStageAsync(
      "journal:archive",
      () =>
        persistJournal(journalKey, {
          version: JOURNAL_VERSION,
          saveId,
          fromSeason: current.season,
          toSeason: dates.toSeason,
          stage: "archive",
          updatedAt: new Date().toISOString(),
          hadArchive,
        }),
      undefined,
    );
    await yieldToUi();

    emitProgress(options, "progression", 22, "Aplicando progresión deportiva de fin de temporada…");
    // Los premios individuales son hitos de carrera. Sumarlos como trofeos de
    // temporada antes del cálculo permite que Balón de Oro, Bota/Pase de Oro y
    // premios continentales aporten una mejora moderada y persistente.
    const awardCountByPlayer = new Map<string, number>();
    for (const winner of awardWinners) {
      if (!winner.playerId) continue;
      awardCountByPlayer.set(winner.playerId, (awardCountByPlayer.get(winner.playerId) ?? 0) + 1);
    }
    safeRolloverStage("progression:award-trophies", () => {
    if (awardCountByPlayer.size > 0) {
      const state = usePlayersStore.getState();
      const nextStats = { ...(state.stats ?? {}) } as Record<string, any>;
      for (const [playerId, count] of awardCountByPlayer) {
        const currentStats = nextStats[playerId];
        if (!currentStats?.dynamicStats) continue;
        nextStats[playerId] = {
          ...currentStats,
          dynamicStats: {
            ...currentStats.dynamicStats,
            seasonTrophies:
              Math.max(0, Number(currentStats.dynamicStats.seasonTrophies) || 0) +
              Math.min(3, count),
          },
        };
      }
      usePlayersStore.setState({ stats: nextStats } as any);
    }
    }, undefined);
    safeRolloverStage("progression", () => applySeasonEndProgressionToAllPlayers(dates.seasonNumber), undefined);
    // Keep the market's OVR/potential index in sync with the progression layer
    // before AI contract decisions and retirement checks run.
    safeRolloverStage("progression:market-sync", () => {
    const progressedRaw = usePlayersStore.getState().getRawPlayers();
    for (const raw of progressedRaw as any[]) {
      const playerId = String(raw.ID);
      const marketPlayer = getMarketIndex().byId.get(playerId);
      if (!marketPlayer) continue;
      const rating = Number(raw.OVR);
      const potential = Number(raw.potential);
      const patch: Record<string, any> = {};
      if (Number.isFinite(rating) && rating > 0 && rating !== marketPlayer.ovr) patch.ovr = rating;
      if (Number.isFinite(potential) && potential > 0 && potential !== marketPlayer.potential)
        patch.potential = potential;
      if (Object.keys(patch).length) updatePlayer(playerId, patch);
    }
    }, undefined);
    await yieldToUi();

    emitProgress(options, "loans", 30, "Resolviendo cesiones y opciones de compra…");
    const loanReturns = safeRolloverStage(
      "loans",
      () =>
        resolveLoansEndOfSeason(dates.endDate, {
          excludePlayerIds: postSeasonTransferPlayerIds,
        }),
      [] as ReturnType<typeof resolveLoansEndOfSeason>,
    );
    await safeRolloverStageAsync("academy-loans", () => reconcileAcademyLoans(dates.endDate), undefined);
    safeRolloverStage("world-flush", () => flushWorldMoves(), undefined);
    await yieldToUi();

    emitProgress(options, "retirements", 38, "Evaluando retiradas y actualizando edades…");
    const statsNow = usePlayersStore.getState().stats ?? {};
    // Derive date-based ages from the real birthdates and increment only legacy
    // players without a birthdate; that avoids a double +1 for birthday players.
    usePlayersStore.setState({ currentDate: dates.nextStartDate } as any);
    const rawByIdHolder: { current: Map<string, any> } = { current: new Map() };
    safeRolloverStage("retirements:ages", () => {
    const rawAtNext = usePlayersStore.getState().getRawPlayers();
    const rawById = new Map(rawAtNext.map((player: any) => [String(player.ID), player]));
    rawByIdHolder.current = rawById;
    const nextStatsWithAge = { ...statsNow } as Record<string, any>;
    for (const raw of rawAtNext as any[]) {
      const playerId = String(raw.ID);
      const previous = nextStatsWithAge[playerId] ?? defaultStats();
      if (!raw.birthdate && previous.ageOverrideSeason !== dates.toSeason) {
        nextStatsWithAge[playerId] = {
          ...previous,
          ageOverride: Math.max(0, Number(previous.ageOverride ?? raw.Age ?? 0) + 1),
          ageOverrideSeason: dates.toSeason,
        };
      }
    }
    usePlayersStore.setState({ stats: nextStatsWithAge, currentDate: dates.nextStartDate } as any);
    const rawAtNextUpdated = usePlayersStore.getState().getRawPlayers();
    const ageById = new Map<string, number>(
      rawAtNextUpdated.map(
        (player: any) => [String(player.ID), Number(player.Age) || 0] as [string, number],
      ),
    );
    for (const player of getMarketIndex().byId.values()) {
      const age = ageById.get(player.id);
      if (age !== undefined && age > 0 && age !== player.age) updatePlayer(player.id, { age });
    }
    // Valor vivo: con OVR y edad ya sincronizados, el valor de mercado se
    // mueve hacia el objetivo actual (antes quedaba congelado y el mercado
    // se enfriaba en la segunda década). También cuenta temporadas libre.
    refreshMarketValues(Number(String(dates.nextStartDate).slice(0, 4)) || undefined);
    }, undefined);
    const rawById = rawByIdHolder.current;
    const retirements = safeRolloverStage(
      "retirements:select",
      () => {
    const candidates = Array.from(getMarketIndex().byId.values()).map((player: any) => {
      const stats = usePlayersStore.getState().stats?.[player.id];
      const raw = rawById.get(player.id) as any;
      const injuryDaysRemaining = stats?.injuredUntilDate
        ? Math.max(
            0,
            Math.ceil(
              (Date.parse(`${stats.injuredUntilDate}T00:00:00Z`) -
                Date.parse(`${dates.nextStartDate}T00:00:00Z`)) /
                86_400_000,
            ),
          )
        : 0;
      return {
        id: player.id,
        name: player.name,
        age: player.age,
        ovr: player.ovr,
        clubId: player.clubId,
        isGoalkeeper: player.group === "GK",
        isLegend: player.ovr >= 90 || Boolean(raw?.isLegend),
        injuryDaysRemaining,
        contractYearsLeft: player.contract.yearsLeft,
        alreadyRetired: Boolean(player.retired),
        freeSeasons: player.freeSeasons ?? 0,
      };
    });
    return selectSeasonRetirements(candidates, {
      seed: Number(current.calendarSeed ?? 1),
      season: current.season,
      retiredAt: dates.endDate,
    });
      },
      [] as RetiredPlayerRecord[],
    );
    const { ensurePlayersRetired } = await import("../transfers/PlayerIndex");
    safeRolloverStage(
      "retirements:apply",
      () => ensurePlayersRetired(retirements.map((retirement) => retirement.playerId)),
      undefined,
    );
    safeRolloverStage(
      "world-flush:retirements",
      () => {
        flushWorldMoves();
        syncUserLoanRoster();
      },
      undefined,
    );
    safeRolloverStage("retirements:reset-counters", () => {
      const statsAfterAge = usePlayersStore.getState().stats ?? {};
      const resetStats: Record<string, any> = {};
      for (const [playerId, previous] of Object.entries(statsAfterAge)) {
        resetStats[playerId] = safeRolloverStage(
          `retirements:reset:${playerId}`,
          () =>
            resetPlayerSeasonCounters(
              previous as any,
              defaultStats() as any,
              retroactiveRollover ? originalCurrentDate : dates.nextStartDate,
            ),
          previous as any,
        );
      }
      usePlayersStore.setState({ stats: resetStats, currentDate: dates.nextStartDate } as any);
      invalidateSquadsCache();
    }, undefined);
    await yieldToUi();

    // Las retiradas se deciden y se separan de las plantillas ANTES de que
    // expiren los contratos. Así un futbolista retirado no pasa fugazmente por
    // agentes libres ni recibe una renovación de la IA en este mismo cierre.
    emitProgress(options, "contracts", 50, "Procesando renovaciones y vencimientos de contrato…");
    const allTeams = getAllTeams({ teamLeagueOverrides: current.teamLeagueOverrides });
    // Fase H: los clubes pool materializados en ligas jugables también
    // renuevan contratos; sin esto su plantilla generada se disolvía por
    // vencimientos a las 2-3 temporadas aunque se mantuviera en la liga.
    const { isPoolTeamId } = await import("../leagueFormats/poolClubs");
    const contractClubIds = [
      ...allTeams.map((team) => team.id),
      ...Object.entries(current.teamLeagueOverrides ?? {})
        .filter(
          ([teamId, leagueId]) => isPoolTeamId(teamId) && !String(leagueId).startsWith("pool-"),
        )
        .map(([teamId]) => teamId),
    ];
    for (let i = 0; i < contractClubIds.length; i++) {
      const clubId = contractClubIds[i];
      if (clubId === current.myTeamId) continue;
      safeRolloverStage(
        `contracts:${clubId}`,
        () =>
          runClubContractCycle(clubId, {
            date: dates.endDate,
            phase: "late-season",
            reviewList: false,
            excludePlayerIds: postSeasonTransferPlayerIds,
          }),
        undefined,
      );
      if (i % 20 === 0) await yieldToUi();
    }
    safeRolloverStage(
      "contracts:advance",
      () =>
        advanceContracts(dates.endDate, {
          excludePlayerIds: postSeasonTransferPlayerIds,
          // Explícito desde el SaveGame: la protección del club del usuario
          // no puede depender de que el puente de React esté montado (sin
          // él, sus contratos se descontaban dos veces y salían libres en
          // masa; ver ContractEngine.advanceSeason).
          userClubId: current.myTeamId,
        }),
      undefined,
    );
    const userExpiries: Array<{ playerId: string; playerName: string; fromClubId: string }> = [];
    for (const player of safeRolloverStage(
      "contracts:user-squad",
      () => getClubPlayers(current.myTeamId),
      [] as ReturnType<typeof getClubPlayers>,
    )) {
      safeRolloverStage(`contracts:user:${player.id}`, () => {
      if (postSeasonTransferPlayerIds.has(player.id) || player.retired) return;
      const contract = player.contract;
      if (contract.yearsLeft <= 1) {
        userExpiries.push({
          playerId: player.id,
          playerName: player.name,
          fromClubId: current.myTeamId,
        });
        reassignPlayerClub(player.id, null, "free", { force: true });
        updatePlayer(player.id, {
          contract: { ...contract, yearsLeft: 0 },
          minutesShare: 0,
          transferListed: false,
          listReason: null,
          // Primera temporada sin club desde la expiración, igual que en
          // ContractEngine.advanceSeason para la IA.
          freeSeasons: Math.max(1, player.freeSeasons ?? 0),
          freeSinceYear: player.freeSinceYear ?? dates.nextSeasonStartYear,
        });
      } else {
        updatePlayer(player.id, { contract: { ...contract, yearsLeft: contract.yearsLeft - 1 } });
      }
      }, undefined);
    }
    safeRolloverStage(
      "world-flush:contracts",
      () => {
        flushWorldMoves();
        syncUserLoanRoster();
      },
      undefined,
    );
    await yieldToUi();

    emitProgress(options, "academy", 63, "Generando y promoviendo nuevos talentos…");
    const academySeason = dates.nextSeasonStartYear;
    const academyDate = dates.nextStartDate;
    const startedAcademyBatch = await safeRolloverStageAsync(
      "academy:begin-batch",
      () => beginAcademyAiFastForward(saveId, academyDate, current.myTeamId),
      false,
    );
    try {
      // Cantera pool incluida: intake/promociones aislados por fase; un
      // club pool sin GK (bug 16-12) no puede revertir el rollover.
      safeRolloverStage(
        "academy:intake",
        () => runAcademyAnnualIntakeForAllClubs(academyDate),
        undefined,
      );
      safeRolloverStage(
        "academy:promotions",
        () => runAcademyPreseasonPromotions(academyDate),
        undefined,
      );
      const academyFlushOk = await safeRolloverStageAsync(
        "academy:flush",
        () => flushAcademyAiPendingChanges(saveId),
        false,
      );
      if (!academyFlushOk)
        warnOnce(
          "season-rollover:academy-flush",
          "[season-rollover] no se pudieron guardar los cambios de cantera; se continúa el cambio de temporada.",
        );
    } finally {
      if (startedAcademyBatch)
        safeRolloverStage("academy:end-batch", () => endAcademyAiFastForward(saveId), undefined);
    }
    const academyStore = useAcademyStore.getState();
    await safeRolloverStageAsync(
      "academy:ensure-user-club",
      () =>
        academyStore.ensureClub(current.myTeamId, academySeason, academyDate, {
          fastForward: true,
          playLeagueMatch: false,
        }),
      undefined,
    );
    await safeRolloverStageAsync(
      "academy:user-intake",
      () => academyStore.addAnnualIntake(current.myTeamId, academySeason),
      undefined,
    );
    await safeRolloverStageAsync("academy-loans:preseason", () => reconcileAcademyLoans(academyDate), undefined);
    await safeRolloverStageAsync(
      "academy:persist",
      async () => {
        const academyAfter = await loadAcademySave(saveId);
        if (academyAfter) await saveAcademySave(academyAfter, saveId);
      },
      undefined,
    );
    await yieldToUi();

    emitProgress(
      options,
      "competitions",
      76,
      "Preparando las ligas y competiciones de la nueva temporada…",
    );
    const { getFinances: getCurrentFinances } = await import("../transfers/BudgetManager");
    const currentFinancialsBeforeLeagueChanges = new Map(
      allTeams.flatMap((team) => {
        const finance = safeRolloverStage(
          `finances:snapshot:${team.id}`,
          () => ({ ...getCurrentFinances(team.id) }),
          null,
        );
        return finance ? [[team.id, finance] as const] : [];
      }),
    );
    safeRolloverStage(
      "league-overrides:activate",
      () => setActiveTeamLeagueOverrides(domestic.teamLeagueOverrides),
      undefined,
    );
    // Fase H: todo club pool que la próxima temporada juega en una liga
    // jugable (ascendido o que se mantiene) entra con plantilla profesional
    // creíble y presupuesto de ascendido; si el usuario desciende a la
    // división pool, sus rivales de la «segunda simulada» también. Sin
    // esto el ascendido jugaba con juveniles de emergencia de media 48-52
    // y descendía matemáticamente.
    try {
      const { ensurePoolSquadsForSave } = await import("../poolSquads");
      ensurePoolSquadsForSave({
        teamLeagueOverrides: domestic.teamLeagueOverrides,
        myTeamId: current.myTeamId,
        season: dates.toSeason,
        calendarSeed: current.calendarSeed,
      });
      flushWorldMoves();
    } catch (poolError) {
      console.error(
        "[season-rollover] No se pudieron materializar los clubes pool ascendidos:",
        poolError,
      );
    }
    // Realismo de descenso: los clubes de IA que bajan de categoría suelen
    // perder alguna pieza importante por ambición, cláusulas y necesidad de
    // ajustar salarios. No se liberan jugadores automáticamente: se ponen en
    // venta 1-2 titulares de nivel alto para que el mercado pueda negociar su
    // salida durante la ventana, dejando intactos los clubes del usuario.
    const relegatedAiTeams = movement.movements
      .filter(
        (entry) => String(entry.reason).includes("relegation") && entry.teamId !== current.myTeamId,
      )
      .map((entry) => entry.teamId);
    for (const clubId of relegatedAiTeams) {
      safeRolloverStage(`relegated-listed:${clubId}`, () => {
      const squad = getClubPlayers(clubId)
        .filter(
          (player) =>
            !player.retired &&
            player.age <= 30 &&
            player.contract.yearsLeft > 1 &&
            !player.transferListed,
        )
        .sort((a, b) => b.ovr - a.ovr || b.value - a.value);
      if (squad.length < 1) return;
      const clubStrength = squad.reduce((sum, player) => sum + player.ovr, 0) / squad.length;
      const candidates = squad
        .filter((player) => player.ovr >= Math.max(76, clubStrength + 2))
        .slice(0, squad.length >= 20 ? 2 : 1);
      for (const player of candidates)
        updatePlayer(player.id, { transferListed: true, listReason: "needs-cash" });
      }, undefined);
    }
    safeRolloverStage("market:league-reassign", () => {
      for (const player of getMarketIndex().byId.values()) {
        if (!player.clubId || player.retired) continue;
        safeRolloverStage(`market:league-reassign:${player.id}`, () => {
          const leagueId = resolveTeamLeague(player.clubId!, {
            teamLeagueOverrides: domestic.teamLeagueOverrides,
          });
          if (leagueId && player.leagueId !== leagueId)
            reassignPlayerClub(player.id, player.clubId, leagueId, { force: true });
        }, undefined);
      }
    }, undefined);
    await safeRolloverStageAsync(
      "valid-ai-squads",
      () =>
        ensureValidAiSquads(
          allTeams.map((team) => team.id),
          domestic.teamLeagueOverrides,
          current.myTeamId,
          dates.nextStartDate,
        ),
      undefined,
    );
    safeRolloverStage(
      "world-flush:competitions",
      () => {
        flushWorldMoves();
        syncUserLoanRoster();
      },
      undefined,
    );

    emitProgress(
      options,
      "economy",
      87,
      "Liquidando ingresos, premios y presupuestos de la nueva temporada…",
    );
    const { getFinances, setFinances, setUserClubBridge } =
      await import("../transfers/BudgetManager");
    // Ensure the economy adapter always targets this career's user budget,
    // even when the market clock component is temporarily unmounted.
    const userFinanceBeforeEconomy = {
      budget: usePlayersStore.getState().budget,
      wageBudget: usePlayersStore.getState().wageBudget,
      wageBill: usePlayersStore.getState().wageBill,
    };
    try {
      setUserClubBridge({
        clubId: current.myTeamId,
        getBudget: () => usePlayersStore.getState().budget,
        setBudget: (value) => usePlayersStore.setState({ budget: Math.max(0, Math.round(value)) }),
        getWageBudget: () => usePlayersStore.getState().wageBudget,
        setWageBudget: (value) =>
          usePlayersStore.setState({ wageBudget: Math.max(0, Math.round(value)) }),
      });

      const rankedByLeague = new Map<string, Array<{ teamId: string }>>();
      for (const [leagueId, rows] of Object.entries(current.standings ?? {})) {
        const ranked = [...(rows ?? [])].sort(
          (a: any, b: any) =>
            (a.position != null && b.position != null
              ? Number(a.position) - Number(b.position)
              : 0) ||
            Number(b.points ?? 0) - Number(a.points ?? 0) ||
            Number(b.gd ?? 0) - Number(a.gd ?? 0) ||
            Number(b.gf ?? 0) - Number(a.gf ?? 0) ||
            Number(b.won ?? 0) - Number(a.won ?? 0) ||
            String(a.teamId).localeCompare(String(b.teamId)),
        );
        rankedByLeague.set(
          leagueId,
          ranked.map((row: any) => ({ teamId: String(row.teamId) })),
        );
      }
      const positionByTeam = new Map<
        string,
        { leagueId: string; position: number; size: number }
      >();
      for (const [leagueId, rows] of rankedByLeague) {
        rows.forEach((row, index) =>
          positionByTeam.set(row.teamId, { leagueId, position: index + 1, size: rows.length }),
        );
      }
      const teamIdsByCompetition = {
        ucl: new Set<string>([
          ...(current.ucl?.participants ?? []),
          ...(current.europeanQualification?.ucl ?? []),
        ]),
        uel: new Set<string>([
          ...(current.uel?.participants ?? []),
          ...(current.europeanQualification?.uel ?? []),
        ]),
        uecl: new Set<string>([
          ...(current.uecl?.participants ?? []),
          ...(current.europeanQualification?.uecl ?? []),
        ]),
      };
      const nextTeamIdsByCompetition = {
        ucl: new Set<string>(european.europeanQualification?.ucl ?? []),
        uel: new Set<string>(european.europeanQualification?.uel ?? []),
        uecl: new Set<string>(european.europeanQualification?.uecl ?? []),
      };
      const currentEuropeanFor = (teamId: string): "ucl" | "uel" | "uecl" | null =>
        teamIdsByCompetition.ucl.has(teamId)
          ? "ucl"
          : teamIdsByCompetition.uel.has(teamId)
            ? "uel"
            : teamIdsByCompetition.uecl.has(teamId)
              ? "uecl"
              : null;
      const nextEuropeanFor = (teamId: string): "ucl" | "uel" | "uecl" | null =>
        nextTeamIdsByCompetition.ucl.has(teamId)
          ? "ucl"
          : nextTeamIdsByCompetition.uel.has(teamId)
            ? "uel"
            : nextTeamIdsByCompetition.uecl.has(teamId)
              ? "uecl"
              : null;
      const currentCupWinners = new Set(
        Object.values(current.cupChampion ?? {}).filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      );
      // Premios continentales LIB/SUD/AFC en la liquidación: la IA cobra lo
      // mismo que el usuario cobra en vivo (participación + victoria + título).
      const continentalByTeam = new Map<
        string,
        { competition: "libertadores" | "sudamericana" | "afc"; wins: number }
      >();
      for (const [competition, state, fixtures] of [
        ["libertadores", current.libertadores, current.libertadoresFixtures],
        ["sudamericana", current.sudamericana, current.sudamericanaFixtures],
        ["afc", current.afc, current.afcFixtures],
      ] as const) {
        for (const teamId of state?.participants ?? []) {
          if (!continentalByTeam.has(teamId))
            continentalByTeam.set(teamId, { competition, wins: 0 });
        }
        for (const fixture of fixtures ?? []) {
          if (!fixture.result) continue;
          const winner =
            fixture.result.homeGoals > fixture.result.awayGoals
              ? fixture.homeId
              : fixture.result.awayGoals > fixture.result.homeGoals
                ? fixture.awayId
                : null;
          const entry = winner ? continentalByTeam.get(winner) : undefined;
          if (entry && entry.competition === competition) entry.wins += 1;
        }
      }
      const continentalChampionFor = (teamId: string) =>
        current.libertadoresChampion === teamId || current.libertadores?.champion === teamId
          ? ("libertadores" as const)
          : current.sudamericanaChampion === teamId || current.sudamericana?.champion === teamId
            ? ("sudamericana" as const)
            : current.afcChampion === teamId || current.afc?.champion === teamId
              ? ("afc" as const)
              : null;
      const movementsByTeam = new Map(
        movement.movements.map((entry) => [entry.teamId, entry] as const),
      );
      const financeInputs = allTeams.map((team) => {
        const finance = currentFinancialsBeforeLeagueChanges.get(team.id) ?? getFinances(team.id);
        const liveFinance = getFinances(team.id);
        const previousLeagueId = String(
          getTeamLeagueId(team.id, { teamLeagueOverrides: current.teamLeagueOverrides }) ??
            team.league,
        );
        const nextLeagueId = String(
          resolveTeamLeague(team.id, { teamLeagueOverrides: domestic.teamLeagueOverrides }) ??
            team.league,
        );
        const finalPosition = positionByTeam.get(team.id);
        const movementForTeam = movementsByTeam.get(team.id);
        const euroChampion: "ucl" | "uel" | "uecl" | null =
          current.uclChampion === team.id
            ? "ucl"
            : current.uelChampion === team.id
              ? "uel"
              : current.ueclChampion === team.id
                ? "uecl"
                : null;
        return {
          clubId: team.id,
          mode: team.id === current.myTeamId ? ("user" as const) : ("ai" as const),
          currentBudget: finance.budget,
          initialBudget: finance.initialBudget,
          wageBudget: finance.wageBudget,
          wageBill: liveFinance.wageBill,
          spent: finance.spent,
          earned: finance.earned,
          previousLeagueId,
          nextLeagueId,
          finalPosition: finalPosition?.position ?? null,
          leagueSize: finalPosition?.size ?? 20,
          promoted: Boolean(
            movementForTeam && String(movementForTeam.reason).includes("promotion"),
          ),
          relegated: Boolean(
            movementForTeam && String(movementForTeam.reason).includes("relegation"),
          ),
          wonDomesticCup: currentCupWinners.has(team.id),
          currentEuropeanCompetition: currentEuropeanFor(team.id),
          nextEuropeanCompetition: nextEuropeanFor(team.id),
          europeanChampion: euroChampion,
          userUclPrizeLedgerAlreadyPaid: (current.uclPrizesAwarded ?? []).includes("participation"),
          // Ledger de la competición europea que jugó el usuario: si ya
          // cobró la participación en vivo, la liquidación no la repite
          // (vale para Champions, Europa y Conference).
          userEuropeanPrizeLedgerAlreadyPaid: (() => {
            const comp = currentEuropeanFor(team.id);
            const ledger =
              comp === "ucl"
                ? current.uclPrizesAwarded
                : comp === "uel"
                  ? current.uelPrizesAwarded
                  : comp === "uecl"
                    ? current.ueclPrizesAwarded
                    : null;
            return comp ? (ledger ?? []).includes("participation") : true;
          })(),
          continentalCompetition: continentalByTeam.get(team.id)?.competition ?? null,
          continentalWins: continentalByTeam.get(team.id)?.wins ?? 0,
          continentalChampion: continentalChampionFor(team.id),
          // El usuario ya cobró en vivo vía ledger de premios continentales.
          continentalPrizeAlreadyPaid: team.id === current.myTeamId,
        };
      });
      lastRolloverStage = "economy:calculate";
      const economyResult = settleSeasonEconomyForCampaign(
        current.season,
        financeInputs,
        current.seasonEconomyLedger ?? [],
      );
      nextSeasonEconomyLedger = economyResult.ledger;
      if (!economyResult.skipped) {
        for (const update of economyResult.updates) {
          if (update.mode === "user") {
            usePlayersStore.setState({
              budget: update.budget,
              wageBudget: update.wageBudget,
              wageBill: update.wageBill,
            } as any);
            userFinanceSummary = {
              teamId: update.clubId,
              fromLeague: String(
                getTeamLeagueId(update.clubId, {
                  teamLeagueOverrides: current.teamLeagueOverrides,
                }) ?? "",
              ),
              toLeague: String(
                getTeamLeagueId(update.clubId, {
                  teamLeagueOverrides: domestic.teamLeagueOverrides,
                }) ?? "",
              ),
              previousBudget: update.previousBudget,
              nextBudget: update.budget,
              annualRevenue: update.appliedRevenue,
              promoted: Boolean(
                movementsByTeam.get(update.clubId) &&
                String(movementsByTeam.get(update.clubId)?.reason).includes("promotion"),
              ),
              relegated: Boolean(
                movementsByTeam.get(update.clubId) &&
                String(movementsByTeam.get(update.clubId)?.reason).includes("relegation"),
              ),
            };
            if (update.appliedRevenue > 0) {
              const sources = [
                update.breakdown.broadcastRevenue > 0 ? "derechos televisivos" : null,
                update.breakdown.leaguePositionPrize > 0
                  ? "premio por clasificación liguera"
                  : null,
                update.breakdown.domesticCupPrize > 0 ? "premio por ganar la copa nacional" : null,
                update.breakdown.europeanParticipationRevenue > 0
                  ? "participación en competiciones europeas"
                  : null,
                update.breakdown.europeanChampionPrize > 0
                  ? "premio por conquistar una competición europea"
                  : null,
                update.breakdown.nextSeasonCommercialRevenue > 0
                  ? "ingresos comerciales por clasificación europea"
                  : null,
              ].filter(Boolean);
              const sourceText = sources.length
                ? ` Conceptos incluidos: ${sources.join(", ")}.`
                : "";
              userFinanceIncomeNotice = {
                amount: update.appliedRevenue,
                message: `El club ha recibido ingresos por la liquidación económica de la temporada.${sourceText}`,
              };
            }
          }
          setFinances({
            clubId: update.clubId,
            budget: update.budget,
            initialBudget: update.initialBudget,
            totalBudget: update.totalBudget,
            wageBudget: update.wageBudget,
            wageBill: update.wageBill,
            spent: update.spent,
            earned: update.earned,
          });
        }
      }
    } catch (economyError) {
      // Annual income is non-critical to committing a playable new season. If a
      // migrated/corrupt club record breaks settlement, restore the exact
      // pre-economy budgets, leave the ledger unpaid, report it, and continue.
      console.error(
        "[season-rollover] La liquidación económica falló; se conservan los presupuestos previos y continúa el cambio de temporada.",
        economyError,
      );
      for (const finance of currentFinancialsBeforeLeagueChanges.values()) {
        safeRolloverStage(
          `economy:restore:${finance.clubId}`,
          () => setFinances({ ...finance }),
          undefined,
        );
      }
      usePlayersStore.setState(userFinanceBeforeEconomy as any);
      nextSeasonEconomyLedger = [...(current.seasonEconomyLedger ?? [])];
      economySettlementFailed = true;
      userFinanceSummary = undefined;
      userFinanceIncomeNotice = undefined;
      try {
        const { toast } = await import("sonner");
        toast.warning("La liquidación económica no se ha aplicado", {
          description:
            "Se han conservado los presupuestos anteriores para no bloquear el inicio de la nueva temporada.",
        });
      } catch {
        // A missing toast host must never prevent the season transition.
      }
    }

    // Multas del cociente mexicano (F3): los tres últimos pagan; el último
    // además queda excluido de la Liguilla (se aplica al generar el cuadro).
    let cocienteFineNotice: { amount: number; message: string } | undefined;
    if (cocienteSanctions.length > 0) {
      try {
        const { getFinances: getFinancesNow, setFinances: setFinancesNow } =
          await import("../transfers/BudgetManager");
        for (const sanction of cocienteSanctions) {
          const finance = getFinancesNow(sanction.teamId);
          setFinancesNow({
            ...finance,
            clubId: sanction.teamId,
            budget: Math.max(0, finance.budget - sanction.fine),
            totalBudget: Math.max(0, (finance.totalBudget ?? finance.budget) - sanction.fine),
            spent: (finance.spent ?? 0) + sanction.fine,
          });
          if (sanction.teamId === current.myTeamId) {
            const state = usePlayersStore.getState();
            usePlayersStore.setState({
              budget: Math.max(0, (state.budget ?? 0) - sanction.fine),
            } as any);
            cocienteFineNotice = {
              amount: sanction.fine,
              message: sanction.excludedFromLiguilla
                ? "Últimos del cociente: multa económica y exclusión de la Liguilla hasta salir del fondo de la tabla de cociente."
                : "Multa económica por acabar entre los tres últimos del cociente de la Liga MX.",
            };
          }
        }
      } catch (fineError) {
        console.error(
          "[season-rollover] No se pudieron aplicar las multas del cociente.",
          fineError,
        );
      }
    }

    await yieldToUi();

    lastRolloverStage = "next-save:assemble";
    const notifications: NonNullable<SaveGame["seasonNotifications"]> = [];
    if (userFinanceIncomeNotice && userFinanceIncomeNotice.amount > 0) {
      notifications.push(
        notification(
          "financial_income",
          dates.toSeason,
          dates.nextStartDate,
          userFinanceIncomeNotice.message,
          {
            id: `${dates.toSeason}:financial_income:season-economy:${current.myTeamId}`,
            teamId: current.myTeamId,
            amount: userFinanceIncomeNotice.amount,
            category: "Liquidación económica anual",
          },
        ),
      );
    }
    if (cocienteFineNotice) {
      notifications.push(
        notification(
          "financial_income",
          dates.toSeason,
          dates.nextStartDate,
          cocienteFineNotice.message,
          {
            id: `${dates.toSeason}:cociente-fine:${current.myTeamId}`,
            teamId: current.myTeamId,
            amount: cocienteFineNotice.amount,
            category: "Multa del cociente",
          },
        ),
      );
    }
    for (const expiry of userExpiries)
      notifications.push(
        notification(
          "contract_expired",
          dates.toSeason,
          dates.nextStartDate,
          `${expiry.playerName} ha terminado contrato y queda libre.`,
          { playerId: expiry.playerId, playerName: expiry.playerName, teamId: expiry.fromClubId },
        ),
      );
    for (const retirement of retirements.filter((entry) => entry.lastClubId === current.myTeamId)) {
      notifications.push(
        notification(
          "player_retired",
          dates.toSeason,
          dates.nextStartDate,
          `${retirement.playerName} se retira a los ${retirement.age} años.`,
          {
            playerId: retirement.playerId,
            playerName: retirement.playerName,
            teamId: current.myTeamId,
          },
        ),
      );
    }
    const myMovement = movement.movements.find((entry) => entry.teamId === current.myTeamId);
    if (myMovement && String(myMovement.reason).includes("promotion")) {
      notifications.push(
        notification(
          "promoted",
          dates.toSeason,
          dates.nextStartDate,
          `¡Ascendéis! ${teamById(current.myTeamId).name} jugará en ${domestic.myLeague} la próxima temporada.`,
          { teamId: current.myTeamId },
        ),
      );
    } else if (myMovement && String(myMovement.reason).includes("relegation")) {
      notifications.push(
        notification(
          "relegated",
          dates.toSeason,
          dates.nextStartDate,
          `${teamById(current.myTeamId).name} desciende y competirá en ${domestic.myLeague} la próxima temporada.`,
          { teamId: current.myTeamId },
        ),
      );
    }
    notifications.push(
      notification(
        "season_started",
        dates.toSeason,
        dates.nextStartDate,
        `Comienza la temporada ${dates.toSeason}. Se han actualizado las plantillas, los calendarios y las plazas europeas.`,
        { teamId: current.myTeamId },
      ),
    );

    const pendingRenewals = safeRolloverStage(
      "contracts:pending-renewals",
      () => getClubPlayers(current.myTeamId),
      [] as ReturnType<typeof getClubPlayers>,
    )
      .filter((player) => player.contract.yearsLeft <= 1 && !player.retired)
      .map((player) => ({
        playerId: player.id,
        playerName: player.name,
        yearsLeft: player.contract.yearsLeft,
        wage: player.contract.wage,
        expiresAt: `${dates.nextSeasonStartYear + 1}-06-30`,
        season: dates.toSeason,
      }));

    // Assemble compact line-ups from current ownership, never retaining retired,
    // transferred or loaned-out IDs from the previous campaign.
    const { getClubPlayers: clubPlayersNow } = await import("../transfers/PlayerIndex");
    const nextLineups: Record<string, string[]> = {};
    const nextSubstitutes: Record<string, string[]> = {};
    for (const team of safeRolloverStage(
      "lineups:teams",
      () => getAllTeams({ teamLeagueOverrides: domestic.teamLeagueOverrides }),
      allTeams,
    )) {
      safeRolloverStage(`lineups:${team.id}`, () => {
      const squad = clubPlayersNow(team.id).filter((player: any) => !player.retired);
      const sorted = [...squad].sort((a: any, b: any) => b.ovr - a.ovr || a.id.localeCompare(b.id));
      const previousXI = current.lineups?.[team.id] ?? [];
      const xi = previousXI
        .filter((id) => sorted.some((player: any) => player.id === id))
        .slice(0, 11);
      for (const player of sorted) {
        if (xi.length >= 11) break;
        if (!xi.includes(player.id)) xi.push(player.id);
      }
      nextLineups[team.id] = xi;
      nextSubstitutes[team.id] = sorted
        .map((player: any) => player.id)
        .filter((id) => !xi.includes(id))
        .slice(0, 12);
      }, undefined);
    }

    const movementNotifications = notifications;
    let nextSave: SaveGame = {
      ...current,
      ...domestic,
      season: dates.toSeason,
      currentDate: retroactiveRollover ? originalCurrentDate : dates.nextStartDate,
      myLeague: domestic.myLeague,
      teamLeagueOverrides: domestic.teamLeagueOverrides,
      associationCoefficientHistory: european.associationCoefficientHistory,
      europeanQualification: european.europeanQualification,
      lineups: nextLineups,
      substitutes: nextSubstitutes,
      suspensions: {},
      // Ledger de stats por temporada: reset al cambiar de campaña para que
      // IDs repetidos (continentales) no bloqueen la nueva temporada.
      statsCommittedFixtureIds: [],
      pendingBackgroundSims: [],
      ucl: null,
      uel: null,
      uecl: null,
      uclFixtures: [],
      uelFixtures: [],
      ueclFixtures: [],
      uclChampion: null,
      uelChampion: null,
      ueclChampion: null,
      uclPrizesAwarded: [],
      uelPrizesAwarded: [],
      ueclPrizesAwarded: [],
      libertadores: null,
      sudamericana: null,
      libertadoresFixtures: [],
      sudamericanaFixtures: [],
      libertadoresChampion: null,
      sudamericanaChampion: null,
      libertadoresPrizesAwarded: [],
      sudamericanaPrizesAwarded: [],
      southAmericanQualification,
      afc: null,
      afcFixtures: [],
      afcChampion: null,
      afcPrizesAwarded: [],
      afcQualification,
      faseL: null,
      faseLQualification,
      cupDrawPending: null,
      seasonRolloverLedger: [
        ...new Set([...(current.seasonRolloverLedger ?? []), current.season]),
      ].slice(-80),
      seasonEconomyVersion: 1,
      seasonEconomyLedger: economySettlementFailed
        ? nextSeasonEconomyLedger.slice(-80)
        : nextSeasonEconomyLedger.includes(current.season)
          ? nextSeasonEconomyLedger
          : [...nextSeasonEconomyLedger, current.season].slice(-80),
      retiredPlayers: [...(current.retiredPlayers ?? []), ...retirements].slice(-5000),
      seasonNotifications: [...(current.seasonNotifications ?? []), ...movementNotifications].slice(
        -250,
      ),
      pendingUserContractRenewals: pendingRenewals,
      leagueParallelTables: nextLeagueParallelTables,
      squadRoleRecalculationKey: undefined,
      academyEvents: current.academyEvents ?? [],
    };
    lastRolloverStage = "competitions:initialize-next-season";
    nextSave = safeRolloverStage("init:ucl", () => initializeChampionsCompetition(nextSave), nextSave);
    nextSave = safeRolloverStage("init:uel", () => initializeEuropeanCompetition(nextSave, "uel"), nextSave);
    nextSave = safeRolloverStage("init:uecl", () => initializeEuropeanCompetition(nextSave, "uecl"), nextSave);
    // El premio de participación se acredita con fecha 1 de julio de la nueva
    // campaña, justo al preparar las plazas, no al disputar la primera jornada.
    nextSave = safeRolloverStage("init:european-grant", () => grantEuropeanParticipationAtSeasonStart(nextSave), nextSave);
    nextSave = safeRolloverStage(
      "init:south-america",
      () => grantSouthAmericanParticipation(initializeSouthAmericanCompetitions(nextSave)),
      nextSave,
    );
    nextSave = safeRolloverStage(
      "init:afc",
      () => grantAfcParticipation(initializeAfcCompetition(nextSave)),
      nextSave,
    );
    nextSave = safeRolloverStage("init:fase-l", () => initializeFaseLCompetitions(nextSave), nextSave);
    nextSave = safeRolloverStage(
      "squad-roles",
      () => recalculateUserSquadRoles(nextSave, true, true),
      nextSave,
    );
    const archive = {
      ...archiveBase,
      retirements,
      ...(userFinanceSummary ? { financeSummary: userFinanceSummary } : {}),
    };
    lastRolloverStage = "archive:persist-final";
    try {
      await persistSeasonArchive(archive);
      archiveSaved = true;
    } catch (archiveError) {
      console.error(
        "[season-rollover] No se pudo guardar el historial de la temporada; se continúa sin el archivo histórico.",
        archiveError,
      );
      try {
        const { toast } = await import("sonner");
        toast.warning("La temporada se cerrará sin guardar el resumen histórico", {
          description:
            "El archivo de temporada no se ha podido persistir, pero no se bloqueará el inicio de la siguiente campaña.",
        });
      } catch {
        // Optional UI feedback must not block the transition.
      }
    }
    // The index only needs the archive keys, not deserialized archives. Loading
    // every year's full player-season records here caused another large memory
    // spike on top of the rollover checkpoint and the active save.
    const { getSeasonArchiveIndex } = await import("./seasonHistory");
    const archiveIndex = safeRolloverStage(
      "archive:index",
      () => getSeasonArchiveIndex(saveId),
      { count: 0, latestSeason: current.season },
    );
    nextSave.seasonHistoryIndex = {
      count: archiveIndex.count,
      latestSeason: archiveIndex.latestSeason ?? current.season,
      updatedAt: new Date().toISOString(),
    };

    // Publish the new SaveGame into the authoritative cache first, then rebuild
    // Zustand's user-facing league schedule from the new season. The official
    // fixtures inherit those exact dates, matching fresh-career initialization.
    usePlayersStore.setState({
      currentDate: nextSave.currentDate,
      pendingUserMatch: null,
      lastUserMatchResult: null,
      pendingCupDraw: false,
      pendingUclDraw: null,
      pendingDrawQueue: [],
      dismissedMatchIds: [],
    } as any);
    saveSave(nextSave);
    safeRolloverStage(
      "commit:generate-user-schedule",
      () => usePlayersStore.getState().generateLeagueSchedule(nextSave.myTeamId, nextSave.myLeague),
      undefined,
    );
    const scheduledUserFixtures = usePlayersStore.getState().fixtures ?? [];
    if (scheduledUserFixtures.length > 0) {
      const scheduledById = new Map(
        scheduledUserFixtures.map((fixture: any) => [fixture.id, fixture] as const),
      );
      const officialLeagueFixtures = (nextSave.fixtures?.[nextSave.myLeague] ?? []).map(
        (fixture: any) => {
          const scheduled: any = scheduledById.get(fixture.id);
          return scheduled
            ? {
                ...fixture,
                date: scheduled.date,
                matchday: scheduled.matchday,
                round: scheduled.round ?? fixture.round,
              }
            : fixture;
        },
      );
      nextSave = {
        ...nextSave,
        fixtures: { ...nextSave.fixtures, [nextSave.myLeague]: officialLeagueFixtures },
      };
    }
    usePlayersStore.setState({ currentDate: nextSave.currentDate } as any);
    // Mark this season boundary as already handled before unlocking MarketClock.
    // This prevents duplicate advanceSeason / end-of-season loans / preseason academy.
    lastRolloverStage = "market:mark-season-committed";
    const { markSeasonRolloverComplete } = await import("../transfers/MarketSimulation");
    // Fase M: currentDate es opcional en SaveGame; en este punto siempre se
    // fijó arriba (originalCurrentDate/nextStartDate). Fallback seguro al
    // inicio de la nueva temporada en vez de pasar undefined.
    safeRolloverStage(
      "market:mark-complete",
      () => markSeasonRolloverComplete(nextSave.currentDate ?? dates.nextStartDate),
      undefined,
    );
    safeRolloverStage(
      "market:sync-wages",
      () => {
        usePlayersStore.getState().syncWageStateFromMarket?.();
        invalidateSquadsCache();
      },
      undefined,
    );
    emitProgress(options, "commit", 92, "Guardando el mercado y preparando la confirmación final…");
    lastRolloverStage = "commit:save-market";
    // El sidecar de mercado es best-effort: si no se confirma, la
    // temporada cambia igual con el SaveGame nuevo persistido.
    const marketSaved = await safeRolloverStageAsync(
      "commit:save-market",
      () => saveTransferSystem(),
      false,
    );
    if (!marketSaved)
      warnOnce(
        "season-rollover:commit-market",
        "[season-rollover] el mercado no confirmó su guardado; se continúa con la nueva temporada.",
      );
    lastRolloverStage = "commit:publish-save";
    saveSave(nextSave);
    if (!persistCurrentSave(nextSave, { immediate: true })) {
      // Único punto esencial: reintentar liberando el checkpoint (decenas
      // de MB) por si el fallo es de cuota antes de darlo por imposible.
      warnOnce(
        "season-rollover:commit-retry",
        "[season-rollover] persistencia inicial falló; se libera el checkpoint y se reintenta.",
      );
      try {
        removeSaveItem(backupKey);
        removeSaveItem(journalKey);
        removeTransitionCheckpointSidecars(saveId, removeSaveItem);
        backup = null;
        await flushSaveStorage();
      } catch {
        // Liberar cuota es best-effort; el reintento decide.
      }
      saveSave(nextSave);
      if (!persistCurrentSave(nextSave, { immediate: true }))
        throw new Error("No se pudo persistir el guardado de la nueva temporada.");
    }
    lastRolloverStage = "commit:flush-save";
    await safeRolloverStageAsync("commit:flush", () => flushSaveStorage(), undefined);
    emitProgress(options, "commit", 96, "Confirmando el guardado de la nueva temporada…");
    // A partir de aquí la temporada YA está persistida: journal y limpieza
    // jamás pueden revertirla.
    await safeRolloverStageAsync(
      "journal:committed",
      () =>
        persistJournal(journalKey, {
          version: JOURNAL_VERSION,
          saveId,
          fromSeason: current.season,
          toSeason: dates.toSeason,
          stage: "committed",
          updatedAt: new Date().toISOString(),
          hadArchive,
        }),
      undefined,
    );
    safeRolloverStage(
      "commit:cleanup",
      () => {
        removeSaveItem(backupKey);
        removeSaveItem(journalKey);
        removeTransitionCheckpointSidecars(saveId, removeSaveItem);
      },
      undefined,
    );
    await safeRolloverStageAsync("commit:flush-final", () => flushSaveStorage(), undefined);
    emitProgress(options, "commit", 100, `Temporada ${dates.toSeason} preparada.`);
    return nextSave;
  } catch (error) {
    const errorDetails =
      error instanceof Error
        ? `${error.name}: ${error.message}${error.stack ? `\n${error.stack}` : ""}`
        : String(error);
    console.error(
      `[season-rollover] FALLÓ en la fase "${lastRolloverStage}". Se revierte al punto de recuperación.\n${errorDetails}`,
      error,
    );
    try {
      if (backup) {
        // Resolve large payloads only on rollback, never during the normal close.
        const rollbackBackup = resolveTransitionBackup(backup, getSaveItem);
        if (!rollbackBackup)
          throw new Error("No se pudo leer el checkpoint de recuperación de la temporada.");
        await rollbackFromBackup(rollbackBackup);
      } else {
        removeSaveItem(backupKey);
        removeSaveItem(journalKey);
        removeTransitionCheckpointSidecars(saveId, removeSaveItem);
        await flushSaveStorage();
      }
    } catch (rollbackError) {
      console.error("Error recuperando el checkpoint del cambio de temporada:", rollbackError);
    }
    if (worldAttached) detachWorldBridge();
    if (error instanceof Error) throw error;
    throw new Error("Falló el cambio de temporada por un error desconocido.");
  }
}
