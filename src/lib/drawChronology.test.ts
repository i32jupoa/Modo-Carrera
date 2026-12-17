/**
 * Cronología permanente de sorteos (17-12-2026, reporte de Álvaro: el
 * último partido clasificatorio de Champions se jugaba después del
 * sorteo de grupos). Criterio: la fecha del sorteo no se mueve; las
 * rondas clasificatorias se adelantan y terminan antes del sorteo, con
 * descanso mínimo de 2 días libres y anti-spoiler.
 *
 * Causa raíz reproducida en 2027/28 con calendario completo: la reserva
 * protegida de la propia previa bloqueaba su fecha nominal y el
 * desplazamiento por descanso (±35 días, sin ventana) empujaba la vuelta
 * al 24/31 de agosto, tras el sorteo del 25/26. Tras la corrección las
 * previas caen en su fecha nominal (4/11 y 6/13 de agosto).
 */
import { describe, expect, it } from "vitest";
import { getAllTeams } from "@/data/teams";
import { uclCalendarForSeason } from "@/data/ucl";
import { europeanCalendar, europeanCalendarDate } from "@/data/europeanCompetitions";
import {
  europeanLeaguePhaseDrawDate,
  europeanQualifyingWindow,
  GROUP_DRAW_DATES,
  isEuropeanQualifyingComplete,
  knownLeaguePhaseParticipants,
  KNOCKOUT_DRAW_DATES,
  SUPERCUP_DRAW_DATES,
  type EuropeanCompetitionKey,
} from "@/lib/drawChronology";
import { addBusy, createFaseLState, type BusyDates } from "@/lib/faseL";
import { southAmericanDates } from "@/lib/southAmerica";
import { afcDates } from "@/lib/afc";
import {
  applyEuropeanLeagueDraw,
  applyUCLLeagueDraw,
  initializeFaseLCompetitions,
  migrateDrawChronologyInSave,
  type SaveGame,
} from "@/lib/store";
import {
  getInitialEuropeanQualification,
  prepareEuropeanQualificationForNextSeason,
  seededEuropeanCoefficientHistory,
} from "@/lib/season/europeanQualification";
import { prepareNextSeasonDomesticState } from "@/lib/season/promotionRelegation";
import { prepareFaseLQualification } from "@/lib/faseL";

const YEARS = Array.from({ length: 10 }, (_, i) => 2026 + i);
const EUROPEAN: EuropeanCompetitionKey[] = ["ucl", "uel", "uecl"];

