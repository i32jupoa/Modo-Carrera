/**
 * Materialización de un club pool ascendido (fase H).
 *
 * Antes, un club del pool que ascendía a una liga jugable entraba sin
 * plantilla: el motor le completaba el XI con promociones juveniles de
 * emergencia de media 48-52 contra ligas de 67-70, así que el descenso era
 * matemático y la rotación F2-F5 era decorativa. Este módulo genera, de
 * forma determinista, una plantilla profesional creíble para ese club:
 * media de XI en la zona baja-media de la liga destino (ni el farolillo
 * garantizado ni un aspirante), edades y posiciones coherentes y nombres
 * del país del club. La parte pura (objetivo y generación) vive aquí para
 * poder testearla sin el store; el registro en la partida está en
 * `src/lib/poolSquads.ts`.
 */
import { academyCountryLabel, getAcademyNamePool } from "@/lib/academy/academyNames";
import { POOL_TEAM_BY_ID, poolDivisionFor, type PoolTeam } from "./poolClubs";
import type { PosCode } from "@/lib/positions";

export type GeneratedPoolPlayer = {
  /** Id estable y único: `poolp-<club>-<temporada>-<n>`. */
  id: string;
  name: string;
  ovr: number;
  potential: number;
  age: number;
  birthdate: string;
  /** Posición principal en código del juego (GK, DFC, LD…). */
  position: PosCode;
  alternativePositions: PosCode[];
  nation: string;
  attributes: { PAC: number; SHO: number; PAS: number; DRI: number; DEF: number; PHY: number };
};

