/**
 * Regenera `src/data/catalogIndex.json` (índice ligero, fase I parte B)
 * desde los `players.part*.json`: ligas, equipos dinámicos y club base
 * precalculado de cada jugador.
 *
 * Ejecutar tras cualquier cambio en el dataset de jugadores:
 *   npm run build:catalog-index
 *
 * Dos pasadas en procesos separados a propósito: la primera recalcula
 * ligas/equipos dinámicos desde el detalle y escribe el índice; la
 * segunda (proceso fresco, ya con los equipos nuevos en el índice)
 * resuelve el club de cada jugador con `findTeamStrict`, que busca sobre
 * `getAllTeams()`. Así el club precalculado es exactamente el que
 * resolvería el runtime. El test `src/data/catalogIndex.test.ts` detecta
 * si el índice queda desactualizado respecto al dataset.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexPath = path.join(root, "src/data/catalogIndex.json");
const pass = process.env.CATALOG_INDEX_PASS ?? "teams";

const records = [0, 1, 2, 3, 4, 5].flatMap((part) =>
  JSON.parse(fs.readFileSync(path.join(root, `src/data/players.part${part}.json`), "utf8")),
);

const { fillCatalog } = await import("../src/data/catalog.ts");
fillCatalog(records);
const teams = await import("../src/data/teams.ts");

function readIndex() {
  try {
    return JSON.parse(fs.readFileSync(indexPath, "utf8"));
  } catch {
    return { version: 1, playerCount: 0, leagues: {}, dynamicTeams: [], clubByTeam: {} };
  }
}

if (pass === "teams") {
  const leagues = teams.recomputeLeaguesFromCatalog(records);
  const dynamicTeams = teams.recomputeDynamicTeamsFromCatalog(records);
  const previous = readIndex();
  const index = {
    version: 1,
    playerCount: records.length,
    leagues,
    dynamicTeams,
    clubByTeam: previous.clubByTeam ?? {},
  };
  fs.writeFileSync(indexPath, JSON.stringify(index));
  console.log(
    `Índice: ${Object.keys(leagues).length} ligas, ${dynamicTeams.length} equipos dinámicos, ${records.length} jugadores. Segunda pasada (clubes)…`,
  );
  const child = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--experimental-loader",
      path.join(root, "scripts/ts-alias-loader.mjs"),
      fileURLToPath(import.meta.url),
    ],
    { stdio: "inherit", env: { ...process.env, CATALOG_INDEX_PASS: "clubs" } },
  );
  process.exit(child.status ?? 1);
} else {
  const clubByTeam = {};
  let resolved = 0;
  for (const record of records) {
    if (record?.ID == null || !record.Team) continue;
    const clubId = teams.findTeamStrict(record.Team, record.League)?.id;
    if (!clubId) continue;
    (clubByTeam[clubId] ??= []).push(record.ID);
    resolved += 1;
  }
  const index = readIndex();
  index.clubByTeam = clubByTeam;
  index.playerCount = records.length;
  fs.writeFileSync(indexPath, JSON.stringify(index));
  const bytes = fs.statSync(indexPath).size;
  console.log(
    `Índice completo: club precalculado para ${resolved}/${records.length} jugadores ` +
      `(${Object.keys(clubByTeam).length} clubes), ${(bytes / 1024).toFixed(0)} KB en catalogIndex.json.`,
  );
}
