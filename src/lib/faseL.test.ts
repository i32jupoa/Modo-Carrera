/**
 * Fase L · competiciones: supercopas, Concacaf, Intercontinental,
 * rondas clasificatorias europeas jugables y continental en vivo (no simular el partido
 * del usuario de hoy).
 *   npx vitest run src/lib/faseL.test.ts
 */
import { describe, expect, it } from "vitest";
import { getAllTeams, teamsByLeague } from "@/data/teams";
import {
  advanceFaseL,
  concacafParticipants,
  createFaseLState,
  finalizeEuropeanQualifying,
  minimumFreeRestDays,
  prepareFaseLQualification,
  REAL_FIRST_YEAR_INTERCONTINENTAL,
  REAL_FIRST_YEAR_SUPERCUPS,
  SUPERCUPS,
  type FaseLSaveLike,
} from "@/lib/faseL";
import { buildSeasonArchive, buildClubPalmares } from "@/lib/season/seasonHistory";
import {
  commitLiveFixtureResult,
  newSave,
  simulateFaseLThroughDate,
  simulateSouthAmericanThroughDate,
} from "@/lib/store";
import { ensurePoolSquadsForSave, poolClubHasSquad } from "@/lib/poolSquads";
import { squadForTeam } from "@/store/playersStore";

const teams = getAllTeams({ teamLeagueOverrides: {} });
const byName = (name: string) => {
  const team = teams.find((t) => t.name === name);
  if (!team) throw new Error(`equipo no encontrado: ${name}`);
  return team;
};

function standingsOf(leagueId: string, order: string[]) {
  const rest = teamsByLeague(leagueId as never, { teamLeagueOverrides: {} })
    .map((t) => t.id)
    .filter((id) => !order.includes(id));
  return [...order, ...rest].map((teamId, index) => ({
    teamId,
    played: 38,
    won: 20,
    drawn: 5,
    lost: 13,
    gf: 60,
    ga: 40,
    gd: 20,
    points: 100 - index,
    position: index + 1,
  }));
}

describe("fase L · supercopas", () => {
  it("incluye España, Inglaterra, Italia, Alemania, Francia, Portugal y Países Bajos", () => {
    const ids = SUPERCUPS.map((definition) => definition.id);
    for (const id of [
      "supercopa-es",
      "community-shield",
      "supercoppa-it",
      "dfl-supercup",
      "trophee-fr",
      "supertaca-pt",
      "johan-cruijff",
    ]) {
      expect(ids).toContain(id);
    }
    expect(SUPERCUPS.find((d) => d.id === "supercopa-es")?.teams).toBe(4);
    expect(SUPERCUPS.find((d) => d.id === "supercoppa-it")?.teams).toBe(2);
  });

  it("Supercopa de España: semifinales por sorteo determinista, como la saudí", () => {
    expect(SUPERCUPS.find((d) => d.id === "supercopa-es")?.drawSemis).toBe(true);
    expect(SUPERCUPS.find((d) => d.id === "saudi-super")?.drawSemis).toBe(true);
    const semisOf = (state: ReturnType<typeof createFaseLState>) =>
      state.fixtures
        .filter((f) => f.faseLCompetition === "supercopa-es" && f.faseLStage === "sf")
        .map((f) => [f.homeId, f.awayId].sort().join("|"))
        .sort();
    const first = createFaseLState({}, 2026);
    const again = createFaseLState({}, 2026);
    // Mismo sorteo al recrear la temporada (estable para calendario/saves).
    expect(semisOf(again)).toEqual(semisOf(first));
    // Los cuatro clasificados reales, emparejados de dos en dos.
    expect(semisOf(first)).toHaveLength(2);
    expect(semisOf(first).flatMap((tie) => tie.split("|")).sort()).toEqual(
      [...REAL_FIRST_YEAR_SUPERCUPS["supercopa-es"]].sort(),
    );
  });


  it("España a 4: campeón liga vs subcampeón copa y campeón copa vs subcampeón liga", () => {
    const barca = byName("FC Barcelona");
    const madrid = byName("Real Madrid");
    const atleti = teams.find(
      (t) => String(t.league) === "laliga" && t.id !== barca.id && t.id !== madrid.id,
    )!;
    const save: FaseLSaveLike = {
      standings: { laliga: standingsOf("laliga", [barca.id, madrid.id, atleti.id]) },
      cupChampion: { laliga: madrid.id },
      cupFixtures: {
        laliga: [
          {
            id: "copa-final",
            competition: "cup",
            league: "laliga",
            matchday: 6,
            round: "Final",
            homeId: madrid.id,
            awayId: atleti.id,
            result: { homeGoals: 2, awayGoals: 1, events: [], cards: [] },
          },
        ],
      },
    };
    const qualification = prepareFaseLQualification(save, 2027);
    // Sin duplicados: el subcampeón de liga ya es campeón de copa, entra el siguiente mérito.
    expect(new Set(qualification.supercups["supercopa-es"]).size).toBe(4);
    expect(qualification.supercups["supercopa-es"][0]).toBe(barca.id);
    expect(qualification.supercups["supercopa-es"][1]).toBe(atleti.id);
    expect(qualification.supercups["supercopa-es"][2]).toBe(madrid.id);
  });

  it("doblete en Inglaterra: Community Shield contra el subcampeón de liga", () => {
    const liverpool = byName("Liverpool");
    const arsenal = teams.find((t) => String(t.league) === "premier" && t.id !== liverpool.id)!;
    const save: FaseLSaveLike = {
      standings: { premier: standingsOf("premier", [liverpool.id, arsenal.id]) },
      cupChampion: { premier: liverpool.id },
    };
    const qualification = prepareFaseLQualification(save, 2027);
    expect(qualification.supercups["community-shield"]).toEqual([liverpool.id, arsenal.id]);
  });
});

