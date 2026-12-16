/**
 * Vida del club sin despido ni cambio de club: confianza informativa de
 * la directiva, ánimo de la afición, prensa interactiva y entrenamiento
 * semanal. El entrenador permanece siempre en el club elegido al crear
 * la carrera; para dirigir otro hay que empezar una partida nueva.
 * Núcleo puro y determinista, sin store ni React.
 */

export type TrainingFocus = "fisico" | "tecnico" | "tactico" | "descanso";
export type PressTone = "ambicioso" | "protector" | "prudente" | "autocritico";
export type PressContext = "racha" | "derrota" | "empate" | "victoria";

export interface ClubLifeHistoryEntry {
  date: string;
  /** Variación de confianza aplicada (puede ser 0 en notas). */
  delta: number;
  /** Confianza resultante tras el apunte. */
  confidence: number;
  reason: string;
}

export interface PressOption {
  tone: PressTone;
  label: string;
  /** Pista cualitativa de efectos; los números exactos se ven al responder. */
  hint: string;
}

export interface PressQuestion {
  id: string;
  date: string;
  expiresDate: string;
  context: PressContext;
  question: string;
  options: PressOption[];
}

export interface PressAnswerResult {
  date: string;
  tone: PressTone;
  moraleDelta: number;
  confidenceDelta: number;
  fanDelta: number;
  text: string;
}

export interface TrainingState {
  focus: TrainingFocus;
  /** Semana (lunes ISO) en la que se aplicó por última vez. */
  lastAppliedWeek: string | null;
  lastAppliedFocus: TrainingFocus | null;
  /** Semanas seguidas aplicando el mismo enfoque. */
  streak: number;
  lastSummary: string | null;
  lastAppliedDate: string | null;
}

export interface ClubLifeState {
  version: 2;
  teamId: string;
  season: string;
  confidence: number;
  fanMood: number;
  /** Partidos evaluados en el club de esta carrera. */
  matchesAtClub: number;
  /** Claves temporada:fuente:fixture ya evaluadas (acotado). */
  evaluatedFixtureKeys: string[];
  /** Últimos resultados evaluados: "V" | "E" | "D" (máx. 5). */
  recentResults: string[];
  history: ClubLifeHistoryEntry[];
  /** Reputación del entrenador 0-100 dentro de esta carrera. */
  reputation: number;
  joinedAt: string | null;
  pressPending: PressQuestion | null;
  pressLastAnsweredDate: string | null;
  pressLastTone: PressTone | null;
  pressToneStreak: number;
  pressLastResult: PressAnswerResult | null;
  training: TrainingState;
}

export const CLUB_LIFE_CONFIG = {
  startConfidence: 60,
  startFanMood: 55,
  startReputation: 50,
  maxMatchDelta: 9,
  pressCooldownDays: 6,
  pressExpiryDays: 5,
  historyCap: 40,
  evaluatedCap: 220,
  /** Techo de OVR ganado entrenando, por jugador y temporada. */
  trainingSeasonOvrCap: 0.6,
} as const;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const round1 = (value: number) => Math.round(value * 10) / 10;

