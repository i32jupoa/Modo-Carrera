/**















 * Global player database (EA FC 26 JSON) + mutable season stats.















 */

import { create, type StoreApi, type UseBoundStore } from "zustand";

import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";

import playersData from "@/data/playersData";
import {
  RAW_CATALOG,
  baseClubIdForPlayer,
  isCatalogLoaded,
  loadCatalog,
  onCatalogLoaded,
} from "@/data/catalog";
import { getPlayer as getMarketPlayer } from "@/lib/transfers/PlayerIndex";
import {
  DYNAMIC_BY_ID,
  DYNAMIC_MARKET_BY_ID,
  clearAcademyRuntime,
  getCalledUpPlayers,
  getCalledUpRuntimeVersion,
} from "@/lib/academy/academyRuntime";
import { buildPositions } from "@/lib/positions";
import { deterministicFixtureResult, warnOnce } from "@/lib/fixtureFallback";
import { finalLineupIdsOf, participantIdsOf } from "@/lib/saveSlim";
import type { Position } from "@/data/players";

import {
  TEAMS,
  getAllTeams,
  teamById,
  findTeamById,
  findTeamStrict,
  type LeagueId,
  teamsByLeague,
  applyTeamRating,
  getLeagueTier,
  getTeamLeagueId,
} from "@/data/teams";
import {
  computeTeamRatingFromSquad,
  finalizeTeamRating,
  type RatedSquadMember,
} from "@/lib/teamRating";

import { bestStartingLineup, defaultLineup, type Player } from "@/data/players";
import {
  initializeDynamicStats,
  updatePlayerMatchStats,
  applyMonthlyProgression,
  applySeasonEndProgression,
  normalizeDynamicStats,
} from "@/lib/playerProgression";
import type { DynamicPlayerStats, PlayerAttributeRatings } from "@/types/playerStats";

import { addDaysToIso, GAME_START_DATE, isMarketOpenForIso } from "@/lib/transferWindows";
import {
  migrateUserWageBudget,
  normalizeUserWageBudget,
  preserveUserWageBudget,
  userWageBudgetBounds,
  wageReserveForBill,
} from "@/lib/transfers/SalaryBudget";
import {
  hydrateMarketPlayerSignals,
  hydrateMarketPlayerInjuries,
  hydrateMarketPlayerSquadRoles,
  registerMarketPlayerSquadRole,
  recordMarketAppearance,
  recordMarketInjury,
  resetMarketPlayerSignals,
} from "@/lib/transfers/MarketPlayerSignals";
import { nationalCupDateForSeason, nationalCupStartForSeason } from "@/lib/calendarRules";
import { recoverStamina, STAMINA_START } from "@/lib/liveMatch";
import { nextMoraleAfterMatch } from "@/lib/moraleForm";
import { recoveryNeededMinutes, recoveryState } from "@/lib/injuryRecovery";

import {
  buildFullLeagueSchedule,
  mergeScheduleWithPlayed,
  type ScheduleFixture,
} from "@/lib/leagueSchedule";
import { faseLProtectedDates, prepareFaseLQualification } from "@/lib/faseL";
import { rescheduleLeagueAroundSpecialFixtures } from "@/lib/fixtureScheduler";
import { deriveCareerCalendarSeed, getSeasonStartYear } from "@/lib/season/calendarFactory";

import { getCupFixtureDateIso, getEuropeanFixtureDateIso } from "@/lib/fixtureDates";
import type { Fixture } from "@/lib/season";

import type { SimResult } from "@/lib/simulation";

import {
  applyFixtureResult,
  involvesTeam,
  simulateScheduleFixtureFastDetailed,
  unplayedOnDate,
} from "@/lib/matchEngine";

import {
  loadSave,
  saveSave,
  advanceNationalCupsToDate,
  autoDrawForeignCups,
  completeNationalCupsThroughDate,
  simulateCupMatchdayLayered,
  simulateBackgroundLeaguesOnly,
  scheduleBackgroundCupsOnly,
  processScheduledBackgroundSims,
  fixCupDraws,
  isGlobalNationalCupRoundComplete,
  getSurvivingCupTeams,
  simulateUCLKnockoutMatchday,
  simulateUCLLeagueMatchday,
  simulateBackgroundUCLDay,
  simulatePendingUCLThroughDay,
  applyUCLLeagueDraw,
  applyUCLPlayoffDraw,
  applyUCLKnockoutDraw,
  initializeEuropeanCompetition,
  applyEuropeanLeagueDraw,
  applyEuropeanPlayoffDraw,
  applyEuropeanKnockoutDraw,
  simulatePendingEuropeanThroughDay,
  simulateSouthAmericanThroughDate,
  simulateAfcThroughDate,
  simulateFaseLThroughDate,
  type SaveGame,
  applyDailyMailboxMessages,
  commitCalendarScheduleResults,
  getCalendarMatchTeamData,
  simulatePromotionPlayoffsThroughDate,
} from "@/lib/store";
import { loadTactics } from "@/lib/teamTactics";
import {
  autoResolveNonUserDrawCeremonies,
  markDrawCeremony,
  type DrawCeremonyKey,
} from "@/lib/drawCeremonies";
import { isEuropeanQualifyingComplete } from "@/lib/drawChronology";

import { getCupStructureForCountry, initCup } from "@/lib/cups";

import {
  uclCalendarForSeason,
  uclStartForSeason,
  uclDayOffset,
  emptyTableEntry,
  assignUCLPots,
  sortUCLTable,
} from "@/data/ucl";

import { runSwissDraw, assignmentsToFixtures } from "@/lib/uclDraw";
import { europeanCalendar } from "@/data/europeanCompetitions";
import { getEuropeanParticipantsForSave } from "@/lib/season/europeanQualification";

import { LEAGUES, getPrimaryLeagueForCountry } from "@/data/teams";
import { syncWageBill } from "@/lib/transfers/BudgetManager";
import { estimateAnnualWage } from "@/lib/transfers/SalaryEngine";
import { getClubWageBill, getPlayer } from "@/lib/transfers/PlayerIndex";
import { renewUserPlayer, type UserRenewalInput } from "@/lib/transfers/ContractEngine";
import { saveTransferSystem } from "@/lib/transfers/Persistence";
import { isSaveWriteBlocked } from "@/lib/multiTabLock";
import { measureCalendarJumpPhase, recordCalendarJumpCounter } from "@/lib/calendarJumpProfiler";

// Fase M (troceo): tipos y valor de mercado extraídos a módulos propios;
// se importan para uso interno y se re-exportan para no romper importadores.
import {
  INITIAL_BUDGET,
  type FcPlayer,
  type PlayerStats,
  type StatCompetition,
  type TransferResult,
} from "@/store/playersStoreTypes";
import {
  formatEuro,
  marketValueEuros,
  marketValueMillions,
  POS_LABEL_ES,
  teamInitialBudget,
} from "@/store/playerMarketValue";

export {
  INITIAL_BUDGET,
  formatEuro,
  marketValueEuros,
  marketValueMillions,
  POS_LABEL_ES,
  teamInitialBudget,
};
export type { FcPlayer, PlayerStats, StatCompetition, TransferResult };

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

// La sincronización de cantera ocurre fuera del hilo síncrono del calendario.
// Se serializa y queda ligada al save activo para evitar que dos avances rápidos
// dupliquen un partido o que una carrera antigua escriba sobre una nueva.
const CURRENT_SAVE_ID_STORAGE_KEY = "fcsim:save:current";
let academySyncQueue: Promise<void> = Promise.resolve();
let academyAiMatchdayQueue: Promise<void> = Promise.resolve();
const calendarJumpBackgroundErrors: Array<{ task: string; error: unknown }> = [];

/** Limpia fallos de tareas encoladas antes de iniciar un salto nuevo. */
export function clearCalendarJumpBackgroundErrors(): void {
  calendarJumpBackgroundErrors.length = 0;
}

function queueActiveAcademySync(
  teamId: string | null,
  targetDate: string,
  playLeagueMatch = false,
  leagueFixtures: readonly ScheduleFixture[] = [],
  fastForward = false,
): void {
  if (!teamId || typeof window === "undefined") return;
  const isMonthBoundary = targetDate.slice(8, 10) === "01";
  const saveId = window.localStorage.getItem(CURRENT_SAVE_ID_STORAGE_KEY);
  if (!saveId) return;

  // El canterano del usuario se procesa primero y sólo en partido de Liga o
  // al inicio de mes; no se retrasa por el procesamiento de otras academias.
  if (playLeagueMatch || isMonthBoundary) {
    academySyncQueue = academySyncQueue
      .then(() =>
        measureCalendarJumpPhase("simulation.academy.user", async () => {
          if (window.localStorage.getItem(CURRENT_SAVE_ID_STORAGE_KEY) !== saveId) return;
          const { useAcademyStore } = await import("@/lib/academy/academyStore");
          if (window.localStorage.getItem(CURRENT_SAVE_ID_STORAGE_KEY) !== saveId) return;
          await useAcademyStore
            .getState()
            .ensureClub(teamId, Number(targetDate.slice(0, 4)), targetDate, {
              playLeagueMatch,
              fastForward,
            });
        }),
      )
      .catch((error) => {
        if (fastForward) calendarJumpBackgroundErrors.push({ task: "cantera del usuario", error });
        console.warn("[advanceTime] user academy sync failed:", error);
      });
  }

  // Las academias de la IA tienen su propia cola. Los trabajos se trocean en
  // tareas pequeñas y persisten una sola vez por jornada, sin frenar el clic.
  academyAiMatchdayQueue = academyAiMatchdayQueue
    .then(() =>
      measureCalendarJumpPhase("simulation.academy.ai", async () => {
        if (window.localStorage.getItem(CURRENT_SAVE_ID_STORAGE_KEY) !== saveId) return;
        const { simulateAiAcademiesForDate } =
          await import("@/lib/academy/academyAiMatchdayRunner");
        if (window.localStorage.getItem(CURRENT_SAVE_ID_STORAGE_KEY) !== saveId) return;
        await simulateAiAcademiesForDate({
          saveId,
          date: targetDate,
          userTeamId: teamId,
          userLeagueFixtures: leagueFixtures,
          fastForward,
        });
      }),
    )
    .catch((error) => {
      if (fastForward) calendarJumpBackgroundErrors.push({ task: "canteras de la IA", error });
      console.warn("[advanceTime] AI academy simulation failed:", error);
    });
}

// ...

// Fase M: FcPlayer/PlayerStats/INITIAL_BUDGET y demás tipos viven en
// playersStoreTypes.ts (re-exportados arriba); aquí solo queda el re-export
// histórico de GAME_START_DATE.
export { GAME_START_DATE } from "@/lib/transferWindows";

/**
 * Detalle del catálogo: ES el array vivo `RAW_CATALOG` (vía `playersData`),
 * vacío hasta `loadCatalog()` y rellenado en sitio al llegar (fase I-B).
 * NUNCA copiarlo (`slice`/`map`/`filter` a una variable de módulo): una
 * copia hecha al importar, con el catálogo aún vacío en el navegador,
 * queda desenganchada para siempre y todo el juego se queda sin
 * jugadores (bug tras la fase M: ni Ceuta ni ningún equipo tenía
 * plantilla, aunque los chunks sí cargaban). Las edades se mutan en
 * sitio sobre los registros; quien necesite una lista nueva la crea al
 * leer (`getRawPlayers`/`searchMarket` ya devuelven arrays nuevos).
 */
const RAW_PLAYERS = playersData as FcPlayer[];

/**
 * Tamaño REAL del detalle cargado (0 hasta que llega el catálogo).
 * Antes salía del índice ligero y enmascaraba un catálogo vacío en el
 * gate de carga; el índice sigue disponible como `CATALOG_PLAYER_COUNT`
 * en `@/data/catalog` para quien solo necesite el tamaño del dataset.
 */
export let PLAYERS_DB_SIZE = RAW_PLAYERS.length;

type Ymd = { year: number; month: number; day: number };

/** Parseo manual equivalente a /^(\d{4})-(\d{1,2})-(\d{1,2})$/ sin regex:
 *  se ejecuta sobre ~25.000 jugadores en cada avance de día. */
function parseYmd(value: string | undefined): Ymd | null {
  if (!value) return null;
  const firstDash = value.indexOf("-");
  if (firstDash !== 4) return null;
  const secondDash = value.indexOf("-", firstDash + 1);
  if (secondDash < 0) return null;
  const yearPart = value.slice(0, 4);
  const monthPart = value.slice(firstDash + 1, secondDash);
  const dayPart = value.slice(secondDash + 1);
  if (monthPart.length < 1 || monthPart.length > 2 || dayPart.length < 1 || dayPart.length > 2)
    return null;
  for (const part of [yearPart, monthPart, dayPart]) {
    for (let i = 0; i < part.length; i += 1) {
      const code = part.charCodeAt(i);
      if (code < 48 || code > 57) return null;
    }
  }
  const year = Number(yearPart);
  const month = Number(monthPart);
  const day = Number(dayPart);
  if (!year || !month || !day) return null;
  return { year, month, day };
}

function ageFromYmd(birth: Ymd, current: Ymd): number {
  let age = current.year - birth.year;
  // Los nacidos el 29 de febrero cumplen años el 28 de febrero en años no bisiestos.
  const isLeapYear =
    (current.year % 4 === 0 && current.year % 100 !== 0) || current.year % 400 === 0;
  const anniversaryDay = birth.month === 2 && birth.day === 29 && !isLeapYear ? 28 : birth.day;
  if (current.month < birth.month || (current.month === birth.month && current.day < anniversaryDay))
    age -= 1;
  return Math.max(0, age);
}

/** Días desde época civil (algoritmo de Hinnant), sin asignar Date. */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe;
}

/** Calcula la edad real de un jugador para una fecha concreta de la partida.
 *  Si no existe fecha de nacimiento, conserva la edad del dataset como fallback. */
const BIRTHDATE_STRING_CACHE = new Map<string, Ymd | null>();
export function playerAgeAtDate(
  birthdate: string | undefined,
  currentDate: string | undefined,
  fallbackAge: number,
): number {
  let birth: Ymd | null | undefined;
  if (birthdate) {
    birth = BIRTHDATE_STRING_CACHE.get(String(birthdate));
    if (birth === undefined) {
      birth = parseYmd(String(birthdate));
      if (BIRTHDATE_STRING_CACHE.size > 40000) BIRTHDATE_STRING_CACHE.clear();
      BIRTHDATE_STRING_CACHE.set(String(birthdate), birth);
    }
  }
  const current = parseYmd(currentDate ? String(currentDate) : undefined);
  if (!birth || !current) return Math.max(0, Math.trunc(Number(fallbackAge) || 0));
  return ageFromYmd(birth, current);
}

let cachedAgeDate: string | null = null;
/** Fecha de nacimiento ya parseada por registro (inmutable en el catálogo). */
const BIRTHDATE_YMD_CACHE = new WeakMap<object, Ymd | null>();
/**
 * Índice de cumpleaños MM-DD -> jugadores (salto largo 29-12-2026).
 * Avanzar un día solo cambia la edad de quien cumple años ese día;
 * recorrer los ~24.800 registros a diario era trabajo tirado. Solo se
 * usa en el paso exacto de +1 día desde la última fecha sincronizada;
 * cualquier otro salto (carga, nueva partida, retroceso) hace la pasada
 * completa de siempre. Los nacidos el 29-02 cumplen el 28-02 en años
 * no bisiestos (ageFromYmd), así que ese día se procesan ambos cubos.
 */
let birthdayIndex: Map<string, FcPlayer[]> | null = null;
let birthdayIndexSize = -1;

function buildBirthdayIndex(): Map<string, FcPlayer[]> {
  const index = new Map<string, FcPlayer[]>();
  for (const player of RAW_PLAYERS) {
    if (!player.birthdate) continue;
    let birth = BIRTHDATE_YMD_CACHE.get(player);
    if (birth === undefined) {
      birth = parseYmd(String(player.birthdate));
      BIRTHDATE_YMD_CACHE.set(player, birth);
    }
    if (!birth) continue;
    const key = `${birth.month}-${birth.day}`;
    const bucket = index.get(key);
    if (bucket) bucket.push(player);
    else index.set(key, [player]);
  }
  birthdayIndex = index;
  birthdayIndexSize = RAW_PLAYERS.length;
  return index;
}

/** Actualiza las edades de la base central mutando los registros en sitio. */
function syncPlayerAgesForDate(currentDate: string): void {
  if (!currentDate || cachedAgeDate === currentDate) return;
  // Sin detalle cargado no hay edades que sincronizar y, sobre todo, no
  // se marca la fecha como hecha: al llegar el catálogo hay que aplicar
  // la edad real sobre los registros recién llegados.
  if (RAW_PLAYERS.length === 0) return;
  const current = parseYmd(currentDate);
  if (!current) return;

  const previous = cachedAgeDate ? parseYmd(cachedAgeDate) : null;
  const isNextDay =
    previous !== null &&
    daysFromCivil(current.year, current.month, current.day) -
      daysFromCivil(previous.year, previous.month, previous.day) ===
      1;
  if (isNextDay) {
    const index =
      birthdayIndex && birthdayIndexSize === RAW_PLAYERS.length
        ? birthdayIndex
        : buildBirthdayIndex();
    const buckets = [`${current.month}-${current.day}`];
    const isLeapYear =
      (current.year % 4 === 0 && current.year % 100 !== 0) || current.year % 400 === 0;
    if (current.month === 2 && current.day === 28 && !isLeapYear) buckets.push("2-29");
    for (const key of buckets) {
      for (const player of index.get(key) ?? []) {
        const birth = BIRTHDATE_YMD_CACHE.get(player);
        if (birth) player.Age = ageFromYmd(birth, current);
      }
    }
    cachedAgeDate = currentDate;
    return;
  }

  for (const player of RAW_PLAYERS) {
    if (!player.birthdate) continue;
    let birth = BIRTHDATE_YMD_CACHE.get(player);
    if (birth === undefined) {
      birth = parseYmd(String(player.birthdate));
      BIRTHDATE_YMD_CACHE.set(player, birth);
    }
    if (birth) player.Age = ageFromYmd(birth, current);
  }

  // Nada de `RAW_PLAYERS = RAW_PLAYERS.slice()` para forzar renders:
  // desenganchaba la copia del array vivo del catálogo (ver RAW_PLAYERS).
  // Tampoco se limpia SQUAD_CACHE: las plantillas cacheadas contienen los
  // mismos registros mutados en sitio, solo cambia su edad.
  cachedAgeDate = currentDate;
}

const TEAM_NAME_TO_ID: Record<string, string> = Object.fromEntries(
  TEAMS.map((t) => [t.name, t.id]),
);

const PLAYERS_BY_TEAM: Record<string, FcPlayer[]> = {};

/** Club inicial exacto del registro de la base de datos. Nunca usa
 * coincidencias parciales (Barcelona SC no puede convertirse en FC Barcelona).
 * Fase I-B: para jugadores del dataset el club viene precalculado en el
 * índice ligero; el emparejamiento estricto queda para dinámicos/cantera. */
const dynamicBaseClubCache = new Map<string, string | null>();

