// Live match state: everything needed to freeze a match mid-play, let the user
// edit the lineup / tactics, and resume at the exact same minute.

export type LivePhase = "playing" | "halftime" | "et_break" | "et_playing" | "et_halftime";

export type LiveSub = {
  minute: number;
  outId: string;
  outName: string;
  inId: string;
  inName: string;
};

export type LiveMatchState = {
  v: number;
  fixtureId: string;
  /** Fecha del fixture y temporada: un snapshot de otra temporada con el
   * mismo ID de fixture (se repiten cada año) nunca debe reanudarse. */
  fixtureDate?: string;
  season?: string;
  /** Partida a la que pertenece: otra carrera en la misma pestaña no lo hereda. */
  saveId?: string;
  minute: number;
  /** Added-time duration and live progress (optional for older snapshots). */
  stoppageTime?: {
    firstHalf: number;
    secondHalf: number;
    extraFirstHalf: number;
    extraSecondHalf: number;
  };
  stoppagePeriod?: "firstHalf" | "secondHalf" | "extraFirstHalf" | "extraSecondHalf" | null;
  stoppageElapsed?: number;
  phase: LivePhase;
  homeScore: number;
  awayScore: number;
  /** Full precomputed simulation result so the replay can continue after a reload. */
  result: any;
  feed: any[];
  cardFeed: any[];
  highlightFeed: any[];
  /** My team's current XI (ids, in formation order) and bench. */
  lineup: string[];
  bench: string[];
  formation: string;
  /** Players that left the pitch and cannot come back (red card / injury with no sub left). */
  gone: string[];
  /** Injuries that forced a lineup edit: playerId -> formation slot index that must be filled by a bench player. */
  pendingForcedInjurySlots?: Record<string, number>;
  /** Formation slot indexes occupied by red-card holes. The red-card player stays
   * blocked, while the hole can be moved by rearranging players already on the pitch. */
  goneSlotIndexes?: Record<string, number>;
  subsUsed: number;
  windowsUsed: number;
  subs: LiveSub[];
  /** Prórroga en curso: eventos/cambios/marcador propios, para que un
   * refresco en el 105' reanude la prórroga y no la regenere. */
  extraTimeEvents?: any[];
  extraTimeSubs?: any[];
  extraTimeHomeScore?: number;
  extraTimeAwayScore?: number;
  /** 0-100 energy per player id. */
  stamina: Record<string, number>;
  isExtraTime: boolean;
  matchType: "LEAGUE" | "CUP" | "UCL";
  cupRound?: string;
  handledInjuries: string[];
  /** Live match presentation/controller state. Optional for v3 saves. */
  momentum?: number;
  momentumHistory?: Array<{ minute: number; value: number }>;
  managerEffects?: any;
  narrative?: any[];
  keyMoments?: any[];
  /** Exact timeline already resolved on the pitch. Kept separate from the future pre-simulated timeline. */
  playedEvents?: any[];
  playedCards?: any[];
  playedHighlights?: any[];
  /** Rival live state, persisted so returning from the lineup editor never regenerates a European opponent. */
  opponentXI?: any[];
  opponentBench?: any[];
  opponentFormation?: string;
  opponentPlan?: { minute: number; outId: string; inId: string }[];
  /** Rival substitutions already executed, so resume/fast-forward never repeats them. */
  opponentSubsDone?: any[];
  /** Small tactical bias carried by the live layer into upcoming events. */
  outcomeBias?: number;
  /** Sistema e instante del último cambio, persistidos para reanudar el partido. */
  activeTactics?: any;
  lastTacticChangeMinute?: number;
  /** Coach prompt currently awaiting the manager; preserved when opening Cambios. */
  coachDecision?: any;
  /** Last answered prompt, used to avoid immediate repeat decisions after reload. */
  lastCoachDecision?: { id: string; minute: number; kind?: string } | null;
  scene?: {
    kind: "prelude" | "resolution" | "var" | "penalty_intro";
    moment?: any;
    resolution?: any;
    source?: any;
  } | null;
};

export const LIVE_VERSION = 9;
const KEY = "mc:live-match";

export function saveLive(state: LiveMatchState) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...state, v: LIVE_VERSION }));
  } catch {
    /* ignore quota */
  }
}

function safeArray(value: any): any[] {
  return Array.isArray(value) ? value : [];
}

function safeSlotList(value: any): string[] {
  return safeArray(value)
    .slice(0, 11)
    .map((item: any) => (typeof item === "string" ? item : item?.id ? String(item.id) : ""));
}

function safeIdList(value: any): string[] {
  return safeArray(value)
    .map((item: any) => (typeof item === "string" ? item : item?.id))
    .filter(Boolean)
    .map(String);
}

