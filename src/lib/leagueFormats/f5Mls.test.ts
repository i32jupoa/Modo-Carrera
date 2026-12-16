/**
 * Bloque F5: MLS formato 2025 (conferencias Este/Oeste 15+15, regular de
 * 34 partidos, Supporters' Shield, playoffs top-9 con Wild Card y primera
 * ronda al mejor de 3, semifinales/finales de conferencia y MLS Cup).
 * Sin descenso. Rollover 5 temporadas, fechas ago-may y save antiguo.
 */
import { describe, expect, it } from "vitest";
import { generateLeagueFixtures, type Fixture } from "@/lib/season";
import { teamsByLeague } from "@/data/teams";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { ensureLeaguePhaseFixtures } from "@/lib/leagueFormats/ensurePhases";
import type { PhaseFixtureLike } from "@/lib/leagueFormats/splitFormats";
import { getPlannedLeagueTotalRounds } from "@/lib/leagueFormats/shortTournaments";
import { boundariesForUpperLeague } from "@/lib/leagueFormats/playoffFormats";
import { sortRowsWithTiebreaks } from "@/lib/leagueFormats/tiebreaks";
import {
  MLS_EAST_TEAM_IDS,
  MLS_WEST_TEAM_IDS,
  computeMlsStandings,
  getMlsChampions,
  getMlsPhaseTables,
  getNextMlsPhaseFixtures,
  hasMlsFixtures,
  isMlsSeasonComplete,
  mlsConcacafMeritOrder,
  mlsConferenceOf,
  mlsPlayoffQualifiers,
  resolveMlsGameWinner,
  resolveMlsSeriesWinner,
} from "@/lib/leagueFormats/mlsFormat";
import { buildSeasonArchive } from "@/lib/season/seasonHistory";
import { getRealisticTeamObjectives, leagueHasRelegation } from "@/lib/teamObjectives";

function seededGoals(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 4;
}

type Override = (fixture: PhaseFixtureLike) => { homeGoals: number; awayGoals: number } | null;

function playFixtures(
  fixtures: PhaseFixtureLike[],
  salt = "",
  override?: Override,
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

function teamIdsOf(fixtures: readonly PhaseFixtureLike[]): string[] {
  return [...new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]))];
}

function simulateSeason(seasonStartYear = 2026, salt = "", override?: Override, seed = 777) {
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures("mls" as never, {
    seasonStartYear,
    seed,
  });
  const teamIds = teamIdsOf(fixtures);
  for (let step = 0; step < 12; step += 1) {
    fixtures = playFixtures(fixtures, salt, override);
    const next = getNextMlsPhaseFixtures(fixtures, teamIds);
    if (next.length === 0) break;
    fixtures = [...fixtures, ...next];
  }
  fixtures = playFixtures(fixtures, salt, override);
  return { fixtures, teamIds };
}

/** Regular jugada + Wild Card generado (sin jugar). */
function throughWildcard(salt = "wc") {
  let fixtures: PhaseFixtureLike[] = generateLeagueFixtures("mls" as never, {
    seasonStartYear: 2026,
    seed: 777,
  });
  const teamIds = teamIdsOf(fixtures);
  fixtures = playFixtures(fixtures, salt);
  const wildcard = getNextMlsPhaseFixtures(fixtures, teamIds);
  return { fixtures: [...fixtures, ...wildcard], teamIds, wildcard };
}