function baseClubId(p: FcPlayer): string | null {
  const cacheKey = String(p.ID);
  const isDynamic = DYNAMIC_BY_ID.has(cacheKey);
  if (isDynamic && dynamicBaseClubCache.has(cacheKey)) {
    return dynamicBaseClubCache.get(cacheKey) ?? null;
  }
  const resolved = baseClubIdForPlayer(p.ID) ?? findTeamStrict(p.Team, p.League)?.id ?? null;
  if (resolved) {
    if (isDynamic) dynamicBaseClubCache.set(cacheKey, resolved);
    return resolved;
  }
  // Jugador dinámico (cantera/materialización) de un club pool: el
  // emparejamiento estricto del catálogo no conoce clubes pool, así que el
  // jugador era invisible para la plantilla de su club. Solo para dinámicos
  // (sin club precalculado en el índice) se resuelve por alias inequívoco
  // de nombre; los jugadores del dataset no cambian de club por esta vía.
  if ((p as any).poolClubId) {
    const clubId = String((p as any).poolClubId);
    if (isDynamic) dynamicBaseClubCache.set(cacheKey, clubId);
    return clubId;
  }
  if (!p.Team || !isDynamic) return null;
  const byAlias = findTeamById(p.Team.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const clubId = byAlias && byAlias.name === p.Team ? byAlias.id : null;
  dynamicBaseClubCache.set(cacheKey, clubId);
  return clubId;
}

export function baseClubOfPlayer(playerId: string): string | null {
  const raw = FC_BY_ID.get(playerId) ?? DYNAMIC_BY_ID.get(playerId);
  return raw ? baseClubId(raw) : null;
}

export function fcPlayerById(playerId: string): FcPlayer | undefined {
  return FC_BY_ID.get(playerId) ?? DYNAMIC_BY_ID.get(playerId);
}

/**
 * Vista dinámica de UN jugador (media/edad/atributos actuales), sin
 * materializar el catálogo entero con getRawPlayers(). Carga rápida
 * 2026-12-30: Equipo de la jornada solo necesita los ids con nota.
 */
export function dynamicFcPlayerById(playerId: string): FcPlayer | undefined {
  const raw = fcPlayerById(playerId);
  if (!raw || (raw as any).retired || getMarketPlayer(String(raw.ID))?.retired) return undefined;
  const state = usePlayersStore.getState();
  syncPlayerAgesForDate(state.currentDate);
  return dynamicFcPlayerView(raw, state.stats[String(raw.ID)]);
}

const FC_BY_ID = new Map<string, FcPlayer>();

/**
 * (Re)construye los índices del catálogo. Fase I-B: al importar el módulo
 * el detalle aún no está cargado (índices vacíos, sin resolver el club de
 * 24.931 jugadores ni en cliente ni en SSR); se reconstruyen al terminar
 * `loadCatalog()` con el club precalculado del índice ligero.
 */
function buildCatalogIndexes(): void {
  for (const key of Object.keys(PLAYERS_BY_TEAM)) delete PLAYERS_BY_TEAM[key];
  FC_BY_ID.clear();
  for (const p of RAW_PLAYERS) {
    FC_BY_ID.set(String(p.ID), p);
    const teamKey = baseClubId(p);
    if (!teamKey) continue;
    if (!PLAYERS_BY_TEAM[teamKey]) PLAYERS_BY_TEAM[teamKey] = [];
    PLAYERS_BY_TEAM[teamKey].push(p);
  }
  PLAYERS_DB_SIZE = RAW_PLAYERS.length;
}

buildCatalogIndexes();

export function registerDynamicPlayer(player: FcPlayer, stats?: PlayerStats): void {
  const id = String(player.ID);
  if (FC_BY_ID.has(id) && !DYNAMIC_BY_ID.has(id)) {
    throw new Error(`ID de jugador dinámico en conflicto con playersData: ${id}`);
  }
  DYNAMIC_BY_ID.set(id, { ...player });
  if (typeof usePlayersStore !== "undefined") {
    const current = usePlayersStore.getState();
    usePlayersStore.setState({
      dynamicPlayers: { ...(current.dynamicPlayers ?? {}), [id]: { ...player } },
    });
  }
  DYNAMICS_INDEX_SIZE = -1;
  invalidateSquadCachesForTeams([baseClubId(player), (player as any).poolClubId]);
  if (stats) {
    const state = usePlayersStore.getState();
    usePlayersStore.setState({ stats: { ...state.stats, [id]: stats } });
  }
  const club = baseClubId(player);
  if (club) recomputeTeamRating(club);
}

export function unregisterDynamicPlayer(playerId: string): void {
  const id = String(playerId);
  const current = DYNAMIC_BY_ID.get(id);
  dynamicBaseClubCache.delete(id);
  DYNAMIC_BY_ID.delete(id);
  if (typeof usePlayersStore !== "undefined") {
    const state = usePlayersStore.getState();
    const nextDynamic = { ...(state.dynamicPlayers ?? {}) };
    delete nextDynamic[id];
    usePlayersStore.setState({ dynamicPlayers: nextDynamic });
  }
  if (!current) return;
  DYNAMICS_INDEX_SIZE = -1;
  invalidateSquadCachesForTeams([baseClubId(current), (current as any).poolClubId]);
  const club = baseClubId(current);
  if (club) recomputeTeamRating(club);
}

export function getDynamicPlayers(): FcPlayer[] {
  return Array.from(DYNAMIC_BY_ID.values());
}

export function getDynamicPlayer(playerId: string): FcPlayer | undefined {
  return DYNAMIC_BY_ID.get(String(playerId));
}

export function clearDynamicPlayers(): void {
  dynamicBaseClubCache.clear();
  DYNAMICS_INDEX_SIZE = -1;
  clearAcademyRuntime();
  SQUAD_CACHE = new Map();
  CLUB_MEMBERSHIP_VERSION += 1;
  SIM_SQUAD_VIEW_CACHE.clear();
}

function restoreDynamicPlayers(players: Record<string, FcPlayer>): void {
  dynamicBaseClubCache.clear();
  DYNAMICS_INDEX_SIZE = -1;
  DYNAMIC_BY_ID.clear();
  for (const [id, player] of Object.entries(players || {})) {
    if (!FC_BY_ID.has(String(id))) DYNAMIC_BY_ID.set(String(id), player);
  }
  SQUAD_CACHE = new Map();
  CLUB_MEMBERSHIP_VERSION += 1;
  SIM_SQUAD_VIEW_CACHE.clear();
}

// ============================================================================
// REGISTRO CENTRAL DE PLANTILLAS
// ----------------------------------------------------------------------------
// `PLAYERS_BY_TEAM` refleja los datos base del JSON. Los traspasos (de la IA o
// del usuario) se guardan como "overrides" jugador -> club, de modo que toda la
// aplicación vea siempre la plantilla real y no la del arranque de la partida.
// Un club vacío ("") significa agente libre.
// ============================================================================

/** Overrides vivos: id de jugador -> id de club ("" = agente libre). */
let CLUB_OVERRIDES: Record<string, string> = {};
/** Caché de plantillas ya calculadas; se invalida al cambiar los overrides. */
let SQUAD_CACHE = new Map<string, FcPlayer[]>();

/**
 * Índices por club para reconstruir una plantilla sin escanear todos los
 * overrides ni todos los dinámicos (ambos crecen temporada a temporada).
 * El de overrides se mantiene en setPlayerClub/setClubOverrides/
 * resetClubOverrides; el de dinámicos se reconstruye cuando cambia el
 * tamaño de DYNAMIC_BY_ID (hay escrituras directas fuera de este módulo)
 * o cuando register/unregister lo invalidan explícitamente.
 */
let OVERRIDES_BY_TEAM = new Map<string, Set<string>>();
let DYNAMICS_BY_CLUB = new Map<string, Set<string>>();
let DYNAMICS_INDEX_SIZE = -1;

function rebuildOverridesIndex(): void {
  OVERRIDES_BY_TEAM = new Map();
  for (const [playerId, teamId] of Object.entries(CLUB_OVERRIDES)) {
    if (!teamId) continue;
    let bucket = OVERRIDES_BY_TEAM.get(teamId);
    if (!bucket) OVERRIDES_BY_TEAM.set(teamId, (bucket = new Set()));
    bucket.add(playerId);
  }
}

function dynamicsIndex(): Map<string, Set<string>> {
  if (DYNAMICS_INDEX_SIZE !== DYNAMIC_BY_ID.size) {
    DYNAMICS_BY_CLUB = new Map();
    for (const player of DYNAMIC_BY_ID.values()) {
      const clubId = (player as any).poolClubId ?? baseClubId(player);
      if (!clubId) continue;
      let bucket = DYNAMICS_BY_CLUB.get(clubId);
      if (!bucket) DYNAMICS_BY_CLUB.set(clubId, (bucket = new Set()));
      bucket.add(String(player.ID));
    }
    DYNAMICS_INDEX_SIZE = DYNAMIC_BY_ID.size;
  }
  return DYNAMICS_BY_CLUB;
}

/** Versión de pertenencia por club: sube solo en los clubes afectados. */
const TEAM_MEMBERSHIP_VERSION = new Map<string, number>();

/** Invalidación dirigida: solo los clubes afectados, sin tumbar el resto. */
function invalidateSquadCachesForTeams(teamIds: Iterable<string | null | undefined>): void {
  for (const teamId of teamIds) {
    if (!teamId) continue;
    SQUAD_CACHE.delete(teamId);
    SIM_SQUAD_VIEW_CACHE.delete(teamId);
    TEAM_MEMBERSHIP_VERSION.set(teamId, (TEAM_MEMBERSHIP_VERSION.get(teamId) ?? 0) + 1);
  }
}

/**
 * Versión de la plantilla de un club para cachés externas (once CPU):
 * cambia si entra/sale un jugador de ese club o si se recarga el mundo.
 */
export function getTeamMembershipVersion(teamId: string): number {
  return CLUB_MEMBERSHIP_VERSION * 1_000_000 + (TEAM_MEMBERSHIP_VERSION.get(teamId) ?? 0);
}

// Vista de Player ya convertida para el simulador. `getSimSquad()` se llama
// muchas veces por partido (XI, banquillo, lesiones, previews). Mientras el
// objeto `stats` no cambie podemos reutilizar el mismo array y evitar volver a
// mapear + ordenar toda la plantilla en cada acceso.
let CLUB_MEMBERSHIP_VERSION = 0;
/**
 * Devuelve un XI equilibrado para la simulación rápida del calendario.
 * El orden natural de getSimSquad agrupa posiciones (GK, DEF, MID, FWD),
 * así que tomar slice(0, 11) podía seleccionar casi solo defensas; y pasar
 * [] a getSimXI devolvía siempre una alineación vacía y un 0-0 de respaldo.
 */
export function calendarLineupIds(squad: Player[]): string[] {
  // La IA no debe inventar demarcaciones: un MCD como Tchouaméni no puede
  // aparecer de lateral derecho solo porque su media sea alta. Construimos
  // el XI con posiciones registradas y dejamos las adaptaciones a la táctica
  // únicamente cuando el jugador tenga esa posición secundaria explícita.
  const byRating = (a: Player, b: Player) =>
    Number(b.rating ?? (b as Player & { OVR?: number }).OVR ?? 0) -
    Number(a.rating ?? (a as Player & { OVR?: number }).OVR ?? 0);
  const normalized = (player: Player): string[] =>
    (player.positions ?? []).map((value) => {
      const p = String(value).toUpperCase();
      const aliases: Record<string, string> = {
        POR: "GK",
        CB: "DFC",
        RB: "LD",
        LB: "LI",
        RWB: "LD",
        LWB: "LI",
        CDM: "MCD",
        CM: "MC",
        CAM: "MCO",
        RM: "MD",
        LM: "MI",
        RW: "ED",
        LW: "EI",
        ST: "DC",
        CF: "MCO",
      };
      return aliases[p] ?? p;
    });
  const sorted = [...(squad ?? [])].filter((p) => !(p as any).retired).sort(byRating);
  const selected: Player[] = [];
  const used = new Set<string>();
  const take = (allowed: readonly string[], count: number) => {
    for (const player of sorted) {
      if (count <= 0 || selected.length >= 11) break;
      const id = String(player.id);
      if (used.has(id) || !normalized(player).some((position) => allowed.includes(position)))
        continue;
      selected.push(player);
      used.add(id);
      count--;
    }
  };
  take(["GK"], 1);
  take(["DFC", "LD", "LI"], 4);
  take(["MCD", "MC", "MCO", "MD", "MI"], 3);
  take(["ED", "EI", "DC"], 3);
  // If a roster is incomplete, fill only from unselected outfield players.
  // This is a last-resort numerical fallback, not a position assignment: the
  // match engine receives the player's real positions and applies penalties.
  for (const player of sorted) {
    if (selected.length >= 11) break;
    const id = String(player.id);
    if (!used.has(id) && !normalized(player).includes("GK")) {
      selected.push(player);
      used.add(id);
    }
  }
  return selected.map((player) => String(player.id));
}

/**
 * Simula un partido de liga del calendario con el once y la formación REALES de
 * cada club (alineación guardada del usuario / selección por posiciones de la
 * IA), en lugar del once genérico de `calendarLineupIds`. Ese once genérico no
 * conocía la formación, así que al mostrarlo sobre el campo (4-4-2 por defecto)
 * aparecían, por ejemplo, centrales de delanteros o extremos de mediocentros.
 * Si no hay partida cargada se cae al once genérico como último recurso.
 */
function simulateCalendarLeagueFixture(
  fixture: ScheduleFixture,
  state: {
    getSimSquad: (teamId: string) => Player[];
    getSimXI: (teamId: string, ids: string[], md: number) => Player[];
  },
): { sim: SimResult; homeXI: Player[]; awayXI: Player[] } {
  const save = loadSave();
  if (save) {
    const home = getCalendarMatchTeamData(save, fixture.homeTeam, fixture);
    const away = getCalendarMatchTeamData(save, fixture.awayTeam, fixture);
    if (home.players.length === 11 && away.players.length === 11) {
      const sim = simulateScheduleFixtureFastDetailed(
        fixture,
        (teamId) => (teamId === fixture.homeTeam ? home.players : away.players),
        {
          homeBench: home.bench,
          awayBench: away.bench,
          homeTactics: loadTactics(fixture.homeTeam),
          awayTactics: loadTactics(fixture.awayTeam),
          homeFormation: home.formation,
          awayFormation: away.formation,
        },
      );
      const lineupNotice = home.lineupNotice ?? away.lineupNotice;
      return {
        sim: lineupNotice ? ({ ...sim, lineupNotice } as SimResult) : sim,
        homeXI: home.players,
        awayXI: away.players,
      };
    }
    throw new Error(`No hay un once legal de 11 para ${fixture.id}; el partido queda pendiente.`);
  }
  const xiFor = (teamId: string) => {
    const squad = state.getSimSquad(teamId);
    const setup = bestStartingLineup(squad);
    const byId = new Map(squad.map((player) => [player.id, player]));
    const players = setup.ids
      .map((id) => byId.get(id))
      .filter((player): player is Player => !!player);
    if (players.length !== 11) {
      throw new Error(
        `No hay once natural de 11 para ${teamId} en ${fixture.id}; el partido queda pendiente.`,
      );
    }
    return { players, formation: setup.formation };
  };
  const home = xiFor(fixture.homeTeam);
  const away = xiFor(fixture.awayTeam);
  const homeXI = home.players;
  const awayXI = away.players;
  const homeSquad = state.getSimSquad(fixture.homeTeam);
  const awaySquad = state.getSimSquad(fixture.awayTeam);
  const sim = simulateScheduleFixtureFastDetailed(
    fixture,
    (teamId) => (teamId === fixture.homeTeam ? homeXI : awayXI),
    {
      homeBench: homeSquad.filter((p) => !homeXI.some((x) => x.id === p.id)).slice(0, 12),
      awayBench: awaySquad.filter((p) => !awayXI.some((x) => x.id === p.id)).slice(0, 12),
      homeTactics: loadTactics(fixture.homeTeam),
      awayTactics: loadTactics(fixture.awayTeam),
      homeFormation: home.formation,
      awayFormation: away.formation,
    },
  );
  return { sim, homeXI, awayXI };
}

/** Convierte un fixture oficial del SaveGame al calendario visible. */
function scheduleFixtureFromSaveFixture(fixture: Fixture): ScheduleFixture {
  return {
    id: fixture.id,
    date: fixture.date ?? "",
    homeTeam: fixture.homeId,
    awayTeam: fixture.awayId,
    isPlayed: Boolean(fixture.result),
    homeScore: fixture.result?.homeGoals ?? null,
    awayScore: fixture.result?.awayGoals ?? null,
    competition: "Liga",
    matchday: fixture.matchday,
    round: fixture.round,
    phaseId: fixture.phaseId,
    phaseLabel: fixture.phaseLabel,
    groupId: fixture.groupId,
    groupLabel: fixture.groupLabel,
    countsForStandings: fixture.countsForStandings,
    leaguePlayoff: fixture.leaguePlayoff,
  };
}

const SIM_SQUAD_VIEW_CACHE = new Map<
  string,
  {
    rosterRef: string[];
    currentDate: string;
    membershipVersion: number;
    calledUpRuntimeVersion: number;
    squad: Player[];
    /** Validación barata por miembro (salto largo 29-12-2026). */
    memberIds: string[];
    memberStatsRefs: Array<PlayerStats | undefined>;
    memberAges: number[];
    hasInjuryDate: boolean;
  }
>();

/** Umbral de recuperación vigente por fecha (cacheado: se consulta por jugador). */
let recoveryThresholdCache: { date: string; threshold: string } | null = null;
function recoveryThresholdFor(currentDate: string): string {
  if (recoveryThresholdCache?.date !== currentDate) {
    recoveryThresholdCache = {
      date: currentDate,
      threshold: new Date(Date.parse(`${currentDate}T00:00:00Z`) - 49 * 86_400_000)
        .toISOString()
        .slice(0, 10),
    };
  }
  return recoveryThresholdCache.threshold;
}

/** Vista Player por jugador; ver getSimPlayer para la clave de validez. */
const SIM_PLAYER_VIEW_CACHE = new Map<
  string,
  {
    fc: FcPlayer;
    statsRef: PlayerStats | undefined;
    dynamicRef: unknown;
    teamIdOverride: string | undefined;
    isUserControlledPlayer: boolean;
    age: number;
    recoveryDateKey: string;
    membershipKey: number;
    teamId: string;
    player: Player;
  }
>();

// La partida empieza el 1/7/2026: desde aquí toda la edad se calcula por fecha de nacimiento.
syncPlayerAgesForDate(GAME_START_DATE);

// Calculamos la media real de cada equipo en cuanto tenemos las plantillas
// base cargadas, para que incluso en el menú principal (antes de empezar o
// cargar una partida) la media mostrada ya refleje a los jugadores reales.
// Fase I-B: sin el detalle cargado las plantillas están vacías y recalcular
// pisaría las medias estáticas del índice; se hace al llegar el catálogo.
if (isCatalogLoaded()) recomputeAllTeamRatings();

// Fase I-B: al terminar la carga perezosa del catálogo se reconstruye todo
// lo derivado del detalle: índices por club/id, edades (la sincronización
// inicial fue sobre un array vacío), cachés de plantilla y medias reales.
onCatalogLoaded(() => {
  buildCatalogIndexes();
  cachedAgeDate = null;
  birthdayIndex = null;
  birthdayIndexSize = -1;
  syncPlayerAgesForDate(GAME_START_DATE);
  SQUAD_CACHE = new Map();
  CLUB_MEMBERSHIP_VERSION += 1;
  SIM_SQUAD_VIEW_CACHE.clear();
  recomputeAllTeamRatings();
});

/** Sustituye por completo el mapa de overrides (carga de partida). */
export function setClubOverrides(next: Record<string, string>): void {
  CLUB_OVERRIDES = { ...next };
  rebuildOverridesIndex();
  SQUAD_CACHE = new Map();
  CLUB_MEMBERSHIP_VERSION += 1;
  SIM_SQUAD_VIEW_CACHE.clear();
  recomputeAllTeamRatings();
}

/** Resetea completamente los overrides (nueva partida). */
export function resetClubOverrides(): void {
  CLUB_OVERRIDES = {};
  OVERRIDES_BY_TEAM = new Map();
  SQUAD_CACHE = new Map();
  CLUB_MEMBERSHIP_VERSION += 1;
  SIM_SQUAD_VIEW_CACHE.clear();
  recomputeAllTeamRatings();
}

/** Overrides actuales (para guardar con la partida). */
export function getClubOverrides(): Record<string, string> {
  return CLUB_OVERRIDES;
}

/** Aplica un traspaso al registro central. `toClubId` null = agente libre. */
export function setPlayerClub(playerId: string, toClubId: string | null): void {
  const fromClubId = clubOfPlayer(playerId);
  CLUB_OVERRIDES[playerId] = toClubId ?? "";
  if (fromClubId) OVERRIDES_BY_TEAM.get(fromClubId)?.delete(playerId);
  if (toClubId) {
    let bucket = OVERRIDES_BY_TEAM.get(toClubId);
    if (!bucket) OVERRIDES_BY_TEAM.set(toClubId, (bucket = new Set()));
    bucket.add(playerId);
  }
  invalidateSquadCachesForTeams([fromClubId, toClubId]);
  // El fichaje/venta cambia la plantilla real de ambos clubes implicados, así
  // que su media (att/mid/def) debe recalcularse en el acto.
  if (fromClubId) recomputeTeamRating(fromClubId);
  if (toClubId) recomputeTeamRating(toClubId);
}

/** Club real de un jugador hoy (override si existe, si no el del JSON). */
export function clubOfPlayer(playerId: string): string | null {
  const override = CLUB_OVERRIDES[playerId];
  if (override !== undefined) return override === "" ? null : override;
  const raw = fcPlayerById(playerId);
  return raw ? baseClubId(raw) : null;
}

/** Plantilla real de un club, con todos los traspasos ya aplicados. */
export function squadForTeam(teamId: string): FcPlayer[] {
  // Retirement is career-scoped and can be applied after a squad was cached.
  // Re-check cached entries at read time so an old club list cannot resurrect
  // a player who retired during the previous season rollover.
  const isActivePlayer = (player: FcPlayer) =>
    !(player as any).retired && !getMarketPlayer(String(player.ID))?.retired;
  const cached = SQUAD_CACHE.get(teamId);
  if (cached) {
    const activeCached = cached.filter(isActivePlayer);
    if (activeCached.length !== cached.length) SQUAD_CACHE.set(teamId, activeCached);
    return activeCached;
  }
  const base = (PLAYERS_BY_TEAM[teamId] ?? []).filter(isActivePlayer);
  const overrideIds = OVERRIDES_BY_TEAM.get(teamId);
  // Salen los que se han ido; entran los fichados desde otros clubes.
  // (Sin overrides también hay que mirar los dinámicos: un canterano
  // promovido antes del primer traspaso de la partida era invisible.)
  const squad = base.filter((p) => {
    const override = CLUB_OVERRIDES[String(p.ID)];
    return override === undefined || override === teamId;
  });
  const inSquad = new Set(squad.map((p) => String(p.ID)));
  for (const playerId of overrideIds ?? []) {
    if (inSquad.has(playerId)) continue;
    const raw = FC_BY_ID.get(playerId) ?? DYNAMIC_BY_ID.get(playerId);
    if (!raw || !isActivePlayer(raw)) continue;
    if (baseClubId(raw) === teamId) continue; // ya estaba en `base`
    squad.push(raw);
    inSquad.add(playerId);
  }
  if (DYNAMIC_BY_ID.size > 0) {
    for (const id of dynamicsIndex().get(teamId) ?? []) {
      const raw = DYNAMIC_BY_ID.get(id);
      if (!raw) continue;
      if (inSquad.has(id) || !isActivePlayer(raw) || baseClubId(raw) !== teamId) continue;
      // Un override explícito a otro club (o agente libre) manda sobre el
      // club base del registro dinámico.
      const override = CLUB_OVERRIDES[id];
      if (override !== undefined && override !== teamId) continue;
      squad.push(raw);
      inSquad.add(id);
    }
  }
  // Dedupe final por ID: ninguna lista de plantilla puede pintar dos veces
  // al mismo jugador (clave React duplicada 233486 en los logs).
  const seen = new Set<string>();
  const activeSquad = squad.filter((player) => {
    const id = String(player.ID);
    if (seen.has(id) || !isActivePlayer(player)) return false;
    seen.add(id);
    return true;
  });
  SQUAD_CACHE.set(teamId, activeSquad);
  return activeSquad;
}

export function defaultStats(): PlayerStats {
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
    uclCleanSheets: 0,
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
    libertadoresGoals: 0,
    libertadoresAssists: 0,
    libertadoresAppearances: 0,
    libertadoresCleanSheets: 0,
    libertadoresMotm: 0,
    libertadoresYellowCards: 0,
    libertadoresRedCards: 0,
    sudamericanaGoals: 0,
    sudamericanaAssists: 0,
    sudamericanaAppearances: 0,
    sudamericanaCleanSheets: 0,
    sudamericanaMotm: 0,
    sudamericanaYellowCards: 0,
    sudamericanaRedCards: 0,
    afcGoals: 0,
    afcAssists: 0,
    afcAppearances: 0,
    afcCleanSheets: 0,
    afcMotm: 0,
    afcYellowCards: 0,
    afcRedCards: 0,
    cleanSheets: 0,
    cupCleanSheets: 0,
    motm: 0,
    cupMotm: 0,

    injuredUntil: 0,

    injuredUntilDate: undefined,
    injuryStartDate: undefined,
    injuryDurationDays: undefined,
    injuryType: undefined,
    injuryArea: undefined,

    morale: 70,

    formHistory: [],

    yellowCards: 0,

    redCards: 0,

    accumulatedYellowCards: 0,

    energy: STAMINA_START,
    energyLastUpdatedDate: GAME_START_DATE,
  };
}

/** Reconstruye las señales que usa el mercado para detectar falta de minutos y lesiones largas. */
export function rebuildMarketPlayerSignalsFromStore(): void {
  const state = usePlayersStore.getState();
  const date = state.currentDate || GAME_START_DATE;
  const entries = Object.entries(state.stats ?? {}).map(([playerId, stats]) => {
    const player = state.getSimPlayer(playerId);
    const appearances = Math.max(
      0,
      Number(stats.appearances ?? stats.dynamicStats?.seasonAppearances) || 0,
    );
    const minutes = Math.max(0, Number(stats.dynamicStats?.seasonMinutes) || appearances * 90);
    return {
      playerId,
      // Fase M: Player trae teamId, no clubId; esto siempre ha sido null en
      // runtime. Cambiarlo a teamId alteraría señales de mercado: no sin balance.
      clubId: (player as (Player & { clubId?: string | null }) | undefined)?.clubId ?? null,
      date,
      appearances,
      minutes,
    };
  });
  hydrateMarketPlayerSignals(entries);
  hydrateMarketPlayerSquadRoles(
    Object.entries(state.stats ?? {}).map(([playerId, stats]) => ({
      playerId,
      squadRole: stats.squadRole,
    })),
  );
  const injuries = Object.entries(state.stats ?? {})
    .map(([playerId, stats]) => {
      const player = state.getSimPlayer(playerId);
      const startDate = stats.injuryStartDate;
      const untilDate = stats.injuredUntilDate;
      const durationDays = Number(stats.injuryDurationDays) || 0;
      const clubId = (player as (Player & { clubId?: string | null }) | undefined)?.clubId;
      if (!clubId || !startDate || !untilDate || durationDays <= 0) return null;
      return { playerId, clubId, startDate, untilDate, durationDays };
    })
    .filter(
      (
        entry,
      ): entry is {
        playerId: string;
        clubId: string;
        startDate: string;
        untilDate: string;
        durationDays: number;
      } => Boolean(entry),
    );
  hydrateMarketPlayerInjuries(injuries);
}

export function mapEaPosition(pos: string): Position {
  if (pos === "GK") return "GK";

  const u = pos.toUpperCase();

  if (["CB", "LB", "RB", "LWB", "RWB", "SW", "LCB", "RCB"].includes(u)) return "DEF";

  if (["ST", "CF", "LW", "RW", "LF", "RF", "LS", "RS"].includes(u)) return "FWD";

  return "MID";
}

// ============================================================================
// MEDIA DE EQUIPO DINÁMICA
// ----------------------------------------------------------------------------
// La media (att/mid/def) de cada club se recalcula siempre a partir de su
// plantilla real (`squadForTeam`), dando mucho más peso al once titular que
// al banquillo (ver `computeTeamRatingFromSquad`). Así, la media nunca queda
// desconectada de los jugadores reales: si un equipo de una categoría
// inferior tiene mejores jugadores que uno de una superior, su media lo
// reflejará. Se recalcula cada vez que cambia una plantilla (fichajes,
// ventas, cesiones, carga de partida, nueva partida).
// ============================================================================

/**
 * Edad efectiva de un jugador. Los registros con fecha de nacimiento se
 * calculan por calendario; los registros antiguos sin fecha pueden mantener
 * la edad incrementada en el save. `stats` es opcional deliberadamente:
 * recomputeAllTeamRatings se ejecuta durante la inicialización del módulo,
 * antes de que el store de Zustand esté disponible.
 */
function effectivePlayerAge(fc: FcPlayer, stats?: PlayerStats): number {
  if (fc.birthdate) return fc.Age;
  const override = stats?.ageOverride;
  if (override === undefined || override === null || !Number.isFinite(Number(override)))
    return fc.Age;
  return Math.max(0, Math.round(Number(override)));
}

function recomputeTeamRating(teamId: string): void {
  if (!teamId) return;
  const squad = squadForTeam(teamId);
  const rated: RatedSquadMember[] = squad.map((fc) => ({
    rating: fc.OVR || 70,
    position: mapEaPosition(fc.Position),
    // No leer el store aquí: esta función se invoca antes de inicializarlo.
    age: effectivePlayerAge(fc),
  }));
  const raw = computeTeamRatingFromSquad(rated);
  const tier = getLeagueTier(teamById(teamId).league);
  const rating = finalizeTeamRating(raw, tier);
  applyTeamRating(teamId, rating);
}

/** Recalcula la media de un club desde su plantilla real actual. */
export function refreshTeamRatingFromSquad(teamId: string): void {
  recomputeTeamRating(teamId);
}

/**
 * Clubes pool ya materializados en esta partida (tienen plantilla generada).
 * Su media debe seguir a su plantilla como la de cualquier club: si se
 * quedan con la fuerza estática de la ficha F2, la rotación del pool entre
 * temporadas no refleja lo que el equipo es hoy (fase H).
 */
export function materializedPoolClubIds(): string[] {
  const ids = new Set<string>();
  for (const player of DYNAMIC_BY_ID.values()) {
    if (player.poolClubId) ids.add(player.poolClubId);
  }
  return [...ids];
}

export function refreshMaterializedPoolRatings(): void {
  for (const teamId of materializedPoolClubIds()) {
    if (squadForTeam(teamId).length > 0) recomputeTeamRating(teamId);
  }
}

/** Recalcula la media de todos los equipos del juego a partir de sus plantillas reales. */
export function recomputeAllTeamRatings(): void {
  for (const team of getAllTeams()) {
    recomputeTeamRating(team.id);
  }
  refreshMaterializedPoolRatings();
}

// Sophisticated market valuation using the new Transfermarkt-style system

// Fase M: marketValue*/teamInitialBudget/formatEuro/POS_LABEL_ES viven en
// playerMarketValue.ts (re-exportados arriba).