describe("cronología nominal: clasificatorias antes del sorteo, sorteo fijo", () => {
  it("Europa: sorteo de previas < ida < vuelta < sorteo de fase liga < J1", () => {
    for (const year of YEARS) {
      for (const comp of EUROPEAN) {
        const window = europeanQualifyingWindow(comp, year);
        expect(window.qualifyingDrawDate < window.nominalLeg1).toBe(true);
        expect(window.nominalLeg1 < window.nominalLeg2).toBe(true);
        expect(window.nominalLeg2 <= window.deadline).toBe(true);
        expect(window.deadline < window.leaguePhaseDrawDate).toBe(true);
        // La fecha del sorteo es la de siempre: coincide con los
        // calendarios UEFA existentes, no se ha movido.
        const calendar = comp === "ucl" ? uclCalendarForSeason(year) : europeanCalendar(year);
        expect(europeanLeaguePhaseDrawDate(comp, year)).toBe(
          europeanCalendarDate(calendar.leagueDraw, year),
        );
        expect(window.leaguePhaseDrawDate < europeanCalendarDate(calendar.leagueDay[0], year)).toBe(
          true,
        );
        // Play-off/octavos: cada sorteo tras cerrar la ronda anterior.
        expect(calendar.leagueDay[calendar.leagueDay.length - 1] < calendar.playoffDraw).toBe(true);
        expect(calendar.playoffDraw < calendar.playoffLeg1).toBe(true);
        expect(calendar.playoffLeg2 < calendar.knockoutDraw).toBe(true);
        expect(calendar.knockoutDraw < calendar.r16Leg1).toBe(true);
      }
    }
  });

  it("Libertadores/Sudamericana/AFC: sorteo de grupos < grupos < sorteo de octavos < octavos", () => {
    for (const year of YEARS) {
      for (const comp of ["libertadores", "sudamericana"] as const) {
        const dates = southAmericanDates(year, comp);
        expect(GROUP_DRAW_DATES[comp](year) < dates.groups[0]).toBe(true);
        expect(dates.groups[dates.groups.length - 1] < KNOCKOUT_DRAW_DATES[comp](year)).toBe(true);
        expect(KNOCKOUT_DRAW_DATES[comp](year) < dates.r16[0]).toBe(true);
      }
      const afc = afcDates(year);
      expect(GROUP_DRAW_DATES.afc(year) < afc.groups[0]).toBe(true);
      expect(afc.groups[afc.groups.length - 1] < KNOCKOUT_DRAW_DATES.afc(year)).toBe(true);
      expect(KNOCKOUT_DRAW_DATES.afc(year) < afc.r16[0]).toBe(true);
    }
  });

  it("Concacaf y supercopas sorteadas: ningún cruce antes de su sorteo ni con descanso imposible", () => {
    const concacafTeams = Array.from({ length: 16 }, (_, i) => `concacaf-${i}`);
    const busy: BusyDates = new Map();
    // Calendario saturado alrededor de las fechas nominales para forzar
    // el desplazamiento por descanso en todas las competiciones.
    const saturate = (teamIds: string[], from: string, to: string) => {
      for (let date = from; date <= to; ) {
        for (const teamId of teamIds) addBusy(busy, teamId, date);
        const next = new Date(`${date}T12:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        date = next.toISOString().slice(0, 10);
      }
    };
    saturate(concacafTeams, "2027-09-01", "2027-10-31");
    const spain = ["es-1", "es-2", "es-3", "es-4"];
    const saudi = ["sa-1", "sa-2", "sa-3", "sa-4"];
    saturate(spain, "2028-01-20", "2028-02-20");
    saturate(saudi, "2027-12-01", "2028-01-15");
    const state = createFaseLState(
      {
        faseLQualification: {
          seasonStartYear: 2027,
          supercups: { "supercopa-es": spain, "saudi-super": saudi },
          concacaf: concacafTeams,
          clubWorld: [],
        },
      } as never,
      2027,
      busy,
    );
    const concacaf = state.fixtures.filter((f) => f.faseLKind === "concacaf");
    expect(concacaf.length).toBeGreaterThan(0);
    for (const fixture of concacaf) {
      expect(fixture.date! > GROUP_DRAW_DATES.concacaf(2027)).toBe(true);
    }
    for (const [id, draw] of [
      ["supercopa-es", SUPERCUP_DRAW_DATES["supercopa-es"](2027)],
      ["saudi-super", SUPERCUP_DRAW_DATES["saudi-super"](2027)],
    ] as const) {
      const semis = state.fixtures.filter(
        (f) => f.faseLCompetition === id && f.faseLStage === "sf",
      );
      expect(semis).toHaveLength(2);
      for (const fixture of semis) expect(fixture.date! > draw).toBe(true);
    }
  });

  it("previas europeas con calendario saturado: dentro de la ventana, nunca tras el sorteo", () => {
    for (const comp of EUROPEAN) {
      const window = europeanQualifyingWindow(comp, 2027);
      const teams = Array.from({ length: 8 }, (_, i) => `${comp}-q-${i}`);
      const busy: BusyDates = new Map();
      // Todo agosto ocupado salvo huecos escasos: el desplazamiento debe
      // adelantar la previa dentro de la ventana, no empujarla al sorteo.
      for (let day = 1; day <= 31; day++) {
        const date = `2027-08-${String(day).padStart(2, "0")}`;
        if (date === "2027-08-18" || date === "2027-08-22") continue;
        for (const teamId of teams) addBusy(busy, teamId, date);
      }
      const ties = [0, 1, 2, 3].map((i) => ({
        competition: comp,
        homeId: teams[i * 2],
        awayId: teams[i * 2 + 1],
        loserDestination: "out" as const,
      }));
      const state = createFaseLState(
        {
          faseLQualification: {
            seasonStartYear: 2027,
            supercups: {},
            concacaf: [],
            clubWorld: [],
          },
          europeanQualification: {
            seasonStartYear: 2027,
            ucl: [],
            uel: [],
            uecl: [],
            qualifying: ties,
          },
        } as never,
        2027,
        busy,
      );
      const fixtures = state.fixtures.filter((f) => f.faseLKind === "qualifying");
      expect(fixtures).toHaveLength(8);
      for (const fixture of fixtures) {
        expect(fixture.date! >= window.notBefore).toBe(true);
        expect(fixture.date! <= window.deadline).toBe(true);
        expect(fixture.date! < window.leaguePhaseDrawDate).toBe(true);
      }
    }
  });
});

describe("anti-spoiler de clasificados antes del sorteo", () => {
  it("con previas sin cerrar solo se enseñan directos y plazas pendientes", () => {
    const save = {
      faseL: { fixtures: [], qualifyingFinalized: false },
      europeanQualification: {
        seasonStartYear: 2027,
        entrants: [
          { teamId: "direct-1", competition: "ucl" as const, entry: "direct" as const },
          { teamId: "direct-2", competition: "ucl" as const, entry: "direct" as const },
          { teamId: "qualifying-1", competition: "ucl" as const, entry: "qualifying" as const },
        ],
        qualifying: [{ competition: "ucl" as const }],
      },
    };
    const known = knownLeaguePhaseParticipants(save, "ucl", 2027, [
      "direct-1",
      "direct-2",
      "provisional-winner",
    ]);
    expect(known.participants).toEqual(["direct-1", "direct-2"]);
    expect(known.pendingSlots).toBe(34);
    expect(known.qualifyingPending).toBe(true);
    const closed = knownLeaguePhaseParticipants(
      { ...save, faseL: { fixtures: [], qualifyingFinalized: true } },
      "ucl",
      2027,
      ["direct-1", "direct-2", "real-winner"],
    );
    expect(closed.participants).toContain("real-winner");
    expect(closed.pendingSlots).toBe(0);
  });
});

describe("temporada realista 2027/28 con calendario completo", () => {
  it("las 86 previas terminan antes del sorteo, en fecha nominal y con 2 días libres", () => {
    const byName = (name: string) => getAllTeams().find((t) => t.name === name)!;
    const spain = [
      "FC Barcelona",
      "Real Madrid",
      "Villarreal CF",
      "Atlético de Madrid",
      "Real Betis",
      "Real Sociedad",
      "Celta",
      "Getafe CF",
    ].map((name) => byName(name).id);
    const rest = getAllTeams()
      .filter((t) => t.league === "laliga" && !spain.includes(t.id))
      .map((t) => t.id);
    const standings = [...spain, ...rest].map((teamId, i) => ({
      teamId,
      position: i + 1,
      points: 100 - i * 3,
      gd: 50 - i,
      gf: 80 - i,
      won: 30 - i,
      played: 38,
    }));
    const base: any = {
      version: 2,
      myTeamId: byName("Atlético de Madrid").id,
      myLeague: "laliga",
      season: "2026/27",
      teamLeagueOverrides: {},
      fixtures: {},
      standings: { laliga: standings },
      cupFixtures: {},
      cupChampion: { laliga: byName("Getafe CF").id },
      uclChampion: null,
      uelChampion: null,
      ueclChampion: null,
      uclFixtures: [],
      uelFixtures: [],
      ueclFixtures: [],
      associationCoefficientHistory: seededEuropeanCoefficientHistory([]).history,
    };
    const snapshot = (prepareEuropeanQualificationForNextSeason(base) as any)
      .europeanQualification;
    const faseLQualification = prepareFaseLQualification(base, 2027);
    const domestic = prepareNextSeasonDomesticState(base, undefined, snapshot, faseLQualification);
    const save: any = {
      ...base,
      season: "2027/28",
      currentDate: "2027-07-01",
      fixtures: domestic.fixtures,
      standings: domestic.standings,
      cupFixtures: domestic.cupFixtures,
      cupChampion: domestic.cupChampion,
      teamLeagueOverrides: domestic.teamLeagueOverrides,
      myLeague: domestic.myLeague,
      europeanQualification: snapshot,
      faseLQualification,
      faseL: null,
      ucl: { participants: snapshot.ucl },
      uel: { participants: snapshot.uel },
      uecl: { participants: snapshot.uecl },
      libertadores: null,
      sudamericana: null,
      afc: null,
      libertadoresFixtures: [],
      sudamericanaFixtures: [],
      afcFixtures: [],
    };
    initializeFaseLCompetitions(save as SaveGame);
    const qualifying = (save.faseL.fixtures as any[]).filter(
      (f) => f.faseLKind === "qualifying",
    );
    expect(qualifying).toHaveLength(86);
    for (const comp of EUROPEAN) {
      const window = europeanQualifyingWindow(comp, 2027);
      const fixtures = qualifying.filter((f) => f.europeanCompetition === comp);
      const dates = [...new Set(fixtures.map((f) => f.date))].sort();
      expect(dates).toEqual([window.nominalLeg1, window.nominalLeg2]);
      expect(dates[dates.length - 1] < window.leaguePhaseDrawDate).toBe(true);
    }
    // Descanso mínimo de 2 días libres de cada previa contra liga y
    // resto de Fase L (supercopas incluidas).
    const all: Array<{ date: string; homeId: string; awayId: string; qualifying: boolean }> = [];
    for (const list of Object.values<any>(save.fixtures)) {
      for (const f of list) if (f.date) all.push({ ...f, qualifying: false });
    }
    for (const f of save.faseL.fixtures) {
      if (f.date) all.push({ ...f, qualifying: f.faseLKind === "qualifying" });
    }
    const byTeam = new Map<string, typeof all>();
    for (const fixture of all) {
      for (const teamId of [fixture.homeId, fixture.awayId]) {
        const list = byTeam.get(teamId) ?? [];
        list.push(fixture);
        byTeam.set(teamId, list);
      }
    }
    const violations: string[] = [];
    for (const [teamId, list] of byTeam) {
      const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
      for (let i = 1; i < sorted.length; i++) {
        if (!sorted[i].qualifying && !sorted[i - 1].qualifying) continue;
        const gap =
          (Date.parse(`${sorted[i].date}T12:00:00Z`) -
            Date.parse(`${sorted[i - 1].date}T12:00:00Z`)) /
          86_400_000;
        if (gap - 1 < 2) violations.push(`${teamId}: ${sorted[i - 1].date} -> ${sorted[i].date}`);
      }
    }
    expect(violations).toEqual([]);
  }, 120_000);
});

function guardSave(comp: EuropeanCompetitionKey, qualifyingPlayed: boolean): SaveGame {
  const initial = getInitialEuropeanQualification(2026);
  const participants = initial[comp];
  const state = {
    phase: "league",
    seasonNumber: 2,
    participants,
    table: participants.map((teamId) => ({
      teamId,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: 0,
    })),
    drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
    leaguePhaseTable: null,
    bracket: [],
  };
  return {
    season: "2027/28",
    myTeamId: participants[0],
    [comp]: state,
    [`${comp}Fixtures`]: [],
    faseL: {
      seasonStartYear: 2027,
      competitions: {},
      fixtures: [
        {
          id: `qualifying-${comp}-qualifying-1-l2`,
          date: "2027-08-31",
          homeId: "qualifying-home",
          awayId: "qualifying-away",
          faseLKind: "qualifying",
          europeanCompetition: comp,
          ...(qualifyingPlayed ? { result: { homeGoals: 1, awayGoals: 0 } } : {}),
        },
      ],
      prizesAwarded: [],
      qualifyingFinalized: qualifyingPlayed,
    },
  } as unknown as SaveGame;
}

describe("guarda de sorteo: sin previas cerradas no hay sorteo de fase liga", () => {
  it("Champions, Europa y Conference posponen el sorteo con previa pendiente", () => {
    for (const comp of EUROPEAN) {
      const save = guardSave(comp, false);
      expect(isEuropeanQualifyingComplete(save as never, comp)).toBe(false);
      const drawn =
        comp === "ucl" ? applyUCLLeagueDraw(save) : applyEuropeanLeagueDraw(save, comp);
      expect((drawn as any)[comp].drawState.leagueDone).toBe(false);
      expect(((drawn as any)[`${comp}Fixtures`] ?? []).length).toBe(0);
    }
  });

  it("con la previa jugada el sorteo se celebra con normalidad", () => {
    const save = guardSave("ucl", true);
    const drawn = applyUCLLeagueDraw(save);
    expect(drawn.ucl?.drawState.leagueDone).toBe(true);
    expect(drawn.uclFixtures.filter((f) => f.round?.startsWith("Jornada"))).toHaveLength(144);
  });
});

function migrationSave(options: {
  currentDate: string;
  leaguePlayed?: boolean;
  drawDone?: boolean;
}): SaveGame {
  const initial = getInitialEuropeanQualification(2026);
  const participants = initial.ucl;
  return {
    season: "2027/28",
    currentDate: options.currentDate,
    myTeamId: participants[0],
    myLeague: "laliga",
    fixtures: {},
    cupFixtures: {},
    teamLeagueOverrides: {},
    ucl: {
      phase: "league",
      seasonNumber: 2,
      participants,
      table: participants.map((teamId) => ({
        teamId,
        played: options.leaguePlayed ? 1 : 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        points: 0,
      })),
      drawState: {
        leagueDone: options.drawDone ?? true,
        playoffDone: false,
        knockoutDone: false,
      },
      leaguePhaseTable: null,
      bracket: [],
    },
    uclFixtures:
      options.drawDone === false
        ? []
        : [
            {
              id: "ucl-j1-1",
              round: "Jornada 1",
              matchday: 76,
              homeId: participants[0],
              awayId: participants[1],
              ...(options.leaguePlayed ? { result: { homeGoals: 2, awayGoals: 0 } } : {}),
            },
          ],
    faseL: {
      seasonStartYear: 2027,
      competitions: {
        "qualifying-ucl": {
          id: "qualifying-ucl",
          name: "Champions League · Rondas clasificatorias",
          kind: "qualifying",
          participants: ["qualifying-home", "qualifying-away"],
          champion: null,
          phase: "qualifying",
          europeanCompetition: "ucl",
        },
      },
      fixtures: [
        {
          id: "qualifying-ucl-qualifying-1-l1",
          date: "2027-08-04",
          homeId: "qualifying-home",
          awayId: "qualifying-away",
          faseLKind: "qualifying",
          faseLCompetition: "qualifying-ucl",
          europeanCompetition: "ucl",
          result: { homeGoals: 1, awayGoals: 1 },
        },
        {
          id: "qualifying-ucl-qualifying-1-l2",
          date: "2027-08-31",
          homeId: "qualifying-away",
          awayId: "qualifying-home",
          faseLKind: "qualifying",
          faseLCompetition: "qualifying-ucl",
          europeanCompetition: "ucl",
        },
      ],
      prizesAwarded: [],
      qualifyingFinalized: false,
    },
  } as unknown as SaveGame;
}

describe("migración de save antiguo", () => {
  it("sorteo celebrado con previa pendiente: se deshace y la previa se adelanta antes del sorteo", () => {
    const save = migrationSave({ currentDate: "2027-08-20" });
    expect(migrateDrawChronologyInSave(save)).toBe(true);
    expect(save.ucl?.drawState.leagueDone).toBe(false);
    expect(save.uclFixtures).toHaveLength(0);
    const leg2 = save.faseL!.fixtures.find((f) => f.id.endsWith("-l2"))!;
    expect(leg2.date! < europeanLeaguePhaseDrawDate("ucl", 2027)).toBe(true);
    expect(leg2.date! >= "2027-08-07").toBe(true);
    // Idempotente.
    expect(migrateDrawChronologyInSave(save)).toBe(false);
  });

  it("save ya pasado de la fecha del sorteo: la previa se adelanta a su ventana igualmente", () => {
    const save = migrationSave({ currentDate: "2027-08-27" });
    expect(migrateDrawChronologyInSave(save)).toBe(true);
    expect(save.ucl?.drawState.leagueDone).toBe(false);
    const leg2 = save.faseL!.fixtures.find((f) => f.id.endsWith("-l2"))!;
    expect(leg2.date! < europeanLeaguePhaseDrawDate("ucl", 2027)).toBe(true);
  });

  it("fase liga ya jugada: la temporada termina como empezó, sin reescribir nada", () => {
    const save = migrationSave({ currentDate: "2027-09-20", leaguePlayed: true });
    expect(migrateDrawChronologyInSave(save)).toBe(false);
    expect(save.ucl?.drawState.leagueDone).toBe(true);
    expect(save.faseL!.fixtures.find((f) => f.id.endsWith("-l2"))!.date).toBe("2027-08-31");
  });

  it("cruce de Concacaf fechado antes de su sorteo se mueve a después", () => {
    const save = migrationSave({ currentDate: "2027-08-01", drawDone: false });
    (save.faseL!.fixtures as any[]).push({
      id: "concacaf-r16-1-l1",
      date: "2027-08-20",
      homeId: "concacaf-home",
      awayId: "concacaf-away",
      faseLKind: "concacaf",
      faseLCompetition: "concacaf",
      faseLStage: "r16",
    });
    // La previa de Champions también se adelanta en esta migración.
    expect(migrateDrawChronologyInSave(save)).toBe(true);
    const fixture = save.faseL!.fixtures.find((f) => f.id === "concacaf-r16-1-l1")!;
    expect(fixture.date! > GROUP_DRAW_DATES.concacaf(2027)).toBe(true);
  });
});
