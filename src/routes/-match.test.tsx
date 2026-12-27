/**
 * Regresión 19-12-2026: tras el rediseño de partidos, darle a «Jugar
 * partido» con el save del Ceuta enseñaba «Esta página no ha cargado»:
 * ReferenceError: buildMatchPreviewStory is not defined en MatchPage.
 * La ruta lleva @ts-nocheck, así que typecheck no lo vio, y los tests del
 * rediseño probaban los paneles aislados, nunca la ruta entrando a jugar.
 * Este test renderiza MatchPage de verdad, con save sembrado, hasta el
 * previo donde explotaba. Desde el 27-12-2026 también guarda la reversión
 * al partido original del 14-12-2026 (sin cabina ni momentos interactivos). Desde el 27-12-2026 también guarda la reversión
 * al partido original del 14-12-2026 (sin cabina ni momentos interactivos).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  save: null as Record<string, unknown> | null,
  fixture: null as Record<string, unknown> | null,
  routerState: null as Record<string, unknown> | null,
  navigate: () => undefined,
}));

vi.mock("@/lib/store", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    loadSave: () => mock.save,
    getMyNextFixtureAny: () => mock.fixture,
    getMyNextFixture: () => mock.fixture,
    getStartersWithFormation: () => ({ players: [], formation: "4-4-2" }),
    getSuspendedPlayerIdsForCompetition: () => new Set(),
    getSuspensionForPlayer: () => null,
  };
});

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => options,
  useNavigate: () => mock.navigate,
  useLocation: () => ({ state: mock.routerState, pathname: "/match" }),
  Link: ({ children }: { children?: unknown }) =>
    createElement("a", null, children as never),
}));

import { Route } from "@/routes/match";

const MatchPage = (Route as unknown as { component: React.ComponentType }).component;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function fakeCeutaSave() {
  const fixture = {
    id: "laliga2-j1-ceuta-andorra",
    league: "laliga2",
    matchday: 1,
    homeId: "ceuta",
    awayId: "andorra",
    date: "2026-08-15",
    result: null,
  };
  mock.fixture = fixture;
  return {
    myTeamId: "ceuta",
    myLeague: "laliga2",
    season: "2026/27",
    currentMatchday: { laliga2: 1 },
    fixtures: { laliga2: [fixture] },
    cupFixtures: {},
    uclFixtures: [],
    lineups: { ceuta: [] },
    formations: { ceuta: "4-4-2" },
    substitutes: { ceuta: [] },
  };
}

function renderMatchPage() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(MatchPage)));
  return container;
}

beforeEach(() => {
  mock.routerState = null;
  mock.save = fakeCeutaSave();
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("MatchPage · entrar a jugar partido", () => {
  it("renderiza el previo sin ReferenceError (save Ceuta)", () => {
    const el = renderMatchPage();
    expect(el.textContent).toContain("AD Ceuta FC");
    expect(el.textContent).toContain("FC Andorra");
    // Previo original del 14-12-2026 (reversión del 27-12-2026): centro
    // táctico y alineaciones previstas, sin la historia previa del rediseño
    // ni los botones de hoy.
    expect(el.textContent).toContain("Centro táctico");
    expect(el.textContent).toContain("Alineaciones previstas");
    expect(el.textContent).toContain("Editar alineación");
    // Save falso sin once: el botón original avisa de alineación incompleta.
    expect(el.textContent).toContain("ALINEACIÓN INCOMPLETA");
    expect(el.textContent).not.toContain("Plan probable");
    const labels = Array.from(el.querySelectorAll("button")).map((b) =>
      (b.textContent ?? "").replace(/\s+/g, " ").trim(),
    );
    for (const removed of ["Atacar", "Defender", "Estadísticas", "Interactivo: sí", "Interactivo: no"]) {
      expect(labels, `sigue el botón retirado «${removed}»`).not.toContain(removed);
    }
  });

  it("volver de cambios/táctica con el partido acabado renderiza el final", () => {
    const save = fakeCeutaSave() as Record<string, any>;
    const fixture = save.fixtures.laliga2[0];
    fixture.result = {
      homeGoals: 2,
      awayGoals: 1,
      xgHome: 1.8,
      xgAway: 0.9,
      events: [
        { minute: 57, type: "goal", team: "home", scorerName: "Extremo Propio" },
        { minute: 89, type: "goal", team: "home", scorerName: "Extremo Propio" },
      ],
      cards: [],
      highlights: [],
      substitutions: [],
      injuries: [],
      ratings: [],
    };
    mock.save = save;
    mock.fixture = fixture;
    mock.routerState = {
      returningFromLineupEdit: true,
      fixtureId: fixture.id,
    };
    const el = renderMatchPage();
    expect(el.textContent).toContain("AD Ceuta FC");
    // Final original: informe del encuentro, sin el panel de historia del
    // rediseño («Momento decisivo» / claves).
    expect(el.textContent).toContain("Informe del encuentro");
    expect(el.textContent).not.toContain("Momento decisivo");
  });
});