export function syncSquadFromRoster(rosterIds: string[]): FcPlayer[] {
  // Dedupe por ID: un roster guardado con un ID repetido pintaba al mismo
  // jugador dos veces (clave React duplicada en plantilla/dirección).
  const seen = new Set<string>();
  return rosterIds
    .filter((id) => {
      const key = String(id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((id) => FC_BY_ID.get(id) ?? DYNAMIC_BY_ID.get(id))
    .filter(
      (p): p is FcPlayer => !!p && !(p as any).retired && !getMarketPlayer(String(p.ID))?.retired,
    );
}

/**
 * Repara un roster guardado que ya no puede formar un XI: vacío (partida
 * creada/restaurada mientras el catálogo no cargaba), con ids que ya no
 * resuelven (deduplicación fase K) o truncado al restaurar sin catálogo.
 * Se conserva todo fichaje válido que sí resuelve y se completa con la
 * plantilla real del club (`squadForTeam`, que ya respeta los overrides:
 * vendidos/liberados con override a otro club o a agente libre NO
 * resucitan). Un roster sano (>= 11 resolubles) se devuelve tal cual.
 * Sin catálogo cargado no se toca nada: reparar contra un índice vacío
 * destruiría el roster; la reparación ocurre al llegar el detalle.
 */
export function repairedRosterIds(teamId: string, rosterIds: string[]): string[] {
  if (RAW_CATALOG.length === 0) return rosterIds;
  const resolved = syncSquadFromRoster(rosterIds);
  if (resolved.length >= 11) return rosterIds;
  const merged = resolved.map((player) => String(player.ID));
  const seen = new Set(merged);
  for (const player of squadForTeam(teamId)) {
    const id = String(player.ID);
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }
  return merged;
}

function dynamicAttributesFor(fc: FcPlayer, stats?: PlayerStats): PlayerAttributeRatings {
  const attrs = stats?.dynamicStats?.attributes;
  return {
    PAC: Number.isFinite(Number(attrs?.PAC)) ? Number(attrs?.PAC) : fc.PAC,
    SHO: Number.isFinite(Number(attrs?.SHO)) ? Number(attrs?.SHO) : fc.SHO,
    PAS: Number.isFinite(Number(attrs?.PAS)) ? Number(attrs?.PAS) : fc.PAS,
    DRI: Number.isFinite(Number(attrs?.DRI)) ? Number(attrs?.DRI) : fc.DRI,
    DEF: Number.isFinite(Number(attrs?.DEF)) ? Number(attrs?.DEF) : fc.DEF,
    PHY: Number.isFinite(Number(attrs?.PHY)) ? Number(attrs?.PHY) : fc.PHY,
  };
}

function dynamicFcPlayerView(fc: FcPlayer, stats?: PlayerStats): FcPlayer {
  const dynamic = stats?.dynamicStats;
  const attrs = dynamicAttributesFor(fc, stats);
  return {
    ...fc,
    Age: effectivePlayerAge(fc, stats),
    OVR: Number.isFinite(Number(dynamic?.currentOVR))
      ? Math.round(Number(dynamic?.currentOVR))
      : Math.round(fc.OVR),
    potential: Number.isFinite(Number(dynamic?.potentialOVR))
      ? Math.round(Number(dynamic?.potentialOVR))
      : Math.round(fc.potential ?? fc.OVR),
    PAC: attrs.PAC,
    SHO: attrs.SHO,
    PAS: attrs.PAS,
    DRI: attrs.DRI,
    DEF: attrs.DEF,
    PHY: attrs.PHY,
  };
}

export function progressionBadgeForPlayer(playerId: string): { delta: number; reason?: string } {
  const stats = usePlayersStore.getState().stats[playerId];
  const delta =
    Math.round(Number(stats?.dynamicStats?.currentOVR ?? 0)) -
    Math.round(Number(stats?.dynamicStats?.baseOVR ?? 0));
  return {
    delta: Number.isFinite(delta) ? delta : 0,
    reason: stats?.dynamicStats?.lastProgressionReason,
  };
}

/** Posiciones parseadas por registro del catálogo (inmutables). */
const POSITIONS_BY_FC = new WeakMap<object, ReturnType<typeof buildPositions>>();

let rosterSetCache: { ref: string[]; set: Set<string> } | null = null;
function rosterIdSet(rosterIds: string[]): Set<string> {
  if (rosterSetCache?.ref !== rosterIds) rosterSetCache = { ref: rosterIds, set: new Set(rosterIds) };
  return rosterSetCache.set;
}

function fcToPlayer(
  fc: FcPlayer,

  stats: PlayerStats,

  teamIdOverride?: string,
): Player | undefined {
  // El agrupador de plantillas usa `findTeamStrict`, que reconoce los alias
  // del dataset (p. ej. "PSG" -> Paris SG y "Olympique Lyon" -> OL).
  // Resolver aquí solo por el nombre literal hacía que los jugadores originales
  // de esos clubes devolvieran `undefined` y desaparecieran del XI simulado;
  // los fichajes sí aparecían porque tenían `teamIdOverride` explícito.
  // Un override vacío debe seguir significando jugador libre/retirado, por eso
  // conservamos `teamIdOverride` en primera posición y con nullish coalescing.
  let teamId = teamIdOverride ?? baseClubId(fc) ?? TEAM_NAME_TO_ID[fc.Team];

  // For dynamic teams not in TEAM_NAME_TO_ID, look up by normalized name

  if (!teamId && fc.Team) {
    const normalizedName = fc.Team.toLowerCase().replace(/[^a-z0-9]/g, "");

    const team = teamById(normalizedName);

    if (team && team.name === fc.Team) {
      teamId = team.id;
    }
  }

  if (!teamId) return undefined;

  const id = String(fc.ID);

  const dynamic = stats.dynamicStats;
  const currentOVR = Number.isFinite(Number(dynamic?.currentOVR))
    ? Math.round(Number(dynamic?.currentOVR))
    : Math.round(fc.OVR);
  const currentPotential = Number.isFinite(Number(dynamic?.potentialOVR))
    ? Math.round(Number(dynamic?.potentialOVR))
    : Math.round(Number(fc.potential ?? currentOVR));
  const attributes = dynamicAttributesFor(fc, stats);
  const age = effectivePlayerAge(fc, stats);
  const teamForValue = teamById(teamId);
  let positions = POSITIONS_BY_FC.get(fc);
  if (!positions) {
    positions = buildPositions(fc.Position, (fc as any)["Alternative positions"]);
    POSITIONS_BY_FC.set(fc, positions);
  }

  return {
    id,

    name: fc.Name,

    position: mapEaPosition(fc.Position),
    positions,

    rating: currentOVR,

    potential: currentPotential,

    age,

    teamId,

    marketValue: marketValueMillions(
      currentOVR,
      age,
      fc.Position,
      teamId,
      teamForValue.league,
      false,
      (teamForValue.att + teamForValue.mid + teamForValue.def) / 3,
      currentPotential,
    ),

    isReal: true,

    goals: stats.goals,

    assists: stats.assists,

    appearances: stats.appearances,

    injuredUntil: stats.injuredUntil,

    injuredUntilDate: stats.injuredUntilDate,
    injuryStartDate: stats.injuryStartDate,
    injuryDurationDays: stats.injuryDurationDays,
    injuryType: stats.injuryType,
    injuryArea: stats.injuryArea,
    injuryReason: stats.injuryReason,
    recoveryMinutes: stats.recoveryMinutes,
    // Vuelta gradual precalculada con la fecha vigente: el motor solo
    // lee delta/riesgo, sin conocer el calendario.
    ...(() => {
      const recovery = recoveryState(stats, usePlayersStore.getState().currentDate);
      return { recoveryDelta: recovery.delta, relapseRisk: recovery.relapseRisk };
    })(),

    morale: stats.morale,

    formHistory: stats.formHistory,

    energy: Math.max(0, Math.min(100, Number(stats.energy ?? STAMINA_START))),

    attributes,

    // Inicializar estadísticas dinámicas si no existen
    dynamicStats:
      stats.dynamicStats ||
      initializeDynamicStats(fc.OVR, Number(fc.potential ?? fc.OVR), attributes),
    // Fase M: el objeto lleva además `position` (arriba), que Player no
    // declara pero getSimSquad/rankings leen en runtime.
  } as Player;
}

type PendingDrawEvent =
  | "cup"
  | "league"
  | "playoff"
  | "knockout"
  | "uel-league"
  | "uel-playoff"
  | "uel-knockout"
  | "uecl-league"
  | "uecl-playoff"
  | "uecl-knockout"
  | `ceremony:${DrawCeremonyKey}`;

export type PlayersState = {
  loaded: boolean;

  myTeamId: string | null;

  squad: FcPlayer[];

  rosterIds: string[];
  /** Jugadores cedidos al club del usuario: se integran en la plantilla sin cambiar su propietario. */
  loanedPlayers: Record<string, { fromClubId: string; endDate: string }>;
  /** Traspasos aplicados al mundo: id de jugador -> id de club ("" = libre). */
  clubOverrides: Record<string, string>;
  /** Registro persistible de jugadores creados dinámicamente (cantera). */
  dynamicPlayers: Record<string, FcPlayer>;

  budget: number;

  /** Reserva salarial asignada (5%-30% del presupuesto total); wageBill se registra aparte. */
  wageBudget: number;

  /** Masa salarial anual comprometida por los jugadores de la plantilla. */
  wageBill: number;

  /** ISO date YYYY-MM-DD */

  currentDate: string;

  /** Calendario completo de liga con fechas y resultados */

  fixtures: ScheduleFixture[];

  /** Fixed calendar migration/version. Once current season reaches this version, dates never shift. */
  leagueScheduleVersion: number;

  /** Partido del usuario pendiente de simular (día de partido) */

  pendingUserMatch: ScheduleFixture | null;

  /** Resultado recién simulado (modal post-partido) */

  lastUserMatchResult: SimResult | null;

  stats: Record<string, PlayerStats>;

  /** IDs de partidos cuyo modal de notificación ha sido descartado permanentemente */

  dismissedMatchIds: string[];

  /** Sorteo de copa pendiente (bloquea el avance igual que pendingUserMatch) */

  pendingCupDraw: boolean;

  /** Sorteo UCL pendiente */

  pendingUclDraw:
    | "league"
    | "playoff"
    | "knockout"
    | "uel-league"
    | "uel-playoff"
    | "uel-knockout"
    | "uecl-league"
    | "uecl-playoff"
    | "uecl-knockout"
    | `ceremony:${DrawCeremonyKey}`
    | null;

  /** Todos los sorteos/avisos pendientes del día, en orden. */
  pendingDrawQueue: PendingDrawEvent[];

  init: () => void;

  advanceTime: (
    days: number,
    options?: { simulateAllLeagues?: boolean; mode?: "single" | "jump"; targetDate?: string },
  ) => number;

  /** Espera a que terminen las sincronizaciones de cantera encoladas por los días procesados. */
  waitForCalendarBackgroundTasks: () => Promise<void>;

  /** Fase M: métodos de lote de cantera IA usados por calendar.tsx; ya
   * existían en la implementación pero faltaban en el tipo (lo tapaba
   * el ts-nocheck de calendar/playersStore). Solo tipos, sin runtime. */
  beginCalendarJumpAcademyAiBatch: () => Promise<void>;
  finishCalendarJumpAcademyAiBatch: () => Promise<void>;
  flushCalendarJumpAcademyAiChanges: () => Promise<void>;
  discardCalendarJumpAcademyAiChanges: () => Promise<void>;

  simulateMatch: (matchId: string) => void;

  /** Simulación rápida pero con estadísticas persistidas, usada al saltar fechas desde el calendario. */
  simulateMatchForCalendarJump: (matchId: string) => boolean;

  clearPendingMatch: () => void;

  clearPendingCupDraw: () => void;

  clearPendingUclDraw: () => void;

  finishPendingDraw: () => void;

  dismissMatch: (matchId: string) => void;

  resetGameDate: () => void;

  isMarketOpen: () => boolean;

  generateLeagueSchedule: (myTeamId: string, league: LeagueId, calendarSeed?: number) => void;

  ensureLeagueSchedule: () => void;

  setMyTeam: (teamId: string, opts?: { resetBudget?: boolean }) => void;

  hydrateMyTeam: () => void;

  clear: () => void;

  resetAllStats: () => void;

  resetBudget: () => void;
  /** Descuenta un gasto extraordinario del presupuesto total. */
  spendBudget: (cost: number) => boolean;
  /** Reparte el presupuesto total entre fichajes y salarios, entre el 5% y el 30%. */
  setWageBudget: (value: number) => void;
  /** Sincroniza la masa salarial con los contratos reales del motor de mercado. */
  syncWageStateFromMarket: () => void;
  /** Renueva un contrato usando la fuente única de verdad del mercado. */
  renewPlayerContract: (
    input: Omit<UserRenewalInput, "clubId">,
  ) => ReturnType<typeof renewUserPlayer>;

  importLegacyStats: (players: Record<string, Player>) => void;
  hydrateDynamicPlayers: (players: Record<string, FcPlayer>) => void;

  buyPlayer: (playerId: string, cost: number) => TransferResult;
  /**
   * Aplica al mundo los traspasos cerrados por el motor de mercado.
   * Es el único punto por el que la IA modifica plantillas ajenas.
   */
  applyMarketMoves: (moves: { playerId: string; toClubId: string | null }[]) => void;
  /** Añade/quita una cesión temporal en la plantilla del usuario. */
  addLoanedPlayer: (playerId: string, fromClubId: string, endDate: string) => TransferResult;
  removeLoanedPlayer: (playerId: string) => void;
  isLoanedPlayer: (playerId: string) => boolean;

  sellPlayer: (playerId: string, price: number) => TransferResult;

  isInMyRoster: (playerId: string) => boolean;

  searchMarket: (opts: {
    search: string;

    position: Position | "all";

    limit?: number;
  }) => FcPlayer[];

  getRawPlayers: () => FcPlayer[];

  getFcSquadByTeamId: (teamId: string) => FcPlayer[];

  getSimPlayer: (playerId: string) => Player | undefined;

  getSimSquad: (teamId: string) => Player[];

  getSimXI: (teamId: string, lineupIds: string[], leagueMatchday: number) => Player[];

  /** Aplica el resultado físico de un partido a los dos equipos. */
  setTeamMatchEnergy: (
    teamId: string,
    energyByPlayer: Record<string, number>,
    matchDate?: string,
  ) => void;
  /** Recupera energía día a día hasta la fecha indicada. */
  recoverPlayerEnergyToDate: (targetDate: string) => void;

  /**
   * Registro fusionado de un participante de partido de fondo: aparición,
   * nota, moral, goles, asistencias, tarjetas, porterías a cero y MVP en
   * UNA mutación (antes 3-6 por participante, cada una copiando stats y
   * dynamicStats). Estado final idéntico al de las llamadas sueltas en el
   * mismo orden; lo usa recordFakeMatchStats.
   */
  recordMatchParticipantStats: (
    playerId: string,
    input: {
      competition?: string;
      minutes?: number;
      rating?: number;
      moraleOutcome?: Parameters<typeof nextMoraleAfterMatch>[1];
      goals?: number;
      assists?: number;
      yellowCards?: number;
      redCards?: number;
      accumulatedYellowCards?: number;
      cleanSheet?: boolean;
      defensiveCleanSheet?: boolean;
      motm?: boolean;
    },
  ) => void;

  recordAppearance: (playerId: string, competition?: string, minutes?: number) => void;

  recordGoal: (playerId: string, competition?: string) => void;

  recordAssist: (playerId: string, competition?: string) => void;
  /** Removes one goal previously credited to a player (never goes below 0). */
  unrecordGoal: (playerId: string, competition?: string) => void;
  /** Removes one assist previously credited to a player (never goes below 0). */
  unrecordAssist: (playerId: string, competition?: string) => void;
  recordCleanSheet: (playerId: string, competition?: string) => void;
  /** Tracks defensive clean sheets for outfield defenders without inflating GK/public clean-sheet totals. */
  recordDefensiveCleanSheet: (playerId: string) => void;

  recordMotm: (playerId: string, competition?: string) => void;
  recordMatchRating: (playerId: string, rating: number) => void;
  /** Moral post-partido CPU (el equipo del usuario usa satisfaction.ts). */
  recordMoraleAfterMatch: (
    playerId: string,
    outcome: Parameters<typeof nextMoraleAfterMatch>[1],
  ) => void;

  recordYellowCard: (playerId: string, competition?: StatCompetition) => void;

  recordRedCard: (playerId: string, competition?: StatCompetition) => void;

  incrementAccumulatedYellowCards: (playerId: string) => void;

  resetAccumulatedYellowCards: (playerId: string) => void;

  recordInjury: (
    playerId: string,
    injuredUntil: number,
    reason: string,
    meta?: {
      startDate?: string;
      untilDate?: string;
      durationDays?: number;
      injuryType?: string;
      injuryArea?: string;
    },
  ) => void;
};

let statsBatchDepth = 0;
/**
 * Overlay del batch de stats: solo las entradas tocadas. Antes el batch
 * empezaba copiando el mapa completo (~25.000 entradas) y cada
 * mutatePlayerStat fuera de batch hacía lo mismo por llamada; el perfil
 * de agosto atribuía ~32 s de 48 s a esas copias. Al cerrar se fusiona
 * una sola vez sobre el estado vigente.
 */
let batchedStatsOverlay: Map<string, PlayerStats> | null = null;

function mutatePlayerStat(
  get: () => PlayersState,
  set: (partial: Partial<PlayersState>) => void,
  playerId: string,
  updater: (stats: PlayerStats) => PlayerStats,
) {
  const existing =
    batchedStatsOverlay?.get(playerId) ?? get().stats[playerId] ?? defaultStats();
  // Any player can receive a stat event before another action has created its
  // dynamic season block. Initialise it here so appearances, minutes, goals,
  // ratings, MVP and clean sheets are never silently discarded on first use.
  const fc = FC_BY_ID.get(String(playerId)) ?? DYNAMIC_BY_ID.get(String(playerId));
  const dynamicStats = existing.dynamicStats
    ? existing.dynamicStats
    : (() => {
        const dynamic = initializeDynamicStats(Number(fc?.OVR) || 70);
        // Migrate the old season counters when the player already has legacy
        // stats but no dynamic block yet. This also repairs saves created
        // before dynamic season statistics were introduced.
        dynamic.seasonGoals = Number(existing.goals) || 0;
        dynamic.seasonAssists = Number(existing.assists) || 0;
        dynamic.seasonAppearances = Number(existing.appearances) || 0;
        dynamic.seasonCleanSheets = Number(existing.cleanSheets) || 0;
        dynamic.seasonMVPs = Number(existing.motm) || 0;
        return dynamic;
      })();
  const stats = existing.dynamicStats ? existing : { ...existing, dynamicStats };

  const updated = updater(stats);
  if (updated?.squadRole !== stats.squadRole) {
    registerMarketPlayerSquadRole(playerId, updated?.squadRole);
  }
  if (batchedStatsOverlay) batchedStatsOverlay.set(playerId, updated);
  else set({ stats: { ...get().stats, [playerId]: updated } });
}

export function daysRemainingForInjury(stats: PlayerStats, currentDate: string): number {
  const until = stats.injuredUntilDate;
  if (!until || !currentDate) return 0;
  const end = new Date(`${until}T00:00:00Z`).getTime();
  const current = new Date(`${currentDate}T00:00:00Z`).getTime();
  if (!Number.isFinite(end) || !Number.isFinite(current) || end <= current) return 0;
  return Math.max(0, Math.ceil((end - current) / 86400000));
}

/**
 * Evoluciona a todos los jugadores al comienzo de cada nuevo mes de la partida.
 * No depende de que hayan jugado un partido ese mismo mes: la progresión usa
 * rendimiento acumulado, último mes disponible, edad, potencial, continuidad
 * e impacto de las lesiones largas.
 */
function applyGlobalMonthlyProgression(
  currentMonth: number,
  currentYear: number,
  dateIso: string,
): void {
  const state = usePlayersStore.getState();
  const sourceStats = state.stats ?? {};
  const nextStats: Record<string, PlayerStats> = { ...sourceStats };
  let changed = false;
  const dynamicProgressionPlayers = Array.from(DYNAMIC_BY_ID.values()).filter((player) => {
    const marketPlayer = DYNAMIC_MARKET_BY_ID.get(String(player.ID));
    // La cantera/cedidos progresan por el motor de academia. Los convocados
    // no tienen entrada de mercado y progresan únicamente con el primer equipo.
    return !marketPlayer || marketPlayer.academyStatus === "promoted";
  });
  const progressionPlayers = [...RAW_PLAYERS, ...dynamicProgressionPlayers];

  // Cada jugador se evalúa dentro del contexto de su club actual. El club
  // se resuelve una sola vez por jugador (antes getSimPlayer dos veces:
  // construía el Player completo con valor de mercado para leer teamId).
  const rosterSet = rosterIdSet(state.rosterIds);
  const overrides = getClubOverrides();
  const clubByPlayerId = new Map<string, string | null>();
  const resolveClub = (raw: FcPlayer): string | null => {
    const playerId = String(raw.ID);
    if (getMarketPlayer(playerId)?.retired) return null;
    if (state.myTeamId && rosterSet.has(playerId)) return state.myTeamId;
    let teamId: string | null | undefined;
    if (Object.prototype.hasOwnProperty.call(overrides, playerId)) {
      teamId = clubOfPlayer(playerId) ?? "";
    } else {
      teamId = baseClubId(raw) ?? TEAM_NAME_TO_ID[raw.Team];
    }
    if (!teamId && raw.Team) {
      const normalizedName = raw.Team.toLowerCase().replace(/[^a-z0-9]/g, "");
      const team = teamById(normalizedName);
      if (team && team.name === raw.Team) teamId = team.id;
    }
    return teamId || null;
  };
  const teamTotals = new Map<string, { sum: number; count: number }>();
  for (const raw of progressionPlayers) {
    const teamId = resolveClub(raw);
    clubByPlayerId.set(String(raw.ID), teamId);
    if (!teamId) continue;
    const dynamic = sourceStats[String(raw.ID)]?.dynamicStats;
    const current = Number(dynamic?.currentOVR ?? raw.OVR) || 70;
    const entry = teamTotals.get(teamId) ?? { sum: 0, count: 0 };
    entry.sum += current;
    entry.count += 1;
    teamTotals.set(teamId, entry);
  }

  const leagueByClubId = new Map<string, string | null>();
  const leagueForClub = (clubId: string): string | null => {
    if (!leagueByClubId.has(clubId)) leagueByClubId.set(clubId, getTeamLeagueId(clubId));
    return leagueByClubId.get(clubId) ?? null;
  };

  // TODOS los jugadores progresan, aunque todavía no tengan estadísticas.
  for (const raw of progressionPlayers) {
    const playerId = String(raw.ID);
    const existing = sourceStats[playerId] ?? defaultStats();
    const baseAttributes = {
      PAC: raw.PAC,
      SHO: raw.SHO,
      PAS: raw.PAS,
      DRI: raw.DRI,
      DEF: raw.DEF,
      PHY: raw.PHY,
    };
    const safeDynamic = normalizeDynamicStats(
      existing.dynamicStats,
      Number(raw.OVR) || 70,
      Number(raw.potential ?? raw.OVR) || 70,
      baseAttributes,
    );
    const age = playerAgeAtDate(raw.birthdate, dateIso, raw.Age);
    const injuryDaysRemaining = daysRemainingForInjury(existing, dateIso);
    const clubId = clubByPlayerId.get(playerId);
    const teamContext = clubId ? teamTotals.get(clubId) : undefined;
    const teamAverageOVR =
      teamContext && teamContext.count > 0 ? teamContext.sum / teamContext.count : undefined;

    try {
      let positions = POSITIONS_BY_FC.get(raw);
      if (!positions) {
        positions = buildPositions(raw.Position, raw["Alternative positions"]);
        POSITIONS_BY_FC.set(raw, positions);
      }
      const updatedDynamic = applyMonthlyProgression(
        safeDynamic,
        age,
        positions,
        currentMonth,
        currentYear,
        {
          injuryDaysRemaining,
          dateIso,
          teamAverageOVR,
          preNormalized: true,
          // Liga del club actual (con overrides): escala solo la subida.
          // Sin club resuelto, null = factor 1, sin sorpresas.
          leagueId: clubId ? leagueForClub(clubId) : null,
        },
      );
      nextStats[playerId] = { ...existing, dynamicStats: updatedDynamic };
      changed = true;
    } catch (error) {
      console.warn(`[progression] no se pudo actualizar ${raw.Name}`, error);
    }
  }

  if (!changed) return;
  usePlayersStore.setState({
    stats: nextStats,
    squad: state.rosterIds.length
      ? syncSquadFromRoster(state.rosterIds).map((raw) =>
          dynamicFcPlayerView(raw, nextStats[String(raw.ID)]),
        )
      : state.squad,
  });

  try {
    const ratingTeamIds = [...getAllTeams().map((team) => team.id), ...materializedPoolClubIds()];
    for (const teamId of ratingTeamIds) {
      const team = teamById(teamId);
      const rawSquad = squadForTeam(team.id);
      const rated: RatedSquadMember[] = rawSquad.map((raw) => {
        const stats = nextStats[String(raw.ID)];
        const dynamic = stats?.dynamicStats;
        return {
          rating:
            (Number.isFinite(Number(dynamic?.currentOVR))
              ? Math.round(Number(dynamic?.currentOVR))
              : Math.round(raw.OVR)) || 70,
          position: mapEaPosition(raw.Position),
          age: effectivePlayerAge(raw, stats),
        };
      });
      const tier = getLeagueTier(team.league);
      applyTeamRating(team.id, finalizeTeamRating(computeTeamRatingFromSquad(rated), tier));
    }
  } catch (error) {
    console.warn("[progression] no se pudieron recalcular las medias de club", error);
  }
}

function buildProtectedCompetitionDates(
  save: SaveGame | null,
  league: LeagueId,
): Map<string, Set<string>> {
  const protectedDates = new Map<string, Set<string>>();
  const seasonStartYear = getSeasonStartYear(save?.season);
  const uclCalendar = uclCalendarForSeason(seasonStartYear);
  const uclStart = uclStartForSeason(seasonStartYear);
  const add = (teamId: string, dateIso: string) => {
    const team = teamById(teamId, { teamLeagueOverrides: save?.teamLeagueOverrides });
    const effectiveLeague = save?.teamLeagueOverrides?.[teamId] ?? team?.league;
    if (!team || effectiveLeague !== league) return;
    const set = protectedDates.get(teamId) ?? new Set<string>();
    set.add(dateIso);
    protectedDates.set(teamId, set);
  };

  const addAllLeagueTeams = (dateIso: string) => {
    for (const team of teamsByLeague(league, { teamLeagueOverrides: save?.teamLeagueOverrides }))
      add(team.id, dateIso);
  };

  // National cup dates are fixed by the cup structure. Reserve them for the
  // domestic league teams before the league calendar is generated so a later
  // cup draw can never force a league fixture to move across matchdays.
  const country = LEAGUES[league]?.country;
  if (country) {
    const primaryLeague = getPrimaryLeagueForCountry(country) as LeagueId | undefined;
    const structure =
      (primaryLeague && (save?.cupFixtures as any)?.[`${primaryLeague}_structure`]) ||
      getCupStructureForCountry(country, seasonStartYear);
    for (const step of structure?.schedule ?? []) {
      if (typeof step?.matchday !== "number") continue;
      addAllLeagueTeams(nationalCupDateForSeason(step.matchday, seasonStartYear));
    }
  }

  // Existing/custom cup fixtures are also protected, but their date is always
  // resolved from the canonical round schedule before falling back to persisted
  // data for legacy/custom rounds.
  for (const [leagueKey, list] of Object.entries(save?.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    const fixtureCountry = LEAGUES[leagueKey as LeagueId]?.country;
    const fixtureStructure = fixtureCountry
      ? getCupStructureForCountry(fixtureCountry, seasonStartYear)
      : null;
    for (const fixture of list as any[]) {
      if (fixture.result || fixture.homeId == null || fixture.awayId == null) continue;
      const canonicalStep = fixtureStructure?.schedule?.find(
        (step: any) => step.round === fixture.round,
      );
      const dateIso =
        canonicalStep?.matchday != null
          ? nationalCupDateForSeason(canonicalStep.matchday, seasonStartYear)
          : getCupFixtureDateIso(fixture, seasonStartYear);
      if (!dateIso) continue;
      add(fixture.homeId, dateIso);
      add(fixture.awayId, dateIso);
    }
  }

  const uclCalendarData = [
    ...uclCalendar.leagueDay,
    uclCalendar.playoffLeg1,
    uclCalendar.playoffLeg2,
    uclCalendar.r16Leg1,
    uclCalendar.r16Leg2,
    uclCalendar.qfLeg1,
    uclCalendar.qfLeg2,
    uclCalendar.sfLeg1,
    uclCalendar.sfLeg2,
    uclCalendar.final,
  ];
  const europeanCalendarData = europeanCalendar(seasonStartYear);
  const europeanOffsets = [
    ...europeanCalendarData.leagueDay,
    europeanCalendarData.playoffLeg1,
    europeanCalendarData.playoffLeg2,
    europeanCalendarData.r16Leg1,
    europeanCalendarData.r16Leg2,
    europeanCalendarData.qfLeg1,
    europeanCalendarData.qfLeg2,
    europeanCalendarData.sfLeg1,
    europeanCalendarData.sfLeg2,
    europeanCalendarData.final,
  ];

  // Reserve fixed UEFA dates for the competition participant pool. At schedule
  // generation time knockout participants are not known yet, so protecting the
  // possible pool is the deterministic way to guarantee 72h rest without ever
  // moving an already-created league fixture later in the season.
  const uclParticipants =
    Array.isArray((save as any)?.ucl?.participants) && (save as any).ucl.participants.length
      ? ((save as any).ucl.participants as string[])
      : getEuropeanParticipantsForSave((save ?? {}) as any, "ucl");
  for (const offset of uclCalendarData) {
    const dateIso = addDaysToIso(uclStart, offset);
    for (const teamId of uclParticipants) add(teamId, dateIso);
  }

  for (const comp of ["uel", "uecl"] as const) {
    const participants =
      Array.isArray((save as any)?.[comp]?.participants) && (save as any)[comp].participants.length
        ? ((save as any)[comp].participants as string[])
        : getEuropeanParticipantsForSave((save ?? {}) as any, comp);
    for (const offset of europeanOffsets) {
      const dateIso = addDaysToIso(uclStart, offset);
      for (const teamId of participants) add(teamId, dateIso);
    }
  }

  // Existing UEFA fixtures remain a compatibility layer for dynamically
  // generated saves. Their date is always resolved through the canonical UEFA
  // round calendar, never by trusting a stale persisted +/-1 day value.
  const addEuropean = (list: any[], competition: "ucl" | "uel" | "uecl") => {
    if (!Array.isArray(list)) return;
    for (const fixture of list) {
      if (fixture.result || fixture.homeId == null || fixture.awayId == null) continue;
      const dateIso = getEuropeanFixtureDateIso(fixture, competition, seasonStartYear);
      if (!dateIso) continue;
      add(fixture.homeId, dateIso);
      add(fixture.awayId, dateIso);
    }
  };

  addEuropean(save?.uclFixtures ?? [], "ucl");
  addEuropean(save?.uelFixtures ?? [], "uel");
  addEuropean(save?.ueclFixtures ?? [], "uecl");

  // Rondas clasificatorias de agosto para todo el pool europeo.
  for (const teamId of [
    ...uclParticipants,
    ...getEuropeanParticipantsForSave((save ?? {}) as any, "uel"),
    ...getEuropeanParticipantsForSave((save ?? {}) as any, "uecl"),
    ...(((save as any)?.europeanQualification?.entrants ?? []) as Array<{ teamId: string }>).map(
      (entrant) => entrant.teamId,
    ),
  ]) {
    for (const day of [4, 6, 11, 13]) {
      add(teamId, `${seasonStartYear}-08-${String(day).padStart(2, "0")}`);
    }
  }

  // Supercopas/Concacaf/Intercontinental nominales: la liga del usuario
  // tampoco puede caer pegada a una semifinal de supercopa.
  const faseLQualification =
    (save as any)?.faseLQualification?.seasonStartYear === seasonStartYear
      ? (save as any).faseLQualification
      : seasonStartYear === 2026
        ? prepareFaseLQualification({} as never, 2026)
        : null;
  for (const [teamId, dates] of faseLProtectedDates(faseLQualification, seasonStartYear)) {
    for (const date of dates) add(teamId, date);
  }
  for (const fixture of (save as any)?.faseL?.fixtures ?? []) {
    if (fixture.result || !fixture.date) continue;
    add(fixture.homeId, fixture.date);
    add(fixture.awayId, fixture.date);
  }

  return protectedDates;
}

function currentDateParts(iso: string | undefined): { year: number; month: number } {
  const fallback = new Date();
  const [y, m] = String(iso ?? "")
    .split("-")
    .map(Number);
  return {
    year: Number.isFinite(y) && y > 0 ? y : fallback.getFullYear(),
    month: Number.isFinite(m) && m >= 1 && m <= 12 ? m - 1 : fallback.getMonth(),
  };
}

type MonthlyDelta = {
  goals?: number;
  assists?: number;
  appearances?: number;
  mvpCount?: number;
  cleanSheets?: number;
  rating?: number;
};

function withMonthlyDelta(
  dynamic: DynamicPlayerStats,
  isoDate: string | undefined,
  delta: MonthlyDelta,
): DynamicPlayerStats {
  const { year, month } = currentDateParts(isoDate);
  // Copia solo el array y la entrada del mes tocado (antes se clonaban
  // todas las entradas mensuales en cada registro de partido; el
  // historial crece 12 por temporada).
  const monthlyStats = [...(dynamic.monthlyStats ?? [])];
  const entryIndex = monthlyStats.findIndex((m) => m.year === year && m.month === month);
  let entry = entryIndex >= 0 ? { ...monthlyStats[entryIndex] } : undefined;
  if (entry) monthlyStats[entryIndex] = entry;

  if (!entry) {
    entry = {
      month,
      year,
      goals: 0,
      assists: 0,
      appearances: 0,
      averageRating: 6,
      mvpCount: 0,
      cleanSheets: 0,
      ratingTotal: 0,
      ratingCount: 0,
      ovr: dynamic.currentOVR,
    };
    monthlyStats.push(entry);
  }

  entry.goals += delta.goals ?? 0;
  entry.assists += delta.assists ?? 0;
  entry.appearances += delta.appearances ?? 0;
  entry.mvpCount += delta.mvpCount ?? 0;
  entry.cleanSheets += delta.cleanSheets ?? 0;
  // Conserva el valor decimal calculado para la evolución del mes. Si todavía
  // no hay punto de progresión, usamos el OVR visible entero como referencia.
  if (!Number.isFinite(Number(entry.ovr))) entry.ovr = dynamic.currentOVR;

  if (delta.rating !== undefined && Number.isFinite(delta.rating)) {
    entry.ratingTotal = (entry.ratingTotal ?? 0) + delta.rating;
    entry.ratingCount = (entry.ratingCount ?? 0) + 1;
    entry.averageRating = entry.ratingTotal / entry.ratingCount;
  }

  return { ...dynamic, monthlyStats };
}

export function beginPlayerStatsBatch() {
  if (statsBatchDepth++ === 0) {
    batchedStatsOverlay = new Map();
  }
}

export function endPlayerStatsBatch() {
  if (statsBatchDepth <= 0) return;
  statsBatchDepth--;
  if (statsBatchDepth === 0 && batchedStatsOverlay) {
    const overlay = batchedStatsOverlay;
    batchedStatsOverlay = null;
    if (overlay.size > 0) {
      const stats = { ...usePlayersStore.getState().stats };
      for (const [playerId, entry] of overlay) stats[playerId] = entry;
      usePlayersStore.setState({ stats } as any);
    }
  }
}

export function withPlayerStatsBatch<T>(fn: () => T): T {
  beginPlayerStatsBatch();
  try {
    return fn();
  } finally {
    endPlayerStatsBatch();
  }
}

export async function withPlayerStatsBatchAsync<T>(fn: () => Promise<T>): Promise<T> {
  beginPlayerStatsBatch();
  try {
    return await fn();
  } finally {
    endPlayerStatsBatch();
  }
}

function estimateSquadWageBill(teamId: string, squad: FcPlayer[]): number {
  if (!squad.length) return 0;
  const avg = squad.reduce((sum, p) => sum + p.OVR, 0) / squad.length;
  return squad.reduce((sum, p) => {
    const value = marketValueEuros(p, teamId, teamById(teamId).league, avg);
    return sum + estimateAnnualWage(value, p.Age, p.OVR);
  }, 0);
}

function wageAllocation(totalBudget: number, preferredRatio = 0.2): number {
  const total = Math.max(0, Math.round(totalBudget));
  if (total === 0) return 0;
  const ratio = Math.max(0.05, Math.min(0.3, preferredRatio));
  return Math.round(total * ratio);
}

function initialWageBudget(totalBudget: number): number {
  return wageAllocation(totalBudget, 0.2);
}

export const usePlayersStore: UseBoundStore<StoreApi<PlayersState>> = create<PlayersState>()(
  persist(
    (set, get) => ({
      loaded: false,

      myTeamId: null,

      squad: [],

      rosterIds: [],
      loanedPlayers: {},
      clubOverrides: {},
      dynamicPlayers: {},

      budget: INITIAL_BUDGET,

      wageBudget: initialWageBudget(INITIAL_BUDGET),

      wageBill: 0,

      currentDate: GAME_START_DATE,

      fixtures: [],

      leagueScheduleVersion: 0,

      pendingUserMatch: null,

      lastUserMatchResult: null,

      pendingCupDraw: false,

      pendingUclDraw: null,

      pendingDrawQueue: [],

      stats: {},

      dismissedMatchIds: [],

      generateLeagueSchedule: (_myTeamId, league, calendarSeed) => {
        // An explicit seed means a new career is being created; do not inherit
        // cup reservations from whichever career happened to be active before.
        const save = calendarSeed === undefined ? loadSave() : null;
        const seasonStartYear = getSeasonStartYear(save?.season);
        const seed =
          calendarSeed ??
          save?.calendarSeed ??
          deriveCareerCalendarSeed(_myTeamId, seasonStartYear);
        const protectedDates = buildProtectedCompetitionDates(save, league);
        set({
          fixtures: buildFullLeagueSchedule(league, protectedDates, {
            seasonStartYear,
            seed,
            teamLeagueOverrides: save?.teamLeagueOverrides,
            europeanTeamIds: (["ucl", "uel", "uecl"] as const).flatMap((comp) =>
              getEuropeanParticipantsForSave((save ?? {}) as any, comp),
            ),
            europeanTeamIdsByCompetition: {
              ucl: getEuropeanParticipantsForSave((save ?? {}) as any, "ucl"),
              uel: getEuropeanParticipantsForSave((save ?? {}) as any, "uel"),
              uecl: getEuropeanParticipantsForSave((save ?? {}) as any, "uecl"),
            },
          }),
          leagueScheduleVersion: 8,
          pendingUserMatch: null,
          lastUserMatchResult: null,
        });
      },

      ensureLeagueSchedule: () => {
        const { myTeamId, fixtures, leagueScheduleVersion } = get();
        if (!myTeamId) return;

        const team = teamById(myTeamId);
        const league = team.league;

        // Ligas con split: los fixtures de la siguiente fase nacen en el
        // SaveGame cuando termina la previa; hay que traerlos al calendario
        // visible (conservando resultados ya jugados en pantalla).
        const phaseSave = loadSave();
        const saveLeague = phaseSave?.myLeague ?? league;
        const saveFixtures = phaseSave?.fixtures?.[saveLeague] ?? [];
        if (saveFixtures.some((fixture) => fixture.phaseId)) {
          const existingById = new Map(fixtures.map((fixture) => [fixture.id, fixture]));
          const merged = saveFixtures.map((fixture) => {
            const existing = existingById.get(fixture.id);
            if (!existing) return scheduleFixtureFromSaveFixture(fixture);
            return {
              ...existing,
              // Pendientes: manda la fecha de la partida (migración v4 de
              // ritmo); jugados: la fecha en pantalla no se mueve.
              date:
                existing.isPlayed || fixture.result
                  ? existing.date || fixture.date || ""
                  : fixture.date || existing.date || "",
              isPlayed: existing.isPlayed || Boolean(fixture.result),
              homeScore: existing.homeScore ?? fixture.result?.homeGoals ?? null,
              awayScore: existing.awayScore ?? fixture.result?.awayGoals ?? null,
              round: existing.round ?? fixture.round,
              phaseId: existing.phaseId ?? fixture.phaseId,
              phaseLabel: existing.phaseLabel ?? fixture.phaseLabel,
              groupId: existing.groupId ?? fixture.groupId,
              groupLabel: existing.groupLabel ?? fixture.groupLabel,
              countsForStandings: existing.countsForStandings ?? fixture.countsForStandings,
              leaguePlayoff: existing.leaguePlayoff ?? fixture.leaguePlayoff,
            };
          });
          const changed =
            merged.length !== fixtures.length ||
            merged.some((fixture, index) => {
              const previous = fixtures[index];
              return (
                !previous ||
                fixture.id !== previous.id ||
                fixture.date !== previous.date ||
                fixture.isPlayed !== previous.isPlayed ||
                fixture.homeScore !== previous.homeScore ||
                fixture.awayScore !== previous.awayScore ||
                fixture.phaseId !== previous.phaseId
              );
            });
          if (changed) set({ fixtures: merged, leagueScheduleVersion: 8 });
          return;
        }

        // Versión 8: ritmo semanal real con aplazados al entre semana libre
        // más cercano (abril con varias jornadas, sin meses vacíos). La
        // migración conserva los resultados jugados y solo refechaba los
        // partidos pendientes.
        if ((leagueScheduleVersion ?? 0) >= 8 && fixtures.length > 0) return;

        const save = loadSave();
        const protectedDates = buildProtectedCompetitionDates(save, league);
        const seasonStartYear = getSeasonStartYear(save?.season);
        const calendarOptions = {
          seasonStartYear,
          seed: save?.calendarSeed ?? deriveCareerCalendarSeed(myTeamId, seasonStartYear),
          teamLeagueOverrides: save?.teamLeagueOverrides,
          europeanTeamIds: (["ucl", "uel", "uecl"] as const).flatMap((comp) =>
            getEuropeanParticipantsForSave((save ?? {}) as any, comp),
          ),
          europeanTeamIdsByCompetition: {
            ucl: getEuropeanParticipantsForSave((save ?? {}) as any, "ucl"),
            uel: getEuropeanParticipantsForSave((save ?? {}) as any, "uel"),
            uecl: getEuropeanParticipantsForSave((save ?? {}) as any, "uecl"),
          },
          notBeforeDate: save?.currentDate,
        };
        const full = buildFullLeagueSchedule(league, protectedDates, calendarOptions);

        if (fixtures.length === 0) {
          const migrated = rescheduleLeagueAroundSpecialFixtures(
            full,
            protectedDates,
            calendarOptions,
          );
          set({ fixtures: migrated, leagueScheduleVersion: 8 });
          return;
        }

        if (fixtures.length < full.length) {
          const merged = mergeScheduleWithPlayed(full, fixtures, league);
          const migrated = rescheduleLeagueAroundSpecialFixtures(
            merged,
            protectedDates,
            calendarOptions,
          );
          set({ fixtures: migrated, leagueScheduleVersion: 8 });
          return;
        }

        let migrated = fixtures;
        if ((leagueScheduleVersion ?? 0) < 3) {
          // Preserve historical pairings/results while adopting canonical dates
          // wherever a fixture ID still exists in the generated schedule.
          const canonicalById = new Map(full.map((fixture) => [fixture.id, fixture]));
          migrated = migrated.map((fixture) => {
            if (fixture.isPlayed) return fixture;
            const canonical = canonicalById.get(fixture.id);
            return canonical ? { ...fixture, date: canonical.date } : fixture;
          });
        }

        // Older calendars had no season-end deadline and some background
        // rounds were undated. Re-slot only pending fixtures; played dates,
        // scores and fixture IDs remain untouched.
        migrated = rescheduleLeagueAroundSpecialFixtures(migrated, protectedDates, calendarOptions);
        set({ fixtures: migrated, leagueScheduleVersion: 8 });
      },

      clearPendingMatch: () => set({ pendingUserMatch: null, lastUserMatchResult: null }),

      clearPendingCupDraw: () => set({ pendingCupDraw: false }),

      clearPendingUclDraw: () => set({ pendingUclDraw: null }),

      finishPendingDraw: () =>
        set((state) => {
          const [, ...rest] = state.pendingDrawQueue ?? [];
          const next = rest[0] ?? null;
          return {
            pendingDrawQueue: rest,
            pendingCupDraw: next === "cup",
            pendingUclDraw: next && next !== "cup" ? next : null,
          };
        }),

      dismissMatch: (matchId) =>
        set((state) => ({
          dismissedMatchIds: [...state.dismissedMatchIds, matchId],

          pendingUserMatch: null,

          lastUserMatchResult: null,
        })),

      waitForCalendarBackgroundTasks: async () => {
        await Promise.all([academySyncQueue, academyAiMatchdayQueue]);
        if (calendarJumpBackgroundErrors.length > 0) {
          const failedTasks = calendarJumpBackgroundErrors.splice(
            0,
            calendarJumpBackgroundErrors.length,
          );
          const summary = failedTasks.map((item) => item.task).join(", ");
          // Anti-bloqueo: un subsistema asíncrono fallido se registra una
          // vez y el salto sigue; no se da por perdido el calendario.
          warnOnce(
            `calendar-jump-background:${summary}`,
            `[calendario] falló la simulación asíncrona de ${summary}; se continúa el salto sin ese subsistema.`,
            failedTasks[0]?.error,
          );
        }
      },

      beginCalendarJumpAcademyAiBatch: async () => {
        const saveId =
          typeof window === "undefined" ? null : window.localStorage.getItem("fcsim:save:current");
        const state = get();
        if (!saveId || !state.myTeamId) {
          warnOnce(
            "calendar-jump-academy-batch:sin-partida",
            "[calendario] sin partida/club para el lote de cantera; el salto sigue sin lote.",
          );
          return;
        }
        const { beginAcademyAiFastForward } = await import("@/lib/academy/academyAiMatchdayRunner");
        const started = await beginAcademyAiFastForward(saveId, state.currentDate, state.myTeamId);
        if (!started)
          warnOnce(
            "calendar-jump-academy-batch:no-inicia",
            "[calendario] no se pudo activar el lote de academias de la IA; el salto sigue sin lote.",
          );
      },

      finishCalendarJumpAcademyAiBatch: async () => {
        const saveId =
          typeof window === "undefined" ? null : window.localStorage.getItem("fcsim:save:current");
        if (!saveId) return;
        const { endAcademyAiFastForward } = await import("@/lib/academy/academyAiMatchdayRunner");
        endAcademyAiFastForward(saveId);
      },

      flushCalendarJumpAcademyAiChanges: async () => {
        const saveId =
          typeof window === "undefined" ? null : window.localStorage.getItem("fcsim:save:current");
        if (!saveId) {
          warnOnce(
            "calendar-jump-academy-flush:sin-partida",
            "[calendario] sin partida activa para confirmar academias; se continúa.",
          );
          return;
        }
        const { flushAcademyAiPendingChanges } =
          await import("@/lib/academy/academyAiMatchdayRunner");
        const persisted = await flushAcademyAiPendingChanges(saveId);
        if (!persisted)
          warnOnce(
            "calendar-jump-academy-flush:no-persiste",
            "[calendario] no se pudieron confirmar las estadísticas de academias de la IA; se continúa el salto.",
          );
      },

      discardCalendarJumpAcademyAiChanges: async () => {
        const saveId =
          typeof window === "undefined" ? null : window.localStorage.getItem("fcsim:save:current");
        if (!saveId) return;
        const { discardAcademyAiPendingChanges } =
          await import("@/lib/academy/academyAiMatchdayRunner");
        await discardAcademyAiPendingChanges(saveId);
      },

      simulateMatch: (matchId) => {
        const state = get();

        state.init();

        const fixture = state.fixtures.find((f) => f.id === matchId);

        if (!fixture || fixture.isPlayed) return;

        const { sim } = simulateCalendarLeagueFixture(fixture, state);

        if (sim.energyAtEnd) {
          state.setTeamMatchEnergy(fixture.homeTeam, sim.energyAtEnd, fixture.date);
          state.setTeamMatchEnergy(fixture.awayTeam, sim.energyAtEnd, fixture.date);
        }

        const scores = {
          homeScore: sim.homeGoals,
          awayScore: sim.awayGoals,
        };

        let nextFixtures = applyFixtureResult(state.fixtures, matchId, scores);

        const sameDay = unplayedOnDate(nextFixtures, fixture.date).filter(
          (f) => f.id !== matchId && !involvesTeam(f, state.myTeamId!),
        );

        for (const other of sameDay) {
          const { sim: otherResult } = simulateCalendarLeagueFixture(other, state);

          nextFixtures = applyFixtureResult(nextFixtures, other.id, {
            homeScore: otherResult.homeGoals,
            awayScore: otherResult.awayGoals,
          });
        }

        set({
          fixtures: nextFixtures,

          lastUserMatchResult: sim,
        });
      },

      simulateMatchForCalendarJump: (matchId) => {
        const state = get();
        state.init();
        const fixture = get().fixtures.find((item) => item.id === matchId);
        if (!fixture || fixture.isPlayed) {
          // A repeated call is considered complete when the fixture already has
          // a committed result. This makes a partially interrupted jump resumable.
          return !!fixture?.isPlayed;
        }

        try {
          const officialSave = loadSave();
          const officialFixture = officialSave?.fixtures?.[officialSave.myLeague]?.find(
            (item: any) => item.id === matchId,
          );
          // If a previous attempt wrote the official result but was interrupted
          // before updating the calendar cache, reuse that result instead of
          // generating a different score for the same fixture.
          const alreadyCommittedResult = officialFixture?.result as SimResult | undefined;
          let homeXI: Player[] = [];
          let awayXI: Player[] = [];
          let simulated: SimResult | null = null;
          if (!alreadyCommittedResult) {
            try {
              const calendarSim = simulateCalendarLeagueFixture(fixture, get());
              homeXI = calendarSim.homeXI;
              awayXI = calendarSim.awayXI;
              simulated = calendarSim.sim;
              if (homeXI.length !== 11 || awayXI.length !== 11) {
                throw new Error(
                  `No hay una alineación válida para ${fixture.id} (${fixture.homeTeam}: ${homeXI.length}, ${fixture.awayTeam}: ${awayXI.length}).`,
                );
              }
            } catch (simError) {
              // Anti-bloqueo: XI imposible o fallo del motor no detiene el
              // salto; el partido se confirma por fuerza determinista.
              warnOnce(
                `calendar-jump-fixture:${fixture.id}`,
                `[calendario] ${fixture.id} se resuelve por fuerza determinista para que el salto avance.`,
                simError,
              );
              const home = teamById(fixture.homeTeam);
              const away = teamById(fixture.awayTeam);
              simulated = deterministicFixtureResult({
                fixtureId: fixture.id,
                homeId: fixture.homeTeam,
                awayId: fixture.awayTeam,
                homeRating: (home.att + home.mid + home.def) / 3,
                awayRating: (away.att + away.mid + away.def) / 3,
              }) as SimResult;
              homeXI = [];
              awayXI = [];
            }
          }
          const sim = (alreadyCommittedResult ?? simulated) as SimResult;
          // Una repetición tras un commit oficial debe reconstruir el calendario,
          // pero no volver a acreditar goles/apariciones ya guardados en el save.
          const needsPlayerStatsCommit = !alreadyCommittedResult;
          const minuteMap = new Map(
            (sim.ratings ?? []).map((rating: any) => [
              rating.playerId,
              Number(rating.minutes) || 0,
            ]),
          );
          let participants = (sim.ratings ?? []).map((rating: any) => rating.playerId);
          if (participants.length === 0) {
            participants = [...homeXI, ...awayXI].map((player) => player.id);
          }

          if (officialSave && !alreadyCommittedResult) {
            commitCalendarScheduleResults(officialSave, [
              { fixtureId: matchId, date: fixture.date, result: sim },
            ]);
          }

          if (needsPlayerStatsCommit) {
            withPlayerStatsBatch(() => {
              for (const playerId of participants) {
                get().recordAppearance(
                  playerId,
                  fixture.competition,
                  minuteMap.has(playerId) ? minuteMap.get(playerId) : 90,
                );
              }
              for (const event of [...(sim.events ?? []), ...(sim.extraTime?.events ?? [])]) {
                if (!["goal", "penalty_goal", "free_kick_goal"].includes(event.type)) continue;
                get().recordGoal(event.scorerId, fixture.competition);
                if (event.assistId) get().recordAssist(event.assistId, fixture.competition);
              }
            });
          }

          // El motor oficial ya persiste la energía del equipo del usuario al
          // aplicar el resultado. No guardamos la energía de los rivales como
          // si fueran el club dirigido en esta partida.

          const nextFixtures = applyFixtureResult(get().fixtures, matchId, {
            homeScore: sim.homeGoals,
            awayScore: sim.awayGoals,
          });
          set((latest) => ({
            fixtures: nextFixtures,
            pendingUserMatch:
              latest.pendingUserMatch?.id === matchId ? null : latest.pendingUserMatch,
            lastUserMatchResult: null,
            dismissedMatchIds: latest.dismissedMatchIds.includes(matchId)
              ? latest.dismissedMatchIds
              : [...latest.dismissedMatchIds, matchId],
          }));
          // Si ese partido cerró la fase regular, el split ya existe en el
          // SaveGame: traerlo al calendario visible.
          get().ensureLeagueSchedule();
          return true;
        } catch (error) {
          console.error(
            "[simulateMatchForCalendarJump] No se pudo simular el partido:",
            matchId,
            error,
          );
          return false;
        }
      },

      advanceTime: (days, options) => {
        if (days <= 0) return 0;
        // Segunda pestaña en solo-lectura: el avance/salto se aborta.
        // Simular aquí divergía en memoria y, vía sidecars, también en
        // disco (mercado/cantera de la temporada nueva con el SaveGame
        // de la vieja). El banner explica que hay que recargar.
        if (isSaveWriteBlocked()) return 0;

        let state = get();

        if (!state.myTeamId) {
          let cursor = state.currentDate;
          for (let i = 0; i < days; i += 1) {
            const nextDate = addDaysToIso(cursor, 1);
            const prev = new Date(`${cursor}T00:00:00Z`);
            const next = new Date(`${nextDate}T00:00:00Z`);
            if (
              prev.getUTCMonth() !== next.getUTCMonth() ||
              prev.getUTCFullYear() !== next.getUTCFullYear()
            ) {
              measureCalendarJumpPhase("simulation.monthlyProgression", () =>
                applyGlobalMonthlyProgression(next.getUTCMonth(), next.getUTCFullYear(), nextDate),
              );
            }
            cursor = nextDate;
          }
          get().recoverPlayerEnergyToDate(cursor);
          syncPlayerAgesForDate(cursor);
          set({ currentDate: cursor });

          return days;
        }

        // The clock is not allowed to cross a campaign boundary on its own.
        // GameDayBar / Calendar orchestrate the async, checkpointed rollover;
        // returning 0 here forces every caller through that single path.
        try {
          const activeSave = loadSave();
          if (activeSave && activeSave.myTeamId === state.myTeamId && activeSave.season) {
            const seasonEndDate = `${getSeasonStartYear(activeSave.season) + 1}-06-30`;
            const savedDate = String(activeSave.currentDate ?? state.currentDate);
            const effectiveDate = savedDate > state.currentDate ? savedDate : state.currentDate;
            const attemptedDate = addDaysToIso(effectiveDate, 1);
            if (effectiveDate >= seasonEndDate || attemptedDate > seasonEndDate) {
              recordCalendarJumpCounter("season.rolloverBoundaryBlocked");
              return 0;
            }
          }
        } catch (boundaryError) {
          // No cruzar el límite a ciegas, pero tampoco revertir el salto:
          // se devuelve 0 y el resolvedor del salto fuerza el reloj/rollover.
          if (options?.mode === "jump") {
            console.warn(
              "[advanceTime] no se pudo verificar el cierre de temporada; el salto lo resolverá en el límite.",
              boundaryError,
            );
            return 0;
          }
          console.error(
            "[advanceTime] no se pudo verificar el límite de temporada; avance bloqueado:",
            boundaryError,
          );
          return 0;
        }

        try {
          state.init();
        } catch (err) {
          // La inicialización de datos auxiliares (edades/hydration) nunca debe
          // bloquear el avance del calendario. La fecha y los partidos se
          // gestionan por separado más abajo.
          console.error("[advanceTime] init failed:", err);
        }

        try {
          get().ensureLeagueSchedule();
        } catch (err) {
          // El avance del calendario nunca debe quedarse bloqueado por una
          // reparación de fechas. Conservamos el calendario actual y dejamos
          // que el motor siga avanzando.
          console.error("[advanceTime] ensureLeagueSchedule failed:", err);
        }
        state = get();

        const onDay = (() => {
          try {
            return Array.isArray(state.fixtures)
              ? unplayedOnDate(state.fixtures, state.currentDate)
              : [];
          } catch (err) {
            console.error("[advanceTime] current-day fixture lookup failed:", err);
            return [];
          }
        })();

        const userMatch = onDay.find((f) => involvesTeam(f, state.myTeamId!));

        if (userMatch) {
          if (userMatch.competition === "Liga") {
            queueActiveAcademySync(
              state.myTeamId,
              state.currentDate,
              true,
              state.fixtures,
              options?.mode === "jump",
            );
          }
          return 0;
        }

        if (get().pendingUserMatch && options?.mode !== "jump") return 0;

        // En un salto confirmado la ceremonia de copa no detiene el reloj
        // antes del pipeline: el propio pipeline la resuelve sola (sorteo
        // automático) y el calendario limpia la cola al cerrar el día. Antes
        // este return 0 dejaba el salto forzando el reloj día a día sin
        // pasar nunca por la puesta al día de copas, y ninguna copa se
        // jugaba aunque el resto de la temporada sí se simulaba.
        if (get().pendingCupDraw && options?.mode !== "jump") {
          // Una ceremonia ya resuelta u obsoleta en el save (ronda sorteada
          // o club fuera de ella) no puede bloquear el avance para siempre;
          // la ceremonia legítima sigue bloqueando hasta celebrarla/cerrarla.
          try {
            const pendingSave = loadSave();
            const pending = pendingSave?.cupDrawPending;
            const pendingLeague = pending?.league;
            const roundAlreadyDrawn = Boolean(
              pending &&
                pendingLeague &&
                (pendingSave?.cupFixtures?.[pendingLeague] ?? []).some(
                  (fixture: any) => fixture.round === pending.round && !fixture.promotionPlayoff,
                ),
            );
            if (pending && (roundAlreadyDrawn || !state.myTeamId || !pending.teams?.includes(state.myTeamId))) {
              if (pendingSave) saveSave({ ...pendingSave, cupDrawPending: null });
              get().finishPendingDraw();
            } else {
              return 0;
            }
          } catch {
            return 0;
          }
        }

        if (get().pendingUclDraw && options?.mode !== "jump") return 0;

        if ((get().pendingDrawQueue ?? []).length > 0 && options?.mode !== "jump") return 0;

        const nextDate = addDaysToIso(state.currentDate, 1);
        const isJumpTargetDate = options?.mode === "jump" && options.targetDate === nextDate;
        // Energía al día ANTES de los pipelines de copa/Europa/continental
        // de este avance: antes se recuperaba solo en el bucle de liga,
        // después de simularlos, y el partido de copa/continental del
        // usuario perdía un día de recuperación (+5) y evaluaba
        // lesionados con el reloj de ayer. La llamada del bucle queda
        // como red de seguridad y es barata si ya está recuperado.
        try {
          get().recoverPlayerEnergyToDate(nextDate);
        } catch (err) {
          console.error("[advanceTime] energy recovery before pipelines failed:", err);
        }
        const drawQueue: PendingDrawEvent[] = [];

        // --- Copa: procesar al avanzar día, sin depender del calendario ---

        {
          let rawSave: ReturnType<typeof loadSave> = null;
          try {
            rawSave = loadSave();
          } catch (err) {
            // Las migraciones/lecturas de la partida son auxiliares al avance.
            // Una carrera antigua o un save corrupto no puede impedir pasar de día.
            console.error("[advanceTime] loadSave (cup pipeline) failed:", err);
          }

          if (rawSave) {
            // 1. Puesta al día de todas las copas nacionales al avanzar.
            // Antes solo se encolaban los partidos con fecha exactamente
            // igual al día siguiente: una ronda sorteada tarde (save parado
            // reanudado al entrar en Calendario/Copa, ceremonia cerrada,
            // salto que se comía la fecha) nacía con fecha ya pasada y no
            // se jugaba nunca, bloqueando también la puerta global. Ahora
            // advanceNationalCupsToDate sortea lo que falte, programa los
            // partidos que falten y juega todo lo vencido en cadena; solo
            // respeta el partido del usuario en la fecha destino y su
            // ceremonia mientras no llegue el día del partido. Sin filtro
            // de mes: una final vencida también se cierra en junio.
            let currentSave = rawSave;

            if (!isJumpTargetDate) {
              try {
                // Día intermedio de un salto confirmado: la ceremonia no
                // retiene el sorteo y el partido del usuario de ese día se
                // simula como el resto; solo la fecha destino la cierra el
                // calendario. En avance normal manda la ceremonia hasta el
                // día del partido.
                const jumpIntermediate =
                  options?.mode === "jump" &&
                  typeof options.targetDate === "string" &&
                  options.targetDate > nextDate;
                currentSave = measureCalendarJumpPhase("simulation.foreignCups.matches", () =>
                  jumpIntermediate
                    ? completeNationalCupsThroughDate(fixCupDraws(rawSave), nextDate)
                    : advanceNationalCupsToDate(fixCupDraws(rawSave), nextDate),
                );
                saveSave(currentSave);
              } catch (err) {
                console.error("[advanceTime] cup processing failed:", err);
              }
            }

            // 3. Programar ligas background alrededor del próximo partido del usuario

            try {
              if (!isJumpTargetDate) {
                // Programar y resolver ligas en segundo plano sin tocar sus fechas.
                const storeState = usePlayersStore.getState();
                const nextScheduledMatch = storeState.fixtures.find((f) => !f.isPlayed);
                const nextMatchDate = nextScheduledMatch?.date;

                currentSave = measureCalendarJumpPhase("simulation.backgroundLeagues", () =>
                  simulateBackgroundLeaguesOnly(
                    currentSave,
                    nextDate,
                    nextMatchDate,
                    options?.simulateAllLeagues === true,
                  ),
                );
                currentSave = measureCalendarJumpPhase("simulation.backgroundMatches", () =>
                  processScheduledBackgroundSims(currentSave, nextDate, currentSave.myTeamId),
                );

                if (options?.mode === "jump") {
                  const overdue = (currentSave.pendingBackgroundSims ?? []).filter(
                    (entry) => typeof entry.date === "string" && entry.date <= nextDate,
                  );
                  if (overdue.length > 0) {
                    const details = overdue
                      .slice(0, 6)
                      .map(
                        (entry) =>
                          `${entry.isCup ? "copa" : "liga"}:${entry.league} J${Number(entry.matchday)} (${entry.date})`,
                      )
                      .join(", ");
                    // Anti-bloqueo: quedan en cola para reintentarse otro
                    // día; nunca detienen el salto.
                    warnOnce(
                      `advanceTime:overdue:${nextDate}`,
                      `[advanceTime] Quedan ${overdue.length} tarea(s) de otras ligas/copas sin resolver hasta ${nextDate}: ${details}${overdue.length > 6 ? ", …" : ""}. Se reintentarán; el salto continúa.`,
                    );
                  }
                }
                saveSave(currentSave);
              }
            } catch (error) {
              console.error("[advanceTime] background leagues processing failed:", error);
            }

            // Promotion/relegation playoffs are real saved fixtures, but are not
            // national-cup rounds. They use the same match engine and stay pending
            // for the user club in normal advance; in a confirmed calendar jump
            // the user's tie is simulated like the rest (auditoría 19-12-2026:
            // saltando al 25 de junio se jugaban 50/52 partidos de playoff y
            // solo quedaban parados, con fecha pasada, los 2 del Ceuta).
            try {
              currentSave = measureCalendarJumpPhase("simulation.promotionPlayoffs", () =>
                simulatePromotionPlayoffsThroughDate(
                  currentSave,
                  nextDate,
                  options?.mode === "jump",
                ),
              );
              saveSave(currentSave);
            } catch (err) {
              console.error("[advanceTime] promotion playoff processing failed:", err);
            }

            // 2. Detectar si hoy es día de sorteo del usuario

            try {
              const userCountry = LEAGUES[currentSave.myLeague]?.country;

              const primaryLeague = userCountry
                ? getPrimaryLeagueForCountry(userCountry)
                : currentSave.myLeague;

              const cupKey = (primaryLeague || currentSave.myLeague) as LeagueId;

              const CUP_START = new Date(
                `${nationalCupStartForSeason(getSeasonStartYear(currentSave.season))}T00:00:00Z`,
              );

              const todayOffset = Math.floor(
                (new Date(nextDate).getTime() - CUP_START.getTime()) / 86400000,
              );

              const cupStructure =
                (currentSave.cupFixtures as any)[`${cupKey}_structure`] ||
                getCupStructureForCountry(
                  userCountry || "",
                  getSeasonStartYear(currentSave.season),
                );

              const cupSchedule = cupStructure.schedule;

              const isInPreliminary = (() => {
                try {
                  return (
                    initCup(
                      userCountry || "",
                      getSeasonStartYear(currentSave.season),
                    ).preliminaryParticipants?.includes(currentSave.myTeamId) || false
                  );
                } catch {
                  return false;
                }
              })();

              // The full schedule is required for global-round gating. A team
              // with a bye (e.g. Villarreal) may not play the preliminary round,
              // but that round still has to finish before the first main draw.
              const relevantSchedule = cupSchedule.filter((s: any) =>
                s.round === "Preliminar" ? isInPreliminary : true,
              );
              const fullSchedule = cupSchedule;

              const cupFixtures = currentSave.cupFixtures[cupKey] || [];

              const drawStep = relevantSchedule.find((s: any) => {
                const drawDate = new Date(CUP_START.getTime() + s.drawMatchday * 86400000);
                const drawDateIso = drawDate.toISOString().slice(0, 10);
                return (
                  drawDateIso <= nextDate && !cupFixtures.some((f: any) => f.round === s.round)
                );
              });

              if (drawStep) {
                const previousStep = fullSchedule.find(
                  (s: any) => s.globalSlot === drawStep.globalSlot - 1,
                );
                const previousRoundComplete = previousStep
                  ? isGlobalNationalCupRoundComplete(currentSave, previousStep.globalSlot)
                  : true;

                if (previousRoundComplete) {
                  // Solo se detiene el avance si el club del usuario sigue
                  // vivo en esta ronda (o entra en ella). Si ya cayó o no
                  // participa, el sorteo se hace solo: autoDrawForeignCups /
                  // fixCupDraws lo resuelven sin modal y el acceso queda en
                  // el calendario para consultar el resultado.
                  const surviving = getSurvivingCupTeams(currentSave, cupKey);
                  const userAlive =
                    surviving.includes(currentSave.myTeamId) ||
                    cupFixtures.some(
                      (f: any) =>
                        !f.result &&
                        (f.homeId === currentSave.myTeamId || f.awayId === currentSave.myTeamId),
                    ) ||
                    (drawStep.round !== "Preliminar" &&
                      surviving.length === 0 &&
                      initCup(
                        userCountry || "",
                        getSeasonStartYear(currentSave.season),
                      ).participants?.includes(currentSave.myTeamId));
                  const jumpBeyondDraw =
                    options?.mode === "jump" &&
                    typeof options.targetDate === "string" &&
                    options.targetDate > nextDate;
                  if (userAlive && !jumpBeyondDraw) {
                    saveSave(currentSave);
                    drawQueue.push("cup");
                  } else {
                    // Salto confirmado más allá de este día: el sorteo se
                    // hace solo aunque el club siga vivo, sin encolar una
                    // ceremonia que nadie va a celebrar en mitad del salto.
                    currentSave = autoDrawForeignCups(
                      fixCupDraws(currentSave),
                      nextDate,
                      jumpBeyondDraw,
                    );
                    saveSave(currentSave);
                  }
                }
              }

              // 3. Los partidos de la copa del usuario ya los resolvió la
              // puesta al día del paso 1 (advanceNationalCupsToDate): los
              // ajenos de hoy y cualquier vencido, incluido el suyo si la
              // fecha ya pasó. Su partido de la fecha destino queda intacto
              // para jugarlo desde la pantalla de partido.

              if (!isJumpTargetDate) saveSave(currentSave);
            } catch (e) {
              console.error("[advanceTime] user national-cup processing failed:", e);
              saveSave(currentSave);
            }
          }
        }

        // --- UCL: detectar dias de sorteo y partidos ---

        try {
          const rawSave = loadSave();

          if (rawSave) {
            const seasonStartYear = getSeasonStartYear(rawSave.season);
            const uclCalendar = uclCalendarForSeason(seasonStartYear);
            const offset = uclDayOffset(nextDate, seasonStartYear);

            if (!rawSave.ucl && offset >= uclCalendar.leagueDraw) {
              rawSave.ucl = {
                phase: "league" as const,

                seasonNumber: 1,

                participants: getEuropeanParticipantsForSave(rawSave, "ucl"),

                table: getEuropeanParticipantsForSave(rawSave, "ucl").map(emptyTableEntry),

                drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },

                leaguePhaseTable: null,

                bracket: [],
              };

              saveSave(rawSave);
            }

            if (rawSave.ucl) {
              const ucl = rawSave.ucl;
              const userInUcl = ucl.participants?.includes(rawSave.myTeamId);
              const sortedIds = sortUCLTable(ucl.table ?? []).map((entry) => entry.teamId);
              const userRank = sortedIds.indexOf(rawSave.myTeamId);
              const userInPlayoff = userInUcl && userRank >= 8 && userRank < 24;
              const userInKnockout = userInUcl && userRank >= 0 && userRank < 24;
              // Salto confirmado más allá de hoy: el sorteo se hace solo
              // aunque el club siga vivo, igual que la copa nacional. Sin
              // esto, advanceTime re-encolaba el sorteo cada día del salto
              // sin aplicarlo nunca y la competición dependía de que el
              // resolvedor del calendario lo rescatara ese mismo día.
              const jumpBeyondDraw =
                options?.mode === "jump" &&
                typeof options.targetDate === "string" &&
                options.targetDate > nextDate;

              // Sorteos sin el usuario: se hacen solos, sin bloquear avance.
              // El iconito/acceso del calendario sigue presente para verlos.
              // Cronología: nunca con rondas clasificatorias pendientes.
              if (
                offset >= uclCalendar.leagueDraw &&
                !ucl.drawState.leagueDone &&
                isEuropeanQualifyingComplete(rawSave as never, "ucl")
              ) {
                if (userInUcl && !jumpBeyondDraw) {
                  saveSave(rawSave);
                  drawQueue.push("league");
                } else {
                  const drawn = applyUCLLeagueDraw(rawSave, runSwissDraw(ucl.participants));
                  rawSave.ucl = drawn.ucl;
                  rawSave.uclFixtures = drawn.uclFixtures;
                  saveSave(rawSave);
                }
              }

              if (
                offset >= uclCalendar.playoffDraw &&
                rawSave.ucl!.drawState.leagueDone &&
                !rawSave.ucl!.drawState.playoffDone
              ) {
                if (userInPlayoff && !jumpBeyondDraw) drawQueue.push("playoff");
                else {
                  const drawn = applyUCLPlayoffDraw(rawSave);
                  rawSave.ucl = drawn.ucl;
                  rawSave.uclFixtures = drawn.uclFixtures;
                  saveSave(rawSave);
                }
              }

              if (offset >= uclCalendar.knockoutDraw && !rawSave.ucl!.drawState.knockoutDone) {
                if (userInKnockout && !jumpBeyondDraw) drawQueue.push("knockout");
                else {
                  const drawn = applyUCLKnockoutDraw(rawSave);
                  rawSave.ucl = drawn.ucl;
                  saveSave(rawSave);
                }
              }

              // Catch up all UCL AI fixtures through this date (play-offs, knockouts, etc.)
              if (
                !isJumpTargetDate &&
                rawSave.ucl!.drawState.leagueDone &&
                offset >= uclCalendar.leagueDay[0]
              ) {
                const synced = measureCalendarJumpPhase("simulation.champions", () =>
                  simulatePendingUCLThroughDay(rawSave, offset, rawSave.myTeamId),
                );
                if (synced !== rawSave) {
                  rawSave.uclFixtures = synced.uclFixtures;
                  if (synced.ucl) rawSave.ucl = synced.ucl;
                  if (synced.uclChampion) rawSave.uclChampion = synced.uclChampion;
                  saveSave(rawSave);
                }
              }
            }
          }
        } catch (err) {
          console.error("[advanceTime] UCL processing failed:", err);
        }

        // --- Europa League + Conference League: mismo motor que UCL, siempre +1 día ---
        try {
          const rawSave = loadSave();
          if (rawSave) {
            const seasonStartYear = getSeasonStartYear(rawSave.season);
            const start = new Date(`${uclStartForSeason(seasonStartYear)}T00:00:00Z`);
            const offset = Math.floor(
              (new Date(`${nextDate}T00:00:00Z`).getTime() - start.getTime()) / 86400000,
            );
            const calendar = europeanCalendar(seasonStartYear);

            for (const comp of ["uel", "uecl"] as const) {
              if (!rawSave[comp] && offset >= calendar.leagueDraw) {
                const initialized = initializeEuropeanCompetition(rawSave, comp);
                Object.assign(rawSave, initialized);
              }
            }
            saveSave(rawSave);

            const processEuropean = (comp: "uel" | "uecl") => {
              const eu = rawSave[comp];
              if (!eu) return;

              // Solo bloquea el sorteo en el que el club del usuario sigue
              // vivo. Si no participa (o ya cayó), se sortea solo y el
              // acceso queda en el calendario.
              const userInComp = eu.participants?.includes(rawSave.myTeamId);
              const sortedIds = sortUCLTable(eu.table ?? []).map((entry) => entry.teamId);
              const userRank = sortedIds.indexOf(rawSave.myTeamId);
              const needsLeagueDraw =
                offset >= calendar.leagueDraw &&
                !eu.drawState.leagueDone &&
                isEuropeanQualifyingComplete(rawSave as never, comp);
              const needsPlayoffDraw =
                offset >= calendar.playoffDraw &&
                eu.drawState.leagueDone &&
                !eu.drawState.playoffDone;
              const needsKnockoutDraw =
                offset >= calendar.knockoutDraw &&
                eu.drawState.playoffDone &&
                !eu.drawState.knockoutDone;

              if (needsLeagueDraw || needsPlayoffDraw || needsKnockoutDraw) {
                const userAlive = needsLeagueDraw
                  ? userInComp
                  : needsPlayoffDraw
                    ? userInComp && userRank >= 8 && userRank < 24
                    : userInComp && userRank >= 0 && userRank < 24;
                // Salto confirmado más allá de hoy: sorteo automático
                // aunque el club siga vivo, como copa y Champions.
                const jumpBeyondDraw =
                  options?.mode === "jump" &&
                  typeof options.targetDate === "string" &&
                  options.targetDate > nextDate;
                if (userAlive && !jumpBeyondDraw) {
                  if (needsLeagueDraw) drawQueue.push(`${comp}-league` as PendingDrawEvent);
                  else if (needsPlayoffDraw) drawQueue.push(`${comp}-playoff` as PendingDrawEvent);
                  else drawQueue.push(`${comp}-knockout` as PendingDrawEvent);
                  return;
                }
                const drawn = needsLeagueDraw
                  ? applyEuropeanLeagueDraw(rawSave, comp, runSwissDraw(eu.participants))
                  : needsPlayoffDraw
                    ? applyEuropeanPlayoffDraw(rawSave, comp)
                    : applyEuropeanKnockoutDraw(rawSave, comp);
                Object.assign(rawSave, drawn);
                saveSave(rawSave);
              }

              if (!isJumpTargetDate && offset >= calendar.leagueDay[0]) {
                const synced = measureCalendarJumpPhase("simulation.europaConference", () =>
                  simulatePendingEuropeanThroughDay(rawSave, comp, offset, rawSave.myTeamId),
                );
                if (synced !== rawSave) {
                  Object.assign(rawSave, synced);
                  saveSave(rawSave);
                }
              }
            };

            processEuropean("uel");
            processEuropean("uecl");
          }
        } catch (err) {
          console.error("[advanceTime] UEL/UECL processing failed:", err);
        }

        // --- Continental + fase L: fondo por fecha. En avance normal el
        // partido del usuario de hoy NO se simula al instante: se juega
        // en vivo (MatchDayModal lo abre al llegar la fecha). En salto de
        // calendario se resuelve como el resto de partidos intermedios.
        try {
          const rawSave = loadSave();
          if (rawSave && !isJumpTargetDate) {
            const keepUserFixtureDate = options?.mode === "jump" ? undefined : nextDate;
            const synced = measureCalendarJumpPhase("simulation.continental", () =>
              simulateFaseLThroughDate(
                simulateAfcThroughDate(
                  simulateSouthAmericanThroughDate(rawSave, nextDate, { keepUserFixtureDate }),
                  nextDate,
                  { keepUserFixtureDate },
                ),
                nextDate,
                { keepUserFixtureDate },
              ),
            );
            const pendingCeremonies = autoResolveNonUserDrawCeremonies(
              synced as never,
              getSeasonStartYear(synced.season),
              nextDate,
            );
            // Salto confirmado más allá de hoy: la ceremonia del usuario
            // (previas, grupos/octavos continentales, Concacaf, semis de
            // supercopa) se marca celebrada en automático en vez de
            // encolarse cada día sin que nadie la celebre.
            const jumpBeyondCeremony =
              options?.mode === "jump" &&
              typeof options.targetDate === "string" &&
              options.targetDate > nextDate;
            for (const ceremony of pendingCeremonies) {
              if (jumpBeyondCeremony) {
                markDrawCeremony(
                  synced as never,
                  ceremony,
                  getSeasonStartYear(synced.season),
                  true,
                );
              } else {
                drawQueue.push(`ceremony:${ceremony.key}` as PendingDrawEvent);
              }
            }
            saveSave(synced);
          }
        } catch (err) {
          console.error("[advanceTime] Continental/fase L processing failed:", err);
        }

        if (drawQueue.length > 0) {
          // El orden es determinista: Copa nacional → Champions → Europa → Conference.
          const order: PendingDrawEvent[] = [
            "cup",
            "league",
            "playoff",
            "knockout",
            "uel-league",
            "uel-playoff",
            "uel-knockout",
            "uecl-league",
            "uecl-playoff",
            "uecl-knockout",
          ];
          const queue = [...new Set(drawQueue)].sort((a, b) => {
            const rank = (event: PendingDrawEvent) => {
              const index = order.indexOf(event);
              return index >= 0 ? index : order.length;
            };
            return rank(a) - rank(b) || String(a).localeCompare(String(b));
          });
          const first = queue[0];
          // El día de sorteo también cuenta como un día completo de temporada.
          // Esta rama retorna antes del bucle normal de avance, así que procesa
          // aquí la progresión mensual y la recuperación de energía para no
          // saltarse esos efectos justo cuando cambia el mes.
          try {
            const previousDay = new Date(`${state.currentDate}T00:00:00Z`);
            const nextDay = new Date(`${nextDate}T00:00:00Z`);
            if (
              previousDay.getUTCMonth() !== nextDay.getUTCMonth() ||
              previousDay.getUTCFullYear() !== nextDay.getUTCFullYear()
            ) {
              measureCalendarJumpPhase("simulation.monthlyProgression", () =>
                applyGlobalMonthlyProgression(
                  nextDay.getUTCMonth(),
                  nextDay.getUTCFullYear(),
                  nextDate,
                ),
              );
            }
          } catch (error) {
            console.warn("[advanceTime] monthly progression on draw day failed:", error);
          }
          try {
            get().recoverPlayerEnergyToDate(nextDate);
          } catch (error) {
            console.warn("[advanceTime] energy recovery on draw day failed:", error);
          }
          const latest = loadSave();
          if (latest) saveSave(latest);
          const mailboxSave = loadSave();
          if (mailboxSave) {
            const dailyMailbox = measureCalendarJumpPhase("simulation.mailboxNews", () =>
              applyDailyMailboxMessages(mailboxSave, nextDate),
            );
            saveSave(dailyMailbox);
          }
          syncPlayerAgesForDate(nextDate);
          set({
            currentDate: nextDate,
            pendingDrawQueue: queue,
            pendingCupDraw: first === "cup",
            pendingUclDraw: first !== "cup" ? first : null,
          });
          queueActiveAcademySync(
            state.myTeamId,
            nextDate,
            false,
            state.fixtures,
            options?.mode === "jump",
          );
          return 1;
        }

        if (isJumpTargetDate) {
          // En un salto solo mueve el reloj y aplica efectos de fecha. La pantalla
          // Calendario resuelve inmediatamente después los partidos y sorteos de
          // esta fecha, también los del equipo controlado, sin abrir modales.
          const previousDay = new Date(`${state.currentDate}T00:00:00Z`);
          const targetDay = new Date(`${nextDate}T00:00:00Z`);
          if (
            previousDay.getUTCMonth() !== targetDay.getUTCMonth() ||
            previousDay.getUTCFullYear() !== targetDay.getUTCFullYear()
          ) {
            measureCalendarJumpPhase("simulation.monthlyProgression", () =>
              applyGlobalMonthlyProgression(
                targetDay.getUTCMonth(),
                targetDay.getUTCFullYear(),
                nextDate,
              ),
            );
          }
          get().recoverPlayerEnergyToDate(nextDate);
          const targetSave = loadSave();
          if (targetSave) {
            const dailyMailbox = measureCalendarJumpPhase("simulation.mailboxNews", () =>
              applyDailyMailboxMessages(targetSave, nextDate),
            );
            saveSave(dailyMailbox);
          }
          syncPlayerAgesForDate(nextDate);
          set({ currentDate: nextDate, pendingUserMatch: null });
          // Las tareas específicas de partido de la fecha objetivo se delegan al
          // resolvedor del salto, que confirma sus resultados antes de terminar.
          recordCalendarJumpCounter("calendar.targetDayReadyForResolution");
          return 1;
        }

        let date = state.currentDate;

        // Se trabaja sobre una única copia del calendario durante todo el avance.
        // Antes `applyFixtureResult()` hacía un `.map()` sobre TODOS los partidos
        // por cada encuentro simulado, convirtiendo un día con N partidos en un
        // coste O(N²). Marcar el fixture por índice mantiene el coste lineal.
        const fixtures = [...state.fixtures];
        const fixtureIndex = new Map<string, number>();
        for (let index = 0; index < fixtures.length; index += 1) {
          fixtureIndex.set(fixtures[index].id, index);
        }

        let advanced = 0;
        let academyLeagueMatchDate: string | null = null;

        let pendingUserMatch: ScheduleFixture | null = null;
        let scheduleResultsToCommit: Array<{
          fixtureId: string;
          date?: string;
          result: SimResult;
        }> = [];
        const persistScheduleResults = () => {
          if (scheduleResultsToCommit.length === 0) return;
          const currentSave = loadSave();
          if (currentSave) {
            const updatedSave = commitCalendarScheduleResults(currentSave, scheduleResultsToCommit);
            // Si el commit cerró la fase regular, el split nace en el
            // SaveGame: incorporarlo a la copia local para que el mismo
            // salto de calendario pueda seguir jugándolo.
            for (const fixture of updatedSave.fixtures?.[updatedSave.myLeague] ?? []) {
              if (!fixture.phaseId || fixtureIndex.has(fixture.id)) continue;
              fixtureIndex.set(fixture.id, fixtures.length);
              fixtures.push(scheduleFixtureFromSaveFixture(fixture));
            }
          }
          scheduleResultsToCommit = [];
        };
        const simFixture = (f: ScheduleFixture) => {
          try {
            const {
              sim: result,
              homeXI,
              awayXI,
            } = measureCalendarJumpPhase("simulation.userLeagueFixture", () =>
              simulateCalendarLeagueFixture(f, get()),
            );
            if (homeXI.length !== 11 || awayXI.length !== 11) {
              throw new Error(
                `Alineación vacía en ${f.id} (${f.homeTeam}: ${homeXI.length}, ${f.awayTeam}: ${awayXI.length}).`,
              );
            }

            const minuteMap = new Map(
              (result.ratings ?? []).map((r: any) => [r.playerId, Number(r.minutes) || 0]),
            );
            let participants = result.ratings?.length
              ? result.ratings.map((r: any) => r.playerId)
              : [];

            if (participants.length === 0) {
              participants = [...homeXI, ...awayXI].map((player) => player.id);
            }

            for (const playerId of participants) {
              try {
                get().recordAppearance(
                  playerId,
                  f.competition,
                  minuteMap.has(playerId) ? minuteMap.get(playerId) : 90,
                );
              } catch (err) {
                console.warn("[advanceTime] appearance update skipped:", playerId, err);
              }
            }

            for (const ev of [...(result.events ?? []), ...(result.extraTime?.events ?? [])]) {
              if (!["goal", "penalty_goal", "free_kick_goal"].includes(ev.type)) continue;
              try {
                get().recordGoal(ev.scorerId, f.competition);
                if (ev.assistId) get().recordAssist(ev.assistId, f.competition);
              } catch (err) {
                console.warn("[advanceTime] goal stat update skipped:", err);
              }
            }

            scheduleResultsToCommit.push({ fixtureId: f.id, date: f.date, result });
            const index = fixtureIndex.get(f.id);
            if (index !== undefined) {
              fixtures[index] = {
                ...fixtures[index],
                isPlayed: true,
                homeScore: result.homeGoals,
                awayScore: result.awayGoals,
              };
            }
          } catch (err) {
            // Un partido de IA nunca puede bloquear el calendario completo.
            // Conservamos el fixture como jugado con un resultado neutro para
            // que el día pueda continuar y el partido no vuelva a procesarse.
            warnOnce(
              `advanceTime:fixture:${f.id}`,
              `[advanceTime] fallo aislado simulando ${f.id} (${f.homeTeam}–${f.awayTeam}); se resuelve por fuerza determinista y el calendario sigue. No se guardará un 0-0 ficticio: el marcador sale de la fuerza de ambos clubes.`,
              err,
            );

            const home = teamById(f.homeTeam);
            const away = teamById(f.awayTeam);
            const fallbackResult = deterministicFixtureResult({
              fixtureId: f.id,
              homeId: f.homeTeam,
              awayId: f.awayTeam,
              homeRating: (home.att + home.mid + home.def) / 3,
              awayRating: (away.att + away.mid + away.def) / 3,
            }) as SimResult;
            scheduleResultsToCommit.push({ fixtureId: f.id, date: f.date, result: fallbackResult });
            const index = fixtureIndex.get(f.id);
            if (index !== undefined) {
              fixtures[index] = {
                ...fixtures[index],
                isPlayed: true,
                homeScore: fallbackResult.homeGoals,
                awayScore: fallbackResult.awayGoals,
              };
            }
          }
        };

        for (let d = 0; d < days; d++) {
          scheduleResultsToCommit = [];
          const previousDate = date;
          const nextDate = addDaysToIso(date, 1);

          // La progresión ocurre al entrar en un nuevo mes de la partida.
          // Así no depende de que haya un partido de liga justo ese día.
          try {
            const prev = new Date(`${previousDate}T00:00:00Z`);
            const next = new Date(`${nextDate}T00:00:00Z`);
            const prevMonth = prev.getUTCMonth();
            const prevYear = prev.getUTCFullYear();
            const nextMonth = next.getUTCMonth();
            const nextYear = next.getUTCFullYear();
            if (nextMonth !== prevMonth || nextYear !== prevYear) {
              measureCalendarJumpPhase("simulation.monthlyProgression", () =>
                applyGlobalMonthlyProgression(nextMonth, nextYear, nextDate),
              );
            }
          } catch (error) {
            console.warn("[advanceTime] monthly progression failed:", error);
          }

          // La energía se recupera con el paso del calendario, nunca por forma.
          try {
            get().recoverPlayerEnergyToDate(nextDate);
          } catch (err) {
            console.error("[advanceTime] energy recovery failed:", err);
          }

          const onDay = (() => {
            try {
              return unplayedOnDate(fixtures, nextDate);
            } catch (err) {
              console.error("[advanceTime] fixture lookup failed for next day:", err);
              return [];
            }
          })();

          const userMatch = onDay.find((f) => involvesTeam(f, state.myTeamId!));

          if (userMatch) {
            if (userMatch.competition === "Liga") academyLeagueMatchDate = nextDate;
            // Todas las estadísticas del resto de la jornada se publican en un
            // único update de Zustand en lugar de uno por jugador/acción.
            withPlayerStatsBatch(() => {
              for (const f of onDay) {
                if (f.id !== userMatch.id) simFixture(f);
              }
            });

            date = nextDate;
            advanced++;
            pendingUserMatch = fixtures.find((f) => f.id === userMatch.id) ?? userMatch;
            if (days === 1) set({ currentDate: date, fixtures: [...fixtures], pendingUserMatch });
            persistScheduleResults();
            break;
          }

          withPlayerStatsBatch(() => {
            for (const f of onDay) simFixture(f);
          });

          date = nextDate;
          if (days === 1)
            set({ currentDate: date, fixtures: [...fixtures], pendingUserMatch: null });
          persistScheduleResults();
          try {
            const dailySave = loadSave();
            if (dailySave) {
              const dailyMailbox = measureCalendarJumpPhase("simulation.mailboxNews", () =>
                applyDailyMailboxMessages(dailySave, nextDate),
              );
              saveSave(dailyMailbox);
            }
          } catch (err) {
            console.warn("[advanceTime] daily mailbox generation failed:", err);
          }
          advanced++;
        }

        syncPlayerAgesForDate(date);

        set({
          currentDate: date,

          fixtures,

          pendingUserMatch,
          squad: state.squad.length ? [...state.squad] : state.squad,
        });

        queueActiveAcademySync(
          state.myTeamId,
          date,
          academyLeagueMatchDate === date,
          fixtures,
          options?.mode === "jump",
        );

        return advanced;
      },

      resetGameDate: () => {
        syncPlayerAgesForDate(GAME_START_DATE);
        set({ currentDate: GAME_START_DATE, squad: [...get().squad] });
      },

      isMarketOpen: () => isMarketOpenForIso(get().currentDate),

      init: () => {
        // `loaded` puede venir restaurado de un snapshot sin que el
        // detalle del catálogo esté en memoria (recarga directa en
        // /squad o /lineup): solo es «listo» con registros reales.
        if (get().loaded && isCatalogLoaded() && RAW_CATALOG.length > 0) {
          syncPlayerAgesForDate(get().currentDate);
          return;
        }
        // Fase I-B: `loaded` solo pasa a true con el detalle del catálogo
        // ya en memoria (chunks perezosos). Hasta entonces las pantallas
        // muestran su estado de carga (usePlayersReady) y el menú puede
        // pintarse con el índice ligero. Si la carga falla, `loaded`
        // sigue en false y el siguiente init() reintenta.
        void loadCatalog()
          .then(() => {
            syncPlayerAgesForDate(get().currentDate);
            const wasLoaded = get().loaded;
            if (!wasLoaded) {
              set({ loaded: true });
              rebuildMarketPlayerSignalsFromStore();
            }
            // Rehidratar siempre al llegar el detalle: el roster/squad
            // pudieron fijarse antes de cargar (pantalla directa) y
            // quedar vacíos; hydrateMyTeam repara desde squadForTeam.
            const teamId = get().myTeamId;
            if (teamId) get().hydrateMyTeam();
          })
          .catch((error) => {
            console.error("No se pudo cargar el catálogo de jugadores:", error);
          });
      },

      setMyTeam: (teamId, opts) => {
        const team = teamById(teamId);
        const rawDefaultSquad = squadForTeam(team.id);
        const previousStats = get().stats;
        const defaultSquad = rawDefaultSquad.map((raw) =>
          dynamicFcPlayerView(raw, previousStats[String(raw.ID)]),
        );
        const rosterIds = defaultSquad.map((p) => String(p.ID));
        const prev = get();
        const avgOvr =
          defaultSquad.length > 0
            ? defaultSquad.reduce((sum, p) => sum + p.OVR, 0) / defaultSquad.length
            : (team.att + team.mid + team.def) / 3;

        const shouldReset = opts?.resetBudget || prev.myTeamId !== teamId;
        const wageBill = getClubWageBill(teamId);
        // Fase B (P0-2): el presupuesto total es la envolvente fichajes +
        // reserva salarial calibrada sobre la masa real. Sin sumar la
        // reserva, un gigante arrancaba con margen salarial de -134 M€.
        let totalBudget = shouldReset
          ? teamInitialBudget(avgOvr, team.league, team.id) + wageReserveForBill(wageBill)
          : prev.budget;

        totalBudget = Math.max(0, Math.round(totalBudget));
        const previousRatio =
          !shouldReset && prev.myTeamId === teamId && prev.budget > 0
            ? (prev.wageBudget ?? initialWageBudget(prev.budget)) / prev.budget
            : 0.2;
        const wageBudget = normalizeUserWageBudget(totalBudget, wageBill, previousRatio);

        set({
          myTeamId: teamId,
          rosterIds,
          squad: defaultSquad,
          loanedPlayers: shouldReset ? {} : prev.loanedPlayers,
          budget: totalBudget,
          wageBill,
          wageBudget,
        });
      },

      hydrateMyTeam: () => {
        const { myTeamId, rosterIds } = get();
        if (!myTeamId) return;

        const team = teamById(myTeamId);
        const currentRosterIds = repairedRosterIds(team.id, rosterIds);
        const state = get();
        const wageBill = getClubWageBill(myTeamId);

        // En el modelo actual `budget` es el presupuesto TOTAL. La masa salarial
        // real (`wageBill`) nunca aumenta artificialmente ese presupuesto.
        // Las partidas nuevas/actualizadas conservan el total directamente.
        const totalBudget = Math.max(0, Math.round(state.budget || INITIAL_BUDGET));
        // Asignación antigua muy por debajo de la masa (modelo 5-30%):
        // recalibrar sobre la masa real en vez de respetar la cuota rota.
        const ratio =
          state.budget > 0 && state.wageBudget >= wageBill * 0.8
            ? state.wageBudget / Math.max(1, state.budget)
            : 0.2;
        const wageBudget = normalizeUserWageBudget(totalBudget, wageBill, ratio);

        const hydratedSquad = syncSquadFromRoster(currentRosterIds).map((raw) =>
          dynamicFcPlayerView(raw, state.stats[String(raw.ID)]),
        );
        set({
          rosterIds: currentRosterIds,
          squad: hydratedSquad,
          budget: totalBudget,
          wageBill,
          wageBudget,
        });
      },

      clear: () => {
        resetMarketPlayerSignals();
        clearDynamicPlayers();
        syncPlayerAgesForDate(GAME_START_DATE);
        set({
          squad: [],

          rosterIds: [],
          loanedPlayers: {},
          clubOverrides: {},
          dynamicPlayers: {},

          myTeamId: null,

          budget: INITIAL_BUDGET,
          wageBudget: initialWageBudget(INITIAL_BUDGET),
          wageBill: 0,

          currentDate: GAME_START_DATE,

          fixtures: [],

          pendingUserMatch: null,

          lastUserMatchResult: null,

          dismissedMatchIds: [],
          stats: {},
        });
      },

      resetAllStats: () => {
        resetMarketPlayerSignals();
        set({ stats: {} });
      },

      resetBudget: () => {
        const state = get();
        const team = state.myTeamId ? teamById(state.myTeamId) : null;
        const baseTotal = team
          ? teamInitialBudget((team.att + team.mid + team.def) / 3, team.league, team.id)
          : INITIAL_BUDGET;
        const wageBill = state.myTeamId ? getClubWageBill(state.myTeamId) : 0;
        const total = Math.max(0, Math.round(baseTotal + wageReserveForBill(wageBill)));
        set({
          budget: total,
          wageBill,
          wageBudget: normalizeUserWageBudget(total, wageBill, 0.2),
        });
      },

      spendBudget: (cost) => {
        const state = get();
        const amount = Math.max(0, Math.round(cost));
        const availableTransferBudget = Math.max(0, state.budget - state.wageBudget);
        if (amount <= 0 || availableTransferBudget < amount) return false;

        const total = Math.max(0, state.budget - amount);
        set({
          budget: total,
          wageBudget: preserveUserWageBudget(total, state.wageBill, state.wageBudget),
        });
        return true;
      },

      setWageBudget: (value) => {
        const state = get();
        const total = Math.max(0, Math.round(state.budget || 0));
        const wageBill = state.myTeamId
          ? getClubWageBill(state.myTeamId)
          : Math.max(0, Math.round(state.wageBill));
        const bounds = userWageBudgetBounds(total, wageBill, state.wageBudget);
        const requested = Math.max(bounds.min, Math.min(bounds.max, Math.round(value)));
        set({ budget: total, wageBudget: requested, wageBill });
      },

      syncWageStateFromMarket: () => {
        const state = get();
        if (!state.myTeamId) return;
        const bill = getClubWageBill(state.myTeamId);
        const total = Math.max(0, Math.round(state.budget || 0));
        set({
          wageBill: bill,
          wageBudget: preserveUserWageBudget(total, bill, state.wageBudget),
          budget: total,
        });
      },

      renewPlayerContract: (input) => {
        const state = get();
        if (!state.myTeamId) {
          return {
            playerId: input.playerId,
            playerName: "Jugador",
            clubId: "",
            renewed: false,
            accepted: false,
            wage: input.wage,
            years: input.years,
            releaseClause: input.releaseClause,
            signingBonus: input.signingBonus,
            previousWage: 0,
            message: "No hay equipo seleccionado.",
          };
        }
        const beforeBudget = Math.max(0, Math.round(state.budget));
        const result = renewUserPlayer({ ...input, clubId: state.myTeamId });
        if (result.renewed) {
          const signingBonus = Math.max(0, Math.round(result.signingBonus));
          // Mismo modelo que registerRenewal y que un fichaje: sólo la prima
          // sale del presupuesto total/de fichajes; la subida salarial
          // consume margen al subir la masa real, sin reducir además la
          // asignación. Restar también la subida de total y asignación
          // contaba el margen dos veces (y con bajada de ficha lo inflaba).
          const expectedBudget = Math.max(0, beforeBudget - signingBonus);
          const live = get();
          const postWageBill = getClubWageBill(state.myTeamId);
          const expectedWageBudget = preserveUserWageBudget(
            expectedBudget,
            postWageBill,
            live.wageBudget,
          );
          const rosterIds = [...live.rosterIds];
          const currentStats = live.stats[String(result.playerId)];
          const baseStats = currentStats ?? defaultStats();
          const nextStats = input.squadRole
            ? {
                ...live.stats,
                [String(result.playerId)]: {
                  ...baseStats,
                  squadRole: input.squadRole,
                  squadRoleIsNegotiated: true,
                },
              }
            : live.stats;
          set({
            budget: expectedBudget,
            wageBudget: expectedWageBudget,
            wageBill: postWageBill,
            stats: nextStats,
            squad: syncSquadFromRoster(rosterIds),
          });
          // No recalculamos la proporción del mercado después de renovar: la
          // subida ya consume margen vía masa salarial y la prima ya salió
          // de la bolsa de fichajes.
          void saveTransferSystem();
        }
        return result;
      },

      isInMyRoster: (playerId) => get().rosterIds.includes(playerId),

      buyPlayer: (playerId, cost) => {
        const state = get();

        if (!isMarketOpenForIso(state.currentDate)) {
          return {
            ok: false,

            reason:
              "El mercado de fichajes está cerrado. Avanza el calendario a una ventana de mercado.",
          };
        }

        if (!state.myTeamId) {
          return { ok: false, reason: "No hay equipo seleccionado." };
        }

        if (state.rosterIds.includes(playerId)) {
          return { ok: false, reason: "El jugador ya está en tu plantilla." };
        }

        const fc = FC_BY_ID.get(playerId) ?? DYNAMIC_BY_ID.get(playerId);

        if (!fc) return { ok: false, reason: "Jugador no encontrado." };

        const availableTransferBudget = Math.max(0, state.budget - state.wageBudget);
        if (availableTransferBudget < cost) {
          return {
            ok: false,
            reason: `Presupuesto de fichajes insuficiente (disponible: ${formatEuro(availableTransferBudget)}).`,
          };
        }

        const rosterIds = [...state.rosterIds, playerId];
        // El mundo tiene que enterarse: el jugador deja su club y pasa al tuyo.
        setPlayerClub(playerId, state.myTeamId);

        set({
          clubOverrides: { ...getClubOverrides() },

          budget: state.budget - cost,
          wageBill: getClubWageBill(state.myTeamId),

          rosterIds,

          squad: syncSquadFromRoster(rosterIds),
        });

        return { ok: true };
      },

      applyMarketMoves: (moves) => {
        if (!moves.length) return;
        for (const move of moves) setPlayerClub(move.playerId, move.toClubId);
        set({ clubOverrides: { ...getClubOverrides() } });
      },

      addLoanedPlayer: (playerId, fromClubId, endDate) => {
        const state = get();
        if (!state.myTeamId) return { ok: false, reason: "No hay equipo seleccionado." };
        if (state.rosterIds.includes(playerId)) {
          return { ok: false, reason: "El jugador ya está en tu plantilla." };
        }
        const rosterIds = [...state.rosterIds, playerId];
        // La cesión cambia el control (energía/club) sin tocar pertenencia.
        SIM_PLAYER_VIEW_CACHE.delete(String(playerId));
        set({
          rosterIds,
          loanedPlayers: {
            ...state.loanedPlayers,
            [playerId]: { fromClubId, endDate },
          },
          squad: syncSquadFromRoster(rosterIds),
        });
        return { ok: true };
      },

      removeLoanedPlayer: (playerId) => {
        const state = get();
        if (!state.loanedPlayers[playerId]) return;
        const rosterIds = state.rosterIds.filter((id) => id !== playerId);
        SIM_PLAYER_VIEW_CACHE.delete(String(playerId));
        const nextLoans = { ...state.loanedPlayers };
        delete nextLoans[playerId];
        set({
          rosterIds,
          loanedPlayers: nextLoans,
          squad: syncSquadFromRoster(rosterIds),
        });
      },

      isLoanedPlayer: (playerId) => !!get().loanedPlayers[playerId],

      sellPlayer: (playerId, price) => {
        const state = get();

        if (!isMarketOpenForIso(state.currentDate)) {
          return {
            ok: false,

            reason:
              "El mercado de fichajes está cerrado. Avanza el calendario a una ventana de mercado.",
          };
        }

        if (!state.myTeamId) {
          return { ok: false, reason: "No hay equipo seleccionado." };
        }

        if (!state.rosterIds.includes(playerId)) {
          return { ok: false, reason: "El jugador no está en tu plantilla." };
        }

        if (state.loanedPlayers[playerId]) {
          return {
            ok: false,
            reason: "Un jugador cedido no se puede vender: debe volver a su club de origen.",
          };
        }

        if (state.rosterIds.length <= 11) {
          return {
            ok: false,

            reason: "Debes mantener al menos 11 jugadores en la plantilla.",
          };
        }

        const rosterIds = state.rosterIds.filter((id) => id !== playerId);
        // Si el motor de mercado ya ha colocado al jugador en su nuevo club se
        // respeta; si la venta se hace fuera del mercado, queda sin equipo.
        if (clubOfPlayer(playerId) === state.myTeamId) setPlayerClub(playerId, null);

        const nextWageBill = getClubWageBill(state.myTeamId);
        // Las ventas del mercado ya han actualizado la caja a través de
        // BudgetManager.registerSale(). `sellPlayer()` solo reconcilia la
        // plantilla; no vuelve a sumar el salario liberado ni la venta.
        // Esto evita duplicar el ahorro salarial cuando el motor cierra una
        // negociación y la UI sincroniza la plantilla inmediatamente.
        const nextTotal = Math.max(0, Math.round(state.budget));

        set({
          clubOverrides: { ...getClubOverrides() },
          budget: nextTotal,
          wageBill: nextWageBill,
          // La asignación salarial no es caja de fichajes: al vender sólo
          // aumenta el presupuesto por el precio y baja la masa salarial.
          wageBudget: state.wageBudget,
          rosterIds,
          squad: syncSquadFromRoster(rosterIds),
        });

        return { ok: true };
      },

      searchMarket: ({ search, position, limit = 100 }) => {
        syncPlayerAgesForDate(get().currentDate);
        const inRoster = new Set(get().rosterIds);
        const q = search.trim().toLowerCase();
        const out: FcPlayer[] = [];

        for (const raw of RAW_PLAYERS) {
          const id = String(raw.ID);
          if (inRoster.has(id)) continue;
          if (getMarketPlayer(id)?.retired) continue;
          if (position !== "all" && mapEaPosition(raw.Position) !== position) continue;
          if (q && !raw.Name.toLowerCase().includes(q)) continue;
          out.push(dynamicFcPlayerView(raw, get().stats[id]));
        }

        out.sort((a, b) => b.OVR - a.OVR);
        return out.slice(0, limit);
      },

      getRawPlayers: () => {
        const state = usePlayersStore.getState();
        syncPlayerAgesForDate(state.currentDate);
        // This is consumed by the transfer-market UI and scouting screens.
        // They need an active-player catalogue, not the historical base JSON:
        // retirement entries must disappear from the whole current career.
        const active = (raw: FcPlayer) =>
          !(raw as any).retired && !getMarketPlayer(String(raw.ID))?.retired;
        return [
          ...RAW_PLAYERS.filter(active).map((raw) =>
            dynamicFcPlayerView(raw, state.stats[String(raw.ID)]),
          ),
          ...Array.from(DYNAMIC_BY_ID.values())
            .filter(active)
            .map((raw) => dynamicFcPlayerView(raw, state.stats[String(raw.ID)])),
        ];
      },

      hydrateDynamicPlayers: (players) => {
        restoreDynamicPlayers(players ?? {});
        set({ dynamicPlayers: { ...(players ?? {}) } });
        // Los clubes pool materializados recuperan su media desde la
        // plantilla guardada, no desde la ficha estática F2.
        refreshMaterializedPoolRatings();
      },

      importLegacyStats: (players) => {
        const next = { ...get().stats };

        for (const p of Object.values(players)) {
          next[p.id] = {
            goals: p.goals,

            assists: p.assists,

            appearances: p.appearances,

            injuredUntil: p.injuredUntil,

            injuryReason: p.injuryReason,

            morale: p.morale,

            formHistory: p.formHistory ?? [],

            yellowCards: 0,

            redCards: 0,

            accumulatedYellowCards: 0,
            energy: Math.max(0, Math.min(100, Number((p as any).energy ?? STAMINA_START))),
            energyLastUpdatedDate: GAME_START_DATE,
            // Fase M: stats legacy incompletas a propósito; los lectores usan ??.
          } as PlayerStats;
        }

        set({ stats: next });
      },

      getFcSquadByTeamId: (teamId) => {
        const { myTeamId, rosterIds } = get();

        if (myTeamId === teamId && rosterIds.length > 0) {
          // Roster antiguo vacío de resolubles/truncado: se completa con
          // la plantilla real del club (sin perder fichajes válidos) en
          // vez de pintar «No hay jugadores…» en Dirección de equipo.
          return syncSquadFromRoster(repairedRosterIds(teamId, rosterIds)).map((raw) =>
            dynamicFcPlayerView(raw, get().stats[String(raw.ID)]),
          );
        }

        const team = teamById(teamId);

        if (!team) {
          console.warn(`Team not found for ID: ${teamId}`);

          return [];
        }

        const squad = squadForTeam(team.id);

        if (!squad) {
          console.warn(`No players found for team: ${team.name} (ID: ${teamId})`);
          return [];
        }

        return squad.map((raw) => dynamicFcPlayerView(raw, get().stats[String(raw.ID)]));
      },

      getSimPlayer: (playerId) => {
        // Una retirada conserva su historial, pero nunca vuelve a ser un
        // jugador activo para alineaciones, mercado o simulación.
        if (getMarketPlayer(String(playerId))?.retired) return undefined;
        const fc = fcPlayerById(playerId);

        if (!fc) return undefined;

        const statsRef = get().stats[playerId];
        const stats = statsRef ?? defaultStats();

        // Vía rápida de la caché de vista: si no cambió la media dinámica,
        // la edad ni la pertenencia de su club (la versión cubre fichajes,
        // cantera y reseteos de overrides), la vista vale refrescando los
        // campos baratos, sin resolver club/roster en cada partido.
        const fastView = SIM_PLAYER_VIEW_CACHE.get(String(playerId));
        if (
          fastView &&
          fastView.fc === fc &&
          fastView.dynamicRef === stats.dynamicStats &&
          fastView.age === fc.Age &&
          fastView.membershipKey === getTeamMembershipVersion(fastView.teamId)
        ) {
          const view = fastView.player as Player & Record<string, unknown>;
          if (fastView.statsRef !== statsRef) {
            view.goals = stats.goals;
            view.assists = stats.assists;
            view.appearances = stats.appearances;
            view.injuredUntil = stats.injuredUntil;
            view.injuredUntilDate = stats.injuredUntilDate;
            view.injuryStartDate = stats.injuryStartDate;
            view.injuryDurationDays = stats.injuryDurationDays;
            view.injuryType = stats.injuryType;
            view.injuryArea = stats.injuryArea;
            view.injuryReason = stats.injuryReason;
            view.recoveryMinutes = stats.recoveryMinutes;
            view.morale = stats.morale;
            view.formHistory = stats.formHistory;
            if (fastView.isUserControlledPlayer) {
              view.energy = Math.max(0, Math.min(100, Number(stats.energy ?? STAMINA_START)));
            }
            fastView.statsRef = statsRef;
          }
          const recoveryDateKey =
            stats.injuredUntilDate &&
            stats.injuredUntilDate >= recoveryThresholdFor(get().currentDate)
              ? get().currentDate
              : "";
          if (fastView.recoveryDateKey !== recoveryDateKey) {
            const recovery = recoveryState(stats, get().currentDate);
            view.recoveryDelta = recovery.delta;
            view.relapseRisk = recovery.relapseRisk;
            fastView.recoveryDateKey = recoveryDateKey;
          }
          if (!fastView.isUserControlledPlayer) {
            fastView.player.energy = STAMINA_START;
            (fastView.player as Player & { energyLastUpdatedDate?: string }).energyLastUpdatedDate =
              get().currentDate || GAME_START_DATE;
          }
          return fastView.player;
        }

        const { myTeamId, rosterIds } = get();
        const inRoster = rosterIdSet(rosterIds).has(playerId);

        // El club real manda: primero la plantilla del usuario, después los
        // traspasos ya cerrados (CLUB_OVERRIDES) y sólo al final el club que
        // traía el JSON base. Sin esto, un jugador fichado por otro club
        // seguía saliendo con el escudo de su equipo anterior en alineaciones
        // y clasificaciones individuales.
        const overriddenClub = clubOfPlayer(playerId);
        const explicitClubOverride = Object.prototype.hasOwnProperty.call(
          getClubOverrides(),
          String(playerId),
        );
        // An explicit empty override means released/free/retired. It must not
        // fall through to the club the player had in the static JSON database.
        const teamIdOverride =
          myTeamId && inRoster
            ? myTeamId
            : explicitClubOverride
              ? (overriddenClub ?? "")
              : undefined;

        // La energía física persistente es exclusiva de los jugadores que
        // pertenecen a la plantilla del usuario. No inferimos esto solo por
        // `teamIdOverride`: un movimiento/traspaso legado podría dejar un
        // clubOverride apuntando temporalmente al equipo del usuario y hacer
        // que un jugador CPU arrastre energía de una jornada anterior.
        // Los equipos CPU empiezan SIEMPRE cada partido con 100 y su desgaste
        // solo existe dentro de la simulación de ese encuentro.
        const isUserControlledPlayer = !!myTeamId && inRoster;
        // Caché de vista por jugador (salto largo 29-12-2026): getSimSquad
        // se invalida en cuanto cambia cualquier stat o la fecha, y
        // reconstruía la vista de los ~30 de la plantilla en cada partido
        // de fondo. La vista de un jugador solo depende de su entrada de
        // stats (referencia: cada mutación crea objeto nuevo), su club,
        // su edad y, si está de baja/volviendo, la fecha (recoveryDelta).
        // El valor de mercado depende además de la fuerza del club, que
        // cambia con la pertenencia: entra la versión de plantilla.
        // La recuperación solo depende de la fecha durante la baja y las
        // ~6 semanas siguientes al alta; después delta=0 exacto y la
        // vista no debe reconstruirse a diario por una lesión antigua.
        const recoveryDateKey =
          stats.injuredUntilDate &&
          stats.injuredUntilDate >= recoveryThresholdFor(get().currentDate)
            ? get().currentDate
            : "";
        const membershipKey = getTeamMembershipVersion(
          teamIdOverride ?? baseClubId(fc) ?? "",
        );
        const cachedView = SIM_PLAYER_VIEW_CACHE.get(String(playerId));
        if (
          cachedView &&
          cachedView.fc === fc &&
          cachedView.teamIdOverride === teamIdOverride &&
          cachedView.isUserControlledPlayer === isUserControlledPlayer &&
          cachedView.age === fc.Age &&
          cachedView.membershipKey === membershipKey &&
          cachedView.dynamicRef === stats.dynamicStats
        ) {
          // La entrada de stats cambia tras cada partido (apariciones,
          // forma, moral), pero la vista cara (media, atributos, valor)
          // solo depende de dynamicStats, que cambia al mes. Se refrescan
          // en sitio los campos baratos en vez de reconstruir la vista:
          // reconstruir los 22 titulares era el mayor coste del salto.
          const view = cachedView.player as Player & Record<string, unknown>;
          if (cachedView.statsRef !== statsRef) {
            view.goals = stats.goals;
            view.assists = stats.assists;
            view.appearances = stats.appearances;
            view.injuredUntil = stats.injuredUntil;
            view.injuredUntilDate = stats.injuredUntilDate;
            view.injuryStartDate = stats.injuryStartDate;
            view.injuryDurationDays = stats.injuryDurationDays;
            view.injuryType = stats.injuryType;
            view.injuryArea = stats.injuryArea;
            view.injuryReason = stats.injuryReason;
            view.recoveryMinutes = stats.recoveryMinutes;
            view.morale = stats.morale;
            view.formHistory = stats.formHistory;
            if (isUserControlledPlayer) {
              view.energy = Math.max(0, Math.min(100, Number(stats.energy ?? STAMINA_START)));
            }
            cachedView.statsRef = statsRef;
          }
          if (cachedView.recoveryDateKey !== recoveryDateKey) {
            const recovery = recoveryState(stats, get().currentDate);
            view.recoveryDelta = recovery.delta;
            view.relapseRisk = recovery.relapseRisk;
            cachedView.recoveryDateKey = recoveryDateKey;
          }
          if (!isUserControlledPlayer) {
            cachedView.player.energy = STAMINA_START;
            (cachedView.player as Player & { energyLastUpdatedDate?: string }).energyLastUpdatedDate =
              get().currentDate || GAME_START_DATE;
          }
          return cachedView.player;
        }
        const playerForGame = fcToPlayer(fc, stats, teamIdOverride);
        // Algunos registros históricos o bases antiguas pueden contener un
        // jugador cuyo club ya no existe en el catálogo actual. `fcToPlayer`
        // devuelve `undefined` en ese caso; nunca debemos intentar escribir
        // energía sobre un objeto inexistente porque rompería vistas que
        // recorren todos los jugadores (por ejemplo, Premios).
        if (!playerForGame) return undefined;

        if (!isUserControlledPlayer) {
          playerForGame.energy = STAMINA_START;
          (playerForGame as Player & { energyLastUpdatedDate?: string }).energyLastUpdatedDate =
            get().currentDate || GAME_START_DATE;
        }

        SIM_PLAYER_VIEW_CACHE.set(String(playerId), {
          fc,
          statsRef,
          dynamicRef: stats.dynamicStats,
          teamIdOverride,
          isUserControlledPlayer,
          age: fc.Age,
          recoveryDateKey,
          membershipKey,
          teamId: playerForGame.teamId,
          player: playerForGame,
        });
        return playerForGame;
      },

      getSimSquad: (teamId) => {
        const state = get();
        const cached = SIM_SQUAD_VIEW_CACHE.get(teamId);
        const membershipVersion = getTeamMembershipVersion(teamId);

        // Validación por miembro: la caché anterior se invalidaba con
        // cualquier cambio de stats global o de fecha y reconstruía la
        // plantilla (map + sort de ~30) en cada partido de fondo. Ahora
        // solo se reconstruye si cambia la pertenencia, la convocatoria,
        // la edad de un miembro, su entrada de stats, o si hay una baja
        // en curso y cambió el día (recoveryDelta depende de la fecha).
        if (
          cached &&
          cached.rosterRef === state.rosterIds &&
          cached.membershipVersion === membershipVersion &&
          cached.calledUpRuntimeVersion === getCalledUpRuntimeVersion() &&
          (!cached.hasInjuryDate || cached.currentDate === state.currentDate)
        ) {
          let valid = true;
          for (let i = 0; i < cached.memberIds.length; i += 1) {
            const id = cached.memberIds[i];
            if (state.stats[id] !== cached.memberStatsRefs[i]) {
              valid = false;
              break;
            }
            const fc = FC_BY_ID.get(id) ?? DYNAMIC_BY_ID.get(id);
            if (!fc || fc.Age !== cached.memberAges[i] || getMarketPlayer(id)?.retired) {
              valid = false;
              break;
            }
          }
          if (valid) return cached.squad;
        }

        const posOrder: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
        const squad = state.getFcSquadByTeamId(teamId);
        const calledUp =
          teamId === state.myTeamId
            ? getCalledUpPlayers(teamId).map((fc) =>
                dynamicFcPlayerView(fc, state.stats[String(fc.ID)]),
              )
            : [];
        const extendedSeen = new Set<string>();
        const extendedSquad = [...(squad ?? []), ...calledUp].filter((fc) => {
          const id = String(fc.ID);
          if (extendedSeen.has(id)) return false;
          extendedSeen.add(id);
          return true;
        });

        const storeCache = (built: Player[]) => {
          SIM_SQUAD_VIEW_CACHE.set(teamId, {
            rosterRef: state.rosterIds,
            currentDate: state.currentDate,
            membershipVersion,
            calledUpRuntimeVersion: getCalledUpRuntimeVersion(),
            squad: built,
            memberIds: built.map((player) => player.id),
            memberStatsRefs: built.map((player) => state.stats[player.id]),
            memberAges: built.map((player) => {
              const fc = FC_BY_ID.get(player.id) ?? DYNAMIC_BY_ID.get(player.id);
              return fc?.Age ?? -1;
            }),
            hasInjuryDate: built.some((player) => {
              const until = state.stats[player.id]?.injuredUntilDate;
              return !!until && until >= recoveryThresholdFor(state.currentDate);
            }),
          });
          return built;
        };

        if (!extendedSquad || extendedSquad.length === 0) {
          return storeCache([]);
        }

        const built = extendedSquad
          .map((fc) => state.getSimPlayer(String(fc.ID)))
          .filter((p): p is Player => !!p)
          .sort(
            (a, b) =>
              posOrder[(a as Player & { position: Position }).position] -
                posOrder[(b as Player & { position: Position }).position] || b.rating - a.rating,
          );

        return storeCache(built);
      },

      getSimXI: (teamId, lineupIds, leagueMatchday) => {
        const currentDate = get().currentDate;
        const unavailable = new Set(
          get()
            .getSimSquad(teamId)
            .filter((p) => isPlayerInjuredAtDate(p, currentDate, leagueMatchday))
            .map((p) => p.id),
        );

        const xi = lineupIds

          .map((id) => get().getSimPlayer(id))

          .filter((p): p is Player => !!p && p.teamId === teamId && !unavailable.has(p.id));

        return xi.slice(0, 11);
      },

      setTeamMatchEnergy: (teamId, energyByPlayer, matchDate) => {
        const currentUserTeamId = get().myTeamId;

        // Solo se persiste la energía del equipo controlado por el usuario.
        // La energía de los rivales es temporal y siempre vuelve a 100 al
        // comenzar su siguiente partido.
        if (!currentUserTeamId || teamId !== currentUserTeamId) return;

        const date = matchDate || get().currentDate || GAME_START_DATE;
        const squad = get().getSimSquad(teamId);
        if (!squad.length) return;
        const parsedDate = parseYmd(date);
        const dateDays = parsedDate
          ? daysFromCivil(parsedDate.year, parsedDate.month, parsedDate.day)
          : null;
        const next = { ...get().stats };
        for (const player of squad) {
          const existing = next[player.id] ?? defaultStats();
          const rawEnergy = Number(energyByPlayer[player.id]);
          let energy: number;
          if (Number.isFinite(rawEnergy)) {
            energy = Math.max(0, Math.min(100, rawEnergy));
          } else {
            // Energía real (29-12-2026): quien no está en el acta conserva
            // la suya, recuperada +5/día hasta la fecha del partido. Antes
            // descansar un partido devolvía a todo el mundo a 100.
            const saved = Number.isFinite(Number(existing.energy))
              ? Math.max(0, Math.min(100, Number(existing.energy)))
              : STAMINA_START;
            const last = parseYmd(existing.energyLastUpdatedDate || date);
            const days =
              dateDays !== null && last
                ? Math.max(0, dateDays - daysFromCivil(last.year, last.month, last.day))
                : 0;
            energy = days > 0 ? recoverStamina(saved, days) : saved;
          }
          next[player.id] = {
            ...existing,
            energy,
            energyLastUpdatedDate: date,
          };
        }
        set({ stats: next });
      },

      recoverPlayerEnergyToDate: (targetDate) => {
        const current = get();
        if (!current.myTeamId) return;
        const target = parseYmd(targetDate);
        if (!target) return;
        const targetDays = daysFromCivil(target.year, target.month, target.day);

        // Guarda barata: si ningún jugador de la plantilla necesita
        // recuperación hasta esta fecha, no materializar vistas. Hace
        // casi gratis la segunda llamada del mismo día en advanceTime
        // (antes de los pipelines y en el bucle de liga).
        if (current.rosterIds.length > 0) {
          let needsRecovery = false;
          for (const playerId of current.rosterIds) {
            const stats = current.stats[playerId];
            if (!stats) continue;
            if (!Number.isFinite(Number(stats.energy))) {
              needsRecovery = true;
              break;
            }
            const energy = Math.max(0, Math.min(100, Number(stats.energy)));
            if (energy >= 100) continue;
            const lastDate = stats.energyLastUpdatedDate || current.currentDate || GAME_START_DATE;
            if (lastDate < targetDate) {
              needsRecovery = true;
              break;
            }
          }
          if (!needsRecovery) return;
        }

        // Solo recuperamos la energía persistente del equipo del usuario.
        // La CPU no arrastra fatiga entre partidos: sus jugadores siempre
        // vuelven a 100 al iniciar cada encuentro. Se recorren solo los
        // ids de la plantilla (antes: spread + Object.entries de las
        // ~25.000 entradas de stats en cada día de avance).
        let next: Record<string, PlayerStats> | null = null;
        for (const fc of current.getFcSquadByTeamId(current.myTeamId)) {
          const playerId = String(fc.ID);
          const stats = current.stats[playerId];
          if (!stats) continue;
          const energy = Number.isFinite(Number(stats.energy))
            ? Math.max(0, Math.min(100, Number(stats.energy)))
            : STAMINA_START;
          // A 100 no hay nada que recuperar y re-estampar la fecha solo
          // cambiaba la referencia de stats (invalidando todas las vistas
          // de plantilla) en cada día de descanso. La fecha vuelve a
          // estamparse en setTeamMatchEnergy al bajar la energía.
          if (energy >= 100 && stats.energy === energy) continue;
          const lastDate = stats.energyLastUpdatedDate || current.currentDate || GAME_START_DATE;
          const last = parseYmd(lastDate);
          const days = last ? targetDays - daysFromCivil(last.year, last.month, last.day) : 0;
          if (days <= 0 && stats.energy === energy && stats.energyLastUpdatedDate === lastDate)
            continue;
          const recovered = days > 0 ? recoverStamina(energy, days) : energy;
          if (recovered !== stats.energy || stats.energyLastUpdatedDate !== targetDate) {
            next ??= { ...current.stats };
            next[playerId] = {
              ...stats,
              energy: recovered,
              energyLastUpdatedDate: targetDate,
            };
          }
        }

        if (next) set({ stats: next });
      },

      recordMatchParticipantStats: (playerId, input) => {
        const competition = input.competition;
        const hasAppearance = input.minutes !== undefined;
        const parsedMinutes = Number(input.minutes);
        const safeMinutes = Math.max(
          0,
          Math.min(120, Math.round(Number.isFinite(parsedMinutes) ? parsedMinutes : 90)),
        );
        const goals = Math.max(0, Math.floor(input.goals ?? 0));
        const assists = Math.max(0, Math.floor(input.assists ?? 0));
        const yellowCards = Math.max(0, Math.floor(input.yellowCards ?? 0));
        const redCards = Math.max(0, Math.floor(input.redCards ?? 0));
        const accumulated = Math.max(0, Math.floor(input.accumulatedYellowCards ?? 0));
        const safeRating =
          input.rating === undefined
            ? undefined
            : Math.max(1, Math.min(10, Number(input.rating) || 6));
        mutatePlayerStat(get, set, playerId, (s) => {
          const appearances = hasAppearance ? s.appearances + 1 : s.appearances;
          const totalGoals = s.goals + goals;
          const totalAssists = s.assists + assists;
          const cleanSheets = (s.cleanSheets ?? 0) + (input.cleanSheet ? 1 : 0);
          const motm = (s.motm ?? 0) + (input.motm ? 1 : 0);
          let dynamic = s.dynamicStats;
          if (dynamic) {
            const next = { ...dynamic };
            if (hasAppearance) {
              next.seasonAppearances = appearances;
              next.seasonMinutes = dynamic.seasonMinutes + safeMinutes;
            }
            if (goals > 0) next.seasonGoals = totalGoals;
            if (assists > 0) next.seasonAssists = totalAssists;
            if (input.cleanSheet) next.seasonCleanSheets = cleanSheets;
            if (input.defensiveCleanSheet) {
              next.seasonCleanSheets =
                Math.max(0, Number(next.seasonCleanSheets) || 0) + 1;
            }
            if (input.motm) next.seasonMVPs = motm;
            if (safeRating !== undefined) {
              next.formHistory = [...(dynamic.formHistory ?? []), safeRating].slice(-10);
              const seasonRatingCount = (dynamic.seasonRatingCount ?? 0) + 1;
              const seasonRatingTotal = (dynamic.seasonRatingTotal ?? 0) + safeRating;
              next.seasonRatingCount = seasonRatingCount;
              next.seasonRatingTotal = seasonRatingTotal;
              next.seasonAverageRating = seasonRatingTotal / seasonRatingCount;
            }
            dynamic = withMonthlyDelta(next, get().currentDate, {
              appearances: hasAppearance ? 1 : 0,
              goals,
              assists,
              cleanSheets: (input.cleanSheet ? 1 : 0) + (input.defensiveCleanSheet ? 1 : 0),
              mvpCount: input.motm ? 1 : 0,
              rating: safeRating,
            });
          }
          const needed = recoveryNeededMinutes(s.injuryDurationDays ?? 0);
          const inRecovery =
            hasAppearance &&
            needed > 0 &&
            !!s.injuredUntilDate &&
            get().currentDate >= s.injuredUntilDate &&
            (s.recoveryMinutes ?? 0) < needed;
          return {
            ...s,
            morale: input.moraleOutcome
              ? nextMoraleAfterMatch(s.morale, input.moraleOutcome)
              : s.morale,
            formHistory:
              safeRating === undefined
                ? s.formHistory
                : [...(s.formHistory ?? []), safeRating].slice(-6),
            recoveryMinutes: inRecovery
              ? Math.min(needed, (s.recoveryMinutes ?? 0) + safeMinutes)
              : s.recoveryMinutes,
            appearances,
            cupAppearances: (s.cupAppearances ?? 0) + (hasAppearance && competition === "cup" ? 1 : 0),
            uclAppearances: (s.uclAppearances ?? 0) + (hasAppearance && competition === "ucl" ? 1 : 0),
            uelAppearances: (s.uelAppearances ?? 0) + (hasAppearance && competition === "uel" ? 1 : 0),
            ueclAppearances: (s.ueclAppearances ?? 0) + (hasAppearance && competition === "uecl" ? 1 : 0),
            libertadoresAppearances:
              (s.libertadoresAppearances ?? 0) +
              (hasAppearance && competition === "libertadores" ? 1 : 0),
            sudamericanaAppearances:
              (s.sudamericanaAppearances ?? 0) +
              (hasAppearance && competition === "sudamericana" ? 1 : 0),
            afcAppearances: (s.afcAppearances ?? 0) + (hasAppearance && competition === "afc" ? 1 : 0),
            goals: totalGoals,
            cupGoals: (s.cupGoals ?? 0) + (competition === "cup" ? goals : 0),
            uclGoals: (s.uclGoals ?? 0) + (competition === "ucl" ? goals : 0),
            uelGoals: (s.uelGoals ?? 0) + (competition === "uel" ? goals : 0),
            ueclGoals: (s.ueclGoals ?? 0) + (competition === "uecl" ? goals : 0),
            libertadoresGoals:
              (s.libertadoresGoals ?? 0) + (competition === "libertadores" ? goals : 0),
            sudamericanaGoals:
              (s.sudamericanaGoals ?? 0) + (competition === "sudamericana" ? goals : 0),
            afcGoals: (s.afcGoals ?? 0) + (competition === "afc" ? goals : 0),
            assists: totalAssists,
            cupAssists: (s.cupAssists ?? 0) + (competition === "cup" ? assists : 0),
            uclAssists: (s.uclAssists ?? 0) + (competition === "ucl" ? assists : 0),
            uelAssists: (s.uelAssists ?? 0) + (competition === "uel" ? assists : 0),
            ueclAssists: (s.ueclAssists ?? 0) + (competition === "uecl" ? assists : 0),
            libertadoresAssists:
              (s.libertadoresAssists ?? 0) + (competition === "libertadores" ? assists : 0),
            sudamericanaAssists:
              (s.sudamericanaAssists ?? 0) + (competition === "sudamericana" ? assists : 0),
            afcAssists: (s.afcAssists ?? 0) + (competition === "afc" ? assists : 0),
            yellowCards: s.yellowCards + yellowCards,
            redCards: s.redCards + redCards,
            accumulatedYellowCards: s.accumulatedYellowCards + accumulated,
            cleanSheets,
            cupCleanSheets: (s.cupCleanSheets ?? 0) + (input.cleanSheet && competition === "cup" ? 1 : 0),
            uclCleanSheets: (s.uclCleanSheets ?? 0) + (input.cleanSheet && competition === "ucl" ? 1 : 0),
            uelCleanSheets: (s.uelCleanSheets ?? 0) + (input.cleanSheet && competition === "uel" ? 1 : 0),
            ueclCleanSheets: (s.ueclCleanSheets ?? 0) + (input.cleanSheet && competition === "uecl" ? 1 : 0),
            libertadoresCleanSheets:
              (s.libertadoresCleanSheets ?? 0) +
              (input.cleanSheet && competition === "libertadores" ? 1 : 0),
            sudamericanaCleanSheets:
              (s.sudamericanaCleanSheets ?? 0) +
              (input.cleanSheet && competition === "sudamericana" ? 1 : 0),
            afcCleanSheets: (s.afcCleanSheets ?? 0) + (input.cleanSheet && competition === "afc" ? 1 : 0),
            motm,
            cupMotm: (s.cupMotm ?? 0) + (input.motm && competition === "cup" ? 1 : 0),
            uclMotm: (s.uclMotm ?? 0) + (input.motm && competition === "ucl" ? 1 : 0),
            uelMotm: (s.uelMotm ?? 0) + (input.motm && competition === "uel" ? 1 : 0),
            ueclMotm: (s.ueclMotm ?? 0) + (input.motm && competition === "uecl" ? 1 : 0),
            libertadoresMotm:
              (s.libertadoresMotm ?? 0) + (input.motm && competition === "libertadores" ? 1 : 0),
            sudamericanaMotm:
              (s.sudamericanaMotm ?? 0) + (input.motm && competition === "sudamericana" ? 1 : 0),
            afcMotm: (s.afcMotm ?? 0) + (input.motm && competition === "afc" ? 1 : 0),
            dynamicStats: dynamic,
          };
        });
      },

      recordAppearance: (playerId, competition, minutes = 90) => {
        const parsedMinutes = Number(minutes);
        const safeMinutes = Math.max(
          0,
          Math.min(120, Math.round(Number.isFinite(parsedMinutes) ? parsedMinutes : 90)),
        );

        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          const appearances = s.appearances + 1;
          const dynamic = s.dynamicStats
            ? withMonthlyDelta(
                {
                  ...s.dynamicStats,
                  // The legacy appearances counter is the source used by Team
                  // Stats; mirror it here so the detail sheet cannot drift.
                  seasonAppearances: appearances,
                  seasonMinutes: s.dynamicStats.seasonMinutes + safeMinutes,
                },
                get().currentDate,
                { appearances: 1 },
              )
            : s.dynamicStats;
          const needed = recoveryNeededMinutes(s.injuryDurationDays ?? 0);
          const inRecovery =
            needed > 0 &&
            !!s.injuredUntilDate &&
            get().currentDate >= s.injuredUntilDate &&
            (s.recoveryMinutes ?? 0) < needed;
          return {
            ...s,
            recoveryMinutes: inRecovery
              ? Math.min(needed, (s.recoveryMinutes ?? 0) + safeMinutes)
              : s.recoveryMinutes,
            appearances,
            cupAppearances: (s.cupAppearances ?? 0) + (isCup ? 1 : 0),
            uclAppearances: (s.uclAppearances ?? 0) + (isUcl ? 1 : 0),
            uelAppearances: (s.uelAppearances ?? 0) + (competition === "uel" ? 1 : 0),
            ueclAppearances: (s.ueclAppearances ?? 0) + (competition === "uecl" ? 1 : 0),
            libertadoresAppearances:
              (s.libertadoresAppearances ?? 0) + (competition === "libertadores" ? 1 : 0),
            sudamericanaAppearances:
              (s.sudamericanaAppearances ?? 0) + (competition === "sudamericana" ? 1 : 0),
            afcAppearances: (s.afcAppearances ?? 0) + (competition === "afc" ? 1 : 0),
            dynamicStats: dynamic,
          };
        });

        // Player no lleva clubId en runtime (ver rebuildMarketPlayerSignals):
        // construir el Player completo por participante solo para leerlo
        // era trabajo tirado en cada partido de fondo.
        recordMarketAppearance(playerId, null, get().currentDate, safeMinutes);
        return;
      },

      recordGoal: (playerId, competition) => {
        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          const goals = s.goals + 1;
          return {
            ...s,
            goals,
            cupGoals: (s.cupGoals ?? 0) + (isCup ? 1 : 0),
            uclGoals: (s.uclGoals ?? 0) + (isUcl ? 1 : 0),
            uelGoals: (s.uelGoals ?? 0) + (competition === "uel" ? 1 : 0),
            ueclGoals: (s.ueclGoals ?? 0) + (competition === "uecl" ? 1 : 0),
            libertadoresGoals:
              (s.libertadoresGoals ?? 0) + (competition === "libertadores" ? 1 : 0),
            sudamericanaGoals:
              (s.sudamericanaGoals ?? 0) + (competition === "sudamericana" ? 1 : 0),
            afcGoals: (s.afcGoals ?? 0) + (competition === "afc" ? 1 : 0),
            dynamicStats: s.dynamicStats
              ? withMonthlyDelta(
                  { ...s.dynamicStats, seasonGoals: goals },
                  get().currentDate,
                  { goals: 1 },
                )
              : s.dynamicStats,
          };
        });
        return;
      },

      recordAssist: (playerId, competition) => {
        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          const assists = s.assists + 1;
          return {
            ...s,
            assists,
            cupAssists: (s.cupAssists ?? 0) + (isCup ? 1 : 0),
            uclAssists: (s.uclAssists ?? 0) + (isUcl ? 1 : 0),
            uelAssists: (s.uelAssists ?? 0) + (competition === "uel" ? 1 : 0),
            ueclAssists: (s.ueclAssists ?? 0) + (competition === "uecl" ? 1 : 0),
            libertadoresAssists:
              (s.libertadoresAssists ?? 0) + (competition === "libertadores" ? 1 : 0),
            sudamericanaAssists:
              (s.sudamericanaAssists ?? 0) + (competition === "sudamericana" ? 1 : 0),
            afcAssists: (s.afcAssists ?? 0) + (competition === "afc" ? 1 : 0),
            dynamicStats: s.dynamicStats
              ? withMonthlyDelta(
                  { ...s.dynamicStats, seasonAssists: assists },
                  get().currentDate,
                  { assists: 1 },
                )
              : s.dynamicStats,
          };
        });
        return;
      },

      unrecordGoal: (playerId, competition) => {
        const dec = (n: number) => Math.max(0, n - 1);
        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          return {
            ...s,
            goals: dec(s.goals),
            cupGoals: isCup ? dec(s.cupGoals ?? 0) : (s.cupGoals ?? 0),
            uclGoals: isUcl ? dec(s.uclGoals ?? 0) : (s.uclGoals ?? 0),
            uelGoals: competition === "uel" ? dec(s.uelGoals ?? 0) : (s.uelGoals ?? 0),
            ueclGoals: competition === "uecl" ? dec(s.ueclGoals ?? 0) : (s.ueclGoals ?? 0),
            libertadoresGoals:
              competition === "libertadores"
                ? dec(s.libertadoresGoals ?? 0)
                : (s.libertadoresGoals ?? 0),
            sudamericanaGoals:
              competition === "sudamericana"
                ? dec(s.sudamericanaGoals ?? 0)
                : (s.sudamericanaGoals ?? 0),
            afcGoals: competition === "afc" ? dec(s.afcGoals ?? 0) : (s.afcGoals ?? 0),
            dynamicStats: s.dynamicStats
              ? { ...s.dynamicStats, seasonGoals: dec(s.dynamicStats.seasonGoals) }
              : s.dynamicStats,
          };
        });
      },

      unrecordAssist: (playerId, competition) => {
        const dec = (n: number) => Math.max(0, n - 1);
        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          return {
            ...s,
            assists: dec(s.assists),
            cupAssists: isCup ? dec(s.cupAssists ?? 0) : (s.cupAssists ?? 0),
            uclAssists: isUcl ? dec(s.uclAssists ?? 0) : (s.uclAssists ?? 0),
            uelAssists: competition === "uel" ? dec(s.uelAssists ?? 0) : (s.uelAssists ?? 0),
            ueclAssists: competition === "uecl" ? dec(s.ueclAssists ?? 0) : (s.ueclAssists ?? 0),
            libertadoresAssists:
              competition === "libertadores"
                ? dec(s.libertadoresAssists ?? 0)
                : (s.libertadoresAssists ?? 0),
            sudamericanaAssists:
              competition === "sudamericana"
                ? dec(s.sudamericanaAssists ?? 0)
                : (s.sudamericanaAssists ?? 0),
            afcAssists: competition === "afc" ? dec(s.afcAssists ?? 0) : (s.afcAssists ?? 0),
            dynamicStats: s.dynamicStats
              ? { ...s.dynamicStats, seasonAssists: dec(s.dynamicStats.seasonAssists) }
              : s.dynamicStats,
          };
        });
      },

      recordCleanSheet: (playerId, competition) => {
        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          const cleanSheets = (s.cleanSheets ?? 0) + 1;
          return {
            ...s,
            cleanSheets,
            cupCleanSheets: (s.cupCleanSheets ?? 0) + (isCup ? 1 : 0),
            uclCleanSheets: (s.uclCleanSheets ?? 0) + (isUcl ? 1 : 0),
            uelCleanSheets: (s.uelCleanSheets ?? 0) + (competition === "uel" ? 1 : 0),
            ueclCleanSheets: (s.ueclCleanSheets ?? 0) + (competition === "uecl" ? 1 : 0),
            libertadoresCleanSheets:
              (s.libertadoresCleanSheets ?? 0) + (competition === "libertadores" ? 1 : 0),
            sudamericanaCleanSheets:
              (s.sudamericanaCleanSheets ?? 0) + (competition === "sudamericana" ? 1 : 0),
            afcCleanSheets: (s.afcCleanSheets ?? 0) + (competition === "afc" ? 1 : 0),
            dynamicStats: s.dynamicStats
              ? withMonthlyDelta(
                  { ...s.dynamicStats, seasonCleanSheets: cleanSheets },
                  get().currentDate,
                  { cleanSheets: 1 },
                )
              : s.dynamicStats,
          };
        });
        return;
      },
      recordMatchRating: (playerId, rating) => {
        const safeRating = Math.max(1, Math.min(10, Number(rating) || 6));

        // Feeds the 1-10 match rating into the player's form history and the
        // season/monthly averages used by awards.
        mutatePlayerStat(get, set, playerId, (s) => {
          const history = [...(s.formHistory ?? []), safeRating];
          if (!s.dynamicStats) return { ...s, formHistory: history.slice(-6) };

          const dynamicHistory = [...(s.dynamicStats.formHistory ?? []), safeRating];
          const previousCount = s.dynamicStats.seasonRatingCount ?? 0;
          const previousTotal = s.dynamicStats.seasonRatingTotal ?? 0;
          const seasonRatingCount = previousCount + 1;
          const seasonRatingTotal = previousTotal + safeRating;
          const dynamic = {
            ...s.dynamicStats,
            formHistory: dynamicHistory.slice(-10),
            seasonRatingCount,
            seasonRatingTotal,
            seasonAverageRating: seasonRatingTotal / seasonRatingCount,
          };

          return {
            ...s,
            formHistory: history.slice(-6),
            dynamicStats: withMonthlyDelta(dynamic, get().currentDate, { rating: safeRating }),
          };
        });
      },
      recordMoraleAfterMatch: (playerId, outcome) => {
        mutatePlayerStat(get, set, playerId, (s) => ({
          ...s,
          morale: nextMoraleAfterMatch(s.morale, outcome),
        }));
      },
      recordDefensiveCleanSheet: (playerId) => {
        mutatePlayerStat(get, set, playerId, (s) => {
          if (!s.dynamicStats) return s;
          const dynamic = {
            ...s.dynamicStats,
            seasonCleanSheets: Math.max(0, Number(s.dynamicStats.seasonCleanSheets) || 0) + 1,
          };
          return {
            ...s,
            // This is a progression signal, not the conventional goalkeeper
            // clean-sheet statistic shown in season tables.
            dynamicStats: withMonthlyDelta(dynamic, get().currentDate, { cleanSheets: 1 }),
          };
        });
      },
      recordMotm: (playerId, competition) => {
        mutatePlayerStat(get, set, playerId, (s) => {
          const isCup = competition === "cup";
          const isUcl = competition === "ucl";
          return {
            ...s,
            motm: (s.motm ?? 0) + 1,
            cupMotm: (s.cupMotm ?? 0) + (isCup ? 1 : 0),
            uclMotm: (s.uclMotm ?? 0) + (isUcl ? 1 : 0),
            uelMotm: (s.uelMotm ?? 0) + (competition === "uel" ? 1 : 0),
            ueclMotm: (s.ueclMotm ?? 0) + (competition === "uecl" ? 1 : 0),
            libertadoresMotm: (s.libertadoresMotm ?? 0) + (competition === "libertadores" ? 1 : 0),
            sudamericanaMotm: (s.sudamericanaMotm ?? 0) + (competition === "sudamericana" ? 1 : 0),
            afcMotm: (s.afcMotm ?? 0) + (competition === "afc" ? 1 : 0),
          };
        });

        // Update season + historical monthly stats.
        mutatePlayerStat(get, set, playerId, (s) => {
          if (!s.dynamicStats) return s;
          const dynamic = { ...s.dynamicStats, seasonMVPs: s.motm };
          return {
            ...s,
            dynamicStats: withMonthlyDelta(dynamic, get().currentDate, { mvpCount: 1 }),
          };
        });
        return;
      },

      recordYellowCard: (playerId, competition) => {
        mutatePlayerStat(get, set, playerId, (s) => ({
          ...s,
          yellowCards: s.yellowCards + 1,
          uclYellowCards: (s.uclYellowCards ?? 0) + (competition === "ucl" ? 1 : 0),
          uelYellowCards: (s.uelYellowCards ?? 0) + (competition === "uel" ? 1 : 0),
          ueclYellowCards: (s.ueclYellowCards ?? 0) + (competition === "uecl" ? 1 : 0),
          libertadoresYellowCards:
            (s.libertadoresYellowCards ?? 0) + (competition === "libertadores" ? 1 : 0),
          sudamericanaYellowCards:
            (s.sudamericanaYellowCards ?? 0) + (competition === "sudamericana" ? 1 : 0),
          afcYellowCards: (s.afcYellowCards ?? 0) + (competition === "afc" ? 1 : 0),
        }));
        return;

        const next = { ...get().stats };

        const s = next[playerId] ?? defaultStats();

        next[playerId] = { ...s, yellowCards: s.yellowCards + 1 };

        set({ stats: next });
      },

      recordRedCard: (playerId, competition) => {
        mutatePlayerStat(get, set, playerId, (s) => ({
          ...s,
          redCards: s.redCards + 1,
          uclRedCards: (s.uclRedCards ?? 0) + (competition === "ucl" ? 1 : 0),
          uelRedCards: (s.uelRedCards ?? 0) + (competition === "uel" ? 1 : 0),
          ueclRedCards: (s.ueclRedCards ?? 0) + (competition === "uecl" ? 1 : 0),
          libertadoresRedCards:
            (s.libertadoresRedCards ?? 0) + (competition === "libertadores" ? 1 : 0),
          sudamericanaRedCards:
            (s.sudamericanaRedCards ?? 0) + (competition === "sudamericana" ? 1 : 0),
          afcRedCards: (s.afcRedCards ?? 0) + (competition === "afc" ? 1 : 0),
        }));
        return;

        const next = { ...get().stats };

        const s = next[playerId] ?? defaultStats();

        next[playerId] = { ...s, redCards: s.redCards + 1 };

        set({ stats: next });
      },

      incrementAccumulatedYellowCards: (playerId) => {
        mutatePlayerStat(get, set, playerId, (s) => ({
          ...s,
          accumulatedYellowCards: s.accumulatedYellowCards + 1,
        }));
        return;

        const next = { ...get().stats };

        const s = next[playerId] ?? defaultStats();

        next[playerId] = { ...s, accumulatedYellowCards: s.accumulatedYellowCards + 1 };

        set({ stats: next });
      },

      resetAccumulatedYellowCards: (playerId) => {
        mutatePlayerStat(get, set, playerId, (s) => ({ ...s, accumulatedYellowCards: 0 }));
        return;

        const next = { ...get().stats };

        const s = next[playerId] ?? defaultStats();

        next[playerId] = { ...s, accumulatedYellowCards: 0 };

        set({ stats: next });
      },

      recordInjury: (playerId, injuredUntil, reason, meta) => {
        mutatePlayerStat(get, set, playerId, (s) => ({
          ...s,
          injuredUntil,
          injuryReason: reason,
          injuredUntilDate: meta?.untilDate ?? s.injuredUntilDate,
          injuryStartDate: meta?.startDate ?? s.injuryStartDate,
          injuryDurationDays: meta?.durationDays ?? s.injuryDurationDays,
          injuryType: meta?.injuryType ?? s.injuryType,
          injuryArea: meta?.injuryArea ?? s.injuryArea,
          recoveryMinutes: 0,
        }));
        const simPlayer = get().getSimPlayer(playerId);
        if (meta?.startDate && meta?.untilDate) {
          recordMarketInjury(
            playerId,
            (simPlayer as (Player & { clubId?: string | null }) | undefined)?.clubId ?? null,
            meta.startDate,
            meta.untilDate,
            meta.durationDays ?? 0,
          );
        }
        return;

        const next = { ...get().stats };

        const s = next[playerId] ?? defaultStats();

        next[playerId] = { ...s, injuredUntil, injuryReason: reason };

        set({ stats: next });
      },
    }),

    {
      name: "fcsim:players:v1",

      // Esta copia del estado de jugadores (plantilla, estadísticas de la
      // temporada) NO se escribe en `localStorage`: pesaba más de 2 MB y era
      // una copia duplicada de lo que ya guarda la ranura de la partida
      // (`fcsim:save:v2:{id}`, que ahora vive en IndexedDB y es la fuente de
      // verdad). Además, el propio juego borraba esta clave en cada arranque
      // y al cargar una partida, así que sólo consumía cuota. Se mantiene
      // como caché de sesión en memoria para no cambiar el comportamiento.
      storage: (() => {
        // Caché de sesión en memoria. Se guarda el OBJETO (sin JSON.stringify):
        // serializar ~27 MB en cada set costaba ~90 ms y nadie leía esa copia.
        const mem = new Map<string, StorageValue<Partial<PlayersState>>>();
        if (typeof window !== "undefined") {
          try {
            localStorage.removeItem("fcsim:players:v1");
          } catch {
            /* no crítico */
          }
        }
        const storage: PersistStorage<Partial<PlayersState>> = {
          getItem: (k) => mem.get(k) ?? null,
          setItem: (k, v) => {
            mem.set(k, v);
          },
          removeItem: (k) => {
            mem.delete(k);
          },
        };
        return storage;
      })(),

      merge: (persisted, current) => {
        const saved = (persisted as Partial<PlayersState>) ?? {};
        const overrides = saved.clubOverrides ?? {};
        const myTeamId = saved.myTeamId ?? null;
        // Migración de partidas creadas con el antiguo emparejamiento parcial:
        // conserva la plantilla base correcta y todos los fichajes registrados,
        // pero elimina jugadores de clubes homónimos añadidos por error.
        const rosterIds = (saved.rosterIds ?? []).filter((playerId) => {
          if (!myTeamId) return true;
          const override = overrides[playerId];
          if (override !== undefined) return override === myTeamId;
          const raw = FC_BY_ID.get(playerId);
          return raw ? baseClubId(raw) === myTeamId : false;
        });

        // Migrate old saves that have the legacy counters but no dynamic
        // season block yet. This repairs the first matches played before the
        // dynamic-statistics system was initialised for that player.
        const restoredStats = { ...(saved.stats ?? {}) } as Record<string, PlayerStats>;
        for (const [playerId, legacy] of Object.entries(restoredStats)) {
          if (legacy.dynamicStats) continue;
          const fc = FC_BY_ID.get(String(playerId));
          const dynamic = initializeDynamicStats(Number(fc?.OVR) || 70);
          dynamic.seasonGoals = Number(legacy.goals) || 0;
          dynamic.seasonAssists = Number(legacy.assists) || 0;
          dynamic.seasonAppearances = Number(legacy.appearances) || 0;
          dynamic.seasonCleanSheets = Number(legacy.cleanSheets) || 0;
          dynamic.seasonMVPs = Number(legacy.motm) || 0;
          restoredStats[playerId] = { ...legacy, dynamicStats: dynamic };
        }

        // El registro central de plantillas vive fuera de React: hay que
        // rehidratarlo antes de que nadie pida una plantilla.
        setClubOverrides(overrides);
        const restoredDate = (persisted as Partial<PlayersState>)?.currentDate ?? GAME_START_DATE;
        syncPlayerAgesForDate(restoredDate);
        return {
          ...current,

          ...saved,

          stats: restoredStats,

          wageBudget: migrateUserWageBudget(
            saved.budget ?? INITIAL_BUDGET,
            saved.wageBudget,
            saved.wageBill ?? 0,
            0.2,
          ),
          wageBill: saved.wageBill ?? 0,

          rosterIds,

          squad: syncSquadFromRoster(rosterIds),

          currentDate: restoredDate,

          fixtures: (persisted as Partial<PlayersState>)?.fixtures ?? [],
          leagueScheduleVersion: Number(
            (persisted as Partial<PlayersState>)?.leagueScheduleVersion ?? 0,
          ),
        };
      },

      partialize: (s) =>
        statsBatchDepth > 0
          ? {
              myTeamId: s.myTeamId,
              rosterIds: s.rosterIds,
              clubOverrides: s.clubOverrides,

              budget: s.budget,
              wageBudget: s.wageBudget,
              wageBill: s.wageBill,
              currentDate: s.currentDate,
              leagueScheduleVersion: s.leagueScheduleVersion,
              dismissedMatchIds: s.dismissedMatchIds,
            }
          : {
              stats: s.stats,

              myTeamId: s.myTeamId,

              rosterIds: s.rosterIds,
              clubOverrides: s.clubOverrides,

              budget: s.budget,
              wageBudget: s.wageBudget,
              wageBill: s.wageBill,

              currentDate: s.currentDate,
              leagueScheduleVersion: s.leagueScheduleVersion,

              fixtures: s.fixtures,

              dismissedMatchIds: s.dismissedMatchIds,
            },
    },
  ),
);

