import { getCurrentSaveId } from "@/lib/savedGames";
import { teamById, getAllTeams, applyTeamRating, getLeagueTier, LEAGUES } from "@/data/teams";
import {
  computeTeamRatingFromSquad,
  finalizeTeamRating,
  type RatedSquadMember,
} from "@/lib/teamRating";
import { getClubProfile } from "@/lib/transfers/ClubStrategy";
import { analyzeSquad } from "@/lib/transfers/SquadAnalyzer";
import { getClubPlayers, registerDynamicMarketPlayer } from "@/lib/transfers/PlayerIndex";
import { registerDynamicPlayer, setPlayerClub, usePlayersStore } from "@/store/playersStore";
import { warnOnce } from "@/lib/fixtureFallback";
import { seededInt } from "@/lib/transfers/random";
import { recordCalendarJumpCounter } from "@/lib/calendarJumpProfiler";
import type { PositionGroup, SquadNeed } from "@/lib/transfers/types";
import { DYNAMIC_BY_ID, recordAcademyPromotionEvent } from "./academyRuntime";
import {
  academyContract,
  academyMarketValue,
  academyPlayerToFcPlayer,
  academyPlayerToStats,
} from "./academyAdapters";
import {
  ACADEMY_LIMITS,
  ACADEMY_PROMOTION_LIMITS,
  ACADEMY_SCORE_WEIGHTS,
} from "./academyConstants";
import type { PosCode } from "@/lib/positions";
import {
  generateAcademyState,
  generateAnnualIntake,
  generateEmergencyAcademyProspect,
} from "./academyGenerator";
import { advanceAcademyToDate, simulateAcademyLeagueMatchOnDate } from "./academyProgression";
import type { AcademyPlayer, ClubAcademyState } from "./academyTypes";

const academyCache = new Map<string, ClubAcademyState>();
type AcademyAiStateChangeHandler = (
  saveId: string,
  teamId: string,
  state: ClubAcademyState,
) => void;
let academyAiStateChangeHandler: AcademyAiStateChangeHandler | null = null;

/** Permite que el salto agrupe también cambios hechos por promociones del mercado. */
export function setAcademyAiStateChangeHandler(handler: AcademyAiStateChangeHandler | null): void {
  academyAiStateChangeHandler = handler;
}

function cacheAcademyState(
  saveId: string,
  teamId: string,
  season: number,
  state: ClubAcademyState,
): void {
  const key = cacheKey(saveId, teamId, season);
  const previous = academyCache.get(key);
  academyCache.set(key, state);
  if (previous !== state) academyAiStateChangeHandler?.(saveId, teamId, state);
}

function cacheKey(saveId: string, teamId: string, season: number): string {
  return `${saveId}|${teamId}|${season}`;
}

function seasonForDate(date: string): number {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  return month >= 7 ? year : year - 1;
}

function getState(saveId: string, teamId: string, season: number, date: string): ClubAcademyState {
  const key = cacheKey(saveId, teamId, season);
  const current = academyCache.get(key);
  if (current) {
    const advanced = advanceAcademyToDate(current, date, saveId);
    cacheAcademyState(saveId, teamId, season, advanced);
    return advanced;
  }
  recordCalendarJumpCounter("academy.ai.statesGenerated", 1);
  const generated = generateAcademyState(saveId, teamId, season);
  recordCalendarJumpCounter("academy.ai.playersGenerated", generated.players.length);
  const filtered = {
    ...generated,
    // Los listados y cedidos siguen perteneciendo a la academia. Solo se
    // excluyen los que realmente ya tienen contrato profesional/promoción.
    players: generated.players.filter((player) => {
      const dynamic = DYNAMIC_BY_ID.get(String(player.id));
      return (
        !dynamic?.academyPromotionYear && !["promoted", "released", "sold"].includes(player.status)
      );
    }),
  };
  const advanced = advanceAcademyToDate(filtered, date, saveId);
  cacheAcademyState(saveId, teamId, season, advanced);
  return advanced;
}

