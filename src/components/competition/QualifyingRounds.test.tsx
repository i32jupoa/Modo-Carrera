/**
 * Rondas clasificatorias europeas: cuadro/tarjetas por ronda en las tres
 * competiciones, ida/vuelta/global, clasificado (penaltis incluidos),
 * detalle clicable solo de partidos jugados, camino del usuario destacado
 * y anti-spoiler hasta el sorteo.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

import {
  buildQualifyingTies,
  QualifyingRounds,
  type QualifyingCompetition,
} from "@/components/competition/QualifyingRounds";
import type { Fixture } from "@/lib/season";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
  return container;
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

afterEach(cleanup);

function fixture(partial: Record<string, unknown>): Fixture {
  return {
    competition: "cup",
    league: "qualifying-ucl",
    matchday: 1,
    round: "Ronda clasificatoria · Ida",
    faseLKind: "qualifying",
    faseLStage: "qualifying",
    ...partial,
  } as Fixture;
}

function qualifyingFixtures(competition: QualifyingCompetition): Fixture[] {
  const base = { europeanCompetition: competition, faseLCompetition: `qualifying-${competition}` };
  return [
    // Eliminatoria del usuario: ida jugada, vuelta pendiente.
    fixture({
      ...base,
      id: "q-mia-ida",
      date: "2027-08-03",
      homeId: "rma",
      awayId: "sev",
      result: { homeGoals: 2, awayGoals: 1 },
    }),
    fixture({
      ...base,
      id: "q-mia-vuelta",
      round: "Ronda clasificatoria · Vuelta",
      date: "2027-08-10",
      homeId: "sev",
      awayId: "rma",
    }),
    // Eliminatoria decidida en penaltis tras global empatado.
    fixture({
      ...base,
      id: "q-otra-ida",
      date: "2027-08-03",
      homeId: "bar",
      awayId: "atm",
      result: { homeGoals: 1, awayGoals: 0 },
    }),
    fixture({
      ...base,
      id: "q-otra-vuelta",
      round: "Ronda clasificatoria · Vuelta",
      date: "2027-08-10",
      homeId: "atm",
      awayId: "bar",
      result: { homeGoals: 1, awayGoals: 0, penalties: { homeGoals: 4, awayGoals: 2 } },
    }),
  ];
}

function saveFor(competition: QualifyingCompetition, drawDone = true, played = true) {
  return {
    myTeamId: "rma",
    season: "2027/28",
    drawCeremonies: drawDone
      ? {
          [`2027:qualifying-${competition}`]: {
            seasonStartYear: 2027,
            date: "2027-07-28",
            done: true,
          },
        }
      : undefined,
    faseL: {
      competitions: {
        [`qualifying-${competition}`]: {
          id: `qualifying-${competition}`,
          kind: "qualifying",
          europeanCompetition: competition,
          participants: ["rma", "sev", "bar", "atm"],
        },
      },
      fixtures: qualifyingFixtures(competition).map((fixture) =>
        played ? fixture : { ...fixture, result: undefined },
      ),
    },
  } as never;
}

const CASES: Array<{ competition: QualifyingCompetition; name: string; loser: RegExp }> = [
  { competition: "ucl", name: "Champions League", loser: /caen a la Europa League/ },
  { competition: "uel", name: "Europa League", loser: /caen a la Conference League/ },
  { competition: "uecl", name: "Conference League", loser: /quedan fuera de Europa/ },
];

describe("QualifyingRounds · cuadro de clasificatorias", () => {
  it.each(CASES)(
    "$name: tarjetas por eliminatoria, global, clasificado y camino del usuario",
    ({ competition, name, loser }) => {
      const onOpenFixture = vi.fn();
      const el = render(
        createElement(QualifyingRounds, {
          save: saveFor(competition),
          competition,
          competitionName: name,
          currentDate: "2027-08-05",
          onOpenFixture,
        }),
      );

      // Cabecera y camino a la fase de liga, con destino del perdedor.
      expect(el.textContent).toContain("Rondas clasificatorias");
      expect(el.textContent).toContain("Camino a la fase de liga");
      expect(el.textContent).toContain("Fase de liga · 36 equipos");
      expect(el.textContent).toMatch(loser);
      expect(el.querySelector("[data-qualifying-round='Ronda clasificatoria']")).toBeTruthy();

      // Dos tarjetas; la del usuario primero y destacada.
      const ties = [...el.querySelectorAll("[data-qualifying-tie]")];
      expect(ties).toHaveLength(2);
      expect(ties[0].getAttribute("data-mine")).toBe("true");
      expect(ties[0].textContent).toContain("Tu eliminatoria");
      expect(ties[0].textContent).toContain("Global 2–1 (parcial)");

      // Camino del usuario con rival y próximo partido.
      const myPath = el.querySelector("[data-qualifying-my-path]");
      expect(myPath?.textContent).toContain("Tu camino");
      expect(myPath?.textContent).toContain("Global parcial 2–1");

      // Clasificado por penaltis destacado en su tarjeta.
      expect(ties[1].textContent).toContain("Clasifica");
      expect(ties[1].textContent).toContain("Pen. 2-4");
      expect(ties[1].textContent).toContain("Global 1–1");
      expect(ties[1].querySelector("[data-qualifying-team='atm'][data-winner]")).toBeTruthy();

      // Escudos contenidos en caja fija con overflow oculto.
      const crestBox = ties[0].querySelector("[data-qualifying-team='rma'] > span");
      expect(crestBox?.className).toContain("overflow-hidden");
      expect(crestBox?.className).toContain("h-9");
      expect(crestBox?.className).toContain("w-9");

      // Ida jugada: clicable y abre la ficha. Vuelta pendiente: bloqueada.
      const playedLeg = el.querySelector<HTMLButtonElement>("[data-qualifying-leg='q-mia-ida']");
      const pendingLeg = el.querySelector<HTMLButtonElement>(
        "[data-qualifying-leg='q-mia-vuelta']",
      );
      expect(playedLeg?.disabled).toBe(false);
      expect(pendingLeg?.disabled).toBe(true);
      act(() => playedLeg!.click());
      expect(onOpenFixture).toHaveBeenCalledTimes(1);
      expect(onOpenFixture.mock.calls[0][0].id).toBe("q-mia-ida");
    },
  );

  it.each(CASES)(
    "$name: antes del sorteo solo clasificados y fecha, sin cruces",
    ({ competition, name }) => {
      const el = render(
        createElement(QualifyingRounds, {
          // Sin resultados: lo ya jugado siempre se ve, sorteo o no.
          save: saveFor(competition, false, false),
          competition,
          competitionName: name,
          currentDate: "2027-07-01",
          onOpenFixture: vi.fn(),
        }),
      );
      expect(el.textContent).toContain("Clasificados para el sorteo");
      expect(el.textContent).toContain("Sorteo el");
      expect(el.querySelectorAll("[data-qualifying-tie]")).toHaveLength(0);
      expect(el.textContent).not.toContain("Eliminatoria 1");
      expect(el.textContent).not.toContain("Tu camino");
    },
  );

  it("buildQualifyingTies: global con prórroga, penaltis y usuario primero", () => {
    const ties = buildQualifyingTies(
      [
        fixture({
          id: "a1",
          europeanCompetition: "ucl",
          date: "2027-08-03",
          homeId: "bar",
          awayId: "atm",
          result: { homeGoals: 1, awayGoals: 0 },
        }),
        fixture({
          id: "a2",
          europeanCompetition: "ucl",
          round: "Ronda clasificatoria · Vuelta",
          date: "2027-08-10",
          homeId: "atm",
          awayId: "bar",
          result: {
            homeGoals: 1,
            awayGoals: 0,
            extraTime: { homeGoals: 0, awayGoals: 1 },
          },
        }),
        fixture({
          id: "b1",
          europeanCompetition: "ucl",
          date: "2027-08-03",
          homeId: "sev",
          awayId: "rma",
          result: { homeGoals: 0, awayGoals: 3 },
        }),
      ],
      "rma",
    );
    expect(ties[0].mine).toBe(true);
    expect(ties[0].aggregate).toEqual({ home: 0, away: 3 });
    expect(ties[0].complete).toBe(false);
    expect(ties[1].aggregate).toEqual({ home: 2, away: 1 });
    expect(ties[1].winnerId).toBe("bar");
  });
});
