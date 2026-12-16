/**
 * Bloque F4: Argentina (zonas 15 + playoffs + triple campeón + descenso
 * promedios/anual), Colombia (20 fechas + cuadrangulares con punto
 * invisible + reclasificación) y Uruguay (Apertura/Intermedio/Clausura,
 * anual 37 y finales con casos especiales). Promedios persistentes,
 * rollover 5 temporadas con rotación de pool y save antiguo.
 */
import { describe, expect, it } from "vitest";
import { generateLeagueFixtures, type Fixture } from "@/lib/season";
import { teamsByLeague } from "@/data/teams";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { ensureLeaguePhaseFixtures } from "@/lib/leagueFormats/ensurePhases";
import type { PhaseFixtureLike } from "@/lib/leagueFormats/splitFormats";
import {
  appendSeasonToParallelHistory,
  argentinaRelegatedTeamIds,
  assignArgentinaZones,
  computeAccumulatedStandings,
  computeArgentinaZoneStandings,
  computeCuadrangularStandings,
  computeParallelCurrentRows,
  computeParallelTable,
  computeReclassificationStandings,
  getNextShortPhaseFixtures,
  getPlannedLeagueTotalRounds,
  getShortLeagueFormat,
  getShortPhaseTables,
  getShortTournamentChampions,
  isShortSeasonComplete,
  parallelRelegatedTeamIds,
  seedParallelHistory,
  uruguayChampionAndRunnerUp,
  type ParallelHistoryState,
} from "@/lib/leagueFormats/shortTournaments";
import { getBoundary } from "@/lib/leagueFormats/playoffFormats";
import { POOL_TEAMS } from "@/lib/leagueFormats/poolClubs";
import { calculatePromotionRelegation } from "@/lib/season/promotionRelegationCore";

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
  override?: (fixture: PhaseFixtureLike) => { homeGoals: number; awayGoals: number } | null,
): PhaseFixtureLike[] {
  return fixtures.map((fixture) => {
    if (fixture.result) return fixture;
    const forced = override?.(fixture);
    return {
      ...fixture,
      result: forced ?? {
        homeGoals: seededGoals(`${salt}|${fixture.id}|h`),
        awayGoals: seededGoals(`${salt}|${fixture.id}|a`),
      },
    };
  });
}