/**
 * Devuelve una vista de solo lectura de la cantera de un club de IA para
 * Centro de Clubes. Reutiliza la caché real del motor de promociones y
 * respeta la partida activa; no crea una academia ligada a la partida del
 * usuario ni modifica convocatorias.
 */
export function getAcademyStateForInspection(
  saveId: string,
  teamId: string,
  date: string,
): ClubAcademyState | null {
  if (!saveId || getCurrentSaveId() !== saveId) return null;
  if (usePlayersStore.getState().myTeamId === teamId) return null;
  return getState(saveId, teamId, seasonForDate(date), date);
}

/**
 * Hidrata la caché del motor de promociones con las academias de IA guardadas.
 * Se llama una vez al cargar una carrera, antes de que el mercado vuelva a
 * consultar necesidades de plantilla.
 */
export function hydrateAcademyAiCache(
  saveId: string,
  date: string,
  clubs: Record<string, ClubAcademyState>,
  userTeamId: string | null,
): void {
  const season = seasonForDate(date);
  for (const [teamId, state] of Object.entries(clubs)) {
    if (!teamId || teamId === userTeamId || state.teamId !== teamId) continue;
    const key = cacheKey(saveId, teamId, season);
    if (academyCache.has(key)) continue;
    const safePlayers = state.players.filter((player) => {
      const dynamic = DYNAMIC_BY_ID.get(String(player.id));
      return (
        !dynamic?.academyPromotionYear && !["promoted", "released", "sold"].includes(player.status)
      );
    });
    academyCache.set(key, { ...state, players: safePlayers });
  }
}

/** Simula una jornada juvenil de un club de IA que disputa Liga en esa fecha. */
export function simulateAcademyLeagueMatchForAiClub(
  saveId: string,
  teamId: string,
  date: string,
): ClubAcademyState | null {
  if (!saveId || getCurrentSaveId() !== saveId || usePlayersStore.getState().myTeamId === teamId)
    return null;
  const season = seasonForDate(date);
  const key = cacheKey(saveId, teamId, season);
  const current = getState(saveId, teamId, season, date);
  const simulated = simulateAcademyLeagueMatchOnDate(current, date, saveId);
  // Se conserva también la progresión mensual aunque el filial no alcance 11
  // jugadores disponibles para jugar el partido.
  cacheAcademyState(saveId, teamId, season, simulated);
  return simulated;
}

export function clearAcademyAiCacheForSave(saveId: string): void {
  const prefix = `${saveId}|`;
  for (const key of academyCache.keys()) {
    if (key.startsWith(prefix)) academyCache.delete(key);
  }
}

function positionFitsNeed(
  position: AcademyPlayer["positions"][number],
  group: PositionGroup,
): boolean {
  if (group === "GK") return position === "GK";
  if (group === "CB") return position === "DFC";
  if (group === "FB") return ["LD", "LI"].includes(position);
  if (group === "CM") return ["MCD", "MC", "MCO", "MD", "MI"].includes(position);
  if (group === "WING") return ["ED", "EI"].includes(position);
  return position === "DC";
}

function chooseByGroup(
  players: readonly AcademyPlayer[],
  group: PositionGroup,
  squadOvr: number,
  seed: string,
): AcademyPlayer | null {
  const candidates = players.filter((player) =>
    player.positions.some((position) => positionFitsNeed(position, group)),
  );
  if (!candidates.length) return null;
  const ready = candidates.filter((player) => player.age >= 18);
  if (!ready.length) return null;
  return (
    ready.slice().sort((a, b) => {
      const score = (player: AcademyPlayer) => {
        const positionFit = positionFitsNeed(player.positions[0] ?? "MC", group) ? 1 : 0.9;
        const playerOvr = Number(player.internalOvr ?? player.ovr);
        const ovrScore = 1 - Math.max(0, squadOvr - playerOvr) / 25;
        const potentialScore = player.potential / 88;
        const ageScore = 1 - Math.max(0, player.age - 18) / 5;
        return (
          positionFit * ACADEMY_SCORE_WEIGHTS.positionFit +
          ovrScore * ACADEMY_SCORE_WEIGHTS.ovr +
          potentialScore * ACADEMY_SCORE_WEIGHTS.potential +
          ageScore * ACADEMY_SCORE_WEIGHTS.age
        );
      };
      return score(b) - score(a);
    })[seededInt(0, Math.min(2, ready.length - 1), seed, "pick")] ?? null
  );
}

