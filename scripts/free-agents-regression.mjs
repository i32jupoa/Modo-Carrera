/**
 * Regresión de agentes libres (Fase AB): quien tiene club real no puede
 * estar libre, y quien está libre debe estar marcado explícitamente.
 *
 * Contexto: había 1.680 jugadores sin club resoluble (61 con OVR >= 75:
 * Fortounis 83, Freuler 81, Alaba 80...). Se asignaron a su club real
 * cuando existe en el juego (verificado con ESPN/FotMob/GSA/Chance/TSD,
 * identidad nombre + fecha de nacimiento/edad/nación), se retiraron del
 * catálogo los de club real fuera del juego (fuera del pool fichable) y
 * quedan como agentes libres marcados (`freeAgent: true`, Team/League en
 * blanco) solo los sin club verificado o dudosos documentados.
 * Auditoría completa: ~/workspace/modo-carrera-data/faseAB-agentes-libres.md
 *
 * Ejecutar: npm run test:free-agents
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findTeamStrict } from "../src/data/teams.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const partFiles = fs
  .readdirSync(path.join(projectRoot, "src/data"))
  .filter((f) => /^players\.part\d+\.json$/.test(f))
  .sort();
assert.ok(partFiles.length >= 1, "Faltan partes del catálogo de jugadores");

let players = [];
for (const f of partFiles) {
  const full = path.join(projectRoot, "src/data", f);
  assert.ok(fs.statSync(full).size < 10_000_000, `${f} supera 10 MB`);
  players = players.concat(JSON.parse(fs.readFileSync(full, "utf8")));
}
const byId = new Map(players.map((p) => [p.ID, p]));
assert.equal(byId.size, players.length, "IDs de jugador duplicados");

const resolve = (p) =>
  p.Team ? findTeamStrict(p.Team, p.League || undefined, { teamLeagueOverrides: {} }) : null;

// --- Alaba: ejemplo expreso de Álvaro, está en el Udinese (Serie A) ---
const alaba = byId.get(197445);
assert.ok(alaba, "Falta David Alaba (197445)");
assert.equal(alaba.Team, "Udinese", `Alaba debe estar en Udinese, está en "${alaba.Team}"`);
assert.equal(resolve(alaba)?.league, "seriea", "Alaba debe resolver a Serie A");

// --- Sabadell fusionado: CE Sabadell (17) + CE Sabadell FC (8) = 25 ---
assert.ok(
  !players.some((p) => p.Team === "CE Sabadell"),
  "Quedan jugadores con el nombre partido CE Sabadell",
);
const sabadell = players.filter((p) => resolve(p)?.name === "CE Sabadell FC");
assert.ok(sabadell.length >= 18, `CE Sabadell FC tiene ${sabadell.length} jugadores (<18)`);

// --- Lista verificada con club: ninguno puede quedar libre ---
// [ID, nombre, equipo esperado] verificado 2026-12-14 (ESPN/FotMob, nombre+fecha)
const VERIFIED_WITH_CLUB = [
  [197445, "David Alaba", "Udinese"],
  [203980, "Konstantinos Fortounis", "Olympiacos"],
  [202024, "Remo Freuler", "Olympiacos"],
  [231652, "Simon Banza", "PAOK"],
  [253727, "Lukáš Provod", "Slavia Praga"],
  [262659, "Noah Atubolu", "Frankfurt"],
  [200159, "Stefan Ortega", "Olympiacos"],
  [241187, "Lutsharel Geertruida", "PSV"],
  [245152, "Santiago Giménez", "FC Porto"],
  [229906, "Leon Bailey", "Olympiacos"],
  [271916, "Bryan Zaragoza", "RCD Espanyol"],
  [222357, "Breel Embolo", "Atlanta United"],
  [262314, "Jonatan Braut Brunes", "Sparta Praga"],
  [245054, "Lee Dong Gyeong", "Ulsan HD"],
];
for (const [id, name, team] of VERIFIED_WITH_CLUB) {
  const p = byId.get(id);
  assert.ok(p, `Falta ${name} (${id})`);
  assert.equal(p.Team, team, `${name} debe estar en ${team}, está en "${p.Team}"`);
  assert.ok(resolve(p), `${name} no resuelve a ningún equipo del juego`);
  assert.notEqual(p.freeAgent, true, `${name} no puede estar marcado agente libre`);
}

// --- Clubes reales fuera del catálogo: fuera del pool fichable ---
for (const gone of ["PFC Ludogorets", "HJK Helsinki", "Qarabağ FK", "Harborough Town"]) {
  assert.ok(!players.some((p) => p.Team === gone), `Quedan jugadores de ${gone} (club no jugable)`);
}
assert.ok(!players.some((p) => !p.OVR), "Quedan jugadores con OVR 0");

// --- Todo jugador: o resuelve a un club, o es agente libre marcado ---
const freeAgents = [];
for (const p of players) {
  if (resolve(p)) {
    assert.notEqual(p.freeAgent, true, `${p.Name} (${p.ID}) tiene club pero está marcado libre`);
    continue;
  }
  assert.equal(
    p.freeAgent,
    true,
    `${p.Name} (${p.ID}, OVR ${p.OVR}, Team="${p.Team}", League="${p.League}") sin club resoluble y sin marca freeAgent`,
  );
  assert.equal(p.Team, "", `${p.Name} agente libre con Team="${p.Team}"`);
  assert.equal(p.League, "", `${p.Name} agente libre con League="${p.League}"`);
  freeAgents.push(p);
}

// Conteo exacto tras la limpieza Fase AB (actualizar solo con auditoría nueva)
const EXPECTED_FREE_AGENTS = 215;
assert.equal(
  freeAgents.length,
  EXPECTED_FREE_AGENTS,
  `Agentes libres: ${freeAgents.length}, esperados ${EXPECTED_FREE_AGENTS}`,
);

// Ningún agente libre de OVR alto nuevo: los de OVR >= 70 son solo los
// verificados sin club (Vecino, Hutsuliak, Pedersen, Ferrareis, Mata,
// Sibo) y los 4 dudosos documentados en la auditoría Fase AB.
const VERIFIED_FREE_HIGH_OVR = [
  178088, 219985, 226210, 232381, 235414, 237131, 243481, 245378, 251841, 253114,
];
const freeHigh = freeAgents
  .filter((p) => p.OVR >= 70)
  .map((p) => p.ID)
  .sort((a, b) => a - b);
assert.deepEqual(
  freeHigh,
  [...VERIFIED_FREE_HIGH_OVR].sort((a, b) => a - b),
  `Agentes libres OVR>=70 no verificados: ${freeAgents
    .filter((p) => p.OVR >= 70)
    .map((p) => `${p.Name} (${p.ID}, ${p.OVR})`)
    .join(", ")}`,
);

console.log(
  `OK agentes libres: ${players.length} jugadores, ${players.length - freeAgents.length} con club, ` +
    `${freeAgents.length} agentes libres marcados, Sabadell ${sabadell.length}, Alaba en Udinese/Serie A`,
);
