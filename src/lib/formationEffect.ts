/**
 * Efecto real de la formación en el motor (2026-12-29).
 *
 * Antes la formación era solo una etiqueta: con el mismo once y la misma
 * semilla, 5-3-2, 4-2-4 y 3-4-3 daban resultado, xG y goleadores
 * idénticos en motor rápido y detallado, y cada jugador remataba según su
 * demarcación natural aunque jugara en otro hueco.
 *
 * Ahora el dibujo mueve el partido con contrapartida y topes, igual para
 * usuario y CPU en vivo original, detallado y fondo:
 * - Más defensas protegen y generan menos; más delanteros atacan y
 *   conceden más; centro del campo poblado controla posesión y ocasiones;
 *   bandas con carrileros/extremos atacan por fuera.
 * - Interacción acotada con la formación rival: superioridad en medio,
 *   banda desbordada y delanteros contra centrales.
 * - El hueco cuenta: quien juega fuera de sitio rinde menos y remata/asiste
 *   según el hueco que ocupa, no según su demarcación natural.
 *
 * Referencia neutra exacta: 4-4-2 (4 defensas, 4 medios, 2 delanteros).
 * Sin formación conocida se usa esa referencia, así que saves antiguos y
 * llamadores sin formación no cambian.
 */
import type { Player } from "@/data/players";
import {
  FORMATION_COORDINATES,
  slotPosCode,
  type FormationName,
} from "@/lib/formations";
import type { PosCode } from "@/lib/positions";

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export type FormationProfile = {
  formation: FormationName;
  /** Códigos de hueco en orden de once (gk primero). */
  slots: PosCode[];
  defenders: number;
  midfielders: number;
  attackers: number;
  /** Huecos de banda: laterales, carrileros, interiores y extremos. */
  wide: number;
  /** Interiores/extremos (MI/MD/EI/ED), sin laterales. */
  wideAttackers: number;
  /** Huecos centrales de medio campo: MCD/MC/MCO. */
  centralMidfielders: number;
  wingbacks: number;
  strikers: number;
  attackingMidfielders: number;
};

const WIDE_CODES = new Set<PosCode>(["LI", "LD", "MI", "MD", "EI", "ED"]);
const CENTRAL_MID_CODES = new Set<PosCode>(["MCD", "MC", "MCO"]);

const PROFILE_CACHE = new Map<string, FormationProfile>();

export function formationProfile(
  formation?: FormationName | string | null,
): FormationProfile {
  const name = (
    formation && formation in FORMATION_COORDINATES
      ? formation
      : "Táctica 4-4-2"
  ) as FormationName;
  const cached = PROFILE_CACHE.get(name);
  if (cached) return cached;
  const coords = FORMATION_COORDINATES[name];
  const keys = Object.keys(coords);
  const slots = keys.map(slotPosCode);
  const profile: FormationProfile = {
    formation: name,
    slots,
    defenders: keys.filter((key) => coords[key].role === "DEF").length,
    midfielders: keys.filter((key) => coords[key].role === "MID").length,
    attackers: keys.filter((key) => coords[key].role === "ATT").length,
    wide: slots.filter((code) => WIDE_CODES.has(code)).length,
    wideAttackers: slots.filter((code) => ["MI", "MD", "EI", "ED"].includes(code)).length,
    centralMidfielders: slots.filter((code) => CENTRAL_MID_CODES.has(code)).length,
    wingbacks: keys.filter((key) => /^lwb|rwb/.test(key)).length,
    strikers: slots.filter((code) => code === "DC").length,
    attackingMidfielders: slots.filter((code) => code === "MCO").length,
  };
  PROFILE_CACHE.set(name, profile);
  return profile;
}

export type FormationModifiers = {
  attack: number;
  defense: number;
  possession: number;
  chanceCreation: number;
  defensiveRisk: number;
  crossThreat: number;
  centralThreat: number;
  counterThreat: number;
  stamina: number;
  foulRisk: number;
  /** Cuánto abre (positivo) o cierra (negativo) el partido entero. */
  openness: number;
};

/**
 * Modificadores del dibujo frente al 4-4-2 neutro exacto.
 *
 * Recalibración (auditoría sistemas/datos): la superioridad en el medio
 * se contaba por varias vías a la vez —posesión convertida en fuerza,
 * riesgo defensivo, amenaza central y tres términos del factor de xG—
 * y la familia de medio poblado (3-4-2-1, 4-3-2-1, 4-5-1…) sacaba
 * ~+3,5 puntos por temporada gratis con onces iguales, mientras el
 * 4-2-4 perdía ~-2,6. Ahora el medio poblado cuenta UNA vez, en
 * `formationMatchupFactor` con tope ±2 %; la posesión del dibujo se
 * pinta en la estadística vía `formationPossessionDelta` sin convertirse
 * en fuerza, y el resto de vías solo redistribuye: más delanteros
 * abren el partido para los dos, más defensas lo cierran para los dos.
 */