function refreshTeamRating(teamId: string): void {
  const team = teamById(teamId);
  const squad = getClubPlayers(teamId);
  const rated: RatedSquadMember[] = squad.map((player) => ({
    rating: Math.round(Number(player.ovr)),
    position:
      player.group === "GK"
        ? "GK"
        : player.group === "CB" || player.group === "FB"
          ? "DEF"
          : player.group === "ST" || player.group === "WING"
            ? "FWD"
            : "MID",
    age: player.age,
  }));
  applyTeamRating(
    teamId,
    finalizeTeamRating(computeTeamRatingFromSquad(rated), getLeagueTier(team.league)),
  );
}

function promotePlayer(
  state: ClubAcademyState,
  player: AcademyPlayer,
  reason: string,
  date: string,
): AcademyPlayer {
  const team = teamById(player.teamId);
  const leagueName = LEAGUES[team.league]?.name ?? team.league;
  const fc = {
    ...academyPlayerToFcPlayer(player, team.name, leagueName),
    academyPromotionYear: Number(date.slice(0, 4)) || undefined,
  };
  const contract = academyContract(player);
  const marketValue = academyMarketValue(player);
  registerDynamicPlayer(fc, academyPlayerToStats(player));
  DYNAMIC_BY_ID.set(String(fc.ID), fc);
  // Override explícito de club, igual que la materialización pool. Sin él,
  // la plantilla se resolvía por nombre de equipo (`findTeamStrict`), que
  // no conoce a los clubes pool: el canterano promovido a un club pool era
  // invisible para `getSimSquad`, el XI nunca se completaba y cada
  // reintento promocionaba otro juvenil hasta agotar el generador de
  // emergencia (bloqueo de playoff/salto/rollover, 2026-12-16).
  setPlayerClub(String(fc.ID), team.id);
  recordAcademyPromotionEvent({
    id: `academy-promotion:${player.teamId}:${player.id}:${date}`,
    date,
    playerId: player.id,
    playerName: player.name,
    teamId: player.teamId,
    reason,
    wasUserDecision: false,
  });
  registerDynamicMarketPlayer({
    id: String(fc.ID),
    name: fc.Name,
    age: fc.Age,
    ovr: fc.OVR,
    potential: fc.potential ?? fc.OVR,
    position: fc.Position,
    group:
      fc.Position === "GK"
        ? "GK"
        : ["CB"].includes(fc.Position)
          ? "CB"
          : ["LB", "RB"].includes(fc.Position)
            ? "FB"
            : ["ST", "CF"].includes(fc.Position)
              ? "ST"
              : ["LW", "RW"].includes(fc.Position)
                ? "WING"
                : "CM",
    nation: fc.Nation ?? "",
    clubId: team.id,
    leagueId: team.league,
    value: marketValue,
    contract,
    personality: {
      ambition: 0.62,
      loyalty: 0.82,
      greed: 0.18,
      playingTimeDesire: 0.8,
      adventure: 0.3,
    },
    transferListed: false,
    listReason: null,
    loanListed: false,
    loanClubId: null,
    loanOwnerClubId: null,
    loanEndDate: null,
    minutesShare: 0,
    attributes: { pace: fc.PAC, passing: fc.PAS, physical: fc.PHY, defending: fc.DEF },
    academyStatus: "promoted",
    academyParentClubId: team.id,
  });
  void reason;
  void date;
  return {
    ...player,
    status: "promoted",
    contractYearsLeft: contract.yearsLeft,
    promotedAt: { date, reason },
  };
}

