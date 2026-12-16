/**
 * Ledger de idempotencia de estadísticas por partido.
 *
 * Antes las claves eran IDs de fixture sin temporada (`libertadores-r16-1-l1`,
 * idéntico cada año) y el ledger nunca se reseteaba: en la temporada 2+ había
 * partidos que se creían ya contabilizados y no sumaban goles/asistencias.
 * Ahora cada clave lleva la temporada (`2026/27::libertadores-r16-1-l1`), el
 * rollover resetea el ledger y la migración de saves antiguos descarta las
 * claves legacy que no correspondan a un partido ya jugado de la temporada
 * en curso (esas son justo las contaminadas de temporadas anteriores).
 */

export type StatsLedgerSave = {
  season?: string;
  statsCommittedFixtureIds?: string[];
};

const SEPARATOR = "::";

export function statsLedgerKey(season: string | undefined, fixtureId: string): string {
  return `${season ?? ""}${SEPARATOR}${fixtureId}`;
}

/** Set en memoria por identidad del array persistido (consulta O(1)). */
const setCache = new WeakMap<string[], Set<string>>();

function ledgerSet(save: StatsLedgerSave): Set<string> {
  if (!Array.isArray(save.statsCommittedFixtureIds)) {
    save.statsCommittedFixtureIds = [];
  }
  const entries = save.statsCommittedFixtureIds;
  let set = setCache.get(entries);
  // Si el array cambió por fuera (push/splice/spread), reconstruir.
  if (!set || set.size !== entries.length) {
    set = new Set(entries);
    setCache.set(entries, set);
  }
  return set;
}

export function hasCommittedFixtureStats(
  save: StatsLedgerSave | undefined | null,
  fixtureId: string | undefined,
): boolean {
  if (!save || !fixtureId) return false;
  return ledgerSet(save).has(statsLedgerKey(save.season, fixtureId));
}

export function addCommittedFixtureStats(
  save: StatsLedgerSave | undefined | null,
  fixtureId: string | undefined,
): void {
  if (!save || !fixtureId) return;
  const key = statsLedgerKey(save.season, fixtureId);
  const set = ledgerSet(save);
  if (set.has(key)) return;
  set.add(key);
  save.statsCommittedFixtureIds!.push(key);
}

/**
 * Normaliza el ledger de un save cargado a la temporada en curso:
 * - claves de la temporada actual: se conservan (deduplicadas);
 * - claves de otras temporadas: se descartan (segmentación por temporada);
 * - claves legacy sin temporada: solo se conservan, ya prefijadas, si el
 *   fixture consta jugado en la temporada actual (`currentPlayedFixtureIds`);
 *   el resto es contaminación de temporadas anteriores y bloquearía partidos
 *   futuros con el mismo ID. Sin ese conjunto, se conservan todas prefijadas
 *   (compatibilidad conservadora para llamantes sin contexto de fixtures).
 */
export function normalizeStatsLedger(
  entries: unknown,
  season: string | undefined,
  currentPlayedFixtureIds?: ReadonlySet<string>,
): string[] {
  if (!Array.isArray(entries)) return [];
  const prefix = `${season ?? ""}${SEPARATOR}`;
  const out = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== "string" || entry.length === 0) continue;
    if (entry.startsWith(prefix)) {
      out.add(entry);
    } else if (entry.includes(SEPARATOR)) {
      // Otra temporada: fuera.
      continue;
    } else if (!currentPlayedFixtureIds || currentPlayedFixtureIds.has(entry)) {
      out.add(statsLedgerKey(season, entry));
    }
  }
  return [...out];
}
