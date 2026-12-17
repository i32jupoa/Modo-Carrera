/**
 * Sistema dinámico de progresión/regresión de jugadores.
 *
 * Principios:
 * - La media evoluciona durante la temporada, no solo en verano.
 * - El potencial es una estimación dinámica de la media que el jugador podría alcanzar; no es un techo rígido.
 * - Un jugador con media baja y la misma proyección estimada crece más rápido porque tiene
 *   más margen de desarrollo.
 * - Edad, rendimiento, producción ofensiva, minutos, MVP, forma y lesiones
 *   largas modifican la velocidad de crecimiento.
 * - Los atributos técnicos evolucionan junto a la media, con especialización
 *   según la posición.
 */

import type { DynamicPlayerStats, PlayerAttributeRatings, SeasonStats } from "@/types/playerStats";
import type { PosCode } from "@/lib/positions";

const ATTRIBUTE_KEYS: Array<keyof PlayerAttributeRatings> = [
  "PAC",
  "SHO",
  "PAS",
  "DRI",
  "DEF",
  "PHY",
];

export function normalizeDynamicStats(
  raw: Partial<DynamicPlayerStats> | null | undefined,
  baseOVR = 70,
  basePotential = Math.min(99, baseOVR + 10),
  baseAttributes?: Partial<PlayerAttributeRatings>,
): DynamicPlayerStats {
  const source = raw ?? {};
  const n = (value: unknown, fallback = 0) =>
    Number.isFinite(Number(value)) ? Number(value) : fallback;
  const arr = (value: unknown): any[] => (Array.isArray(value) ? value : []);

  const fallbackAttributes: PlayerAttributeRatings = {
    PAC: n(baseAttributes?.PAC, baseOVR),
    SHO: n(baseAttributes?.SHO, baseOVR),
    PAS: n(baseAttributes?.PAS, baseOVR),
    DRI: n(baseAttributes?.DRI, baseOVR),
    DEF: n(baseAttributes?.DEF, baseOVR),
    PHY: n(baseAttributes?.PHY, baseOVR),
  };

  const sourceAttributes = (source as any).attributes ?? {};
  const attributes: PlayerAttributeRatings = {
    PAC: Math.max(1, Math.min(99, n(sourceAttributes.PAC, fallbackAttributes.PAC))),
    SHO: Math.max(1, Math.min(99, n(sourceAttributes.SHO, fallbackAttributes.SHO))),
    PAS: Math.max(1, Math.min(99, n(sourceAttributes.PAS, fallbackAttributes.PAS))),
    DRI: Math.max(1, Math.min(99, n(sourceAttributes.DRI, fallbackAttributes.DRI))),
    DEF: Math.max(1, Math.min(99, n(sourceAttributes.DEF, fallbackAttributes.DEF))),
    PHY: Math.max(1, Math.min(99, n(sourceAttributes.PHY, fallbackAttributes.PHY))),
  };

  // Conservamos los decimales del OVR dinámico. La interfaz sigue mostrando
  // un entero, pero el motor acumula la evolución real mes a mes y entre temporadas.
  const currentOVR = clamp(n(source.currentOVR, baseOVR), 50, 99);
  // Saves creados antes del sistema de progresión persistente podían mover
  // `baseOVR` al final de cada temporada. Cuando falta `lastProgressionDelta`
  // sabemos que aún no llevan el nuevo esquema y restauramos como referencia
  // la media real del dataset.
  const legacyProgression = !Object.prototype.hasOwnProperty.call(source, "lastProgressionDelta");
  const normalizedBase = Math.round(
    Math.max(50, Math.min(99, legacyProgression ? baseOVR : n(source.baseOVR, baseOVR))),
  );
  // El potencial es una previsión, no un límite: puede quedar por debajo o por encima
  // de la media actual y reajustarse con la evolución del jugador.
  const normalizedPotential = clamp(n(source.potentialOVR, basePotential), 50, 99);

  return {
    seasonGoals: n(source.seasonGoals),
    seasonAssists: n(source.seasonAssists),
    seasonAppearances: n(source.seasonAppearances),
    seasonMinutes: n(source.seasonMinutes),
    seasonMVPs: n(source.seasonMVPs),
    seasonCleanSheets: n(source.seasonCleanSheets),
    seasonAverageRating: n(source.seasonAverageRating, 6),
    seasonRatingTotal: n(source.seasonRatingTotal),
    seasonRatingCount: n(source.seasonRatingCount),
    seasonTrophies: n(source.seasonTrophies),
    monthlyStats: arr(source.monthlyStats).map((m: any) => ({
      month: n(m?.month),
      year: n(m?.year),
      goals: n(m?.goals),
      assists: n(m?.assists),
      appearances: n(m?.appearances),
      averageRating: n(m?.averageRating, 6),
      mvpCount: n(m?.mvpCount),
      cleanSheets: n(m?.cleanSheets),
      ratingTotal: n(m?.ratingTotal),
      ratingCount: n(m?.ratingCount),
      teamId: typeof m?.teamId === "string" ? m.teamId : undefined,
      ovr: Number.isFinite(Number(m?.ovr)) ? clamp(Number(m.ovr), 50, 99) : undefined,
    })),
    currentOVR,
    baseOVR: normalizedBase,
    potentialOVR: Math.round(normalizedPotential),
    attributes,
    formHistory: arr(source.formHistory)
      .map((v) => n(v))
      .slice(-10),
    careerSeasons: arr(source.careerSeasons) as SeasonStats[],
    lastProgressionMonth: n(source.lastProgressionMonth, -1),
    lastProgressionYear: n(source.lastProgressionYear, -1),
    lastProgressionDelta: n(source.lastProgressionDelta),
    lastProgressionDate:
      typeof source.lastProgressionDate === "string" ? source.lastProgressionDate : undefined,
    lastProgressionReason:
      typeof source.lastProgressionReason === "string" ? source.lastProgressionReason : undefined,
    lastSeasonEndSeason: n(source.lastSeasonEndSeason),
  };
}

function ageGrowthFactor(age: number): number {
  // Fase B (P0-1): la edad manda de verdad. El crecimiento positivo se
  // apaga tras el pico (26-28) y a partir de ~30 el declive explícito de
  // `ageDeclinePerMonth` domina salvo rendimiento excepcional.
  if (age <= 18) return 1.18;
  if (age <= 20) return 1.14;
  if (age <= 22) return 1.08;
  if (age <= 24) return 1.05;
  if (age <= 26) return 0.94;
  if (age <= 28) return 0.78;
  if (age <= 30) return 0.5;
  if (age <= 32) return 0.34;
  if (age <= 34) return 0.2;
  if (age <= 36) return 0.12;
  return 0.07;
}