/**
 * Promueve un canterano apto para una demarcación concreta cuando una baja
 * impide completar un once legal. A diferencia de la promoción ordinaria,
 * admite jugadores de 16-17 años y prioriza el encaje exacto solicitado.
 * Nunca convierte posiciones ni coloca al juvenil fuera de sus demarcaciones.
 */
export function promoteAcademyPlayerForMatchPosition(
  teamId: string,
  date: string,
  requiredPosition: PosCode,
): boolean {
  // Nunca lanza: si la cantera falla, el partido se resuelve por el
  // fallback determinista del motor y el calendario sigue.
  try {
    return promoteAcademyPlayerForMatchPositionInner(teamId, date, requiredPosition);
  } catch (error) {
    warnOnce(
      `academy-emergency:${teamId}:${requiredPosition}`,
      `[academy] promoción de emergencia fallida para ${teamId} (${requiredPosition}); el partido se resolverá sin ella.`,
      error,
    );
    return false;
  }
}

function promoteAcademyPlayerForMatchPositionInner(
  teamId: string,
  date: string,
  requiredPosition: PosCode,
): boolean {
  const saveId = getCurrentSaveId();
  if (!saveId || !teamId || usePlayersStore.getState().myTeamId === teamId) return false;

  const season = seasonForDate(date);
  let state = getState(saveId, teamId, season, date);
  const candidates = state.players
    .filter(
      (player) =>
        player.status === "academy" &&
        player.age >= 16 &&
        player.positions.includes(requiredPosition) &&
        !DYNAMIC_BY_ID.has(String(player.id)),
    )
    .sort((a, b) => {
      const score = (player: AcademyPlayer) =>
        Number(player.internalOvr ?? player.ovr) +
        Number(player.potential ?? player.ovr) * 0.12 +
        (player.positions[0] === requiredPosition ? 2 : 0);
      return score(b) - score(a) || Number(a.id) - Number(b.id);
    });

  const existingCandidate = candidates[0];
  const candidate =
    existingCandidate ??
    generateEmergencyAcademyProspect(
      saveId,
      teamId,
      season,
      requiredPosition,
      state,
      DYNAMIC_BY_ID.keys(),
    );

  const reason = existingCandidate
    ? `Convocatoria de emergencia para cubrir ${requiredPosition}`
    : `Promoción urgente de cantera: no había juveniles disponibles para ${requiredPosition}`;
  state = {
    ...state,
    players: state.players.filter((player) => player.id !== candidate.id),
  };
  promotePlayer(state, candidate, reason, date);
  cacheAcademyState(saveId, teamId, season, state);
  refreshTeamRating(teamId);
  console.info(
    `[academy] promoción urgente de ${candidate.name} (${requiredPosition}) para completar el once de ${teamId}`,
    {
      source: existingCandidate ? "academy" : "emergency-intake",
      date,
    },
  );
  return true;
}

export interface AcademyPromotionBatchResult {
  promoted: AcademyPlayer[];
  reasons: Record<string, string>;
}

