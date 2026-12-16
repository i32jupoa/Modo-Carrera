/**
 * Núcleo puro de criterio de premios (Balón de Oro, 11 de la temporada,
 * Golden Boy, 11 por liga, premios mensuales y europeos).
 *
 * Regla de oro: TODOS los premios de temporada comparten la misma puntuación
 * base (`awardSeasonScore`). El 11 global no usa una fórmula distinta del
 * Balón de Oro: es la mejor asignación 4-3-3 de esa misma puntuación, con
 * penalización por jugar fuera de la demarcación natural. Así, si alguien es
 * top del Balón de Oro y su demarcación encaja en el 11, está en el 11 (los
 * cinco primeros quedan además bloqueados en su puesto natural cuando hay
 * hueco); solo puede quedarse fuera si otro jugador de su misma demarcación
 * le gana el puesto (p. ej. dos delanteros centro top y un solo hueco).
 *
 * Ponderación por nivel de liga (`LEAGUE_PRESTIGE`, escala deportiva 0-1):
 * es el prestigio/exposición de la competición a efectos de premios, NO el
 * peso económico de mercado de ClubStrategy (allí Arabia vale 0.8 por los
 * petrodólares; aquí, como en la vida real, una temporada en Arabia o Brasil
 * cuenta mucho menos que una en el top-5 europeo y solo entra en el Balón de
 * Oro / 11 global con cifras extraordinarias).
 *
 *   Top-5 Europa .......... Premier 1.00 · LaLiga 0.97 · Bundesliga 0.93
 *                           Serie A 0.92 · Ligue 1 0.88
 *   Europa fuerte ......... Portugal 0.68 · Eredivisie 0.64 · Bélgica 0.58
 *                           Turquía 0.56 · Escocia 0.54 · Austria/Suiza 0.52
 *                           Grecia/Dinamarca/Chequia 0.50 · Croacia 0.48 …
 *   Segundas top-5 ........ Championship 0.46 · LaLiga2/Bundesliga2 0.42
 *                           Serie B 0.40 · Ligue 2 0.38 · categorías inf. ≤0.30
 *   Fuera de Europa ....... Brasil 0.42 · Argentina 0.42 · México 0.38
 *                           MLS 0.36 · Japón 0.36 · Arabia Saudí 0.34
 *                           Corea 0.34 · resto de Sudamérica 0.32-0.36
 *                           China 0.30 · Australia 0.28 · India 0.22
 *
 * La nota media se ajusta por ese prestigio (una media de 8,50 en Arabia no
 * equivale a un 8,50 en la Premier), la producción doméstica (goles,
 * asistencias, MVP, porterías a cero) se multiplica por (0.28 + 0.72 ·
 * prestigio), los títulos de liga valen según la liga y la Champions pesa
 * mucho vía producción europea, rondas decisivas y título.
 *
 * Demarcaciones: el puesto natural es la posición PRINCIPAL del jugador
 * (positions[0]). Las secundarias solo entran con penalización fuerte
 * (-12 si la principal es afín, p. ej. MD→ED; -20 dentro de la misma línea;
 * -65 si es de otra línea, p. ej. extremo de lateral o mediocentro de
 * central: en la práctica solo cubren el puesto si no hay ningún natural),
 * de modo que un natural con rendimiento comparable siempre gana el puesto.
 */

import { playerPosCodes, type PosCode } from "./positions.ts";

