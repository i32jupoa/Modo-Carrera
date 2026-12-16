import { describe, expect, it } from "vitest";
import { generateLeagueFixtures, type Fixture } from "@/lib/season";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { ensureLeaguePhaseFixtures } from "@/lib/leagueFormats/ensurePhases";
import {
  computeRegularStandings,
  computeSplitStandings,
  getEuropeanPlayoffWinner,
  getNextPhaseFixtures,
  getSplitLeagueFormat,
  SPLIT_LEAGUE_IDS,
  type PhaseFixtureLike,
} from "@/lib/leagueFormats/splitFormats";

function seededGoals(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 4;
}

function playFixtures(fixtures: PhaseFixtureLike[], salt = ""): PhaseFixtureLike[] {
  return fixtures.map((fixture) =>
    fixture.result
      ? fixture
      : {
          ...fixture,
          result: {
            homeGoals: seededGoals(`${salt}|${fixture.id}|h`),
            awayGoals: seededGoals(`${salt}|${fixture.id}|a`),
          },
        },
  );
}

/** Simula una temporada completa fase a fase, como hace el juego. */
function simulateSeason(leagueId: string, seasonStartYear = 2026, salt = "") {
  const format = getSplitLeagueFormat(leagueId)!;
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(leagueId as never, {
    seasonStartYear,
    seed: 12345,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  expect(teamIds).toHaveLength(format.teamCount);
  for (let step = 0; step < 8; step += 1) {
    fixtures = playFixtures(fixtures, salt);
    const next = getNextPhaseFixtures(format, fixtures, teamIds, {
      cupChampionId: teamIds[0],
    });
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  fixtures = playFixtures(fixtures, salt);
  return { format, fixtures, teamIds };
}

const EXPECTED_MATCHES: Record<string, [number, number]> = {
  scottish: [38, 38],
  bracksuperleague: [38, 38],
  austrianbundesliga: [32, 32],
  "3fsuperliga": [32, 32],
  ceskaliga: [32, 35],
  superliga: [39, 40],
  hellasliga: [32, 36],
  ligacyprus: [33, 36],
  kleague1: [38, 38],
  // F3 Ecuador 6/4/6: hexagonal título/descenso 40, grupo Sudamericana 36.
  ligaproecuador: [36, 40],
};

describe("formatos reales con split (F1)", () => {
  it("cubre las ligas con split F1 + Ecuador F3", () => {
    expect(SPLIT_LEAGUE_IDS.sort()).toEqual(Object.keys(EXPECTED_MATCHES).sort());
  });

  for (const leagueId of Object.keys(EXPECTED_MATCHES)) {
    it(`${leagueId}: temporada completa con partidos/equipo exactos y posiciones bloqueadas`, () => {
      const { format, fixtures, teamIds } = simulateSeason(leagueId);
      const [min, max] = EXPECTED_MATCHES[leagueId];

      // Partidos de liga por equipo (sin playoff europeo).
      for (const teamId of teamIds) {
        const played = fixtures.filter(
          (f) => f.countsForStandings !== false && (f.homeId === teamId || f.awayId === teamId),
        ).length;
        expect(played).toBeGreaterThanOrEqual(min);
        expect(played).toBeLessThanOrEqual(max);
      }
      const counts = teamIds.map(
        (teamId) =>
          fixtures.filter(
            (f) => f.countsForStandings !== false && (f.homeId === teamId || f.awayId === teamId),
          ).length,
      );
      expect(Math.min(...counts)).toBe(min);
      expect(Math.max(...counts)).toBe(max);

      // Jornadas de liga exactas.
      const leagueMatchdays = fixtures
        .filter((f) => f.countsForStandings !== false)
        .map((f) => f.matchday);
      expect(Math.max(...leagueMatchdays)).toBe(format.leagueRounds);

      const regular = computeRegularStandings(format, fixtures, teamIds);
      const final = computeSplitStandings(format, fixtures, teamIds);
      expect(final.map((row) => row.position)).toEqual(
        Array.from({ length: format.teamCount }, (_, i) => i + 1),
      );

      // Posiciones bloqueadas: cada equipo acaba dentro del rango de su grupo
      // y nadie del grupo bajo puede ser campeón.
      const regularPosition = new Map(regular.map((row) => [row.teamId, row.position]));
      for (const row of final) {
        const definition = format.groups.find((g) => g.id === row.phaseGroupId)!;
        expect(regularPosition.get(row.teamId)).toBeGreaterThanOrEqual(definition.from);
        expect(regularPosition.get(row.teamId)).toBeLessThanOrEqual(definition.to);
        expect(row.position).toBeGreaterThanOrEqual(definition.from);
        expect(row.position).toBeLessThanOrEqual(definition.to);
      }
      expect(regularPosition.get(final[0].teamId)).toBeLessThanOrEqual(format.groups[0].to);
    });
  }

  it("halving: Rumanía y grupo Europa griego a la mitad al alza; Austria íntegro", () => {
    for (const leagueId of ["superliga", "hellasliga", "austrianbundesliga"]) {
      const { format, fixtures, teamIds } = simulateSeason(leagueId);
      const final = computeSplitStandings(format, fixtures, teamIds);
      for (const row of final) {
        const definition = format.groups.find((g) => g.id === row.phaseGroupId)!;
        if (definition.pointsCarry === "halved-up") {
          expect(row.carryPoints).toBe(Math.ceil((row.regularPoints ?? 0) / 2));
          expect(row.roundingBonus).toBe((row.regularPoints ?? 0) % 2 === 1);
        } else {
          expect(row.carryPoints).toBe(row.regularPoints);
        }
      }
    }
  });

  it("Chequia: grupo medio por eliminatoria, 32/34 partidos y posiciones 7-10", () => {
    const { format, fixtures, teamIds } = simulateSeason("ceskaliga");
    const regular = computeRegularStandings(format, fixtures, teamIds);
    const final = computeSplitStandings(format, fixtures, teamIds);
    const middleRegular = regular
      .slice(6, 10)
      .map((row) => row.teamId)
      .sort();
    const middleFinal = final
      .slice(6, 10)
      .map((row) => row.teamId)
      .sort();
    expect(middleFinal).toEqual(middleRegular);
    const counts = final
      .slice(6, 10)
      .map(
        (row) =>
          fixtures.filter(
            (f) =>
              f.countsForStandings !== false &&
              (f.homeId === row.teamId || f.awayId === row.teamId),
          ).length,
      );
    expect(counts.sort()).toEqual([32, 32, 34, 34]);
  });

  it("playoffs europeos de Austria, Dinamarca y Rumanía producen ganador", () => {
    for (const leagueId of ["austrianbundesliga", "3fsuperliga", "superliga"]) {
      const { format, fixtures, teamIds } = simulateSeason(leagueId);
      const winner = getEuropeanPlayoffWinner(format, fixtures, teamIds, teamIds[0]);
      expect(winner).toBeTruthy();
      expect(teamIds).toContain(winner);
      const playoffFixtures = fixtures.filter((f) => f.phaseId === "european-playoff");
      expect(playoffFixtures.length).toBeGreaterThan(0);
      expect(Math.max(...playoffFixtures.map((f) => f.matchday))).toBeLessThanOrEqual(
        format.totalRounds,
      );
    }
  });

  it("Grecia: el grupo Europa solo da plaza si el campeón de copa acabó top-4", () => {
    const { format, fixtures, teamIds } = simulateSeason("hellasliga");
    const final = computeSplitStandings(format, fixtures, teamIds);
    const topFour = final[0].teamId;
    const fifth = final[4].teamId;
    expect(getEuropeanPlayoffWinner(format, fixtures, teamIds, topFour)).toBe(fifth);
    expect(getEuropeanPlayoffWinner(format, fixtures, teamIds, fifth)).toBeNull();
    expect(getEuropeanPlayoffWinner(format, fixtures, teamIds, null)).toBeNull();
  });

  it("save antiguo C4a sin metadatos de fase no se reinterpreta", () => {
    const format = getSplitLeagueFormat("scottish")!;
    const legacy = generateLeagueFixtures("scottish" as never, { seed: 7 }).map(
      ({ phaseId, phaseLabel, groupId, groupLabel, countsForStandings, ...rest }) => rest,
    ) as PhaseFixtureLike[];
    const teamIds = [...new Set(legacy.flatMap((f) => [f.homeId, f.awayId]))];
    const played = playFixtures(legacy);
    expect(getNextPhaseFixtures(format, played, teamIds)).toEqual([]);
  });

  it("ensure genera el split con fechas reservadas tras la fase regular", () => {
    const leagueId = "scottish";
    const format = getSplitLeagueFormat(leagueId)!;
    const raw = generateLeagueFixtures(leagueId as never, { seasonStartYear: 2026, seed: 99 });
    const dates = assignFixtureDates(raw, undefined, {
      seasonStartYear: 2026,
      seed: 99,
      plannedTotalRounds: format.totalRounds,
    });
    const regularFixtures = playFixtures(
      raw.map((fixture) => ({ ...fixture, date: dates.get(fixture.id) })),
    ) as Fixture[];
    const save = {
      fixtures: { [leagueId]: regularFixtures },
      standings: { [leagueId]: [] },
      cupChampion: { [leagueId]: null },
      season: "2026/27",
      calendarSeed: 99,
    };
    const created = ensureLeaguePhaseFixtures(save as never, leagueId);
    expect(created).toHaveLength(30);
    const lastRegularDate = regularFixtures
      .map((f) => f.date!)
      .sort()
      .at(-1)!;
    for (const fixture of created) {
      expect(fixture.date).toBeTruthy();
      expect(fixture.date! > lastRegularDate).toBe(true);
      expect(fixture.date! <= "2027-05-31").toBe(true);
      expect(fixture.matchday).toBeGreaterThanOrEqual(34);
      expect(fixture.matchday).toBeLessThanOrEqual(38);
    }
    // Idempotente.
    expect(ensureLeaguePhaseFixtures(save as never, leagueId)).toEqual([]);
    // Clasificación refrescada con posiciones bloqueadas.
    const standings = (save.standings as Record<string, Array<{ position?: number }>>)[leagueId];
    expect(standings.map((row) => row.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("rollover de formato: tres temporadas seguidas de cada liga F1 sin romperse", () => {
    for (const leagueId of Object.keys(EXPECTED_MATCHES)) {
      for (const year of [2026, 2027, 2028]) {
        const { format, fixtures, teamIds } = simulateSeason(leagueId, year, `y${year}`);
        const final = computeSplitStandings(format, fixtures, teamIds);
        expect(final).toHaveLength(format.teamCount);
        expect(final[0].position).toBe(1);
        expect(fixtures.every((f) => f.result)).toBe(true);
      }
    }
  });
});
