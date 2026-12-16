/**
 * Ajustes por partida (fase J, P1-5).
 *
 * Contrato compartido con la UI de creación/ajustes: cada SaveGame lleva
 * `settings?: GameSettings`; los saves antiguos sin ajustes se normalizan
 * a DEFAULT_SETTINGS al cargar (ver `loadSave` en store.ts).
 *
 * Efectos reales (no cosméticos):
 *  - `simDifficulty`: puntos de fuerza efectiva que gana/pierde el RIVAL
 *    del usuario en `expectedGoals` (simulation.ts). Solo afecta a
 *    partidos en los que juega el equipo del usuario; el fondo IA-vs-IA
 *    no cambia, así la calibración de liga de la fase C se conserva.
 *  - `marketDifficulty`: multiplicador de los escalones de precio
 *    (mínimo/esperado/ideal/lista) en `valuePlayer` (MarketValuation.ts)
 *    cuando el comprador es el club del usuario. Las operaciones IA-vs-IA
 *    no cambian.
 *  - `matchSpeed`: velocidad inicial de reproducción en match.tsx
 *    (el usuario puede seguir cambiándola durante el partido).
 *  - `managerName`, `textSize`, `tutorialDone`: modelo persistente; su
 *    presentación la hace la UI de ajustes.
 *
 * Registro activo: el motor de simulación y el de mercado resuelven
 * partidos/ofertas en decenas de sitios que no reciben el SaveGame.
 * En vez de enhebrar los ajustes por todas esas firmas, store.ts publica
 * aquí los ajustes de la partida activa al cargar/guardar/crear
 * (`setActiveGameSettings`) y los motores consultan el registro. Sin
 * partida activa (tests de fondo, calibraciones) el registro está en
 * normal: delta 0 y multiplicador 1, es decir, comportamiento anterior.
 */

export type GameSettings = {
  managerName: string;
  simDifficulty: "facil" | "normal" | "dificil" | "leyenda";
  marketDifficulty: "facil" | "normal" | "dificil";
  matchSpeed: 1 | 2 | 4;
  textSize: "normal" | "grande";
  tutorialDone: boolean;
};

export const DEFAULT_SETTINGS: GameSettings = {
  managerName: "",
  simDifficulty: "normal",
  marketDifficulty: "normal",
  matchSpeed: 1,
  textSize: "normal",
  tutorialDone: false,
};

const SIM_DIFFICULTIES: ReadonlySet<string> = new Set(["facil", "normal", "dificil", "leyenda"]);
const MARKET_DIFFICULTIES: ReadonlySet<string> = new Set(["facil", "normal", "dificil"]);

/**
 * Normaliza cualquier valor (save antiguo sin ajustes, JSON importado,
 * ajustes parciales de la UI) a un GameSettings completo y válido.
 * Nunca lanza: lo desconocido cae al valor por defecto.
 */
export function normalizeSettings(partial?: unknown): GameSettings {
  const raw =
    partial && typeof partial === "object" && !Array.isArray(partial)
      ? (partial as Record<string, unknown>)
      : {};
  const managerName =
    typeof raw.managerName === "string" ? raw.managerName.trim().slice(0, 40) : "";
  const simDifficulty = SIM_DIFFICULTIES.has(raw.simDifficulty as string)
    ? (raw.simDifficulty as GameSettings["simDifficulty"])
    : DEFAULT_SETTINGS.simDifficulty;
  const marketDifficulty = MARKET_DIFFICULTIES.has(raw.marketDifficulty as string)
    ? (raw.marketDifficulty as GameSettings["marketDifficulty"])
    : DEFAULT_SETTINGS.marketDifficulty;
  const matchSpeed =
    raw.matchSpeed === 2 || raw.matchSpeed === 4 ? raw.matchSpeed : DEFAULT_SETTINGS.matchSpeed;
  const textSize = raw.textSize === "grande" ? "grande" : DEFAULT_SETTINGS.textSize;
  return {
    managerName,
    simDifficulty,
    marketDifficulty,
    matchSpeed,
    textSize,
    tutorialDone: raw.tutorialDone === true,
  };
}

/**
 * Puntos de fuerza efectiva del rival del usuario según la dificultad de
 * simulación. 0 en normal (calibración intacta); en fácil el rival rinde
 * como un equipo ~3 puntos más flojo, en leyenda ~5,5 más fuerte (una
 * brecha de 5 puntos de media ya mueve el xG de forma clara sin convertir
 * cada partido en un trámite: ver curva de expectedGoals).
 */
export function simDifficultyStrengthDelta(s: GameSettings): number {
  switch (normalizeSettings(s).simDifficulty) {
    case "facil":
      return -3;
    case "dificil":
      return 3;
    case "leyenda":
      return 5.5;
    default:
      return 0;
  }
}

/**
 * Multiplicador de precios/exigencia cuando el usuario compra.
 * 1 en normal; fácil abarata un 15 %, difícil encarece un 20 %.
 */
export function marketDifficultyPriceMultiplier(s: GameSettings): number {
  switch (normalizeSettings(s).marketDifficulty) {
    case "facil":
      return 0.85;
    case "dificil":
      return 1.2;
    default:
      return 1;
  }
}

/** Velocidad de reproducción inicial del partido en vivo (match.tsx). */
export function matchSpeedFromSettings(partial?: unknown): 1 | 2 | 4 {
  return normalizeSettings(partial).matchSpeed;
}

// ---------------------------------------------------------------------------
// Registro de la partida activa (ver cabecera del fichero)
// ---------------------------------------------------------------------------

let activeSettings: GameSettings = { ...DEFAULT_SETTINGS };
let activeUserTeamId: string | null = null;

/** Publica los ajustes de la partida activa. Lo llama store.ts. */
export function setActiveGameSettings(
  settings: unknown,
  myTeamId: string | null | undefined,
): void {
  activeSettings = normalizeSettings(settings);
  activeUserTeamId = typeof myTeamId === "string" && myTeamId ? myTeamId : null;
}

/** Sin partida activa: vuelta a normal (delta 0, multiplicador 1). */
export function clearActiveGameSettings(): void {
  activeSettings = { ...DEFAULT_SETTINGS };
  activeUserTeamId = null;
}

export function getActiveGameSettings(): { settings: GameSettings; myTeamId: string | null } {
  return { settings: { ...activeSettings }, myTeamId: activeUserTeamId };
}

/**
 * Delta de fuerza que se suma a `teamId` en un partido: solo el rival del
 * usuario lo recibe (positivo en difícil/leyenda, negativo en fácil).
 * El equipo del usuario y los partidos IA-vs-IA devuelven 0.
 */
export function activeSimStrengthDeltaFor(teamId: string | null | undefined): number {
  if (!teamId || !activeUserTeamId || teamId === activeUserTeamId) return 0;
  return simDifficultyStrengthDelta(activeSettings);
}

/**
 * Multiplicador de precio si `buyerClubId` es el club del usuario; 1 en
 * cualquier otro caso (mercado IA-vs-IA intacto).
 */
export function activeMarketPriceMultiplierFor(buyerClubId: string | null | undefined): number {
  if (!buyerClubId || !activeUserTeamId || buyerClubId !== activeUserTeamId) return 1;
  return marketDifficultyPriceMultiplier(activeSettings);
}