export const LEAGUE_PRESTIGE: Record<string, number> = {
  // Top-5 europeo
  premier: 1,
  laliga: 0.97,
  bundesliga: 0.93,
  seriea: 0.92,
  ligue1: 0.88,
  // Europa fuerte / media
  ligaportugal: 0.68,
  eredivisie: 0.64,
  "1aproleague": 0.58,
  trendyolsperlig: 0.56,
  scottish: 0.54,
  austrianbundesliga: 0.52,
  bracksuperleague: 0.52,
  hellasliga: 0.5,
  "3fsuperliga": 0.5,
  ceskaliga: 0.5,
  ligahrvatska: 0.48,
  ekstraklasa: 0.46,
  pkobpekstraklasa: 0.46,
  eliteserien: 0.46,
  allsvenskan: 0.44,
  ukrayinaliha: 0.44,
  superliga: 0.42,
  ligacyprus: 0.4,
  magyarliga: 0.4,
  sseairtricitypd: 0.34,
  // Segundas (y terceras/cuartas) divisiones del top-5
  championship: 0.46,
  laliga2: 0.42,
  bundesliga2: 0.42,
  serieb: 0.4,
  ligue2: 0.38,
  leagueone: 0.3,
  liga3: 0.28,
  leaguetwo: 0.24,
  // Fuera de Europa: cuentan mucho menos, como en la vida real
  brasileirao: 0.42,
  lpf: 0.42,
  ligabbvamx: 0.38,
  mls: 0.36,
  j1league: 0.36,
  uruguayprimera: 0.36,
  roshnsaudileague: 0.34,
  kleague1: 0.34,
  ligabetplay: 0.34,
  chileprimera: 0.34,
  ligaproecuador: 0.32,
  paraguayprimera: 0.32,
  csl: 0.3,
  liga1peru: 0.3,
  aleague: 0.28,
  isl: 0.22,
  divisionprofesionalbolivia: 0.24,
  ligafutve: 0.24,
};

const DEFAULT_LEAGUE_PRESTIGE = 0.3;

export function leaguePrestige(leagueId: string | null | undefined): number {
  return LEAGUE_PRESTIGE[String(leagueId ?? "")] ?? DEFAULT_LEAGUE_PRESTIGE;
}

export function isTopFiveLeague(leagueId: string | null | undefined): boolean {
  return ["laliga", "premier", "seriea", "bundesliga", "ligue1"].includes(String(leagueId ?? ""));
}

/**
 * Nota media ajustada por nivel de liga: se encoge hacia una base común y
 * resta un término de exposición. Un 8,50 en Arabia (prestigio 0.34) queda
 * en ~7,15; un 8,10 en Brasil (0.42) en ~7,10; en el top-5 apenas cambia.
 */
export function adjustedAwardRating(averageRating: number, leagueId: string): number {
  const prestige = leaguePrestige(leagueId);
  return 6.75 + (averageRating - 6.75) * (0.2 + 0.8 * prestige) - (1 - prestige) * 0.65;
}

export type AwardScoreInput = {
  id: string;
  positions?: string[];
  position?: string;
  rating?: number;
  currentOVR?: number;
  potential?: number;
  marketValue?: number;
  age?: number;
  leagueId: string;
  averageRating: number;
  leagueGoals?: number;
  leagueAssists?: number;
  leagueAppearances?: number;
  leagueMotm?: number;
  leagueCleanSheets?: number;
  cupGoals?: number;
  cupAssists?: number;
  seasonGoals?: number;
  seasonAssists?: number;
  seasonAppearances?: number;
  seasonMinutes?: number;
  seasonMVPs?: number;
  seasonCleanSheets?: number;
  uclGoals?: number;
  uclAssists?: number;
  uclAppearances?: number;
  uclMotm?: number;
  uclCleanSheets?: number;
  uclFinalMvp?: boolean;
  uelGoals?: number;
  uelAssists?: number;
  uelAppearances?: number;
  uelMotm?: number;
  uelCleanSheets?: number;
  uelFinalMvp?: boolean;
  ueclGoals?: number;
  ueclAssists?: number;
  ueclAppearances?: number;
  ueclMotm?: number;
  ueclCleanSheets?: number;
  ueclFinalMvp?: boolean;
  titles?: number;
  leagueTitles?: number;
  domesticCupTitle?: boolean;
  uclChampion?: boolean;
  uelChampion?: boolean;
  ueclChampion?: boolean;
  teamSeasonScore?: number;
  uclStageScore?: number;
  uclDecisiveScore?: number;
  uelStageScore?: number;
  uelDecisiveScore?: number;
  ueclStageScore?: number;
  ueclDecisiveScore?: number;
};

export type AwardScoreBreakdown = {
  points: number;
  ratingPoints: number;
  productionPoints: number;
  mvpPoints: number;
  cleanSheetPoints: number;
  championsPoints: number;
  decisivePoints: number;
  trophyPoints: number;
  consistencyPoints: number;
  prestigePoints: number;
  adjustedRating: number;
  leaguePrestige: number;
};

