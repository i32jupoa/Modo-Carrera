/**
 * Regresión del catálogo expandido: 47 ligas domésticas (28 previas incl.
 * Dinamarca recuperada + 19 nuevas), clubes invitados sudamericanos,
 * plantillas completas, escudos/logos/banderas y participantes de
 * Libertadores/Sudamericana.
 *
 * Ejecutar: node --experimental-strip-types --experimental-loader ./scripts/ts-alias-loader.mjs scripts/team-catalog-expansion-regression.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getAllTeams, LEAGUES, findTeamStrict, teamsByLeague } from "../src/data/teams.ts";
import {
  selectSouthAmericanParticipants,
  createSouthAmericanCompetition,
  advanceSouthAmerican,
} from "../src/lib/southAmerica.ts";
import { getFlagCode } from "../src/lib/countryFlags.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const teams = getAllTeams({ teamLeagueOverrides: {} });
const leagues = Object.keys(LEAGUES);

const NEW_LEAGUES = {
  hellasliga: 14,
  brasileirao: 20,
  ligabbvamx: 18,
  ligabetplay: 20,
  chileprimera: 16,
  ligaproecuador: 16,
  uruguayprimera: 16,
  paraguayprimera: 12,
  ceskaliga: 16,
  ukrayinaliha: 16,
  ligahrvatska: 10,
  ligacyprus: 14,
  magyarliga: 12,
  sseairtricitypd: 10,
  kleague1: 12,
  csl: 16,
  aleague: 12,
  isl: 13,
  j1league: 20,
};
const EXTRA_LEAGUES = [
  "liga1peru",
  "divisionprofesionalbolivia",
  "ligafutve",
  "thailandleague",
  "unitedemiratesleague",
];
const EUROPEAN_GUESTS = new Set([
  "Sabah",
  "Slovan Bratislava",
  "Torreense",
  "Hapoel Be'er Sheva",
  "Celje",
  "Levski Sofia",
  "Ararat-Armenia",
  "Red Star Belgrade",
  "CSKA Sofia",
  "Kairat",
  "Kauno Žalgiris",
  "Egnatia",
  "Iberia 1999",
  "Borac Banja Luka",
  "Riga",
  "KuPS",
  "Lincoln Red Imps",
  "Inter Club d'Escaldes",
]);

assert.equal(
  leagues.length,
  47,
  `Se esperaban 47 ligas domésticas, encontradas ${leagues.length}: ${leagues.join(",")}`,
);
for (const [leagueId, expected] of Object.entries(NEW_LEAGUES)) {
  assert.ok(LEAGUES[leagueId], `Falta la liga nueva ${leagueId}`);
  const count = teamsByLeague(leagueId, { teamLeagueOverrides: {} }).length;
  assert.equal(count, expected, `Liga ${leagueId}: ${count} equipos, esperados ${expected}`);
}
assert.ok(LEAGUES["3fsuperliga"], "Dinamarca (3F Superliga) debe estar registrada");

const ids = new Set();
for (const team of teams) {
  assert.ok(!ids.has(team.id), `ID duplicado: ${team.id}`);
  ids.add(team.id);
  assert.ok(
    LEAGUES[team.league] ||
      EXTRA_LEAGUES.includes(String(team.league)) ||
      EUROPEAN_GUESTS.has(team.name),
    `Liga no registrada para ${team.name}: ${team.league}`,
  );
}
for (const extra of EXTRA_LEAGUES) {
  const count = teams.filter((t) => t.league === extra).length;
  assert.ok(count >= 1, `Clubes invitados ${extra}: solo ${count}`);
  assert.ok(!LEAGUES[extra], `${extra} no debe ser liga doméstica jugable`);
}

const expectedClubs = [
  ["Santos", "brasileirao"],
  ["Santos Laguna", "ligabbvamx"],
  ["Olympiacos", "hellasliga"],
  ["Club León", "ligabbvamx"],
  ["FC Juárez", "ligabbvamx"],
  ["Querétaro", "ligabbvamx"],
  ["Atlético Nacional", "ligabetplay"],
  ["Universidad Católica", "chileprimera"],
  ["LDU Quito", "ligaproecuador"],
  ["Barcelona SC", "ligaproecuador"],
  ["Nacional Montevideo", "uruguayprimera"],
  ["Nacional Asunción", "paraguayprimera"],
];
for (const [name, leagueId] of expectedClubs) {
  assert.ok(
    teams.some((t) => t.name === name && t.league === leagueId),
    `No se ha resuelto ${name} en ${leagueId}`,
  );
}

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
const playerIds = new Set();
for (const p of players) {
  assert.ok(!playerIds.has(p.ID), `ID de jugador duplicado: ${p.ID} ${p.Name}`);
  playerIds.add(p.ID);
}
const roster = new Map(teams.map((t) => [t.id, []]));
for (const p of players) {
  if (!p.Team) continue;
  const team = findTeamStrict(p.Team, p.League || undefined, { teamLeagueOverrides: {} });
  if (team && roster.has(team.id)) roster.get(team.id).push(p);
}
const newLeagueIds = new Set(Object.keys(NEW_LEAGUES));
for (const team of teams) {
  if (!newLeagueIds.has(String(team.league)) && !EXTRA_LEAGUES.includes(String(team.league)))
    continue;
  const squad = roster.get(team.id) ?? [];
  assert.ok(
    squad.length >= 18,
    `Plantilla corta: ${team.name} (${team.league}) tiene ${squad.length}`,
  );
  const groups = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const p of squad) {
    if (p.Position === "GK") groups.GK++;
    else if (["CB", "LB", "RB", "LWB", "RWB"].includes(p.Position)) groups.DF++;
    else if (["CDM", "CM", "CAM", "LM", "RM"].includes(p.Position)) groups.MF++;
    else groups.FW++;
  }
  assert.ok(
    groups.GK >= 2 && groups.DF >= 5 && groups.MF >= 5 && groups.FW >= 3,
    `Cobertura de posiciones insuficiente en ${team.name}: ${JSON.stringify(groups)}`,
  );
}

const slug = (name) => name.toLowerCase().replace(/\s+/g, "-").replace(/'/g, "");
for (const [leagueId] of Object.entries(NEW_LEAGUES)) {
  const league = LEAGUES[leagueId];
  const folder = path.join(projectRoot, "public/logos", league.name);
  assert.ok(
    fs.existsSync(path.join(folder, `${slug(league.name)}.svg`)),
    `Falta logo de liga ${league.name}`,
  );
  const flag = path.join(projectRoot, "public/flags", `${getFlagCode(league.country)}.svg`);
  assert.ok(fs.existsSync(flag), `Falta bandera de ${league.country}`);
  for (const team of teamsByLeague(leagueId, { teamLeagueOverrides: {} })) {
    const hasCrest = ["png", "svg", "webp"].some((ext) =>
      fs.existsSync(path.join(folder, `${team.name}.${ext}`)),
    );
    assert.ok(hasCrest, `Falta escudo de ${team.name} (${league.name})`);
  }
}
for (const comp of ["libertadores", "sudamericana", "afc"]) {
  assert.ok(
    fs.existsSync(path.join(projectRoot, "public/logos/competitions", `${comp}.svg`)),
    `Falta logo de ${comp}`,
  );
}

const participants = selectSouthAmericanParticipants({}, 2026);
assert.equal(participants.libertadores.length, 32, "Libertadores debe tener 32 participantes");
assert.equal(participants.sudamericana.length, 32, "Sudamericana debe tener 32 participantes");
assert.equal(
  new Set([...participants.libertadores, ...participants.sudamericana]).size,
  64,
  "Libertadores y Sudamericana no deben compartir clubes",
);
for (const comp of ["libertadores", "sudamericana"]) {
  const { state, fixtures } = createSouthAmericanCompetition(comp, participants[comp], 2026);
  advanceSouthAmerican(comp, state, fixtures, "2027-06-30");
  assert.equal(state.phase, "done", `${comp} no terminó: fase ${state.phase}`);
  assert.ok(state.champion, `${comp} sin campeón`);
  assert.ok(
    fixtures.every((f) => f.result),
    `${comp} con partidos sin jugar`,
  );
}

console.log(
  `OK: ${leagues.length} ligas, ${teams.length} equipos, ${players.length} jugadores; ` +
    `19 ligas nuevas completas, escudos/logos/banderas presentes y Libertadores/Sudamericana simuladas hasta campeón.`,
);
