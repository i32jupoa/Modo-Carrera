import assert from "node:assert/strict";
import { LEAGUES, teamsByLeague } from "../src/data/teams.ts";
import {
  getLeagueFormat,
  getLeagueRegularFormat,
  leagueFormatWithinCaps,
  LEAGUE_MIN_ROUNDS,
  LEAGUE_MAX_ROUNDS,
} from "../src/lib/leagueFormat.ts";
import {
  generateLeagueFixtures,
  emptyStandings,
  applyResult,
  sortStandings,
} from "../src/lib/season.ts";
import { buildFullLeagueSchedule, getLeagueProtectedDates } from "../src/lib/leagueSchedule.ts";
import { getLeagueSchedulingDeadline, MIN_REST_DAYS } from "../src/lib/fixtureScheduler.ts";
import {
  getSeasonCalendarAnchors,
  getDomesticSeasonEndDate,
} from "../src/lib/season/calendarFactory.ts";
import { rescheduleLeagueAroundSpecialFixtures } from "../src/lib/fixtureScheduler.ts";
import { getSplitLeagueFormat } from "../src/lib/leagueFormats/splitFormats.ts";
import { getShortLeagueFormat } from "../src/lib/leagueFormats/shortTournaments.ts";

// C4a (fase C) + F2/F3: topes 26-44 jornadas/partidos salvo formatos reales
// aprobados: EFL 46 jornadas, A-League 26 (doble vuelta + derbis), ISL
// 26 jornadas con 24 partidos/equipo (13 equipos, doble vuelta) y F3
// Paraguay 22+22=44, México 17+Liguilla+17+Liguilla=46 jornadas reservadas
// y Ecuador 6/4/6 (regular 30, temporada 36-40).

const EXPECTED_ROUNDS = {
  // F5 MLS: conferencias Este/Oeste, regular de 34 (playoffs hasta la 41).
  mls: 34,
  // F4: Apertura argentino por zonas (16); temporada completa 40.
  lpf: 16,
  // F4: Apertura colombiano con clásicos (20); temporada completa 56.
  ligabetplay: 20,
  // F4: Apertura uruguayo (15); temporada completa 43 reservadas.
  uruguayprimera: 15,
  // F2: EFL real a doble vuelta, 46 jornadas.
  championship: 46,
  leagueone: 46,
  leaguetwo: 46,
  // Antes 22 (12 equipos) -> triple vuelta.
  scottish: 33,
  // F1: fase regular de 22 + split 6/6 = 32 jornadas de temporada.
  austrianbundesliga: 22,
  bracksuperleague: 33,
  "3fsuperliga": 22,
  kleague1: 33,
  magyarliga: 33,
  // F3: calendario inicial = Apertura (22); temporada completa 44.
  paraguayprimera: 22,
  // F3: calendario inicial = Apertura (17); temporada completa 46.
  ligabbvamx: 17,
  // F3: fase inicial 30; temporada 36-40 según grupo 6/4/6.
  ligaproecuador: 30,
  // F2: doble vuelta + tercer partido de derbi.
  aleague: 26,
  // Antes 18 (10 equipos) -> cuádruple vuelta (formato real HR/IE).
  ligahrvatska: 36,
  sseairtricitypd: 36,
  // F2: 13 equipos a doble vuelta = 26 jornadas, 24 partidos/equipo.
  isl: 26,
  // Sin cambios: la doble vuelta ya estaba en rango.
  laliga: 38,
  laliga2: 42,
  bundesliga: 34,
  allsvenskan: 30,
  hellasliga: 26,
  ligacyprus: 26,
};

function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

const leagueIds = Object.keys(LEAGUES).filter((id) => teamsByLeague(id).length >= 2);
assert.equal(leagueIds.length, 47, `deben ser 47 ligas jugables, hay ${leagueIds.length}`);

