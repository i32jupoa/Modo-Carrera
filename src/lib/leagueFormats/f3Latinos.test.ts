/**
 * Bloque F3: Paraguay (Apertura/Clausura 22+22, acumulativa, promedios),
 * Ecuador LigaPro 2026 (cortes 6/4/6, puntos arrastrados, cupos de fase
 * final) y México Liga MX (17 fechas + Liguilla sin Play-In, cociente con
 * multa y exclusión). Incluye simulación de temporadas completas, rollover
 * de formato 5 temporadas con rotación de pool y save antiguo.
 */
import { describe, expect, it } from "vitest";
import { generateLeagueFixtures, type Fixture } from "@/lib/season";
import { teamsByLeague } from "@/data/teams";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { ensureLeaguePhaseFixtures } from "@/lib/leagueFormats/ensurePhases";
import {
  computeRegularStandings,
  computeSplitStandings,
  getNextPhaseFixtures,
  getSplitLeagueFormat,
  type PhaseFixtureLike,
} from "@/lib/leagueFormats/splitFormats";
import {
  appendSeasonToParallelHistory,
  computeAccumulatedStandings,
  computeParallelTable,
  computeTournamentStandings,
  ecuadorContinentalMeritOrder,
  getCocienteSanctions,
  getNextShortPhaseFixtures,
  getPlannedLeagueTotalRounds,
  getShortLeagueFormat,
  getShortPhaseTables,
  getShortTournamentChampions,
  parallelRelegatedTeamIds,
  paraguayContinentalMeritOrder,
  resolveLiguillaTieWinner,
  seedParallelHistory,
  type ParallelHistoryState,
} from "@/lib/leagueFormats/shortTournaments";
import { getBoundary } from "@/lib/leagueFormats/playoffFormats";
import { POOL_TEAMS } from "@/lib/leagueFormats/poolClubs";
import { calculatePromotionRelegation } from "@/lib/season/promotionRelegationCore";
import { selectSouthAmericanParticipants } from "@/lib/southAmerica";

function seededGoals(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 4;
}

