/**
 * Motor puro de jugadas del momento (plan «Partidos bonitos e interactivos»).
 *
 * Cada minuto de partido genera UNA jugada visible (`MatchPlay`): dónde está
 * el balón, cuánto peligro lleva y una frase corta en palabras (sin flechas).
 * La orden del banquillo modula las probabilidades con efecto visible y el
 * rival reacciona al marcador, pero todo está acotado para no romper el
 * realismo: atacar genera más ocasiones propias Y más contras que defender,
 * y defender reduce ambas cosas.
 *
 * Calibración (contexto neutro: empate, momentum 50, energía 75), por minuto:
 *   orden    ocasión propia   ocasión rival   contra rival   goles propios/90'
 *   attack       0,066            0,020           0,038           ≈1,8
 *   press        0,057            0,024           0,026           ≈1,6
 *   neutral      0,045            0,028           0,014           ≈1,2
 *   calm         0,034            0,024           0,008           ≈0,9
 *   defense      0,028            0,018           0,008           ≈0,8
 * Los goles salen de convertir cada ocasión clara con la conversión acotada
 * de `MATCH_DIRECTOR_CAPS` (0,14–0,44 según el peligro de la jugada), igual
 * que las ocasiones adicionales del director: una ocasión clara no entra
 * siempre ni de lejos.
 *
 * Sin imports de React ni estado: el `rng` se inyecta y con la misma
 * secuencia de números la jugada es idéntica (determinista para tests).
 */

import { MATCH_DIRECTOR_CAPS } from "./matchDirector";

/** Categoría de la orden activa del banquillo. */
export type PlayOrderCategory = "attack" | "press" | "defense" | "calm" | "neutral";

/**
 * Tipo de jugada del minuto:
 * - `ocasion`: ocasión clara (propia o rival según `side`); puede ser gol.
 * - `contra`: contra rival peligrosa tras exponernos; también es ocasión
 *   clara a efectos de gol y `side` es siempre `"opponent"`.
 * - `ataque`: llegada sin remate claro. `presion`: robo o acoso arriba.
 * - `posesion`: balón controlado sin peligro. `calma`: ritmo frío, sin riesgo.
 */
export type MatchPlayKind = "posesion" | "ataque" | "ocasion" | "contra" | "presion" | "calma";

export type MatchPlay = {
  minute: number;
  /** De quién es la jugada, desde el punto de vista del usuario. */
  side: "own" | "opponent";
  kind: MatchPlayKind;
  /** Posición del balón 0-100: 0 = portería propia, 100 = portería rival. */
  ballX: number;
  /** Posición lateral 0-100: 0 = banda izquierda, 100 = banda derecha, 50 = centro. */
  ballY: number;
  /** Peligro de la jugada 0-1 (para el lado que la protagoniza). */
  danger: number;
  /** Frase corta en español, en palabras y sin flechas. */
  text: string;
};

export type MatchPlayContext = {
  minute: number;
  order: PlayOrderCategory;
  /** Diferencia de goles desde el punto de vista del usuario (propios - rival). */
  scoreDiff: number;
  /** Momentum 0-100 con 50 neutro. */
  momentum: number;
  /** Energía media propia 0-100. */
  avgEnergy: number;
};

/** Probabilidades por minuto de cada desenlace peligroso, ya moduladas y acotadas. */
export type MatchPlayProbabilities = {
  /** Ocasión clara propia en este minuto. */
  ownChance: number;
  /** Ocasión clara rival en este minuto (sin contar la contra). */
  opponentChance: number;
  /** Contra rival peligrosa en este minuto. */
  counterChance: number;
};

/** Topes duros por minuto: ninguna orden ni contexto rompe el realismo. */
export const MATCH_PLAY_CAPS = {
  maxOwnChancePerMinute: 0.09,
  maxOpponentChancePerMinute: 0.05,
  maxCounterChancePerMinute: 0.06,
  /** Suma máxima de desenlaces peligrosos (ocasión propia + rival + contra). */
  maxDangerousPerMinute: 0.15,
  minChancePerMinute: 0.002,
} as const;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

