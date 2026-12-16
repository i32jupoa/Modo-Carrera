import { describe, expect, it } from "vitest";
import { LEAGUES, getAllTeams, getAllTeamsIncludingPool, teamsByLeague } from "@/data/teams";
import { generateLeagueFixtures, sortStandings, type Fixture, type Standing } from "@/lib/season";
import {
  ensurePromotionPlayoffFixtures,
  getLeaguePlayoffWinner,
  resolvePlayoffTieWinner,
} from "@/lib/season/promotionPlayoffs";
import {
  calculateSavePromotionRelegation,
  prepareNextSeasonDomesticState,
  saveUsesF2Format,
} from "@/lib/season/promotionRelegation";
import { calculatePromotionRelegation } from "@/lib/season/promotionRelegationCore";
import { buildSeasonArchive } from "@/lib/season/seasonHistory";
import { DIVISION_BOUNDARIES, poolLeagueId } from "./playoffFormats";
import { POOL_DIVISIONS, POOL_TEAMS } from "./poolClubs";
import { isTotalTie, sortRowsWithTiebreaks, type TiebreakRow } from "./tiebreaks";

/**
 * BLOQUE F2: playoffs de ascenso/permanencia, pools de segunda, A-League
 * Finals, ISL Cup y desempates por liga. Los saves de prueba marcan la
 * fase regular como jugada y fijan la clasificación a mano.
 */

type AnySave = Record<string, unknown> & {
  fixtures: Record<string, Fixture[]>;
  standings: Record<string, Standing[]>;
  cupFixtures: Record<string, Fixture[]>;
  cupChampion: Record<string, string | null>;
  teamLeagueOverrides: Record<string, string>;
};

function standingsFor(
  leagueId: string,
  points?: (index: number, teamId: string) => number,
  order?: string[],
): Standing[] {
  const ids = order ?? teamsByLeague(leagueId as never).map((team) => team.id);
  return ids.map((teamId, index) => {
    const pts = points ? points(index, teamId) : 120 - index * 2;
    return {
      teamId,
      played: 40,
      won: Math.floor(pts / 3),
      drawn: pts % 3,
      lost: 5,
      gf: 80 - index,
      ga: 20 + index,
      gd: 60 - index * 2,
      points: pts,
      position: index + 1,
    } as Standing;
  });
}

function playedFixtures(leagueId: string): Fixture[] {
  return generateLeagueFixtures(leagueId as never, { seasonStartYear: 2026, seed: 7 }).map(
    (fixture) => ({ ...fixture, result: { homeGoals: 1, awayGoals: 0 } }),
  ) as Fixture[];
}

function makeSave(
  leagues: string[],
  options: {
    points?: Record<string, (index: number, teamId: string) => number>;
    order?: Record<string, string[]>;
    myLeague?: string;
  } = {},
): AnySave {
  const fixtures: Record<string, Fixture[]> = {};
  const standings: Record<string, Standing[]> = {};
  for (const leagueId of leagues) {
    fixtures[leagueId] = playedFixtures(leagueId);
    standings[leagueId] = standingsFor(
      leagueId,
      options.points?.[leagueId],
      options.order?.[leagueId],
    );
  }
  const myLeague = options.myLeague ?? leagues[0];
  return {
    season: "2026/27",
    calendarSeed: 7,
    myLeague,
    myTeamId: standings[myLeague][0].teamId,
    fixtures,
    standings,
    cupFixtures: {},
    cupChampion: {},
    teamLeagueOverrides: {},
  } as AnySave;
}

function playoffFixtures(save: AnySave, boundaryId?: string): Fixture[] {
  return Object.values(save.cupFixtures)
    .filter(Array.isArray)
    .flat()
    .filter((fixture) => fixture.promotionPlayoff)
    .filter((fixture) => !boundaryId || fixture.promotionPlayoff?.boundaryId === boundaryId);
}

function playTie(save: AnySave, tieId: string, winnerId: string): AnySave {
  const cupFixtures: Record<string, Fixture[]> = {};
  for (const [host, fixtures] of Object.entries(save.cupFixtures)) {
    cupFixtures[host] = (fixtures as Fixture[]).map((fixture) => {
      if (fixture.promotionPlayoff?.tieId !== tieId) return fixture;
      const winnerIsHome = fixture.homeId === winnerId;
      return {
        ...fixture,
        result: winnerIsHome ? { homeGoals: 2, awayGoals: 0 } : { homeGoals: 0, awayGoals: 2 },
      } as Fixture;
    });
  }
  return ensurePromotionPlayoffFixtures({ ...save, cupFixtures } as never) as unknown as AnySave;
}

function teamAt(save: AnySave, leagueId: string, position: number): string {
  return save.standings[leagueId][position - 1].teamId;
}