describe("fase L · Concacaf e Intercontinental", () => {
  it("Concacaf: 16 clubes, 8 MLS + 8 Liga MX, cuadro cruzado", () => {
    const participants = concacafParticipants({});
    expect(participants).toHaveLength(16);
    expect(new Set(participants).size).toBe(16);
    const leagueOf = (id: string) => String(teams.find((t) => t.id === id)?.league);
    expect(participants.filter((id) => leagueOf(id) === "mls")).toHaveLength(8);
    expect(participants.filter((id) => leagueOf(id) === "ligabbvamx")).toHaveLength(8);
    // Primera llave MLS vs MX.
    expect(leagueOf(participants[0])).toBe("mls");
    expect(leagueOf(participants[1])).toBe("ligabbvamx");
  });

  it("Intercontinental: seis campeones confederales, UEFA a la final", () => {
    const save: FaseLSaveLike = {
      uclChampion: byName("Real Madrid").id,
      libertadoresChampion: byName("Flamengo").id,
      afcChampion: byName("Kashima Antlers").id,
      uelChampion: byName("SSC Napoli").id,
      sudamericanaChampion: byName("Boca Juniors").id,
      ueclChampion: byName("Paris SG").id,
      faseL: {
        seasonStartYear: 2026,
        competitions: {
          concacaf: {
            id: "concacaf",
            name: "Concacaf Champions Cup",
            kind: "concacaf",
            participants: [],
            champion: byName("Club América").id,
            phase: "done",
          },
        },
        fixtures: [],
        prizesAwarded: [],
      },
    };
    const qualification = prepareFaseLQualification(save, 2027);
    expect(qualification.clubWorld).toHaveLength(6);
    // Orden de cuadro: UEFA, CONMEBOL, CONCACAF, CAF (invitado), AFC, OFC.
    expect(qualification.clubWorld[0]).toBe(byName("Real Madrid").id);
    expect(qualification.clubWorld[1]).toBe(byName("Flamengo").id);
    expect(qualification.clubWorld[2]).toBe(byName("Club América").id);
    expect(qualification.clubWorld[3]).toBe("mamelodisundowns");
    expect(qualification.clubWorld[4]).toBe(byName("Kashima Antlers").id);
    expect(qualification.clubWorld).not.toContain(byName("SSC Napoli").id);
    expect(qualification.clubWorld).not.toContain(byName("Boca Juniors").id);
  });

  it("se simulan dos temporadas completas con campeón en todo", () => {
    for (const year of [2026, 2027]) {
      const state = createFaseLState({}, year);
      advanceFaseL(state, `${year + 1}-06-01`);
      for (const comp of Object.values(state.competitions)) {
        expect(comp.champion, `${comp.id} ${year}`).toBeTruthy();
        expect(comp.participants).toContain(comp.champion);
      }
      const concacafFixtures = state.fixtures.filter((f) => f.faseLCompetition === "concacaf");
      expect(concacafFixtures).toHaveLength(29);
      expect(concacafFixtures.every((f) => f.result)).toBe(true);
      const clubWorldFixtures = state.fixtures.filter((f) => f.faseLCompetition === "clubworld");
      expect(clubWorldFixtures).toHaveLength(5);
      const spainFixtures = state.fixtures.filter((f) => f.faseLCompetition === "supercopa-es");
      expect(spainFixtures).toHaveLength(3);
      // Fechas dentro de la temporada ago-may.
      for (const fixture of state.fixtures) {
        expect(fixture.date! >= `${year}-07-01`).toBe(true);
        expect(fixture.date! <= `${year + 1}-06-30`).toBe(true);
      }
    }
  });

  it("descanso mínimo de 2 días libres entre partidos fase L del mismo club", () => {
    const state = createFaseLState({}, 2026);
    advanceFaseL(state, "2027-06-01");
    expect(minimumFreeRestDays(state.fixtures)).toBeGreaterThanOrEqual(2);
  });
});