/** @deprecated Use usePlayersStore — kept for existing imports */

export const useUserTeam = usePlayersStore;

export function playersStoreInit() {
  usePlayersStore.getState().init();
}

export function useCurrentDate(): string {
  return usePlayersStore((s) => s.currentDate);
}

export type RankingCompetition = "all" | StatCompetition;

function rankingStatValue(
  st: PlayerStats,
  competition: RankingCompetition,
  stat: "goals" | "assists" | "appearances" | "cleanSheets" | "motm" | "yellowCards" | "redCards",
): number {
  const legacy: Record<string, number> = {
    goals: st.goals ?? 0,
    assists: st.assists ?? 0,
    appearances: st.appearances ?? 0,
    cleanSheets: st.cleanSheets ?? 0,
    motm: st.motm ?? 0,
    yellowCards: st.yellowCards ?? 0,
    redCards: st.redCards ?? 0,
  };
  if (competition === "all") return legacy[stat] ?? 0;
  if (competition === "league") {
    const totals = legacy[stat] ?? 0;
    const excluded =
      competitionField(st, "cup", stat) +
      competitionField(st, "ucl", stat) +
      competitionField(st, "uel", stat) +
      competitionField(st, "uecl", stat) +
      competitionField(st, "libertadores", stat) +
      competitionField(st, "sudamericana", stat) +
      competitionField(st, "afc", stat);
    return Math.max(0, totals - excluded);
  }
  return competitionField(st, competition, stat);
}