/**
 * Declive mensual por edad (puntos de OVR/mes, antes de compensar por
 * rendimiento). Empieza suave a los 29-30 y es fuerte desde los 34:
 * anualizado (10 meses + cierre) ≈ -0,2 a los 30, -0,5 a los 32,
 * -0,9 a los 34, -1,2 a los 35 y ≈ -2,0 a los 38.
 * Los porteros envejecen ~3 años más tarde, los centrales ~1 y los
 * extremos ~1 año antes.
 */
function ageDeclinePerMonth(age: number, positions: PosCode[]): number {
  const role = roleFromPositions(positions);
  const primary = positions[0];
  const effectiveAge =
    role === "GK"
      ? age - 3
      : primary === "DFC"
        ? age - 1
        : primary === "ED" || primary === "EI"
          ? age + 1
          : age;
  if (effectiveAge <= 28) return 0;
  const table: Record<number, number> = {
    29: 0.005,
    30: 0.012,
    31: 0.022,
    32: 0.034,
    33: 0.048,
    34: 0.068,
    35: 0.096,
    36: 0.12,
    37: 0.145,
    38: 0.17,
    39: 0.2,
  };
  return table[effectiveAge] ?? 0.23;
}

/** Techo duro de crecimiento: el potencial manda (con +1 de explosión
 * juvenil si el rendimiento es excepcional). Nunca fuerza una bajada:
 * si el jugador ya está por encima, simplemente deja de crecer. */
function growthCeiling(stats: DynamicPlayerStats, age: number, performance: number): number {
  // +1 general (el potencial es una estimación, no una cifra exacta) y
  // +1 extra solo para la explosión juvenil excepcional.
  const breakout = age <= 23 && performance >= 0.55 ? 1 : 0;
  return Math.max(stats.currentOVR, stats.potentialOVR + 1 + breakout);
}

/** Amortiguación del crecimiento positivo según el margen hasta el
 * potencial: pegado al techo se crece muy despacio. */
function potentialGapDamping(stats: DynamicPlayerStats): number {
  const gap = stats.potentialOVR - stats.currentOVR;
  if (gap <= 0) return 0.25;
  if (gap <= 1) return 0.5;
  if (gap <= 2) return 0.68;
  if (gap <= 4) return 0.85;
  if (gap <= 6) return 0.95;
  return 1;
}

function roleFromPositions(positions: PosCode[]): "GK" | "DEF" | "MID" | "FWD" {
  if (positions.includes("GK")) return "GK";

  // La demarcación principal manda. Esto evita clasificar a un CAM/MC que
  // también puede jugar de delantero como atacante a tiempo completo (caso
  // especialmente importante para centrocampistas como Bellingham).
  const primary = positions[0];
  if (["MCO", "MCD", "MC", "MD", "MI"].includes(primary)) return "MID";
  if (["DFC", "LD", "LI"].includes(primary)) return "DEF";
  if (["DC", "ED", "EI"].includes(primary)) return "FWD";

  if (positions.some((p) => ["MCO", "MCD", "MC", "MD", "MI"].includes(p))) return "MID";
  if (positions.some((p) => ["DFC", "LD", "LI"].includes(p))) return "DEF";
  if (positions.some((p) => ["DC", "ED", "EI"].includes(p))) return "FWD";
  return "DEF";
}

function roleWeights(positions: PosCode[]) {
  const role = roleFromPositions(positions);
  const primary = positions[0];

  // Cada demarcación tiene referencias propias por 90 minutos. En especial,
  // al MCD no se le exige producir goles como un MCO: pesan más la fiabilidad
  // defensiva, la limpieza de portería y la contribución con balón. Si marca
  // mucho, aun así obtiene una recompensa notable.
  if (primary === "MCD") {
    return {
      goal: 0.07,
      assist: 0.18,
      clean: 0.24,
      goalWeight: 0.18,
      assistWeight: 0.32,
      cleanWeight: 0.5,
    };
  }
  if (primary === "MCO") {
    return {
      goal: 0.24,
      assist: 0.28,
      clean: 0.08,
      goalWeight: 0.43,
      assistWeight: 0.5,
      cleanWeight: 0.07,
    };
  }

  switch (role) {
    case "GK":
      return {
        goal: 0.01,
        assist: 0.03,
        clean: 0.32,
        goalWeight: 0.1,
        assistWeight: 0.15,
        cleanWeight: 0.75,
      };
    case "DEF":
      return {
        // Para defensas, las notas y porterías a cero tienen mucho más peso
        // que los goles o las asistencias.
        goal: 0.025,
        assist: 0.06,
        clean: 0.24,
        goalWeight: 0.06,
        assistWeight: 0.09,
        cleanWeight: 0.85,
      };
    case "MID":
      return {
        goal: 0.2,
        assist: 0.28,
        clean: 0.2,
        goalWeight: 0.32,
        assistWeight: 0.48,
        cleanWeight: 0.2,
      };
    default:
      return {
        goal: 0.48,
        assist: 0.22,
        clean: 0.1,
        goalWeight: 0.62,
        assistWeight: 0.33,
        cleanWeight: 0.05,
      };
  }
}

/** Factor de crecimiento positivo según la media: subir de 94 a 95 requiere
 * mucho más rendimiento y desarrollo que pasar de 80 a 81. No frena las caídas
 * cuando el rendimiento o la edad justifican una regresión. */
