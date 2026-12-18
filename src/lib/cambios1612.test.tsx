/**
 * Cambios pedidos por Álvaro el 2026-12-16: sin tutorial/ajustes/
 * finanzas/despido, rondas clasificatorias dentro de cada europea,
 * Intercontinental, leyenda por colores solo con competiciones del
 * usuario, sorteos automáticos sin usuario con acceso presente y
 * descanso mínimo.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { DeskCalendarLegend } from "@/components/calendar/DeskCalendar";
import { DrawCeremonyModal } from "@/components/DrawCeremonyModal";
import {
  autoResolveNonUserDrawCeremonies,
  getDrawCeremonies,
  type DrawCeremonySaveLike,
} from "@/lib/drawCeremonies";
import { createFaseLState, minimumFreeRestDays, addBusy, type BusyDates } from "@/lib/faseL";
import { stripLegacySettings } from "@/lib/saveMigration";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

let container: HTMLDivElement | null = null;
let reactRoot: Root | null = null;
function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  reactRoot = createRoot(container);
  act(() => reactRoot!.render(element));
  return container;
}
afterEach(() => {
  if (reactRoot) act(() => reactRoot!.unmount());
  container?.remove();
  reactRoot = null;
  container = null;
});

describe("cambios 16-12 · retiradas", () => {
  it("no existen rutas ni componentes de tutorial, ajustes o finanzas", () => {
    for (const path of [
      "src/routes/settings.tsx",
      "src/routes/finances.tsx",
      "src/components/TutorialOverlay.tsx",
      "src/lib/gameSettings.ts",
      "src/lib/settingsUi.ts",
      "src/routes/previas-europeas.tsx",
      "src/routes/mundial-clubes.tsx",
    ]) {
      expect(existsSync(join(root, path)), path).toBe(false);
    }
    expect(existsSync(join(root, "src/routes/intercontinental.tsx"))).toBe(true);

    const sidebar = read("src/components/AppSidebar.tsx");
    expect(sidebar).not.toContain("/settings");
    expect(sidebar).not.toContain("/finances");
    expect(sidebar).not.toContain("Previas europeas");
    expect(sidebar).not.toContain("Mundial de Clubes");
    expect(sidebar).toContain("Intercontinental");
    expect(sidebar).toContain("/intercontinental");

    const rootRoute = read("src/routes/__root.tsx");
    expect(rootRoute).not.toContain("TutorialOverlay");
    expect(rootRoute).not.toContain("gameSettings");

    // Sin efectos de dificultad/mercado/velocidad/texto dependientes de ajustes.
    expect(read("src/lib/simulation.ts")).not.toContain("activeSimStrengthDeltaFor");
    expect(read("src/lib/transfers/MarketValuation.ts")).not.toContain(
      "activeMarketPriceMultiplierFor",
    );
    expect(read("src/routes/match.tsx")).not.toContain("matchSpeedFromSettings");
  });

  it("save antiguo: conserva mánager y descarta dificultades/tutorial", () => {
    const save: Record<string, unknown> = {
      managerName: "",
      settings: {
        managerName: "Álvaro",
        simDifficulty: "leyenda",
        marketDifficulty: "duro",
        matchSpeed: 4,
        textSize: "grande",
        tutorialDone: true,
      },
    };
    expect(stripLegacySettings(save)).toBe(true);
    expect(save.managerName).toBe("Álvaro");
    expect(save).not.toHaveProperty("settings");
  });

  it("rondas clasificatorias dentro de Champions, Europa y Conference", () => {
    const page = read("src/components/competition/EuropeanCompetitionPage.tsx");
    expect(page).toContain("Rondas clasificatorias");
    expect(page).toContain("QualifyingRounds");
    expect(page).toContain("clasificatorias");
    const qualifying = read("src/components/competition/QualifyingRounds.tsx");
    expect(qualifying).toContain("Rondas clasificatorias");
    expect(qualifying).toContain("Global");
  });
});

describe("cambios 16-12 · leyenda del calendario", () => {
  it("solo Liga, Copa y competiciones del usuario, con chips de color", () => {
    const el = render(
      createElement(DeskCalendarLegend, {
        competitions: ["league", "cup", "ucl", "supercup"],
      }),
    );
    const text = el.textContent ?? "";
    expect(text).toContain("Liga");
    expect(text).toContain("Copa");
    expect(text).toContain("Champions");
    expect(text).toContain("Supercopa");
    // En Partidos no aparecen Europa/Conference si juega Champions.
    const matchComps = [...el.querySelectorAll("[data-legend-comp]")].map((node) =>
      node.getAttribute("data-legend-comp"),
    );
    expect(matchComps).toEqual(["league", "cup", "ucl", "supercup"]);
    // Chips de color, sin logos/iconos de competición en Partidos.
    expect(el.querySelectorAll(".dc-legend__chip")).toHaveLength(4);
    expect(el.querySelectorAll("[data-legend-comp] img")).toHaveLength(0);
    // Sorteos de la leyenda: solo competiciones del club (18-12-2026).
    const drawComps = [...el.querySelectorAll("[data-legend-draw]")].map((node) =>
      node.getAttribute("data-legend-draw"),
    );
    expect(drawComps).toEqual(["cup", "ucl", "supercup"]);
  });

  it("Madrid: sorteos solo Copa y Champions; otro club, su continental", () => {
    const madrid = render(
      createElement(DeskCalendarLegend, {
        competitions: ["league", "cup", "ucl"],
        drawCompetitions: ["cup", "ucl"],
      }),
    );
    expect(
      [...madrid.querySelectorAll("[data-legend-draw]")].map((node) =>
        node.getAttribute("data-legend-draw"),
      ),
    ).toEqual(["cup", "ucl"]);
    expect(madrid.textContent).not.toContain("Europa");
    expect(madrid.textContent).not.toContain("Libertadores");
  });

  it("otro club: sorteos de Copa y su continental, sin europeas", () => {
    const flamengo = render(
      createElement(DeskCalendarLegend, {
        competitions: ["league", "cup", "libertadores"],
        drawCompetitions: ["cup", "libertadores"],
      }),
    );
    expect(
      [...flamengo.querySelectorAll("[data-legend-draw]")].map((node) =>
        node.getAttribute("data-legend-draw"),
      ),
    ).toEqual(["cup", "libertadores"]);
  });
});

function ceremonySave(myTeamId: string): DrawCeremonySaveLike {
  return {
    myTeamId,
    currentDate: "2026-07-01",
    libertadores: {
      participants: ["flamengo", "palmeiras", "bocajuniors", "riverplate"],
      groups: [["flamengo", "palmeiras", "bocajuniors", "riverplate"]],
    },
    sudamericana: null,
    afc: null,
    libertadoresFixtures: [],
    faseL: {
      competitions: {
        concacaf: { id: "concacaf", kind: "concacaf", participants: ["toluca", "cruzazul"] },
        "saudi-super": {
          id: "saudi-super",
          kind: "supercup",
          participants: ["alqadsiah", "alahli", "alnassr", "alkholood"],
        },
        "qualifying-ucl": {
          id: "qualifying-ucl",
          kind: "qualifying",
          europeanCompetition: "ucl",
          participants: ["rma", "bar"],
        },
      },
      fixtures: [
        { homeId: "toluca", awayId: "cruzazul", faseLKind: "concacaf", faseLStage: "r16" },
        {
          homeId: "alqadsiah",
          awayId: "alahli",
          faseLKind: "supercup",
          faseLStage: "sf",
          faseLCompetition: "saudi-super",
        },
        {
          homeId: "alnassr",
          awayId: "alkholood",
          faseLKind: "supercup",
          faseLStage: "sf",
          faseLCompetition: "saudi-super",
        },
        {
          homeId: "rma",
          awayId: "bar",
          faseLKind: "qualifying",
          faseLStage: "qualifying",
          europeanCompetition: "ucl",
        },
      ],
    },
  };
}

describe("cambios 16-12 · sorteos", () => {
  it("definiciones para Libertadores, Concacaf, saudí y clasificatorias", () => {
    const ceremonies = getDrawCeremonies(ceremonySave("rma"), 2026);
    expect(ceremonies.map((c) => c.key)).toContain("qualifying-ucl");
    expect(ceremonies.map((c) => c.key)).toContain("libertadores-groups");
    expect(ceremonies.map((c) => c.key)).toContain("concacaf");
    expect(ceremonies.map((c) => c.key)).toContain("supercup-saudi");
  });

  it("sin usuario se hacen solos; con usuario quedan pendientes de ceremonia", () => {
    const save = ceremonySave("rma");
    const pending = autoResolveNonUserDrawCeremonies(save, 2026, "2026-12-31");
    expect(pending.map((c) => c.key)).toEqual(["qualifying-ucl"]);
    expect(save.drawCeremonies?.["2026:libertadores-groups"]?.auto).toBe(true);
    expect(save.drawCeremonies?.["2026:concacaf"]?.auto).toBe(true);
    expect(save.drawCeremonies?.["2026:supercup-saudi"]?.auto).toBe(true);
    expect(save.drawCeremonies?.["2026:qualifying-ucl"]).toBeUndefined();
  });

  it("ceremonia de grupos revela y marca el camino del usuario", () => {
    const ceremony = getDrawCeremonies(ceremonySave("flamengo"), 2026).find(
      (item) => item.key === "libertadores-groups",
    )!;
    const el = render(
      createElement(DrawCeremonyModal, {
        ceremony,
        myTeamId: "flamengo",
        onClose: () => undefined,
        onComplete: () => undefined,
      }),
    );
    expect(el.textContent).toContain("Sorteo de grupos");
    const button = [...el.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Realizar sorteo"),
    );
    act(() => button!.click());
    expect(el.textContent).toContain("Grupo A");
    expect(el.textContent).toContain("Tu camino");
  });
});

describe("cambios 16-12 · descanso", () => {
  it("fase L respeta 2 días libres incluso con liga pegada a la supercopa", () => {
    const busy: BusyDates = new Map();
    // Liga el día antes/después de las fechas nominales de varias supercopas.
    for (const teamId of ["bar", "atm", "rso", "rma", "ars", "mci", "psg", "rcl"]) {
      for (const date of [
        "2026-08-15",
        "2026-08-17",
        "2027-02-01",
        "2027-02-04",
        "2027-02-05",
        "2027-02-07",
      ]) {
        addBusy(busy, teamId, date);
      }
    }
    const leagueBusy = new Map(
      [...busy.entries()].map(([teamId, dates]) => [teamId, new Set(dates)]),
    );
    const state = createFaseLState({}, 2026, busy);
    expect(minimumFreeRestDays(state.fixtures)).toBeGreaterThanOrEqual(2);
    for (const fixture of state.fixtures) {
      for (const teamId of [fixture.homeId, fixture.awayId]) {
        for (const busyDate of leagueBusy.get(teamId) ?? []) {
          const gap = Math.abs(
            (Date.parse(`${fixture.date}T12:00:00Z`) - Date.parse(`${busyDate}T12:00:00Z`)) /
              86_400_000,
          );
          expect(
            gap,
            `${teamId} ${fixture.id} ${fixture.date} vs liga ${busyDate}`,
          ).toBeGreaterThan(2);
        }
      }
    }
  });
});