describe("F5 MLS: conferencias y temporada regular", () => {
  it("composición real Este/Oeste 15+15 con los 30 equipos de la app", () => {
    const appIds = teamsByLeague("mls" as never).map((t) => t.id);
    expect(appIds).toHaveLength(30);
    expect(MLS_EAST_TEAM_IDS).toHaveLength(15);
    expect(MLS_WEST_TEAM_IDS).toHaveLength(15);
    expect(new Set([...MLS_EAST_TEAM_IDS, ...MLS_WEST_TEAM_IDS])).toEqual(new Set(appIds));
    expect(mlsConferenceOf("intermiamicf")).toBe("east");
    expect(mlsConferenceOf("lafc")).toBe("west");
    expect(mlsConferenceOf("torontofc")).toBe("east");
    expect(mlsConferenceOf("whitecapsfc")).toBe("west");
  });

  it("34 partidos por equipo: 28 de conferencia + 6 interconferencia, 17 localías", () => {
    const fixtures = generateLeagueFixtures("mls" as never, {
      seasonStartYear: 2026,
      seed: 777,
    });
    expect(fixtures).toHaveLength(510);
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(34);
    expect(hasMlsFixtures(fixtures)).toBe(true);
    const teamIds = teamIdsOf(fixtures);
    expect(teamIds).toHaveLength(30);
    for (let matchday = 1; matchday <= 34; matchday += 1) {
      const round = fixtures.filter((f) => f.matchday === matchday);
      expect(round).toHaveLength(15);
      expect(new Set(round.flatMap((f) => [f.homeId, f.awayId])).size).toBe(30);
    }
    for (const teamId of teamIds) {
      const mine = fixtures.filter((f) => f.homeId === teamId || f.awayId === teamId);
      expect(mine).toHaveLength(34);
      expect(mine.filter((f) => f.homeId === teamId)).toHaveLength(17);
      const conference = mine.filter((f) => f.groupId?.startsWith("conference-"));
      const cross = mine.filter((f) => f.groupId === "interconference");
      expect(conference).toHaveLength(28);
      expect(cross).toHaveLength(6);
      // Doble vuelta de conferencia: cada rival dos veces, una en casa.
      const conferenceRivals = conference.map((f) => (f.homeId === teamId ? f.awayId : f.homeId));
      expect(new Set(conferenceRivals).size).toBe(14);
      for (const rival of new Set(conferenceRivals)) {
        const meetings = conference.filter((f) => f.homeId === rival || f.awayId === rival);
        expect(meetings).toHaveLength(2);
        expect(meetings.filter((f) => f.homeId === teamId)).toHaveLength(1);
      }
      // Seis rivales distintos de la otra conferencia, 3 en casa.
      const crossRivals = cross.map((f) => (f.homeId === teamId ? f.awayId : f.homeId));
      expect(new Set(crossRivals).size).toBe(6);
      for (const rival of crossRivals) {
        expect(mlsConferenceOf(rival)).not.toBe(mlsConferenceOf(teamId));
      }
      expect(cross.filter((f) => f.homeId === teamId)).toHaveLength(3);
    }
    // Jornadas interconferencia completas intercaladas.
    for (const matchday of [9, 18, 27, 34]) {
      expect(
        fixtures
          .filter((f) => f.matchday === matchday)
          .every((f) => f.groupId === "interconference"),
      ).toBe(true);
    }
  });

  it("rotación interconferencia entre temporadas", () => {
    const crossSets = (year: number) => {
      const fixtures = generateLeagueFixtures("mls" as never, {
        seasonStartYear: year,
        seed: 777,
      });
      const sets = new Map<string, Set<string>>();
      for (const fixture of fixtures) {
        if (fixture.groupId !== "interconference") continue;
        for (const [teamId, rival] of [
          [fixture.homeId, fixture.awayId],
          [fixture.awayId, fixture.homeId],
        ] as const) {
          const set = sets.get(teamId) ?? new Set<string>();
          set.add(rival);
          sets.set(teamId, set);
        }
      }
      return sets;
    };
    const first = crossSets(2026);
    const second = crossSets(2027);
    let changed = 0;
    for (const [teamId, rivals] of first) {
      const next = second.get(teamId)!;
      if ([...rivals].some((rival) => !next.has(rival))) changed += 1;
    }
    expect(changed).toBeGreaterThanOrEqual(24);
  });

  it("desempate MLS: victorias, DG, GF y registro fuera antes que el nombre", () => {
    const row = (teamId: string, points: number, won: number, gd: number, gf: number) => ({
      teamId,
      points,
      won,
      gd,
      gf,
    });
    // Victorias antes que diferencia de goles.
    expect(
      sortRowsWithTiebreaks([row("aaa", 50, 13, 30, 60), row("zzz", 50, 15, 0, 40)], "mls")[0]
        .teamId,
    ).toBe("zzz");
    // DG antes que GF; GF antes que registro fuera.
    expect(
      sortRowsWithTiebreaks([row("aaa", 50, 15, 10, 40), row("zzz", 50, 15, 12, 30)], "mls")[0]
        .teamId,
    ).toBe("zzz");
    // Empate total en puntos/victorias/DG/GF: manda la diferencia fuera.
    const fixtures = [
      // zzz gana fuera 3-0 y pierde en casa 0-3: DG fuera +3.
      { homeId: "rival", awayId: "zzz", result: { homeGoals: 0, awayGoals: 3 } },
      { homeId: "zzz", awayId: "rival", result: { homeGoals: 0, awayGoals: 3 } },
      // aaa gana en casa 3-0 y pierde fuera 0-3: DG fuera -3.
      { homeId: "aaa", awayId: "rival", result: { homeGoals: 3, awayGoals: 0 } },
      { homeId: "rival", awayId: "aaa", result: { homeGoals: 3, awayGoals: 0 } },
    ];
    expect(
      sortRowsWithTiebreaks(
        [row("aaa", 50, 15, 10, 40), row("zzz", 50, 15, 10, 40)],
        "mls",
        fixtures,
      )[0].teamId,
    ).toBe("zzz");
  });
});