function competitionField(
  st: PlayerStats,
  competition: Exclude<RankingCompetition, "all" | "league"> | "league",
  stat: "goals" | "assists" | "appearances" | "cleanSheets" | "motm" | "yellowCards" | "redCards",
): number {
  const map: Record<string, keyof PlayerStats | undefined> = {
    "cup:goals": "cupGoals",
    "cup:assists": "cupAssists",
    "cup:appearances": "cupAppearances",
    "cup:cleanSheets": "cupCleanSheets",
    "cup:motm": "cupMotm",
    "ucl:goals": "uclGoals",
    "ucl:assists": "uclAssists",
    "ucl:appearances": "uclAppearances",
    "ucl:cleanSheets": "uclCleanSheets",
    "ucl:motm": "uclMotm",
    "ucl:yellowCards": "uclYellowCards",
    "ucl:redCards": "uclRedCards",
    "uel:goals": "uelGoals",
    "uel:assists": "uelAssists",
    "uel:appearances": "uelAppearances",
    "uel:cleanSheets": "uelCleanSheets",
    "uel:motm": "uelMotm",
    "uel:yellowCards": "uelYellowCards",
    "uel:redCards": "uelRedCards",
    "uecl:goals": "ueclGoals",
    "uecl:assists": "ueclAssists",
    "uecl:appearances": "ueclAppearances",
    "uecl:cleanSheets": "ueclCleanSheets",
    "uecl:motm": "ueclMotm",
    "uecl:yellowCards": "ueclYellowCards",
    "uecl:redCards": "ueclRedCards",
    "libertadores:goals": "libertadoresGoals",
    "libertadores:assists": "libertadoresAssists",
    "libertadores:appearances": "libertadoresAppearances",
    "libertadores:cleanSheets": "libertadoresCleanSheets",
    "libertadores:motm": "libertadoresMotm",
    "libertadores:yellowCards": "libertadoresYellowCards",
    "libertadores:redCards": "libertadoresRedCards",
    "sudamericana:goals": "sudamericanaGoals",
    "sudamericana:assists": "sudamericanaAssists",
    "sudamericana:appearances": "sudamericanaAppearances",
    "sudamericana:cleanSheets": "sudamericanaCleanSheets",
    "sudamericana:motm": "sudamericanaMotm",
    "sudamericana:yellowCards": "sudamericanaYellowCards",
    "sudamericana:redCards": "sudamericanaRedCards",
    "afc:goals": "afcGoals",
    "afc:assists": "afcAssists",
    "afc:appearances": "afcAppearances",
    "afc:cleanSheets": "afcCleanSheets",
    "afc:motm": "afcMotm",
    "afc:yellowCards": "afcYellowCards",
    "afc:redCards": "afcRedCards",
  };
  const key = map[`${competition}:${stat}`];
  return key ? Number(st[key] ?? 0) : 0;
}