/** RNG determinista (mulberry32) sembrado por texto. */
export function poolSeededRandom(seedText: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 65;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export type PoolTargetInput = {
  /** Medias de XI de los clubes ya presentes en la liga destino. */
  leagueXiRatings: number[];
  /** Fuerza estimada del club pool (ficha F2). */
  poolRating: number;
  /** Mediana de fuerza del pool del que asciende. */
  poolMedianRating: number;
};

/**
 * Media de XI objetivo del ascendido: zona baja de la liga destino.
 * Parte del percentil 5 de la liga y se mueve según lo fuerte que sea el
 * club dentro de su pool, con suelo algo por debajo del peor XI de la
 * liga y techo en el percentil 25. Calibrado simulando temporadas con el
 * motor de xG: con objetivo en la mediana el ascendido sobrevivía el
 * 95 % de las veces (media tabla); aquí pelea la permanencia como un
 * ascendido real, sin volver al descenso matemático del XI 48-52.
 */
export function poolTargetXiRating(input: PoolTargetInput): number {
  const ratings = [...input.leagueXiRatings].filter(Number.isFinite).sort((a, b) => a - b);
  if (!ratings.length) return Math.max(55, Math.min(80, input.poolRating));
  const floor = ratings[0] - 1.5;
  const ceiling = quantile(ratings, 0.2);
  const base = quantile(ratings, 0.02);
  // Ventaja pool pequeña: ser el mejor del pool ya es lo que le hizo
  // ascender; contarla entera otra vez lo dejaba en media tabla.
  const poolEdge = (input.poolRating - input.poolMedianRating) * 0.1;
  return Math.round(Math.max(floor, Math.min(ceiling, base + poolEdge)) * 10) / 10;
}

/** Mediana de fuerza del pool que alimenta a una liga. */
export function poolMedianRating(parentLeague: string): number {
  const division = poolDivisionFor(parentLeague);
  if (!division?.clubs.length) return 65;
  const ratings = division.clubs.map((club) => club.rating).sort((a, b) => a - b);
  return quantile(ratings, 0.5);
}

type SlotPlan = { position: PosCode; alternatives: PosCode[]; delta: number; starter: boolean };

/**
 * Plantilla de 24: 3 porteros, 8 defensas, 9 centrocampistas y 4
 * delanteros, con alternativas para que el solver de alineaciones siempre
 * encuentre un XI legal sin promociones de emergencia. `delta` es la
 * desviación respecto a la media objetivo del XI.
 */
const SQUAD_PLAN: SlotPlan[] = [
  { position: "GK", alternatives: [], delta: 1, starter: true },
  { position: "GK", alternatives: [], delta: -4, starter: false },
  { position: "GK", alternatives: [], delta: -8, starter: false },
  { position: "DFC", alternatives: ["MCD"], delta: 2, starter: true },
  { position: "DFC", alternatives: [], delta: 0, starter: true },
  { position: "DFC", alternatives: ["LD"], delta: -3, starter: false },
  { position: "DFC", alternatives: ["LI"], delta: -5, starter: false },
  { position: "LD", alternatives: ["MD", "DFC"], delta: 0, starter: true },
  { position: "LD", alternatives: ["MD"], delta: -4, starter: false },
  { position: "LI", alternatives: ["MI", "DFC"], delta: -1, starter: true },
  { position: "LI", alternatives: ["MI"], delta: -5, starter: false },
  { position: "MCD", alternatives: ["MC", "DFC"], delta: 1, starter: true },
  { position: "MCD", alternatives: ["MC"], delta: -4, starter: false },
  { position: "MC", alternatives: ["MCD", "MCO"], delta: 2, starter: true },
  { position: "MC", alternatives: ["MD", "MI"], delta: -2, starter: false },
  { position: "MC", alternatives: ["MCD"], delta: -4, starter: false },
  { position: "MCO", alternatives: ["MC", "DC"], delta: 1, starter: true },
  { position: "MCO", alternatives: ["ED", "EI"], delta: -3, starter: false },
  { position: "MD", alternatives: ["ED", "MC"], delta: -3, starter: false },
  { position: "MI", alternatives: ["EI", "MC"], delta: -4, starter: false },
  { position: "ED", alternatives: ["MD", "DC"], delta: 1, starter: true },
  { position: "EI", alternatives: ["MI", "DC"], delta: 0, starter: true },
  { position: "DC", alternatives: ["MCO"], delta: 2, starter: true },
  { position: "DC", alternatives: ["ED", "EI"], delta: -3, starter: false },
];

function ageForSlot(slot: SlotPlan, random: () => number): number {
  const roll = random();
  if (slot.position === "GK")
    return slot.starter ? 25 + Math.floor(roll * 9) : 20 + Math.floor(roll * 12);
  if (!slot.starter) return 19 + Math.floor(roll * 11); // banquillo más joven
  if (["DFC", "LD", "LI", "MCD"].includes(slot.position)) return 23 + Math.floor(roll * 10);
  return 21 + Math.floor(roll * 10);
}

function attributesFor(position: PosCode, ovr: number, random: () => number) {
  const jitter = () => Math.round((random() - 0.5) * 8);
  const clamp = (value: number) => Math.max(35, Math.min(95, Math.round(value)));
  switch (position) {
    case "GK":
      return {
        PAC: clamp(ovr - 25 + jitter()),
        SHO: clamp(30 + jitter()),
        PAS: clamp(ovr - 8 + jitter()),
        DRI: clamp(ovr - 20 + jitter()),
        DEF: clamp(ovr + 2 + jitter()),
        PHY: clamp(ovr - 2 + jitter()),
      };
    case "DFC":
      return {
        PAC: clamp(ovr - 10 + jitter()),
        SHO: clamp(ovr - 28 + jitter()),
        PAS: clamp(ovr - 7 + jitter()),
        DRI: clamp(ovr - 14 + jitter()),
        DEF: clamp(ovr + 3 + jitter()),
        PHY: clamp(ovr + 2 + jitter()),
      };
    case "LD":
    case "LI":
      return {
        PAC: clamp(ovr + 4 + jitter()),
        SHO: clamp(ovr - 22 + jitter()),
        PAS: clamp(ovr - 3 + jitter()),
        DRI: clamp(ovr - 6 + jitter()),
        DEF: clamp(ovr + jitter()),
        PHY: clamp(ovr - 5 + jitter()),
      };
    case "MCD":
      return {
        PAC: clamp(ovr - 9 + jitter()),
        SHO: clamp(ovr - 18 + jitter()),
        PAS: clamp(ovr - 1 + jitter()),
        DRI: clamp(ovr - 8 + jitter()),
        DEF: clamp(ovr + 2 + jitter()),
        PHY: clamp(ovr + 1 + jitter()),
      };
    case "MC":
      return {
        PAC: clamp(ovr - 6 + jitter()),
        SHO: clamp(ovr - 12 + jitter()),
        PAS: clamp(ovr + 3 + jitter()),
        DRI: clamp(ovr - 2 + jitter()),
        DEF: clamp(ovr - 8 + jitter()),
        PHY: clamp(ovr - 6 + jitter()),
      };
    case "MCO":
      return {
        PAC: clamp(ovr - 2 + jitter()),
        SHO: clamp(ovr - 6 + jitter()),
        PAS: clamp(ovr + 3 + jitter()),
        DRI: clamp(ovr + 2 + jitter()),
        DEF: clamp(ovr - 22 + jitter()),
        PHY: clamp(ovr - 10 + jitter()),
      };
    case "MD":
    case "MI":
    case "ED":
    case "EI":
      return {
        PAC: clamp(ovr + 6 + jitter()),
        SHO: clamp(ovr - 8 + jitter()),
        PAS: clamp(ovr - 2 + jitter()),
        DRI: clamp(ovr + 3 + jitter()),
        DEF: clamp(ovr - 20 + jitter()),
        PHY: clamp(ovr - 9 + jitter()),
      };
    default: // DC
      return {
        PAC: clamp(ovr + 2 + jitter()),
        SHO: clamp(ovr + 3 + jitter()),
        PAS: clamp(ovr - 10 + jitter()),
        DRI: clamp(ovr - 3 + jitter()),
        DEF: clamp(ovr - 26 + jitter()),
        PHY: clamp(ovr - 3 + jitter()),
      };
  }
}

export type GeneratePoolSquadInput = {
  teamId: string;
  /** Liga destino (jugable o la propia división pool materializada). */
  leagueId: string;
  targetXi: number;
  seasonStartYear: number;
  /** Semilla de la carrera: misma partida + mismo ascenso = misma plantilla. */
  seed: number | string;
  /** Cuántos jugadores generar (24 = plantilla completa; menos = reposición). */
  count?: number;
  /** Desplazamiento de ids/nombres para reposiciones de temporadas siguientes. */
  batch?: number;
  /** Posiciones concretas a reponer; si falta, se usa el plan completo. */
  positions?: PosCode[];
};

/**
 * Genera la plantilla (o una reposición) de un club pool. Determinista por
 * (semilla, club, temporada, lote): recargar o repetir el rollover no
 * cambia los jugadores ya materializados.
 */
export function generatePoolSquad(input: GeneratePoolSquadInput): GeneratedPoolPlayer[] {
  const team: PoolTeam | undefined = POOL_TEAM_BY_ID.get(input.teamId);
  const parentLeague = input.leagueId.startsWith("pool-")
    ? input.leagueId.slice("pool-".length)
    : input.leagueId;
  const division = poolDivisionFor(parentLeague);
  const country =
    input.teamId === "mamelodisundowns" ? "Sudáfrica" : (division?.country ?? "España");
  const namePool = getAcademyNamePool(country);
  const nation = academyCountryLabel(country);
  const random = poolSeededRandom(
    `${input.seed}|${input.teamId}|${input.seasonStartYear}|${input.batch ?? 0}|pool-squad`,
  );

  const plan: SlotPlan[] = input.positions?.length
    ? input.positions.map((position) => {
        const template = SQUAD_PLAN.find((slot) => slot.position === position);
        return template
          ? { ...template, delta: -3, starter: false }
          : { position, alternatives: [], delta: -3, starter: false };
      })
    : SQUAD_PLAN.slice(0, input.count ?? SQUAD_PLAN.length);

  const usedNames = new Set<string>();
  const players: GeneratedPoolPlayer[] = plan.map((slot, index) => {
    let name = "";
    for (let attempt = 0; attempt < 40; attempt++) {
      const first = namePool.first[Math.floor(random() * namePool.first.length)];
      const last = namePool.last[Math.floor(random() * namePool.last.length)];
      name = `${first} ${last}`;
      if (!usedNames.has(name)) break;
    }
    usedNames.add(name);
    const age = ageForSlot(slot, random);
    const ovr = Math.max(
      45,
      Math.min(92, Math.round(input.targetXi + slot.delta + (random() - 0.5) * 2)),
    );
    const potential =
      age <= 21
        ? ovr + 3 + Math.floor(random() * 6)
        : age <= 25
          ? ovr + Math.floor(random() * 4)
          : age <= 29
            ? ovr + Math.floor(random() * 2)
            : ovr;
    const birthYear = input.seasonStartYear - age;
    const birthMonth = 1 + Math.floor(random() * 12);
    const birthDay = 1 + Math.floor(random() * 28);
    return {
      id: `poolp-${input.teamId}-${input.seasonStartYear}-${input.batch ?? 0}-${index}`,
      name,
      ovr,
      potential: Math.min(94, potential),
      age,
      birthdate: `${birthYear}-${String(birthMonth).padStart(2, "0")}-${String(birthDay).padStart(2, "0")}`,
      position: slot.position,
      alternativePositions: slot.alternatives,
      nation,
      attributes: attributesFor(slot.position, ovr, random),
    };
  });

  // Ajuste fino: la media del XI titular del plan debe clavar el objetivo
  // (el redondeo por jugador puede desviarla ±1).
  if (!input.positions?.length && players.length >= 11) {
    const starters = players.filter((_, index) => plan[index].starter);
    if (starters.length === 11) {
      const mean = starters.reduce((sum, player) => sum + player.ovr, 0) / 11;
      const shift = Math.round(input.targetXi - mean);
      if (shift !== 0) {
        for (const player of players) {
          player.ovr = Math.max(45, Math.min(92, player.ovr + shift));
          player.potential = Math.max(player.ovr, Math.min(94, player.potential + shift));
        }
      }
    }
  }
  void team;
  return players;
}

/** Media del mejor XI posible (aprox.: mejor portero + 10 mejores de campo). */
export function xiMeanRating(ovrs: Array<{ ovr: number; isGoalkeeper: boolean }>): number {
  const keepers = ovrs.filter((entry) => entry.isGoalkeeper).sort((a, b) => b.ovr - a.ovr);
  const field = ovrs.filter((entry) => !entry.isGoalkeeper).sort((a, b) => b.ovr - a.ovr);
  const xi = [...keepers.slice(0, 1), ...field.slice(0, 10)];
  if (!xi.length) return 0;
  return xi.reduce((sum, entry) => sum + entry.ovr, 0) / xi.length;
}