function n(value: number | undefined | null): number {
  return Number.isFinite(value) ? Number(value) : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export type PositionGroup = "GK" | "DEF" | "MID" | "FWD";

/** Demarcación principal (positions[0]); null si el jugador no trae ninguna. */
export function primaryPosition(player: {
  positions?: string[];
  position?: string;
}): PosCode | null {
  return playerPosCodes(player as { positions?: PosCode[]; position?: string })[0] ?? null;
}

/** Grupo según la demarcación PRINCIPAL, no según cualquier secundaria. */
export function positionGroupOf(player: {
  positions?: string[];
  position?: string;
}): PositionGroup {
  const primary = primaryPosition(player);
  if (primary === "GK") return "GK";
  if (primary === "DFC" || primary === "LD" || primary === "LI") return "DEF";
  if (
    primary === "MCD" ||
    primary === "MC" ||
    primary === "MCO" ||
    primary === "MD" ||
    primary === "MI"
  )
    return "MID";
  return "FWD";
}

function goalValue(group: PositionGroup): number {
  // Un gol de un defensa/medio vale más que uno de un delantero centro.
  return group === "GK" ? 3 : group === "DEF" ? 2.2 : group === "MID" ? 1.7 : 1.35;
}

function assistValue(group: PositionGroup): number {
  return group === "GK" ? 2 : group === "DEF" ? 1.5 : group === "MID" ? 1.25 : 1.05;
}

type ScoreOptions = {
  /** Fuerza un prestigio (p. ej. 1 dentro de una misma liga: todos parten igual). */
  prestigeOverride?: number;
  /** Solo estadística de liga (11 de la temporada de una liga). */
  leagueOnly?: boolean;
};

/**
 * Puntuación base única de temporada. La usan Balón de Oro, 11 global,
 * Golden Boy y (en su variante de liga) el 11 de cada liga.
 */
export function awardSeasonScore(
  p: AwardScoreInput,
  options: ScoreOptions = {},
): AwardScoreBreakdown {
  const prestige = options.prestigeOverride ?? leaguePrestige(p.leagueId);
  const productionFactor = 0.28 + 0.72 * prestige;
  const group = positionGroupOf(p);
  const gv = goalValue(group);
  const av = assistValue(group);
  const leagueOnly = options.leagueOnly === true;

  const appearances = leagueOnly ? n(p.leagueAppearances) : n(p.seasonAppearances);
  const minutes = leagueOnly
    ? appearances * 82
    : n(p.seasonMinutes) > 0
      ? n(p.seasonMinutes)
      : appearances * 78;

  // Nota media ajustada por nivel de liga y por tamaño de muestra: con
  // pocos partidos la media se encoge (nadie gana el Balón de Oro en octubre
  // con 6 partidos a 8,50).
  const adjustedRating =
    6.75 + (p.averageRating - 6.75) * (0.2 + 0.8 * prestige) - (1 - prestige) * 0.65;
  const sampleFactor = 0.55 + 0.45 * Math.sqrt(clamp(appearances / 28, 0, 1));
  const ratingPoints = clamp((adjustedRating - 6.55) * 50, 0, 64) * sampleFactor;

  // Producción: doméstica ponderada por liga; Europa sin descuento y con la
  // Champions por encima de Europa/Conference; continentales menores
  // (Libertadores/Sudamericana/AFC…) con descuento fuerte.
  const domesticProduction =
    (n(p.leagueGoals) * gv +
      n(p.leagueAssists) * av +
      (leagueOnly ? 0 : (n(p.cupGoals) * gv + n(p.cupAssists) * av) * 0.85)) *
    productionFactor;
  const europeanProduction = leagueOnly
    ? 0
    : Math.min(
        30,
        (n(p.uclGoals) * 2.6 + n(p.uclAssists) * 1.6) * (gv / 1.35) +
          (n(p.uelGoals) * 1.9 + n(p.uelAssists) * 1.2) * (gv / 1.35) +
          (n(p.ueclGoals) * 1.5 + n(p.ueclAssists) * 0.95) * (gv / 1.35),
      );
  const otherGoals = leagueOnly
    ? 0
    : Math.max(
        0,
        n(p.seasonGoals) -
          n(p.leagueGoals) -
          n(p.cupGoals) -
          n(p.uclGoals) -
          n(p.uelGoals) -
          n(p.ueclGoals),
      );
  const otherAssists = leagueOnly
    ? 0
    : Math.max(
        0,
        n(p.seasonAssists) -
          n(p.leagueAssists) -
          n(p.cupAssists) -
          n(p.uclAssists) -
          n(p.uelAssists) -
          n(p.ueclAssists),
      );
  const otherProduction = Math.min(
    8,
    (otherGoals * gv * 0.4 + otherAssists * av * 0.32) * productionFactor,
  );
  const productionPoints = Math.min(52, domesticProduction + europeanProduction + otherProduction);

  const europeanMotm = n(p.uclMotm) + n(p.uelMotm) + n(p.ueclMotm);
  const otherMotm = leagueOnly ? 0 : Math.max(0, n(p.seasonMVPs) - n(p.leagueMotm) - europeanMotm);
  const mvpPoints = Math.min(
    20,
    n(p.leagueMotm) * 1.7 * productionFactor +
      otherMotm * 1.0 * productionFactor +
      (leagueOnly ? 0 : n(p.uclMotm) * 2.8 + n(p.uelMotm) * 2.0 + n(p.ueclMotm) * 1.5),
  );

  const cleanSheetPoints = leagueOnly
    ? group === "GK"
      ? Math.min(18, n(p.leagueCleanSheets) * 0.9)
      : group === "DEF"
        ? Math.min(6, n(p.leagueCleanSheets) * 0.16)
        : 0
    : group === "GK"
      ? Math.min(
          18,
          n(p.leagueCleanSheets) * 0.9 * productionFactor +
            n(p.uclCleanSheets) * 1.4 +
            n(p.uelCleanSheets) * 1.0 +
            n(p.ueclCleanSheets) * 0.75,
        )
      : group === "DEF"
        ? Math.min(6, n(p.leagueCleanSheets) * 0.16 * productionFactor + n(p.uclCleanSheets) * 0.3)
        : group === "MID"
          ? Math.min(2, n(p.leagueCleanSheets) * 0.05 * productionFactor)
          : 0;

  // Recorrido europeo del equipo, escalado por la participación real del
  // jugador (no cobra el suplente que no jugó la Champions).
  const stageShare = (apps: number) => clamp(apps / 8, 0, 1);
  const championsPoints = leagueOnly
    ? 0
    : Math.min(
        16,
        n(p.uclStageScore) * 0.55 * stageShare(n(p.uclAppearances)) +
          n(p.uelStageScore) * 0.38 * stageShare(n(p.uelAppearances)) +
          n(p.ueclStageScore) * 0.26 * stageShare(n(p.ueclAppearances)) +
          (p.uclChampion ? 6 * stageShare(n(p.uclAppearances)) : 0) +
          (p.uelChampion ? 3.5 * stageShare(n(p.uelAppearances)) : 0) +
          (p.ueclChampion ? 2 * stageShare(n(p.ueclAppearances)) : 0),
      );
  const decisivePoints = leagueOnly
    ? 0
    : Math.min(
        20,
        n(p.uclDecisiveScore) * 0.35 +
          n(p.uelDecisiveScore) * 0.24 +
          n(p.ueclDecisiveScore) * 0.17 +
          (p.uclFinalMvp ? 5 : 0) +
          (p.uelFinalMvp ? 3 : 0) +
          (p.ueclFinalMvp ? 2 : 0),
      );

  const trophyPoints = Math.min(
    28,
    n(p.leagueTitles) * (4 + 8 * prestige) +
      (leagueOnly || !p.domesticCupTitle ? 0 : 2 + 4 * prestige) +
      (leagueOnly
        ? 0
        : (p.uclChampion ? 8 : 0) + (p.uelChampion ? 5 : 0) + (p.ueclChampion ? 3 : 0)) +
      Math.min(6, n(p.teamSeasonScore) * 0.1 * productionFactor),
  );

  const consistencyPoints = Math.min(10, minutes / 320) * (0.55 + 0.45 * prestige);

  // Prestigio individual: desempate pequeño a favor de la estrella mundial
  // frente al jugador de liga menor con la nota inflada. Nunca decide solo.
  const prestigePoints = leagueOnly
    ? 0
    : Math.min(
        7.5,
        clamp((Math.max(n(p.rating), n(p.currentOVR)) - 83) * 0.8, 0, 6.5) +
          clamp((n(p.marketValue) - 60) / 40, 0, 2),
      );

  const points =
    ratingPoints +
    productionPoints +
    mvpPoints +
    cleanSheetPoints +
    championsPoints +
    decisivePoints +
    trophyPoints +
    consistencyPoints +
    prestigePoints;

  return {
    points,
    ratingPoints,
    productionPoints,
    mvpPoints,
    cleanSheetPoints,
    championsPoints,
    decisivePoints,
    trophyPoints,
    consistencyPoints,
    prestigePoints,
    adjustedRating,
    leaguePrestige: prestige,
  };
}

/**
 * Puntuación dentro de una liga (11 de la temporada de esa liga): misma
 * base, pero solo con estadística de liga y sin descuento por prestigio
 * (dentro de la liga todos juegan la misma competición).
 */
export function leagueSeasonScore(p: AwardScoreInput): AwardScoreBreakdown {
  return awardSeasonScore(p, { prestigeOverride: 1, leagueOnly: true });
}

export type MonthlyScoreInput = {
  goals: number;
  assists: number;
  appearances: number;
  averageRating: number;
  mvpCount: number;
  cleanSheets: number;
};

/** Jugador/11 del mes de una liga: misma lógica, escala mensual. */
export function monthlyAwardScore(month: MonthlyScoreInput, player: AwardScoreInput): number {
  const group = positionGroupOf(player);
  return (
    (month.averageRating - 6.2) * 31 +
    month.goals * goalValue(group) * 1.35 +
    month.assists * assistValue(group) * 1.35 +
    month.mvpCount * 4.1 +
    month.cleanSheets * (group === "GK" ? 3.5 : group === "DEF" ? 0.8 : 0.3) +
    month.appearances * 0.45
  );
}

export type EuropeanCompetition = "ucl" | "uel" | "uecl";

const EUROPEAN_PRESTIGE: Record<EuropeanCompetition, number> = {
  ucl: 1,
  uel: 0.8,
  uecl: 0.64,
};

/**
 * Mejor jugador / 11 de una competición europea: misma estructura que la
 * puntuación de temporada, restringida a esa competición. `progressBonus`
 * (ronda alcanzada por su equipo) lo calcula awards.ts desde los fixtures.
 */
export function europeanAwardScore(
  p: AwardScoreInput,
  competition: EuropeanCompetition,
  progressBonus: number,
): number {
  const prestige = EUROPEAN_PRESTIGE[competition];
  const group = positionGroupOf(p);
  const gv = goalValue(group);
  const av = assistValue(group);
  const apps =
    competition === "ucl"
      ? n(p.uclAppearances)
      : competition === "uel"
        ? n(p.uelAppearances)
        : n(p.ueclAppearances);
  if (apps <= 0) return -Infinity;
  const goals =
    competition === "ucl" ? n(p.uclGoals) : competition === "uel" ? n(p.uelGoals) : n(p.ueclGoals);
  const assists =
    competition === "ucl"
      ? n(p.uclAssists)
      : competition === "uel"
        ? n(p.uelAssists)
        : n(p.ueclAssists);
  const motm =
    competition === "ucl" ? n(p.uclMotm) : competition === "uel" ? n(p.uelMotm) : n(p.ueclMotm);
  const cleanSheets =
    competition === "ucl"
      ? n(p.uclCleanSheets)
      : competition === "uel"
        ? n(p.uelCleanSheets)
        : n(p.ueclCleanSheets);
  const decisive =
    competition === "ucl"
      ? n(p.uclDecisiveScore)
      : competition === "uel"
        ? n(p.uelDecisiveScore)
        : n(p.ueclDecisiveScore);
  const finalMvp =
    competition === "ucl" ? p.uclFinalMvp : competition === "uel" ? p.uelFinalMvp : p.ueclFinalMvp;
  const champion =
    competition === "ucl" ? p.uclChampion : competition === "uel" ? p.uelChampion : p.ueclChampion;

  // La nota media disponible es la de toda la temporada: se ajusta por la
  // liga del jugador y pesa menos que la producción en la competición.
  const adjusted = adjustedAwardRating(p.averageRating, p.leagueId);
  return (
    (adjusted - 6.35) * 26 * prestige +
    goals * gv * 2.1 * prestige +
    assists * av * 1.7 * prestige +
    motm * 4.4 * prestige +
    cleanSheets * (group === "GK" ? 2.7 : group === "DEF" ? 0.7 : 0.3) * prestige +
    apps * 0.35 +
    progressBonus * 1.6 * prestige +
    Math.min(18, decisive * 0.3) * prestige +
    (champion ? 4 * prestige : 0) +
    (finalMvp ? 5 * prestige : 0)
  );
}

/* ------------------------------------------------------------------ */
/* 11 ideal 4-3-3 con demarcaciones naturales                          */
/* ------------------------------------------------------------------ */

export type AwardSlot = "GK" | "LB" | "CB" | "RB" | "CM" | "CAM" | "LW" | "ST" | "RW";

/** Orden de puestos del 11 (coincide con el campo de la UI de premios). */
export const AWARD_XI_SLOTS: AwardSlot[] = [
  "GK",
  "LB",
  "CB",
  "CB",
  "RB",
  "CM",
  "CM",
  "CAM",
  "LW",
  "ST",
  "RW",
];

/** Demarcaciones principales que ocupan el puesto de forma natural. */
const SLOT_NATURAL: Record<AwardSlot, PosCode[]> = {
  GK: ["GK"],
  LB: ["LI"],
  CB: ["DFC"],
  RB: ["LD"],
  // Los dos interiores/pivotes: MCD y MC son ambos naturales ahí.
  CM: ["MCD", "MC"],
  CAM: ["MCO"],
  LW: ["EI"],
  ST: ["DC"],
  RW: ["ED"],
};

/** Posición secundaria que habilita el puesto (si figura en su lista). */
const SLOT_SECONDARY_CODE: Record<AwardSlot, PosCode> = {
  GK: "GK",
  LB: "LI",
  CB: "DFC",
  RB: "LD",
  CM: "MC",
  CAM: "MCO",
  LW: "EI",
  ST: "DC",
  RW: "ED",
};

/**
 * Principales afines al puesto (misma banda/línea): un MD puede ser el
 * extremo derecho del 11, un MC el MCO, etc., con penalización moderada.
 * Todo lo demás (extremo de lateral, mediocentro de central, central de
 * lateral…) es otra línea y paga penalización fuerte.
 */
const SLOT_AFFINE_PRIMARY: Record<AwardSlot, PosCode[]> = {
  GK: [],
  // Lateral es lateral: un medio/extremo de banda no es afín al lateral.
  LB: [],
  CB: [],
  RB: [],
  CM: ["MCO"],
  CAM: ["MC"],
  LW: ["MI"],
  ST: [],
  RW: ["MD"],
};

const SLOT_GROUP: Record<AwardSlot, PositionGroup> = {
  GK: "GK",
  LB: "DEF",
  CB: "DEF",
  RB: "DEF",
  CM: "MID",
  CAM: "MID",
  LW: "FWD",
  ST: "FWD",
  RW: "FWD",
};

/**
 * Penalización por encaje en el puesto (0 = natural; -Infinity = no puede
 * ocuparlo). Solo puede ocuparlo quien lo tiene como principal, como
 * secundaria listada, o cuya principal es afín de la misma línea/banda.
 */
export function slotFitPenalty(
  player: { positions?: string[]; position?: string },
  slot: AwardSlot,
): number {
  const codes = playerPosCodes(player as { positions?: PosCode[]; position?: string });
  const primary = codes[0] ?? null;
  if (!primary) return -Infinity;
  if (SLOT_NATURAL[slot].includes(primary)) return 0;
  if (slot === "CM" && primary === "MCD") return 0;
  const affine = SLOT_AFFINE_PRIMARY[slot].includes(primary);
  const listed =
    codes.includes(SLOT_SECONDARY_CODE[slot]) || (slot === "CM" && codes.includes("MCD"));
  if (listed) {
    if (affine) return -12;
    // Lateral del otro lado (LD↔LI) es reconversión menor; central↔lateral
    // ya es otra demarcación defensiva y paga mucho más.
    if ((slot === "LB" && primary === "LD") || (slot === "RB" && primary === "LI")) return -18;
    if (
      ((slot === "LB" || slot === "RB") && primary === "DFC") ||
      (slot === "CB" && (primary === "LD" || primary === "LI"))
    )
      return -45;
    // Secundaria de la misma línea (EI con DC secundario) vs otra línea
    // (extremo de lateral, mediocentro de central): esta última es casi
    // prohibitiva, solo cubre el puesto si no hay ningún natural.
    return positionGroupOf(player) === SLOT_GROUP[slot] ? -20 : -65;
  }
  if (affine) return -18;
  return -Infinity;
}

/**
 * Mejor 11 (asignación global óptima, algoritmo húngaro) maximizando
 * puntuación + penalización de encaje.
 *
 * `lockedIds` (en orden de prioridad, p. ej. el top-5 del Balón de Oro) se
 * colocan antes en su puesto natural/afín si hay hueco: garantiza la
 * coherencia premio↔11 y que una estrella solo se quede fuera por
 * demarcación (puesto ya ocupado por otro top), no por la optimización.
 */
export function buildAwardXI<T extends AwardScoreInput>(
  candidates: T[],
  scoreOf: (player: T) => number,
  lockedIds: string[] = [],
): T[] {
  const slots = AWARD_XI_SLOTS;
  const byId = new Map<string, T>();
  for (const candidate of candidates) {
    if (!byId.has(candidate.id) && Number.isFinite(scoreOf(candidate)))
      byId.set(candidate.id, candidate);
  }
  const pool = [...byId.values()];
  if (pool.length < slots.length) return [];
  const score = new Map(pool.map((player) => [player.id, scoreOf(player)]));

  const assignment = new Array<T | null>(slots.length).fill(null);
  const used = new Set<string>();

  for (const id of lockedIds) {
    const player = byId.get(id);
    if (!player || used.has(id)) continue;
    // Mejor puesto libre natural/afín para esta estrella.
    let bestSlot = -1;
    let bestPenalty = -Infinity;
    for (let i = 0; i < slots.length; i++) {
      if (assignment[i]) continue;
      const penalty = slotFitPenalty(player, slots[i]);
      if (penalty >= -18 && penalty > bestPenalty) {
        bestPenalty = penalty;
        bestSlot = i;
      }
    }
    if (bestSlot >= 0) {
      assignment[bestSlot] = player;
      used.add(id);
    }
  }

  const freeSlots = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ index }) => !assignment[index]);
  const freePlayers = pool.filter((player) => !used.has(player.id));
  if (freeSlots.length > 0) {
    if (freePlayers.length < freeSlots.length) return [];
    const fit = freeSlots.map(({ slot }) =>
      freePlayers.map((player) => slotFitPenalty(player, slot)),
    );
    const validValues = freePlayers.flatMap((player, playerIndex) =>
      freeSlots.map((_, slotIndex) =>
        Number.isFinite(fit[slotIndex][playerIndex])
          ? score.get(player.id)! + fit[slotIndex][playerIndex]
          : -Infinity,
      ),
    );
    const finite = validValues.filter(Number.isFinite);
    if (finite.length < freeSlots.length) return [];
    const maxValue = Math.max(...finite);
    const invalidCost = 1e9;
    const costs = freeSlots.map((_, slotIndex) =>
      freePlayers.map((player, playerIndex) =>
        Number.isFinite(fit[slotIndex][playerIndex])
          ? maxValue - (score.get(player.id)! + fit[slotIndex][playerIndex])
          : invalidCost,
      ),
    );

    // Algoritmo húngaro rectangular (puestos libres x jugadores).
    const rowCount = freeSlots.length;
    const colCount = freePlayers.length;
    const u = new Array(rowCount + 1).fill(0);
    const v = new Array(colCount + 1).fill(0);
    const matchedRow = new Array(colCount + 1).fill(0);
    const previousCol = new Array(colCount + 1).fill(0);
    for (let row = 1; row <= rowCount; row++) {
      matchedRow[0] = row;
      let col0 = 0;
      const minCost = new Array(colCount + 1).fill(Infinity);
      const seen = new Array(colCount + 1).fill(false);
      do {
        seen[col0] = true;
        const row0 = matchedRow[col0];
        let delta = Infinity;
        let col1 = 0;
        for (let col = 1; col <= colCount; col++) {
          if (seen[col]) continue;
          const reduced = costs[row0 - 1][col - 1] - u[row0] - v[col];
          if (reduced < minCost[col]) {
            minCost[col] = reduced;
            previousCol[col] = col0;
          }
          if (minCost[col] < delta) {
            delta = minCost[col];
            col1 = col;
          }
        }
        if (!Number.isFinite(delta)) return [];
        for (let col = 0; col <= colCount; col++) {
          if (seen[col]) {
            u[matchedRow[col]] += delta;
            v[col] -= delta;
          } else {
            minCost[col] -= delta;
          }
        }
        col0 = col1;
      } while (matchedRow[col0] !== 0);
      do {
        const col1 = previousCol[col0];
        matchedRow[col0] = matchedRow[col1];
        col0 = col1;
      } while (col0 !== 0);
    }
    for (let col = 1; col <= colCount; col++) {
      if (matchedRow[col] > 0)
        assignment[freeSlots[matchedRow[col] - 1].index] = freePlayers[col - 1];
    }
  }

  if (
    assignment.some(
      (player, slotIndex) => !player || !Number.isFinite(slotFitPenalty(player, slots[slotIndex])),
    )
  )
    return [];
  return assignment as T[];
}

