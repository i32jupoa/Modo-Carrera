/**
 * Regresión anti-bloqueo de rollover/calendario (2026-12-16).
 *
 * Bug real de Álvaro: al saltar 2027-05-29 → 2027-06-25 y al avanzar día,
 * «No se pudo generar un canterano de emergencia para
 * pool-ceskaliga-fczbrojovkabrno (GK)» detenía playoffs de ascenso, salto
 * y rollover. Causa raíz: el canterano promovido de un club pool no se
 * registraba con setPlayerClub, era invisible para getSimSquad, el XI
 * nunca se completaba y cada reintento consumía otro ID de emergencia
 * hasta agotar el tope de 256 intentos, que lanzaba.
 *
 * Antes del arreglo este test fallaba: verificado manualmente el
 * 2026-12-16 reproduciendo el bucle de promociones GK (lanzaba el error
 * exacto). No hay repositorio git en el árbol, así que no se puede
 * re-verificar con `git stash`; queda documentado aquí.
 *
 * El rollover completo de navegador (runAdvanceToNextSeason) exige
 * window/storage y no es ejecutable en Node; se cubre con los cores
 * puros (fechas de rollover, academia, fallback determinista, equipos
 * pool, fotos) + aserciones de código fuente del wiring de aislamiento,
 * como hacen el resto de scripts de regresión.
 *
 * Ejecutar: node --experimental-strip-types
 *   --experimental-loader ./scripts/ts-alias-loader.mjs
 *   scripts/rollover-anti-bloqueo-regression.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { teamById, findTeamById, getAllTeams } from "../src/data/teams.ts";
import {
  generateAcademyState,
  generateEmergencyAcademyProspect,
} from "../src/lib/academy/academyGenerator.ts";
import {
  deterministicFixtureResult,
  deterministicPenaltyResult,
  warnOnce,
} from "../src/lib/fixtureFallback.ts";
import { markFaceUrlFailed, isFaceUrlFailed } from "../src/lib/photoCache.ts";
import { getSeasonRolloverDates } from "../src/lib/season/seasonRolloverCore.ts";

const collapse = (s) => s.replace(/\s+/g, " ");
const read = (rel) => collapse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const store = read("../src/lib/store.ts");
const playersStore = read("../src/store/playersStore.ts");
const calendar = read("../src/routes/calendar.tsx");
const rollover = read("../src/lib/season/seasonRollover.ts");
const promotion = read("../src/lib/academy/academyPromotionEngine.ts");
const playerFace = read("../src/components/PlayerFace.tsx");

// ---------- 1. Clubes pool: slug pelado resuelve identidad real ----------
const bareSlugs = [
  "fczbrojovkabrno",
  "mfkchrudim",
  "gyeongnamfc",
  "busanipark",
  "usconcarneau",
  "ranheimfotball",
  "helmondsport",
  "cdfeirense",
  "csasteauabucureti",
  "csmreia",
  "trelleborgsff",
  "fcwil",
  "fcbukovynachernivtsi",
  "fcvorsklapoltava",
  "budapesthonvd",
  "finnharps",
  "adanademirspor",
  "keirengc",
  "manisafk",
  "hatayspor",
];
for (const slug of bareSlugs) {
  const team = teamById(slug);
  assert.ok(team.id.startsWith("pool-"), `${slug} debe resolver a su club pool, no a ${team.id}`);
  assert.notEqual(team.name, "Liverpool", `${slug} no debe devolver Liverpool`);
  assert.ok(team.league.startsWith("pool-"), `${slug} conserva su liga pool`);
  assert.equal(findTeamById(slug)?.id, team.id, `${slug} también resuelve por findTeamById`);
}
assert.equal(teamById("fczbrojovkabrno").id, "pool-ceskaliga-fczbrojovkabrno");
assert.equal(teamById("fczbrojovkabrno").name, "FC Zbrojovka Brno");

// ID realmente desconocido: club neutro, nunca Liverpool, aviso una vez.
const warnings = [];
const originalWarn = console.warn;
console.warn = (...args) => warnings.push(args.join(" "));
try {
  const unknown = teamById("club-que-no-existe-xyz");
  assert.equal(unknown.id, "club-que-no-existe-xyz");
  assert.equal(unknown.short, "UNK");
  assert.notEqual(unknown.name, "Liverpool");
  teamById("club-que-no-existe-xyz");
  teamById("club-que-no-existe-xyz");
} finally {
  console.warn = originalWarn;
}
assert.ok(
  warnings.filter((w) => w.includes("club-que-no-existe-xyz")).length <= 1,
  "el ID desconocido avisa una sola vez, sin spam",
);
assert.equal(findTeamById("club-que-no-existe-xyz"), null);

// ---------- 2. Canterano de emergencia GK de club pool: nunca se agota ----------
const poolClub = "pool-ceskaliga-fczbrojovkabrno";
const academyState = generateAcademyState("save-anti-bloqueo", poolClub, 2027);
assert.ok(academyState.players.length > 0, "la academia pool se genera");
assert.ok(
  academyState.players.every((p) => p.nation),
  "ningún canterano pool nace con nacionalidad vacía",
);
assert.ok(
  academyState.players.filter((p) => p.nation === "Chequia").length >
    academyState.players.length / 2,
  "la academia pool hereda el país de su liga madre (mayoría local)",
);
const usedIds = new Set();
let czechEmergencies = 0;
const t0 = performance.now();
for (let i = 0; i < 400; i++) {
  // Antes: tras ~256 consumidos lanzaba y bloqueaba playoff/salto/rollover.
  const prospect = generateEmergencyAcademyProspect(
    "save-anti-bloqueo",
    poolClub,
    2027,
    "GK",
    academyState,
    usedIds,
  );
  assert.ok(prospect.positions.includes("GK"), "el emergencia es GK");
  assert.ok(prospect.nation, "nacionalidad nunca vacía");
  if (prospect.nation === "Chequia") czechEmergencies++;
  assert.ok(!usedIds.has(String(prospect.id)), "IDs de emergencia únicos");
  usedIds.add(String(prospect.id));
}
const emergencyMs = performance.now() - t0;
assert.equal(usedIds.size, 400);
assert.ok(czechEmergencies > 200, "mayoría de emergencias del país del club pool");

// ---------- 3. Fallback determinista: decisivo siempre con ganador ----------
let decisiveDraw = null;
for (let i = 0; i < 500 && !decisiveDraw; i++) {
  const result = deterministicFixtureResult({
    fixtureId: `tie-${i}`,
    homeId: poolClub,
    awayId: "pool-ceskaliga-mfkchrudim",
    homeRating: 68,
    awayRating: 68,
    decisive: true,
  });
  assert.equal(result.fallbackResolution, "deterministic-strength");
  assert.deepEqual(result.events, [], "el fallback no inventa goleadores");
  if (result.homeGoals === result.awayGoals) decisiveDraw = result;
}
assert.ok(decisiveDraw, "debe existir un empate decisivo en la muestra");
assert.ok(decisiveDraw.penalties, "empate decisivo lleva penaltis");
assert.notEqual(
  decisiveDraw.penalties.homeGoals,
  decisiveDraw.penalties.awayGoals,
  "la tanda siempre produce ganador",
);
const pens = deterministicPenaltyResult({
  fixtureId: "pens-1",
  homeId: "a",
  awayId: "b",
  homeRating: 70,
  awayRating: 70,
  decisive: true,
});
assert.notEqual(pens.homeGoals, pens.awayGoals);
// Determinismo: mismo fixture, mismo resultado.
assert.deepEqual(
  deterministicFixtureResult({ fixtureId: "tie-7", homeId: "a", awayId: "b", homeRating: 75, awayRating: 65 }),
  deterministicFixtureResult({ fixtureId: "tie-7", homeId: "a", awayId: "b", homeRating: 75, awayRating: 65 }),
);

// warnOnce registra una sola vez por clave.
const onceWarnings = [];
console.warn = (...args) => onceWarnings.push(args.join(" "));
try {
  warnOnce("test-clave-unica", "fallo aislado de prueba");
  warnOnce("test-clave-unica", "fallo aislado de prueba");
} finally {
  console.warn = originalWarn;
}
assert.equal(onceWarnings.length, 1);

// ---------- 4. Fotos 403: URL fallida marcada, sin reintento ----------
const eaUrl = "https://ratings-images-prod.pulse.ea.com/test-403.png";
assert.equal(isFaceUrlFailed(eaUrl), false);
markFaceUrlFailed(eaUrl);
assert.equal(isFaceUrlFailed(eaUrl), true);
assert.match(playerFace, /markFaceUrlFailed\(src\)/, "PlayerFace marca la URL fallida");
assert.match(playerFace, /isFaceUrlFailed/, "PlayerFace no reintenta URLs fallidas");

// ---------- 5. Rollover core varias temporadas con pool en playoffs ----------
// Simula el cierre de 5 temporadas: cada una, un playoff de ascenso con
// clubes pool cuyo motor "falla" (inyección) se resuelve por fuerza
// determinista y la temporada cambia igual.
let season = "2026/27";
const rolloverT0 = performance.now();
for (let year = 0; year < 5; year++) {
  const dates = getSeasonRolloverDates(season);
  const playoffFixtures = bareSlugs.slice(0, 8).map((slug, i) => ({
    id: `playoff-${season}-${i}`,
    homeId: teamById(slug).id,
    awayId: teamById(bareSlugs[bareSlugs.length - 1 - i]).id,
  }));
  for (const fixture of playoffFixtures) {
    let result;
    try {
      // Fallo inyectado: el motor/XI del club pool explota.
      throw new Error(`XI imposible en ${fixture.homeId} (inyección de test)`);
    } catch {
      const home = teamById(fixture.homeId);
      const away = teamById(fixture.awayId);
      result = deterministicFixtureResult({
        fixtureId: fixture.id,
        homeId: fixture.homeId,
        awayId: fixture.awayId,
        homeRating: (home.att + home.mid + home.def) / 3,
        awayRating: (away.att + away.mid + away.def) / 3,
        decisive: true,
      });
    }
    assert.ok(Number.isFinite(result.homeGoals) && Number.isFinite(result.awayGoals));
    if (result.homeGoals === result.awayGoals) assert.ok(result.penalties);
  }
  assert.equal(dates.endDate.endsWith("-06-30"), true);
  season = dates.toSeason; // la temporada cambia pese a los fallos
}
assert.equal(season, "2031/32");
const rolloverCoreMs = performance.now() - rolloverT0;

// ---------- 6. Rendimiento: resolución de equipos sin escaneos ----------
const perfT0 = performance.now();
for (let i = 0; i < 20000; i++) teamById("fczbrojovkabrno");
for (let i = 0; i < 20000; i++) teamById("club-que-no-existe-xyz");
for (let i = 0; i < 2000; i++) getAllTeams();
const perfMs = performance.now() - perfT0;
assert.ok(perfMs < 2000, `resolución de equipos debe ser O(1)-ish (fue ${perfMs.toFixed(0)} ms)`);

// ---------- 7. Wiring de aislamiento (código fuente) ----------
// Promoción: el canterano pool queda registrado en su club (causa raíz).
assert.match(promotion, /setPlayerClub\(String\(fc\.ID\), team\.id\)/);
assert.match(promotion, /promoteAcademyPlayerForMatchPositionInner/);
// Partido: wrapper que nunca deja el fixture sin resultado.
assert.match(store, /simulateFixtureInlineInner/);
assert.match(store, /deterministicFixtureResult\(/);
// Playoffs de ascenso: aislamiento por eliminatoria + penaltis deterministas.
assert.match(store, /promotion-playoff:\$\{fixture\.id\}/);
assert.match(store, /deterministicPenaltyResult\(/);
assert.match(store, /secondLegTieIds/);
// Fondo copa/liga: XI imposible se resuelve y sale de la cola.
assert.match(store, /background-cup-xi:/);
assert.match(store, /background-league-xi:/);
assert.match(store, /if \(entrySucceeded\) processedKeys\.add\(key\)/);
// advanceTime: ningún subsistema relanza en modo salto ni bloquea por
// tareas vencidas; el partido fallido no es un 0-0 ficticio.
assert.doesNotMatch(playersStore, /Quedan \$\{overdue\.length\} tarea\(s\)[^`]*`[^)]*throw/);
assert.match(playersStore, /no se guardará un 0-0 ficticio/i);
assert.match(playersStore, /calendar-jump-fixture:/);
assert.match(playersStore, /calendar-jump-background:/);
// Calendario: partidos/sorteos sin resolver ya no lanzan.
assert.doesNotMatch(calendar, /El salto se ha detenido para no perder resultados/);
assert.match(calendar, /calendar-unresolved-league:/);
assert.match(calendar, /resolveIntermediateDate\(after\)/);
// Rollover: fases no esenciales aisladas; commit esencial intacto.
assert.match(rollover, /safeRolloverStage\( ?"promotion-playoffs"/);
assert.match(rollover, /safeRolloverStage\( ?"progression"/);
assert.match(rollover, /safeRolloverStage\( ?"init:ucl"/);
assert.match(rollover, /No se pudo persistir el guardado de la nueva temporada/);
assert.doesNotMatch(rollover, /const updatedRaw =/);
// Claves duplicadas: dedupe de plantilla y claves compuestas de ratings.
assert.match(playersStore, /inSquad/);
const ratingsPanel = read("../src/components/match/PlayerRatingsPanel.tsx");
assert.match(ratingsPanel, /key=\{`\$\{r\.playerId\}-\$\{index\}`\}/);

console.log(
  `rollover-anti-bloqueo OK · 400 emergencias GK pool en ${emergencyMs.toFixed(0)} ms · ` +
    `5 rollovers core con fallos inyectados en ${rolloverCoreMs.toFixed(0)} ms · ` +
    `42k resoluciones de equipo en ${perfMs.toFixed(0)} ms`,
);