function rankingPlayerFilter(p: Player, leagueFilter?: LeagueId | "big5") {
  if (!leagueFilter) return true;
  const team = teamById(p.teamId);
  if (!team) return false;
  if (leagueFilter === "big5") return BIG5_LEAGUES.includes(team.league as LeagueId);
  return team.league === leagueFilter;
}

export function selectTopScorers(
  leagueFilter?: LeagueId,
  limit = 30,
  competition: RankingCompetition = "all",
  cupCountry?: string,
): Player[] {
  const store = usePlayersStore.getState();
  store.init();
  const out: Player[] = [];
  for (const [id, st] of Object.entries(store.stats)) {
    const goals = rankingStatValue(st, competition, "goals");
    if (goals <= 0) continue;
    const p = store.getSimPlayer(id);
    if (!p || !rankingPlayerFilter(p, leagueFilter)) continue;
    if (competition === "cup" && cupCountry) {
      const country = LEAGUES[teamById(p.teamId).league as LeagueId]?.country;
      if (country !== cupCountry) continue;
    }
    out.push({
      ...p,
      goals,
      assists: rankingStatValue(st, competition, "assists"),
      appearances: rankingStatValue(st, competition, "appearances"),
    });
  }
  return out.sort((a, b) => b.goals - a.goals || b.assists - a.assists).slice(0, limit);
}