describe("fase L · rondas clasificatorias europeas jugables", () => {
  function qualifyingSave() {
    const ids = teams.map((t) => t.id);
    let cursor = 0;
    const take = (count: number) => ids.slice(cursor, (cursor += count));
    const direct = { ucl: take(29), uel: take(17), uecl: take(12) };
    const pools = { ucl: take(14), uel: take(24), uecl: take(24) };
    const entrants = [
      ...direct.ucl.map((teamId) => ({
        teamId,
        competition: "ucl" as const,
        entry: "direct" as const,
      })),
      ...direct.uel.map((teamId) => ({
        teamId,
        competition: "uel" as const,
        entry: "direct" as const,
      })),
      ...direct.uecl.map((teamId) => ({
        teamId,
        competition: "uecl" as const,
        entry: "direct" as const,
      })),
      ...pools.ucl.map((teamId) => ({
        teamId,
        competition: "ucl" as const,
        entry: "qualifying" as const,
      })),
      ...pools.uel.map((teamId) => ({
        teamId,
        competition: "uel" as const,
        entry: "qualifying" as const,
      })),
      ...pools.uecl.map((teamId) => ({
        teamId,
        competition: "uecl" as const,
        entry: "qualifying" as const,
      })),
    ];
    const ties = (
      pool: string[],
      competition: "ucl" | "uel" | "uecl",
      loserDestination: "uel" | "uecl" | "out",
    ) =>
      Array.from({ length: pool.length / 2 }, (_, i) => ({
        competition,
        homeId: pool[i * 2],
        awayId: pool[i * 2 + 1],
        loserDestination,
      }));
    const qualifying = [
      ...ties(pools.ucl, "ucl", "uel"),
      ...ties(pools.uel, "uel", "uecl"),
      ...ties(pools.uecl, "uecl", "out"),
    ];
    const save: FaseLSaveLike = {
      europeanQualification: {
        seasonStartYear: 2027,
        ucl: [...direct.ucl, ...pools.ucl.slice(0, 7)],
        uel: [...direct.uel, ...pools.uel.slice(0, 12), ...pools.ucl.slice(7)],
        uecl: [...direct.uecl, ...pools.uecl.slice(0, 12), ...pools.uel.slice(12)],
        entrants,
        qualifying,
      },
    };
    return { save, direct, pools };
  }

  it("fixtures de agosto a doble partido y cascada de perdedores al cerrar", () => {
    const { save, direct } = qualifyingSave();
    const state = createFaseLState(save, 2027);
    save.faseL = state;
    const clasificatorias = state.fixtures.filter((f) => f.faseLKind === "qualifying");
    // 7 + 12 + 12 llaves a doble partido.
    expect(clasificatorias).toHaveLength(62);
    expect(clasificatorias.every((f) => f.date! >= "2027-08-01" && f.date! <= "2027-08-20")).toBe(
      true,
    );
    // Antes de jugarse no hay plazas finales.
    expect(finalizeEuropeanQualifying(save)).toBeNull();
    advanceFaseL(state, "2027-08-20");
    expect(clasificatorias.every((f) => f.result)).toBe(true);
    const lists = finalizeEuropeanQualifying(save)!;
    expect(lists.ucl).toHaveLength(36);
    expect(lists.uel).toHaveLength(36);
    expect(lists.uecl).toHaveLength(36);
    expect(new Set([...lists.ucl, ...lists.uel, ...lists.uecl]).size).toBe(108);
    for (const id of direct.ucl) expect(lists.ucl).toContain(id);
    for (const id of direct.uel) expect(lists.uel).toContain(id);
    for (const id of direct.uecl) expect(lists.uecl).toContain(id);
  });

  it("el partido del usuario de hoy no se simula: se juega en vivo", () => {
    const { save } = qualifyingSave();
    const state = createFaseLState(save, 2027);
    const mine = state.fixtures.find((f) => f.faseLKind === "qualifying")!;
    advanceFaseL(state, mine.date!, {
      keepUserFixtureDate: mine.date,
      userTeamId: mine.homeId,
    });
    expect(mine.result).toBeUndefined();
    // Al pasar la fecha sin jugarlo, se resuelve solo.
    advanceFaseL(state, "2027-08-20", {
      keepUserFixtureDate: "2027-08-20",
      userTeamId: mine.homeId,
    });
    expect(mine.result).toBeTruthy();
  });
});

