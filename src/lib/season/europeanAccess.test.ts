import { describe, expect, it } from "vitest";
import { getAllTeams } from "@/data/teams";
import { advanceFaseL, createFaseLState, finalizeEuropeanQualifying } from "@/lib/faseL";
import { migrateEuropeanAccessInSave, type SaveGame } from "@/lib/store";
import {
  getInitialEuropeanQualification,
  prepareEuropeanQualificationForNextSeason,
  recalculateEuropeanQualificationForCurrentSeason,
  seededEuropeanCoefficientHistory,
  selectEuropeanParticipants,
} from "./europeanQualification";
import { getLeaguePositionZones } from "./leaguePositionZones";

const byName = (name: string) => {
  const team = getAllTeams().find((candidate) => candidate.name === name);
  if (!team) throw new Error(`Equipo no encontrado: ${name}`);
  return team;
};

const SPAIN_ORDER = [
  "FC Barcelona",
  "Real Madrid",
  "Villarreal CF",
  "Atlético de Madrid",
  "Real Betis",
  "Real Sociedad",
  "Celta",
  "Getafe CF",
];

function spainStandings() {
  const ordered = SPAIN_ORDER.map((name) => byName(name).id);
  const rest = getAllTeams()
    .filter((team) => team.league === "laliga" && !ordered.includes(team.id))
    .map((team) => team.id);
  return [...ordered, ...rest].map((teamId, index) => ({
    teamId,
    position: index + 1,
    points: 100 - index * 3,
    gd: 50 - index,
    gf: 80 - index,
    won: 30 - index,
    played: 38,
  }));
}

function baseSave(overrides: Record<string, unknown> = {}): SaveGame {
  return {
    version: 2,
    myTeamId: byName("Atlético de Madrid").id,
    myLeague: "laliga",
    season: "2026/27",
    teamLeagueOverrides: {},
    fixtures: {},
    standings: { laliga: spainStandings() },
    cupFixtures: {},
    cupChampion: { laliga: byName("Getafe CF").id },
    uclChampion: null,
    uelChampion: null,
    ueclChampion: null,
    uclFixtures: [],
    uelFixtures: [],
    ueclFixtures: [],
    associationCoefficientHistory: seededEuropeanCoefficientHistory([]).history,
    ...overrides,
  } as unknown as SaveGame;
}

