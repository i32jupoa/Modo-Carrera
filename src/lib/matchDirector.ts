/**
 * Director puro de partido (fase 1 del rediseño «Banquillo en directo»).
 *
 * Convierte una orden del banquillo —una `CoachDecisionOption` existente, sus
 * `LiveManagerEffects` o un id canónico— en una ventana temporal explícita con
 * efecto medible: probabilidad por minuto de generar una ocasión ADICIONAL
 * propia y/o una contra rival, desgaste extra y una lectura táctica derivada
 * solo de datos reales pasados por el llamante.
 *
 * No toca el motor de fondo ni inventa jugadores: las ocasiones se resuelven
 * con los futbolistas en campo que recibe `resolveOrderChance`, con topes
 * duros para que ninguna orden garantice un gol ni rompa la distribución.
 *
 * Semántica de `effects` (la misma que ya usa `applyCoachOption` en match.tsx):
 * attack/defense/staminaMultiplier/width/central/counter son multiplicadores
 * (1 = neutro), `risk` y `momentumBias` son deltas sobre la base (50 y 0) e
 * `immediateStamina` es el cambio de energía inmediato al elegir la orden.
 * Si se pasa un objeto de efectos con `risk >= 25` se interpreta como valor
 * absoluto estilo `DEFAULT_MANAGER_EFFECTS` (delta = risk - 50).
 */

import type { CoachDecisionOption, LiveManagerEffects } from "@/lib/liveMatchEngine";
import type { HighlightEvent, MatchEvent } from "@/lib/simulation";

/** Órdenes canónicas: ids reales de opciones que ya existen en liveMatchEngine. */
export type MatchOrderId =
  | "all-out" // Volcarnos
  | "attack-width" // Abrir el campo / atacar por bandas
  | "inside-combination" // Combinar por dentro
  | "press-high" // Presionar arriba
  | "burst" // Un último arreón
  | "close-game" // Cerrar el partido
  | "lower-line" // Replegar 5-7 metros
  | "protect-center" // Cerrar dentro
  | "close-possession" // Dormir el partido
  | "manage-energy" // Bajar revoluciones
  | "rotate-next" // Preparar piernas frescas
  | "neutral"; // Sin orden / seguir con el plan

export type OrderCategory = "attack" | "press" | "defense" | "calm" | "fresh-legs" | "neutral";

/** Nivel legible para flechas en UI: -2 (mucho menos) … +3 (mucho más). */
export type DangerLevel = -2 | -1 | 0 | 1 | 2 | 3;

export type OrderProfile = {
  /** Id de la opción original (canónico o el que traiga la opción del motor). */
  id: string;
  label: string;
  category: OrderCategory;
  /** Ventana temporal de la orden, en minutos de partido. */
  durationMinutes: number;
  /** Peligro propio / contra rival / desgaste en nivel de flechas (-2…+3). */
  ownDanger: DangerLevel;
  opponentDanger: DangerLevel;
  wear: DangerLevel;
  /** Probabilidad base por minuto de ocasión adicional (sin contexto). */
  ownChancePerMinute: number;
  opponentChancePerMinute: number;
  /** Energía extra (puntos 0-100) que cuesta (+) o ahorra (-) cada minuto. */
  wearPerMinute: number;
  /** Explicación corta y honesta para mostrar antes de elegir. */
  explanation: string;
  /** Efectos originales de la opción, tal cual, para aplicarlos como hasta ahora. */
  effects: Partial<LiveManagerEffects>;
};

export type ActiveMatchOrder = {
  id: string;
  label: string;
  profile: OrderProfile;
  startedMinute: number;
  /** Minuto en el que deja de estar activa (activa en [started, expires)). */
  expiresMinute: number;
  /** Ocasiones adicionales ya generadas en esta ventana (topes del director). */
  generatedOwn: number;
  generatedOpponent: number;
  goalsOwn: number;
  goalsOpponent: number;
};

/** Lo que acepta el director como «orden»: id canónico, opción del motor,
 *  efectos sueltos, un perfil ya calculado o una orden activa. */
export type OrderInput =
  | MatchOrderId
  | CoachDecisionOption
  | Partial<LiveManagerEffects>
  | OrderProfile
  | ActiveMatchOrder
  | { id: string; label?: string; description?: string; effects?: Partial<LiveManagerEffects> };

export type OrderContext = {
  minute: number;
  /** Diferencia de goles desde el punto de vista del usuario (propios - rival). */
  scoreDiff: number;
  /** Momentum 0-100 con 50 neutro (el motor en vivo lo mueve entre ~22 y ~78). */
  momentum: number;
  /** Energía media propia 0-100. */
  avgEnergy: number;
  /** Energía media rival 0-100, si se conoce. */
  opponentEnergy?: number;
  /** Ocasiones ya generadas por esta orden (si no se pasa la orden activa). */
  generatedOwn?: number;
  generatedOpponent?: number;
};

export type OrderChanceAdjustment = {
  /** false si la orden activa ya expiró (probabilidades a 0). */
  active: boolean;
  /** Probabilidad acotada de ocasión adicional propia en este minuto. */
  ownChance: number;
  /** Probabilidad acotada de contra/ocasión adicional rival en este minuto. */
  opponentChance: number;
  wearPerMinute: number;
  ownDanger: DangerLevel;
  opponentDanger: DangerLevel;
  minutesRemaining: number | null;
};

/** Jugador en campo tal y como lo tiene match.tsx (Player u objeto del XI rival). */
export type DirectorPlayer = {
  id: string;
  name: string;
  /** Demarcaciones reales (PosCode: GK, DFC, LD, LI, MCD, MC, MCO, MD, MI, ED, EI, DC). */
  positions?: readonly string[];
  position?: string;
  /** Media del jugador. */
  rating?: number;
  overall?: number;
  /** Energía en el partido 0-100 (staminaRef); si falta se usa `energy`. */
  stamina?: number;
  energy?: number;
};

export type DirectorChanceKind = "goal" | "save" | "woodwork" | "big_chance" | "counter";