function sanitizeLoadedLiveState(raw: any): LiveMatchState {
  const result = raw?.result && typeof raw.result === "object" ? { ...raw.result } : {};

  result.events = safeArray(result.events);
  result.cards = safeArray(result.cards);
  result.highlights = safeArray(result.highlights);
  result.substitutions = safeArray(result.substitutions);
  result.injuries = safeArray(result.injuries);
  result.homeLineup = safeArray(result.homeLineup);
  result.awayLineup = safeArray(result.awayLineup);

  if (result.extraTime && typeof result.extraTime === "object") {
    result.extraTime = {
      ...result.extraTime,
      events: safeArray(result.extraTime.events),
      substitutions: safeArray(result.extraTime.substitutions),
    };
  }

  if (result.penalties && typeof result.penalties === "object") {
    result.penalties = {
      ...result.penalties,
      shootout: safeArray(result.penalties.shootout),
    };
  }

  // Preserve empty formation slots (""), otherwise a red card/injury shifts every
  // player to the left after a save/reload. Older snapshots remain compatible.
  const lineup = safeSlotList(raw?.lineup);
  const bench = safeIdList(raw?.bench)
    .filter((id: string) => !lineup.includes(id))
    .slice(0, 12);

  const stamina =
    raw?.stamina && typeof raw.stamina === "object" && !Array.isArray(raw.stamina)
      ? raw.stamina
      : {};

  return {
    ...raw,
    v: Number(raw?.v) || LIVE_VERSION,
    fixtureId: String(raw?.fixtureId ?? ""),
    minute: Math.max(0, Number(raw?.minute) || 0),
    stoppageTime:
      raw?.stoppageTime && typeof raw.stoppageTime === "object"
        ? {
            firstHalf: Math.max(1, Math.min(10, Number(raw.stoppageTime.firstHalf) || 2)),
            secondHalf: Math.max(1, Math.min(10, Number(raw.stoppageTime.secondHalf) || 4)),
            extraFirstHalf: Math.max(1, Math.min(10, Number(raw.stoppageTime.extraFirstHalf) || 1)),
            extraSecondHalf: Math.max(
              1,
              Math.min(10, Number(raw.stoppageTime.extraSecondHalf) || 2),
            ),
          }
        : undefined,
    stoppagePeriod: ["firstHalf", "secondHalf", "extraFirstHalf", "extraSecondHalf"].includes(
      String(raw?.stoppagePeriod),
    )
      ? raw.stoppagePeriod
      : null,
    stoppageElapsed: Math.max(0, Number(raw?.stoppageElapsed) || 0),
    phase: raw?.phase || "playing",
    homeScore: Number(raw?.homeScore) || 0,
    awayScore: Number(raw?.awayScore) || 0,
    result,
    feed: safeArray(raw?.feed),
    cardFeed: safeArray(raw?.cardFeed),
    highlightFeed: safeArray(raw?.highlightFeed),
    lineup,
    bench,
    formation: typeof raw?.formation === "string" ? raw.formation : "Táctica 4-4-2",
    gone: safeIdList(raw?.gone),
    goneSlotIndexes:
      raw?.goneSlotIndexes && typeof raw.goneSlotIndexes === "object" ? raw.goneSlotIndexes : {},
    pendingForcedInjurySlots:
      raw?.pendingForcedInjurySlots && typeof raw.pendingForcedInjurySlots === "object"
        ? raw.pendingForcedInjurySlots
        : {},
    subsUsed: Number(raw?.subsUsed) || 0,
    windowsUsed: Number(raw?.windowsUsed) || 0,
    subs: safeArray(raw?.subs),
    fixtureDate: typeof raw?.fixtureDate === "string" ? raw.fixtureDate : undefined,
    season: typeof raw?.season === "string" ? raw.season : undefined,
    saveId: typeof raw?.saveId === "string" ? raw.saveId : undefined,
    extraTimeEvents: safeArray(raw?.extraTimeEvents),
    extraTimeSubs: safeArray(raw?.extraTimeSubs),
    extraTimeHomeScore: Number(raw?.extraTimeHomeScore) || 0,
    extraTimeAwayScore: Number(raw?.extraTimeAwayScore) || 0,
    stamina,
    isExtraTime: !!raw?.isExtraTime,
    matchType: raw?.matchType === "CUP" ? "CUP" : raw?.matchType === "UCL" ? "UCL" : "LEAGUE",
    cupRound: raw?.cupRound,
    handledInjuries: safeIdList(raw?.handledInjuries),
    momentum: Number.isFinite(Number(raw?.momentum)) ? Number(raw.momentum) : 50,
    momentumHistory: safeArray(raw?.momentumHistory),
    managerEffects:
      raw?.managerEffects && typeof raw.managerEffects === "object"
        ? raw.managerEffects
        : undefined,
    narrative: safeArray(raw?.narrative),
    keyMoments: safeArray(raw?.keyMoments),
    playedEvents: safeArray(raw?.playedEvents),
    playedCards: safeArray(raw?.playedCards),
    playedHighlights: safeArray(raw?.playedHighlights),
    opponentXI: safeArray(raw?.opponentXI),
    opponentBench: safeArray(raw?.opponentBench),
    opponentFormation:
      typeof raw?.opponentFormation === "string" ? raw.opponentFormation : "Táctica 4-4-2",
    opponentPlan: safeArray(raw?.opponentPlan),
    opponentSubsDone: safeArray(raw?.opponentSubsDone),
    outcomeBias: Number.isFinite(Number(raw?.outcomeBias)) ? Number(raw.outcomeBias) : 0,
    activeTactics:
      raw?.activeTactics && typeof raw.activeTactics === "object" ? raw.activeTactics : undefined,
    lastTacticChangeMinute: Number.isFinite(Number(raw?.lastTacticChangeMinute))
      ? Number(raw.lastTacticChangeMinute)
      : -99,
    coachDecision:
      raw?.coachDecision && typeof raw.coachDecision === "object" ? raw.coachDecision : undefined,
    lastCoachDecision:
      raw?.lastCoachDecision && typeof raw.lastCoachDecision === "object"
        ? raw.lastCoachDecision
        : null,
    scene: raw?.scene && typeof raw.scene === "object" ? raw.scene : null,
  } as LiveMatchState;
}