describe("F2 formatos regulares EFL / A-League / ISL", () => {
  it("Championship, League One y League Two juegan 46 jornadas a doble vuelta", () => {
    for (const leagueId of ["championship", "leagueone", "leaguetwo"]) {
      const fixtures = generateLeagueFixtures(leagueId as never, {
        seasonStartYear: 2026,
        seed: 3,
      });
      expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(46);
      const played = new Map<string, number>();
      for (const fixture of fixtures) {
        played.set(fixture.homeId, (played.get(fixture.homeId) ?? 0) + 1);
        played.set(fixture.awayId, (played.get(fixture.awayId) ?? 0) + 1);
        expect(fixture.phaseId).toBe("regular");
      }
      expect(played.size).toBe(24);
      expect([...played.values()].every((count) => count === 46)).toBe(true);
    }
  });

  it("A-League: 26 partidos, tercer partido contra 4 rivales y 13/13 locales", () => {
    const fixtures = generateLeagueFixtures("aleague" as never, { seasonStartYear: 2026, seed: 3 });
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(26);
    const played = new Map<string, number>();
    const home = new Map<string, number>();
    const pairMeetings = new Map<string, number>();
    for (const fixture of fixtures) {
      played.set(fixture.homeId, (played.get(fixture.homeId) ?? 0) + 1);
      played.set(fixture.awayId, (played.get(fixture.awayId) ?? 0) + 1);
      home.set(fixture.homeId, (home.get(fixture.homeId) ?? 0) + 1);
      const pair = [fixture.homeId, fixture.awayId].sort().join("|");
      pairMeetings.set(pair, (pairMeetings.get(pair) ?? 0) + 1);
    }
    expect(played.size).toBe(12);
    expect([...played.values()].every((count) => count === 26)).toBe(true);
    expect([...home.values()].every((count) => count === 13)).toBe(true);
    const triples = [...pairMeetings.values()].filter((count) => count === 3);
    expect(triples).toHaveLength(24);
    expect([...pairMeetings.values()].every((count) => count === 2 || count === 3)).toBe(true);
  });

  it("ISL: 13 equipos, doble vuelta de 24 partidos en 26 jornadas", () => {
    const fixtures = generateLeagueFixtures("isl" as never, { seasonStartYear: 2026, seed: 3 });
    expect(Math.max(...fixtures.map((f) => f.matchday))).toBe(26);
    const played = new Map<string, number>();
    for (const fixture of fixtures) {
      played.set(fixture.homeId, (played.get(fixture.homeId) ?? 0) + 1);
      played.set(fixture.awayId, (played.get(fixture.awayId) ?? 0) + 1);
    }
    expect(played.size).toBe(13);
    expect([...played.values()].every((count) => count === 24)).toBe(true);
  });
});

