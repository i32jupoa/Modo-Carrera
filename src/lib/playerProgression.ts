/**
 * Sistema dinámico de progresión/regresión de jugadores.
 *
 * Principios (recalibración rendimiento 2026-12-18, casos Olise/Inácio):
 * - El RENDIMIENTO de la temporada es el factor principal de subida/bajada:
 *   temporada histórica en plenitud +2/+3 incluso con media alta, muy buena
 *   +1/+2, buena +0,5/+1, normal ~0 y mala bajada visible.
 * - El potencial es un PLUS (margen amplio acelera, sobre todo de joven),
 *   no el freno principal: pegado o por encima de él se sigue subiendo si
 *   se rinde, y un temporadón lo empuja hacia arriba.
 * - La edad modula (plenitud plena, veterano declina salvo excepción),
 *   no anula un temporadón; la media alta exige más, pero con un solo
 *   freno suave, no tres multiplicados (media × potencial × producción).
 * - La media evoluciona durante la temporada, no solo en verano.
 * - La SUBIDA por rendimiento se escala suave por nivel de liga
 *   (2026-12-30): el mismo temporadón en Brasil/Arabia no fabrica la
 *   misma élite que en la Premier. Las bajadas no se escalan.
 * - Los atributos evolucionan junto a la media, con especialización
 *   según la demarcación y magnitud coherente con el cambio de media.
 */

import type { DynamicPlayerStats, PlayerAttributeRatings, SeasonStats } from "@/types/playerStats";
import type { PosCode } from "@/lib/positions";
import { leaguePrestige } from "./awardsCore.ts";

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
    // Decimales conservados (como currentOVR): redondear aquí cada mes
    // borraba la evolución del potencial y lo volvía un techo rígido.
    // La interfaz redondea al mostrar.
    potentialOVR: Number(normalizedPotential.toFixed(3)),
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
  // La edad modula, no anula: plenitud (24-28) crece casi a pleno
  // rendimiento y el temporadón veterano sigue siendo excepción visible.
  // El declive explícito de `ageDeclinePerMonth` (desde ~29) es el que
  // compensa a la población veterana, no apagar el crecimiento a 0,2.
  if (age <= 18) return 1.16;
  if (age <= 20) return 1.13;
  if (age <= 22) return 1.08;
  if (age <= 24) return 1.04;
  if (age <= 26) return 1.0;
  if (age <= 28) return 0.9;
  if (age <= 30) return 0.64;
  if (age <= 32) return 0.5;
  if (age <= 34) return 0.45;
  if (age <= 36) return 0.3;
  return 0.18;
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

/** Techo de crecimiento: el potencial es una estimación con margen
 * amplio (+2, +1 extra si la temporada es un temporadón o explosión
 * juvenil), no un freno. Nunca fuerza una bajada: si el jugador ya está
 * por encima, simplemente deja de crecer por esta vía. */
function growthCeiling(stats: DynamicPlayerStats, age: number, performance: number): number {
  const breakout = age <= 23 && performance >= 0.55 ? 1 : 0;
  const temporadon = performance >= 0.7 ? 1 : performance >= 0.55 ? 0.5 : 0;
  return Math.max(stats.currentOVR, stats.potentialOVR + 2 + breakout + temporadon);
}

/** El potencial como PLUS, no como freno: margen amplio acelera un poco
 * (sobre todo vía los términos de desarrollo joven), y estar pegado o
 * por encima apenas recorta si el rendimiento acompaña. Antes este
 * factor (0,25-0,68 en la élite) multiplicaba con el de media alta y el
 * de edad y dejaba un Balón de Oro en +0,67. */
function potentialPlusFactor(stats: DynamicPlayerStats, performance = 0): number {
  const gap = stats.potentialOVR - stats.currentOVR;
  if (gap <= 0) return performance >= 0.55 ? 0.94 : 0.85;
  if (gap <= 1) return 0.94;
  if (gap <= 2) return 0.98;
  if (gap <= 6) return 1.02;
  return 1.06;
}

/** Plus de margen para la producción excepcional: el delantero de 79
 * con 34 goles y potencial 85 explota hacia su techo; la estrella ya
 * hecha recibe la misma producción como reconocimiento, sin duplicar. */
function potentialGapOutputFactor(stats: DynamicPlayerStats): number {
  const gap = stats.potentialOVR - stats.currentOVR;
  const base = gap >= 5 ? 2.45 : gap >= 3 ? 1.45 : gap >= 1 ? 1.0 : 0.8;
  // El plus de margen es para explotar hacia el techo desde media
  // baja/media (79 con 34 goles); a 84+ la misma producción ya la
  // reconoce la curva y no se duplica por tener potencial 90.
  return base >= 1 ? 1 + (base - 1) * clamp((88 - stats.currentOVR) / 10, 0.35, 1) : base;
}

/** Único freno élite de la producción/reconocimiento excepcional:
 * a 94+ casi no suma (techo del juego), a 90 suma un tercio, a 84 casi
 * entero. Sustituye al triple freno anterior. */