export function promoteAcademyPlayersForClub(
  teamId: string,
  date: string,
  mode: "preseason" | "window" | "emergency" = "emergency",
): AcademyPromotionBatchResult {
  const saveId = getCurrentSaveId();
  if (!saveId) return { promoted: [], reasons: {} };
  const userTeamId = usePlayersStore.getState().myTeamId;
  if (userTeamId === teamId) return { promoted: [], reasons: {} };
  const season = seasonForDate(date);
  let state = getState(saveId, teamId, season, date);
  // Fin de ciclo IA: los juveniles que llegan a 21 años sin promoción salen
  // de la cantera para dejar sitio a la nueva generación. El usuario conserva
  // el control manual y recibe avisos en su propia cantera.
  const cycleReady = state.players.filter(
    (player) =>
      player.status === "academy" &&
      (player.age >= ACADEMY_LIMITS.retireFromAcademyAge || player.contractYearsLeft <= 0),
  );
  if (cycleReady.length) {
    state = {
      ...state,
      players: state.players.filter(
        (player) => !cycleReady.some((candidate) => candidate.id === player.id),
      ),
    };
  }
  const team = teamById(teamId);
  const profile = getClubProfile(teamId);
  const report = analyzeSquad(teamId, `${date}:academy`);

  const limit =
    mode === "preseason"
      ? Math.min(
          ACADEMY_PROMOTION_LIMITS.preSeasonMax,
          Math.max(ACADEMY_PROMOTION_LIMITS.preSeasonMin, Math.round(profile.academyFocus * 3)),
        )
      : mode === "window"
        ? ACADEMY_PROMOTION_LIMITS.windowMax
        : ACADEMY_PROMOTION_LIMITS.emergencyMax;
  const chosen: AcademyPlayer[] = [];
  const reasons: Record<string, string> = {};

  const ready = state.players.filter(
    (player) =>
      player.status === "academy" && player.age >= 18 && !DYNAMIC_BY_ID.has(String(player.id)),
  );
  if (!ready.length) return { promoted: [], reasons: {} };

  const needs = report.needs
    .slice()
    .sort((a, b) => b.urgency - a.urgency)
    .filter((need) => need.priority === "critical" || need.priority === "high");

  if (mode === "preseason") {
    // Fase H: la promoción planificada exige un nivel mínimo cercano a la
    // plantilla (o potencial alto). Subir cada verano a los 2-3 mejores
    // aunque fueran de 52-58 llenaba las plantillas de jugadores sin nivel
    // senior, diluía la calidad media del mundo y bloqueaba fichajes y
    // cesiones por plantilla llena en la segunda década.
    const minOvr = Math.max(57, report.startingRating - 14);
    // Hueco real de plantilla: promocionar sin tope por tamaño llenaba
    // plantillas hasta 34 y bloqueaba fichajes/cesiones en la segunda
    // década. Solo un potencial élite (≥85) salta el hueco.
    const room = Math.max(0, 30 - report.size);
    ready
      .filter(
        (player) =>
          (player.ovr >= minOvr || player.potential >= 80) &&
          (room > 0 || player.potential >= 85),
      )
      .slice()
      .sort((a, b) => b.ovr + b.potential * 0.15 - (a.ovr + a.potential * 0.15))
      .slice(0, Math.min(limit, Math.max(room, 1)))
      .forEach((player) => {
        chosen.push(player);
        reasons[String(player.id)] = "Promoción planificada de pretemporada";
      });
  } else {
    for (const need of needs) {
      if (chosen.length >= limit) break;
      const candidate = chooseByGroup(
        ready.filter((p) => !chosen.some((x) => x.id === p.id)),
        need.group,
        report.startingRating,
        `${teamId}|${date}|${need.group}`,
      );
      if (!candidate) continue;
      chosen.push(candidate);
      reasons[String(candidate.id)] =
        need.priority === "critical"
          ? `Cubre una necesidad crítica de ${need.group}`
          : `Cubre una necesidad alta de ${need.group}`;
    }
  }

  if (!chosen.length) return { promoted: [], reasons: {} };
  const promoted: AcademyPlayer[] = [];
  for (const candidate of chosen) {
    state = { ...state, players: state.players.filter((player) => player.id !== candidate.id) };
    const promotedPlayer = promotePlayer(
      state,
      candidate,
      reasons[String(candidate.id)] ?? "Promoción de cantera",
      date,
    );
    promoted.push(promotedPlayer);
  }
  cacheAcademyState(saveId, teamId, season, state);
  refreshTeamRating(teamId);
  return { promoted, reasons };
}

