/**
 * Recorte del save (fase I-A): qué detalle de cada partido se persiste.
 *
 * Antes, cada partido IA-vs-IA guardaba ~19-21 KB (ratings de ~32 jugadores,
 * momentum minuto a minuto, seis snapshots de alineación, highlights,
 * estadísticas agregadas, impacto táctico y la crónica post-partido), lo que
 * proyectaba una temporada completa a ~300 MB de JSON.
 *
 * Ahora hay dos niveles:
 *
 * - **Detalle** (partidos del usuario y VIP: finales, playoffs y
 *   eliminatorias continentales): se conserva el detalle histórico
 *   (ratings, momentum, highlights, alineaciones resumidas), salvo la
 *   crónica `postMatchReport`, que ya no se guarda en ningún partido porque
 *   es regenerable de forma determinista con `buildMatchPostReport`.
 * - **Fondo** (el resto): resultado + goleadores/asistentes + XI como IDs,
 *   tarjetas/lesiones/cambios por ID y MVP. Sin ratings, sin momentum, sin
 *   highlights, sin estadísticas y sin crónica. Objetivo: < 2 KB/partido.
 *
 * El acta de un partido de fondo se regenera al abrirla
 * (`expandCompactResultForActa`): nombres y XI se resuelven por ID contra el
 * catálogo/plantillas vivas y lo que no se guardó (ratings, estadísticas) se
 * deriva de forma determinista desde lo guardado, marcado como estimado.
 * Nunca se inventan goles, minutos ni autores: eso sí viaja en el save.
 *
 * Migración: un save antiguo trae detalle en los partidos de fondo; al
 * guardar, `slimSaveFixtures` los recorta. La operación es idempotente y
 * conserva marcador, eventos, tarjetas, lesiones, cambios y participantes
 * (XI + sustitutos), así que los contadores que se reconstruyen desde los
 * fixtures (partidos jugados, goles, porterías a cero) no cambian.
 *
 * Este módulo es puro (sin catálogo ni store) para poder testearlo aislado.
 */

export type PlayerResolver = (playerId: string) =>
  | {
      name?: string;
      positions?: string[];
      rating?: number;
      teamId?: string;
    }
  | undefined;

const CONTINENTAL_COLLECTIONS = new Set([
  "uclFixtures",
  "uelFixtures",
  "ueclFixtures",
  "libertadoresFixtures",
  "sudamericanaFixtures",
  "afcFixtures",
]);

const CONTINENTAL_LEAGUES = new Set(["libertadores", "sudamericana", "afc"]);

/** ID de una entrada de alineación, sea snapshot `{id}` o ID suelto (fondo). */
export function lineupEntryId(entry: unknown): string | null {
  if (typeof entry === "string") return entry || null;
  if (entry && typeof entry === "object") {
    const id = (entry as any).id ?? (entry as any).playerId;
    return id != null && String(id) ? String(id) : null;
  }
  return null;
}

function idsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const ids: string[] = [];
  for (const entry of list) {
    const id = lineupEntryId(entry);
    if (id) ids.push(id);
  }
  return ids;
}

export function isBackgroundCompactResult(result: any): boolean {
  return Boolean(result && typeof result === "object" && result.compact === 1);
}

/**
 * ¿Es un partido VIP con detalle completo? Finales, playoffs (de liga o de
 * ascenso/descenso) y eliminatorias continentales/europeas. La fase de liga
 * o de grupos continental es fondo: son cientos de partidos y su acta se
 * regenera igual que la de cualquier partido IA.
 */
export function isVipFixture(fixture: any, collection?: string): boolean {
  if (!fixture || typeof fixture !== "object") return false;
  if (fixture.leaguePlayoff || fixture.promotionPlayoff) return true;
  const round = String(fixture.round ?? "")
    .trim()
    .toLowerCase();
  const stage = String(fixture.phaseLabel ?? "")
    .trim()
    .toLowerCase();
  if (round === "final" || round.endsWith("· final") || stage === "final") return true;
  const isContinental =
    Boolean(fixture.europeanCompetition) ||
    CONTINENTAL_LEAGUES.has(String(fixture.league ?? "")) ||
    (collection !== undefined && CONTINENTAL_COLLECTIONS.has(collection));
  if (!isContinental) return false;
  // Eliminatorias: Playoff, R16/Octavos, QF/Cuartos, SF/Semifinales, Final,
  // preliminar. La fase de liga/grupos ("md3", "Grupo A · J1") no entra.
  return /(playoff|preliminar|r16|octavos|qf|cuartos|sf|semifinal|final)/.test(round);
}

