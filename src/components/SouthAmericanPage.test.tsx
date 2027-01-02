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
import { usePlayersStore } from "@/store/playersStore";

const CASES: Array<{
  comp: ContinentalKey;
  title: string;
  participants: number;
  groupFixtures: number;
  groups: number;
}> = [
  {
    comp: "libertadores",
    title: "Copa Libertadores",
    participants: 32,
    groupFixtures: 96,
    groups: 8,
  },
  {
    comp: "sudamericana",
    title: "Copa Sudamericana",
    participants: 32,
    groupFixtures: 96,
    groups: 8,
  },
  {
    comp: "afc",
    title: "AFC Champions League Elite",
    participants: 24,
    groupFixtures: 72,
    groups: 6,
  },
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

function expectPreDrawPage(comp: ContinentalKey, title: string) {
  // Antes del sorteo de grupos: clasificados/bombos y fecha, sin grupos.
  usePlayersStore.setState({ currentDate: "2026-07-01" });
  const el = renderPage(comp);
  expect(headingTexts(el, "h1")).toContain(title);
  expect(el.textContent).toContain("Clasificados");
  expect(el.textContent).toContain("Bombo 1");
  expect(el.textContent).toContain("Sorteo el");
  expect(headingTexts(el, "h2")).not.toContain("Grupo A");
  expect(el.querySelectorAll("[data-predraw-team]").length).toBeGreaterThan(0);
}

function expectCompetitionPage(comp: ContinentalKey, title: string, groups: number) {
  // Tras el sorteo de grupos (automático sin el usuario o ceremonia hecha).
  usePlayersStore.setState({ currentDate: "2026-09-10" });
  const el = renderPage(comp);
  expect(headingTexts(el, "h1")).toContain(title);
  // Pestaña Grupos por defecto: solo la tabla de cada grupo, sin partidos;
  // estos van en Partidos y el camino a la final, en Cuadro.
  const h2 = headingTexts(el, "h2");
  for (let g = 0; g < groups; g++) {
    expect(h2).toContain(`Grupo ${String.fromCharCode(65 + g)}`);
  }
  const buttonTexts = [...el.querySelectorAll("button")].map((b) => b.textContent?.trim() ?? "");
  expect(
    [...el.querySelectorAll("button")].some((b) => /Ver (previa|detalle)/.test(b.ariaLabel ?? "")),
  ).toBe(false);
  for (const tab of ["Grupos", "Partidos", "Cuadro", "Goleadores"]) {
    expect(buttonTexts).toContain(tab);
  }
}

function clickButton(el: HTMLElement, predicate: (b: HTMLButtonElement) => boolean) {
  const button = [...el.querySelectorAll("button")].find(predicate) as
    HTMLButtonElement | undefined;
  if (!button) throw new Error("Botón no encontrado en la pantalla continental");
  act(() => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("SouthAmericanPage (Libertadores / Sudamericana / AFC)", () => {
  afterEach(() => {
    cleanup();
    usePlayersStore.setState({ currentDate: "2026-07-01" });
  });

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
      const realMadrid = getAllTeams({ teamLeagueOverrides: {} }).find(
        (t) => t.name === "Real Madrid",
      );
      if (!realMadrid) throw new Error("Real Madrid no está en el catálogo");
      save = newSave(realMadrid.id);
      saveSave(save);
    }, 120000);

    it.each(CASES)(
      "partida nueva: $comp enseña clasificados antes del sorteo y grupos después",
      ({ comp, title, participants, groupFixtures, groups }) => {
        expectPreDrawPage(comp, title);
        cleanup();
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
        "libertadores",
        "sudamericana",
        "afc",
        "libertadoresFixtures",
        "sudamericanaFixtures",
        "afcFixtures",
        "libertadoresChampion",
        "sudamericanaChampion",
        "afcChampion",
        "libertadoresPrizesAwarded",
        "sudamericanaPrizesAwarded",
        "afcPrizesAwarded",
        "southAmericanQualification",
        "afcQualification",
      ]) {
        delete legacy[key];
      }
      saveSave(legacy as unknown as SaveGame);
      expect(loadSave()?.libertadores ?? null).toBeNull();

      for (const { comp, title, participants, groupFixtures, groups } of CASES) {
        expectPreDrawPage(comp, title);
        cleanup();
        expectCompetitionPage(comp, title, groups);
        const loaded = loadSave();
        expect(loaded?.[comp]?.participants).toHaveLength(participants);
        expect(loaded?.[FIXTURES_KEY[comp]]).toHaveLength(groupFixtures);
        cleanup();
      }
      // Abrir Libertadores inicializa también Sudamericana (y viceversa).
      expect(loadSave()?.sudamericana?.participants).toHaveLength(32);
    }, 120000);

    it("pestañas: partidos por jornada, cuadro sin cruces hasta el sorteo de octavos y goleadores", () => {
      usePlayersStore.setState({ currentDate: "2026-09-10" });
      const el = renderPage("libertadores");
      clickButton(el, (b) => b.textContent?.trim() === "Partidos");
      // Selector de jornadas + tarjetas de la jornada por defecto.
      expect(headingTexts(el, "h2").some((h) => h.startsWith("Jornada"))).toBe(true);
      const cards = [...el.querySelectorAll("button")].filter((b) =>
        b.getAttribute("aria-label")?.includes("Ver previa"),
      );
      expect(cards.length).toBeGreaterThan(0);

      clickButton(el, (b) => b.textContent?.trim() === "Cuadro");
      // Anti-spoiler: huecos por posición, sin nombres ni cruces provisionales
      // hasta el sorteo de octavos.
      expect(el.textContent).toContain("Los cruces de octavos se conocerán en su sorteo");
      expect(el.textContent).toContain("1º Grupo A");
      expect(el.textContent).not.toContain("Cruces provisionales");
      expect(headingTexts(el, "h3")).toContain("Octavos de final");
      expect(headingTexts(el, "h3")).toContain("Final");

      clickButton(el, (b) => b.textContent?.trim() === "Goleadores");
      expect(el.textContent).toContain("Aún no hay goles registrados");
    }, 120000);

    it("pulsar un partido por jugar abre la previa con clasificación y forma", () => {
      usePlayersStore.setState({ currentDate: "2026-09-10" });
      const el = renderPage("sudamericana");
      clickButton(el, (b) => b.textContent?.trim() === "Partidos");
      clickButton(el, (b) => (b.getAttribute("aria-label") ?? "").includes("Ver previa"));
      // El diálogo se monta en un portal fuera del contenedor.
      expect(document.body.textContent).toContain("Previa del partido");
      expect(document.body.textContent).toContain("Copa Sudamericana");
      expect(document.body.textContent).toContain("Clasificación · Grupo");
    }, 120000);

    it("pulsar un partido jugado abre el detalle tipo Champions", () => {
      // Resultado guardado con goleador/asistente identificados, como los
      // que deja recordContinentalMatchStats tras simular la jornada.
      const current = loadSave() as unknown as Record<string, any>;
      const fixture = current.libertadoresFixtures[0];
      fixture.result = {
        homeGoals: 1,
        awayGoals: 0,
        events: [
          {
            minute: 23,
            type: "goal",
            team: "home",
            scorerId: "test-scorer",
            scorerName: "Goleador Prueba",
            assistId: "test-assist",
            assistName: "Asistente Prueba",
          },
        ],
        cards: [],
        injuries: [],
        highlights: [],
        ratings: [],
        mvp: null,
        xgHome: 1.4,
        xgAway: 0.6,
      };
      saveSave(current as unknown as SaveGame);

      usePlayersStore.setState({ currentDate: "2026-09-10" });
      const el = renderPage("libertadores");
      clickButton(el, (b) => b.textContent?.trim() === "Partidos");
      clickButton(el, (b) => (b.getAttribute("aria-label") ?? "").includes("Ver detalle"));
      expect(document.body.textContent).toContain("Goleador Prueba");
      // La etiqueta de competición no debe decir Champions League.
      expect(document.body.textContent).not.toContain("Champions League · Grupo");
    }, 120000);
  });
});
