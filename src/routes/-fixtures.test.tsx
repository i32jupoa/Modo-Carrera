/**
 * Regresión 18-12-2026: viendo la J42 de Hypermotion y pasando a LaLiga
 * EA Sports, Jornadas enseñaba «Jornada 42 / 38» vacío. La jornada visible
 * se acota a la última generada de la liga destino.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  save: null as Record<string, unknown> | null,
  leagueParam: "laliga2",
  navigate: () => undefined,
}));

vi.mock("@/lib/store", () => ({
  ALL_LEAGUES: ["laliga2", "laliga", "ligabbvamx"],
  loadSave: () => mock.save,
  getMatchdayFixtures: (
    save: { fixtures: Record<string, Array<{ matchday: number }>> },
    league: string,
    matchday: number,
  ) => (save.fixtures[league] ?? []).filter((fixture) => fixture.matchday === matchday),
}));

vi.mock("@/store/playersStore", () => ({
  usePlayersStore: () => null,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    ...options,
    useSearch: () => ({ league: mock.leagueParam, team: "" }),
  }),
  useNavigate: () => mock.navigate,
  Link: ({ children }: { children?: unknown }) => createElement("a", null, children as never),
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children?: unknown }) =>
    createElement("div", null, children as never),
  DropdownMenuTrigger: ({ children }: { children?: unknown }) =>
    createElement("div", null, children as never),
  DropdownMenuContent: ({ children }: { children?: unknown }) =>
    createElement("div", null, children as never),
  DropdownMenuItem: ({ children, onClick }: { children?: unknown; onClick?: () => void }) =>
    createElement("button", { onClick }, children as never),
}));

vi.mock("@/components/TeamLogo", () => ({ TeamLogo: () => null }));
vi.mock("@/components/LeagueLogo", () => ({ LeagueLogo: () => null }));
vi.mock("@/components/MatchStatsModal", () => ({ MatchStatsModal: () => null }));
vi.mock("@/components/LeaguePlayoffBracket", () => ({
  LeaguePlayoffBracket: () => null,
  LeaguePlayoffMatchPreview: () => null,
}));

import { FixturesPage } from "@/routes/fixtures";
import { LEAGUES } from "@/data/teams";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function fixture(id: string, league: string, matchday: number) {
  return {
    id,
    league,
    matchday,
    homeId: "rma",
    awayId: "bar",
    result: { homeGoals: 2, awayGoals: 1 },
  };
}

function fakeSave(currentMatchday: Record<string, number>) {
  return {
    myTeamId: "rma",
    myLeague: "laliga2",
    season: "2026/27",
    currentMatchday,
    fixtures: {
      laliga2: [fixture("h30", "laliga2", 30), fixture("h42", "laliga2", 42)],
      laliga: [fixture("e30", "laliga", 30), fixture("e38", "laliga", 38)],
      // México en Apertura: solo 17 jornadas generadas de 46 planificadas.
      ligabbvamx: [fixture("m17", "ligabbvamx", 17)],
    },
    cupFixtures: {},
  };
}

function render() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(FixturesPage)));
  return container;
}

function clickLeague(el: HTMLElement, leagueId: string) {
  const name = LEAGUES[leagueId as keyof typeof LEAGUES].name;
  const button = [...el.querySelectorAll("button")].find((node) =>
    (node.textContent ?? "").includes(name),
  );
  expect(button, `selector de ${name}`).toBeTruthy();
  act(() => button!.click());
}

beforeEach(() => {
  mock.leagueParam = "laliga2";
  mock.save = fakeSave({ laliga2: 42, laliga: 38, ligabbvamx: 17 });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("Jornadas · cambio de liga", () => {
  it("Hypermotion J42 → EA Sports cae en la J38 con partidos, nunca 42/38", () => {
    const el = render();
    expect(el.textContent).toContain("Jornada 42 / 42");
    clickLeague(el, "laliga");
    expect(el.textContent).toContain("Jornada 38 / 38");
    expect(el.textContent).not.toContain("42 / 38");
    expect(el.textContent).toContain("2 - 1");
  });

  it("entrar con la liga terminada no deja jornada fantasma", () => {
    mock.save = fakeSave({ laliga2: 43, laliga: 39, ligabbvamx: 17 });
    const el = render();
    expect(el.textContent).toContain("Jornada 42 / 42");
    expect(el.textContent).toContain("2 - 1");
  });

  it("conserva una jornada intermedia comparable al cambiar de liga", () => {
    mock.save = fakeSave({ laliga2: 30, laliga: 38, ligabbvamx: 17 });
    const el = render();
    expect(el.textContent).toContain("Jornada 30 / 42");
    clickLeague(el, "laliga");
    expect(el.textContent).toContain("Jornada 30 / 38");
  });

  it("acota a lo generado, no al total planificado de fases futuras", () => {
    const el = render();
    clickLeague(el, "ligabbvamx");
    expect(el.textContent).toContain("Jornada 17 / 17");
    expect(el.textContent).toContain("2 - 1");
  });
});