export function formationModifiers(
  formation?: FormationName | string | null,
): FormationModifiers {
  const p = formationProfile(formation);
  const defs = p.defenders - 4;
  const mids = p.midfielders - 4;
  const atts = p.attackers - 2;
  const wide = p.wide - 4;
  const central = p.centralMidfielders - 2;
  return {
    attack: clamp(1 + atts * 0.04 - defs * 0.015 + wide * 0.006, 0.9, 1.12),
    defense: clamp(1 + defs * 0.035 - atts * 0.022, 0.9, 1.12),
    // La posesión del dibujo ya entra en la estadística de posesión
    // (formationPossessionDelta); aquí no suma fuerza otra vez.
    possession: 1,
    chanceCreation: clamp(1 + atts * 0.03 + wide * 0.008 - defs * 0.01, 0.92, 1.1),
    defensiveRisk: clamp(1 - defs * 0.05 + atts * 0.045, 0.85, 1.15),
    // Estilo de ocasión, no volumen gratis: centro y banda se compensan.
    crossThreat: clamp((p.wideAttackers - 2) * 0.03 + p.wingbacks * 0.04, -0.08, 0.12),
    centralThreat: clamp(central * 0.025 - (p.wideAttackers - 2) * 0.01, -0.06, 0.09),
    counterThreat: clamp(atts * 0.015 - defs * 0.005, -0.04, 0.05),
    stamina: clamp(1 + p.wingbacks * 0.02 + (p.wideAttackers - 2) * 0.005, 0.98, 1.05),
    foulRisk: clamp(1 + (defs + mids) * 0.012 - atts * 0.008, 0.95, 1.06),
    openness: clamp(atts * 0.012 - defs * 0.01, -0.03, 0.04),
  };
}

/**
 * Interacción formación contra formación, acotada a ±2 % de xG. Es la
 * ÚNICA vía por la que la superioridad en el medio suma fuerza (antes
 * sumaba también en posesión, riesgo y factor de xG); la banda
 * desbordada contra defensa de tres se mantiene como matiz. Simétrica:
 * lo que gana uno lo pierde el otro.
 */
export function formationMatchupFactor(
  own?: FormationName | string | null,
  opponent?: FormationName | string | null,
): number {
  const a = formationProfile(own);
  const b = formationProfile(opponent);
  let factor = 1;
  factor += (a.midfielders - b.midfielders) * 0.007;
  factor += (a.centralMidfielders - b.centralMidfielders) * 0.0035;
  if (a.wideAttackers >= 4 && b.defenders <= 3) factor += 0.01;
  if (b.wideAttackers >= 4 && a.defenders <= 3) factor -= 0.01;
  return clamp(factor, 0.98, 1.02);
}

/**
 * Factores de xG ya combinados para un equipo contra el rival: lo que crea
 * su dibujo y lo que concede el dibujo rival. 4-4-2 contra 4-4-2 = 1 exacto.
 * 5-3-2 cierra ambos lados; 4-2-4 abre ambos; nadie gana siempre.
 */
export function formationXgFactor(
  own?: FormationName | string | null,
  opponent?: FormationName | string | null,
): number {
  const a = formationProfile(own);
  const b = formationProfile(opponent);
  // Sin término de medios: su superioridad ya cuenta en el matchup.
  // Abrir (delanteros) crea algo menos de lo que concede y cerrar
  // (defensas) concede algo menos de lo que deja de crear, para que el
  // volumen total no regale puntos por convertir empates en victorias
  // ni los quite por cerrarse: con onces iguales ningún dibujo domina.
  const creation = 1 + (a.attackers - 2) * 0.038 - (a.defenders - 4) * 0.02;
  const concededByOpponent =
    1 - (b.defenders - 4) * 0.042 + (b.attackers - 2) * 0.03;
  return clamp(
    creation * concededByOpponent * formationMatchupFactor(own, opponent),
    0.88,
    1.14,
  );
}

/** Puntos de posesión que mueve el centro del campo frente al rival. */
export function formationPossessionDelta(
  home?: FormationName | string | null,
  away?: FormationName | string | null,
): number {
  const a = formationProfile(home);
  const b = formationProfile(away);
  return clamp(
    (a.midfielders - b.midfielders) * 1.6 +
      (a.centralMidfielders - b.centralMidfielders) * 1.2,
    -6,
    6,
  );
}