/** XI inicial como IDs, venga el resultado en formato detalle o fondo. */
export function lineupIdsOf(result: any, side: "home" | "away"): string[] {
  if (!result) return [];
  if (isBackgroundCompactResult(result)) return idsOf(result[`${side}Lineup`]);
  const starting = idsOf(result[`${side}StartingLineup`]);
  if (starting.length > 0) return starting.slice(0, 11);
  return idsOf(result[`${side}Lineup`]).slice(0, 11);
}

/** Todos los que jugaron (XI + sustitutos que entraron), por lado o total. */
export function participantIdsOf(result: any, side?: "home" | "away"): string[] {
  if (!result) return [];
  const sides: Array<"home" | "away"> = side ? [side] : ["home", "away"];
  const ids = new Set<string>();
  for (const currentSide of sides) {
    for (const id of lineupIdsOf(result, currentSide)) ids.add(id);
    // Formato detalle antiguo: homeLineup guardaba todos los participantes.
    if (!isBackgroundCompactResult(result)) {
      for (const id of idsOf(result[`${currentSide}Lineup`])) ids.add(id);
      for (const id of idsOf(result[`${currentSide}FinalLineup`])) ids.add(id);
    }
  }
  const subs = [
    ...(Array.isArray(result.substitutions) ? result.substitutions : []),
    ...(Array.isArray(result.extraTime?.substitutions) ? result.extraTime.substitutions : []),
  ];
  for (const sub of subs) {
    if (side && sub?.team !== side) continue;
    if (sub?.playerInId != null) ids.add(String(sub.playerInId));
    if (sub?.playerOutId != null && !side) ids.add(String(sub.playerOutId));
  }
  return [...ids];
}

/** XI al final del partido como IDs (derivado en fondo: XI − salidas − expulsados + entradas). */
export function finalLineupIdsOf(result: any, side: "home" | "away"): string[] {
  if (!result) return [];
  if (!isBackgroundCompactResult(result)) {
    const stored = idsOf(result[`${side}FinalLineup`]);
    if (stored.length > 0) return stored;
  }
  const subs = [
    ...(Array.isArray(result.substitutions) ? result.substitutions : []),
    ...(Array.isArray(result.extraTime?.substitutions) ? result.extraTime.substitutions : []),
  ].filter((sub: any) => sub?.team === side);
  const out = new Set(subs.map((sub: any) => String(sub.playerOutId)));
  const expelled = new Set(
    (Array.isArray(result.cards) ? result.cards : [])
      .filter(
        (card: any) => card?.team === side && (card.cardType === "red" || card.isSecondYellow),
      )
      .map((card: any) => String(card.playerId)),
  );
  const finalIds = lineupIdsOf(result, side).filter((id) => !out.has(id) && !expelled.has(id));
  for (const sub of subs) {
    const inId = String(sub.playerInId);
    if (inId && !expelled.has(inId) && !finalIds.includes(inId)) finalIds.push(inId);
  }
  return finalIds;
}

