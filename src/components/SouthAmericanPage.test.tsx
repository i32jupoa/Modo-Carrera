/**
 * Regresión fase 3 (bloque A): /libertadores y /sudamericana daban
 * "This page didn't load" con un save del Real Madrid, mientras /afc
 * funcionaba. Causa: `continentalName()` en SouthAmericanPage se llamaba a
 * sí misma para todo lo que no era AFC (stack overflow en el primer render,
 * incluso sin partida); la rama AFC devolvía un literal y por eso cargaba.
 * El fix delega en `southAmericanLeagueName(comp)` de lib/southAmerica.
 *
 * Este test renderiza el componente real en jsdom (setup de
 * vitest.config.ts) con react-dom/client + act — @testing-library/react
 * está en devDependencies pero su peer @testing-library/dom no está
 * instalado, así que no se usa para no añadir dependencias — para las
 * tres competiciones en tres escenarios:
 * sin partida, partida nueva y save antiguo sin estado continental
 * (migración al abrir la pantalla). Ejecutar:
 *   npx vitest run src/components/SouthAmericanPage.test.tsx
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { SouthAmericanPage, type ContinentalKey } from "@/components/SouthAmericanPage";
import { clearSave, loadSave, newSave, saveSave, type SaveGame } from "@/lib/store";
import { southAmericanLeagueName } from "@/lib/southAmerica";
import { getAllTeams } from "@/data/teams";

const CASES: Array<{
  comp: ContinentalKey;
  title: string;
  participants: number;
  groupFixtures: number;
  groups: number;
}> = [
  { comp: "libertadores", title: "Copa Libertadores", participants: 32, groupFixtures: 96, groups: 8 },
  { comp: "sudamericana", title: "Copa Sudamericana", participants: 32, groupFixtures: 96, groups: 8 },
  { comp: "afc", title: "AFC Champions League Elite", participants: 24, groupFixtures: 72, groups: 6 },
];

const FIXTURES_KEY = {
  libertadores: "libertadoresFixtures",
  sudamericana: "sudamericanaFixtures",
  afc: "afcFixtures",
} as const;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function renderPage(comp: ContinentalKey): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(SouthAmericanPage, { comp }));
  });
  return container;
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

function headingTexts(el: HTMLElement, tag: string): string[] {
  return [...el.querySelectorAll(tag)].map((h) => h.textContent?.trim() ?? "");
}

function expectCompetitionPage(comp: ContinentalKey, title: string, groups: number) {
  const el = renderPage(comp);
  expect(headingTexts(el, "h1")).toContain(title);
  // Tabla de cada grupo + sección de partidos: la página cargó entera.
  const h2 = headingTexts(el, "h2");
  for (let g = 0; g < groups; g++) {
    expect(h2).toContain(`Grupo ${String.fromCharCode(65 + g)}`);
  }
  expect(h2).toContain("Partidos");
}

describe("SouthAmericanPage (Libertadores / Sudamericana / AFC)", () => {
  afterEach(() => cleanup());

  it("southAmericanLeagueName resuelve sin recursión", () => {
    expect(southAmericanLeagueName("libertadores")).toBe("Copa Libertadores");
    expect(southAmericanLeagueName("sudamericana")).toBe("Copa Sudamericana");
  });

  it("sin partida muestra el aviso con el nombre de cada competición", () => {
    clearSave();
    for (const { comp, title } of CASES) {
      const el = renderPage(comp);
      expect(el.textContent).toContain(`Crea o carga una partida para ver la ${title}.`);
      cleanup();
    }
  });

  describe("con partida del Real Madrid", () => {
    let save: SaveGame;

    beforeAll(() => {
      const realMadrid = getAllTeams({ teamLeagueOverrides: {} }).find((t) => t.name === "Real Madrid");
      if (!realMadrid) throw new Error("Real Madrid no está en el catálogo");
      save = newSave(realMadrid.id);
      saveSave(save);
    }, 120000);

    it.each(CASES)(
      "partida nueva: $comp renderiza grupos y partidos",
      ({ comp, title, participants, groupFixtures, groups }) => {
        expectCompetitionPage(comp, title, groups);
        const loaded = loadSave();
        expect(loaded?.myTeamId).toBe(save.myTeamId);
        expect(loaded?.[comp]?.participants).toHaveLength(participants);
        expect(loaded?.[FIXTURES_KEY[comp]]).toHaveLength(groupFixtures);
      },
      120000,
    );

    it("save antiguo sin estado continental: migra al abrir cada pantalla", () => {
      // Save anterior a fase 1/2: sin Libertadores/Sudamericana/AFC ni
      // clasificación previa. La pantalla debe inicializarlas, no romperse.
      const legacy = loadSave() as unknown as Record<string, unknown>;
      for (const key of [
        "libertadores", "sudamericana", "afc",
        "libertadoresFixtures", "sudamericanaFixtures", "afcFixtures",
        "libertadoresChampion", "sudamericanaChampion", "afcChampion",
        "libertadoresPrizesAwarded", "sudamericanaPrizesAwarded", "afcPrizesAwarded",
        "southAmericanQualification", "afcQualification",
      ]) {
        delete legacy[key];
      }
      saveSave(legacy as unknown as SaveGame);
      expect(loadSave()?.libertadores ?? null).toBeNull();

      for (const { comp, title, participants, groupFixtures, groups } of CASES) {
        expectCompetitionPage(comp, title, groups);
        const loaded = loadSave();
        expect(loaded?.[comp]?.participants).toHaveLength(participants);
        expect(loaded?.[FIXTURES_KEY[comp]]).toHaveLength(groupFixtures);
        cleanup();
      }
      // Abrir Libertadores inicializa también Sudamericana (y viceversa).
      expect(loadSave()?.sudamericana?.participants).toHaveLength(32);
    }, 120000);
  });
});