describe("acceso europeo real", () => {
  it("snapshot inicial 2026/27: España 3ª, EPS Inglaterra/España y 36/36/36", () => {
    const initial = getInitialEuropeanQualification(2026);
    expect(initial.associationRanking.slice(0, 5)).toEqual([
      "premier",
      "seriea",
      "laliga",
      "bundesliga",
      "ligue1",
    ]);
    expect(initial.epsAssociationIds).toEqual(["premier", "laliga"]);
    expect(initial.accessVersion).toBe(2);
    for (const competition of ["ucl", "uel", "uecl"] as const) {
      expect(initial[competition]).toHaveLength(36);
      expect(new Set(initial[competition]).size).toBe(36);
    }
    const betis = initial.entrants?.find((e) => e.teamId === byName("Real Betis").id);
    expect(betis).toMatchObject({ competition: "ucl", entry: "direct", source: "eps" });
  });

  it("historial sembrado quinquenal con coeficientes reales", () => {
    const { history } = seededEuropeanCoefficientHistory([]);
    expect(history.map((item) => item.seasonStartYear)).toEqual([2021, 2022, 2023, 2024, 2025]);
    const spainTotal = history.reduce(
      (sum, item) => sum + (item.pointsByAssociation.laliga ?? 0),
      0,
    );
    expect(spainTotal).toBeCloseTo(94.453, 2);
    // Idempotente y reescala una sola vez temporadas de la escala antigua.
    const old = seededEuropeanCoefficientHistory([
      { seasonStartYear: 2026, pointsByAssociation: { laliga: 10 } },
    ]);
    const again = seededEuropeanCoefficientHistory(old.history);
    expect(again.changed).toBe(false);
    expect(
      again.history.find((item) => item.seasonStartYear === 2026)?.pointsByAssociation.laliga,
    ).toBe(16);
  });

  it("zonas España sin EPS: 1º-4º Champions, 5º Europa, 6º previa Conference, copa 8º Europa", () => {
    const save = baseSave();
    const zones = getLeaguePositionZones(save, "laliga", spainStandings());
    for (const name of SPAIN_ORDER.slice(0, 4)) {
      expect(zones.get(byName(name).id)).toContain("champions");
      expect(zones.get(byName(name).id)).not.toContain("champions-qualifier");
    }
    expect(zones.get(byName("Real Betis").id)).toContain("europa");
    expect(zones.get(byName("Real Sociedad").id)).toContain("conference-qualifier");
    expect(zones.get(byName("Celta").id) ?? []).not.toContain("conference-qualifier");
    expect(zones.get(byName("Getafe CF").id)).toContain("europa");
  });

  it("zonas España con EPS proyectado: el 5º pasa a Champions directa y todo corre", () => {
    const spanish = SPAIN_ORDER.map((name) => byName(name).id);
    const english = ["Arsenal", "Manchester City", "Man Utd", "Liverpool"].map(
      (name) => byName(name).id,
    );
    const french = ["Paris SG", "RC Lens", "LOSC Lille", "OM"].map((name) => byName(name).id);
    const german = ["FC Bayern München", "Borussia Dortmund", "RB Leipzig", "VfB Stuttgart"].map(
      (name) => byName(name).id,
    );
    const fixtures = Array.from({ length: 60 }, (_, index) => ({
      id: `eps-${index}`,
      homeId: index % 2 === 0 ? spanish[index % spanish.length] : english[index % english.length],
      awayId: index % 2 === 0 ? french[index % french.length] : german[index % german.length],
      result: { homeGoals: 3, awayGoals: 0 },
    }));
    const initial = getInitialEuropeanQualification(2026);
    const save = baseSave({
      uclFixtures: fixtures,
      ucl: { participants: initial.ucl },
      uel: { participants: initial.uel },
      uecl: { participants: initial.uecl },
    });
    const projection = selectEuropeanParticipants(save as never);
    expect(projection.epsAssociationIds).toContain("laliga");
    const zones = getLeaguePositionZones(save, "laliga", spainStandings());
    expect(zones.get(byName("Real Betis").id)).toContain("champions");
    expect(zones.get(byName("Real Sociedad").id)).toContain("europa");
    expect(zones.get(byName("Celta").id)).toContain("conference-qualifier");
    expect(zones.get(byName("Getafe CF").id)).toContain("europa");
  });

  it("cierre de temporada: EPS por coeficiente final y España sin previa", () => {
    const english = ["Arsenal", "Manchester City"].map((name) => byName(name).id);
    const german = ["FC Bayern München", "Borussia Dortmund"].map((name) => byName(name).id);
    const spanish = SPAIN_ORDER.slice(0, 4).map((name) => byName(name).id);
    const french = ["Paris SG", "RC Lens"].map((name) => byName(name).id);
    const fixtures = Array.from({ length: 40 }, (_, index) => ({
      id: `final-${index}`,
      homeId: index % 2 === 0 ? english[index % 2] : german[index % 2],
      awayId: index % 2 === 0 ? spanish[index % spanish.length] : french[index % 2],
      result: { homeGoals: 2, awayGoals: 0 },
    }));
    const prepared = prepareEuropeanQualificationForNextSeason(
      baseSave({ uclFixtures: fixtures }) as never,
    ) as SaveGame;
    const snapshot = prepared.europeanQualification!;
    expect(snapshot.seasonStartYear).toBe(2027);
    expect(snapshot.accessVersion).toBe(2);
    expect(snapshot.epsAssociationIds).toEqual(["premier", "bundesliga"]);
    const spainEntrants = (snapshot.entrants ?? []).filter((e) => e.associationId === "laliga");
    expect(
      spainEntrants.filter((e) => e.competition === "ucl" && e.entry === "qualifying"),
    ).toHaveLength(0);
    expect(
      spainEntrants.filter((e) => e.competition === "ucl" && e.entry === "direct"),
    ).toHaveLength(4);
    expect(snapshot.ucl).toHaveLength(36);
    expect(snapshot.uel).toHaveLength(36);
    expect(snapshot.uecl).toHaveLength(36);
  });
});

