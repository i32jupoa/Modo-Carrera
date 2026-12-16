/**
 * Fase M: render jsdom de la página europea parametrizada para las tres
 * competiciones (UCL/UEL/UECL) que antes eran tres rutas duplicadas.
 * Se comprueba mismo aspecto/comportamiento observable: estado sin
 * partida con su nombre, cabecera y color por competición, tabla,
 * partidos de la jornada y cuadro (UclBracketView en Champions,
 * EuropeanKnockoutBracket en Europa/Conference).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const storeMock = vi.hoisted(() => ({
  save: null as Record<string, unknown> | null,
  currentDate: "2026-09-15",
  saveSave: vi.fn(() => true),
  initializeEuropeanCompetition: vi.fn((save: unknown) => save),
  initializeChampionsCompetition: vi.fn((save: any) => ({
    ...save,
    ucl: {
      phase: "league",
      seasonNumber: 1,
      participants: Array.from({ length: 36 }, (_, i) => `equipo-${i + 1}`),
      table: Array.from({ length: 36 }, (_, i) => ({
        teamId: `equipo-${i + 1}`,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        points: 0,
      })),
      leaguePhaseTable: null,
      drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
      bracket: [],
    },
    uclFixtures: [],
  })),
  initializeFaseLCompetitions: vi.fn((save: unknown) => save),
  simulatePendingUCLThroughDay: vi.fn((save: unknown) => save),
  simulatePendingEuropeanThroughDay: vi.fn((save: unknown) => save),
}));

vi.mock("@/lib/store", () => ({
  loadSave: () => storeMock.save,
  saveSave: storeMock.saveSave,
  initializeEuropeanCompetition: storeMock.initializeEuropeanCompetition,
  initializeChampionsCompetition: storeMock.initializeChampionsCompetition,
  initializeFaseLCompetitions: storeMock.initializeFaseLCompetitions,
  simulatePendingUCLThroughDay: storeMock.simulatePendingUCLThroughDay,
  simulatePendingEuropeanThroughDay: storeMock.simulatePendingEuropeanThroughDay,
}));

vi.mock("@/store/playersStore", () => ({
  usePlayersStore: (selector: (s: { currentDate: string }) => unknown) =>
    selector({ currentDate: storeMock.currentDate }),
}));

vi.mock("@/components/MatchStatsModal", () => ({
  MatchStatsModal: () => null,
}));

import {
  EuropeanCompetitionPage,
  type EuropeanPageCompetition,
} from "@/components/competition/EuropeanCompetitionPage";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

const qa = (selector: string) => [...(container?.querySelectorAll(selector) ?? [])];
const byText = (selector: string, pattern: RegExp) =>
  qa(selector).find((el) => pattern.test(el.textContent ?? "")) ?? null;

function click(el: Element | null) {
  expect(el).toBeTruthy();
  act(() => (el as HTMLElement).click());
}

const CASES: Array<{
  competition: EuropeanPageCompetition;
  shortName: string;
  fullName: string;
  accentClass: string;
  bracketSubtitle: RegExp;
}> = [
  {
    competition: "ucl",
    shortName: "Champions League",
    fullName: "UEFA Champions League",
    accentClass: "text-blue-300",
    bracketSubtitle: /Champions League · Dos caminos|Camino a la final/,
  },
  {
    competition: "uel",
    shortName: "Europa League",
    fullName: "UEFA Europa League",
    accentClass: "text-orange-300",
    bracketSubtitle: /Europa League · Dos caminos/,
  },
  {
    competition: "uecl",
    shortName: "Conference League",
    fullName: "UEFA Conference League",
    accentClass: "text-green-300",
    bracketSubtitle: /Conference League · Dos caminos/,
  },
];

function fakeSave(competition: EuropeanPageCompetition) {
  const entry = (teamId: string, points: number) => ({
    teamId,
    played: 1,
    won: points === 3 ? 1 : 0,
    drawn: 0,
    lost: points === 3 ? 0 : 1,
    gf: points === 3 ? 2 : 0,
    ga: points === 3 ? 0 : 2,
    gd: points === 3 ? 2 : -2,
    points,
  });
  const state = {
    phase: "league",
    seasonNumber: 1,
    participants: ["mi-equipo", "rival"],
    table: [entry("mi-equipo", 3), entry("rival", 0)],
    leaguePhaseTable: null,
    drawState: { leagueDone: true, playoffDone: true, knockoutDone: false },
    bracket: [
      {
        id: "PO-1",
        round: "playoff",
        homeId: "mi-equipo",
        awayId: "rival",
        legOneMatchday: 200,
        legTwoMatchday: 207,
        isFinal: false,
      },
    ],
  };
  const fixtures = [
    {
      id: `${competition}-j1`,
      competition: "ucl",
      europeanCompetition: competition,
      league: "laliga",
      matchday: 60,
      round: "Jornada 1",
      homeId: "mi-equipo",
      awayId: "rival",
      result: { homeGoals: 2, awayGoals: 0 },
    },
  ];
  return {
    myTeamId: "mi-equipo",
    season: "2026/27",
    fixtures: {},
    cupFixtures: {},
    ucl: competition === "ucl" ? state : null,
    uel: competition === "uel" ? state : null,
    uecl: competition === "uecl" ? state : null,
    uclFixtures: competition === "ucl" ? fixtures : [],
    uelFixtures: competition === "uel" ? fixtures : [],
    ueclFixtures: competition === "uecl" ? fixtures : [],
  };
}

beforeEach(() => {
  storeMock.save = null;
  storeMock.currentDate = "2026-09-15";
  storeMock.initializeChampionsCompetition.mockClear();
  storeMock.saveSave.mockClear();
  storeMock.initializeEuropeanCompetition.mockClear();
  storeMock.simulatePendingUCLThroughDay.mockClear();
  storeMock.simulatePendingEuropeanThroughDay.mockClear();
});

afterEach(cleanup);

describe("EuropeanCompetitionPage (fase M)", () => {
  it.each(CASES)(
    "sin partida: estado con el nombre de $shortName",
    ({ competition, shortName }) => {
      render(createElement(EuropeanCompetitionPage, { competition }));
      expect(container?.textContent).toContain(`${shortName}: necesitas una partida`);
      expect(container?.textContent).not.toContain("Cargando");
    },
  );

  it.each(CASES)(
    "con partida: cabecera, tabla, partidos y cuadro de $fullName",
    ({ competition, fullName, accentClass, bracketSubtitle }) => {
      storeMock.save = fakeSave(competition);
      render(createElement(EuropeanCompetitionPage, { competition }));

      // Cabecera con nombre completo y color de la competición.
      const h1 = container?.querySelector("h1");
      expect(h1?.textContent).toBe(fullName);
      expect(container?.querySelector(`.${accentClass}`)?.textContent).toContain("Fase de Liga");

      // Tabla por defecto.
      expect(container?.textContent).toContain("Clasificación");
      // teamById con id desconocido cae a un club real (fallback histórico),
      // así que se comprueba la fila del usuario por su leyenda y puntos.
      expect(container?.textContent).toContain("Tu equipo");

      // Sincronización propia de cada competición al entrar.
      if (competition === "ucl") {
        expect(storeMock.simulatePendingUCLThroughDay).toHaveBeenCalledTimes(1);
        expect(storeMock.simulatePendingEuropeanThroughDay).not.toHaveBeenCalled();
        expect(storeMock.initializeEuropeanCompetition).not.toHaveBeenCalled();
      } else {
        expect(storeMock.simulatePendingEuropeanThroughDay).toHaveBeenCalledTimes(1);
        expect(storeMock.simulatePendingEuropeanThroughDay.mock.calls[0][1]).toBe(competition);
        expect(storeMock.simulatePendingUCLThroughDay).not.toHaveBeenCalled();
      }

      // Rondas clasificatorias dentro de cada europea (sin apartado propio).
      click(byText("button", /^Rondas clasificatorias$/));
      expect(container?.textContent).toContain("Rondas clasificatorias");

      // Partidos: jornada con el resultado del usuario.
      click(byText("button", /^Partidos$/));
      expect(container?.textContent).toContain("Jornada 1");
      expect(container?.textContent).toContain("Tu partido");
      expect(container?.textContent).toContain("2 – 0");

      // Cuadro: mismo título y subtítulo por competición.
      click(byText("button", /^Cuadro$/));
      expect(container?.textContent).toContain("Camino a la final");
      expect(container?.textContent).toMatch(bracketSubtitle);
    },
  );

  it("UEL/UECL sin estado se inicializan al entrar", () => {
    const save = fakeSave("uel");
    save.uel = null;
    storeMock.save = save;
    render(createElement(EuropeanCompetitionPage, { competition: "uel" }));
    expect(storeMock.initializeEuropeanCompetition).toHaveBeenCalledTimes(1);
    expect(storeMock.initializeEuropeanCompetition.mock.calls[0][1]).toBe("uel");
  });

  function fakePreDrawSave(competition: EuropeanPageCompetition) {
    const participants = Array.from({ length: 36 }, (_, i) => `equipo-${i + 1}`);
    const state = {
      phase: "league",
      seasonNumber: 1,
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
      leaguePhaseTable: null,
      drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
      bracket: [],
    };
    return {
      myTeamId: "equipo-1",
      season: "2026/27",
      fixtures: {},
      cupFixtures: {},
      ucl: competition === "ucl" ? state : null,
      uel: competition === "uel" ? state : null,
      uecl: competition === "uecl" ? state : null,
      uclFixtures: [],
      uelFixtures: [],
      ueclFixtures: [],
    } as Record<string, unknown>;
  }

  it.each(CASES)(
    "antes del sorteo de liga, $shortName enseña clasificados y bombos (36), sin tabla ni partidos",
    ({ competition }) => {
      storeMock.currentDate = "2026-08-01";
      storeMock.save = fakePreDrawSave(competition);
      render(createElement(EuropeanCompetitionPage, { competition }));
      expect(container?.textContent).toContain("Clasificados");
      expect(container?.textContent).toContain("Sorteo el");
      for (const pot of [1, 2, 3, 4]) {
        expect(container?.textContent).toContain(`Bombo ${pot}`);
      }
      expect(qa("[data-predraw-team]")).toHaveLength(36);
      expect(container?.textContent).not.toContain("Octavos directos");
      click(byText("button", /^Partidos$/));
      expect(container?.textContent).toContain("Clasificados");
      expect(container?.textContent).not.toContain("Jornada 1");
    },
  );

  it("Champions sin estado se inicializa al entrar y enseña clasificados como Europa/Conference", () => {
    storeMock.currentDate = "2026-08-01";
    const save = fakePreDrawSave("ucl");
    save.ucl = null;
    storeMock.save = save;
    render(createElement(EuropeanCompetitionPage, { competition: "ucl" }));
    expect(storeMock.initializeChampionsCompetition).toHaveBeenCalledTimes(1);
    expect(container?.textContent).toContain("Clasificados · Champions League");
    expect(qa("[data-predraw-team]")).toHaveLength(36);
  });

  it("con clasificatorias pendientes: directos + plazas pendientes, sin bombos inventados", () => {
    storeMock.currentDate = "2026-08-01";
    const save = fakePreDrawSave("ucl");
    save.faseL = {
      qualifyingFinalized: false,
      competitions: {},
      fixtures: [],
    };
    save.europeanQualification = {
      seasonStartYear: 2026,
      entrants: Array.from({ length: 29 }, (_, i) => ({
        teamId: `equipo-${i + 1}`,
        competition: "ucl",
        entry: "direct",
      })),
      qualifying: [
        { competition: "ucl", homeId: "equipo-30", awayId: "equipo-31", loserDestination: "uel" },
      ],
    };
    storeMock.save = save;
    render(createElement(EuropeanCompetitionPage, { competition: "ucl" }));
    expect(qa("[data-predraw-team]")).toHaveLength(29);
    expect(container?.textContent).toContain("Plazas pendientes (7)");
    expect(container?.textContent).not.toContain("Bombo 1");
  });

  it("rondas clasificatorias: cruces ocultos antes de su sorteo y visibles después", () => {
    const save = fakePreDrawSave("ucl");
    save.myTeamId = "equipo-9";
    save.faseL = {
      qualifyingFinalized: false,
      competitions: {
        "qualifying-ucl": {
          id: "qualifying-ucl",
          name: "Champions League · Rondas clasificatorias",
          kind: "qualifying",
          europeanCompetition: "ucl",
          participants: ["equipo-1", "equipo-2"],
          champion: null,
          phase: "qualifying",
        },
      },
      fixtures: [
        {
          id: "q1",
          faseLKind: "qualifying",
          faseLCompetition: "qualifying-ucl",
          europeanCompetition: "ucl",
          round: "Ronda clasificatoria",
          date: "2026-08-04",
          homeId: "equipo-1",
          awayId: "equipo-2",
        },
      ],
    };
    storeMock.save = save;
    storeMock.currentDate = "2026-07-01";
    render(createElement(EuropeanCompetitionPage, { competition: "ucl" }));
    click(byText("button", /^Rondas clasificatorias$/));
    expect(container?.textContent).toContain("Clasificados para el sorteo");
    expect(container?.textContent).toContain("Sorteo el");
    expect(container?.textContent).not.toContain("vs");

    cleanup();
    storeMock.currentDate = "2026-08-01";
    render(createElement(EuropeanCompetitionPage, { competition: "ucl" }));
    click(byText("button", /^Rondas clasificatorias$/));
    expect(container?.textContent).toContain("vs");
  });
});
