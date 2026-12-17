/**
 * Compactación de `playersStoreState.stats` al persistir.
 *
 * Tras la primera progresión mensual hay una entrada por jugador (~25.000)
 * y cada entrada serializaba ~1,9 KB: decenas de contadores a cero con
 * claves largas (uclGoals, libertadoresAssists, ...) más el bloque
 * dinámico completo. El payload rondaba 58 MB en septiembre de la primera
 * temporada y crecía cada mes (monthlyStats), así que cada checkpoint del
 * salto de calendario pagaba un JSON.stringify de ese tamaño.
 *
 * Aquí se omiten los campos que valen su defecto y se restauran al cargar
 * (`expandPlayerStats`), con lo que el estado en memoria es idéntico.
 * Los saves antiguos (sin compactar) se expanden igual: mezclar los
 * defectos bajo una entrada completa no cambia nada.
 */

type AnyRecord = Record<string, unknown>;

/** Defectos de nivel superior: espejo de defaultStats() en playersStore. */
export const PLAYER_STATS_DEFAULTS: AnyRecord = {
  goals: 0,
  assists: 0,
  appearances: 0,
  cupGoals: 0,
  cupAssists: 0,
  cupAppearances: 0,
  uclGoals: 0,
  uclAssists: 0,
  uclAppearances: 0,
  uclCleanSheets: 0,
  uclMotm: 0,
  uelGoals: 0,
  uelAssists: 0,
  uelAppearances: 0,
  uelCleanSheets: 0,
  uelMotm: 0,
  ueclGoals: 0,
  ueclAssists: 0,
  ueclAppearances: 0,
  ueclCleanSheets: 0,
  ueclMotm: 0,
  uclYellowCards: 0,
  uclRedCards: 0,
  uelYellowCards: 0,
  uelRedCards: 0,
  ueclYellowCards: 0,
  ueclRedCards: 0,
  libertadoresGoals: 0,
  libertadoresAssists: 0,
  libertadoresAppearances: 0,
  libertadoresCleanSheets: 0,
  libertadoresMotm: 0,
  libertadoresYellowCards: 0,
  libertadoresRedCards: 0,
  sudamericanaGoals: 0,
  sudamericanaAssists: 0,
  sudamericanaAppearances: 0,
  sudamericanaCleanSheets: 0,
  sudamericanaMotm: 0,
  sudamericanaYellowCards: 0,
  sudamericanaRedCards: 0,
  afcGoals: 0,
  afcAssists: 0,
  afcAppearances: 0,
  afcCleanSheets: 0,
  afcMotm: 0,
  afcYellowCards: 0,
  afcRedCards: 0,
  cleanSheets: 0,
  cupCleanSheets: 0,
  motm: 0,
  cupMotm: 0,
  injuredUntil: 0,
  morale: 70,
  formHistory: [],
  yellowCards: 0,
  redCards: 0,
  accumulatedYellowCards: 0,
  energy: 100,
  energyLastUpdatedDate: "2026-07-01",
};

/** Defectos del bloque dinámico (normalizeDynamicStats/initializeDynamicStats). */
const DYNAMIC_DEFAULTS: AnyRecord = {
  seasonGoals: 0,
  seasonAssists: 0,
  seasonAppearances: 0,
  seasonMinutes: 0,
  seasonMVPs: 0,
  seasonCleanSheets: 0,
  seasonAverageRating: 6,
  seasonRatingTotal: 0,
  seasonRatingCount: 0,
  seasonTrophies: 0,
  monthlyStats: [],
  formHistory: [],
  careerSeasons: [],
  lastProgressionMonth: -1,
  lastProgressionYear: -1,
  lastProgressionDelta: 0,
  lastSeasonEndSeason: 0,
};

const MONTHLY_DEFAULTS: AnyRecord = {
  goals: 0,
  assists: 0,
  appearances: 0,
  averageRating: 6,
  mvpCount: 0,
  cleanSheets: 0,
  ratingTotal: 0,
  ratingCount: 0,
};

function isDefaultValue(value: unknown, fallback: unknown): boolean {
  if (Array.isArray(fallback)) return Array.isArray(value) && value.length === 0;
  return value === fallback;
}

function compactRecord(record: AnyRecord, defaults: AnyRecord): AnyRecord {
  const out: AnyRecord = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (key in defaults && isDefaultValue(value, defaults[key])) continue;
    out[key] = value;
  }
  return out;
}

function compactDynamic(dynamic: AnyRecord): AnyRecord {
  const out = compactRecord(dynamic, DYNAMIC_DEFAULTS);
  if (Array.isArray(dynamic.monthlyStats) && dynamic.monthlyStats.length > 0) {
    out.monthlyStats = dynamic.monthlyStats.map((entry: AnyRecord) =>
      entry && typeof entry === "object" ? compactRecord(entry, MONTHLY_DEFAULTS) : entry,
    );
  }
  return out;
}

/**
 * Caché por identidad de entrada: entre checkpoints la mayoría de entradas
 * no cambian (se reemplazan inmutablemente al tocarlas), así que compactar
 * de nuevo las 25.000 en cada guardado sería trabajo repetido.
 */
const compactCache = new WeakMap<object, AnyRecord>();

export function compactPlayerStats(
  stats: Record<string, AnyRecord> | null | undefined,
): Record<string, AnyRecord> {
  if (!stats) return {};
  const out: Record<string, AnyRecord> = {};
  for (const [playerId, entry] of Object.entries(stats)) {
    if (!entry || typeof entry !== "object") {
      out[playerId] = entry;
      continue;
    }
    let compact = compactCache.get(entry);
    if (!compact) {
      compact = compactRecord(entry, PLAYER_STATS_DEFAULTS);
      const dynamic = entry.dynamicStats as AnyRecord | undefined;
      if (dynamic && typeof dynamic === "object") {
        compact.dynamicStats = compactDynamic(dynamic);
      }
      compactCache.set(entry, compact);
    }
    out[playerId] = compact;
  }
  return out;
}

function expandDynamic(dynamic: AnyRecord): AnyRecord {
  const monthly = Array.isArray(dynamic.monthlyStats)
    ? dynamic.monthlyStats.map((entry: AnyRecord) =>
        entry && typeof entry === "object" ? { ...MONTHLY_DEFAULTS, ...entry } : entry,
      )
    : [];
  return {
    ...DYNAMIC_DEFAULTS,
    ...dynamic,
    monthlyStats: monthly,
    formHistory: Array.isArray(dynamic.formHistory) ? dynamic.formHistory : [],
    careerSeasons: Array.isArray(dynamic.careerSeasons) ? dynamic.careerSeasons : [],
  };
}

export function expandPlayerStats(
  stats: Record<string, AnyRecord> | null | undefined,
): Record<string, AnyRecord> {
  if (!stats) return {};
  const out: Record<string, AnyRecord> = {};
  for (const [playerId, entry] of Object.entries(stats)) {
    if (!entry || typeof entry !== "object") {
      out[playerId] = entry;
      continue;
    }
    const expanded: AnyRecord = {
      ...PLAYER_STATS_DEFAULTS,
      formHistory: [],
      ...entry,
    };
    const dynamic = entry.dynamicStats as AnyRecord | undefined;
    if (dynamic && typeof dynamic === "object") {
      expanded.dynamicStats = expandDynamic(dynamic);
    }
    out[playerId] = expanded;
  }
  return out;
}