function oldSnapshotSave(qualifyingPlayed: boolean): SaveGame {
  const spainIds = SPAIN_ORDER.map((name) => byName(name).id);
  const entrants = [
    ...spainIds.slice(0, 3).map((teamId, index) => ({
      teamId,
      associationId: "laliga",
      competition: "ucl" as const,
      entry: "direct" as const,
      meritPosition: index + 1,
    })),
    {
      teamId: spainIds[3],
      associationId: "laliga",
      competition: "ucl" as const,
      entry: "qualifying" as const,
      meritPosition: 4,
    },
    {
      teamId: spainIds[4],
      associationId: "laliga",
      competition: "uel" as const,
      entry: "direct" as const,
      meritPosition: 5,
    },
    {
      teamId: spainIds[5],
      associationId: "laliga",
      competition: "uel" as const,
      entry: "qualifying" as const,
      meritPosition: 6,
    },
    {
      teamId: spainIds[6],
      associationId: "laliga",
      competition: "uecl" as const,
      entry: "direct" as const,
      meritPosition: 7,
    },
  ];
  const rival = byName("Fenerbahçe").id;
  return baseSave({
    season: "2027/28",
    currentDate: "2027-07-15",
    standings: {},
    cupChampion: {},
    leagueCalendarVersion: 4,
    associationCoefficientHistory: [
      {
        seasonStartYear: 2026,
        pointsByAssociation: {
          premier: 24,
          seriea: 22,
          bundesliga: 20,
          ligue1: 18,
          laliga: 12,
        },
        scaleVersion: 2,
      },
    ],
    europeanQualification: {
      seasonStartYear: 2027,
      ucl: [...spainIds.slice(0, 4), ...Array.from({ length: 32 }, (_, i) => `old-ucl-${i}`)],
      uel: [...spainIds.slice(4, 6), ...Array.from({ length: 34 }, (_, i) => `old-uel-${i}`)],
      uecl: [spainIds[6], ...Array.from({ length: 35 }, (_, i) => `old-uecl-${i}`)],
      associationRanking: ["premier", "seriea", "bundesliga", "ligue1", "laliga"],
      associationScores: {},
      entrants,
      qualifying: [
        {
          competition: "ucl",
          round: "Playoff clasificatorio",
          homeId: spainIds[3],
          awayId: rival,
          leg1: [0, 0],
          leg2: [0, 0],
          winnerId: spainIds[3],
          loserDestination: "uel",
        },
      ],
    },
    faseL: {
      seasonStartYear: 2027,
      competitions: {
        "qualifying-ucl": {
          id: "qualifying-ucl",
          name: "Champions League · Rondas clasificatorias",
          kind: "qualifying",
          participants: [spainIds[3], rival],
          champion: null,
          phase: "qualifying",
          europeanCompetition: "ucl",
        },
        "supercopa-es": {
          id: "supercopa-es",
          name: "Supercopa de España",
          kind: "supercup",
          participants: spainIds.slice(0, 4),
          champion: null,
          phase: "sf",
        },
      },
      fixtures: [
        {
          id: "qualifying-ucl-qualifying-1-l1",
          competition: "cup",
          league: "qualifying-ucl",
          matchday: 1,
          round: "Ronda clasificatoria · Ida",
          date: "2027-08-04",
          homeId: spainIds[3],
          awayId: rival,
          faseLCompetition: "qualifying-ucl",
          faseLKind: "qualifying",
          europeanCompetition: "ucl",
          ...(qualifyingPlayed ? { result: { homeGoals: 2, awayGoals: 0 } } : {}),
        },
        {
          id: "supercopa-es-sf-1",
          competition: "cup",
          league: "supercopa-es",
          matchday: 1,
          round: "Semifinales",
          date: "2028-02-02",
          homeId: spainIds[0],
          awayId: spainIds[1],
          faseLCompetition: "supercopa-es",
          faseLKind: "supercup",
        },
      ],
      prizesAwarded: [],
      qualifyingFinalized: false,
    },
    ucl: {
      phase: "league",
      participants: [
        ...spainIds.slice(0, 4),
        ...Array.from({ length: 32 }, (_, i) => `old-ucl-${i}`),
      ],
      table: [],
      drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
    },
    drawCeremonies: {
      "2027:qualifying-ucl": { seasonStartYear: 2027, date: "2027-07-28", done: true },
    },
  });
}