/**
 * Ranking del Balón de Oro: orden puro por la puntuación base de temporada
 * (mínimo 10 partidos). Sin filtros de élite ni ganadores forzados.
 */
export function rankAwardSeason<T extends AwardScoreInput>(
  players: T[],
  limit = 30,
): Array<{ player: T; breakdown: AwardScoreBreakdown }> {
  return players
    .filter((p) => (p.seasonAppearances ?? 0) >= 10)
    .map((player) => ({ player, breakdown: awardSeasonScore(player) }))
    .sort(
      (a, b) =>
        b.breakdown.points - a.breakdown.points ||
        (b.player.uclDecisiveScore ?? 0) - (a.player.uclDecisiveScore ?? 0) ||
        b.breakdown.adjustedRating - a.breakdown.adjustedRating ||
        (b.player.currentOVR ?? b.player.rating ?? 0) -
          (a.player.currentOVR ?? a.player.rating ?? 0),
    )
    .slice(0, limit);
}

/**
 * 11 de la temporada global con la misma puntuación que el Balón de Oro.
 * El top-5 del Balón de Oro queda bloqueado en su puesto natural/afín si
 * hay hueco: una estrella solo se queda fuera por demarcación.
 */
export function buildGlobalSeasonXI<T extends AwardScoreInput>(players: T[]): T[] {
  const lockedIds = rankAwardSeason(players, 5).map(({ player }) => player.id);
  const scoreOf = (p: T) => awardSeasonScore(p).points;
  for (const minAppearances of [10, 6, 3, 1]) {
    const xi = buildAwardXI(
      players.filter((p) => (p.seasonAppearances ?? 0) >= minAppearances),
      scoreOf,
      lockedIds,
    );
    if (xi.length === 11) return xi;
  }
  return [];
}

/**
 * 11 de la temporada de una liga: solo jugadores de esa liga y solo
 * estadística de liga, misma base y demarcaciones naturales. Su top-3 de
 * liga queda bloqueado en su puesto natural si hay hueco.
 */
export function buildLeagueSeasonXI<T extends AwardScoreInput>(
  leagueId: string,
  players: T[],
): T[] {
  const inLeague = players.filter((p) => p.leagueId === leagueId);
  const scoreOf = (p: T) => leagueSeasonScore(p).points;
  const lockedIds = [...inLeague]
    .filter((p) => (p.leagueAppearances ?? 0) >= 5)
    .sort((a, b) => scoreOf(b) - scoreOf(a))
    .slice(0, 3)
    .map((p) => p.id);
  for (const minAppearances of [8, 5, 3, 1]) {
    const xi = buildAwardXI(
      inLeague.filter((p) => (p.leagueAppearances ?? 0) >= minAppearances),
      scoreOf,
      lockedIds,
    );
    if (xi.length === 11) return xi;
  }
  return [];
}
