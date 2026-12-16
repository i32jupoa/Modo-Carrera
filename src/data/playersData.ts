/**
 * Detalle completo del catálogo de jugadores (fase I, parte B).
 *
 * Ya NO importa estáticamente los `players.part*.json`: el default es el
 * array vivo de `catalog.ts`, vacío hasta que `loadCatalog()` trae los 6
 * chunks bajo demanda (al entrar a jugar). Los importadores históricos
 * siguen funcionando tras la carga; quien construya índices derivados debe
 * registrarse con `onCatalogLoaded`. Para equipos/ligas/club base sin
 * cargar el detalle, usar el índice ligero de `catalog.ts`.
 */
import { RAW_CATALOG } from "./catalog";

export { loadCatalog, isCatalogLoaded, onCatalogLoaded } from "./catalog";
export default RAW_CATALOG;