for (const leagueId of leagueIds) {
  const teams = teamsByLeague(leagueId);
  const format = getLeagueRegularFormat(leagueId, teams.length);
  const splitFormat = getSplitLeagueFormat(leagueId, teams.length);
  const shortFormat = getShortLeagueFormat(leagueId);
  if (shortFormat) {
    // F3: los topes se miden sobre la temporada completa (Apertura+Clausura
    // y Liguillas); el calendario inicial solo trae el Apertura.
    const expectedSeasonRounds = {
      paraguayprimera: 44,
      ligabbvamx: 46,
      lpf: 40,
      ligabetplay: 56,
      uruguayprimera: 43,
    }[leagueId];
    assert.equal(
      shortFormat.totalRounds,
      expectedSeasonRounds,
      `${leagueId}: jornadas de temporada torneos cortos`,
    );
    assert.equal(format.totalRounds, EXPECTED_ROUNDS[leagueId], `${leagueId}: Apertura inicial`);
  } else if (splitFormat) {
    // F1: los topes se miden sobre la temporada completa (regular + split).
    assert.ok(
      splitFormat.leagueRounds >= LEAGUE_MIN_ROUNDS &&
        splitFormat.leagueRounds <= LEAGUE_MAX_ROUNDS,
      `${leagueId}: jornadas de temporada fuera de topes`,
    );
    assert.ok(
      splitFormat.matchesPerTeamMin >= LEAGUE_MIN_ROUNDS &&
        splitFormat.matchesPerTeamMax <= LEAGUE_MAX_ROUNDS,
      `${leagueId}: partidos/equipo de temporada fuera de topes`,
    );
  } else if (["championship", "leagueone", "leaguetwo", "aleague", "isl"].includes(leagueId)) {
    assert.equal(format.totalRounds, EXPECTED_ROUNDS[leagueId], `${leagueId}: formato F2`);
  } else {
    assert.ok(
      leagueFormatWithinCaps(format),
      `${leagueId}: formato fuera de topes ${JSON.stringify(format)}`,
    );
  }
  if (EXPECTED_ROUNDS[leagueId] !== undefined) {
    assert.equal(
      splitFormat?.regularRounds ?? format.totalRounds,
      EXPECTED_ROUNDS[leagueId],
      `${leagueId}: jornadas esperadas`,
    );
  }

  for (const seed of [1, 12345]) {
    const fixtures = generateLeagueFixtures(leagueId, { seasonStartYear: 2026, seed });
    const rounds = Math.max(...fixtures.map((f) => f.matchday));
    assert.equal(
      rounds,
      splitFormat?.regularRounds ?? format.totalRounds,
      `${leagueId}: jornadas generadas`,
    );
    if (!splitFormat && !getShortLeagueFormat(leagueId)) {
      const maxRounds = ["championship", "leagueone", "leaguetwo"].includes(leagueId)
        ? 46
        : LEAGUE_MAX_ROUNDS;
      assert.ok(
        rounds >= LEAGUE_MIN_ROUNDS && rounds <= maxRounds,
        `${leagueId}: ${rounds} jornadas`,
      );
    }
    assert.equal(
      new Set(fixtures.map((f) => f.id)).size,
      fixtures.length,
      `${leagueId}: ids únicos`,
    );

    const played = new Map(teams.map((t) => [t.id, 0]));
    const home = new Map(teams.map((t) => [t.id, 0]));
    const perRound = new Map();
    for (const fixture of fixtures) {
      assert.notEqual(
        fixture.homeId,
        fixture.awayId,
        `${leagueId}: un equipo no juega contra sí mismo`,
      );
      played.set(fixture.homeId, played.get(fixture.homeId) + 1);
      played.set(fixture.awayId, played.get(fixture.awayId) + 1);
      home.set(fixture.homeId, home.get(fixture.homeId) + 1);
      perRound.set(fixture.matchday, (perRound.get(fixture.matchday) ?? 0) + 1);
      // Nadie juega dos veces en la misma jornada.
      const roundTeams = perRound.get(`teams:${fixture.matchday}`) ?? new Set();
      assert.ok(
        !roundTeams.has(fixture.homeId) && !roundTeams.has(fixture.awayId),
        `${leagueId}: equipo repetido en la jornada ${fixture.matchday}`,
      );
      roundTeams.add(fixture.homeId);
      roundTeams.add(fixture.awayId);
      perRound.set(`teams:${fixture.matchday}`, roundTeams);
    }
    for (const team of teams) {
      const matches = played.get(team.id);
      if (splitFormat) {
        assert.equal(
          matches,
          splitFormat.regularLegs * (splitFormat.teamCount - 1),
          `${leagueId}/${team.id}: partidos de fase regular`,
        );
      } else if (getShortLeagueFormat(leagueId)) {
        assert.equal(
          matches,
          EXPECTED_ROUNDS[leagueId],
          `${leagueId}/${team.id}: partidos del Apertura inicial`,
        );
      } else {
        const minMatches = leagueId === "isl" ? 24 : LEAGUE_MIN_ROUNDS;
        const maxMatches = ["championship", "leagueone", "leaguetwo"].includes(leagueId)
          ? 46
          : LEAGUE_MAX_ROUNDS;
        assert.ok(
          matches >= minMatches && matches <= maxMatches,
          `${leagueId}/${team.id}: ${matches} partidos/equipo fuera de rango`,
        );
      }
      const homeMatches = home.get(team.id);
      assert.ok(
        Math.abs(homeMatches - (matches - homeMatches)) <= 2,
        `${leagueId}/${team.id}: local/visitante descompensado ${homeMatches}/${matches - homeMatches}`,
      );
    }
    // Todas las jornadas 1..N existen y están pobladas.
    for (let round = 1; round <= rounds; round += 1) {
      assert.ok((perRound.get(round) ?? 0) > 0, `${leagueId}: jornada ${round} vacía`);
    }
  }
}