export function selectTopAssisters(
  leagueFilter?: LeagueId,
  limit = 30,
  competition: RankingCompetition = "all",
  cupCountry?: string,
): Player[] {
  const store = usePlayersStore.getState();
  store.init();
  const out: Player[] = [];
  for (const [id, st] of Object.entries(store.stats)) {
    const assists = rankingStatValue(st, competition, "assists");
    if (assists <= 0) continue;
    const p = store.getSimPlayer(id);
    if (!p || !rankingPlayerFilter(p, leagueFilter)) continue;
    if (competition === "cup" && cupCountry) {
      const country = LEAGUES[teamById(p.teamId).league as LeagueId]?.country;
      if (country !== cupCountry) continue;
    }
    out.push({
      ...p,
      goals: rankingStatValue(st, competition, "goals"),
      assists,
      appearances: rankingStatValue(st, competition, "appearances"),
    });
  }
  return out.sort((a, b) => b.assists - a.assists || b.goals - a.goals).slice(0, limit);
}

export function selectTopYellowCards(
  leagueFilter?: LeagueId | "big5",
  limit = 30,
  competition: RankingCompetition = "all",
): (Player & { yellowCards: number; redCards: number })[] {
  const store = usePlayersStore.getState();
  store.init();
  const out: (Player & { yellowCards: number; redCards: number })[] = [];
  for (const [id, st] of Object.entries(store.stats)) {
    const yellowCards = rankingStatValue(st, competition, "yellowCards");
    if (yellowCards <= 0) continue;
    const p = store.getSimPlayer(id);
    if (!p || !rankingPlayerFilter(p, leagueFilter)) continue;
    out.push({
      ...p,
      appearances: rankingStatValue(st, competition, "appearances"),
      yellowCards,
      redCards: rankingStatValue(st, competition, "redCards"),
    });
  }
  return out
    .sort((a, b) => b.yellowCards - a.yellowCards || b.redCards - a.redCards)
    .slice(0, limit);
}

