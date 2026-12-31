/**
 * Regresión «rollover siempre» (2026-12-17).
 *
 * Bug real de Álvaro: no podía pasar a otra temporada. El checkpoint del
 * rollover revertía con «No se ha encontrado una fecha segura antes del
 * 2028-05-12 para watford - birminghamcity» (chooseFixtureDateForward ->
 * legacyAssignFixtureDates -> assignFixtureDates ->
 * prepareNextSeasonDomesticState -> runAdvanceToNextSeason) y su salto de
 * 359 días tardó 588,97 s.
 *
 * Causa raíz reproducida aquí: un club europeo en Championship (46
 * jornadas) vetaba las semanas UEFA para toda la división; con las
 * reservas de copa quedaban 72 partidos sin hueco legal antes del
 * deadline y el derrame greedy lanzaba. Antes del arreglo, TODOS los
 * casos con europeo en Championship de este test lanzaban (verificado
 * 2026-12-17 con semillas/años 2026-2028).
 *
 * Garantía fijada: asignar fechas nunca lanza (escalera segura -> ventana
 * ampliada acotada -> mejor fecha posible -> ancla), preparar la
 * temporada siguiente aísla por liga/fase y varias temporadas seguidas
 * cambian siempre, incluso con fallos inyectados.
 *
 * Ejecutar: node --experimental-strip-types
 *   --experimental-loader ./scripts/ts-alias-loader.mjs
 *   scripts/rollover-siempre-regression.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateLeagueFixtures } from "../src/lib/season.ts";
import {
  assignFixtureDates,
  getLeagueRoundTargetDates,
  getLeagueSchedulingDeadline,
  rescheduleLeagueAroundSpecialFixtures,
} from "../src/lib/fixtureScheduler.ts";
import { getLeagueProtectedDates } from "../src/lib/leagueSchedule.ts";
import { prepareNextSeasonDomesticState } from "../src/lib/season/promotionRelegation.ts";

const collapse = (s) => s.replace(/\s+/g, " ");
const read = (rel) => collapse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const scheduler = read("../src/lib/fixtureScheduler.ts");
const rollover = read("../src/lib/season/seasonRollover.ts");
const promotion = read("../src/lib/season/promotionRelegation.ts");
const calendar = read("../src/routes/calendar.tsx");

const dayMs = 86_400_000;
const gapDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / dayMs);

function assertCalendarQuality(raw, dates, protectedDates, deadline, label) {
  assert.equal(dates.size, raw.length, `${label}: una fecha por partido`);
  const byTeam = new Map();
  for (const fixture of raw) {
    const date = dates.get(fixture.id);
    assert.match(date ?? "", /^\d{4}-\d{2}-\d{2}$/, `${label}: fecha ISO en ${fixture.id}`);
    assert.ok(date <= deadline, `${label}: ${fixture.id} el ${date} pasa del deadline ${deadline}`);
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      const list = byTeam.get(teamId) ?? [];
      list.push(date);
      byTeam.set(teamId, list);
      for (const reserved of protectedDates?.get(teamId) ?? []) {
        assert.ok(
          Math.abs(gapDays(reserved, date)) >= 3,
          `${label}: ${teamId} juega el ${date} a <2 días libres de la reserva ${reserved}`,
        );
      }
    }
  }
  for (const [teamId, list] of byTeam) {
    list.sort();
    for (let i = 1; i < list.length; i += 1) {
      assert.ok(
        gapDays(list[i - 1], list[i]) >= 3,
        `${label}: ${teamId} con menos de 2 días libres (${list[i - 1]} -> ${list[i]})`,
      );
    }
  }
}

// ---------- 1. El caso exacto: Watford/Birmingham europeos en Championship ----------
const champT0 = performance.now();
for (const year of [2026, 2027, 2028, 2030]) {
  for (const seed of [1, 827364, 1612]) {
    const euro = ["watford", "birminghamcity"];
    const raw = generateLeagueFixtures("championship", { seasonStartYear: year, seed });
    const protectedDates = getLeagueProtectedDates("championship", year, {}, {
      ucl: euro,
      uel: [],
      uecl: [],
    });
    const dates = assignFixtureDates(raw, protectedDates, {
      seasonStartYear: year,
      seed,
      europeanTeamIds: euro,
      plannedTotalRounds: 46,
    });
    assertCalendarQuality(
      raw,
      dates,
      protectedDates,
      getLeagueSchedulingDeadline("championship", 46, year),
      `championship ${year} seed ${seed}`,
    );
    const watfordBirmingham = raw.find(
      (f) =>
        (f.homeId === "watford" && f.awayId === "birminghamcity") ||
        (f.homeId === "birminghamcity" && f.awayId === "watford"),
    );
    assert.ok(watfordBirmingham, "existe el Watford-Birmingham");
    assert.ok(dates.get(watfordBirmingham.id), "el Watford-Birmingham tiene fecha");
  }
}
const champMs = performance.now() - champT0;

// ---------- 2. Fecha imposible inyectada: reservas todos los días ----------
{
  const everyDay = new Set();
  for (let t = Date.parse("2027-08-01"); t <= Date.parse("2028-06-30"); t += dayMs) {
    everyDay.add(new Date(t).toISOString().slice(0, 10));
  }
  const impossible = new Map([
    ["watford", everyDay],
    ["birminghamcity", everyDay],
  ]);
  const single = [
    {
      id: "championship-r46-watford-birminghamcity",
      league: "championship",
      matchday: 46,
      homeId: "watford",
      awayId: "birminghamcity",
    },
  ];
  const dates = assignFixtureDates(single, impossible, {
    seasonStartYear: 2027,
    seed: 1,
    europeanTeamIds: ["watford", "birminghamcity"],
    plannedTotalRounds: 46,
  });
  assert.match(dates.get(single[0].id) ?? "", /^\d{4}-\d{2}-\d{2}$/, "fecha imposible: sale fecha");

  // Liga entera con reservas imposibles para todos: sale completa y sin
  // que un club juegue dos partidos el mismo día si hay alternativa.
  const raw = generateLeagueFixtures("championship", { seasonStartYear: 2027, seed: 7 });
  const allImpossible = new Map(
    [...new Set(raw.flatMap((f) => [f.homeId, f.awayId]))].map((teamId) => [teamId, everyDay]),
  );
  const full = assignFixtureDates(raw, allImpossible, {
    seasonStartYear: 2027,
    seed: 7,
    plannedTotalRounds: 46,
  });
  assert.equal(full.size, raw.length, "liga imposible: calendario completo");
  const byTeam = new Map();
  for (const fixture of raw) {
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      const list = byTeam.get(teamId) ?? [];
      list.push(full.get(fixture.id));
      byTeam.set(teamId, list);
    }
  }
  for (const [teamId, list] of byTeam) {
    assert.equal(new Set(list).size, list.length, `${teamId} no juega dos veces el mismo día`);
  }

  // Objetivos imposibles y re-fechar imposible tampoco lanzan.
  assert.equal(getLeagueRoundTargetDates("championship", 200, 2027, true).length, 200);
  const schedule = raw.slice(0, 24).map((f) => ({
    id: f.id,
    date: "2027-08-14",
    homeTeam: f.homeId,
    awayTeam: f.awayId,
    isPlayed: false,
    homeScore: null,
    awayScore: null,
    competition: "Liga",
    matchday: f.matchday,
  }));
  const rescheduled = rescheduleLeagueAroundSpecialFixtures(schedule, allImpossible, {
    seasonStartYear: 2027,
    seed: 7,
    plannedTotalRounds: 46,
  });
  assert.equal(rescheduled.length, schedule.length);
  assert.ok(rescheduled.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.date)));
}

// ---------- 3. Varias temporadas seguidas cambiando siempre ----------
const domesticT0 = performance.now();
let save = {
  season: "2026/27",
  calendarSeed: 827364,
  standings: {},
  teamLeagueOverrides: {},
  myTeamId: "watford",
  fixtures: {},
  cupFixtures: {},
};
for (let step = 0; step < 6; step += 1) {
  const domestic = prepareNextSeasonDomesticState(
    save,
    undefined,
    // Watford europeo cada año: el escenario que bloqueaba el rollover.
    { ucl: ["watford", "birminghamcity"], uel: [], uecl: [] },
    null,
  );
  const leagueIds = Object.keys(domestic.fixtures);
  assert.ok(leagueIds.length >= 47, `temporada ${step}: ligas preparadas (${leagueIds.length})`);
  for (const leagueId of leagueIds) {
    for (const fixture of domestic.fixtures[leagueId]) {
      assert.match(
        fixture.date ?? "",
        /^\d{4}-\d{2}-\d{2}$/,
        `${leagueId} ${fixture.id} con fecha en el paso ${step}`,
      );
    }
  }
  const nextYear = 2027 + step;
  save = {
    ...save,
    season: `${nextYear}/${String(nextYear + 1).slice(2)}`,
    standings: domestic.standings,
    teamLeagueOverrides: domestic.teamLeagueOverrides,
    fixtures: domestic.fixtures,
    cupFixtures: domestic.cupFixtures,
  };
}
assert.equal(save.season, "2032/33", "seis temporadas encadenadas sin bloqueo");
const domesticMs = performance.now() - domesticT0;
assert.ok(domesticMs < 15_000, `6 preparaciones domésticas en ${domesticMs.toFixed(0)} ms`);

// ---------- 4. Fallos inyectados en fases de preparación ----------
{
  const base = {
    season: "2027/28",
    calendarSeed: 42,
    standings: {},
    teamLeagueOverrides: {},
    myTeamId: "equipo-que-no-existe",
    fixtures: {},
    cupFixtures: {},
  };
  // Liga del usuario inválida + movimiento corrupto + entrants corruptos +
  // Fase L corrupta: la preparación sale igual.
  const domestic = prepareNextSeasonDomesticState(
    base,
    {
      seasonStartYear: Number.NaN,
      nextSeasonStartYear: Number.NaN,
      movements: [],
      promotedByLeague: {},
      relegatedByLeague: {},
      playoffTies: [],
      skippedPyramids: [],
    },
    { ucl: ["watford"], entrants: [null, { competition: "ucl" }, "basura"] },
    { corrupto: true },
  );
  assert.ok(domestic.myLeague, "myLeague de emergencia presente");
  assert.ok(Object.keys(domestic.fixtures).length >= 47);
  assert.ok(
    domestic.fixtures.championship.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.date ?? "")),
    "Championship fechada pese a los fallos inyectados",
  );
}

// ---------- 5. Wiring de aislamiento (código fuente) ----------
assert.doesNotMatch(scheduler, /throw new Error/, "el programador de fechas no lanza nunca");
assert.match(scheduler, /bestEffortFixtureDay/, "escalera de mejor fecha presente");
assert.match(scheduler, /anchoredFixtureDates/, "ancla final presente");
assert.match(promotion, /prepare-domestic:league:/, "aislamiento por liga");
assert.match(promotion, /fallbackPromotionRelegationResult/, "movimientos de emergencia");
assert.match(rollover, /safeRolloverStage\( ?"movements"/, "movimientos aislados");
assert.match(rollover, /safeRolloverStage\( ?"european-qualification"/, "Europa aislada");
assert.match(rollover, /safeRolloverStage\( ?"south-american-qualification"/, "Sudamérica aislada");
assert.match(rollover, /safeRolloverStage\( ?"afc-qualification"/, "AFC aislada");
assert.match(rollover, /safeRolloverStage\( ?"fase-l-qualification"/, "Fase L aislada");
assert.match(rollover, /domestic-state/, "estado doméstico con reintento mínimo");
assert.match(rollover, /season-rollover:checkpoint/, "checkpoint best-effort");
assert.match(rollover, /academy:intake/, "cantera intake aislada");
assert.match(rollover, /academy:promotions/, "cantera promociones aisladas");
assert.match(rollover, /commit:save-market/, "mercado commit best-effort");
assert.match(rollover, /commit-retry/, "persistencia esencial con reintento");
assert.match(rollover, /journal:committed/, "journal posterior sin revertir");
assert.match(calendar, /allowIncompleteCompetitions: true/, "salto cierra siempre");
assert.match(calendar, /calendar-jump:stuck:/, "evento atascado fuerza el reloj");
assert.match(calendar, /checkpointEveryDays = jumpDays > 270 \? 120/, "cadencia adaptativa");

console.log(
  `rollover-siempre OK · Championship europeo x12 en ${champMs.toFixed(0)} ms · ` +
    `6 temporadas domésticas encadenadas en ${domesticMs.toFixed(0)} ms`,
);
