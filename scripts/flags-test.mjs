/**
 * Comprueba que toda etiqueta Nation de la base de jugadores y todo país de
 * liga/equipo de src/data/teams.ts resuelve a un fichero de public/flags/.
 * Uso: npm run test:flags
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getFlagCode, hasFlag } from "../src/lib/countryFlags.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const flagsDir = path.join(root, "public/flags");
const flagFiles = readdirSync(flagsDir).filter((f) => f.endsWith(".svg"));

const nations = new Map();
for (const file of readdirSync(path.join(root, "src/data")).filter((f) =>
  /^players\.part\d+\.json$/.test(f),
)) {
  for (const player of JSON.parse(readFileSync(path.join(root, "src/data", file), "utf8"))) {
    const nation = player.Nation ?? "";
    nations.set(nation, (nations.get(nation) ?? 0) + 1);
  }
}

const teamsSource = readFileSync(path.join(root, "src/data/teams.ts"), "utf8");
const teamCountries = new Set([...teamsSource.matchAll(/country: "([^"]+)"/g)].map((m) => m[1]));

const problems = [];
let players = 0;
for (const [nation, count] of nations) {
  players += count;
  const code = getFlagCode(nation);
  if (!existsSync(path.join(flagsDir, `${code}.svg`)))
    problems.push(`Nation ${JSON.stringify(nation)} (${count}) -> ${code}.svg no existe`);
  if (nation.trim() && !hasFlag(nation))
    problems.push(`Nation ${JSON.stringify(nation)} (${count}) cae en xx.svg`);
}
for (const country of teamCountries) {
  if (!hasFlag(country)) problems.push(`País de teams.ts ${JSON.stringify(country)} cae en xx.svg`);
}

console.log(
  `Banderas: ${flagFiles.length} ficheros · Nations: ${nations.size} etiquetas / ${players} jugadores · Países teams.ts: ${teamCountries.size}`,
);
if (problems.length) {
  console.error(`FALLO (${problems.length}):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("OK: toda Nation y todo país de liga resuelve a una bandera existente.");
