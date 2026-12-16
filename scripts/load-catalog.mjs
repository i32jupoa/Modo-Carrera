/**
 * Carga el catálogo de jugadores en scripts de Node (fase I, parte B).
 *
 * En la app el detalle se trae con dynamic import (`loadCatalog()` en
 * src/data/catalog.ts), pero Node no puede dynamic-importar JSON sin
 * atributo de tipo, así que los scripts leen las partes con fs y rellenan
 * el mismo array vivo. Importar este módulo (top-level await incluido)
 * deja el catálogo cargado y dispara las reconstrucciones registradas
 * por los módulos que se importen antes o después.
 *
 * Uso: `import "./load-catalog.mjs";` al principio del script, junto al
 * resto de imports. Requiere el loader de alias habitual:
 * `node --experimental-strip-types --experimental-loader ./scripts/ts-alias-loader.mjs`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fillCatalog, isCatalogLoaded } from "../src/data/catalog.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (!isCatalogLoaded()) {
  const records = [0, 1, 2, 3, 4, 5].flatMap((part) =>
    JSON.parse(fs.readFileSync(path.join(root, `src/data/players.part${part}.json`), "utf8")),
  );
  fillCatalog(records);
}