// Fechas: dentro de la temporada, antes del cierre liguero, con 72h de
// descanso y sin solapar (ni a menos de 72h) copa nacional ni continentales
// Libertadores/Sudamericana/AFC en las ligas con cuota.
for (const leagueId of leagueIds) {
  const seasonStartYear = 2026;
  const schedule = buildFullLeagueSchedule(leagueId, undefined, { seasonStartYear, seed: 4242 });
  const anchors = getSeasonCalendarAnchors(seasonStartYear);
  const deadline = getLeagueSchedulingDeadline(
    leagueId,
    Math.max(...schedule.map((f) => f.matchday)),
    seasonStartYear,
  );
  const protectedDates = getLeagueProtectedDates(leagueId, seasonStartYear);
  const datesByTeam = new Map();
  for (const fixture of schedule) {
    assert.ok(
      fixture.date >= anchors.leagueMatchday1Friday,
      `${leagueId}: fecha antes del inicio ${fixture.date}`,
    );
    assert.ok(
      fixture.date <= deadline,
      `${leagueId}: fecha tras el cierre ${fixture.date} > ${deadline}`,
    );
    assert.ok(
      fixture.date <= getDomesticSeasonEndDate(seasonStartYear),
      `${leagueId}: fecha fuera de temporada`,
    );
    for (const teamId of [fixture.homeTeam, fixture.awayTeam]) {
      const list = datesByTeam.get(teamId) ?? [];
      list.push(fixture.date);
      datesByTeam.set(teamId, list);
      for (const reserved of protectedDates.get(teamId) ?? []) {
        assert.ok(
          Math.abs(daysBetween(reserved, fixture.date)) >= MIN_REST_DAYS,
          `${leagueId}/${teamId}: liga a menos de 72h de copa/continental ${reserved} vs ${fixture.date}`,
        );
      }
    }
  }
  for (const [teamId, dates] of datesByTeam) {
    const ordered = dates.slice().sort();
    for (let i = 1; i < ordered.length; i += 1) {
      assert.ok(
        daysBetween(ordered[i - 1], ordered[i]) >= MIN_REST_DAYS,
        `${leagueId}/${teamId}: descanso insuficiente entre jornadas`,
      );
    }
  }
}