describe("migración de save antiguo con previa española", () => {
  it("recalcula snapshot, Fase L, sorteos y calendario si la previa no se jugó", () => {
    const save = oldSnapshotSave(false);
    const atletico = byName("Atlético de Madrid").id;
    expect(migrateEuropeanAccessInSave(save)).toBe(true);
    const snapshot = save.europeanQualification!;
    expect(snapshot.accessVersion).toBe(2);
    expect(snapshot.associationRanking.indexOf("laliga")).toBeLessThan(4);
    const atleticoEntrant = snapshot.entrants?.find((e) => e.teamId === atletico);
    expect(atleticoEntrant).toMatchObject({ competition: "ucl", entry: "direct" });
    expect(
      snapshot.entrants?.filter(
        (e) => e.associationId === "laliga" && e.competition === "ucl" && e.entry === "qualifying",
      ),
    ).toHaveLength(0);
    expect(snapshot.ucl).toHaveLength(36);
    expect(snapshot.uel).toHaveLength(36);
    expect(snapshot.uecl).toHaveLength(36);
    // Fase L: previa reconstruida sin el Atlético y supercopa intacta.
    const qualifyingFixtures = (save.faseL?.fixtures ?? []).filter(
      (fixture) => fixture.faseLKind === "qualifying",
    );
    expect(qualifyingFixtures.length).toBeGreaterThan(0);
    expect(
      qualifyingFixtures.filter((fixture) => fixture.europeanCompetition === "ucl"),
    ).toHaveLength(14);
    expect(
      qualifyingFixtures.some(
        (fixture) =>
          fixture.europeanCompetition === "ucl" &&
          (fixture.homeId === atletico || fixture.awayId === atletico),
      ),
    ).toBe(false);
    expect((save.faseL?.fixtures ?? []).some((fixture) => fixture.id === "supercopa-es-sf-1")).toBe(
      true,
    );
    expect((save as any).ucl.participants).toEqual(snapshot.ucl);
    expect((save as any).drawCeremonies["2027:qualifying-ucl"]).toBeUndefined();
    expect(save.leagueCalendarVersion).toBe(3);
    expect(save.associationCoefficientHistory?.length).toBeGreaterThanOrEqual(6);
    // Idempotente.
    expect(migrateEuropeanAccessInSave(save)).toBe(false);
  });

  it("si la previa ya se jugó, termina como empezó y solo siembra el historial", () => {
    const save = oldSnapshotSave(true);
    const atletico = byName("Atlético de Madrid").id;
    migrateEuropeanAccessInSave(save);
    const snapshot = save.europeanQualification!;
    expect(snapshot.accessMigrationDeferred).toBe(true);
    expect(snapshot.entrants?.find((e) => e.teamId === atletico)).toMatchObject({
      competition: "ucl",
      entry: "qualifying",
    });
    expect(
      (save.faseL?.fixtures ?? []).some(
        (fixture) => fixture.id === "qualifying-ucl-qualifying-1-l1" && fixture.result,
      ),
    ).toBe(true);
    expect(save.associationCoefficientHistory?.length).toBeGreaterThanOrEqual(6);
  });

  it("recalculo histórico directo: el 4º español pasa a directo", () => {
    const save = oldSnapshotSave(false);
    const recalculated = recalculateEuropeanQualificationForCurrentSeason(save as never)!;
    expect(recalculated.seasonStartYear).toBe(2027);
    expect(
      recalculated.entrants?.find((e) => e.teamId === byName("Atlético de Madrid").id),
    ).toMatchObject({ competition: "ucl", entry: "direct" });
  });
});