function eliteOutputFactor(ovr: number): number {
  return clamp((93 - ovr) / 11, 0.05, 1);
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
      // Auditoría 2026-12-18: era 0,5 pero la portería defensiva nunca se
      // registraba al MCD (solo a DFC/LD/LI): peso muerto. Ahora se le
      // registra como a la defensa y el peso baja a 0,25 para que una
      // defensa élite sume sin dominar el índice.
      cleanWeight: 0.25,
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
  // Extremos y medios de banda (Olise MD/ED): atacantes. Antes caían en
  // el perfil MC y su producción histórica se valoraba como la de un
  // mediocentro, con bonus de producción capado a nivel MC.
  if (["ED", "EI", "MD", "MI"].includes(primary)) {
    return {
      goal: 0.32,
      assist: 0.3,
      clean: 0.1,
      goalWeight: 0.5,
      assistWeight: 0.45,
      cleanWeight: 0.05,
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
        cleanWeight: 0.08,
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
 * mucho más que pasar de 80 a 81, pero es UN freno suave. Antes 90 OVR
 * crecía al 36% y además multiplicaba por potencial (0,68) y por el freno
 * élite de producción (0,375): el temporadón histórico quedaba en nada.
 * No frena las caídas por rendimiento o edad. */
function overallGrowthFactor(ovr: number): number {
  if (ovr < 70) return 1.08;
  if (ovr < 76) return 1.0;
  if (ovr < 80) return 0.92;
  if (ovr < 84) return 0.88;
  if (ovr < 88) return 0.72;
  if (ovr < 91) return 0.66;
  if (ovr < 93) return 0.5;
  if (ovr < 95) return 0.3;
  return 0.18;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Factor de liga para la subida por rendimiento (2026-12-30).
 *
 * Auditoría reproducida: un DC de 26 años, 84/86, 28 goles y nota 7,45
 * subía +3,21 hiciera el temporadón en Premier, Brasil o Arabia; la
 * función ni recibía la liga. En premios esas ligas ya cuentan mucho
 * menos (prestigio Brasil 0,42, Arabia 0,34 en `awardsCore`), pero en
 * evolución valían lo mismo y las ligas menores fabricaban élite al
 * mismo ritmo que Inglaterra.
 *
 * Escala suave y convexa sobre ese mismo prestigio, sin copiarlo tal
 * cual (copiarlo castigaría Brasil al 42%): factor = 1 - 0,5·(1-p)^1,35.
 * A media 84+ (puerta completa): Premier 1,00 · LaLiga 0,99 ·
 * Bundesliga 0,98 · Ligue 1 0,97 · Portugal 0,89 · Eredivisie 0,87 ·
 * Championship 0,78 · Brasil/Argentina 0,76 · México 0,74 · MLS/Japón
 * 0,73 · Arabia/Corea 0,72 · India 0,64. Una temporada loca en liga
 * menor sigue subiendo visiblemente, solo menos que en élite.
 *
 * Puerta por media: el castigo es para fabricar élite, no para el
 * desarrollo normal del modesto (un 68 en Brasil que crece a 72 es el
 * camino real de esa liga). La fuerza crece de 0,3 a media ≤68 hasta
 * 1 a media 84+. Sin liga conocida (agente libre, harness, save que no
 * resuelve club) el factor es 1: nada retroactivo ni inventado.
 *
 * Doble conteo revisado: la nota del motor depende de la media absoluta
 * y la producción de un 84 contra defensas menores sale inflada, no
 * desinflada; escalar la subida corrige, no castiga dos veces. Solo se
 * escala el delta neto POSITIVO: mala temporada, banquillo y declive
 * bajan igual en cualquier liga.
 */
export function leagueEvolutionFactor(
  leagueId: string | null | undefined,
  currentOVR: number,
): number {
  if (!leagueId) return 1;
  const prestige = leaguePrestige(leagueId);
  const base = 1 - 0.5 * Math.pow(1 - prestige, 1.35);
  const strength = clamp((currentOVR - 68) / 16, 0.3, 1);
  return 1 - (1 - base) * strength;
}

/** Escala solo la subida neta; las bajadas pasan intactas. */
function scalePositiveDelta(delta: number, leagueId: string | null | undefined, ovr: number): number {
  return delta > 0 ? delta * leagueEvolutionFactor(leagueId, ovr) : delta;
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

  // Las porterías a cero solo se registran al portero (recordCleanSheet
  // se llama con el GK): un central llega siempre con seasonCleanSheets=0
  // y antes eso leía como "su defensa encaja siempre" (85% de su
  // producción a cero, índice capado ~0,6 en su mejor temporada). Para
  // no-porteros la portería a cero solo suma si viene registrada y por
  // encima de la referencia; nunca resta por no estar registrada.
  const isGoalkeeper = positions[0] === "GK";
  const cleanPart = isGoalkeeper
    ? cleanRatio * weights.cleanWeight
    : Math.max(0, cleanRatio - 1) * weights.cleanWeight;

  return clamp(
    goalRatio * weights.goalWeight + assistRatio * weights.assistWeight + cleanPart,
    0,
    2.5,
  );
}

/** Índice de rendimiento de la temporada en [-1, 1]: la señal principal
 * de la evolución. Exportado para tests/harness de calibración. */
export function calculatePerformanceIndex(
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
  // Centro de nota POR DEMARCACIÓN (auditoría 2026-12-18, temporada real
  // simulada con el motor de partido, 6 ligas x 2 semillas): la nota
  // mediana del titular regular no es 6,65 para nadie; va de 6,36 (MCD/MD)
  // a 6,55 (GK), con DFC 6,42 y MC 6,39. Con el centro único en 6,65 el
  // titular normal de casi todas las demarcaciones puntuaba como si
  // hubiera hecho una temporada discreta, y el central/MCD —que viven de
  // la nota— quedaban sistemáticamente por debajo del delantero. Sin
  // muestra de notas se usa el centro de su demarcación (neutro de verdad).
  const ratingCenter =
    (
      {
        GK: 6.55,
        DFC: 6.42,
        LD: 6.48,
        LI: 6.48,
        MCD: 6.36,
        MC: 6.39,
        MCO: 6.48,
        MD: 6.36,
        MI: 6.44,
        ED: 6.47,
        EI: 6.47,
        DC: 6.52,
      } as Record<string, number>
    )[positions[0]] ?? 6.45;
  const averageRating = hasRatingSample
    ? Number(stats.seasonAverageRating) || ratingCenter
    : ratingCenter;
  const ratingPart = clamp(
    (averageRating - ratingCenter) / (averageRating >= ratingCenter ? 0.68 : 0.78),
    -1,
    1,
  );

  const productionIndex = calculateProductionImpact(stats, positions, _context);
  const primary = positions[0];
  const isDefender = ["DFC", "LD", "LI"].includes(primary);
  const isDefensiveMidfielder = primary === "MCD";
  const isWide = ["ED", "EI", "MD", "MI"].includes(primary);
  const role = roleFromPositions(positions);

  // Producción centrada: la del titular normal de cada rol es ~neutra,
  // la excepcional despega y la pobre resta. Para el central la
  // producción es solo plus (goles/asistencias/porterías registradas):
  // su temporada la describen la nota, los MVP y la continuidad.
  // Centros de producción = producción media REAL del titular regular de
  // cada demarcación en el motor de partido (auditoría 2026-12-18). Antes
  // se asumía un titular que el motor no produce (MC 0,58 cuando el MC
  // real produce 0,34; DC 0,68 frente a 0,54; extremo 0,66 frente a 0,54):
  // el titular normal restaba producción en casi todas las demarcaciones
  // y solo el temporadón goleador escapaba. El lateral produce más que el
  // central (0,29 frente a 0,15) y ya no comparte centro con él.
  const isFullback = primary === "LD" || primary === "LI";
  const productionCenter = isDefender
    ? isFullback
      ? 0.22
      : 0.12
    : isDefensiveMidfielder
      ? 0.3
      : primary === "MCO"
        ? 0.56
        : isWide
          ? 0.52
          : role === "MID"
            ? 0.34
            : role === "GK"
              ? 0.6
              : 0.52;
  const productionDenominator = isDefender ? 0.85 : role === "MID" ? 0.95 : 1.0;
  // Producir por encima de la referencia de tu demarcación cuenta un
  // poco más que quedarse por debajo (la buena temporada se nota).
  const productionPart = clamp(
    (productionIndex - productionCenter) / productionDenominator +
      (productionIndex > productionCenter && !isDefender && role !== "GK"
        ? stats.currentOVR >= 88
          ? 0.02
          : 0.06
        : 0),
    isDefender ? -0.18 : -0.6,
    isDefender ? 0.85 : 1,
  );

  const mvpRate = stats.seasonMVPs / Math.max(1, stats.seasonAppearances);
  const mvpPart = clamp((mvpRate - 0.02) / 0.1, 0, 1);
  const availability = clamp(stats.seasonAppearances / 24, 0, 1);
  const minutesPerAppearance = stats.seasonMinutes / Math.max(1, stats.seasonAppearances);
  const minuteQuality = clamp((minutesPerAppearance - 45) / 45, 0, 1);

  let ratingWeight: number;
  let productionWeight: number;
  let mvpWeight: number;
  let availabilityWeight: number;
  if (isDefender) {
    // La nota manda para el central/lateral (su producción registrada es
    // escasa por diseño del juego); MVP y continuidad confirman.
    ratingWeight = 0.68;
    productionWeight = 0.17;
    mvpWeight = 0.08;
    availabilityWeight = 0.07;
  } else if (isDefensiveMidfielder) {
    ratingWeight = 0.52;
    productionWeight = 0.34;
    mvpWeight = 0.09;
    availabilityWeight = 0.05;
  } else if (role === "GK") {
    ratingWeight = 0.44;
    productionWeight = 0.43;
    mvpWeight = 0.09;
    availabilityWeight = 0.04;
  } else if (isWide) {
    ratingWeight = 0.34;
    productionWeight = 0.53;
    mvpWeight = 0.1;
    availabilityWeight = 0.03;
  } else if (role === "MID") {
    ratingWeight = 0.42;
    productionWeight = 0.45;
    mvpWeight = 0.09;
    availabilityWeight = 0.04;
  } else {
    ratingWeight = 0.3;
    productionWeight = 0.57;
    mvpWeight = 0.1;
    availabilityWeight = 0.03;
  }

  // Disponibilidad y minutos centrados: ser titular habitual es lo
  // esperado, no un bonus; jugar poco sí resta.
  return clamp(
    ratingPart * ratingWeight +
      productionPart * productionWeight +
      mvpPart * mvpWeight +
      (availability - 0.7) *
        availabilityWeight *
        clamp(stats.seasonAppearances / 12, 0.3, 1) +
      (minuteQuality - 0.6) * 0.02,
    -1,
    1,
  );
}

function getAttributeWeights(positions: PosCode[]): PlayerAttributeRatings {
  // Por demarcación principal, no por bloque: un MD como Olise no debe
  // ganar DEF como un MC ni PAS 1,6x su subida de media.
  const primary = positions[0];
  switch (primary) {
    case "GK":
      return { PAC: 0.05, SHO: 0.02, PAS: 0.18, DRI: 0.05, DEF: 0.5, PHY: 0.2 };
    case "DFC":
      return { PAC: 0.13, SHO: 0.04, PAS: 0.16, DRI: 0.05, DEF: 0.38, PHY: 0.24 };
    case "LD":
    case "LI":
      return { PAC: 0.2, SHO: 0.05, PAS: 0.2, DRI: 0.1, DEF: 0.3, PHY: 0.15 };
    case "MCD":
      return { PAC: 0.1, SHO: 0.06, PAS: 0.28, DRI: 0.12, DEF: 0.28, PHY: 0.16 };
    case "MCO":
      return { PAC: 0.1, SHO: 0.2, PAS: 0.3, DRI: 0.26, DEF: 0.04, PHY: 0.1 };
    case "MD":
    case "MI":
    case "ED":
    case "EI":
      return { PAC: 0.2, SHO: 0.2, PAS: 0.24, DRI: 0.26, DEF: 0.03, PHY: 0.07 };
    case "DC":
      return { PAC: 0.17, SHO: 0.37, PAS: 0.12, DRI: 0.2, DEF: 0.03, PHY: 0.11 };
    default:
      return { PAC: 0.08, SHO: 0.15, PAS: 0.31, DRI: 0.2, DEF: 0.13, PHY: 0.13 };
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

  // Margen de desarrollo como plus: amplio acelera al prospecto; escaso
  // ya no hunde a la estrella (antes 0,3-0,52 multiplicando en la élite).
  if (gap <= 0) return 0.82;
  if (stats.currentOVR >= 88) return clamp(0.82 + gap / 20, 0.8, 1.02);
  if (stats.currentOVR >= 84) return clamp(0.86 + gap / 18, 0.84, 1.08);
  if (stats.currentOVR >= 80) return clamp(0.9 + gap / 14, 0.86, 1.16);
  return clamp(0.88 + gap / 8, 0.72, 1.48);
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
  const primary = positions[0];
  if (["ED", "EI", "MD", "MI"].includes(primary)) {
    // Extremo histórico (máximo goleador y asistente): producción de
    // atacante, no de mediocentro. Umbrales de titular de banda bueno.
    goalBonus = clamp((goalsPer90 - 0.22) * 0.55, 0, 0.35);
    assistBonus = clamp((assistsPer90 - 0.22) * 0.5, 0, 0.2);
  } else if (role === "FWD") {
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
    // Central/lateral de una defensa de élite: muchas porterías a cero
    // también son producción excepcional en su demarcación.
    const cleanRate = Math.max(0, Number(stats.seasonCleanSheets) || 0) / appearances;
    goalBonus += clamp((cleanRate - 0.34) * 0.22, 0, 0.07);
  } else if (role === "GK") {
    const cleanRate = Math.max(0, Number(stats.seasonCleanSheets) || 0) / appearances;
    goalBonus = clamp((cleanRate - 0.36) * 0.42, 0, 0.14);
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
  // El potencial se descubre jugando: un temporadón lo sube de forma
  // visible también en plenitud (antes apenas +0,02 por temporada y el
  // techo parecía de hormigón), y una temporada mala o sin minutos de
  // joven lo baja: el desarrollo estancado se nota primero ahí.
  const youthFactor = age <= 21 ? 1 : age <= 24 ? 0.85 : age <= 27 ? 0.65 : age <= 30 ? 0.42 : 0.25;
  if (performance >= 0.55) {
    // Temporadón: el potencial se descubre jugando, también en plenitud
    // (Olise histórico debe ver su potencial subir ~+1 en la temporada).
    delta += (0.032 + (performance - 0.55) * 0.22) * youthFactor;
    if (playingTime > 0.55) delta += 0.015 * youthFactor;
    if (trajectory > 0.2) delta += (trajectory - 0.2) * 0.02 * youthFactor;
  } else if (performance >= 0.35) {
    // Muy buena temporada: el potencial acompaña un poco en plenitud,
    // sin carraca automática para la buena normal.
    delta += (performance - 0.3) * 0.09 * youthFactor;
    if (playingTime > 0.65 && age <= 24) delta += 0.012;
  } else if (performance <= -0.35) {
    // Temporada mala de titular: el techo estimado también baja.
    delta += performance * 0.09;
  } else {
    delta += performance * 0.012;
  }
  if (age <= 23 && performance >= 0.2) delta += 0.008;
  if (age <= 23 && stats.seasonAppearances < 8 && stats.seasonMinutes < 400) delta -= 0.02;
  else if (age <= 23 && performance <= -0.3) delta -= 0.035;

  // Pasados los 32 el potencial ya no descubre techo nuevo salvo
  // temporadón claro; converge hacia la media (abajo).
  if (age >= 32 && performance < 0.6) delta = Math.min(delta, 0.005);
  const potentialScale = stats.currentOVR >= 92 ? 0.25 : stats.currentOVR >= 90 ? 0.45 : 1;
  let next = potential + clamp(delta * potentialScale, -0.15, 0.11);
  // Si el temporadón ya llevó la media por encima del potencial, el
  // potencial lo sigue: no queda una estrella rindiendo "por encima de
  // su techo" con el techo por debajo de su media.
  if (performance >= 0.55 && age < 32) {
    next = Math.max(next, stats.currentOVR + 0.15);
  }
  // Pasado el pico, el potencial converge hacia la media actual: un
  // veterano no conserva un techo de juventud al que "volver".
  if (age >= 30) {
    next = Math.max(stats.currentOVR + (age >= 32 ? 0 : 0.3), next - ageDeclinePerMonth(age, ["MC"]) * 0.5);
  }
  return clamp(next, 50, 99);
}

/**
 * Potencial descubierto con la misma escala de liga que la subida: un
 * temporadón en liga menor no descubre el mismo techo que en élite.
 * Solo se escala el aumento; la convergencia/bajada del potencial pasa
 * intacta, igual que las bajadas de media.
 */
function scaledPotentialEstimate(
  stats: DynamicPlayerStats,
  age: number,
  performance: number,
  leagueId: string | null | undefined,
): number {
  const next = updatePotentialEstimate(stats.potentialOVR, stats, age, performance);
  const increase = next - stats.potentialOVR;
  if (increase <= 0) return next;
  return clamp(
    stats.potentialOVR + increase * leagueEvolutionFactor(leagueId, stats.currentOVR),
    50,
    99,
  );
}

function applyAttributeProgression(
  stats: DynamicPlayerStats,
  positions: PosCode[],
  ovrDelta: number,
  injuryDaysRemaining: number,
  age = 0,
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
  // Coherencia con la media: la media ponderada de los atributos se mueve
  // como el OVR. El factor por atributo se comprime hacia 1 (clave ~1,3x
  // la media, irrelevante ~0,4x) y se renormaliza para que la media
  // ponderada del cambio siga siendo exactamente el delta de OVR.
  const sumW2 = ATTRIBUTE_KEYS.reduce((sum, key) => sum + weights[key] * weights[key], 0);
  const rawFactors = ATTRIBUTE_KEYS.map((key) => {
    let factor = 1 + (weights[key] / sumW2 - 1) * 0.7;
    if (ovrDelta < 0 && age >= 31) {
      // El declive es físico primero: PAC/PHY caen, PAS/DEF aguantan.
      const declineProfile: Record<string, number> = {
        PAC: 1.9, PHY: 1.5, DRI: 1.2, SHO: 0.95, PAS: 0.45, DEF: 0.6,
      };
      factor *= declineProfile[key] ?? 1;
    } else if (ovrDelta > 0 && age > 0 && age <= 23) {
      // El joven gana físico y técnica a la vez.
      if (key === "PAC" || key === "PHY") factor *= 1.12;
    }
    return factor;
  });
  const weightedMean = ATTRIBUTE_KEYS.reduce(
    (sum, key, i) => sum + weights[key] * rawFactors[i],
    0,
  );
  return ATTRIBUTE_KEYS.reduce((acc, key, i) => {
    const factor = rawFactors[i] / Math.max(weightedMean, 0.01);
    const delta = clamp(ovrDelta * factor * injuryPenalty, -0.9, 0.9);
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
    /** Liga del club actual del jugador; escala solo la subida. */
    leagueId?: string | null;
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
    // Joven: rendimiento + minutos que desarrollan si se rinde. Sin
    // minutos ni rendimiento no hay crecimiento "por potencial".
    delta =
      performance >= 0
        ? performance * 0.16 + performance * performance * 0.24
        : -Math.pow(-performance, 1.35) * 0.34;
    delta += playingTime * 0.095 * headroomFactor * clamp(0.35 + performance, 0.1, 1.15);
    if (performance >= 0.1 && playingTime >= 0.35) delta += headroomFactor * 0.018;
    if (performance >= 0.55) delta += 0.035 * headroomFactor;
    // Fase H (relevo generacional): un joven con potencial élite y margen
    // amplio que ya juega minutos de rotación debe acercarse a su techo
    // entre los 18-23, no quedarse a 8-10 puntos. Antes el canterano de
    // potencial 85 llegaba a ~72 a los 22 y la élite mundial caía a 46
    // jugadores ≥85 en t15. El término exige minutos y rendimiento no
    // negativo, y el techo de potencial sigue mandando.
    const potentialGap = safe.potentialOVR - safe.currentOVR;
    if (performance >= 0.05 && playingTime >= 0.35 && potentialGap >= 8) {
      if (age <= 21) delta += 0.022 * headroomFactor;
      else if (age <= 23 && potentialGap >= 10) delta += 0.015 * headroomFactor;
    }
  } else {
    // Curva de rendimiento (mensual, antes de edad/media/potencial-plus):
    //   perf 0,25 buena      -> +0,034/mes  (~+0,5 temporada con cierre)
    //   perf 0,55 muy buena  -> +0,114/mes  (~+1,3)
    //   perf 0,85 temporadón -> +0,237/mes  (~+2,5 en plenitud élite)
    //   perf -0,4 mala       -> -0,078/mes  (~-0,9)
    //   perf -0,6 muy mala   -> -0,153/mes  (~-1,6)
    // Normal (perf ~0) no se mueve; discreta apenas muerde. La
    // compensación poblacional viene de estas bajadas, el banquillo y el
    // declive veterano, no de frenar al que rinde.
    delta =
      performance >= 0
        ? performance * 0.075 + performance * performance * 0.24
        : -(Math.abs(performance) * 0.075 + performance * performance * 0.3);
    // Desarrollo tardío: 24-29 años con margen y rendimiento positivo
    // aún madura un poco si juega (el potencial como plus).
    if (age >= 24 && age <= 31 && performance >= 0.05 && safe.potentialOVR - safe.currentOVR >= 3) {
      delta += 0.028 * headroomFactor * clamp(1 - performance, 0.25, 1);
    }
  }

  // Un rendimiento excepcional por encima de lo normal para la demarcación
  // también impulsa la media durante la temporada. Esto evita que 30-35 goles
  // de un delantero joven queden reducidos a un cambio casi invisible al verano.
  // La bonificación se modera por el margen de desarrollo, la edad y la media.
  const outputBonus = exceptionalSeasonOutputBonus(safe, positions);

  // Continuidad defensiva: el central titular que rinde acumula un plus
  // pequeño. Exige rendimiento y nota reales (antes era casi automático
  // y un central de 80 con nota 7,4 subía +3,6 en el harness mientras el
  // de 84 con nota real 7,2 apenas +0,67 en partida).
  const primaryIsDefender = ["DFC", "LD", "LI"].includes(positions[0]);
  if (primaryIsDefender && safe.seasonAppearances >= 8 && performance >= 0.15) {
    const defensiveAvailability = clamp(safe.seasonAppearances / 24, 0, 1);
    const minutesPerAppearance = safe.seasonMinutes / Math.max(1, safe.seasonAppearances);
    const defensiveMinutes = clamp((minutesPerAppearance - 50) / 40, 0, 1);
    const hasRatingSample =
      Number(safe.seasonRatingCount) > 0 ||
      Number(safe.seasonRatingTotal) > 0 ||
      Number(safe.seasonAverageRating) > 6.05;
    const defensiveRating = hasRatingSample ? Number(safe.seasonAverageRating) || 6.65 : 6.65;
    const defensiveForm = clamp((defensiveRating - 6.3) / 0.75, 0, 1);
    delta +=
      (0.035 + 0.015 * clamp((performance - 0.55) / 0.3, 0, 1)) *
      (prospect ? 2.0 : 1) *
      defensiveAvailability *
      defensiveMinutes *
      defensiveForm *
      clamp(performance * 1.6, 0, 1);
  }

  // Crecimiento ligado a minutos también fuera de la cantera: quien
  // apenas juega (pocos minutos por aparición) no progresa como un titular.
  if (delta > 0 && safe.seasonAppearances > 0) {
    const minutesPerAppearance = safe.seasonMinutes / Math.max(1, safe.seasonAppearances);
    const minutesFactor = clamp((minutesPerAppearance - 30) / 55, 0.25, 1);
    delta *= prospect ? Math.max(0.55, minutesFactor) : minutesFactor;
  }

  if (delta < 0 && age < 31 && safe.seasonAppearances > 0) {
    delta *= clamp(safe.seasonAppearances / 18, 0.4, 1);
  }
  // Suelo de regresión: una mala temporada muerde según la media que hay
  // que perder, pero también se nota en el titular modesto (68): es la
  // compensación que permite no frenar al que rinde.
  if (delta < 0) delta *= clamp((safe.currentOVR - 61) / 12, 0.28, 1);

  // La edad modula el crecimiento positivo y, desde ~29, impone un
  // declive explícito que solo un rendimiento muy bueno compensa.
  if (delta > 0) delta *= ageGrowthFactor(age);
  const decline = ageDeclinePerMonth(age, positions);
  if (decline > 0) {
    const compensation = clamp(1 - Math.max(0, performance - 0.18) * 1.0, 0.28, 1);
    const benchPenalty = safe.seasonAppearances < 6 ? 1.25 : 1;
    delta -= decline * compensation * benchPenalty * clamp((safe.currentOVR - 56) / 16, 0.45, 1);
  }

  // Sin castigo por no haber jugado en jul-sep: la temporada acaba de
  // empezar (la progresión del 1-ago castigaba -0,07 a toda la base).
  const earlySeason = _currentMonth >= 6 && _currentMonth <= 8;
  if (safe.seasonAppearances === 0) {
    if (!earlySeason) delta -= 0.07;
  } else if (safe.seasonAppearances < 4 && performance < 0.05) {
    if (!earlySeason) delta -= 0.02;
  } else if (safe.seasonAppearances < 8 && performance < 0 && age >= 24 && !earlySeason) {
    // Banquillo en plenitud: se pierde ritmo de forma visible.
    delta -= 0.008;
  }
  // Minutos de suplente en plenitud (media hora por aparición): ritmo
  // que se pierde aunque la nota no sea mala. No castiga la rotación
  // joven ni al titular de 65+ minutos por partido.
  if (age >= 24 && safe.seasonAppearances >= 3) {
    const minutesPerAppearance = safe.seasonMinutes / Math.max(1, safe.seasonAppearances);
    if (minutesPerAppearance < 65) {
      delta -= 0.025 * clamp((65 - minutesPerAppearance) / 35, 0, 1);
    }
  }

  if (performance < -0.2 && safe.seasonAppearances > 0 && age >= 30) {
    delta -= Math.min(0.04, (Math.abs(performance) - 0.2) * 0.07);
  }

  // Media alta = un freno suave; potencial = plus. Sin multiplicar tres
  // frenos sobre el mismo temporadón.
  if (delta > 0)
    delta *= overallGrowthFactor(safe.currentOVR) * potentialPlusFactor(safe, performance);
  // Producción excepcional: suplemento sobre la curva (el índice ya la
  // cuenta), con plus de margen para quien explota hacia su potencial y
  // el único freno élite. Escala 0,4 porque la curva ya es el motor.
  if (outputBonus > 0) {
    delta +=
      outputBonus *
      (prospect ? 0.42 : 0.52) *
      (prospect
        ? Math.min(potentialGapOutputFactor(safe), 1.6)
        : potentialGapOutputFactor(safe)) *
      clamp(0.75 + headroomFactor * 0.22, 0.8, 1.1) *
      Math.sqrt(ageGrowthFactor(age)) *
      overallGrowthFactor(safe.currentOVR) *
      eliteOutputFactor(safe.currentOVR);
  }

  // Suelo por rendimiento excepcional con muestra real: garantiza que la
  // muy buena temporada se note cada mes, modulado por edad y media.
  const exceptionalFloor =
    Math.sqrt(ageGrowthFactor(age)) * overallGrowthFactor(safe.currentOVR);
  if (safe.seasonAppearances >= 8 && performance >= 0.75) {
    delta = Math.max(delta, 0.17 * exceptionalFloor - decline);
  } else if (safe.seasonAppearances >= 8 && performance >= 0.6) {
    delta = Math.max(delta, 0.12 * exceptionalFloor - decline);
  } else if (safe.seasonAppearances >= 8 && performance >= 0.45) {
    delta = Math.max(delta, 0.07 * exceptionalFloor - decline);
  }

  if (injuryDaysRemaining >= 60) delta *= 0.45;
  else if (injuryDaysRemaining >= 30) delta *= 0.65;
  else if (injuryDaysRemaining >= 14) delta *= 0.82;

  // Nivel de liga: la subida neta del mes se escala por la liga del
  // club donde está ese mes (si cambia de liga a mitad de temporada,
  // cada mes cuenta con su liga; las estadísticas acumuladas viajan).
  delta = scalePositiveDelta(delta, context?.leagueId, safe.currentOVR);

  // Reparto mensual: ni el temporadón cae de golpe en verano ni la mala
  // temporada hunde en un mes.
  return clamp(delta, -0.38, 0.72);
}

export function calculateSeasonEndProgression(
  stats: DynamicPlayerStats,
  age: number,
  positions: PosCode[],
  _seasonNumber: number,
  context?: {
    injuryDaysRemaining?: number;
    teamAverageOVR?: number;
    dateIso?: string;
    /** Liga del club al cierre; escala solo la subida. */
    leagueId?: string | null;
  },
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
  let delta = performance >= 0 ? performance * 0.2 : performance * 0.16;
  if (prospect) {
    // Sin minutos/rendimiento no hay prima de cierre por potencial.
    if (performance >= 0 && playingTime >= 0.35) delta += 0.04 * headroomFactor;
    delta += 0.04 * playingTime;
    if (performance >= 0.45) delta += 0.04 * headroomFactor;
  }

  if (safe.seasonAppearances === 0) {
    delta -= 0.12;
  } else if (safe.seasonAppearances < 7 && performance < 0.1 && age >= 24) {
    delta -= 0.08;
  }
  if (performance < -0.2) {
    delta -=
      Math.min(0.16, (Math.abs(performance) - 0.2) * 0.22) *
      clamp(safe.seasonAppearances / 18, 0.4, 1);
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
    const compensation = clamp(1 - Math.max(0, performance - 0.18) * 1.0, 0.28, 1);
    ageAdjustment -= decline * 2.2 * compensation * clamp((safe.currentOVR - 56) / 16, 0.45, 1);
  }

  // Ganar títulos también impulsa el desarrollo: el valor es pequeño pero
  // acumulativo, y se aplica antes del límite final para que una temporada
  // llena de trofeos no provoque saltos irreales. Las estrellas con media alta
  // reciben menos por la curva de exigencia.
  const trophyBonus = Math.min(0.16, Math.max(0, Number(safe.seasonTrophies) || 0) * 0.04);
  delta += trophyBonus;

  const primaryIsDefender = ["DFC", "LD", "LI"].includes(positions[0]);
  if (primaryIsDefender && safe.seasonAppearances >= 18 && performance >= 0.35) {
    const defensiveContinuity = clamp(safe.seasonAppearances / 30, 0, 1);
    const defensiveRating =
      Number(safe.seasonRatingCount) > 0 ||
      Number(safe.seasonRatingTotal) > 0 ||
      Number(safe.seasonAverageRating) > 6.05
        ? Number(safe.seasonAverageRating) || 6.65
        : 6.65;
    if (defensiveRating >= 6.9) {
      delta += 0.05 * defensiveContinuity;
    }
  }

  // Cierre: media alta un freno suave, potencial plus, edad modula.
  // Las bajadas por rendimiento/edad/continuidad no se maquillan.
  if (delta > 0) {
    delta *=
      overallGrowthFactor(safe.currentOVR) *
      potentialPlusFactor(safe, performance) *
      Math.sqrt(ageGrowthFactor(age));
  }
  // Reconocimiento de cierre al temporadón con muestra real (≥18
  // partidos): fracción extra, con el único freno élite. A 94+ apenas
  // suma; al Balón de Oro de 90 le reconoce la temporada sin duplicarla.
  if (safe.seasonAppearances >= 18 && performance >= 0.5) {
    delta +=
      clamp(performance - 0.45, 0, 0.55) *
      0.5 *
      Math.sqrt(ageGrowthFactor(age)) *
      overallGrowthFactor(safe.currentOVR) *
      eliteOutputFactor(safe.currentOVR);
  }
  const outputBonus = exceptionalSeasonOutputBonus(safe, positions);
  if (outputBonus > 0) {
    delta +=
      outputBonus *
      0.28 *
      (prospect
        ? Math.min(potentialGapOutputFactor(safe), 1.6)
        : potentialGapOutputFactor(safe)) *
      Math.sqrt(ageGrowthFactor(age)) *
      overallGrowthFactor(safe.currentOVR) *
      eliteOutputFactor(safe.currentOVR);
  }
  if (delta < 0) delta *= clamp((safe.currentOVR - 61) / 12, 0.28, 1);
  delta += ageAdjustment;

  // Nivel de liga al cierre: solo la subida neta (el grueso ya se
  // escaló mes a mes con la liga de cada mes).
  delta = scalePositiveDelta(delta, context?.leagueId, safe.currentOVR);

  return clamp(delta, -0.85, 0.75);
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
    leagueId?: string | null;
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
    age,
  );

  const potentialPerformance = calculatePerformanceIndex(updated, positions);
  updated.potentialOVR = scaledPotentialEstimate(
    updated,
    age,
    potentialPerformance,
    context?.leagueId,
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
  context?: {
    injuryDaysRemaining?: number;
    teamAverageOVR?: number;
    dateIso?: string;
    leagueId?: string | null;
  },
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
    age,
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
  updated.potentialOVR = scaledPotentialEstimate(
    updated,
    age,
    calculatePerformanceIndex(updated, positions, context),
    context?.leagueId,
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