export function promoteBestAcademySolutionForNeed(
  clubId: string,
  date: string,
  need: SquadNeed,
): boolean {
  const saveId = getCurrentSaveId();
  if (!saveId) return false;
  if (usePlayersStore.getState().myTeamId === clubId) return false;
  const season = seasonForDate(date);
  let state = getState(saveId, clubId, season, date);
  const profile = getClubProfile(clubId);
  if (profile.academyFocus < 0.55) return false;

  const report = analyzeSquad(clubId, `${date}:academy-internal:${need.group}`);
  const threshold = Math.max(40, report.startingRating - ACADEMY_LIMITS.promotionOvrGapToSquad);
  const candidate = chooseByGroup(
    state.players.filter((player) => !DYNAMIC_BY_ID.has(String(player.id))),
    need.group,
    report.startingRating,
    `${clubId}|${date}|internal|${need.group}`,
  );
  if (!candidate || candidate.ovr < threshold) return false;

  const reason = `Solución interna para una necesidad ${need.priority} de ${need.group}`;
  state = { ...state, players: state.players.filter((player) => player.id !== candidate.id) };
  promotePlayer(state, candidate, reason, date);
  cacheAcademyState(saveId, clubId, season, state);
  refreshTeamRating(clubId);
  return true;
}

/**
 * Generates one fresh annual intake for each AI academy that survived from a
 * prior season. Academies created directly for the new season already contain
 * their inaugural cohort and are not duplicated. This function is deterministic
 * for a given save, club and season and may safely be retried.
 */
export function runAcademyAnnualIntakeForAllClubs(date: string): {
  generated: number;
  clubs: number;
} {
  const saveId = getCurrentSaveId();
  if (!saveId) return { generated: 0, clubs: 0 };
  const season = seasonForDate(date);
  let generated = 0;
  let clubs = 0;
  for (const team of getAllTeams()) {
    // Aislamiento por club: la cantera de un club no puede bloquear el
    // rollover de los otros ~847 ni el cambio de temporada.
    try {
      const current = getState(saveId, team.id, season, date);
      if (Number(current.lastIntakeSeason ?? 0) >= season) continue;
      const additions = generateAnnualIntake(
        saveId,
        {
          ...current,
          lastIntakeSeason: Math.min(Number(current.lastIntakeSeason ?? season - 1), season - 1),
        },
        season,
      );
      const updated: ClubAcademyState = {
        ...current,
        players: [...current.players, ...additions].slice(0, ACADEMY_LIMITS.maxPlayers),
        lastIntakeSeason: season,
        manualPromotionAvailable: true,
        updatedAt: new Date().toISOString(),
      };
      cacheAcademyState(saveId, team.id, season, updated);
      generated += additions.length;
      clubs += additions.length > 0 ? 1 : 0;
    } catch (error) {
      warnOnce(
        `academy-intake:${team.id}`,
        `[academy] hornada anual fallida para ${team.id}; se continúa con el resto de clubes.`,
        error,
      );
    }
  }
  return { generated, clubs };
}

export function runAcademyPreseasonPromotions(date: string): AcademyPromotionBatchResult {
  const saveId = getCurrentSaveId();
  if (!saveId) return { promoted: [], reasons: {} };
  const aggregate: AcademyPromotionBatchResult = { promoted: [], reasons: {} };
  for (const team of getAllTeams()) {
    try {
      const result = promoteAcademyPlayersForClub(team.id, date, "preseason");
      aggregate.promoted.push(...result.promoted);
      Object.assign(aggregate.reasons, result.reasons);
    } catch (error) {
      warnOnce(
        `academy-preseason:${team.id}`,
        `[academy] promociones de pretemporada fallidas para ${team.id}; se continúa.`,
        error,
      );
    }
  }
  return aggregate;
}

export function runAcademyWindowPromotions(date: string): AcademyPromotionBatchResult {
  const aggregate: AcademyPromotionBatchResult = { promoted: [], reasons: {} };
  for (const team of getAllTeams()) {
    try {
      const result = promoteAcademyPlayersForClub(team.id, date, "window");
      aggregate.promoted.push(...result.promoted);
      Object.assign(aggregate.reasons, result.reasons);
    } catch (error) {
      warnOnce(
        `academy-window:${team.id}`,
        `[academy] promociones de ventana fallidas para ${team.id}; se continúa.`,
        error,
      );
    }
  }
  return aggregate;
}

export function runAcademyEmergencyPromotion(
  teamId: string,
  date: string,
): AcademyPromotionBatchResult {
  return promoteAcademyPlayersForClub(teamId, date, "emergency");
}