describe("F2 EFL playoffs", () => {
  it("Championship: eliminatorias 5-8/6-7, semis resembradas dobles y final única", () => {
    let save = makeSave(["premier", "championship", "leagueone"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const ties = playoffFixtures(save, "premier-championship");
    const eliminators = ties.filter((f) => f.promotionPlayoff?.stage === "eliminator");
    expect(eliminators).toHaveLength(2);
    expect(eliminators.map((f) => [f.homeId, f.awayId])).toEqual(
      expect.arrayContaining([
        [teamAt(save, "championship", 5), teamAt(save, "championship", 8)],
        [teamAt(save, "championship", 6), teamAt(save, "championship", 7)],
      ]),
    );
    // Ganan el 8º y el 6º: semis 3º-8º y 4º-6º (resembrado).
    save = playTie(save, "premier-championship:promotion:elim1", teamAt(save, "championship", 8));
    save = playTie(save, "premier-championship:promotion:elim2", teamAt(save, "championship", 6));
    const semis = playoffFixtures(save, "premier-championship").filter(
      (f) => f.promotionPlayoff?.stage === "semifinal",
    );
    expect(semis).toHaveLength(4);
    const semiPairs = new Set(semis.map((f) => [f.homeId, f.awayId].sort().join("|")));
    expect(semiPairs).toEqual(
      new Set([
        [teamAt(save, "championship", 3), teamAt(save, "championship", 8)].sort().join("|"),
        [teamAt(save, "championship", 4), teamAt(save, "championship", 6)].sort().join("|"),
      ]),
    );
    save = playTie(save, "premier-championship:promotion:semi1", teamAt(save, "championship", 8));
    save = playTie(save, "premier-championship:promotion:semi2", teamAt(save, "championship", 4));
    const final = playoffFixtures(save, "premier-championship").filter(
      (f) => f.promotionPlayoff?.stage === "final",
    );
    expect(final).toHaveLength(1);
    expect([final[0].homeId, final[0].awayId].sort()).toEqual(
      [teamAt(save, "championship", 4), teamAt(save, "championship", 8)].sort(),
    );
    save = playTie(save, "premier-championship:promotion:final", teamAt(save, "championship", 8));

    const movement = calculateSavePromotionRelegation(save as never);
    const promoted = movement.movements
      .filter((m) => m.toLeague === "premier")
      .map((m) => m.teamId);
    expect(promoted.sort()).toEqual(
      [
        teamAt(save, "championship", 1),
        teamAt(save, "championship", 2),
        teamAt(save, "championship", 8),
      ].sort(),
    );
    const relegated = movement.movements
      .filter((m) => m.fromLeague === "championship" && m.toLeague === "leagueone")
      .map((m) => m.teamId);
    expect(relegated.sort()).toEqual(
      [22, 23, 24].map((pos) => teamAt(save, "championship", pos)).sort(),
    );
    // Fechas de mayo sin solape por equipo.
    const datesByTeam = new Map<string, Set<string>>();
    for (const fixture of playoffFixtures(save, "premier-championship")) {
      for (const teamId of [fixture.homeId, fixture.awayId]) {
        const dates = datesByTeam.get(teamId) ?? new Set<string>();
        expect(dates.has(fixture.date ?? "")).toBe(false);
        dates.add(fixture.date ?? "");
        datesByTeam.set(teamId, dates);
      }
      expect(fixture.date?.startsWith("2027-05") || fixture.date?.startsWith("2027-06")).toBe(true);
    }
  });

  it("League One playoff 3-6 y League Two 1-3 directos + playoff 4-7 con pool", () => {
    let save = makeSave(["championship", "leagueone", "leaguetwo"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const leagueOneSemis = playoffFixtures(save, "championship-leagueone").filter(
      (f) => f.promotionPlayoff?.stage === "semifinal",
    );
    expect(leagueOneSemis).toHaveLength(4);
    const leagueTwoSemis = playoffFixtures(save, "leagueone-leaguetwo").filter(
      (f) => f.promotionPlayoff?.stage === "semifinal",
    );
    const semiTeams = new Set(leagueTwoSemis.flatMap((f) => [f.homeId, f.awayId]));
    expect(semiTeams).toEqual(new Set([4, 5, 6, 7].map((pos) => teamAt(save, "leaguetwo", pos))));

    const movement = calculateSavePromotionRelegation(save as never);
    const toLeagueOne = movement.movements
      .filter((m) => m.fromLeague === "leaguetwo" && m.toLeague === "leagueone")
      .map((m) => m.teamId);
    expect(toLeagueOne).toEqual(
      expect.arrayContaining([1, 2, 3].map((pos) => teamAt(save, "leaguetwo", pos))),
    );
    expect(toLeagueOne).toHaveLength(4);
    const relegated = movement.movements.filter(
      (m) => m.fromLeague === "leaguetwo" && m.toLeague === poolLeagueId("leaguetwo"),
    );
    expect(relegated.map((m) => m.teamId).sort()).toEqual(
      [23, 24].map((pos) => teamAt(save, "leaguetwo", pos)).sort(),
    );
    const poolUp = movement.movements.filter(
      (m) => m.fromLeague === poolLeagueId("leaguetwo") && m.toLeague === "leaguetwo",
    );
    expect(poolUp).toHaveLength(2);
    expect(poolUp.every((m) => m.teamId.startsWith("pool-leaguetwo-"))).toBe(true);
  });
});

describe("F2 España / Italia", () => {
  it("Hypermotion: ventaja deportiva tras prórroga, sin penaltis", () => {
    const better = "team-better";
    const worse = "team-worse";
    const base = {
      league: "laliga2",
      round: "Playoff de ascenso · Semifinal",
      matchday: 43,
      competition: "cup" as const,
      promotionPlayoff: {
        tieId: "laliga-laliga2:promotion:semi1",
        country: "España",
        stage: "semifinal",
        boundaryId: "laliga-laliga2",
        tiebreak: "advantage-after-extra-time" as const,
        betterSeedTeamId: better,
      },
    };
    const leg1 = {
      ...base,
      id: "a",
      homeId: worse,
      awayId: better,
      promotionPlayoff: { ...base.promotionPlayoff, leg: 1, homeSeed: 6, awaySeed: 3 },
      result: { homeGoals: 1, awayGoals: 0 },
    };
    const leg2Drawn = {
      ...base,
      id: "b",
      homeId: better,
      awayId: worse,
      promotionPlayoff: { ...base.promotionPlayoff, leg: 2, homeSeed: 3, awaySeed: 6 },
      result: { homeGoals: 1, awayGoals: 0 },
    };
    // Global empatado sin prórroga registrada: aún no hay ganador.
    expect(resolvePlayoffTieWinner([leg1, leg2Drawn] as never)).toBeNull();
    const leg2ExtraTime = {
      ...leg2Drawn,
      result: { homeGoals: 1, awayGoals: 0, extraTime: { homeGoals: 0, awayGoals: 0 } },
    };
    expect(resolvePlayoffTieWinner([leg1, leg2ExtraTime] as never)).toBe(better);
    const leg2Penalties = {
      ...leg2ExtraTime,
      result: {
        homeGoals: 1,
        awayGoals: 0,
        extraTime: { homeGoals: 0, awayGoals: 0 },
        penalties: { homeGoals: 3, awayGoals: 4 },
      },
    };
    // Ni con penaltis registrados manda la tanda: manda la ventaja deportiva.
    expect(resolvePlayoffTieWinner([leg1, leg2Penalties] as never)).toBe(better);

    let save = makeSave(["laliga", "laliga2"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const semis = playoffFixtures(save, "laliga-laliga2").filter(
      (f) => f.promotionPlayoff?.stage === "semifinal",
    );
    expect(semis).toHaveLength(4);
    expect(semis.every((f) => f.promotionPlayoff?.tiebreak === "advantage-after-extra-time")).toBe(
      true,
    );
    const movement = calculateSavePromotionRelegation(save as never);
    const relegated = movement.movements
      .filter((m) => m.fromLeague === "laliga2" && m.toLeague === poolLeagueId("laliga2"))
      .map((m) => m.teamId);
    expect(relegated.sort()).toEqual(
      [19, 20, 21, 22].map((pos) => teamAt(save, "laliga2", pos)).sort(),
    );
  });

  it("Serie B: playoff solo si el 3º no supera al 4º por más de 14 puntos", () => {
    const close = ensurePromotionPlayoffFixtures(
      makeSave(["seriea", "serieb"]) as never,
    ) as unknown as AnySave;
    const preliminary = playoffFixtures(close, "seriea-serieb").filter(
      (f) => f.promotionPlayoff?.stage === "preliminary",
    );
    expect(preliminary).toHaveLength(2);
    expect(preliminary.map((f) => [f.homeId, f.awayId])).toEqual(
      expect.arrayContaining([
        [teamAt(close, "serieb", 5), teamAt(close, "serieb", 8)],
        [teamAt(close, "serieb", 6), teamAt(close, "serieb", 7)],
      ]),
    );
    // Preliminar único empatado: pasa el mejor clasificado sin prórroga.
    const drawnPreliminary = {
      ...preliminary[0],
      result: { homeGoals: 1, awayGoals: 1 },
    };
    expect(resolvePlayoffTieWinner([drawnPreliminary] as never)).toBe(preliminary[0].homeId);

    const runaway = makeSave(["seriea", "serieb"], {
      points: { serieb: (index) => (index < 3 ? 120 - index * 2 : 90 - index * 2) },
    });
    const runawaySave = ensurePromotionPlayoffFixtures(runaway as never) as unknown as AnySave;
    expect(
      playoffFixtures(runawaySave, "seriea-serieb").filter(
        (f) => f.promotionPlayoff?.stage === "preliminary",
      ),
    ).toHaveLength(0);
    const movement = calculateSavePromotionRelegation(runawaySave as never);
    const promoted = movement.movements
      .filter((m) => m.fromLeague === "serieb" && m.toLeague === "seriea")
      .map((m) => m.teamId);
    expect(promoted.sort()).toEqual(
      [1, 2, 3].map((pos) => teamAt(runawaySave, "serieb", pos)).sort(),
    );
  });

  it("Serie B playout 16-17 salvo diferencia mayor de 5 puntos", () => {
    const close = ensurePromotionPlayoffFixtures(
      makeSave(["serieb"]) as never,
    ) as unknown as AnySave;
    const playout = playoffFixtures(close, "serieb-pool").filter(
      (f) => f.promotionPlayoff?.stage === "internal",
    );
    expect(playout).toHaveLength(2);

    const separated = makeSave(["serieb"], {
      points: {
        serieb: (index) => (index <= 15 ? 120 - index * 2 : index === 16 ? 70 : 60 - index),
      },
    });
    const separatedSave = ensurePromotionPlayoffFixtures(separated as never) as unknown as AnySave;
    expect(
      playoffFixtures(separatedSave, "serieb-pool").filter(
        (f) => f.promotionPlayoff?.stage === "internal",
      ),
    ).toHaveLength(0);
    const movement = calculateSavePromotionRelegation(separatedSave as never);
    const relegated = movement.movements
      .filter((m) => m.fromLeague === "serieb")
      .map((m) => m.teamId);
    expect(relegated).toContain(teamAt(separatedSave, "serieb", 17));
    expect(relegated).not.toContain(teamAt(separatedSave, "serieb", 16));
  });

  it("Serie A: spareggio 17-18 y por el título solo con empate a puntos", () => {
    const tied = makeSave(["seriea"], {
      points: {
        seriea: (index) =>
          index === 0 || index === 1 ? 90 : index === 16 || index === 17 ? 35 : 80 - index * 2,
      },
    });
    const tiedSave = ensurePromotionPlayoffFixtures(tied as never) as unknown as AnySave;
    const internal = playoffFixtures(tiedSave, "seriea-serieb").filter(
      (f) => f.promotionPlayoff?.stage === "internal",
    );
    expect(internal).toHaveLength(1);
    expect([internal[0].homeId, internal[0].awayId].sort()).toEqual(
      [teamAt(tiedSave, "seriea", 17), teamAt(tiedSave, "seriea", 18)].sort(),
    );
    const title = Object.values(tiedSave.cupFixtures)
      .flat()
      .filter((f) => f.promotionPlayoff?.leaguePlayoffKind === "seriea-title-spareggio");
    expect(title).toHaveLength(1);
    expect([title[0].homeId, title[0].awayId].sort()).toEqual(
      [teamAt(tiedSave, "seriea", 1), teamAt(tiedSave, "seriea", 2)].sort(),
    );

    const clear = ensurePromotionPlayoffFixtures(
      makeSave(["seriea"]) as never,
    ) as unknown as AnySave;
    expect(
      playoffFixtures(clear, "seriea-serieb").filter(
        (f) => f.promotionPlayoff?.stage === "internal",
      ),
    ).toHaveLength(0);
    expect(
      Object.values(clear.cupFixtures)
        .flat()
        .filter((f) => f.promotionPlayoff?.leaguePlayoffKind === "seriea-title-spareggio"),
    ).toHaveLength(0);
  });
});

describe("F2 Alemania / Francia / Eredivisie", () => {
  it("Relegation Bundesliga y 2. Bundesliga; 3. Liga baja 17-20 con pool", () => {
    let save = makeSave(["bundesliga", "bundesliga2", "liga3"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const relegation = playoffFixtures(save, "bundesliga-bundesliga2").filter(
      (f) => f.promotionPlayoff?.stage === "survival",
    );
    expect(relegation).toHaveLength(2);
    expect(new Set(relegation.flatMap((f) => [f.homeId, f.awayId]))).toEqual(
      new Set([teamAt(save, "bundesliga", 16), teamAt(save, "bundesliga2", 3)]),
    );
    const relegation2 = playoffFixtures(save, "bundesliga2-liga3").filter(
      (f) => f.promotionPlayoff?.stage === "survival",
    );
    expect(new Set(relegation2.flatMap((f) => [f.homeId, f.awayId]))).toEqual(
      new Set([teamAt(save, "bundesliga2", 16), teamAt(save, "liga3", 3)]),
    );
    const movement = calculateSavePromotionRelegation(save as never);
    const liga3Down = movement.movements.filter(
      (m) => m.fromLeague === "liga3" && m.toLeague === poolLeagueId("liga3"),
    );
    expect(liga3Down.map((m) => m.teamId).sort()).toEqual(
      [17, 18, 19, 20].map((pos) => teamAt(save, "liga3", pos)).sort(),
    );
    const bundesligaDown = movement.movements
      .filter((m) => m.fromLeague === "bundesliga")
      .map((m) => m.teamId);
    expect(bundesligaDown).toEqual(
      expect.arrayContaining([17, 18].map((pos) => teamAt(save, "bundesliga", pos))),
    );
  });

  it("Ligue 2 escalonado con penaltis directos y barrage contra el 16º de Ligue 1", () => {
    let save = makeSave(["ligue1", "ligue2"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const ladder1 = playoffFixtures(save, "ligue1-ligue2").filter(
      (f) => f.promotionPlayoff?.stage === "ladder",
    );
    expect(ladder1).toHaveLength(1);
    expect([ladder1[0].homeId, ladder1[0].awayId]).toEqual([
      teamAt(save, "ligue2", 4),
      teamAt(save, "ligue2", 5),
    ]);
    expect(ladder1[0].promotionPlayoff?.tiebreak).toBe("penalties-no-extra-time");
    // Empate sin tanda: sin ganador; con tanda directa, ganador.
    expect(
      resolvePlayoffTieWinner([{ ...ladder1[0], result: { homeGoals: 1, awayGoals: 1 } }] as never),
    ).toBeNull();
    expect(
      resolvePlayoffTieWinner([
        {
          ...ladder1[0],
          result: { homeGoals: 1, awayGoals: 1, penalties: { homeGoals: 4, awayGoals: 2 } },
        },
      ] as never),
    ).toBe(ladder1[0].homeId);

    save = playTie(save, "ligue1-ligue2:ladder:semi", teamAt(save, "ligue2", 5));
    const ladder2 = playoffFixtures(save, "ligue1-ligue2").filter(
      (f) => f.promotionPlayoff?.stage === "ladder" && f.promotionPlayoff?.tieId.endsWith(":final"),
    );
    expect(ladder2).toHaveLength(1);
    expect([ladder2[0].homeId, ladder2[0].awayId]).toEqual([
      teamAt(save, "ligue2", 3),
      teamAt(save, "ligue2", 5),
    ]);
    save = playTie(save, "ligue1-ligue2:ladder:final", teamAt(save, "ligue2", 5));
    const barrage = playoffFixtures(save, "ligue1-ligue2").filter(
      (f) => f.promotionPlayoff?.stage === "survival",
    );
    expect(barrage).toHaveLength(2);
    expect(new Set(barrage.flatMap((f) => [f.homeId, f.awayId]))).toEqual(
      new Set([teamAt(save, "ligue1", 16), teamAt(save, "ligue2", 5)]),
    );
  });

  it("Eredivisie: playoff europeo 5-8 y nacompetitie del 16º contra pool", () => {
    let save = makeSave(["eredivisie"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const european = Object.values(save.cupFixtures)
      .flat()
      .filter((f) => f.promotionPlayoff?.leaguePlayoffKind === "eredivisie-europe");
    expect(european).toHaveLength(2);
    expect(european.map((f) => [f.homeId, f.awayId])).toEqual(
      expect.arrayContaining([
        [teamAt(save, "eredivisie", 5), teamAt(save, "eredivisie", 8)],
        [teamAt(save, "eredivisie", 6), teamAt(save, "eredivisie", 7)],
      ]),
    );
    save = playTie(save, "eredivisie-europe:semi1", teamAt(save, "eredivisie", 8));
    save = playTie(save, "eredivisie-europe:semi2", teamAt(save, "eredivisie", 6));
    const final = Object.values(save.cupFixtures)
      .flat()
      .filter(
        (f) =>
          f.promotionPlayoff?.leaguePlayoffKind === "eredivisie-europe" &&
          f.promotionPlayoff?.stage === "european-final",
      );
    expect(final).toHaveLength(1);
    save = playTie(save, "eredivisie-europe:final", teamAt(save, "eredivisie", 8));
    expect(getLeaguePlayoffWinner(save as never, "eredivisie-europe")).toBe(
      teamAt(save, "eredivisie", 8),
    );

    const survival = playoffFixtures(save, "eredivisie-pool").filter(
      (f) => f.promotionPlayoff?.stage === "survival",
    );
    expect(survival).toHaveLength(2);
    expect(
      survival.some(
        (f) =>
          f.homeId === teamAt(save, "eredivisie", 16) ||
          f.awayId === teamAt(save, "eredivisie", 16),
      ),
    ).toBe(true);
    const movement = calculateSavePromotionRelegation(save as never);
    const relegated = movement.movements
      .filter((m) => m.fromLeague === "eredivisie")
      .map((m) => m.teamId);
    expect(relegated).toEqual(
      expect.arrayContaining([17, 18].map((pos) => teamAt(save, "eredivisie", pos))),
    );
  });
});

describe("F2 pools de segunda y rollover", () => {
  it("pools sin duplicados de id ni de nombre contra el catálogo real", () => {
    const realTeams = getAllTeams();
    const realIds = new Set(realTeams.map((team) => team.id));
    const normalize = (name: string) =>
      name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
    const realNames = new Set(realTeams.map((team) => normalize(team.name)));
    expect(POOL_DIVISIONS.length).toBeGreaterThanOrEqual(28);
    for (const division of POOL_DIVISIONS) {
      expect(division.clubs.length).toBeGreaterThanOrEqual(8);
      expect(division.clubs.length).toBeLessThanOrEqual(10);
    }
    const poolIds = POOL_TEAMS.map((team) => team.id);
    expect(new Set(poolIds).size).toBe(poolIds.length);
    for (const team of POOL_TEAMS) {
      expect(realIds.has(team.id)).toBe(false);
      expect(realNames.has(normalize(team.name))).toBe(false);
      expect(team.att).toBeGreaterThanOrEqual(55);
      expect(team.att).toBeLessThanOrEqual(80);
    }
    // Toda frontera con pool tiene división definida.
    for (const boundary of DIVISION_BOUNDARIES) {
      if (boundary.lowerLeague.startsWith("pool-")) {
        expect(
          POOL_DIVISIONS.some((d) => poolLeagueId(d.parentLeague) === boundary.lowerLeague),
        ).toBe(true);
      }
    }
  });

  it("rollover de 5 temporadas: tamaños constantes, sin duplicados y con rotación", () => {
    const all = getAllTeamsIncludingPool({ teamLeagueOverrides: {} });
    let assignment = new Map(all.map((team) => [team.id, String(team.league)]));
    const leagueSizes = new Map<string, number>();
    for (const leagueId of assignment.values()) {
      leagueSizes.set(leagueId, (leagueSizes.get(leagueId) ?? 0) + 1);
    }
    const originallyPool = new Set(POOL_TEAMS.map((team) => team.id));
    const poolClubsThatReachedTop = new Set<string>();
    let totalMovements = 0;

    for (let season = 0; season < 5; season += 1) {
      const teams = all.map((team) => ({
        id: team.id,
        name: team.name,
        leagueId: assignment.get(team.id) as string,
        att: team.att,
        mid: team.mid,
        def: team.def,
      }));
      const standings: Record<string, Standing[]> = {};
      const byLeague = new Map<string, typeof teams>();
      for (const team of teams) {
        byLeague.set(team.leagueId, [...(byLeague.get(team.leagueId) ?? []), team]);
      }
      for (const [leagueId, members] of byLeague) {
        if (leagueId.startsWith("pool-")) continue;
        const ranked = members
          .slice()
          .sort(
            (a, b) =>
              b.att +
              ((b.id.charCodeAt(0) + season * 7) % 11) -
              (a.att + ((a.id.charCodeAt(0) + season * 7) % 11)),
          );
        standings[leagueId] = ranked.map((team, index) => ({
          teamId: team.id,
          played: 30,
          won: 10,
          drawn: 5,
          lost: 15,
          gf: 40,
          ga: 40,
          gd: ranked.length - index,
          points: 200 - index * 3,
          position: index + 1,
        })) as Standing[];
      }
      const result = calculatePromotionRelegation({
        teams,
        standings,
        formatVersion: "f2",
        seasonStartYear: 2026 + season,
      } as never);
      totalMovements += result.movements.length;
      const next = new Map(assignment);
      for (const movement of result.movements) next.set(movement.teamId, movement.toLeague);
      assignment = next;

      const sizes = new Map<string, number>();
      for (const leagueId of assignment.values()) {
        sizes.set(leagueId, (sizes.get(leagueId) ?? 0) + 1);
      }
      expect(sizes).toEqual(leagueSizes);
      expect(assignment.size).toBe(all.length);
      for (const [teamId, leagueId] of assignment) {
        if (originallyPool.has(teamId) && !leagueId.startsWith("pool-")) {
          poolClubsThatReachedTop.add(teamId);
        }
      }
    }
    expect(totalMovements).toBeGreaterThan(100);
    expect(poolClubsThatReachedTop.size).toBeGreaterThan(10);
  });

  it("usuario descendido a pool: segunda simulada jugable la temporada siguiente", () => {
    const save = makeSave(["ligaportugal"]);
    const relegatedId = teamAt(save, "ligaportugal", 18);
    save.myTeamId = relegatedId;
    const next = prepareNextSeasonDomesticState(save as never);
    expect(next.myLeague).toBe(poolLeagueId("ligaportugal"));
    const poolFixtures = next.fixtures[poolLeagueId("ligaportugal") as never] ?? [];
    expect(poolFixtures.length).toBeGreaterThan(0);
    const members = new Set(poolFixtures.flatMap((f) => [f.homeId, f.awayId]));
    expect(members.has(relegatedId)).toBe(true);
    expect(next.standings[poolLeagueId("ligaportugal") as never]).toHaveLength(members.size);
  });

  it("save legacy sin metadatos F2 conserva el playoff Championship 3-6", () => {
    const save = makeSave(["premier", "championship"]);
    for (const leagueId of Object.keys(save.fixtures)) {
      save.fixtures[leagueId] = save.fixtures[leagueId].map((fixture) => {
        const legacy = { ...fixture } as Record<string, unknown>;
        delete legacy.phaseId;
        delete legacy.phaseLabel;
        delete legacy.countsForStandings;
        return legacy as Fixture;
      });
    }
    expect(saveUsesF2Format(save as never)).toBe(false);
    const ensured = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const ties = playoffFixtures(ensured);
    expect(ties.length).toBeGreaterThan(0);
    expect(ties.every((f) => !f.promotionPlayoff?.boundaryId)).toBe(true);
    const semiTeams = new Set(ties.flatMap((f) => [f.homeId, f.awayId]));
    expect(semiTeams).toEqual(
      new Set([3, 4, 5, 6].map((pos) => teamAt(save, "championship", pos))),
    );
  });
});

describe("F2 A-League Finals e ISL Cup", () => {
  it("A-League: elimination, semis resembradas, Grand Final y campeón ≠ Premiers", () => {
    let save = makeSave(["aleague"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const finals = () =>
      Object.values(save.cupFixtures)
        .flat()
        .filter((f) => f.promotionPlayoff?.leaguePlayoffKind === "aleague-finals");
    const eliminations = finals().filter((f) => f.promotionPlayoff?.stage === "elimination");
    expect(eliminations.map((f) => [f.homeId, f.awayId])).toEqual(
      expect.arrayContaining([
        [teamAt(save, "aleague", 3), teamAt(save, "aleague", 6)],
        [teamAt(save, "aleague", 4), teamAt(save, "aleague", 5)],
      ]),
    );
    save = playTie(save, "aleague-finals:elim1", teamAt(save, "aleague", 6));
    save = playTie(save, "aleague-finals:elim2", teamAt(save, "aleague", 4));
    const semis = finals().filter((f) => f.promotionPlayoff?.stage === "semifinal");
    expect(semis).toHaveLength(4);
    const semiPairs = new Set(semis.map((f) => [f.homeId, f.awayId].sort().join("|")));
    expect(semiPairs).toEqual(
      new Set([
        [teamAt(save, "aleague", 1), teamAt(save, "aleague", 6)].sort().join("|"),
        [teamAt(save, "aleague", 2), teamAt(save, "aleague", 4)].sort().join("|"),
      ]),
    );
    save = playTie(save, "aleague-finals:semi1", teamAt(save, "aleague", 6));
    save = playTie(save, "aleague-finals:semi2", teamAt(save, "aleague", 2));
    const grandFinal = finals().filter((f) => f.promotionPlayoff?.stage === "grand-final");
    expect(grandFinal).toHaveLength(1);
    expect(grandFinal[0].homeId).toBe(teamAt(save, "aleague", 2));
    save = playTie(save, "aleague-finals:final", teamAt(save, "aleague", 6));
    expect(getLeaguePlayoffWinner(save as never, "aleague-finals")).toBe(
      teamAt(save, "aleague", 6),
    );

    const archive = buildSeasonArchive({ saveId: "f2", save: save as never });
    const aleague = archive.leagues.find((league) => league.leagueId === "aleague");
    expect(aleague?.championId).toBe(teamAt(save, "aleague", 6));
    expect(aleague?.regularChampionId).toBe(teamAt(save, "aleague", 1));
    const premiersTitles = archive.playerSeasonRecords;
    expect(premiersTitles).toBeDefined();
    // Sin descenso en A-League.
    const movement = calculateSavePromotionRelegation(save as never);
    expect(movement.movements.filter((m) => m.fromLeague === "aleague")).toHaveLength(0);
  });

  it("ISL: Shield al 1º regular, ISL Cup top-6 y un descenso con pool", () => {
    let save = makeSave(["isl"]);
    save = ensurePromotionPlayoffFixtures(save as never) as unknown as AnySave;
    const cup = () =>
      Object.values(save.cupFixtures)
        .flat()
        .filter((f) => f.promotionPlayoff?.leaguePlayoffKind === "isl-cup");
    const knockouts = cup().filter((f) => f.promotionPlayoff?.stage === "knockout");
    expect(knockouts.map((f) => [f.homeId, f.awayId])).toEqual(
      expect.arrayContaining([
        [teamAt(save, "isl", 3), teamAt(save, "isl", 6)],
        [teamAt(save, "isl", 4), teamAt(save, "isl", 5)],
      ]),
    );
    save = playTie(save, "isl-cup:knockout1", teamAt(save, "isl", 3));
    save = playTie(save, "isl-cup:knockout2", teamAt(save, "isl", 5));
    const semis = cup().filter((f) => f.promotionPlayoff?.stage === "semifinal");
    expect(semis).toHaveLength(4);
    const semiPairs = new Set(semis.map((f) => [f.homeId, f.awayId].sort().join("|")));
    // Cuadro fijo: 1º contra ganador 4-5, 2º contra ganador 3-6.
    expect(semiPairs).toEqual(
      new Set([
        [teamAt(save, "isl", 1), teamAt(save, "isl", 5)].sort().join("|"),
        [teamAt(save, "isl", 2), teamAt(save, "isl", 3)].sort().join("|"),
      ]),
    );
    save = playTie(save, "isl-cup:semi1", teamAt(save, "isl", 5));
    save = playTie(save, "isl-cup:semi2", teamAt(save, "isl", 2));
    save = playTie(save, "isl-cup:final", teamAt(save, "isl", 5));
    expect(getLeaguePlayoffWinner(save as never, "isl-cup")).toBe(teamAt(save, "isl", 5));

    const archive = buildSeasonArchive({ saveId: "f2", save: save as never });
    const isl = archive.leagues.find((league) => league.leagueId === "isl");
    expect(isl?.championId).toBe(teamAt(save, "isl", 1));
    expect(isl?.regularChampionId).toBe(teamAt(save, "isl", 1));

    const movement = calculateSavePromotionRelegation(save as never);
    const relegated = movement.movements.filter((m) => m.fromLeague === "isl");
    expect(relegated).toHaveLength(1);
    expect(relegated[0].teamId).toBe(teamAt(save, "isl", 13));
    expect(relegated[0].toLeague).toBe(poolLeagueId("isl"));
  });
});

describe("F2 desempates por liga", () => {
  const row = (teamId: string, partial: Partial<TiebreakRow>): TiebreakRow => ({
    teamId,
    points: 50,
    gd: 10,
    gf: 40,
    won: 14,
    ...partial,
  });

  it("H2H primero en LaLiga, Portugal, Polonia, Turquía y CSL", () => {
    for (const leagueId of ["laliga", "ligaportugal", "ekstraklasa", "trendyolsperlig", "csl"]) {
      const rows = [row("b", { gd: 30, gf: 60 }), row("a", { gd: 5, gf: 30 })];
      const fixtures = [
        { homeId: "a", awayId: "b", result: { homeGoals: 2, awayGoals: 0 } },
        { homeId: "b", awayId: "a", result: { homeGoals: 1, awayGoals: 1 } },
      ];
      const sorted = sortRowsWithTiebreaks(rows, leagueId, fixtures);
      expect(sorted[0].teamId).toBe("a");
    }
  });

  it("victorias antes que DG en Hungría y Brasil; GF antes que DG en K League", () => {
    for (const leagueId of ["magyarliga", "brasileirao"]) {
      const sorted = sortRowsWithTiebreaks(
        [row("b", { gd: 30, won: 13 }), row("a", { gd: 5, won: 15 })],
        leagueId,
        [],
      );
      expect(sorted[0].teamId).toBe("a");
    }
    const kleague = sortRowsWithTiebreaks(
      [row("b", { gd: 30, gf: 40 }), row("a", { gd: 5, gf: 55 })],
      "kleague1",
      [],
    );
    expect(kleague[0].teamId).toBe("a");
  });

  it("Premier: DG y luego GF; sortStandings respeta la cadena de la liga", () => {
    const sorted = sortRowsWithTiebreaks(
      [row("b", { gd: 10, gf: 60 }), row("a", { gd: 12, gf: 30 })],
      "premier",
      [],
    );
    expect(sorted[0].teamId).toBe("a");
    const standings = [
      { teamId: "b", played: 38, won: 14, drawn: 8, lost: 16, gf: 60, ga: 50, gd: 10, points: 50 },
      { teamId: "a", played: 38, won: 14, drawn: 8, lost: 16, gf: 30, ga: 18, gd: 12, points: 50 },
    ] as Standing[];
    expect(sortStandings(standings, "premier", [])[0].teamId).toBe("a");
  });

  it("definición chilena con empate en la cima y co-campeones J1 si empate total", () => {
    const tied = makeSave(["chileprimera"], {
      points: { chileprimera: (index) => (index < 2 ? 60 : 50 - index) },
    });
    const ensured = ensurePromotionPlayoffFixtures(tied as never) as unknown as AnySave;
    const definition = Object.values(ensured.cupFixtures)
      .flat()
      .filter((f) => f.promotionPlayoff?.leaguePlayoffKind === "chile-definition");
    expect(definition).toHaveLength(1);

    expect(isTotalTie(row("a", {}), row("b", {}), "j1league", [])).toBe(true);
    expect(isTotalTie(row("a", {}), row("b", { gd: 11 }), "j1league", [])).toBe(false);
    expect(Object.keys(LEAGUES)).toHaveLength(47);
  });
});