export type DirectorChanceOutcome = {
  side: "own" | "opponent";
  /** Lado del marcador al que pertenece la ocasión. */
  team: "home" | "away";
  minute: number;
  kind: DirectorChanceKind;
  isGoal: boolean;
  /** true si es una contra rival generada por exponernos con la orden. */
  isCounter: boolean;
  orderId: string;
  /** Rematador (siempre de los jugadores dados). */
  playerId: string;
  playerName: string;
  scorerId?: string;
  scorerName?: string;
  assistId?: string;
  assistName?: string;
  keeperId?: string;
  keeperName?: string;
  /** Evento compatible con el motor si es gol (para feed/estadísticas). */
  event?: MatchEvent;
  /** Highlight compatible con el motor si no es gol. */
  highlight?: HighlightEvent;
  detail: string;
};

export type TacticalState =
  "control" | "creciendo" | "peligro" | "asedio" | "partido-roto" | "aguantando" | "equilibrado";

export type TacticalReading = {
  state: TacticalState;
  label: string;
  /** Una frase: qué está pasando. */
  headline: string;
  /** Por qué, con los datos reales que lo sostienen. */
  detail: string;
  /** Qué tocar ahora, si el contexto lo justifica. */
  recommendation: { orderId: MatchOrderId; text: string } | null;
  /** Tensión del tramo 0-100 para la barra de peligro. */
  tension: number;
  /** Nota de banquillo de la orden activa («activa hasta el 72': …») o null. */
  activeOrderNote: string | null;
};

export type BenchAlertKind =
  "fatigue" | "yellow-risk" | "low-rating" | "knock" | "team-energy" | "subs-window";

export type BenchAlert = {
  id: string;
  kind: BenchAlertKind;
  severity: "info" | "warning" | "urgent";
  playerId?: string;
  playerName?: string;
  title: string;
  detail: string;
  suggestedAction: string;
};

export type BenchPlayerState = DirectorPlayer & {
  yellowCard?: boolean;
  /** Nota en el partido 0-10, solo si ya se conoce (no se inventa). */
  matchRating?: number;
  /** Tocao / con molestias según el estado real del partido. */
  knock?: boolean;
};

/** Topes duros del director: ninguna orden rompe el realismo. */
export const MATCH_DIRECTOR_CAPS = {
  maxOwnChancePerMinute: 0.026,
  maxOpponentChancePerMinute: 0.016,
  minChancePerMinute: 0.0004,
  /** Ocasiones adicionales máximas por ventana de orden y lado. */
  maxChancesPerOrderWindow: 2,
  /** Conversión a gol de una ocasión adicional (antes de caps por ventana). */
  maxGoalConversion: 0.44,
  minGoalConversion: 0.14,
} as const;

const BASE_CHANCE = 0.0045; // ocasión adicional/min de una orden neutra
const AVG_BASE_DRAIN = 0.34; // energía/min típica (liveMatch.drainPerMinute)

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