export function selectTopRedCards(
  leagueFilter?: LeagueId | "big5",
  limit = 30,
  competition: RankingCompetition = "all",
): (Player & { yellowCards: number; redCards: number })[] {
  const store = usePlayersStore.getState();
  store.init();
  const out: (Player & { yellowCards: number; redCards: number })[] = [];
  for (const [id, st] of Object.entries(store.stats)) {
    const redCards = rankingStatValue(st, competition, "redCards");
    if (redCards <= 0) continue;
    const p = store.getSimPlayer(id);
    if (!p || !rankingPlayerFilter(p, leagueFilter)) continue;
    out.push({
      ...p,
      appearances: rankingStatValue(st, competition, "appearances"),
      yellowCards: rankingStatValue(st, competition, "yellowCards"),
      redCards,
    });
  }
  return out
    .sort((a, b) => b.redCards - a.redCards || b.yellowCards - a.yellowCards)
    .slice(0, limit);
}

export function selectTopCleanSheets(
  leagueFilter?: LeagueId | "big5",
  limit = 30,
  competition: RankingCompetition = "all",
): (Player & { cleanSheets: number })[] {
  const store = usePlayersStore.getState();
  store.init();
  const out: (Player & { cleanSheets: number })[] = [];
  for (const [id, st] of Object.entries(store.stats)) {
    const cleanSheets = rankingStatValue(st, competition, "cleanSheets");
    if (cleanSheets <= 0) continue;
    const p = store.getSimPlayer(id);
    const pPosition = (p as Player & { position?: string }).position;
    if (!p || (pPosition !== "POR" && pPosition !== "GK") || !rankingPlayerFilter(p, leagueFilter))
      continue;
    out.push({
      ...p,
      appearances: rankingStatValue(st, competition, "appearances"),
      cleanSheets,
    });
  }
  return out.sort((a, b) => b.cleanSheets - a.cleanSheets).slice(0, limit);
}

export function selectTopMotm(
  leagueFilter?: LeagueId | "big5",
  limit = 30,
  competition: RankingCompetition = "all",
): (Player & { motm: number })[] {
  const store = usePlayersStore.getState();
  store.init();
  const out: (Player & { motm: number })[] = [];
  for (const [id, st] of Object.entries(store.stats)) {
    const motm = rankingStatValue(st, competition, "motm");
    if (motm <= 0) continue;
    const p = store.getSimPlayer(id);
    if (!p || !rankingPlayerFilter(p, leagueFilter)) continue;
    out.push({
      ...p,
      appearances: rankingStatValue(st, competition, "appearances"),
      motm,
    });
  }
  return out.sort((a, b) => b.motm - a.motm).slice(0, limit);
}

/**
 * Rebuilds the dedicated European ranking counters from completed fixtures.
 * This repairs old saves where Europa/Conference were historically stored in
 * the Champions counters because all three competitions shared the same match
 * engine.
 */
export function rebuildEuropeanRankingStats(save: SaveGame | null): void {
  if (!save) return;
  const store = usePlayersStore.getState();
  store.init();
  const current = store.stats ?? {};
  const next: Record<string, PlayerStats> = { ...current };
  const fixtureSets: Array<{
    competition: "ucl" | "uel" | "uecl" | "libertadores" | "sudamericana" | "afc";
    fixtures: any[];
  }> = [];
  const seen = new Set<string>();
  const addFixtures = (
    competition: "ucl" | "uel" | "uecl" | "libertadores" | "sudamericana" | "afc",
    fixtures: any[] | undefined,
  ) => {
    for (const f of fixtures ?? []) {
      if (!f?.result || seen.has(String(f.id))) continue;
      seen.add(String(f.id));
      fixtureSets.push({ competition, fixtures: [f] });
    }
  };
  addFixtures("ucl", save.uclFixtures);
  addFixtures("ucl", (save.ucl as { fixtures?: any[] } | null)?.fixtures);
  addFixtures("uel", save.uelFixtures);
  addFixtures("uel", (save.uel as { fixtures?: any[] } | null)?.fixtures);
  addFixtures("uecl", save.ueclFixtures);
  addFixtures("uecl", (save.uecl as { fixtures?: any[] } | null)?.fixtures);
  addFixtures("libertadores", (save as any).libertadoresFixtures);
  addFixtures("sudamericana", (save as any).sudamericanaFixtures);
  addFixtures("afc", (save as any).afcFixtures);

  const europeanFields = [
    "uclGoals",
    "uclAssists",
    "uclAppearances",
    "uclCleanSheets",
    "uclMotm",
    "uclYellowCards",
    "uclRedCards",
    "uelGoals",
    "uelAssists",
    "uelAppearances",
    "uelCleanSheets",
    "uelMotm",
    "uelYellowCards",
    "uelRedCards",
    "ueclGoals",
    "ueclAssists",
    "ueclAppearances",
    "ueclCleanSheets",
    "ueclMotm",
    "ueclYellowCards",
    "ueclRedCards",
    "libertadoresGoals",
    "libertadoresAssists",
    "libertadoresAppearances",
    "libertadoresCleanSheets",
    "libertadoresMotm",
    "libertadoresYellowCards",
    "libertadoresRedCards",
    "sudamericanaGoals",
    "sudamericanaAssists",
    "sudamericanaAppearances",
    "sudamericanaCleanSheets",
    "sudamericanaMotm",
    "sudamericanaYellowCards",
    "sudamericanaRedCards",
    "afcGoals",
    "afcAssists",
    "afcAppearances",
    "afcCleanSheets",
    "afcMotm",
    "afcYellowCards",
    "afcRedCards",
  ] as const;
  const working: Record<string, any> = {};
  for (const [id, st] of Object.entries(next)) working[id] = { ...st };
  for (const id of Object.keys(working)) for (const field of europeanFields) working[id][field] = 0;
  const bump = (id: string | undefined, field: keyof PlayerStats, amount = 1) => {
    if (!id) return;
    if (!working[id]) working[id] = { ...defaultStats() };
    working[id][field] = Number(working[id][field] ?? 0) + amount;
  };

  for (const { competition, fixtures } of fixtureSets) {
    for (const fixture of fixtures) {
      const r = fixture.result;
      const prefix = competition;
      const addGoals = (events: any[]) => {
        for (const ev of events ?? []) {
          if (ev.type === "own_goal") continue;
          bump(ev.scorerId, `${prefix}Goals` as keyof PlayerStats);
          if (ev.assistId) bump(ev.assistId, `${prefix}Assists` as keyof PlayerStats);
        }
      };
      addGoals(r.events);
      addGoals(r.extraTime?.events);

      // Fondo compacto (fase I-A): participantes = XI como IDs + cambios.
      for (const id of participantIdsOf(r)) bump(id, `${prefix}Appearances` as keyof PlayerStats);

      for (const card of r.cards ?? []) {
        if (card.cardType === "red" || card.isSecondYellow) {
          bump(card.playerId, `${prefix}RedCards` as keyof PlayerStats);
          if (card.isSecondYellow) bump(card.playerId, `${prefix}YellowCards` as keyof PlayerStats);
        } else {
          bump(card.playerId, `${prefix}YellowCards` as keyof PlayerStats);
        }
      }

      const cleanSheetGkId = (side: "home" | "away") => {
        const finalIds = finalLineupIdsOf(r, side);
        return (
          finalIds.find((id) =>
            usePlayersStore.getState().getSimPlayer(id)?.positions?.includes("GK"),
          ) ?? finalIds[0]
        );
      };
      if ((r.awayGoals ?? 0) === 0)
        bump(cleanSheetGkId("home"), `${prefix}CleanSheets` as keyof PlayerStats);
      if ((r.homeGoals ?? 0) === 0)
        bump(cleanSheetGkId("away"), `${prefix}CleanSheets` as keyof PlayerStats);
      if (r.mvp?.playerId) bump(r.mvp.playerId, `${prefix}Motm` as keyof PlayerStats);
    }
  }

  // If a legacy save had European stats recorded in the aggregate season
  // counters, keep those totals intact; only the dedicated competition buckets
  // are rebuilt here. Champions/UEL/UECL selectors now read these dedicated
  // counters and therefore never mix competitions.
  usePlayersStore.setState({ stats: working });
}

/**
 * Rebuilds the dedicated domestic-cup ranking counters from completed cup fixtures.
 * This repairs saves created before the competition-specific appearance selector
 * was applied consistently, and guarantees that PJ shown in Copa Nacional rankings
 * is the number of cup matches played, never the player's overall season total.
 */
export function rebuildCupRankingStats(save: SaveGame | null): void {
  if (!save) return;
  const store = usePlayersStore.getState();
  store.init();
  const current = store.stats ?? {};
  const working: Record<string, any> = {};
  for (const [id, st] of Object.entries(current)) working[id] = { ...st };

  for (const id of Object.keys(working)) {
    working[id].cupGoals = 0;
    working[id].cupAssists = 0;
    working[id].cupAppearances = 0;
    working[id].cupCleanSheets = 0;
    working[id].cupMotm = 0;
  }

  const seen = new Set<string>();
  const fixtures: any[] = [];
  for (const [key, value] of Object.entries(save.cupFixtures ?? {})) {
    if (key.endsWith("_structure") || !Array.isArray(value)) continue;
    for (const f of value as any[]) {
      if (!f?.result || seen.has(String(f.id))) continue;
      seen.add(String(f.id));
      fixtures.push(f);
    }
  }

  const bump = (id: string | undefined, field: keyof PlayerStats, amount = 1) => {
    if (!id) return;
    const sid = String(id);
    if (!working[sid]) working[sid] = { ...defaultStats() };
    working[sid][field] = Number(working[sid][field] ?? 0) + amount;
  };

  for (const fixture of fixtures) {
    const r = fixture.result;
    const events = [...(r.events ?? []), ...(r.extraTime?.events ?? [])];
    for (const ev of events) {
      if (ev.type === "own_goal") continue;
      bump(ev.scorerId, "cupGoals");
      if (ev.assistId) bump(ev.assistId, "cupAssists");
    }

    for (const id of participantIdsOf(r)) bump(id, "cupAppearances");

    const cleanSheetGkId = (side: "home" | "away") => {
      const finalIds = finalLineupIdsOf(r, side);
      return (
        finalIds.find((id) =>
          usePlayersStore.getState().getSimPlayer(id)?.positions?.includes("GK"),
        ) ?? finalIds[0]
      );
    };
    if ((r.awayGoals ?? 0) === 0) bump(cleanSheetGkId("home"), "cupCleanSheets");
    if ((r.homeGoals ?? 0) === 0) bump(cleanSheetGkId("away"), "cupCleanSheets");
    if (r.mvp?.playerId) bump(r.mvp.playerId, "cupMotm");
  }

  usePlayersStore.setState({ stats: working });
}

export function isPlayerInjuredAtDate(
  player: Pick<Player, "injuredUntil" | "injuredUntilDate">,
  currentDate: string,
  fallbackMatchday?: number,
): boolean {
  if (player.injuredUntilDate) return currentDate < player.injuredUntilDate;
  return typeof fallbackMatchday === "number"
    ? player.injuredUntil > fallbackMatchday
    : player.injuredUntil > 0;
}

export function injuryRemainingDays(
  player: Pick<Player, "injuredUntil" | "injuredUntilDate">,
  currentDate: string,
  fallbackMatchday?: number,
): number {
  if (player.injuredUntilDate) {
    const start = new Date(`${currentDate}T00:00:00Z`).getTime();
    const end = new Date(`${player.injuredUntilDate}T00:00:00Z`).getTime();
    return Math.max(0, Math.ceil((end - start) / 86400000));
  }
  if (typeof fallbackMatchday === "number") {
    return Math.max(0, (player.injuredUntil ?? 0) - fallbackMatchday) * 7;
  }
  return 0;
}

export function selectInjuredPlayers(
  currentDate: string,
  teamId?: string,
  matchdaysByLeague?: Record<LeagueId, number>,
): Player[] {
  const store = usePlayersStore.getState();

  store.init();

  const out: Player[] = [];

  for (const [id] of Object.entries(store.stats)) {
    const p = store.getSimPlayer(id);
    if (!p) continue;

    const league = teamById(p.teamId)?.league;
    const fallbackMatchday = league && matchdaysByLeague ? matchdaysByLeague[league] : undefined;
    if (!isPlayerInjuredAtDate(p, currentDate, fallbackMatchday)) continue;

    if (teamId && String(p.teamId) !== String(teamId)) continue;

    out.push(p);
  }

  return out.sort((a, b) => {
    const aLeague = teamById(a.teamId)?.league;
    const bLeague = teamById(b.teamId)?.league;
    const aDays = injuryRemainingDays(
      a,
      currentDate,
      aLeague ? matchdaysByLeague?.[aLeague] : undefined,
    );
    const bDays = injuryRemainingDays(
      b,
      currentDate,
      bLeague ? matchdaysByLeague?.[bLeague] : undefined,
    );
    return aDays - bDays;
  });
}

export function buildDefaultLineups(): Record<string, string[]> {
  const store = usePlayersStore.getState();

  store.init();

  const lineups: Record<string, string[]> = {};

  for (const t of getAllTeams()) {
    const squad = store.getSimSquad(t.id);

    lineups[t.id] = defaultLineup(squad);
  }

  return lineups;
}
