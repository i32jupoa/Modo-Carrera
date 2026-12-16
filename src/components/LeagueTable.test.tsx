/**
 * UI de clasificación por grupos (bloque F1): antes del corte, fase regular
 * con separadores por grupo destino; tras el corte, pestañas final/grupos/
 * regular con posiciones globales bloqueadas; liga sin split, tabla única.
 * La API de src/lib/standings.ts se mockea: aquí se verifica solo la UI.
 * Ejecutar: npx vitest run src/components/LeagueTable.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mockState = vi.hoisted(() => ({
  tables: [] as unknown[],
  finalRows: [] as unknown[],
}));

vi.mock("@/lib/standings", () => ({
  computeLeagueStandings: () => mockState.finalRows,
  getLeaguePhaseTables: () => mockState.tables,
}));

import { LeagueTable } from "@/components/LeagueTable";
import { teamsByLeague } from "@/data/teams";
import type { ScheduleFixture } from "@/lib/leagueSchedule";

type Row = {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  position: number;
  regularPosition: number;
  phaseGroupId: string | null;
  phaseGroupLabel: string | null;
};

function rows(
  teamIds: string[],
  played: number,
  groupOf: (pos: number) => [string, string] | null,
): Row[] {
  return teamIds.map((teamId, i) => {
    const pos = i + 1;
    const group = groupOf(pos);
    return {
      teamId,
      played,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      // El 7º suma más que el 6º: la posición bloqueada manda sobre puntos.
      points: pos === 7 ? 99 : 60 - pos,
      position: pos,
      regularPosition: pos,
      phaseGroupId: group?.[0] ?? null,
      phaseGroupLabel: group?.[1] ?? null,
    };
  });
}

function fixture(phaseId: string, home: string, away: string): ScheduleFixture {
  return {
    id: `${phaseId}-${home}-${away}`,
    date: "2026-04-01",
    homeTeam: home,
    awayTeam: away,
    isPlayed: false,
    homeScore: null,
    awayScore: null,
    competition: "Liga",
    matchday: 34,
    phaseId,
    groupId: phaseId === "split" ? "championship" : undefined,
  } as ScheduleFixture;
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(props: Parameters<typeof LeagueTable>[0]): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(LeagueTable, props));
  });
  return container;
}

beforeEach(() => {
  localStorage.clear();
  mockState.tables = [];
  mockState.finalRows = [];
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("LeagueTable · split F1", () => {
  it("antes del corte: fase regular con línea de corte etiquetada, sin pestañas", () => {
    const teamIds = teamsByLeague("scottish").map((t) => t.id);
    expect(teamIds).toHaveLength(12);
    const regular = rows(teamIds, 20, (pos) =>
      pos <= 6 ? ["championship", "Grupo Campeonato"] : ["relegation", "Grupo Descenso"],
    );
    mockState.finalRows = regular;
    mockState.tables = [{ id: "regular", label: "Fase regular", kind: "regular", rows: regular }];

    const el = render({
      league: "scottish",
      teamIds,
      myTeamId: teamIds[0],
      fixtures: [fixture("regular", teamIds[0], teamIds[1])],
    });

    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.textContent).toContain("Grupo Campeonato");
    expect(el.textContent).toContain("Grupo Descenso");
    expect(el.textContent).toContain("línea de corte");
    expect(el.textContent).toContain("puestos 7–12");
    expect(el.textContent).toContain("Descenso");
  });

  it("tras el corte: pestañas final/grupos/regular y posiciones bloqueadas", () => {
    const teamIds = teamsByLeague("scottish").map((t) => t.id);
    const final = rows(teamIds, 36, (pos) =>
      pos <= 6 ? ["championship", "Grupo Campeonato"] : ["relegation", "Grupo Descenso"],
    );
    mockState.finalRows = final;
    mockState.tables = [
      { id: "final", label: "Clasificación final", kind: "final", rows: final },
      { id: "championship", label: "Grupo Campeonato", kind: "group", rows: final.slice(0, 6) },
      { id: "relegation", label: "Grupo Descenso", kind: "group", rows: final.slice(6) },
      { id: "regular", label: "Fase regular", kind: "regular", rows: final },
    ];

    const el = render({
      league: "scottish",
      teamIds,
      myTeamId: teamIds[7],
      fixtures: [fixture("split", teamIds[0], teamIds[1])],
    });

    const tabs = [...el.querySelectorAll('[role="tab"]')].map((b) => b.textContent);
    expect(tabs.join(" ")).toContain("Clasificación final");
    expect(tabs.join(" ")).toContain("Grupo Campeonato");
    expect(tabs.join(" ")).toContain("Grupo Descenso");
    expect(tabs.join(" ")).toContain("Fase regular");
    expect(el.textContent).toContain("Posiciones globales bloqueadas por grupo");
    expect(el.textContent).toContain("Playoff de descenso");

    const relegationTab = [...el.querySelectorAll('[role="tab"]')].find((b) =>
      b.textContent?.includes("Grupo Descenso"),
    )!;
    act(() => {
      relegationTab.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const positions = [...el.querySelectorAll("tbody tr td:first-child span")].map((s) =>
      s.textContent?.trim(),
    );
    expect(positions).toEqual(["7", "8", "9", "10", "11", "12"]);
  });

  it("liga sin split: tabla única sin pestañas ni separadores", () => {
    const teamIds = teamsByLeague("laliga")
      .map((t) => t.id)
      .slice(0, 4);
    const final = rows(teamIds, 10, () => null);
    mockState.finalRows = final;
    mockState.tables = [{ id: "final", label: "Clasificación", kind: "final", rows: final }];

    const el = render({
      league: "laliga",
      teamIds,
      myTeamId: teamIds[0],
      fixtures: [fixture("regular", teamIds[0], teamIds[1])],
    });

    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.textContent).not.toContain("línea de corte");
    expect(el.textContent).toContain("Temporada 25/26");
  });
});