const finite = (value: unknown, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

type CanonicalOrder = {
  label: string;
  category: OrderCategory;
  durationMinutes: number;
  effects: Partial<LiveManagerEffects>;
};

/** Efectos copiados de las opciones reales de liveMatchEngine.buildCoachDecision. */
const CANONICAL_ORDERS: Record<MatchOrderId, CanonicalOrder> = {
  "all-out": {
    label: "Volcarnos",
    category: "attack",
    durationMinutes: 10,
    effects: {
      attack: 1.1,
      staminaMultiplier: 1.15,
      risk: 20,
      momentumBias: 6,
      counter: 1.08,
      immediateStamina: -3.8,
    },
  },
  "attack-width": {
    label: "Atacar por bandas",
    category: "attack",
    durationMinutes: 12,
    effects: { attack: 1.06, width: 1.14, risk: 5, momentumBias: 2, immediateStamina: -1.3 },
  },
  "inside-combination": {
    label: "Combinar por dentro",
    category: "attack",
    durationMinutes: 12,
    effects: { attack: 1.07, central: 1.14, risk: 9, momentumBias: 3, immediateStamina: -1 },
  },
  "press-high": {
    label: "Presionar arriba",
    category: "press",
    durationMinutes: 10,
    effects: {
      attack: 1.05,
      defense: 1.04,
      staminaMultiplier: 1.12,
      risk: 10,
      momentumBias: 3.5,
      counter: 1.04,
      immediateStamina: -2.6,
    },
  },
  burst: {
    label: "Un último arreón",
    category: "press",
    durationMinutes: 8,
    effects: {
      staminaMultiplier: 1.18,
      risk: 15,
      attack: 1.07,
      counter: 1.06,
      immediateStamina: -4.2,
      momentumBias: 4,
    },
  },
  "close-game": {
    label: "Cerrar el partido",
    category: "defense",
    durationMinutes: 15,
    effects: {
      defense: 1.09,
      attack: 0.91,
      staminaMultiplier: 0.84,
      risk: -18,
      momentumBias: -2,
      immediateStamina: 2.5,
    },
  },
  "lower-line": {
    label: "Replegar",
    category: "defense",
    durationMinutes: 12,
    effects: { defense: 1.08, attack: 0.95, staminaMultiplier: 0.9, risk: -12, momentumBias: 1 },
  },
  "protect-center": {
    label: "Cerrar dentro",
    category: "defense",
    durationMinutes: 12,
    effects: {
      defense: 1.06,
      central: 1.12,
      width: 0.9,
      risk: -6,
      momentumBias: 1,
      immediateStamina: 0.5,
    },
  },
  "close-possession": {
    label: "Dormir el partido",
    category: "calm",
    durationMinutes: 15,
    effects: {
      attack: 0.975,
      defense: 1.025,
      staminaMultiplier: 0.9,
      risk: -8,
      immediateStamina: 0.8,
    },
  },
  "manage-energy": {
    label: "Bajar revoluciones",
    category: "calm",
    durationMinutes: 12,
    effects: {
      staminaMultiplier: 0.82,
      risk: -12,
      attack: 0.96,
      defense: 1.03,
      immediateStamina: 2.2,
      momentumBias: -1,
    },
  },
  "rotate-next": {
    label: "Preparar piernas frescas",
    category: "fresh-legs",
    durationMinutes: 10,
    effects: { staminaMultiplier: 0.94, risk: -3, immediateStamina: 0.8 },
  },
  neutral: { label: "Seguir con el plan", category: "neutral", durationMinutes: 12, effects: {} },
};

function isActiveOrder(input: OrderInput): input is ActiveMatchOrder {
  return (
    typeof input === "object" && input !== null && "profile" in input && "expiresMinute" in input
  );
}

function isProfile(input: OrderInput): input is OrderProfile {
  return (
    typeof input === "object" &&
    input !== null &&
    "ownChancePerMinute" in input &&
    "durationMinutes" in input
  );
}

function normalizeEffects(raw: Partial<LiveManagerEffects> | undefined) {
  const e = raw ?? {};
  const riskRaw = finite(e.risk, 0);
  return {
    attack: clamp(finite(e.attack, 1), 0.8, 1.25),
    defense: clamp(finite(e.defense, 1), 0.8, 1.25),
    staminaMultiplier: clamp(finite(e.staminaMultiplier, 1), 0.7, 1.35),
    // risk >= 25 solo puede ser valor absoluto (los deltas reales van de -20 a +20)
    riskDelta: clamp(riskRaw >= 25 ? riskRaw - 50 : riskRaw, -25, 25),
    momentumBias: clamp(finite(e.momentumBias, 0), -6, 8),
    width: clamp(finite(e.width, 1), 0.8, 1.3),
    central: clamp(finite(e.central, 1), 0.8, 1.3),
    counter: clamp(finite(e.counter, 1), 0.8, 1.3),
    immediateStamina: clamp(finite(e.immediateStamina, 0), -6, 4),
  };
}

function dangerLevel(chance: number): DangerLevel {
  const level = Math.round(Math.log2(Math.max(chance, 1e-6) / BASE_CHANCE));
  return clamp(level, -2, 3) as DangerLevel;
}

/** Nivel en palabras: nada de flechas que descifrar (pedido de Álvaro). */
function levelWords(level: DangerLevel): string {
  if (level >= 3) return "mucho más";
  if (level === 2) return "bastante más";
  if (level === 1) return "algo más";
  if (level === -1) return "algo menos";
  if (level <= -2) return "mucho menos";
  return "igual";
}

function categoryPhrase(category: OrderCategory): string {
  switch (category) {
    case "attack":
      return "más peligro propio; ojo a la contra";
    case "press":
      return "robos arriba y peligro en ambos lados";
    case "defense":
      return "menos ocasiones en ambos lados";
    case "calm":
      return "ritmo frío y menos desgaste";
    case "fresh-legs":
      return "protege energía para el siguiente cambio";
    default:
      return "sin cambio claro de guion";
  }
}

/**
 * Perfil medible de una orden a partir de sus efectos reales.
 * Acepta id canónico, opción del motor, efectos sueltos, perfil u orden activa.
 */
export function profileForOrder(input: OrderInput): OrderProfile {
  if (isActiveOrder(input)) return input.profile;
  if (isProfile(input)) return input;

  let id = "neutral";
  let label: string | undefined;
  let effects: Partial<LiveManagerEffects> = {};
  let canonical: CanonicalOrder | undefined;

  if (typeof input === "string") {
    id = input;
    canonical = CANONICAL_ORDERS[input as MatchOrderId];
    if (canonical) {
      label = canonical.label;
      effects = { ...canonical.effects };
    }
  } else if (input && typeof input === "object" && "effects" in input && input.effects) {
    const option = input as { id?: string; label?: string; effects: Partial<LiveManagerEffects> };
    id = option.id ?? "custom";
    label = option.label;
    effects = { ...option.effects };
    canonical = CANONICAL_ORDERS[id as MatchOrderId];
  } else if (input && typeof input === "object" && "id" in input) {
    id = String((input as { id: string }).id);
    label = (input as { label?: string }).label;
    canonical = CANONICAL_ORDERS[id as MatchOrderId];
    if (canonical) effects = { ...canonical.effects };
  } else if (input && typeof input === "object") {
    id = "custom";
    effects = { ...(input as Partial<LiveManagerEffects>) };
  }

  const e = normalizeEffects(effects);
  const a = e.attack - 1;
  const d = e.defense - 1;
  const s = e.staminaMultiplier - 1;

  // Modelo exponencial acotado: cada efecto real empuja en su dirección y
  // ningún multiplicador suelto puede disparar la probabilidad.
  const ownScore =
    a * 7 +
    Math.max(e.width - 1, 0) * 1.8 +
    Math.max(e.central - 1, 0) * 1.6 +
    (e.counter - 1) * 2.2 +
    e.riskDelta * 0.028 +
    e.momentumBias * 0.07 +
    s * 0.7;
  const opponentScore =
    -d * 5 +
    e.riskDelta * 0.04 +
    Math.max(a, 0) * 1.6 +
    Math.max(s, 0) * 1.1 -
    Math.max(e.counter - 1, 0) * 0.8 -
    e.momentumBias * 0.05;

  let ownChance = clamp(
    BASE_CHANCE * Math.exp(ownScore),
    MATCH_DIRECTOR_CAPS.minChancePerMinute,
    MATCH_DIRECTOR_CAPS.maxOwnChancePerMinute,
  );
  let opponentChance = clamp(
    BASE_CHANCE * Math.exp(opponentScore),
    MATCH_DIRECTOR_CAPS.minChancePerMinute,
    MATCH_DIRECTOR_CAPS.maxOpponentChancePerMinute,
  );

  const freshLegs = id === "rotate-next" || /piernas frescas/i.test(label ?? "");
  if (freshLegs) {
    // Preparar el cambio protege energía; no inventa una ocasión.
    ownChance *= 0.45;
    opponentChance *= 0.45;
  }

  const durationMinutes =
    canonical?.durationMinutes ??
    Math.round(
      clamp(
        14 -
          Math.max(s, 0) * 30 -
          Math.max(e.riskDelta, 0) * 0.15 +
          Math.max(-e.riskDelta, 0) * 0.1,
        7,
        16,
      ),
    );

  const wearPerMinute = clamp(s * AVG_BASE_DRAIN, -0.09, 0.09);
  const wearScore = s * 10 - e.immediateStamina / Math.max(durationMinutes, 1);
  const wear = clamp(Math.round(wearScore), -2, 3) as DangerLevel;
  const ownDanger = dangerLevel(ownChance);
  const opponentDanger = dangerLevel(opponentChance);

  const category: OrderCategory =
    canonical?.category ??
    (freshLegs
      ? "fresh-legs"
      : e.staminaMultiplier >= 1.1 && e.defense > 1
        ? "press"
        : ownChance >= 0.009
          ? "attack"
          : opponentChance <= 0.0028 && e.defense > 1.02
            ? "defense"
            : e.staminaMultiplier <= 0.9
              ? "calm"
              : "neutral");

  const finalLabel = label ?? canonical?.label ?? "Orden del banquillo";
  const explanation =
    `Durante ${durationMinutes} minutos: peligro tuyo ${levelWords(ownDanger)}, ` +
    `contra rival ${levelWords(opponentDanger)} y desgaste ${levelWords(wear)}. ` +
    `${categoryPhrase(category)[0].toUpperCase()}${categoryPhrase(category).slice(1)}.`;

  return {
    id,
    label: finalLabel,
    category,
    durationMinutes,
    ownDanger,
    opponentDanger,
    wear,
    ownChancePerMinute: ownChance,
    opponentChancePerMinute: opponentChance,
    wearPerMinute,
    explanation,
    effects,
  };
}

/** Crea la ventana temporal de una orden elegida en `minute`. */
export function createActiveOrder(input: OrderInput, minute: number): ActiveMatchOrder {
  const profile = profileForOrder(input);
  const startedMinute = Math.max(0, Math.round(finite(minute, 0)));
  return {
    id: profile.id,
    label: profile.label,
    profile,
    startedMinute,
    expiresMinute: startedMinute + profile.durationMinutes,
    generatedOwn: 0,
    generatedOpponent: 0,
    goalsOwn: 0,
    goalsOpponent: 0,
  };
}

export function isOrderActive(order: ActiveMatchOrder | null | undefined, minute: number): boolean {
  if (!order) return false;
  return minute >= order.startedMinute && minute < order.expiresMinute;
}

/**
 * Probabilidad acotada de ocasión adicional propia/rival en este minuto,
 * según orden, minuto, marcador, momentum y energía. Fuera de la ventana de
 * una orden activa, o alcanzado el tope de ocasiones de la ventana, es 0.
 */
export function orderChanceAdjustment(
  input: OrderInput,
  context: OrderContext,
): OrderChanceAdjustment {
  const profile = profileForOrder(input);
  const minute = finite(context.minute, 0);
  const active = isActiveOrder(input) ? isOrderActive(input, minute) : true;
  const minutesRemaining = isActiveOrder(input)
    ? Math.max(0, input.expiresMinute - minute)
    : profile.durationMinutes;

  if (!active) {
    return {
      active: false,
      ownChance: 0,
      opponentChance: 0,
      wearPerMinute: 0,
      ownDanger: profile.ownDanger,
      opponentDanger: profile.opponentDanger,
      minutesRemaining: 0,
    };
  }

  const generatedOwn = isActiveOrder(input) ? input.generatedOwn : finite(context.generatedOwn, 0);
  const generatedOpponent = isActiveOrder(input)
    ? input.generatedOpponent
    : finite(context.generatedOpponent, 0);

  const scoreDiff = clamp(finite(context.scoreDiff, 0), -5, 5);
  const momentum = clamp(finite(context.momentum, 50), 0, 100);
  const energy = clamp(finite(context.avgEnergy, 75), 0, 100);
  const opponentEnergy = clamp(finite(context.opponentEnergy, energy), 0, 100);

  let ownFactor = 1;
  let opponentFactor = 1;

  // Marcador: perder obliga a exponerse; ganar tarde enfría el ataque propio
  // pero el rival empuja. Partido decidido = menos de todo.
  if (scoreDiff <= -2) {
    ownFactor *= 1.25;
    opponentFactor *= 1.2;
  } else if (scoreDiff === -1) {
    ownFactor *= 1.18;
    opponentFactor *= 1.12;
  } else if (scoreDiff === 1) {
    ownFactor *= minute >= 70 ? 0.88 : 0.94;
    opponentFactor *= minute >= 70 ? 1.18 : 1.06;
  } else if (scoreDiff >= 2) {
    ownFactor *= 0.8;
    opponentFactor *= 0.9;
  } else if (minute >= 75) {
    ownFactor *= 1.1;
    opponentFactor *= 1.1;
  }

  // Tramo final más abierto, sin convertirlo en ruleta.
  if (minute >= 80) {
    ownFactor *= 1.12;
    opponentFactor *= 1.12;
  } else if (minute < 15) {
    ownFactor *= 0.85;
    opponentFactor *= 0.85;
  }

  // Momentum real del tramo.
  ownFactor *= clamp(1 + (momentum - 50) * 0.006, 0.82, 1.18);
  opponentFactor *= clamp(1 - (momentum - 50) * 0.005, 0.85, 1.15);

  // Energía: sin piernas la orden ofensiva pierde filo y la presión se rompe.
  ownFactor *= clamp(0.72 + (energy / 100) * 0.38, 0.72, 1.1);
  opponentFactor *= clamp(1.1 - (energy / 100) * 0.18, 0.92, 1.1);
  opponentFactor *= clamp(0.9 + (opponentEnergy / 100) * 0.16, 0.9, 1.06);
  if (profile.wear >= 1 && energy < 55) {
    ownFactor *= 0.85;
    opponentFactor *= 1.15;
  }

  const ownChance =
    generatedOwn >= MATCH_DIRECTOR_CAPS.maxChancesPerOrderWindow
      ? 0
      : clamp(profile.ownChancePerMinute * ownFactor, 0, MATCH_DIRECTOR_CAPS.maxOwnChancePerMinute);
  const opponentChance =
    generatedOpponent >= MATCH_DIRECTOR_CAPS.maxChancesPerOrderWindow
      ? 0
      : clamp(
          profile.opponentChancePerMinute * opponentFactor,
          0,
          MATCH_DIRECTOR_CAPS.maxOpponentChancePerMinute,
        );

  return {
    active: true,
    ownChance,
    opponentChance,
    wearPerMinute: profile.wearPerMinute,
    ownDanger: profile.ownDanger,
    opponentDanger: profile.opponentDanger,
    minutesRemaining,
  };
}

const SHOOTER_WEIGHT: Record<string, number> = {
  DC: 7.2,
  ED: 6.2,
  EI: 6.2,
  MCO: 5.6,
  MD: 4.6,
  MI: 4.6,
  MC: 3.4,
  MCD: 2.2,
  LD: 2.4,
  LI: 2.4,
  DFC: 1.7,
  GK: 0,
};

const ASSIST_WEIGHT: Record<string, number> = {
  MCO: 6.4,
  ED: 6.2,
  EI: 6.2,
  MD: 5.4,
  MI: 5.4,
  MC: 4.6,
  DC: 3.6,
  LD: 3.4,
  LI: 3.4,
  MCD: 2.6,
  DFC: 1.2,
  GK: 0.05,
};

const POSITION_ALIASES: Record<string, string> = {
  POR: "GK",
  CB: "DFC",
  RB: "LD",
  LB: "LI",
  CDM: "MCD",
  CM: "MC",
  CAM: "MCO",
  RM: "MD",
  LM: "MI",
  RW: "ED",
  LW: "EI",
  ST: "DC",
  CF: "DC",
};

function positionCodes(player: DirectorPlayer): string[] {
  const raw = [...(player.positions ?? []), player.position].filter(Boolean) as string[];
  const codes = raw.map((code) => {
    const upper = String(code).trim().toUpperCase();
    return POSITION_ALIASES[upper] ?? upper;
  });
  return [...new Set(codes)];
}

function isKeeper(player: DirectorPlayer): boolean {
  return positionCodes(player).includes("GK");
}

function playerEnergy(player: DirectorPlayer): number {
  return clamp(finite(player.stamina ?? player.energy, 75), 0, 100);
}

function playerRating(player: DirectorPlayer): number {
  return clamp(finite(player.rating ?? player.overall, 72), 40, 99);
}

function roleWeight(
  player: DirectorPlayer,
  table: Record<string, number>,
  category: OrderCategory,
  side: "own" | "opponent",
): number {
  const codes = positionCodes(player);
  if (!codes.length) return 2.4;
  // La demarcación principal manda; las alternativas solo suman un poco.
  const primary = table[codes[0]] ?? 2.4;
  const bestAlternative = Math.max(0, ...codes.slice(1).map((code) => table[code] ?? 0));
  let weight = primary + bestAlternative * 0.3;

  const wide = codes.some((code) => ["ED", "EI", "MD", "MI", "LD", "LI"].includes(code));
  const inside = codes.some((code) => ["MCO", "MC", "DC"].includes(code));
  if (category === "attack" && wide) weight *= 1.25;
  if (category === "press" && codes.some((code) => ["DC", "ED", "EI", "MCO"].includes(code)))
    weight *= 1.2;
  if (side === "opponent" && codes.some((code) => ["DC", "ED", "EI"].includes(code))) weight *= 1.3; // la contra la termina quien corre al espacio
  if (inside && category === "attack" && !wide) weight *= 1.05;
  return weight;
}

function pickWeighted(
  players: DirectorPlayer[],
  weightOf: (player: DirectorPlayer) => number,
  rng: () => number,
): DirectorPlayer | null {
  const weighted = players
    .map((player) => ({ player, weight: Math.max(0, weightOf(player)) }))
    .filter((entry) => entry.weight > 0);
  if (!weighted.length) return null;
  const total = weighted.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = clamp(rng(), 0, 0.999999) * total;
  for (const entry of weighted) {
    roll -= entry.weight;
    if (roll < 0) return entry.player;
  }
  return weighted[weighted.length - 1].player;
}

/**
 * Resuelve el minuto de una orden: con la probabilidad acotada de
 * `orderChanceAdjustment` genera una ocasión adicional propia o una contra
 * rival, rematada solo por jugadores dados. Devuelve null si no pasa nada
 * (lo normal) o si no hay rematadores reales en campo.
 *
 * El llamante debe incrementar generatedOwn/generatedOpponent (y goals*)
 * de la orden activa con el resultado para que los topes de ventana actúen.
 */
export function resolveOrderChance(args: {
  order: OrderInput;
  minute: number;
  userSide: "home" | "away";
  scoreDiff: number;
  momentum: number;
  avgEnergy: number;
  opponentEnergy?: number;
  ownPlayers: DirectorPlayer[];
  opponentPlayers: DirectorPlayer[];
  generatedOwn?: number;
  generatedOpponent?: number;
  goalsOwn?: number;
  goalsOpponent?: number;
  rng?: () => number;
}): DirectorChanceOutcome | null {
  const rng = args.rng ?? Math.random;
  const profile = profileForOrder(args.order);
  const adjustment = orderChanceAdjustment(args.order, {
    minute: args.minute,
    scoreDiff: args.scoreDiff,
    momentum: args.momentum,
    avgEnergy: args.avgEnergy,
    opponentEnergy: args.opponentEnergy,
    generatedOwn: args.generatedOwn,
    generatedOpponent: args.generatedOpponent,
  });
  if (!adjustment.active) return null;

  const roll = clamp(rng(), 0, 0.999999);
  const side: "own" | "opponent" | null =
    roll < adjustment.ownChance
      ? "own"
      : roll < adjustment.ownChance + adjustment.opponentChance
        ? "opponent"
        : null;
  if (!side) return null;

  const attackers = (side === "own" ? args.ownPlayers : args.opponentPlayers).filter(
    (player) => player && player.id && player.name && !isKeeper(player),
  );
  const defenders = (side === "own" ? args.opponentPlayers : args.ownPlayers).filter(
    (player) => player && player.id && player.name,
  );
  if (!attackers.length) return null;

  const shooter = pickWeighted(
    attackers,
    (player) =>
      roleWeight(player, SHOOTER_WEIGHT, profile.category, side) *
      (0.7 + clamp((playerRating(player) - 45) / 55, 0, 1) * 0.75) *
      (0.68 + (playerEnergy(player) / 100) * 0.32),
    rng,
  );
  if (!shooter) return null;

  const keeper = defenders.find(isKeeper) ?? null;
  const team: "home" | "away" =
    side === "own" ? args.userSide : args.userSide === "home" ? "away" : "home";
  const isCounter = side === "opponent" && profile.opponentDanger >= 1;

  const goalsAlready = isActiveOrder(args.order)
    ? side === "own"
      ? args.order.goalsOwn
      : args.order.goalsOpponent
    : finite(side === "own" ? args.goalsOwn : args.goalsOpponent, 0);

  let conversion =
    0.3 +
    (playerRating(shooter) - (keeper ? playerRating(keeper) : 72)) * 0.004 +
    (playerEnergy(shooter) - 70) * 0.0008 +
    (side === "own" ? (clamp(args.momentum, 0, 100) - 50) * 0.0006 : 0) +
    (isCounter ? 0.05 : 0) +
    (profile.category === "attack" && side === "own" ? 0.02 : 0) -
    (profile.category === "defense" && side === "own" ? 0.03 : 0);
  if (side === "own" && args.scoreDiff >= 3) conversion *= 0.7;
  if (goalsAlready >= 2) conversion = 0;
  else if (goalsAlready === 1) conversion *= 0.35; // segundo gol de la misma orden: raro
  conversion = clamp(
    conversion,
    goalsAlready >= 2 ? 0 : MATCH_DIRECTOR_CAPS.minGoalConversion,
    MATCH_DIRECTOR_CAPS.maxGoalConversion,
  );

  const minute = Math.round(finite(args.minute, 0));
  const base = {
    side,
    team,
    minute,
    isCounter,
    orderId: profile.id,
    playerId: shooter.id,
    playerName: shooter.name,
    keeperId: keeper?.id,
    keeperName: keeper?.name,
  };

  if (rng() < conversion) {
    const assistPool = attackers.filter((player) => player.id !== shooter.id);
    const assister =
      assistPool.length && rng() < 0.72
        ? pickWeighted(
            assistPool,
            (player) =>
              roleWeight(player, ASSIST_WEIGHT, profile.category, side) *
              (0.75 + clamp((playerRating(player) - 45) / 55, 0, 1) * 0.5),
            rng,
          )
        : null;
    const detail = isCounter
      ? `Contra tras la orden «${profile.label}»: ${shooter.name} gana la espalda y define.`
      : assister
        ? `La orden «${profile.label}» da fruto: ${assister.name} encuentra a ${shooter.name} y este no perdona.`
        : `La orden «${profile.label}» da fruto: ${shooter.name} se fabrica la ocasión y marca.`;
    return {
      ...base,
      kind: "goal",
      isGoal: true,
      scorerId: shooter.id,
      scorerName: shooter.name,
      assistId: assister?.id,
      assistName: assister?.name,
      event: {
        minute,
        team,
        type: "goal",
        scorerId: shooter.id,
        scorerName: shooter.name,
        assistId: assister?.id,
        assistName: assister?.name,
        detail,
      },
      detail,
    };
  }

  const outcomeRoll = rng();
  let kind: DirectorChanceKind =
    outcomeRoll < 0.45
      ? "save"
      : outcomeRoll < 0.57
        ? "woodwork"
        : side === "opponent"
          ? "counter"
          : "big_chance";
  if (kind === "save" && !keeper) kind = side === "opponent" ? "counter" : "big_chance";

  const detail =
    kind === "save"
      ? `${shooter.name} remata tras la orden «${profile.label}» y ${keeper?.name ?? "el portero"} salva el gol.`
      : kind === "woodwork"
        ? `${shooter.name} estrella el remate en el palo tras la orden «${profile.label}».`
        : kind === "counter"
          ? `Contra peligrosa tras la orden «${profile.label}»: ${shooter.name} llega con ventaja y perdona.`
          : `Ocasión clara de ${shooter.name} tras la orden «${profile.label}»; el remate se marcha fuera.`;

  const highlight: HighlightEvent =
    kind === "save" && keeper
      ? { minute, team, type: "save", playerId: keeper.id, playerName: keeper.name, detail }
      : {
          minute,
          team,
          type: kind === "woodwork" ? "woodwork" : "big_chance",
          playerId: shooter.id,
          playerName: shooter.name,
          detail,
        };

  return { ...base, kind, isGoal: false, highlight, detail };
}

function activeOrderNote(
  order: ActiveMatchOrder | null | undefined,
  minute: number,
): string | null {
  if (!order || !isOrderActive(order, minute)) return null;
  const { profile } = order;
  return (
    `Orden activa hasta el ${order.expiresMinute}': ${profile.label.toLowerCase()} — ` +
    `${categoryPhrase(profile.category)} (peligro propio ${levelWords(profile.ownDanger)}, ` +
    `contra ${levelWords(profile.opponentDanger)}, desgaste ${levelWords(profile.wear)}).`
  );
}

/**
 * Lectura táctica en una frase + recomendación, solo desde datos reales:
 * momentum, marcador, minuto, energía, ocasiones recientes y orden activa.
 */
export function buildTacticalReading(args: {
  minute: number;
  scoreDiff: number;
  momentum: number;
  avgEnergy: number;
  opponentEnergy?: number;
  activeOrder?: ActiveMatchOrder | null;
  userTeamName?: string;
  opponentName?: string;
  /** Ocasiones claras recientes (p. ej. últimos 15') de cada lado, si se conocen. */
  recentOwnChances?: number;
  recentOpponentChances?: number;
  subsRemaining?: number;
}): TacticalReading {
  const minute = finite(args.minute, 0);
  const scoreDiff = finite(args.scoreDiff, 0);
  const momentum = clamp(finite(args.momentum, 50), 0, 100);
  const energy = clamp(finite(args.avgEnergy, 75), 0, 100);
  const recentOwn = finite(args.recentOwnChances, 0);
  const recentOpponent = finite(args.recentOpponentChances, 0);
  const user = args.userTeamName ?? "Tu equipo";
  const rival = args.opponentName ?? "El rival";
  const order = args.activeOrder ?? null;
  const orderProfile = order && isOrderActive(order, minute) ? order.profile : null;

  const tension = Math.round(
    clamp(
      18 +
        Math.abs(momentum - 50) * 1.1 +
        (minute >= 70 && Math.abs(scoreDiff) <= 1 ? 22 : minute >= 55 ? 8 : 0) +
        (recentOwn + recentOpponent) * 6 +
        (orderProfile
          ? (orderProfile.ownChancePerMinute + orderProfile.opponentChancePerMinute) * 900
          : 0) +
        (energy < 55 ? 8 : 0),
      0,
      100,
    ),
  );

  let state: TacticalState;
  let label: string;
  let headline: string;
  let detail: string;

  if (momentum >= 68 && (recentOwn >= 2 || scoreDiff <= 0)) {
    state = "asedio";
    label = "Asedio";
    headline = `${user} está encerrando a ${rival.toLowerCase() === "el rival" ? "su rival" : rival}.`;
    detail = `Momentum ${Math.round(momentum)} y ${recentOwn} ocasión(es) reciente(s): el tramo se juega cerca del área rival.`;
  } else if (momentum <= 34 || recentOpponent >= 2) {
    state = "peligro";
    label = "Peligro";
    headline = `${rival} está llegando con demasiado peligro.`;
    detail =
      recentOpponent >= 2
        ? `${recentOpponent} ocasiones claras recientes del rival con momentum ${Math.round(momentum)}: el bloque está concediendo.`
        : `Momentum ${Math.round(momentum)}: el partido se está jugando demasiado cerca de tu área.`;
  } else if (scoreDiff > 0 && minute >= 70 && momentum < 58) {
    state = "aguantando";
    label = "Aguantando";
    headline = `${user} protege la ventaja en el tramo final.`;
    detail = `Ventaja de ${scoreDiff} gol(es) en el ${Math.round(minute)}' con energía media ${Math.round(energy)}: cada pérdida pesa.`;
  } else if (
    minute >= 68 &&
    ((recentOwn >= 2 && recentOpponent >= 2) ||
      (orderProfile !== null &&
        orderProfile.ownChancePerMinute + orderProfile.opponentChancePerMinute >= 0.02))
  ) {
    state = "partido-roto";
    label = "Partido roto";
    headline = "Ida y vuelta constante: el siguiente gol puede caer en cualquier área.";
    detail = `Ocasiones recientes ${recentOwn}-${recentOpponent} y momentum ${Math.round(momentum)} en el ${Math.round(minute)}'.`;
  } else if (momentum >= 56) {
    state = "creciendo";
    label = "Creciendo";
    headline = `${user} está ganando metros y ritmo.`;
    detail = `Momentum ${Math.round(momentum)} con energía media ${Math.round(energy)}: buen momento para insistir.`;
  } else if (momentum >= 45 && scoreDiff >= 0) {
    state = "control";
    label = "Control";
    headline = `${user} tiene el partido donde quiere.`;
    detail = `Momentum ${Math.round(momentum)} y marcador ${scoreDiff > 0 ? "a favor" : "igualado"} en el ${Math.round(minute)}'.`;
  } else {
    state = "equilibrado";
    label = "Equilibrado";
    headline = "Nadie se impone todavía en este tramo.";
    detail = `Momentum ${Math.round(momentum)}, energía media ${Math.round(energy)} y marcador ${scoreDiff === 0 ? "igualado" : scoreDiff > 0 ? "a favor" : "en contra"}.`;
  }

  let recommendation: TacticalReading["recommendation"] = null;
  const subsRemaining = finite(args.subsRemaining, 0);
  if (energy < 52 && subsRemaining > 0 && minute >= 55) {
    recommendation = {
      orderId: "rotate-next",
      text: `Energía media ${Math.round(energy)}: prepara piernas frescas y usa un cambio.`,
    };
  } else if (scoreDiff < 0 && minute >= 70 && orderProfile?.category !== "attack") {
    recommendation = {
      orderId: "all-out",
      text: "Marcador en contra en el tramo final: volcarse asumiendo la contra.",
    };
  } else if (scoreDiff > 0 && minute >= 72 && orderProfile?.category === "attack") {
    recommendation = {
      orderId: "close-game",
      text: "Ventaja en el tramo final con orden ofensiva activa: cerrar el partido.",
    };
  } else if (state === "peligro" && orderProfile?.category !== "defense") {
    recommendation = {
      orderId: "protect-center",
      text: "El rival encuentra el pasillo central: cerrar dentro y bajar el ritmo de ocasiones.",
    };
  } else if ((state === "asedio" || state === "creciendo") && scoreDiff <= 0 && energy >= 58) {
    recommendation = {
      orderId: "attack-width",
      text: "Dominio con piernas: atacar por bandas antes de que el rival se recomponga.",
    };
  } else if (scoreDiff > 0 && minute >= 68 && !orderProfile) {
    recommendation = {
      orderId: "close-possession",
      text: "Ventaja en el tramo final: dormir el partido con balón.",
    };
  }

  return {
    state,
    label,
    headline,
    detail,
    recommendation,
    tension,
    activeOrderNote: activeOrderNote(order, minute),
  };
}

/**
 * Alertas de banquillo desde el estado real de los jugadores en campo:
 * cansancio, amarilla con riesgo, nota baja, tocados y ventana de cambios.
 * Máximo 6, ordenadas por gravedad; no inventa jugadores ni datos.
 */
export function buildBenchAlerts(args: {
  minute: number;
  scoreDiff: number;
  momentum?: number;
  subsRemaining: number;
  players: BenchPlayerState[];
  activeOrder?: ActiveMatchOrder | null;
}): BenchAlert[] {
  const minute = finite(args.minute, 0);
  const subsRemaining = Math.max(0, Math.round(finite(args.subsRemaining, 0)));
  const players = (args.players ?? []).filter((player) => player && player.id && player.name);
  const alerts: BenchAlert[] = [];
  const severityRank = { urgent: 0, warning: 1, info: 2 } as const;

  const energies = players.map(playerEnergy);
  const avgEnergy = energies.length
    ? energies.reduce((sum, value) => sum + value, 0) / energies.length
    : 100;

  let fatigueAlerts = 0;
  const tired = [...players].sort((x, y) => playerEnergy(x) - playerEnergy(y));
  for (const player of tired) {
    const energy = playerEnergy(player);
    const threshold = minute >= 70 ? 62 : minute >= 50 ? 55 : 45;
    if (energy >= threshold || fatigueAlerts >= 3) continue;
    fatigueAlerts += 1;
    const severity: BenchAlert["severity"] =
      energy < 45 ? "urgent" : energy < 55 ? "warning" : "info";
    alerts.push({
      id: `fatigue-${player.id}`,
      kind: "fatigue",
      severity,
      playerId: player.id,
      playerName: player.name,
      title: `${player.name} está fundido`,
      detail: `Energía ${Math.round(energy)} en el ${Math.round(minute)}'${player.yellowCard ? " y además está amonestado" : ""}.`,
      suggestedAction:
        subsRemaining > 0
          ? "Cambio en la próxima ventana."
          : "Sin cambios: bajar su carga con la orden de revoluciones.",
    });
  }

  for (const player of players) {
    if (!player.yellowCard) continue;
    const energy = playerEnergy(player);
    const codes = positionCodes(player);
    const exposed = codes.some((code) => ["DFC", "LD", "LI", "MCD", "MC"].includes(code));
    if (!(energy < 65 || exposed || minute >= 60)) continue;
    alerts.push({
      id: `yellow-${player.id}`,
      kind: "yellow-risk",
      severity: energy < 50 ? "urgent" : "warning",
      playerId: player.id,
      playerName: player.name,
      title: `${player.name} juega con amarilla`,
      detail: `Amonestado con energía ${Math.round(energy)}${exposed ? " en una zona de duelos" : ""}: una entrada tarde lo deja fuera.`,
      suggestedAction:
        subsRemaining > 0 && minute >= 55
          ? "Valorar el cambio antes de que arriesgue la segunda."
          : "Protegerle: menos duelos y coberturas cercanas.",
    });
  }

  for (const player of players) {
    if (player.knock) {
      alerts.push({
        id: `knock-${player.id}`,
        kind: "knock",
        severity: "urgent",
        playerId: player.id,
        playerName: player.name,
        title: `${player.name} está tocado`,
        detail: "Arrastra molestias en este tramo del partido.",
        suggestedAction:
          subsRemaining > 0
            ? "Cambio preventivo cuanto antes."
            : "Sin cambios: recolocarle en una zona de menos esfuerzo.",
      });
    }
    const rating = player.matchRating;
    if (rating !== undefined && Number.isFinite(rating) && minute >= 45 && rating <= 5.8) {
      alerts.push({
        id: `rating-${player.id}`,
        kind: "low-rating",
        severity: rating <= 5.2 ? "warning" : "info",
        playerId: player.id,
        playerName: player.name,
        title: `${player.name} no está entrando en el partido`,
        detail: `Nota ${rating.toFixed(1)} en el ${Math.round(minute)}'.`,
        suggestedAction:
          subsRemaining > 0
            ? "Candidato claro al cambio."
            : "Ajustar su rol o su zona de recepción.",
      });
    }
  }

  if (players.length && avgEnergy < 55 && minute >= 55) {
    alerts.push({
      id: "team-energy",
      kind: "team-energy",
      severity: avgEnergy < 48 ? "urgent" : "warning",
      title: "El equipo se está quedando sin piernas",
      detail: `Energía media ${Math.round(avgEnergy)} en el ${Math.round(minute)}'${args.activeOrder && isOrderActive(args.activeOrder, minute) ? ` con la orden «${args.activeOrder.label}» activa` : ""}.`,
      suggestedAction:
        subsRemaining > 0
          ? "Piernas frescas y bajar revoluciones unos minutos."
          : "Dormir el partido: posesiones largas y menos carreras sin balón.",
    });
  }

  const hasRisk = alerts.some((alert) => alert.severity !== "info");
  if (minute >= 72 && subsRemaining > 0 && hasRisk) {
    alerts.push({
      id: "subs-window",
      kind: "subs-window",
      severity: "info",
      title: `Quedan ${subsRemaining} cambio(s) por usar`,
      detail: "Tramo final con alertas activas: la ventana de cambios no debería perderse.",
      suggestedAction: "Usar al menos un cambio en el próximo parón.",
    });
  } else if (minute >= 70 && subsRemaining === 0 && hasRisk) {
    alerts.push({
      id: "subs-window",
      kind: "subs-window",
      severity: "warning",
      title: "Sin cambios restantes",
      detail: "Hay alertas de cansancio o amarilla y ya no quedan sustituciones.",
      suggestedAction: "Gestionar con órdenes: cerrar dentro o bajar revoluciones.",
    });
  }

  return alerts
    .sort(
      (x, y) =>
        severityRank[x.severity] - severityRank[y.severity] || x.title.localeCompare(y.title),
    )
    .slice(0, 6);
}