function overallGrowthFactor(ovr: number): number {
  if (ovr < 70) return 1.1;
  if (ovr < 76) return 1.0;
  if (ovr < 80) return 0.9;
  if (ovr < 84) return 0.76;
  if (ovr < 88) return 0.62;
  if (ovr < 91) return 0.48;
  if (ovr < 94) return 0.34;
  return 0.22;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function calculateProductionImpact(
  stats: DynamicPlayerStats,
  positions: PosCode[],
  context?: { teamAverageOVR?: number },
): number {
  const weights = roleWeights(positions);
  const apps = Math.max(1, stats.seasonAppearances);
  const minutes = Math.max(90, Number(stats.seasonMinutes) || apps * 75);
  const goalsPer90 = (Math.max(0, stats.seasonGoals) / minutes) * 90;
  const assistsPer90 = (Math.max(0, stats.seasonAssists) / minutes) * 90;
  const cleanPerMatch = Math.max(0, stats.seasonCleanSheets) / apps;
  const isDefender = ["DFC", "LD", "LI"].includes(positions[0]);
  const teamOVR = Number(context?.teamAverageOVR);
  // En plantillas modestas se espera menos porterías a cero; ajustar la
  // referencia evita penalizar al central por el nivel defensivo colectivo.
  const cleanReference =
    isDefender && Number.isFinite(teamOVR) && teamOVR > 0
      ? clamp(0.24 + (teamOVR - 70) * 0.006, 0.12, 0.34)
      : weights.clean;

  // Se compara la producción por 90 con una referencia razonable para el rol.
  // Puede superar 1 en temporadas excepcionales; no hay un techo artificial
  // que impida que una campaña histórica destaque.
  const goalRatio = clamp(goalsPer90 / Math.max(weights.goal, 0.01), 0, 2.5);
  const assistRatio = clamp(assistsPer90 / Math.max(weights.assist, 0.01), 0, 2.5);
  const cleanRatio = clamp(cleanPerMatch / Math.max(cleanReference, 0.01), 0, 2.0);

  return clamp(
    goalRatio * weights.goalWeight +
      assistRatio * weights.assistWeight +
      cleanRatio * weights.cleanWeight,
    0,
    2.5,
  );
}

function calculatePerformanceIndex(
  stats: DynamicPlayerStats,
  positions: PosCode[],
  _context?: { teamAverageOVR?: number },
): number {
  if (stats.seasonAppearances <= 0) return -0.1;

  // Algunas ligas de simulación rápida no guardaban notas partido a partido.
  // Si no hay muestra de notas, usamos un valor neutro en vez de interpretar
  // el 6.0 de inicialización como una temporada desastrosa.
  const hasRatingSample =
    Number(stats.seasonRatingCount) > 0 ||
    Number(stats.seasonRatingTotal) > 0 ||
    Number(stats.seasonAverageRating) > 6.05;
  const averageRating = hasRatingSample ? Number(stats.seasonAverageRating) || 6.65 : 6.65;
  // 6.55 es una temporada discreta, 7.0 una campaña buena y 7.5+ una temporada
  // sobresaliente. La nota gana importancia para puestos defensivos, donde los
  // goles y asistencias no describen la mayor parte del trabajo.
  // Fase B: 6,65 es la temporada neutra del titular medio (antes 6,55
  // ya puntuaba positivo y empujaba a toda la población hacia arriba).
  const ratingPart = clamp((averageRating - 6.65) / 0.8, -1, 1);

  const productionIndex = calculateProductionImpact(stats, positions, _context);
  const primary = positions[0];
  const isDefender = ["DFC", "LD", "LI"].includes(primary);
  const isDefensiveMidfielder = primary === "MCD";
  const role = roleFromPositions(positions);

  // Un central no debe perder desarrollo por no marcar ni por una estadística
  // de porterías a cero que históricamente solo se guardaba para el portero.
  // Para el MCD la producción ofensiva modesta es casi neutra; las campañas
  // excepcionales sí suman.
  // Fase B: la producción de un titular normal (índice ≈0,55-1,0 según
  // rol) debe ser aproximadamente neutra, no una prima automática.
  const productionPart = isDefender
    ? clamp((productionIndex - 0.55) / 1.25, -0.3, 0.72)
    : isDefensiveMidfielder
      ? clamp((productionIndex - 0.45) / 1.15, -0.25, 1)
      : role === "MID"
        ? clamp((productionIndex - 0.72) / 1.1, -0.45, 1)
        : role === "GK"
          ? clamp((productionIndex - 0.55) / 1.15, -0.35, 1)
          : clamp((productionIndex - 0.78) / 1.15, -0.6, 1);

  const mvpRate = stats.seasonMVPs / Math.max(1, stats.seasonAppearances);
  const mvpPart = clamp((mvpRate - 0.02) / 0.12, 0, 1);
  const availability = clamp(stats.seasonAppearances / 24, 0, 1);
  const minutesPerAppearance = stats.seasonMinutes / Math.max(1, stats.seasonAppearances);
  const minuteQuality = clamp((minutesPerAppearance - 45) / 45, 0, 1);

  let ratingWeight: number;
  let productionWeight: number;
  let mvpWeight: number;
  let availabilityWeight: number;
  if (isDefender) {
    // Defensa y portería a cero son señales reales de una buena temporada para
    // un central/lateral. Antes la progresión dependía casi sólo de la nota y
    // el jugador apenas recibía crédito por sostener una defensa fiable.
    ratingWeight = 0.6;
    productionWeight = 0.22;
    mvpWeight = 0.07;
    availabilityWeight = 0.09;
  } else if (isDefensiveMidfielder) {
    ratingWeight = 0.5;
    productionWeight = 0.32;
    mvpWeight = 0.1;
    availabilityWeight = 0.06;
  } else if (role === "GK") {
    ratingWeight = 0.42;
    productionWeight = 0.42;
    mvpWeight = 0.09;
    availabilityWeight = 0.05;
  } else if (role === "MID") {
    ratingWeight = 0.43;
    productionWeight = 0.43;
    mvpWeight = 0.09;
    availabilityWeight = 0.05;
  } else {
    ratingWeight = 0.28;
    productionWeight = 0.59;
    mvpWeight = 0.1;
    availabilityWeight = 0.03;
  }

  // Disponibilidad y minutos centrados: ser titular habitual es lo
  // esperado, no un bonus; jugar poco sí resta.
  return clamp(
    ratingPart * ratingWeight +
      productionPart * productionWeight +
      mvpPart * mvpWeight +
      (availability - 0.75) * availabilityWeight +
      (minuteQuality - 0.6) * 0.02,
    -1,
    1,
  );
}

function getAttributeWeights(positions: PosCode[]): PlayerAttributeRatings {
  const role = roleFromPositions(positions);
  switch (role) {
    case "GK":
      return { PAC: 0.05, SHO: 0.02, PAS: 0.18, DRI: 0.05, DEF: 0.5, PHY: 0.2 };
    case "DEF":
      return { PAC: 0.15, SHO: 0.04, PAS: 0.17, DRI: 0.06, DEF: 0.35, PHY: 0.23 };
    case "MID":
      return { PAC: 0.08, SHO: 0.15, PAS: 0.31, DRI: 0.2, DEF: 0.13, PHY: 0.13 };
    default:
      return { PAC: 0.17, SHO: 0.37, PAS: 0.12, DRI: 0.2, DEF: 0.03, PHY: 0.11 };
  }
}

function calculateYouthPlayingTimeFactor(stats: DynamicPlayerStats, age: number): number {
  if (age > 25) return 0;
  const appearanceFactor = clamp(stats.seasonAppearances / (age <= 21 ? 20 : 24), 0, 1);
  const minutesFactor = clamp(stats.seasonMinutes / (age <= 21 ? 1500 : 1800), 0, 1);
  const starterMinutes = clamp(
    (stats.seasonMinutes / Math.max(1, stats.seasonAppearances) - 45) / 45,
    -0.6,
    0.8,
  );
  return clamp(appearanceFactor * 0.52 + minutesFactor * 0.38 + (starterMinutes + 0.6) * 0.1, 0, 1);
}

function developmentHeadroomFactor(stats: DynamicPlayerStats): number {
  const gap = stats.potentialOVR - stats.currentOVR;

  // El margen importa mucho más en un prospecto de media baja que en una
  // estrella que ya está en 87-91. Llegar al potencial no es automático:
  // cuanto más alto es el OVR actual, más exigente es la progresión.
  if (gap <= 0) return 0.3;
  if (stats.currentOVR >= 88) return clamp(0.52 + gap / 16, 0.42, 0.88);
  if (stats.currentOVR >= 84) return clamp(0.64 + gap / 13, 0.52, 1.02);
  if (stats.currentOVR >= 80) return clamp(0.76 + gap / 11, 0.6, 1.18);
  return clamp(0.88 + gap / 8, 0.62, 1.48);
}

/**
 * Additional in-season development for production well above a player's role.
 * It's deliberately expressed per 90 and requires a meaningful minutes sample:
 * 30+ striker goals can create a genuine breakout, while a small hot streak or
 * an elite OVR alone cannot trigger it. Values are monthly growth points before
 * age and OVR difficulty factors are applied.
 */
function exceptionalSeasonOutputBonus(stats: DynamicPlayerStats, positions: PosCode[]): number {
  const appearances = Math.max(0, Number(stats.seasonAppearances) || 0);
  const minutes = Math.max(0, Number(stats.seasonMinutes) || 0);
  if (appearances < 7 || minutes < 600) return 0;

  const per90Minutes = Math.max(90, minutes);
  const goalsPer90 = (Math.max(0, Number(stats.seasonGoals) || 0) / per90Minutes) * 90;
  const assistsPer90 = (Math.max(0, Number(stats.seasonAssists) || 0) / per90Minutes) * 90;
  const sample = clamp(Math.min(appearances / 10, minutes / 900), 0, 1);
  const hasRatingSample =
    Number(stats.seasonRatingCount) > 0 ||
    Number(stats.seasonRatingTotal) > 0 ||
    Number(stats.seasonAverageRating) > 6.05;
  const rating = hasRatingSample ? Number(stats.seasonAverageRating) || 6.65 : 6.65;
  const quality = clamp((rating - 6.0) / 1.25, 0.35, 1.1);
  const role = roleFromPositions(positions);

  let goalBonus = 0;
  let assistBonus = 0;
  if (role === "FWD") {
    // El umbral equivale aproximadamente a un delantero titular que marca
    // 15-18 goles de liga. Los 30-35 goles sí constituyen una temporada de
    // explosión y pueden aportar cerca de +0.4 a la progresión mensual.
    goalBonus = clamp((goalsPer90 - 0.36) * 0.92, 0, 0.6);
    assistBonus = clamp((assistsPer90 - 0.25) * 0.38, 0, 0.12);
  } else if (role === "MID") {
    goalBonus = clamp((goalsPer90 - 0.18) * 0.27, 0, 0.11);
    assistBonus = clamp((assistsPer90 - 0.25) * 0.48, 0, 0.17);
  } else if (role === "DEF") {
    goalBonus = clamp((goalsPer90 - 0.06) * 0.18, 0, 0.055);
    assistBonus = clamp((assistsPer90 - 0.12) * 0.28, 0, 0.07);
  }

  return clamp((goalBonus + assistBonus) * sample * quality, 0, 0.54);
}

function isHighLevelYoungStar(stats: DynamicPlayerStats, age: number): boolean {
  return age <= 25 && stats.currentOVR >= 87;
}

function isYoungProspect(stats: DynamicPlayerStats, age: number): boolean {
  const gap = stats.potentialOVR - stats.currentOVR;
  return age <= 23 && (stats.currentOVR <= 82 || gap >= 8);
}

function updatePotentialEstimate(
  potential: number,
  stats: DynamicPlayerStats,
  age: number,
  performance: number,
): number {
  const playingTime = calculateYouthPlayingTimeFactor(stats, age);
  const trajectory = clamp((stats.currentOVR - stats.baseOVR) / 5, -1, 1);
  let delta = 0;

  // El potencial es una previsión dinámica, no un techo. Una temporada enorme
  // permite descubrir que un jugador estaba infravalorado, aunque ya partiera
  // de una media alta o tuviera potencial inicial igual a su OVR.
  // Fase B: el potencial ya no se infla mes a mes (antes +0,20/mes con
  // buen rendimiento = +2/año para media población). Solo los jóvenes
  // con rendimiento excepcional descubren techo nuevo, y despacio.
  const youthFactor = age <= 21 ? 1 : age <= 24 ? 0.7 : age <= 27 ? 0.35 : 0.1;
  if (performance >= 0.7) {
    delta += (0.045 + (performance - 0.7) * 0.05) * youthFactor;
    if (playingTime > 0.55) delta += 0.012 * youthFactor;
    if (trajectory > 0.2) delta += (trajectory - 0.2) * 0.015 * youthFactor;
  } else if (performance >= 0.4) {
    delta += performance * 0.035 * youthFactor;
    if (playingTime > 0.65 && age <= 24) delta += 0.012;
  } else if (performance <= -0.45) {
    delta += performance * 0.05;
  } else {
    delta += performance * 0.012;
  }
  if (age <= 23 && performance >= 0.2) delta += 0.008;

  let next = potential + clamp(delta, -0.12, 0.07);
  // Pasado el pico, el potencial converge hacia la media actual: un
  // veterano no conserva un techo de juventud al que "volver".
  if (age >= 30) {
    next = Math.max(stats.currentOVR, next - ageDeclinePerMonth(age, ["MC"]) * 0.9);
  }
  return clamp(next, 50, 99);
}

function applyAttributeProgression(
  stats: DynamicPlayerStats,
  positions: PosCode[],
  ovrDelta: number,
  injuryDaysRemaining: number,
): PlayerAttributeRatings {
  const current = stats.attributes ?? {
    PAC: stats.currentOVR,
    SHO: stats.currentOVR,
    PAS: stats.currentOVR,
    DRI: stats.currentOVR,
    DEF: stats.currentOVR,
    PHY: stats.currentOVR,
  };
  const weights = getAttributeWeights(positions);
  const injuryPenalty = injuryDaysRemaining >= 30 ? 0.7 : injuryDaysRemaining >= 14 ? 0.85 : 1;
  const magnitude = Math.max(0.02, Math.abs(ovrDelta) * 4.2) * injuryPenalty;

  return ATTRIBUTE_KEYS.reduce((acc, key) => {
    const delta = ovrDelta >= 0 ? magnitude * weights[key] * 1.8 : -magnitude * weights[key] * 1.35;
    acc[key] = clamp(Number(current[key] ?? 0) + delta, 1, 99);
    return acc;
  }, {} as PlayerAttributeRatings);
}

export function calculateMonthlyProgression(
  stats: DynamicPlayerStats,
  age: number,
  positions: PosCode[],
  _currentMonth = 0,
  _currentYear = 0,
  context?: {
    injuryDaysRemaining?: number;
    teamAverageOVR?: number;
  },
): number {
  const safe = normalizeDynamicStats(
    stats,
    stats?.baseOVR ?? 70,
    stats?.potentialOVR ?? 80,
    stats?.attributes,
  );
  const injuryDaysRemaining = Math.max(0, Number(context?.injuryDaysRemaining) || 0);
  const performance = calculatePerformanceIndex(safe, positions, context);
  const playingTime = calculateYouthPlayingTimeFactor(safe, age);
  const headroomFactor = developmentHeadroomFactor(safe);
  const prospect = isYoungProspect(safe, age);

  let delta: number;

  if (prospect) {
    // La mayor parte del crecimiento se reparte entre los meses. Las promesas
    // que juegan regularmente y tienen margen progresan más que los suplentes.
    // Fase B: sin minutos ni rendimiento no hay crecimiento "por potencial":
    // el término base exige jugar y rendir al menos de forma neutra.
    delta = performance >= 0 ? performance * 0.25 : performance * 0.06;
    delta += playingTime * 0.12 * headroomFactor;
    if (performance >= 0 && playingTime >= 0.35) delta += headroomFactor * 0.018;
    if (performance >= 0.55) delta += 0.05 * headroomFactor;
    // Fase H (relevo generacional): un joven con potencial élite y margen
    // amplio que ya juega minutos de rotación debe acercarse a su techo
    // entre los 18-23, no quedarse a 8-10 puntos. Antes el canterano de
    // potencial 85 llegaba a ~72 a los 22 y la élite mundial caía a 46
    // jugadores ≥85 en t15. El término exige minutos y rendimiento no
    // negativo, y el techo de potencial sigue mandando.
    const potentialGap = safe.potentialOVR - safe.currentOVR;
    if (performance >= 0 && playingTime >= 0.35 && potentialGap >= 8) {
      if (age <= 21) delta += 0.022 * headroomFactor;
      else if (age <= 23 && potentialGap >= 10) delta += 0.015 * headroomFactor;
    }
  } else {
    // Curva convexa: el titular medio (performance ≈ 0) no crece; la
    // temporada excepcional sí despega.
    // Asimetría: rendir mal estanca (y la edad ya castiga); no hunde
    // 1 punto/año a un suplente de 24 años.
    delta = performance >= 0 ? performance * 0.26 : performance * 0.06;
    delta += Math.max(0, performance - 0.2) * 0.46 * Math.max(0.7, headroomFactor);
    // Desarrollo tardío: 24-28 años con margen y rendimiento no negativo
    // aún madura un poco si juega (el factor de minutos lo modula después).
    if (age >= 24 && age <= 28 && performance >= 0 && safe.potentialOVR - safe.currentOVR >= 4) {
      delta += 0.014 * headroomFactor;
    }
    if (performance >= 0.7) delta += 0.022;
  }

  // Un rendimiento excepcional por encima de lo normal para la demarcación
  // también impulsa la media durante la temporada. Esto evita que 30-35 goles
  // de un delantero joven queden reducidos a un cambio casi invisible al verano.
  // La bonificación se modera por el margen de desarrollo, la edad y la media.
  const outputBonus = exceptionalSeasonOutputBonus(safe, positions);

  // Los centrales y laterales deben poder progresar aunque no marquen. Un
  // titular defensivo con continuidad, minutos y notas decentes acumula margen
  // de desarrollo durante el año; las porterías a cero registradas aparte
  // refuerzan la señal, y la curva de OVR sigue limitando a las estrellas.
  const primaryIsDefender = ["DFC", "LD", "LI"].includes(positions[0]);
  if (primaryIsDefender && safe.seasonAppearances >= 8 && performance >= -0.05) {
    const defensiveAvailability = clamp(safe.seasonAppearances / 24, 0, 1);
    const minutesPerAppearance = safe.seasonMinutes / Math.max(1, safe.seasonAppearances);
    const defensiveMinutes = clamp((minutesPerAppearance - 50) / 40, 0, 1);
    const hasRatingSample =
      Number(safe.seasonRatingCount) > 0 ||
      Number(safe.seasonRatingTotal) > 0 ||
      Number(safe.seasonAverageRating) > 6.05;
    const defensiveRating = hasRatingSample ? Number(safe.seasonAverageRating) || 6.65 : 6.65;
    const defensiveForm = clamp((defensiveRating - 6.25) / 0.85, 0.4, 1.0);
    delta += 0.07 * defensiveAvailability * defensiveMinutes * defensiveForm * headroomFactor;
  }

  // Crecimiento ligado a minutos también fuera de la cantera: quien
  // apenas juega (pocos minutos por aparición) no progresa como un titular.
  if (delta > 0 && safe.seasonAppearances > 0) {
    const minutesPerAppearance = safe.seasonMinutes / Math.max(1, safe.seasonAppearances);
    const minutesFactor = clamp((minutesPerAppearance - 30) / 55, 0.25, 1);
    delta *= prospect ? Math.max(0.55, minutesFactor) : minutesFactor;
  }

  // La edad apaga el crecimiento positivo y, desde ~30, impone un declive
  // explícito que solo un rendimiento excepcional compensa en parte.
  if (delta > 0) delta *= ageGrowthFactor(age);
  const decline = ageDeclinePerMonth(age, positions);
  if (decline > 0) {
    const compensation = clamp(1 - Math.max(0, performance - 0.15) * 0.55, 0.4, 1);
    const benchPenalty = safe.seasonAppearances < 6 ? 1.25 : 1;
    delta -= decline * compensation * benchPenalty;
  }

  if (safe.seasonAppearances === 0) {
    delta -= 0.055;
  } else if (safe.seasonAppearances < 4 && performance < 0.05) {
    delta -= 0.015;
  }

  if (performance < -0.2 && safe.seasonAppearances > 0 && age >= 30) {
    delta -= Math.min(0.04, (Math.abs(performance) - 0.2) * 0.07);
  }

  // Una buena nota y la continuidad son el motor mensual, pero una media alta
  // impone cada vez más exigencia: a 94 OVR el mismo rendimiento genera sólo
  // una fracción de la subida que tendría un jugador de 80.
  if (delta > 0) delta *= overallGrowthFactor(safe.currentOVR) * potentialGapDamping(safe);
  // La producción excepcional empuja hacia el techo sin la amortiguación
  // por margen (el techo duro sigue aplicando al aplicar el delta), pero
  // sí respeta edad y dificultad por media.
  if (outputBonus > 0) {
    delta +=
      outputBonus *
      clamp(0.75 + headroomFactor * 0.22, 0.8, 1.1) *
      Math.sqrt(ageGrowthFactor(age)) *
      overallGrowthFactor(safe.currentOVR) *
      // Freno élite: a 94 la misma producción apenas mueve la media.
      clamp((96 - safe.currentOVR) / 16, 0.25, 1);
  }

  // El suelo por rendimiento excepcional respeta edad y techo: un veterano
  // en su potencial no tiene subida garantizada por jugar bien.
  const exceptionalFloor =
    overallGrowthFactor(safe.currentOVR) * potentialGapDamping(safe) * ageGrowthFactor(age);
  if (safe.seasonAppearances >= 8 && performance >= 0.65) {
    delta = Math.max(delta, 0.085 * exceptionalFloor - decline);
  } else if (safe.seasonAppearances >= 8 && performance >= 0.4) {
    delta = Math.max(delta, 0.04 * exceptionalFloor - decline);
  }

  if (injuryDaysRemaining >= 60) delta *= 0.45;
  else if (injuryDaysRemaining >= 30) delta *= 0.65;
  else if (injuryDaysRemaining >= 14) delta *= 0.82;

  // El límite normal de crecimiento mensual sigue siendo contenido. Solo una
  // campaña verdaderamente extraordinaria puede superar el antiguo techo de
  // +0.34; de esta forma el progreso se reparte durante el año en vez de caer
  // como una subida masiva en el cierre de temporada.
  return clamp(delta, -0.34, 0.68);
}

export function calculateSeasonEndProgression(
  stats: DynamicPlayerStats,
  age: number,
  positions: PosCode[],
  _seasonNumber: number,
  context?: { injuryDaysRemaining?: number; teamAverageOVR?: number; dateIso?: string },
): number {
  const safe = normalizeDynamicStats(
    stats,
    stats?.baseOVR ?? 70,
    stats?.potentialOVR ?? 80,
    stats?.attributes,
  );
  const performance = calculatePerformanceIndex(safe, positions, context);
  const headroomFactor = developmentHeadroomFactor(safe);
  const playingTime = calculateYouthPlayingTimeFactor(safe, age);
  const prospect = isYoungProspect(safe, age);

  // El cierre anual es un ajuste pequeño, no una segunda gran subida. La mejora
  // principal ya se ha acumulado durante la temporada mediante la progresión
  // mensual. La edad, los minutos y el rendimiento pueden inclinar el balance.
  let delta = performance >= 0 ? performance * 0.22 : performance * 0.08;
  if (prospect) {
    // Sin minutos/rendimiento no hay prima de cierre por potencial.
    if (performance >= 0 && playingTime >= 0.35) delta += 0.04 * headroomFactor;
    delta += 0.025 * playingTime;
    if (performance >= 0.6) delta += 0.045 * headroomFactor;
  } else if (performance >= 0.3) {
    delta += (performance - 0.3) * 0.045 * Math.max(0.7, headroomFactor);
  }

  if (safe.seasonAppearances === 0) {
    delta -= 0.12;
  } else if (safe.seasonAppearances < 6 && performance < 0) {
    delta -= 0.06;
  }
  if (performance < -0.2) {
    delta -= Math.min(0.09, (Math.abs(performance) - 0.2) * 0.12);
  }

  const injuryDaysRemaining = Math.max(0, Number(context?.injuryDaysRemaining) || 0);
  if (injuryDaysRemaining >= 30) delta *= 0.7;

  // El bonus de juventud sólo aparece si el jugador ha tenido una temporada
  // mínimamente positiva y disputado minutos; la edad avanzada sí puede traer
  // una pequeña caída incluso si la temporada ha sido correcta.
  let ageAdjustment = 0;
  if (safe.seasonAppearances >= 8 && performance >= 0.2) {
    if (age <= 20) ageAdjustment = 0.055;
    else if (age <= 23) ageAdjustment = 0.035;
    else if (age <= 25) ageAdjustment = 0.015;
  }
  // Cierre de temporada: ~2 meses extra de declive por edad (el mensual
  // ya aplicó 10), compensado en parte solo por rendimiento excepcional.
  const decline = ageDeclinePerMonth(age, positions);
  if (decline > 0) {
    const compensation = clamp(1 - Math.max(0, performance - 0.15) * 0.55, 0.4, 1);
    ageAdjustment -= decline * 2.2 * compensation;
  }

  // Ganar títulos también impulsa el desarrollo: el valor es pequeño pero
  // acumulativo, y se aplica antes del límite final para que una temporada
  // llena de trofeos no provoque saltos irreales. Las estrellas con media alta
  // reciben menos por la curva de exigencia.
  const trophyBonus = Math.min(0.22, Math.max(0, Number(safe.seasonTrophies) || 0) * 0.055);
  delta += trophyBonus;

  const primaryIsDefender = ["DFC", "LD", "LI"].includes(positions[0]);
  if (primaryIsDefender && safe.seasonAppearances >= 18 && performance >= 0.2) {
    const defensiveContinuity = clamp(safe.seasonAppearances / 30, 0, 1);
    const defensiveRating =
      Number(safe.seasonRatingCount) > 0 ||
      Number(safe.seasonRatingTotal) > 0 ||
      Number(safe.seasonAverageRating) > 6.05
        ? Number(safe.seasonAverageRating) || 6.65
        : 6.65;
    if (defensiveRating >= 6.65) {
      delta += 0.06 * defensiveContinuity * headroomFactor;
    }
  }

  // Para los jugadores de 90+ OVR sólo una campaña excepcional permite sumar
  // una fracción visible al cierre. Las bajadas por rendimiento, edad o falta
  // de continuidad no se maquillan con este factor.
  if (delta > 0) {
    delta *=
      overallGrowthFactor(safe.currentOVR) * potentialGapDamping(safe) * ageGrowthFactor(age);
  }
  // Reconocimiento de cierre a la producción excepcional de la campaña
  // (fracción del bonus mensual, con los mismos frenos de edad/élite).
  const outputBonus = exceptionalSeasonOutputBonus(safe, positions);
  if (outputBonus > 0) {
    delta +=
      outputBonus *
      0.7 *
      Math.sqrt(ageGrowthFactor(age)) *
      overallGrowthFactor(safe.currentOVR) *
      clamp((96 - safe.currentOVR) / 16, 0.25, 1);
  }
  delta += ageAdjustment;

  return clamp(delta, -0.65, 0.48);
}

export function initializeDynamicStats(
  baseOVR: number,
  potentialOVR = Math.min(baseOVR + 10, 99),
  attributes?: Partial<PlayerAttributeRatings>,
): DynamicPlayerStats {
  const safeBase = clamp(Number(baseOVR) || 70, 50, 99);
  const attrs = normalizeDynamicStats(
    { currentOVR: safeBase, baseOVR: safeBase, potentialOVR },
    safeBase,
    potentialOVR,
    attributes,
  ).attributes;

  return {
    seasonGoals: 0,
    seasonAssists: 0,
    seasonAppearances: 0,
    seasonMinutes: 0,
    seasonMVPs: 0,
    seasonCleanSheets: 0,
    seasonAverageRating: 6.0,
    seasonRatingTotal: 0,
    seasonRatingCount: 0,
    seasonTrophies: 0,
    monthlyStats: [],
    currentOVR: safeBase,
    baseOVR: safeBase,
    potentialOVR: clamp(Number(potentialOVR) || safeBase, 50, 99),
    attributes: attrs,
    formHistory: [],
    careerSeasons: [],
    lastProgressionMonth: -1,
    lastProgressionYear: -1,
    lastProgressionDelta: 0,
    lastProgressionDate: undefined,
    lastProgressionReason: undefined,
    lastSeasonEndSeason: 0,
  };
}

export function updatePlayerMatchStats(
  stats: DynamicPlayerStats,
  goals: number,
  assists: number,
  rating: number,
  minutes: number,
  isMVP: boolean,
  isCleanSheet: boolean,
  currentMonth: number,
  currentYear: number,
): DynamicPlayerStats {
  const updated = normalizeDynamicStats(stats, stats.baseOVR, stats.potentialOVR, stats.attributes);

  updated.seasonGoals += Math.max(0, Number(goals) || 0);
  updated.seasonAssists += Math.max(0, Number(assists) || 0);
  updated.seasonAppearances += 1;
  updated.seasonMinutes += Math.max(0, Number(minutes) || 0);
  if (isMVP) updated.seasonMVPs += 1;
  if (isCleanSheet) updated.seasonCleanSheets += 1;

  const previousTotal =
    updated.seasonRatingTotal ??
    updated.seasonAverageRating *
      Math.max(0, updated.seasonRatingCount ?? updated.seasonAppearances - 1);
  updated.seasonRatingTotal = previousTotal + Math.max(0, Number(rating) || 0);
  updated.seasonRatingCount = Math.max(1, updated.seasonRatingCount ?? updated.seasonAppearances);
  updated.seasonAverageRating = updated.seasonRatingTotal / updated.seasonRatingCount;
  updated.formHistory = [...updated.formHistory, Math.max(0, Number(rating) || 0)].slice(-10);

  let monthStats = updated.monthlyStats.find(
    (m) => m.month === currentMonth && m.year === currentYear,
  );

  if (!monthStats) {
    monthStats = {
      month: currentMonth,
      year: currentYear,
      goals: 0,
      assists: 0,
      appearances: 0,
      averageRating: 6.0,
      mvpCount: 0,
      cleanSheets: 0,
      ratingTotal: 0,
      ratingCount: 0,
    };
    updated.monthlyStats.push(monthStats);
  }

  monthStats.goals += Math.max(0, Number(goals) || 0);
  monthStats.assists += Math.max(0, Number(assists) || 0);
  monthStats.appearances += 1;
  if (isMVP) monthStats.mvpCount += 1;
  if (isCleanSheet) monthStats.cleanSheets += 1;
  monthStats.ratingTotal =
    (monthStats.ratingTotal ??
      monthStats.averageRating *
        Math.max(0, monthStats.ratingCount ?? monthStats.appearances - 1)) +
    Math.max(0, Number(rating) || 0);
  monthStats.ratingCount = (monthStats.ratingCount ?? monthStats.appearances - 1) + 1;
  monthStats.averageRating = monthStats.ratingTotal / Math.max(1, monthStats.ratingCount);

  return updated;
}

export function applyMonthlyProgression(
  stats: DynamicPlayerStats,
  age: number,
  positions: PosCode[],
  currentMonth: number,
  currentYear: number,
  context?: {
    injuryDaysRemaining?: number;
    teamAverageOVR?: number;
    dateIso?: string;
    /** El llamante ya pasó normalizeDynamicStats: no repetirlo por jugador. */
    preNormalized?: boolean;
  },
): DynamicPlayerStats {
  const updated = context?.preNormalized
    ? stats
    : normalizeDynamicStats(stats, stats?.baseOVR ?? 70, stats?.potentialOVR ?? 80, stats?.attributes);

  if (
    updated.lastProgressionMonth === currentMonth &&
    updated.lastProgressionYear === currentYear
  ) {
    return updated;
  }

  const change = calculateMonthlyProgression(
    updated,
    age,
    positions,
    currentMonth,
    currentYear,
    context,
  );
  // El OVR visible sigue siendo entero, pero la progresión interna conserva
  // decimales para que el gráfico muestre el crecimiento real de cada mes.
  // Último OVR mensual en una pasada (antes: copia + sort + reverse por
  // jugador y mes; el historial crece 12 entradas por temporada). En
  // empate de año/mes gana la última entrada, igual que sort+reverse.
  let latestMonthlyOvr: number | undefined;
  let latestMonthlyKey = -Infinity;
  for (const entry of updated.monthlyStats ?? []) {
    if (!Number.isFinite(Number(entry.ovr))) continue;
    const key = entry.year * 12 + entry.month;
    if (key >= latestMonthlyKey) {
      latestMonthlyKey = key;
      latestMonthlyOvr = entry.ovr;
    }
  }
  const oldProgressionOvr = Number.isFinite(Number(latestMonthlyOvr))
    ? Number(latestMonthlyOvr)
    : updated.currentOVR;
  const ceiling = growthCeiling(
    { ...updated, currentOVR: oldProgressionOvr },
    age,
    calculatePerformanceIndex(updated, positions, context),
  );
  const rawNextOvr = clamp(
    change > 0 ? Math.min(oldProgressionOvr + change, ceiling) : oldProgressionOvr + change,
    50,
    99,
  );
  const rawDelta = rawNextOvr - oldProgressionOvr;
  updated.currentOVR = Number(rawNextOvr.toFixed(3));
  updated.attributes = applyAttributeProgression(
    updated,
    positions,
    rawDelta,
    Number(context?.injuryDaysRemaining) || 0,
  );

  const potentialPerformance = calculatePerformanceIndex(updated, positions);
  updated.potentialOVR = updatePotentialEstimate(
    updated.potentialOVR,
    updated,
    age,
    potentialPerformance,
  );

  updated.lastProgressionMonth = currentMonth;
  updated.lastProgressionYear = currentYear;
  updated.lastProgressionDelta = rawDelta;
  updated.lastProgressionDate = context?.dateIso;

  // Guardamos un punto de OVR por mes para poder pintar una línea temporal real
  // de progresión. La media visible siempre es entera.
  const monthly = [...(updated.monthlyStats ?? [])].map((entry) => ({ ...entry }));
  const monthlyEntry = monthly.find(
    (entry) => entry.year === currentYear && entry.month === currentMonth,
  );
  if (monthlyEntry) {
    monthlyEntry.ovr = Number(rawNextOvr.toFixed(2));
  } else {
    monthly.push({
      month: currentMonth,
      year: currentYear,
      goals: 0,
      assists: 0,
      appearances: 0,
      averageRating: 6,
      mvpCount: 0,
      cleanSheets: 0,
      ratingTotal: 0,
      ratingCount: 0,
      ovr: Number(rawNextOvr.toFixed(2)),
    });
  }
  updated.monthlyStats = monthly;

  if (rawDelta > 0.02) updated.lastProgressionReason = "Buen rendimiento y margen de desarrollo";
  else if (rawDelta < -0.02)
    updated.lastProgressionReason = "Rendimiento, edad o falta de continuidad";
  else if ((context?.injuryDaysRemaining ?? 0) >= 30)
    updated.lastProgressionReason = "Progresión limitada por lesión larga";
  else updated.lastProgressionReason = "Evolución estable";

  return updated;
}

export function applySeasonEndProgression(
  stats: DynamicPlayerStats,
  age: number,
  positions: PosCode[],
  seasonNumber: number,
  teamId: string,
  context?: { injuryDaysRemaining?: number; teamAverageOVR?: number; dateIso?: string },
): DynamicPlayerStats {
  const updated = normalizeDynamicStats(
    stats,
    stats?.baseOVR ?? 70,
    stats?.potentialOVR ?? 80,
    stats?.attributes,
  );
  if (updated.lastSeasonEndSeason === seasonNumber) return updated;

  const change = calculateSeasonEndProgression(updated, age, positions, seasonNumber, context);
  const oldOvr = updated.currentOVR;
  const ceiling = growthCeiling(
    updated,
    age,
    calculatePerformanceIndex(updated, positions, context),
  );
  const rawNextOvr = clamp(
    change > 0 ? Math.min(oldOvr + change, ceiling) : oldOvr + change,
    50,
    99,
  );
  const rawDelta = rawNextOvr - oldOvr;

  updated.currentOVR = Number(rawNextOvr.toFixed(3));
  updated.attributes = applyAttributeProgression(
    updated,
    positions,
    rawDelta,
    Number(context?.injuryDaysRemaining) || 0,
  );
  updated.lastProgressionDelta = rawDelta;
  updated.lastProgressionDate = context?.dateIso;
  updated.lastProgressionReason = "Ajuste de cierre de temporada";

  const seasonRecord: SeasonStats = {
    season: seasonNumber,
    teamId,
    goals: updated.seasonGoals,
    assists: updated.seasonAssists,
    appearances: updated.seasonAppearances,
    averageRating: updated.seasonAverageRating,
    mvpCount: updated.seasonMVPs,
    cleanSheets: updated.seasonCleanSheets,
    trophies: updated.seasonTrophies,
    finalOVR: Math.round(updated.currentOVR),
  };

  updated.careerSeasons = [
    ...updated.careerSeasons.filter((s) => s.season !== seasonNumber),
    seasonRecord,
  ];
  updated.potentialOVR = updatePotentialEstimate(
    updated.potentialOVR,
    updated,
    age,
    calculatePerformanceIndex(updated, positions, context),
  );

  // El OVR base es el de inicio de carrera y NO se mueve. Así podemos medir la
  // progresión acumulada de toda la partida y respetar el diferencial 80/94 vs 90/94.
  updated.seasonGoals = 0;
  updated.seasonAssists = 0;
  updated.seasonAppearances = 0;
  updated.seasonMinutes = 0;
  updated.seasonMVPs = 0;
  updated.seasonCleanSheets = 0;
  updated.seasonAverageRating = 6.0;
  updated.seasonRatingTotal = 0;
  updated.seasonRatingCount = 0;
  updated.seasonTrophies = 0;
  updated.monthlyStats = [];
  updated.lastSeasonEndSeason = seasonNumber;

  return updated;
}