export function loadLive(fixtureId?: string): LiveMatchState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as any;
    if (
      parsed?.v !== LIVE_VERSION &&
      parsed?.v !== 8 &&
      parsed?.v !== 5 &&
      parsed?.v !== 4 &&
      parsed?.v !== 3
    )
      return null;
    if (fixtureId && parsed.fixtureId !== fixtureId) return null;
    return sanitizeLoadedLiveState(parsed);
  } catch {
    return null;
  }
}

export function clearLive() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------- entrada a /match

/**
 * ¿El resultado ya es oficial? `liveCommitted` lo pone el commit final de
 * la crónica (y la prórroga/tanda); `liveStatsCommitted`, el registro de
 * goles/asistencias/rendimiento al cerrar. Un fixture así nunca se rejuega:
 * al entrar se va al final, refresque o no.
 */
export function isLiveResultCommitted(result: any): boolean {
  return Boolean(result && (result.liveCommitted === true || result.liveStatsCommitted === true));
}

export type LiveEntryAction = "resume" | "done" | "preview";

/**
 * Qué hacer al entrar en /match (refresco incluido, donde el estado del
 * router es el de temporada y NO trae resumeLive: eso solo lo pasa la
 * vuelta de Cambios).
 *
 * - Snapshot vivo del mismo fixture (misma temporada/fecha si constan):
 *   reanudar en su minuto, con sus cambios. También en prórroga, aunque el
 *   resultado de los 90' ya esté confirmado.
 * - Sin snapshot pero fixture ya confirmado: ir al final, sin rejugar
 *   (rejugar sumaba goles/asistencias otra vez).
 * - En cualquier otro caso: previo normal.
 *
 * Snapshot + confirmado con el reloj regular ya acabado (cierre entre
 * confirmar y borrar el snapshot) es final, no reanudación.
 */
export function liveEntryAction(input: {
  snapshot: Pick<
    LiveMatchState,
    "fixtureId" | "minute" | "phase" | "isExtraTime" | "fixtureDate" | "season" | "saveId"
  > | null;
  fixtureId?: string;
  fixture?: { id?: string; date?: string; result?: any } | null;
  season?: string;
  saveId?: string;
}): LiveEntryAction {
  const { snapshot, fixtureId, fixture, season, saveId } = input;
  const committed = isLiveResultCommitted(fixture?.result);
  const snapshotMatches =
    Boolean(snapshot) &&
    (!fixtureId || snapshot!.fixtureId === fixtureId) &&
    (!snapshot!.saveId || !saveId || snapshot!.saveId === saveId) &&
    (!snapshot!.season || !season || snapshot!.season === season) &&
    (!snapshot!.fixtureDate || !fixture?.date || snapshot!.fixtureDate === fixture.date) &&
    // Sin fixture en la partida no hay partido que reanudar.
    Boolean(fixture);
  if (snapshotMatches) {
    const inExtraTime = Boolean(snapshot!.isExtraTime) || String(snapshot!.phase).startsWith("et_");
    if (committed && !inExtraTime && Number(snapshot!.minute) >= 90) return "done";
    return "resume";
  }
  if (committed && fixtureId) return "done";
  return "preview";
}

// ---------------------------------------------------------------- subs rules

/** 5 substitutions in 3 windows; extra time grants one more of each. */
export function subLimits(isExtraTime: boolean) {
  return {
    maxSubs: isExtraTime ? 6 : 5,
    maxWindows: isExtraTime ? 4 : 3,
  };
}

