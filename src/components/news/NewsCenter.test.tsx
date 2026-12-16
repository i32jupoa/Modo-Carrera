/**
 * Fase J (P1-11): centro de novedades unificado en jsdom.
 * Siembra las tres fuentes reales (buzón del save, notificationsStore y
 * noticias del save) y verifica feed mezclado, badges por pestaña,
 * apertura de noticia/mercado y «marcar todo como leído» global.
 *   npx vitest run src/components/news/NewsCenter.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { NewsCenter } from "./NewsCenter";
import type { SaveGame } from "@/lib/store";
import { useNotificationsStore } from "@/store/notificationsStore";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function seededSave(): SaveGame {
  return {
    myTeamId: "mi-club",
    myLeague: "laliga",
    season: "2026/27",
    seasonNotifications: [
      {
        id: "buzon-1",
        type: "financial_income",
        season: "2026/27",
        date: "2026-09-05",
        amount: 5_000_000,
        category: "Premio de copa",
        message: "Ingreso por avanzar en copa.",
        read: false,
      },
    ],
    news: {
      version: 1,
      processedFactIds: [],
      standingsSnapshot: {},
      stories: [
        {
          read: false,
          event: {
            id: "noticia-1",
            date: "2026-09-06",
            type: "match",
            category: "liga",
            relevance: 80,
            entities: { teamIds: ["mi-club", "rival-1"] },
            data: {
              homeId: "mi-club",
              awayId: "rival-1",
              homeName: "Mi Club",
              awayName: "Rival Uno",
              homeGoals: 3,
              awayGoals: 0,
            },
          },
        },
      ],
    },
  } as unknown as SaveGame;
}

function renderCenter(onPersistSave = vi.fn(), onNavigate = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  // Envoltorio con estado como la ruta real: al persistir, el save nuevo
  // vuelve a entrar por props y los badges se recalculan.
  function Wrapper() {
    const [save, setSave] = useState<SaveGame>(() => seededSave());
    return createElement(NewsCenter, {
      save,
      onPersistSave: (next: SaveGame) => {
        onPersistSave(next);
        setSave(next);
      },
      onNavigate,
    });
  }
  act(() => {
    root!.render(createElement(Wrapper));
  });
  return { el: container, onPersistSave, onNavigate };
}

function clickButton(el: HTMLElement, predicate: (b: HTMLButtonElement) => boolean) {
  const button = [...el.querySelectorAll("button")].find(predicate) as
    HTMLButtonElement | undefined;
  if (!button) throw new Error("Botón no encontrado en el centro de novedades");
  act(() => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  useNotificationsStore.setState({
    items: [
      {
        id: "mercado-1",
        title: "Oferta recibida · Jugador Prueba",
        kind: "info",
        section: "offers",
        text: "Un club ha ofertado por tu jugador.",
        date: "2026-09-07",
        read: false,
      },
    ],
    counts: { deals: 0, offers: 1, mailbox: 0 },
  });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  useNotificationsStore.setState({
    items: [],
    counts: { deals: 0, offers: 0, mailbox: 0 },
  });
});

describe("NewsCenter (Fase J)", () => {
  it("feed «Todo» mezcla buzón, mercado y noticias con su origen y badge total", () => {
    const { el } = renderCenter();
    const text = el.textContent ?? "";
    expect(el.querySelector("h1")?.textContent).toBe("Novedades");
    // Las tres fuentes, etiquetadas.
    expect(text).toContain("Buzón");
    expect(text).toContain("Mercado y chat");
    expect(text).toContain("Noticias");
    expect(text).toContain("Ingreso por avanzar en copa.");
    expect(text).toContain("Un club ha ofertado por tu jugador.");
    expect(text).toContain("Mi Club");
    // 3 sin leer en total (uno por fuente).
    expect(text).toContain("Sin leer");
    const todoTab = [...el.querySelectorAll("button")].find((b) =>
      b.textContent?.trim().startsWith("Todo"),
    );
    expect(todoTab?.textContent).toContain("3");
  });

  it("pestaña Noticias: abrir la historia la expande y la marca leída en el save", () => {
    const { el, onPersistSave } = renderCenter();
    clickButton(el, (b) => b.textContent?.trim().startsWith("Noticias"));
    clickButton(el, (b) => (b.textContent ?? "").includes("Mi Club"));
    expect(onPersistSave).toHaveBeenCalled();
    const persisted = onPersistSave.mock.calls.at(-1)?.[0] as SaveGame;
    expect(persisted.news?.stories[0].read).toBe(true);
  });

  it("pestaña Mercado: abrir una oferta navega a /transfers y la marca leída", () => {
    const { el, onNavigate } = renderCenter();
    clickButton(el, (b) => b.textContent?.trim().startsWith("Mercado y chat"));
    clickButton(el, (b) => (b.getAttribute("aria-label") ?? "").includes("Oferta recibida"));
    expect(onNavigate).toHaveBeenCalledWith("/transfers", { q: "", tab: "offers" });
    expect(useNotificationsStore.getState().items[0].read).toBe(true);
  });

  it("marcar todo como leído actúa sobre las tres fuentes", () => {
    const { el, onPersistSave } = renderCenter();
    clickButton(el, (b) => (b.textContent ?? "").includes("Marcar todo como leído"));
    const persisted = onPersistSave.mock.calls.at(-1)?.[0] as SaveGame;
    expect(persisted.seasonNotifications?.[0].read).toBe(true);
    expect(persisted.news?.stories[0].read).toBe(true);
    expect(useNotificationsStore.getState().items[0].read).toBe(true);
    expect(el.textContent).not.toContain("Marcar todo como leído");
  });
});
