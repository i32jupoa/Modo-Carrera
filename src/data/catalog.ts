/**
 * Catálogo de jugadores perezoso (fase I, parte B).
 *
 * Antes, `playersData` importaba estáticamente los 6 `players.part*.json`
 * (~28 MB, 24.931 jugadores) y cualquier módulo que tocara equipos, mercado,
 * caras o el store arrastraba el catálogo entero al bundle del cliente y al
 * de SSR: el chunk principal pesaba 27 MB (3,9 MB gzip), el de SSR 31 MB y
 * la primera ruta en dev tardaba decenas de segundos (llegó a morir por OOM).
 *
 * Ahora hay dos capas:
 *
 * 1. Índice ligero síncrono (`catalogIndex.json`, generado por
 *    `scripts/build-catalog-index.mjs`): ligas, equipos dinámicos derivados
 *    del dataset y el club base de cada jugador PRECALCULADO
 *    (`clubByTeam`). Con esto el menú, la selección de club y todo lo que
 *    necesita equipos/ligas funciona sin cargar un solo jugador, también
 *    en SSR, y nadie resuelve el club de 24.931 jugadores al importar.
 *
 * 2. Detalle bajo demanda: las 6 partes del dataset se cargan con
 *    `loadCatalog()` mediante dynamic import (un chunk por parte, en
 *    paralelo) la primera vez que se entra a jugar (init del store /
 *    crear o continuar partida). `RAW_CATALOG` es un array vivo que se
 *    rellena en sitio, así que los importadores históricos de
 *    `playersData` ven los datos en cuanto termina la carga; los módulos
 *    que construyen índices derivados se registran con `onCatalogLoaded`
 *    para reconstruirlos entonces.
 *
 * Nota honesta de alcance: las partes NO están agrupadas por liga (cada una
 * mezcla 53-58 ligas) y una carrera necesita el mundo entero (mercado,
 * ojeadores, ligas de fondo), así que el detalle se carga completo al
 * entrar a jugar, no liga a liga. Lo que desaparece es el coste en el
 * arranque: SSR, menú y bundle inicial ya no pagan los 28 MB.
 */
import catalogIndexRaw from "./catalogIndex.json";

export type CatalogIndex = {
  version: number;
  playerCount: number;
  leagues: Record<string, { id: string; name: string; country: string; flag: string }>;
  dynamicTeams: Array<Record<string, unknown>>;
  /** Club base precalculado: teamId -> ids de jugador (solo resueltos). */
  clubByTeam: Record<string, Array<number | string>>;
};

export const CATALOG_INDEX = catalogIndexRaw as unknown as CatalogIndex;

/** Nº de jugadores del dataset según el índice (sin cargar el detalle). */
export const CATALOG_PLAYER_COUNT = CATALOG_INDEX.playerCount ?? 0;

const CLUB_BY_PLAYER = new Map<string, string>();
for (const [teamId, playerIds] of Object.entries(CATALOG_INDEX.clubByTeam ?? {})) {
  for (const playerId of playerIds) CLUB_BY_PLAYER.set(String(playerId), teamId);
}

/**
 * Club base precalculado de un jugador del dataset, o null si no resolvió a
 * ningún club del juego (agente libre / liga no jugable). Equivale a
 * `findTeamStrict(raw.Team, raw.League)?.id` sin recorrer el catálogo; un
 * test (`catalogIndex.test.ts`) verifica la equivalencia jugador a jugador.
 */
export function baseClubIdForPlayer(playerId: string | number): string | null {
  return CLUB_BY_PLAYER.get(String(playerId)) ?? null;
}

/**
 * Array vivo con el detalle completo. Vacío hasta que `loadCatalog()`
 * termina; se rellena en sitio para que las referencias ya importadas
 * (p. ej. el default de `playersData`) vean los datos sin reimportar.
 */
export const RAW_CATALOG: any[] = [];

let loaded = false;
let loadPromise: Promise<any[]> | null = null;
const listeners: Array<() => void> = [];

export function isCatalogLoaded(): boolean {
  return loaded;
}

/**
 * Registra una reconstrucción de índices derivados. Si el catálogo ya está
 * cargado (módulo importado tarde, p. ej. una ruta perezosa) se ejecuta al
 * momento; si no, se ejecuta una sola vez al terminar `loadCatalog()`.
 */
export function onCatalogLoaded(callback: () => void): void {
  if (loaded) {
    callback();
    return;
  }
  listeners.push(callback);
}

/**
 * Rellena el catálogo con registros ya leídos y dispara las
 * reconstrucciones. Lo usan `loadCatalog()` y los scripts/tests de Node
 * que leen las partes con fs (Node no puede dynamic-importar JSON sin
 * atributo de tipo; ver `scripts/load-catalog.mjs`). Idempotente.
 */
export function fillCatalog(records: any[]): any[] {
  if (loaded) return RAW_CATALOG;
  if (!Array.isArray(records) || records.length === 0) {
    // Un detalle vacío no es un catálogo cargado: marcarlo como tal
    // dejaba todo el juego sin jugadores y sin posibilidad de reintento.
    throw new Error("Catálogo de jugadores vacío: no se marca como cargado");
  }
  RAW_CATALOG.length = 0;
  for (const record of records) RAW_CATALOG.push(record);
  loaded = true;
  const pending = listeners.splice(0, listeners.length);
  for (const callback of pending) callback();
  return RAW_CATALOG;
}

/**
 * Carga el detalle completo (6 chunks en paralelo) una sola vez. En SSR no
 * se llama nunca: solo desde efectos de cliente / acciones de entrar a
 * jugar, así el servidor no parsea los 28 MB. Si falla, la promesa se
 * descarta para poder reintentar.
 */
export function loadCatalog(): Promise<any[]> {
  if (loaded) return Promise.resolve(RAW_CATALOG);
  if (!loadPromise) {
    loadPromise = Promise.all([
      import("./players.part0.json"),
      import("./players.part1.json"),
      import("./players.part2.json"),
      import("./players.part3.json"),
      import("./players.part4.json"),
      import("./players.part5.json"),
    ])
      .then((parts) => fillCatalog(parts.flatMap((part) => (part.default ?? part) as any[])))
      .catch((error) => {
        loadPromise = null;
        throw error;
      });
  }
  return loadPromise;
}