describe("fase L · integración con partida nueva y palmarés", () => {
  it("partida nueva trae supercopas/Concacaf/Intercontinental y se coronan campeones", () => {
    const madrid = byName("Real Madrid");
    const save = newSave(madrid.id);
    expect(save.faseL?.seasonStartYear).toBe(2026);
    expect(save.faseL?.competitions["supercopa-es"].participants).toHaveLength(4);
    expect(save.faseL?.competitions.concacaf.participants).toHaveLength(16);
    expect(save.faseL?.competitions.clubworld.participants).toHaveLength(6);
    expect(save.faseL?.competitions.clubworld.name).toBe("Intercontinental");
    // Invitados pool con plantilla antes de jugar (Mamelodi/Torreense).
    ensurePoolSquadsForSave(save);
    expect(poolClubHasSquad("mamelodisundowns")).toBe(true);
    expect(squadForTeam("torreense").length).toBeGreaterThanOrEqual(18);
    const simulated = simulateFaseLThroughDate(save, "2027-06-01");
    for (const comp of Object.values(simulated.faseL!.competitions)) {
      expect(comp.champion, comp.id).toBeTruthy();
    }
    // Sin solape con la liga del usuario el mismo día.
    const leagueDates = new Set(
      (simulated.fixtures[simulated.myLeague] ?? [])
        .filter((f) => f.homeId === madrid.id || f.awayId === madrid.id)
        .map((f) => f.date),
    );
    for (const fixture of simulated.faseL!.fixtures) {
      if (fixture.homeId !== madrid.id && fixture.awayId !== madrid.id) continue;
      expect(leagueDates.has(fixture.date), `${fixture.id} ${fixture.date}`).toBe(false);
    }
    // Palmarés: el archivo recoge los títulos fase L.
    const archive = buildSeasonArchive({ saveId: "fase-l-test", save: simulated });
    expect(archive.faseLChampions?.length).toBeGreaterThanOrEqual(15);
    expect(archive.faseLChampions?.every((comp) => comp.championId)).toBe(true);
    const palmares = buildClubPalmares([archive]);
    expect(palmares.reduce((sum, entry) => sum + entry.otherTitles, 0)).toBeGreaterThanOrEqual(15);
  }, 120000);

  it("continental en vivo: commit del resultado progresa la competición y registra stats", () => {
    const flamengo = byName("Flamengo");
    const save = newSave(flamengo.id);
    const fixture = (save.libertadoresFixtures ?? []).find(
      (f) => f.homeId === flamengo.id || f.awayId === flamengo.id,
    )!;
    expect(fixture).toBeTruthy();
    // Al llegar su fecha en avance normal no se simula al instante.
    const kept = simulateSouthAmericanThroughDate(save, fixture.date!, {
      keepUserFixtureDate: fixture.date,
    });
    const keptFixture = kept.libertadoresFixtures!.find((f) => f.id === fixture.id)!;
    expect(keptFixture.result).toBeUndefined();
    // Commit en vivo con crónica propia.
    const scorer = "test-scorer";
    const committed = commitLiveFixtureResult(kept, fixture.id, {
      homeGoals: fixture.homeId === flamengo.id ? 2 : 0,
      awayGoals: fixture.awayId === flamengo.id ? 2 : 0,
      events: [
        {
          minute: 10,
          type: "goal",
          team: fixture.homeId === flamengo.id ? "home" : "away",
          scorerId: scorer,
          scorerName: "Test",
        },
        {
          minute: 70,
          type: "goal",
          team: fixture.homeId === flamengo.id ? "home" : "away",
          scorerId: scorer,
          scorerName: "Test",
        },
      ],
      cards: [],
      injuries: [],
      highlights: [],
      ratings: [],
      substitutions: [],
      xgHome: 1.5,
      xgAway: 0.5,
      mvp: null,
    });
    const after = committed.libertadoresFixtures!.find((f) => f.id === fixture.id)!;
    expect(after.result?.homeGoals).toBe(fixture.homeId === flamengo.id ? 2 : 0);
    // El resto de partidos de esa fecha sí se resolvieron.
    const sameDate = committed.libertadoresFixtures!.filter((f) => f.date === fixture.date);
    expect(sameDate.every((f) => f.result)).toBe(true);
  }, 120000);
});