describe("F5 MLS: playoffs", () => {
  it("18 clasificados y Wild Card 8º contra 9º en casa del 8º", () => {
    const { fixtures, teamIds, wildcard } = throughWildcard();
    const qualifiers = mlsPlayoffQualifiers(fixtures, teamIds);
    expect(qualifiers.east).toHaveLength(9);
    expect(qualifiers.west).toHaveLength(9);
    expect(new Set([...qualifiers.east, ...qualifiers.west].map((r) => r.teamId)).size).toBe(18);
    expect(wildcard).toHaveLength(2);
    for (const conference of ["east", "west"] as const) {
      const table = computeMlsStandings(fixtures, teamIds, conference);
      const fixture = wildcard.find(
        (f) => f.leaguePlayoff?.tieId === `mls-wildcard-${conference}`,
      )!;
      expect(fixture.matchday).toBe(35);
      expect(fixture.homeId).toBe(table[7].teamId);
      expect(fixture.awayId).toBe(table[8].teamId);
      expect(fixture.leaguePlayoff?.tiebreak).toBe("penalties-no-extra-time");
      expect(fixture.countsForStandings).toBe(false);
    }
  });

  it("primera ronda: emparejamientos y localías 1/3 del mejor, 2 del peor", () => {
    const { fixtures, teamIds } = throughWildcard();
    const played = playFixtures(fixtures, "wc-played");
    const roundOne = getNextMlsPhaseFixtures(played, teamIds);
    expect(roundOne).toHaveLength(16);
    for (const conference of ["east", "west"] as const) {
      const table = computeMlsStandings(played, teamIds, conference);
      const wildcardWinner = resolveMlsSeriesWinner(
        played.filter((f) => f.leaguePlayoff?.tieId === `mls-wildcard-${conference}`),
      );
      const expectedPairs: [string, string][] = [
        [table[0].teamId, wildcardWinner!],
        [table[1].teamId, table[6].teamId],
        [table[2].teamId, table[5].teamId],
        [table[3].teamId, table[4].teamId],
      ];
      expectedPairs.forEach(([better, worse], index) => {
        const tie = roundOne.filter(
          (f) => f.leaguePlayoff?.tieId === `mls-round-one-${conference}-${index + 1}`,
        );
        expect(tie).toHaveLength(2);
        const game1 = tie.find((f) => f.leaguePlayoff?.leg === 1)!;
        const game2 = tie.find((f) => f.leaguePlayoff?.leg === 2)!;
        expect([game1.homeId, game1.awayId]).toEqual([better, worse]);
        expect([game2.homeId, game2.awayId]).toEqual([worse, better]);
        expect(game1.matchday).toBe(36);
        expect(game2.matchday).toBe(37);
        expect(game1.leaguePlayoff?.tiebreak).toBe("penalties-no-extra-time");
      });
    }
  });

  it("mejor de 3: el 2-0 no genera tercer partido y el 1-1 sí, en casa del mejor", () => {
    const { fixtures, teamIds } = throughWildcard();
    let all = playFixtures(fixtures, "wc-played");
    all = [...all, ...getNextMlsPhaseFixtures(all, teamIds)];
    // Serie este-1: gana el mejor los dos partidos (2-0). Resto: 1-1
    // (gana siempre el local, así que cada uno gana el suyo).
    all = playFixtures(all, "r1", (fixture) => {
      if (fixture.phaseId !== "mls-round-one") return null;
      if (fixture.leaguePlayoff?.tieId === "mls-round-one-east-1") {
        const betterId =
          fixture.leaguePlayoff.homeSeed < fixture.leaguePlayoff.awaySeed
            ? fixture.homeId
            : fixture.awayId;
        return fixture.homeId === betterId
          ? { homeGoals: 2, awayGoals: 0 }
          : { homeGoals: 0, awayGoals: 2 };
      }
      return { homeGoals: 2, awayGoals: 0 };
    });
    const next = getNextMlsPhaseFixtures(all, teamIds);
    expect(next).toHaveLength(7);
    expect(next.some((f) => f.leaguePlayoff?.tieId === "mls-round-one-east-1")).toBe(false);
    for (const game3 of next) {
      expect(game3.leaguePlayoff?.leg).toBe(3);
      expect(game3.matchday).toBe(38);
      expect(game3.leaguePlayoff!.homeSeed).toBeLessThan(game3.leaguePlayoff!.awaySeed);
    }
    // Sin empates: un partido empatado se resuelve por penaltis.
    const drawn: PhaseFixtureLike = {
      id: "mls-r36-a-b",
      matchday: 36,
      homeId: "a",
      awayId: "b",
      phaseId: "mls-round-one",
      result: {
        homeGoals: 1,
        awayGoals: 1,
        penalties: { homeGoals: 4, awayGoals: 2 },
      },
      leaguePlayoff: {
        kind: "mls-playoff",
        stage: "round-one",
        tieId: "t",
        leg: 1,
        homeSeed: 1,
        awaySeed: 8,
        tiebreak: "penalties-no-extra-time",
      },
    };
    expect(resolveMlsGameWinner(drawn)).toBe("a");
    expect(resolveMlsSeriesWinner([drawn])).toBeNull();
  });

  it("temporada completa: cuadro fijo, localías y MLS Cup en casa del mejor regular", () => {
    const { fixtures, teamIds } = simulateSeason(2026, "full");
    expect(isMlsSeasonComplete(fixtures, teamIds)).toBe(true);
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(41);
    expect(fixtures.filter((f) => f.phaseId === "mls-wildcard")).toHaveLength(2);
    expect(fixtures.filter((f) => f.phaseId === "mls-conference-semifinal")).toHaveLength(4);
    expect(fixtures.filter((f) => f.phaseId === "mls-conference-final")).toHaveLength(2);
    const cup = fixtures.filter((f) => f.phaseId === "mls-cup");
    expect(cup).toHaveLength(1);
    expect(cup[0].matchday).toBe(41);
    // Semifinales/finales de conferencia: local el de mejor semilla.
    for (const fixture of fixtures.filter(
      (f) => f.phaseId === "mls-conference-semifinal" || f.phaseId === "mls-conference-final",
    )) {
      expect(fixture.leaguePlayoff!.homeSeed).toBeLessThan(fixture.leaguePlayoff!.awaySeed);
      expect(fixture.leaguePlayoff?.tiebreak).toBe("penalties");
    }
    // MLS Cup: local el finalista con mejor posición en la tabla general.
    const overall = computeMlsStandings(fixtures, teamIds, "overall");
    const positionOf = (teamId: string) => overall.find((row) => row.teamId === teamId)!.position;
    expect(positionOf(cup[0].homeId)).toBeLessThan(positionOf(cup[0].awayId));
    // Finalistas: uno de cada conferencia.
    expect(mlsConferenceOf(cup[0].homeId)).not.toBe(mlsConferenceOf(cup[0].awayId));
    // La tabla guardada (general) solo suma la regular: 34 jugados.
    expect(overall.every((row) => row.played === 34)).toBe(true);
    const champions = getMlsChampions(fixtures, teamIds);
    expect(champions.map((c) => c.tournamentId)).toEqual(["supporters-shield", "mls-cup"]);
    expect(champions[0].championId).toBe(overall[0].teamId);
    expect(champions[1].championId).toBe(resolveMlsGameWinner(cup[0]));
  });

  it("Shield distinto de la MLS Cup y títulos separados en historial", () => {
    // El líder general pierde su serie de primera ronda 0-2.
    const regular = playFixtures(
      generateLeagueFixtures("mls" as never, { seasonStartYear: 2026, seed: 777 }),
      "shield",
    );
    const teamIds = teamIdsOf(regular);
    const shieldWinner = computeMlsStandings(regular, teamIds, "overall")[0].teamId;
    const { fixtures } = simulateSeason(2026, "shield", (fixture) => {
      if (
        fixture.phaseId === "mls-round-one" &&
        (fixture.homeId === shieldWinner || fixture.awayId === shieldWinner)
      ) {
        return fixture.homeId === shieldWinner
          ? { homeGoals: 0, awayGoals: 2 }
          : { homeGoals: 2, awayGoals: 0 };
      }
      return null;
    });
    const champions = getMlsChampions(fixtures, teamIds);
    expect(champions[0].championId).toBe(shieldWinner);
    expect(champions[1].championId).not.toBe(shieldWinner);
    expect(isMlsSeasonComplete(fixtures, teamIds)).toBe(true);

    const archive = buildSeasonArchive({
      saveId: "f5-test",
      save: {
        season: "2026/27",
        myTeamId: shieldWinner,
        myLeague: "mls",
        fixtures: { mls: fixtures },
        standings: {
          mls: computeMlsStandings(fixtures, teamIds, "overall"),
        },
        cupChampion: {},
        cupFixtures: {},
      } as never,
    });
    const league = archive.leagues.find((entry) => entry.leagueId === "mls")!;
    expect(league.tournamentChampions?.map((c) => c.label)).toEqual([
      "Supporters' Shield",
      "MLS Cup",
    ]);
    // Campeón de liga a efectos de historial/objetivos: el de la MLS Cup.
    expect(league.championId).toBe(champions[1].championId);
    expect(league.regularChampionId).toBe(shieldWinner);
  });

  it("sin descenso, cascada Concacaf documentada y objetivo MLS Cup", () => {
    expect(boundariesForUpperLeague("mls")).toEqual([]);
    expect(leagueHasRelegation("mls")).toBe(false);
    expect(
      mlsConcacafMeritOrder({
        mlsCupChampionId: "cup",
        shieldChampionId: "shield",
        eastWinnerId: "east",
        westWinnerId: "west",
        overallTeamIds: ["shield", "east", "other", "cup", "west"],
      }),
    ).toEqual(["cup", "shield", "east", "west", "other"]);
    const mlsTeams = teamsByLeague("mls" as never);
    const strongest = mlsTeams
      .slice()
      .sort((a, b) => b.att + b.mid + b.def - (a.att + a.mid + a.def))[0];
    expect(getRealisticTeamObjectives(strongest as never)[0]).toContain("MLS Cup");
  });

  it("pestañas Este/Oeste/General con nota del Shield", () => {
    const { fixtures, teamIds } = simulateSeason(2026, "tabs");
    const tables = getMlsPhaseTables(fixtures, teamIds);
    expect(tables.map((t) => t.label)).toEqual([
      "Conferencia Este",
      "Conferencia Oeste",
      "General · Supporters' Shield",
    ]);
    expect(tables[0].rows).toHaveLength(15);
    expect(tables[1].rows).toHaveLength(15);
    expect(tables[2].rows).toHaveLength(30);
    expect(tables[2].championId).toBe(getMlsChampions(fixtures, teamIds)[0].championId);
    expect(tables[2].note).toContain("Concacaf");
  });
});