/** Half-time (and the extra-time breaks) do not consume a window. */
export function isFreeWindow(phase: LivePhase) {
  return phase === "halftime" || phase === "et_break" || phase === "et_halftime";
}

export type SubCheck = { ok: boolean; reason?: string };

export function canSubstitute(
  state: Pick<LiveMatchState, "subsUsed" | "windowsUsed" | "isExtraTime" | "phase">,
  count = 1,
): SubCheck {
  const { maxSubs, maxWindows } = subLimits(state.isExtraTime);
  if (state.subsUsed + count > maxSubs) {
    return { ok: false, reason: `Sin cambios disponibles (${state.subsUsed}/${maxSubs})` };
  }
  if (!isFreeWindow(state.phase) && state.windowsUsed >= maxWindows) {
    return {
      ok: false,
      reason: `Sin ventanas de cambio disponibles (${state.windowsUsed}/${maxWindows})`,
    };
  }
  return { ok: true };
}

// ------------------------------------------------------------------ stamina

export const STAMINA_START = 100;

function baseDrain(position: string): number {
  const p = (position || "").toUpperCase();
  // Calibrated so a full 90' at medium pressure costs roughly 25-35 energy
  // instead of draining a player almost completely.
  if (["GK", "POR"].includes(p)) return 0.08;
  if (["CB", "DFC", "RB", "LB", "LD", "LI", "DEF"].includes(p)) return 0.27;
  if (["CDM", "MCD", "CM", "MC", "CAM", "MCO", "RM", "LM", "MD", "MI", "MID"].includes(p))
    return 0.38;
  return 0.32;
}

/**
 * Energy lost in one minute. `staminaMult` comes from `tacticsModifiers()` so
 * the play style / pressure / defensive line chosen in the tactics screen has
 * a direct impact on how quickly the team tires.
 */
export function drainPerMinute(
  position: string,
  pressure: "low" | "medium" | "high",
  staminaMult = 1,
): number {
  const mult = pressure === "high" ? 1.12 : pressure === "low" ? 0.9 : 1;
  return baseDrain(position) * mult * staminaMult;
}

/**
 * Ajuste de media efectiva por energía (<= 0), acotado y aditivo.
 *
 * Antes era un multiplicador sobre la media entera: un once a 81 de
 * energía (semana europea normal) rendía como -4,6 de media y su xG
 * caía de 1,51 a 1,12 mientras el rival subía de 1,17 a 1,56,
 * eclipsando moral/forma (±1,6), clima y presión; a 62 era -13 de
 * media. Ahora la energía es un delta de magnitud creíble, igual para
 * una estrella que para un jugador de rol: 0 desde 90, -0,31 a 81,
 * -0,74 a 70, -1,09 a 62 (tercer partido sin rotar: se nota y compensa
 * rotar) y tope -3,0 con el jugador exhausto. Solo afecta a quien
 * tiene energía guardada (equipo del usuario); la CPU sigue a 100,
 * sin fatiga nueva.
 */
export function staminaRatingDelta(stamina: number): number {
  const e = Math.max(0, Math.min(100, Number(stamina) || 0));
  const deficit = Math.max(0, 90 - e);
  if (deficit === 0) return 0;
  return -Math.min(3, 0.032 * deficit + 0.00025 * deficit * deficit);
}

/** Effective rating penalty caused by fatigue (0 when fresh). */
export function fatiguePenalty(stamina: number): number {
  return -staminaRatingDelta(stamina);
}

/**
 * Multiplicador equivalente para una media de referencia de 80, solo
 * para llamadores que aún piensan en multiplicadores. El motor usa
 * `staminaRatingDelta` (aditivo), nunca multiplica la media entera.
 */
export function staminaPerformanceMultiplier(stamina: number): number {
  return 1 + staminaRatingDelta(stamina) / 80;
}

/** Recuperación determinista diaria: cada día de descanso suma exactamente 5 de energía, con tope en 100. */
export function recoverStamina(stamina: number, days: number): number {
  let value = Math.max(0, Math.min(100, Number(stamina) || 0));
  const safeDays = Math.max(0, Math.floor(Number(days) || 0));

  for (let i = 0; i < safeDays && value < 100; i++) {
    value = Math.min(100, value + 5);
  }

  return Math.round(value);
}

export function fatigueInjuryRisk(stamina: number): number {
  if (stamina >= 65) return 1;
  if (stamina >= 45) return 1.4;
  if (stamina >= 30) return 2;
  return 2.8;
}

export function staminaTone(stamina: number): "ok" | "warn" | "danger" {
  if (stamina >= 65) return "ok";
  if (stamina >= 40) return "warn";
  return "danger";
}