const LINE_OF: Record<string, number> = {
  GK: 0,
  DFC: 1,
  LD: 1,
  LI: 1,
  MCD: 2,
  MC: 2,
  MCO: 2,
  MD: 2,
  MI: 2,
  ED: 3,
  EI: 3,
  DC: 3,
};
const SIDE_PAIRS: Record<string, string> = {
  LD: "LI",
  LI: "LD",
  MD: "MI",
  MI: "MD",
  ED: "EI",
  EI: "ED",
};

/**
 * Encaje del jugador en el hueco que ocupa: 1 en su demarcación, algo menos
 * en su línea o a pierna cambiada, menos en línea vecina y bastante menos
 * lejos de sitio. Portero y jugador de campo no se intercambian gratis.
 */
export function slotFit(player: Pick<Player, "positions">, slot: PosCode): number {
  const positions = (player.positions ?? []) as PosCode[];
  if (positions.includes(slot)) return 1;
  if (slot === "GK" || positions.includes("GK")) return 0.55;
  const slotLine = LINE_OF[slot] ?? 2;
  let best = 0.82;
  for (const position of positions) {
    if (SIDE_PAIRS[position] === slot) best = Math.max(best, 0.94);
    const distance = Math.abs((LINE_OF[position] ?? 2) - slotLine);
    if (distance === 0) best = Math.max(best, 0.96);
    else if (distance === 1) best = Math.max(best, 0.9);
  }
  return best;
}

/** Penalización de media efectiva por jugar fuera de sitio (0 en su hueco). */
export function slotRatingPenalty(
  player: Pick<Player, "positions">,
  slot: PosCode,
): number {
  return (1 - slotFit(player, slot)) * 18;
}

/**
 * Peso rematador del hueco, misma tabla que la demarcación natural: un
 * delantero puesto de lateral remata como lateral improvisado y un lateral
 * puesto de delantero llega como delantero, con su penalización de encaje.
 */
export function slotScorerFactor(
  player: Pick<Player, "positions">,
  slot: PosCode,
): number {
  const table: Record<string, number> = {
    DC: 11.5,
    ED: 8.4,
    EI: 8.4,
    MCO: 5.0,
    MD: 4.7,
    MI: 4.7,
    MC: 1.6,
    MCD: 1.1,
    LD: 0.8,
    LI: 0.8,
    DFC: 0.55,
    GK: 0,
  };
  return (table[slot] ?? 0) * slotFit(player, slot);
}

export function slotAssistFactor(
  player: Pick<Player, "positions">,
  slot: PosCode,
): number {
  const table: Record<string, number> = {
    MCO: 4.6,
    ED: 4.6,
    EI: 4.6,
    MD: 4.0,
    MI: 4.0,
    MC: 2.6,
    MCD: 1.9,
    DC: 1.9,
    LD: 1.3,
    LI: 1.3,
    DFC: 0.5,
    GK: 0,
  };
  return (table[slot] ?? 0) * slotFit(player, slot);
}

/** Qué ganas y qué cedes, en palabras claras para donde se elige formación. */
export function formationDescription(
  formation?: FormationName | string | null,
): { advantage: string; risk: string } {
  const p = formationProfile(formation);
  const parts: string[] = [];
  const risks: string[] = [];
  if (p.defenders >= 5) {
    parts.push("cinco atrás protegen el área y conceden menos");
    risks.push("generas menos ocasiones");
  } else if (p.defenders <= 3) {
    parts.push("un defensa más arriba para atacar y poblar el medio");
    risks.push("las bandas quedan expuestas si te desbordan");
  }
  if (p.attackers >= 3) {
    parts.push("más delanteros, más remate y más ocasiones");
    risks.push("concedes más a la espalda");
  } else if (p.attackers <= 1) {
    parts.push("un solo punta y más gente para controlar");
    risks.push("te cuesta llegar y rematar");
  }
  if (p.midfielders >= 5) {
    parts.push("centro del campo poblado: más posesión y control");
  } else if (p.midfielders <= 2) {
    risks.push("medio campo despoblado: pierdes posesión y segundas jugadas");
  }
  if (p.wideAttackers >= 4 || p.wingbacks >= 2)
    parts.push("bandas con carrileros o extremos para atacar por fuera");
  if (!parts.length) parts.push("equilibrio entre proteger y atacar");
  if (!risks.length) risks.push("no refuerza ninguna fase en especial");
  const sentence = (items: string[]) =>
    items.join("; ").replace(/^./, (letter) => letter.toUpperCase()) + ".";
  return { advantage: sentence(parts), risk: sentence(risks) };
}