describe("cambios 16-12 · primer año real y procedimiento posterior", () => {
  it("supercopas e Intercontinental 2026/27 con participantes reales", () => {
    const qualification = prepareFaseLQualification({}, 2026);
    expect(qualification.realFirstYear).toBe(true);
    expect(qualification.supercups).toEqual(REAL_FIRST_YEAR_SUPERCUPS);
    expect(qualification.clubWorld).toEqual(REAL_FIRST_YEAR_INTERCONTINENTAL);
    expect(qualification.supercups["supercopa-es"]).toEqual(["bar", "atm", "rso", "rma"]);
    expect(qualification.supercups["supercoppa-it"]).toEqual(["int", "laz"]);
    expect(qualification.supercups["supertaca-pt"]).toEqual(["fcporto", "torreense"]);
    expect(qualification.supercups["saudi-super"]).toEqual([
      "alqadsiah",
      "alahli",
      "alnassr",
      "alkholood",
    ]);
    expect(qualification.clubWorld).toEqual([
      "psg",
      "palmeiras",
      "toluca",
      "mamelodisundowns",
      "alahli",
      "aucklandfc",
    ]);
  });

  it("2027/28 por procedimiento: Italia y Turquía a 2, Portugal finalista de copa", () => {
    const qualification = prepareFaseLQualification({}, 2027);
    expect(qualification.realFirstYear).toBe(false);
    expect(qualification.supercups["supercoppa-it"]).toHaveLength(2);
    expect(
      qualification.supercups["super-kupa-tr"] ?? qualification.supercups["supercopa-tr"] ?? [],
    ).toHaveLength(2);
    expect(qualification.clubWorld).toHaveLength(6);
  });
});