function playFixtures(
  fixtures: PhaseFixtureLike[],
  salt = "",
): PhaseFixtureLike[] {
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

function simulateShortSeason(
  leagueId: string,
  seasonStartYear = 2026,
  salt = "",
  excludedTeamId: string | null = null,
) {
  const format = getShortLeagueFormat(leagueId)!;
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(leagueId as never, {
    seasonStartYear,
    seed: 12345,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  expect(teamIds).toHaveLength(format.teamCount);
  for (let step = 0; step < 10; step += 1) {
    fixtures = playFixtures(fixtures, salt);
    const next = getNextShortPhaseFixtures(format, fixtures, teamIds, {
      excludedTeamId,
    });
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  fixtures = playFixtures(fixtures, salt);
  return { format, fixtures, teamIds };
}

function simulateEcuador(seasonStartYear = 2026, salt = "") {
  const format = getSplitLeagueFormat("ligaproecuador")!;
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(
    "ligaproecuador" as never,
    { seasonStartYear, seed: 12345 },
  );
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  fixtures = playFixtures(fixtures, salt);
  const next = getNextPhaseFixtures(format, fixtures, teamIds);
  fixtures = playFixtures([...fixtures, ...next], salt);
  return { format, fixtures, teamIds };
}

function ratingOf(leagueId: string, teamId: string): number {
  const team = teamsByLeague(leagueId as never).find((t) => t.id === teamId);
  return team ? (team.att + team.mid + team.def) / 3 : 65;
}

describe("F3 Paraguay: Apertura/Clausura 22+22, acumulativa y promedios", () => {
  it("44 partidos por equipo, dos campeones y acumulativa = suma de torneos", () => {
    const { format, fixtures, teamIds } = simulateShortSeason("paraguayprimera");
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(44);
    for (const teamId of teamIds) {
      const mine = fixtures.filter((f) => f.homeId === teamId || f.awayId === teamId);
      expect(mine).toHaveLength(44);
      expect(mine.filter((f) => f.homeId === teamId)).toHaveLength(22);
      expect(mine.filter((f) => f.phaseId === "apertura")).toHaveLength(22);
      expect(mine.filter((f) => f.phaseId === "clausura")).toHaveLength(22);
    }
    const champions = getShortTournamentChampions(format, fixtures, teamIds);
    expect(champions).toHaveLength(2);
    expect(champions.every((c) => c.complete && c.championId)).toBe(true);
    const apertura = computeTournamentStandings(format, fixtures, teamIds, "apertura");
    const clausura = computeTournamentStandings(format, fixtures, teamIds, "clausura");
    expect(champions[0].championId).toBe(apertura[0].teamId);
    expect(champions[1].championId).toBe(clausura[0].teamId);
    const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
    for (const row of accumulated) {
      const a = apertura.find((r) => r.teamId === row.teamId)!;
      const c = clausura.find((r) => r.teamId === row.teamId)!;
      expect(row.played).toBe(44);
      expect(row.points).toBe(a.points + c.points);
    }
    // Sin playoffs: ningún fixture fuera de las fases regulares.
    expect(fixtures.every((f) => f.phaseId === "apertura" || f.phaseId === "clausura")).toBe(true);
  });

  it("cascada continental: campeones, copa por corrimiento y acumulativa", () => {
    const { format, fixtures, teamIds } = simulateShortSeason("paraguayprimera", 2026, "cascada");
    const champions = getShortTournamentChampions(format, fixtures, teamIds);
    const accumulated = computeAccumulatedStandings(format, fixtures, teamIds).map(
      (r) => r.teamId,
    );
    const order = paraguayContinentalMeritOrder({
      aperturaChampionId: champions[0].championId,
      clausuraChampionId: champions[1].championId,
      cupChampionId: null,
      accumulatedTeamIds: accumulated,
    });
    expect(order[0]).toBe(champions[0].championId);
    expect(order[1]).toBe(champions[1].championId);
    expect(new Set(order).size).toBe(12);
    // Libertadores (3) = dos campeones + mejor acumulativa restante;
    // Sudamericana (2) = siguientes de la acumulativa.
    const rest = accumulated.filter(
      (id) => id !== champions[0].championId && id !== champions[1].championId,
    );
    expect(order.slice(2, 5)).toEqual(rest.slice(0, 3));
    // Con campeón de copa fuera de los campeones, entra tercero (corrimiento).
    const cupChampion = rest[rest.length - 1];
    const withCup = paraguayContinentalMeritOrder({
      aperturaChampionId: champions[0].championId,
      clausuraChampionId: champions[1].championId,
      cupChampionId: cupChampion,
      accumulatedTeamIds: accumulated,
    });
    expect(withCup[2]).toBe(cupChampion);
  });

  it("promedios: siembra por fuerza, ventana de 3 y descenso de los dos peores", () => {
    const { format, fixtures, teamIds } = simulateShortSeason("paraguayprimera", 2026, "prom");
    const seeded = seedParallelHistory(
      format,
      teamIds.map((id) => ({ id, rating: ratingOf("paraguayprimera", id) })),
    );
    for (const teamId of teamIds) {
      expect(seeded.entriesByTeam[teamId]).toHaveLength(2);
      expect(seeded.entriesByTeam[teamId][0].played).toBe(44);
    }
    const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
    const parallel = computeParallelTable(format, seeded, accumulated);
    expect(parallel).toHaveLength(12);
    for (const row of parallel) {
      expect(row.played).toBe(132);
      expect(row.average).toBeCloseTo(row.points / 132, 10);
      expect(row.seasonsCounted).toBe(3);
    }
    const relegated = parallelRelegatedTeamIds(format, parallel);
    expect(relegated).toEqual(parallel.slice(-2).map((r) => r.teamId));
    // Al cerrar la temporada entra en el historial y la ventana desliza.
    const appended = appendSeasonToParallelHistory(format, seeded, 2026, fixtures, teamIds);
    for (const teamId of teamIds) {
      expect(appended.entriesByTeam[teamId]).toHaveLength(3);
      expect(appended.entriesByTeam[teamId].at(-1)?.key).toBe("2026");
    }
    // Idempotente.
    const again = appendSeasonToParallelHistory(format, appended, 2026, fixtures, teamIds);
    expect(again.entriesByTeam[teamIds[0]]).toHaveLength(3);
  });

  it("el descenso por promedios puede diferir del fondo de la acumulativa", () => {
    const format = getShortLeagueFormat("paraguayprimera")!;
    const teamIds = teamsByLeague("paraguayprimera" as never).map((t) => t.id);
    // Historial manual: el último de la acumulativa venía fuerte y se salva;
    // un equipo de mitad de tabla con historial pésimo desciende.
    const { fixtures } = simulateShortSeason("paraguayprimera", 2026, "diff");
    const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
    const bottomAccumulated = accumulated[accumulated.length - 1].teamId;
    const midAccumulated = accumulated[5].teamId;
    const history: ParallelHistoryState = { entriesByTeam: {} };
    for (const teamId of teamIds) {
      const points =
        teamId === bottomAccumulated ? 95 : teamId === midAccumulated ? 20 : 55;
      history.entriesByTeam[teamId] = [
        { key: "seed:1", points, played: 44, seeded: true },
        { key: "seed:2", points, played: 44, seeded: true },
      ];
    }
    const parallel = computeParallelTable(format, history, accumulated);
    const relegated = parallelRelegatedTeamIds(format, parallel);
    expect(relegated).toContain(midAccumulated);
    expect(relegated).not.toContain(bottomAccumulated);
  });
});

describe("F3 Ecuador LigaPro 2026: cortes 6/4/6", () => {
  it("partidos exactos por grupo, puntos arrastrados y posiciones bloqueadas", () => {
    const { format, fixtures, teamIds } = simulateEcuador();
    const regular = computeRegularStandings(format, fixtures, teamIds);
    const final = computeSplitStandings(format, fixtures, teamIds);
    expect(final.map((r) => r.position)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1),
    );
    for (const row of final) {
      const expectedPlayed =
        row.position <= 6 ? 40 : row.position <= 10 ? 36 : 40;
      expect(row.played).toBe(expectedPlayed);
      // Puntos arrastrados íntegros de la fase inicial.
      expect(row.carryPoints).toBe(row.regularPoints);
      expect(row.points).toBeGreaterThanOrEqual(row.regularPoints ?? 0);
      const regularRow = regular.find((r) => r.teamId === row.teamId)!;
      if (row.position <= 6) expect(regularRow.position).toBeLessThanOrEqual(6);
      if (row.position >= 7 && row.position <= 10) {
        expect(regularRow.position).toBeGreaterThanOrEqual(7);
        expect(regularRow.position).toBeLessThanOrEqual(10);
      }
      if (row.position >= 11) expect(regularRow.position).toBeGreaterThanOrEqual(11);
    }
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(40);
    // Grupo Sudamericana: jornadas 31-36 (doble vuelta de 4).
    const sudamericana = fixtures.filter((f) => f.groupId === "sudamericana");
    expect(Math.min(...sudamericana.map((f) => f.matchday))).toBe(31);
    expect(Math.max(...sudamericana.map((f) => f.matchday))).toBe(36);
  });

  it("cupos solo desde la fase final: Lib 1-3 hexagonal, Sud 4-5 + ganador 7-10", () => {
    const { format, fixtures, teamIds } = simulateEcuador(2026, "cupos");
    const final = computeSplitStandings(format, fixtures, teamIds).map((r) => r.teamId);
    const order = ecuadorContinentalMeritOrder({ finalTeamIds: final, cupChampionId: null });
    expect(order.slice(0, 3)).toEqual(final.slice(0, 3)); // Libertadores
    expect(order.slice(3, 6)).toEqual([final[3], final[4], final[6]]); // Sudamericana
    // Copa Ecuador por corrimiento desplaza al 3º a Sudamericana.
    const cupChampion = final[12];
    const withCup = ecuadorContinentalMeritOrder({
      finalTeamIds: final,
      cupChampionId: cupChampion,
    });
    expect(withCup.slice(0, 3)).toEqual([final[0], final[1], cupChampion]);
    expect(withCup.slice(3, 6)).toEqual([final[2], final[3], final[4]]);
  });
});

describe("F3 México Liga MX: 17 fechas + Liguilla y cociente", () => {
  it("17 fechas por torneo, Liguilla doble y dos campeones", () => {
    const { format, fixtures, teamIds } = simulateShortSeason("ligabbvamx");
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(46);
    for (const tournamentId of ["apertura", "clausura"] as const) {
      const regular = fixtures.filter((f) => f.phaseId === tournamentId);
      expect(regular).toHaveLength(153);
      expect(new Set(regular.map((f) => f.matchday)).size).toBe(17);
      const liguilla = fixtures.filter((f) => f.phaseId === `${tournamentId}-liguilla`);
      expect(liguilla).toHaveLength(14); // 4 cuartos + 2 semis + final, ida y vuelta
      expect(liguilla.every((f) => f.countsForStandings === false)).toBe(true);
    }
    const champions = getShortTournamentChampions(format, fixtures, teamIds);
    expect(champions.every((c) => c.complete && c.championId)).toBe(true);
    const counts = teamIds.map(
      (id) => fixtures.filter((f) => f.homeId === id || f.awayId === id).length,
    );
    expect(Math.min(...counts)).toBe(34);
    expect(Math.max(...counts)).toBeLessThanOrEqual(46);
    // Clausura con sedes invertidas respecto al Apertura.
    const apertura = fixtures.filter((f) => f.phaseId === "apertura");
    const clausura = fixtures.filter((f) => f.phaseId === "clausura");
    for (const fixture of clausura) {
      const mirror = apertura.find(
        (f) => f.homeId === fixture.awayId && f.awayId === fixture.homeId,
      );
      expect(mirror).toBeTruthy();
    }
  });

  it("cuartos 1-8/2-7/3-6/4-5, exclusión del último del cociente y resiembra", () => {
    const format = getShortLeagueFormat("ligabbvamx")!;
    let fixtures: PhaseFixtureLike[] = generateLeagueFixtures("ligabbvamx" as never, {
      seasonStartYear: 2026,
      seed: 7,
    });
    const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
    fixtures = playFixtures(fixtures, "q");
    const table = computeTournamentStandings(format, fixtures, teamIds, "apertura");
    const excluded = table[2].teamId; // el 3º es último del cociente: fuera
    const quarters = getNextShortPhaseFixtures(format, fixtures, teamIds, {
      excludedTeamId: excluded,
    });
    expect(quarters).toHaveLength(8);
    const quarterTeams = new Set(quarters.flatMap((f) => [f.homeId, f.awayId]));
    expect(quarterTeams.has(excluded)).toBe(false);
    expect(quarterTeams.has(table[8].teamId)).toBe(true); // entra el 9º
    const seeds = quarters
      .filter((f) => f.leaguePlayoff?.leg === 2)
      .map((f) => [f.leaguePlayoff!.homeSeed, f.leaguePlayoff!.awaySeed])
      .sort((a, b) => a[0] - b[0]);
    expect(seeds).toEqual([
      [1, 9],
      [2, 8],
      [4, 7],
      [5, 6],
    ]);
    // Resiembra: gana siempre el peor semilla en cuartos (resultados forzados)
    // y las semifinales enfrentan mejor contra peor superviviente.
    fixtures = [...fixtures, ...quarters].map((fixture) => {
      if (fixture.phaseId !== "apertura-liguilla" || fixture.result) return fixture;
      const meta = fixture.leaguePlayoff!;
      const homeIsWorse = meta.homeSeed > meta.awaySeed;
      return {
        ...fixture,
        result: homeIsWorse
          ? { homeGoals: 2, awayGoals: 0 }
          : { homeGoals: 0, awayGoals: 2 },
      };
    });
    const semis = getNextShortPhaseFixtures(format, fixtures, teamIds, {
      excludedTeamId: excluded,
    });
    expect(semis).toHaveLength(4);
    const semiSeeds = semis
      .filter((f) => f.leaguePlayoff?.leg === 2)
      .map((f) => [f.leaguePlayoff!.homeSeed, f.leaguePlayoff!.awaySeed])
      .sort((a, b) => a[0] - b[0]);
    // Supervivientes 9, 8, 7, 6: semis 6-9 y 7-8 (mejor contra peor).
    expect(semiSeeds).toEqual([
      [6, 9],
      [7, 8],
    ]);
  });

  it("empate global: avanza el mejor salvo en la final (penaltis)", () => {
    const tie = (
      stage: "quarterfinal" | "final",
      penalties?: { homeGoals: number; awayGoals: number },
    ): PhaseFixtureLike[] => [
      {
        id: "mx-r18-a-b",
        matchday: 18,
        homeId: "peor",
        awayId: "mejor",
        result: { homeGoals: 1, awayGoals: 0 },
        phaseId: "apertura-liguilla",
        leaguePlayoff: {
          kind: "liguilla",
          stage,
          tieId: "t",
          leg: 1,
          homeSeed: 8,
          awaySeed: 1,
          tiebreak: stage === "final" ? "penalties" : "advantage",
          tournamentId: "apertura",
        },
      },
      {
        id: "mx-r19-b-a",
        matchday: 19,
        homeId: "mejor",
        awayId: "peor",
        result: { homeGoals: 1, awayGoals: 0, penalties: penalties ?? null },
        phaseId: "apertura-liguilla",
        leaguePlayoff: {
          kind: "liguilla",
          stage,
          tieId: "t",
          leg: 2,
          homeSeed: 1,
          awaySeed: 8,
          tiebreak: stage === "final" ? "penalties" : "advantage",
          tournamentId: "apertura",
        },
      },
    ];
    expect(resolveLiguillaTieWinner(tie("quarterfinal"))).toBe("mejor");
    expect(
      resolveLiguillaTieWinner(tie("final", { homeGoals: 3, awayGoals: 5 })),
    ).toBe("peor");
  });

  it("cociente de 6 torneos: siembra, multas y exclusión del último", () => {
    const { format, fixtures, teamIds } = simulateShortSeason("ligabbvamx", 2026, "coc");
    const seeded = seedParallelHistory(
      format,
      teamIds.map((id) => ({ id, rating: ratingOf("ligabbvamx", id) })),
    );
    for (const teamId of teamIds) {
      expect(seeded.entriesByTeam[teamId]).toHaveLength(5);
      expect(seeded.entriesByTeam[teamId][0].played).toBe(17);
    }
    const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
    const parallel = computeParallelTable(format, seeded, accumulated);
    const sanctions = getCocienteSanctions(parallel);
    expect(sanctions).toHaveLength(3);
    expect(sanctions.map((s) => s.fine)).toEqual([1_000_000, 1_500_000, 2_500_000]);
    expect(sanctions[2].excludedFromLiguilla).toBe(true);
    expect(sanctions[2].teamId).toBe(parallel[parallel.length - 1].teamId);
    // Cierre de temporada: entran Apertura y Clausura como entradas propias.
    const appended = appendSeasonToParallelHistory(format, seeded, 2026, fixtures, teamIds);
    for (const teamId of teamIds) {
      const keys = appended.entriesByTeam[teamId].map((e) => e.key);
      expect(keys).toContain("2026:apertura");
      expect(keys).toContain("2026:clausura");
      expect(appended.entriesByTeam[teamId].length).toBeLessThanOrEqual(6);
    }
  });
});

describe("F3 integración: fechas, rollover 5 temporadas y save antiguo", () => {
  it("ensure genera fases con fechas ago-may sin solapar y descanso mínimo", () => {
    for (const leagueId of ["paraguayprimera", "ligabbvamx", "ligaproecuador"]) {
      const raw = generateLeagueFixtures(leagueId as never, {
        seasonStartYear: 2026,
        seed: 99,
      });
      const dates = assignFixtureDates(raw, getLeagueProtectedDates(leagueId as never, 2026), {
        seasonStartYear: 2026,
        seed: 99,
        plannedTotalRounds: getPlannedLeagueTotalRounds(leagueId),
      });
      const save = {
        fixtures: {
          [leagueId]: raw.map((f) => ({ ...f, date: dates.get(f.id) })) as Fixture[],
        },
        standings: { [leagueId]: [] },
        cupChampion: { [leagueId]: null },
        season: "2026/27",
        calendarSeed: 99,
        leagueParallelTables: {},
      };
      for (let step = 0; step < 10; step += 1) {
        save.fixtures[leagueId] = playFixtures(
          save.fixtures[leagueId],
          String(step),
        ) as Fixture[];
        if (ensureLeaguePhaseFixtures(save as never, leagueId).length === 0) break;
      }
      const all = save.fixtures[leagueId];
      expect(all.every((f) => f.result && f.date)).toBe(true);
      const allDates = all.map((f) => f.date!).sort();
      expect(allDates[0] >= "2026-08-01").toBe(true);
      expect(allDates.at(-1)! <= "2027-05-31").toBe(true);
      const byTeam = new Map<string, string[]>();
      for (const fixture of all) {
        for (const teamId of [fixture.homeId, fixture.awayId]) {
          byTeam.set(teamId, [...(byTeam.get(teamId) ?? []), fixture.date!]);
        }
      }
      for (const teamDates of byTeam.values()) {
        const ordered = teamDates.sort();
        for (let i = 1; i < ordered.length; i += 1) {
          const rest =
            (Date.parse(ordered[i]) - Date.parse(ordered[i - 1])) / 86_400_000;
          expect(rest).toBeGreaterThanOrEqual(3);
        }
      }
      if (leagueId !== "ligaproecuador") {
        const aperturaDates = all
          .filter((f) => f.phaseId === "apertura")
          .map((f) => f.date!)
          .sort();
        const clausuraDates = all
          .filter((f) => f.phaseId === "clausura")
          .map((f) => f.date!)
          .sort();
        // Apertura ago-dic (con derrame a primeros de enero) y Clausura ene-may.
        expect(aperturaDates.at(-1)! <= "2027-01-15").toBe(true);
        expect(clausuraDates[0] >= "2026-12-15").toBe(true);
        expect(
          Object.keys(
            (save.leagueParallelTables as Record<string, ParallelHistoryState>)[
              leagueId
            ].entriesByTeam,
          ).length,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("rollover de formato: 5 temporadas de las tres ligas sin duplicados", () => {
    for (let year = 2026; year <= 2030; year += 1) {
      const paraguay = simulateShortSeason("paraguayprimera", year, `y${year}`);
      expect(new Set(paraguay.fixtures.map((f) => f.id)).size).toBe(
        paraguay.fixtures.length,
      );
      expect(
        getShortTournamentChampions(
          paraguay.format,
          paraguay.fixtures,
          paraguay.teamIds,
        ).every((c) => c.championId),
      ).toBe(true);
      const mexico = simulateShortSeason("ligabbvamx", year, `y${year}`);
      expect(new Set(mexico.fixtures.map((f) => f.id)).size).toBe(mexico.fixtures.length);
      expect(
        getShortTournamentChampions(mexico.format, mexico.fixtures, mexico.teamIds).every(
          (c) => c.championId,
        ),
      ).toBe(true);
      const ecuador = simulateEcuador(year, `y${year}`);
      const final = computeSplitStandings(ecuador.format, ecuador.fixtures, ecuador.teamIds);
      expect(final).toHaveLength(16);
      expect(final[0].position).toBe(1);
    }
  });

  it("rotación de pool Paraguay/Ecuador a 5 temporadas: tamaños constantes", () => {
    for (const leagueId of ["paraguayprimera", "ligaproecuador"]) {
      const boundary = getBoundary(`${leagueId}-pool`)!;
      const leagueTeams = teamsByLeague(leagueId as never).map((t) => ({
        id: t.id,
        name: t.name,
        leagueId,
        att: t.att,
        mid: t.mid,
        def: t.def,
      }));
      const poolTeams = POOL_TEAMS.filter((t) => t.league === `pool-${leagueId}`).map(
        (t) => ({ id: t.id, name: t.name, leagueId: t.league, att: t.att, mid: t.mid, def: t.def }),
      );
      expect(poolTeams.length).toBeGreaterThanOrEqual(8);
      let teams = [...leagueTeams, ...poolTeams];
      const seenInTop = new Set<string>();
      for (let year = 2026; year <= 2030; year += 1) {
        const topIds = teams.filter((t) => t.leagueId === leagueId).map((t) => t.id);
        topIds.forEach((id) => seenInTop.add(id));
        const standings = {
          [leagueId]: topIds.map((teamId, index) => ({
            teamId,
            position: index + 1,
            played: 40,
            points: 100 - index * 3,
            gd: 20 - index,
            gf: 50,
            won: 10,
          })),
        };
        const result = calculatePromotionRelegation({
          seasonStartYear: year,
          seed: 4242,
          teams,
          standings,
          boundaries: [boundary],
          relegationOverrides:
            leagueId === "paraguayprimera"
              ? { [boundary.id]: [topIds[3], topIds[7]] }
              : undefined,
        });
        const relegated = result.movements.filter((m) => m.fromLeague === leagueId);
        const promoted = result.movements.filter((m) => m.toLeague === leagueId);
        expect(relegated).toHaveLength(2);
        expect(promoted).toHaveLength(2);
        if (leagueId === "paraguayprimera") {
          expect(relegated.map((m) => m.teamId).sort()).toEqual(
            [topIds[3], topIds[7]].sort(),
          );
        } else {
          expect(relegated.map((m) => m.teamId).sort()).toEqual(
            [topIds[topIds.length - 1], topIds[topIds.length - 2]].sort(),
          );
        }
        const movementByTeam = new Map(result.movements.map((m) => [m.teamId, m.toLeague]));
        teams = teams.map((team) => ({
          ...team,
          leagueId: movementByTeam.get(team.id) ?? team.leagueId,
        }));
        expect(teams.filter((t) => t.leagueId === leagueId)).toHaveLength(
          leagueTeams.length,
        );
        expect(teams.filter((t) => t.leagueId === `pool-${leagueId}`)).toHaveLength(
          poolTeams.length,
        );
        expect(new Set(teams.map((t) => t.id)).size).toBe(teams.length);
      }
      // Rotación real: algún club pool llegó a la máxima categoría.
      expect([...seenInTop].some((id) => id.startsWith("pool-"))).toBe(true);
    }
  });

  it("save antiguo sin metadatos F3 conserva formato y estrena al rollover", () => {
    for (const leagueId of ["paraguayprimera", "ligabbvamx"]) {
      const format = getShortLeagueFormat(leagueId)!;
      const legacy = generateLeagueFixtures(leagueId as never, { seed: 7 }).map(
        ({ phaseId, phaseLabel, groupId, groupLabel, countsForStandings, ...rest }) =>
          rest,
      ) as PhaseFixtureLike[];
      const teamIds = [...new Set(legacy.flatMap((f) => [f.homeId, f.awayId]))];
      expect(
        getNextShortPhaseFixtures(format, playFixtures(legacy), teamIds),
      ).toEqual([]);
      // El calendario del rollover ya nace con Apertura.
      const fresh = generateLeagueFixtures(leagueId as never, {
        seasonStartYear: 2027,
        seed: 7,
      });
      expect(fresh.every((f) => f.phaseId === "apertura")).toBe(true);
    }
    const ecuadorLegacy = generateLeagueFixtures("ligaproecuador" as never, {
      seed: 7,
    }).map(
      ({ phaseId, phaseLabel, groupId, groupLabel, countsForStandings, ...rest }) =>
        rest,
    ) as PhaseFixtureLike[];
    const ecuadorFormat = getSplitLeagueFormat("ligaproecuador")!;
    const ecuadorTeamIds = [
      ...new Set(ecuadorLegacy.flatMap((f) => [f.homeId, f.awayId])),
    ];
    expect(
      getNextPhaseFixtures(ecuadorFormat, playFixtures(ecuadorLegacy), ecuadorTeamIds),
    ).toEqual([]);
  });

  it("pestañas de clasificación: Apertura, Clausura, Acumulada y paralela", () => {
    for (const leagueId of ["paraguayprimera", "ligabbvamx"]) {
      const { format, fixtures, teamIds } = simulateShortSeason(leagueId, 2026, "tabs");
      const history = seedParallelHistory(
        format,
        teamIds.map((id) => ({ id, rating: ratingOf(leagueId, id) })),
      );
      const tables = getShortPhaseTables(format, fixtures, teamIds, history);
      expect(tables.map((t) => t.label)).toEqual([
        "Apertura",
        "Clausura",
        "Acumulada",
        format.parallelTable.label,
      ]);
      expect(tables[0].championId).toBeTruthy();
      expect(tables[3].rows[0].average).toBeGreaterThan(0);
    }
  });

  it("plazas sudamericanas desde cascada F3 en selectSouthAmericanParticipants", () => {
    const paraguay = simulateShortSeason("paraguayprimera", 2026, "sa");
    const ecuador = simulateEcuador(2026, "sa");
    const champions = getShortTournamentChampions(
      paraguay.format,
      paraguay.fixtures,
      paraguay.teamIds,
    );
    const ecuadorFinal = computeSplitStandings(
      ecuador.format,
      ecuador.fixtures,
      ecuador.teamIds,
    );
    const save = {
      standings: {
        paraguayprimera: computeAccumulatedStandings(
          paraguay.format,
          paraguay.fixtures,
          paraguay.teamIds,
        ),
        ligaproecuador: ecuadorFinal,
      },
      fixtures: {
        paraguayprimera: paraguay.fixtures,
        ligaproecuador: ecuador.fixtures,
      },
      cupChampion: {},
      teamLeagueOverrides: {},
    };
    const { libertadores, sudamericana } = selectSouthAmericanParticipants(
      save as never,
      2027,
    );
    expect(libertadores).toHaveLength(32);
    expect(sudamericana).toHaveLength(32);
    expect(libertadores).toContain(champions[0].championId);
    expect(libertadores).toContain(champions[1].championId);
    expect(libertadores).toContain(ecuadorFinal[0].teamId);
    expect(libertadores).toContain(ecuadorFinal[2].teamId);
    // Ganador del grupo Sudamericana ecuatoriano (7º) va a Sudamericana.
    expect(sudamericana).toContain(ecuadorFinal[6].teamId);
    expect(libertadores).not.toContain(ecuadorFinal[6].teamId);
  });
});