// Rollover de formato a 5 temporadas: cada temporada genera calendario
// completo para las 47 ligas, se juega entero y sale campeón con todos los
// equipos dentro de 26-44 partidos. Resultados deterministas de juguete: lo
// que se verifica es el formato/calendario/clasificación, no el motor.
for (let seasonStartYear = 2026; seasonStartYear <= 2030; seasonStartYear += 1) {
  for (const leagueId of leagueIds) {
    const fixtures = generateLeagueFixtures(leagueId, {
      seasonStartYear,
      seed: 9000 + seasonStartYear,
    });
    assert.ok(fixtures.length > 0, `${leagueId} ${seasonStartYear}: calendario vacío`);
    let standings = emptyStandings(leagueId);
    fixtures.forEach((fixture, index) => {
      const homeGoals = (index * 7 + fixture.matchday) % 4;
      const awayGoals = (index * 5 + fixture.matchday * 2) % 3;
      standings = applyResult(standings, { ...fixture, result: { homeGoals, awayGoals } });
    });
    const sorted = sortStandings(standings);
    assert.ok(sorted[0]?.teamId, `${leagueId} ${seasonStartYear}: sin campeón`);
    const splitFormat = getSplitLeagueFormat(leagueId, teamsByLeague(leagueId).length);
    for (const row of sorted) {
      if (splitFormat) {
        assert.equal(
          row.played,
          splitFormat.regularLegs * (splitFormat.teamCount - 1),
          `${leagueId} ${seasonStartYear}/${row.teamId}: jugados de fase regular`,
        );
      } else if (getShortLeagueFormat(leagueId)) {
        assert.equal(
          row.played,
          EXPECTED_ROUNDS[leagueId],
          `${leagueId} ${seasonStartYear}/${row.teamId}: jugados del Apertura inicial`,
        );
      } else {
        const minPlayed = leagueId === "isl" ? 24 : LEAGUE_MIN_ROUNDS;
        const maxPlayed = ["championship", "leagueone", "leaguetwo"].includes(leagueId)
          ? 46
          : LEAGUE_MAX_ROUNDS;
        assert.ok(
          row.played >= minPlayed && row.played <= maxPlayed,
          `${leagueId} ${seasonStartYear}/${row.teamId}: ${row.played} jugados`,
        );
      }
    }
  }
}

// Compatibilidad con saves antiguos: un calendario MLS pre-C4a (58 jornadas)
// no se recorta ni pierde resultados al pasar por la reprogramación de
// fechas; el formato nuevo solo entra en calendarios generados de cero.
{
  const teams = teamsByLeague("mls").map((t) => t.id);
  const legacy = [];
  for (let round = 1; round <= 58; round += 1) {
    for (let i = 0; i < teams.length / 2; i += 1) {
      const home = teams[(i + round) % teams.length];
      const away = teams[(i + round + teams.length / 2) % teams.length];
      legacy.push({
        id: `mls-r${round}-${home}-${away}`,
        date: "2026-08-15",
        homeTeam: home,
        awayTeam: away,
        isPlayed: round <= 10,
        homeScore: round <= 10 ? 2 : null,
        awayScore: round <= 10 ? 1 : null,
        competition: "Liga",
        matchday: round,
      });
    }
  }
  const rescheduled = rescheduleLeagueAroundSpecialFixtures(legacy, undefined, {
    seasonStartYear: 2026,
    seed: 7,
  });
  assert.equal(rescheduled.length, legacy.length, "save antiguo: no se pierden partidos");
  assert.equal(
    Math.max(...rescheduled.map((f) => f.matchday)),
    58,
    "save antiguo: conserva sus 58 jornadas",
  );
  assert.ok(
    rescheduled.filter((f) => f.isPlayed).every((f) => f.homeScore === 2 && f.awayScore === 1),
    "save antiguo: resultados intactos",
  );
}

console.log(
  "OK: topes C4a/F2/F3/F5 (EFL 46, A-League 26, ISL 26/24, Paraguay 44, México 46, Ecuador 36-40, MLS 34+playoffs) en las 47 ligas, fechas sin solapes con copa/continentales, rollover de formato a 5 temporadas con campeón y save antiguo intacto",
);