const finite = (value: unknown, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/** Base por orden en contexto neutro (ver tabla de calibración arriba). */
const ORDER_BASE: Record<PlayOrderCategory, MatchPlayProbabilities> = {
  attack: { ownChance: 0.066, opponentChance: 0.02, counterChance: 0.038 },
  press: { ownChance: 0.057, opponentChance: 0.024, counterChance: 0.026 },
  neutral: { ownChance: 0.045, opponentChance: 0.028, counterChance: 0.014 },
  calm: { ownChance: 0.034, opponentChance: 0.024, counterChance: 0.008 },
  defense: { ownChance: 0.028, opponentChance: 0.018, counterChance: 0.008 },
};

/**
 * Probabilidades peligrosas de este minuto según orden y contexto.
 *
 * Reacción rival incorporada:
 * - Si el usuario ataca y va ganando en el tramo final, el rival se vuelca
 *   y la contra sube con fuerza (×1,35 extra sobre el efecto del marcador).
 * - Si el usuario va perdiendo, su ocasión propia sube (empuja y se expone,
 *   así que la contra también sube algo).
 * - Ganando sin atacar, el ataque propio se enfría y el rival aprieta.
 */
export function matchPlayProbabilities(context: MatchPlayContext): MatchPlayProbabilities {
  const minute = clamp(finite(context.minute, 45), 1, 120);
  const scoreDiff = clamp(finite(context.scoreDiff, 0), -5, 5);
  const momentum = clamp(finite(context.momentum, 50), 0, 100);
  const energy = clamp(finite(context.avgEnergy, 75), 0, 100);
  const base = ORDER_BASE[context.order] ?? ORDER_BASE.neutral;

  let ownFactor = 1;
  let opponentFactor = 1;
  let counterFactor = 1;

  // Marcador: perder obliga a empujar (y expone); ganar tarde enfría el
  // ataque propio pero el rival aprieta. Partido decidido: menos de todo.
  if (scoreDiff <= -2) {
    ownFactor *= 1.28;
    opponentFactor *= 1.08;
    counterFactor *= 1.22;
  } else if (scoreDiff === -1) {
    ownFactor *= 1.18;
    opponentFactor *= 1.05;
    counterFactor *= 1.15;
  } else if (scoreDiff === 1) {
    ownFactor *= minute >= 70 ? 0.88 : 0.94;
    opponentFactor *= minute >= 70 ? 1.15 : 1.06;
    counterFactor *= minute >= 70 ? 1.1 : 1.04;
  } else if (scoreDiff >= 2) {
    ownFactor *= 0.82;
    opponentFactor *= 0.92;
    counterFactor *= 0.95;
  } else if (minute >= 75) {
    // Empate en el tramo final: los dos van a por el gol.
    ownFactor *= 1.1;
    opponentFactor *= 1.1;
    counterFactor *= 1.08;
  }

  // Reacción rival a la orden: volcarse ganando tarde invita a la contra.
  if (context.order === "attack" && scoreDiff > 0 && minute >= 70) {
    counterFactor *= 1.35;
  }
  // Presionar sin piernas se rompe: la contra rival castiga el cansancio.
  if (context.order === "press" && energy < 55) {
    counterFactor *= 1.2;
    ownFactor *= 0.9;
  }

  // Ritmo del partido: arranque frío, tramo final más abierto.
  if (minute < 15) {
    ownFactor *= 0.85;
    opponentFactor *= 0.85;
    counterFactor *= 0.85;
  } else if (minute >= 85) {
    ownFactor *= 1.18;
    opponentFactor *= 1.18;
    counterFactor *= 1.15;
  } else if (minute >= 75) {
    ownFactor *= 1.12;
    opponentFactor *= 1.12;
    counterFactor *= 1.1;
  }

  // Momentum del tramo (50 = neutro): empuja al que lo tiene.
  ownFactor *= clamp(1 + (momentum - 50) * 0.004, 0.84, 1.16);
  opponentFactor *= clamp(1 - (momentum - 50) * 0.003, 0.88, 1.12);
  counterFactor *= clamp(1 - (momentum - 50) * 0.002, 0.9, 1.1);

  // Energía propia: con piernas la orden ofensiva muerde; sin ellas, la
  // contra encuentra autopistas. Normalizado a 1,0 con energía 75.
  ownFactor *= clamp(0.79 + (energy / 100) * 0.28, 0.79, 1.07);
  counterFactor *= clamp(1.12 - (energy / 100) * 0.16, 0.96, 1.12);

  let ownChance = clamp(
    base.ownChance * ownFactor,
    MATCH_PLAY_CAPS.minChancePerMinute,
    MATCH_PLAY_CAPS.maxOwnChancePerMinute,
  );
  let opponentChance = clamp(
    base.opponentChance * opponentFactor,
    MATCH_PLAY_CAPS.minChancePerMinute,
    MATCH_PLAY_CAPS.maxOpponentChancePerMinute,
  );
  let counterChance = clamp(
    base.counterChance * counterFactor,
    MATCH_PLAY_CAPS.minChancePerMinute,
    MATCH_PLAY_CAPS.maxCounterChancePerMinute,
  );

  // Tope conjunto: aunque todo empuje a la vez, el minuto no se vuelve ruleta.
  const total = ownChance + opponentChance + counterChance;
  if (total > MATCH_PLAY_CAPS.maxDangerousPerMinute) {
    const scale = MATCH_PLAY_CAPS.maxDangerousPerMinute / total;
    ownChance *= scale;
    opponentChance *= scale;
    counterChance *= scale;
  }

  return { ownChance, opponentChance, counterChance };
}

/**
 * Conversión a gol de una ocasión clara o contra, según su peligro.
 * Siempre dentro de la banda del director (0,14–0,44): ni la ocasión más
 * clara entra siempre, ni la más floja es imposible.
 * Ejemplos: peligro 0,85 (ocasión típica) → 0,30; contra con peligro 0,70 → 0,30.
 */
export function goalConversionForPlay(play: Pick<MatchPlay, "kind" | "danger">): number {
  if (play.kind !== "ocasion" && play.kind !== "contra") return 0;
  const danger = clamp(finite(play.danger, 0.5), 0, 1);
  return clamp(
    0.1 + danger * 0.24 + (play.kind === "contra" ? 0.03 : 0),
    MATCH_DIRECTOR_CAPS.minGoalConversion,
    MATCH_DIRECTOR_CAPS.maxGoalConversion,
  );
}

/** Pesos de las jugadas sin ocasión clara, según la orden (resto de la masa). */
const QUIET_WEIGHTS: Record<
  PlayOrderCategory,
  Array<{ kind: MatchPlayKind; side: MatchPlay["side"]; weight: number }>
> = {
  attack: [
    { kind: "ataque", side: "own", weight: 34 },
    { kind: "posesion", side: "own", weight: 26 },
    { kind: "presion", side: "own", weight: 14 },
    { kind: "ataque", side: "opponent", weight: 10 },
    { kind: "posesion", side: "opponent", weight: 10 },
    { kind: "calma", side: "own", weight: 6 },
  ],
  press: [
    { kind: "presion", side: "own", weight: 36 },
    { kind: "ataque", side: "own", weight: 24 },
    { kind: "posesion", side: "own", weight: 16 },
    { kind: "posesion", side: "opponent", weight: 12 },
    { kind: "ataque", side: "opponent", weight: 8 },
    { kind: "calma", side: "own", weight: 4 },
  ],
  neutral: [
    { kind: "posesion", side: "own", weight: 26 },
    { kind: "posesion", side: "opponent", weight: 24 },
    { kind: "ataque", side: "own", weight: 18 },
    { kind: "ataque", side: "opponent", weight: 16 },
    { kind: "presion", side: "own", weight: 8 },
    { kind: "calma", side: "own", weight: 8 },
  ],
  calm: [
    { kind: "calma", side: "own", weight: 34 },
    { kind: "posesion", side: "own", weight: 34 },
    { kind: "posesion", side: "opponent", weight: 16 },
    { kind: "ataque", side: "opponent", weight: 8 },
    { kind: "ataque", side: "own", weight: 8 },
  ],
  defense: [
    { kind: "posesion", side: "opponent", weight: 30 },
    { kind: "ataque", side: "opponent", weight: 22 },
    { kind: "calma", side: "own", weight: 20 },
    { kind: "posesion", side: "own", weight: 18 },
    { kind: "ataque", side: "own", weight: 10 },
  ],
};

/** Frases cortas por jugada y lado; se eligen con el rng inyectado. */
const PLAY_TEXTS: Record<string, string[]> = {
  "ocasion:own": [
    "¡Ocasión clarísima! Remate dentro del área.",
    "¡La tenemos! Solo contra el portero.",
    "¡Qué ocasión! El remate sale de cerca.",
  ],
  "ocasion:opponent": [
    "¡Ocasión rival! Remate dentro de tu área.",
    "¡Peligro! El rival se planta ante tu portero.",
    "¡La tienen ellos! Remate franco en el área.",
  ],
  "contra:opponent": [
    "¡Contra rival! Salen corriendo a tu espalda.",
    "¡Nos pillan a la contra! Tres contra dos.",
    "¡Contra peligrosa! El rival gana la espalda.",
  ],
  "ataque:own": [
    "Llegada por banda, centro al área.",
    "Ataque sostenido, el rival se encierra.",
    "Combinación rápida y disparo lejano.",
  ],
  "ataque:opponent": [
    "El rival llega por banda y centra.",
    "Ataque rival, tu defensa aguanta.",
    "Disparo lejano del rival, sin peligro.",
  ],
  "presion:own": [
    "Presión alta: robo cerca del área rival.",
    "Acoso arriba, el rival despeja a la grada.",
    "Robo en campo rival tras la presión.",
  ],
  "presion:opponent": [
    "El rival presiona tu salida de balón.",
    "Acoso rival arriba, despeje apurado.",
  ],
  "posesion:own": [
    "Posesión tranquila en el centro del campo.",
    "Tu equipo toca y busca el hueco.",
    "Balón controlado, sin prisa.",
  ],
  "posesion:opponent": [
    "El rival toca en el centro del campo.",
    "Posesión rival, tu bloque espera.",
    "Ellos mueven el balón sin llegar.",
  ],
  "calma:own": [
    "Ritmo frío: posesiones largas y sin riesgo.",
    "Dormimos el partido con el balón.",
    "Calma total, nadie se expone.",
  ],
  "calma:opponent": ["El rival baja el ritmo y respira.", "Minutos de calma con balón rival."],
};

/** Zona del balón y peligro según jugada y lado (rangos [min, max]). */
function playZone(
  kind: MatchPlayKind,
  side: MatchPlay["side"],
): { x: [number, number]; y: [number, number]; danger: [number, number]; wide: boolean } {
  const own = side === "own";
  switch (kind) {
    case "ocasion":
      return own
        ? { x: [82, 96], y: [32, 68], danger: [0.72, 0.98], wide: false }
        : { x: [4, 18], y: [32, 68], danger: [0.72, 0.98], wide: false };
    case "contra":
      // El rival ya ha ganado la espalda y corre hacia tu portería.
      return { x: [14, 36], y: [18, 82], danger: [0.55, 0.85], wide: true };
    case "ataque":
      return own
        ? { x: [58, 82], y: [10, 90], danger: [0.35, 0.65], wide: true }
        : { x: [18, 42], y: [10, 90], danger: [0.35, 0.65], wide: true };
    case "presion":
      return own
        ? { x: [62, 85], y: [15, 85], danger: [0.25, 0.5], wide: true }
        : { x: [15, 38], y: [15, 85], danger: [0.25, 0.5], wide: true };
    case "posesion":
      return own
        ? { x: [35, 65], y: [20, 80], danger: [0.08, 0.25], wide: false }
        : { x: [35, 65], y: [20, 80], danger: [0.08, 0.25], wide: false };
    case "calma":
      return own
        ? { x: [28, 55], y: [25, 75], danger: [0.02, 0.15], wide: false }
        : { x: [45, 72], y: [25, 75], danger: [0.02, 0.15], wide: false };
  }
}

const inRange = (rng: () => number, [min, max]: [number, number]) =>
  min + clamp(rng(), 0, 0.999999) * (max - min);

/**
 * Genera la jugada de un minuto. Determinista con el `rng` inyectado:
 * consume siempre 6 números (desenlace, ballX, carril, ballY, peligro y
 * frase), así que la misma secuencia produce la misma jugada.
 */
export function generateMatchPlay(
  context: MatchPlayContext & { rng: () => number },
): MatchPlay {
  const { rng } = context;
  const minute = Math.round(clamp(finite(context.minute, 1), 1, 120));
  const probs = matchPlayProbabilities(context);

  const roll = clamp(rng(), 0, 0.999999);
  let kind: MatchPlayKind;
  let side: MatchPlay["side"];

  if (roll < probs.ownChance) {
    kind = "ocasion";
    side = "own";
  } else if (roll < probs.ownChance + probs.counterChance) {
    kind = "contra";
    side = "opponent";
  } else if (roll < probs.ownChance + probs.counterChance + probs.opponentChance) {
    kind = "ocasion";
    side = "opponent";
  } else {
    // Resto de la masa: jugada sin ocasión clara según la orden.
    const quiet = QUIET_WEIGHTS[context.order] ?? QUIET_WEIGHTS.neutral;
    const totalWeight = quiet.reduce((sum, entry) => sum + entry.weight, 0);
    const quietRoll =
      ((roll - (probs.ownChance + probs.counterChance + probs.opponentChance)) /
        Math.max(1 - (probs.ownChance + probs.counterChance + probs.opponentChance), 1e-9)) *
      totalWeight;
    let acc = 0;
    let picked = quiet[quiet.length - 1];
    for (const entry of quiet) {
      acc += entry.weight;
      if (quietRoll < acc) {
        picked = entry;
        break;
      }
    }
    kind = picked.kind;
    side = picked.side;
  }

  const zone = playZone(kind, side);
  const ballX = Math.round(inRange(rng, zone.x) * 10) / 10;
  // Las jugadas de banda caen en un carril lateral; el resto, más centrado.
  // La moneda del carril se sortea siempre para consumir los mismos números.
  const flankCoin = rng();
  const yRange: [number, number] = zone.wide ? (flankCoin < 0.5 ? [8, 34] : [66, 92]) : zone.y;
  const ballY = Math.round(inRange(rng, yRange) * 10) / 10;
  const danger = Math.round(inRange(rng, zone.danger) * 1000) / 1000;

  const texts = PLAY_TEXTS[`${kind}:${side}`] ?? PLAY_TEXTS["posesion:own"];
  const text = texts[Math.min(texts.length - 1, Math.floor(clamp(rng(), 0, 0.999999) * texts.length))];

  return { minute, side, kind, ballX, ballY, danger, text };
}

/** RNG determinista interno para la simulación masiva (mulberry32). */
function mulberry32(seed: number): () => number {
  let state = (Math.floor(finite(seed, 1)) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type PlaySimulationResult = {
  minutes: number;
  order: PlayOrderCategory;
  /** Ocasiones claras propias totales. */
  ownChances: number;
  /** Ocasiones claras rivales totales, contra incluida. */
  opponentChances: number;
  /** De las rivales, cuántas fueron contra. */
  counters: number;
  ownGoals: number;
  opponentGoals: number;
  /** Goles estimados por partido de 90 minutos. */
  ownGoalsPer90: number;
  opponentGoalsPer90: number;
  ownChancesPer90: number;
  countersPer90: number;
};

/**
 * Simulación masiva para medir la calibración: repite minutos 1-90 con el
 * contexto fijo dado (el marcador no evoluciona; es una foto del efecto de
 * la orden, no un partido completo) y convierte cada ocasión clara con
 * `goalConversionForPlay` (0,14–0,44). Determinista con `seed`.
 */
export function simulatePlayMinutes(args: {
  minutes: number;
  order: PlayOrderCategory;
  seed: number;
  scoreDiff?: number;
  momentum?: number;
  avgEnergy?: number;
}): PlaySimulationResult {
  const minutes = Math.max(0, Math.round(finite(args.minutes, 0)));
  const rng = mulberry32(args.seed);
  const scoreDiff = finite(args.scoreDiff, 0);
  const momentum = finite(args.momentum, 50);
  const avgEnergy = finite(args.avgEnergy, 75);

  let ownChances = 0;
  let opponentChances = 0;
  let counters = 0;
  let ownGoals = 0;
  let opponentGoals = 0;

  for (let i = 0; i < minutes; i += 1) {
    const play = generateMatchPlay({
      minute: (i % 90) + 1,
      order: args.order,
      scoreDiff,
      momentum,
      avgEnergy,
      rng,
    });
    if (play.kind === "ocasion" && play.side === "own") {
      ownChances += 1;
      if (rng() < goalConversionForPlay(play)) ownGoals += 1;
    } else if (play.kind === "contra" || (play.kind === "ocasion" && play.side === "opponent")) {
      opponentChances += 1;
      if (play.kind === "contra") counters += 1;
      if (rng() < goalConversionForPlay(play)) opponentGoals += 1;
    }
  }

  const per90 = (value: number) => (minutes > 0 ? (value / minutes) * 90 : 0);
  return {
    minutes,
    order: args.order,
    ownChances,
    opponentChances,
    counters,
    ownGoals,
    opponentGoals,
    ownGoalsPer90: per90(ownGoals),
    opponentGoalsPer90: per90(opponentGoals),
    ownChancesPer90: per90(ownChances),
    countersPer90: per90(counters),
  };
}
