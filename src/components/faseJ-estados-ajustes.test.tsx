/**
 * Fase J, parte C: estados sin partida, marca/lang, ajustes, tutorial y
 * móvil/a11y. Render jsdom de los componentes nuevos + persistencia de
 * ajustes vía el contrato (loadSave/saveSave mockeados, gameSettings real)
 * + comprobaciones de texto sobre raíz/barra/CSS.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const storeMock = vi.hoisted(() => ({
  save: null as Record<string, unknown> | null,
  saveSave: vi.fn(() => true),
}));

vi.mock("@/lib/store", () => ({
  loadSave: () => storeMock.save,
  saveSave: storeMock.saveSave,
}));

import { NoSaveState } from "@/components/NoSaveState";
import { TUTORIAL_STEPS, TutorialOverlay } from "@/components/TutorialOverlay";
import { SettingsPage, persistSettings } from "@/routes/settings";
import { applyTextSize } from "@/lib/settingsUi";
import { DEFAULT_SETTINGS } from "@/lib/gameSettings";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
  return {
    rerender(next: ReactElement) {
      act(() => root!.render(next));
    },
  };
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

const q = (selector: string) => container?.querySelector(selector) ?? null;
const qa = (selector: string) => [...(container?.querySelectorAll(selector) ?? [])];
const byText = (selector: string, pattern: RegExp) =>
  qa(selector).find((el) => pattern.test(el.textContent ?? "")) ?? null;

function click(el: Element | null) {
  expect(el).toBeTruthy();
  act(() => (el as HTMLElement).click());
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  storeMock.save = null;
  storeMock.saveSave.mockClear();
  document.documentElement.removeAttribute("data-text-size");
  document.documentElement.classList.remove("text-size-grande");
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-text-size");
});

describe("NoSaveState", () => {
  it("mensaje claro en español con salida a crear/continuar y a ajustes", () => {
    render(createElement(NoSaveState));
    expect(q("h1")?.textContent).toMatch(/Necesitas una partida/);
    expect(byText("a", /Crear o continuar una carrera/)?.getAttribute("href")).toBe("/");
    expect(byText("a", /Ver ajustes/)?.getAttribute("href")).toBe("/settings");
  });

  it("acepta título propio por competición", () => {
    render(createElement(NoSaveState, { title: "Europa League: necesitas una partida" }));
    expect(q("h1")?.textContent).toMatch(/Europa League/);
  });
});

describe("TutorialOverlay", () => {
  it("recorre los pasos y termina llamando a onClose", () => {
    const onClose = vi.fn();
    render(createElement(TutorialOverlay, { open: true, managerName: "Álvaro", onClose }));
    expect(q('[role="dialog"]')).toBeTruthy();
    expect(container?.textContent).toMatch(/Bienvenido a Modo Carrera, Álvaro/);
    for (let i = 0; i < TUTORIAL_STEPS.length - 1; i += 1) {
      expect(q("h2")?.textContent).toContain(TUTORIAL_STEPS[i].title);
      click(byText("button", /^Siguiente$/));
    }
    expect(q("h2")?.textContent).toContain(TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1].title);
    click(byText("button", /Empezar a jugar/));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("saltar y Escape cierran; cerrado no renderiza nada", () => {
    const onClose = vi.fn();
    const { rerender } = render(createElement(TutorialOverlay, { open: true, onClose }));
    click(byText("button", /Saltar tutorial/));
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).toHaveBeenCalledTimes(2);
    rerender(createElement(TutorialOverlay, { open: false, onClose }));
    expect(q('[role="dialog"]')).toBeNull();
  });
});

describe("Ajustes (/settings)", () => {
  it("sin partida: estado consistente con valores por defecto claros", () => {
    render(createElement(SettingsPage));
    expect(q("h1")?.textContent).toMatch(/Ajustes de tu carrera/);
    expect(container?.textContent).toMatch(/valores por defecto/);
    expect(byText("a", /Crear o continuar/)).toBeTruthy();
    expect(persistSettings({ ...DEFAULT_SETTINGS })).toBe(false);
    expect(storeMock.saveSave).not.toHaveBeenCalled();
  });

  it("con partida: dificultad, texto grande y nombre persisten vía contrato", () => {
    storeMock.save = { myTeamId: "real-madrid", settings: { ...DEFAULT_SETTINGS } };
    render(createElement(SettingsPage));
    expect(q("h1")?.textContent).toBe("Ajustes");

    click(q('input[name="sim-difficulty"][value="leyenda"]'));
    expect(storeMock.saveSave).toHaveBeenCalled();
    expect((storeMock.save as { settings: { simDifficulty: string } }).settings.simDifficulty).toBe(
      "leyenda",
    );

    click(q('input[name="text-size"][value="grande"]'));
    expect((storeMock.save as { settings: { textSize: string } }).settings.textSize).toBe("grande");
    // Efecto visible inmediato: atributo/clase en la raíz.
    expect(document.documentElement.dataset.textSize).toBe("grande");
    expect(document.documentElement.classList.contains("text-size-grande")).toBe(true);

    const nameInput = q("#manager-name") as HTMLInputElement;
    setInputValue(nameInput, "Álvaro");
    click(byText("button", /Guardar nombre/));
    expect((storeMock.save as { settings: { managerName: string } }).settings.managerName).toBe(
      "Álvaro",
    );
    expect(container?.textContent).toMatch(/Nombre de mánager guardado/);
  });

  it("tutorial reabrible desde ajustes", () => {
    storeMock.save = {
      myTeamId: "real-madrid",
      settings: { ...DEFAULT_SETTINGS, tutorialDone: true },
    };
    render(createElement(SettingsPage));
    click(byText("button", /Ver tutorial/));
    expect(q('[role="dialog"]')).toBeTruthy();
    click(byText("button", /Saltar tutorial/));
    expect(q('[role="dialog"]')).toBeNull();
  });

  it("applyTextSize normal/grande sobre la raíz", () => {
    applyTextSize("grande");
    expect(document.documentElement.dataset.textSize).toBe("grande");
    applyTextSize("normal");
    expect(document.documentElement.dataset.textSize).toBe("normal");
    expect(document.documentElement.classList.contains("text-size-grande")).toBe(false);
  });
});

describe("Marca, lang, 404, assists y barra lateral", () => {
  it("raíz: Modo Carrera, 47 ligas, lang es, 404/error en español, skip-link y NoSaveState", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("Modo Carrera — Simulador de fútbol");
    expect(root).toContain("47 ligas");
    expect(root).toContain('<html lang="es">');
    expect(root).toContain("Página no encontrada");
    expect(root).toContain("Esta página no ha cargado");
    expect(root).toContain("Saltar al contenido principal");
    expect(root).toContain("<NoSaveState />");
    expect(root).not.toContain("FC SIM");
    expect(root).not.toContain("5 grandes ligas");
    expect(root).not.toContain('lang="en"');
    expect(root).not.toContain("Page not found");
  });

  it("error-page en español con lang es y marca", () => {
    const page = read("src/lib/error-page.ts");
    expect(page).toContain('<html lang="es">');
    expect(page).toContain("Modo Carrera");
    expect(page).toContain("Reintentar");
    expect(page).not.toContain("Try again");
  });

  it("barra: Modo Carrera, Mercado en Principal, enlaces a Finanzas y Ajustes", () => {
    const sidebar = read("src/components/AppSidebar.tsx");
    expect(sidebar).toContain("Modo");
    expect(sidebar).not.toContain("Dynasty");
    const principal = sidebar.slice(
      sidebar.indexOf("const PRINCIPAL"),
      sidebar.indexOf("const MI_EQUIPO"),
    );
    expect(principal).toContain('title: "Mercado", url: "/transfers"');
    const mundo = sidebar.slice(
      sidebar.indexOf("const MUNDO"),
      sidebar.indexOf("export function AppSidebar"),
    );
    expect(mundo).not.toContain("Mercado");
    expect(sidebar).toContain('url: "/finances"');
    expect(sidebar).toContain('to="/settings"');
    expect(sidebar).toContain("aria-current");
  });

  it("Header con marca Modo Carrera", () => {
    // Fase M: Header.tsx estaba muerto (sin importadores) y se borró; la
    // marca visible vive en la barra lateral, verificada en el test anterior.
    expect(existsSync(join(process.cwd(), "src/components/Header.tsx"))).toBe(false);
    const sidebar = read("src/components/AppSidebar.tsx");
    expect(sidebar).toContain("Modo");
    expect(sidebar).toContain("Carrera");
  });

  it("/assists redirige a Rankings pestaña Asistentes", () => {
    const assists = read("src/routes/assists.tsx");
    expect(assists).toContain('redirect({ to: "/scorers", search: { tab: "assisters" } })');
    const scorers = read("src/routes/scorers.tsx");
    expect(scorers).toContain("validateSearch");
    expect(scorers).toContain("tabParam");
  });

  it("ninguna ruta redirige en silencio a / sin partida (salvo la propia raíz)", () => {
    const routes = [
      "awards",
      "calendar",
      "cantera",
      "cup",
      "fixtures",
      "history",
      "injuries",
      "lineup",
      "match",
      "scorers",
      "scouting",
      "season",
      "squad",
      "standings",
      "team-stats",
      "teams",
      "transfers",
    ];
    for (const route of routes) {
      expect(read(`src/routes/${route}.tsx`), route).not.toContain('navigate({ to: "/" })');
    }
    for (const route of ["afc", "libertadores", "sudamericana"]) {
      const text = read(`src/routes/${route}.tsx`);
      expect(text, route).toContain("NoSaveState");
      expect(text, route).not.toContain("Cargando...</div>");
    }
    // Fase M: UCL/UEL/UECL comparten la página parametrizada, que es quien
    // pinta el estado sin partida; las rutas solo fijan la competición.
    const europeanPage = read("src/components/competition/EuropeanCompetitionPage.tsx");
    expect(europeanPage).toContain("NoSaveState");
    expect(europeanPage).not.toContain("Cargando...</div>");
    for (const [route, competition] of [
      ["ucl", "ucl"],
      ["europa-league", "uel"],
      ["conference-league", "uecl"],
    ] as const) {
      expect(read(`src/routes/${route}.tsx`), route).toContain(
        `<EuropeanCompetitionPage competition="${competition}" />`,
      );
    }
  });
});

describe("Móvil y accesibilidad (CSS global)", () => {
  it("skip-link, foco visible, texto grande y clasificación sin min-width forzado", () => {
    const css = read("src/styles.css");
    expect(css).toContain(".skip-link:focus-visible");
    expect(css).toContain('html[data-text-size="grande"]');
    expect(css).toContain('table[aria-label^="Clasificación"]');
    expect(css).toContain("min-width: 0 !important");
    expect(css).toContain(".sq-cards");
    expect(css).toContain(".mk-cards");
  });

  it("h1 en Jornadas y Partido; nombre de mánager al crear partida", () => {
    expect(read("src/routes/fixtures.tsx")).toContain(">Jornadas</h1>");
    expect(read("src/routes/match.tsx")).toContain("Partido en directo</h1>");
    const index = read("src/routes/index.tsx");
    expect(index).toContain("Tu nombre de mánager");
    expect(index).toContain("managerName: managerName.trim()");
    expect(index).toContain("tutorialDone: false");
  });
});