describe("Fase L con pools reales 29+14 / 13+32 / 0+40", () => {
  it("cierra las previas en 36/36/36 únicos conservando directos", () => {
    const direct = {
      ucl: Array.from({ length: 29 }, (_, i) => `direct-ucl-${i}`),
      uel: Array.from({ length: 13 }, (_, i) => `direct-uel-${i}`),
      uecl: [] as string[],
    };
    const pools = {
      ucl: Array.from({ length: 14 }, (_, i) => `pool-ucl-${i}`),
      uel: Array.from({ length: 32 }, (_, i) => `pool-uel-${i}`),
      uecl: Array.from({ length: 40 }, (_, i) => `pool-uecl-${i}`),
    };
    const entrants = (["ucl", "uel", "uecl"] as const).flatMap((competition) => [
      ...direct[competition].map((teamId) => ({
        teamId,
        associationId: "test",
        competition,
        entry: "direct" as const,
        meritPosition: 1,
      })),
      ...pools[competition].map((teamId) => ({
        teamId,
        associationId: "test",
        competition,
        entry: "qualifying" as const,
        meritPosition: 2,
      })),
    ]);
    const ties = (competition: "ucl" | "uel" | "uecl", loserDestination: "uel" | "uecl" | "out") =>
      Array.from({ length: pools[competition].length / 2 }, (_, i) => ({
        competition,
        round: "Playoff clasificatorio",
        homeId: pools[competition][i * 2],
        awayId: pools[competition][i * 2 + 1],
        leg1: [0, 0] as [number, number],
        leg2: [0, 0] as [number, number],
        winnerId: pools[competition][i * 2],
        loserDestination,
      }));
    const save: any = {
      europeanQualification: {
        seasonStartYear: 2027,
        ucl: [...direct.ucl, ...pools.ucl.slice(0, 7)],
        uel: [...direct.uel, ...pools.ucl.slice(7), ...pools.uel.slice(0, 16)],
        uecl: [...pools.uel.slice(16), ...pools.uecl.slice(0, 20)],
        associationRanking: [],
        associationScores: {},
        entrants,
        qualifying: [...ties("ucl", "uel"), ...ties("uel", "uecl"), ...ties("uecl", "out")],
      },
    };
    const state = createFaseLState(save, 2027);
    save.faseL = state;
    const qualifyingFixtures = state.fixtures.filter((f) => f.faseLKind === "qualifying");
    expect(qualifyingFixtures).toHaveLength(86);
    expect(finalizeEuropeanQualifying(save)).toBeNull();
    advanceFaseL(state, "2027-08-25");
    expect(qualifyingFixtures.every((f) => f.result)).toBe(true);
    const lists = finalizeEuropeanQualifying(save)!;
    expect(lists.ucl).toHaveLength(36);
    expect(lists.uel).toHaveLength(36);
    expect(lists.uecl).toHaveLength(36);
    expect(new Set([...lists.ucl, ...lists.uel, ...lists.uecl]).size).toBe(108);
    for (const id of direct.ucl) expect(lists.ucl).toContain(id);
    for (const id of direct.uel) expect(lists.uel).toContain(id);
  });
});
