/**
 * Anti-spoiler de copa: antes del sorteo de la ronda, clasificados y fecha;
 * los cruces solo cuando el sorteo ya se aplicó.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  save: null as Record<string, unknown> | null,
  currentDate: "2026-07-01",
}));

vi.mock("@/lib/store", () => ({
  loadSave: () => mock.save,
  saveSave: () => true,
  simulateNationalCupsThroughDate: (save: unknown) => save,
  advanceNationalCupsToDate: (save: unknown) => save,
  getSurvivingCupTeams: () => [],
}));

vi.mock("@/store/playersStore", () => ({
  usePlayersStore: (selector: (s: { currentDate: string }) => unknown) =>
    selector({ currentDate: mock.currentDate }),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
  useNavigate: () => vi.fn(),
}));

vi.mock("@/components/MatchStatsModal", () => ({
  MatchStatsModal: () => null,
}));

import { CupPage } from "@/routes/cup";
import { getPrimaryLeagueForCountry } from "@/data/teams";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(CupPage)));
  return container;
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

function fakeSave(fixtures: unknown[]) {
  const primaryLeague = getPrimaryLeagueForCountry("España")!;
  return {
    myTeamId: "rma",
    myLeague: primaryLeague,
    season: "2026/27",
    cupFixtures: { [primaryLeague]: fixtures },
    cupChampion: { [primaryLeague]: null },
  };
}

beforeEach(() => {
  mock.currentDate = "2026-07-01";
  mock.save = fakeSave([]);
});

afterEach(cleanup);

describe("CupPage anti-spoiler", () => {
  it("antes del sorteo: clasificados y fecha, sin cruces", () => {
    const el = render();
    expect(el.textContent).toContain("Clasificados");
    expect(el.textContent).toContain("Sorteo el");
    expect(el.textContent).toContain("Pendiente de sortear");
    expect(el.querySelectorAll("[data-predraw-team]").length).toBeGreaterThan(0);
    expect(el.textContent).not.toContain("Tu partido");
  });

  it("cruces pregenerados antes de la fecha del sorteo no se enseñan", () => {
    mock.save = fakeSave([
      {
        id: "cup-r32-1",
        round: "R16",
        matchday: 98,
        homeId: "rma",
        awayId: "bar",
      },
    ]);
    const el = render();
    expect(el.textContent).toContain("Clasificados");
    expect(el.textContent).not.toContain("Tu partido");
  });

  it("tras el sorteo aplicado se ven los cruces", () => {
    mock.currentDate = "2026-12-01";
    mock.save = fakeSave([
      {
        id: "cup-r32-1",
        round: "R16",
        matchday: 98,
        homeId: "rma",
        awayId: "bar",
      },
    ]);
    const el = render();
    expect(el.textContent).toContain("Tu partido");
  });
});