function round2(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function compactEvents(events: unknown): any[] {
  if (!Array.isArray(events)) return [];
  return events.map((event: any) => ({
    minute: event.minute,
    team: event.team,
    type: event.type,
    scorerId: event.scorerId != null ? String(event.scorerId) : event.scorerId,
    ...(event.scorerName ? { scorerName: event.scorerName } : {}),
    ...(event.assistId != null ? { assistId: String(event.assistId) } : {}),
    ...(event.assistName ? { assistName: event.assistName } : {}),
    ...(event.setPieceTakerId != null ? { setPieceTakerId: String(event.setPieceTakerId) } : {}),
    ...(event.detail ? { detail: event.detail } : {}),
  }));
}

function compactSubstitutions(subs: unknown): any[] {
  if (!Array.isArray(subs)) return [];
  return subs.map((sub: any) => ({
    minute: sub.minute,
    team: sub.team,
    playerOutId: sub.playerOutId != null ? String(sub.playerOutId) : sub.playerOutId,
    playerInId: sub.playerInId != null ? String(sub.playerInId) : sub.playerInId,
  }));
}

/**
 * XI inicial desde un resultado detalle antiguo. En el motor rápido
 * `homeLineup` son los participantes con los titulares primero; en saves
 * vivos muy antiguos puede ser el XI final, y entonces se revierten los
 * cambios para recuperar a los titulares sustituidos.
 */
function startingIdsFromDetailed(result: any, side: "home" | "away"): string[] {
  const starting = idsOf(result[`${side}StartingLineup`]);
  if (starting.length > 0) return starting.slice(0, 11);
  const lineup = idsOf(result[`${side}Lineup`]);
  const starters = lineup.slice(0, 11);
  if (lineup.length === 11) {
    const subs = (Array.isArray(result.substitutions) ? result.substitutions : [])
      .filter((sub: any) => sub?.team === side)
      .slice()
      .sort((a: any, b: any) => (Number(b.minute) || 0) - (Number(a.minute) || 0));
    for (const sub of subs) {
      const inIndex = starters.indexOf(String(sub.playerInId));
      if (inIndex >= 0 && !starters.includes(String(sub.playerOutId))) {
        starters[inIndex] = String(sub.playerOutId);
      }
    }
  }
  return starters;
}

/** Recorta un resultado de fondo a lo esencial. Idempotente. */
export function slimBackgroundResult(result: any): any {
  if (!result || typeof result !== "object") return result;
  if (isBackgroundCompactResult(result)) return result;

  const cards = (Array.isArray(result.cards) ? result.cards : []).map((card: any) => ({
    minute: card.minute,
    team: card.team,
    playerId: card.playerId != null ? String(card.playerId) : card.playerId,
    cardType: card.cardType,
    ...(card.isSecondYellow ? { isSecondYellow: true } : {}),
  }));
  const injuries = (Array.isArray(result.injuries) ? result.injuries : []).map((injury: any) => ({
    team: injury.team,
    playerId: injury.playerId != null ? String(injury.playerId) : injury.playerId,
    ...(injury.minute != null ? { minute: injury.minute } : {}),
    weeks: injury.weeks,
    ...(injury.durationDays != null ? { durationDays: injury.durationDays } : {}),
    ...(injury.diagnosis ? { diagnosis: injury.diagnosis } : {}),
    ...(injury.bodyPart ? { bodyPart: injury.bodyPart } : {}),
    ...(injury.replacementId != null ? { replacementId: String(injury.replacementId) } : {}),
  }));

  const compact: Record<string, any> = {
    compact: 1,
    homeGoals: result.homeGoals,
    awayGoals: result.awayGoals,
    xgHome: round2(result.xgHome),
    xgAway: round2(result.xgAway),
    events: compactEvents(result.events),
    cards,
    injuries,
    substitutions: compactSubstitutions(result.substitutions),
    homeLineup: startingIdsFromDetailed(result, "home"),
    awayLineup: startingIdsFromDetailed(result, "away"),
  };
  if (result.homeFormation) compact.homeFormation = result.homeFormation;
  if (result.awayFormation) compact.awayFormation = result.awayFormation;
  if (result.mvp?.playerId != null) {
    compact.mvp = {
      playerId: String(result.mvp.playerId),
      ...(result.mvp.team ? { team: result.mvp.team } : {}),
      ...(Number.isFinite(Number(result.mvp.rating))
        ? { rating: Math.round(Number(result.mvp.rating) * 10) / 10 }
        : {}),
    };
  }
  if (result.penalties) compact.penalties = result.penalties;
  if (result.extraTime) {
    compact.extraTime = {
      homeGoals: result.extraTime.homeGoals,
      awayGoals: result.extraTime.awayGoals,
      events: compactEvents(result.extraTime.events),
      substitutions: compactSubstitutions(result.extraTime.substitutions),
    };
  }
  if (result.matchStatsApplied) compact.matchStatsApplied = true;
  if (result.satisfactionApplied) compact.satisfactionApplied = true;
  return compact;
}

const COMPACT_PLAYER_SNAPSHOT_KEYS = new Set([
  "id",
  "name",
  "positions",
  "position",
  "rating",
  "teamId",
]);
const COMPACT_HIGHLIGHT_KEYS = new Set([
  "minute",
  "team",
  "type",
  "playerId",
  "playerName",
  "detail",
]);

function isCompactPlayerSnapshot(player: any): boolean {
  if (!player || typeof player !== "object") return true;
  return Object.keys(player).every((key) => COMPACT_PLAYER_SNAPSHOT_KEYS.has(key));
}

function compactPlayerSnapshots(list: any): any {
  if (!Array.isArray(list)) return list;
  let changed = false;
  const compacted = list.map((player) => {
    if (!player || typeof player !== "object") return player;
    if (isCompactPlayerSnapshot(player)) return player;
    changed = true;
    const snapshot: Record<string, any> = {};
    for (const key of COMPACT_PLAYER_SNAPSHOT_KEYS) {
      if (player[key] !== undefined) snapshot[key] = player[key];
    }
    return snapshot;
  });
  return changed ? compacted : list;
}

function isAlreadyDetailedSlim(result: any): boolean {
  if (!result || typeof result !== "object") return false;
  if (result.postMatchReport != null) return false;
  if (result.energyAtEnd != null) return false;
  if (Array.isArray(result.stats?.timeline) && result.stats.timeline.length > 0) return false;
  const highlightsOk =
    !Array.isArray(result.highlights) ||
    result.highlights.every(
      (highlight: any) =>
        !highlight ||
        typeof highlight !== "object" ||
        Object.keys(highlight).every((key) => COMPACT_HIGHLIGHT_KEYS.has(key)),
    );
  if (!highlightsOk) return false;
  // homeLineup/awayLineup duplican participantes cuando ya hay XI inicial.
  if (Array.isArray(result.homeStartingLineup) && result.homeLineup !== undefined) return false;
  if (Array.isArray(result.awayStartingLineup) && result.awayLineup !== undefined) return false;
  return [
    "homeLineup",
    "awayLineup",
    "homeStartingLineup",
    "awayStartingLineup",
    "homeFinalLineup",
    "awayFinalLineup",
  ].every((key) => !Array.isArray(result[key]) || result[key].every(isCompactPlayerSnapshot));
}

/**
 * Detalle de usuario/VIP: como el recorte histórico (sin timeline minuto a
 * minuto ni energía) y además sin crónica guardada ni la alineación de
 * participantes duplicada cuando ya viaja el XI inicial.
 */
export function slimDetailedResult(result: any): any {
  if (!result || typeof result !== "object") return result;
  if (isBackgroundCompactResult(result)) return result;
  if (isAlreadyDetailedSlim(result)) return result;

  const {
    stats,
    extraTime,
    homeLineup,
    awayLineup,
    energyAtEnd: _energyAtEnd,
    homeStartingLineup,
    awayStartingLineup,
    homeFinalLineup,
    awayFinalLineup,
    postMatchReport: _postMatchReport,
    ...rest
  } = result;

  const compactStats = stats ? { home: stats.home, away: stats.away, timeline: [] } : undefined;
  const compactHighlights = Array.isArray(rest.highlights)
    ? rest.highlights.map((h: any) => ({
        minute: h.minute,
        team: h.team,
        type: h.type,
        playerId: h.playerId,
        playerName: h.playerName,
        detail: h.detail,
      }))
    : undefined;
  const slimExtra = extraTime
    ? {
        homeGoals: extraTime.homeGoals,
        awayGoals: extraTime.awayGoals,
        events: extraTime.events ?? [],
        highlights: extraTime.highlights ?? [],
        substitutions: extraTime.substitutions ?? [],
      }
    : undefined;

  const homeStarting = compactPlayerSnapshots(homeStartingLineup ?? homeLineup);
  const awayStarting = compactPlayerSnapshots(awayStartingLineup ?? awayLineup);
  const compact: Record<string, any> = {
    ...rest,
    ...(compactStats ? { stats: compactStats } : {}),
    ...(compactHighlights ? { highlights: compactHighlights } : {}),
    // Solo se conserva la alineación de participantes si no hay XI inicial
    // (saves vivos antiguos); con XI inicial es un duplicado de ~2,5 KB.
    ...(homeStartingLineup === undefined && homeLineup !== undefined
      ? { homeLineup: compactPlayerSnapshots(homeLineup) }
      : {}),
    ...(awayStartingLineup === undefined && awayLineup !== undefined
      ? { awayLineup: compactPlayerSnapshots(awayLineup) }
      : {}),
    ...(homeStarting !== undefined ? { homeStartingLineup: homeStarting } : {}),
    ...(awayStarting !== undefined ? { awayStartingLineup: awayStarting } : {}),
    ...(homeFinalLineup !== undefined
      ? { homeFinalLineup: compactPlayerSnapshots(homeFinalLineup) }
      : {}),
    ...(awayFinalLineup !== undefined
      ? { awayFinalLineup: compactPlayerSnapshots(awayFinalLineup) }
      : {}),
  };
  return slimExtra ? { ...compact, extraTime: slimExtra } : compact;
}

// Carga rápida (2026-12-30): guardar/checkpoint repetía el recorte de los
// ~16.100 partidos aunque casi todos ya estuvieran compactos. Caché por
// identidad del resultado: un resultado ya recortado no se vuelve a mirar.
// Si el partido se juega o cambia, su resultado es un objeto nuevo y la
// caché no aplica. Sin cambio de formato ni de detalle guardado.
const slimResultCache = new WeakMap<object, Map<string, any>>();

function slimFixtureList(list: any, myTeamId: string, collection?: string): any {
  if (!Array.isArray(list)) return list;
  let changed = false;
  const compacted = list.map((fixture: any) => {
    if (!fixture?.result || typeof fixture.result !== "object") return fixture;
    const mine = fixture.homeId === myTeamId || fixture.awayId === myTeamId;
    const detailed = mine || isVipFixture(fixture, collection);
    const cacheKey = detailed ? "detailed" : "background";
    let byKind = slimResultCache.get(fixture.result);
    let result = byKind?.get(cacheKey);
    if (result === undefined) {
      result = detailed
        ? slimDetailedResult(fixture.result)
        : slimBackgroundResult(fixture.result);
      if (!byKind) {
        byKind = new Map();
        slimResultCache.set(fixture.result, byKind);
      }
      byKind.set(cacheKey, result);
    }
    if (result === fixture.result) return fixture;
    changed = true;
    return { ...fixture, result };
  });
  return changed ? compacted : list;
}

/**
 * Aplica el recorte a todas las colecciones de partidos del save. No muta el
 * original y conserva la identidad de las listas que no cambian, para que
 * guardar dos veces seguidas sea barato.
 */
export function slimSaveFixtures<T extends Record<string, any>>(save: T): T {
  const myTeamId = String(save.myTeamId ?? "");
  const fixtures: Record<string, any> = {};
  for (const league of Object.keys(save.fixtures ?? {})) {
    fixtures[league] = slimFixtureList(save.fixtures[league], myTeamId);
  }
  const cupFixtures: Record<string, any> = {};
  for (const league of Object.keys(save.cupFixtures ?? {})) {
    cupFixtures[league] = slimFixtureList(save.cupFixtures[league], myTeamId);
  }
  const compactCompetition = (state: any) => {
    if (!state || !Array.isArray(state.fixtures)) return state;
    const compacted = slimFixtureList(state.fixtures, myTeamId);
    return compacted === state.fixtures ? state : { ...state, fixtures: compacted };
  };
  return {
    ...save,
    fixtures,
    cupFixtures,
    uclFixtures: slimFixtureList(save.uclFixtures, myTeamId, "uclFixtures"),
    uelFixtures: slimFixtureList(save.uelFixtures, myTeamId, "uelFixtures"),
    ueclFixtures: slimFixtureList(save.ueclFixtures, myTeamId, "ueclFixtures"),
    libertadoresFixtures: slimFixtureList(
      save.libertadoresFixtures,
      myTeamId,
      "libertadoresFixtures",
    ),
    sudamericanaFixtures: slimFixtureList(
      save.sudamericanaFixtures,
      myTeamId,
      "sudamericanaFixtures",
    ),
    afcFixtures: slimFixtureList(save.afcFixtures, myTeamId, "afcFixtures"),
    faseL: compactCompetition(save.faseL),
    ucl: compactCompetition(save.ucl),
    uel: compactCompetition(save.uel),
    uecl: compactCompetition(save.uecl),
  };
}

/**
 * Ratings estimados de un partido de fondo, derivados solo de lo guardado
 * (goles, asistencias, tarjetas, minutos por cambios/expulsiones, portería
 * a cero, MVP y nivel del jugador si se puede resolver). Deterministas y
 * marcados `estimated: true`: sirven para equipo de la jornada/premios y
 * para el acta, nunca se persisten.
 */
export function estimateRatings(result: any, resolvePlayer?: PlayerResolver): any[] {
  if (!result) return [];
  const fullTime = result.extraTime ? 120 : 90;
  const events = [
    ...(Array.isArray(result.events) ? result.events : []),
    ...(Array.isArray(result.extraTime?.events) ? result.extraTime.events : []),
  ];
  const subs = [
    ...(Array.isArray(result.substitutions) ? result.substitutions : []),
    ...(Array.isArray(result.extraTime?.substitutions) ? result.extraTime.substitutions : []),
  ];
  const cards = Array.isArray(result.cards) ? result.cards : [];
  const ratings: any[] = [];

  for (const side of ["home", "away"] as const) {
    const goalsFor =
      Number(result[side === "home" ? "homeGoals" : "awayGoals"] ?? 0) +
      Number(result.extraTime?.[side === "home" ? "homeGoals" : "awayGoals"] ?? 0);
    const goalsAgainst =
      Number(result[side === "home" ? "awayGoals" : "homeGoals"] ?? 0) +
      Number(result.extraTime?.[side === "home" ? "awayGoals" : "homeGoals"] ?? 0);
    const starters = new Set(lineupIdsOf(result, side));
    for (const playerId of participantIdsOf(result, side)) {
      const resolved = resolvePlayer?.(playerId);
      const position = resolved?.positions?.[0] ?? "";
      const isGk = position === "GK";
      const isDef = ["GK", "LD", "LI", "DFC", "CAD", "CAI"].includes(position);
      let minutes = starters.has(playerId) ? fullTime : 0;
      for (const sub of subs) {
        if (sub?.team !== side) continue;
        if (String(sub.playerInId) === playerId)
          minutes = Math.max(0, fullTime - (Number(sub.minute) || 0));
        if (String(sub.playerOutId) === playerId)
          minutes = Math.min(minutes || fullTime, Number(sub.minute) || fullTime);
      }
      let goals = 0;
      let assists = 0;
      for (const event of events) {
        if (event?.team !== side || event.type === "own_goal") continue;
        if (String(event.scorerId) === playerId) goals += 1;
        if (event.assistId != null && String(event.assistId) === playerId) assists += 1;
      }
      const yellows = cards.filter(
        (card: any) =>
          card?.team === side &&
          String(card.playerId) === playerId &&
          card.cardType === "yellow" &&
          !card.isSecondYellow,
      ).length;
      const red = cards.some(
        (card: any) =>
          card?.team === side &&
          String(card.playerId) === playerId &&
          (card.cardType === "red" || card.isSecondYellow),
      );
      if (red) {
        const redMinute = cards.find(
          (card: any) =>
            card?.team === side &&
            String(card.playerId) === playerId &&
            (card.cardType === "red" || card.isSecondYellow),
        )?.minute;
        if (Number.isFinite(Number(redMinute)))
          minutes = Math.min(minutes || fullTime, Number(redMinute));
      }
      const ovr = Number(resolved?.rating);
      let rating =
        6.35 +
        (Number.isFinite(ovr) && ovr > 0 ? (ovr - 76) * 0.03 : 0) +
        goals * 0.9 +
        assists * 0.5 +
        (goalsAgainst === 0
          ? isGk
            ? 0.55
            : isDef
              ? 0.3
              : 0.08
          : isDef
            ? -goalsAgainst * 0.13
            : -goalsAgainst * 0.04) +
        (goalsFor > goalsAgainst ? 0.15 : goalsFor < goalsAgainst ? -0.15 : 0) -
        yellows * 0.2 -
        (red ? 0.9 : 0) +
        (String(result.mvp?.playerId ?? "") === playerId ? 0.6 : 0);
      rating = Math.round(Math.max(4.5, Math.min(10, rating)) * 10) / 10;
      ratings.push({
        playerId,
        playerName: resolved?.name ?? playerId,
        team: side,
        position,
        rating,
        goals,
        assists,
        saves: 0,
        yellow: yellows,
        red,
        minutes,
        estimated: true,
      });
    }
  }
  return ratings;
}

/** Ratings reales si se guardaron; estimados (marcados) en partidos de fondo. */
export function resultRatings(result: any, resolvePlayer?: PlayerResolver): any[] {
  if (Array.isArray(result?.ratings) && result.ratings.length > 0) return result.ratings;
  if (isBackgroundCompactResult(result)) return estimateRatings(result, resolvePlayer);
  return [];
}

function snapshotOf(playerId: string, teamId: string, resolvePlayer?: PlayerResolver) {
  const resolved = resolvePlayer?.(playerId);
  return {
    id: playerId,
    name: resolved?.name ?? playerId,
    positions: resolved?.positions ?? [],
    rating: resolved?.rating ?? 0,
    teamId: resolved?.teamId ?? teamId,
  };
}

/**
 * Regenera el detalle del acta de un partido de fondo desde lo guardado:
 * nombres por ID, XI inicial/final como snapshots y ratings estimados.
 * Marca `estimatedDetail: true` para que la UI avise de que ratings y
 * estadísticas son estimaciones estables, no datos guardados. Los goles,
 * tarjetas, cambios y lesiones son los reales del save.
 */
export function expandCompactResultForActa(fixture: any, resolvePlayer?: PlayerResolver): any {
  const result = fixture?.result;
  if (!isBackgroundCompactResult(result)) return result;
  const nameOf = (playerId: unknown, fallback?: string) =>
    fallback || resolvePlayer?.(String(playerId))?.name || String(playerId ?? "Jugador");
  const expandEvents = (events: unknown) =>
    (Array.isArray(events) ? events : []).map((event: any) => ({
      ...event,
      scorerName: nameOf(event.scorerId, event.scorerName),
      ...(event.assistId != null ? { assistName: nameOf(event.assistId, event.assistName) } : {}),
    }));
  const expandSubs = (subs: unknown) =>
    (Array.isArray(subs) ? subs : []).map((sub: any) => ({
      ...sub,
      playerOutName: nameOf(sub.playerOutId, sub.playerOutName),
      playerInName: nameOf(sub.playerInId, sub.playerInName),
    }));
  const homeXi = lineupIdsOf(result, "home").map((id) =>
    snapshotOf(id, fixture.homeId, resolvePlayer),
  );
  const awayXi = lineupIdsOf(result, "away").map((id) =>
    snapshotOf(id, fixture.awayId, resolvePlayer),
  );
  const ratings = estimateRatings(result, resolvePlayer);
  return {
    ...result,
    estimatedDetail: true,
    events: expandEvents(result.events),
    cards: (Array.isArray(result.cards) ? result.cards : []).map((card: any) => ({
      ...card,
      playerName: nameOf(card.playerId, card.playerName),
      isSecondYellow: Boolean(card.isSecondYellow),
    })),
    injuries: (Array.isArray(result.injuries) ? result.injuries : []).map((injury: any) => ({
      ...injury,
      playerName: nameOf(injury.playerId, injury.playerName),
      ...(injury.replacementId != null
        ? { replacementName: nameOf(injury.replacementId, injury.replacementName) }
        : {}),
      reason: injury.reason ?? injury.diagnosis ?? "Lesión",
    })),
    substitutions: expandSubs(result.substitutions),
    ...(result.extraTime
      ? {
          extraTime: {
            ...result.extraTime,
            events: expandEvents(result.extraTime.events),
            substitutions: expandSubs(result.extraTime.substitutions),
            highlights: [],
          },
        }
      : {}),
    homeLineup: homeXi,
    awayLineup: awayXi,
    homeStartingLineup: homeXi,
    awayStartingLineup: awayXi,
    homeFinalLineup: finalLineupIdsOf(result, "home").map((id) =>
      snapshotOf(id, fixture.homeId, resolvePlayer),
    ),
    awayFinalLineup: finalLineupIdsOf(result, "away").map((id) =>
      snapshotOf(id, fixture.awayId, resolvePlayer),
    ),
    ratings,
    mvp: result.mvp?.playerId
      ? {
          ...result.mvp,
          playerName: nameOf(result.mvp.playerId, result.mvp.playerName),
          rating:
            result.mvp.rating ??
            ratings.find((r) => r.playerId === String(result.mvp.playerId))?.rating,
        }
      : null,
    highlights: [],
  };
}