function simulateSeason(
  leagueId: string,
  seasonStartYear = 2026,
  salt = "",
  teamLeagueOverrides?: Record<string, string>,
  override?: (fixture: PhaseFixtureLike) => { homeGoals: number; awayGoals: number } | null,
) {
  const format = getShortLeagueFormat(leagueId)!;
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures(leagueId as never, {
    seasonStartYear,
    seed: 777,
    teamLeagueOverrides: teamLeagueOverrides as never,
  });
  const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
  for (let step = 0; step < 20; step += 1) {
    fixtures = playFixtures(fixtures, salt, override);
    const next = getNextShortPhaseFixtures(format, fixtures, teamIds);
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  fixtures = playFixtures(fixtures, salt, override);
  return { format, fixtures, teamIds };
}

function ratingOf(leagueId: string, teamId: string): number {
  const team = teamsByLeague(leagueId as never).find((t) => t.id === teamId);
  return team ? (team.att + team.mid + team.def) / 3 : 65;
}

describe("F4 Argentina: zonas, playoffs y triple campeón", () => {
  it("Apertura: 16 partidos por equipo, 14 de zona + clásico + interzonal, 8 localías", () => {
    const fixtures = generateLeagueFixtures("lpf" as never, { seed: 1 });
    expect(fixtures).toHaveLength(240);
    const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
    expect(teamIds).toHaveLength(30);
    const { zoneA, zoneB, pairs } = assignArgentinaZones(teamIds);
    expect(zoneA).toHaveLength(15);
    expect(zoneB).toHaveLength(15);
    for (const teamId of teamIds) {
      const mine = fixtures.filter((f) => f.homeId === teamId || f.awayId === teamId);
      expect(mine).toHaveLength(16);
      expect(mine.filter((f) => f.homeId === teamId)).toHaveLength(8);
      expect(mine.filter((f) => f.groupId?.startsWith("zona"))).toHaveLength(14);
      expect(mine.filter((f) => f.groupId === "interzonal")).toHaveLength(2);
    }
    const clasicos = fixtures.filter((f) => f.matchday === 8);
    expect(clasicos).toHaveLength(15);
    for (const [a, b] of pairs) {
      expect(
        clasicos.some(
          (f) => (f.homeId === a && f.awayId === b) || (f.homeId === b && f.awayId === a),
        ),
      ).toBe(true);
    }
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(16);
  });

  it("temporada completa: playoffs top-8 por zona y triple campeón", () => {
    const { format, fixtures, teamIds } = simulateSeason("lpf", 2026, "arg");
    expect(isShortSeasonComplete(format, fixtures, teamIds)).toBe(true);
    const champions = getShortTournamentChampions(format, fixtures, teamIds);
    expect(champions.map((c) => c.tournamentId)).toEqual(["apertura", "clausura", "anual"]);
    expect(champions.every((c) => c.championId)).toBe(true);
    for (const tournamentId of ["apertura", "clausura"] as const) {
      const playoffs = fixtures.filter((f) => f.phaseId === `${tournamentId}-playoffs`);
      expect(playoffs).toHaveLength(15);
      expect(playoffs.filter((f) => f.leaguePlayoff?.stage === "round16")).toHaveLength(8);
      const zoneA = computeArgentinaZoneStandings(format, fixtures, tournamentId, "a");
      const zoneB = computeArgentinaZoneStandings(format, fixtures, tournamentId, "b");
      expect(zoneA).toHaveLength(15);
      expect(zoneA.every((row) => row.played === 16)).toBe(true);
      const qualified = new Set(
        playoffs
          .filter((f) => f.leaguePlayoff?.stage === "round16")
          .flatMap((f) => [f.homeId, f.awayId]),
      );
      expect(qualified.size).toBe(16);
      for (const row of [...zoneA.slice(0, 8), ...zoneB.slice(0, 8)]) {
        expect(qualified.has(row.teamId)).toBe(true);
      }
    }
    const annual = computeAccumulatedStandings(format, fixtures, teamIds);
    expect(annual.every((row) => row.played === 32)).toBe(true);
    expect(annual[0].teamId).toBe(champions[2].championId);
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(40);
  });

  it("descenso: último de promedios + último de anual; si coinciden, anteúltimo anual", () => {
    const row = (teamId: string, position: number) => ({
      teamId,
      position,
      played: 32,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: 0,
    });
    const annual = [row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
    const parallel = [row("b", 1), row("a", 2), row("d", 3), row("c", 4)];
    expect(argentinaRelegatedTeamIds(annual, parallel).sort()).toEqual(["c", "d"]);
    const parallelSame = [row("a", 1), row("b", 2), row("c", 3), row("d", 4)];
    expect(argentinaRelegatedTeamIds(annual, parallelSame).sort()).toEqual(["c", "d"]);
  });
});

describe("F4 Colombia: cuadrangulares, punto invisible y reclasificación", () => {
  it("Apertura: 20 fechas con clásicos en la 10 y 10 localías", () => {
    const fixtures = generateLeagueFixtures("ligabetplay" as never, { seed: 2 });
    expect(fixtures).toHaveLength(200);
    const teamIds = [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
    for (const teamId of teamIds) {
      const mine = fixtures.filter((f) => f.homeId === teamId || f.awayId === teamId);
      expect(mine).toHaveLength(20);
      expect(mine.filter((f) => f.homeId === teamId)).toHaveLength(10);
    }
    expect(fixtures.filter((f) => f.matchday === 10)).toHaveLength(10);
    expect(fixtures.filter((f) => f.matchday === 10 && f.groupId === "clasicos")).toHaveLength(10);
  });

  it("punto invisible: el cabeza gana el empate a puntos pese a peor DG", () => {
    const format = getShortLeagueFormat("ligabetplay")!;
    const mk = (
      homeId: string,
      awayId: string,
      homeGoals: number,
      awayGoals: number,
      homeSeed: number,
      awaySeed: number,
    ): PhaseFixtureLike => ({
      id: `${homeId}-${awayId}`,
      matchday: 21,
      homeId,
      awayId,
      phaseId: "apertura-cuadrangular",
      groupId: "cuadrangular-a",
      countsForStandings: false,
      result: { homeGoals, awayGoals },
      leaguePlayoff: {
        kind: "short-playoff",
        stage: "quarterfinal",
        tieId: `${homeId}-${awayId}`,
        leg: 1,
        homeSeed,
        awaySeed,
        tournamentId: "apertura",
      },
    });
    // Cabeza (semilla 1) y rival (semilla 4) empatan a 3 puntos; el rival
    // tiene mucha mejor diferencia de gol.
    const fixtures = [
      mk("head", "rival", 1, 0, 1, 4),
      mk("rival", "third", 5, 0, 4, 5),
      mk("third", "head", 2, 0, 5, 1),
      mk("head", "fourth", 0, 0, 1, 8),
      mk("rival", "fourth", 0, 0, 4, 8),
      mk("third", "fourth", 0, 0, 5, 8),
    ];
    const table = computeCuadrangularStandings(format, fixtures, "apertura", "a");
    expect(table[0].teamId).toBe("head");
    expect(table[0].points).toBe(table[1].points);
    expect(table[1].gd).toBeGreaterThan(table[0].gd);
  });

  it("temporada completa: dos campeones y reclasificación sumando cuadrangulares", () => {
    const { format, fixtures, teamIds } = simulateSeason("ligabetplay", 2026, "col");
    expect(isShortSeasonComplete(format, fixtures, teamIds)).toBe(true);
    const champions = getShortTournamentChampions(format, fixtures, teamIds);
    expect(champions).toHaveLength(2);
    expect(champions.every((c) => c.championId)).toBe(true);
    const regular = computeAccumulatedStandings(format, fixtures, teamIds);
    expect(regular.every((row) => row.played === 40)).toBe(true);
    const reclassification = computeReclassificationStandings(format, fixtures, teamIds);
    // Un finalista suma regular (40) + cuadrangulares (12) + finales (2-4).
    expect(Math.max(...reclassification.map((row) => row.played))).toBeGreaterThanOrEqual(54);
    expect(reclassification.reduce((sum, row) => sum + row.points, 0)).toBeGreaterThan(
      regular.reduce((sum, row) => sum + row.points, 0),
    );
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(56);
  });
});

describe("F4 Uruguay: Intermedio, anual 37 y finales", () => {
  it("temporada completa: anual de 37 y cuatro títulos", () => {
    const { format, fixtures, teamIds } = simulateSeason("uruguayprimera", 2026, "uru");
    expect(isShortSeasonComplete(format, fixtures, teamIds)).toBe(true);
    const annual = computeAccumulatedStandings(format, fixtures, teamIds);
    expect(annual.every((row) => row.played === 37)).toBe(true);
    const champions = getShortTournamentChampions(format, fixtures, teamIds);
    expect(champions.map((c) => c.tournamentId)).toEqual([
      "apertura",
      "intermedio",
      "clausura",
      "uruguayo",
    ]);
    expect(champions.every((c) => c.championId)).toBe(true);
    const intermedio = fixtures.filter((f) => f.phaseId === "intermedio");
    expect(intermedio).toHaveLength(56);
    expect(fixtures.filter((f) => f.phaseId === "intermedio-final")).toHaveLength(1);
  });

  it("caso automático: mismo campeón Apertura/Clausura/Anual sin finales", () => {
    const teamIds = teamsByLeague("uruguayprimera" as never).map((t) => t.id);
    const king = teamIds[0];
    const { format, fixtures } = simulateSeason("uruguayprimera", 2026, "auto", undefined, (f) => {
      if (f.homeId === king) return { homeGoals: 3, awayGoals: 0 };
      if (f.awayId === king) return { homeGoals: 0, awayGoals: 3 };
      return { homeGoals: 1, awayGoals: 1 };
    });
    expect(fixtures.some((f) => f.phaseId === "uruguayo-semifinal")).toBe(false);
    expect(fixtures.some((f) => f.phaseId === "uruguayo-final")).toBe(false);
    const { championId, complete } = uruguayChampionAndRunnerUp(format, fixtures, teamIds);
    expect(complete).toBe(true);
    expect(championId).toBe(king);
    expect(isShortSeasonComplete(format, fixtures, teamIds)).toBe(true);
  });

  it("líder anual que gana la semifinal es campeón sin final", () => {
    const teamIds = teamsByLeague("uruguayprimera" as never).map((t) => t.id);
    const [king, rival] = teamIds;
    const { format, fixtures } = simulateSeason("uruguayprimera", 2026, "semi", undefined, (f) => {
      // Apertura e Intermedio para king; Clausura para rival pero king suma
      // suficiente para liderar la anual; semifinal para king.
      if (f.phaseId === "clausura" && (f.homeId === rival || f.awayId === rival)) {
        return f.homeId === rival ? { homeGoals: 3, awayGoals: 0 } : { homeGoals: 0, awayGoals: 3 };
      }
      if (f.homeId === king) return { homeGoals: 3, awayGoals: 0 };
      if (f.awayId === king) return { homeGoals: 0, awayGoals: 3 };
      return { homeGoals: 1, awayGoals: 1 };
    });
    const annual = computeAccumulatedStandings(format, fixtures, teamIds);
    expect(annual[0].teamId).toBe(king);
    expect(fixtures.some((f) => f.phaseId === "uruguayo-semifinal")).toBe(true);
    expect(fixtures.some((f) => f.phaseId === "uruguayo-final")).toBe(false);
    const { championId, runnerUpId } = uruguayChampionAndRunnerUp(format, fixtures, teamIds);
    expect(championId).toBe(king);
    expect(runnerUpId).toBe(rival);
  });
});

describe("F4 promedios persistentes y rollover", () => {
  it("promedios correctos a 3 temporadas y ascendido desde cero", () => {
    for (const leagueId of ["lpf", "ligabetplay", "uruguayprimera"]) {
      const format = getShortLeagueFormat(leagueId)!;
      const first = simulateSeason(leagueId, 2026, "p1");
      let history: ParallelHistoryState = seedParallelHistory(
        format,
        first.teamIds.map((id) => ({ id, rating: ratingOf(leagueId, id) })),
      );
      // Siembra: ventana-1 entradas por club.
      for (const id of first.teamIds) {
        expect(history.entriesByTeam[id]).toHaveLength(format.parallelTable.window - 1);
      }
      for (let year = 2026; year <= 2028; year += 1) {
        const season = simulateSeason(leagueId, year, `p${year}`);
        const current = computeParallelCurrentRows(format, season.fixtures, season.teamIds);
        const parallel = computeParallelTable(format, history, current);
        for (const row of parallel) {
          const entries = (history.entriesByTeam[row.teamId] ?? []).slice(
            -(format.parallelTable.window - 1),
          );
          const currentRow = current.find((r) => r.teamId === row.teamId)!;
          const expectedPoints = entries.reduce((sum, e) => sum + e.points, 0) + currentRow.points;
          const expectedPlayed = entries.reduce((sum, e) => sum + e.played, 0) + currentRow.played;
          expect(row.points).toBe(expectedPoints);
          expect(row.played).toBe(expectedPlayed);
          expect(row.average).toBeCloseTo(expectedPoints / expectedPlayed, 10);
        }
        history = appendSeasonToParallelHistory(
          format,
          history,
          year,
          season.fixtures,
          season.teamIds,
        );
      }
      // Tras 3 temporadas el historial ya es todo real (sin siembra).
      for (const id of first.teamIds) {
        const entries = history.entriesByTeam[id];
        expect(entries.length).toBeLessThanOrEqual(format.parallelTable.window);
        if (format.parallelTable.window === 3) {
          expect(entries.every((e) => !e.seeded)).toBe(true);
        }
      }
      // Ascendido nuevo con historial existente: no se siembra.
      const withNewcomer = seedParallelHistory(
        format,
        [{ id: "pool-newcomer", rating: 65 }],
        history,
      );
      expect(withNewcomer.entriesByTeam["pool-newcomer"]).toBeUndefined();
    }
  });

  it("rollover 5 temporadas con rotación de pool y tamaños constantes", () => {
    for (const leagueId of ["lpf", "ligabetplay", "uruguayprimera"]) {
      const format = getShortLeagueFormat(leagueId)!;
      const boundary = getBoundary(`${leagueId}-pool`)!;
      const leagueTeams = teamsByLeague(leagueId as never).map((t) => ({
        id: t.id,
        name: t.name,
        leagueId,
        att: t.att,
        mid: t.mid,
        def: t.def,
      }));
      const poolTeams = POOL_TEAMS.filter((t) => t.league === `pool-${leagueId}`).map((t) => ({
        id: t.id,
        name: t.name,
        leagueId: t.league,
        att: t.att,
        mid: t.mid,
        def: t.def,
      }));
      expect(poolTeams).toHaveLength(10);
      let teams = [...leagueTeams, ...poolTeams];
      let history: ParallelHistoryState | undefined;
      const seenInTop = new Set<string>();
      for (let year = 2026; year <= 2030; year += 1) {
        const topIds = teams.filter((t) => t.leagueId === leagueId).map((t) => t.id);
        topIds.forEach((id) => seenInTop.add(id));
        expect(topIds).toHaveLength(format.teamCount);
        expect(new Set(topIds).size).toBe(format.teamCount);
        const overrides: Record<string, string> = {};
        for (const team of teams) {
          const base = [...leagueTeams, ...poolTeams].find((t) => t.id === team.id)!;
          if (team.leagueId !== base.leagueId) overrides[team.id] = team.leagueId;
        }
        const season = simulateSeason(leagueId, year, `r${year}`, overrides);
        expect(new Set(season.teamIds)).toEqual(new Set(topIds));
        expect(isShortSeasonComplete(format, season.fixtures, season.teamIds)).toBe(true);
        history = seedParallelHistory(
          format,
          topIds.map((id) => ({ id, rating: ratingOf(leagueId, id) })),
          history,
        );
        const parallel = computeParallelTable(
          format,
          history,
          computeParallelCurrentRows(format, season.fixtures, season.teamIds),
        );
        const relegated =
          format.kind === "argentina"
            ? argentinaRelegatedTeamIds(
                computeAccumulatedStandings(format, season.fixtures, season.teamIds),
                parallel,
              )
            : parallelRelegatedTeamIds(format, parallel);
        expect(relegated).toHaveLength(boundary.directDown);
        const standings = {
          [leagueId]: computeAccumulatedStandings(format, season.fixtures, season.teamIds).map(
            (row) => ({ ...row }),
          ),
        };
        const result = calculatePromotionRelegation({
          seasonStartYear: year,
          seed: 4242,
          teams,
          standings,
          boundaries: [boundary],
          relegationOverrides: { [boundary.id]: relegated },
        });
        const down = result.movements.filter((m) => m.fromLeague === leagueId);
        const up = result.movements.filter((m) => m.toLeague === leagueId);
        expect(down.map((m) => m.teamId).sort()).toEqual([...relegated].sort());
        expect(up).toHaveLength(boundary.directUp);
        history = appendSeasonToParallelHistory(
          format,
          history,
          year,
          season.fixtures,
          season.teamIds,
        );
        const movementByTeam = new Map(result.movements.map((m) => [m.teamId, m.toLeague]));
        teams = teams.map((team) => ({
          ...team,
          leagueId: movementByTeam.get(team.id) ?? team.leagueId,
        }));
        expect(teams.filter((t) => t.leagueId === leagueId)).toHaveLength(format.teamCount);
        expect(teams.filter((t) => t.leagueId === `pool-${leagueId}`)).toHaveLength(10);
        expect(new Set(teams.map((t) => t.id)).size).toBe(teams.length);
      }
      expect([...seenInTop].some((id) => id.startsWith("pool-"))).toBe(true);
    }
  });

  it("fechas ago-may sin solapar continentales/copas y descanso mínimo", () => {
    for (const leagueId of ["lpf", "ligabetplay", "uruguayprimera"]) {
      const raw = generateLeagueFixtures(leagueId as never, {
        seasonStartYear: 2026,
        seed: 99,
      });
      const protectedDates = getLeagueProtectedDates(leagueId as never, 2026);
      const dates = assignFixtureDates(raw, protectedDates, {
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
      for (let step = 0; step < 16; step += 1) {
        save.fixtures[leagueId] = playFixtures(save.fixtures[leagueId], String(step)) as Fixture[];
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
          expect(protectedDates.get(teamId)?.has(fixture.date!)).toBeFalsy();
        }
      }
      for (const teamDates of byTeam.values()) {
        const ordered = teamDates.sort();
        for (let i = 1; i < ordered.length; i += 1) {
          const rest = (Date.parse(ordered[i]) - Date.parse(ordered[i - 1])) / 86_400_000;
          expect(rest).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("save antiguo sin metadatos conserva formato y estrena al rollover", () => {
    for (const leagueId of ["lpf", "ligabetplay", "uruguayprimera"]) {
      const format = getShortLeagueFormat(leagueId)!;
      const legacy = generateLeagueFixtures(leagueId as never, { seed: 7 }).map(
        ({ phaseId, phaseLabel, groupId, groupLabel, countsForStandings, ...rest }) => rest,
      ) as PhaseFixtureLike[];
      const teamIds = [...new Set(legacy.flatMap((f) => [f.homeId, f.awayId]))];
      expect(getNextShortPhaseFixtures(format, playFixtures(legacy), teamIds)).toEqual([]);
      const fresh = generateLeagueFixtures(leagueId as never, {
        seasonStartYear: 2027,
        seed: 7,
      });
      expect(fresh.every((f) => f.phaseId === "apertura")).toBe(true);
    }
  });

  it("pestañas: zonas/anual/promedios, cuadrangulares y grupos Intermedio", () => {
    const arg = simulateSeason("lpf", 2026, "tabs");
    const argTables = getShortPhaseTables(arg.format, arg.fixtures, arg.teamIds, null);
    expect(argTables.map((t) => t.label)).toEqual([
      "Apertura · Zona A",
      "Apertura · Zona B",
      "Clausura · Zona A",
      "Clausura · Zona B",
      "Tabla Anual",
      "Promedios",
    ]);
    const col = simulateSeason("ligabetplay", 2026, "tabs");
    const colTables = getShortPhaseTables(col.format, col.fixtures, col.teamIds, null);
    expect(colTables.map((t) => t.label)).toContain("Cuadrangular A Apertura");
    expect(colTables.map((t) => t.label)).toContain("Reclasificación");
    expect(colTables.map((t) => t.label)).toContain("Promedios");
    const uru = simulateSeason("uruguayprimera", 2026, "tabs");
    const uruTables = getShortPhaseTables(uru.format, uru.fixtures, uru.teamIds, null);
    expect(uruTables.map((t) => t.label)).toEqual([
      "Apertura",
      "Intermedio A",
      "Intermedio B",
      "Clausura",
      "Tabla Anual",
      "Promedios",
    ]);
  });
});