describe("F5 MLS: rollover, fechas y save antiguo", () => {
  it("rollover 5 temporadas sin duplicados ni cambios de composición", () => {
    const expected = new Set(teamsByLeague("mls" as never).map((t) => t.id));
    for (let year = 2026; year <= 2030; year += 1) {
      const { fixtures, teamIds } = simulateSeason(year, `r${year}`);
      expect(new Set(teamIds)).toEqual(expected);
      expect(teamIds).toHaveLength(30);
      expect(isMlsSeasonComplete(fixtures, teamIds)).toBe(true);
      expect(new Set(fixtures.map((f) => f.id)).size).toBe(fixtures.length);
      const champions = getMlsChampions(fixtures, teamIds);
      expect(champions.every((c) => c.championId)).toBe(true);
    }
  });

  it("fechas ago-may sin solapar copa y con descanso mínimo", () => {
    const raw = generateLeagueFixtures("mls" as never, {
      seasonStartYear: 2026,
      seed: 99,
    });
    const protectedDates = getLeagueProtectedDates("mls" as never, 2026);
    const dates = assignFixtureDates(raw, protectedDates, {
      seasonStartYear: 2026,
      seed: 99,
      plannedTotalRounds: getPlannedLeagueTotalRounds("mls"),
    });
    const save = {
      fixtures: {
        mls: raw.map((f) => ({ ...f, date: dates.get(f.id) })) as Fixture[],
      },
      standings: { mls: [] },
      cupChampion: { mls: null },
      season: "2026/27",
      calendarSeed: 99,
      leagueParallelTables: {},
    };
    for (let step = 0; step < 10; step += 1) {
      save.fixtures.mls = playFixtures(save.fixtures.mls, String(step)) as Fixture[];
      if (ensureLeaguePhaseFixtures(save as never, "mls").length === 0) break;
    }
    const all = save.fixtures.mls;
    expect(all.every((f) => f.result && f.date)).toBe(true);
    expect(isMlsSeasonComplete(all, teamIdsOf(all))).toBe(true);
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
    // La clasificación guardada tras ensurePhases es la general de 34.
    const standings = (save.standings as { mls: { played: number }[] }).mls;
    expect(standings).toHaveLength(30);
    expect(standings.every((row) => row.played === 34)).toBe(true);
  });

  it("save antiguo sin metadatos de conferencia conserva formato hasta rollover", () => {
    const legacy = generateLeagueFixtures("mls" as never, { seed: 7 }).map(
      ({ groupId, groupLabel, ...rest }) => rest,
    ) as PhaseFixtureLike[];
    const teamIds = teamIdsOf(legacy);
    expect(hasMlsFixtures(legacy)).toBe(false);
    expect(getNextMlsPhaseFixtures(playFixtures(legacy), teamIds)).toEqual([]);
    expect(isMlsSeasonComplete(playFixtures(legacy), teamIds)).toBe(false);
    const fresh = generateLeagueFixtures("mls" as never, {
      seasonStartYear: 2027,
      seed: 7,
    });
    expect(hasMlsFixtures(fresh)).toBe(true);
    expect(fresh).toHaveLength(510);
  });
});
