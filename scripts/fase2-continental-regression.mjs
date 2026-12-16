/**
 * Regresión fase 2: escudos suizos/belgas, caras para todos, participantes
 * europeos reales 2026/27, AFC Champions League Elite completa, fechas
 * propias LIB/SUD/AFC y cubos de estadísticas por competición.
 *
 * Ejecutar: node --experimental-strip-types --experimental-loader ./scripts/ts-alias-loader.mjs scripts/fase2-continental-regression.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getAllTeams, LEAGUES, teamsByLeague } from "../src/data/teams.ts";
import { EUROPEAN_INITIAL_2026 } from "../src/data/europeanInitial2026.ts";
import { getInitialEuropeanQualification } from "../src/lib/season/europeanQualification.ts";
import {
  selectAfcParticipants,
  createAfcCompetition,
  advanceAfc,
  afcDates,
  AFC_QUOTAS,
} from "../src/lib/afc.ts";
import { southAmericanDates } from "../src/lib/southAmerica.ts";
import { faceUrl, hasRealFace } from "../src/lib/playerFaces.ts";
import playersData from "../src/data/playersData.ts";
// Fase I-B: el detalle ya no se importa estáticamente; carga explícita.
import "./load-catalog.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const teams = getAllTeams({ teamLeagueOverrides: {} });
const byName = new Map(teams.map((t) => [t.name, t]));

// --- Escudos suizos (12) + logo de liga, y belgas ---
const logoExists = (leagueName, teamName) =>
  ["png", "svg", "webp"].some((ext) =>
    fs.existsSync(path.join(projectRoot, "public/logos", leagueName, `${teamName}.${ext}`)),
  );
const swiss = teamsByLeague("bracksuperleague", { teamLeagueOverrides: {} });
assert.equal(swiss.length, 12, "12 equipos suizos");
for (const team of swiss) {
  assert.ok(logoExists("Brack Super League", team.name), `Escudo suizo ausente: ${team.name}`);
}
assert.ok(
  fs.existsSync(path.join(projectRoot, "public/logos/Brack Super League/brack-super-league.svg")),
  "Logo liga suiza",
);
const belgian = teamsByLeague("1aproleague", { teamLeagueOverrides: {} });
for (const team of belgian) {
  assert.ok(logoExists("1A Pro League", team.name), `Escudo belga ausente: ${team.name}`);
}
assert.ok(
  fs.existsSync(path.join(projectRoot, "public/logos/1A Pro League/1a-pro-league.svg")),
  "Logo liga belga",
);

// --- Caras (fase 3): foto real verificada o iniciales, nunca monigote ---
let realFaces = 0;
for (const player of playersData) {
  const url = faceUrl(player.ID);
  if (hasRealFace(player.ID)) {
    realFaces += 1;
    assert.ok(
      typeof url === "string" && /^https?:\/\//.test(url),
      `Foto real inválida: ${player.Name}`,
    );
  } else {
    assert.equal(url, undefined, `Sin foto real debe caer en iniciales: ${player.Name}`);
  }
}
assert.ok(
  realFaces / playersData.length > 0.9,
  `Cobertura foto real >90%: ${realFaces}/${playersData.length}`,
);
console.log(
  `Caras: ${playersData.length} jugadores, ${realFaces} foto real (${((100 * realFaces) / playersData.length).toFixed(1)}%), resto iniciales`,
);

// --- Participantes europeos reales 2026/27 ---
const initial = getInitialEuropeanQualification(2026);
for (const comp of ["ucl", "uel", "uecl"]) {
  assert.equal(initial[comp].length, 36, `${comp} 36 participantes`);
  const expectedIds = EUROPEAN_INITIAL_2026[comp].map((name) => {
    const team = byName.get(name);
    assert.ok(team, `Participante real no está en el catálogo: ${name}`);
    return team.id;
  });
  assert.deepEqual(
    [...initial[comp]].sort(),
    [...expectedIds].sort(),
    `${comp} = lista real 2026/27`,
  );
}
assert.equal(
  new Set([...initial.ucl, ...initial.uel, ...initial.uecl]).size,
  108,
  "108 clubes europeos distintos",
);

// --- AFC: 24 participantes por cuotas, competición completa hasta campeón ---
const afcParticipants = selectAfcParticipants({}, 2026);
assert.equal(afcParticipants.length, 24, "24 participantes AFC");
assert.equal(new Set(afcParticipants).size, 24, "AFC sin duplicados");
const quotaSum = Object.values(AFC_QUOTAS).reduce((a, b) => a + b, 0);
assert.equal(quotaSum, 24, "Cuotas AFC suman 24");
const { state, fixtures } = createAfcCompetition(afcParticipants, 2026);
assert.equal(fixtures.length, 72, "72 partidos de grupos AFC");
advanceAfc(state, fixtures, "2027-06-30");
assert.ok(state.champion, "AFC corona campeón");
assert.equal(state.phase, "done");
const afcGoals = fixtures.reduce(
  (sum, f) => sum + (f.result?.homeGoals ?? 0) + (f.result?.awayGoals ?? 0),
  0,
);
assert.ok(afcGoals > 100, `Goles AFC registrados en fixtures: ${afcGoals}`);
assert.ok(fs.existsSync(path.join(projectRoot, "public/logos/competitions/afc.svg")), "Logo AFC");

// --- Fechas propias sin solape LIB/SUD/AFC en la misma semana ---
const lib = southAmericanDates(2026, "libertadores");
const sud = southAmericanDates(2026, "sudamericana");
const afc = afcDates(2026);
for (let i = 0; i < 6; i++) {
  assert.notEqual(lib.groups[i], sud.groups[i], "LIB y SUD no comparten día de grupos");
  assert.notEqual(lib.groups[i], afc.groups[i], "LIB y AFC no comparten día de grupos");
  assert.notEqual(sud.groups[i], afc.groups[i], "SUD y AFC no comparten día de grupos");
}
assert.notEqual(lib.final, sud.final);
assert.notEqual(lib.final, afc.final);

// --- Cubos de estadísticas LIB/SUD/AFC en el código de rankings ---
const playersStoreSource = fs.readFileSync(
  path.join(projectRoot, "src/store/playersStore.ts"),
  "utf8",
);
for (const comp of ["libertadores", "sudamericana", "afc"]) {
  assert.match(
    playersStoreSource,
    new RegExp(`"${comp}:goals": "${comp}Goals"`),
    `Cubo goles ${comp}`,
  );
  assert.match(
    playersStoreSource,
    new RegExp(`competitionField\\(st, "${comp}", stat\\)`),
    `Liga resta ${comp}`,
  );
}
const scorersSource = fs.readFileSync(path.join(projectRoot, "src/routes/scorers.tsx"), "utf8");
for (const comp of ["libertadores", "sudamericana", "afc"]) {
  assert.match(scorersSource, new RegExp(`value="${comp}"`), `Filtro goleadores ${comp}`);
}

console.log(
  "OK fase2: escudos suizos/belgas, caras, Europa real 2026/27, AFC completa, fechas y filtros.",
);