export function addDaysIso(date: string, days: number): string {
  const base = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(base)) return date;
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetweenIso(later: string, earlier: string): number {
  const a = Date.parse(`${later}T00:00:00Z`);
  const b = Date.parse(`${earlier}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.POSITIVE_INFINITY;
  return Math.round((a - b) / 86_400_000);
}

/** Lunes de la semana de una fecha ISO (clave semanal de entrenamiento). */
export function weekKeyOf(date: string): string {
  const base = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(base)) return date;
  const day = new Date(base).getUTCDay(); // 0 domingo
  const offset = day === 0 ? -6 : 1 - day;
  return addDaysIso(date, offset);
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createClubLife(args: {
  teamId: string;
  season: string;
  date?: string;
  reputation?: number;
  confidence?: number;
  fanMood?: number;
}): ClubLifeState {
  const reputation = clamp(Math.round(args.reputation ?? CLUB_LIFE_CONFIG.startReputation), 0, 100);
  return {
    version: 2,
    teamId: args.teamId,
    season: args.season,
    confidence: clamp(Math.round(args.confidence ?? CLUB_LIFE_CONFIG.startConfidence), 0, 100),
    fanMood: clamp(Math.round(args.fanMood ?? CLUB_LIFE_CONFIG.startFanMood), 0, 100),
    matchesAtClub: 0,
    evaluatedFixtureKeys: [],
    recentResults: [],
    history: [],
    reputation,
    joinedAt: args.date ?? null,
    pressPending: null,
    pressLastAnsweredDate: null,
    pressLastTone: null,
    pressToneStreak: 0,
    pressLastResult: null,
    training: {
      focus: "tactico",
      lastAppliedWeek: null,
      lastAppliedFocus: null,
      streak: 0,
      lastSummary: null,
      lastAppliedDate: null,
    },
  };
}

/**
 * Normaliza el estado guardado. Saves antiguos con ultimátum, despido u
 * ofertas se migran al mismo club y sin esos campos: nadie queda
 * despedido retroactivamente ni puede cambiar de club.
 */
export function normalizeClubLife(
  raw: unknown,
  args: { teamId: string; season: string; date?: string },
): ClubLifeState {
  const fresh = createClubLife(args);
  if (!raw || typeof raw !== "object") return fresh;
  const source = raw as Partial<ClubLifeState> & Record<string, unknown>;
  const reputation = clamp(
    Math.round(Number(source.reputation) || CLUB_LIFE_CONFIG.startReputation),
    0,
    100,
  );
  if (source.teamId !== args.teamId) {
    return { ...fresh, reputation };
  }
  const training = (source.training ?? {}) as Partial<TrainingState>;
  const focus: TrainingFocus = ["fisico", "tecnico", "tactico", "descanso"].includes(
    String(training.focus),
  )
    ? (training.focus as TrainingFocus)
    : "tactico";
  return {
    ...fresh,
    teamId: typeof source.teamId === "string" && source.teamId ? source.teamId : args.teamId,
    season: typeof source.season === "string" && source.season ? source.season : args.season,
    confidence: clamp(
      Math.round(
        Number.isFinite(Number(source.confidence)) ? Number(source.confidence) : fresh.confidence,
      ),
      0,
      100,
    ),
    fanMood: clamp(
      Math.round(Number.isFinite(Number(source.fanMood)) ? Number(source.fanMood) : fresh.fanMood),
      0,
      100,
    ),
    matchesAtClub: Math.max(0, Math.round(Number(source.matchesAtClub) || 0)),
    evaluatedFixtureKeys: Array.isArray(source.evaluatedFixtureKeys)
      ? source.evaluatedFixtureKeys
          .filter((k) => typeof k === "string")
          .slice(-CLUB_LIFE_CONFIG.evaluatedCap)
      : [],
    recentResults: Array.isArray(source.recentResults)
      ? source.recentResults.filter((r) => ["V", "E", "D"].includes(String(r))).slice(-5)
      : [],
    history: Array.isArray(source.history)
      ? source.history
          .filter(
            (h) =>
              h &&
              typeof h === "object" &&
              typeof (h as ClubLifeHistoryEntry).reason === "string" &&
              !/desped|ultimátum|ultimatum|oferta de|buscando club/i.test(
                (h as ClubLifeHistoryEntry).reason,
              ),
          )
          .slice(-CLUB_LIFE_CONFIG.historyCap)
      : [],
    reputation,
    joinedAt: typeof source.joinedAt === "string" ? source.joinedAt : fresh.joinedAt,
    pressPending:
      source.pressPending &&
      typeof source.pressPending === "object" &&
      Array.isArray(source.pressPending.options) &&
      ["racha", "derrota", "empate", "victoria"].includes(String(source.pressPending.context))
        ? source.pressPending
        : null,
    pressLastAnsweredDate:
      typeof source.pressLastAnsweredDate === "string" ? source.pressLastAnsweredDate : null,
    pressLastTone: (["ambicioso", "protector", "prudente", "autocritico"].includes(
      String(source.pressLastTone),
    )
      ? source.pressLastTone
      : null) as PressTone | null,
    pressToneStreak: Math.max(0, Math.round(Number(source.pressToneStreak) || 0)),
    pressLastResult:
      source.pressLastResult && typeof source.pressLastResult === "object"
        ? source.pressLastResult
        : null,
    training: {
      focus,
      lastAppliedWeek:
        typeof training.lastAppliedWeek === "string" ? training.lastAppliedWeek : null,
      lastAppliedFocus: (["fisico", "tecnico", "tactico", "descanso"].includes(
        String(training.lastAppliedFocus),
      )
        ? training.lastAppliedFocus
        : null) as TrainingFocus | null,
      streak: Math.max(0, Math.round(Number(training.streak) || 0)),
      lastSummary: typeof training.lastSummary === "string" ? training.lastSummary : null,
      lastAppliedDate:
        typeof training.lastAppliedDate === "string" ? training.lastAppliedDate : null,
    },
  };
}

export function confidenceLabel(confidence: number): string {
  if (confidence >= 80) return "Alta";
  if (confidence >= 55) return "Media";
  if (confidence >= 35) return "Baja";
  return "Muy baja";
}

function pushHistory(
  state: ClubLifeState,
  date: string,
  delta: number,
  reason: string,
): ClubLifeState {
  const entry: ClubLifeHistoryEntry = {
    date,
    delta: round1(delta),
    confidence: state.confidence,
    reason,
  };
  return {
    ...state,
    history: [...state.history, entry].slice(-CLUB_LIFE_CONFIG.historyCap),
  };
}

export interface MatchEvaluationInput {
  /** Clave única del partido (temporada:fuente:id). */
  key: string;
  date: string;
  opponentName: string;
  goalsFor: number;
  goalsAgainst: number;
  myRating: number;
  opponentRating: number;
  /** Peso de la competición: liga 1, copa 0.8, continental 1.2. */
  competitionWeight: number;
  competitionLabel: string;
  /**
   * Cumplimiento deportivo de objetivos 0-100 o null si aún no se
   * puede valorar. Solo mueve la confianza informativa.
   */
  objectiveScore: number | null;
}

export interface ClubLifeEvent {
  kind: "temporada";
  date: string;
  message: string;
}

/**
 * Evalúa un partido del usuario y mueve la confianza con motivos
 * legibles. Idempotente por clave de partido. Devuelve el nuevo estado
 * y los eventos que merecen aviso en el buzón.
 */
export function evaluateMatch(
  state: ClubLifeState,
  input: MatchEvaluationInput,
): { state: ClubLifeState; events: ClubLifeEvent[]; evaluated: boolean } {
  if (state.evaluatedFixtureKeys.includes(input.key)) {
    return { state, events: [], evaluated: false };
  }
  const events: ClubLifeEvent[] = [];
  const diff = input.myRating - input.opponentRating;
  const result =
    input.goalsFor > input.goalsAgainst ? "V" : input.goalsFor === input.goalsAgainst ? "E" : "D";
  const goalDiff = input.goalsFor - input.goalsAgainst;

  // Resultado frente a lo esperado según el nivel del rival.
  let resultDelta: number;
  if (result === "V") resultDelta = clamp(4 - diff * 0.15, 1.5, 7);
  else if (result === "E") resultDelta = clamp(0.5 - diff * 0.2, -3, 3);
  else resultDelta = clamp(-4 - diff * 0.15, -7, -1.5);
  const marginDelta = clamp((Math.abs(goalDiff) - 1) * 0.5, 0, 1.5) * Math.sign(goalDiff);
  resultDelta = (resultDelta + marginDelta) * input.competitionWeight;

  // Objetivos deportivos: tirón suave hacia el cumplimiento esperado.
  let objectiveDelta = 0;
  if (input.objectiveScore !== null && Number.isFinite(input.objectiveScore)) {
    objectiveDelta = clamp(Math.round((input.objectiveScore - state.confidence) * 0.05), -2, 2);
  }

  const recent = [...state.recentResults, result].slice(-5);
  const lastThree = recent.slice(-3);
  let streakDelta = 0;
  if (lastThree.length === 3 && lastThree.every((r) => r === "V")) streakDelta = 1;
  else if (lastThree.length === 3 && lastThree.every((r) => r === "D")) streakDelta = -1.5;

  let fanDeltaComponent = 0;
  if (state.fanMood >= 80) fanDeltaComponent = 0.5;
  else if (state.fanMood <= 25) fanDeltaComponent = -0.5;

  const total = clamp(
    Math.round(resultDelta + objectiveDelta + streakDelta + fanDeltaComponent),
    -CLUB_LIFE_CONFIG.maxMatchDelta,
    CLUB_LIFE_CONFIG.maxMatchDelta,
  );

  const rivalText =
    diff >= 5
      ? "rival claramente inferior"
      : diff <= -5
        ? "rival de mayor nivel"
        : "rival de nivel similar";
  const resultText =
    result === "V"
      ? `Victoria ${input.goalsFor}-${input.goalsAgainst} ante ${input.opponentName}`
      : result === "E"
        ? `Empate ${input.goalsFor}-${input.goalsAgainst} ante ${input.opponentName}`
        : `Derrota ${input.goalsFor}-${input.goalsAgainst} ante ${input.opponentName}`;
  const parts = [`${resultText} (${input.competitionLabel}, ${rivalText})`];
  if (objectiveDelta !== 0) {
    parts.push(
      objectiveDelta > 0
        ? "los objetivos van en la buena dirección"
        : "los objetivos se están alejando",
    );
  }
  if (streakDelta > 0) parts.push("racha de victorias");
  if (streakDelta < 0) parts.push("racha de derrotas");
  if (fanDeltaComponent > 0) parts.push("la afición empuja");
  if (fanDeltaComponent < 0) parts.push("ambiente frío en la grada");

  const confidence = clamp(state.confidence + total, 0, 100);
  const fanChange = result === "V" ? 3 : result === "E" ? 0 : -3;
  let next: ClubLifeState = {
    ...state,
    confidence,
    fanMood: clamp(
      state.fanMood + fanChange + (Math.abs(goalDiff) >= 3 ? Math.sign(goalDiff) * 2 : 0),
      0,
      100,
    ),
    matchesAtClub: state.matchesAtClub + 1,
    recentResults: recent,
    evaluatedFixtureKeys: [...state.evaluatedFixtureKeys, input.key].slice(
      -CLUB_LIFE_CONFIG.evaluatedCap,
    ),
    // La reputación sigue a la confianza con inercia: ni un partido te
    // hace leyenda ni uno te hunde para siempre.
    reputation: clamp(
      Math.round(state.reputation + (confidence - state.reputation) * 0.03),
      0,
      100,
    ),
  };
  next = pushHistory(
    next,
    input.date,
    total,
    `${parts.join("; ")} (${total >= 0 ? "+" : ""}${total}).`,
  );

  return { state: next, events, evaluated: true };
}

/** Cambio de temporada: la confianza se acerca a un punto neutro. */
export function rolloverClubLifeSeason(
  state: ClubLifeState,
  season: string,
  date: string,
): { state: ClubLifeState; events: ClubLifeEvent[] } {
  if (state.season === season) return { state, events: [] };
  const confidence = clamp(Math.round(60 + (state.confidence - 60) * 0.5), 0, 100);
  let next: ClubLifeState = {
    ...state,
    season,
    confidence,
    fanMood: clamp(Math.round(55 + (state.fanMood - 55) * 0.5), 0, 100),
    evaluatedFixtureKeys: [],
    recentResults: [],
    pressPending: null,
  };
  next = pushHistory(
    next,
    date,
    confidence - state.confidence,
    `Nueva temporada: la directiva renueva su confianza hasta ${confidence}/100 y fija nuevos objetivos.`,
  );
  return {
    state: next,
    events: [
      {
        kind: "temporada",
        date,
        message: `Nueva temporada: la directiva arranca con una confianza de ${confidence}/100 y nuevos objetivos deportivos.`,
      },
    ],
  };
}

/** Caducidad de preguntas de prensa (sin castigo silencioso). */
export function expireClubLifeItems(state: ClubLifeState, date: string): ClubLifeState {
  return state.pressPending && state.pressPending.expiresDate < date
    ? { ...state, pressPending: null }
    : state;
}

// ---------------------------------------------------------------------------
// Prensa interactiva
// ---------------------------------------------------------------------------

const PRESS_QUESTIONS: Record<PressContext, readonly string[]> = {
  racha: [
    "El equipo encadena victorias y la afición sueña en grande. ¿Hasta dónde puede llegar este grupo?",
    "Racha impecable y el vestuario parece lanzado. ¿Se atreve a hablar de objetivos mayores?",
  ],
  victoria: [
    "Victoria importante. ¿Qué es lo que más le ha gustado de su equipo hoy?",
    "Tres puntos que saben bien. ¿Es este el nivel que quiere ver cada semana?",
  ],
  empate: [
    "Empate que deja sensaciones encontradas. ¿Punto ganado o dos perdidos?",
    "El equipo no pasó del empate. ¿Qué le faltó para llevarse el partido?",
  ],
  derrota: [
    "Derrota dura. ¿Qué explicación le da a la afición tras lo visto hoy?",
    "El equipo volvió a caer. ¿Siente que el vestuario sigue creyendo en el plan?",
  ],
};

const PRESS_OPTIONS: Record<PressContext, readonly PressOption[]> = {
  racha: [
    {
      tone: "ambicioso",
      label: "«Vamos a por todo, sin miedo a nadie.»",
      hint: "Enciende a la afición; la directiva tomará nota de tus palabras.",
    },
    {
      tone: "prudente",
      label: "«Partido a partido; aún no hemos ganado nada.»",
      hint: "Gusta en el despacho, enfría un poco la euforia.",
    },
    {
      tone: "protector",
      label: "«El mérito es de los jugadores, yo solo acompaño.»",
      hint: "Refuerza al vestuario.",
    },
  ],
  victoria: [
    {
      tone: "protector",
      label: "«Los jugadores lo han bordado; es su victoria.»",
      hint: "Refuerza al vestuario.",
    },
    {
      tone: "ambicioso",
      label: "«Esto es solo el principio de lo que viene.»",
      hint: "Enciende a la afición.",
    },
    {
      tone: "prudente",
      label: "«Contento, pero hay mucho que corregir todavía.»",
      hint: "Gusta en el despacho.",
    },
  ],
  empate: [
    {
      tone: "autocritico",
      label: "«Nos faltó ambición y es responsabilidad mía.»",
      hint: "La directiva valora la autocrítica; el vestuario puede resentirse.",
    },
    {
      tone: "protector",
      label: "«El grupo lo dio todo; no les puedo pedir más.»",
      hint: "Refuerza al vestuario; parte de la afición querría más exigencia.",
    },
    {
      tone: "prudente",
      label: "«Un punto que sumará al final; seguimos trabajando.»",
      hint: "Respuesta segura, sin grandes efectos.",
    },
  ],
  derrota: [
    {
      tone: "protector",
      label: "«No voy a señalar a nadie: perdemos todos juntos.»",
      hint: "Protege al vestuario; la grada puede pedir más dureza.",
    },
    {
      tone: "autocritico",
      label: "«El planteamiento fue mío y no funcionó. Lo asumo.»",
      hint: "La directiva y la afición valoran que des la cara.",
    },
    {
      tone: "ambicioso",
      label: "«Que nadie nos dé por muertos: vamos a responder.»",
      hint: "Arenga a la afición; si no hay respuesta en el campo, pesará.",
    },
  ],
};

/**
 * Efectos por contexto y tono (moral plantilla, confianza, afición).
 * Ningún tono domina en todos los contextos: cada respuesta gana algo
 * y cede algo, y repetir tono pierde fuerza (fatiga de prensa).
 */
const PRESS_EFFECTS: Record<
  PressContext,
  Partial<Record<PressTone, { morale: number; confidence: number; fan: number }>>
> = {
  racha: {
    ambicioso: { morale: 1, confidence: 0, fan: 4 },
    prudente: { morale: 0, confidence: 2, fan: -1 },
    protector: { morale: 3, confidence: 1, fan: 1 },
  },
  victoria: {
    protector: { morale: 3, confidence: 1, fan: 1 },
    ambicioso: { morale: 1, confidence: 0, fan: 3 },
    prudente: { morale: -1, confidence: 2, fan: 0 },
  },
  empate: {
    autocritico: { morale: -1, confidence: 2, fan: 1 },
    protector: { morale: 2, confidence: -1, fan: -1 },
    prudente: { morale: 0, confidence: 1, fan: 0 },
  },
  derrota: {
    protector: { morale: 3, confidence: -1, fan: -2 },
    autocritico: { morale: -2, confidence: 2, fan: 2 },
    ambicioso: { morale: 1, confidence: -1, fan: 3 },
  },
};

export function pressContextFor(state: ClubLifeState): PressContext {
  const recent = state.recentResults;
  const last = recent[recent.length - 1];
  const lastThree = recent.slice(-3);
  if (lastThree.length === 3 && lastThree.every((r) => r === "V")) return "racha";
  if (last === "V") return "victoria";
  if (last === "D") return "derrota";
  return "empate";
}

/**
 * Genera una pregunta de prensa si toca: tras un partido reciente, sin
 * pregunta pendiente y respetando el enfriamiento. Determinista por
 * fecha/club (no todas las semanas hay rueda de prensa).
 */
export function maybeGeneratePressQuestion(
  state: ClubLifeState,
  args: { date: string; lastMatchDate: string | null },
): ClubLifeState {
  if (state.pressPending) return state;
  if (!args.lastMatchDate) return state;
  if (daysBetweenIso(args.date, args.lastMatchDate) > 3) return state;
  if (
    state.pressLastAnsweredDate &&
    daysBetweenIso(args.date, state.pressLastAnsweredDate) < CLUB_LIFE_CONFIG.pressCooldownDays
  ) {
    return state;
  }
  const context = pressContextFor(state);
  // No todas las semanas hay rueda de prensa: ~60% de veces.
  if (hashSeed(`prensa:${state.teamId}:${args.lastMatchDate}`) % 100 >= 60) {
    return state;
  }
  const variants = PRESS_QUESTIONS[context];
  const question =
    variants[hashSeed(`prensa-q:${state.teamId}:${args.lastMatchDate}`) % variants.length];
  return {
    ...state,
    pressPending: {
      id: `prensa-${args.lastMatchDate}-${state.teamId}`,
      date: args.date,
      expiresDate: addDaysIso(args.date, CLUB_LIFE_CONFIG.pressExpiryDays),
      context,
      question,
      options: PRESS_OPTIONS[context].map((option) => ({ ...option })),
    },
  };
}

export function answerPressQuestion(
  state: ClubLifeState,
  tone: PressTone,
  date: string,
): { state: ClubLifeState; result: PressAnswerResult | null } {
  const pending = state.pressPending;
  if (!pending || !pending.options.some((o) => o.tone === tone)) {
    return { state, result: null };
  }
  const base = PRESS_EFFECTS[pending.context][tone] ?? { morale: 0, confidence: 0, fan: 0 };
  // Fatiga de prensa: repetir el mismo tono seguidas veces pierde
  // efecto (la segunda vez a la mitad, la tercera casi nada).
  const streak = state.pressLastTone === tone ? state.pressToneStreak + 1 : 1;
  const multiplier = streak === 1 ? 1 : streak === 2 ? 0.5 : 0.25;
  const scale = (value: number) => clamp(Math.round(value * multiplier), -4, 4);
  const result: PressAnswerResult = {
    date,
    tone,
    moraleDelta: scale(base.morale),
    confidenceDelta: scale(base.confidence),
    fanDelta: scale(base.fan),
    text:
      multiplier < 1
        ? "La prensa ya conoce ese discurso: el efecto de tus palabras se diluye."
        : "Tus palabras tienen eco en el vestuario, el despacho y la grada.",
  };
  let next: ClubLifeState = {
    ...state,
    confidence: clamp(state.confidence + result.confidenceDelta, 0, 100),
    fanMood: clamp(state.fanMood + result.fanDelta, 0, 100),
    pressPending: null,
    pressLastAnsweredDate: date,
    pressLastTone: tone,
    pressToneStreak: streak,
    pressLastResult: result,
  };
  if (result.confidenceDelta !== 0) {
    next = pushHistory(
      next,
      date,
      result.confidenceDelta,
      `Rueda de prensa: tu respuesta ${result.confidenceDelta > 0 ? "gusta" : "no gusta"} en el despacho (${result.confidenceDelta > 0 ? "+" : ""}${result.confidenceDelta}).`,
    );
  }
  return { state: next, result };
}

// ---------------------------------------------------------------------------
// Entrenamientos semanales
// ---------------------------------------------------------------------------

export const TRAINING_FOCUS_INFO: Record<TrainingFocus, { label: string; description: string }> = {
  fisico: {
    label: "Físico",
    description: "Carga alta: los jóvenes progresan más, pero la plantilla gasta energía y moral.",
  },
  tecnico: {
    label: "Técnico",
    description: "Trabajo con balón: progresión suave para la plantilla con un coste físico menor.",
  },
  tactico: {
    label: "Táctico",
    description:
      "Pizarra y automatismos: sube la moral y la directiva valora el trabajo, sin progresión extra.",
  },
  descanso: {
    label: "Descanso",
    description: "Recuperación: energía y moral arriba; repetirlo demasiado quita ritmo.",
  },
};

export interface TrainingEffect {
  focus: TrainingFocus;
  weekKey: string;
  /** Multiplicador por repetición (1, 0.6, 0.35, 0.15). */
  effectiveness: number;
  streak: number;
  /** Energía aplicada a cada jugador (coste entero, sin descuento). */
  energyDelta: number;
  /** Moral aplicada a cada jugador. */
  moraleDelta: number;
  /** Progresión OVR base por jugador antes de edad/techo de temporada. */
  ovrBoost: number;
  /** Variación de confianza de la directiva. */
  confidenceDelta: number;
  summary: string;
}

/**
 * Calcula el efecto de la semana si aún no se aplicó. El beneficio se
 * reduce al repetir enfoque en semanas consecutivas; el coste no.
 */
export function trainingEffectForWeek(state: ClubLifeState, date: string): TrainingEffect | null {
  const weekKey = weekKeyOf(date);
  if (state.training.lastAppliedWeek === weekKey) return null;
  const focus = state.training.focus;
  const previousWeek = addDaysIso(weekKey, -7);
  const streak =
    state.training.lastAppliedWeek === previousWeek && state.training.lastAppliedFocus === focus
      ? state.training.streak + 1
      : 1;
  const effectiveness = streak === 1 ? 1 : streak === 2 ? 0.6 : streak === 3 ? 0.35 : 0.15;

  let energyDelta = 0;
  let moraleDelta = 0;
  let ovrBoost = 0;
  let confidenceDelta = 0;
  switch (focus) {
    case "fisico":
      energyDelta = -7;
      moraleDelta = -1;
      ovrBoost = 0.03 * effectiveness;
      break;
    case "tecnico":
      energyDelta = -3;
      moraleDelta = 0;
      ovrBoost = 0.02 * effectiveness;
      break;
    case "tactico":
      energyDelta = -2;
      moraleDelta = Math.round(2 * effectiveness);
      confidenceDelta = effectiveness >= 0.6 ? 1 : 0;
      break;
    case "descanso":
      energyDelta = Math.round(10 * effectiveness) + 2;
      moraleDelta = Math.round(2 * effectiveness);
      // Demasiado descanso seguido quita ritmo competitivo.
      ovrBoost = streak >= 3 ? -0.01 : 0;
      break;
  }
  const info = TRAINING_FOCUS_INFO[focus];
  const streakText =
    streak > 1 ? ` Semana ${streak} seguida con el mismo enfoque: el beneficio se reduce.` : "";
  return {
    focus,
    weekKey,
    effectiveness,
    streak,
    energyDelta,
    moraleDelta,
    ovrBoost: round1(ovrBoost * 100) / 100,
    confidenceDelta,
    summary: `Entrenamiento ${info.label.toLowerCase()} aplicado a la plantilla.${streakText}`,
  };
}

export function markTrainingApplied(
  state: ClubLifeState,
  effect: TrainingEffect,
  date: string,
): ClubLifeState {
  let next: ClubLifeState = {
    ...state,
    confidence: clamp(state.confidence + effect.confidenceDelta, 0, 100),
    training: {
      ...state.training,
      lastAppliedWeek: effect.weekKey,
      lastAppliedFocus: effect.focus,
      streak: effect.streak,
      lastSummary: effect.summary,
      lastAppliedDate: date,
    },
  };
  if (effect.confidenceDelta !== 0) {
    next = pushHistory(
      next,
      date,
      effect.confidenceDelta,
      `La directiva valora el trabajo táctico de la semana (+${effect.confidenceDelta}).`,
    );
  }
  return next;
}

export function setTrainingFocus(state: ClubLifeState, focus: TrainingFocus): ClubLifeState {
  if (state.training.focus === focus) return state;
  return { ...state, training: { ...state.training, focus } };
}

/**
 * Progresión real de un jugador por el entrenamiento de la semana:
 * solo si está por debajo de su potencial, más efecto en jóvenes y
 * con techo acumulado por temporada.
 */
export function trainingOvrBoostForPlayer(args: {
  effect: TrainingEffect;
  age: number;
  currentOvr: number;
  potentialOvr: number;
  seasonBoostSoFar: number;
}): number {
  const { effect } = args;
  if (effect.ovrBoost <= 0) {
    // El descanso repetido puede quitar una pizca de ritmo, sin bajar
    // del nivel ya ganado entrenando esta temporada.
    return Math.max(effect.ovrBoost, -Math.max(0, args.seasonBoostSoFar));
  }
  if (args.currentOvr >= args.potentialOvr) return 0;
  const ageFactor = args.age <= 23 ? 1 : args.age <= 27 ? 0.7 : args.age <= 30 ? 0.4 : 0.15;
  const room = Math.max(0, CLUB_LIFE_CONFIG.trainingSeasonOvrCap - args.seasonBoostSoFar);
  const potentialRoom = Math.max(0, args.potentialOvr - args.currentOvr);
  return Math.min(effect.ovrBoost * ageFactor, room, potentialRoom);
}
