/**
 * Snapshot profundo del checkpoint de batch (fase M).
 *
 * El checkpoint de un salto de calendario (`beginSaveBatch` /
 * `flushSaveBatchNow` en store.ts) es el punto al que `abortSaveBatch`
 * revierte si el batch falla. Antes se creaba con
 * `createFastMutationSnapshot`, una copia superficial pensada para clicks:
 * copiaba los mapas de primer nivel pero compartía los arrays y objetos de
 * dentro (fixtures y resultados por liga —incluidas las fases F1–F5 y los
 * playoffs que viven en `fixtures`/`cupFixtures`—, standings, fixtures y
 * estados continentales UCL/UEL/UECL/Libertadores/Sudamericana/AFC/fase L,
 * lineups, mailbox, news, tablas paralelas…). Como la simulación muta esos
 * objetos en sitio durante el batch, el «checkpoint» se movía con el batch y
 * abortar no revertía de verdad.
 *
 * Aquí la copia es profunda, acotada a lo que el batch puede mutar: durante
 * un salto se muta en la práctica toda colección del SaveGame (fixtures,
 * standings, copas, continentales, economía/ledgers, buzón, noticias…), así
 * que se clona en profundidad cada colección de primer nivel y los
 * primitivos se comparten (son inmutables). Hacerlo genérico por claves
 * cubre también colecciones futuras sin tocar este fichero.
 *
 * Coste: solo se paga al abrir el batch y en cada checkpoint (cada N días,
 * junto a la serialización que ya se hacía), nunca por click — para eso
 * sigue existiendo el snapshot rápido superficial de store.ts.
 */

function deepClone<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value);
    } catch {
      /* cae al clon JSON de abajo */
    }
  }
  // El SaveGame es JSON-safe por construcción (se persiste con
  // JSON.stringify); el clon JSON es el respaldo si structuredClone no
  // existe o rechaza algún valor exótico en memoria.
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Copia profunda del estado para el checkpoint de batch: mutar el resultado
 * (o el original) no toca al otro en ninguna colección anidada.
 */
export function createBatchCheckpointSnapshot<T extends object>(save: T): T {
  const snapshot: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(save as Record<string, unknown>)) {
    snapshot[key] = deepClone(value);
  }
  return snapshot as T;
}
